"""Silnik regułowy: tekst → ustrukturyzowane pola, BEZ modelu językowego.

Dla każdej notatki/zgłoszenia zwraca pola + listę powodów, dla których warto dopytać LLM (`do_llm`).
LLM wołamy tylko, gdy `do_llm` nie jest puste – reszta przechodzi samym algorytmem.

Użycie:
  python silnik.py ocen               # ocena na zbiorach testowych (różni autorzy) + pokrycie na data/synthetic repo
  python silnik.py "tekst notatki"    # podgląd wyniku dla jednego tekstu
"""
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import slownik as S  # noqa: E402

TU = Path(__file__).resolve().parent
DANE = TU / "testy"
REPO_SYN = TU.parents[1] / "data" / "synthetic"
PL = str.maketrans("ąćęłńóśźżĄĆĘŁŃÓŚŹŻ", "acelnoszzACELNOSZZ")


def norm(t: str) -> str:
    """Małe litery, bez ogonków. Zachowuje długość, więc pozycje pasują do oryginału (cytaty!)."""
    return t.translate(PL).lower()


def _c(wzorce):
    return re.compile(r"(?<![a-z0-9])(?:" + "|".join(wzorce) + ")")


def _cd(d):
    return {k: _c(v) for k, v in d.items()}


NEG = re.compile(r"(?<![a-z])(?:" + "|".join(S.NEGACJE) + r")(?![a-z])")
NEG_STOP = re.compile(r"[.,;:!?\n]|(?<![a-z])(?:" + "|".join(S.KONIEC_NEGACJI) + r")(?![a-z])")
TRYB_S, TRYB_W = _cd(S.TRYB_SILNY), _cd(S.TRYB_SLABY)
DRUGA, MECH, PRZ, TYP, WAR = _cd(S.DRUGA_STRONA), _cd(S.MECHANIZM), _cd(S.PRZYCZYNY), _cd(S.TYP_MIEJSCA), _cd(S.WARUNKI)
KASK_T, KASK_N, ALK = _c(S.KASK_TAK), _c(S.KASK_NIE), _c(S.ALKOHOL_TAK)
CIEZ, SRED, LEK = _c(S.CIEZKI), _c(S.SREDNI), _c(S.LEKKI)
NIETR = _c(S.NIETRANSPORT)
PROB = {k: (typ, _c(w)) for k, (typ, w) in S.PROBLEMY.items()}
TRYB_Z, PILNE = _cd(S.TRYB_ZGLOSZENIA), _c(S.PILNE)


# ---------------------------------------------------------------- gazeter ulic Poznania
def _gazeter():
    """Rdzeń ostatniego słowa nazwy ulicy → nazwa. Dopasowanie tylko, gdy słowo w ORYGINALE zaczyna się wielką literą."""
    nazwy = json.load(open(TU / "nazwy_poznan.json", encoding="utf-8"))
    idx = {}
    for n in nazwy["ulice"] + nazwy["przystanki"]:
        slowa = [s for s in re.split(r"[\s\-./]+", n) if s]
        if not slowa:
            continue
        ost = norm(slowa[-1])
        if len(ost) < 4 or ost.isdigit():
            continue
        rdzen = ost[: max(4, len(ost) - 2)] if len(ost) >= 6 else ost
        klucz = (norm(slowa[-2]) + " " + rdzen) if len(slowa) >= 2 and len(slowa[-2]) >= 4 and slowa[-2][0].isupper() and n.lower().startswith(("świę", "swie", "wielk", "star", "now")) else rdzen
        idx.setdefault(klucz, n)
    # kilka nazw potocznych
    for k, v in {"kaponier": "rondo Kaponiera", "srodk": "rondo Śródka", "rataj": "rondo Rataje", "starolek": "rondo Starołęka",
                 "swiety marcin": "Święty Marcin", "sw. marcin": "Święty Marcin", "teatraln": "Most Teatralny", "dworcow": "Most Dworcowy",
                 "malt": "Malta", "cytadel": "Cytadela", "wartostrad": "Wartostrada"}.items():
        idx[k] = v
    klucze = sorted(idx, key=len, reverse=True)
    rx = re.compile(r"(?<![a-z])(" + "|".join(re.escape(k) for k in klucze) + r")[a-z]*")
    return idx, rx


