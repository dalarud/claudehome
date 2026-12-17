from datetime import datetime, timedelta

from heatplan.insights import InsightSettings, Sample, analyze, hot_water_profile
from heatplan.models import DEFAULT_ROOMS


def _days(n, room=22.5, hw=None, aux=0.0, price=None, house=None):
    """n dygn timvärden. Varmvatten: tappning 06–08, laddning 17–19."""
    out = []
    t0 = datetime(2026, 12, 1)
    temp = 55.0
    for i in range(n * 24):
        t = t0 + timedelta(hours=i)
        h = t.hour
        el_hw = 0.0
        if hw is None:
            if h in (6, 7):
                temp -= 5
            if h in (17, 18):
                temp = min(55.0, temp + 5)
                el_hw = 1.0
        else:
            temp = hw
        p = price(h) if price else (300 if 17 <= h < 20 else 100)
        out.append(
            Sample(
                t=t.isoformat(),
                price=p,
                outdoor=0.0,
                rooms={"vardagsrum": room, "sovrum": room, "barnens_rum": room, "kallare": 16.0},
                hw_temp=temp,
                el_heat=1.0,
                el_hw=el_hw,
                el_aux=aux if h == 7 else 0.0,
                el_house=house,
            )
        )
    return out


def test_learning_first_week():
    r = analyze(_days(3), DEFAULT_ROOMS)
    assert r.learning and r.days == 3 and not r.suggestions
    assert "3 av 7" in r.text


def test_hot_water_profile_finds_morning_draw():
    prof = hot_water_profile(_days(7), InsightSettings())
    assert prof[6] > 0.9 and prof[7] > 0.9
    assert prof[17] == 0 and prof[12] == 0


def test_suggests_lower_heat_and_hot_water_block():
    r = analyze(_days(14), DEFAULT_ROOMS)
    ids = [s.id for s in r.suggestions]
    assert "rum-sank-1,5" in ids
    assert any(i.startswith("vv-sparr-17") for i in ids)
    sank = next(s for s in r.suggestions if s.id == "rum-sank-1,5")
    assert sank.kwh_year and sank.kwh_year > 0
    assert ids[-1] == "mat-huset"  # mätförslag sist
    assert r.summary["hw_peak_hours"] == [6, 7]


def test_hard_limit_room_restricts_lowering():
    s = _days(14, room=21.2)
    for x in s:
        x.rooms["vardagsrum"] = 23.0
    r = analyze(s, DEFAULT_ROOMS)
    ids = [x.id for x in r.suggestions]
    assert not any(i.startswith("rum-sank") for i in ids)
    assert "rum-jamna-vardagsrum" in ids


def test_aux_warning_first_and_dismissed_hidden():
    r = analyze(_days(14, aux=1.0), DEFAULT_ROOMS, dismissed=["mat-huset"])
    assert r.suggestions[0].id == "elpatron"
    assert "mat-huset" not in [x.id for x in r.suggestions]


def test_hot_water_temperature_and_baseload():
    r = analyze(_days(14, hw=58.0, house=1.6), DEFAULT_ROOMS)
    ids = [x.id for x in r.suggestions]
    assert "vv-temp" not in ids  # ingen varmvattenel uppmätt → inget att räkna på
    s = _days(14, house=1.6)
    for x in s:
        x.hw_temp = (x.hw_temp or 0) + 10
    r = analyze(s, DEFAULT_ROOMS)
    ids = [x.id for x in r.suggestions]
    assert "vv-temp" in ids
    assert "standby" in ids  # 1,6 kWh − 1 kWh värme = 600 W på natten


def test_dict_roundtrip():
    s = _days(1)[0]
    from dataclasses import asdict
    assert Sample.from_dict({**asdict(s), "okänd": 1}) == s


# ---------- kontrollern ----------

from heatplan.controller import Config, Controller, WriteTarget  # noqa: E402
from heatplan.journal import Journal  # noqa: E402

DESIGN = [42, 38, 35, 34, 36, 52, 118, 186, 174, 132, 108, 96, 90, 88, 94, 120, 210, 318, 342, 296, 184, 122, 86, 64]


