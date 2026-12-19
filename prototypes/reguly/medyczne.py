"""Reguły medyczne: urazy (typ, okolica, strona, pewność, badanie), wiek, hospitalizacja, operacja.

Tylko biblioteka standardowa. Wzorce w slownik_medyczny.py (tekst bez ogonków, małe litery).
Wynik zawiera pozycje w oryginale, więc cytat dowodu jest zawsze dosłownym fragmentem notatki.
Zasada: lepiej nie wpisać niczego (i oznaczyć lukę dla LLM) niż wpisać zgadnięte ustalenie.
"""
import re

if __package__:
    from . import slownik_medyczny as M
else:  # uruchomienie jako skrypt
    import sys as _sys
    from pathlib import Path as _P

    _sys.path.insert(0, str(_P(__file__).resolve().parent))
    import slownik_medyczny as M

PL = str.maketrans("ąćęłńóśźżĄĆĘŁŃÓŚŹŻ", "acelnoszzACELNOSZZ")


def norm(t: str) -> str:
    return t.translate(PL).lower()


def _c(wzorce):
    return re.compile(r"(?<![a-z0-9])(?:" + "|".join(wzorce) + ")")


TYP = {k: _c(v) for k, v in M.URAZ_TYP.items()}
OKOLICA = {k: _c(v) for k, v in M.OKOLICA.items()}
STRONA = {k: _c(v) for k, v in M.STRONA.items()}
PODEJRZ = _c(M.PODEJRZENIE)
WYKL_PRZED = _c(M.WYKLUCZENIE_PRZED)
WYKL_PO = re.compile(r"\s*[:=]?\s*(?:" + "|".join(M.WYKLUCZENIE_PO) + ")")
BEZ_ZMIAN = _c(M.BEZ_ZMIAN_KOSTNYCH)
BADANIE = {k: _c(v) for k, v in M.BADANIE.items()}
HOSP_TAK, HOSP_NIE = _c(M.HOSPITALIZACJA_TAK), _c(M.HOSPITALIZACJA_NIE)
OPER_TAK, OPER_NIE = _c(M.OPERACJA_TAK), _c(M.OPERACJA_NIE)
WIEK = [re.compile(w) for w in M.WIEK]
DZIECKO = _c(M.DZIECKO)
BEZ_URAZOW = _c(M.BEZ_URAZOW)
# Rdzenie, po których widać, że zdanie mówi o rozpoznaniu albo dalszym leczeniu (wykrywanie luk dla LLM).
ROZPOZNANIE = re.compile(r"(?<![a-z])(?:uraz\w*|rozpozn\w*|obrazen\w*|diagnoz\w*|" + "|".join(
    w for ws in M.URAZ_TYP.values() for w in ws) + ")")
LECZENIE = re.compile(r"(?<![a-z])(?:oddzia\w*|hospital\w*|operac\w*|zabieg\w*|wypis\w*|oit|oiom|szpital\w*)")

# Granice zdania: ; ! ? nowa linia, kropka + spacja + wielka litera/cyfra (w oryginale) lub kropka na końcu.
# Kandydaci na koniec zdania; kropka po krótkim skrócie („nadg.”, „stł.”, „k.”, „L.”) nie kończy zdania.
GRANICA = re.compile(r"[;!?\n]|\.(?=\s+[A-ZĄĆĘŁŃÓŚŹŻ0-9])|\.\s*$|\s/\s|\s-\s(?=[A-ZĄĆĘŁŃÓŚŹŻ])")
SLOWO_PRZED = re.compile(r"(\w+)$")


def _koniec(tekst, m):
    if not m.group(0).startswith(".") or m.group(0).strip() != "." or m.end() == len(tekst):
        return True
    slowo = SLOWO_PRZED.search(tekst, 0, m.start())
    return not slowo or slowo.group(1)[-1].isdigit() or len(slowo.group(1)) >= 5


# Granice zasięgu przeczenia wewnątrz zdania.
KLAUZULA = re.compile(r",|\s(?:ale|jednak|natomiast|lecz)\s|(?<!nie)\s(?:stwierdzono|rozpoznano|widoczne|widoczny|uwidoczniono)\s")
# Same wielkie litery L/P (w oryginale) jako strona ciała: „kolana L”, „łokcia P”.
LP = re.compile(r"(?<![A-Za-z0-9.])([LP])(?![A-Za-z0-9])")
WIEK_PASMA = [(17, "0-17"), (29, "18-29"), (39, "30-39"), (49, "40-49"), (64, "50-64"), (130, "65+")]


def zdania(tekst):
    """(start, end) zdań w tekście; end bez znaku końca."""
    out, pos = [], 0
    for m in GRANICA.finditer(tekst):
        if not _koniec(tekst, m):
            continue
        if m.start() > pos:
            out.append((pos, m.start()))
        pos = m.end()
    if pos < len(tekst):
        out.append((pos, len(tekst)))
    return [(s, e) for s, e in out if tekst[s:e].strip()]


