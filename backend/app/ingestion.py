import csv
import hashlib
import io
import json
import os
from datetime import datetime
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, File, Form, UploadFile

from app.core import (
    MODE,
    ROOT,
    access,
    actor,
    audit,
    digest,
    engine,
    fail,
    js,
    one,
    page,
    paging,
    query,
    roles,
)

router = APIRouter()
DEFAULT = {
    "case_key": "id_przypadku",
    "contact_at": "data_kontaktu",
    "note_at": "data_notatki",
    "text": "tresc_notatki",
    "source_type": "typ_zrodla",
    "modality": "modalnosc",
    "report_status": "status_opisu",
}
LIMIT = 5_000_000


def timestamp(value):
    if not value.strip():
        return None
    dt = datetime.fromisoformat(value.strip())
    warsaw = ZoneInfo("Europe/Warsaw")
    return dt.astimezone(warsaw) if dt.tzinfo else dt.replace(tzinfo=warsaw)


def parse_csv(raw, mapping):
    if len(raw) > LIMIT:
        fail(413, "FILE_TOO_LARGE")
    try:
        try:
            content = raw.decode("utf-8-sig")
        except UnicodeDecodeError:
            content = raw.decode("cp1250")
        if "\x00" in content:
            fail(422, "INVALID_CSV")
        header = content.splitlines()[0]
        delimiter = csv.Sniffer().sniff(header, delimiters=",;\t").delimiter
        reader = csv.DictReader(io.StringIO(content, newline=""), delimiter=delimiter, strict=True)
        headers = reader.fieldnames or []
        if len(set(headers)) != len(headers) or len(headers) > 100:
            fail(422, "INVALID_HEADERS")
        columns = DEFAULT | mapping
        missing = [k for k in ("case_key", "text") if columns[k] not in headers]
        rows, errors, total = [], [], 0
        if not missing:
            for number, row in enumerate(reader, 2):
                total += 1
                try:
                    key = (row[columns["case_key"]] or "").strip()
                    note = (row[columns["text"]] or "").strip()
                    if not key or not note or len(key) > 200 or len(note) > 60000 or None in row:
                        raise ValueError
                    dates = [timestamp(row.get(columns[k]) or "") for k in ("contact_at", "note_at")]
                    source = (row.get(columns["source_type"]) or "clinical_note").strip()
                    modality = (row.get(columns["modality"]) or "unknown").strip()
                    status = (row.get(columns["report_status"]) or "unknown").strip()
                    if (
                        source not in ("clinical_note", "radiology_report", "hospital_diagnosis", "other")
                        or modality not in ("XR", "CT", "MR", "US", "OTHER", "unknown")
                        or status not in ("preliminary", "final", "amended", "unknown")
                    ):
                        raise ValueError
                    rows.append((number, key, note, *dates, source, modality, status))
                except (ValueError, TypeError):
                    if len(errors) < 100:
                        errors.append({"row": number, "code": "INVALID_ROW"})
        report = dict(
            headers=headers,
            missing=missing,
            rows_total=total,
            rows_valid=len(rows),
            rows_invalid=total - len(rows),
            unique_cases=len({r[1] for r in rows}),
            errors=errors,
        )
        return rows, report
    except (UnicodeError, csv.Error, IndexError):
        fail(422, "INVALID_CSV")


def mappings(value):
    try:
        result = json.loads(value)
        if not isinstance(result, dict) or any(
            k not in DEFAULT or not isinstance(v, str) for k, v in result.items()
        ):
            raise ValueError
        return result
    except ValueError:
        fail(422, "INVALID_MAPPING")


@router.post("/imports/preview")
def preview(file: UploadFile = File(...), mapping: str = Form("{}"), user=Depends(roles("analyst"))):
    rows, report = parse_csv(file.file.read(LIMIT + 1), mappings(mapping))
    return report | {
        "preview": [
            {"row": r[0], "contact_date": r[3].date() if r[3] else None, "characters": len(r[2])}
            for r in rows[:5]
        ]
    }


