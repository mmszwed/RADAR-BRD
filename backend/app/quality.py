"""Evaluate paired label files inside the restricted zone; output contains only counters."""

import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path


def features(result):
    fields = {
        k: {v["value"]}
        for k, v in result.items()
        if isinstance(v, dict) and "value" in v and v["value"] not in (None, "unknown")
    }
    for k in ("vehicle", "age_band", "participant_role", "mechanism", "event_date"):
        fields.setdefault(k, set())
    fields["location"] = {result["location"]["label"]} if result["location"]["label"] else set()
    for k in ("hospitalization", "surgery"):
        value = result["outcome"][k]["value"]
        fields[k] = {value} if value != "unknown" else set()
    fields["reported_circumstances"] = {
        c["value"] for c in result["reported_circumstances"] if c["value"] != "unknown"
    }
    for status in ("confirmed", "suspected", "excluded", "unknown"):
        fields["injury_" + status] = {
            (f["injury_type"], f["body_region"], f["laterality"])
            for f in result["injury_findings"]
            if f["assertion"] == status
        }
    return fields


def score(gold, predictions):
    if not gold.keys() >= predictions.keys():
        raise ValueError("UNPAIRED_PREDICTIONS")
    counts = defaultdict(Counter)
    for key, truth in gold.items():
        expected = features(truth)
        actual = features(predictions[key]) if key in predictions else {}
        for field, want in expected.items():
            got = actual.get(field, set())
            counts[field].update(
                tp=len(want & got),
                fp=len(got - want),
                fn=len(want - got),
                gold_unknown=int(not want),
                output_unknown=int(not got),
            )
    metrics = {}
    for field, c in counts.items():
        tp, fp, fn = c["tp"], c["fp"], c["fn"]
        metrics[field] = dict(c) | {
            "precision": tp / (tp + fp) if tp + fp else None,
            "recall": tp / (tp + fn) if tp + fn else None,
            "f1": 2 * tp / (2 * tp + fp + fn) if 2 * tp + fp + fn else None,
        }
    return {"gold_cases": len(gold), "predicted_cases": len(predictions), "fields": metrics}


def read(path):
    out = {}
    for line in Path(path).read_text().splitlines():
        obj = json.loads(line)
        if obj["case_ref"] in out:
            raise ValueError("DUPLICATE_REFERENCE")
        out[obj["case_ref"]] = obj
    return out


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("gold")
    parser.add_argument("predictions")
    args = parser.parse_args()
    print(json.dumps(score(read(args.gold), read(args.predictions)), indent=2))
