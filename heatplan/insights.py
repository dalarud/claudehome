"""Förbrukning och förslag.

Lär sig husets förbrukning från timvärden och föreslår åtgärder som *sänker*
förbrukningen eller flyttar den till billigare timmar. Allt här är förslag:
inget ändras i pumpen. Familjen säger Gjort eller Inte nu i panelen.

Indata är en lista `Sample`, en per timme, som kontrollern samlar in.
Utdata är ett `Insights` med en sammanfattning och förslag sorterade efter
uppskattad nytta. Alla siffror är uppskattningar och säger det.

Tumregler (dokumenterade i docs/04-varmestyrning-spec.md):
- En grad lägre inomhus ger ca 5 % mindre energi till värmen.
- En grad lägre varmvattentemperatur ger ca 2 % mindre el till varmvattnet.
- Beredaren rymmer liter × 4,186 / 3600 kWh per grad.
- Årets värmebehov skalas med graddagar (Jönköping ca 3900, bas 17°).
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import asdict, dataclass, field
from datetime import datetime

from .models import RoomRule, fmt_deg
from .savings import Tariff

PER_DEGREE_INDOOR = 0.05
PER_DEGREE_HOT_WATER = 0.02
MIN_DAYS = 7  # så här många dygn behövs innan förslag ges


@dataclass
class Sample:
    """En timme. Energier är kWh el under timmen, temperaturer i slutet av timmen."""

    t: str  # timmens start, ISO
    price: float | None = None  # spotpris öre/kWh exkl. moms
    outdoor: float | None = None
    rooms: dict[str, float] = field(default_factory=dict)
    hw_temp: float | None = None  # varmvattnets temperatur
    el_heat: float | None = None  # pumpens el till värme
    el_hw: float | None = None  # pumpens el till varmvatten
    el_aux: float | None = None  # elpatronen
    el_heater: float | None = None  # källarens värmefläkt (mätkontakt)
    el_house: float | None = None  # hela huset (HAN-läsare)

    @property
    def hour(self) -> int:
        return datetime.fromisoformat(self.t).hour

    @property
    def day(self) -> str:
        return self.t[:10]

    @classmethod
    def from_dict(cls, d: dict) -> Sample:
        return cls(**{k: v for k, v in d.items() if k in cls.__dataclass_fields__})


@dataclass(frozen=True)
class InsightSettings:
    tank_litres: float = 180.0
    hw_floor: float = 40.0  # varmvattnet får aldrig planeras under detta
    annual_degree_days: float = 3900.0
    degree_base: float = 17.0
    pump_cop: float = 3.5  # för jämförelsen fläkt mot pump
    heating_weeks: float = 30.0
    normal_baseload_w: float = 150.0

    @property
    def kwh_per_degree(self) -> float:
        return self.tank_litres * 4.186 / 3600


@dataclass
class Suggestion:
    id: str  # stabilt, så att Gjort/Inte nu kan kommas ihåg
    kind: str  # sanka | flytta | varning | mata
    title: str
    text: str
    kwh_year: float | None = None
    kr_year: float | None = None
    where: str = "familjen"  # familjen | pumpen (görs på pumpen, tills registret är verifierat)

    def as_dict(self) -> dict:
        d = asdict(self)
        if d["kwh_year"] is not None:
            d["kwh_year"] = round(d["kwh_year"])
        if d["kr_year"] is not None:
            d["kr_year"] = round(d["kr_year"] / 10) * 10
        return d


@dataclass
class Insights:
    days: int
    learning: bool
    summary: dict
    suggestions: list[Suggestion]
    text: str

    def as_dict(self) -> dict:
        return {
            "days": self.days,
            "learning": self.learning,
            "summary": self.summary,
            "suggestions": [s.as_dict() for s in self.suggestions],
            "text": self.text,
        }


# ---------- hjälpare ----------

def _vals(xs) -> list[float]:
    return [x for x in xs if x is not None]


def _mean(xs) -> float | None:
    v = _vals(xs)
    return sum(v) / len(v) if v else None


def _pct(xs: Sequence[float], p: float) -> float | None:
    v = sorted(_vals(xs))
    if not v:
        return None
    i = min(len(v) - 1, max(0, round(p * (len(v) - 1))))
    return v[i]


def _sum(xs) -> float:
    return sum(_vals(xs))


def _kr(kwh: float, ore: float | None, tariff: Tariff) -> float:
    return kwh * tariff.total_ore(ore or 0.0) / 100


def _num(v: float, d: int = 0) -> str:
    s = f"{v:.{d}f}".replace(".", ",")
    return s


def _span(h0: int, h1: int) -> str:
    return f"{h0:02d}–{h1 % 24:02d}"


# ---------- varmvatten ----------

def hot_water_profile(samples: Sequence[Sample], s: InsightSettings) -> list[float]:
    """Uppskattat tappvatten (kWh värme) per timme på dygnet, medel över dygnen.

    Tappning syns som att beredaren svalnar när pumpen inte laddar. Långsam
    stilleståndsförlust (under 0,5° på en timme) räknas inte som tappning.
    """
    per_hour: list[list[float]] = [[] for _ in range(24)]
    prev: Sample | None = None
    for x in samples:
        if prev and prev.hw_temp is not None and x.hw_temp is not None:
            charging = (x.el_hw or 0) > 0.05
            drop = prev.hw_temp - x.hw_temp
            draw = drop * s.kwh_per_degree if (not charging and drop >= 0.5) else 0.0
            per_hour[x.hour].append(draw)
        prev = x
    return [round(_mean(v) or 0.0, 3) for v in per_hour]


def _hourly_mean(samples: Sequence[Sample], attr: str) -> list[float | None]:
    per_hour: list[list[float]] = [[] for _ in range(24)]
    for x in samples:
        v = getattr(x, attr)
        if v is not None:
            per_hour[x.hour].append(v)
    return [_mean(v) for v in per_hour]


def _hw_block(samples, s: InsightSettings, tariff: Tariff, days: int) -> list[Suggestion]:
    draw = hot_water_profile(samples, s)
    charge = _hourly_mean(samples, "el_hw")
    price = _hourly_mean(samples, "price")
    full = _pct([x.hw_temp for x in samples], 0.9)
    if full is None or all(p is None for p in price):
        return []
    margin = (full - s.hw_floor) * s.kwh_per_degree
    best: list[tuple[float, int, int, float]] = []
    for length in (2, 3):
        for h0 in range(6, 23 - length):
            w = range(h0, h0 + length)
            before = range(h0 - 3, h0)
            moved = sum(charge[h] or 0 for h in w)
            if moved < 0.2:
                continue
            need = sum(draw[h] for h in w)
            if need > margin * 0.7:
                continue  # tanken räcker inte genom fönstret
            pw = _mean([price[h] for h in w])
            pb = _mean([price[h] for h in before])
            if pw is None or pb is None or pw <= pb:
                continue
            per_day = _kr(moved, pw, tariff) - _kr(moved, pb, tariff)
            best.append((per_day * 365, h0, h0 + length, moved))
    best.sort(reverse=True)
    out: list[Suggestion] = []
    taken: set[int] = set()
    for kr_year, h0, h1, moved in best:
        if kr_year < 50 or taken & set(range(h0 - 1, h1 + 1)):
            continue
        taken |= set(range(h0, h1))
        out.append(
            Suggestion(
                id=f"vv-sparr-{h0}-{h1}",
                kind="flytta",
                title=f"Ladda inte varmvatten {_span(h0, h1)}",
                text=(
                    f"Pumpen laddar i snitt {_num(moved, 1)} kWh varmvatten {_span(h0, h1)}, när elen brukar vara dyr. "
                    f"Ni tappar lite då, och tanken räcker med god marginal över {fmt_deg(s.hw_floor)}. "
                    f"Ladda i stället timmarna före. Görs i pumpens schema för varmvatten, "
                    f"eller av styrningen när registret är verifierat. Byggt på {days} dygn."
                ),
                kwh_year=0.0,
                kr_year=kr_year,
                where="pumpen",
            )
        )
        if len(out) == 2:
            break
    return out


def _hw_temp(samples, s: InsightSettings, tariff: Tariff, hw_kwh_day: float, avg_price: float) -> Suggestion | None:
    low = _pct([x.hw_temp for x in samples], 0.05)
    if low is None or hw_kwh_day <= 0:
        return None
    room = low - (s.hw_floor + 5)
    if room < 2:
        return None
    deg = min(4, int(room))
    kwh = hw_kwh_day * 365 * PER_DEGREE_HOT_WATER * deg
    return Suggestion(
        id="vv-temp",
        kind="sanka",
        title=f"Sänk varmvattnet {deg}°",
        text=(
            f"Varmvattnet går nästan aldrig under {fmt_deg(low)}. Det är mer än ni behöver. "
            f"{deg}° lägre stopptemperatur ger pumpen bättre verkningsgrad och mindre förluster. "
            "Låt pumpens legionellafunktion (periodisk extra varmvatten) vara kvar."
        ),
        kwh_year=kwh,
        kr_year=_kr(kwh, avg_price, tariff),
        where="pumpen",
    )


# ---------- värme ----------

def _annual_heat_kwh(samples, s: InsightSettings) -> float | None:
    el = 0.0
    dh = 0.0
    for x in samples:
        if x.el_heat is None or x.outdoor is None:
            continue
        el += x.el_heat
        dh += max(0.0, s.degree_base - x.outdoor)
    if dh < 24 * 3:  # för varmt eller för lite data för att skala
        return None
    return el / dh * s.annual_degree_days * 24


def _rooms(samples, rules: Sequence[RoomRule], annual: float | None, avg_price: float, tariff: Tariff) -> list[Suggestion]:
    stats = []
    for r in rules:
        if not r.follows_pump:
            continue
        diffs = []
        for x in samples:
            t = x.rooms.get(r.key)
            if t is not None:
                diffs.append(t - r.target_at(x.hour))
        if len(diffs) < 24:
            continue
        low = [x.rooms.get(r.key) for x in samples if x.rooms.get(r.key) is not None]
        floor_margin = (_pct(low, 0.05) - r.hard_min) if r.hard_min is not None else None
        stats.append((r, _mean(diffs), floor_margin))
    if not stats:
        return []
    out: list[Suggestion] = []
    # Hela huset: pumpen kan sänkas så mycket som det minst överhettade rummet tål.
    can = min(min(d, m if m is not None else d) for _, d, m in stats)
    can = int(can * 2) / 2  # halva grader, avrundat nedåt
    if can >= 0.5:
        warm = ", ".join(f"{r.name.lower()} {fmt_deg(r.target + d)}" for r, d, _ in stats)
        kwh = annual * PER_DEGREE_INDOOR * can if annual else None
        out.append(
            Suggestion(
                id=f"rum-sank-{_num(can, 1)}",
                kind="sanka",
                title=f"Sänk värmen {_num(can, 1)}°",
                text=(
                    f"Alla rum är varmare än era mål (i snitt {warm}). "
                    f"Rumstemperaturinställningen på pumpen kan sänkas {_num(can, 1)}° utan att något rum går under sitt mål. "
                    "Varje grad sparar ungefär 5 % av värmen."
                ),
                kwh_year=kwh,
                kr_year=_kr(kwh, avg_price, tariff) if kwh else None,
                where="pumpen",
            )
        )
    # Ojämn fördelning: ett rum mycket varmare än det som begränsar.
    hot = max(stats, key=lambda x: x[1])
    lim = min(stats, key=lambda x: min(x[1], x[2] if x[2] is not None else x[1]))
    if hot[0].key != lim[0].key and hot[1] - max(can, 0) >= 1.0:
        out.append(
            Suggestion(
                id=f"rum-jamna-{hot[0].key}",
                kind="sanka",
                title=f"Skruva ner elementen i {hot[0].name.lower()}",
                text=(
                    f"{hot[0].name} är i snitt {_num(hot[1], 1)}° varmare än målet, medan {lim[0].name.lower()} "
                    "begränsar hur mycket pumpen kan sänkas. Vrid termostatventilerna där ett steg. "
                    "När värmen är jämnare fördelad kan pumpen sänkas, och då kommer ett nytt förslag."
                ),
            )
        )
    return out


def _aux(samples, avg_price: float, tariff: Tariff) -> Suggestion | None:
    kwh = _sum(x.el_aux for x in samples[-24 * 7 :])
    if kwh < 0.5:
        return None
    hours = sorted({x.t[5:13].replace("T", " kl ") for x in samples[-24 * 7 :] if (x.el_aux or 0) > 0.05})
    return Suggestion(
        id="elpatron",
        kind="varning",
        title="Elpatronen har gått",
        text=(
            f"Elpatronen drog {_num(kwh, 1)} kWh senaste veckan ({len(hours)} timmar, senast {hours[-1] if hours else 'okänt'}). "
            "Den ska stå på noll. Kontrollera att styrningen inte förvärmt för snabbt och att tillsatsen inte är påslagen i pumpens meny."
        ),
        kwh_year=None,
        kr_year=_kr(kwh, avg_price, tariff) * 52,
    )


def _heater(samples, s: InsightSettings, avg_price: float, tariff: Tariff) -> Suggestion | None:
    week = samples[-24 * 7 :]
    kwh = _sum(x.el_heater for x in week)
    if kwh < 2:
        return None
    cost = _kr(kwh, avg_price, tariff)
    pump = cost / s.pump_cop
    year_saved = (cost - pump) * s.heating_weeks
    return Suggestion(
        id="flakt",
        kind="sanka",
        title="Värm källaren med pumpen i stället",
        text=(
            f"Fläkten i källaren drog {_num(kwh)} kWh senaste veckan, ca {_num(cost)} kr. "
            f"Samma värme från bergvärmen hade kostat ca {_num(pump)} kr. "
            "Ett större vattenburet element i källaren, inkopplat av en rörfirma, betalar sig på några år."
        ),
        kwh_year=kwh * (1 - 1 / s.pump_cop) * s.heating_weeks,
        kr_year=year_saved,
    )


def _baseload(samples, s: InsightSettings, avg_price: float, tariff: Tariff) -> Suggestion | None:
    night = []
    for x in samples:
        if x.el_house is None or not (1 <= x.hour < 5):
            continue
        other = x.el_house - sum(v or 0 for v in (x.el_heat, x.el_hw, x.el_aux, x.el_heater))
        night.append(max(0.0, other))
    if len(night) < 4 * 5:
        return Suggestion(
            id="mat-huset",
            kind="mata",
            title="Mät hela husets el",
            text=(
                "Hubben ser bara pumpen. En HAN-läsare på elmätaren (P1-porten, slås på hos Jönköping Energi) "
                "visar resten: standby, frysar, tvätt, bil. Då kan hubben hitta förbrukning som går att ta bort."
            ),
        )
    base_w = (_pct(night, 0.2) or 0) * 1000
    if base_w < s.normal_baseload_w + 100:
        return None
    extra_kwh = (base_w - s.normal_baseload_w) / 1000 * 8760
    return Suggestion(
        id="standby",
        kind="sanka",
        title=f"Huset drar alltid {_num(base_w)} W",
        text=(
            f"På natten drar huset minst {_num(base_w)} W utöver värmen. Vanligt är 100–200 W. "
            "Gå runt med en mätkontakt: gamla frysar, nätverksprylar, tv-boxar, varmhållning och golvvärme i badrum brukar ligga bakom."
        ),
        kwh_year=extra_kwh,
        kr_year=_kr(extra_kwh, avg_price, tariff),
    )


# ---------- sammanfattning ----------

def _week(samples, tariff: Tariff, s: InsightSettings) -> dict:
    out = {}
    for key in ("el_heat", "el_hw", "el_aux", "el_heater"):
        kwh = _sum(getattr(x, key) for x in samples)
        kr = sum(_kr(getattr(x, key) or 0, x.price, tariff) for x in samples)
        out[key] = {"kwh": round(kwh, 1), "kr": round(kr)}
    dh = sum(max(0.0, s.degree_base - x.outdoor) for x in samples if x.outdoor is not None)
    heat = _sum(x.el_heat for x in samples if x.outdoor is not None)
    out["kwh_per_degree_day"] = round(heat / dh * 24, 2) if dh >= 24 else None
    return out


def effect(samples: Sequence[Sample], since: str, s: InsightSettings = InsightSettings()) -> dict | None:
    """Värmens el per graddag före och efter ett datum (7 dygn vardera). None om för lite data."""
    before = [x for x in samples if x.day < since][-24 * 7 :]
    after = [x for x in samples if x.day >= since][: 24 * 7]
    if len(before) < 24 * 5 or len(after) < 24 * 5:
        return None

    def per_dd(xs):
        dh = sum(max(0.0, s.degree_base - x.outdoor) for x in xs if x.outdoor is not None and x.el_heat is not None)
        el = _sum(x.el_heat for x in xs if x.outdoor is not None)
        return el / dh * 24 if dh >= 24 else None

    b, a = per_dd(before), per_dd(after)
    if not b or a is None:
        return None
    return {"before": round(b, 2), "after": round(a, 2), "pct": round((a / b - 1) * 100)}


def analyze(
    samples: Sequence[Sample],
    rules: Sequence[RoomRule],
    tariff: Tariff = Tariff(),
    settings: InsightSettings = InsightSettings(),
    dismissed: Sequence[str] = (),
) -> Insights:
    samples = sorted(samples, key=lambda x: x.t)
    days = len({x.day for x in samples})
    if days < MIN_DAYS:
        return Insights(
            days,
            True,
            {},
            [],
            f"Hubben lär sig er förbrukning. {days} av {MIN_DAYS} dygn mätta, sedan kommer förslag.",
        )
    s = settings
    last7 = samples[-24 * 7 :]
    prev7 = samples[-24 * 14 : -24 * 7]
    avg_price = _mean(x.price for x in last7) or 0.0
    hw_kwh_day = _sum(x.el_hw for x in last7) / 7
    annual = _annual_heat_kwh(samples, s)
    profile = hot_water_profile(samples, s)
    peak = [h for h in sorted(range(24), key=lambda h: -profile[h])[:3] if profile[h] >= 0.1]

    week = _week(last7, tariff, s)
    before = _week(prev7, tariff, s) if len(prev7) >= 24 * 6 else None
    trend = None
    if before and week["kwh_per_degree_day"] and before["kwh_per_degree_day"]:
        trend = round((week["kwh_per_degree_day"] / before["kwh_per_degree_day"] - 1) * 100)
    hw_paid = _mean(x.price for x in last7 if (x.el_hw or 0) > 0.05)
    summary = {
        "week": week,
        "trend_pct": trend,
        "annual_heat_kwh": round(annual) if annual else None,
        "hw_profile": profile,
        "hw_kwh_heat_day": round(sum(profile), 1),
        "hw_peak_hours": sorted(peak),
        "hw_price_paid": round(hw_paid) if hw_paid is not None else None,
        "avg_price": round(avg_price),
    }

    sug: list[Suggestion] = []
    for x in (_aux(last7, avg_price, tariff),):
        if x:
            sug.append(x)
    sug += _rooms(samples[-24 * 14 :], rules, annual, avg_price, tariff)
    sug += _hw_block(samples[-24 * 14 :], s, tariff, days)
    for x in (
        _hw_temp(samples[-24 * 14 :], s, tariff, hw_kwh_day, avg_price),
        _heater(samples, s, avg_price, tariff),
        _baseload(samples[-24 * 14 :], s, avg_price, tariff),
    ):
        if x:
            sug.append(x)
    sug = [x for x in sug if x.id not in set(dismissed)]
    # Varningar först, sedan störst nytta i kronor, mätförslag sist.
    sug.sort(key=lambda x: ({"varning": 0, "mata": 2}.get(x.kind, 1), -(x.kr_year or 0)))

    parts = []
    w = week["el_heat"]["kwh"] + week["el_hw"]["kwh"]
    parts.append(f"Senaste veckan drog pumpen {_num(w)} kWh, ca {_num(week['el_heat']['kr'] + week['el_hw']['kr'])} kr.")
    if trend is not None and abs(trend) >= 3:
        parts.append(
            f"Väderkorrigerat är det {abs(trend)} % {'mindre' if trend < 0 else 'mer'} än veckan innan."
        )
    if peak:
        parts.append(f"Mest varmvatten går åt kring {', '.join(f'{h:02d}' for h in sorted(peak))}.")
    if not sug:
        parts.append("Inget att föreslå just nu.")
    return Insights(days, False, summary, sug, " ".join(parts))
