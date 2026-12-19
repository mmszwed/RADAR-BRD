# -*- coding: utf-8 -*-
"""Pobiera warstwy infrastruktury Poznania z OpenStreetMap (Overpass API)
i zapisuje je jako GeoJSON (jeden plik na warstwę) + _zrodla.jsonl.

Tylko biblioteka standardowa. Uruchomienie:
  python -I osm_poznan.py                 -> wszystkie warstwy
  python -I osm_poznan.py przystanki      -> tylko wskazane warstwy
"""
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except AttributeError:
    pass

ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]
USER_AGENT = "smart-city-poznan-hackathon/0.1"
OUT_DIR = os.environ.get("OSM_OUT_DIR") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "dane_miejskie", "osm")
LICENCJA = "ODbL 1.0, © OpenStreetMap contributors"
ZRODLO = "OpenStreetMap / Overpass API"

AREA_TOKEN = "(area.a)"
# (tryb, deklaracja obszaru, zamiennik tokenu (area.a))
AREA_CANDIDATES = [
    ("admin_level_8",
     'area["name"="Poznań"]["boundary"="administrative"]["admin_level"="8"]->.a;',
     "(area.a)"),
    ("admin_level_6",
     'area["name"="Poznań"]["boundary"="administrative"]["admin_level"="6"]->.a;',
     "(area.a)"),
    ("bbox", "", "(52.29,16.73,52.51,17.08)"),
]

LAYERS = [
    ("drogi_rowerowe", [
        'way[highway=cycleway](area.a);',
        'way[highway][~"^cycleway(:left|:right|:both)?$"~"lane|track|shared_lane|opposite_lane|opposite_track|separate"](area.a);',
        'way[highway~"^(path|footway)$"][bicycle=designated](area.a);',
    ]),
    ("ulice", [
        'way[highway~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"](area.a);',
    ]),
    ("przejscia_dla_pieszych", [
        'node[highway=crossing](area.a);',
        'way[footway=crossing](area.a);',
    ]),
    ("sygnalizacja_swietlna", [
        'node[highway=traffic_signals](area.a);',
        'node[crossing=traffic_signals](area.a);',
    ]),
    ("torowiska_tramwajowe", [
        'way[railway=tram](area.a);',
    ]),
    ("przejazdy_przez_tory", [
        'node[railway~"^(tram_crossing|tram_level_crossing|level_crossing|crossing)$"](area.a);',
    ]),
    ("przystanki", [
        'node[highway=bus_stop](area.a);',
        'node[railway=tram_stop](area.a);',
        'node[public_transport~"^(platform|stop_position)$"](area.a);',
        'way[public_transport=platform](area.a);',
    ]),
    ("uspokojenie_ruchu", [
        'node[traffic_calming](area.a);',
        'way[traffic_calming](area.a);',
    ]),
    ("fotoradary_i_monitoring", [
        'node[highway=speed_camera](area.a);',
        'node[man_made=surveillance](area.a);',
        'relation[type=enforcement](area.a);',
    ]),
    ("parkingi_rowerowe_i_wypozyczalnie", [
        'node[amenity~"^(bicycle_parking|bicycle_rental|small_electric_vehicle_parking)$"](area.a);',
        'way[amenity=bicycle_parking](area.a);',
    ]),
    ("oswietlenie_uliczne", [
        'node[highway=street_lamp](area.a);',
    ]),
    ("generatory_ruchu", [
        'node[amenity~"^(school|kindergarten|hospital|university)$"](area.a);',
        'way[amenity~"^(school|kindergarten|hospital|university)$"](area.a);',
    ]),
    ("granice_osiedli", [
        'relation[boundary=administrative][admin_level~"^(9|10)$"](area.a);',
    ]),
]

AREA_KEYS = ("amenity", "leisure", "landuse", "building", "public_transport", "area", "natural", "place")


def build_query(statements, prelude, token):
    body = "\n".join(s.replace(AREA_TOKEN, token) for s in statements)
    has_non_node = any(not s.startswith("node") for s in statements)
    out = "out geom;" if has_non_node else "out;"
    return "[out:json][timeout:300];\n" + prelude + "\n(\n" + body + "\n);\n" + out


