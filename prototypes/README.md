# Prototypy v3: słownik reguł, dane miejskie, zbiory testowe

Ten folder to **prototyp poza aplikacją**, bez zależności od backendu, bazy i klucza PCSS. Wymaga tylko Pythona 3.10+ i biblioteki standardowej. Nie jest objęty Ruffem ani pytestem backendu. Worker importuje ten sam silnik przez adapter `backend/app/rules.py`; opis w [docs/04_LLM.md](../docs/04_LLM.md), sekcja „Etap 0”.

Pomysł: najpierw słownik i reguły (darmowe, natychmiastowe i powtarzalne), a Bielik tylko dla przypadków, które reguły oznaczą jako niepewne.

## Struktura

```
prototypes/
├── reguly/
│   ├── slownik.py          ← SŁOWNIK: wszystkie wzorce (regex na tekście bez ogonków)
│   ├── silnik.py           ← ALGORYTM: tekst → pola + cytat dowodu + powody do LLM; ocena trafności
│   ├── nazwy_poznan.json   ← gazeter: 2 434 ulice i 732 przystanki (OSM)
│   └── testy/
│       ├── test_autorzy_sor.jsonl         ← 100 notatek SOR, 10 stylów autorów, z etykietami
│       └── test_autorzy_zgloszenia.jsonl  ← 120 zgłoszeń mieszkańców, z etykietami
├── dane_miejskie/
│   ├── routing_zgloszen.csv        ← podkategoria Smart City → jednostka (z 125 tys. zgłoszeń)
│   ├── hotspoty_zgloszen.csv       ← 435 miejsc (ok. 55 m) z ≥10 zgłoszeniami tego samego typu
│   ├── liczniki_rowerowe.csv       ← 38 liczników, średnio rowerów/dzień (ekspozycja)
│   ├── ulice_oficjalne.csv         ← 2 514 oficjalnych nazw ulic
│   ├── osiedla.json                ← granice 42 osiedli (GeoJSON)
│   ├── hop_and_go_poznan.geojson   ← punkty zwrotu hulajnóg i rowerów
│   └── osm/                        ← 9 warstw do kontroli „czy już istnieje”
└── skrypty/
    ├── poznan_opendata.py   ← odtwarza dane_miejskie/ z portalu poznan.pl/opendata
    ├── osm_poznan.py        ← odtwarza dane_miejskie/osm/ z Overpass API
    ├── nazwy_ulic.py        ← buduje nazwy_poznan.json z OSM i listy ulic
    └── dane_gov.py          ← CLI do API dane.gov.pl (policja, PSP, MZ, NFZ)
```

## Uruchomienie

Polecenia uruchamiaj z katalogu repo:

```sh
python3 -I prototypes/reguly/silnik.py ocen
python3 -I prototypes/reguly/silnik.py "Pac. l. 34, upadek z roweru, koło w szynie, ul. Głogowska. Kask: nie."
```

`ocen` liczy trafność per pole na obu zbiorach testowych i odsetek przypadków kierowanych do LLM. Liczy też, jaka część notatek klinicznych z `data/synthetic/sor_*.csv` trafiłaby do LLM. Szczegóły błędów zapisuje w `reguly/wynik_oceny.json` (plik ignorowany przez git).

## Słownik (`slownik.py`)

Wszystkie wzorce są pisane małymi literami i bez polskich znaków. Silnik normalizuje tekst w ten sam sposób, zachowując długość, więc cytat dowodu wskazuje dokładne miejsce w oryginale.

| Grupa | Zawartość |
|---|---|
| `NEGACJE`, `KONIEC_NEGACJI` | słowa przeczące („nie”, „bez”, „wykluczono”…) oraz słowa kończące zasięg przeczenia („ale”, „jednak”) |
| `TRYB_SILNY`, `TRYB_SLABY` | tryb poszkodowanego: konstrukcje pewne („spadł z roweru”, „pasażer tramwaju”) i same słowa („rower”) |
| `DRUGA_STRONA` | drugi uczestnik: samochód, tramwaj, autobus, rower, hulajnoga, pieszy, przeszkoda |
| `MECHANIZM` | potrącenie > upadek w pojeździe > zderzenie > potknięcie > upadek (kolejność = priorytet) |
| `PRZYCZYNY` | 16 kodów: TOROWISKO, NAWIERZCHNIA, KRAWEZNIK, SLISKO, WYMUSZENIE, SKRECAJACY_POJAZD, OTWARTE_DRZWI, PREDKOSC, WTARGNIECIE_PIESZEGO, JAZDA_CHODNIKIEM, PRZESZKODA, HAMOWANIE_KM, ZLE_OSWIETLENIE, CZERWONE_SWIATLO, OGRANICZONA_WIDOCZNOSC, NIEUWAGA |
| `TYP_MIEJSCA` | rondo > skrzyżowanie > przejście > przystanek > droga rowerowa > torowisko > chodnik > jezdnia |
| `WARUNKI`, `KASK_*`, `ALKOHOL_TAK` | ciemno, deszcz, ślisko; kask; alkohol |
| `CIEZKI`, `SREDNI`, `LEKKI` | ciężkość z opisu urazu (z przeczeniami: „nie stwierdzono złamania” ≠ złamanie) |
| `NIETRANSPORT` | słowa spraw nietransportowych (śmieci, zwierzęta, hałas…) dla filtra zgłoszeń |
| `PROBLEMY` | 16 kodów problemów ze zgłoszeń z typem usterka/zagrożenie: SYGNALIZACJA_AWARIA, KROTKIE_ZIELONE, PORZUCONA_HULAJNOGA, ZASTAWIONY_CHODNIK, NAWIERZCHNIA_ROWEROWA, TOROWISKO, OSWIETLENIE, SLISKO, BRAK_PRZEJSCIA, NIEBEZPIECZNE_PRZEJSCIE, WIDOCZNOSC, PREDKOSC, PRZYSTANEK, ZNAK, KRAWEZNIK, DZIURA |
| `TRYB_ZGLOSZENIA`, `PILNE` | tryb w zgłoszeniu; słowa pilności |

