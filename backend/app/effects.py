"""Change lab: did an infrastructure change help, what works where, and which proposal is best for a place.

Nothing is stored: the register of changes is a file (synthetic for the demo), events are the real Smart City
transport reports, and every number is computed on request (a few aggregate queries, cached per data version).

Before/after with a comparison group (Hauer): equal windows before the construction start and after its end
(construction itself excluded), at most 24 and at least 12 months, only where data exist on both sides. The
comparison group is the rest of the city (reports farther than 300 m from any change), which removes the growth of
the Smart City app itself. The library pools local results with published foreign values by inverse variance, so
the more local evidence, the less the foreign value weighs; with enough local evidence it is dropped.
"""

import csv
import json
import math
from collections import Counter
from datetime import date
from functools import lru_cache
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query

from app.city_reports import PROBLEMS, READERS
from app.core import ROOT, access, city_engine, engine, fail, one, query
from app.streets import TYPES, profile

router = APIRouter()
CONFIG = json.loads((ROOT / "config/effects.json").read_text(encoding="utf-8"))
SETTINGS = CONFIG["evaluation"]
ACTIONS = CONFIG["actions"]
REGISTER = ROOT / "data/synthetic/zmiany_infrastruktury.csv"
Z = 1.96
_CACHE = {}


# ---------- pure functions (tested without a database) ----------


def month(value):
    return value.year * 12 + value.month - 1


def label(m):
    return f"{m // 12}-{m % 12 + 1:02d}"


def window(start, end, data_start, data_end):
    """Equal before/after window in months, or (None, reason) when the change cannot be judged."""
    before, after = start - data_start, data_end - end
    size = min(before, after, SETTINGS["max_months"])
    if before < SETTINGS["min_months"]:
        return (
            None,
            f"Za mało danych przed zmianą ({max(before, 0)} mies., potrzeba {SETTINGS['min_months']}).",
        )
    if after < SETTINGS["min_months"]:
        return None, f"Za krótko po zakończeniu ({max(after, 0)} mies., potrzeba {SETTINGS['min_months']})."
    return size, None


def estimate(before, after, comp_before, comp_after):
    """Comparison-group before/after (Hauer 1997): index of effectiveness with a 95% interval.

    theta < 1 means fewer events than expected without the change. 0.5 continuity correction for zero counts.
    """
    nb, na = max(before, 0.5), max(after, 0.5)
    cb, ca = max(comp_before, 0.5), max(comp_after, 0.5)
    expected = nb * ca / cb
    theta = (na / expected) / (1 + 1 / nb + 1 / cb)
    sd = math.sqrt(1 / na + 1 / nb + 1 / ca + 1 / cb)
    return {
        "expected_after": round(expected, 1),
        "theta": round(theta, 3),
        "low": round(theta * math.exp(-Z * sd), 3),
        "high": round(theta * math.exp(Z * sd), 3),
        "sd_log": round(sd, 4),
        "effect_pct": round((theta - 1) * 100),
    }


def verdict(result, before):
    if before < SETTINGS["min_before_events"]:
        return "za mało zdarzeń", f"Tylko {before} zdarzeń przed zmianą — wynik orientacyjny."
    if result["high"] < 1:
        return (
            "pomogło",
            f"Po zmianie {result['effect_pct']}% zdarzeń względem oczekiwanych (cały przedział poniżej zera).",
        )
    if result["low"] > 1:
        return "pogorszyło", f"Po zmianie +{result['effect_pct']}% zdarzeń względem oczekiwanych."
    return "brak pewnego efektu", "Przedział niepewności obejmuje zero — nie da się stwierdzić efektu."


def pool(estimates, prior=None):
    """Inverse-variance pooling in log space. estimates: [(ln_theta, sd)]; prior: (ln_cmf, sd) or None."""
    parts = list(estimates) + ([prior] if prior else [])
    if not parts:
        return None
    weights = [1 / sd**2 for _, sd in parts]
    mean = sum(w * x for w, (x, _) in zip(weights, parts)) / sum(weights)
    sd = math.sqrt(1 / sum(weights))
    return {
        "cmf": round(math.exp(mean), 3),
        "low": round(math.exp(mean - Z * sd), 3),
        "high": round(math.exp(mean + Z * sd), 3),
        "local_weight": round(sum(weights[: len(estimates)]) / sum(weights), 2),
    }


