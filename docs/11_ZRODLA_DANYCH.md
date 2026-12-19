# Źródła danych: co realnie jest dostępne

Rozpoznanie wykonano 19.12.2026. Korzystano tylko z oficjalnych API i plików do pobrania, bez scrapowania. Najważniejsze przycięte pliki (tabela adresatów, hotspoty, liczniki, ulice, osiedla, warstwy OSM) oraz skrypty do odświeżenia są w [prototypes/](../prototypes/README.md). Duże pliki źródłowe (pełne zgłoszenia, ulice OSM, statystyki krajowe) nie są w repo i można je odtworzyć skryptami. Dopuszczenie każdego źródła do pracy z rzeczywistymi danymi nadal wymaga potwierdzenia licencji i świeżości (T16).

## 1. Zgłoszenia Smart City Poznań: format potwierdzony

Zbiór „Zgłoszenia przesłane przez miejską aplikację Smart City Poznań” z portalu `poznan.pl/opendata` jest publicznym plikiem JSON: `https://api1.smartcitypoznan.pl/uploads/files/ReportFiles/notification-stat.json`.

| Pole | Przykład | Uwaga |
|---|---|---|
| kategoria | `Drogi` | 8 kategorii: Pojazdy, Drogi, Czystość, Środowisko, Społeczna inwentaryzacja reklam, Zwierzęta, Inicjatywa, Komunikacja miejska |
| subkategoria | `uszkodzony chodnik/ulica` | 34 podkategorie |
| data | `2019-07-03 12:10:03` | czas lokalny |
| status | `4` | kody 1–8, znaczenie do potwierdzenia (4 = ok. 86% zgłoszeń, prawdopodobnie „zakończone”) |
| obslugujacy | `ZDM` | jednostka, która obsłużyła sprawę |
| adres | `Bogdanka, 61-001 Poznań, Polska` | adres z geokodera aplikacji |
| osiedle | `Sołacz` | |
| wspolrzedne | `52.419394, 16.922018` | WGS84, kolejność lat, lon |
| poparcie | `0` | liczba poparć innych mieszkańców |

**Brak treści zgłoszenia i danych zgłaszającego.** Publiczny zbiór nie zawiera opisu tekstowego. Filtr transportowy działa dla niego wyłącznie na kategorii. Tekst będzie dostępny dopiero przy dostępie urzędowym. Do testów filtra tekstowego służy zbiór syntetyczny (sekcja 5).

Skala: 124 846 zgłoszeń z lat 2019–2026, z czego 93 234 to sprawy transportowe. Bez „nieprawidłowego parkowania” (51 tys., Straż Miejska) zostaje **42 190 zgłoszeń o infrastrukturze drogowej**:

| Podkategoria | Liczba | Główny adresat (udział) | Inni adresaci |
|---|---|---|---|
| Drogi · uszkodzony chodnik/ulica | 21 751 | ZDM (94%) | ZTM, ZZM, Miejski Inżynier Ruchu |
| Drogi · uszkodzony znak/sygnalizacja | 12 980 | ZDM (84%) | ZTM (968), MIR (534), ZZM |
| Drogi · zieleń przyuliczna | 4 874 | ZDM (85%) | Straż Miejska, ZZM |
| Drogi · uszkodzone oświetlenie drogowe | 1 851 | ZDM (91%) | ZZM, ZTM |
| Inicjatywa · drogi i chodniki | 481 | ZDM (33%) | jednostki pomocnicze (WJPM), MIR |
| Komunikacja miejska · przystanki i tory | 187 | ZTM | |
| Pojazdy · nieprawidłowe parkowanie | 51 044 | Straż Miejska (100%) | |

Tabela pochodzi z całego zbioru, więc **adresata można ustalić regułą z historii, bez LLM**.

Wzorce w danych:
- Najczęściej zgłaszane ulice to Dąbrowskiego (595 zgłoszeń o nawierzchni, 420 o znakach i sygnalizacji), Szamarzewskiego, Głogowska, Bukowska i Grunwaldzka.
- 435 komórek siatki ok. 55 m ma co najmniej 10 zgłoszeń tego samego typu, a 4 306 komórek ma co najmniej 3. To kandydaci na „problem stały”, a nie pojedynczą usterkę.
- Liczba zgłoszeń rośnie: 7,5 tys. w 2021 r., 30,8 tys. w 2025 r.

## 2. Infrastruktura: sprawdzanie „czy to już istnieje”

