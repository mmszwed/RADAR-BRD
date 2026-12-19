"""Rules first, then PCSS only for the fields the rules could not settle.

Every value proposed by the rules carries a verbatim quote and passes the same validator as model output.
Routes: rules (no gaps), partial (rules + PCSS for missing fields), pcss (full extraction: rules found almost
nothing, conflict, invalid evidence or audit sample), manual (gaps without PCSS), fixture (demo).
"""

import os
import re
import sys
from pathlib import Path

from jsonschema import Draft202012Validator

from app.core import ROOT, digest, js
from app.medical import FIXTURES, PROMPT, SCHEMA, complete, empty, merge, run_extraction, validate

# In a local backend checkout the shared prototype lives one directory above app/.
if ROOT not in [Path(entry).resolve() for entry in sys.path]:
    sys.path.append(str(ROOT))
from prototypes.reguly import medyczne  # noqa: E402
from prototypes.reguly import silnik as S  # noqa: E402
from prototypes.reguly.silnik import analizuj_notatke, norm  # noqa: E402,F401

VERSION = "poznan-2"
PARTIAL_PROMPT_VERSION = "medical-partial-1"
FULL_PCSS_GAPS = int(os.getenv("RULES_FULL_PCSS_GAPS", "5"))
AUDIT_RATE = float(os.getenv("RULES_AUDIT_RATE", "0"))
CHECK_FIELDS = ("vehicle", "mechanism")  # always re-asked in a partial call to measure rule–model agreement
LLM_FIELDS = (
    "vehicle",
    "participant_role",
    "mechanism",
    "age_band",
    "reported_circumstances",
    "injury_findings",
    "outcome",
    "location",
    "event_date",
)
SCALAR = ("vehicle", "participant_role", "mechanism", "age_band", "event_date", "location")
CIRCUMSTANCES = {
    "TOROWISKO": "tram_tracks",
    "NAWIERZCHNIA": "surface_defect",
    "SLISKO": "slip",
    "PRZESZKODA": "obstacle",
    "KRAWEZNIK": "obstacle",
    "WYMUSZENIE": "vehicle_interaction",
    "SKRECAJACY_POJAZD": "vehicle_interaction",
    "OTWARTE_DRZWI": "vehicle_interaction",
    "HAMOWANIE_KM": "vehicle_interaction",
    "PREDKOSC": "loss_of_control",
}
MOTOR = {"samochod", "tramwaj", "autobus", "motocykl"}
ELECTRIC = re.compile(
    r"(?:hulajn|rower)\w*\.?\s+(?:elek\w*|elk\w*|el\.|na prad|z napedem)|(?<![a-z])e-?(?:hulajn|rower|bike|scooter)\w*"
    r"|elektr\w*\s+(?:hulajn|rower)\w*"
)
PEDESTRIAN = re.compile(
    r"(?<![a-z])(?:piesz[ayie]\w*|szed\w*|szla\w*|szlam|idac\w*|przechodzi\w*|spacer\w*|pedestrian)"
    r"|potracon\w* przez (?:e-?)?(?:rower|hulajn|rowerzyst)"
)
RIDING = re.compile(
    r"(?<![a-z])(?:jecha\w*|jadac\w*|kierowa\w*|prowadzi\w* (?:rower|hulajn|motocykl|samoch))"
)
HIT_BY = re.compile(r"potracon\w* przez ((?:e-?)?(?:rower|hulajn)\w*(?:\s+(?:elek\w*|el\.))?)")
IN_VEHICLE = re.compile(
    r"(?<![a-z])(?:pasazer\w*|w (?:tramwaju|autobusie)|z (?:tramwaju|autobusu)|wsiada\w*|wysiada\w*|stal\w* (?:w|przy)|"
    r"kierowca\w* (?:\w+ )?(?:zahamow|hamow|gwaltown))"
)
BRAKING = re.compile(r"hamow\w*|zahamow\w*|ruszy\w*|szarpn\w*")
ENGLISH = {
    "bicycle": re.compile(r"(?<![a-z])(?:bicycle|bike|cyclist)"),
    "scooter": re.compile(r"(?<![a-z])(?:scooter)"),
}
PASSENGER = re.compile(r"(?<![a-z])(?:pasazer\w*|wiezion\w*|na bagazniku|na ramie)")
HOME = re.compile(
    r"(?:zamieszk\w*|mieszka\w*|adres\w*|zam\.|zameldowan\w*|szpital\w*|sor\b|przychodni\w*)"
    r"(?:[^.;\n]|\.(?=\S)|\.\s(?=przy|ul\.|al\.|os\.)){0,40}$"
)
PLACE_CUE = re.compile(
    r"(?<![a-z])(?:ul\.|ulic\w*|al\.|alej\w*|skrzyzowan\w*|rond\w*|most\w*|osiedl\w*|os\.|plac\w*|przystan\w*\s+[a-z])"
)
DATE = re.compile(r"(?<!\d)(?:(\d{1,2})[./](\d{1,2})[./](20\d{2})|(20\d{2})-(\d{2})-(\d{2}))(?!\d)")
EVENT_CUE = re.compile(r"(?:wypad\w*|zdarzen\w*|upad\w*|potrac\w*|zderz\w*|dnia|w dniu)[^.;\n]{0,25}$")