def prior_of(action):
    p = action.get("prior")
    if not p:
        return None
    sd = (
        (math.log(p["high"]) - math.log(p["low"])) / (2 * Z)
        if p.get("low") and p.get("high")
        else SETTINGS["default_prior_sd"]
    )
    if not p.get("verified"):
        sd *= 1.5  # less certain value weighs less
    return math.log(p["cmf"]), sd


# ---------- data ----------


@lru_cache(maxsize=4)
def _register(mtime):
    with open(REGISTER, encoding="utf-8") as f:
        rows = list(csv.DictReader(f, delimiter=";"))
    for r in rows:
        r["lat"], r["lon"] = float(r["lat"]), float(r["lon"])
        r["start"], r["end"] = date.fromisoformat(r["rozpoczecie"]), date.fromisoformat(r["zakonczenie"])
        r["profile"] = profile(r["lat"], r["lon"])
    return rows


def changes():
    if not REGISTER.exists():
        fail(404, "NO_CHANGE_REGISTER")
    return _register(REGISTER.stat().st_mtime)


def _series(db, items):
    """Monthly transport report counts per change site and for the comparison group, by problem code."""
    params = {
        "ids": [c["id"] for c in items],
        "lons": [c["lon"] for c in items],
        "lats": [c["lat"] for c in items],
        "radius": SETTINGS["radius_m"],
        "excl": SETTINGS["comparison_exclusion_m"],
    }
    points = """ch AS (SELECT id, ST_Transform(ST_SetSRID(ST_MakePoint(lon,lat),4326),2180) AS g
                FROM unnest(CAST(:ids AS text[]), CAST(:lons AS float8[]), CAST(:lats AS float8[])) AS v(id,lon,lat))"""
    month_sql = "date_trunc('month', r.reported_at AT TIME ZONE 'Europe/Warsaw')"
    site, comp, total = {}, Counter(), Counter()
    for r in query(
        db,
        f"""WITH {points} SELECT ch.id, {month_sql} AS m, r.problem_code, count(*) AS n
            FROM ch JOIN city.reports r ON ST_DWithin(r.geometry_m, ch.g, :radius)
            WHERE r.transport='transport' AND r.duplicate_of IS NULL GROUP BY 1,2,3""",
        **params,
    ):
        site.setdefault(r["id"], Counter())[(month(r["m"]), r["problem_code"])] += r["n"]
    for r in query(
        db,
        f"""WITH {points} SELECT {month_sql} AS m, r.problem_code, count(*) AS n,
              r.id NOT IN (SELECT r2.id FROM ch JOIN city.reports r2 ON ST_DWithin(r2.geometry_m, ch.g, :excl))
                AS comparison
            FROM city.reports r WHERE r.transport='transport' AND r.duplicate_of IS NULL GROUP BY 1,2,4""",
        **params,
    ):
        total[month(r["m"])] += r["n"]
        if r["comparison"]:
            comp[(month(r["m"]), r["problem_code"])] += r["n"]
    return site, comp, total


def _count(counter, months, codes):
    return sum(n for (m, code), n in counter.items() if m in months and (codes is None or code in codes))


def evaluate_all(db):
    key = tuple(one(db, "SELECT count(*) AS n, max(reported_at) AS m FROM city.reports").values())
    key += (REGISTER.stat().st_mtime if REGISTER.exists() else 0,)
    if key in _CACHE:
        return _CACHE[key]
    items = changes()
    site, comp, total = _series(db, items)
    covered = sorted(m for m, n in total.items() if n >= SETTINGS["min_monthly_reports"])
    # empty database: every change is "not assessable" instead of an error
    data_start = covered[0] if covered else month(date.today())
    data_end = max(total) - 1 if total else data_start - 1  # the last month is still running
    results = []
    for c in items:
        action = ACTIONS[c["typ"]]
        codes = action["measure"]
        start, end = month(c["start"]), month(c["end"])
        size, reason = window(start, end, data_start, data_end)
        row = {
            "id": c["id"],
            "type": c["typ"],
            "title": c["nazwa"],
            "street": c["ulica"],
            "latitude": c["lat"],
            "longitude": c["lon"],
            "started": c["rozpoczecie"],
            "finished": c["zakonczenie"],
            "source": c["zrodlo"],
            "profile": c["profile"],
            "street_type": (c["profile"] or {}).get("type"),
            "measure": "zgłoszenia transportowe Smart City"
            + (f" ({', '.join(PROBLEMS[x][1] for x in codes)})" if codes else " (wszystkie)"),
            "eligible": size is not None,
            "window_months": size,
            "reason": reason,
        }
        if size:
            before_m = set(range(start - size, start))
            after_m = set(range(end + 1, end + 1 + size))
            counts = {
                "before": _count(site.get(c["id"], Counter()), before_m, codes),
                "after": _count(site.get(c["id"], Counter()), after_m, codes),
                "comparison_before": _count(comp, before_m, codes),
                "comparison_after": _count(comp, after_m, codes),
            }
            result = estimate(
                counts["before"], counts["after"], counts["comparison_before"], counts["comparison_after"]
            )
            row["verdict"], row["reason"] = verdict(result, counts["before"])
            row |= (
                counts
                | result
                | {
                    "before_period": f"{label(start - size)} – {label(start - 1)}",
                    "after_period": f"{label(end + 1)} – {label(end + size)}",
                }
            )
        else:
            row["verdict"] = "nie do oceny"
        results.append(row)
    out = {
        "data_from": label(data_start),
        "data_to": label(data_end),
        "items": results,
        "site": site,
        "comp": comp,
    }
    _CACHE.clear()
    _CACHE[key] = out
    return out