def _cytat(tekst, s, e):
    """Krótki dosłowny cytat: zdanie (z kropką, jeśli jest) albo jego fragment."""
    while s < e and tekst[s].isspace():
        s += 1
    while e > s and tekst[e - 1].isspace():
        e -= 1
    if e < len(tekst) and tekst[e] == "." and e - s < 160:
        e += 1
    return tekst[s:e]


def _najblizsze(slownik, n, a, b, kotwica):
    """Klucz i dopasowanie najbliższe pozycji kotwica w przedziale [a, b)."""
    best = None
    for k, rx in slownik.items():
        for m in rx.finditer(n, a, b):
            d = abs(m.start() - kotwica)
            if best is None or d < best[0]:
                best = (d, k, m)
    return best


def _asercja(n, zs, zk, ts, te, klauzula_s):
    przed = n[klauzula_s:ts]
    if WYKL_PO.match(n, te) and WYKL_PO.match(n, te).end() <= zk:
        return "excluded"
    if WYKL_PRZED.search(przed[-45:]):
        return "excluded"
    if PODEJRZ.search(przed[-35:]) or n[te:te + 3].strip().startswith("?"):
        return "suspected"
    return "confirmed"


def _okolice(n, a, b, ts):
    """Okolice ciała w klauzuli: najpierw po typie urazu, potem przed nim."""
    found = []
    for k, rx in OKOLICA.items():
        for m in rx.finditer(n, a, b):
            if not any(m.start() < f[2] and f[1] < m.end() for f in found):  # nie nakładaj (bardziej szczegółowe wcześniej)
                found.append((k, m.start(), m.end()))
    po = sorted([f for f in found if f[1] >= ts], key=lambda f: f[1])
    return po or sorted([f for f in found if f[1] < ts], key=lambda f: -f[1])[:1]


def _strona(n, s, e, a, b, tekst=None):
    best = None
    if tekst is not None:
        for m in LP.finditer(tekst, max(a, s - 12), min(b, e + 22)):
            d = m.start() - e if m.start() >= e else (s - m.end()) * 2
            if best is None or d < best[0]:
                best = (d, "left" if m.group(1) == "L" else "right")
    for k, rx in STRONA.items():
        for m in rx.finditer(n, max(a, s - 12), min(b, e + 22)):
            d = m.start() - e if m.start() >= e else (s - m.end()) * 2  # preferuj stronę po okolicy
            if best is None or d < best[0]:
                best = (d, k)
    return best[1] if best else "unknown"


DOKLADNIEJ = {("upper_limb", "wrist"), ("upper_limb", "hand"), ("lower_limb", "knee"), ("lower_limb", "ankle"),
              ("lower_limb", "foot")}
BOK_PO = re.compile(r"\s*(?:lew\w*|praw\w*|l|p|sin\w*\.?|dex\w*\.?|obustronn\w*)(?![a-z])")


def _strona_zdania(n, tekst, a, b):
    """Strona, jeśli w zdaniu wymieniono dokładnie jedną."""
    strony = {k for k, rx in STRONA.items() if rx.search(n, a, b)}
    strony |= {"left" if m.group(1) == "L" else "right" for m in LP.finditer(tekst, a, b)}
    return strony.pop() if len(strony) == 1 else None


def _modalnosc(n, a, b, domyslna):
    hit = _najblizsze(BADANIE, n, a, b, a)
    return hit[1] if hit else domyslna


