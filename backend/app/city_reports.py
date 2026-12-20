"""Public Smart City reports (T20 + T21).

Import of the public file, deduplication, transport filter and problem type (each with a reason), clusters
and spatial links to SOR cases. Public reports carry no resident text, so the category decides; when a text
column exists, the shared rules engine reads it and its quote becomes the evidence.
"""

import csv
import hashlib
import io
import json
import os
import sys
from datetime import datetime
from pathlib import Path
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy import text as sql

from app.core import ROOT, access, city_engine, engine, fail, one, query, roles

if ROOT not in [Path(entry).resolve() for entry in sys.path]:
    sys.path.append(str(ROOT))
from prototypes.reguly.silnik import analizuj_zgloszenie  # noqa: E402

router = APIRouter()
RULESET = "smartcity-1"
SOURCE_FILE = Path(
    os.getenv("CITY_REPORTS_FILE", str(ROOT / "data/public/smart_city/zgloszenia_2019_2026.csv"))
)
SOURCE_URL = "https://api1.smartcitypoznan.pl/uploads/files/ReportFiles/notification-stat.json"
SOURCE_NAME = "Zgłoszenia z aplikacji Smart City Poznań"
LICENSE = "Dane publiczne udostępnione przez Miasto Poznań (poznan.pl/opendata)"
DUPLICATE_METERS = float(os.getenv("REPORT_DUPLICATE_METERS", "30"))
DUPLICATE_DAYS = int(os.getenv("REPORT_DUPLICATE_DAYS", "14"))
CLUSTER_METERS = float(
    os.getenv("REPORT_CLUSTER_METERS", "20")
)  # 50 m chained the dense centre into 800 m blobs
CLUSTER_MIN = int(os.getenv("REPORT_CLUSTER_MIN", "10"))
LINK_METERS = float(os.getenv("REPORT_LINK_METERS", "100"))
BOX = (52.2, 52.6, 16.6, 17.2)  # Poznań with margin; points outside are kept without geometry

PROBLEMS = {
    "ZASTAWIONY_CHODNIK": ("zagrozenie", "pojazd na chodniku lub drodze"),
    "DZIURA": ("usterka", "uszkodzona nawierzchnia chodnika lub jezdni"),
    "ZNAK": ("usterka", "znak lub sygnalizacja"),
    "SYGNALIZACJA_AWARIA": ("usterka", "awaria sygnalizacji"),
    "OSWIETLENIE": ("usterka", "oświetlenie drogowe"),
    "WIDOCZNOSC": ("zagrozenie", "zieleń przy drodze, możliwe ograniczenie widoczności"),
    "PRZYSTANEK": ("usterka", "przystanek, tory, pętla lub informacja pasażerska"),
    "PROPOZYCJA": ("propozycja", "propozycja mieszkańców dotycząca dróg i chodników"),
    "INNE": ("inne", "poza zakresem bezpieczeństwa ruchu"),
    "SOR": ("uraz", "miejsce urazów leczonych na SOR"),
}
# (category, subcategory) -> (decision, problem code, reason). Anything missing is 'uncertain'.
CATEGORIES = {
    ("Pojazdy", "nieprawidłowe parkowanie"): (
        "transport",
        "ZASTAWIONY_CHODNIK",
        "parkowanie blokuje chodnik, przejście lub widoczność",
    ),
    ("Drogi", "uszkodzony chodnik/ulica"): (
        "transport",
        "DZIURA",
        "uszkodzenie nawierzchni, na której poruszają się piesi, rowery i hulajnogi",
    ),
    ("Drogi", "uszkodzony znak/sygnalizacja"): ("transport", "ZNAK", "oznakowanie i sygnalizacja ruchu"),
    ("Drogi", "uszkodzone oświetlenie drogowe"): (
        "transport",
        "OSWIETLENIE",
        "oświetlenie drogi wpływa na widoczność uczestników ruchu",
    ),
    ("Drogi", "zieleń przyuliczna"): (
        "uncertain",
        "WIDOCZNOSC",
        "zieleń przy drodze bywa koszeniem, a bywa ograniczeniem widoczności — potrzebna treść",
    ),
    ("Inicjatywa", "drogi i chodniki"): ("transport", "PROPOZYCJA", "propozycja zmiany drogi lub chodnika"),
    ("Komunikacja miejska", "Przystanki i tory"): (
        "transport",
        "PRZYSTANEK",
        "infrastruktura przystanków i torowisk",
    ),
    ("Komunikacja miejska", "Tablice i rozkład jazdy"): (
        "transport",
        "PRZYSTANEK",
        "informacja pasażerska na przystanku",
    ),
    ("Komunikacja miejska", "Pętle, dworce i parkingi P&R"): (
        "transport",
        "PRZYSTANEK",
        "węzły komunikacji miejskiej",
    ),
    ("Komunikacja miejska", "Awarie biletomatów"): (
        "other",
        "INNE",
        "awaria biletomatu nie dotyczy bezpieczeństwa ruchu",
    ),
    ("Pojazdy", "pozostawienie wraku pojazdu"): (
        "other",
        "INNE",
        "sprawa porządkowa (wrak), nie bezpieczeństwo ruchu",
    ),
}
OTHER_CATEGORIES = {"Czystość", "Środowisko", "Zwierzęta", "Społeczna inwentaryzacja reklam"}
TEXT_COLUMNS = ("opis", "tresc", "treść", "description")


