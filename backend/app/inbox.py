"""Officer inbox (T23): report clusters become defects or requests by configurable thresholds.

Each item names a proposed recipient with the reason, carries a problem passport built from several sources
(Smart City reports, SOR cases, OSM infrastructure, bicycle counters) and three horizons of action. Defects can be
approved in bulk; requests always need an individual decision.
"""

import json
import math
import re
from collections import Counter
from datetime import date, datetime
from io import BytesIO
from pathlib import Path
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from docx import Document
from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel, Field
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import ListFlowable, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.city_map import check_place
from app.city_reports import LINK_METERS, PROBLEMS, READERS, SOURCE_URL, _case_locations
from app.core import ROOT, access, city_engine, engine, fail, js, one, query, roles
from app.effects import as_checks, rank

router = APIRouter()
CONFIG = json.loads((ROOT / "config/workflow.json").read_text(encoding="utf-8"))
DECIDERS = roles("officer", "manager")
KIND = {"defect": "usterka", "request": "wniosek"}
LETTER_HORIZON = {"immediate": "Doraźnie", "organizational": "Organizacyjnie", "infrastructure": "Docelowo"}
RULES = CONFIG.get("request_rules", {})
INJURY = CONFIG["injury_requests"]


def _injury_type(mechanism):
    return INJURY["types"].get(mechanism, INJURY["types"]["other"])


def _injury_places(db, cases):
    """Places where at least min_sor_cases injured people (confirmed SOR locations) lie within radius_m of each other."""
    return query(
        db,
        f"""WITH s AS (SELECT x.*, ST_ClusterDBSCAN(x.geometry_m, eps => :eps, minpoints => :min) OVER () AS k
                       FROM ({cases}) x),
                 g AS (SELECT k, count(*) AS n, array_agg(mechanism) AS mechanisms,
                         mode() WITHIN GROUP (ORDER BY label) AS label,
                         min(contact_date) AS first_at, max(contact_date) AS last_at,
                         ST_Centroid(ST_Collect(geometry_m)) AS c FROM s WHERE k IS NOT NULL GROUP BY k)
            SELECT n, mechanisms, label, first_at, last_at,
              round(ST_Y(ST_Transform(c,4326))::numeric,4) AS lat, round(ST_X(ST_Transform(c,4326))::numeric,4) AS lon,
              (SELECT count(*) FROM city.reports r WHERE r.transport='transport' AND r.duplicate_of IS NULL
                 AND r.reported_at > now() - make_interval(months => :window) AND ST_DWithin(r.geometry_m, g.c, :eps)) AS recent,
              (SELECT district FROM city.report_clusters ORDER BY centroid_m <-> g.c LIMIT 1) AS district
            FROM g ORDER BY n DESC""",
        eps=INJURY["radius_m"],
        min=INJURY["min_sor_cases"],
        window=WINDOW,
    ).all()


class DefectLimits(BaseModel):
    min_reports: int = Field(ge=1, le=10000)


class RequestLimits(DefectLimits):
    min_sor_cases: int = Field(ge=0, le=10000)


class Settings(BaseModel):
    defect: DefectLimits
    request: RequestLimits


class Batch(BaseModel):
    ids: list[UUID] = Field(min_length=1, max_length=500)
    confirmed: bool


class Decision(BaseModel):
    status: str = Field(pattern="^(approved|rejected)$")
    reason: str = Field(min_length=3, max_length=500)


def thresholds(db):
    row = query(
        db, "SELECT value, updated_by, updated_at FROM city.workflow_settings WHERE key='thresholds'"
    ).first()
    return (
        dict(row) if row else {"value": CONFIG["thresholds"], "updated_by": None, "updated_at": None}
    ) | {"note": CONFIG["note"]}


def log(db, item, user, action, reason):
    query(
        db,
        "INSERT INTO city.inbox_history(item_id,actor,action,reason) VALUES(:i,:a,:act,:r)",
        i=item,
        a=user.name if user else "system",
        act=action,
        r=reason,
    )


@router.get("/inbox/settings")
def get_settings(user=Depends(READERS)):
    with city_engine.connect() as db:
        s = thresholds(db)
        return {
            "thresholds": s["value"],
            "updated_by": s["updated_by"],
            "updated_at": s["updated_at"],
            "note": s["note"],
        }


@router.put("/inbox/settings")
def put_settings(body: Settings, user=Depends(DECIDERS)):
    with city_engine.begin() as db:
        query(
            db,
            """INSERT INTO city.workflow_settings(key,value,updated_by,updated_at) VALUES('thresholds',CAST(:v AS jsonb),:u,now())
               ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value, updated_by=EXCLUDED.updated_by, updated_at=now()""",
            v=js(body.model_dump()),
            u=user.name,
        )
    return get_settings(user)


WINDOW = CONFIG.get("window_months", 12)
SAME_PLACE_M = 60


def _meters(lat1, lon1, lat2, lon2):
    return math.hypot((lon1 - lon2) * 111320 * math.cos(math.radians(lat1)), (lat1 - lat2) * 110540)


