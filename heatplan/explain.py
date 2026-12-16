"""Svenska förklaringar av planen.

Texterna är deterministiska mallar så att panelen alltid har något att visa,
även utan internet. Claude kan formulera om dem, men fakta kommer härifrån.
"""

from __future__ import annotations

from .models import Code, Plan, fmt_deg, fmt_num
from .savings import Estimate


def day_part(hour: int) -> str:
    if hour < 6:
        return "i natt"
    if hour < 10:
        return "i morse" if hour < 9 else "på förmiddagen"
    if hour < 12:
        return "på förmiddagen"
    if hour < 16:
        return "i eftermiddag"
    return "i kväll"


def when(plan: Plan, i: int) -> str:
    """Dagsdel för timme i planen, med "i morgon" när timmen ligger efter midnatt nästa dygn."""
    h = plan.hours[i]
    tomorrow = h.index >= 24 - plan.start_hour
    if not tomorrow or h.hour < 6:
        return day_part(h.hour)
    if h.hour < 10:
        return "i morgon bitti"
    if h.hour < 12:
        return "i morgon förmiddag"
    if h.hour < 16:
        return "i morgon eftermiddag"
    return "i morgon kväll"


def _span(plan: Plan, a: int, b: int) -> str:
    return f"{plan.hours[a].hour}–{(plan.hours[b - 1].hour + 1) % 24 or 24}"


def kr(x: float) -> str:
    return fmt_num(round(x), 0)


def plan_text(plan: Plan, est: Estimate | None = None, base_setpoint: float = 21.0) -> str:
    saves = plan.save_blocks()
    pre = plan.preheat_blocks()
    hw = plan.hot_water_blocks()

    if plan.flat_day and not hw:
        return "Elpriset är jämnt i dag. Jag kör som vanligt och håller " + fmt_deg(base_setpoint) + "."

    if not saves:
        parts = [f"Jag håller {fmt_deg(base_setpoint)} hela dagen"]
        if pre:
            a, b = pre[0]
            parts.append(f"värmer lite extra {when(plan, a)} före de dyraste timmarna")
        if hw:
            parts.append("flyttar varmvattnet till natten, då elen är billigast")
        text = ", ".join(parts[:-1]) + (" och " if len(parts) > 1 else "") + parts[-1] + "."
        text = text[0].upper() + text[1:]
        if est and est.saved_kr >= 1:
            text += f" Det sparar ungefär {kr(est.saved_kr)} kr i dag."
        return text

    a, b = max(saves, key=lambda r: sum(h.price for h in plan.hours[r[0] : r[1]]))
    peak = max(h.price for h in plan.hours[a:b])
    when_ = when(plan, a)
    price_part = (
        f"Elen kostar över {fmt_num(int(peak // 100), 0)} kr/kWh {when_} {_span(plan, a, b)}."
        if peak >= 100
        else f"Elen är som dyrast {when_} {_span(plan, a, b)}."
    )
    low = base_setpoint - plan.mode.max_drop
    if est is not None:
        low = max(low, round(est.min_temp * 2) / 2)
    pre_part = ""
    if pre:
        pa = [r for r in pre if r[1] <= a]
        if pa:
            pre_part = f"Jag värmer upp huset {when(plan, pa[-1][0])} och "
    body = (pre_part or "Jag ") + f"låter det svalna till {fmt_deg(low)} under toppen."
    body = body[0].upper() + body[1:]
    return f"{price_part} {body} Barnens rum hålls på 20° hela tiden."


def plan_aria(plan: Plan) -> str:
    names = {Code.NORMAL: "vanlig drift", Code.PREHEAT: "förvärmer", Code.SAVE: "sparar", Code.HOT_WATER: "varmvatten"}
    segs: list[list] = []
    for h in plan.hours:
        if segs and segs[-1][0] == h.code:
            segs[-1][2] = h.hour + 1
        else:
            segs.append([h.code, h.hour, h.hour + 1])
    return "Värmeplan: " + ", ".join(f"{a}–{b} {names[c]}" for c, a, b in segs)


def low_text(est: Estimate, plan: Plan) -> str:
    h = plan.hours[est.min_temp_index].hour
    t = round(est.min_temp, 1)
    if plan.mode.max_drop == 0 or not plan.save_blocks():
        return fmt_num(t, 1) + "°"
    return f"{fmt_num(t, 1)}° kl {h}"


def change_text(old: float, new: float, reason: str) -> str:
    """Dagbokstext för en ändrad förskjutning."""
    if new == 0 and old != 0:
        what = "Värmen är tillbaka på vanlig inställning."
    elif new > old:
        what = f"Värmen höjdes {fmt_num(new - old, 1)}° ({_signed(new)})."
    else:
        what = f"Värmen sänktes {fmt_num(old - new, 1)}° ({_signed(new)})."
    return what if not reason else f"{what} {reason[0].upper()}{reason[1:]}."


def _signed(x: float) -> str:
    return ("+" if x > 0 else "") + fmt_num(x, 1) + "°"