GAZ, GAZ_RX = _gazeter()
CUE = re.compile(r"(ul\.|ulic\w*|al\.|alej\w*|rond\w*|mo(st|scie)\w*|przy|na|okolic\w*|skrzyzowani\w* z|os\.|osiedl\w*|plac\w*|pl\.|przystan\w*)\s*$")


def miejsce(tekst, n):
    for m in GAZ_RX.finditer(n):
        s = m.start()
        if not tekst[s].isupper():
            continue
        przed = n[max(0, s - 25):s]
        if CUE.search(przed) or "rond" in przed or m.group(1) in ("kaponier", "srodk", "rataj", "starolek", "teatraln", "dworcow", "malt", "cytadel", "wartostrad"):
            return GAZ[m.group(1)], (s, m.end())
    return "", None


# ---------------------------------------------------------------- pomocnicze
def zanegowane(n, start, okno=40):
    """Czy przed pozycją `start` (w tym samym fragmencie zdania) stoi negacja."""
    przed = n[max(0, start - okno):start]
    cut = list(NEG_STOP.finditer(przed))
    if cut:
        przed = przed[cut[-1].end():]
    return bool(NEG.search(przed))


POST_NEG = re.compile(r"\s*[:(]?\s*(neg\b|neg\.|nie\b|brak\b|-(?!\w)|\(-\)|0\b)")


def zanegowane_po(n, end):
    """Negacja zapisana PO słowie, np. 'LOC neg.', 'Kask: nie', 'złamanie (-)'."""
    return bool(POST_NEG.match(n[end:end + 10]))


def trafienia(rx, n, neg=True):
    """Pozycje dopasowań; z neg=True pomija zanegowane (przed lub po słowie)."""
    return [m for m in rx.finditer(n) if not (neg and (zanegowane(n, m.start()) or zanegowane_po(n, m.end())))]


def pierwszy(slownik_rx, n, neg=True):
    best = None
    for k, rx in slownik_rx.items():
        t = trafienia(rx, n, neg)
        if t and (best is None or t[0].start() < best[1]):
            best = (k, t[0].start(), t[0])
    return best


