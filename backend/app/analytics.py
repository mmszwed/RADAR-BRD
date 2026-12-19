import json
import os
from datetime import date
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel

from app.core import ROOT, access, actor, digest, fail, js, one, page, paging, query, roles
from app.core import city_engine as engine
from app.ingestion import owned

router = APIRouter()
CATALOG = json.loads((ROOT / "config/interventions.json").read_text())
LABELS = {
    "surface_defect": "Nierówności nawierzchni",
    "tram_tracks": "Przejazdy przez torowiska",
    "obstacle": "Przeszkody na drodze",
    "vehicle_interaction": "Interakcje z pojazdami",
    "slip": "Poślizgi",
    "loss_of_control": "Utrata panowania",
    "other": "Inne okoliczności",
    "unknown": "Okoliczność nieustalona",
}
LIMITATIONS = [
    "Dane obejmują wyłącznie przypadki SOR w wybranym zbiorze. Liczba kontaktów nie określa liczby wypadków ani ryzyka na przejazd.",
    "Opisana okoliczność wymaga weryfikacji. Data kontaktu może różnić się od daty zdarzenia.",
]


class Scope(BaseModel):
    dataset_id: UUID
    date_from: date | None = None
    date_to: date | None = None
    vehicle: str | None = None
    age_band: str | None = None
    district: str | None = None
    mechanism: str | None = None
    problem: str | None = None
    time_basis: Literal["contact_date", "event_date"] = "contact_date"


def scope(request: Request, s: Scope = Depends()):
    if len(request.query_params.getlist("dataset_id")) != 1 or (
        s.date_from and s.date_to and s.date_from > s.date_to
    ):
        fail(422, "INVALID_SCOPE")
    return s


def relation(s):
    conditions = ["f.dataset_id=:dataset_id"]
    for field in ("vehicle", "age_band", "mechanism", "district"):
        if getattr(s, field):
            conditions.append(("l." if field == "district" else "f.") + field + "=:" + field)
    if s.problem:
        conditions.append(
            "(:problem=ANY(f.circumstances) OR (:problem='unknown' AND cardinality(f.circumstances)=0))"
        )
    if s.date_from:
        conditions.append("f." + s.time_basis + ">=:date_from")
    if s.date_to:
        conditions.append("f." + s.time_basis + "<=:date_to")
    return (
        " FROM city.case_facts f LEFT JOIN city.locations l ON f.location_id=l.id AND l.verified WHERE "
        + " AND ".join(conditions)
    )


INJURED = "EXISTS(SELECT 1 FROM city.injury_findings i WHERE i.fact_id=f.id AND i.assertion='confirmed')"


def stats(db, s):
    return one(
        db,
        f"""SELECT count(DISTINCT f.id) case_count,count(DISTINCT f.id) FILTER(WHERE l.id IS NOT NULL) confirmed_location_count,
        count(DISTINCT f.id) FILTER(WHERE l.id IS NULL) unknown_location_count,count(DISTINCT f.id) FILTER(WHERE {INJURED}) confirmed_injury_case_count,
        count(*) FILTER(WHERE f.age_band='unknown') unknown_age_count,count(*) FILTER(WHERE f.event_date IS NULL) unknown_event_date_count,
        min(f.{s.time_basis}) period_start,max(f.{s.time_basis}) period_end"""
        + relation(s),
        **s.model_dump(),
    )


def groups(db, s):
    return list(
        query(
            db,
            """WITH selected AS (SELECT f.id,f.circumstances"""
            + relation(s)
            + """)
        SELECT code,count(DISTINCT id) AS case_count FROM selected CROSS JOIN LATERAL
        unnest(CASE WHEN cardinality(circumstances)=0 THEN ARRAY['unknown'] ELSE circumstances END) code
        WHERE (CAST(:problem AS text) IS NULL OR code=:problem) GROUP BY code ORDER BY (code='unknown'),case_count DESC,code""",
            **s.model_dump(),
        )
    )


@router.get("/analytics/summary")
def summary(s=Depends(scope), user=Depends(actor)):
    with engine.connect() as db:
        ds = access(db, s.dataset_id, user)
        st = stats(db, s)
        coverage = query(
            db,
            "SELECT imported_cases,approved_cases,review_cases,rejected_cases FROM radar.dataset_quality WHERE dataset_id=:ds",
            ds=s.dataset_id,
        ).first()
        ranked = groups(db, s)
        top = ranked[0] if ranked else None
        return st | dict(
            dataset_id=s.dataset_id,
            mode=ds["mode"],
            dataset_quality=dict(coverage)
            if coverage
            else dict(imported_cases=0, approved_cases=0, review_cases=0, rejected_cases=0),
            unit="sor_cases",
            time_basis=s.time_basis,
            top_problem=dict(top, label=LABELS[top.code], denominator=st["case_count"]) if top else None,
            limitations=LIMITATIONS,
        )


