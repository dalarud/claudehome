from datetime import datetime, timedelta

import pytest

from heatplan import MODES, Code, PriceClass, RoomReading, Settings, build_plan, classify, estimate
from heatplan.controller import Config, Controller, WriteTarget, parse_prices
from heatplan.explain import plan_text
from heatplan.guard import apply_guard, basement_heater
from heatplan.journal import Journal
from heatplan.models import DEFAULT_ROOMS, fmt_deg, get_mode
from heatplan.prices import hourly_from_quarters, percentile
from heatplan.thermal import predict_temperatures

# Priserna i designens Värme-vy (öre/kWh, 12 dec)
DESIGN = [42, 38, 35, 34, 36, 52, 118, 186, 174, 132, 108, 96, 90, 88, 94, 120, 210, 318, 342, 296, 184, 122, 86, 64]


# ---------- priser ----------

def test_percentile():
    assert percentile([1, 2, 3, 4, 5], 0.5) == 3
    assert percentile([10], 0.9) == 10


def test_classify_design_day():
    c = classify(DESIGN)
    assert c[18] == PriceClass.TOPP  # 342
    assert c[17] == PriceClass.TOPP  # 318
    assert c[3] == PriceClass.BILLIG  # 34
    assert c[12] in (PriceClass.NORMAL, PriceClass.BILLIG)


def test_quarters_to_hours():
    assert hourly_from_quarters([1, 2, 3, 4, 10, 10, 10, 10]) == [2.5, 10]
    with pytest.raises(ValueError):
        hourly_from_quarters([1, 2, 3])


def test_parse_prices_units_and_quarters():
    assert parse_prices([{"value": 1.2}, {"value": 0.5}], "sek") == [120, 50]
    assert len(parse_prices(list(range(96)))) == 24
    assert parse_prices(None) == []


# ---------- planen ----------

@pytest.mark.parametrize("key", list(MODES))
def test_plan_respects_mode_limits(key):
    mode = MODES[key]
    plan = build_plan(DESIGN, mode)
    assert len(plan.codes) == 24
    assert min(plan.offsets) >= -mode.max_drop
    for a, b in plan.save_blocks():
        assert b - a <= mode.max_hours
    if mode.max_drop == 0:
        assert Code.SAVE.value not in plan.codes


def test_balans_saves_at_evening_peak_and_preheats_before():
    plan = build_plan(DESIGN, MODES["balans"])
    assert plan.codes[17:20] == "sss"
    assert "p" in plan.codes[13:17]
    # Varmvatten i nattens billigaste timmar
    assert "vvv" in plan.codes[:7]


def test_ramp_limits_increases():
    s = Settings()
    for key in MODES:
        offs = build_plan(DESIGN, MODES[key]).offsets
        prev = 0.0
        for o in offs:
            assert o - prev <= s.ramp_per_hour + 1e-9, (key, offs)
            prev = o


def test_ramp_from_current_offset():
    plan = build_plan(DESIGN[12:], MODES["balans"], start_hour=12, current_offset=-1.0)
    assert plan.offsets[0] <= -0.5


def test_flat_day_does_nothing_but_hot_water():
    plan = build_plan([100.0] * 24, MODES["sparsam"])
    assert plan.flat_day
    assert set(plan.codes) <= {"n", "v"}
    assert all(o == 0 for o in plan.offsets)


def test_cheap_day_does_not_cost_comfort():
    cheap = [p * 0.3 for p in DESIGN]  # topp ~100 öre
    plan = build_plan(cheap, MODES["sparsam"])
    assert "s" not in plan.codes


def test_no_hot_water_when_disabled():
    plan = build_plan(DESIGN, MODES["balans"], hot_water=False)
    assert "v" not in plan.codes


def test_plan_over_two_days_starting_midday():
    prices = DESIGN[13:] + DESIGN
    plan = build_plan(prices, MODES["balans"], start_hour=13)
    assert plan.hours[0].hour == 13
    assert plan.hours[11].hour == 0
    assert len(plan.save_blocks()) >= 1


def test_unknown_mode_falls_back_to_komfort():
    assert get_mode("turbo").key == "komfort"
    assert get_mode("Balans").key == "balans"


# ---------- vakten ----------

def _readings(**temps):
    return [RoomReading(k, v, 5) for k, v in temps.items()]


