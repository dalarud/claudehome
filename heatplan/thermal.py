"""Enkel termisk modell av huset, för prognos och simulering.

Inte en exakt fysikmodell – bara tillräckligt för att svara på
"hur kallt blir det som lägst?" och "vad hade planen kostat?".

Modell per timme:
- Börvärde = rumsinställning + planens förskjutning.
- Ligger rummet över börvärdet svalnar det fritt mot utetemperaturen
  med tidskonstanten `tau_loss` (timmar), men inte under börvärdet.
- Ligger det under börvärdet värms det med högst `heat_rate` grader per timme.

Elförbrukningen för värme per timme antas vara
    kwh = ua * (T_inne − T_ute) / cop + kwh_per_degree * (uppvärmning denna timme)
där sista termen är energin som går åt för att höja husets temperatur
(och som sparas när huset får svalna).
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass


@dataclass(frozen=True)
class HouseModel:
    # Värmeförlust kW per grad skillnad inne/ute. 0,19 ger ca 105 kWh värme per dygn
    # vid −2° ute, i linje med mätningen 16 dec (53,6 kWh fram till kl. 12).
    ua_kw_per_k: float = 0.19
    heat_capacity_kwh_per_k: float = 7.6  # energi (värme) per grad för hela huset
    heat_rate: float = 0.7  # grader per timme som pumpen kan höja huset utan tillsats
    cop: float = 4.0  # värme, enligt mätningar 16 dec (4,3)

    @property
    def tau_loss(self) -> float:
        """Tidskonstant i timmar för hur fort huset svalnar utan värme."""
        return self.heat_capacity_kwh_per_k / self.ua_kw_per_k


def predict_temperatures(
    start_temp: float,
    setpoints: Sequence[float],
    outdoor: Sequence[float] | float,
    model: HouseModel = HouseModel(),
) -> list[float]:
    """Temperaturen i slutet av varje timme."""
    out: list[float] = []
    t = start_temp
    for i, sp in enumerate(setpoints):
        t_out = outdoor if isinstance(outdoor, (int, float)) else outdoor[i]
        if t > sp:
            t = max(sp, t - (t - t_out) / model.tau_loss)
        else:
            t = min(sp, t + model.heat_rate)
        out.append(t)
    return out


def energy_per_hour(
    start_temp: float,
    temps: Sequence[float],
    outdoor: Sequence[float] | float,
    model: HouseModel = HouseModel(),
) -> list[float]:
    """Beräknad el (kWh) för värme varje timme, givet temperaturbanan."""
    kwh: list[float] = []
    prev = start_temp
    for i, t in enumerate(temps):
        t_out = outdoor if isinstance(outdoor, (int, float)) else outdoor[i]
        loss = model.ua_kw_per_k * max(0.0, (prev + t) / 2 - t_out)  # kWh värme
        raise_heat = model.heat_capacity_kwh_per_k * (t - prev)  # kan vara negativ
        heat = max(0.0, loss + raise_heat)
        kwh.append(heat / model.cop)
        prev = t
    return kwh
