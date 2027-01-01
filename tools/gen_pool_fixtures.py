"""Skriver panel/src/heat/pool-parity.json: Python-planerarens svar för poolen i många fall.

Panelens port (panel/src/heat/poolplan.ts) testas mot filen.
Kör från repots rot:  python3 tools/gen_pool_fixtures.py
"""

from __future__ import annotations

import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from poolplan import build_pool_plan  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
DEMO = [42, 38, 35, 34, 36, 52, 118, 186, 174, 132, 108, 96, 90, 88, 94, 120, 210, 318, 342, 296, 184, 122, 86, 64]


def cases():
    rnd = random.Random(1072026)
    for t in (None, 8, 14, 20, 24.5, 27.3, 31):
        yield dict(prices=DEMO, start_hour=0, mmdd="07-10", water_temp=t)
    yield dict(prices=DEMO, start_hour=0, mmdd="01-10", outdoor=3)
    yield dict(prices=DEMO, start_hour=0, mmdd="01-10", outdoor=-4)
    yield dict(prices=DEMO, start_hour=0, mmdd="01-10", outdoor=-4, winterized=True)
    yield dict(prices=DEMO[21:], start_hour=21, mmdd="07-10", water_temp=20, ran_today=9, hours_since_run=9)
    for _ in range(120):
        start = rnd.randrange(24)
        base = rnd.uniform(5, 150)
        prices = []
        for i in range(24 - start):
            h = start + i
            bump = 1.0 + (1.4 if 16 <= h <= 20 else 0.8 if 6 <= h <= 9 else -0.3 if 11 <= h <= 15 else 0.0) * rnd.random()
            prices.append(round(base * bump + rnd.uniform(-20, 20), 2))
        yield dict(
            prices=prices,
            start_hour=start,
            mmdd=rnd.choice(["05-20", "06-15", "07-10", "08-01", "09-10", "10-01"]),
            water_temp=rnd.choice([None, round(rnd.uniform(12, 30), 1)]),
            outdoor=round(rnd.uniform(-2, 28), 1),
            ran_today=rnd.choice([0, 0, 1, 2, 4, 6]),
            running_for=rnd.choice([0, 0, 1, 2, 3]),
            hours_since_run=rnd.choice([0, 2, 5, 8, 11]),
            extra=rnd.choice([0, 0, 0, 3]),
        )


def main() -> None:
    out = []
    for c in cases():
        p = build_pool_plan(**c)
        out.append({"in": c, "kind": p.kind, "codes": p.codes(), "need": p.need, "cost": p.cost_ore100, "baseline": p.baseline_ore100, "relaxed": p.relaxed, "text": p.text})
    path = ROOT / "panel/src/heat/pool-parity.json"
    path.write_text(json.dumps(out, ensure_ascii=False, indent=0) + "\n", encoding="utf-8")
    print(f"{len(out)} fall → {path.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
