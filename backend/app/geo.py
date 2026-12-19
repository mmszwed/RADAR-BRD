import os
from typing import Literal

from fastapi import APIRouter, Depends
from fastapi.responses import FileResponse

from app.analytics import relation, scope
from app.core import ROOT, access, actor, fail, one, query
from app.core import city_engine as engine

router = APIRouter()
LAYERS = {
    "cases": "Przypadki SOR ze zweryfikowanym miejscem",
    "infrastructure": "Infrastruktura",
    "reports": "Zgłoszenia",
    "works": "Remonty",
}


def seed(db, ds):
    # Independent, explicitly artificial overlay, never used to place a medical case.
    for layer, label, wkt in [
        (
            "infrastructure",
            "Demonstracyjny odcinek drogi rowerowej",
            "LINESTRING(16.914 52.407,16.921 52.408,16.927 52.412,16.934 52.412)",
        ),
        ("infrastructure", "Demonstracyjny przejazd przez torowisko", "POINT(16.927 52.412)"),
        ("reports", "Syntetyczne zgłoszenie o przeszkodzie", "POINT(16.921 52.408)"),
    ]:
        query(
            db,
            """INSERT INTO city.features(dataset_id,layer,label,geometry,source,district)
                VALUES(:ds,:layer,:label,ST_GeomFromText(:wkt,4326),'Scenariusz syntetyczny','Obszar demonstracyjny')
                ON CONFLICT DO NOTHING""",
            ds=ds,
            layer=layer,
            label=label,
            wkt=wkt,
        )


@router.get("/map/layers")
def layers(s=Depends(scope), user=Depends(actor)):
    with engine.connect() as db:
        ds = access(db, s.dataset_id, user)
        result = []
        for key, label in LAYERS.items():
            if key == "cases":
                row = one(
                    db,
                    "SELECT count(DISTINCT l.id) n,max(d.created_at) updated FROM radar.datasets d JOIN city.case_facts f ON f.dataset_id=d.id JOIN city.locations l ON l.id=f.location_id AND l.verified WHERE d.id=:ds",
                    ds=s.dataset_id,
                )
            else:
                row = one(
                    db,
                    "SELECT count(*) n,max(created_at) updated FROM city.features WHERE dataset_id=:ds AND layer=:l",
                    ds=s.dataset_id,
                    l=key,
                )
            result.append(
                dict(
                    layer=key,
                    label=label,
                    mode=ds["mode"],
                    available=row["n"] > 0,
                    updated_at=row["updated"],
                )
            )
        return {"items": result, "total": len(result), "limit": 50, "offset": 0}


@router.get("/map/features")
def features(
    layer: Literal["cases", "infrastructure", "reports", "works"],
    bbox: str | None = None,
    s=Depends(scope),
    user=Depends(actor),
):
    with engine.connect() as db:
        ds = access(db, s.dataset_id, user)
        params = s.model_dump()
        box = ""
        if bbox:
            try:
                west, south, east, north = map(float, bbox.split(","))
                if not (-180 <= west <= east <= 180 and -90 <= south <= north <= 90):
                    raise ValueError
            except ValueError:
                fail(422, "INVALID_BBOX")
            params.update(w=west, s=south, e=east, n=north)
            box = (
                " AND ST_Intersects("
                + ("l.geometry" if layer == "cases" else "geometry")
                + ",ST_MakeEnvelope(:w,:s,:e,:n,4326))"
            )
        if layer == "cases":
            sql = (
                """SELECT ST_AsGeoJSON(l.geometry)::json AS geometry,l.label,l.precision,l.source,count(DISTINCT f.id) AS count"""
                + relation(s)
                + " AND l.id IS NOT NULL"
                + box
                + " GROUP BY l.id HAVING count(DISTINCT f.id)>=:threshold"
            )
            params["threshold"] = (
                1 if ds["mode"] == "synthetic" else max(5, int(os.getenv("MIN_PUBLIC_CELL_COUNT", "5")))
            )
        else:
            sql = (
                """SELECT ST_AsGeoJSON(geometry)::json AS geometry,label,source FROM city.features WHERE dataset_id=:dataset_id AND layer=:layer"""
                + box
            )
            if s.district:
                sql += " AND district=:district"
            params["layer"] = layer
        return {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "geometry": r.geometry,
                    "properties": {k: v for k, v in r.items() if k != "geometry"}
                    | {"layer": layer, "mode": ds["mode"]},
                }
                for r in query(db, sql, **params)
            ],
        }


@router.get("/map/poznan/{layer}")
def poznan_context(layer: Literal["cycling", "tram"]):
    """Public citywide OSM extracts, independent of restricted dataset filters."""
    filename = {"cycling": "drogi_rowerowe.geojson", "tram": "torowiska_tramwajowe.geojson"}[layer]
    return FileResponse(
        ROOT / "prototypes" / "dane_miejskie" / "osm" / filename, media_type="application/geo+json"
    )
