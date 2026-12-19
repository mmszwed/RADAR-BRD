"""Pobiera i przycina dane z portalu poznan.pl/opendata do prototypes/dane_miejskie/.

Tylko biblioteka standardowa i oficjalne, publiczne adresy (bez scrapowania).

Użycie (z katalogu repo):
  python -I prototypes/skrypty/poznan_opendata.py            # wszystko
  python -I prototypes/skrypty/poznan_opendata.py --bez-pelnych   # bez pliku zgłoszeń 11 MB (tylko pochodne)

Wynik:
  zgloszenia_transportowe_2019_2026.csv  pełne zgłoszenia transportowe (NIE commitujemy, .gitignore)
  routing_zgloszen.csv                   podkategoria → jednostka, która obsługuje (z całej historii)
  hotspoty_zgloszen.csv                  komórki ok. 55 m z >= 10 zgłoszeniami tej samej podkategorii
  liczniki_rowerowe.csv, ulice_oficjalne.csv, osiedla.json, hop_and_go_poznan.geojson, _zrodla.jsonl
"""
import collections
import csv
import datetime as dt
import json
import re
import sys
import time
import urllib.request
from pathlib import Path

UA = "smart-city-poznan-hackathon/0.1"
OUT = Path(__file__).resolve().parents[1] / "dane_miejskie"
ZGLOSZENIA = "https://api1.smartcitypoznan.pl/uploads/files/ReportFiles/notification-stat.json"
MAPA = "https://www.poznan.pl/mim/public/plan/map_service.html?mtype={}&co={}"
ULICE = "https://www.poznan.pl/featureserver/featureserver.cgi/ulice/all.json"
HOPGO = ("https://www.poznan.pl/opendata/rest/download/file?datasetId=f05cae5b-146b-416f-a3f9-8b7e8b2928c6"
         "&resourceId=0c670015-259e-4921-8b86-b744141e399e&fileName=hop_and_go_poznan.geojson")

# Podkategorie uznane za transportowe (krok 1 filtra: sama kategoria aplikacji)
TRANSPORT = {
    ("Pojazdy", "nieprawidłowe parkowanie"), ("Drogi", "uszkodzony chodnik/ulica"),
    ("Drogi", "uszkodzony znak/sygnalizacja"), ("Drogi", "uszkodzone oświetlenie drogowe"),
    ("Drogi", "zieleń przyuliczna"), ("Inicjatywa", "drogi i chodniki"),
    ("Komunikacja miejska", "Przystanki i tory"), ("Komunikacja miejska", "Tablice i rozkład jazdy"),
    ("Komunikacja miejska", "Pętle, dworce i parkingi P&R"),
}


def pobierz(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=300) as r:
        dane = r.read()
    time.sleep(1)
    return json.loads(dane.decode("utf-8-sig"))


