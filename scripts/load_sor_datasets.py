"""Wgrywa syntetyczne zbiory SOR do RADAR BRD przez API (tylko biblioteka standardowa).

Użycie (z katalogu RADAR-BRD):
    python -I scripts/load_sor_datasets.py
    python -I scripts/load_sor_datasets.py --api http://localhost:8000/api/v1 --token demo-analyst

Zbiory, które już istnieją (po nazwie), są pomijane.
Nie wypisuje treści notatek.
"""

import argparse
import csv
import io
import json
import sys
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")

ROOT = Path(__file__).resolve().parents[1]
TESTY = ROOT / "prototypes" / "reguly" / "testy"
SYNTH = ROOT / "data" / "synthetic"

POLL_SECONDS = 3
MAX_WAIT_SECONDS = 20 * 60
PAGE_LIMIT = 200
FINAL_OK = "succeeded"
FINAL_FAIL = "failed"


def read_jsonl(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def csv_bytes(header, rows):
    buf = io.StringIO(newline="")
    writer = csv.writer(buf, lineterminator="\n")
    writer.writerow(header)
    writer.writerows(rows)
    return buf.getvalue().encode("utf-8")


def build_sources():
    """Zwraca listę (nazwa zbioru, bajty CSV lub ścieżka do gotowego CSV)."""
    sources = [
        ("SOR syntetyczny A · 10 000", SYNTH / "sor_synthetic_A_10000.csv"),
        ("SOR syntetyczny B · 10 000", SYNTH / "sor_synthetic_B_10000.csv"),
        ("SOR porównanie 2025", SYNTH / "sor_comparison_2025.csv"),
    ]

    autorzy = [
        {"id_przypadku": r["id"], "tresc_notatki": r["tekst"], "typ_zrodla": "clinical_note"}
        for r in read_jsonl(TESTY / "test_autorzy_sor.jsonl")
    ]
    sources.append(
        (
            "SOR · 100 notatek różnych autorów",
            csv_bytes(
                ["id_przypadku", "tresc_notatki", "typ_zrodla"],
                [(r["id_przypadku"], r["tresc_notatki"], r["typ_zrodla"]) for r in autorzy],
            ),
        )
    )

    def case_rows(files):
        rows = []
        for name in files:
            for case in read_jsonl(TESTY / name):
                for note in case["notes"]:
                    rows.append((case["case_ref"], note["text"], note["source_type"]))
        return rows

    header = ["id_przypadku", "tresc_notatki", "typ_zrodla"]
    sources.append(
        (
            "SOR · przypadki strojenia (60)",
            csv_bytes(header, case_rows(["przypadki_dev_1.jsonl", "przypadki_dev_2.jsonl"])),
        )
    )
    sources.append(
        (
            "SOR · przypadki kontrolne (60)",
            csv_bytes(header, case_rows(["przypadki_kontrolne_1.jsonl", "przypadki_kontrolne_2.jsonl"])),
        )
    )
    return sources


def api_get(api, token, path):
    req = urllib.request.Request(api + path, headers={"Authorization": f"Bearer {token}"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.loads(resp.read().decode("utf-8"))


def api_post_multipart(api, token, path, fields, file_name, file_bytes):
    boundary = uuid.uuid4().hex
    parts = []
    for key, value in fields.items():
        parts.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode(
                "utf-8"
            )
        )
    parts.append(
        (
            f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{file_name}"\r\n'
            "Content-Type: text/csv\r\n\r\n"
        ).encode("utf-8")
        + file_bytes
        + b"\r\n"
    )
    parts.append(f"--{boundary}--\r\n".encode("utf-8"))
    body = b"".join(parts)
    req = urllib.request.Request(
        api + path,
        data=body,
        method="POST",
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": f"multipart/form-data; boundary={boundary}",
            "Content-Length": str(len(body)),
        },
    )
    with urllib.request.urlopen(req, timeout=300) as resp:
        return json.loads(resp.read().decode("utf-8"))


def list_all_datasets(api, token):
    items, offset = [], 0
    while True:
        page = api_get(api, token, f"/datasets?limit={PAGE_LIMIT}&offset={offset}")
        items.extend(page["items"])
        offset += len(page["items"])
        if not page["items"] or offset >= page["total"]:
            return items


def wait_for_job(api, token, job_id):
    started = time.time()
    while True:
        job = api_get(api, token, f"/jobs/{job_id}")
        if job["status"] in (FINAL_OK, FINAL_FAIL):
            return job
        if time.time() - started > MAX_WAIT_SECONDS:
            return {"status": "timeout", "last_error_code": None, "progress": job.get("progress")}
        time.sleep(POLL_SECONDS)


def main():
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--api", default="http://localhost:8000/api/v1")
    parser.add_argument("--token", default="demo-analyst")
    args = parser.parse_args()

    existing = {d["name"] for d in list_all_datasets(args.api, args.token)}
    results = []

    for name, source in build_sources():
        if name in existing:
            print(f"POMINIĘTO (już istnieje): {name}", flush=True)
            results.append((name, "-", "pominięto", "-", "-"))
            continue

        data = source if isinstance(source, bytes) else Path(source).read_bytes()
        file_name = "zbior.csv"
        t0 = time.time()
        try:
            resp = api_post_multipart(
                args.api,
                args.token,
                "/imports",
                {"dataset_name": name, "mode": "synthetic", "mapping": "{}"},
                file_name,
                data,
            )
        except urllib.error.HTTPError as e:
            body = e.read().decode("utf-8", "replace")[:300]
            print(f"BŁĄD IMPORTU: {name}: HTTP {e.code} {body}", flush=True)
            results.append((name, "-", f"błąd HTTP {e.code}", "-", body))
            continue

        job_id = resp["job_id"]
        if isinstance(job_id, dict):
            job_id = job_id["id"]
        cases = resp.get("unique_cases")
        print(
            f"WGRANO: {name} | przypadki={cases} | wiersze_ok={resp.get('rows_valid')} "
            f"| odrzucone={resp.get('rows_invalid')} | job={job_id}",
            flush=True,
        )

        job = wait_for_job(args.api, args.token, job_id)
        elapsed = round(time.time() - t0)
        print(
            f"ZADANIE: {name} | status={job['status']} | błąd={job.get('last_error_code')} | czas={elapsed}s",
            flush=True,
        )
        results.append((name, cases, job["status"], f"{elapsed}s", job.get("last_error_code")))

    print("\nPODSUMOWANIE", flush=True)
    for name, cases, status, elapsed, extra in results:
        print(f"- {name} | przypadki={cases} | status={status} | czas={elapsed} | {extra}", flush=True)


if __name__ == "__main__":
    main()
