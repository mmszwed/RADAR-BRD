from datetime import datetime
from io import BytesIO
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from docx import Document
from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, Field

from app.analytics import scope
from app.core import access, actor, audit, digest, fail, js, one, page, paging, query, roles
from app.core import city_engine as engine
from app.ingestion import owned

router = APIRouter()
edit_role = roles("officer", "manager")


class Version(BaseModel):
    expected_version: int = Field(ge=1)


class Fields(BaseModel):
    recipient: str = Field(max_length=250)
    subject: str = Field(max_length=300)
    requested_action: str = Field(max_length=4000)
    justification: str = Field(max_length=5000)


class Edit(Version, Fields):
    pass


class Approval(Version):
    document_hash: str = Field(min_length=64, max_length=64)
    confirmed: bool


class Transition(Version):
    status: Literal[
        "in_review", "rejected", "reopened", "submitted", "in_progress", "resolved", "evaluated"
    ]
    reason: str = Field(min_length=3, max_length=500)
    confirmed: bool = False


def history(db, id, old, new, user, reason):
    query(
        db,
        "INSERT INTO city.history(case_id,actor,from_status,to_status,reason) VALUES(:id,:actor,:old,:new,:reason)",
        id=id,
        actor=user.name,
        old=old,
        new=new,
        reason=reason,
    )
    audit(db, id, user, "case_" + new)


def save_doc(db, id, version, content):
    return one(
        db,
        """INSERT INTO city.documents(case_id,version,content,hash) VALUES(:id,:v,CAST(:c AS jsonb),:h)
              RETURNING version,hash""",
        id=id,
        v=version,
        c=js(content),
        h=digest(js([id, version, content])),
    )


def compose(id, s, stamp):
    action = s["ranking"][0]
    return dict(
        template_version="pl-1",
        number=f"BRD/{str(id)[:8].upper()}",
        date=datetime.now(ZoneInfo("Europe/Warsaw")).date().isoformat(),
        subject="Wniosek o weryfikację • " + s["label"],
        recipient=action["candidate_unit"],
        requested_action=action["title"]
        + ". Prosimy o sprawdzenie opisanego problemu i przekazanie ustaleń.",
        justification=action["rationale"],
        location=", ".join(p["label"] for p in s["locations"]) or "Nieustalona. Zakres ogólnomiejski.",
        period=f"{s['period_start'] or 'nieustalony'} – {s['period_end'] or 'nieustalony'}",
        time_basis=s["scope"]["time_basis"],
        problem=s["label"],
        source=s["source"],
        mode=s["mode"],
        snapshot_at=str(stamp),
        evidence={
            "Przypadki SOR z tą okolicznością": s["case_count"],
            "Wszystkie przypadki w zakresie": s["denominator"],
            "Przypadki z potwierdzonym urazem": s["confirmed_injury_case_count"],
            "Przypadki ze zweryfikowaną lokalizacją": s["confirmed_location_count"],
        },
        alternatives=action["alternatives"],
        limitations=s["limitations"],
        deadline="Do ustalenia przez adresata.",
        catalog_version=s["catalog_version"],
        catalog_verified=s["catalog_verified"],
    )


@router.post("/problems/{id}/official-cases", status_code=201)
def create(id: UUID, user=Depends(edit_role)):
    with engine.begin() as db:
        prob = owned(db, "city.problems", id, user, True)
        if not prob["active"]:
            fail(409, "STALE_PROBLEM")
        s = prob["snapshot"]
        h = digest(js(s))
        case = query(
            db,
            """INSERT INTO city.official_cases(problem_id,dataset_id,snapshot,snapshot_hash) VALUES(:id,:ds,CAST(:s AS jsonb),:h)
            ON CONFLICT(problem_id,snapshot_hash) DO NOTHING RETURNING id""",
            id=id,
            ds=prob["dataset_id"],
            s=js(s),
            h=h,
        ).first()
        if case:
            save_doc(db, case.id, 1, compose(case.id, s, prob["updated_at"]))
            history(db, case.id, None, "draft", user, "Utworzenie projektu")
        else:
            case = query(
                db,
                "SELECT id FROM city.official_cases WHERE problem_id=:id AND snapshot_hash=:h",
                id=id,
                h=h,
            ).one()
        return {"id": case.id}


