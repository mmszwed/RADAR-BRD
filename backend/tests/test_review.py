import os
import time
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.worker import once


@pytest.mark.skipif(os.getenv("RADAR_TEST_DB") != "1", reason="requires migrated PostGIS test database")
def test_manual_evidence_and_geolocation():
    a = TestClient(app, headers={"Authorization": "Bearer demo-analyst"})
    raw = "id_przypadku,tresc_notatki\nS1,Upadek z roweru. Miejsce zdarzenia to skrzyżowanie demonstracyjne.".encode()
    r = a.post(
        "/api/v1/imports",
        files={"file": ("a.csv", raw)},
        data={"dataset_name": "Review " + str(uuid4()), "mode": "synthetic"},
    ).json()
    q = {"dataset_id": r["dataset_id"]}
    with httpx.Client() as client:
        for _ in range(50):
            once(client)
            if a.get("/api/v1/jobs/" + r["job_id"]).json()["status"] == "succeeded":
                break
            time.sleep(0.1)
    item = a.get("/api/v1/review", params=q).json()["items"][0]
    assert item["route"] == "manual" and "missing_location" in item["llm_reasons"]
    assert item["proposal"]["mechanism"]["value"] == "fall"
    assert a.get("/api/v1/review/coverage", params=q).json()["manual"] == 1
    assert (
        a.get(
            "/api/v1/review/coverage", params=q, headers={"Authorization": "Bearer demo-officer"}
        ).status_code
        == 403
    )
    eff = a.get("/api/v1/review/effectiveness", params=q).json()
    assert eff["total"] == 1 and eff["routes"]["manual"] == 1 and eff["tokens"]["calls"] == 0
    assert {"reason": "missing_location", "count": 1} in eff["reasons"] and eff["pcss_avoided_pct"] == 100.0
    officer = {"Authorization": "Bearer demo-officer"}
    assert a.get("/api/v1/review/effectiveness", params=q, headers=officer).status_code == 403
    note = item["notes"][0]
    result = item["result"]
    result["location"] = {
        "label": "Skrzyżowanie demonstracyjne",
        "precision": "intersection",
        "evidence": {"source_ref": note["source_ref"], "quote": "skrzyżowanie demonstracyjne"},
    }
    result["needs_review"] = False
    body = {
        "decision": "correct",
        "expected_version": 1,
        "reason": "Kontrola syntetycznego przykładu",
        "result": result,
        "location": {
            "latitude": 52.40,
            "longitude": 16.92,
            "district": "Demo",
            "source": "Syntetyczny pomiar",
        },
    }
    url = "/api/v1/review/" + item["id"]
    assert a.patch(url, json=body).status_code == 200
    assert a.patch(url, json=body).status_code == 409
    assert (
        a.get("/api/v1/analytics/summary", params=q | {"district": "Demo"}).json()[
            "confirmed_location_count"
        ]
        == 1
    )
    feats = a.get("/api/v1/map/features", params=q | {"layer": "cases", "bbox": "16,52,17,53"}).json()[
        "features"
    ]
    assert feats[0]["geometry"]["coordinates"] == [16.92, 52.4]
    assert "source_ref" not in feats[0]["properties"]
    assert (
        a.get("/api/v1/map/features", params=q | {"layer": "cases", "bbox": "13,40,14,41"}).json()[
            "features"
        ]
        == []
    )
