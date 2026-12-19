"""Generate the SYNTHETIC register of infrastructure changes (data/synthetic/zmiany_infrastruktury.csv).

Only the changes are invented: type, real OSM street, place and construction dates. Events (Smart City reports)
stay real and are never modified. Changes are placed on streets with reports nearby so that before/after can be
measured, at least 300 m apart, and the type fits the street (no road diet on a two-lane street).
Usage: python scripts/generate_infra_changes.py [count]
"""

import csv
import json
import math
import random
import sys
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.streets import CELL, _xy, segments, street_type  # noqa: E402

ACTIONS = json.loads((ROOT / "config/effects.json").read_text(encoding="utf-8"))["actions"]
OUT = ROOT / "data/synthetic/zmiany_infrastruktury.csv"
DAYS = {
    "SPEED_LIMIT_30": (1, 14),
    "SPEED_HUMPS": (7, 30),
    "REFUGE_ISLAND": (30, 90),
    "RAISED_CROSSING": (14, 60),
    "SIGNAL_NEW": (60, 180),
    "CYCLEWAY_NEW": (90, 300),
    "ROUNDABOUT": (150, 400),
    "ROAD_DIET": (20, 90),
    "LIGHTING": (30, 120),
    "SURFACE_RENEWAL": (20, 120),
}
FIRST, LAST = date(2019, 3, 1), date(2025, 12, 31)


def density():
    grid = {}
    with open(ROOT / "data/public/smart_city/zgloszenia_2019_2026.csv", encoding="utf-8") as f:
        for row in csv.DictReader(f, delimiter=";"):
            try:
                x, y = _xy(float(row["lon"]), float(row["lat"]))
            except (TypeError, ValueError):
                continue
            key = (int(x // CELL), int(y // CELL))
            grid[key] = grid.get(key, 0) + 1
    return grid


def main(count=160):
    rng = random.Random(20261220)
    grid = density()
    candidates = []
    for points, props, line in segments()[0]:
        if not props.get("name") or props.get("highway") in {"motorway", "motorway_link", "service", "pedestrian"}:
            continue
        mid = len(line) // 2
        lon, lat = line[mid]
        x, y = points[mid]
        cx, cy = int(x // CELL), int(y // CELL)
        reports = sum(grid.get((cx + dx, cy + dy), 0) for dx in (-1, 0, 1) for dy in (-1, 0, 1))
        if reports >= 20:
            candidates.append((reports, lat, lon, x, y, props))
    rng.shuffle(candidates)
    candidates.sort(key=lambda c: -c[0] * rng.random())
    chosen, rows = [], []
    for reports, lat, lon, x, y, props in candidates:
        if len(rows) >= count:
            break
        if any(math.hypot(x - cx, y - cy) < 300 for cx, cy in chosen):
            continue
        kind = street_type(props)
        lanes = float(str(props.get("lanes") or 0).split(";")[0] or 0)
        options = [
            code
            for code, a in ACTIONS.items()
            if kind in a["streets"] and lanes >= a.get("min_lanes", 0)
        ]
        code = rng.choice(options)
        start = FIRST + timedelta(days=rng.randrange((LAST - FIRST).days))
        end = start + timedelta(days=rng.randint(*DAYS[code]))
        chosen.append((x, y))
        rows.append(
            {
                "id": f"ZM-{len(rows) + 1:03d}",
                "typ": code,
                "nazwa": ACTIONS[code]["title"],
                "ulica": props["name"],
                "osm_id": props.get("osm_id"),
                "klasa_osm": props.get("highway"),
                "lat": round(lat, 6),
                "lon": round(lon, 6),
                "rozpoczecie": start.isoformat(),
                "zakonczenie": end.isoformat(),
                "zrodlo": "SYNTETYCZNE — wygenerowane do demo, nie są to prawdziwe inwestycje miasta",
            }
        )
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT, "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]), delimiter=";")
        writer.writeheader()
        writer.writerows(rows)
    print(f"{len(rows)} zmian -> {OUT}")


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 160)