@router.get("/analytics/breakdown")
def breakdown(
    group_by: Literal["vehicle", "mechanism", "injury", "time", "age_band"],
    s=Depends(scope),
    p=Depends(paging),
    user=Depends(actor),
):
    with engine.connect() as db:
        access(db, s.dataset_id, user)
        if group_by == "injury":
            sql = (
                """WITH selected AS (SELECT f.id"""
                + relation(s)
                + """) SELECT i.injury_type AS key,i.assertion,count(DISTINCT f.id) AS count
                FROM selected f JOIN city.injury_findings i ON i.fact_id=f.id GROUP BY 1,2 ORDER BY 2,3 DESC,1"""
            )
        else:
            field = "f." + s.time_basis if group_by == "time" else "f." + group_by
            sql = (
                "SELECT "
                + field
                + " AS key,count(DISTINCT f.id) AS count"
                + relation(s)
                + " GROUP BY 1 ORDER BY 2 DESC,1"
            )
        return page([dict(r) for r in query(db, sql, **s.model_dump())], *p) | {"time_basis": s.time_basis}


def ranking(code, located, denom, count):
    ranked = []
    weights = {
        "directness": float(os.getenv("WEIGHT_DIRECTNESS", ".6")),
        "coverage": float(os.getenv("WEIGHT_COVERAGE", ".25")),
        "share": float(os.getenv("WEIGHT_SHARE", ".15")),
    }
    for action in CATALOG["actions"]:
        general = action["code"] == "GENERAL_REVIEW"
        if not general and code not in action["problem_codes"]:
            continue
        if action["requires_verified_location"] and not located:
            continue
        parts = dict(directness=0.5 if general else 1.0, coverage=located / count, share=count / denom)
        ranked.append(
            action
            | dict(
                components=parts,
                weights=weights,
                score=round(sum(weights[k] * v for k, v in parts.items()), 4),
            )
        )
    return sorted(ranked, key=lambda a: (-a["score"], a["code"]))


@router.post("/problems/recompute", status_code=202)
def recompute(s=Depends(scope), user=Depends(roles("analyst", "officer", "manager"))):
    with engine.begin() as db:
        query(db, "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        ds = access(db, s.dataset_id, user)
        denom = stats(db, s)["case_count"]
        hash_ = digest(js(s.model_dump()))
        ids = []
        for g in groups(db, s):
            sub = s.model_copy(update={"problem": g.code})
            st = stats(db, sub)
            if not st["case_count"] or g.case_count < int(os.getenv("MIN_CLUSTER_CASES", "1")):
                continue
            ranked = ranking(g.code, st["confirmed_location_count"], denom, g.case_count)
            mech = [
                dict(r)
                for r in query(
                    db,
                    "SELECT f.mechanism AS code,count(DISTINCT f.id) AS count"
                    + relation(sub)
                    + " GROUP BY 1 ORDER BY 2 DESC,1",
                    **sub.model_dump(),
                )
            ]
            places = [
                dict(r)
                for r in query(
                    db,
                    "SELECT l.label,l.district,count(DISTINCT f.id) AS count"
                    + relation(sub)
                    + " AND l.id IS NOT NULL GROUP BY l.id ORDER BY 3 DESC,1",
                    **sub.model_dump(),
                )
            ]
            snap = st | dict(
                code=g.code,
                label=LABELS[g.code],
                denominator=denom,
                source=ds["name"],
                mode=ds["mode"],
                scope=s.model_dump(),
                unit="sor_cases",
                catalog_version=CATALOG["version"],
                catalog_verified=CATALOG["verified"],
                ranking=ranked,
                mechanisms=mech,
                locations=places,
                limitations=LIMITATIONS,
                priority=g.case_count,
                evidence_quality="verified_location" if places else "no_verified_location",
            )
            item = one(
                db,
                """INSERT INTO city.problems(dataset_id,scope_hash,code,snapshot) VALUES(:ds,:hash,:code,CAST(:snap AS jsonb))
                ON CONFLICT(dataset_id,scope_hash,code) DO UPDATE SET snapshot=excluded.snapshot,updated_at=now() RETURNING id""",
                ds=s.dataset_id,
                hash=hash_,
                code=g.code,
                snap=js(snap),
            )
            ids.append(item["id"])
        query(
            db,
            "UPDATE city.problems SET active=(id=ANY(CAST(:ids AS uuid[]))) WHERE dataset_id=:ds AND scope_hash=:hash",
            ids=ids,
            ds=s.dataset_id,
            hash=hash_,
        )
        return {"items": ids, "total": len(ids)}


@router.get("/problems")
def problems(s=Depends(scope), p=Depends(paging), user=Depends(actor)):
    with engine.connect() as db:
        access(db, s.dataset_id, user)
        rows = query(
            db,
            """SELECT id,snapshot FROM city.problems WHERE active AND dataset_id=:ds AND scope_hash=:hash
                 ORDER BY (code='unknown'),(snapshot->>'priority')::int DESC,code""",
            ds=s.dataset_id,
            hash=digest(js(s.model_dump())),
        )
        return page([dict(id=r.id, **r.snapshot) for r in rows], *p)


@router.get("/problems/{id}")
def passport(id: UUID, user=Depends(actor)):
    with engine.connect() as db:
        row = owned(db, "city.problems", id, user)
        return row["snapshot"] | {"id": id, "snapshot_at": row["updated_at"]}
