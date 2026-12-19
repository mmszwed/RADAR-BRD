"""Public demo publishes one total; submissions are moderated before map publication."""

import base64
import binascii
import hashlib
import os
import secrets
from io import BytesIO
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, Field

from app.core import access, audit, city_engine, digest, engine, fail, one, page, paging, query, roles

router = APIRouter()
SAMPLE = "Próbka SOR · Poznań"
CATEGORIES = {"surface": "Nawierzchnia", "crossing": "Przejazd", "obstacle": "Przeszkoda", "other": "Inne"}


class Submission(BaseModel):
    category: Literal["surface", "crossing", "obstacle", "other"]
    description: str = Field(min_length=8, max_length=500)
    longitude: float = Field(ge=16.65, le=17.15)
    latitude: float = Field(ge=52.25, le=52.56)
    photo: str | None = Field(None, max_length=3_000_000)


def clean_photo(encoded):
    """Decode, verify and re-encode as JPEG <= 1600 px. Re-encoding drops EXIF, including GPS and device data."""
    try:
        image = Image.open(BytesIO(base64.b64decode(encoded, validate=True)))
        image.load()
    except (binascii.Error, UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        fail(422, "INVALID_PHOTO")
    image = image.convert("RGB")
    image.thumbnail((1600, 1600))
    out = BytesIO()
    image.save(out, "JPEG", quality=82, optimize=True)
    data = out.getvalue()
    return {
        "content": data,
        "width": image.width,
        "height": image.height,
        "sha256": hashlib.sha256(data).hexdigest(),
    }


def sample(db):
    if os.getenv("DEMO_AUTH_ENABLED", "true").lower() != "true":
        fail(404, "PUBLIC_DEMO_DISABLED")
    ds = query(db, "SELECT id FROM radar.datasets WHERE mode='synthetic' AND name=:n", n=SAMPLE).first()
    return ds.id if ds else None


@router.get("/public/summary")
def summary(request: Request):
    if request.query_params:
        fail(422, "PUBLIC_FILTERS_DISABLED")
    with city_engine.connect() as db:
        ds = sample(db)
        count = one(db, "SELECT count(DISTINCT id) AS n FROM city.case_facts WHERE dataset_id=:ds", ds=ds)[
            "n"
        ]
        threshold = max(5, int(os.getenv("MIN_PUBLIC_CELL_COUNT", "5")))
        return {
            "source": SAMPLE,
            "mode": "synthetic",
            "available": ds is not None,
            "unit": "sor_cases",
            "threshold": threshold,
            "case_count": count if count >= threshold else None,
        }


@router.post("/citizen/reports", status_code=201)
def submit(body: Submission):
    with engine.begin() as db:
        ds = sample(db)
        if not ds:
            fail(409, "DEMO_DATA_REQUIRED")
        query(db, "SELECT pg_advisory_xact_lock(743901)")
        if (
            one(
                db,
                "SELECT count(*) n FROM restricted.citizen_reports WHERE created_at>now()-interval '1 minute'",
            )["n"]
            >= 60
        ):
            fail(429, "REPORT_LIMIT")
        receipt = secrets.token_urlsafe(24)
        photo = clean_photo(body.photo) if body.photo else None
        report = one(
            db,
            """INSERT INTO restricted.citizen_reports(dataset_id,receipt_hash,category,description,geometry)
          VALUES(:ds,:hash,:category,:description,ST_SetSRID(ST_MakePoint(:longitude,:latitude),4326)) RETURNING id""",
            ds=ds,
            hash=digest(receipt),
            **body.model_dump(exclude={"photo"}),
        )
        if photo:
            query(
                db,
                """INSERT INTO restricted.citizen_photos(report_id,content,width,height,sha256)
                   VALUES(:id,:content,:width,:height,:sha256)""",
                id=report["id"],
                **photo,
            )
        return {"receipt": receipt, "status": "received", "photo": bool(photo)}


@router.post("/citizen/status")
def track(body: dict):
    with engine.connect() as db:
        ds = sample(db)
        r = query(
            db,
            "SELECT status FROM restricted.citizen_reports WHERE dataset_id=:ds AND receipt_hash=:h",
            ds=ds,
            h=digest(str(body.get("receipt", ""))),
        ).first()
        if not r:
            fail(404, "REPORT_NOT_FOUND")
        return {"status": r.status}


@router.get("/citizen/moderation")
def moderation(dataset_id: UUID, p=Depends(paging), user=Depends(roles("analyst"))):
    with engine.connect() as db:
        access(db, dataset_id, user)
        rows = query(
            db,
            """SELECT a.id,a.category,a.description,ST_X(a.geometry) longitude,ST_Y(a.geometry) latitude,
          (SELECT count(*) FROM restricted.citizen_reports b WHERE a.dataset_id=b.dataset_id AND b.id<>a.id AND b.category=a.category
           AND b.status<>'dismissed' AND ST_DWithin(a.geometry::geography,b.geometry::geography,50)) AS nearby,
          EXISTS(SELECT 1 FROM restricted.citizen_photos p WHERE p.report_id=a.id) AS has_photo
          FROM restricted.citizen_reports a WHERE a.dataset_id=:ds AND a.status='received' ORDER BY a.created_at""",
            ds=dataset_id,
        )
        return page([dict(r) for r in rows], *p)


@router.get("/citizen/moderation/{id}/photo")
def photo(id: UUID, user=Depends(roles("analyst"))):
    with engine.connect() as db:
        r = query(
            db,
            """SELECT r.dataset_id, p.content FROM restricted.citizen_reports r
               JOIN restricted.citizen_photos p ON p.report_id=r.id WHERE r.id=:id""",
            id=id,
        ).first()
        if not r:
            fail(404, "PHOTO_NOT_FOUND")
        access(db, r.dataset_id, user)
        return Response(bytes(r.content), media_type="image/jpeg", headers={"Cache-Control": "no-store"})


class Moderation(BaseModel):
    status: Literal["published", "dismissed"]


@router.patch("/citizen/moderation/{id}")
def moderate(id: UUID, body: Moderation, user=Depends(roles("analyst"))):
    with engine.begin() as db:
        r = query(db, "SELECT * FROM restricted.citizen_reports WHERE id=:id FOR UPDATE", id=id).first()
        if not r:
            fail(404, "REPORT_NOT_FOUND")
        access(db, r.dataset_id, user)
        if r.status != "received":
            fail(409, "VERSION_CONFLICT")
        if body.status == "published":
            query(
                db,
                """INSERT INTO city.features(id,dataset_id,layer,label,geometry,source)
              SELECT id,dataset_id,'reports',:label,geometry,'Portal demonstracyjny' FROM restricted.citizen_reports WHERE id=:id""",
                id=id,
                label=CATEGORIES[r.category] + " · " + str(id)[:8],
            )
        query(db, "UPDATE restricted.citizen_reports SET status=:s WHERE id=:id", id=id, s=body.status)
        audit(db, id, user, "report_" + body.status)
        return {"status": body.status}