@router.get("/official-cases")
def cases(status: str | None = None, s=Depends(scope), p=Depends(paging), user=Depends(actor)):
    with engine.connect() as db:
        access(db, s.dataset_id, user)
        params = {
            k: v
            for k, v in s.model_dump(mode="json").items()
            if v is not None and k not in ("dataset_id", "time_basis", "date_from", "date_to", "problem")
        }
        rows = query(
            db,
            """SELECT id,status,version,doc_version,snapshot->>'label' AS label,(snapshot->>'priority')::int AS priority,
               created_at FROM city.official_cases WHERE dataset_id=:ds AND (CAST(:status AS text) IS NULL OR status=:status)
               AND snapshot->'scope' @> CAST(:filters AS jsonb)
               AND (CAST(:start AS date) IS NULL OR CAST(snapshot->>'period_end' AS date)>=:start)
               AND (CAST(:end AS date) IS NULL OR CAST(snapshot->>'period_start' AS date)<=:end)
               AND (CAST(:code AS text) IS NULL OR snapshot->>'code'=:code) ORDER BY priority DESC,created_at DESC""",
            ds=s.dataset_id,
            status=status,
            filters=js(params),
            start=s.date_from,
            end=s.date_to,
            code=s.problem,
        )
        return page([dict(r) for r in rows], *p)


def document(db, id, version):
    r = query(
        db,
        "SELECT version,content,hash,approved_at,approved_by FROM city.documents WHERE case_id=:id AND version=:v",
        id=id,
        v=version,
    ).first()
    if not r:
        fail(404, "DOCUMENT_NOT_FOUND")
    return dict(r)


@router.get("/official-cases/{id}")
def detail(id: UUID, user=Depends(actor)):
    with engine.connect() as db:
        row = owned(db, "city.official_cases", id, user)
        return row | dict(
            document=document(db, id, row["doc_version"]),
            history=[
                dict(r)
                for r in query(
                    db,
                    "SELECT actor,from_status,to_status,reason,created_at FROM city.history WHERE case_id=:id ORDER BY created_at",
                    id=id,
                )
            ],
            versions=[
                r.version
                for r in query(
                    db, "SELECT version FROM city.documents WHERE case_id=:id ORDER BY version DESC", id=id
                )
            ],
        )


def checked(db, id, body, user):
    row = owned(db, "city.official_cases", id, user, True)
    if row["version"] != body.expected_version:
        fail(409, "VERSION_CONFLICT")
    return row


def revise(db, id, row, content, user):
    if row["status"] in ("submitted", "in_progress", "resolved", "evaluated", "rejected"):
        fail(409, "REOPEN_REQUIRED")
    v = row["doc_version"] + 1
    saved = save_doc(db, id, v, content)
    query(
        db,
        "UPDATE city.official_cases SET version=version+1,doc_version=:v,status='draft' WHERE id=:id",
        id=id,
        v=v,
    )
    history(db, id, row["status"], "draft", user, "Zapis wersji " + str(v))
    return saved


@router.patch("/official-cases/{id}")
def edit(id: UUID, body: Edit, user=Depends(edit_role)):
    with engine.begin() as db:
        row = checked(db, id, body, user)
        content = document(db, id, row["doc_version"])["content"] | body.model_dump(
            exclude={"expected_version"}
        )
        return revise(db, id, row, content, user)


@router.post("/official-cases/{id}/documents", status_code=201)
def generate(id: UUID, body: Version, user=Depends(edit_role)):
    with engine.begin() as db:
        row = checked(db, id, body, user)
        return revise(db, id, row, document(db, id, row["doc_version"])["content"], user)


@router.get("/official-cases/{id}/documents/{version}")
def preview(id: UUID, version: int, user=Depends(actor)):
    with engine.connect() as db:
        owned(db, "city.official_cases", id, user)
        return document(db, id, version)


def change(db, id, row, target, user, reason):
    query(db, "UPDATE city.official_cases SET version=version+1,status=:s WHERE id=:id", id=id, s=target)
    history(db, id, row["status"], target, user, reason)
    return dict(status=target, version=row["version"] + 1)


