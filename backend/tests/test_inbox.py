from collections import Counter

from app.inbox import CONFIG, _recipient


def test_defect_goes_to_dominant_handler_with_reason():
    name, reason = _recipient("defect", "DZIURA", Counter({"ZDM": 12, "Straż Miejska": 2}))
    assert name == "Zarząd Dróg Miejskich w Poznaniu" and "12 z 14" in reason


def test_request_goes_to_configured_unit():
    name, reason = _recipient("request", "ZASTAWIONY_CHODNIK", Counter({"Straż Miejska": 30}))
    assert name == CONFIG["request_recipient"]["ZASTAWIONY_CHODNIK"] and "Wniosek" in reason


def test_three_horizons_configured():
    for plan in CONFIG["horizons"].values():
        assert set(plan) == {"immediate", "organizational", "infrastructure"}