def _recipient(kind, code, handlers):
    total = sum(handlers.values()) or 1
    top, count = handlers.most_common(1)[0] if handlers else ("ZDM", 0)
    share = f"{count} z {total} zgłoszeń w skupisku obsługiwał: {top} (dane Smart City)"
    if kind == "defect":
        return CONFIG["recipients"].get(top, top), f"Usterka trafia do zarządcy — {share}."
    name = CONFIG["request_recipient"].get(code, CONFIG["request_recipient"]["default"])
    return (
        name,
        f"Wniosek o zmianę organizacji lub infrastruktury — właściwy wg konfiguracji: {name}; dotąd {share}.",
    )


@router.post("/inbox/rebuild")
def rebuild(dataset_id: UUID | None = None, user=Depends(roles("analyst", "officer", "manager"))):
    if dataset_id:
        with engine.connect() as main:
            access(main, dataset_id, user)
    cases = (
        _case_locations(None, dataset_id)
        if dataset_id
        else "SELECT NULL::geometry AS geometry_m WHERE false"
    )
    stats = Counter()
    with city_engine.begin() as db:
        limits = thresholds(db)["value"]
        clusters = query(
            db,
            f"""SELECT c.id, c.problem_code, c.report_count, c.support_sum, c.first_at, c.last_at, c.address, c.district,
                  round(ST_Y(c.centroid)::numeric,4) AS lat, round(ST_X(c.centroid)::numeric,4) AS lon,
                  (SELECT count(*) FROM ({cases}) s WHERE ST_DWithin(s.geometry_m, c.centroid_m, c.radius_m+:link)) AS sor,
                  (SELECT jsonb_object_agg(coalesce(h,'nieznany'), n) FROM (SELECT r.handler h, count(*) n
                     FROM city.reports r WHERE r.cluster_id=c.id GROUP BY 1) x) AS handlers,
                  (SELECT count(*) FROM city.reports r WHERE r.cluster_id=c.id
                     AND r.reported_at > now() - make_interval(months => :window)) AS recent
                FROM city.report_clusters c""",
            link=LINK_METERS,
            window=WINDOW,
        )
        # a re-import rebuilds clusters and their centroids move a little: reuse the key of the nearest earlier case
        # of the same problem, so a decided case keeps its status and history instead of getting a duplicate
        earlier = [
            (r["cluster_key"], r["problem_code"], *map(float, r["cluster_key"].rsplit(":", 2)[1:]))
            for r in query(db, "SELECT cluster_key, problem_code FROM city.inbox_items")
        ]
        used = set()
        keep = []

        def key_for(code, lat, lon):
            key = f"{code}:{lat}:{lon}"
            near = sorted(
                (_meters(float(lat), float(lon), la, lo), k)
                for k, c, la, lo in earlier
                if c == code and k not in used
            )
            if near and near[0][0] <= SAME_PLACE_M:
                key = near[0][1]
            used.add(key)
            keep.append(key)
            return key

        for c in clusters:
            kind = "defect" if PROBLEMS.get(c["problem_code"], ("",))[0] == "usterka" else "request"
            label = PROBLEMS.get(c["problem_code"], ("", c["problem_code"]))[1]
            recent, since = c["recent"], f"w ostatnich {WINDOW} mies."
            total = f"łącznie od {c['first_at']:%Y}: {c['report_count']}" if c["first_at"] else ""
            if kind == "defect":
                limit = limits["defect"]["min_reports"]
                ok = recent >= limit
                why = f"{recent} unikalnych zgłoszeń {since} ({total}; próg usterki: {limit})."
            else:
                rule = RULES.get(c["problem_code"], {})
                limit = max(limits["request"]["min_reports"], rule.get("min_reports", 0))
                sor_limit = limits["request"]["min_sor_cases"] if rule.get("sor_opens", True) else 0
                by_reports = recent >= limit
                # SOR alone opens a request only where the problem is still reported
                by_sor = bool(dataset_id) and sor_limit > 0 and c["sor"] >= sor_limit and recent > 0
                ok = by_reports or by_sor
                why = (
                    " oraz ".join(
                        [f"{recent} zgłoszeń {since} ({total}; próg wniosku: {limit})"] * by_reports
                        + [
                            f"{c['sor']} przypadków SOR w pobliżu (próg: {sor_limit}) przy {recent} zgłoszeniach w ostatnich {WINDOW} miesiącach"
                        ]
                        * by_sor
                    )
                    + "."
                    if ok
                    else ""
                )
            if not ok:
                stats["below_threshold"] += 1
                continue
            recipient, recipient_reason = _recipient(kind, c["problem_code"], Counter(c["handlers"] or {}))
            key = key_for(c["problem_code"], c["lat"], c["lon"])
            row = one(
                db,
                UPSERT,
                key=key,
                cid=c["id"],
                kind=kind,
                code=c["problem_code"],
                title=f"{label[:1].upper()}{label[1:]} · {c['address'] or 'bez adresu'}",
                address=c["address"],
                district=c["district"],
                n=c["report_count"],
                support=c["support_sum"] or 0,
                sor=c["sor"],
                ds=dataset_id,
                rec=recipient,
                rr=recipient_reason,
                why=why,
                first=c["first_at"],
                last=c["last_at"],
            )
            stats["created" if row["created"] else "updated"] += 1
            if row["created"]:
                log(db, row["id"], user, "utworzenie", why)
        # places where people were injured (SOR) open a request on their own, whatever residents report there
        for h in _injury_places(db, cases) if dataset_id else []:
            key = key_for("SOR", h["lat"], h["lon"])
            kinds = Counter(_injury_type(m)[0] for m in h["mechanisms"])
            order = [t[0] for t in INJURY["types"].values()]
            top = min(kinds, key=lambda t: (-kinds[t], order.index(t)))
            names = {t[0]: t[1] for t in INJURY["types"].values()}
            mix = ", ".join(f"{names[t].lower()}: {n}" for t, n in kinds.most_common())
            why = (
                f"{h['n']} osób leczonych na SOR po urazie w promieniu {INJURY['radius_m']} m ({mix}; "
                f"próg: {INJURY['min_sor_cases']}). Zgłoszenia mieszkańców w pobliżu w ostatnich {WINDOW} mies.: "
                f"{h['recent']}."
            )
            recipient = CONFIG["request_recipient"].get("SOR", CONFIG["request_recipient"]["default"])
            row = one(
                db,
                UPSERT,
                key=key,
                cid=None,
                kind="request",
                code="SOR",
                title=f"{names[top]} · {h['label'] or 'bez adresu'}",
                address=h["label"],
                district=h["district"],
                n=h["recent"],
                support=0,
                sor=h["n"],
                ds=dataset_id,
                rec=recipient,
                rr=f"Wniosek wynika z urazów leczonych na SOR — właściwy wg konfiguracji: {recipient}.",
                why=why,
                first=h["first_at"],
                last=h["last_at"],
            )
            stats["created" if row["created"] else "updated"] += 1
            if row["created"]:
                log(db, row["id"], user, "utworzenie", why)
        removed = query(
            db,
            "DELETE FROM city.inbox_items WHERE status='new' AND NOT (cluster_key = ANY(CAST(:k AS text[]))) RETURNING id",
            k=keep,
        ).all()
        counts = {
            r["kind"]: r["n"]
            for r in query(db, "SELECT kind, count(*) AS n FROM city.inbox_items GROUP BY 1")
        }
    return {
        "created": stats["created"],
        "updated": stats["updated"],
        "removed_below_threshold": len(removed),
        "below_threshold": stats["below_threshold"],
        "defects": counts.get("defect", 0),
        "requests": counts.get("request", 0),
    }