# ---------------------------------------------------------------- notatka SOR
def analizuj_notatke(tekst: str) -> dict:
    n = norm(tekst)
    w = {"do_llm": [], "dowody": {}}

    # tryb: najpierw konstrukcje silne (wg kolejności w tekście), potem słabe
    t = pierwszy(TRYB_S, n)
    if t is None:
        t = pierwszy(TRYB_W, n)
        if t:
            w["do_llm"].append("tryb_tylko_ze_slowa")
            if len({k for k, rx in TRYB_W.items() if trafienia(rx, n)}) > 2:
                w["do_llm"].append("tryb_niejednoznaczny")
    w["tryb"] = t[0] if t else "brak"
    if t:
        w["dowody"]["tryb"] = tekst[t[2].start():t[2].end()]

    # mechanizm (priorytet z kolejności słownika)
    w["mechanizm"] = "brak"
    for k, rx in MECH.items():
        h = trafienia(rx, n)
        if h:
            w["mechanizm"] = k
            w["dowody"]["mechanizm"] = tekst[h[0].start():h[0].end()]
            break
    slaby = "tryb_tylko_ze_slowa" in w["do_llm"]
    if (w["tryb"] == "brak" or (slaby and w["tryb"] in ("samochod", "rower", "tramwaj", "autobus", "motocykl"))) and w["mechanizm"] in ("potracenie", "potkniecie"):
        w["tryb"] = "pieszy"
        if slaby:
            w["do_llm"].remove("tryb_tylko_ze_slowa")
    if w["tryb"] in ("tramwaj", "autobus") and w["mechanizm"] in ("upadek", "brak"):
        w["mechanizm"] = "upadek_w_pojezdzie"

    # druga strona
    w["druga_strona"] = "brak"
    for k, rx in DRUGA.items():
        if k == w["tryb"]:
            continue
        if trafienia(rx, n):
            w["druga_strona"] = k
            break
    if w["druga_strona"] == "brak":  # zapasowo: inny pojazd wymieniony w tekście
        for k, rx in TRYB_W.items():
            # "szyna tramwajowa", "torowisko tramwajowe" to miejsce, nie drugi uczestnik
            h = [m for m in trafienia(rx, n) if not n.startswith("tramwajow", m.start())]
            if k != w["tryb"] and h:
                w["druga_strona"] = k
                break
    if w["mechanizm"] == "potracenie" and w["druga_strona"] == w["tryb"] == "rower":
        w["tryb"] = "pieszy"
    if w["mechanizm"] == "brak" and w["druga_strona"] in ("samochod", "tramwaj", "autobus", "rower", "hulajnoga", "motocykl"):
        w["mechanizm"] = "zderzenie"
    if w["druga_strona"] == "brak" and w["mechanizm"] == "potracenie":
        w["do_llm"].append("potracenie_bez_sprawcy")

    # przyczyny (max 2, wg pozycji w tekście)
    pr = []
    for k, rx in PRZ.items():
        h = trafienia(rx, n)
        if h:
            pr.append((h[0].start(), k, tekst[h[0].start():h[0].end()]))
    pr.sort()
    w["przyczyny"] = [k for _, k, _ in pr][:2]
    for _, k, cyt in pr[:2]:
        w["dowody"][k] = cyt
    if len(pr) > 2:
        w["do_llm"].append("wiele_przyczyn")

    # miejsce
    w["miejsce"], _ = miejsce(tekst, n)
    w["typ_miejsca"] = "brak"
    for k, rx in TYP.items():
        if trafienia(rx, n):
            w["typ_miejsca"] = k
            break

    if w["typ_miejsca"] == "brak" and w["miejsce"]:
        w["typ_miejsca"] = "jezdnia"
    w["warunki"] = [k for k, rx in WAR.items() if trafienia(rx, n)]
    kaski = list(re.finditer(r"(?<![a-z])(kask\w*|helmet)", n))
    if KASK_N.search(n) or any(zanegowane(n, m.start(), 20) or zanegowane_po(n, m.end()) for m in kaski):
        w["kask"] = "nie"
    else:
        w["kask"] = "tak" if kaski else "brak"
    a_all = list(ALK.finditer(n))
    w["alkohol"] = "brak" if not a_all else ("tak" if any(not zanegowane(n, m.start()) for m in a_all) else "nie")

    if trafienia(CIEZ, n):
        w["ciezkosc"] = "ciezki"
    elif trafienia(SRED, n):
        w["ciezkosc"] = "sredni"
    elif trafienia(LEK, n):
        w["ciezkosc"] = "lekki"
    else:
        w["ciezkosc"] = "lekki"  # brak opisu urazu: przyjmujemy lekki (nie wołamy LLM – to nie zmienia decyzji o infrastrukturze)

    if w["tryb"] == "brak":
        w["do_llm"].append("brak_trybu")
    if w["mechanizm"] == "brak":
        w["do_llm"].append("brak_mechanizmu")
    # tryb ze słowa (bez konstrukcji) wystarcza, jeśli nie ma konkurencji – nie wołamy LLM
    if "tryb_tylko_ze_slowa" in w["do_llm"] and "tryb_niejednoznaczny" not in w["do_llm"]:
        w["do_llm"].remove("tryb_tylko_ze_slowa")
    return w


