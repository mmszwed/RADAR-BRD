import os
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient

from app.core import ROOT, engine, query
from app.main import app
from app.worker import once


@pytest.mark.skipif(os.getenv("RADAR_TEST_DB") != "1", reason="requires migrated PostGIS test database")
def test_pipeline():
    api = TestClient(app, headers={"Authorization": "Bearer demo-analyst"})
    raw = (ROOT / "data/synthetic/sor_demo.csv").read_bytes()
    raw += raw.splitlines(keepends=True)[1]
    data = {"dataset_name": "Test " + str(uuid4()), "mode": "synthetic"}

    def upload():
        r = api.post("/api/v1/imports", files={"file": ("a.csv", raw)}, data=data)
        assert r.status_code == 202, r.text
        return r.json()

    first = upload()
    assert first["rows_valid"] == 6 and first["unique_cases"] == 4 and first == upload()
    import time

    with httpx.Client() as client:
        for _ in range(50):
            once(client)
            r = api.get("/api/v1/jobs/" + first["job_id"]).json()
            if r["status"] == "succeeded":
                break
            time.sleep(0.1)
    assert r["status"] == "succeeded", r
    with engine.connect() as db:
        ds = first["dataset_id"]
        assert query(db, "SELECT count(*) n FROM city.case_facts WHERE dataset_id=:ds", ds=ds).one().n == 4
        assert (
            query(
                db,
                "SELECT count(*) n FROM restricted.notes n JOIN restricted.cases c ON c.id=n.case_id WHERE dataset_id=:ds",
                ds=ds,
            )
            .one()
            .n
            == 5
        )
    scope = {"dataset_id": ds}
    summary = api.get("/api/v1/analytics/summary", params=scope).json()
    assert summary["case_count"] == 4 and summary["confirmed_injury_case_count"] == 2
    assert summary["unknown_location_count"] == 4 and summary["unknown_event_date_count"] == 4
    assert (
        api.get("/api/v1/analytics/summary", params=scope | {"vehicle": "e_scooter"}).json()["case_count"]
        == 1
    )
    assert api.get("/api/v1/analytics/summary", params=[("dataset_id", ds)] * 2).status_code == 422
    assert api.post("/api/v1/problems/recompute", params=scope).status_code == 202
    problems = api.get("/api/v1/problems", params=scope).json()["items"]
    assert len(problems) == 4 and problems[0]["ranking"][0]["code"] == "GENERAL_REVIEW"
    api.headers["Authorization"] = "Bearer demo-officer"
    url = "/api/v1/problems/" + problems[0]["id"] + "/official-cases"
    case = api.post(url).json()["id"]
    assert api.post(url).json()["id"] == case
    url = "/api/v1/official-cases/" + case
    original = api.get(url).json()
    assert (
        api.patch(
            url,
            json=dict(
                expected_version=1,
                recipient="Jednostka testowa BRD",
                subject="Test",
                requested_action="Weryfikacja",
                justification="Dane SOR",
            ),
        ).status_code
        == 200
    )
    assert (
        api.post(
            url + "/transition", json=dict(expected_version=2, status="in_review", reason="Kontrola")
        ).status_code
        == 200
    )
    approval = dict(expected_version=3, document_hash=original["document"]["hash"], confirmed=True)
    assert api.post(url + "/approve", json=approval).status_code == 409
    current = api.get(url).json()
    assert (
        api.post(
            url + "/approve", json=approval | {"document_hash": current["document"]["hash"]}
        ).status_code
        == 200
    )
    from io import BytesIO

    from docx import Document

    file = api.get(url + "/documents/2/download")
    assert Document(BytesIO(file.content)).paragraphs[0].text == "DANE SYNTETYCZNE  •  ZATWIERDZONO"
    end = api.get(url).json()
    assert end["status"] == "exported" and len(end["history"]) == 5
    assert api.get("/api/v1/review", params=scope).status_code == 403
    assert api.get(url, headers={"Authorization": ""}).status_code == 401
    assert api.get("/api/v1/map/features", params=scope | {"layer": "cases"}).json()["features"] == []
    assert (
        api.get("/api/v1/map/features", params=scope | {"layer": "cases", "bbox": "broken"}).status_code
        == 422
    )
    # Actual transfer needs its own confirmation after the export.
    assert (
        api.post(
            url + "/transition",
            json={"status": "submitted", "expected_version": end["version"], "reason": "Sprawdzenie"},
        ).status_code
        == 409
    )
    assert (
        api.post(
            url + "/transition",
            json={
                "status": "submitted",
                "expected_version": end["version"],
                "reason": "Test ręcznego przekazania",
                "confirmed": True,
            },
        ).status_code
        == 200
    )
    assert (
        api.get("/api/v1/analytics/summary", params=scope).json()["dataset_quality"]["approved_cases"] == 4
    )