UPSERT = """INSERT INTO city.inbox_items(cluster_key,cluster_id,kind,problem_code,title,address,district,report_count,
         support_sum,sor_cases,dataset_id,recipient,recipient_reason,threshold_reason,first_at,last_at)
       VALUES(:key,:cid,:kind,:code,:title,:address,:district,:n,:support,:sor,:ds,:rec,:rr,:why,:first,:last)
       ON CONFLICT(cluster_key) DO UPDATE SET cluster_id=EXCLUDED.cluster_id, report_count=EXCLUDED.report_count,
         support_sum=EXCLUDED.support_sum, sor_cases=EXCLUDED.sor_cases, dataset_id=EXCLUDED.dataset_id,
         recipient=CASE WHEN city.inbox_items.status='new' THEN EXCLUDED.recipient ELSE city.inbox_items.recipient END,
         recipient_reason=CASE WHEN city.inbox_items.status='new' THEN EXCLUDED.recipient_reason
           ELSE city.inbox_items.recipient_reason END,
         threshold_reason=EXCLUDED.threshold_reason, last_at=EXCLUDED.last_at, updated_at=now()
       RETURNING id, (xmax = 0) AS created"""


LIST = """SELECT id, cluster_key, kind, status, problem_code, title, address, district, report_count, support_sum, sor_cases, recipient,
            recipient_reason, threshold_reason, first_at, last_at, cluster_id, dataset_id, decided_by, decided_at
          FROM city.inbox_items"""


def _labelled(row):
    label = PROBLEMS.get(row["problem_code"], ("", row["problem_code"]))[1]
    if row["problem_code"] == "SOR":  # an injury place: its kind of injuries is in the title
        label = row["title"].split(" · ")[0].lower() + " (SOR)"
    return dict(row) | {"problem_label": label}


@router.get("/inbox")
def inbox(
    kind: str = Query("defect", pattern="^(defect|request)$"),
    status: str | None = Query(None, pattern="^(new|approved|rejected)$"),
    user=Depends(READERS),
):
    with city_engine.connect() as db:
        rows = query(
            db,
            LIST
            + " WHERE kind=:kind AND (CAST(:status AS text) IS NULL OR status=CAST(:status AS text))"
            + " ORDER BY (status='new') DESC, (problem_code='SOR') DESC, sor_cases DESC, report_count DESC",
            kind=kind,
            status=status,
        )
        items = [_labelled(r) for r in rows]
        return {"items": items, "total": len(items)}


