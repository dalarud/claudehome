"""Klassning av timpriser: billig / normal / dyr / topp.

Kombinerar percentiler mot dygnets fördelning med absoluta trösklar, så att en
"dyr" timme ett billigt dygn inte behandlas som en riktig topp.
"""

from __future__ import annotations

from collections.abc import Sequence

from .models import PriceClass, Settings


def percentile(values: Sequence[float], q: float) -> float:
    """Linjärt interpolerad percentil, q i [0, 1]."""
    if not values:
        raise ValueError("inga värden")
    s = sorted(values)
    if len(s) == 1:
        return s[0]
    pos = q * (len(s) - 1)
    lo = int(pos)
    hi = min(lo + 1, len(s) - 1)
    return s[lo] + (s[hi] - s[lo]) * (pos - lo)


def classify(prices: Sequence[float], settings: Settings = Settings()) -> list[PriceClass]:
    if not prices:
        return []
    q_cheap = percentile(prices, settings.pct_cheap)
    q_exp = percentile(prices, settings.pct_expensive)
    q_peak = percentile(prices, settings.pct_peak)
    mean = sum(prices) / len(prices)

    out: list[PriceClass] = []
    for p in prices:
        if p >= settings.abs_peak or (p >= q_peak and p >= settings.abs_expensive):
            out.append(PriceClass.TOPP)
        elif p >= settings.abs_expensive or (p >= q_exp and p >= mean * 1.25):
            out.append(PriceClass.DYR)
        elif p < settings.abs_cheap or p <= q_cheap:
            out.append(PriceClass.BILLIG)
        else:
            out.append(PriceClass.NORMAL)
    return out


def hourly_from_quarters(quarters: Sequence[float]) -> list[float]:
    """Nord Pool publicerar kvartspriser. Planen arbetar per timme: medel av fyra kvartar."""
    if len(quarters) % 4 != 0:
        raise ValueError("antalet kvartspriser måste vara delbart med 4")
    return [sum(quarters[i : i + 4]) / 4 for i in range(0, len(quarters), 4)]


def is_flat(prices: Sequence[float], settings: Settings = Settings()) -> bool:
    return not prices or (max(prices) - min(prices)) < settings.min_spread
