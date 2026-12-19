"""Generate two matched synthetic SOR cohorts, optionally load and verify them on local RADAR."""

import argparse
import calendar
import csv
import time
from collections import Counter
from datetime import datetime, timedelta
from pathlib import Path
from random import Random

OUTPUT = Path(__file__).resolve().parents[1] / "data" / "synthetic"
MONTHLY = (350, 400, 600, 800, 1050, 1300, 1450, 1350, 1100, 800, 450, 350)
# Each row sets percentages for surface, tram tracks, motor vehicle and unspecified falls.
PROFILES = {
    "A": ("Nawierzchnia", (48, 16, 22, 14)),
    "B": ("Torowiska", (20, 54, 14, 12)),
}
GROUPS = ("surface_defect", "tram_tracks", "vehicle_interaction", "unknown")
HEADER = (
    "id_przypadku",
    "data_kontaktu",
    "data_notatki",
    "narodowosc",
    "tresc_notatki",
    "typ_zrodla",
    "modalnosc",
    "status_opisu",
)


def templates():
    with (OUTPUT / "sor_demo.csv").open(encoding="utf-8-sig", newline="") as file:
        surface, report, tram, collision, fall = [
            row["tresc_notatki"] for row in csv.DictReader(file)
        ]
    return dict(zip(GROUPS, (surface, tram, collision, fall), strict=True)), report


