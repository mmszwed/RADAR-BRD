# Dane publiczne (RADAR BRD Poznań)

Ten katalog zawiera dane publiczne z oficjalnych źródeł, pobrane do użytku w projekcie. Dane zostały pobrane z portali publicznych (dane.gov.pl, poznan.pl/opendata, API miejskiej aplikacji Smart City Poznań) oraz z publicznych zasobów instytucji (GUS, KGP, PSP, MZ, NFZ, IMGW, OSM, ZTM). Nie stosujemy scrapowania stron. Stan na 19.12.2026.

Każdy folder zawiera plik `_zrodla.jsonl` z adresem źródła, datą pobrania i opisem zbioru. Pliki danych nie są zmieniane względem oryginałów, z wyjątkiem plików, które zostały wprost opisane jako przetworzone (np. `smart_city/zgloszenia_2019_2026.csv`).

## Zawartość

| Folder | Co zawiera | Zakres | Źródło |
|---|---|---|---|
| `osm_poznan/` | 12 warstw GeoJSON: ulice (z limitem prędkości, oświetleniem, nawierzchnią), drogi rowerowe, przejścia dla pieszych, sygnalizacja, torowiska, przejazdy przez tory, przystanki, uspokojenie ruchu, fotoradary i monitoring, parkingi rowerowe i wypożyczalnie, generatory ruchu | Poznań, stan na grudzień 2026 | OpenStreetMap (ODbL), Overpass API |
| `ztm_gtfs/` | Rozkład ZTM: linie, przystanki, trasy (kształty), kursy | Aktualny rozkład | ZTM Poznań (GTFS) |
| `gus_bdl/` | Wypadki, ranni, zabici, wskaźniki na 100 tys. mieszkańców | Poznań, powiat poznański, Wrocław, Kraków, Gdańsk, Warszawa, Wielkopolska, Polska; lata 2002–2025 | GUS, Bank Danych Lokalnych |
| `psp_zdarzenia/` | Interwencje straży pożarnej na drogach w Poznaniu: data, godzina, typ pojazdu, przyczyna, ranni, zabici, karetki | 2021–2025, 2 737 zdarzeń | PSP (dane.gov.pl) |
| `ratownictwo_medyczne/` | Wezwania zespołów ratownictwa medycznego, w tym do wypadków komunikacyjnych, według województwa i miesiąca | 2019–2025 | MZ, dane.gov.pl |
| `policja_zdarzenia_drogowe/` | Statystyki Policji o zdarzeniach drogowych: ofiary według typu uczestnika, przyczyny, godziny, dni, województwa. Pliki w kodowaniu cp1250, separator `;` | Polska, 2024 i 2025 | KGP, dane.gov.pl |
| `nfz_urazy_komunikacyjne/` | Pacjenci z rozpoznaniem głównym V01–V99 według województwa. Kody V rzadko są rozpoznaniem głównym, więc liczby są zaniżone | 2024 | NFZ |
| `sor_ewidencja/` | Jednostki urazowe i izby przyjęć w Poznaniu z adresami | Stan na 2021 | dane.gov.pl |
| `imgw_pogoda_poznan/` | Pogoda ze stacji Poznań-Ławica, dobowa i godzinowa (opad, temperatura, widzialność). Pliki ZIP z danymi i opisy formatów (`*_format.txt`) | 2019–2025 | IMGW-PIB |
| `poznan_opendata/` | Zbiory portalu miasta: zgłoszenia transportowe ze Smart City, routing zgłoszeń do jednostek, liczniki rowerowe, hop&go, ulice oficjalne, granice osiedli, utrudnienia | Poznań, 2019–2026 | poznan.pl/opendata (GraphQL API portalu) |
| `smart_city/` | Zgłoszenia publiczne z miejskiej aplikacji Smart City Poznań, wszystkie kategorie. Plik `zgloszenia_2019_2026.csv`: 124 846 wierszy, separator `;`, UTF-8 | 2019–2026 | API Smart City Poznań, dane z poznan.pl/opendata |

## Folder smart_city

Plik `zgloszenia_2019_2026.csv` zawiera wszystkie zgłoszenia z aplikacji (bez filtrowania kategorii). Kolumny: `data`, `kategoria`, `subkategoria`, `status`, `obslugujacy`, `osiedle`, `adres`, `lat`, `lon`, `poparcie`. Współrzędne są zaokrąglone do 6 miejsc po przecinku. Adres nie zawiera kodu pocztowego.

Uwaga: dane publiczne nie zawierają treści zgłoszenia (opisu mieszkańca) ani danych zgłaszającego. Zawierają tylko kategorię, adres i współrzędne. Filtr transportowy na tych danych opiera się więc wyłącznie na kategorii.
