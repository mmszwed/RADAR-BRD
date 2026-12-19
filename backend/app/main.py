from uuid import uuid4

from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from app import (
    analytics,
    city_map,
    city_reports,
    documents,
    effects,
    geo,
    inbox,
    ingestion,
    residents,
    review,
)
from app.core import MODE, actor, check_config, engine, query
from app.limit import BodyLimit

app = FastAPI(title="RADAR BRD", version="1.0")
P = "/api/v1"


@app.middleware("http")
async def request_context(request: Request, call_next):
    request.state.rid = str(uuid4())
    try:
        response = await call_next(request)
    except Exception:
        response = error(request, 500, "INTERNAL_ERROR")
    response.headers["X-Request-ID"] = request.state.rid
    response.headers["Cache-Control"] = "no-store"
    return response


def error(request, status, code):
    return JSONResponse(
        {
            "error": {
                "code": code,
                "message": {
                    "ACCESS_DENIED": "Brak uprawnień.",
                    "VERSION_CONFLICT": "Dokument został zmieniony. Odśwież widok.",
                    "VALIDATION_ERROR": "Sprawdź dane formularza.",
                    "INCOMPLETE_DOCUMENT": "Uzupełnij adresata i treść pisma.",
                }.get(code, "Nie udało się wykonać operacji."),
                "request_id": request.state.rid,
            }
        },
        status_code=status,
    )


@app.exception_handler(HTTPException)
async def http_error(request, exc):
    return error(request, exc.status_code, str(exc.detail))


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    return error(request, 422, "VALIDATION_ERROR")


@app.get(P + "/health/live")
def live():
    return {"status": "ok"}


@app.get(P + "/health/ready")
def ready():
    check_config(require_key=False)
    with engine.connect() as db:
        query(db, "SELECT postgis_version() FROM radar.datasets LIMIT 1")
    return {"status": "ready"}


app.include_router(ingestion.router, prefix=P)

app.include_router(review.router, prefix=P)

app.include_router(analytics.router, prefix=P)

app.include_router(documents.router, prefix=P)

app.include_router(geo.router, prefix=P)
app.include_router(residents.router, prefix=P)
app.include_router(city_reports.router, prefix=P)
app.include_router(city_map.router, prefix=P)
app.include_router(inbox.router, prefix=P)
app.include_router(effects.router, prefix=P)


@app.get(P + "/session")
def session(user=Depends(actor)):
    return {"role": user.role, "actor": user.name, "demo": user.demo, "llm_mode": MODE}


app.add_middleware(BodyLimit)
