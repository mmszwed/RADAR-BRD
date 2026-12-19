import logging
import os
import random
import time
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import httpx

from app.core import MODE, MODEL, check_config, digest, engine, js, one, query
from app.medical import PROMPT_VERSION, ProviderError
from app.rules import extract_case


def claim():
    with engine.begin() as db:
        query(
            db,
            """UPDATE radar.jobs SET status='failed',last_error_code='LEASE_EXPIRED'
              WHERE status='running' AND lease_until<now() AND attempts>=max_attempts""",
        )
        return query(
            db,
            """UPDATE radar.jobs SET status='running',attempts=attempts+1,locked_at=now(),
            lease_until=now()+make_interval(secs=>:ttl),lease_token=:token WHERE id=(
            SELECT id FROM radar.jobs WHERE provider=:mode AND attempts<max_attempts AND
            ((status IN ('pending','retry') AND next_run_at<=now()) OR (status='running' AND lease_until<now()))
            ORDER BY next_run_at,id FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *""",
            ttl=lease(),
            mode=MODE,
            token=uuid4(),
        ).first()


def lease():
    return int(os.getenv("LLM_TIMEOUT_SECONDS", "90")) * 2 + 30


def notes_for(db, case):
    return [
        dict(r)
        for r in query(
            db,
            """SELECT n.id::text AS source_ref,n.restricted_text AS text,n.note_at,n.source_type,r.status AS report_status,s.modality
              FROM restricted.notes n LEFT JOIN restricted.medical_reports r ON r.note_id=n.id LEFT JOIN restricted.imaging_studies s ON s.id=r.study_id WHERE n.case_id=:case ORDER BY n.note_at NULLS LAST,n.id""",
            case=case,
        )
    ]


def publish(db, case, ext_id, result):
    fact = one(
        db,
        """INSERT INTO city.case_facts(dataset_id,source_case_ref,extraction_ref,contact_date,event_date,vehicle,
        age_band,mechanism,participant_role,circumstances,hospitalization,surgery)
        VALUES(:ds,:case,:ext,:contact,:event,:vehicle,:age,:mech,:role,:circ,:hospital,:surgery)
        ON CONFLICT(dataset_id,source_case_ref) DO UPDATE SET extraction_ref=excluded.extraction_ref,contact_date=excluded.contact_date,
        event_date=excluded.event_date,vehicle=excluded.vehicle,age_band=excluded.age_band,mechanism=excluded.mechanism,
        participant_role=excluded.participant_role,circumstances=excluded.circumstances,hospitalization=excluded.hospitalization,
        surgery=excluded.surgery,location_id=NULL RETURNING id""",
        ds=case["dataset_id"],
        case=case["id"],
        ext=ext_id,
        contact=case["contact_date"],
        event=result["event_date"]["value"],
        vehicle=result["vehicle"]["value"],
        age=result["age_band"]["value"],
        mech=result["mechanism"]["value"],
        role=result["participant_role"]["value"],
        circ=sorted({c["value"] for c in result["reported_circumstances"]}),
        hospital=result["outcome"]["hospitalization"]["value"],
        surgery=result["outcome"]["surgery"]["value"],
    )["id"]
    query(db, "DELETE FROM city.injury_findings WHERE fact_id=:id", id=fact)
    for f in result["injury_findings"]:
        query(
            db,
            """INSERT INTO city.injury_findings(fact_id,injury_type,body_region,assertion,laterality,source_type,evidence_ref,modality)
          VALUES(:id,:injury_type,:body_region,:assertion,:laterality,:source_type,:ref,:modality)""",
            id=fact,
            ref=f["evidence"]["source_ref"],
            **f,
        )