def analizuj(tekst: str, source_type: str = "clinical_note") -> dict:
    """Ustalenia medyczne jednej notatki z pozycjami i lukami."""
    n = norm(tekst)
    wynik = {"findings": [], "wiek": None, "hospitalizacja": None, "operacja": None, "luki": set()}
    # Notatka radiologiczna z jednym rodzajem badania: modalność dla całej notatki.
    rodzaje = {k for k, rx in BADANIE.items() if rx.search(n)}
    domyslna = next(iter(rodzaje)) if source_type == "radiology_report" and len(rodzaje) == 1 else "unknown"
    okolica_notatki, strona_notatki = [], "unknown"
    if source_type == "radiology_report":
        hit = _najblizsze(OKOLICA, n, 0, len(n), 0)
        okolica_notatki = [(hit[1], hit[2].start(), hit[2].end())] if hit else []
        strona_notatki = _strona_zdania(n, tekst, 0, len(n)) or "unknown"
    for zs, zk in zdania(tekst):
        mialo = len(wynik["findings"])
        granice = [zs] + [m.end() for m in KLAUZULA.finditer(n, zs, zk)] + [zk]
        modal = _modalnosc(n, zs, zk, domyslna)
        typy = []
        for k, rx in TYP.items():
            for m in rx.finditer(n, zs, zk):
                if not any(m.start() < t[3] and t[2] < m.end() for t in typy):
                    typy.append((k, m, m.start(), m.end()))
        typy.sort(key=lambda t: t[2])
        for i, (k, m, ts, te) in enumerate(typy):
            ks = max(g for g in granice if g <= ts)
            kk = min([g for g in granice if g > te] + [zk])
            nastepny = typy[i + 1][2] if i + 1 < len(typy) else zk
            okolice = _okolice(n, ks, min(kk if kk > te else zk, nastepny) if nastepny > te else kk, ts)
            if not okolice:  # okolica gdzie indziej w zdaniu, a w opisie badania: okolica badania
                hit = _najblizsze(OKOLICA, n, zs, zk, ts)
                okolice = [(hit[1], hit[2].start(), hit[2].end())] if hit else list(okolica_notatki)
            asercja = _asercja(n, zs, zk, ts, te, ks)
            if k == "head_injury":
                okolice = [("head", ts, te)]
            if not okolice:
                if asercja != "excluded":  # rozpoznanie bez okolicy oddajemy LLM
                    wynik["luki"].add("injury_findings")
                    continue
                okolice = [("unknown", ts, te)]  # „Nie stwierdzono złamania.” to też informacja
            for region, rs, re_ in okolice:
                # „RTG nadgarstka: złamanie kości promieniowej” — okolica badania jest dokładniejsza niż „kończyna”.
                if okolica_notatki and (region, okolica_notatki[0][0]) in DOKLADNIEJ:
                    region = okolica_notatki[0][0]
                strona = _strona(n, rs, re_, ks, kk, tekst)
                if strona == "unknown":
                    strona = _strona_zdania(n, tekst, zs, zk) or strona_notatki
                koniec = max(te, re_) if re_ <= (kk if kk > te else zk) else te
                bok = BOK_PO.match(n, koniec, kk if kk > te else zk)
                koniec = bok.end() if bok else koniec
                wynik["findings"].append({
                    "injury_type": k, "body_region": region, "assertion": asercja, "laterality": strona,
                    "modality": modal, "quote": _cytat(tekst, min(ks, rs), koniec),
                })
        # „RTG nadgarstka bez zmian kostnych” → złamanie wykluczone w tej okolicy.
        for m in BEZ_ZMIAN.finditer(n, zs, zk):
            hit = _najblizsze(OKOLICA, n, zs, zk, m.start())
            region = hit[1] if hit else "unknown"
            strona = _strona(n, hit[2].start(), hit[2].end(), zs, zk, tekst) if hit else "unknown"
            wynik["findings"].append({
                "injury_type": "fracture", "body_region": region, "assertion": "excluded", "laterality": strona,
                "modality": modal, "quote": _cytat(tekst, zs, zk),
            })
        # Luka: zdanie mówi o rozpoznaniu, a reguły nic z niego nie wyciągnęły.
        if len(wynik["findings"]) == mialo and "injury_findings" not in wynik["luki"] and ROZPOZNANIE.search(n, zs, zk) and not BEZ_URAZOW.search(n, zs, zk):
            wynik["luki"].add("injury_findings")
    # Unikalne ustalenia (ten sam typ, okolica, strona i pewność).
    seen, uniq = set(), []
    for f in wynik["findings"]:
        key = (f["injury_type"], f["body_region"], f["laterality"], f["assertion"])
        if key not in seen:
            seen.add(key)
            uniq.append(f)
    # Ogólne „bez złamania” jest zbędne, gdy to samo wykluczenie ma już okolicę.
    wynik["findings"] = [
        f for f in uniq
        if f["body_region"] != "unknown" or not any(
            g["body_region"] != "unknown" and (g["injury_type"], g["assertion"]) == (f["injury_type"], f["assertion"])
            for g in uniq)
    ]

    # Wiek
    for rx in WIEK:
        m = rx.search(n)
        if m:
            lat = int(m.group("lat"))
            if 0 < lat < 120:
                wynik["wiek"] = (next(p for g, p in WIEK_PASMA if lat <= g), tekst[m.start():m.end()])
                break
    if not wynik["wiek"]:
        m = DZIECKO.search(n)
        if m:
            wynik["wiek"] = ("0-17", tekst[m.start():m.end()])
        elif re.search(r"(?<![a-z])(lat|letn\w*|l\.|wiek\w*|r\.z\.)", n) and re.search(r"\d", n):
            wynik["luki"].add("age_band")

    # Hospitalizacja i operacja: przeczenia są w listach *_NIE; sprzeczność → luka.
    for pole, tak, nie in (("hospitalizacja", HOSP_TAK, HOSP_NIE), ("operacja", OPER_TAK, OPER_NIE)):
        mn, mt = nie.search(n), tak.search(n)
        if mn and mt and not (mt.start() <= mn.start() < mt.end() or mn.start() <= mt.start() < mn.end()):
            wynik["luki"].add("outcome")
        elif mn:
            wynik[pole] = ("no", tekst[mn.start():mn.end()])
        elif mt:
            wynik[pole] = ("yes", tekst[mt.start():mt.end()])
    if not (wynik["hospitalizacja"] or wynik["operacja"]) and LECZENIE.search(n):
        wynik["luki"].add("outcome")
    return wynik


if __name__ == "__main__":
    import json
    import sys

    sys.stdout.reconfigure(encoding="utf-8")
    w = analizuj(" ".join(sys.argv[1:]) or "Pac. l. 34. RTG nadg. P: złamanie dalszej nasady k. promieniowej. Nie stwierdzono zwichnięcia. Gips, do domu.")
    w["luki"] = sorted(w["luki"])
    print(json.dumps(w, ensure_ascii=False, indent=1))
