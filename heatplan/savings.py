"""Kostnad och besparing.

Två sorters tal:
- `estimate()` – prognos för en plan, med husmodellen i `thermal.py`.
  Jämför mot samma dygn utan styrning (samma priser, ingen förskjutning,
  varmvatten utspritt över dygnet).
- `realized_savings()` – utfall enligt specens mått: faktisk förbrukning
  jämförd med samma förbrukningsprofil till dygnsmedelpris.

Fasta avgifter per kWh (nät, energiskatt) påverkar inte skillnaden mellan
planerna så länge förbrukningen är densamma, men de påverkar totalen.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field

from .models import Code, Plan
from .thermal import HouseModel, energy_per_hour, predict_temperatures


@dataclass(frozen=True)
class Tariff:
    vat: float = 1.25  # moms på spotpriset
    extra_ore_per_kwh: float = 0.0  # nät + energiskatt + påslag, inkl. moms

    def total_ore(self, spot_ore: float) -> float:
        return spot_ore * self.vat + self.extra_ore_per_kwh


@dataclass
class Estimate:
    cost_kr: float
    baseline_kr: float
    kwh: float
    baseline_kwh: float
    min_temp: float
    min_temp_index: int
    temps: list[float] = field(default_factory=list)

    @property
    def saved_kr(self) -> float:
        return self.baseline_kr - self.cost_kr


def estimate(
    plan: Plan,
    base_setpoint: float = 21.0,
    start_temp: float | None = None,
    outdoor: Sequence[float] | float = -2.0,
    model: HouseModel = HouseModel(),
    hot_water_kwh_per_day: float = 8.0,
    tariff: Tariff = Tariff(),
) -> Estimate:
    n = len(plan.hours)
    if n == 0:
        return Estimate(0.0, 0.0, 0.0, 0.0, base_setpoint, 0, [])
    t0 = base_setpoint if start_temp is None else start_temp
    prices = [tariff.total_ore(p) for p in plan.prices]

    sp_plan = [base_setpoint + o for o in plan.offsets]
    sp_base = [base_setpoint] * n
    temps = predict_temperatures(t0, sp_plan, outdoor, model)
    temps_base = predict_temperatures(t0, sp_base, outdoor, model)
    kwh = energy_per_hour(t0, temps, outdoor, model)
    kwh_base = energy_per_hour(t0, temps_base, outdoor, model)

    # Varmvatten: utan styrning utspritt, med styrning i v-timmarna (om några).
    hw_hours = [i for i, h in enumerate(plan.hours) if h.code == Code.HOT_WATER]
    days = n / 24
    hw_total = hot_water_kwh_per_day * days
    hw_base = [hw_total / n] * n
    if hw_hours:
        per = hot_water_kwh_per_day / len(hw_hours)
        # Bara första dygnets varmvatten flyttas; resten antas utspritt.
        rest = (hw_total - hot_water_kwh_per_day) / n
        hw_plan = [rest + (per if i in hw_hours else 0.0) for i in range(n)]
    else:
        hw_plan = hw_base

    cost = sum((k + w) * p for k, w, p in zip(kwh, hw_plan, prices)) / 100
    base = sum((k + w) * p for k, w, p in zip(kwh_base, hw_base, prices)) / 100
    mi = min(range(n), key=lambda i: temps[i])
    return Estimate(
        cost_kr=cost,
        baseline_kr=base,
        kwh=sum(kwh) + sum(hw_plan),
        baseline_kwh=sum(kwh_base) + sum(hw_base),
        min_temp=temps[mi],
        min_temp_index=mi,
        temps=temps,
    )


def realized_savings(kwh: Sequence[float], prices_ore: Sequence[float], tariff: Tariff = Tariff()) -> float:
    """Kronor sparade enligt specens mått: samma förbrukning till dygnsmedelpris − faktisk kostnad."""
    if not kwh:
        return 0.0
    total = [tariff.total_ore(p) for p in prices_ore]
    mean = sum(total) / len(total)
    return (sum(kwh) * mean - sum(k * p for k, p in zip(kwh, total))) / 100
