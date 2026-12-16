"""Skriver panel/src/heat/parity.json: Python-planerarens svar för en mängd fall.

Panelens TypeScript-port (panel/src/heat/heatplan.ts) testas mot filen så att
de två implementationerna ger samma plan, kostnad och text.

Kör från repots rot:  python3 tools/gen_parity_fixtures.py
"""

from __future__ import annotations

import csv
import json
import random
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from heatplan import MODES, build_plan, estimate
from heatplan.explain import low_text, plan_aria, plan_text
from heatplan.savings import Tariff

ROOT = Path(__file__).resolve().parent.parent
DEMO = [42, 38, 35, 34, 36, 52, 118, 186, 174, 132, 108, 96, 90, 88, 94, 120, 210, 318, 342, 296, 184, 122, 86, 64]


def week() -> list[tuple[list[float], list[float]]]:
    rows = list(csv.DictReader((ROOT / "data/exempelvecka-syntetisk.csv").open(encoding="utf-8")))
    days = []
    for i in range(0, len(rows) - 23, 24):
        chunk = rows[i : i + 24]
        days.append(([float(r["price"]) for r in chunk], [float(r["outdoor"]) for r in chunk]))
    return days


def cases():
    rnd = random.Random(16122026)
    for mode in MODES:
        yield dict(prices=DEMO, mode=mode, start=0, outdoor=-2.0)
        yield dict(prices=DEMO[11:], mode=mode, start=11, outdoor=-2.0, start_temp=21.3)
    for prices, outdoor in week():
        for mode in MODES:
            yield dict(prices=prices, mode=mode, start=0, outdoor=outdoor, extra=95.0)
    for _ in range(60):
        start = rnd.randrange(24)
        n = rnd.choice([24 - start, 24, 36, 48 - start])
        base = rnd.uniform(20, 160)
        prices = []
        for i in range(n):
            h = (start + i) % 24
            bump = 1.0 + (1.6 if 16 <= h <= 19 else 0.9 if 6 <= h <= 9 else 0.0) * rnd.random()
            prices.append(round(base * bump + rnd.uniform(-15, 15), 2))
        yield dict(
            prices=prices,
            mode=rnd.choice(list(MODES)),
            start=start,
            outdoor=round(rnd.uniform(-15, 8), 1),
            start_temp=round(rnd.uniform(19.5, 22), 1),
            current_offset=rnd.choice([0.0, -1.0, -2.0, 0.5]),
            hot_water=rnd.choice([True, False]),
            extra=rnd.choice([0.0, 95.0]),
        )
    yield dict(prices=[50.0] * 24, mode="sparsam", start=0, outdoor=0.0)
    yield dict(prices=[30 + i for i in range(24)], mode="balans", start=0, outdoor=0.0, hot_water=False)


def main() -> None:
    out = []
    for c in cases():
        mode = MODES[c["mode"]]
        plan = build_plan(
            c["prices"], mode, c["start"], current_offset=c.get("current_offset", 0.0), hot_water=c.get("hot_water")
        )
        tariff = Tariff(extra_ore_per_kwh=c.get("extra", 0.0))
        est = estimate(plan, 21.0, c.get("start_temp"), c["outdoor"], tariff=tariff)
        out.append(
            {
                "input": c,
                "codes": plan.codes,
                "offsets": plan.offsets,
                "classes": [h.price_class.value for h in plan.hours],
                "cost": est.cost_kr,
                "baseline": est.baseline_kr,
                "min_temp": est.min_temp,
                "text": plan_text(plan, est),
                "aria": plan_aria(plan),
                "low": low_text(est, plan),
            }
        )
    path = ROOT / "panel/src/heat/parity.json"
    path.write_text(json.dumps(out, ensure_ascii=False, indent=0) + "\n", encoding="utf-8")
    print(f"{len(out)} fall → {path.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
