from datetime import datetime, timedelta, timezone

from heatplan.journal import Journal
from poolplan.controller import PoolConfig, PoolController

DEMO = [42, 38, 35, 34, 36, 52, 118, 186, 174, 132, 108, 96, 90, 88, 94, 120, 210, 318, 342, 296, 184, 122, 86, 64]
TZ = timezone(timedelta(hours=2))


class FakeHass:
    def __init__(self, now):
        self.t = now
        self.states = {
            "input_boolean.claude_home_poolstyrning": "on",
            "input_boolean.claude_home_pool_skriv": "on",
            "input_boolean.claude_home_pool_oppen": "on",
            "input_boolean.claude_home_pool_vinterstangd": "off",
            "sensor.thermia_outdoor_temperature": "18",
            "sensor.pool_vatten": "20",
            "switch.poolpump": "off",
            "sensor.poolpump_w": "0",
        }
        self.attrs = {"sensor.claude_home_elpris": {"today": DEMO}}
        self.calls = []
        self.set = {}

    def now(self):
        return self.t

    def get_state(self, e):
        return self.states.get(e)

    def get_attributes(self, e):
        return self.attrs.get(e, {})

    def last_changed_minutes(self, e):
        return 0

    def set_entity(self, e, state, attrs):
        self.set[e] = (state, attrs)

    def call_service(self, domain, service, data):
        self.calls.append((domain, service, data["entity_id"]))
        self.states[data["entity_id"]] = "on" if service == "turn_on" else "off"

    def log(self, m, level="INFO"):
        pass


def ctrl(tmp_path, verified=False, hour=0):
    h = FakeHass(datetime(2027, 7, 10, hour, 0, 30, tzinfo=TZ))
    cfg = PoolConfig(switch_entity="switch.poolpump", power_entity="sensor.poolpump_w", water_temp_entity="sensor.pool_vatten", verified=verified)
    return h, PoolController(h, cfg, Journal(tmp_path / "dagbok.json"), tmp_path / "pool.json")


def test_skuggläge_rör_inte_brytaren_men_loggar(tmp_path):
    h, c = ctrl(tmp_path)
    r = c.tick()
    assert r["status"] == "skuggläge" and r["want"] is True  # natten är billig
    assert h.calls == []
    e = c.journal.entries[-1]
    assert e.text.startswith("Skuggläge: poolpumpen skulle ha startat") and e.can_undo
    assert h.set["sensor.claude_home_poolplan"][1]["text"].startswith("Skuggläge:")


def test_verifierad_slar_brytaren_raknar_timmar_och_varnar(tmp_path):
    h, c = ctrl(tmp_path, verified=True)
    c.tick()
    assert h.calls == [("switch", "turn_on", "switch.poolpump")]
    # Tre timmar senare: tre timmar har gått med pumpen på.
    h.t += timedelta(hours=3)
    c.tick()
    assert c.ran_today == 3
    # Pumpen drar ingen ström: en varning, en gång per dag.
    assert any("motorskyddet" in e.text for e in c.journal.entries)
    n = sum("motorskyddet" in e.text for e in c.journal.entries)
    h.t += timedelta(hours=1)
    c.tick()
    assert sum("motorskyddet" in e.text for e in c.journal.entries) == n


def test_angra_haller_brytaren_en_stund(tmp_path):
    h, c = ctrl(tmp_path, verified=True)
    c.tick()
    start = next(e for e in reversed(c.journal.entries) if e.kind == "pool")
    assert c.undo(start.id)
    assert h.states["switch.poolpump"] == "off"
    h.t += timedelta(hours=1)
    c.tick()
    assert h.states["switch.poolpump"] == "off"  # ångrat i tre timmar
    h.t += timedelta(hours=3)
    c.tick()
    assert h.states["switch.poolpump"] == "on"


def test_vintern_vilar_och_varmens_angra_ror_inte_poolens_rader(tmp_path):
    h, c = ctrl(tmp_path, verified=True)
    h.t = datetime(2027, 1, 10, 3, 0, 30, tzinfo=TZ)
    h.states["input_boolean.claude_home_pool_oppen"] = "off"
    h.states["sensor.thermia_outdoor_temperature"] = "3"
    r = c.tick()
    assert r["plan"].kind == "vila" and h.calls == []
    # Frost och poolen inte vinterstängd: pumpen går.
    h.states["sensor.thermia_outdoor_temperature"] = "-5"
    h.t += timedelta(hours=1)
    c.tick()
    assert h.states["switch.poolpump"] == "on"
    e = c.journal.entries[-1]
    assert "fryser" in e.text and not e.can_undo


def test_termometern_tappar_kontakt_och_orimliga_varden(tmp_path):
    h, c = ctrl(tmp_path)
    c.cfg.water_battery_entity = "sensor.pool_batteri"
    h.states["sensor.pool_vatten"] = "26"
    r = c.tick()
    assert r["plan"].water_temp == 26 and r["plan"].need == 12
    # Kontakten tappas: senaste värdet gäller en stund.
    h.states["sensor.pool_vatten"] = "unavailable"
    h.t += timedelta(hours=2)
    assert c.tick()["plan"].water_temp == 26
    # Sonden i luften en kall natt: orimligt, besked, senaste värdet gäller.
    h.states["sensor.pool_vatten"] = "-3"
    h.t += timedelta(hours=1)
    assert c.tick()["plan"].water_temp == 26
    assert any("inte kan stämma" in e.text for e in c.journal.entries)
    # Efter 12 timmar utan rimligt värde räknas med 20°.
    h.states["sensor.pool_vatten"] = "unavailable"
    h.t += timedelta(hours=12)
    assert c.tick()["plan"].water_temp is None
    # Lågt batteri: ett besked per vecka.
    h.states["sensor.pool_batteri"] = "9"
    c.tick(); h.t += timedelta(hours=1); c.tick()
    assert sum("Batteriet i pooltermometern" in e.text for e in c.journal.entries) == 1