def _span(text, n, rx):
    m = rx.search(n)
    return (text[m.start() : m.end()], m.start()) if m else (None, None)


def _ev(note, quote):
    return {"source_ref": note["source_ref"], "quote": quote}


def transport(note, result, gaps):
    """Vehicle, role, mechanism, circumstances and a location candidate from the transport dictionary."""
    text = note["text"]
    n = norm(text)
    raw = analizuj_notatke(text)
    quotes = raw["dowody"]
    mode, other = raw["tryb"], raw["druga_strona"]
    q_mode = quotes.get("tryb")
    if not mode:
        for value, rx in ENGLISH.items():
            hit = rx.search(n)
            if hit:
                mode, q_mode = (
                    {"bicycle": "rower", "scooter": "hulajnoga"}[value],
                    text[hit.start() : hit.end()],
                )
                break
    walk = PEDESTRIAN.search(n)
    if walk and not RIDING.search(n):
        mode, q_mode = "pieszy", text[walk.start() : walk.end()]

    def set_(field, value, quote):
        if quote:
            result[field] = {"value": value, "evidence": _ev(note, quote)}

    electric, _ = _span(text, n, ELECTRIC)
    if mode in ("rower", "hulajnoga"):
        base = "bicycle" if mode == "rower" else "scooter"
        set_("vehicle", "e_" + base if electric else base, electric or q_mode)
        passenger, _ = _span(text, n, PASSENGER)
        set_("participant_role", "passenger" if passenger else "rider", passenger or q_mode)
    elif mode == "pieszy":
        set_("participant_role", "pedestrian", q_mode)
        hit_by = HIT_BY.search(n)
        if hit_by:
            what = n[hit_by.start(1) : hit_by.end(1)]
            value = "bicycle" if what.lstrip("e-").startswith("rower") else "scooter"
            if ELECTRIC.search(what) or what.startswith("e"):
                value = "e_" + value
            set_("vehicle", value, text[hit_by.start(1) : hit_by.end(1)])
        elif raw["mechanizm"] in ("potracenie", "zderzenie") and (
            other in ("rower", "hulajnoga") or other in MOTOR
        ):
            hit = next(iter(S.trafienia(S.DRUGA[other], n)), None)
            if hit:
                value = {"rower": "bicycle", "hulajnoga": "scooter"}.get(other, "other")
                if value != "other" and electric:
                    value, quote = "e_" + value, electric
                else:
                    quote = text[hit.start() : hit.end()]
                set_("vehicle", value, quote)
    elif mode in ("tramwaj", "autobus"):
        inside, _ = _span(text, n, IN_VEHICLE)
        if inside:  # pasażer; samo „torowisko” albo „tramwajowa” nie oznacza jazdy tramwajem
            set_("vehicle", "other", q_mode)
            set_("participant_role", "passenger", inside)
    elif mode in ("motocykl", "samochod"):
        set_("vehicle", "other", q_mode)
        passenger, _ = _span(text, n, PASSENGER)
        set_("participant_role", "passenger" if passenger else "rider", passenger or q_mode)
    elif mode == "inne":
        set_("vehicle", "other", q_mode)

    mech, q_mech = raw["mechanizm"], quotes.get("mechanizm")
    value = None
    if mech in ("upadek", "upadek_w_pojezdzie", "potkniecie"):
        value = "fall"
    elif (
        mode in ("tramwaj", "autobus")
        and IN_VEHICLE.search(n)
        and BRAKING.search(n)
        and not re.search(r"potrac|zderz", n)
    ):
        value, q_mech = "fall", _span(text, n, BRAKING)[0]
    elif mech in ("potracenie", "zderzenie"):
        pedestrian_side = mode == "pieszy" or other == "pieszy"
        if pedestrian_side and (other in ("rower", "hulajnoga") or mode in ("rower", "hulajnoga")):
            value = "pedestrian_collision"
        elif other in MOTOR or mode in MOTOR and mech == "zderzenie":
            value = "collision_motor_vehicle"
        elif other in ("rower", "hulajnoga", "przeszkoda"):
            value = "collision_other"
    if (
        "OTWARTE_DRZWI" in raw["przyczyny"]
        and quotes.get("OTWARTE_DRZWI")
        and mode in ("rower", "hulajnoga")
    ):
        value, q_mech = "collision_motor_vehicle", quotes["OTWARTE_DRZWI"]
    if value and q_mech:
        set_("mechanism", value, q_mech)

    for code in raw["przyczyny"]:
        if code in CIRCUMSTANCES and quotes.get(code):
            item = {"value": CIRCUMSTANCES[code], "evidence": _ev(note, quotes[code])}
            if item["value"] not in {c["value"] for c in result["reported_circumstances"]}:
                result["reported_circumstances"].append(item)
        else:
            gaps.add("reported_circumstances")

    name, span = S.miejsce(text, n)
    start = span[0] if span else 0
    cue = re.search(
        r"(?:ul\.|ulic\w*|al\.|alej\w*|skrzyzowani\w*(?: ul\.)?|rond\w*|os\.|osiedl\w*|plac\w*|most\w*)\s*$",
        n[:start],
    )
    if span and cue and start - cue.start() <= 25:
        start = cue.start()
    if span and not HOME.search(n[:start]):
        end = span[1]
        after = n[end : end + 30]
        after = n[end : end + 45]
        second = re.match(
            r"\s*(?:i|z|x|/|-)\s*(?:ul\.\s*|al\.\s*)?([a-z]{3,})((?:\s+[a-z]{3,}){0,2})", after
        )
        if second and text[end + second.start(1)].isupper():
            words = second.group(2).split()
            keep = second.end(1)
            for w in words:  # kolejne słowa nazwy tylko wielką literą („Świętego Marcina”)
                pos = n.index(w, end + keep) - end
                if not text[end + pos].isupper():
                    break
                keep = pos + len(w)
            second = re.match(r"[\s\S]{%d}" % keep, after)
            end += second.end()
            precision = "intersection"
        elif re.match(r"\s*\d+[a-z]?\b", after):
            end += re.match(r"\s*\d+[a-z]?", after).end()
            precision = "exact"
        elif re.search(r"(?:skrzyzowan|rond)\w*\s*$", n[: span[0]][-30:]):
            precision = "intersection"
        elif re.search(r"(?:os\.|osiedl\w*)\s*$", n[: span[0]][-15:]):
            precision = "district"
        else:
            precision = "street"
        quote = text[start:end].strip()
        result["location"] = {"label": quote[:200], "precision": precision, "evidence": _ev(note, quote)}
    elif not span and PLACE_CUE.search(n) and not HOME.search(n[: PLACE_CUE.search(n).start()]):
        gaps.add("location")

    for m in DATE.finditer(text):
        if EVENT_CUE.search(n[: m.start()]):
            g = m.groups()
            d, mo, y = (int(x) for x in (g[:3] if g[0] else (g[5], g[4], g[3])))
            if 1 <= d <= 31 and 1 <= mo <= 12:
                result["event_date"] = {
                    "value": f"{y:04d}-{mo:02d}-{d:02d}",
                    "evidence": _ev(note, m.group(0)),
                }
                break
        else:
            gaps.add("event_date")


