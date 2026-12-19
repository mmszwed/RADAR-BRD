"""Measure case routing without sending notes to PCSS or writing medical records."""

import csv
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.rules import assess  # noqa: E402


def evaluate(name, cases):
    reasons = Counter()
    clear = 0
    for ref, notes in cases.items():
        _, why = assess(ref, notes)
        clear += not why
        reasons.update(why)
    print(f"{name}: {clear}/{len(cases)} cases eligible for rules only, {len(cases) - clear} for PCSS")
    print(dict(reasons))


def main():
    gold = ROOT / "prototypes/reguly/testy/test_autorzy_sor.jsonl"
    samples = [json.loads(line) for line in gold.read_text().splitlines() if line.strip()]
    evaluate(gold.name, {r["id"]: [{"text": r["tekst"], "source_ref": r["id"]}] for r in samples})
    for filename in ("sor_demo.csv", "sor_synthetic_A_10000.csv", "sor_synthetic_B_10000.csv"):
        cases = defaultdict(list)
        seen = set()
        with (ROOT / "data/synthetic" / filename).open(encoding="utf-8-sig", newline="") as file:
            for i, row in enumerate(csv.DictReader(file)):
                key = tuple(row.values())
                if key in seen:
                    continue
                seen.add(key)
                cases[row["id_przypadku"]].append(
                    {
                        "source_ref": str(i),
                        "text": row["tresc_notatki"],
                        "source_type": row.get("typ_zrodla", "clinical_note"),
                    }
                )
        evaluate(filename, cases)


if __name__ == "__main__":
    main()
