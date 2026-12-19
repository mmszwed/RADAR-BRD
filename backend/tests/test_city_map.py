import os

import pytest
from fastapi.testclient import TestClient

from app.city_map import CATALOG, LAYERS
from app.main import app


def test_catalog_map_actions_reference_known_layers():
    for action in CATALOG["map_actions"]:
        if "check" in action:
            assert action["check"]["layer"] in LAYERS and action["check"]["radius_m"] > 0
            assert action["check"]["reject_if"] in ("exists", "missing") and action["check"]["reason"]


@pytest.mark.skipif(os.getenv("RADAR_TEST_DB") != "1", reason="requires migrated PostGIS test database")
def test_existing_cycleway_rejects_new_one():
    analyst = TestClient(app, headers={"Authorization": "Bearer demo-analyst"})
    assert analyst.post("/api/v1/city/map/import").status_code == 200
    line = analyst.get("/api/v1/city/map/layer/cycleway").json()["features"][0]["geometry"]["coordinates"][
        0
    ]
    items = analyst.get(
        "/api/v1/city/map/check", params={"lat": line[1], "lon": line[0], "problem": "SOR"}
    ).json()["items"]
    # absence of a cycleway is not a reason to build one: without a matching cause it is never proposed
    assert not any(i["code"] == "CYCLEWAY_NEW" and i["status"] == "justified" for i in items)
