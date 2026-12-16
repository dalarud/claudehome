"""Simulera styrningen mot loggad data: "vad hade hänt förra veckan?"

Användning:

    python -m heatplan.simulate data/exempelvecka.csv
    python -m heatplan.simulate export.csv --mode sparsam --extra-ore 95

CSV-format (en rad per timme, rubrikrad krävs):

    time,price,outdoor
    2026-12-07T00:00,42.1,-3.5
    ...

- `price` är spotpris i öre/kWh exkl. moms (SE3).
- `outdoor` är utetemperatur i °C.
- Fler kolumner ignoreras. En export från HA:s historik kan göras med
  `ha/tools/export_history.py`.
"""

from __future__ import annotations

import argparse
import csv
import sys
from collections import OrderedDict
from datetime import datetime

from .models import MODES, Settings, fmt_num
from .planner import build_plan
from .savings import Tariff, estimate
from .thermal import HouseModel


def read_csv(path: str) -> "OrderedDict[str, list[tuple[int, float, float]]]":
    days: OrderedDict[str, list[tuple[int, float, float]]] = OrderedDict()
    with open(path, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            t = datetime.fromisoformat(row["time"])
            days.setdefault(t.date().isoformat(), []).append(
                (t.hour, float(row["price"]), float(row.get("outdoor") or 0))
            )
    return days


def simulate(
    days: "OrderedDict[str, list[tuple[int, float, float]]]",
    modes: list[str],
    tariff: Tariff = Tariff(),
    model: HouseModel = HouseModel(),
    settings: Settings = Settings(),
    base_setpoint: float = 21.0,
) -> list[dict]:
    rows = []
    for day, hours in days.items():
        if len(hours) < 24:
            continue
        hours = sorted(hours)[:24]
        prices = [p for _, p, _ in hours]
        outdoor = [o for _, _, o in hours]
        for key in modes:
            plan = build_plan(prices, MODES[key], 0, settings)
            est = estimate(plan, base_setpoint, None, outdoor, model, tariff=tariff)
            rows.append(
                {
                    "day": day,
                    "mode": key,
                    "codes": plan.codes,
                    "cost": est.cost_kr,
                    "baseline": est.baseline_kr,
                    "saved": est.saved_kr,
                    "min_temp": est.min_temp,
                    "kwh": est.kwh,
                }
            )
    return rows


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Simulera värmestyrningen mot loggad data.")
    ap.add_argument("csv")
    ap.add_argument("--mode", choices=list(MODES), action="append", help="läge (kan anges flera gånger)")
    ap.add_argument("--extra-ore", type=float, default=0.0, help="nät + skatt + påslag i öre/kWh inkl. moms")
    ap.add_argument("--setpoint", type=float, default=21.0)
    args = ap.parse_args(argv)

    modes = args.mode or list(MODES)
    rows = simulate(read_csv(args.csv), modes, Tariff(extra_ore_per_kwh=args.extra_ore), base_setpoint=args.setpoint)
    if not rows:
        print("Inga hela dygn i filen.", file=sys.stderr)
        return 1

    print(f"{'Dag':<11} {'Läge':<8} {'Plan':<24} {'Kostnad':>8} {'Utan':>8} {'Sparat':>7} {'Lägst':>6}")
    for r in rows:
        print(
            f"{r['day']:<11} {MODES[r['mode']].label:<8} {r['codes']:<24} "
            f"{fmt_num(r['cost'], 1):>8} {fmt_num(r['baseline'], 1):>8} {fmt_num(r['saved'], 1):>7} "
            f"{fmt_num(r['min_temp'], 1) + '°':>6}"
        )
    print()
    for key in modes:
        rs = [r for r in rows if r["mode"] == key]
        saved = sum(r["saved"] for r in rs)
        base = sum(r["baseline"] for r in rs)
        low = min(r["min_temp"] for r in rs)
        pct = 100 * saved / base if base else 0
        print(
            f"{MODES[key].label}: sparar {fmt_num(saved, 0)} kr av {fmt_num(base, 0)} kr "
            f"({fmt_num(pct, 0)} %) på {len(rs)} dygn, lägsta temperatur {fmt_num(low, 1)}°."
        )
    print("\nBeräknat med husmodellen i heatplan/thermal.py. Kalibrera den mot loggad data innan du litar på kronorna.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
