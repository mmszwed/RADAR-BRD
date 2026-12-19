import json

import httpx
import pytest

from app import rules
from app.medical import FIXTURES, empty, validate
from app.rules import analizuj_notatke, assess, extract_case


def notes(*texts):
    return [{"text": text, "source_ref": str(index)} for index, text in enumerate(texts)]


@pytest.mark.parametrize(
    "text,vehicle",
    [
        ("Upadek z roweru.", "bicycle"),
        ("Upadek z hulajnogi elektrycznej na torowisku.", "e_scooter"),
    ],
)
def test_rules_skip_network_but_require_review(text, vehicle):
    source = notes(text)
    result, errors, trace = extract_case(None, "pcss", "sample", source)
    assert not errors and not validate(result, "sample", source)
    assert result["needs_review"] and trace["route"] == "rules"
    assert result["vehicle"]["value"] == vehicle
    assert not result["injury_findings"] and result["location"]["label"] is None
    assert analizuj_notatke(text)["ciezkosc"] == "brak"


def test_medical_evidence_and_conflicting_notes_require_review():
    proposal, reasons = assess("case", notes("Upadek z roweru.", "Upadek z hulajnogi."))
    assert "conflict" in reasons
    assert proposal["needs_review"]
    proposal, reasons = assess("case", notes("Upadek z roweru. Nie stwierdzono złamania kości nosa."))
    finding = proposal["injury_findings"][0]
    assert (finding["injury_type"], finding["body_region"], finding["assertion"]) == (
        "fracture",
        "face",
        "excluded",
    )
    for text in [
        "Pacjent mieszka przy ul. Głogowskiej.",
        "Nie był potrącony.",
    ]:
        proposal, reasons = assess("case", notes(text))
        assert reasons and proposal["location"]["label"] is None and not proposal["injury_findings"]


def test_fallback_conflict_and_demo(monkeypatch):
    monkeypatch.setenv("PCSS_API_KEY", "test")
    monkeypatch.setattr(rules, "AUDIT_RATE", 1.0)  # audit sample: full PCSS even when rules are complete
    source = notes("Upadek z roweru. Dodatkowe ustalenia.")

    def reply(request):
        result = empty("case")
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(result)}}]})

    with httpx.Client(transport=httpx.MockTransport(reply)) as client:
        _, errors, trace = extract_case(client, "pcss", "case", source)
    assert trace["route"] == "pcss" and "RULE_CONFLICT_MECHANISM" in errors
    result, errors, trace = extract_case(None, "mock", "case", notes(*list(FIXTURES)[:2]))
    assert trace["route"] == "fixture" and not errors and not result["needs_review"]


def test_supported_clauses_preserve_assertion_and_age():
    notes_in = notes("Pacjent lat 35. Upadek z roweru. Nie stwierdzono złamania.")
    result, errors, trace = extract_case(None, "pcss", "case", notes_in)
    assert not errors and trace["route"] == "rules"
    assert result["age_band"]["value"] == "30-39"
    assert result["injury_findings"][0]["assertion"] == "excluded"
    assert result["injury_findings"][0]["evidence"]["quote"] == "Nie stwierdzono złamania."
    proposal, reasons = assess(
        "case",
        notes("Upadek z hulajnogi elektrycznej na torowisku. Podejrzenie skręcenia stawu skokowego."),
    )
    assert not reasons and proposal["injury_findings"][0]["assertion"] == "suspected"


@pytest.mark.parametrize(
    "text,vehicle,role,mechanism",
    [
        (
            "Pieszy potrącony przez e-hulajnogę na chodniku.",
            "e_scooter",
            "pedestrian",
            "pedestrian_collision",
        ),
        ("Pasażerka tramwaju, upadła przy gwałtownym hamowaniu.", "other", "passenger", "fall"),
        ("pac. l. 27, jechał hulajn. el., upadek na mokrej kostce.", "e_scooter", "rider", "fall"),
    ],
)
def test_participants(text, vehicle, role, mechanism):
    proposal, _ = assess("case", notes(text))
    got = tuple(proposal[k]["value"] for k in ("vehicle", "participant_role", "mechanism"))
    assert got == (vehicle, role, mechanism)