def library(evaluated):
    rules = CONFIG["local_only"]
    out = []
    for code, action in ACTIONS.items():
        prior = prior_of(action)
        for street in action["streets"]:
            local = [
                r
                for r in evaluated
                if r["type"] == code
                and r["street_type"] == street
                and r["eligible"]
                and r["before"] >= SETTINGS["min_before_events"]
            ]
            estimates = [(math.log(max(r["theta"], 1e-3)), r["sd_log"]) for r in local]
            events = sum(r["before"] for r in local)
            local_only = len(local) >= rules["min_changes"] and events >= rules["min_before_events"]
            pooled = pool(estimates, None if local_only else prior)
            basis = (
                "brak danych"
                if not pooled
                else "lokalne"
                if local_only or (estimates and not prior)
                else "zagraniczne"
                if not estimates
                else "łączone"
            )
            out.append(
                {
                    "action": code,
                    "title": action["title"],
                    "street_type": street,
                    "street_label": TYPES[street],
                    "basis": basis,
                    "basis_reason": rules["reason"] if local_only else None,
                    "local_changes": len(local),
                    "local_before_events": events,
                    "local": pool(estimates) if estimates else None,
                    "prior": action.get("prior"),
                    "result": pooled,
                    "stars": 0 if not pooled else 3 if local_only else 2 if estimates else 1,
                }
            )
    return out


# ---------- ranking for a place ----------


def _matches(pairs, vehicle, mechanism):
    return any(v in ("*", vehicle) and m == mechanism for v, m in pairs)


def readable_datasets(user):
    """SOR datasets with confirmed places that this user may read."""
    with city_engine.connect() as db:
        ids = [
            r["dataset_id"]
            for r in query(
                db,
                "SELECT DISTINCT f.dataset_id FROM city.case_facts f JOIN city.locations l ON l.id=f.location_id "
                "WHERE l.verified",
            )
        ]
    out = []
    with engine.connect() as main:
        for d in ids:
            try:
                access(main, d, user)
                out.append(d)
            except HTTPException:
                pass
    return out


