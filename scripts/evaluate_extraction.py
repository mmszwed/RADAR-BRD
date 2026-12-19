"""Measure the rules adapter on gold cases (contract v1), without PCSS.

Usage (from the repo root, with the backend environment):
    backend/.venv/Scripts/python scripts/evaluate_extraction.py prototypes/reguly/testy/przypadki_dev_*.jsonl

Per field it counts: correct, wrong (a rule value that differs from gold), gap (left for PCSS), abstain (both
unknown) and silent (wrong AND not sent to PCSS: the error that would reach the reviewer unaided).
Routes are computed as in PCSS mode: rules / partial / pcss.
"""

import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.rules import SCALAR, assess, gap_fields, plan  # noqa: E402

sys.stdout.reconfigure(encoding="utf-8")
SCALARS = [f for f in SCALAR if f not in ("location", "event_date")] + ["event_date"]


PREFIX = re.compile(
    r"^(?:ul|al|os|ulic\w*|alej\w*|skrzy\w*|rond\w*|osiedl\w*|plac\w*|most\w*|przy|na|i|z|x)$"
)


def place_stems(label):
    """Street name stems without prefixes and endings: 'skrzyżowaniu ul. Garbary i Półwiejskiej' -> {garb, półw}."""
    words = re.findall(r"\w+", label.lower())
    return {w[:4] for w in words if len(w) >= 3 and not PREFIX.match(w) and not w.isdigit()}


def finding_key(f, loose=False):
    key = (f["injury_type"], f["body_region"], f["assertion"])
    return key if loose else key + (f["laterality"],)


def evaluate(path, verbose=False):
    cases = [
        json.loads(line) for line in Path(path).read_text(encoding="utf-8").splitlines() if line.strip()
    ]
    stats = {f: Counter() for f in SCALARS + ["location", "hospitalization", "surgery"]}
    findings, circ, routes, reasons = Counter(), Counter(), Counter(), Counter()
    clean_rules = 0
    for case in cases:
        gold, ref = case["gold"], case["case_ref"]
        proposal, why = assess(ref, case["notes"])
        gaps = set(gap_fields(why))
        route = plan(ref, case["notes"], proposal, why)
        routes[route] += 1
        reasons.update(why)
        wrong_any = False
        pairs = [(f, proposal[f]["value"], gold[f]["value"], f) for f in SCALARS]
        pairs += [
            (k, proposal["outcome"][k]["value"], gold["outcome"][k]["value"], "outcome")
            for k in ("hospitalization", "surgery")
        ]
        for name, got, want, gap_name in pairs:
            unknown = got in ("unknown", None)
            if unknown and want in ("unknown", None):
                stats[name]["abstain"] += 1
            elif unknown:
                stats[name]["gap" if gap_name in gaps or route == "pcss" else "missed"] += 1
                if verbose and gap_name not in gaps and route != "pcss":
                    print(f"  {ref} {name}: pominięte, wzorzec={want}")
            elif got == want:
                stats[name]["correct"] += 1
            else:
                stats[name]["wrong"] += 1
                stats[name]["silent"] += route == "rules"
                wrong_any = True
                if verbose:
                    print(f"  {ref} {name}: reguły={got} wzorzec={want}")
        got, want = proposal["location"]["label"], gold["location"]["label"]
        if not got and not want:
            stats["location"]["abstain"] += 1
        elif not got:
            stats["location"]["gap" if "location" in gaps or route == "pcss" else "missed"] += 1
        elif want and place_stems(got) and place_stems(got) <= place_stems(want):
            stats["location"]["correct"] += 1
        else:
            stats["location"]["wrong"] += 1  # always flagged location_to_verify, never published unreviewed
            if verbose:
                print(f"  {ref} location: reguły={got!r} wzorzec={want!r}")
        for loose in (False, True):
            p = Counter(finding_key(f, loose) for f in proposal["injury_findings"])
            g = Counter(finding_key(f, loose) for f in gold["injury_findings"])
            tag = "loose_" if loose else ""
            findings[tag + "tp"] += sum((p & g).values())
            findings[tag + "fp"] += sum((p - g).values())
            findings[tag + "fn"] += sum((g - p).values())
            if not loose and (p - g):
                wrong_any = True
                if verbose:
                    print(f"  {ref} urazy: nadmiar={sorted(p - g)} brak={sorted(g - p)}")
        p = {c["value"] for c in proposal["reported_circumstances"]}
        g = {c["value"] for c in gold["reported_circumstances"]}
        circ["tp"] += len(p & g)
        circ["fp"] += len(p - g)
        circ["fn"] += len(g - p)
        clean_rules += route == "rules" and not wrong_any
    n = len(cases)
    print(f"\n== {Path(path).name}: {n} przypadków")
    print(
        "trasy:",
        dict(routes),
        f"| bez pełnego PCSS: {100 * (n - routes['pcss']) / n:.0f}%",
        f"| tylko reguły i bez błędu: {clean_rules}/{n}",
    )
    print(
        f"{'pole':18} {'dobrze':>7} {'źle':>5} {'cicho':>6} {'luka':>5} {'pominięte':>9} {'brak/brak':>9}  trafność"
    )
    for name, c in stats.items():
        decided = c["correct"] + c["wrong"]
        acc = f"{100 * c['correct'] / decided:.0f}%" if decided else "—"
        print(
            f"{name:18} {c['correct']:7} {c['wrong']:5} {c['silent']:6} {c['gap']:5} {c['missed']:9} {c['abstain']:9}  {acc}"
        )
    for tag, label in (
        ("", "urazy (typ+okolica+pewność+strona)"),
        ("loose_", "urazy (typ+okolica+pewność)"),
    ):
        tp, fp, fn = findings[tag + "tp"], findings[tag + "fp"], findings[tag + "fn"]
        print(
            f"{label}: precyzja {100 * tp / max(tp + fp, 1):.0f}%, czułość {100 * tp / max(tp + fn, 1):.0f}%"
        )
    print(
        f"okoliczności: precyzja {100 * circ['tp'] / max(circ['tp'] + circ['fp'], 1):.0f}%,"
        f" czułość {100 * circ['tp'] / max(circ['tp'] + circ['fn'], 1):.0f}%"
    )
    print("powody:", dict(reasons.most_common()))
    return routes, n


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if a != "-v"]
    for file in args:
        evaluate(file, verbose="-v" in sys.argv)