def medical(note, result, gaps):
    found = medyczne.analizuj(note["text"], note.get("source_type") or "clinical_note")
    source_type = note.get("source_type") or "clinical_note"
    if source_type not in ("radiology_report", "hospital_diagnosis", "clinical_note"):
        source_type = "other"
    for f in found["findings"]:
        result["injury_findings"].append(
            {
                "injury_type": f["injury_type"],
                "body_region": f["body_region"],
                "assertion": f["assertion"],
                "laterality": f["laterality"],
                "source_type": source_type,
                "modality": f["modality"],
                "evidence": _ev(note, f["quote"]),
            }
        )
    if found["wiek"]:
        result["age_band"] = {"value": found["wiek"][0], "evidence": _ev(note, found["wiek"][1])}
    for key, field in (("hospitalizacja", "hospitalization"), ("operacja", "surgery")):
        if found[key]:
            result["outcome"][field] = {"value": found[key][0], "evidence": _ev(note, found[key][1])}
    gaps.update(found["luki"])


def assess(ref, notes):
    """Rule proposal for the whole case and the reasons (missing_<field>, conflict, …)."""
    parts, gaps, flags = [], set(), set()
    for note in notes:
        result = empty(ref)
        if (note.get("source_type") or "clinical_note") == "clinical_note":
            transport(note, result, gaps)
        medical(note, result, gaps)
        parts.append(result)
    proposal = merge(parts)
    for field in ("vehicle", "participant_role", "mechanism"):
        if proposal[field]["value"] == "unknown":
            gaps.add(field)
    if proposal["location"]["label"]:
        flags.add("location_to_verify")
        gaps.discard("location")
    if proposal["needs_review"]:
        flags.add("conflict")
    errors = set(validate(proposal, ref, notes))
    if errors - {"CONFLICT", "ASSERTION_CONTEXT"}:
        flags.add("invalid_evidence")
        proposal = empty(ref)
    elif errors:
        # A finding changed between notes (suspected → excluded on X-ray) or sits next to a negation:
        # keep the proposal, the reviewer sees the flag; the model would face the same check.
        flags.add("assertion_check")
    return proposal, sorted(flags | {"missing_" + g for g in gaps})