def post(query):
    """Wysyła zapytanie; zwraca (json, endpoint). Ponawia 429/504 po 30 s (max 3 próby),
    potem przechodzi do zapasowego endpointu."""
    data = urllib.parse.urlencode({"data": query}).encode("utf-8")
    last_err = "brak odpowiedzi"
    for endpoint in ENDPOINTS:
        for attempt in range(1, 4):
            req = urllib.request.Request(
                endpoint, data=data, method="POST",
                headers={"User-Agent": USER_AGENT,
                         "Content-Type": "application/x-www-form-urlencoded"})
            try:
                with urllib.request.urlopen(req, timeout=400) as resp:
                    raw = resp.read().decode("utf-8")
                result = json.loads(raw)
                remark = result.get("remark", "")
                if "runtime error" in remark and not result.get("elements"):
                    raise RuntimeError("remark: " + remark[:200])
                return result, endpoint
            except urllib.error.HTTPError as e:
                last_err = "HTTP %s z %s" % (e.code, endpoint)
                if e.code not in (429, 502, 503, 504):
                    break  # inny błąd (np. 400 = zły zapytanie) -> następny endpoint
            except (urllib.error.URLError, TimeoutError, ValueError, RuntimeError, OSError) as e:
                last_err = "%s z %s" % (e, endpoint)
            print("    ponowienie za 30 s (próba %d, %s)" % (attempt, last_err))
            if attempt < 3:
                time.sleep(30)
        print("    przechodzę do kolejnego endpointu")
    raise RuntimeError("Nie udało się pobrać: " + last_err)


def fetch_layer(name, statements, state):
    """Pierwsza warstwa wybiera tryb obszaru (admin 8 -> admin 6 -> bbox).
    Kolejne warstwy używają już wybranego trybu."""
    if state["mode"] is None:
        candidates = AREA_CANDIDATES
    else:
        candidates = [c for c in AREA_CANDIDATES if c[0] == state["mode"]]
    query, elements, endpoint = None, [], None
    for mode, prelude, token in candidates:
        query = build_query(statements, prelude, token)
        result, endpoint = post(query)
        elements = result.get("elements", [])
        if elements or state["mode"] is not None:
            state["mode"] = mode
            return query, elements, endpoint, mode
        print("  [%s] 0 elementów przy obszarze %s - próbuję dalej" % (name, mode))
        time.sleep(5)
    state["mode"] = "bbox"
    return query, elements, endpoint, "bbox"


def is_area(tags, coords):
    if "highway" in tags or "railway" in tags or "traffic_calming" in tags:
        return False
    closed = len(coords) >= 4 and coords[0] == coords[-1]
    if not closed:
        return False
    if tags.get("area") == "yes":
        return True
    return any(k in tags for k in AREA_KEYS)


def to_geojson(elements):
    feats = []
    nulls = 0
    for el in elements:
        tags = el.get("tags", {}) or {}
        props = dict(tags)
        props["osm_type"] = el.get("type")
        props["osm_id"] = el.get("id")
        t = el.get("type")
        geom = None
        if t == "node" and "lat" in el:
            geom = {"type": "Point", "coordinates": [el["lon"], el["lat"]]}
        elif t == "way":
            coords = [[p["lon"], p["lat"]] for p in el.get("geometry", [])]
            if len(coords) >= 2:
                if is_area(tags, coords):
                    geom = {"type": "Polygon", "coordinates": [coords]}
                else:
                    geom = {"type": "LineString", "coordinates": coords}
        elif t == "relation":
            lines = []
            for m in el.get("members", []):
                if m.get("type") == "way" and m.get("geometry"):
                    lines.append([[p["lon"], p["lat"]] for p in m["geometry"]])
            if lines:
                geom = {"type": "MultiLineString", "coordinates": lines}
        if geom is None:
            nulls += 1
        feats.append({"type": "Feature", "geometry": geom, "properties": props})
    return {"type": "FeatureCollection", "features": feats}, nulls


def write_zrodla(records_new):
    path = os.path.join(OUT_DIR, "_zrodla.jsonl")
    records = {}
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line:
                    rec = json.loads(line)
                    records[rec["plik"]] = rec
    for rec in records_new:
        records[rec["plik"]] = rec
    with open(path, "w", encoding="utf-8") as f:
        for rec in records.values():
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    wanted = sys.argv[1:]
    names = [n for n, _ in LAYERS]
    unknown = [w for w in wanted if w not in names]
    if unknown:
        print("Nieznane warstwy: %s" % unknown)
        return 2
    selected = [(n, s) for n, s in LAYERS if not wanted or n in wanted]

    state = {"mode": None}
    records = []
    errors = []
    for idx, (name, stmts) in enumerate(selected):
        if idx > 0:
            time.sleep(5)
        print("[%s] pobieram..." % name)
        try:
            query, elements, endpoint, mode = fetch_layer(name, stmts, state)
        except RuntimeError as e:
            print("  BŁĄD: %s" % e)
            errors.append(name)
            continue
        fc, nulls = to_geojson(elements)
        out_path = os.path.join(OUT_DIR, name + ".geojson")
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(fc, f, ensure_ascii=False)
        records.append({
            "plik": name + ".geojson",
            "zrodlo": ZRODLO,
            "zapytanie": query,
            "liczba_obiektow": len(elements),
            "pobrano": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "licencja": LICENCJA,
        })
        print("  OK: %d obiektow (bez geometrii: %d), obszar=%s, endpoint=%s"
              % (len(elements), nulls, mode, endpoint))

    if records:
        write_zrodla(records)
    if errors:
        print("Warstwy z błędem: %s" % errors)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