def classify(category, subcategory, text=""):
    """Transport decision and problem type, each with a human-readable reason and optional quote."""
    label = f"{category} / {subcategory}"
    if (category, subcategory) in CATEGORIES:
        decision, code, why = CATEGORIES[(category, subcategory)]
        reason = f"Kategoria aplikacji „{label}”: {why}."
    elif category in OTHER_CATEGORIES or category == "Inicjatywa":
        decision, code, reason = (
            "other",
            "INNE",
            f"Kategoria aplikacji „{label}” nie dotyczy ruchu drogowego.",
        )
    else:
        decision, code, reason = "uncertain", "INNE", f"Nieznana kategoria „{label}” — wymaga oceny."
    problem_reason, evidence = f"Podkategoria „{subcategory}” → {PROBLEMS[code][1]}.", None
    if text and text.strip():
        rules = analizuj_zgloszenie(text, category)
        quote = rules["dowody"].get("problem")
        if rules["transportowe"] and quote:
            code = rules["problem"] if rules["problem"] in PROBLEMS else code
            problem_reason, evidence = f"Treść zgłoszenia wskazuje problem „{rules['problem']}”.", quote
            if decision != "transport":
                decision = "uncertain"
                reason += f" Treść wskazuje jednak problem transportowy: „{quote}”."
        elif decision == "transport" and not rules["transportowe"]:
            decision = "uncertain"
            reason += " Treść nie zawiera słów o problemie transportowym."
    return decision, code, PROBLEMS[code][0], reason, problem_reason, evidence


