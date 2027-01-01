"""Poolstyrningen i Home Assistant: kör poolplanen varje timme och slår brytaren till pumpen.

Samma regler som värmen:
- Skuggläge tills `verified: true` (elektrikern har kopplat kontaktorn och brytaren är provad).
  Då räknas, visas och loggas allt, men brytaren rörs inte.
- Varje ändring loggas i Dagboken med orsak och Ångra.
- Fail-safe: slutar Home Assistant svara följer brytaren sitt eget schema (ställs in i Shelly-appen,
  t.ex. 10–16), och motorskyddet i elskåpet skyddar motorn som förut.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path

from heatplan.controller import HassPort, parse_prices
from heatplan.journal import Journal

from .models import PoolSettings
from .planner import build_pool_plan, ranges

WHO = "Poolstyrningen"


@dataclass
class PoolConfig:
    price_entity: str = "sensor.claude_home_elpris"
    price_unit: str = "ore"
    control_entity: str = "input_boolean.claude_home_poolstyrning"
    write_entity: str = "input_boolean.claude_home_pool_skriv"
    # Säsongen: på = öppen, av = stängd. Saknas den gäller datumen i inställningarna.
    open_entity: str | None = "input_boolean.claude_home_pool_oppen"
    winterized_entity: str | None = "input_boolean.claude_home_pool_vinterstangd"
    extra_entity: str | None = "input_number.claude_home_pool_extra"
    switch_entity: str | None = None  # t.ex. switch.poolpump (Shelly Pro som styr kontaktorn)
    power_entity: str | None = None  # W, t.ex. från en Shelly Pro 3EM på pumpens faser
    water_temp_entity: str | None = None  # t.ex. sensor.pooltermometer_temperature (Sonoff SNZB-02LD)
    water_battery_entity: str | None = None  # t.ex. sensor.pooltermometer_battery
    water_temp_hold_hours: int = 12  # så länge gäller senaste rimliga värdet om givaren tappar kontakten
    water_temp_min: float = 0.5  # värden utanför räknas som fel (sonden ligger i luften, frusen, trasig)
    water_temp_max: float = 40.0
    battery_low: float = 15.0
    outdoor_entity: str | None = "sensor.thermia_outdoor_temperature"
    plan_entity: str = "sensor.claude_home_poolplan"
    journal_entity: str = "sensor.claude_home_dagbok"
    verified: bool = False
    undo_hours: int = 3
    min_power_w: float = 100.0
    settings: PoolSettings = field(default_factory=PoolSettings)

    @classmethod
    def from_dict(cls, d: dict) -> PoolConfig:
        d = dict(d or {})
        settings = d.pop("settings", None)
        cfg = cls(**{k: v for k, v in d.items() if k in cls.__dataclass_fields__})
        if settings:
            cfg.settings = PoolSettings(**settings)
        return cfg


class PoolController:
    def __init__(self, hass: HassPort, cfg: PoolConfig, journal: Journal, state_path: str | Path | None = None):
        self.hass = hass
        self.cfg = cfg
        self.journal = journal
        self.state_path = Path(state_path) if state_path else None
        st = self._load_state()
        self.day: str = st.get("day", "")
        self.ran_today: int = int(st.get("ran_today", 0))
        self.running_for: int = int(st.get("running_for", 0))
        self.hours_since_run: int = int(st.get("hours_since_run", 0))
        self.counted: str = st.get("counted", "")
        self.on: bool = bool(st.get("on", False))  # det planen (eller brytaren) säger just nu
        self.override_until: datetime | None = None
        self.override_on: bool | None = None
        self.warned_power: str = st.get("warned_power", "")
        self.last_temp: float | None = st.get("last_temp")
        self.last_temp_at: str = st.get("last_temp_at", "")
        self.warned_battery: str = st.get("warned_battery", "")
        self.warned_temp: str = st.get("warned_temp", "")

    # ---- läsning ----------------------------------------------------------
    def _float(self, entity: str | None) -> float | None:
        if not entity:
            return None
        v = self.hass.get_state(entity)
        try:
            return float(v) if v not in (None, "unknown", "unavailable", "") else None
        except (TypeError, ValueError):
            return None

    def _on(self, entity: str | None) -> bool | None:
        if not entity:
            return None
        v = self.hass.get_state(entity)
        return None if v in (None, "unknown", "unavailable") else v == "on"

    def _water_temp(self, now: datetime) -> float | None:
        """Vattnets temperatur från pooltermometern, med skydd mot tappad kontakt och orimliga värden."""
        if not self.cfg.water_temp_entity:
            return None
        v = self._float(self.cfg.water_temp_entity)
        day = now.date().isoformat()
        if v is not None and self.cfg.water_temp_min <= v <= self.cfg.water_temp_max:
            self.last_temp, self.last_temp_at = round(v, 1), now.isoformat()
            return self.last_temp
        if v is not None and self.warned_temp != day:
            self.warned_temp = day
            self.journal.add(now, f"Pooltermometern visar {v:.1f}°, vilket inte kan stämma. Ligger sonden i vattnet? Styrningen använder senaste rimliga värdet.", WHO, kind="warning")
            self._publish_journal()
        if self.last_temp is not None and self.last_temp_at:
            try:
                age = now - datetime.fromisoformat(self.last_temp_at)
            except ValueError:
                age = timedelta(days=999)
            if age <= timedelta(hours=self.cfg.water_temp_hold_hours):
                return self.last_temp
        return None

    def _check_battery(self, now: datetime) -> None:
        b = self._float(self.cfg.water_battery_entity)
        week = now.strftime("%G-%V")
        if b is not None and b < self.cfg.battery_low and self.warned_battery != week:
            self.warned_battery = week
            self.journal.add(now, f"Batteriet i pooltermometern är nästan slut ({b:.0f} %). Byt det (CR2450 i Sonoff SNZB-02LD).", WHO, kind="warning")
            self._publish_journal()

    def _writes_allowed(self) -> bool:
        return bool(self.cfg.verified and self.cfg.switch_entity and self._on(self.cfg.write_entity))

    def _prices_today(self, now: datetime) -> list[float]:
        attrs = self.hass.get_attributes(self.cfg.price_entity)
        today = parse_prices(attrs.get("today"), self.cfg.price_unit)
        return today[now.hour : 24] if len(today) >= 24 else []

    # ---- timmarna som gått ------------------------------------------------
    def _count(self, now: datetime) -> None:
        """Räkna timmarna sedan förra gången: gick pumpen eller stod den?"""
        key = now.strftime("%Y-%m-%dT%H")
        day = now.date().isoformat()
        if not self.counted:
            self.counted, self.day = key, day
            return
        last = datetime.strptime(self.counted, "%Y-%m-%dT%H").replace(tzinfo=now.tzinfo)
        passed = int((now.replace(minute=0, second=0, microsecond=0) - last).total_seconds() // 3600)
        # Brytaren säger hur det faktiskt var, annars planen (skuggläge).
        was_on = self._on(self.cfg.switch_entity) if self._writes_allowed() else None
        on = self.on if was_on is None else was_on
        for i in range(max(0, min(passed, 48))):
            hour_day = (last + timedelta(hours=i)).date().isoformat()
            if hour_day != self.day:
                self.day, self.ran_today = hour_day, 0
            if on:
                self.ran_today += 1
                self.running_for += 1
                self.hours_since_run = 0
            else:
                self.running_for = 0
                self.hours_since_run += 1
        if day != self.day:
            self.day, self.ran_today = day, 0
        self.counted = key

    # ---- en körning -------------------------------------------------------
    def tick(self) -> dict:
        now = self.hass.now()
        self._count(now)
        s = self.cfg.settings
        prices = self._prices_today(now)
        active = self._on(self.cfg.control_entity) is not False
        if not prices:
            self.hass.set_entity(self.cfg.plan_entity, "inga priser", {"text": "Elpriserna saknas just nu. Brytaren följer sitt eget schema.", "status": "inga priser"})
            self._save_state()
            return {}
        extra = int(self._float(self.cfg.extra_entity) or 0)
        plan = build_pool_plan(
            prices,
            now.hour,
            now.strftime("%m-%d"),
            water_temp=self._water_temp(now),
            outdoor=self._float(self.cfg.outdoor_entity),
            s=s,
            is_open=self._on(self.cfg.open_entity),
            winterized=bool(self._on(self.cfg.winterized_entity)),
            ran_today=self.ran_today,
            running_for=self.running_for,
            hours_since_run=self.hours_since_run,
            extra=extra,
        )
        want = plan.on_now
        if self.override_until and now < self.override_until and plan.kind != "frost":
            want = bool(self.override_on)
        elif self.override_until and now >= self.override_until:
            self.override_until = self.override_on = None
        status = "av" if not active else "aktiv" if self._writes_allowed() else "skuggläge"
        if active:
            self._apply(want, plan, now)
        self._check_power(now)
        if plan.kind != "vila":
            self._check_battery(now)
        self._publish(plan, status)
        self._save_state()
        return {"plan": plan, "want": want, "status": status}

    def _reason(self, want: bool, plan) -> str:
        if plan.kind == "frost":
            return "det fryser och poolen är inte vinterstängd"
        if plan.kind == "vila":
            return "poolen är stängd för säsongen"
        if plan.kind == "av":
            return f"dagens {plan.need} filtertimmar är klara"
        h = plan.hours[0]
        if want:
            block = next(((a, b) for a, b in ranges(plan.hours) if a == h.hour), None)
            span = f" till {block[1] % 24:02d}" if block else ""
            return f"en av dygnets billigaste timmar ({h.price:.0f} öre){span}"
        return f"dyrare timme ({h.price:.0f} öre), pumpen går senare i dag"

    def _apply(self, want: bool, plan, now: datetime) -> None:
        sw = self.cfg.switch_entity
        writes = self._writes_allowed()
        if writes and sw:
            actual = self._on(sw)
            if actual is not None and actual != want:
                self.hass.call_service("switch", "turn_on" if want else "turn_off", {"entity_id": sw})
        if want == self.on:
            return
        self.on = want
        text = ("Poolpumpen startade: " if want else "Poolpumpen stannade: ") + self._reason(want, plan) + "."
        if not writes:
            text = "Skuggläge: poolpumpen skulle ha " + ("startat" if want else "stannat") + ": " + self._reason(want, plan) + "."
        self.journal.add(now, text, WHO if writes else WHO + " · skuggläge", kind="pool", can_undo=plan.kind != "frost", on=want)
        self._publish_journal()

    def _check_power(self, now: datetime) -> None:
        """Brytaren är på men pumpen drar ingenting: motorskyddet har löst ut eller kontaktorn sitter fast."""
        # Först när brytaren varit på minst en timme (mätaren hinner uppdateras efter starten).
        if not (self._writes_allowed() and self.cfg.power_entity and self._on(self.cfg.switch_entity) and self.running_for >= 1):
            return
        w = self._float(self.cfg.power_entity)
        day = now.date().isoformat()
        if w is not None and w < self.cfg.min_power_w and self.warned_power != day:
            self.warned_power = day
            self.journal.add(now, f"Brytaren till poolpumpen är på, men pumpen drar bara {w:.0f} W. Kontrollera motorskyddet i elskåpet.", WHO, kind="warning")
            self._publish_journal()

    def undo(self, entry_id: str) -> bool:
        e = self.journal.get(entry_id)
        if not e or e.kind != "pool" or not e.can_undo or e.undone:
            return False
        now = self.hass.now()
        self.journal.mark_undone(entry_id)
        back = not bool(e.data.get("on"))
        self.override_on = back
        self.override_until = now + timedelta(hours=self.cfg.undo_hours)
        if self._writes_allowed() and self.cfg.switch_entity:
            self.hass.call_service("switch", "turn_on" if back else "turn_off", {"entity_id": self.cfg.switch_entity})
        self.on = back
        self.journal.add(now, f"Ångrat. Poolpumpen {'går' if back else 'står'} de närmaste {self.cfg.undo_hours} timmarna.", "Familjen, i panelen", kind="undo")
        self._publish_journal()
        self._save_state()
        return True

    def shutdown(self) -> None:
        """Appen stoppas: brytaren lämnas åt sitt eget schema."""
        self.hass.log("Poolstyrningen stoppad: brytaren följer sitt eget schema")

    # ---- publicering ------------------------------------------------------
    def _publish(self, plan, status: str) -> None:
        self.hass.set_entity(
            self.cfg.plan_entity,
            "på" if self.on else "av",
            {
                "friendly_name": "Claude Home poolplan",
                "status": status,
                "kind": plan.kind,
                "start_hour": plan.hours[0].hour if plan.hours else 0,
                "codes": plan.codes(),
                "prices": [round(h.price, 1) for h in plan.hours],
                "need": plan.need,
                "ran_today": self.ran_today,
                "planned": plan.planned,
                "cost_kr": round(plan.cost_ore100 * self.cfg.settings.pump_kw / 10000, 1),
                "baseline_kr": round(plan.baseline_ore100 * self.cfg.settings.pump_kw / 10000, 1),
                "relaxed": plan.relaxed,
                "text": ("Skuggläge: " + plan.text) if status == "skuggläge" else plan.text,
                "water_temp": plan.water_temp,
                "water_temp_at": self.last_temp_at or None,
            },
        )

    def _publish_journal(self) -> None:
        today = self.hass.now().date().isoformat()
        entries = [e.as_panel() for e in self.journal.for_day(today)][-40:]
        self.hass.set_entity(self.cfg.journal_entity, len(entries), {"friendly_name": "Claude Home dagbok", "entries": entries})

    def _load_state(self) -> dict:
        if self.state_path and self.state_path.exists():
            try:
                return json.loads(self.state_path.read_text(encoding="utf-8"))
            except ValueError:
                return {}
        return {}

    def _save_state(self) -> None:
        if not self.state_path:
            return
        self.state_path.parent.mkdir(parents=True, exist_ok=True)
        st = {k: getattr(self, k) for k in ("day", "ran_today", "running_for", "hours_since_run", "counted", "on", "warned_power", "last_temp", "last_temp_at", "warned_battery", "warned_temp")}
        self.state_path.write_text(json.dumps(st), encoding="utf-8")
