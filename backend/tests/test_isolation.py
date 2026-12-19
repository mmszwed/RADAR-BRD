import os
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.core import city_engine, engine, query
from app.main import app


def test_upload_bound():
    api = TestClient(app)
    assert api.post("/api/v1/imports", content=b"x" * 5_200_001).status_code == 413


@pytest.mark.skipif(os.getenv("RADAR_TEST_DB") != "1", reason="requires migrated PostGIS test database")
def test_permissions_and_lease():
    with city_engine.connect() as db:
        row = query(
            db, "SELECT has_schema_privilege(current_user,'restricted','USAGE') raw, current_user actor"
        ).one()
        assert not row.raw and row.actor == "radar_city"
    with engine.begin() as db:
        ds = (
            query(
                db,
                "INSERT INTO radar.datasets(name,mode,provenance) VALUES(:name,'real','test') RETURNING id",
                name="Isolation " + str(uuid4()),
            )
            .one()
            .id
        )
        job = (
            query(
                db,
                """INSERT INTO radar.jobs(dataset_id,entity_id,dedup_key,status,attempts,lease_until)
                VALUES(:ds,:id,:key,'running',3,now()-interval '2 minutes') RETURNING id""",
                ds=ds,
                id=uuid4(),
                key=str(uuid4()),
            )
            .one()
            .id
        )
    api = TestClient(app, headers={"Authorization": "Bearer demo-analyst"})
    assert api.get("/api/v1/analytics/summary", params={"dataset_id": ds}).status_code == 404
    assert api.get("/api/v1/review", params={"dataset_id": ds}).status_code == 404
    from app.worker import claim

    claim()
    with engine.connect() as db:
        assert query(db, "SELECT status FROM radar.jobs WHERE id=:id", id=job).one().status == "failed"


@pytest.mark.skipif(os.getenv("RADAR_TEST_DB") != "1", reason="requires migrated PostGIS test database")
def test_worker_recovers_unfinished_lease():
    from app.worker import claim

    with engine.begin() as db:
        ds = (
            query(
                db,
                "INSERT INTO radar.datasets(name,mode,provenance) VALUES(:n,'synthetic','test') RETURNING id",
                n=str(uuid4()),
            )
            .one()
            .id
        )
        jid = (
            query(
                db,
                """INSERT INTO radar.jobs(dataset_id,entity_id,dedup_key,status,attempts,lease_until,next_run_at)
            VALUES(:ds,:id,:key,'running',1,now()-interval '1 minute',now()-interval '1 day') RETURNING id""",
                ds=ds,
                id=uuid4(),
                key=str(uuid4()),
            )
            .one()
            .id
        )
    claim()
    with engine.connect() as db:
        row = query(db, "SELECT attempts,status FROM radar.jobs WHERE id=:id", id=jid).one()
        assert row.attempts == 2 and row.status in ("running", "succeeded")
