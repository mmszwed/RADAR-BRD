"""Load the supplied synthetic sample through the same HTTP API as the UI."""

import time

import httpx

from app.core import MODE


def main():
    if MODE != "mock":
        raise SystemExit("Ten seed jest przeznaczony dla LLM_MODE=mock.")
    with httpx.Client(
        base_url="http://127.0.0.1:8000/api/v1/", headers={"Authorization": "Bearer demo-analyst"}
    ) as api:
        result = api.post("demo/import").raise_for_status().json()
        for _ in range(120):
            job = api.get("jobs/" + result["job_id"]).raise_for_status().json()
            if job["status"] == "succeeded":
                break
            if job["status"] in ("failed", "cancelled"):
                raise SystemExit(job["last_error_code"])
            time.sleep(0.5)
        else:
            raise SystemExit("JOB_TIMEOUT")
        scope = {"dataset_id": result["dataset_id"]}
        problems = api.post("problems/recompute", params=scope).raise_for_status().json()
        summary = api.get("analytics/summary", params=scope).raise_for_status().json()
        print(
            f"Próbka SOR · przypadki: {summary['case_count']}, ze znaną lokalizacją: {summary['confirmed_location_count']}, grupy problemów: {problems['total']}."
        )


if __name__ == "__main__":
    main()
