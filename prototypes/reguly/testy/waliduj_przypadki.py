"""Walidator zbiorów przypadków w formacie kontraktu v1 (tylko biblioteka standardowa).

Użycie: python -I prototypes/reguly/testy/waliduj_przypadki.py PLIK.jsonl [PLIK2.jsonl ...]

Wiersz pliku: {"case_ref", "styl", "notes": [{"source_ref","source_type","text"}], "gold": <kontrakt v1>}
Sprawdza: klucze, wartości enum ze schematu kontraktu, dosłowność cytatów, unikalność case_ref,
spójność case_ref i source_ref. Kod wyjścia 1, gdy są błędy.
"""
import json
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
SCHEMA = json.loads((ROOT / "contracts" / "medical-extraction.schema.json").read_text(encoding="utf-8"))
P = SCHEMA["properties"]


def enum(*path):
    node = P
    for key in path:
        node = node[key]
        if "properties" in node and key != path[-1]:
            node = node["properties"]
    return set(node["enum"])


FIELD_ENUMS = {
    "vehicle": enum("vehicle", "value"),
    "participant_role": enum("participant_role", "value"),
    "age_band": enum("age_band", "value"),
    "mechanism": enum("mechanism", "value"),
}
ITEM = P["injury_findings"]["items"]["properties"]
FINDING_ENUMS = {k: set(ITEM[k]["enum"]) for k in ("injury_type", "body_region", "assertion", "laterality", "source_type", "modality")}
CIRC = set(P["reported_circumstances"]["items"]["properties"]["value"]["enum"])
PRECISION = set(P["location"]["properties"]["precision"]["enum"])
OUTCOME = {"yes", "no", "unknown"}
SOURCE_TYPES = {"clinical_note", "radiology_report", "hospital_diagnosis", "other"}
TOP = set(SCHEMA["required"])


def check(obj, n):
    err = []
    ref = obj.get("case_ref")
    notes = obj.get("notes") or []
    gold = obj.get("gold") or {}
    if not ref or not notes or not gold:
        return [f"wiersz {n}: brak case_ref, notes lub gold"]
    texts = {}
    for note in notes:
        if set(note) != {"source_ref", "source_type", "text"}:
            err.append(f"{ref}: notatka ma klucze {sorted(note)}")
            continue
        if note["source_type"] not in SOURCE_TYPES:
            err.append(f"{ref}: source_type {note['source_type']}")
        texts[note["source_ref"]] = note["text"]
    if gold.get("case_ref") != ref:
        err.append(f"{ref}: gold.case_ref różny od case_ref")
    if set(gold) != TOP:
        err.append(f"{ref}: klucze gold {sorted(set(gold) ^ TOP)}")
        return err

    def ev(e, where, value_known):
        if e is None:
            if value_known:
                err.append(f"{ref}: {where} ma wartość bez dowodu")
            return
        if set(e) != {"source_ref", "quote"}:
            err.append(f"{ref}: {where} dowód ma klucze {sorted(e)}")
        elif e["source_ref"] not in texts:
            err.append(f"{ref}: {where} nieznany source_ref {e['source_ref']}")
        elif not e["quote"].strip() or e["quote"] not in texts[e["source_ref"]]:
            err.append(f"{ref}: {where} cytat nie występuje dosłownie: {e['quote']!r}")
        elif not value_known:
            err.append(f"{ref}: {where} ma dowód przy wartości unknown/null")

    for field, allowed in FIELD_ENUMS.items():
        f = gold[field]
        if f.get("value") not in allowed:
            err.append(f"{ref}: {field}={f.get('value')!r}")
        ev(f.get("evidence"), field, f.get("value") != "unknown")
    ev(gold["event_date"]["evidence"], "event_date", gold["event_date"]["value"] is not None)
    loc = gold["location"]
    if loc["precision"] not in PRECISION:
        err.append(f"{ref}: location.precision={loc['precision']!r}")
    if (loc["label"] is None) != (loc["precision"] == "unknown"):
        err.append(f"{ref}: location label/precision niespójne")
    ev(loc["evidence"], "location", loc["label"] is not None)
    for c in gold["reported_circumstances"]:
        if c["value"] not in CIRC:
            err.append(f"{ref}: okoliczność {c['value']!r}")
        ev(c["evidence"], "reported_circumstances", True)
    for i, f in enumerate(gold["injury_findings"]):
        for k, allowed in FINDING_ENUMS.items():
            if f.get(k) not in allowed:
                err.append(f"{ref}: injury_findings[{i}].{k}={f.get(k)!r}")
        ev(f.get("evidence"), f"injury_findings[{i}]", True)
    for k in ("hospitalization", "surgery"):
        o = gold["outcome"][k]
        if o["value"] not in OUTCOME:
            err.append(f"{ref}: outcome.{k}={o['value']!r}")
        ev(o["evidence"], f"outcome.{k}", o["value"] != "unknown")
    if gold["needs_review"] is not False or gold["review_reasons"] != []:
        err.append(f"{ref}: gold musi mieć needs_review=false i review_reasons=[]")
    return err


def main(paths):
    sys.stdout.reconfigure(encoding="utf-8")
    bledy, refs, style = [], Counter(), Counter()
    for path in paths:
        for n, line in enumerate(Path(path).read_text(encoding="utf-8").splitlines(), 1):
            if not line.strip():
                continue
            try:
                obj = json.loads(line)
            except json.JSONDecodeError as e:
                bledy.append(f"{path}:{n}: zły JSON ({e})")
                continue
            refs[obj.get("case_ref")] += 1
            style[obj.get("styl")] += 1
            bledy += check(obj, n)
    bledy += [f"powtórzony case_ref {r}" for r, c in refs.items() if c > 1]
    for b in bledy[:60]:
        print("BŁĄD", b)
    print(f"przypadków: {sum(refs.values())}, błędów: {len(bledy)}, style: {dict(style)}")
    return 1 if bledy else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
