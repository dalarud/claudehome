from poolplan import PoolSettings, build_pool_plan, in_season, need_hours
from poolplan.planner import ranges

DEMO = [42, 38, 35, 34, 36, 52, 118, 186, 174, 132, 108, 96, 90, 88, 94, 120, 210, 318, 342, 296, 184, 122, 86, 64]
S = PoolSettings()


def blocks(plan):
    return ranges(plan.hours)


def test_sasongen_och_behovet():
    assert in_season("05-15") and in_season("07-01") and in_season("09-15")
    assert not in_season("05-14") and not in_season("12-24")
    assert need_hours(None) == 10  # 20° / 2
    assert need_hours(12) == 6
    assert need_hours(5) == 4  # minst 4
    assert need_hours(30) == 12  # högst 12
    assert need_hours(20, extra=4) == 14


def test_vinter_vilar_och_fryser_inte():
    vila = build_pool_plan(DEMO, 0, "01-10", outdoor=3)
    assert vila.kind == "vila" and vila.planned == 0
    assert "15/5" in vila.text
    frost = build_pool_plan(DEMO, 0, "01-10", outdoor=-4)
    assert frost.kind == "frost" and frost.planned == 24
    # Vinterstängd (tömda rör): ingen frostkörning.
    assert build_pool_plan(DEMO, 0, "01-10", outdoor=-4, winterized=True).planned == 0
    # Öppen på sommaren men en frostnatt: frostskyddet går före priset.
    assert build_pool_plan(DEMO, 0, "06-01", outdoor=0, water_temp=14).kind == "frost"


def test_billigaste_timmarna_med_villkoren():
    p = build_pool_plan(DEMO, 0, "07-10", water_temp=20)
    assert p.planned == 10 and p.need == 10
    bl = blocks(p)
    # Minst två timmar per start (ett block som går över midnatt får vara kortare) och högst tre starter.
    assert len(bl) <= S.max_starts
    assert all(b - a >= S.min_block or b == 24 for a, b in bl)
    # Aldrig mer än tio timmar stilla.
    on = [h.on for h in p.hours]
    gap = run = 0
    for x in on:
        run = 0 if x else run + 1
        gap = max(gap, run)
    assert gap <= S.max_gap
    # Dyraste timmarna (17–20) står pumpen still.
    assert not any(h.on for h in p.hours if 17 <= h.hour <= 20)
    # Billigare än samma timmar från klockan tio.
    assert p.cost_ore100 < p.baseline_ore100
    assert "kr mindre än från klockan 10" in p.text


def test_varmt_vatten_ger_dagtimmar():
    p = build_pool_plan(DEMO, 0, "07-10", water_temp=26)
    assert sum(1 for h in p.hours if h.on and 10 <= h.hour < 18) >= 2


def test_resten_av_dygnet_och_det_som_redan_gatt():
    p = build_pool_plan(DEMO[14:], 14, "07-10", water_temp=22, ran_today=3, hours_since_run=5)
    assert p.need == 11 and p.planned == 8
    assert "3 h har redan gått" in p.text
    klart = build_pool_plan(DEMO[20:], 20, "07-10", water_temp=20, ran_today=10)
    assert klart.kind == "av" and klart.planned == 0


def test_pagaende_block_far_inte_brytas_for_tidigt():
    # Pumpen har gått en timme: nästa timme måste den gå vidare (block minst två timmar).
    p = build_pool_plan(DEMO[17:], 17, "07-10", water_temp=20, ran_today=4, running_for=1)
    assert p.hours[0].on


def test_langt_stillestand_startar_pumpen_direkt():
    p = build_pool_plan(DEMO[21:], 21, "07-10", water_temp=20, ran_today=8, hours_since_run=12)
    assert p.hours[0].on and p.planned == 2 and not p.relaxed


def test_villkor_slapps_nar_behovet_inte_ryms():
    # En timme kvar att köra, tre timmar kvar av dygnet och nio timmar stilla: ett block på
    # två timmar ryms inte utan att köra för mycket, så stilleståndsvillkoret släpps.
    p = build_pool_plan(DEMO[21:], 21, "07-10", water_temp=20, ran_today=9, hours_since_run=9)
    assert p.planned == 1 and p.hours[2].on
    assert p.relaxed == ["stillestånd"]
    assert "stillestånd släpptes" in p.text
