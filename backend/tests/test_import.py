from app.core import ROOT
from app.ingestion import parse_csv


def test_provided_fixture():
    rows, report = parse_csv((ROOT / "data/synthetic/sor_demo.csv").read_bytes(), {})
    assert (len(rows), report["unique_cases"]) == (5, 4)


def test_mapped_bom_multiline_errors():
    raw = '\ufeffID;NOTE;data_kontaktu\n1;"pierwsza\ndruga";2026-01-02\n2;;\n3;tekst;zła data'.encode()
    rows, r = parse_csv(raw, {"case_key": "ID", "text": "NOTE"})
    assert len(rows) == 1 and rows[0][2] == "pierwsza\ndruga"
    assert r["rows_invalid"] == 2


def test_explicit_report_metadata():
    rows, report = parse_csv(
        b"id_przypadku,tresc_notatki,typ_zrodla,modalnosc,status_opisu\n1,opis,radiology_report,XR,final",
        {},
    )
    assert rows[0][-3:] == ("radiology_report", "XR", "final") and report["rows_valid"] == 1
