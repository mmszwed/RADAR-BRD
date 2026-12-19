from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from app.core import access, audit, engine, fail, js, one, page, paging, query, roles
from app.medical import validate
from app.worker import notes_for, publish

router = APIRouter()


class Point(BaseModel):
    longitude: float = Field(ge=-180, le=180)
    latitude: float = Field(ge=-90, le=90)
    district: str = Field(max_length=100)
    source: str = Field(min_length=3, max_length=150)


class Decision(BaseModel):
    decision: Literal["approve", "reject", "correct"]
    reason: str = Field(min_length=3, max_length=500)
    expected_version: int = Field(ge=1)
    result: dict | None = None
    location: Point | None = None


@router.get("/review")
def queue(dataset_id: UUID, p=Depends(paging), user=Depends(roles("analyst"))):
    with engine.connect() as db:
        access(db, dataset_id, user)
        rows = query(
            db,
            """SELECT e.id,e.case_id,e.result,e.errors,e.version,e.model,
                 r.route,r.ruleset_version,r.llm_reasons,r.proposal
          FROM restricted.extractions e
          LEFT JOIN restricted.rule_extractions r ON r.extraction_id=e.id
          JOIN restricted.cases c ON c.id=e.case_id WHERE c.dataset_id=:ds AND current AND e.status='review'
          ORDER BY e.created_at,e.id""",
            ds=dataset_id,
        )
        res = page([dict(r) for r in rows], *p)
        for r in res["items"]:
            r["notes"] = notes_for(db, r["case_id"])
        return res


@router.patch("/review/{id}")
def decide(id: UUID, body: Decision, user=Depends(roles("analyst"))):
    with engine.begin() as db:
        ext = query(db, "SELECT * FROM restricted.extractions WHERE id=:id", id=id).first()
        if not ext:
            fail(404, "NOT_FOUND")
        case = one(db, "SELECT * FROM restricted.cases WHERE id=:id FOR UPDATE", id=ext.case_id)
        access(db, case["dataset_id"], user)
        ext = query(db, "SELECT * FROM restricted.extractions WHERE id=:id FOR UPDATE", id=id).one()
        if ext.version != body.expected_version or not ext.current or ext.status != "review":
            fail(409, "VERSION_CONFLICT")
        result = body.result if body.decision == "correct" else ext.result
        status = "rejected" if body.decision == "reject" else "approved"
        if status == "approved":
            if validate(result, str(ext.case_id), notes_for(db, ext.case_id)) or (
                ext.errors and body.decision != "correct"
            ):
                fail(422, "EVIDENCE_REQUIRED")
            publish(db, case, id, result)
            if body.location:
                loc = result["location"]
                if not loc["label"] or not loc["evidence"] or loc["precision"] == "unknown":
                    fail(422, "LOCATION_EVIDENCE_REQUIRED")
                location = one(
                    db,
                    """INSERT INTO city.locations(geometry,label,precision,source,verified,district)
                    VALUES(ST_SetSRID(ST_MakePoint(:lon,:lat),4326),:label,:precision,:source,true,:district) RETURNING id""",
                    lon=body.location.longitude,
                    lat=body.location.latitude,
                    label=loc["label"],
                    precision=loc["precision"],
                    source=body.location.source,
                    district=body.location.district,
                )
                query(
                    db,
                    "UPDATE city.case_facts SET location_id=:loc WHERE source_case_ref=:case",
                    loc=location["id"],
                    case=case["id"],
                )
        query(
            db,
            """INSERT INTO restricted.review_history(extraction_id,version,previous_result,reason,actor)
                VALUES(:id,:v,CAST(:r AS jsonb),:reason,:actor)""",
            id=id,
            v=ext.version,
            r=js(ext.result),
            reason=body.reason,
            actor=user.name,
        )
        query(
            db,
            "UPDATE restricted.extractions SET status=:s,version=version+1,result=CAST(:r AS jsonb) WHERE id=:id",
            id=id,
            s=status,
            r=js(result),
        )
        audit(db, id, user, "review_" + body.decision, {"version": ext.version + 1})
        return {"status": status, "version": ext.version + 1}


