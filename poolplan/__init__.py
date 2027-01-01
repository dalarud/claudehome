"""Poolplan: cirkulationspumpen för poolen mot spotpriset.

Som `heatplan`, men för sommaren: poolen behöver ett antal filtertimmar per dygn,
och planeraren lägger dem i dygnets billigaste timmar utan att pumpen startar för
ofta eller står still för länge. Deterministisk och utan AI. Se docs/09-pool.md.
"""

from .models import PoolPlan, PoolSettings
from .planner import build_pool_plan, in_season, need_hours

__all__ = ["PoolPlan", "PoolSettings", "build_pool_plan", "in_season", "need_hours"]
