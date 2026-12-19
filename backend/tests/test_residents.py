import os

import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.mark.skipif(os.getenv("RADAR_TEST_DB") != "1", reason="requires migrated PostGIS test database")
def test_public_workflow():
    public = TestClient(app)
    analyst = TestClient(app, headers={"Authorization": "Bearer demo-analyst"})
    result = analyst.post("/api/v1/demo/import").json()
    q = {"dataset_id": result["dataset_id"]}
    summary = public.get("/api/v1/public/summary").json()
    assert summary["case_count"] is None and summary["mode"] == "synthetic"
    assert public.get("/api/v1/public/summary?vehicle=bicycle").status_code == 422
    assert public.get("/api/v1/review", params=q).status_code == 401
    payload = {
        "category": "obstacle",
        "latitude": 52.40,
        "longitude": 16.92,
        "description": "Fikcyjna przeszkoda testowa",
    }
    first = public.post("/api/v1/citizen/reports", json=payload).json()
    assert public.post("/api/v1/citizen/reports", json=payload).status_code == 201
    rows = analyst.get("/api/v1/citizen/moderation", params=q).json()["items"]
    assert rows[0]["nearby"] >= 1
    assert (
        analyst.patch(
            "/api/v1/citizen/moderation/" + rows[0]["id"], json={"status": "published"}
        ).status_code
        == 200
    )
    assert (
        public.post("/api/v1/citizen/status", json={"receipt": first["receipt"]}).json()["status"]
        == "published"
    )
    assert public.post("/api/v1/citizen/status", json={"receipt": "bad"}).status_code == 404
    layer = analyst.get("/api/v1/map/features", params=q | {"layer": "reports"})
    assert layer.status_code == 200 and "Fikcyjna przeszkoda testowa" not in layer.text