def rank(db, lat, lon, problem, dataset_ids=(), radius=None):
    """Proposals for a place: cause must match, street type must fit, existing infrastructure rules out.

    dataset_ids must already be access-checked by the caller.
    """
    radius = radius or SETTINGS["radius_m"]
    place = profile(lat, lon)
    point = "ST_Transform(ST_SetSRID(ST_MakePoint(:lon,:lat),4326),2180)"
    tram = bool(
        query(
            db,
            f"SELECT 1 FROM city.map_features WHERE layer='tram' AND ST_DWithin(geometry_m, {point}, 20) LIMIT 1",
            lat=lat,
            lon=lon,
        ).first()
    )
    sor, years = Counter(), 1.0
    ids = [str(d) for d in dataset_ids or () if d]
    if ids:
        span = one(
            db,
            "SELECT min(contact_date) AS a, max(contact_date) AS b FROM city.case_facts "
            "WHERE dataset_id = ANY(CAST(:ds AS uuid[]))",
            ds=ids,
        )
        if span["a"]:
            years = max(1.0, (span["b"] - span["a"]).days / 365.25)
        for r in query(
            db,
            f"""SELECT f.vehicle, f.mechanism FROM city.case_facts f JOIN city.locations l ON l.id=f.location_id
                WHERE f.dataset_id = ANY(CAST(:ds AS uuid[])) AND l.verified
                  AND ST_DWithin(ST_Transform(l.geometry,2180), {point}, :radius)""",
            ds=ids,
            lat=lat,
            lon=lon,
            radius=radius,
        ):
            sor[(r["vehicle"], r["mechanism"])] += 1
    reports = Counter(
        {
            r["problem_code"]: r["n"]
            for r in query(
                db,
                f"""SELECT problem_code, count(*) AS n FROM city.reports WHERE transport='transport'
                      AND duplicate_of IS NULL AND reported_at > now() - interval '12 months'
                      AND ST_DWithin(geometry_m, {point}, :radius) GROUP BY 1""",
                lat=lat,
                lon=lon,
                radius=radius,
            )
        }
    )
    lib = {(x["action"], x["street_type"]): x for x in library(evaluate_all(db)["items"])}
    street = place["type"] if place else None
    proposals, rejected = [], []
    for code, action in ACTIONS.items():
        causes = action["causes"]
        sor_hits = sum(n for (v, m), n in sor.items() if _matches(causes["sor"], v, m))
        report_hits = sum(reports[p] for p in causes["problems"])
        base = {"action": code, "title": action["title"], "cost": action["cost"]}
        why = None
        if (
            not sor_hits
            and report_hits < SETTINGS["min_cause_reports"]
            and problem not in causes["problems"]
        ):
            wanted = [f"{v if v != '*' else 'dowolny pojazd'}: {m}" for v, m in causes["sor"]] + [
                PROBLEMS[p][1] for p in causes["problems"]
            ]
            why = (
                "Brak pasującej przyczyny w tym miejscu. Działanie odpowiada na: " + "; ".join(wanted) + "."
            )
        elif street is None:
            why = "Nie rozpoznano ulicy w promieniu 40 m — nie da się ocenić wykonalności."
        elif street not in action["streets"]:
            why = f"Nie pasuje do typu ulicy: {TYPES[street]} ({place['street']})."
        elif (place.get("lanes") or 0) < action.get("min_lanes", 0):
            why = f"Wymaga co najmniej {action['min_lanes']} pasów, a OSM podaje {place.get('lanes') or 'brak danych'}."
        elif tram and action.get("block_tram"):
            why = action["block_tram"]
        elif (
            action.get("skip_if") and (place.get("maxspeed") or 99) <= action["skip_if"]["maxspeed_at_most"]
        ):
            why = action["skip_if"]["reason"]
        elif action.get("skip_if_lit") and place.get("lit") == "yes":
            why = action["skip_if_lit"]
        elif action.get("check"):
            rule = action["check"]
            found = query(
                db,
                f"SELECT round(ST_Distance(geometry_m, {point})) AS d FROM city.map_features WHERE layer=:layer "
                f"AND ST_DWithin(geometry_m, {point}, :r) ORDER BY 1 LIMIT 1",
                lat=lat,
                lon=lon,
                layer=rule["layer"],
                r=rule["radius_m"],
            ).first()
            if found:
                why = f"{rule['reason']} Najbliższy obiekt {found['d']:g} m (OSM)."
        if why:
            rejected.append(base | {"reason": why})
            continue
        effect = lib[(code, street)]
        events = round(sor_hits / years + report_hits, 1)
        result = effect["result"]
        proposals.append(
            base
            | {
                "cause": f"pasujące przypadki SOR: {sor_hits} (dane z {years:.1f} r.), "
                f"pasujące zgłoszenia z ostatnich 12 mies.: {report_hits}",
                "events_per_year": events,
                "cmf": result["cmf"] if result else None,
                "effect_pct": round((result["cmf"] - 1) * 100) if result else None,
                "expected_reduction": round(events * (1 - result["cmf"]), 1) if result else None,
                "reduction_range": [
                    round(events * (1 - result["high"]), 1),
                    round(events * (1 - result["low"]), 1),
                ]
                if result
                else None,
                "basis": effect["basis"],
                "stars": effect["stars"],
                "local_changes": effect["local_changes"],
                "evidence": (effect["prior"] or {}).get("source"),
            }
        )
    cost = {"mały": 0, "średni": 1, "duży": 2}
    proposals.sort(
        key=lambda p: (
            -(p["expected_reduction"] if p["expected_reduction"] is not None else -math.inf),
            cost[p["cost"]],
        )
    )
    return {
        "place": place,
        "tram": tram,
        "causes": {
            "sor": [{"vehicle": v, "mechanism": m, "count": n} for (v, m), n in sor.most_common()],
            "reports_12m": [
                {"problem": p, "label": PROBLEMS[p][1], "count": n} for p, n in reports.most_common()
            ],
        },
        "ranking": proposals,
        "rejected": rejected,
        "note": "Szacunek: zdarzenia rocznie × (1 − współczynnik skuteczności). Współczynnik z biblioteki efektów: "
        "lokalne oceny zmian w Poznaniu łączone z badaniami zagranicznymi. Rejestr zmian jest syntetyczny (demo).",
    }