@router.post("/official-cases/{id}/approve")
def approve(id: UUID, body: Approval, user=Depends(edit_role)):
    with engine.begin() as db:
        row = checked(db, id, body, user)
        doc = document(db, id, row["doc_version"])
        if row["status"] != "in_review" or doc["hash"] != body.document_hash:
            fail(409, "VERSION_CONFLICT")
        content = doc["content"]
        if (
            not body.confirmed
            or not all(content[k].strip() for k in Fields.model_fields)
            or any(t in content["recipient"].lower() for t in ("do potwierdzenia", "do ustalenia"))
        ):
            fail(422, "INCOMPLETE_DOCUMENT")
        query(
            db,
            "UPDATE city.documents SET approved_by=:actor,approved_at=now() WHERE case_id=:id AND version=:v",
            id=id,
            v=row["doc_version"],
            actor=user.name,
        )
        return change(db, id, row, "approved", user, "Zweryfikowano treść i właściwość adresata")


TRANSITIONS = {
    "draft": {"in_review"},
    "reopened": {"in_review"},
    "in_review": {"rejected"},
    "exported": {"submitted"},
    "submitted": {"in_progress"},
    "in_progress": {"resolved"},
    "resolved": {"evaluated", "reopened"},
    "rejected": {"reopened"},
    "evaluated": {"reopened"},
}


@router.post("/official-cases/{id}/transition")
def transition(id: UUID, body: Transition, user=Depends(edit_role)):
    with engine.begin() as db:
        row = checked(db, id, body, user)
        if body.status not in TRANSITIONS.get(row["status"], set()) or (
            body.status == "submitted" and not body.confirmed
        ):
            fail(409, "INVALID_TRANSITION")
        if body.status == "reopened":
            v = row["doc_version"] + 1
            save_doc(db, id, v, document(db, id, row["doc_version"])["content"])
            query(db, "UPDATE city.official_cases SET doc_version=:v WHERE id=:id", id=id, v=v)
        return change(db, id, row, body.status, user, body.reason)


def docx(doc):
    c = doc["content"]
    d = Document()
    d.add_paragraph(
        ("DANE SYNTETYCZNE  •  " if c["mode"] == "synthetic" else "")
        + ("ZATWIERDZONO" if doc["approved_at"] else "PROJEKT")
    )
    d.add_heading(c["subject"], 0)
    d.add_paragraph(f"{c['number']}   |   {c['date']}   |   Wersja {doc['version']}")
    d.add_paragraph("Adresat: " + c["recipient"])
    for title, value in [
        ("Problem i zakres", c["problem"] + ". " + c["location"]),
        (
            "Okres",
            c["period"]
            + " · "
            + ("data kontaktu SOR" if c["time_basis"] == "contact_date" else "data zdarzenia"),
        ),
    ]:
        d.add_heading(title, 2)
        d.add_paragraph(value)
    table = d.add_table(rows=0, cols=2)
    table.style = "Table Grid"
    for label, value in c["evidence"].items():
        a, b = table.add_row().cells
        a.text, b.text = label, str(value)
    d.add_paragraph("Źródło: " + c["source"] + " • stan: " + c["snapshot_at"])
    for title, body in [
        ("Wnioskowane działanie", c["requested_action"]),
        ("Uzasadnienie", c["justification"]),
        ("Termin", c["deadline"]),
    ]:
        d.add_heading(title, 2)
        d.add_paragraph(body)
    d.add_heading("Rozważone alternatywy", 2)
    for a in c["alternatives"]:
        d.add_paragraph(a["title"] + " — " + a["limitation"])
    d.add_heading("Ograniczenia", 2)
    for line in c["limitations"]:
        d.add_paragraph(line)
    d.add_paragraph("Katalog działań: " + c["catalog_version"] + " (demonstracyjny, wymaga weryfikacji).")
    if doc["approved_at"]:
        d.add_paragraph("Akceptacja wersji: " + str(doc["approved_at"]) + " • " + doc["approved_by"])
    d.add_paragraph("Data i podpis osoby uprawnionej: ________________________")
    out = BytesIO()
    d.save(out)
    return out.getvalue()


@router.get("/official-cases/{id}/documents/{version}/download")
def download(id: UUID, version: int, user=Depends(edit_role)):
    with engine.begin() as db:
        row = owned(db, "city.official_cases", id, user, True)
        doc = document(db, id, version)
        blob = docx(doc)
        if version == row["doc_version"] and row["status"] == "approved":
            change(db, id, row, "exported", user, "Pobranie zatwierdzonego DOCX")
        audit(db, id, user, "download", {"version": version})
        return Response(
            blob,
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            headers={"Content-Disposition": f'attachment; filename="BRD-{id}-v{version}.docx"'},
        )