def _horizons(db, item, lat, lon, ranking):
    """Solutions from the catalog (config/effects.json) in their horizons, plus audits of existing objects.

    Every solution is chosen for the case's problem; nearby SOR cases only raise urgency. The workflow plan is a
    fallback for problems the catalog does not cover.
    """
    out = {h: [] for h in HORIZON}
    for a in as_checks(ranking) if ranking else []:
        out[a["horizon"]].append(
            {
                "title": a["title"],
                "unit": a["candidate_unit"],
                "status": a["status"],
                "reason": a["reason"],
                "most_urgent": a["most_urgent"],
                "evidence_grade": a["evidence_grade"],
            }
        )
    # audits of existing objects for the same problem; rejected because the object is absent are not decisions
    out["immediate"] += [
        {"title": a["title"], "unit": a["candidate_unit"], "status": a["status"], "reason": a["reason"]}
        for a in (check_place(db, lat, lon, item["problem_code"]) if lat is not None else [])
        if a["status"] != "rejected"
    ]
    if not any(a["status"] != "rejected" for h in out.values() for a in h):
        plan = CONFIG["horizons"].get(item["problem_code"], CONFIG["horizons"]["default"])
        for h in HORIZON:
            out[h] += [x | {"status": "proposed"} for x in plan[h]]
    return out


def _point_of(item):
    """Point of a case without a report cluster (an injury place): from its key; otherwise unknown."""
    if item["problem_code"] != "SOR":
        return {"latitude": None, "longitude": None, "radius_m": None}
    _, lat, lon = item["cluster_key"].rsplit(":", 2)
    return {"latitude": float(lat), "longitude": float(lon), "radius_m": INJURY["radius_m"]}


def passport_of(id, user):
    with city_engine.connect() as db:
        item = query(db, LIST + " WHERE id=:id", id=id).first()
        if not item:
            fail(404, "NOT_FOUND")
        item = _labelled(item)
        geo = (
            one(
                db,
                """SELECT ST_Y(centroid) AS latitude, ST_X(centroid) AS longitude, round(radius_m) AS radius_m,
                     centroid_m FROM city.report_clusters WHERE id=:id""",
                id=item["cluster_id"],
            )
            if item["cluster_id"]
            else _point_of(item)
        )
        reports = query(
            db,
            "SELECT reported_at, status, handler FROM city.reports WHERE cluster_id=:id",
            id=item["cluster_id"],
        ).all()
        years = Counter(r["reported_at"].year for r in reports)
        statuses = Counter(f"status {r['status']}" for r in reports)
        handlers = Counter(r["handler"] or "nieznany" for r in reports)
        examples, dataset, dataset_mode = [], None, None
        if item["dataset_id"]:
            with engine.connect() as main:
                source_dataset = access(main, item["dataset_id"], user)
                dataset, dataset_mode = source_dataset["name"], source_dataset["mode"]
        if item["dataset_id"] and not item["cluster_id"] and geo["latitude"] is not None:
            examples = [
                dict(r)
                for r in query(
                    db,
                    f"""SELECT s.label, s.vehicle, s.mechanism, s.contact_date FROM ({_case_locations(None, item["dataset_id"])}) s
                        WHERE ST_DWithin(s.geometry_m, ST_Transform(ST_SetSRID(ST_MakePoint(:lon,:lat),4326),2180), :r)
                        ORDER BY s.contact_date DESC NULLS LAST LIMIT 5""",
                    lat=geo["latitude"],
                    lon=geo["longitude"],
                    r=INJURY["radius_m"],
                )
            ]
        if item["dataset_id"] and item["cluster_id"]:
            examples = [
                dict(r)
                for r in query(
                    db,
                    f"""SELECT s.label, s.vehicle, s.mechanism, s.contact_date FROM ({_case_locations(None, item["dataset_id"])}) s,
                          city.report_clusters c WHERE c.id=:id AND ST_DWithin(s.geometry_m, c.centroid_m, c.radius_m+:link)
                        ORDER BY s.contact_date DESC NULLS LAST LIMIT 5""",
                    id=item["cluster_id"],
                    link=LINK_METERS,
                )
            ]
        counters = (
            [
                dict(r)
                for r in query(
                    db,
                    """SELECT name, (properties->>'daily_avg')::int AS daily_avg,
                         round(ST_Distance(geometry_m, ST_Transform(ST_SetSRID(ST_MakePoint(:lon,:lat),4326),2180))) AS distance_m
                       FROM city.map_features WHERE layer='counters'
                         AND ST_DWithin(geometry_m, ST_Transform(ST_SetSRID(ST_MakePoint(:lon,:lat),4326),2180), 800)
                       ORDER BY distance_m LIMIT 3""",
                    lat=geo["latitude"],
                    lon=geo["longitude"],
                )
            ]
            if geo["latitude"] is not None
            else []
        )
        source = query(
            db,
            "SELECT fetched_at, rows_imported FROM city.report_sources ORDER BY imported_at DESC LIMIT 1",
        ).first()
        sources = [
            {
                "name": "Zgłoszenia Smart City Poznań",
                "detail": f"{item['report_count']} zgłoszeń "
                + ("w pobliżu miejsca urazów (12 mies.)" if item["problem_code"] == "SOR" else "w skupisku")
                + f"; plik pobrany {source['fetched_at'] if source else '—'}",
                "url": SOURCE_URL,
            },
            {
                "name": "OpenStreetMap",
                "detail": "istniejąca infrastruktura w promieniu z katalogu działań (ODbL)",
                "url": "https://www.openstreetmap.org/copyright",
            },
        ]
        if counters:
            sources.append(
                {
                    "name": "Liczniki rowerowe Miasta Poznań",
                    "detail": f"{len(counters)} w promieniu 800 m",
                    "url": None,
                }
            )
        if dataset:
            sources.append(
                {
                    "name": f"SOR · {dataset}",
                    "detail": f"{item['sor_cases']} przypadków z potwierdzonym miejscem w pobliżu",
                    "url": None,
                }
            )
        ranking = (
            rank(
                db,
                geo["latitude"],
                geo["longitude"],
                item["problem_code"],
                [item["dataset_id"]] if item["dataset_id"] else [],
                float(geo["radius_m"] or 0) + LINK_METERS,
                street_name=item["address"],
            )
            if geo["latitude"] is not None
            else None
        )
        history = [
            dict(r)
            for r in query(
                db,
                "SELECT at, actor, action, reason FROM city.inbox_history WHERE item_id=:id ORDER BY at",
                id=id,
            )
        ]
        return item | {
            "latitude": geo["latitude"],
            "longitude": geo["longitude"],
            "radius_m": geo["radius_m"],
            "years": [{"year": y, "count": n} for y, n in sorted(years.items())],
            "statuses": [{"label": k, "count": n} for k, n in statuses.most_common()],
            "handlers": [{"name": k, "count": n} for k, n in handlers.most_common()],
            "sor": {
                "dataset": dataset,
                "mode": dataset_mode,
                "cases": item["sor_cases"],
                "examples": examples,
            },
            "counters": counters,
            "horizons": _horizons(db, item, geo["latitude"], geo["longitude"], ranking),
            "ranking": ranking,
            "urgency": ranking["urgency"] if ranking else None,
            "sources": sources,
            "history": history,
            "document": None,
        }


