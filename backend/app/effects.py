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
        codes = action.get("measure")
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

HORIZONS = {
    "immediate": "doraźne",
    "organizational": "organizacyjne",
    "infrastructure": "infrastrukturalne",
}
EVIDENCE = {
    "A": "wiele badań lub metaanaliza",
    "B": "pojedyncze badania lub wartość FHWA",
    "C": "dane opisowe, bez grupy kontrolnej",
    "E": "ocena ekspercka — brak zmierzonego efektu",
}
COST_WEIGHT = {"mały": 1, "średni": 3, "duży": 10}
VULNERABLE = {"bicycle", "e_bicycle", "e_scooter", "scooter"}
PEDESTRIAN_PROBLEMS = {"ZASTAWIONY_CHODNIK", "WIDOCZNOSC", "DZIURA", "OSWIETLENIE", "PRZYSTANEK"}
URGENCY = CONFIG["urgency"]


def _matches(patterns, fact):
    """SOR pattern [vehicle, mechanism, circumstance?]; '*' matches anything."""
    return any(
        p[0] in ("*", fact["vehicle"])
        and p[1] in ("*", fact["mechanism"])
        and (len(p) < 3 or p[2] in fact["circumstances"])
        for p in patterns
    )


def is_candidate(action, problem, sor_hits):
    """A solution belongs to the case's problem. Nearby SOR cases open solutions only for a SOR case.

    For a resident report (e.g. cars on the pavement) nearby injuries raise urgency but never bring solutions for
    another problem (e.g. speed humps).
    """
    if problem == "SOR":
        return sor_hits > 0
    return problem in action.get("problems", [])


def urgency(facts, reports_12m, reports_prev, street, maxspeed, problem):
    """Case urgency 0–100 from five parts (weights in config/effects.json). Pure: tested without a database."""
    w, pts = URGENCY["weights"], URGENCY["severity_points"]
    severity = reports_12m * pts["report"]
    for f in facts:
        severity += (
            pts["surgery"]
            if f.get("surgery") == "yes"
            else pts["hospitalization"]
            if f.get("hospitalization") == "yes"
            else pts["injury"]
        )
    vru = sum(1 for f in facts if f["vehicle"] in VULNERABLE or f["mechanism"] == "pedestrian_collision")
    children = sum(1 for f in facts if f.get("age_band") == "0-17")
    seniors = sum(1 for f in facts if f.get("age_band") == "65+")
    vulnerable = 1.5 * vru + 2 * children + 1.5 * seniors + (3 if problem in PEDESTRIAN_PROBLEMS else 0)
    events = reports_12m + len(facts)
    growth = (reports_12m - reports_prev) / max(reports_prev, 5)
    traffic = {"arteria": 1.0, "zbiorcza": 0.6, "osiedlowa": 0.3}.get(street, 0.5)
    if maxspeed and maxspeed >= 60:
        traffic = 1.0
    shares = {
        "severity": min(1.0, math.log1p(severity) / math.log1p(60)),
        "vulnerable": min(1.0, vulnerable / 15),
        "frequency": min(1.0, math.log1p(events) / math.log1p(150)),
        "trend": max(0.0, min(1.0, growth)),
        "traffic": traffic,
    }
    details = {
        "severity": f"{len(facts)} przypadków SOR w pobliżu "
        f"({sum(1 for f in facts if f.get('hospitalization') == 'yes')} z hospitalizacją), "
        f"{reports_12m} zgłoszeń w 12 mies.",
        "vulnerable": f"piesi, rowery, hulajnogi: {vru}; dzieci: {children}; seniorzy 65+: {seniors}"
        + ("; problem dotyczy pieszych" if problem in PEDESTRIAN_PROBLEMS else ""),
        "frequency": f"{events} zdarzeń i zgłoszeń",
        "trend": f"{reports_12m} zgłoszeń w ostatnich 12 mies. wobec {reports_prev} rok wcześniej",
        "traffic": f"typ ulicy: {TYPES.get(street, 'nieustalony')}"
        + (f", limit {maxspeed:g} km/h" if maxspeed else ""),
    }
    names = {
        "severity": "Ciężkość",
        "vulnerable": "Narażeni",
        "frequency": "Częstość",
        "trend": "Trend",
        "traffic": "Prędkość i ruch",
    }
    parts = [
        {
            "key": k,
            "name": names[k],
            "points": round(w[k] * shares[k], 1),
            "max": w[k],
            "detail": details[k],
        }
        for k in w
    ]
    score = round(sum(p["points"] for p in parts))
    level = next(name for limit, name in URGENCY["levels"] if score >= limit)
    return {"score": score, "level": level, "parts": parts, "note": URGENCY["note"]}


def order(proposals):
    """Fast and cheap first, then the largest expected reduction per unit of cost; the first one is most urgent."""
    rank_h = {h: i for i, h in enumerate(HORIZONS)}
    proposals.sort(
        key=lambda p: (
            rank_h[p["horizon"]],
            -(p["expected_reduction"] / COST_WEIGHT[p["cost"]])
            if p["expected_reduction"] is not None
            else 1,
            COST_WEIGHT[p["cost"]],
        )
    )
    for i, p in enumerate(proposals):
        p["most_urgent"] = i == 0
    return proposals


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