@router.get("/review/coverage")
def coverage(dataset_id: UUID, user=Depends(roles("analyst"))):
    with engine.connect() as db:
        access(db, dataset_id, user)
        return one(
            db,
            """SELECT count(*) AS total,
             count(*) FILTER(WHERE r.route='rules') AS rules,
             count(*) FILTER(WHERE r.route='manual') AS manual,
             count(*) FILTER(WHERE r.route='fixture') AS fixture,
             count(*) FILTER(WHERE r.route='partial') AS partial,
             count(*) FILTER(WHERE r.route='pcss') AS pcss,
             count(*) FILTER(WHERE r.route IS NULL) AS legacy
             FROM restricted.cases c JOIN restricted.extractions e ON e.case_id=c.id AND e.current
             LEFT JOIN restricted.rule_extractions r ON r.extraction_id=e.id WHERE c.dataset_id=:ds""",
            ds=dataset_id,
        )


CURRENT = """FROM restricted.cases c JOIN restricted.extractions e ON e.case_id=c.id AND e.current
             JOIN restricted.rule_extractions r ON r.extraction_id=e.id WHERE c.dataset_id=:ds"""


@router.get("/review/effectiveness")
def effectiveness(dataset_id: UUID, user=Depends(roles("analyst"))):
    """Extraction effectiveness: routes, fields sent to PCSS, tokens, latency, attempts and rule–model agreement."""
    with engine.connect() as db:
        access(db, dataset_id, user)
        routes = dict(coverage(dataset_id, user))
        total = routes.pop("total")
        m = one(
            db,
            f"""SELECT coalesce(sum(r.llm_calls),0) AS calls, coalesce(sum(r.prompt_tokens),0) AS prompt,
             coalesce(sum(r.completion_tokens),0) AS completion, coalesce(sum(r.total_tokens),0) AS total,
             count(*) FILTER(WHERE r.route<>'fixture') AS cases,
             sum(r.latency_ms)::float/nullif(sum(r.llm_calls),0) AS latency_avg,
             percentile_cont(0.95) WITHIN GROUP (ORDER BY r.latency_ms::float/r.llm_calls)
               FILTER(WHERE r.llm_calls>0) AS latency_p95,
             avg(r.attempts)::float AS attempts_avg, max(r.attempts) AS attempts_max {CURRENT}""",
            ds=dataset_id,
        )
        fields = query(
            db,
            f"SELECT f AS field, count(*) AS count {CURRENT.replace('WHERE', ', unnest(r.llm_fields) f WHERE')} GROUP BY f ORDER BY count DESC, f",
            ds=dataset_id,
        )
        agreement = query(
            db,
            f"""SELECT k AS field, count(*) AS compared, count(*) FILTER(WHERE v='true'::jsonb) AS agreed
             {CURRENT.replace("WHERE", ", jsonb_each(r.comparison) AS j(k, v) WHERE")} GROUP BY k ORDER BY k""",
            ds=dataset_id,
        )
        reasons = query(
            db,
            f"SELECT x AS reason, count(*) AS count {CURRENT.replace('WHERE', ', unnest(r.llm_reasons) x WHERE')} GROUP BY x ORDER BY count DESC, x",
            ds=dataset_id,
        )
    decided = routes["rules"] + routes["partial"] + routes["manual"] + routes["pcss"]
    return {
        "total": total,
        "routes": routes,
        "pcss_avoided_pct": round(100 * (decided - routes["pcss"]) / decided, 1) if decided else None,
        "llm_fields": [dict(r) for r in fields],
        "tokens": {
            "calls": m["calls"],
            "prompt": m["prompt"],
            "completion": m["completion"],
            "total": m["total"],
            "avg_per_call": round(m["total"] / m["calls"], 1) if m["calls"] else None,
            "avg_per_case": round(m["total"] / m["cases"], 1) if m["cases"] else None,
        },
        "latency_ms": {
            "avg": round(m["latency_avg"]) if m["latency_avg"] is not None else None,
            "p95": round(m["latency_p95"]) if m["latency_p95"] is not None else None,
        },
        "attempts": {
            "avg": round(m["attempts_avg"], 2) if m["attempts_avg"] is not None else None,
            "max": m["attempts_max"],
        },
        "agreement": [dict(r) for r in agreement],
        "reasons": [dict(r) for r in reasons],
    }
