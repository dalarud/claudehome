"""Datatyper för värmeplanen.

Allt här är rena värden utan beroenden till Home Assistant, så att algoritmen
kan testas och simuleras fristående.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum


class PriceClass(str, Enum):
    BILLIG = "billig"
    NORMAL = "normal"
    DYR = "dyr"
    TOPP = "topp"


class Code(str, Enum):
    """En timmes åtgärd i planen. Samma bokstäver som i designen (Värme-vyn)."""

    NORMAL = "n"  # vanlig drift
    PREHEAT = "p"  # förvärmer
    SAVE = "s"  # sparar (svalare)
    HOT_WATER = "v"  # varmvatten laddas


@dataclass(frozen=True)
class Mode:
    key: str
    label: str
    max_drop: float  # högsta sänkning i grader
    max_hours: int  # högsta antal timmar i följd med sänkning
    preheat_offset: float  # högsta förvärmning i grader
    hint: str


MODES: dict[str, Mode] = {
    "komfort": Mode("komfort", "Komfort", 0.0, 0, 0.5, "Aldrig svalare än inställt"),
    "balans": Mode("balans", "Balans", 1.0, 3, 1.0, "Högst 1° svalare, högst 3 timmar"),
    "sparsam": Mode("sparsam", "Sparsam", 2.0, 4, 1.0, "Högst 2° svalare, högst 4 timmar"),
}


def get_mode(key: str) -> Mode:
    k = (key or "").strip().lower()
    if k not in MODES:
        # Okänt läge: välj det säkraste.
        return MODES["komfort"]
    return MODES[k]


@dataclass(frozen=True)
class Settings:
    """Inställningar för planeraren. Standardvärden följer docs/04-varmestyrning-spec.md."""

    # Prisklassning (öre/kWh, spotpris)
    abs_cheap: float = 80.0
    abs_expensive: float = 200.0
    abs_peak: float = 300.0
    pct_cheap: float = 0.25
    pct_expensive: float = 0.75
    pct_peak: float = 0.90
    # Sänk bara om sparblockets medelpris är minst så här högt (öre/kWh). Ett
    # billigt dygn ska inte kosta komfort för några kronor.
    min_save_price: float = 150.0
    # Om dygnets spridning (max − min) är mindre än detta görs inga värmeavvikelser.
    min_spread: float = 40.0

    # Förvärmning
    preheat_hours: int = 3
    # En förvärmningstimme måste vara så här mycket billigare än blocket den skyddar.
    preheat_price_ratio: float = 0.8
    # Största höjning av förskjutningen per timme. Begränsar hur snabbt pumpen
    # ombeds värma, så att den interna tillsatsen (elpatronen) inte startar.
    ramp_per_hour: float = 0.5

    # Minsta antal timmar mellan två sparblock, så att huset hinner återhämta sig.
    recovery_hours: int = 2

    # Varmvatten
    hot_water_enabled: bool = True
    hot_water_hours: int = 3
    hot_water_window: tuple[int, int] = (0, 7)  # timmar på dygnet, [från, till)

    # Rumsvakt
    guard_margin: float = 0.3  # avbryt sänkning när ett rum är så här nära sin gräns
    stale_after_minutes: int = 120


@dataclass(frozen=True)
class RoomRule:
    """Familjens regler för ett rum. Hårda gränser vinner alltid."""

    key: str
    name: str
    target: float
    hard_min: float | None = None  # t.ex. barnens rum: aldrig under 20°
    night_target: float | None = None  # t.ex. sovrum 19° nattetid
    night_hours: tuple[int, int] = (22, 6)
    # Rum som inte påverkas av pumpens förskjutning (t.ex. källare med elelement)
    follows_pump: bool = True

    def target_at(self, hour: int) -> float:
        if self.night_target is not None and _in_window(hour, self.night_hours):
            return self.night_target
        return self.target

    def describe(self, mode: Mode) -> str:
        if self.hard_min is not None:
            return f"Aldrig under {fmt_deg(self.hard_min)}"
        if self.night_target is not None:
            return f"Mål {fmt_deg(self.night_target)} på natten"
        if not self.follows_pump:
            return "Fläkten för hand, påminnelse vid billig el"
        if mode.max_drop <= 0:
            return f"Mål {fmt_deg(self.target)}"
        return f"Mål {fmt_deg(self.target)}, lägst {fmt_deg(self.target - mode.max_drop)}"


DEFAULT_ROOMS: tuple[RoomRule, ...] = (
    RoomRule("vardagsrum", "Kök och vardagsrum", 21.0),
    RoomRule("sovrum", "Sovrum", 21.0, night_target=19.0),
    RoomRule("barnens_rum", "Barnens rum", 21.0, hard_min=20.0),
    RoomRule("kallare", "Källare", 18.0, follows_pump=False),
)


@dataclass(frozen=True)
class RoomReading:
    key: str
    temperature: float | None
    age_minutes: float = 0.0


@dataclass
class HourPlan:
    index: int  # 0 = första timmen i planen
    hour: int  # timme på dygnet 0–23
    price: float
    price_class: PriceClass
    code: Code
    offset: float  # förskjutning av rumstemperaturinställningen, grader
    reason: str = ""

    def as_dict(self) -> dict:
        return {
            "hour": self.hour,
            "price": round(self.price, 1),
            "class": self.price_class.value,
            "code": self.code.value,
            "offset": self.offset,
            "reason": self.reason,
        }


@dataclass
class Plan:
    mode: Mode
    start_hour: int
    hours: list[HourPlan] = field(default_factory=list)
    flat_day: bool = False

    @property
    def codes(self) -> str:
        return "".join(h.code.value for h in self.hours)

    @property
    def offsets(self) -> list[float]:
        return [h.offset for h in self.hours]

    @property
    def prices(self) -> list[float]:
        return [h.price for h in self.hours]

    def save_blocks(self) -> list[tuple[int, int]]:
        """Index-intervall [från, till) där planen sparar."""
        return _runs(self.hours, lambda h: h.code == Code.SAVE)

    def preheat_blocks(self) -> list[tuple[int, int]]:
        return _runs(self.hours, lambda h: h.code == Code.PREHEAT)

    def hot_water_blocks(self) -> list[tuple[int, int]]:
        return _runs(self.hours, lambda h: h.code == Code.HOT_WATER)


def _runs(items, pred) -> list[tuple[int, int]]:
    out: list[tuple[int, int]] = []
    start = None
    for i, it in enumerate(items):
        if pred(it):
            if start is None:
                start = i
        elif start is not None:
            out.append((start, i))
            start = None
    if start is not None:
        out.append((start, len(items)))
    return out


def _in_window(hour: int, window: tuple[int, int]) -> bool:
    a, b = window
    if a <= b:
        return a <= hour < b
    return hour >= a or hour < b


def fmt_num(x: float, decimals: int = 1) -> str:
    """Svensk decimal: 20,5. Heltal visas utan decimal när decimals=0."""
    s = f"{x:.{decimals}f}"
    return s.replace(".", ",").replace("-", "−")


def fmt_deg(x: float) -> str:
    if abs(x - round(x)) < 1e-9:
        return f"{int(round(x))}°".replace("-", "−")
    return fmt_num(x, 1) + "°"