# ---------------------------------------------------------------- zgłoszenie mieszkańca
def analizuj_zgloszenie(tekst: str, kategoria: str = "") -> dict:
    n = norm(tekst)
    w = {"do_llm": [], "dowody": {}}
    traf = []
    for k, (typ, rx) in PROB.items():
        h = trafienia(rx, n, neg=False)
        if h:
            traf.append((k, typ, h[0]))
    nietr = trafienia(NIETR, n, neg=False)
    if traf:
        k, typ, m = traf[0]
        w["transportowe"], w["problem"], w["typ"] = True, k, typ
        w["dowody"]["problem"] = tekst[m.start():m.end()]
        if nietr and len(traf) == 1 and k in ("ZNAK", "PRZYSTANEK", "OSWIETLENIE"):
            w["do_llm"].append("mieszany_temat")
    else:
        transport_slowa = any(rx.search(n) for rx in TRYB_Z.values())
        w["transportowe"], w["problem"], w["typ"] = False, "INNE", "inne"
        if transport_slowa and not nietr:
            w["do_llm"].append("slowa_transportowe_bez_problemu")
    w["tryb"] = "brak"
    if w["transportowe"]:
        tr = [(rx.search(n).start(), k) for k, rx in TRYB_Z.items() if rx.search(n)]
        w["tryb"] = min(tr)[1] if tr else "ogolny"
    w["miejsce"], _ = miejsce(tekst, n)
    w["pilne"] = bool(PILNE.search(n)) or tekst.count("!") >= 3
    return w


# ---------------------------------------------------------------- ocena
def _miejsce_zgodne(a, b):
    a, b = norm(a), norm(b)
    if not a and not b:
        return True
    if not a or not b:
        return False
    ka = [s[:5] for s in re.split(r"\W+", a) if len(s) >= 4]
    kb = [s[:5] for s in re.split(r"\W+", b) if len(s) >= 4]
    return bool(set(ka) & set(kb))


