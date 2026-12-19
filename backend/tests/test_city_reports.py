import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.city_reports import SOURCE_FILE, classify, prepare
from app.main import app

CSV = """data;kategoria;subkategoria;status;obslugujacy;osiedle;adres;lat;lon;poparcie
2024-05-01 10:00:00;Drogi;uszkodzony chodnik/ulica;4;ZDM;Wilda;Głogowska 12;52.39;16.90;3
2024-05-01 10:00:00;Drogi;uszkodzony chodnik/ulica;4;ZDM;Wilda;Głogowska 12;52.39;16.90;3
2024-05-02 11:00:00;Czystość;drobne odpady;4;ZZM;Wilda;Głogowska 14;52.39;16.90;0
2024-05-03 12:00:00;Drogi;zieleń przyuliczna;2;ZDM;Jeżyce;Dąbrowskiego;99;99;0
"""


def test_category_filter_explains_decision():
    decision, code, kind, reason, problem_reason, evidence = classify(
        "Drogi", "uszkodzony znak/sygnalizacja"
    )
    assert (decision, code, kind) == ("transport", "ZNAK", "usterka")
    assert "Drogi / uszkodzony znak/sygnalizacja" in reason and evidence is None
    assert classify("Czystość", "drobne odpady")[0] == "other"
    assert classify("Drogi", "zieleń przyuliczna")[0] == "uncertain"
    assert classify("Nowa", "kategoria")[0] == "uncertain"


def test_text_overrides_category_with_quote():
    decision, code, _, reason, _, evidence = classify(
        "Czystość", "inne", "Sygnalizacja na skrzyżowaniu nie działa od rana, piesi przechodzą na czerwonym"
    )
    assert decision == "uncertain" and code == "SYGNALIZACJA_AWARIA" and evidence
    assert (
        evidence.lower() in "sygnalizacja na skrzyżowaniu nie działa od rana, piesi przechodzą na czerwonym"
    )


def test_prepare_collapses_identical_rows_and_drops_points_outside_poznan():
    reports, read = prepare(CSV.encode())
    assert read == 4 and len(reports) == 3
    first = reports[0]
    assert first["rows"] == 2 and first["decision"] == "transport" and first["code"] == "DZIURA"
    assert reports[2]["lat"] is None and reports[2]["decision"] == "uncertain"


@pytest.mark.skipif(os.getenv("RADAR_TEST_DB") != "1", reason="requires migrated PostGIS test database")
def test_city_reports_import_summary_and_access(monkeypatch, tmp_path):
    rows = [CSV.splitlines()[0]]
    for i in range(12):  # 12 pavement reports 20 m apart, a month apart: a cluster, no duplicates
        lat = 52.40 + i * 0.00018
        rows.append(
            f"2024-{i + 1:02d}-01 08:00:00;Drogi;uszkodzony chodnik/ulica;4;ZDM;Wilda;Testowa;{lat:.6f};16.95;1"
        )
    rows.append("2024-01-02 08:00:00;Drogi;uszkodzony chodnik/ulica;4;ZDM;Wilda;Testowa;52.400010;16.95;0")
    path = Path(tmp_path) / "z.csv"
    path.write_text("\n".join(rows), encoding="utf-8")
    monkeypatch.setattr("app.city_reports.SOURCE_FILE", path)
    analyst = TestClient(app, headers={"Authorization": "Bearer demo-analyst"})
    result = analyst.post("/api/v1/city/reports/import").json()
    assert result["rows_imported"] >= 13 and result["duplicates"] >= 1 and result["clusters"] >= 1
    summary = analyst.get("/api/v1/city/reports/summary").json()
    assert summary["sources"][0]["url"].startswith("https://") and summary["rules"]["duplicate"]
    dup = analyst.get("/api/v1/city/reports", params={"problem": "DZIURA", "limit": 200}).json()["items"]
    assert any(r["duplicate_reason"] for r in dup) and all(r["transport_reason"] for r in dup)
    assert analyst.get("/api/v1/city/clusters").json()["items"][0]["report_count"] >= 10
    officer = TestClient(app, headers={"Authorization": "Bearer demo-officer"})
    assert officer.get("/api/v1/city/reports/summary").status_code == 200
    assert officer.post("/api/v1/city/reports/import").status_code == 403


def test_bundled_public_file_is_present():
    assert SOURCE_FILE.name == "zgloszenia_2019_2026.csv"
