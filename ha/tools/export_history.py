#!/usr/bin/env python3
"""Exportera historik från Home Assistant till CSV för simulatorn.

    export HA_URL=http://homeassistant.local:8123
    export HA_TOKEN=<långlivad token, skapas under din profil i HA>
    python3 ha/tools/export_history.py --days 7 > data/forra-veckan.csv
    python3 -m heatplan.simulate data/forra-veckan.csv

Hämtar elpris och utetemperatur, räknar medel per timme och skriver
`time,price,outdoor`. Bara läsning; inget ändras i HA. Token läses från
miljön och skrivs aldrig till fil.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import datetime, timedelta, timezone


def fetch(url: str, token: str, entity: str, start: datetime, end: datetime) -> list[dict]:
    q = urllib.parse.urlencode(
        {"filter_entity_id": entity, "end_time": end.isoformat(), "minimal_response": "", "no_attributes": ""}
    )
    req = urllib.request.Request(
        f"{url}/api/history/period/{urllib.parse.quote(start.isoformat())}?{q}",
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=60) as r:
        data = json.load(r)
    return data[0] if data else []


def hourly(states: list[dict]) -> dict[datetime, float]:
    buckets: dict[datetime, list[float]] = defaultdict(list)
    for s in states:
        try:
            v = float(s["state"])
        except (KeyError, ValueError):
            continue
        t = datetime.fromisoformat(s.get("last_changed") or s["last_updated"]).astimezone()
        buckets[t.replace(minute=0, second=0, microsecond=0)].append(v)
    return {k: sum(v) / len(v) for k, v in buckets.items()}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=7)
    ap.add_argument("--price", default="sensor.claude_home_elpris")
    ap.add_argument("--outdoor", default="sensor.thermia_outdoor_temperature")
    args = ap.parse_args()
    url = os.environ.get("HA_URL", "http://homeassistant.local:8123").rstrip("/")
    token = os.environ.get("HA_TOKEN")
    if not token:
        print("Sätt HA_TOKEN (långlivad token).", file=sys.stderr)
        return 1
    end = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    start = end - timedelta(days=args.days)
    prices = hourly(fetch(url, token, args.price, start, end))
    outdoor = hourly(fetch(url, token, args.outdoor, start, end))
    print("time,price,outdoor")
    last_out = 0.0
    for t in sorted(prices):
        last_out = outdoor.get(t, last_out)
        print(f"{t.strftime('%Y-%m-%dT%H:%M')},{prices[t]:.1f},{last_out:.1f}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
