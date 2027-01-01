"""Planeraren för poolens cirkulationspump.

Steg:
1. Säsongen: utanför den går pumpen inte (frostskydd om poolen är öppen och det fryser).
2. Behovet: vattnets temperatur / 2 timmar per dygn, inom min och max, plus en extra insats.
3. Resten av dygnets behov läggs i de billigaste timmarna som återstår i dag, med villkoren:
   - minst `min_block` timmar per start och högst `max_starts` starter (trefasmotorn),
   - vattnet står aldrig still mer än `max_gap` timmar i följd,
   - varmt vatten ger minst `day_hours_warm` timmar mitt på dagen.
   Går villkoren inte att uppfylla släpps de ett i taget, och det står i planen.
Lösningen är en dynamisk programmering över timmarna; kostnaden räknas i heltal
(hundradels öre) så att panelens port ger exakt samma plan.
"""

from __future__ import annotations

import math
from collections.abc import Sequence

from .models import PoolHour, PoolPlan, PoolSettings

INF_GAP = 10_000


def in_season(mmdd: str, s: PoolSettings = PoolSettings()) -> bool:
    if s.season_start <= s.season_end:
        return s.season_start <= mmdd <= s.season_end
    return mmdd >= s.season_start or mmdd <= s.season_end


def need_hours(water_temp: float | None, s: PoolSettings = PoolSettings(), extra: int = 0) -> int:
    t = s.default_temp if water_temp is None else water_temp
    base = math.floor(t / s.temp_divisor + 0.5)
    return max(0, min(24, max(s.min_hours, min(s.max_hours, base)) + max(0, int(extra))))


def _p100(p: float) -> int:
    return math.floor(p * 100 + 0.5)


def _solve(prices100: list[int], hours: list[int], need: int, min_block: int, max_starts: int, max_gap: int,
           day_need: int, day_start: int, day_end: int, run0: int, gap0: int):
    """Billigaste av/på per timme. Tillstånd: (använt, körlängd, starter, stillestånd, dagtimmar)."""
    n = len(prices100)
    cap_gap = max_gap + 1
    start = (0, min(run0, min_block), 0, 0 if run0 > 0 else min(gap0, cap_gap), 0)
    layer: dict[tuple, tuple[int, int]] = {start: (0, 0)}
    parents: list[dict[tuple, tuple[tuple, int]]] = []
    for i in range(n):
        nxt: dict[tuple, tuple[int, int]] = {}
        par: dict[tuple, tuple[tuple, int]] = {}
        is_day = day_start <= hours[i] < day_end
        for st, (cost, starts_sum) in layer.items():
            used, run, starts, gap, day = st
            # Av: ett block får bara sluta när det är långt nog.
            if not (run > 0 and run < min_block):
                g = min((gap if run == 0 else 0) + 1, cap_gap)
                if g <= max_gap:
                    ns = (used, 0, starts, g, day)
                    val = (cost, starts_sum)
                    if ns not in nxt or val < nxt[ns]:
                        nxt[ns] = val
                        par[ns] = (st, 0)
            # På.
            if used < need:
                new_start = run == 0
                s2 = starts + (1 if new_start else 0)
                if s2 <= max_starts:
                    ns = (used + 1, min(run + 1, min_block), s2, 0, min(day + (1 if is_day else 0), day_need))
                    val = (cost + prices100[i], starts_sum + (1 if new_start else 0))
                    if ns not in nxt or val < nxt[ns]:
                        nxt[ns] = val
                        par[ns] = (st, 1)
        layer = nxt
        parents.append(par)
    best = None
    for st, val in layer.items():
        if st[0] == need and st[4] >= day_need and (best is None or val < layer[best]):
            best = st
    if best is None:
        return None
    on = [0] * n
    st = best
    for i in range(n - 1, -1, -1):
        prev, bit = parents[i][st]
        on[i] = bit
        st = prev
    return on


