"""Smart map (T22): public layers in PostGIS and the catalog's infrastructure check for a place.

A candidate action is rejected when the catalog says what it presupposes and the map contradicts it, for example
a new cycle path where one already exists within the catalog radius. The reason names the nearest object.
"""

import csv
import json
import sys

from fastapi import APIRouter, Depends, Query
from sqlalchemy import text as sql

from app.city_reports import PROBLEMS, READERS
from app.core import ROOT, city_engine, fail, one, query, roles

router = APIRouter()
DATA = ROOT / "data/public"
CATALOG = json.loads((ROOT / "config/interventions.json").read_text(encoding="utf-8"))
OSM = "OpenStreetMap (ODbL), Overpass API"
CITY = "Miasto Poznań (poznan.pl/opendata)"
# layer -> (label, geometry, file, kind property)
LAYERS = {
    "districts": ("Granice osiedli", "polygon", "poznan_opendata/osiedla.json", None),
    "cycleway": ("Drogi i pasy rowerowe", "line", "osm_poznan/drogi_rowerowe.geojson", "highway"),
    "tram": ("Torowiska tramwajowe", "line", "osm_poznan/torowiska_tramwajowe.geojson", "railway"),
    "crossing": (
        "Przejścia dla pieszych",
        "point",
        "osm_poznan/przejscia_dla_pieszych.geojson",
        "crossing",
    ),
    "signal": ("Sygnalizacja świetlna", "point", "osm_poznan/sygnalizacja_swietlna.geojson", "highway"),
    "calming": ("Uspokojenie ruchu", "point", "osm_poznan/uspokojenie_ruchu.geojson", "traffic_calming"),
    "tram_crossing": (
        "Przejazdy przez tory",
        "point",
        "osm_poznan/przejazdy_przez_tory.geojson",
        "railway",
    ),
    "counters": ("Liczniki ruchu rowerowego", "point", "poznan_opendata/liczniki_rowerowe.csv", None),
    "clusters": ("Skupiska zgłoszeń Smart City", "point", None, None),
}
ONE = {
    "cycleway": "droga rowerowa",
    "tram": "torowisko",
    "crossing": "przejście dla pieszych",
    "signal": "sygnalizacja świetlna",
    "calming": "element uspokojenia ruchu",
    "tram_crossing": "przejazd przez tory",
}


def _fetched(path):
    meta = path.parent / "_zrodla.jsonl"
    for line in meta.read_text(encoding="utf-8").splitlines() if meta.exists() else []:
        item = json.loads(line) if line.strip() else {}
        if item.get("plik") == path.name:
            return item.get("pobrano")
    return None


def _rows(layer, path, kind):
    if layer == "counters":
        with path.open(encoding="utf-8-sig", newline="") as handle:
            for r in csv.DictReader(handle, delimiter=";"):
                point = {"type": "Point", "coordinates": [float(r["lon"]), float(r["lat"])]}
                props = {
                    "daily_avg": int(float(r["srednio_rowerow_na_dzien"] or 0)),
                    "total": int(float(r["razem"] or 0)),
                }
                yield r["id"], r["nazwa"], "licznik", props, point
        return
    for f in json.loads(path.read_text(encoding="utf-8"))["features"]:
        p = f.get("properties") or {}
        source_id = f"{p.get('osm_type', '')}/{p.get('osm_id', '')}" if p.get("osm_id") else None
        yield source_id, p.get("name"), p.get(kind) if kind else None, {}, f["geometry"]


def load():
    counts = {}
    with city_engine.begin() as db:
        query(db, "DELETE FROM city.map_features")
        for layer, (_, _, file, kind) in LAYERS.items():
            if not file:
                continue
            path = DATA / file
            source = CITY if file.startswith("poznan_opendata") else OSM
            batch = [
                {
                    "layer": layer,
                    "sid": sid,
                    "name": name,
                    "kind": k,
                    "props": json.dumps(props),
                    "geom": json.dumps(geom),
                    "source": source,
                    "fetched": _fetched(path),
                }
                for sid, name, k, props, geom in _rows(layer, path, kind)
            ]
            db.execute(
                sql(
                    """INSERT INTO city.map_features(layer,source_id,name,kind,properties,geometry,geometry_m,source,fetched_at)
                       SELECT :layer,:sid,:name,:kind,CAST(:props AS jsonb),g,ST_Transform(g,2180),:source,
                         CAST(:fetched AS timestamptz)
                       FROM (SELECT ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(:geom),4326)) AS g) x"""
                ),
                batch,
            )
            counts[layer] = len(batch)
        query(db, "ANALYZE city.map_features")
    return counts