def test_home_address_is_not_event_location_but_street_is_a_candidate():
    proposal, reasons = assess("case", notes("Upadek z hulajnogi el. Zamieszk. przy ul. Bukowskiej."))
    assert proposal["location"]["label"] is None and "location_to_verify" not in reasons
    proposal, reasons = assess("case", notes("Upadek z roweru na ul. Głogowskiej."))
    assert proposal["location"]["label"] == "ul. Głogowskiej" and "location_to_verify" in reasons


def test_medical_rules_abbreviations_sides_and_outcome():
    source = notes(
        "Pac. l. 72. Upadek z roweru. Stł. kolana L. Podejrzenie złamania nadgarstka P. Przyj. na oddz."
    )
    source.append(
        {
            "text": "RTG nadgarstka prawego: bez zmian kostnych.",
            "source_ref": "rtg",
            "source_type": "radiology_report",
        }
    )
    proposal, _ = assess("case", source)
    found = {
        (f["injury_type"], f["body_region"], f["assertion"], f["laterality"], f["modality"])
        for f in proposal["injury_findings"]
    }
    assert ("contusion", "knee", "confirmed", "left", "unknown") in found
    assert ("fracture", "wrist", "suspected", "right", "unknown") in found
    assert ("fracture", "wrist", "excluded", "right", "XR") in found
    assert proposal["age_band"]["value"] == "65+"
    assert proposal["outcome"]["hospitalization"]["value"] == "yes"


def partial_reply(mechanism):
    seen = {}

    def reply(request):
        body = json.loads(request.content)
        schema = body["response_format"]["json_schema"]["schema"]
        seen["fields"] = sorted(schema["properties"])
        quote = "przepuklina pourazowa"
        content = {
            "vehicle": {"value": "bicycle", "evidence": {"source_ref": "0", "quote": "Upadek z roweru."}},
            "mechanism": {"value": mechanism, "evidence": {"source_ref": "0", "quote": "Upadek z roweru."}},
            "injury_findings": [
                {
                    "injury_type": "other",
                    "body_region": "abdomen",
                    "assertion": "confirmed",
                    "laterality": "unknown",
                    "source_type": "clinical_note",
                    "modality": "unknown",
                    "evidence": {"source_ref": "0", "quote": quote},
                }
            ],
        }
        usage = {"prompt_tokens": 300, "completion_tokens": 60, "total_tokens": 360}
        return httpx.Response(
            200, json={"choices": [{"message": {"content": json.dumps(content)}}], "usage": usage}
        )

    return reply, seen


def test_partial_route_sends_only_missing_fields_and_measures_usage(monkeypatch):
    monkeypatch.setenv("PCSS_API_KEY", "test")
    source = notes("Pacjent lat 40. Upadek z roweru. Rozpoznanie: przepuklina pourazowa.")
    reply, seen = partial_reply("fall")
    with httpx.Client(transport=httpx.MockTransport(reply)) as client:
        result, errors, trace = extract_case(client, "pcss", "case", source)
    assert trace["route"] == "partial" and not errors
    assert seen["fields"] == ["injury_findings", "mechanism", "vehicle"]
    assert trace["metrics"]["calls"] == 1 and trace["metrics"]["total_tokens"] == 360
    assert trace["comparison"] == {"vehicle": True, "mechanism": True}
    assert (
        result["age_band"]["value"] == "40-49" and result["injury_findings"][0]["body_region"] == "abdomen"
    )


def test_partial_route_flags_rule_model_disagreement(monkeypatch):
    monkeypatch.setenv("PCSS_API_KEY", "test")
    source = notes("Pacjent lat 40. Upadek z roweru. Rozpoznanie: przepuklina pourazowa.")
    reply, _ = partial_reply("collision_motor_vehicle")
    with httpx.Client(transport=httpx.MockTransport(reply)) as client:
        result, errors, trace = extract_case(client, "pcss", "case", source)
    assert "RULE_LLM_DISAGREEMENT" in errors and trace["comparison"]["mechanism"] is False
    assert (
        result["mechanism"]["value"] == "fall"
    )  # rules keep the field; the reviewer sees the disagreement
