"""Street profile from the OSM street file: which street a point lies on and what kind of street it is.

Pure Python (no database), so the change generator script can use it too. Three street types are enough for the
demo: arterial (multi-lane, main roads), collector (district streets) and local (residential, living streets, 30 km/h).
"""

import json
import math
import re
import unicodedata
from functools import lru_cache
from pathlib import Path

ROOT = next(p for p in Path(__file__).resolve().parents if (p / "data" / "public").is_dir())
FILE = ROOT / "data/public/osm_poznan/ulice.geojson"
CELL = 100.0  # grid cell in metres
LAT0 = 52.4
KX, KY = 111320 * math.cos(math.radians(LAT0)), 110540
TYPES = {
    "arteria": "arteria wielopasowa / główna",
    "zbiorcza": "ulica zbiorcza",
    "osiedlowa": "ulica osiedlowa lub strefa zamieszkania",
}
MAIN = {
    "motorway",
    "trunk",
    "primary",
    "motorway_link",
    "trunk_link",
    "primary_link",
    "secondary",
    "secondary_link",
}
LOCAL = {"residential", "living_street", "unclassified", "service", "pedestrian"}


def _number(value):
    try:
        return float(str(value).split(";")[0].split()[0])
    except (TypeError, ValueError, IndexError):
        return None


def street_type(props):
    highway, lanes, speed = (
        props.get("highway"),
        _number(props.get("lanes")),
        _number(props.get("maxspeed")),
    )
    if highway in MAIN or (lanes or 0) >= 4 or (speed or 0) >= 60:
        return "arteria"
    if highway in LOCAL or (speed is not None and speed <= 30):
        return "osiedlowa"
    return "zbiorcza"


def _xy(lon, lat):
    return lon * KX, lat * KY


@lru_cache(maxsize=1)
def segments():
    """All street segments as projected point lists plus a grid index."""
    items, grid = [], {}
    for f in json.loads(FILE.read_text(encoding="utf-8"))["features"]:
        geometry = f["geometry"]
        lines = [geometry["coordinates"]] if geometry["type"] == "LineString" else geometry["coordinates"]
        props = f["properties"]
        for line in lines:
            points = [_xy(lon, lat) for lon, lat in line]
            index = len(items)
            items.append((points, props, line))
            for x, y in points:
                grid.setdefault((int(x // CELL), int(y // CELL)), set()).add(index)
            for (x1, y1), (x2, y2) in zip(points, points[1:]):
                steps = int(math.hypot(x2 - x1, y2 - y1) // CELL)
                for k in range(1, steps + 1):
                    t = k / (steps + 1)
                    x, y = x1 + (x2 - x1) * t, y1 + (y2 - y1) * t
                    grid.setdefault((int(x // CELL), int(y // CELL)), set()).add(index)
    return items, grid


def _distance(px, py, points):
    best = math.inf
    for (x1, y1), (x2, y2) in zip(points, points[1:]):
        dx, dy = x2 - x1, y2 - y1
        t = (
            0.0
            if dx == dy == 0
            else max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)))
        )
        best = min(best, math.hypot(px - x1 - t * dx, py - y1 - t * dy))
    return best


PREFIXES = {"ul", "ulica", "al", "aleja", "aleje", "os", "osiedle", "pl", "plac", "rondo", "most"}


def _plain(text):
    text = text.lower().replace("ł", "l")
    return unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()


def street_of(address):
    """Street part of an address: 'ul. Święty Marcin 33/2' -> 'swiety marcin'. None when nothing is left."""
    if not address:
        return None
    words = re.findall(r"[a-z]+", _plain(re.split(r"\d", address, maxsplit=1)[0]))
    words = [w for w in words if w not in PREFIXES]
    name = " ".join(words)
    return name if len(name) >= 4 else None


def same_street(osm_name, wanted):
    if not osm_name or not wanted:
        return False
    osm = " ".join(re.findall(r"[a-z]+", _plain(osm_name)))
    return osm == wanted or wanted in osm or (len(osm) >= 4 and osm in wanted)


def profile(lat, lon, radius=40.0, name=None, name_radius=150.0):
    """Street of a point and its type; None when the point is not on a mapped street.

    With an address (name) the segment of that street within name_radius wins: a case on Święty Marcin should not
    take the type of a living street that happens to be 20 m closer. Without a match: the nearest segment in radius.
    """
    items, grid = segments()
    px, py = _xy(lon, lat)
    cx, cy = int(px // CELL), int(py // CELL)
    wanted = street_of(name)
    best, found, named, named_d = radius, None, None, name_radius
    reach = math.ceil(max(radius, name_radius if wanted else 0) / CELL)
    span = range(-reach, reach + 1)
    for i in {i for dx in span for dy in span for i in grid.get((cx + dx, cy + dy), ())}:
        d = _distance(px, py, items[i][0])
        if d <= best:
            best, found = d, items[i][1]
        if wanted and d <= named_d and same_street(items[i][1].get("name"), wanted):
            named_d, named = d, items[i][1]
    matched = "najbliższy odcinek"
    if named:
        best, found, matched = named_d, named, "ulica z adresu"
    if not found:
        return None
    kind = street_type(found)
    return {
        "street": found.get("name") or found.get("ref") or "ulica bez nazwy",
        "type": kind,
        "type_label": TYPES[kind],
        "highway": found.get("highway"),
        "lanes": _number(found.get("lanes")),
        "maxspeed": _number(found.get("maxspeed")),
        "lit": found.get("lit"),
        "surface": found.get("surface"),
        "osm_id": found.get("osm_id"),
        "distance_m": round(best),
        "matched_by": matched,
        "source": "OpenStreetMap (ODbL), ulice.geojson",
    }
