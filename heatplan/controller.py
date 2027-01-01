"""Kontrollern: kör planen mot Home Assistant varje timme.

Den här modulen känner inte till AppDaemon. Allt som rör HA går via
`HassPort`, så att logiken kan testas med en låtsas-HA (se tests/).

Säkerhetsregler (CLAUDE.md):
- Skriver bara till pumpen om skrivning är påslagen OCH registret är markerat
  verifierat i konfigurationen. Annars körs "skuggläge": planen räknas, visas
  och loggas som "skulle ha gjort", men ingenting skickas till pumpen.
- Förskjutningen begränsas alltid till ±max_abs_offset grader.
- Vid avstängning, fel eller ångra skrivs grundvärdet tillbaka.
- Varje ändring loggas i Dagboken med orsak och Ångra.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Protocol

from .explain import change_text, low_text, plan_aria, plan_text
from .guard import apply_guard, basement_heater
from .insights import InsightSettings, Sample, analyze, effect
from .journal import Journal
from .models import DEFAULT_ROOMS, MODES, Plan, RoomReading, RoomRule, Settings, get_mode
from .planner import build_plan
from .prices import hourly_from_quarters
from .savings import Tariff, estimate
from .thermal import HouseModel

WHO = "Claude Home · värmestyrningen"


class HassPort(Protocol):
    def now(self) -> datetime: ...
    def get_state(self, entity_id: str) -> str | None: ...
    def get_attributes(self, entity_id: str) -> dict: ...
    def last_changed_minutes(self, entity_id: str) -> float: ...
    def set_entity(self, entity_id: str, state: Any, attributes: dict) -> None: ...
    def call_service(self, domain: str, service: str, data: dict) -> None: ...
    def log(self, message: str, level: str = "INFO") -> None: ...


@dataclass
class WriteTarget:
    """Hur förskjutningen skrivs till pumpen.

    Exempel (värdena MÅSTE verifieras mot Thermias Genesis-dokumentation och
    provas på läsning först; se docs/03-thermia-modbus.md):

        domain: modbus
        service: write_register
        hub: thermia
        slave: 1
        address: <holding register för rumstemperaturinställning>
        baseline_raw: 2200     # 22,0° med skala 100
        raw_per_degree: 100
        verified: false        # sätts till true först efter provning
    """

    domain: str = "modbus"
    service: str = "write_register"
    hub: str = "thermia"
    slave: int = 1
    address: int | None = None
    baseline_raw: int | None = None
    raw_per_degree: float = 100.0
    min_raw: int | None = None
    max_raw: int | None = None
    verified: bool = False

    def ready(self) -> bool:
        return self.verified and self.address is not None and self.baseline_raw is not None

    def raw_for(self, offset: float) -> int:
        assert self.baseline_raw is not None
        raw = int(round(self.baseline_raw + offset * self.raw_per_degree))
        if self.min_raw is not None:
            raw = max(self.min_raw, raw)
        if self.max_raw is not None:
            raw = min(self.max_raw, raw)
        return raw


@dataclass
class RoomBinding:
    rule: RoomRule
    entity: str | None


@dataclass
class Config:
    price_entity: str = "sensor.claude_home_elpris"
    price_unit: str = "ore"  # "ore" (öre/kWh) eller "sek" (kr/kWh)
    mode_entity: str = "input_select.claude_home_varmelage"
    control_entity: str = "input_boolean.claude_home_varmestyrning"
    write_entity: str = "input_boolean.claude_home_skriv_till_pumpen"
    auto_permission_entity: str = "input_boolean.claude_home_far_andra_varmen"
    hot_water_permission_entity: str = "input_boolean.claude_home_far_ladda_varmvatten"
    heater_permission_entity: str = "input_boolean.claude_home_far_styra_elelement"
    outdoor_entity: str | None = "sensor.thermia_outdoor_temperature"
    aux_heater_entity: str | None = None  # effekt (W) eller binär sensor för intern tillsats
    basement_heater_switch: str | None = None
    basement_temp_entity: str | None = None
    basement_target: float = 18.0
    # Bärbara värmefläktar får inte slås på automatiskt (brandrisk). Sätt bara
    # true för ett fast element som tillverkaren godkänt för styrning.
    basement_heater_auto_on: bool = False
    # Förbrukning (insights.py). Energier är ackumulerande kWh-sensorer.
    hw_temp_entity: str | None = None
    energy: dict[str, str] = field(default_factory=dict)  # el_heat, el_hw, el_aux, el_heater, el_house
    insights_entity: str = "sensor.claude_home_forslag"
    insights: InsightSettings = field(default_factory=InsightSettings)
    plan_entity: str = "sensor.claude_home_varmeplan"
    journal_entity: str = "sensor.claude_home_dagbok"
    base_setpoint: float = 21.0
    max_abs_offset: float = 2.0
    undo_hours: int = 3
    rooms: list[RoomBinding] = field(
        default_factory=lambda: [RoomBinding(r, None) for r in DEFAULT_ROOMS]
    )
    write: WriteTarget = field(default_factory=WriteTarget)
    tariff: Tariff = field(default_factory=Tariff)
    house: HouseModel = field(default_factory=HouseModel)
    settings: Settings = field(default_factory=Settings)

    @classmethod
    def from_dict(cls, d: dict) -> Config:
        d = dict(d or {})
        rooms = d.pop("rooms", None)
        write = d.pop("write", None)
        tariff = d.pop("tariff", None)
        house = d.pop("house", None)
        settings = d.pop("settings", None)
        insights = d.pop("insights", None)
        cfg = cls(**{k: v for k, v in d.items() if k in cls.__dataclass_fields__})
        if rooms is not None:
            cfg.rooms = [
                RoomBinding(
                    RoomRule(
                        key=r["key"],
                        name=r.get("name", r["key"]),
                        target=float(r.get("target", 21)),
                        hard_min=r.get("hard_min"),
                        night_target=r.get("night_target"),
                        follows_pump=r.get("follows_pump", True),
                    ),
                    r.get("entity"),
                )
                for r in rooms
            ]
        if write:
            cfg.write = WriteTarget(**write)
        if tariff:
            cfg.tariff = Tariff(**tariff)
        if house:
            cfg.house = HouseModel(**house)
        if insights:
            cfg.insights = InsightSettings(**insights)
        if settings:
            if "hot_water_window" in settings:
                settings = {**settings, "hot_water_window": tuple(settings["hot_water_window"])}
            cfg.settings = Settings(**settings)
        return cfg


def parse_prices(raw: Any, unit: str = "ore") -> list[float]:
    """Tolka en prislista: tal eller {"value"/"price": tal}. 96 kvartar blir 24 timmar."""
    if not raw:
        return []
    vals: list[float] = []
    for item in raw:
        if isinstance(item, dict):
            v = item.get("value", item.get("price"))
        else:
            v = item
        if v is None:
            continue
        vals.append(float(v))
    if len(vals) in (92, 96, 100):  # sommartid/vintertid ger 92/100 kvartar
        vals = hourly_from_quarters(vals[: len(vals) - len(vals) % 4])
    if unit == "sek":
        vals = [v * 100 for v in vals]
    return vals


class Controller:
    def __init__(
        self,
        hass: HassPort,
        config: Config,
        journal: Journal | None = None,
        state_path: str | Path | None = None,
    ):
        self.hass = hass
        self.cfg = config
        self.journal = journal or Journal()
        self.applied_offset = 0.0  # planens gällande förskjutning (även i skuggläge)
        self.pump_offset = 0.0  # vad som faktiskt är skrivet till pumpen
        self.override_until: datetime | None = None
        self.approved_day: str | None = None
        self.heater_on = False
        self.last_plan: Plan | None = None
        # Dagens plan timme för timme (även passerade timmar) och beräknad besparing per dygn.
        self.day: str | None = None
        self.day_codes: list[str] = ["n"] * 24
        self.state_path = Path(state_path) if state_path else None
        st = self._load_state()
        self.daily_saved: dict[str, float] = st.get("daily_saved", {})
        # Förbrukning: timvärden (28 dygn), senaste mätarställning och familjens svar på förslag.
        self.samples: list[dict] = st.get("samples", [])
        self.snapshot: dict | None = st.get("snapshot")
        self.answers: dict[str, dict] = st.get("answers", {})
        self.insights_day: str | None = None
        self.heater_hint_day: str | None = None

    # ---- indata -------------------------------------------------------
    def _float(self, entity: str | None) -> float | None:
        if not entity:
            return None
        s = self.hass.get_state(entity)
        try:
            return float(s) if s not in (None, "unknown", "unavailable", "") else None
        except (TypeError, ValueError):
            return None

    def _on(self, entity: str | None) -> bool:
        return bool(entity) and self.hass.get_state(entity) == "on"

    def today_prices(self) -> list[float]:
        attrs = self.hass.get_attributes(self.cfg.price_entity) or {}
        return parse_prices(attrs.get("today"), self.cfg.price_unit)

    def prices_from_now(self) -> tuple[list[float], int]:
        now = self.hass.now()
        attrs = self.hass.get_attributes(self.cfg.price_entity) or {}
        today = parse_prices(attrs.get("today"), self.cfg.price_unit)
        tomorrow = parse_prices(attrs.get("tomorrow"), self.cfg.price_unit)
        all_prices = today + tomorrow
        return all_prices[now.hour :], now.hour

    def readings(self) -> list[RoomReading]:
        out = []
        for b in self.cfg.rooms:
            if not b.entity:
                out.append(RoomReading(b.rule.key, None, 0))
                continue
            out.append(
                RoomReading(b.rule.key, self._float(b.entity), self.hass.last_changed_minutes(b.entity))
            )
        return out

    def aux_active(self) -> bool:
        e = self.cfg.aux_heater_entity
        if not e:
            return False
        s = self.hass.get_state(e)
        if s == "on":
            return True
        v = self._float(e)
        return v is not None and v > 50  # W

    # ---- huvudloop ----------------------------------------------------
    def tick(self) -> dict:
        now = self.hass.now()
        try:
            self._sample(now)
            if self.insights_day != now.date().isoformat():
                self.publish_insights()
        except Exception as err:  # Förbrukningen får aldrig stoppa styrningen.
            self.hass.log(f"Förbrukningsanalysen misslyckades: {err!r}", "WARNING")
        prices, start = self.prices_from_now()
        mode = get_mode(self.hass.get_state(self.cfg.mode_entity) or "balans")
        if not prices:
            self.hass.log("Inga elpriser – kör pumpens egna inställningar", "WARNING")
            self._set_offset(0.0, "inga elpriser just nu")
            self._publish_empty(mode)
            return {"offset": 0.0}

        hot_water = self._on(self.cfg.hot_water_permission_entity)
        plan = build_plan(
            prices, mode, start, self.cfg.settings, current_offset=self.applied_offset, hot_water=hot_water
        )
        self.last_plan = plan
        today = now.date().isoformat()
        if self.day != today:
            self.day = today
            self.day_codes = ["n"] * 24
        for h in plan.hours[: 24 - start]:
            self.day_codes[h.hour] = h.code.value
        readings = self.readings()
        outdoor = self._float(self.cfg.outdoor_entity)
        living = next((r.temperature for r in readings if r.key == self.cfg.rooms[0].rule.key), None)
        est = estimate(
            plan,
            base_setpoint=self.cfg.base_setpoint,
            start_temp=living,
            outdoor=outdoor if outdoor is not None else 0.0,
            model=self.cfg.house,
            tariff=self.cfg.tariff,
        )

        first = plan.hours[0]
        decision = apply_guard(
            first.offset,
            first.code,
            first.hour,
            mode,
            [b.rule for b in self.cfg.rooms],
            readings,
            aux_heater_active=self.aux_active(),
            settings=self.cfg.settings,
        )

        offset = max(-self.cfg.max_abs_offset, min(self.cfg.max_abs_offset, decision.offset))
        reason = "; ".join(decision.reasons) or first.reason
        status = self.status(now)
        if status != "aktiv":
            offset = 0.0
            reason = {"av": "styrningen är avstängd", "ångrad": "ångrad av familjen", "väntar": "väntar på godkännande"}[status]
        self._set_offset(offset, reason)
        self._basement(first.price_class.value)
        if today not in self.daily_saved and status == "aktiv":
            # Första aktiva planen för dygnet räknas. Beräknat, inte uppmätt.
            self.daily_saved[today] = round(est.saved_kr, 1)
            self._save_state()
        self._publish(plan, est, mode, status, decision.reasons)
        return {"offset": offset, "status": status, "codes": plan.codes}

    def status(self, now: datetime | None = None) -> str:
        now = now or self.hass.now()
        if not self._on(self.cfg.control_entity):
            return "av"
        if self.override_until and now < self.override_until:
            return "ångrad"
        if self._on(self.cfg.auto_permission_entity) or self.approved_day == now.date().isoformat():
            return "aktiv"
        return "väntar"

    # ---- åtgärder -----------------------------------------------------
    def approve_today(self) -> None:
        now = self.hass.now()
        self.approved_day = now.date().isoformat()
        self.journal.add(now, "Dagens värmeplan godkändes i panelen.", "Familjen, i panelen", kind="approve")
        self.tick()

    def undo(self, entry_id: str) -> bool:
        e = self.journal.get(entry_id)
        # Bara värmens egna rader: poolens ångras av poolstyrningen (samma dagbok).
        if not e or not e.can_undo or e.undone or e.kind not in ("offset", "heater"):
            return False
        now = self.hass.now()
        self.journal.mark_undone(entry_id)
        if e.kind == "offset":
            self.override_until = now + timedelta(hours=self.cfg.undo_hours)
            self._set_offset(0.0, "ångrad", log=False)
            self.journal.add(
                now,
                f"Ångrat. Värmen går på vanlig inställning de närmaste {self.cfg.undo_hours} timmarna.",
                "Familjen, i panelen",
                kind="undo",
            )
        elif e.kind == "heater" and self.cfg.basement_heater_switch:
            self.hass.call_service("switch", "turn_off", {"entity_id": self.cfg.basement_heater_switch})
            self.heater_on = False
            self.override_until = now + timedelta(hours=self.cfg.undo_hours)
            self.journal.add(now, "Ångrat. Elelementet i källaren är av.", "Familjen, i panelen", kind="undo")
        self._publish_journal()
        return True

    def shutdown(self) -> None:
        """Kallas när appen stoppas: lämna tillbaka pumpen till grundinställningen."""
        if self.applied_offset != 0.0:
            self._set_offset(0.0, "styrningen stoppades")
        if self.cfg.write.ready() and self.pump_offset != 0.0:
            self._write_pump(0.0)

    def _writes_allowed(self) -> bool:
        return self._on(self.cfg.write_entity) and self.cfg.write.ready()

    def _write_pump(self, offset: float) -> None:
        raw = self.cfg.write.raw_for(offset)
        self.hass.call_service(
            self.cfg.write.domain,
            self.cfg.write.service,
            {"hub": self.cfg.write.hub, "slave": self.cfg.write.slave, "address": self.cfg.write.address, "value": raw},
        )
        self.hass.log(
            f"Skrev {raw} till register {self.cfg.write.address} "
            f"(förskjutning {offset:+.1f}°, var {self.pump_offset:+.1f}°)"
        )
        self.pump_offset = offset

    def _sync_pump(self) -> None:
        """Se till att pumpen har rätt värde. Om skrivning slagits av medan en
        avvikelse ligger kvar i pumpen återställs grundvärdet direkt."""
        if not self.cfg.write.ready():
            return
        target = self.applied_offset if self._writes_allowed() else 0.0
        if target != self.pump_offset:
            self._write_pump(target)

    def _set_offset(self, offset: float, reason: str, log: bool = True) -> None:
        offset = round(offset * 2) / 2  # halva grader
        if offset == self.applied_offset:
            self._sync_pump()
            return
        old = self.applied_offset
        self.applied_offset = offset
        self._sync_pump()
        writes = self._writes_allowed()
        if log:
            text = change_text(old, offset, reason)
            if not writes:
                text = "Skuggläge: " + text[0].lower() + text[1:]
            self.journal.add(
                self.hass.now(),
                text,
                WHO if writes else WHO + " · skuggläge",
                kind="offset",
                can_undo=offset != 0.0,
                old=old,
                new=offset,
            )
            self._publish_journal()

    def _basement(self, price_class: str) -> None:
        sw = self.cfg.basement_heater_switch
        if not sw:
            return
        temp = self._float(self.cfg.basement_temp_entity)
        allowed = self._on(self.cfg.heater_permission_entity) and self.status() not in ("av", "ångrad")
        if not self.cfg.basement_heater_auto_on:
            self._basement_manual(sw, price_class, temp, allowed)
            return
        d = basement_heater(price_class, temp, self.cfg.basement_target, currently_on=self.heater_on, allowed=allowed)
        if d.on == self.heater_on:
            return
        self.hass.call_service("switch", "turn_on" if d.on else "turn_off", {"entity_id": sw})
        self.heater_on = d.on
        self.journal.add(
            self.hass.now(),
            ("Elelementet i källaren slogs på: " if d.on else "Elelementet i källaren slogs av: ") + d.reason + ".",
            WHO,
            kind="heater",
            can_undo=d.on,
        )
        self._publish_journal()

    def _basement_manual(self, sw: str, price_class: str, temp: float | None, allowed: bool) -> None:
        """Värmefläkt som familjen slår på själv. Hubben påminner och får bara slå av."""
        now = self.hass.now()
        is_on = self.hass.get_state(sw) == "on"
        target = self.cfg.basement_target
        if is_on and allowed and temp is not None and (temp >= target + 0.5 or price_class in ("dyr", "topp")):
            why = f"källaren har nått {temp:.1f}°".replace(".", ",") if temp >= target + 0.5 else "elen är dyr nu"
            self.hass.call_service("switch", "turn_off", {"entity_id": sw})
            self.journal.add(now, f"Fläkten i källaren slogs av: {why}. Sätt på den igen för hand om ni behöver.", WHO, kind="heater")
            self._publish_journal()
            return
        today = now.date().isoformat()
        if (
            not is_on
            and price_class == "billig"
            and temp is not None
            and temp <= target - 1
            and self.heater_hint_day != today
        ):
            self.heater_hint_day = today
            self.journal.add(
                now,
                f"Billig el nu och källaren är {temp:.1f}°. Sätt på fläkten om någon ska vara där. Den slås av automatiskt vid {target:.0f}°.".replace(".", ",", 1),
                WHO,
                kind="note",
            )
            self._publish_journal()

    # ---- förbrukning --------------------------------------------------
    def _counters(self) -> dict[str, float | None]:
        return {k: self._float(e) for k, e in (self.cfg.energy or {}).items()}

    def _sample(self, now: datetime) -> None:
        """Avsluta föregående timme när timmen bytts: mätarskillnader + temperaturer."""
        hour = now.replace(minute=0, second=0, microsecond=0)
        counters = self._counters()
        snap = self.snapshot
        if snap and snap.get("hour") != hour.isoformat():
            prev_hour = datetime.fromisoformat(snap["hour"])
            el = {}
            for k, v in counters.items():
                old = (snap.get("counters") or {}).get(k)
                d = v - old if (v is not None and old is not None) else None
                # Nollställd mätare eller lucka på flera timmar: hoppa över.
                el[k] = round(d, 3) if d is not None and 0 <= d < 15 and now - prev_hour < timedelta(hours=2) else None
            prices = self.today_prices()
            price = prices[prev_hour.hour] if prev_hour.date() == now.date() and prev_hour.hour < len(prices) else None
            rooms = {r.key: r.temperature for r in self.readings() if r.temperature is not None}
            x = Sample(
                t=prev_hour.isoformat(),
                price=price,
                outdoor=self._float(self.cfg.outdoor_entity),
                rooms=rooms,
                hw_temp=self._float(self.cfg.hw_temp_entity),
                **{k: el.get(k) for k in ("el_heat", "el_hw", "el_aux", "el_heater", "el_house")},
            )
            self.samples.append(x.__dict__.copy())
            self.samples = self.samples[-24 * 28 :]
        if not snap or snap.get("hour") != hour.isoformat():
            self.snapshot = {"hour": hour.isoformat(), "counters": counters}
            self._save_state()

    def _dismissed(self) -> list[str]:
        now = self.hass.now()
        out = []
        for k, a in self.answers.items():
            days = 60 if a.get("svar") == "gjort" else 30
            if now - datetime.fromisoformat(a["at"]) < timedelta(days=days):
                out.append(k)
        return out

    def publish_insights(self) -> dict:
        now = self.hass.now()
        self.insights_day = now.date().isoformat()
        res = analyze(
            [Sample.from_dict(d) for d in self.samples],
            [b.rule for b in self.cfg.rooms],
            tariff=self.cfg.tariff,
            settings=self.cfg.insights,
            dismissed=self._dismissed(),
        )
        attrs = {"friendly_name": "Claude Home förbrukning och förslag", **res.as_dict()}
        samples = [Sample.from_dict(d) for d in self.samples]
        attrs["done"] = [
            {"id": k, "title": a.get("title", k), "at": a["at"][:10], "effect": effect(samples, a["at"][:10], self.cfg.insights)}
            for k, a in self.answers.items()
            if a.get("svar") == "gjort"
        ][-10:]
        self.hass.set_entity(self.cfg.insights_entity, len(res.suggestions), attrs)
        return attrs

    def answer_insight(self, insight_id: str, svar: str, title: str = "") -> None:
        """Familjens svar: gjort (döljs 60 dygn, loggas) eller inte_nu (döljs 30 dygn)."""
        if svar not in ("gjort", "inte_nu"):
            return
        now = self.hass.now()
        self.answers[insight_id] = {"svar": svar, "at": now.isoformat(timespec="seconds"), "title": title}
        if svar == "gjort":
            self.journal.add(
                now,
                f"Gjort: {title or insight_id}. Hubben jämför förbrukningen före och efter.",
                "Familjen, i panelen",
                kind="note",
            )
            self._publish_journal()
        self._save_state()
        self.publish_insights()

    # ---- utdata till panelen -----------------------------------------
    def _publish(self, plan: Plan, est, mode, status: str, guard_reasons: list[str]) -> None:
        day_prices = plan.prices[: 24 - plan.start_hour] if plan.start_hour else plan.prices[:24]
        attrs = {
            "friendly_name": "Claude Home värmeplan",
            "mode": mode.key,
            "modes": [{"key": m.key, "label": m.label, "hint": m.hint} for m in MODES.values()],
            "status": status,
            "start_hour": plan.start_hour,
            "codes": plan.codes,
            "offsets": plan.offsets,
            "prices": [round(p, 1) for p in plan.prices],
            "today_prices": [round(p, 1) for p in day_prices],
            "day_codes": "".join(self.day_codes),
            "day_prices": [round(p, 1) for p in self.today_prices()][:24],
            "month_saved_kr": self.month_saved(),
            "hours": [h.as_dict() for h in plan.hours[:24]],
            "text": plan_text(plan, est, self.cfg.base_setpoint),
            "aria": plan_aria(plan),
            "low": low_text(est, plan),
            "cost_kr": round(est.cost_kr, 1),
            "baseline_kr": round(est.baseline_kr, 1),
            "saved_kr": round(est.saved_kr, 1),
            "applied_offset": self.applied_offset,
            "writes_to_pump": self._writes_allowed(),
            "pump_offset": self.pump_offset,
            "guard": guard_reasons,
            "rooms": [
                {"key": b.rule.key, "name": b.rule.name, "rule": b.rule.describe(mode), "entity": b.entity}
                for b in self.cfg.rooms
            ],
        }
        self.hass.set_entity(self.cfg.plan_entity, f"{self.applied_offset:+.1f}", attrs)

    def month_saved(self) -> float:
        month = self.hass.now().strftime("%Y-%m")
        return round(sum(v for k, v in self.daily_saved.items() if k.startswith(month)), 1)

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
        # Behåll bara ett år bakåt.
        keep = sorted(self.daily_saved)[-400:]
        self.daily_saved = {k: self.daily_saved[k] for k in keep}
        self.state_path.parent.mkdir(parents=True, exist_ok=True)
        state = {
            "daily_saved": self.daily_saved,
            "samples": self.samples,
            "snapshot": self.snapshot,
            "answers": self.answers,
        }
        self.state_path.write_text(json.dumps(state, ensure_ascii=False), encoding="utf-8")

    def _publish_empty(self, mode) -> None:
        self.hass.set_entity(
            self.cfg.plan_entity,
            "+0.0",
            {"mode": mode.key, "status": "inga priser", "codes": "", "text": "Elpriserna saknas just nu. Pumpen går på sina egna inställningar."},
        )

    def _publish_journal(self) -> None:
        today = self.hass.now().date().isoformat()
        entries = [e.as_panel() for e in self.journal.for_day(today)][-40:]
        self.hass.set_entity(
            self.cfg.journal_entity,
            len(entries),
            {"friendly_name": "Claude Home dagbok", "entries": entries},
        )