def gap_fields(reasons):
    return [r[len("missing_") :] for r in reasons if r.startswith("missing_")]


def partial_schema(fields):
    return {
        "type": "object",
        "additionalProperties": False,
        "properties": {k: SCHEMA["properties"][k] for k in fields},
        "required": list(fields),
    }


PARTIAL_PROMPT = (
    PROMPT.split("Zwróć dokładnie")[0]
    + "Reguły ustaliły już część faktów. Uzupełnij WYŁĄCZNIE pola z poniższego schematu. "
    "Pola vehicle i mechanism ustal niezależnie, służą do kontroli. Brak informacji to unknown lub null. "
    "Zwróć dokładnie jeden obiekt JSON, zgodny ze schematem: "
)


def _compare(rules, llm, fields):
    out = {}
    for key in fields:
        a, b = rules[key]["value"], llm.get(key, {}).get("value", "unknown")
        if a not in ("unknown", None) and b not in ("unknown", None):
            out[key] = a == b
    return out


def _combine(proposal, llm, fields):
    result = proposal | {"review_reasons": list(proposal["review_reasons"])}
    for key in fields:
        if key not in llm:
            continue
        if key in SCALAR:
            if proposal[key].get("value", proposal[key].get("label")) in ("unknown", None):
                result[key] = llm[key]
        elif key == "outcome":
            result["outcome"] = {
                k: proposal["outcome"][k]
                if proposal["outcome"][k]["value"] != "unknown"
                else llm["outcome"][k]
                for k in ("hospitalization", "surgery")
            }
        else:
            seen = {js({k: v for k, v in x.items() if k != "evidence"}) for x in proposal[key]}
            result[key] = proposal[key] + [
                x for x in llm[key] if js({k: v for k, v in x.items() if k != "evidence"}) not in seen
            ]
    return result