def zapisz_csv(nazwa, naglowek, wiersze):
    with open(OUT / nazwa, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(naglowek)
        w.writerows(wiersze)


def bez_numeru(adres):
    return re.sub(r"\s+\d+\w*(/\S*)?$", "", adres or "")


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    pelne = "--bez-pelnych" not in sys.argv
    OUT.mkdir(parents=True, exist_ok=True)
    teraz = dt.datetime.now().isoformat(timespec="seconds")
    zrodla = []

    # 1. Zgłoszenia Smart City
    d = pobierz(ZGLOSZENIA)
    zrodla.append({"plik": "zgloszenia/*", "url": ZGLOSZENIA, "zbior": "Zgłoszenia przesłane przez miejską aplikację Smart City Poznań"})
    wiersze = []
    for x in d:
        if (x["kategoria"], x["subkategoria"]) not in TRANSPORT:
            continue
        try:
            lat, lon = [round(float(v), 6) for v in x["wspolrzedne"].split(",")]
        except (ValueError, AttributeError):
            lat = lon = ""
        adres = re.sub(r",?\s*\d{2}-\d{3}.*$", "", x["adres"] or "").strip()
        wiersze.append([x["data"], x["kategoria"], x["subkategoria"], x["status"], x["obslugujacy"], x["osiedle"], adres, lat, lon, x["poparcie"]])
    if pelne:
        zapisz_csv("zgloszenia_transportowe_2019_2026.csv",
                   ["data", "kategoria", "subkategoria", "status", "obslugujacy", "osiedle", "adres", "lat", "lon", "poparcie"], wiersze)
    print(f"zgłoszenia: {len(d)} wszystkich, {len(wiersze)} transportowych")

    # 2. Routing: kto obsługuje którą podkategorię (z całego zbioru)
    r = collections.defaultdict(collections.Counter)
    for x in d:
        r[(x["kategoria"], x["subkategoria"])][x["obslugujacy"]] += 1
    rout = []
    for k, c in sorted(r.items(), key=lambda t: -sum(t[1].values())):
        n = sum(c.values())
        top, tn = c.most_common(1)[0]
        rout.append([k[0], k[1], n, top, round(100 * tn / n), ", ".join(f"{a} ({b})" for a, b in c.most_common(4)[1:])])
    zapisz_csv("routing_zgloszen.csv", ["kategoria", "subkategoria", "liczba", "glowny_adresat", "udzial_glownego_proc", "inni_adresaci"], rout)

    # 3. Hotspoty: komórki ok. 55 m, >= 10 zgłoszeń tej samej podkategorii (bez parkowania)
    g = collections.defaultdict(list)
    for w in wiersze:
        if w[2] == "nieprawidłowe parkowanie" or w[7] == "":
            continue
        g[(round(w[7] * 2000), round(w[8] * 1300), w[1], w[2])].append(w)
    hot = []
    for (_, _, k, s), L in g.items():
        if len(L) < 10:
            continue
        naj = lambda i: collections.Counter(z[i] for z in L).most_common(1)[0][0]  # noqa: E731
        hot.append([round(sum(z[7] for z in L) / len(L), 5), round(sum(z[8] for z in L) / len(L), 5), k, s, len(L),
                    sum(int(z[9] or 0) for z in L), collections.Counter(bez_numeru(z[6]) for z in L).most_common(1)[0][0],
                    naj(5), naj(4), min(z[0][:10] for z in L), max(z[0][:10] for z in L)])
    hot.sort(key=lambda z: -z[4])
    zapisz_csv("hotspoty_zgloszen.csv", ["lat", "lon", "kategoria", "subkategoria", "liczba_zgloszen", "suma_poparc", "adres",
                                         "osiedle", "glowny_adresat", "pierwsze", "ostatnie"], hot)
    print(f"hotspoty: {len(hot)}")

    # 4. Liczniki rowerowe (Eco-Counter)
    lic = pobierz(MAPA.format("cycling", "eco_counter"))["features"]
    zapisz_csv("liczniki_rowerowe.csv", ["id", "nazwa", "lon", "lat", "srednio_rowerow_na_dzien", "razem", "ostatni_dzien", "aktualizacja"],
               [[x["id"], x["properties"]["name"], *x["geometry"]["coordinates"], x["properties"]["stats_avg_day"],
                 x["properties"]["stats_total"], x["properties"]["stats_last_day"], x["properties"]["last_update"]] for x in lic])
    zrodla.append({"plik": "liczniki_rowerowe.csv", "url": MAPA.format("cycling", "eco_counter"), "zbior": "Dane z liczników rowerowych"})

    # 5. Ulice (same nazwy), osiedla, Hop&Go
    u = pobierz(ULICE)["features"]
    zapisz_csv("ulice_oficjalne.csv", ["pelna_nazwa", "prefiks", "nazwa"],
               sorted({(x["properties"]["a3"], x["properties"]["a4"], x["properties"]["a5"]) for x in u}))
    zrodla.append({"plik": "ulice_oficjalne.csv", "url": ULICE, "zbior": "Lista ulic"})
    (OUT / "osiedla.json").write_text(json.dumps(pobierz(MAPA.format("local_gov", "osiedla")), ensure_ascii=False), encoding="utf-8")
    zrodla.append({"plik": "osiedla.json", "url": MAPA.format("local_gov", "osiedla"), "zbior": "Osiedla"})
    (OUT / "hop_and_go_poznan.geojson").write_text(json.dumps(pobierz(HOPGO), ensure_ascii=False), encoding="utf-8")
    zrodla.append({"plik": "hop_and_go_poznan.geojson", "url": HOPGO, "zbior": "Wykaz punktów mikromobilności Hop & Go"})

    with open(OUT / "_zrodla.jsonl", "w", encoding="utf-8") as f:
        for z in zrodla:
            f.write(json.dumps({**z, "portal": "https://www.poznan.pl/opendata", "pobrano": teraz}, ensure_ascii=False) + "\n")
    print("gotowe:", OUT)


if __name__ == "__main__":
    main()