@router.post("/city/map/import")
def import_layers(user=Depends(roles("analyst"))):
    return {"layers": load()}


@router.get("/city/map/layers")
def layers(user=Depends(READERS)):
    with city_engine.connect() as db:
        counts = {
            r["layer"]: dict(r)
            for r in query(
                db,
                "SELECT layer, count(*) AS count, min(source) AS source FROM city.map_features GROUP BY 1",
            )
        }
        clusters = one(db, "SELECT count(*) AS n FROM city.report_clusters")["n"]
    items = []
    for layer, (label, geometry, _, _) in LAYERS.items():
        row = counts.get(layer, {})
        count = clusters if layer == "clusters" else row.get("count", 0)
        source = (
            "Zgłoszenia Smart City, reguły smartcity-1" if layer == "clusters" else row.get("source", "")
        )
        items.append(
            {"layer": layer, "label": label, "count": count, "geometry": geometry, "source": source}
        )
    return {"items": items}


def _bbox(bbox):
    if not bbox:
        return None
    try:
        west, south, east, north = map(float, bbox.split(","))
        if not (-180 <= west <= east <= 180 and -90 <= south <= north <= 90):
            raise ValueError
    except ValueError:
        fail(422, "INVALID_BBOX")
    return {"w": west, "s": south, "e": east, "n": north}


@router.get("/city/map/layer/{layer}")
def layer(
    layer: str,
    bbox: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    user=Depends(READERS),
):
    if layer not in LAYERS:
        fail(404, "UNKNOWN_LAYER")
    box = _bbox(bbox)
    params = {"layer": layer} | (box or {})
    with city_engine.connect() as db:
        if layer == "clusters":
            box_sql = " AND ST_Intersects(c.centroid, ST_MakeEnvelope(:w,:s,:e,:n,4326))" if box else ""
            if date_from or date_to:
                date_conds = []
                if date_from:
                    date_conds.append("r.reported_at >= CAST(:date_from AS date)")
                    params["date_from"] = date_from
                if date_to:
                    date_conds.append("r.reported_at < CAST(:date_to AS date) + interval '1 day'")
                    params["date_to"] = date_to
                r_where = " AND ".join(date_conds)
                rows = query(
                    db,
                    f"""SELECT ST_AsGeoJSON(c.centroid)::json AS geometry, jsonb_build_object(
                          'id', c.id, 'problem_code', c.problem_code, 'report_count', count(r.id),
                          'radius_m', round(c.radius_m), 'address', c.address, 'name', c.address,
                          'kind', c.problem_code, 'first_at', min(r.reported_at), 'last_at', max(r.reported_at)
                        ) AS props
                        FROM city.report_clusters c
                        JOIN city.reports r ON r.cluster_id = c.id
                        WHERE {r_where}{box_sql}
                        GROUP BY c.id""",
                    **params,
                )
            else:
                where = " WHERE ST_Intersects(centroid, ST_MakeEnvelope(:w,:s,:e,:n,4326))" if box else ""
                rows = query(
                    db,
                    """SELECT ST_AsGeoJSON(centroid)::json AS geometry, jsonb_build_object('id', id,
                         'problem_code', problem_code, 'report_count', report_count, 'radius_m', round(radius_m),
                         'address', address, 'name', address, 'kind', problem_code,
                         'first_at', first_at, 'last_at', last_at) AS props
                       FROM city.report_clusters"""
                    + where,
                    **params,
                )
        else:
            where = " AND ST_Intersects(geometry, ST_MakeEnvelope(:w,:s,:e,:n,4326))" if box else ""
            rows = query(
                db,
                """SELECT ST_AsGeoJSON(geometry, 6)::json AS geometry,
                     properties || jsonb_build_object('name', name, 'kind', kind) AS props
                   FROM city.map_features WHERE layer=:layer"""
                + where,
                **params,
            )
        features = []
        for r in rows:
            props = dict(r["props"])
            if layer == "clusters":
                props["problem_label"] = PROBLEMS.get(props["problem_code"], ("", props["problem_code"]))[1]
            features.append({"type": "Feature", "geometry": r["geometry"], "properties": props})
        return {"type": "FeatureCollection", "features": features}


