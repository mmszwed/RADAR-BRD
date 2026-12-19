"""Demo dataset for the pitch: synthetic SOR cases with a street, placed on the map so they can be linked to reports.

Street -> point: median coordinates of public Smart City reports whose address names the same street.
Locations are marked as a demo geocode, never as a real confirmed place. Run inside the backend container:

    docker compose -f compose.yaml -f compose.app.yaml cp prototypes/reguly/testy backend:/tmp/testy
    docker compose -f compose.yaml -f compose.app.yaml exec -T backend python - /tmp/testy < scripts/seed_demo_links.py
"""

import json
import random
import re
import sys
import unicodedata
import uuid
from pathlib import Path

sys.path.insert(0, "/app")
from app.core import engine, one, query  # noqa: E402

NAME = "SOR · demo z miejscami (pitch)"
SKIP = {"ul", "ulica", "ulicy", "ulicą", "al", "aleja", "alei", "skrzyżowanie", "skrzyżowaniu", "rondo", "rondzie", "os", "osiedle", "osiedlu", "i", "z", "przy", "na", "plac", "placu", "most", "moście"}


def plain(text):
    return unicodedata.normalize("NFKD", text.lower()).encode("ascii", "ignore").decode()


def street_stem(label):
    words = [w for w in re.findall(r"[^\W\d_]+", label) if w.lower().rstrip(".") not in SKIP and len(w) > 2]
    return [plain(w)[:5] for w in words]


def main(folder):
    cases = []
    for path in sorted(Path(folder).glob("przypadki_*.jsonl")):
        cases += [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
    with engine.begin() as db:
        if query(db, "SELECT 1 FROM radar.datasets WHERE name=:n", n=NAME).first():
            sys.exit("dataset already exists")
        points = {}
        for row in query(
            db,
            "SELECT address, ST_Y(geometry) AS lat, ST_X(geometry) AS lon FROM city.reports WHERE geometry IS NOT NULL AND address IS NOT NULL",
        ):
            stem = plain(re.sub(r"\s+\d.*$", "", row.address).split()[-1])[:5] if row.address.strip() else None
            points.setdefault(stem, []).append((row.lat, row.lon))
        ds = one(db, "INSERT INTO radar.datasets(name,mode,provenance) VALUES(:n,'synthetic','Demo: przypadki syntetyczne z ulicą geokodowaną po zgłoszeniach Smart City') RETURNING id", n=NAME)["id"]
        random.seed(7)
        placed = 0
        for case in cases:
            gold = case["gold"]
            label = gold["location"]["label"]
            stem = next((x for x in (street_stem(label) if label else []) if x in points), None)
            if not stem or gold["vehicle"]["value"] == "unknown":
                continue
            lats, lons = sorted(p[0] for p in points[stem]), sorted(p[1] for p in points[stem])
            lat, lon = lats[len(lats) // 2], lons[len(lons) // 2]
            loc = one(
                db,
                """INSERT INTO city.locations(geometry,label,precision,source,verified,district)
                   VALUES(ST_SetSRID(ST_MakePoint(:lon,:lat),4326),:label,:precision,'demo: ulica geokodowana po zgłoszeniach Smart City',true,NULL)
                   RETURNING id""",
                lon=lon,
                lat=lat,
                label=label,
                precision=gold["location"]["precision"],
            )["id"]
            query(
                db,
                """INSERT INTO city.case_facts(dataset_id,source_case_ref,location_id,extraction_ref,contact_date,vehicle,
                     age_band,mechanism,participant_role,circumstances,hospitalization,surgery)
                   VALUES(:ds,:ref,:loc,:ext,:day,:vehicle,:age,:mech,:role,:circ,:hosp,:surg)""",
                ds=ds,
                ref=uuid.uuid4(),
                loc=loc,
                ext=uuid.uuid4(),
                day=f"2025-{random.randint(1, 12):02d}-{random.randint(1, 28):02d}",
                vehicle=gold["vehicle"]["value"],
                age=gold["age_band"]["value"],
                mech=gold["mechanism"]["value"],
                role=gold["participant_role"]["value"],
                circ=[c["value"] for c in gold["reported_circumstances"]],
                hosp=gold["outcome"]["hospitalization"]["value"],
                surg=gold["outcome"]["surgery"]["value"],
            )
            placed += 1
    print(f"{NAME}: {placed} cases placed on the map")


if __name__ == "__main__":
    main(sys.argv[1])