def ocen():
    sys.stdout.reconfigure(encoding="utf-8")
    raport = {}

    # 1) notatki SOR różnych autorów
    sor = [json.loads(l) for l in open(DANE / "test_autorzy_sor.jsonl", encoding="utf-8") if l.strip()]
    pola = ["tryb", "druga_strona", "mechanizm", "typ_miejsca", "kask", "alkohol", "ciezkosc"]
    ok, styl_ok, bledy = Counter(), defaultdict(Counter), defaultdict(list)
    prz_tp = prz_fp = prz_fn = 0
    war_ok = mie_ok = do_llm = 0
    for r in sor:
        w, e = analizuj_notatke(r["tekst"]), r["etykiety"]
        for p in pola:
            if w[p] == e[p]:
                ok[p] += 1; styl_ok[r["styl"]][p] += 1
            else:
                bledy[p].append((r["id"], e[p], w[p]))
        a, b = set(w["przyczyny"]), set(e["przyczyny"])
        prz_tp += len(a & b); prz_fp += len(a - b); prz_fn += len(b - a)
        if not (a ^ b): styl_ok[r["styl"]]["przyczyny"] += 1
        else: bledy["przyczyny"].append((r["id"], sorted(b), sorted(a)))
        war_ok += set(w["warunki"]) == set(e["warunki"])
        mok = _miejsce_zgodne(w["miejsce"], e["miejsce"]); mie_ok += mok
        if not mok: bledy["miejsce"].append((r["id"], e["miejsce"], w["miejsce"]))
        do_llm += bool(w["do_llm"])
    N = len(sor)
    print(f"\n=== NOTATKI SOR, różni autorzy (n={N}) – trafność pól ===")
    for p in pola:
        print(f"  {p:14} {100 * ok[p] / N:5.1f}%")
    prec = prz_tp / max(1, prz_tp + prz_fp); rec = prz_tp / max(1, prz_tp + prz_fn)
    print(f"  {'przyczyny':14} precyzja {100 * prec:.1f}%, czułość {100 * rec:.1f}%")
    print(f"  {'miejsce':14} {100 * mie_ok / N:5.1f}%")
    print(f"  {'warunki':14} {100 * war_ok / N:5.1f}%")
    print(f"  → oznaczone do LLM: {do_llm}/{N} ({100 * do_llm / N:.0f}%); bez AI: {100 - 100 * do_llm / N:.0f}%")
    print("  Trafność trybu+mechanizmu wg stylu pisania:")
    for s, c in sorted(styl_ok.items()):
        n_s = sum(1 for r in sor if r["styl"] == s)
        print(f"    {s:20} tryb {100 * c['tryb'] / n_s:4.0f}%  mechanizm {100 * c['mechanizm'] / n_s:4.0f}%  przyczyny {100 * c['przyczyny'] / n_s:4.0f}%  ciężkość {100 * c['ciezkosc'] / n_s:4.0f}%")
    raport["sor"] = {"n": N, **{p: round(100 * ok[p] / N, 1) for p in pola}, "przyczyny_precyzja": round(100 * prec, 1),
                     "przyczyny_czulosc": round(100 * rec, 1), "miejsce": round(100 * mie_ok / N, 1), "do_llm_proc": round(100 * do_llm / N)}

    # 2) zgłoszenia mieszkańców
    zg = [json.loads(l) for l in open(DANE / "test_autorzy_zgloszenia.jsonl", encoding="utf-8") if l.strip()]
    tp = fp = fn = tn = 0; prob_ok = typ_ok = mie = llm = 0
    for r in zg:
        w, e = analizuj_zgloszenie(r["tekst"], r.get("kategoria_aplikacji", "")), r["etykiety"]
        if w["transportowe"] and e["transportowe"]: tp += 1
        elif w["transportowe"]: fp += 1; bledy["filtr_fp"].append((r["id"], r["tekst"][:70]))
        elif e["transportowe"]: fn += 1; bledy["filtr_fn"].append((r["id"], r["tekst"][:70]))
        else: tn += 1
        if e["transportowe"]:
            prob_ok += w["problem"] == e["problem"]
            if w["problem"] != e["problem"]: bledy["problem"].append((r["id"], e["problem"], w["problem"]))
            typ_ok += w["typ"] == e["typ"]
        mie += _miejsce_zgodne(w["miejsce"], e["miejsce"])
        llm += bool(w["do_llm"])
    M, T = len(zg), tp + fn
    print(f"\n=== ZGŁOSZENIA, różni autorzy (n={M}) ===")
    print(f"  filtr transportowy: trafność {100 * (tp + tn) / M:.1f}%  (precyzja {100 * tp / max(1, tp + fp):.1f}%, czułość {100 * tp / max(1, T):.1f}%)")
    print(f"  kod problemu (wśród transportowych): {100 * prob_ok / T:.1f}%   typ usterka/zagrożenie: {100 * typ_ok / T:.1f}%")
    print(f"  miejsce: {100 * mie / M:.1f}%   → do LLM: {llm}/{M} ({100 * llm / M:.0f}%)")
    raport["zgloszenia"] = {"n": M, "filtr_trafnosc": round(100 * (tp + tn) / M, 1), "filtr_precyzja": round(100 * tp / max(1, tp + fp), 1),
                            "filtr_czulosc": round(100 * tp / max(1, T), 1), "problem": round(100 * prob_ok / T, 1), "do_llm_proc": round(100 * llm / M)}

    # 3) syntetyczne CSV z repo (data/synthetic) – tylko pokrycie: ile notatek klinicznych idzie do LLM
    import csv
    for plik in sorted(REPO_SYN.glob("sor_*.csv")):
        wiersze = list(csv.DictReader(open(plik, encoding="utf-8-sig")))
        if not wiersze or "tresc_notatki" not in wiersze[0]:
            continue
        syn = [x["tresc_notatki"] for x in wiersze if x.get("typ_zrodla", "clinical_note") in ("", "clinical_note")]
        unik = {t: bool(analizuj_notatke(t)["do_llm"]) for t in set(syn)}
        s_llm = sum(unik[t] for t in syn)
        print(f"\n=== {plik.name}: {len(syn)} notatek klinicznych ({len(unik)} różnych tekstów) → do LLM: {100 * s_llm / max(1, len(syn)):.0f}% ===")
        raport[f"{plik.stem}_do_llm_proc"] = round(100 * s_llm / max(1, len(syn)))

    json.dump({"wyniki": raport, "bledy": {k: v[:25] for k, v in bledy.items()}}, open(TU / "wynik_oceny.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("\nSzczegóły błędów: prototypes/reguly/wynik_oceny.json")


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "ocen":
        ocen()
    elif len(sys.argv) > 1:
        sys.stdout.reconfigure(encoding="utf-8")
        print(json.dumps(analizuj_notatke(" ".join(sys.argv[1:])), ensure_ascii=False, indent=1))