@router.get("/inbox/dispatches")
def list_dispatches(user=Depends(READERS)):
    with city_engine.connect() as db:
        rows = query(
            db, f"SELECT {DISPATCH_COLUMNS} FROM city.inbox_dispatches ORDER BY sent_on DESC, item_id"
        )
        return {"items": [dict(row) for row in rows]}


@router.get("/inbox/{id}")
def passport(id: UUID, user=Depends(READERS)):
    return passport_of(id, user)


@router.post("/inbox/approve-batch")
def approve_batch(body: Batch, user=Depends(DECIDERS)):
    if not body.confirmed:
        fail(422, "CONFIRMATION_REQUIRED")
    approved, skipped = [], []
    with city_engine.begin() as db:
        for id in body.ids:
            row = query(
                db, "SELECT kind, status FROM city.inbox_items WHERE id=:id FOR UPDATE", id=id
            ).first()
            if not row:
                skipped.append({"id": str(id), "reason": "Nie znaleziono sprawy."})
            elif row["kind"] != "defect":
                skipped.append({"id": str(id), "reason": "Wniosek wymaga indywidualnej decyzji."})
            elif row["status"] != "new":
                skipped.append({"id": str(id), "reason": "Sprawa ma już decyzję."})
            else:
                query(
                    db,
                    "UPDATE city.inbox_items SET status='approved', decided_by=:u, decided_at=now() WHERE id=:id",
                    id=id,
                    u=user.name,
                )
                log(
                    db,
                    id,
                    user,
                    "zatwierdzenie zbiorcze",
                    f"Zatwierdzono w pakiecie {len(body.ids)} usterek.",
                )
                approved.append(str(id))
    return {"approved": approved, "skipped": skipped}


@router.post("/inbox/{id}/decision")
def decide(id: UUID, body: Decision, user=Depends(DECIDERS)):
    with city_engine.begin() as db:
        row = query(db, "SELECT status FROM city.inbox_items WHERE id=:id FOR UPDATE", id=id).first()
        if not row:
            fail(404, "NOT_FOUND")
        if row["status"] != "new":
            fail(409, "ALREADY_DECIDED")
        query(
            db,
            "UPDATE city.inbox_items SET status=:s, decided_by=:u, decided_at=now() WHERE id=:id",
            id=id,
            s=body.status,
            u=user.name,
        )
        log(db, id, user, "zatwierdzenie" if body.status == "approved" else "odrzucenie", body.reason)
    return passport_of(id, user)


HORIZON = {"immediate": "Doraźne", "organizational": "Organizacyjne", "infrastructure": "Infrastrukturalne"}