def process(job, client):
    with engine.connect() as db:
        dataset = one(db, "SELECT mode FROM radar.datasets WHERE id=:id", id=job.dataset_id)
    if MODE == "mock" and dataset["mode"] != "synthetic":
        raise ProviderError("MOCK_REQUIRES_SYNTHETIC")
    model = MODEL if MODE == "pcss" else "mock-fixture-1"
    with engine.connect() as db:
        cases = [
            r.case_id
            for r in query(
                db,
                "SELECT case_id FROM radar.import_cases WHERE import_id=:id ORDER BY case_id",
                id=job.entity_id,
            )
        ]
    for i, cid in enumerate(cases):
        with engine.begin() as db:
            if not query(
                db,
                """UPDATE radar.jobs SET lease_until=now()+make_interval(secs=>:ttl),progress=:pct
                    WHERE id=:id AND lease_token=:token AND status='running' RETURNING id""",
                id=job.id,
                token=job.lease_token,
                ttl=lease(),
                pct=i * 100 // len(cases),
            ).first():
                return
            notes = notes_for(db, cid)
            fingerprint = digest(js(notes))
            if query(
                db,
                """SELECT id FROM restricted.extractions WHERE case_id=:id AND current AND input_hash=:hash
                          AND model=:model AND prompt_version=:prompt""",
                id=cid,
                hash=fingerprint,
                model=model,
                prompt=PROMPT_VERSION,
            ).first():
                continue
        result, errors, trace = extract_case(client, MODE, str(cid), notes)
        with engine.begin() as db:
            if not query(
                db,
                "SELECT id FROM radar.jobs WHERE id=:id AND lease_token=:token AND status='running' FOR UPDATE",
                id=job.id,
                token=job.lease_token,
            ).first():
                return
            case = one(db, "SELECT * FROM restricted.cases WHERE id=:id FOR UPDATE", id=cid)
            if digest(js(notes_for(db, cid))) != fingerprint:
                continue  # The import containing the new notes has its own job.
            old = query(
                db,
                "SELECT id FROM restricted.extractions WHERE case_id=:id ORDER BY created_at DESC LIMIT 1",
                id=cid,
            ).first()
            existing = query(
                db,
                "SELECT id FROM restricted.extractions WHERE current AND case_id=:id AND input_hash=:hash AND model=:m AND prompt_version=:p",
                id=cid,
                hash=fingerprint,
                m=model,
                p=PROMPT_VERSION,
            ).first()
            if existing:
                continue
            review = bool(errors or result["needs_review"] or MODE == "pcss")
            query(
                db, "UPDATE restricted.extractions SET current=false WHERE case_id=:id AND current", id=cid
            )
            ext = one(
                db,
                """INSERT INTO restricted.extractions(case_id,input_hash,model,prompt_version,result,errors,status,supersedes_id)
                  VALUES(:id,:hash,:model,:p,CAST(:r AS jsonb),CAST(:e AS jsonb),:s,:old) RETURNING id""",
                id=cid,
                hash=fingerprint,
                model=model,
                p=PROMPT_VERSION,
                r=js(result),
                e=js(errors),
                s="review" if review else "approved",
                old=old.id if old else None,
            )
            meter = trace.get("metrics") or {}
            query(
                db,
                """INSERT INTO restricted.rule_extractions(extraction_id,ruleset_version,route,llm_reasons,proposal,
                  llm_fields,llm_calls,prompt_tokens,completion_tokens,total_tokens,latency_ms,attempts,comparison)
                  VALUES(:id,:version,:route,:reasons,CAST(:proposal AS jsonb),:fields,:calls,:pt,:ct,:tt,:ms,:attempts,
                  CAST(:comparison AS jsonb))""",
                id=ext["id"],
                version=trace["version"],
                route=trace["route"],
                reasons=trace["llm_reasons"],
                proposal=js(trace["proposal"]),
                fields=trace.get("llm_fields", []),
                calls=meter.get("calls", 0),
                pt=meter.get("prompt_tokens", 0),
                ct=meter.get("completion_tokens", 0),
                tt=meter.get("total_tokens", 0),
                ms=meter.get("latency_ms", 0),
                attempts=job.attempts,  # the job attempt that produced this result, retries included
                comparison=js(trace.get("comparison", {})),
            )
            if review:
                query(db, "DELETE FROM city.case_facts WHERE source_case_ref=:id", id=cid)
            else:
                publish(db, case, ext["id"], result)
    with engine.begin() as db:
        query(
            db,
            "UPDATE radar.jobs SET status='succeeded',progress=100,lease_until=NULL,last_error_code=NULL WHERE id=:id AND lease_token=:token AND status='running'",
            id=job.id,
            token=job.lease_token,
        )


def once(client):
    job = claim()
    if not job:
        return False
    try:
        process(job, client)
    except Exception as exc:
        error = exc if isinstance(exc, ProviderError) else ProviderError("WORKER_ERROR", True)
        logging.getLogger("radar.metrics").warning("job_error code=%s attempt=%d", error.code, job.attempts)
        retry = error.retry and job.attempts < job.max_attempts
        with engine.begin() as db:
            query(
                db,
                """UPDATE radar.jobs SET status=:status,last_error_code=:code,lease_until=NULL,
                next_run_at=now()+make_interval(secs=>:delay) WHERE id=:id AND lease_token=:token AND status='running'""",
                status="retry" if retry else "failed",
                code=error.code,
                delay=max(error.delay, 2**job.attempts + random.random()),
                id=job.id,
                token=job.lease_token,
            )
    return True


def loop():
    with httpx.Client(
        timeout=httpx.Timeout(float(os.getenv("LLM_TIMEOUT_SECONDS", "90")), connect=10)
    ) as client:
        while True:
            if not once(client):
                time.sleep(0.6)


if __name__ == "__main__":
    check_config()
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    with ThreadPoolExecutor(max_workers=(workers := int(os.getenv("LLM_CONCURRENCY", "2")))) as pool:
        list(pool.map(lambda _: loop(), range(workers)))