class FakeHass:
    def __init__(self, now):
        self.t, self.states, self.attrs, self.entities, self.calls, self.logs = now, {}, {}, {}, [], []

    def now(self):
        return self.t

    def get_state(self, e):
        return self.states.get(e)

    def get_attributes(self, e):
        return self.attrs.get(e, {})

    def last_changed_minutes(self, e):
        return 5.0

    def set_entity(self, e, state, attributes):
        self.entities[e] = (state, attributes)

    def call_service(self, domain, service, data):
        self.calls.append((domain, service, data))

    def log(self, m, level="INFO"):
        self.logs.append(m)


def _ctrl(hour=3, **kw):
    h = FakeHass(datetime(2026, 12, 12, hour, 1))
    cfg = Config(outdoor_entity="sensor.ute", write=WriteTarget(address=999, baseline_raw=2200), **kw)
    cfg.rooms[0].entity = "sensor.vardagsrum"
    h.attrs[cfg.price_entity] = {"today": DESIGN, "tomorrow": []}
    h.states.update({cfg.mode_entity: "Balans", cfg.control_entity: "on", "sensor.ute": "-2", "sensor.vardagsrum": "21.3"})
    return h, Controller(h, cfg, Journal())


def test_controller_samples_counter_differences_per_hour():
    h, c = _ctrl(energy={"el_heat": "sensor.vp_varme", "el_hw": "sensor.vp_vv"}, hw_temp_entity="sensor.vv")
    h.states.update({"sensor.vp_varme": "100.0", "sensor.vp_vv": "50.0", "sensor.vv": "52"})
    c.tick()
    h.t = datetime(2026, 12, 12, 3, 40)
    h.states["sensor.vp_varme"] = "100.8"
    c.tick()  # samma timme: inget nytt värde
    assert c.samples == []
    h.t = datetime(2026, 12, 12, 4, 0, 30)
    h.states.update({"sensor.vp_varme": "101.2", "sensor.vp_vv": "50.5", "sensor.vv": "49"})
    c.tick()
    assert len(c.samples) == 1
    x = c.samples[0]
    assert x["t"] == "2026-12-12T03:00:00" and x["el_heat"] == 1.2 and x["el_hw"] == 0.5
    assert x["price"] == 34 and x["hw_temp"] == 49 and x["rooms"]["vardagsrum"] == 21.3
    _, attrs = h.entities["sensor.claude_home_forslag"]
    assert attrs["learning"] is True


def test_controller_answer_hides_suggestion_and_logs():
    h, c = _ctrl()
    c.samples = [x.__dict__ for x in _days(14)]
    c.publish_insights()
    first = h.entities["sensor.claude_home_forslag"][1]["suggestions"][0]
    c.answer_insight(first["id"], "gjort", first["title"])
    ids = [s["id"] for s in h.entities["sensor.claude_home_forslag"][1]["suggestions"]]
    assert first["id"] not in ids
    assert h.entities["sensor.claude_home_forslag"][1]["done"][0]["title"] == first["title"]
    assert "Gjort:" in h.entities["sensor.claude_home_dagbok"][1]["entries"][-1]["text"]


def test_fan_heater_is_never_switched_on():
    h, c = _ctrl(hour=3, basement_heater_switch="switch.flakt", basement_temp_entity="sensor.kallare", heater_permission_entity="input_boolean.p")
    h.states.update({"switch.flakt": "off", "sensor.kallare": "15.5", "input_boolean.p": "on"})
    c.tick()
    assert not any(call[1] == "turn_on" for call in h.calls)
    assert "Sätt på fläkten" in h.entities["sensor.claude_home_dagbok"][1]["entries"][-1]["text"]
    # Påslagen för hand och målet nått: slås av.
    h.states.update({"switch.flakt": "on", "sensor.kallare": "18.6"})
    h.t += timedelta(minutes=10)
    c.tick()
    assert ("switch", "turn_off", {"entity_id": "switch.flakt"}) in h.calls