Aby dodać nowe słowo, dopisz rdzeń do właściwej listy, uruchom `ocen` i sprawdź, czy trafność nie spadła.

## Algorytm (`silnik.py`)

- `analizuj_notatke(tekst)` → `tryb, druga_strona, mechanizm, przyczyny (≤2), miejsce, typ_miejsca, warunki, kask, alkohol, ciezkosc, dowody, do_llm`.
- `analizuj_zgloszenie(tekst, kategoria)` → `transportowe, problem, typ, tryb, miejsce, pilne, dowody, do_llm`.
- **Przeczenia:** okno przed słowem, ucinane na granicy zdania lub przecinka, oraz zapis po słowie („LOC neg.”, „Kask: nie”, „(-)”). W zgłoszeniach przeczeń się nie stosuje, bo „nie działa” to właśnie problem.
- **Miejsce:** gazeter ulic. Słowo musi zaczynać się wielką literą w oryginale i stać po słowie wskazującym miejsce („ul.”, „na”, „przy”, „rondo”).
- **`do_llm`:** lista powodów, dla których warto zapytać Bielika: brak trybu, brak mechanizmu, kilka konkurencyjnych pojazdów, więcej niż 2 przyczyny, potrącenie bez sprawcy, mieszany temat zgłoszenia. Pusta lista oznacza, że wynik reguł wystarcza.

## Wyniki (stan na 19.12.2026)

| Miara | Wynik |
|---|---|
| Notatki SOR rozwiązane bez LLM | **89%** |
| tryb / mechanizm / druga strona | 88% / 96% / 90% |
| przyczyny | precyzja 90%, czułość 82% |
| ulica / typ miejsca / kask / ciężkość | 83% / 82% / 100% / 74% |
| Filtr transportowy zgłoszeń | trafność 96% (precyzja 100%, czułość 94%) |
| Kod problemu w zgłoszeniu | 88% |
| Zgłoszenia rozwiązane bez LLM | **92%** |

Najsłabszy styl to przeczenia bez nazwy pojazdu („nie był potrącony, upadł sam”): tryb 30%. Takie notatki trafiają jednak do LLM. **Słownik był strojony na tych samych zbiorach**, więc wyniki są zawyżone. Wiarygodną miarą będzie niezależny gold set (T15) oceniony przez `app.quality`.

## Zbiory testowe (syntetyczne)

Każdy wiersz to JSON z polami `id`, `styl`, `tekst`, `etykiety`.
- `test_autorzy_sor.jsonl`: 10 stylów po 10 notatek (`pelny`, `telegraficzny`, `bez_ogonkow`, `wywiad_cytat`, `skroty_medyczne`, `literowki`, `negacje`, `kolejnosc_odwrotna`, `krotki`, `mieszany`). Tryby: rower 25, hulajnoga 25, pieszy 25, tramwaj lub autobus 10, motocykl 9, samochód 1, inne 5. Ciężkość: lekki 63, średni 26, ciężki 11.
- `test_autorzy_zgloszenia.jsonl`: dodatkowo `kategoria_aplikacji`. 83 zgłoszenia transportowe i 37 nietransportowych, w tym celowo mylące kategorie (Z-049, Z-093) oraz opisy wypadków bez infrastruktury (Z-075, Z-090, Z-109).

Teksty napisał model językowy na podstawie opisu stylów. Nie są to prawdziwe notatki ani zgłoszenia.

## Dane miejskie: źródła i licencje

- **OpenStreetMap** (`dane_miejskie/osm/`, `nazwy_poznan.json`): © współtwórcy OpenStreetMap, licencja ODbL 1.0. Zapytania i daty pobrania są w `osm/_zrodla.jsonl`. Warstwy `ulice` i `generatory_ruchu` są pominięte w repo ze względu na rozmiar (`python3 -I prototypes/skrypty/osm_poznan.py ulice`).
- **poznan.pl/opendata** (pozostałe pliki): Miasto Poznań, [zasady korzystania](https://www.poznan.pl/opendata/static-page/zasady-i-warunki-korzystania). Źródła są w `dane_miejskie/_zrodla.jsonl`. Pełne zgłoszenia (11 MB) nie są w repo, a `poznan_opendata.py` je odtwarza.
- Publiczne zgłoszenia Smart City **nie zawierają treści ani danych zgłaszającego**, tylko kategorię, adres i współrzędne. Opis formatu: [docs/11_ZRODLA_DANYCH.md](../docs/11_ZRODLA_DANYCH.md).
