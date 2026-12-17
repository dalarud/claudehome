"""AppDaemon-app för Claude Homes värmestyrning.

Tunt skal runt `heatplan.controller.Controller`. All logik finns i paketet
`heatplan` (i repots rot) och testas där. Kopiera in paketet med
`ha/tools/deploy_appdaemon.sh` innan appen startas.

Varför AppDaemon och inte en egen integration eller pyscript?
- Vanlig Python som går att testa utan HA (se tests/).
- Körs i en egen process: ett fel här kan inte fälla Home Assistant.
- Om appen stoppas återställs pumpen (terminate → shutdown).
"""

from __future__ import annotations

import datetime as dt

import appdaemon.plugins.hass.hassapi as hass

from heatplan.controller import Config, Controller
from heatplan.journal import Journal


class _Port:
    """Översätter kontrollerns HassPort till AppDaemons API."""

    def __init__(self, app: hass.Hass):
        self.app = app

    def now(self) -> dt.datetime:
        return self.app.datetime()

    def get_state(self, entity_id: str):
        return self.app.get_state(entity_id)

    def get_attributes(self, entity_id: str) -> dict:
        full = self.app.get_state(entity_id, attribute="all") or {}
        return full.get("attributes", {}) or {}

    def last_changed_minutes(self, entity_id: str) -> float:
        full = self.app.get_state(entity_id, attribute="all") or {}
        # last_reported uppdateras även när värdet är oförändrat (HA 2024.3+)
        ts = full.get("last_reported") or full.get("last_updated") or full.get("last_changed")
        if not ts:
            return 1e9
        changed = dt.datetime.fromisoformat(ts.replace("Z", "+00:00"))
        now = dt.datetime.now(dt.timezone.utc)
        return (now - changed).total_seconds() / 60

    def set_entity(self, entity_id: str, state, attributes: dict) -> None:
        self.app.set_state(entity_id, state=state, attributes=attributes, replace=True)

    def call_service(self, domain: str, service: str, data: dict) -> None:
        self.app.call_service(f"{domain}/{service}", **data)

    def log(self, message: str, level: str = "INFO") -> None:
        self.app.log(message, level=level)


class Varmestyrning(hass.Hass):
    def initialize(self):
        cfg = Config.from_dict(self.args.get("config", {}))
        journal = Journal(self.args.get("journal_path", "/config/claude_home/dagbok.json"))
        state_path = self.args.get("state_path", "/config/claude_home/varmestyrning.json")
        self.ctrl = Controller(_Port(self), cfg, journal, state_path)
        self._pending = None

        # Varje timme, strax efter att timpriset bytts.
        self.run_hourly(self._tick, dt.time(0, 0, 30))
        self.run_in(self._tick, 15)

        watched = [
            cfg.mode_entity,
            cfg.control_entity,
            cfg.write_entity,
            cfg.auto_permission_entity,
            cfg.hot_water_permission_entity,
            cfg.heater_permission_entity,
            cfg.price_entity,
        ]
        for e in watched:
            self.listen_state(self._changed, e)
        # Rum med hårda gränser: reagera direkt, inte först vid nästa hel timme.
        for b in cfg.rooms:
            if b.entity and (b.rule.hard_min is not None):
                self.listen_state(self._changed, b.entity)
        if cfg.aux_heater_entity:
            self.listen_state(self._changed, cfg.aux_heater_entity)

        self.listen_event(self._on_undo, "claude_home_undo")
        self.listen_event(self._on_approve, "claude_home_plan_approve")
        self.listen_event(self._on_note, "claude_home_dagbok")
        self.listen_event(self._on_insight, "claude_home_insikt")
        self.log("Värmestyrningen startad")

    def terminate(self):
        try:
            self.ctrl.shutdown()
        finally:
            self.log("Värmestyrningen stoppad, pumpen på grundinställning")

    # Samla ihop snabba ändringar till en körning.
    def _changed(self, entity, attribute, old, new, kwargs):
        if old == new:
            return
        if self._pending:
            self.cancel_timer(self._pending)
        self._pending = self.run_in(self._tick, 5)

    def _tick(self, kwargs):
        self._pending = None
        try:
            self.ctrl.tick()
        except Exception as err:  # Fail-safe: återställ och logga, krascha inte.
            self.log(f"Fel i värmestyrningen: {err!r}", level="ERROR")
            try:
                self.ctrl._set_offset(0.0, "ett fel uppstod i styrningen")
            except Exception as err2:
                self.log(f"Kunde inte återställa: {err2!r}", level="ERROR")

    def _on_undo(self, event_name, data, kwargs):
        entry_id = (data or {}).get("id")
        if entry_id:
            self.ctrl.undo(str(entry_id))

    def _on_approve(self, event_name, data, kwargs):
        self.ctrl.approve_today()

    def _on_insight(self, event_name, data, kwargs):
        """Svar på ett förbrukningsförslag: event claude_home_insikt {id, svar: gjort|inte_nu, titel}."""
        data = data or {}
        if data.get("id"):
            self.ctrl.answer_insight(str(data["id"]), str(data.get("svar", "")), str(data.get("titel", "")))

    def _on_note(self, event_name, data, kwargs):
        """Andra automationer kan skriva i dagboken: event claude_home_dagbok {text, who}."""
        data = data or {}
        text = data.get("text")
        if not text:
            return
        self.ctrl.journal.add(self.datetime(), str(text), str(data.get("who", "Home Assistant")), kind="note")
        self.ctrl._publish_journal()
