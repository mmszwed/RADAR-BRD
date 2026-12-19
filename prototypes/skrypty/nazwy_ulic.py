"""Buduje gazeter reguł (prototypes/reguly/nazwy_poznan.json) z warstw OSM i oficjalnej listy ulic.

Wymaga wcześniej: osm_poznan.py ulice przystanki  oraz  poznan_opendata.py
Użycie: python -I prototypes/skrypty/nazwy_ulic.py
"""
import csv
import json
from pathlib import Path

P = Path(__file__).resolve().parents[1]
OSM = P / "dane_miejskie" / "osm"


def nazwy(plik):
    if not plik.exists():
        return set()
    d = json.load(open(plik, encoding="utf-8"))
    return {(f.get("properties") or {}).get("name", "").strip() for f in d["features"]} - {""}


ulice = nazwy(OSM / "ulice.geojson")
lista = P / "dane_miejskie" / "ulice_oficjalne.csv"
if lista.exists():
    ulice |= {r["nazwa"].strip() for r in csv.DictReader(open(lista, encoding="utf-8"), delimiter=";") if r["nazwa"].strip()}
przystanki = nazwy(OSM / "przystanki.geojson")
wynik = {"ulice": sorted(ulice), "przystanki": sorted(przystanki)}
(P / "reguly" / "nazwy_poznan.json").write_text(json.dumps(wynik, ensure_ascii=False, indent=0), encoding="utf-8")
print(f"ulice: {len(ulice)}, przystanki: {len(przystanki)}")