def compose(p):
    kind = KIND[p["kind"]]
    period = f"{p['first_at']:%Y-%m-%d} – {p['last_at']:%Y-%m-%d}" if p["first_at"] else "nieustalony"
    place = p["address"] or "lokalizacja zaznaczona na mapie sprawy"
    injury = p["problem_code"] == "SOR"
    if p["kind"] == "request" and p["problem_code"] == "ZASTAWIONY_CHODNIK":
        subject = f"Wniosek o poprawę dostępności chodnika · {place}"
        requested_actions = [
            f"Przeprowadzić wizję lokalną przy {place}. Ustalić, gdzie pojazdy blokują przejście, "
            "sprawdzić widoczność przy najbliższym przejściu dla pieszych i zmierzyć wolną szerokość chodnika.",
            "Zweryfikować obowiązujące zasady postoju i obsługi dostaw. Jeśli oględziny potwierdzą problem, "
            "wskazać na szkicu odcinek wymagający zmiany organizacji parkowania lub zabezpieczenia przed wjazdem. "
            "Sprawdzić, czy rozwiązanie zachowa dostępność chodnika i obsługę dostaw.",
            "Do czasu rozstrzygnięcia rozważyć kontrole Straży Miejskiej w godzinach, w których problem "
            "powtarza się najczęściej. Uzgodnić dalsze działania z zarządcą drogi.",
        ]
        requested_reply = (
            "Prosimy o wynik oględzin, wskazanie rekomendowanego wariantu, jednostki odpowiedzialnej i "
            "orientacyjnego terminu realizacji. Jeśli zmiana nie jest zasadna, prosimy o uzasadnienie oraz "
            "wskazanie możliwego działania doraźnego. W odpowiedzi prosimy podać numer pisma."
        )
    else:
        subject = f"{kind.capitalize()} · {p['title']}"
        # a letter asks for one site visit and the best solution of each horizon (at most three), not the whole catalog
        best = [
            (LETTER_HORIZON[h], first["title"])
            for h in HORIZON
            if (first := next((a for a in p["horizons"][h] if a["status"] != "rejected"), None))
        ]
        what = p["title"].split(" · ")[0].lower() if injury else f"„{p['problem_label']}”"
        requested_actions = [
            (
                f"Przeprowadzić wizję lokalną przy {place}, gdzie {p['sor_cases']} osób trafiło na SOR po urazie "
                f"(najczęściej: {what})."
                if injury
                else f"Sprawdzić w terenie problem {what} przy {place}."
            ),
            *[f"{when}: {title}." for when, title in best],
        ]
        requested_reply = (
            "Prosimy o wynik wizji lokalnej oraz informację, które z powyższych działań zostaną wykonane "
            "i w jakim terminie. Jeśli żadne — prosimy o uzasadnienie."
        )
    body = (
        [
            f"W rejonie {place} ({p['district'] or 'osiedle nieustalone'}) w okresie {period}: "
            + re.sub(r"; próg: \d+", "", p["threshold_reason"])
        ]
        if injury
        else []
    ) + [
        f"Zgłoszenia Smart City Poznań wskazują na powtarzający się problem "
        f"„{p['problem_label']}” w rejonie {place} ({p['district'] or 'osiedle nieustalone'}). "
        f"W okresie {period} odnotowano {p['report_count']} unikalnych zgłoszeń "
        f"i {p['support_sum']} wskazań poparcia.",
    ]
    if injury:
        body.pop()
    dataset = p["sor"]["dataset"]
    if p["sor"]["cases"]:
        body.append(
            (
                f"Dane SOR: zbiór „{dataset}”. "
                if injury
                else f"W pobliżu odnotowano {p['sor']['cases']} przypadków w zbiorze SOR „{dataset}”. "
            )
            + (
                "To syntetyczny materiał demonstracyjny, bez wartości dowodowej w piśmie do urzędu."
                if p["sor"].get("mode") == "synthetic"
                else "Dane są kontekstem przestrzennym i nie potwierdzają związku przyczynowego ze zgłoszeniami."
            )
        )
    return {
        "number": f"BRD/{'U' if p['kind'] == 'defect' else 'W'}/{str(p['id'])[:8].upper()}",
        "date": datetime.now(ZoneInfo("Europe/Warsaw")).date().isoformat(),
        "recipient": p["recipient"],
        "recipient_contact": CONFIG.get("recipient_contacts", {}).get(p["recipient"]),
        "subject": subject,
        "requested_actions": requested_actions,
        "requested_reply": requested_reply,
        "body": body,
        "evidence": [
            {
                "label": "Zgłoszenia w pobliżu (12 mies.)" if injury else "Zgłoszenia w skupisku",
                "value": str(p["report_count"]),
            },
            {"label": "Poparcie mieszkańców", "value": str(p["support_sum"])},
            {"label": "Okres", "value": period},
            {"label": "Promień skupiska", "value": f"{p['radius_m'] or '—'} m"},
            {
                "label": "Przypadki SOR w pobliżu",
                "value": str(p["sor"]["cases"]) if p["sor"]["dataset"] else "nie badano",
            },
        ]
        + [
            {
                "label": f"Licznik rowerowy: {c['name']}",
                "value": f"{c['daily_avg']} rowerów/dzień, {c['distance_m']} m",
            }
            for c in p["counters"]
        ],
        "horizons": [
            {
                "horizon": HORIZON[h],
                "items": [
                    f"{a['title']} — {a['unit']}" + (" (najpilniejsze)" if a.get("most_urgent") else "")
                    for a in p["horizons"][h]
                    if a["status"] != "rejected"
                ],
            }
            for h in HORIZON
        ],
        "sources": [
            f"{s['name']}: {s['detail']}" + (f" ({s['url']})" if s["url"] else "") for s in p["sources"]
        ],
        "limitations": [
            "Zgłoszenia publiczne nie zawierają treści — rodzaj problemu ustalono na podstawie kategorii aplikacji.",
            "Progi, adresaci i katalog działań są demonstracyjne i wymagają zatwierdzenia przez wydział.",
            "Dokument jest projektem; wymaga weryfikacji i podpisu osoby uprawnionej.",
        ],
        "status": p["status"],
    }


