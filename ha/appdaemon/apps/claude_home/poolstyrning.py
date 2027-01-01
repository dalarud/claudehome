"""AppDaemon-app för poolens cirkulationspump. Tunt skal runt `poolplan.controller`.

Kopiera in paketen `heatplan` och `poolplan` med `ha/tools/deploy_appdaemon.sh`.
Se docs/09-pool.md.
"""

from __future__ import annotations

import datetime as dt

import appdaemon.plugins.hass.hassapi as hass

from heatplan.journal import Journal
from poolplan.controller import PoolConfig, PoolController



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


class Poolstyrning(hass.Hass):
    def initialize(self):
        cfg = PoolConfig.from_dict(self.args.get("config", {}))
        journal = Journal(self.args.get("journal_path", "/config/claude_home/dagbok.json"))
        self.ctrl = PoolController(_Port(self), cfg, journal, self.args.get("state_path", "/config/claude_home/pool.json"))
        self._pending = None
        # Strax efter värmen, så att de två inte skriver i dagboken samtidigt.
        self.run_hourly(self._tick, dt.time(0, 1, 0))
        self.run_in(self._tick, 20)
        for e in (cfg.control_entity, cfg.write_entity, cfg.open_entity, cfg.winterized_entity, cfg.extra_entity, cfg.outdoor_entity):
            if e:
                self.listen_state(self._changed, e)
        self.listen_event(self._on_undo, "claude_home_undo")
        self.log("Poolstyrningen startad" + ("" if cfg.verified else " i skuggläge"))

    def terminate(self):
        self.ctrl.shutdown()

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
        except Exception as err:  # Fail-safe: brytaren följer sitt eget schema.
            self.log(f"Fel i poolstyrningen: {err!r}", level="ERROR")

    def _on_undo(self, event_name, data, kwargs):
        entry_id = (data or {}).get("id")
        if entry_id:
            self.ctrl.undo(str(entry_id))
