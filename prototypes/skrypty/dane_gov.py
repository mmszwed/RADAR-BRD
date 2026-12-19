"""Narzędzie do oficjalnego API dane.gov.pl (https://api.dane.gov.pl/1.4).

Bez scrapowania i bez obchodzenia zabezpieczeń: API jest publiczne i przeznaczone dla programów.

Użycie:
  python dane_gov.py szukaj "rowery Poznań" [--ile 20]
  python dane_gov.py instytucja 27                # zbiory danej instytucji (27 = Komenda Główna Policji)
  python dane_gov.py zasoby 834 [--ile 200]       # pliki w zbiorze 834
  python dane_gov.py pobierz 834 --format csv --szukaj "2025" --do surowe/policja
  python dane_gov.py pobierz-zasob 1458531 --do surowe/policja

Każde pobranie dopisuje wpis do <katalog>/_zrodla.jsonl (skąd, kiedy, licencja).
"""
import argparse
import datetime as dt
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

API = "https://api.dane.gov.pl/1.4"
UA = "smart-city-poznan-hackathon/0.1 (open data client)"
LIMIT_MB = 200  # pliki większe pomijamy, chyba że --max-mb


def _get(url, retries=3):
    for i in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except Exception as e:  # noqa: BLE001
            if i == retries - 1:
                raise
            time.sleep(2 * (i + 1))


def _clean(t):
    return re.sub(r"<[^>]+>", "", t or "").strip()


def _all(url, ile):
    out, page = [], 1
    while len(out) < ile:
        sep = "&" if "?" in url else "?"
        d = _get(f"{url}{sep}per_page=100&page={page}")
        out += d.get("data", [])
        if not d.get("links", {}).get("next") or not d.get("data"):
            break
        page += 1
    return out[:ile]


def szukaj(q, ile):
    url = f"{API}/datasets?q={urllib.parse.quote(q)}&sort=relevance"
    for x in _all(url, ile):
        a = x["attributes"]
        inst = x["relationships"]["institution"]["links"]["related"].rsplit("/", 1)[-1]
        print(f"{x['id']:>6}  {_clean(a['title'])[:80]:80}  {','.join(a.get('formats') or []):18} {(a.get('modified') or '')[:10]}  [{inst[:40]}]")


def instytucja(iid, ile):
    for x in _all(f"{API}/institutions/{iid}/datasets", ile):
        a = x["attributes"]
        print(f"{x['id']:>6}  {_clean(a['title'])[:90]:90}  {','.join(a.get('formats') or [])}")


def _zasoby(ds, ile):
    return _all(f"{API}/datasets/{ds}/resources?sort=-data_date", ile)


def zasoby(ds, ile):
    for x in _zasoby(ds, ile):
        a = x["attributes"]
        print(f"{x['id']:>8}  {_clean(a['title'])[:85]:85}  {a.get('format') or '':6} {(a.get('data_date') or '')[:10]}  {a.get('file_size') or '?'} B")


def _pobierz_jeden(res, cel: Path, max_mb):
    a = res["attributes"]
    url = a.get("download_url") or a.get("file_url") or a.get("link")
    if not url:
        print(f"  pomijam {res['id']}: brak linku do pliku")
        return
    size = a.get("file_size") or 0
    if size and size > max_mb * 1024 * 1024:
        print(f"  pomijam {res['id']}: {size/1e6:.0f} MB > {max_mb} MB")
        return
    ext = (a.get("format") or "bin").lower()
    nazwa = re.sub(r"[^\w\-]+", "_", _clean(a["title"]))[:80].strip("_")
    plik = cel / f"{res['id']}_{nazwa}.{ext}"
    if plik.exists():
        print(f"  jest już: {plik.name}")
        return
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=300) as r, open(plik, "wb") as f:
        while chunk := r.read(1 << 16):
            f.write(chunk)
    with open(cel / "_zrodla.jsonl", "a", encoding="utf-8") as log:
        log.write(json.dumps({
            "plik": plik.name, "zasob_id": res["id"], "tytul": _clean(a["title"]),
            "url": url, "strona": f"https://dane.gov.pl/pl/dataset/resource/{res['id']}",
            "data_danych": a.get("data_date"), "pobrano": dt.datetime.now().isoformat(timespec="seconds"),
        }, ensure_ascii=False) + "\n")
    print(f"  OK {plik.name} ({plik.stat().st_size/1e3:.0f} kB)")
    time.sleep(0.5)  # grzecznie dla serwera


def pobierz(ds, fmt, fraza, cel, ile, max_mb):
    cel.mkdir(parents=True, exist_ok=True)
    for x in _zasoby(ds, ile):
        a = x["attributes"]
        if fmt and (a.get("format") or "").lower() != fmt.lower():
            continue
        if fraza and fraza.lower() not in _clean(a["title"]).lower():
            continue
        _pobierz_jeden(x, cel, max_mb)


def pobierz_zasob(rid, cel, max_mb):
    cel.mkdir(parents=True, exist_ok=True)
    _pobierz_jeden(_get(f"{API}/resources/{rid}")["data"], cel, max_mb)


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(dest="cmd", required=True)
    a = s.add_parser("szukaj"); a.add_argument("q"); a.add_argument("--ile", type=int, default=20)
    a = s.add_parser("instytucja"); a.add_argument("id"); a.add_argument("--ile", type=int, default=100)
    a = s.add_parser("zasoby"); a.add_argument("id"); a.add_argument("--ile", type=int, default=100)
    a = s.add_parser("pobierz"); a.add_argument("id"); a.add_argument("--format"); a.add_argument("--szukaj")
    a.add_argument("--do", default="surowe"); a.add_argument("--ile", type=int, default=500)
    a.add_argument("--max-mb", type=int, default=LIMIT_MB)
    a = s.add_parser("pobierz-zasob"); a.add_argument("id"); a.add_argument("--do", default="surowe")
    a.add_argument("--max-mb", type=int, default=LIMIT_MB)
    x = p.parse_args()
    if x.cmd == "szukaj": szukaj(x.q, x.ile)
    elif x.cmd == "instytucja": instytucja(x.id, x.ile)
    elif x.cmd == "zasoby": zasoby(x.id, x.ile)
    elif x.cmd == "pobierz": pobierz(x.id, x.format, x.szukaj, Path(x.do), x.ile, x.max_mb)
    elif x.cmd == "pobierz-zasob": pobierz_zasob(x.id, Path(x.do), x.max_mb)


if __name__ == "__main__":
    main()
