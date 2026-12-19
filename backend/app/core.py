import hashlib
import json
import os
from dataclasses import dataclass
from pathlib import Path
from secrets import compare_digest

from fastapi import Depends, Header, HTTPException, Query
from sqlalchemy import URL, create_engine, text

ROOT = next(p for p in Path(__file__).resolve().parents if (p / "contracts").is_dir())
URL_DB = URL.create(
    "postgresql+psycopg",
    username=os.getenv("POSTGRES_USER", "radar"),
    password=os.getenv("POSTGRES_PASSWORD"),
    host=os.getenv("DB_HOST", "db"),
    port=int(os.getenv("DB_PORT", "5432")),
    database=os.getenv("POSTGRES_DB", "radar_brd"),
)


def zone_engine(zone):
    path = os.getenv("RADAR_DB_ROLES")
    url = URL_DB
    if path:
        credentials = json.loads(Path(path).read_text())[zone]
        url = url.set(username=credentials["user"], password=credentials["password"])
    return create_engine(url, pool_pre_ping=True, hide_parameters=True)


engine = zone_engine("restricted")
city_engine = zone_engine("city")
MODE = os.getenv("LLM_MODE", "mock")
ENDPOINT = "https://llm.hpc.psnc.pl/v1/chat/completions"
MODEL = "Bielik-11B-v3.0-Instruct"


def check_config(require_key=True):
    if MODE not in ("mock", "pcss"):
        raise ValueError("LLM_MODE")
    if MODE == "pcss" and (
        (require_key and not os.getenv("PCSS_API_KEY"))
        or os.getenv("PCSS_API_URL", ENDPOINT) != ENDPOINT
        or os.getenv("PCSS_MODEL", MODEL) != MODEL
    ):
        raise ValueError("PCSS_CONFIG")


def js(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, default=str)


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def query(db, sql, **params):
    return db.execute(text(sql), params).mappings()


def one(db, sql, **params):
    return dict(query(db, sql, **params).one())


def fail(status, code):
    raise HTTPException(status, code)


@dataclass(frozen=True)
class Actor:
    role: str
    demo: bool
    name: str
    datasets: tuple[str, ...] = ()


def actor(authorization: str = Header(default="")):
    token = authorization.removeprefix("Bearer ")
    if not token or authorization == token:
        fail(401, "LOGIN_REQUIRED")
    if os.getenv("DEMO_AUTH_ENABLED", "true").lower() == "true" and token in (
        "demo-analyst",
        "demo-officer",
        "demo-manager",
    ):
        return Actor(token[5:], True, token)
    for entry in json.loads(os.getenv("RADAR_ACCOUNTS", "[]")):
        if compare_digest(token.encode(), entry["token"].encode()):
            if entry["role"] not in ("analyst", "manager", "officer"):
                fail(403, "ACCESS_DENIED")
            return Actor(entry["role"], False, entry["actor"], tuple(entry["datasets"]))
    fail(403, "ACCESS_DENIED")


def roles(*allowed):
    def check(user=Depends(actor)):
        if user.role not in allowed:
            fail(403, "ACCESS_DENIED")
        return user

    return check


def access(db, dataset_id, user):
    row = query(db, "SELECT * FROM radar.datasets WHERE id=:id", id=dataset_id).first()
    if (
        not row
        or (user.demo and row.mode != "synthetic")
        or (not user.demo and row.name not in user.datasets)
    ):
        fail(404, "DATASET_NOT_FOUND")
    return dict(row)


def audit(db, entity, user, action, detail=None):
    query(
        db,
        "INSERT INTO radar.audit(entity_id,actor,action,detail) VALUES(:id,:actor,:action,CAST(:detail AS jsonb))",
        id=entity,
        actor=user.name,
        action=action,
        detail=js(detail or {}),
    )


def page(items, limit, offset):
    return dict(items=items[offset : offset + limit], total=len(items), limit=limit, offset=offset)


def paging(limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0)):
    return limit, offset
