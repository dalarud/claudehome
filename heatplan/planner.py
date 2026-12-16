"""Planeraren: från timpriser till en plan per timme.

Deterministisk och utan AI. Se docs/04-varmestyrning-spec.md.

Steg:
1. Klassa timmarna (billig / normal / dyr / topp).
2. Välj sparblock i de dyraste sammanhängande timmarna, inom lägets gränser.
3. Förvärm timmarna närmast före varje sparblock (eller före toppen i Komfort).
4. Lägg varmvattenladdning i nattens billigaste sammanhängande timmar.
5. Begränsa hur snabbt förskjutningen får öka (rampning), så att den interna
   tillsatsen inte startar – både vid förvärmning och vid återhämtning.
"""

from __future__ import annotations

from collections.abc import Sequence

from .models import Code, HourPlan, Mode, Plan, PriceClass, Settings, _in_window, _runs
from .prices import classify, is_flat

EXPENSIVE = (PriceClass.DYR, PriceClass.TOPP)


def build_plan(
    prices: Sequence[float],
    mode: Mode,
    start_hour: int = 0,
    settings: Settings = Settings(),
    current_offset: float = 0.0,
    hot_water: bool | None = None,
) -> Plan:
    """Bygg en plan för `prices` (öre/kWh per timme) med början på timme `start_hour`.

    `current_offset` är den förskjutning som gäller just nu; rampningen räknar från den.
    """
    n = len(prices)
    classes = classify(prices, settings)
    hours = [
        HourPlan(
            index=i,
            hour=(start_hour + i) % 24,
            price=float(p),
            price_class=c,
            code=Code.NORMAL,
            offset=0.0,
        )
        for i, (p, c) in enumerate(zip(prices, classes))
    ]
    plan = Plan(mode=mode, start_hour=start_hour, hours=hours, flat_day=is_flat(prices, settings))

    if not plan.flat_day:
        protected = _choose_save_windows(hours, mode, settings)
        for a, b in protected:
            if mode.max_drop > 0:
                for h in hours[a:b]:
                    h.code = Code.SAVE
                    h.offset = -mode.max_drop
                    h.reason = f"{h.price_class.value} timme, sparar {mode.max_drop:g}°"
            _preheat_before(hours, a, b, mode, settings)

    use_hw = settings.hot_water_enabled if hot_water is None else hot_water
    if use_hw:
        _place_hot_water(hours, settings)

    _apply_ramp(hours, settings, current_offset)
    return plan


def _choose_save_windows(
    hours: list[HourPlan], mode: Mode, settings: Settings
) -> list[tuple[int, int]]:
    """Välj de block som ska skyddas (sparas i, eller förvärmas inför i Komfort).

    I Komfort skyddas bara topp-timmar; i övriga lägen dyra och topp.
    Varje block begränsas till lägets max antal timmar, och blocken måste ha
    `recovery_hours` mellan sig.
    """
    if mode.max_drop > 0:
        runs = _runs(hours, lambda h: h.price_class in EXPENSIVE)
        width = mode.max_hours
    else:
        runs = _runs(hours, lambda h: h.price_class == PriceClass.TOPP)
        # I Komfort förvärms bara inför toppen; själva toppen är oförändrad.
        width = 3

    candidates: list[tuple[float, int, int]] = []
    for a, b in runs:
        w = min(width, b - a)
        best = None
        for s in range(a, b - w + 1):
            total = sum(h.price for h in hours[s : s + w])
            if best is None or total > best[0]:
                best = (total, s, s + w)
        if best and best[0] / w >= settings.min_save_price:
            candidates.append(best)

    chosen: list[tuple[int, int]] = []
    for _, a, b in sorted(candidates, reverse=True):
        if all(b + settings.recovery_hours <= ca or cb + settings.recovery_hours <= a for ca, cb in chosen):
            chosen.append((a, b))
    return sorted(chosen)


def _preheat_before(hours: list[HourPlan], a: int, b: int, mode: Mode, settings: Settings) -> None:
    block_avg = sum(h.price for h in hours[a:b]) / (b - a)
    limit = block_avg * settings.preheat_price_ratio
    for i in range(max(0, a - settings.preheat_hours), a):
        h = hours[i]
        if h.code != Code.NORMAL or h.price_class in EXPENSIVE or h.price > limit:
            continue
        h.code = Code.PREHEAT
        h.offset = mode.preheat_offset
        h.reason = f"förvärmer inför {hours[a].hour:02d}–{(hours[b - 1].hour + 1) % 24:02d}"


def _place_hot_water(hours: list[HourPlan], settings: Settings) -> None:
    w = settings.hot_water_hours
    if w <= 0:
        return
    # Kandidater: sammanhängande fönster inom nattfönstret där inget annat är planerat.
    best = None
    # Planera bara närmaste natten (första dygnet i planen); resten planeras om senare.
    for s in range(0, min(24, len(hours) - w + 1)):
        win = hours[s : s + w]
        if not all(_in_window(h.hour, settings.hot_water_window) for h in win):
            continue
        if any(h.code != Code.NORMAL for h in win):
            continue
        total = sum(h.price for h in win)
        if best is None or total < best[0]:
            best = (total, s)
    if best is None:
        return
    for h in hours[best[1] : best[1] + w]:
        h.code = Code.HOT_WATER
        h.reason = "billigaste timmarna i natt för varmvatten"


def _apply_ramp(hours: list[HourPlan], settings: Settings, current_offset: float) -> None:
    """Förskjutningen får öka högst `ramp_per_hour` per timme.

    Sänkningar görs direkt (de kan inte starta tillsatsen). Höjningar efter ett
    sparblock blir därför en långsam återgång, och förvärmningen trappas upp.
    """
    prev = current_offset
    for h in hours:
        allowed = round(prev + settings.ramp_per_hour, 3)
        if h.offset > allowed:
            h.offset = allowed
            if h.code == Code.NORMAL or h.code == Code.HOT_WATER:
                h.reason = (h.reason + "; " if h.reason else "") + "återgår långsamt"
        prev = h.offset
