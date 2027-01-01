"""Inställningar och resultat för poolplanen."""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class PoolSettings:
    # Säsongen (MM-DD, båda dagarna ingår). Gäller bara när familjen inte sagt om poolen är öppen.
    season_start: str = "05-15"
    season_end: str = "09-15"
    # Pumpens effekt (kW), för kostnaden. Läs på typskylten; en mätare på fasen ger det riktiga värdet.
    pump_kw: float = 1.1
    # Filtertimmar per dygn: tumregeln vattnets temperatur delat med två, inom gränserna.
    min_hours: int = 4
    max_hours: int = 12
    temp_divisor: float = 2.0
    default_temp: float = 20.0
    # Skonsamt för trefasmotorn: minst två timmar per start, högst tre starter per dygn.
    min_block: int = 2
    max_starts: int = 3
    # Vattnet står inte still längre än så här (timmar).
    max_gap: int = 10
    # Varmt vatten: några timmar mitt på dagen, när solen och badandet belastar vattnet mest.
    day_start: int = 10
    day_end: int = 18
    day_hours_warm: int = 2
    warm_temp: float = 24.0
    # Poolen är öppen men det fryser: pumpen går, så att rören inte fryser sönder.
    frost_temp: float = 1.0
    # Brytarens eget schema (reserv när Home Assistant inte svarar), och jämförelsen i texten.
    fallback_start: int = 10


@dataclass
class PoolHour:
    index: int
    hour: int
    price: float
    on: bool


@dataclass
class PoolPlan:
    # sasong: planerad efter pris · vila: utanför säsongen · frost: frostskydd · av: inget behov
    kind: str
    hours: list[PoolHour]
    need: int  # filtertimmar för hela dygnet
    ran_today: int
    water_temp: float | None
    cost_ore100: int  # hundradels öre, heltal för att Python och panelen ska räkna lika
    baseline_ore100: int
    relaxed: list[str] = field(default_factory=list)
    text: str = ""

    @property
    def planned(self) -> int:
        return sum(1 for h in self.hours if h.on)

    @property
    def on_now(self) -> bool:
        return bool(self.hours) and self.hours[0].on

    def codes(self) -> str:
        """En bokstav per timme: p = pumpen går, . = står."""
        return "".join("p" if h.on else "." for h in self.hours)
