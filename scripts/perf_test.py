"""Load test of the demo API: N concurrent users repeatedly call the screens shown on the pitch.

Usage: python -I scripts/perf_test.py [base_url] [users] [rounds]
Prints p50 / p95 / max latency per endpoint and the error count. Uses only read endpoints.
"""

import json
import statistics
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000/api/v1"
USERS = int(sys.argv[2]) if len(sys.argv) > 2 else 10
ROUNDS = int(sys.argv[3]) if len(sys.argv) > 3 else 10
HEADERS = {"Authorization": "Bearer demo-officer", "User-Agent": "radar-perf-test"}


def get(path):
    start = time.perf_counter()
    try:
        with urllib.request.urlopen(urllib.request.Request(BASE + path, headers=HEADERS), timeout=30) as r:
            r.read()
            ok = r.status == 200
    except Exception:
        ok = False
    return path, (time.perf_counter() - start) * 1000, ok


def main():
    inbox = json.load(urllib.request.urlopen(urllib.request.Request(BASE + "/inbox?kind=request", headers=HEADERS)))
    item = inbox["items"][0]["id"]
    paths = [
        "/city/reports/summary",
        "/city/reports?problem=DZIURA&limit=50",
        "/city/clusters?limit=50",
        "/city/map/layers",
        "/city/map/layer/cycleway",
        "/city/map/layer/crossing?bbox=16.90,52.39,16.95,52.42",
        "/city/map/check?lat=52.4059&lon=16.9259&problem=ZASTAWIONY_CHODNIK",
        "/inbox?kind=defect",
        f"/inbox/{item}",
        f"/inbox/{item}/document.pdf",
    ]
    jobs = [p for _ in range(ROUNDS) for p in paths] * USERS
    started = time.perf_counter()
    with ThreadPoolExecutor(USERS) as pool:
        results = list(pool.map(get, jobs))
    wall = time.perf_counter() - started
    print(f"{USERS} równoległych użytkowników, {len(results)} żądań w {wall:.1f} s ({len(results) / wall:.0f} żądań/s)")
    print(f"{'endpoint':62} {'p50 ms':>7} {'p95 ms':>7} {'max ms':>7} {'błędy':>6}")
    for path in paths:
        times = sorted(t for p, t, _ in results if p == path)
        errors = sum(1 for p, _, ok in results if p == path and not ok)
        p95 = times[int(len(times) * 0.95) - 1]
        print(f"{path[:62]:62} {statistics.median(times):7.0f} {p95:7.0f} {times[-1]:7.0f} {errors:6}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