| Źródło | Zawartość | Użycie |
|---|---|---|
| OpenStreetMap (Overpass API, granica Poznania `admin_level=8`) | 12 warstw: drogi rowerowe 4 425, przejścia 14 835, sygnalizacja 3 558, torowiska 816, przejazdy przez tory 2 860, przystanki 3 351, uspokojenie ruchu 2 954, fotoradary i monitoring 499, parkingi rowerowe 2 064, ulice 12 985 (z limitem prędkości, oświetleniem, nawierzchnią) | warunki wstępne katalogu działań (`city.infrastructure`) |
| ZTM GTFS (`ztm.poznan.pl/pl/dla-deweloperow/getGTFSFile`) | 215 linii (21 tramwajowych), 3 347 przystanków, kształty tras | przystanki, linie tramwajowe, liczba kursów jako przybliżona ekspozycja |
| poznan.pl/opendata: liczniki rowerowe | 38 liczników Eco-Counter, średnio 242–1 643 rowerów dziennie | **mianownik ekspozycji** dla rowerów w miejscach z licznikiem |
| poznan.pl/opendata: Hop&Go | punkty zwrotu hulajnóg i rowerów (GeoJSON) | kontekst dla problemu „porzucona hulajnoga” |
| poznan.pl/opendata: utrudnienia w ruchu | bieżące remonty (WFS, GeoJSON) | nie wnioskować o naprawę tam, gdzie trwa remont |
| poznan.pl/opendata: lista ulic, osiedla | 2 514 nazw ulic, 42 osiedla | słownik ulic dla reguł, filtr dzielnicy |

Portal `poznan.pl/opendata` ma API GraphQL: `https://www.poznan.pl/opendata/graphql`, zapytania `searchDatasets` i `datasetResourceInfos`. **Numeracja stron zaczyna się od 1.** Część zbiorów to tylko linki do usług mapowych miasta (`/mim/plan/map_service.html?mtype=…&co=…`), które zwracają GeoJSON.

## 3. Tło statystyczne (argumentacja, nie dane wejściowe)

| Liczba | Wartość | Źródło |
|---|---|---|
| Wypadki w Poznaniu w 2025 r. | 567 wypadków, 637 rannych, 9 zabitych | GUS BDL (dane policji) |
| Wypadki na 100 tys. mieszkańców w 2025 r. | Poznań 106,0 · Kraków 116,2 · Łódź 134,6 · Wrocław 78,1 · Gdańsk 63,4 · Polska 55,9 · Warszawa 36,2 | GUS BDL |
| Wezwania karetek do wypadków komunikacyjnych, Wielkopolska 2025 | 9 488, przy 2 593 rannych według policji | MZ (dane.gov.pl), KGP |
| Infrastruktura jako przyczyna w statystyce policji, Polska 2025 | „stan jezdni” 50 wypadków, „najechanie na dziurę” 49, przy 8 224 zderzeniach | KGP (dane.gov.pl) |
| Interwencje PSP na drogach w Poznaniu, 2021–2025 | 2 627 zdarzeń, 1 353 rannych, 37 zabitych; bez ulicy | KW PSP (dane.gov.pl) |
| Pogoda | IMGW, stacja Poznań-Ławica, dane dobowe i godzinowe 2019–2025 | IMGW (dane publiczne) |

Wezwanie karetki to nie to samo co ranny. Stosunek 3,7 pokazujemy jako **sygnał niedoszacowania**, a nie jako mnożnik.

## 4. Czego nie ma

- Systemy rowerów i hulajnóg na minuty w Poznaniu nie publikują GBFS.
- SEWiK (policyjne dane wypadków z lokalizacją) nie jest publiczny w formie punktowej. Dane policji dostępne są tylko jako zestawienia krajowe.
- NFZ: kody V01–V99 rzadko są rozpoznaniem głównym, więc liczby są zaniżone i używamy ich tylko pomocniczo.

## 5. Zbiory testowe dla reguł i ekstrakcji (syntetyczne)

| Zbiór | Zawartość | Cel |
|---|---|---|
| `test_autorzy_sor.jsonl` | 100 notatek SOR w 10 stylach autorów (pełne zdania, telegraficzny, bez polskich znaków, skróty medyczne, literówki, cytat pacjenta, negacje, odwrócona kolejność, krótki, wtrącenia angielskie) z etykietami: tryb, druga strona, mechanizm, przyczyny, typ miejsca, miejsce, warunki, kask, alkohol, ciężkość | trafność per pole niezależnie od stylu autora |
| `test_autorzy_zgloszenia.jsonl` | 120 zgłoszeń mieszkańców (37 nietransportowych, kategorie celowo mylące) z etykietami: transportowe, typ, problem, tryb, miejsce, pilne | trafność filtra i kodu problemu |

Oba zbiory są oznaczone jako synthetic. Nie zastępują gold setu 50–100 rzeczywistych przypadków (T15).