def _near(db, point, lat, lon, layer, radius):
    return query(
        db,
        f"SELECT round(ST_Distance(geometry_m, {point})) AS d FROM city.map_features WHERE layer=:layer "
        f"AND ST_DWithin(geometry_m, {point}, :r) ORDER BY 1 LIMIT 1",
        lat=lat,
        lon=lon,
        layer=layer,
        r=radius,
    ).first()


def rank(db, lat, lon, problem, dataset_ids=(), radius=None, street_name=None):
    """Solutions for a case: chosen by the case's problem, filtered by the place's conditions, urgency at the end.

    dataset_ids must already be access-checked by the caller.
    """
    radius = radius or SETTINGS["radius_m"]
    place = profile(lat, lon, name=street_name)
    point = "ST_Transform(ST_SetSRID(ST_MakePoint(:lon,:lat),4326),2180)"
    tram = bool(_near(db, point, lat, lon, "tram", 20))
    facts, years = [], 1.0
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
        facts = [
            dict(r) | {"circumstances": tuple(r["circumstances"] or ())}
            for r in query(
                db,
                f"""SELECT f.vehicle, f.mechanism, f.circumstances, f.age_band, f.hospitalization, f.surgery
                    FROM city.case_facts f JOIN city.locations l ON l.id=f.location_id
                    WHERE f.dataset_id = ANY(CAST(:ds AS uuid[])) AND l.verified
                      AND ST_DWithin(ST_Transform(l.geometry,2180), {point}, :radius)""",
                ds=ids,
                lat=lat,
                lon=lon,
                radius=radius,
            )
        ]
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
    prev = one(
        db,
        f"""SELECT count(*) AS n FROM city.reports WHERE transport='transport' AND duplicate_of IS NULL
              AND reported_at <= now() - interval '12 months' AND reported_at > now() - interval '24 months'
              AND ST_DWithin(geometry_m, {point}, :radius)""",
        lat=lat,
        lon=lon,
        radius=radius,
    )["n"]
    lib = {(x["action"], x["street_type"]): x for x in library(evaluate_all(db)["items"])}
    street = place["type"] if place else None
    proposals, rejected = [], []
    for code, action in ACTIONS.items():
        sor_hits = sum(1 for f in facts if _matches(action["sor"], f))
        if not is_candidate(action, problem, sor_hits):
            continue
        report_hits = sum(reports[p] for p in action.get("problems", []))
        base = {
            "action": code,
            "title": action["title"],
            "cost": action["cost"],
            "unit": action.get("unit"),
            "horizon": action["horizon"],
            "horizon_label": HORIZONS[action["horizon"]],
            "evidence_grade": action["evidence"],
            "evidence_label": EVIDENCE[action["evidence"]],
        }
        any_street = set(action["streets"]) >= set(TYPES)
        passed, why = [], None
        if street is None and not any_street:
            why = "Nie rozpoznano ulicy w promieniu 40 m — nie da się ocenić wykonalności."
        elif street is not None and street not in action["streets"]:
            why = f"Nie pasuje do typu ulicy: {TYPES[street]} ({place['street']})."
        elif (place and place.get("lanes") or 0) < action.get("min_lanes", 0):
            why = f"Wymaga co najmniej {action['min_lanes']} pasów, a OSM podaje {place.get('lanes') or 'brak danych'}."
        elif tram and action.get("block_tram"):
            why = action["block_tram"]
        elif (
            action.get("skip_if")
            and place
            and (place.get("maxspeed") or 99) <= action["skip_if"]["maxspeed_at_most"]
        ):
            why = action["skip_if"]["reason"]
        elif action.get("skip_if_lit") and place and place.get("lit") == "yes":
            why = action["skip_if_lit"]
        elif action.get("min_reports") and not sor_hits and report_hits < action["min_reports"]:
            why = (
                f"Działanie dla powtarzającego się problemu: potrzeba co najmniej {action['min_reports']} "
                f"zgłoszeń w 12 mies., jest {report_hits}."
            )
        if not why and street and not any_street:
            passed.append(f"typ ulicy: {TYPES[street]} ({place['street']})")
        if not why and action.get("block_tram"):
            passed.append("brak torowiska w 20 m")
        if not why and action.get("check"):
            rule = action["check"]
            found = _near(db, point, lat, lon, rule["layer"], rule["radius_m"])
            if found:
                why = f"{rule['reason']} Najbliższy obiekt {found['d']:g} m (OSM)."
            else:
                passed.append(f"brak obiektu z warstwy „{rule['layer']}” w {rule['radius_m']} m (OSM)")
        if not why and action.get("require"):
            rule = action["require"]
            found = _near(db, point, lat, lon, rule["layer"], rule["radius_m"])
            if not found:
                why = rule["reason"]
            else:
                passed.append(f"{ONE_OBJECT.get(rule['layer'], rule['layer'])} {found['d']:g} m stąd (OSM)")
        if why:
            rejected.append(base | {"reason": why})
            continue
        effect = lib[(code, street if street in action["streets"] else action["streets"][0])]
        events = round(sor_hits / years + report_hits, 1)
        result = effect["result"]
        cause = []
        if problem != "SOR":
            cause.append(f"problem sprawy: {PROBLEMS.get(problem, ('', problem))[1]}")
        if sor_hits:
            cause.append(f"pasujące przypadki SOR: {sor_hits} (dane z {years:.1f} r.)")
        if report_hits:
            cause.append(f"pasujące zgłoszenia z 12 mies.: {report_hits}")
        proposals.append(
            base
            | {
                "cause": "; ".join(cause),
                "conditions": passed,
                "field_check": action.get("field_check"),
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
    order(proposals)
    opened = [ACTIONS[p["action"]]["sor"] for p in proposals] + [
        ACTIONS[r["action"]]["sor"] for r in rejected
    ]
    other_sor = [f for f in facts if problem != "SOR" and not any(_matches(s, f) for s in opened)]
    return {
        "place": place,
        "tram": tram,
        "problem": problem,
        "urgency": urgency(
            facts,
            sum(reports.values()),
            prev,
            street,
            place.get("maxspeed") if place else None,
            problem,
        ),
        "causes": {
            "sor": [
                {"vehicle": v, "mechanism": m, "count": n}
                for (v, m), n in Counter((f["vehicle"], f["mechanism"]) for f in facts).most_common()
            ],
            "reports_12m": [
                {"problem": p, "label": PROBLEMS[p][1], "count": n} for p, n in reports.most_common()
            ],
        },
        "nearby_note": f"W pobliżu odnotowano też {len(other_sor)} przypadków SOR. Podnoszą pilność sprawy, ale "
        "nie dodają rozwiązań z innego problemu — zalecana osobna analiza."
        if other_sor
        else None,
        "ranking": proposals,
        "rejected": rejected,
        "note": "Rozwiązania dobrane do problemu sprawy, sprawdzone z warunkami miejsca (OSM), uszeregowane od "
        "szybkich i tanich do inwestycji. Szacunek: zdarzenia rocznie × (1 − współczynnik skuteczności). "
        "Rejestr zmian jest syntetyczny (demo).",
    }


ONE_OBJECT = {
    "crossing": "przejście dla pieszych",
    "signal": "sygnalizacja",
    "tram": "torowisko",
    "cycleway": "droga rowerowa",
    "calming": "element uspokojenia ruchu",
}


def as_checks(result, unit="ZDM / Miejski Inżynier Ruchu (do potwierdzenia)"):
    """The ranking in the shape of map-check items (passport horizons, letter and map panel).

    Status 'justified' is shown as „spełnia warunki”: the solution fits the case's problem and the place.
    """
    items = []
    for p in result["ranking"]:
        if p["expected_reduction"] is not None:
            estimate_text = (
                f" Szacunek: −{p['expected_reduction']:g} zdarzeń/rok "
                f"(zakres {p['reduction_range'][0]:g}…{p['reduction_range'][1]:g}), podstawa: {p['basis']}"
                + (f" ({p['evidence']})" if p["evidence"] else "")
                + "."
            )
        else:
            estimate_text = f" Dowód: {p['evidence_label']}."
        conditions = ", ".join(p["conditions"])
        items.append(
            {
                "code": p["action"],
                "title": p["title"],
                "candidate_unit": p["unit"] or unit,
                "status": "justified",
                "horizon": p["horizon"],
                "evidence_grade": p["evidence_grade"],
                "most_urgent": p["most_urgent"],
                "reason": f"Spełnia warunki — {p['cause']}"
                + (f"; {conditions}" if conditions else "")
                + "."
                + estimate_text
                + (f" {p['field_check']}" if p["field_check"] else ""),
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
                "candidate_unit": r["unit"] or unit,
                "status": "rejected",
                "horizon": r["horizon"],
                "evidence_grade": r["evidence_grade"],
                "most_urgent": False,
                "reason": "Nie spełnia warunków: " + r["reason"],
                "check": None,
                "found": None,
                "cause_missing": False,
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
        codes = ACTIONS[row["type"]].get("measure")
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
    street: str | None = Query(None, max_length=200),
    user=Depends(READERS),
):
    return {"profile": profile(lat, lon, name=street)}


@router.get("/effects/rank")
def rank_place(
    lat: float = Query(..., ge=52.2, le=52.6),
    lon: float = Query(..., ge=16.6, le=17.2),
    problem: str = "SOR",
    dataset_id: UUID | None = None,
    street: str | None = Query(None, max_length=200),
    user=Depends(READERS),
):
    if dataset_id:
        with engine.connect() as main:
            access(main, dataset_id, user)
    ids = [dataset_id] if dataset_id else readable_datasets(user)
    with city_engine.connect() as db:
        return rank(db, lat, lon, problem, ids, street_name=street)