def test_guard_aborts_when_children_room_near_limit():
    d = apply_guard(-1.0, Code.SAVE, 18, MODES["balans"], DEFAULT_ROOMS,
                    _readings(vardagsrum=20.8, sovrum=20.5, barnens_rum=20.2))
    assert d.aborted and d.offset == 0
    assert "Barnens rum" in d.reasons[0]


def test_guard_aborts_when_hard_min_room_unknown():
    d = apply_guard(-1.0, Code.SAVE, 18, MODES["balans"], DEFAULT_ROOMS,
                    [RoomReading("vardagsrum", 21, 5), RoomReading("barnens_rum", None, 5)])
    assert d.aborted


def test_guard_aborts_when_stale():
    d = apply_guard(-1.0, Code.SAVE, 18, MODES["balans"], DEFAULT_ROOMS,
                    [RoomReading("vardagsrum", 21, 5), RoomReading("barnens_rum", 21, 500)])
    assert d.aborted


def test_guard_allows_saving_when_warm():
    d = apply_guard(-1.0, Code.SAVE, 18, MODES["balans"], DEFAULT_ROOMS,
                    _readings(vardagsrum=21.2, sovrum=21, barnens_rum=21.1))
    assert not d.aborted and d.offset == -1.0


def test_guard_aborts_below_mode_floor():
    d = apply_guard(-1.0, Code.SAVE, 18, MODES["balans"], DEFAULT_ROOMS,
                    _readings(vardagsrum=19.4, sovrum=21, barnens_rum=21.5))
    assert d.aborted


def test_guard_stops_preheat_when_aux_heater_runs():
    d = apply_guard(1.0, Code.PREHEAT, 14, MODES["balans"], DEFAULT_ROOMS,
                    _readings(vardagsrum=21), aux_heater_active=True)
    assert d.offset == 0


def test_basement_heater_only_cheap_hours():
    assert basement_heater("billig", 16.0).on
    assert not basement_heater("dyr", 16.0).on
    assert not basement_heater("billig", 18.2).on
    assert not basement_heater("billig", 16.0, allowed=False).on
    assert not basement_heater("billig", None).on
    # hysteres
    assert not basement_heater("billig", 17.8).on
    assert basement_heater("billig", 17.8, currently_on=True).on


# ---------- modell och besparing ----------

def test_house_cools_slowly_and_heats_limited():
    t = predict_temperatures(21, [20] * 3, -2)
    assert 20 <= t[0] < 21 and t[-1] >= 20
    t = predict_temperatures(19, [21] * 4, -2)
    assert t[0] == pytest.approx(19.7)
    assert t[-1] == 21


def test_estimate_saves_money_on_design_day():
    for key in ("komfort", "balans", "sparsam"):
        plan = build_plan(DESIGN, MODES[key])
        est = estimate(plan)
        assert est.saved_kr > 0, key
        assert est.min_temp >= 21 - MODES[key].max_drop - 1e-9


def test_plan_text_swedish():
    plan = build_plan(DESIGN, MODES["balans"])
    t = plan_text(plan, estimate(plan))
    assert "kr/kWh" in t and "Barnens rum" in t
    assert "Jag håller 21°" in plan_text(build_plan(DESIGN, MODES["komfort"]), estimate(build_plan(DESIGN, MODES["komfort"])))
    assert fmt_deg(20.5) == "20,5°" and fmt_deg(-2) == "−2°"


# ---------- kontrollern ----------

class FakeHass:
    def __init__(self, now):
        self.t = now
        self.states = {}
        self.attrs = {}
        self.entities = {}
        self.calls = []
        self.logs = []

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


def _setup(hour=17, write=False, verified=False, auto=True):
    h = FakeHass(datetime(2026, 12, 12, hour, 1))
    cfg = Config(
        outdoor_entity="sensor.ute",
        write=WriteTarget(address=999, baseline_raw=2200, verified=verified),
    )
    cfg.rooms[0].entity = "sensor.vardagsrum"
    cfg.rooms[2].entity = "sensor.barn"
    h.attrs[cfg.price_entity] = {"today": DESIGN, "tomorrow": []}
    h.states.update({
        cfg.mode_entity: "Balans",
        cfg.control_entity: "on",
        cfg.auto_permission_entity: "on" if auto else "off",
        cfg.write_entity: "on" if write else "off",
        "sensor.ute": "-2",
        "sensor.vardagsrum": "21.3",
        "sensor.barn": "21.4",
    })
    return h, Controller(h, cfg, Journal())