def _number(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _when(value):
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
        try:
            return datetime.strptime(value.strip(), fmt)
        except (AttributeError, ValueError):
            continue
    return None


def rows_from(raw):
    content = raw.decode("utf-8-sig")
    delimiter = csv.Sniffer().sniff(content.split("\n", 1)[0], delimiters=",;\t").delimiter
    reader = csv.DictReader(io.StringIO(content, newline=""), delimiter=delimiter)
    text_column = next((c for c in reader.fieldnames or [] if c.lower() in TEXT_COLUMNS), None)
    for row in reader:
        yield row, (row.get(text_column) or "") if text_column else ""


def prepare(raw):
    """Parse and classify. Identical rows (same time, place and category) collapse into one report."""
    reports, read = {}, 0
    for row, text in rows_from(raw):
        read += 1
        when = _when(row.get("data"))
        category, subcategory = (
            (row.get("kategoria") or "").strip(),
            (row.get("subkategoria") or "").strip(),
        )
        if not when or not category:
            continue
        lat, lon = _number(row.get("lat")), _number(row.get("lon"))
        if lat is None or lon is None or not (BOX[0] <= lat <= BOX[1] and BOX[2] <= lon <= BOX[3]):
            lat = lon = None
        address = (row.get("adres") or "").strip() or None
        key = hashlib.sha256(
            json.dumps(
                [when.isoformat(), category, subcategory, address, lat, lon], ensure_ascii=False
            ).encode()
        ).hexdigest()
        if key in reports:
            reports[key]["rows"] += 1
            continue
        decision, code, kind, reason, problem_reason, evidence = classify(category, subcategory, text)
        reports[key] = {
            "key": key,
            "rows": 1,
            "at": when,
            "cat": category,
            "sub": subcategory,
            "status": (row.get("status") or "").strip() or None,
            "handler": (row.get("obslugujacy") or "").strip() or None,
            "district": (row.get("osiedle") or "").strip() or None,
            "address": address,
            "support": int(_number(row.get("poparcie")) or 0),
            "text": text.strip()[:2000] or None,
            "lat": lat,
            "lon": lon,
            "decision": decision,
            "code": code,
            "kind": kind,
            "reason": reason,
            "preason": problem_reason,
            "evidence": evidence,
        }
    return list(reports.values()), read


INSERT = """INSERT INTO city.reports(source_id,source_key,source_rows,reported_at,category,subcategory,status,handler,
  district,address,support,description,geometry,geometry_m,transport,transport_reason,problem_code,problem_type,
  problem_reason,problem_evidence,updated_at)
  VALUES(:source,:key,:rows,CAST(:at AS timestamp) AT TIME ZONE 'Europe/Warsaw',:cat,:sub,:status,:handler,:district,:address,:support,:text,
  CASE WHEN :lat IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint(:lon,:lat),4326) END,
  CASE WHEN :lat IS NULL THEN NULL ELSE ST_Transform(ST_SetSRID(ST_MakePoint(:lon,:lat),4326),2180) END,
  :decision,:reason,:code,:kind,:preason,:evidence,now())
  ON CONFLICT(source_key) DO UPDATE SET status=EXCLUDED.status, support=EXCLUDED.support, handler=EXCLUDED.handler,
  source_rows=EXCLUDED.source_rows, transport=EXCLUDED.transport, transport_reason=EXCLUDED.transport_reason,
  problem_code=EXCLUDED.problem_code, problem_type=EXCLUDED.problem_type, problem_reason=EXCLUDED.problem_reason,
  problem_evidence=EXCLUDED.problem_evidence, updated_at=now()"""


def deduplicate(db):
    """A later report of the same subcategory within N metres and D days points to the earliest such report."""
    query(
        db,
        "UPDATE city.reports SET duplicate_of=NULL, duplicate_reason=NULL WHERE duplicate_of IS NOT NULL",
    )
    query(
        db,
        """WITH d AS (
             SELECT r.id AS rid, x.id AS did, round(ST_Distance(x.geometry_m, r.geometry_m)) AS meters,
               to_char(x.reported_at,'YYYY-MM-DD') AS day, date_part('day', r.reported_at-x.reported_at)::int AS days
             FROM city.reports r CROSS JOIN LATERAL (
               SELECT o.id,o.geometry_m,o.reported_at FROM city.reports o
               WHERE o.subcategory=r.subcategory AND o.id<>r.id AND o.geometry_m IS NOT NULL
                 AND o.reported_at < r.reported_at AND o.reported_at >= r.reported_at - make_interval(days=>:days)
                 AND ST_DWithin(o.geometry_m, r.geometry_m, :meters)
               ORDER BY o.reported_at LIMIT 1) x
             WHERE r.geometry_m IS NOT NULL)
           UPDATE city.reports t SET duplicate_of=d.did,
             duplicate_reason=format('Ta sama podkategoria %s m od zgłoszenia z %s (%s dni wcześniej).', d.meters, d.day, d.days)
           FROM d WHERE t.id=d.rid""",
        days=DUPLICATE_DAYS,
        meters=DUPLICATE_METERS,
    )


def cluster(db):
    """DBSCAN per problem type over unique transport reports: a chain of >= CLUSTER_MIN reports, CLUSTER_METERS apart."""
    query(db, "UPDATE city.reports SET cluster_id=NULL WHERE cluster_id IS NOT NULL")
    query(db, "DELETE FROM city.report_clusters")
    query(
        db,
        """CREATE TEMP TABLE report_dbscan ON COMMIT DROP AS
           SELECT id, problem_code, ST_ClusterDBSCAN(geometry_m, eps => :eps, minpoints => :min)
             OVER (PARTITION BY problem_code) AS k
           FROM city.reports WHERE transport='transport' AND duplicate_of IS NULL AND geometry_m IS NOT NULL""",
        eps=CLUSTER_METERS,
        min=CLUSTER_MIN,
    )
    query(
        db,
        """CREATE TEMP TABLE report_groups ON COMMIT DROP AS
           SELECT gen_random_uuid() AS cid, b.problem_code, b.k FROM report_dbscan b
           WHERE b.k IS NOT NULL GROUP BY b.problem_code, b.k""",
    )
    query(
        db,
        """INSERT INTO city.report_clusters(id,problem_code,report_count,support_sum,first_at,last_at,centroid,
             centroid_m,radius_m,address,district,handler)
           SELECT g.cid, g.problem_code, count(*), sum(r.support), min(r.reported_at), max(r.reported_at),
             ST_Transform(ST_Centroid(ST_Collect(r.geometry_m)),4326), ST_Centroid(ST_Collect(r.geometry_m)),
             coalesce(max(ST_Distance(r.geometry_m, c.center)),0),
             mode() WITHIN GROUP (ORDER BY r.address), mode() WITHIN GROUP (ORDER BY r.district),
             mode() WITHIN GROUP (ORDER BY r.handler)
           FROM report_groups g JOIN report_dbscan b ON b.problem_code=g.problem_code AND b.k=g.k
           JOIN city.reports r ON r.id=b.id
           CROSS JOIN LATERAL (SELECT ST_Centroid(ST_Collect(x.geometry_m)) AS center FROM city.reports x
             JOIN report_dbscan y ON y.id=x.id WHERE y.problem_code=g.problem_code AND y.k=g.k) c
           GROUP BY g.cid, g.problem_code""",
    )
    query(
        db,
        """UPDATE city.reports r SET cluster_id=g.cid FROM report_dbscan b
           JOIN report_groups g ON g.problem_code=b.problem_code AND g.k=b.k WHERE r.id=b.id""",
    )


def relink_inbox(db):
    """Clusters get new ids on every import: point inbox cases at the cluster that is now at their place."""
    query(
        db,
        """UPDATE city.inbox_items i SET cluster_id = (
             SELECT c.id FROM city.report_clusters c WHERE c.problem_code=i.problem_code
               AND ST_DWithin(c.centroid_m, p.g, 60) ORDER BY ST_Distance(c.centroid_m, p.g) LIMIT 1)
           FROM (SELECT id, ST_Transform(ST_SetSRID(ST_MakePoint(split_part(cluster_key,':',3)::float8,
                   split_part(cluster_key,':',2)::float8),4326),2180) AS g FROM city.inbox_items) p
           WHERE p.id=i.id AND i.cluster_id IS NULL""",
    )


def load(raw, fetched_at=None):
    reports, read = prepare(raw)
    with city_engine.begin() as db:
        source = one(
            db,
            """INSERT INTO city.report_sources(name,url,portal,license,file_sha256,fetched_at,rows_read,rows_imported,
                 ruleset_version) VALUES(:name,:url,:portal,:license,:sha,:fetched,:read,:imported,:ruleset) RETURNING id""",
            name=SOURCE_NAME,
            url=SOURCE_URL,
            portal="https://www.poznan.pl/opendata",
            license=LICENSE,
            sha=hashlib.sha256(raw).hexdigest(),
            fetched=fetched_at,
            read=read,
            imported=len(reports),
            ruleset=RULESET,
        )["id"]
        for start in range(0, len(reports), 5000):
            db.execute(sql(INSERT), [r | {"source": source} for r in reports[start : start + 5000]])
        query(db, "ANALYZE city.reports")  # stale statistics after a mass upsert pick a nested-loop plan
        deduplicate(db)
        cluster(db)
        relink_inbox(db)
        return summary_of(db) | {"rows_read": read, "rows_imported": len(reports)}


def fetched_at_of(path):
    meta = path.parent / "_zrodla.jsonl"
    if meta.exists():
        for line in meta.read_text(encoding="utf-8").splitlines():
            item = json.loads(line) if line.strip() else {}
            if item.get("plik") == path.name:
                return item.get("pobrano")
    return None


def summary_of(db):
    totals = one(
        db,
        """SELECT count(*) AS total, count(*) FILTER(WHERE transport='transport') AS transport,
             count(*) FILTER(WHERE transport='other') AS other, count(*) FILTER(WHERE transport='uncertain') AS uncertain,
             count(*) FILTER(WHERE duplicate_of IS NOT NULL) AS duplicates,
             coalesce(sum(source_rows-1),0) AS identical_rows,
             count(*) FILTER(WHERE geometry IS NULL) AS without_location,
             count(*) FILTER(WHERE cluster_id IS NOT NULL) AS in_clusters,
             (SELECT count(*) FROM city.report_clusters) AS clusters,
             min(reported_at) AS first_at, max(reported_at) AS last_at FROM city.reports""",
    )
    return totals


@router.post("/city/reports/import")
def import_reports(user=Depends(roles("analyst"))):
    """Load the bundled public file (data/public/smart_city). Re-import updates status and support."""
    if not SOURCE_FILE.exists():
        fail(404, "CITY_REPORTS_FILE_MISSING")
    return load(SOURCE_FILE.read_bytes(), fetched_at_of(SOURCE_FILE))


READERS = roles("analyst", "officer", "manager")


@router.get("/city/reports/summary")
def summary(user=Depends(READERS)):
    with city_engine.connect() as db:
        totals = summary_of(db)
        categories = query(
            db,
            """SELECT category, subcategory, transport, problem_code, min(transport_reason) AS reason, count(*) AS count
               FROM city.reports GROUP BY 1,2,3,4 ORDER BY count DESC""",
        )
        problems = query(
            db,
            """SELECT problem_code, problem_type, count(*) AS count,
                 count(*) FILTER(WHERE duplicate_of IS NULL) AS unique_count,
                 count(DISTINCT cluster_id) AS clusters
               FROM city.reports WHERE transport='transport' GROUP BY 1,2 ORDER BY count DESC""",
        )
        sources = query(
            db,
            """SELECT name,url,portal,license,fetched_at,imported_at,rows_read,rows_imported,ruleset_version
               FROM city.report_sources ORDER BY imported_at DESC LIMIT 1""",
        )
        return {
            **totals,
            "rules": {
                "ruleset": RULESET,
                "duplicate": f"ta sama podkategoria w promieniu {DUPLICATE_METERS:g} m i {DUPLICATE_DAYS} dni",
                "cluster": f"co najmniej {CLUSTER_MIN} unikalnych zgłoszeń tego samego problemu w łańcuchu co {CLUSTER_METERS:g} m",
                "link": f"przypadek SOR z potwierdzonym miejscem w promieniu {LINK_METERS:g} m",
            },
            "problem_labels": {k: v[1] for k, v in PROBLEMS.items()},
            "categories": [dict(r) for r in categories],
            "problems": [dict(r) for r in problems],
            "sources": [dict(r) for r in sources],
        }


@router.get("/city/reports")
def reports(
    problem: str | None = None,
    transport: str | None = Query(None, pattern="^(transport|other|uncertain)$"),
    cluster_id: UUID | None = None,
    duplicates: bool = True,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    user=Depends(READERS),
):
    where, params = ["true"], {"limit": limit, "offset": offset}
    for column, value in (("problem_code", problem), ("transport", transport), ("cluster_id", cluster_id)):
        if value is not None:
            where.append(f"{column}=:{column}")
            params[column] = value
    if not duplicates:
        where.append("duplicate_of IS NULL")
    condition = " AND ".join(where)
    with city_engine.connect() as db:
        total = one(db, f"SELECT count(*) AS n FROM city.reports WHERE {condition}", **params)["n"]
        rows = query(
            db,
            f"""SELECT id, reported_at, category, subcategory, status, handler, district, address, support,
                  ST_Y(geometry) AS latitude, ST_X(geometry) AS longitude, transport, transport_reason, problem_code,
                  problem_type, problem_reason, problem_evidence, duplicate_of, duplicate_reason, cluster_id, source_rows
                FROM city.reports WHERE {condition} ORDER BY reported_at DESC, id LIMIT :limit OFFSET :offset""",
            **params,
        )
        return {"items": [dict(r) for r in rows], "total": total, "limit": limit, "offset": offset}


def _case_locations(db, dataset_id):
    """Confirmed SOR locations of a dataset (only verified points; unconfirmed candidates are never linked)."""
    return f"""SELECT f.id AS fact_id, f.vehicle, f.mechanism, f.contact_date, l.label, l.geometry,
                 ST_Transform(l.geometry,2180) AS geometry_m
               FROM city.case_facts f JOIN city.locations l ON l.id=f.location_id
               WHERE f.dataset_id='{dataset_id}' AND l.verified"""


@router.get("/city/clusters")
def clusters(
    problem: str | None = None,
    dataset_id: UUID | None = None,
    limit: int = Query(100, ge=1, le=500),
    user=Depends(READERS),
):
    with city_engine.connect() as db:
        if dataset_id:
            with engine.connect() as main:
                access(main, dataset_id, user)
        cases = (
            _case_locations(db, dataset_id)
            if dataset_id
            else "SELECT NULL::geometry AS geometry_m WHERE false"
        )
        rows = query(
            db,
            f"""SELECT c.id, c.problem_code, c.report_count, c.support_sum, c.first_at, c.last_at,
                  ST_Y(c.centroid) AS latitude, ST_X(c.centroid) AS longitude, round(c.radius_m) AS radius_m,
                  c.address, c.district, c.handler,
                  (SELECT count(*) FROM ({cases}) s WHERE ST_DWithin(s.geometry_m, c.centroid_m, c.radius_m+:link))
                    AS sor_cases
                FROM city.report_clusters c WHERE (CAST(:problem AS text) IS NULL OR c.problem_code=CAST(:problem AS text))
                ORDER BY sor_cases DESC, c.report_count DESC LIMIT :limit""",
            problem=problem,
            link=LINK_METERS,
            limit=limit,
        )
        return {
            "items": [dict(r) for r in rows],
            "reason": f"Skupisko: co najmniej {CLUSTER_MIN} unikalnych zgłoszeń tego samego problemu w łańcuchu co "
            f"{CLUSTER_METERS:g} m. Przypadki SOR: potwierdzone miejsca w promieniu skupiska + {LINK_METERS:g} m.",
        }


@router.get("/city/links")
def links(dataset_id: UUID, user=Depends(READERS)):
    """For each confirmed SOR location: transport reports nearby by problem type and the nearest cluster."""
    with engine.connect() as main:
        access(main, dataset_id, user)
    with city_engine.connect() as db:
        rows = query(
            db,
            f"""SELECT s.fact_id, s.vehicle, s.mechanism, s.contact_date, s.label,
                  ST_Y(s.geometry) AS latitude, ST_X(s.geometry) AS longitude,
                  coalesce((SELECT jsonb_object_agg(problem_code, n) FROM (
                     SELECT r.problem_code, count(*) AS n FROM city.reports r
                     WHERE r.transport='transport' AND r.duplicate_of IS NULL AND ST_DWithin(r.geometry_m, s.geometry_m, :link)
                     GROUP BY 1) p), '{{}}'::jsonb) AS reports_nearby,
                  (SELECT jsonb_build_object('id', c.id, 'problem_code', c.problem_code, 'report_count', c.report_count,
                     'address', c.address, 'distance_m', round(ST_Distance(c.centroid_m, s.geometry_m)))
                   FROM city.report_clusters c WHERE ST_DWithin(c.centroid_m, s.geometry_m, c.radius_m + :link)
                   ORDER BY ST_Distance(c.centroid_m, s.geometry_m) LIMIT 1) AS nearest_cluster
                FROM ({_case_locations(db, dataset_id)}) s ORDER BY s.contact_date NULLS LAST""",
            link=LINK_METERS,
        )
        return {
            "items": [dict(r) for r in rows],
            "reason": f"Zgłoszenia transportowe bez duplikatów w promieniu {LINK_METERS:g} m od potwierdzonego miejsca SOR.",
        }


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else SOURCE_FILE
    print(
        json.dumps(load(path.read_bytes(), fetched_at_of(path)), ensure_ascii=False, default=str, indent=1)
    )
