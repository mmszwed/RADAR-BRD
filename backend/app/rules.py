"""Conservative bridge from the Poznań rules to the strictly evidenced v1 contract."""

import re
import sys
from pathlib import Path

from app.core import ROOT
from app.medical import FIXTURES, empty, merge, run_extraction, validate

# In a local backend checkout the shared prototype lives one directory above app/.
if ROOT not in [Path(entry).resolve() for entry in sys.path]:
    sys.path.append(str(ROOT))
from prototypes.reguly.silnik import analizuj_notatke, norm  # noqa: E402

VERSION = "poznan-1"
CIRCUMSTANCES = {
    "TOROWISKO": "tram_tracks",
    "NAWIERZCHNIA": "surface_defect",
    "SLISKO": "slip",
    "PRZESZKODA": "obstacle",
}
# Restrict bypass to notes whose medical details are covered by v1.
# Anything beyond the supported transport phrases needs a second pass.
SIMPLE = re.compile(
    r"(?:(?:upadek|upadl|upadla|spadl|spadla) z (?:roweru|hulajnogi)(?: elektryczn(?:ego|ej))?"
    r"|kolizja (?:roweru|hulajnogi) z samochodem"
    r"|(?:rower|hulajnoga)(?: elektryczn[ay])?[,.: ]+upadek)"
    r"(?P<context> na torowisku| po najechaniu na (?:dziure|nierownosc nawierzchni))?[.!]?"
    r"(?: (?:miejsce zdarzenia nieustalone|kasku nie mial[oa]?|kask: (?:tak|nie))[.!]?)?"
)
ELECTRIC = re.compile(r"\s+(?:elektryczn\w+|el\.)")


# Only explicit statements. Unrecognised modifiers, uncertainty and additional
# sentences stay in the unparsed remainder and force a second pass.
FINDINGS = [
    (r"(?:rozpoznano )?stluczenie (?:kolana|kolan)", "contusion", "knee", "confirmed"),
    (r"(?:lekkie )?otarcia", "abrasion", "unknown", "confirmed"),
    (r"podejrzenie skrecenia stawu skokowego", "sprain", "ankle", "suspected"),
    (r"rtg nadgarstka nie wykazalo zlamania", "fracture", "wrist", "excluded"),
    (r"(?:bez zlamania|nie stwierdzono zlamania)", "fracture", "unknown", "excluded"),
]
AGE = re.compile(r"pacjent(?:ka)? lat (\d{1,2})\.")


def clinical_clauses(source, result, evidence):
    remaining = []
    for sentence in re.split(r"(?<=[.!])\s+", source):
        normalized = norm(sentence).rstrip(".!")
        age = AGE.fullmatch(norm(sentence))
        if age and result["age_band"]["value"] == "unknown":
            years = int(age[1])
            band = next(
                b
                for end, b in [
                    (17, "0-17"),
                    (29, "18-29"),
                    (39, "30-39"),
                    (49, "40-49"),
                    (64, "50-64"),
                    (99, "65+"),
                ]
                if years <= end
            )
            result["age_band"] = {"value": band, "evidence": evidence(sentence)}
            continue
        for pattern, kind, region, status in FINDINGS:
            if re.fullmatch(pattern, normalized):
                result["injury_findings"].append(
                    dict(
                        injury_type=kind,
                        body_region=region,
                        laterality="unknown",
                        assertion=status,
                        source_type="clinical_note",
                        modality="XR" if normalized.startswith("rtg ") else "unknown",
                        evidence=evidence(sentence),
                    )
                )
                break
        else:
            remaining.append(sentence)
    return " ".join(remaining)


def vehicle_proposal(raw, source):
    quote = raw["dowody"].get("tryb")
    mode = raw["tryb"]
    if not quote or mode not in ("rower", "hulajnoga"):
        return None
    start = source.index(quote)
    suffix = ELECTRIC.match(norm(source[start + len(quote) :]))
    if suffix:
        quote += source[start + len(quote) : start + len(quote) + suffix.end()]
    value = "bicycle" if mode == "rower" else "scooter"
    if re.search(r"elektryczn|\bel\.|\be-?(?:scooter|hulaj)", norm(quote)):
        value = "e_" + value
    return value, quote


def assess(ref, notes):
    parts, reasons = [], set()
    for note in notes:
        source = note["text"]
        raw = analizuj_notatke(source)
        reasons.update(raw["do_llm"])
        result = empty(ref)

        def evidence(quote):
            return {"source_ref": note["source_ref"], "quote": quote}

        remainder = clinical_clauses(source, result, evidence)
        match = SIMPLE.fullmatch(norm(remainder))
        if not match or note.get("source_type", "clinical_note") != "clinical_note":
            reasons.add("additional_content")
        quotes = raw["dowody"]
        vehicle = vehicle_proposal(raw, source)
        if vehicle:
            value, quote = vehicle
            result["vehicle"] = {"value": value, "evidence": evidence(quote)}
        else:
            reasons.add("vehicle_review")
        if raw["mechanizm"] == "upadek" and quotes.get("mechanizm"):
            result["mechanism"] = {"value": "fall", "evidence": evidence(quotes["mechanizm"])}
        elif (
            raw["mechanizm"] == "zderzenie"
            and quotes.get("mechanizm")
            and raw["druga_strona"] == "samochod"
        ):
            motor = re.search(r"\b(?:samochod\w*|auto|autem)\b", norm(source))
            if motor and len(source) <= 500:
                result["mechanism"] = {"value": "collision_motor_vehicle", "evidence": evidence(source)}
            else:
                reasons.add("mechanism_review")
        else:
            reasons.add("mechanism_review")
        for code in raw["przyczyny"]:
            if code in CIRCUMSTANCES and quotes.get(code):
                result["reported_circumstances"].append(
                    {"value": CIRCUMSTANCES[code], "evidence": evidence(quotes[code])}
                )
            else:
                reasons.add("unmapped_circumstance")
        if match and match["context"] and not result["reported_circumstances"]:
            reasons.add("unmapped_circumstance")
        if result["mechanism"]["value"] == "collision_motor_vehicle" and match:
            result["reported_circumstances"].append(
                {"value": "vehicle_interaction", "evidence": evidence(remainder)}
            )
        parts.append(result)
    proposal = merge(parts)
    if proposal["needs_review"]:
        reasons.add("conflict")
    errors = validate(proposal, ref, notes)
    if errors:
        reasons.add("invalid_evidence")
        proposal = empty(ref)
    return proposal, sorted(reasons)


def extract_case(client, mode, ref, notes):
    proposal, reasons = assess(ref, notes)
    if mode == "mock" and all(n["text"] in FIXTURES for n in notes):
        result, errors = run_extraction(client, mode, ref, notes)
        route = "fixture"
    elif mode == "pcss" and reasons:
        result, errors = run_extraction(client, mode, ref, notes)
        route = "pcss"
        for key in ("vehicle", "mechanism"):
            suggested = proposal[key]["value"]
            if suggested != "unknown" and suggested != result[key]["value"]:
                errors.append("RULE_CONFLICT_" + key.upper())
    else:
        result = proposal | {"needs_review": True, "review_reasons": reasons}
        errors = validate(result, ref, notes)
        route = "manual" if reasons else "rules"
    return (
        result,
        errors,
        {"version": VERSION, "route": route, "llm_reasons": reasons, "proposal": proposal},
    )