def check_place(db, lat, lon, problem):
    """Evaluate every catalog map action for this problem against existing infrastructure around the point."""
    items = []
    for action in CATALOG.get("map_actions", []):
        if problem not in action["problem_codes"]:
            continue
        rule = action.get("check")
        item = {k: action[k] for k in ("code", "title", "candidate_unit")} | {"check": None, "found": None}
        if not rule:
            items.append(item | {"status": "no_check", "reason": action["rationale"]})
            continue
        found = query(
            db,
            """SELECT name,
                 round(ST_Distance(geometry_m, ST_Transform(ST_SetSRID(ST_MakePoint(:lon,:lat),4326),2180))) AS distance_m
               FROM city.map_features WHERE layer=:layer
                 AND ST_DWithin(geometry_m, ST_Transform(ST_SetSRID(ST_MakePoint(:lon,:lat),4326),2180), :radius)
               ORDER BY distance_m LIMIT 1""",
            lon=lon,
            lat=lat,
            layer=rule["layer"],
            radius=rule["radius_m"],
        ).first()
        found = dict(found) if found else None
        if found:
            found["name"] = ONE[rule["layer"]] + (f" ({found['name']})" if found["name"] else "")
        label = LAYERS[rule["layer"]][0].lower()
        rejected = bool(found) if rule["reject_if"] == "exists" else not found
        if rejected and found:
            reason = f"{rule['reason']} Najbliżej: {found['name']}, {found['distance_m']:g} m (warstwa: {label})."
        elif rejected:
            reason = f"{rule['reason']} W promieniu {rule['radius_m']} m nie ma obiektu z warstwy: {label}."
        else:
            reason = action["rationale"] + (
                f" Sprawdzono: brak obiektu z warstwy „{label}” w promieniu {rule['radius_m']} m."
                if rule["reject_if"] == "exists"
                else f" Sprawdzono: {found['name']}, {found['distance_m']:g} m."
            )
        items.append(
            item
            | {
                "status": "rejected" if rejected else "justified",
                "reason": reason,
                "check": {
                    "layer": rule["layer"],
                    "label": label,
                    "radius_m": rule["radius_m"],
                    "rule": rule["reject_if"],
                },
                "found": found,
            }
        )
    order = {"justified": 0, "no_check": 1, "rejected": 2}
    return sorted(items, key=lambda i: order[i["status"]])


@router.get("/city/map/check")
def check(
    lat: float = Query(..., ge=52.2, le=52.6),
    lon: float = Query(..., ge=16.6, le=17.2),
    problem: str = "SOR",
    street: str | None = Query(None, max_length=200),
    user=Depends(READERS),
):
    from app.effects import as_checks, rank, readable_datasets

    datasets = readable_datasets(user)
    with city_engine.connect() as db:
        result = rank(db, lat, lon, problem, datasets, street_name=street)
        order = {"justified": 0, "no_check": 1, "rejected": 2}
        return {
            "problem": problem,
            "catalog_version": CATALOG["version"],
            "place": result["place"],
            "urgency": result["urgency"],
            "nearby_note": result["nearby_note"],
            "radius_note": "Rozwiązania z katalogu config/effects.json dobrane do problemu sprawy i sprawdzone z "
            "warunkami miejsca (typ ulicy, torowisko, istniejące obiekty OSM). Kontrole i audyty: "
            "config/interventions.json. Katalogi wymagają zatwierdzenia przez inżyniera ruchu.",
            "items": sorted(
                as_checks(result) + check_place(db, lat, lon, problem),
                key=lambda i: order[i["status"]],
            ),
        }


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    print(json.dumps(load(), ensure_ascii=False))