def test_controller_shadow_mode_never_writes():
    h, c = _setup(write=True, verified=False)
    r = c.tick()
    assert r["offset"] == -1.0
    assert h.calls == []
    state, attrs = h.entities["sensor.claude_home_varmeplan"]
    assert attrs["writes_to_pump"] is False
    assert attrs["codes"].startswith("sss")
    entries = h.entities["sensor.claude_home_dagbok"][1]["entries"]
    assert entries[-1]["text"].startswith("Skuggläge")
    assert entries[-1]["canUndo"]


def test_controller_writes_only_when_verified_and_enabled():
    h, c = _setup(write=True, verified=True)
    c.tick()
    assert h.calls == [("modbus", "write_register", {"hub": "thermia", "slave": 1, "address": 999, "value": 2100})]


def test_controller_restores_pump_when_writing_disabled():
    h, c = _setup(write=True, verified=True)
    c.tick()
    h.states[c.cfg.write_entity] = "off"
    h.t += timedelta(minutes=5)
    c.tick()
    assert h.calls[-1][2]["value"] == 2200


def test_controller_waits_for_approval_without_permission():
    h, c = _setup(auto=False)
    r = c.tick()
    assert r["status"] == "väntar" and r["offset"] == 0
    c.approve_today()
    assert c.applied_offset == -1.0


def test_controller_guard_protects_children():
    h, c = _setup()
    h.states["sensor.barn"] = "20.1"
    r = c.tick()
    assert r["offset"] == 0
    assert h.entities["sensor.claude_home_varmeplan"][1]["guard"]


def test_controller_undo():
    h, c = _setup(write=True, verified=True)
    c.tick()
    entry = c.journal.entries[-1]
    assert c.undo(entry.id)
    assert c.applied_offset == 0 and h.calls[-1][2]["value"] == 2200
    h.t += timedelta(minutes=30)
    assert c.tick()["status"] == "ångrad"
    h.t += timedelta(hours=4)
    assert c.tick()["status"] == "aktiv"
    assert not c.undo(entry.id)  # redan ångrad


def test_controller_without_prices_falls_back():
    h, c = _setup()
    h.attrs[c.cfg.price_entity] = {}
    assert c.tick()["offset"] == 0.0


def test_controller_shutdown_restores():
    h, c = _setup(write=True, verified=True)
    c.tick()
    c.shutdown()
    assert h.calls[-1][2]["value"] == 2200


def test_config_from_dict():
    cfg = Config.from_dict({
        "price_unit": "sek",
        "rooms": [{"key": "barn", "name": "Barnens rum", "entity": "sensor.x", "target": 21, "hard_min": 20}],
        "write": {"address": 5, "baseline_raw": 22, "raw_per_degree": 1, "verified": True},
        "settings": {"hot_water_window": [1, 5]},
    })
    assert cfg.price_unit == "sek" and cfg.rooms[0].rule.hard_min == 20
    assert cfg.write.ready() and cfg.write.raw_for(-1) == 21
    assert cfg.settings.hot_water_window == (1, 5)


def test_journal_persists(tmp_path):
    p = tmp_path / "dagbok.json"
    j = Journal(p)
    e = j.add(datetime(2026, 12, 12, 7, 0), "Test", "Claude", can_undo=True)
    j2 = Journal(p)
    assert j2.get(e.id).text == "Test"
    assert j2.for_day("2026-12-12")[0].as_panel()["t"] == "07:00"


def test_controller_publishes_whole_day_and_month(tmp_path):
    h, c = _setup(hour=17)
    c.state_path = tmp_path / "s.json"
    c.tick()
    attrs = h.entities["sensor.claude_home_varmeplan"][1]
    assert len(attrs["day_codes"]) == 24 and attrs["day_codes"][17:20] == "sss"
    assert len(attrs["day_prices"]) == 24
    assert attrs["month_saved_kr"] > 0
    assert (tmp_path / "s.json").exists()


def test_plan_text_says_tomorrow_for_tomorrows_peak():
    from heatplan import MODES, build_plan
    from heatplan.explain import plan_text

    today = [100.0] * 12  # kl 12–23, jämnt
    tomorrow = [40.0] * 6 + [100.0] * 10 + [320.0, 340.0, 330.0] + [100.0] * 5
    plan = build_plan(today + tomorrow, MODES["balans"], start_hour=12)
    text = plan_text(plan)
    assert "i morgon kväll 16–19" in text