DISPATCH_LABELS = {
    "awaiting_recipient": "Czekamy na odpowiedź adresata",
    "awaiting_us": "Adresat czeka na naszą odpowiedź",
    "closed": "Zamknięto korespondencję",
}
DISPATCH_COLUMNS = """item_id, document->>'number' AS number, document->>'recipient' AS recipient,
    document->>'subject' AS subject, document->'horizons' AS horizons,
    sent_on, reference, status, note, registered_by, updated_at, version"""


class DispatchCreate(BaseModel):
    confirmed: Literal[True]
    sent_on: date
    reference: str = Field("", max_length=160)


class DispatchUpdate(BaseModel):
    status: Literal["awaiting_recipient", "awaiting_us", "closed"]
    note: str = Field("", max_length=1000)
    expected_version: int = Field(ge=1)


@router.post("/inbox/{id}/dispatch", status_code=201)
def register_dispatch(id: UUID, body: DispatchCreate, user=Depends(DECIDERS)):
    if body.sent_on > datetime.now(ZoneInfo("Europe/Warsaw")).date():
        fail(422, "FUTURE_DISPATCH_DATE")
    with city_engine.begin() as db:
        row = query(db, "SELECT status FROM city.inbox_items WHERE id=:id FOR UPDATE", id=id).first()
        if not row:
            fail(404, "NOT_FOUND")
        if row["status"] != "approved":
            fail(409, "APPROVAL_REQUIRED")
        existing = query(db, "SELECT 1 FROM city.inbox_dispatches WHERE item_id=:id", id=id).first()
        if existing:
            fail(409, "ALREADY_DISPATCHED")
        doc = compose(passport_of(id, user))
        result = one(
            db,
            f"""INSERT INTO city.inbox_dispatches (item_id, document, sent_on, reference, registered_by)
                VALUES (:id, CAST(:doc AS jsonb), :sent_on, :ref, :actor) RETURNING {DISPATCH_COLUMNS}""",
            id=id,
            doc=js(doc),
            sent_on=body.sent_on,
            ref=body.reference.strip(),
            actor=user.name,
        )
        log(db, id, user, "odnotowanie przekazania", f"Data przekazania {body.sent_on.isoformat()}")
        return dict(result)


@router.patch("/inbox/{id}/dispatch")
def update_dispatch(id: UUID, body: DispatchUpdate, user=Depends(DECIDERS)):
    with city_engine.begin() as db:
        row = query(
            db, "SELECT version FROM city.inbox_dispatches WHERE item_id=:id FOR UPDATE", id=id
        ).first()
        if not row:
            fail(404, "NOT_FOUND")
        if row["version"] != body.expected_version:
            fail(409, "VERSION_CONFLICT")
        result = one(
            db,
            f"""UPDATE city.inbox_dispatches SET status=:status, note=:note,
                   updated_at=now(), version=version+1 WHERE item_id=:id RETURNING {DISPATCH_COLUMNS}""",
            id=id,
            status=body.status,
            note=body.note.strip(),
        )
        log(db, id, user, "status korespondencji", DISPATCH_LABELS[body.status])
        return dict(result)


def correspondence_document(id, user):
    with city_engine.connect() as db:
        row = query(db, "SELECT document FROM city.inbox_dispatches WHERE item_id=:id", id=id).first()
    return row["document"] if row else compose(passport_of(id, user))


@router.get("/inbox/{id}/document")
def document(id: UUID, user=Depends(READERS)):
    return correspondence_document(id, user)