def _audited(ref):
    return AUDIT_RATE > 0 and int(digest(ref)[:8], 16) / 0xFFFFFFFF < AUDIT_RATE


def plan(ref, notes, proposal, reasons):
    """Route in PCSS mode: rules (no gaps), partial (gaps only) or pcss (full extraction)."""
    gaps = gap_fields(reasons)
    found_nothing = (
        all(proposal[k]["value"] == "unknown" for k in ("vehicle", "mechanism"))
        and not proposal["injury_findings"]
    )
    if (
        found_nothing
        or len(gaps) >= FULL_PCSS_GAPS
        or {"conflict", "invalid_evidence"} & set(reasons)
        or len(js(notes)) > 10000
        or _audited(ref)
    ):
        return "pcss"
    return "partial" if gaps else "rules"


def extract_case(client, mode, ref, notes):
    proposal, reasons = assess(ref, notes)
    gaps = gap_fields(reasons)
    meter = {"calls": 0, "prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0, "latency_ms": 0}
    trace = {
        "version": VERSION,
        "llm_reasons": reasons,
        "proposal": proposal,
        "llm_fields": [],
        "metrics": meter,
        "comparison": {},
    }
    full = plan(ref, notes, proposal, reasons) == "pcss"
    if mode == "mock" and all(n["text"] in FIXTURES for n in notes):
        result, errors = run_extraction(client, mode, ref, notes)
        route = "fixture"
    elif mode == "pcss" and full:
        result, errors = run_extraction(client, mode, ref, notes, meter=meter)
        route = "pcss"
        trace["llm_fields"] = list(LLM_FIELDS)
        trace["comparison"] = _compare(proposal, result, SCALAR[:4])
        for key in CHECK_FIELDS:
            suggested = proposal[key]["value"]
            if suggested != "unknown" and suggested != result[key]["value"]:
                errors.append("RULE_CONFLICT_" + key.upper())
    elif mode == "pcss" and gaps:
        fields = list(dict.fromkeys(gaps + list(CHECK_FIELDS)))
        schema = partial_schema(fields)
        known = {
            k: proposal[k]["value"]
            for k in ("vehicle", "participant_role", "mechanism", "age_band")
            if k not in fields
        }
        llm = complete(
            client,
            ref,
            notes,
            schema=schema,
            prompt=PARTIAL_PROMPT + js(schema),
            meter=meter,
            extra={"known": known},
        )
        route = "partial"
        trace["llm_fields"] = fields
        if not isinstance(llm, dict) or not Draft202012Validator(schema).is_valid(llm):
            result, errors = (
                proposal | {"needs_review": True, "review_reasons": reasons},
                ["PARTIAL_SCHEMA_ERROR"],
            )
        else:
            trace["comparison"] = _compare(proposal, llm, CHECK_FIELDS)
            result = _combine(proposal, llm, gaps)
            errors = validate(result, ref, notes)
            if not all(trace["comparison"].values()):
                errors.append("RULE_LLM_DISAGREEMENT")
    else:
        result = proposal | {"needs_review": True, "review_reasons": reasons}
        errors = validate(result, ref, notes)
        route = "manual" if gaps or {"conflict", "invalid_evidence"} & set(reasons) else "rules"
    trace["route"] = route
    return result, errors, trace
