import json

from app.core import ROOT
from app.medical import empty
from app.quality import score


def test_missing_prediction_counts_as_false_negative():
    gold = json.loads((ROOT / "contracts/medical-extraction.example.json").read_text())
    actual = empty(gold["case_ref"])
    actual["vehicle"]["value"] = "scooter"
    metrics = score({"c": gold}, {"c": actual})["fields"]
    assert metrics["vehicle"]["fp"] == 1 and metrics["vehicle"]["fn"] == 1
    assert metrics["injury_confirmed"]["fn"] == metrics["injury_excluded"]["fn"] == 1
    assert metrics["event_date"]["gold_unknown"] == 1
    assert score({"c": gold}, {})["predicted_cases"] == 0