def generate(profile, weights):
    descriptions, report = templates()
    schedule = Random(20251231)
    rng = Random("RADAR-BRD-" + profile)
    rows, monthly = [], []
    total = Counter()
    case_number = 0
    for month, size in enumerate(MONTHLY, 1):
        day_count = calendar.monthrange(2025, month)[1]
        times = sorted(
            datetime(
                2025,
                month,
                schedule.randint(1, day_count),
                schedule.randint(6, 22),
                schedule.randrange(60),
            )
            for _ in range(size)
        )
        groups = [
            group
            for group, percent in zip(GROUPS, weights, strict=True)
            for _ in range(size * percent // 100)
        ]
        rng.shuffle(groups)
        counts = Counter(groups)
        for contact, group in zip(times, groups, strict=True):
            case_number += 1
            key = f"SYN-{profile}-{case_number:05d}"
            prefix = (key, contact.isoformat(" ", "minutes"))
            first = contact + timedelta(minutes=rng.randint(2, 25))
            note = (
                *prefix,
                first.isoformat(" ", "minutes"),
                "",
                descriptions[group],
                "clinical_note",
                "",
                "",
            )
            rows.append(note)
            if case_number % 100 == 0:
                rows.append(note)
                counts["duplicates"] += 1
            # The unspecified fall already contains a negative wrist X-ray.
            has_report = group != "unknown" and rng.random() < 0.25
            if has_report:
                later = first + timedelta(minutes=rng.randint(20, 130))
                rows.append(
                    (
                        *prefix,
                        later.isoformat(" ", "minutes"),
                        "",
                        report,
                        "radiology_report",
                        "XR",
                        "final",
                    )
                )
                counts["reports"] += 1
            counts["confirmed"] += int(group == "vehicle_interaction" or has_report)
        counts["cases"] = size
        counts["rows"] = size + counts["reports"] + counts["duplicates"]
        counts["bicycle"] = size - counts["tram_tracks"]
        counts["e_scooter"] = counts["tram_tracks"]
        monthly.append((f"2025-{month:02d}", counts))
        total.update(counts)
    path = OUTPUT / f"sor_synthetic_{profile}_{case_number}.csv"
    with path.open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.writer(file)
        writer.writerow(HEADER)
        writer.writerows(rows)
    if path.stat().st_size > 5_000_000:
        raise ValueError("CSV exceeds the import limit")
    return path, monthly + [("2025", total)]


def load(api, path, name, counts):
    with path.open("rb") as file:
        result = (
            api.post(
                "imports",
                files={"file": (path.name, file, "text/csv")},
                data={"dataset_name": name, "mode": "synthetic"},
            )
            .raise_for_status()
            .json()
        )
    if (result["rows_invalid"], result["rows_valid"], result["unique_cases"]) != (
        0,
        counts["rows"],
        counts["cases"],
    ):
        raise ValueError("Unexpected import counts")
    print(name, "imported", result["dataset_id"], flush=True)
    return result


def verify(api, result, monthly):
    scope = {"dataset_id": result["dataset_id"]}
    api.post("problems/recompute", params=scope).raise_for_status()
    items = api.get("problems", params=scope).raise_for_status().json()["items"]
    expected = monthly[-1][1]
    if {r["code"]: r["case_count"] for r in items} != {g: expected[g] for g in GROUPS}:
        raise ValueError("Problem counts differ")
    for period, counts in monthly:
        params = scope.copy()
        if period != "2025":
            last = calendar.monthrange(2025, int(period[-2:]))[1]
            params.update(date_from=period + "-01", date_to=f"{period}-{last}")
        summary = api.get("analytics/summary", params=params).raise_for_status().json()
        vehicles = (
            api.get("analytics/breakdown", params=dict(params, group_by="vehicle"))
            .raise_for_status()
            .json()
        )
        if (summary["case_count"], summary["confirmed_injury_case_count"]) != (
            counts["cases"],
            counts["confirmed"],
        ):
            raise ValueError(f"Case or confirmed injury counts differ for {period}")
        if {v["key"]: v["count"] for v in vehicles["items"]} != {
            v: counts[v] for v in ("bicycle", "e_scooter")
        }:
            raise ValueError(f"Vehicle counts differ for {period}")
    print("Verified 12 months and annual totals", scope["dataset_id"], flush=True)


def import_local(files):
    import httpx

    with httpx.Client(
        base_url="http://127.0.0.1:8000/api/v1/",
        timeout=600,
        trust_env=False,
        headers={"Authorization": "Bearer demo-analyst"},
    ) as api:
        session = api.get("session").raise_for_status().json()
        if not session["demo"] or session["llm_mode"] != "mock":
            raise SystemExit("Local import requires demo mode and LLM_MODE=mock")
        jobs = {}
        for name, path, monthly in files:
            jobs[name] = (load(api, path, name, monthly[-1][1]), monthly)
        previous = {}
        while jobs:
            for name, (result, monthly) in list(jobs.items()):
                job = api.get("jobs/" + result["job_id"]).raise_for_status().json()
                state = (job["status"], job["progress"] // 10)
                if previous.get(name) != state:
                    print(name, job["status"], job["progress"], "%", flush=True)
                    previous[name] = state
                if job["status"] in ("failed", "cancelled"):
                    raise RuntimeError(job["last_error_code"])
                if job["status"] == "succeeded":
                    verify(api, result, monthly)
                    del jobs[name]
            if jobs:
                time.sleep(2)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--load",
        action="store_true",
        help="Import into the local mock API and verify totals",
    )
    args = parser.parse_args()
    files = []
    with (OUTPUT / "sor_comparison_2025.csv").open(
        "w", encoding="utf-8-sig", newline=""
    ) as report:
        writer = csv.writer(report, delimiter=";")
        writer.writerow(
            (
                "wariant",
                "okres",
                "przypadki",
                "wiersze_csv",
                "duplikaty",
                "opisy_rtg",
                "rower",
                "hulajnoga_elektryczna",
                "potwierdzony_uraz",
                "nawierzchnia",
                "torowisko",
                "kolizja",
                "nieustalone",
            )
        )
        for profile, (label, weights) in PROFILES.items():
            path, monthly = generate(profile, weights)
            for period, counts in monthly:
                writer.writerow(
                    (
                        profile,
                        period,
                        *(
                            counts[k]
                            for k in (
                                "cases",
                                "rows",
                                "duplicates",
                                "reports",
                                "bicycle",
                                "e_scooter",
                                "confirmed",
                                *GROUPS,
                            )
                        ),
                    )
                )
            name = f"SYN {profile} · {label} · 2025 · {sum(MONTHLY)}"
            files.append((name, path, monthly))
            print(name, path.name, path.stat().st_size, "bytes", flush=True)
    if args.load:
        import_local(files)


if __name__ == "__main__":
    main()