@router.get("/inbox/{id}/document.docx")
def document_docx(id: UUID, user=Depends(READERS)):
    c = correspondence_document(id, user)
    d = Document()
    d.add_paragraph("ZATWIERDZONO" if c["status"] == "approved" else "PROJEKT")
    d.add_heading(c["subject"], 0)
    d.add_paragraph(f"{c['number']}   |   {c['date']}")
    d.add_paragraph("Adresat: " + c["recipient"])
    contact = c.get("recipient_contact") or {}
    for value in (contact.get("office"), contact.get("address"), contact.get("delivery_address")):
        if value:
            d.add_paragraph(value)
    if c.get("requested_actions"):
        d.add_heading("Wnioskujemy o", 2)
        for action in c["requested_actions"]:
            d.add_paragraph(action, style="List Number")
    if c.get("requested_reply"):
        d.add_heading("Prosimy o odpowiedź", 2)
        d.add_paragraph(c["requested_reply"])
        d.add_heading("Uzasadnienie", 2)
    for paragraph in c["body"]:
        d.add_paragraph(paragraph)
    d.add_heading("Dowody", 2)
    table = d.add_table(rows=0, cols=2)
    table.style = "Table Grid"
    for e in c["evidence"]:
        a, b = table.add_row().cells
        a.text, b.text = e["label"], e["value"]
    d.add_heading("Proponowane działania", 2)
    for h in c["horizons"]:
        d.add_paragraph(h["horizon"] + ":")
        for line in h["items"] or ["brak propozycji"]:
            d.add_paragraph(line, style="List Bullet")
    for title, lines in (("Źródła", c["sources"]), ("Ograniczenia", c["limitations"])):
        d.add_heading(title, 2)
        for line in lines:
            d.add_paragraph(line, style="List Bullet")
    d.add_paragraph("Data i podpis osoby uprawnionej: ________________________")
    out = BytesIO()
    d.save(out)
    return Response(
        out.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={"Content-Disposition": f'attachment; filename="{c["number"].replace("/", "-")}.docx"'},
    )


FONTS = [
    (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ),
    ("C:/Windows/Fonts/arial.ttf", "C:/Windows/Fonts/arialbd.ttf"),
]


def _font():
    """A TrueType font with Polish glyphs; the built-in PDF fonts cannot render ą, ę, ł, ś, ź, ż."""
    if "Doc" not in pdfmetrics.getRegisteredFontNames():
        regular, bold = next((pair for pair in FONTS if Path(pair[0]).exists()), (None, None))
        if not regular:
            fail(500, "PDF_FONT_MISSING")
        pdfmetrics.registerFont(TTFont("Doc", regular))
        pdfmetrics.registerFont(TTFont("Doc-Bold", bold))
    return "Doc"


def _escape(text):
    return str(text).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


@router.get("/inbox/{id}/document.pdf")
def document_pdf(id: UUID, user=Depends(READERS)):
    c = correspondence_document(id, user)
    font = _font()
    base = getSampleStyleSheet()
    body = base["BodyText"].clone("body", fontName=font, fontSize=10, leading=14)
    small = body.clone("small", fontSize=8, leading=11, textColor=colors.grey)
    h1 = base["Title"].clone("h1", fontName=font + "-Bold", fontSize=15, leading=19, alignment=0)
    h2 = base["Heading2"].clone("h2", fontName=font + "-Bold", fontSize=11, leading=15, spaceBefore=8)
    bullets = lambda lines: ListFlowable(  # noqa: E731
        [Paragraph(_escape(x), body) for x in lines],
        bulletType="bullet",
        leftIndent=12,
        bulletFontName=font,
    )
    story = [
        Paragraph(
            "ZATWIERDZONO" if c["status"] == "approved" else "PROJEKT — wymaga weryfikacji i podpisu", small
        ),
        Paragraph(_escape(c["subject"]), h1),
        Paragraph(f"{c['number']} · {c['date']}", small),
        Spacer(1, 6),
        Paragraph("<b>Adresat:</b> " + _escape(c["recipient"]), body),
        Spacer(1, 6),
    ]
    contact = c.get("recipient_contact") or {}
    story.extend(
        Paragraph(_escape(value), small)
        for value in (contact.get("office"), contact.get("address"), contact.get("delivery_address"))
        if value
    )
    if c.get("requested_actions"):
        story += [Paragraph("Wnioskujemy o", h2)]
        story.extend(
            Paragraph(_escape(f"{i}. {action}"), body) for i, action in enumerate(c["requested_actions"], 1)
        )
    if c.get("requested_reply"):
        story += [
            Paragraph("Prosimy o odpowiedź", h2),
            Paragraph(_escape(c["requested_reply"]), body),
            Paragraph("Uzasadnienie", h2),
        ]
    story.extend(Paragraph(_escape(x), body) for x in c["body"])
    story.append(Paragraph("Dowody", h2))
    table = Table(
        [
            [Paragraph(_escape(e["label"]), body), Paragraph(_escape(e["value"]), body)]
            for e in c["evidence"]
        ],
        colWidths=[7 * cm, 9.5 * cm],
    )
    table.setStyle(
        TableStyle([("GRID", (0, 0), (-1, -1), 0.4, colors.grey), ("VALIGN", (0, 0), (-1, -1), "TOP")])
    )
    story.append(table)
    story.append(Paragraph("Proponowane działania", h2))
    for h in c["horizons"]:
        story += [
            Paragraph("<b>" + h["horizon"] + "</b>", body),
            bullets(h["items"] or ["brak propozycji"]),
        ]
    for title, lines in (("Źródła", c["sources"]), ("Ograniczenia", c["limitations"])):
        story += [Paragraph(title, h2), bullets(lines)]
    story += [Spacer(1, 24), Paragraph("Data i podpis osoby uprawnionej: ________________________", body)]
    out = BytesIO()
    SimpleDocTemplate(out, pagesize=A4, leftMargin=2 * cm, rightMargin=2 * cm, title=c["subject"]).build(
        story
    )
    return Response(
        out.getvalue(),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{c["number"].replace("/", "-")}.pdf"'},
    )
