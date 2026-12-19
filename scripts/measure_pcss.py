"""Compare token use and latency on real PCSS: rules + model for missing fields vs full extraction.

Sends only synthetic gold cases. Prints case refs and numbers, never note text. Run inside the worker
container, where PCSS_API_KEY comes from the environment:

    docker compose -f compose.yaml -f compose.app.yaml cp prototypes/reguly/testy/przypadki_kontrolne_1.jsonl worker:/tmp/cases.jsonl
    docker compose -f compose.yaml -f compose.app.yaml exec -T worker python - /tmp/cases.jsonl 12 < scripts/measure_pcss.py
"""

import json
import os
import sys
from pathlib import Path

import httpx

sys.path.insert(0, "/app")
from app.medical import run_extraction  # noqa: E402
from app.rules import assess, extract_case, plan  # noqa: E402

SCALARS = ("vehicle", "participant_role", "mechanism", "age_band")


def meter():
    return {"calls": 0, "prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0, "latency_ms": 0}


def correct(result, gold):
    return sum(result[k]["value"] == gold[k]["value"] for k in SCALARS)


def main(path, limit):
    if not os.getenv("PCSS_API_KEY"):
        sys.exit("PCSS_API_KEY is not set")
    cases = [
        json.loads(line) for line in Path(path).read_text(encoding="utf-8").splitlines() if line.strip()
    ]
    routes = {}
    for case in cases:
        proposal, why = assess(case["case_ref"], case["notes"])
        routes[case["case_ref"]] = plan(case["case_ref"], case["notes"], proposal, why)
    picked = [c for c in cases if routes[c["case_ref"]] != "rules"][:limit]
    totals = {"new": meter(), "full": meter()}
    right = {"new": 0, "full": 0}
    errors = {"new": 0, "full": 0}
    agree = [0, 0]
    print(
        f"{'case':7} {'route':8} {'fields':48} {'new tok':>8} {'full tok':>8} {'new ms':>7} {'full ms':>7}"
    )
    with httpx.Client(timeout=httpx.Timeout(90, connect=10)) as client:
        for case in picked:
            ref, notes, gold = case["case_ref"], case["notes"], case["gold"]
            result, err, trace = extract_case(client, "pcss", ref, notes)
            full = meter()
            full_result, full_err = run_extraction(client, "pcss", ref, notes, meter=full)
            for key in full:
                totals["new"][key] += trace["metrics"][key]
                totals["full"][key] += full[key]
            right["new"] += correct(result, gold)
            right["full"] += correct(full_result, gold)
            errors["new"] += bool(err)
            errors["full"] += bool(full_err)
            agree[0] += sum(trace["comparison"].values())
            agree[1] += len(trace["comparison"])
            m = trace["metrics"]
            print(
                f"{ref:7} {trace['route']:8} {','.join(trace['llm_fields'])[:48]:48} {m['total_tokens']:8}"
                f" {full['total_tokens']:8} {m['latency_ms']:7} {full['latency_ms']:7}"
            )
    n = len(picked)
    if not n:
        sys.exit("no case needs PCSS")
    share = n / len(cases) if limit >= len([c for c in cases if routes[c["case_ref"]] != "rules"]) else None
    print(f"\ncases sent: {n} of {len(cases)} (others: rules only, 0 tokens)")
    for name in ("new", "full"):
        t = totals[name]
        print(
            f"{name:4}: calls {t['calls']}, tokens {t['total_tokens']} (in {t['prompt_tokens']}, out {t['completion_tokens']}),"
            f" {t['total_tokens'] / n:.0f}/case, latency {t['latency_ms'] / max(t['calls'], 1):.0f} ms/call,"
            f" {SCALARS} correct {right[name]}/{n * len(SCALARS)}, cases with errors {errors[name]}"
        )
    saved = 1 - totals["new"]["total_tokens"] / max(totals["full"]["total_tokens"], 1)
    print(
        f"tokens saved on cases sent to PCSS: {100 * saved:.0f}%; rule–model agreement {agree[0]}/{agree[1]}"
    )
    rules_only = sum(r == "rules" for r in routes.values()) / len(cases)
    print(f"whole set: {100 * rules_only:.0f}% of cases need no call at all")
    if share is None:
        print(
            "(sample of cases needing PCSS; whole-set saving = saving above combined with the share above)"
        )


if __name__ == "__main__":
    main(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 12)