def import_file(raw, name, mode, mapping, user, cleared=False):
    name = name.strip()
    if not name or len(name) > 100:
        fail(422, "INVALID_DATASET")
    if (user.demo and mode != "synthetic") or (not user.demo and name not in user.datasets):
        fail(403, "ACCESS_DENIED")
    if mode == "real" and (MODE != "pcss" or not cleared or os.getenv("ALLOW_REAL_IMPORT") != "true"):
        fail(422, "REAL_DATA_NOT_ENABLED")
    rows, report = parse_csv(raw, mapping)
    if not rows:
        fail(422, "CHECK_MAPPING_OR_ROWS")
    checksum = hashlib.sha256(raw + js(mapping).encode()).hexdigest()
    with engine.begin() as db:
        ds = one(
            db,
            """INSERT INTO radar.datasets(name,mode,provenance) VALUES(:name,:mode,'CSV SOR')
          ON CONFLICT(name,mode) DO UPDATE SET name=excluded.name RETURNING id""",
            name=name,
            mode=mode,
        )["id"]
        imp = query(
            db,
            """INSERT INTO radar.imports(dataset_id,sha256,report) VALUES(:ds,:hash,CAST(:report AS jsonb))
          ON CONFLICT DO NOTHING RETURNING id""",
            ds=ds,
            hash=checksum,
            report=js(report),
        ).first()
        if imp:
            for number, key, note, contact, at, source, modality, status in rows:
                case = one(
                    db,
                    """INSERT INTO restricted.cases(dataset_id,source_case_key,contact_date) VALUES(:ds,:key,:date)
                    ON CONFLICT(dataset_id,source_case_key) DO UPDATE SET contact_date=least(restricted.cases.contact_date,excluded.contact_date)
                    RETURNING id""",
                    ds=ds,
                    key=key,
                    date=contact.date() if contact else None,
                )["id"]
                added = query(
                    db,
                    """INSERT INTO restricted.notes(case_id,source_row,note_at,restricted_text,content_hash,source_type)
                      VALUES(:case,:row,:at,:note,:hash,:source) ON CONFLICT DO NOTHING RETURNING id""",
                    case=case,
                    row=number,
                    at=at,
                    note=note,
                    source=source,
                    hash=digest(
                        js(
                            [at, note]
                            if (source, modality, status) == ("clinical_note", "unknown", "unknown")
                            else [at, note, source, modality, status]
                        )
                    ),
                ).first()
                if added and source in ("radiology_report", "hospital_diagnosis"):
                    study = None
                    if source == "radiology_report" and modality != "unknown":
                        study = one(
                            db,
                            "INSERT INTO restricted.imaging_studies(case_id,modality) VALUES(:c,:m) RETURNING id",
                            c=case,
                            m=modality,
                        )["id"]
                    query(
                        db,
                        "INSERT INTO restricted.medical_reports(case_id,note_id,study_id,status) VALUES(:c,:n,:s,:status)",
                        c=case,
                        n=added.id,
                        s=study,
                        status=status,
                    )
                if added:
                    query(
                        db,
                        "UPDATE restricted.extractions SET current=false WHERE case_id=:case AND current",
                        case=case,
                    )
                    query(db, "DELETE FROM city.case_facts WHERE source_case_ref=:case", case=case)
                query(
                    db,
                    "INSERT INTO radar.import_cases VALUES(:imp,:case) ON CONFLICT DO NOTHING",
                    imp=imp.id,
                    case=case,
                )
            audit(db, imp.id, user, "import")
        else:
            imp = query(
                db,
                "SELECT id FROM radar.imports WHERE dataset_id=:ds AND sha256=:hash",
                ds=ds,
                hash=checksum,
            ).one()
        job = enqueue(db, ds, imp.id)
        return dict(import_id=imp.id, job_id=job, dataset_id=ds, **report)