def build_pool_plan(
    prices: Sequence[float],
    start_hour: int,
    mmdd: str,
    water_temp: float | None = None,
    outdoor: float | None = None,
    s: PoolSettings = PoolSettings(),
    is_open: bool | None = None,
    winterized: bool = False,
    ran_today: int = 0,
    running_for: int = 0,
    hours_since_run: int = 0,
    extra: int = 0,
) -> PoolPlan:
    """Plan för resten av dygnet: `prices` är timpriserna (öre/kWh) från timme `start_hour` till midnatt."""
    n = min(len(prices), 24 - start_hour)
    prices = [float(p) for p in prices[:n]]
    hrs = [start_hour + i for i in range(n)]
    p100 = [_p100(p) for p in prices]
    open_ = in_season(mmdd, s) if is_open is None else is_open
    need = need_hours(water_temp, s, extra) if open_ else 0
    left = max(0, need - max(0, ran_today))
    relaxed: list[str] = []

    frost = not winterized and outdoor is not None and outdoor <= s.frost_temp
    if frost:
        # Vatten i rören och minusgrader: pumpen går hela tiden, oavsett säsong och pris.
        on, kind = [1] * n, "frost"
    elif not open_:
        on, kind = [0] * n, "vila"
    elif left == 0:
        on, kind = [0] * n, "av"
    elif left >= n:
        on, kind = [1] * n, "sasong"
    else:
        kind = "sasong"
        warm = water_temp is not None and water_temp >= s.warm_temp
        day_left = sum(1 for h in hrs if s.day_start <= h < s.day_end)
        day_need = min(s.day_hours_warm, day_left, left) if warm else 0
        tries = [
            ("", s.min_block, s.max_starts, s.max_gap, day_need),
            ("stillestånd", s.min_block, s.max_starts, INF_GAP, day_need),
            ("dagtimmar", s.min_block, s.max_starts, INF_GAP, 0),
            ("starter", s.min_block, 24, INF_GAP, 0),
            ("blocklängd", 1, 24, INF_GAP, 0),
        ]
        on = None
        for name, mb, ms, mg, dn in tries:
            on = _solve(p100, hrs, left, mb, ms, mg, dn, s.day_start, s.day_end, running_for, hours_since_run)
            if on is not None:
                break
            relaxed.append(["stillestånd", "dagtimmar", "starter", "blocklängd"][len(relaxed)])
        if on is None:  # kan inte hända med blocklängd 1, men hellre säkert
            on = [1 if i < left else 0 for i in range(n)]

    hours = [PoolHour(i, hrs[i], prices[i], bool(on[i])) for i in range(n)]
    cost = sum(p100[i] for i in range(n) if on[i])
    # Jämförelse: samma antal timmar i ett fast schema från klockan tio (som en vanlig timer).
    k = sum(on)
    fixed = [i for i in range(n) if hrs[i] >= s.fallback_start][:k]
    if len(fixed) < k:
        fixed += [i for i in range(n) if i not in fixed][: k - len(fixed)]
    baseline = sum(p100[i] for i in fixed)
    plan = PoolPlan(kind, hours, need, max(0, ran_today), water_temp, cost, baseline, relaxed)
    plan.text = pool_text(plan, s)
    return plan


def _kr(ore100: int, kw: float) -> str:
    # ore100 är hundradels öre per kWh summerat över timmarna; gånger kW, delat med 100*100 = kr.
    tiondel = math.floor(ore100 * kw / 1000 + 0.5)
    return f"{tiondel // 10},{tiondel % 10}"


def ranges(hours: list[PoolHour]) -> list[tuple[int, int]]:
    out: list[tuple[int, int]] = []
    for h in hours:
        if h.on and out and out[-1][1] == h.hour:
            out[-1] = (out[-1][0], h.hour + 1)
        elif h.on:
            out.append((h.hour, h.hour + 1))
    return out


def _span(a: int, b: int) -> str:
    return f"{a:02d}–{b % 24:02d}"


def pool_text(p: PoolPlan, s: PoolSettings = PoolSettings()) -> str:
    if p.kind == "vila":
        return f"Poolen vilar. Säsongen börjar {int(s.season_start[3:])}/{int(s.season_start[:2])}."
    if p.kind == "frost":
        return "Det fryser och poolen är inte vinterstängd: pumpen går hela tiden, så att rören inte fryser sönder."
    if p.kind == "av":
        return f"Poolen har fått sina {p.need} filtertimmar i dag."
    r = ", ".join(_span(a, b) for a, b in ranges(p.hours))
    t = f"Pumpen går {p.planned} h till i dag ({r})"
    if p.ran_today:
        t += f", {p.ran_today} h har redan gått"
    t += f". Behovet är {p.need} h"
    t += " (ingen vattengivare än, räknat med 20°)." if p.water_temp is None else f" vid {_grad(p.water_temp)} i vattnet."
    saved = p.baseline_ore100 - p.cost_ore100
    t += f" Kostar ca {_kr(p.cost_ore100, s.pump_kw)} kr"
    if saved > 0:
        t += f", {_kr(saved, s.pump_kw)} kr mindre än från klockan {s.fallback_start}"
    t += "."
    if p.relaxed:
        t += " Villkoret för " + p.relaxed[-1] + " släpptes för att behovet skulle rymmas."
    return t


def _grad(t: float) -> str:
    v = math.floor(t * 10 + 0.5)
    return f"{v // 10}°" if v % 10 == 0 else f"{v // 10},{v % 10}°"