def as_checks(result, unit="ZDM / Miejski Inżynier Ruchu (do potwierdzenia)"):
    """The ranking in the shape of map-check items (passport horizons, letter and map panel).

    Actions rejected only because no cause matches are marked cause_missing: they are noise, not a decision.
    """
    items = []
    for p in result["ranking"]:
        estimate_text = (
            f" Szacunek: −{p['expected_reduction']:g} zdarzeń/rok "
            f"(zakres {p['reduction_range'][0]:g}…{p['reduction_range'][1]:g}), podstawa: {p['basis']}."
            if p["expected_reduction"] is not None
            else " Brak wiarygodnego współczynnika skuteczności — wymaga oceny eksperta."
        )
        street = result["place"]["type_label"] if result["place"] else "nieustalony typ ulicy"
        items.append(
            {
                "code": p["action"],
                "title": p["title"],
                "candidate_unit": unit,
                "status": "justified",
                "reason": f"Przyczyna: {p['cause']}; pasuje do typu ulicy ({street}).{estimate_text}",
                "check": None,
                "found": None,
                "cause_missing": False,
            }
        )
    for r in result["rejected"]:
        items.append(
            {
                "code": r["action"],
                "title": r["title"],
                "candidate_unit": unit,
                "status": "rejected",
                "reason": r["reason"],
                "check": None,
                "found": None,
                "cause_missing": r["reason"].startswith("Brak pasującej przyczyny"),
            }
        )
    return items


# ---------- endpoints ----------


@router.get("/effects/changes")
def list_changes(verdict_filter: str | None = Query(None, alias="verdict"), user=Depends(READERS)):
    with city_engine.connect() as db:
        data = evaluate_all(db)
    items = [r for r in data["items"] if verdict_filter in (None, r["verdict"])]
    return {
        "data_from": data["data_from"],
        "data_to": data["data_to"],
        "summary": Counter(r["verdict"] for r in data["items"]),
        "method": "Przed/po z grupą porównawczą (Hauer): równe okna 12–24 mies. przed rozpoczęciem i po zakończeniu "
        f"budowy, zgłoszenia w promieniu {SETTINGS['radius_m']} m; porównanie z resztą miasta "
        f"(dalej niż {SETTINGS['comparison_exclusion_m']} m od zmian), co usuwa wzrost popularności aplikacji.",
        "items": items,
    }


@router.get("/effects/changes/{change_id}")
def change_detail(change_id: str, user=Depends(READERS)):
    with city_engine.connect() as db:
        data = evaluate_all(db)
    row = next((r for r in data["items"] if r["id"] == change_id), None)
    if not row:
        fail(404, "NOT_FOUND")
    series = []
    if row["eligible"]:
        codes = ACTIONS[row["type"]]["measure"]
        start, end, size = (
            month(date.fromisoformat(row["started"])),
            month(date.fromisoformat(row["finished"])),
            row["window_months"],
        )
        for m in range(start - size, end + 1 + size):
            series.append(
                {
                    "month": label(m),
                    "phase": "przed" if m < start else "budowa" if m <= end else "po",
                    "site": _count(data["site"].get(change_id, Counter()), {m}, codes),
                    "comparison": _count(data["comp"], {m}, codes),
                }
            )
    return row | {"series": series}


@router.get("/effects/library")
def effects_library(user=Depends(READERS)):
    with city_engine.connect() as db:
        data = evaluate_all(db)
    return {"version": CONFIG["version"], "note": CONFIG["note"], "items": library(data["items"])}


@router.get("/effects/profile")
def street_profile(
    lat: float = Query(..., ge=52.2, le=52.6),
    lon: float = Query(..., ge=16.6, le=17.2),
    user=Depends(READERS),
):
    return {"profile": profile(lat, lon)}


@router.get("/effects/rank")
def rank_place(
    lat: float = Query(..., ge=52.2, le=52.6),
    lon: float = Query(..., ge=16.6, le=17.2),
    problem: str = "SOR",
    dataset_id: UUID | None = None,
    user=Depends(READERS),
):
    if dataset_id:
        with engine.connect() as main:
            access(main, dataset_id, user)
    ids = [dataset_id] if dataset_id else readable_datasets(user)
    with city_engine.connect() as db:
        return rank(db, lat, lon, problem, ids)