def enqueue(db, ds, imp):
    return one(
        db,
        """INSERT INTO radar.jobs(dataset_id,entity_id,dedup_key,max_attempts,provider) VALUES(:ds,:imp,:key,:max,:mode)
       ON CONFLICT(dedup_key) DO UPDATE SET dedup_key=excluded.dedup_key RETURNING id""",
        ds=ds,
        imp=imp,
        key=str(imp) + ":" + MODE,
        mode=MODE,
        max=min(3, max(1, int(os.getenv("LLM_MAX_ATTEMPTS", "3")))),
    )["id"]


@router.post("/imports", status_code=202)
def upload(
    file: UploadFile = File(...),
    dataset_name: str = Form(...),
    mode: Literal["synthetic", "real"] = Form(...),
    mapping: str = Form("{}"),
    cleared: bool = Form(False),
    user=Depends(roles("analyst")),
):
    return import_file(file.file.read(LIMIT + 1), dataset_name, mode, mappings(mapping), user, cleared)


@router.post("/demo/import", status_code=202)
def demo(user=Depends(roles("analyst"))):
    from app.geo import seed

    result = import_file(
        (ROOT / "data/synthetic/sor_demo.csv").read_bytes(), "Próbka SOR · Poznań", "synthetic", {}, user
    )

    with engine.begin() as db:
        seed(db, result["dataset_id"])
    return result


@router.get("/datasets")
def datasets(user=Depends(actor), p=Depends(paging)):
    with engine.connect() as db:
        rows = query(db, "SELECT * FROM radar.datasets ORDER BY created_at DESC")
        return page(
            [
                dict(r)
                for r in rows
                if (user.demo and r.mode == "synthetic") or (not user.demo and r.name in user.datasets)
            ],
            *p,
        )


def owned(db, table, id, user, lock=False):
    row = query(db, f"SELECT * FROM {table} WHERE id=:id" + (" FOR UPDATE" if lock else ""), id=id).first()
    if not row:
        fail(404, "NOT_FOUND")
    access(db, row.dataset_id, user)
    return dict(row)


@router.get("/imports/{id}")
def status(id: UUID, user=Depends(roles("analyst"))):
    with engine.connect() as db:
        row = owned(db, "radar.imports", id, user)
        return row["report"] | {"id": id, "dataset_id": row["dataset_id"], "status": "imported"}


@router.post("/imports/{id}/extract", status_code=202)
def extract(id: UUID, user=Depends(roles("analyst"))):
    with engine.begin() as db:
        row = owned(db, "radar.imports", id, user)
        return {"job_id": enqueue(db, row["dataset_id"], id)}


@router.get("/jobs/{id}")
def job_status(id: UUID, user=Depends(roles("analyst"))):
    with engine.connect() as db:
        row = owned(db, "radar.jobs", id, user)
        return {
            k: row[k]
            for k in (
                "id",
                "dataset_id",
                "status",
                "attempts",
                "max_attempts",
                "progress",
                "last_error_code",
            )
        }


@router.get("/jobs")
def jobs(dataset_id: UUID, user=Depends(roles("analyst")), p=Depends(paging)):
    with engine.connect() as db:
        access(db, dataset_id, user)
        rows = query(
            db,
            """SELECT j.id,j.entity_id AS import_id,j.status,j.progress,j.last_error_code,j.attempts,j.provider,
          i.report->'rows_valid' AS rows_valid,i.report->'rows_invalid' AS rows_invalid FROM radar.jobs j
          JOIN radar.imports i ON j.entity_id=i.id WHERE j.dataset_id=:ds ORDER BY j.created_at DESC""",
            ds=dataset_id,
        )
        return page([dict(r) for r in rows], *p)


@router.post("/jobs/{id}/retry", status_code=202)
def retry(id: UUID, user=Depends(roles("analyst"))):
    with engine.begin() as db:
        job = owned(db, "radar.jobs", id, user, True)
        if job["provider"] != MODE or job["status"] != "failed":
            fail(409, "JOB_NOT_RETRYABLE")
        query(
            db,
            "UPDATE radar.jobs SET status='pending',attempts=0,next_run_at=now(),lease_token=NULL,last_error_code=NULL WHERE id=:id",
            id=id,
        )
        audit(db, id, user, "manual_retry")
        return {"job_id": id}
