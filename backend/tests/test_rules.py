import json

import httpx
import pytest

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
    for text in [
        "Upadek z roweru. Nie stwierdzono złamania kości nosa.",
        "Pacjent mieszka przy ul. Głogowskiej.",
        "Nie był potrącony.",
    ]:
        proposal, reasons = assess("case", notes(text))
        assert reasons and proposal["location"]["label"] is None and not proposal["injury_findings"]


def test_fallback_conflict_and_demo(monkeypatch):
    monkeypatch.setenv("PCSS_API_KEY", "test")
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
