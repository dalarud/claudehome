"""Rumsvakten: justerar timmens planerade förskjutning mot faktiska temperaturer.

Körs varje timme (och när ett rum ändras). Hårda gränser vinner alltid:
- Sänkning avbryts direkt om ett rum med hård gräns närmar sig gränsen.
- Sänkning avbryts om ett rum som följer pumpen redan ligger under lägets golv.
- Sänkning görs inte om temperaturen i ett rum med hård gräns är okänd eller gammal.
- Förvärmning stoppas om den interna tillsatsen (elpatronen) är igång.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field

from .models import Code, Mode, RoomReading, RoomRule, Settings, fmt_deg


@dataclass
class Decision:
    offset: float
    code: Code
    reasons: list[str] = field(default_factory=list)
    aborted: bool = False


def apply_guard(
    planned_offset: float,
    code: Code,
    hour: int,
    mode: Mode,
    rules: Sequence[RoomRule],
    readings: Sequence[RoomReading],
    aux_heater_active: bool = False,
    settings: Settings = Settings(),
) -> Decision:
    by_key = {r.key: r for r in readings}
    d = Decision(offset=planned_offset, code=code)

    if planned_offset < 0:
        for rule in rules:
            if not rule.follows_pump:
                continue
            reading = by_key.get(rule.key)
            fresh = (
                reading is not None
                and reading.temperature is not None
                and reading.age_minutes <= settings.stale_after_minutes
            )
            if rule.hard_min is not None:
                if not fresh:
                    _abort(d, f"{rule.name}: temperatur saknas, sparar inte")
                    break
                if reading.temperature <= rule.hard_min + settings.guard_margin:
                    _abort(
                        d,
                        f"{rule.name} är {fmt_deg(round(reading.temperature, 1))}, "
                        f"gränsen är {fmt_deg(rule.hard_min)}",
                    )
                    break
            if fresh:
                floor = rule.target_at(hour) - mode.max_drop
                if reading.temperature < floor - settings.guard_margin:
                    _abort(
                        d,
                        f"{rule.name} är {fmt_deg(round(reading.temperature, 1))}, "
                        f"under lägets golv {fmt_deg(floor)}",
                    )
                    break

    if aux_heater_active and d.offset > 0:
        d.offset = 0.0
        d.code = Code.NORMAL
        d.aborted = True
        d.reasons.append("tillsatsen är igång, förvärmer inte")

    return d


def _abort(d: Decision, why: str) -> None:
    d.offset = 0.0
    d.code = Code.NORMAL
    d.aborted = True
    d.reasons.append("avbryter sänkningen: " + why)


@dataclass
class HeaterDecision:
    on: bool
    reason: str


def basement_heater(
    price_class_value: str,
    temperature: float | None,
    target: float = 18.0,
    hysteresis: float = 0.5,
    currently_on: bool = False,
    allowed: bool = True,
) -> HeaterDecision:
    """Källarens elelement: bara under billiga timmar och bara upp till målet."""
    if not allowed:
        return HeaterDecision(False, "elelementet får inte styras automatiskt")
    if temperature is None:
        return HeaterDecision(False, "källarens temperatur saknas")
    if price_class_value != "billig":
        return HeaterDecision(False, "elen är inte billig just nu")
    if temperature >= target:
        return HeaterDecision(False, f"källaren har nått {fmt_deg(target)}")
    if currently_on or temperature <= target - hysteresis:
        return HeaterDecision(True, f"billig el, värmer källaren mot {fmt_deg(target)}")
    return HeaterDecision(False, "nära målet")
