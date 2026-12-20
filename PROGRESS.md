# Postęp RADAR BRD

Odbiór techniczny MVP P0 wykonano 19 grudnia 2026 r. na macOS ARM z Docker Desktop. Weryfikacja obejmuje pełny stos z pustą bazą oraz osobną próbę rzeczywistego endpointu PCSS. Status poszczególnych zadań jest w TASKS.md.

| Checkpoint | Zadania | Status | Zaobserwowany wynik |
|---|---|---|---|
| C1 Fundament | T01–02 | Zweryfikowano | Docker zbudował obrazy, Alembic wykonał migrację na pustym PostgreSQL/PostGIS, strona i ready przez Next.js odpowiedziały HTTP 200. Rola SQL miasta nie ma dostępu do restricted. |
| C2 Import i ekstrakcja | T03–05 | Zweryfikowano | Kontrolny import sześciu wierszy zawierających duplikat dał pięć notatek i cztery fakty. Powtórzenie zwróciło ten sam import i job. Sprawdzono BOM, inne nagłówki, separator, multiline, brak pól, dowody, negacje, nieznane wartości, sprzeczności, timeout, 429/5xx oraz 400/401/403. |
| C3 Decyzja i pismo | T06–09 | Zweryfikowano | SQL wykazał cztery przypadki, dwa z potwierdzonym urazem, cztery bez miejsca. Po zmianie adresata i wersji API odrzuciło poprzedni hash kodem 409. Test otworzył DOCX przez python-docx, sprawdził historię oraz osobne potwierdzenie przekazania. |
| C4 GIS i UI | T10–11 | Zweryfikowano | Test ręcznej korekty umieścił punkt syntetyczny tylko po dostarczeniu dowodu. Test obejmował filtr dzielnicy i bbox. Chrome przeszedł cały scenariusz CSV → przetworzenie → paszport → projekt → wersja 2 → akceptacja → pobranie → historia → mapa. |
| C5 Odbiór | T12 | Zweryfikowano | scripts/test-stack.sh zbudował osobny projekt Compose, wykonał migracje 0001–0008, Ruff, 18 testów pytest na PostGIS, ścisły TypeScript, ESLint i 2 testy Playwright w Chrome. Wszystkie testy przeszły. |
| Rozszerzenie mieszkańca | T13 | Zweryfikowano w trybie synthetic | Publiczne filtry odrzucone, liczebność próbki ukryta przy progu 5. Sprawdzono kod odbioru, zmianę statusu, sugestię sąsiedniego zgłoszenia i publikację punktu bez treści zgłoszenia. |
| Dalsze rozszerzenia | T14–18 | Backlog | Zdjęcia, osobny PDF, zewnętrzne collectory, analiza skuteczności przed/po i roadmapa instytucjonalna pozostają otwarte. |

## Rzeczywista próba PCSS

- Użyto skonfigurowanego endpointu PSNC i modelu Bielik-11B-v3.0-Instruct oraz ustalonej fikcyjnej notatki o rowerze.
- Pierwsza próba z samym tekstem promptu przyniosła odpowiedź niezgodną ze schematem. Po podaniu response_format=json_schema endpoint odpowiedział HTTP 200. Końcowy test przez app.smoke_pcss zakończył się wynikiem validation=ok, vehicle=bicycle. Sprawdzono także zgodność cytatu i referencji z wysłanym materiałem.
- Tryb uruchomionej demonstracji to mock. Test wydajności PCSS, trafność na realnej populacji, kalibracja, uzgodnienia medyczne i środowisko produkcyjne pozostają poza wykonanym odbiorem.

## Naprawy wykryte podczas weryfikacji

- Usunięto dosłowne otoczki heredoc z plików startowych. Istniejące wartości lokalnego .env zachowano. git check-ignore oraz scripts/check-secrets.py potwierdziły wykluczenie .env i sprawdziły źródła oraz dostępne statyczne zasoby.
- Pierwszy test przeglądarkowy wskazał problem z lokalizatorem pola adresata. Po użyciu dostępnej roli pola tekstowego scenariusz przeszedł.
- Próba na nowym wolumenie wykryła błąd interpretacji dwukropka w instrukcji migracji dostawcy. Poprawiona migracja przeszła przy kolejnym starcie od zera.
- pytest zgłasza ostrzeżenie o przyszłej zmianie transportu Starlette TestClient. Wynik testów na FastAPI i rzeczywistym workerze został dodatkowo sprawdzony przez HTTP w Playwright.

## Odtworzenie

Wymagania lokalne, uruchomienie demonstracji i polecenia weryfikacyjne zawiera README.md. Pełny odbiór działa na osobnym projekcie Compose i usuwa jego tymczasowe wolumeny. Próba PCSS wymaga odrębnego polecenia i ważnego klucza. Narzędzie app.quality liczy metryki na dostarczonym zbiorze referencyjnym. Niezależne oznaczenia specjalistów dla 50–100 przypadków pozostają wymaganiem pilotażu.

## Uruchomiona instancja lokalna

Po aktualizacji istniejącego wolumenu dodano jawny healthcheck FastAPI do zależności frontendu. Usunął wyścig między startem procesu API a pierwszym żądaniem seeda. Końcowe uruchomienie przez Compose zakończyło się zdrowym backendem i bazą oraz działającym workerem i frontendem. Seed wykonany przez API potwierdził cztery przypadki, zero zweryfikowanych lokalizacji i cztery grupy, w tym grupę z nieustaloną okolicznością.

## C6 · integracja zmian z main do 84a6404

Oli dostarczył dokumentację v3, silnik reguł i słownik, etykiety 100 notatek i 120 zgłoszeń, wybrane dane miejskie i skrypty odtworzenia źródeł. Pierwsza część T19 działa w workerze oraz w widoku analityka. T19 pozostaje otwarte. Pełny odbiór C6 wymaga również T20–24.

| Pomiar | Wynik | Interpretacja |
|---|---|---|
| Prototyp, notatki SOR | 89/100 bez wskazania do LLM | Decyzja słownika dla pól transportowych, dane używane do jego strojenia |
| Prototyp, zgłoszenia | 110/120 bez wskazania do LLM, filtr 95,8%, typ usterka/zagrożenie 73,5% | Typ sprawy nadal wymaga potwierdzenia |
| Adapter medyczny, 100 różnych notatek | 1/100 zakwalifikowana do pominięcia PCSS | 99 opisów zawiera treść poza obsługiwanymi konstrukcjami |
| Adapter, pełne przypadki A i B | 7 881/10 000 i 7 842/10 000 zakwalifikowane do pominięcia PCSS | Pięć powtarzalnych tekstów. Każdy dodatkowy opis RTG wymaga dalszej ekstrakcji |
| Próba od pustej bazy | 23 pytest, 3 Playwright, Ruff, TypeScript, ESLint, build | Migracja 0009, izolacja analityka, cytaty i regresja CSV → DOCX |

Pomiary kwalifikacji wykonano lokalnie bez wywoływania PCSS. W trybie mock adnotowane próbki nadal korzystają z wzorców demo. Rzeczywiste koszty, opóźnienie i trafność na niezależnych danych wymagają osobnego pomiaru. Usunięcie domyślnej lekkiej ciężkości zmieniło zgodność z etykietami z 97% do 74%. Testy odtwarzają polecenia z sekcji v3 w README oraz scripts/test-stack.sh.

### Kolejność rozbudowy

1. **T19 i T24.** Oznaczyć niezależną próbkę całych przypadków z wieloma notatkami. Uzgodnić mapowanie pojazdu, uczestnika i mechanizmu dla pieszych, tramwajów i autobusów. Dodać porównanie pól reguła–model, uzupełnianie brakujących pól i liczniki usage, czasu oraz prób także przy ponowieniach. Porównać obie ścieżki na tych samych przypadkach.
2. **T20 i T21.** Zaimportować plik publiczny Smart City do osobnej tabeli. Publiczny format nie ma treści ani stabilnego identyfikatora w opisanym zestawie pól. Przetestować klucz zastępczy niezależny od zmiennego statusu i poparcia oraz obsługę kolizji. Kategorię i podkategorię wykorzystać do filtracji z powodem. Na osobnym zbiorze z tekstem ocenić słownik i ścieżkę niepewnych. Oddzielić liczbę zgłoszeń, poparcia i przypadków SOR.
3. **T22.** Zacząć od dróg rowerowych i przejazdów przez tory w PostGIS. Zachować datę, źródło, licencję i pokrycie. Sprawdzać promień w metrach tylko dla potwierdzonego miejsca. Paszport powinien pokazać istniejący element, odrzuconą propozycję i powód. Brak danych warstwy wymaga weryfikacji. Sama obecność przejazdu nie dowodzi obecności wkładek w szynach.
4. **T23.** Dodać krótkie zgłoszenia usterek z akceptacją zbiorczą, pozostawiając wersjonowane pisma dla zmian infrastruktury. Adresata proponować z tabeli historycznej i potwierdzać ręcznie. Przed aktywacją progów ustalić definicję ciężkiego urazu, niezależności zgłoszeń i daty początku 12-miesięcznego okna. Przetestować granice progów i powtórzenie operacji.
5. **Odbiór C6.** Zestawić potwierdzony punkt SOR i zgłoszenie dotyczące szyn z tej samej okolicy. Na jednej karcie przedstawić obie liczby, stan infrastruktury, odrzucone działanie i właściwy rodzaj pisma. Test ma przejść od importu po zatwierdzenie i pobranie.

### C7 · częściowa ekstrakcja T19 + T24 · 19.12.2026

| Pomiar | Wynik | Interpretacja |
|---|---|---|
| Zbiór kontrolny, 60 całych przypadków (bez strojenia) | 100% bez pełnego PCSS, 26 tylko reguły, 34 reguły + Bielik dla luk | Wcześniej 1/100. Trafność pojazdu 95%, roli 96%, mechanizmu 93%, wieku/hospitalizacji/operacji 100%, urazy P86% R83% |
| Zbiór strojenia, 60 przypadków | 98% bez pełnego PCSS | Trzy etykiety poprawione zgodnie z instrukcją oznaczania (motocyklista = rider, miejsce wypadku na ul. Szamarzewskiego) |
| Dawne 100 notatek autorskich | 84% bez pełnego PCSS (było 0%) | 24 tylko reguły, 60 częściowo |
| `scripts/test-stack.sh` (Docker) | Ruff, 30 pytest na PostGIS, TypeScript, ESLint, build, 3 Playwright | Migracja 0010, worker i endpoint skuteczności działają na bazie. Naprawiono `.dockerignore`, który nie wpuszczał nowych plików reguł do obrazu |
| Prawdziwy PCSS, 12 przypadków kontrolnych wymagających modelu | Reguły + Bielik dla braków: 1 230 tokenów i 2,8 s na przypadek. Pełna ekstrakcja: 3 122 tokeny i 8,5 s | 61% mniej tokenów i 3× szybciej na przypadkach wysyłanych do modelu. Pojazd/rola/mechanizm/wiek: 45/48 vs 38/48 poprawnych; błędy walidacji w 1 vs 9 przypadkach. Zgodność reguła–model 15/16 |

Szacunek dla całego zbioru kontrolnego (60 przypadków): pełny PCSS ok. 187 tys. tokenów, nowa ścieżka ok. 42 tys. (43% przypadków bez wywołania, reszta po ok. 1 230), czyli ok. 78% mniej. Pomiar: `scripts/measure_pcss.py` (wysyła tylko syntetyczne przypadki, nie wypisuje treści notatek). Opis działania: docs/04_LLM.md („Częściowa ekstrakcja”), decyzje: docs/10_DECISIONS.md.

### Mapa Poznania · 19.12.2026

W Chrome sprawdzono podkład OSM, trasy rowerowe i torowiska w zakładce Mapa dla SYN A (10 000 przypadków bez potwierdzonej lokalizacji) oraz Przegląd dla próbki poznańskiej (2 obiekty infrastruktury, 1 zgłoszenie). Test z zablokowanymi kaflami sprawdza komunikat, odpowiedzi obu lokalnych źródeł i stan przełączników. Skrypt test-stack.sh zakończył się pomyślnie (23 testy backendu, 3 scenariusze Playwright, Ruff, TypeScript i ESLint).

### C8 · integracja miasta T20 + T21 i inteligentna mapa T22 · 19.12.2026 (demo)

- `city.reports`, `city.report_sources`, `city.report_clusters` (0011): pełny publiczny plik Smart City (124 846 wierszy, `data/public/smart_city`), filtr transportowy i rodzaj problemu z uzasadnieniem, duplikaty (30 m / 14 dni), skupiska DBSCAN (20 m, min. 10), powiązanie z potwierdzonymi miejscami SOR (100 m). Import: `python -m app.city_reports` (~35 s) lub `POST /city/reports/import`.
- `city.map_features` (0012): warstwy OSM (drogi rowerowe, torowiska, przejścia, sygnalizacja, uspokojenie ruchu, przejazdy przez tory), granice osiedli i liczniki rowerowe. Import: `python -m app.city_map` (~4 s).
- `config/interventions.json` → `map_actions`: promień i warunek infrastruktury; `GET /city/map/check` odrzuca działanie z podaniem najbliższego obiektu (np. nowa sygnalizacja przy istniejącej).
- Frontend: zakładka „Zgłoszenia”, mapa z warstwami miejskimi, skupiskami i panelem sprawdzenia.
- Dane demo: `scripts/load_sor_datasets.py` (zbiory SOR do aplikacji), `scripts/seed_demo_links.py` (69 syntetycznych przypadków z ulicą geokodowaną po zgłoszeniach — wyłącznie demo).
- Ograniczenia: zgłoszenia publiczne nie mają treści (klasyfikacja po podkategorii); brak warstwy latarni; katalog działań niezatwierdzony.

### C9 · automatyzacja pracy urzędnika T23 · 19.12.2026 (demo)

- `city.inbox_items`, `city.inbox_history`, `city.workflow_settings` (0013); konfiguracja `config/workflow.json` (progi, adresaci, trzy horyzonty).
- Skrzynka „Usterki” / „Wnioski” tworzona ze skupisk (`POST /inbox/rebuild`), progi edytowalne (`PUT /inbox/settings`), adresat z uzasadnieniem (usterka → dominujący podmiot obsługujący, wniosek → jednostka z konfiguracji).
- Zatwierdzanie zbiorcze tylko usterek (`POST /inbox/approve-batch`); wnioski wymagają indywidualnej decyzji.
- Paszport: lata, statusy, podmioty, SOR w pobliżu, liczniki rowerowe, źródła, historia; horyzonty doraźne / organizacyjne / infrastrukturalne z odrzuceniem nieuzasadnionych działań wg mapy.
- Pismo z wielu źródeł: `GET /inbox/{id}/document` i `.docx`. Frontend: zakładka „Skrzynka”.

### C10 · finalizacja demo T14 + odbiór · 19.12.2026

- Eksport PDF pisma ze skrzynki (`GET /inbox/{id}/document.pdf`, reportlab + DejaVu dla polskich znaków).
- Zdjęcia w zgłoszeniach mieszkańców (0014 `restricted.citizen_photos`): zmniejszane w przeglądarce, na serwerze weryfikowane i przekodowane do JPEG bez EXIF/GPS; podgląd w moderacji.
- UX: panel „Miasto w liczbach” na przeglądzie; pośrednik API przepuszcza `.pdf`/`.docx` i PUT (wcześniej pobieranie pism i zapis progów zwracały 404/405).
- Wydajność (`scripts/perf_test.py`, 10 równoległych użytkowników, 500 żądań): 0 błędów, mediana 0,2–0,9 s, p95 ≤ 1,4 s.
- E2E `frontend/tests/city.spec.ts`: przegląd → zgłoszenia → mapa; skrzynka (paszport, PDF, zatwierdzenie zbiorcze); zdjęcie mieszkańca → moderacja. 3/3 na lokalnym stosie. `scripts/test-stack.sh` wczytuje dane miejskie przed E2E.
- Scenariusz dla jury: `docs/SCENARIUSZ_PREZENTACJI.md`.

### C11 · laboratorium zmian: ocena przed/po, biblioteka efektów, ranking propozycji · 20.12.2026

- Bez nowych tabel i migracji: wszystko liczone na żądanie (`backend/app/effects.py`, cache per wersja danych, ~1 s).
- Rejestr zmian infrastruktury **syntetyczny** (`data/synthetic/zmiany_infrastruktury.csv`, `scripts/generate_infra_changes.py`): 160 zmian na prawdziwych ulicach OSM, typ dopasowany do ulicy, daty budowy 2019–2025. Zdarzenia są prawdziwe (zgłoszenia transportowe Smart City).
- Ocena przed/po z grupą porównawczą (Hauer): równe okna 12–24 mies. przed rozpoczęciem i po zakończeniu budowy (budowa wyłączona), tylko gdy są dane po obu stronach; porównanie z resztą miasta (> 300 m od zmian) usuwa wzrost popularności aplikacji (858 zgłoszeń transportowych w 2020 → ~13 tys./rok od 2024). Wynik: efekt %, 95% przedział, werdykt.
- Profil ulicy z OSM (`backend/app/streets.py`): arteria / zbiorcza / osiedlowa z klasy, pasów i prędkości; torowisko z warstwy mapy.
- Biblioteka efektów (`config/effects.json`): wartości startowe z FHWA, BMJ 2009, Elvik, Cochrane (z URL, `verified`), łączone z lokalnymi ocenami ważeniem odwrotną wariancją; ≥ 3 zmiany i ≥ 100 zdarzeń lokalnie → wartość zagraniczna pominięta.
- Ranking propozycji w paszporcie (`ranking`) i `GET /effects/rank`: działanie wymaga pasującej przyczyny (SOR: pojazd + mechanizm; zgłoszenia z ostatnich 12 mies.), pasującego typu ulicy, braku torowiska tam, gdzie wyklucza, braku istniejącej infrastruktury; kolejność wg szacowanego spadku zdarzeń/rok.
- API: `GET /effects/changes`, `/effects/changes/{id}` (seria miesięczna), `/effects/library`, `/effects/profile`, `/effects/rank`.
- Walidacja metody (`backend/tests/test_effects.py`): wstrzyknięty efekt (0,6 / 1,0 / 1,3) odzyskany przy 2,5× wzroście miasta, przedział 95% pokrywa prawdę > 90%. Ograniczenie: brak korekty regresji do średniej (EB) — do dodania przy prawdziwym rejestrze inwestycji.

### C12 · poprawki po recenzji: spójne propozycje, aktualność spraw, stabilny import · 20.12.2026

- Propozycje nowej infrastruktury tylko z rankingu (`effects.rank`): paszport, pismo i panel mapy. Z `config/interventions.json` usunięto akcje CYCLEWAY/CROSSING/SIGNAL/CALMING_NEW („zasadne, bo brak obiektu”); zostały kontrole i audyty istniejącej infrastruktury. Pismo nie wymienia działań odrzuconych z braku przyczyny ani audytów obiektów, których nie ma.
- Skrzynka liczy zgłoszenia z ostatnich 12 mies. (`window_months` w `config/workflow.json`); progi 5 (usterka, jak PRD F15) i 10 (wniosek); SOR otwiera wniosek tylko przy problemie nadal zgłaszanym. Stan demo: 26 usterek, 55 wniosków (wcześniej 65 + 61 z całych lat 2019–2026).
- Ranking: przyczyną są też pasujące zgłoszenia (≥ 3 w 12 mies.); przypadki SOR przeliczane na rok; bez danych SOR z mapy — zbiory, do których użytkownik ma dostęp. Pusta baza nie daje błędu 500.
- Ponowny import zgłoszeń przypina sprawy do nowych skupisk, a przebudowa skrzynki używa klucza najbliższej wcześniejszej sprawy (≤ 60 m): zatwierdzona sprawa zachowuje status, bez duplikatów. Sprawdzone: import → 81/81 spraw z powiązaniem, rebuild 0 nowych / 81 aktualizacji.
- Paszport sprawdza dostęp do zbioru SOR zawsze, gdy sprawa go ma. Testy: backend 40 passed, E2E `city.spec.ts` 3/3.

### C13 · katalog rozwiązań: problem sprawy → rozwiązania, „spełnia warunki”, pilność · 20.12.2026

- Rozwiązania dobierane **do problemu sprawy** (`effects.is_candidate`): przypadki SOR w pobliżu zgłoszenia podnoszą pilność, ale nie dodają rozwiązań z innego problemu (wcześniej auta na chodniku na Św. Marcinie dostawały progi zwalniające przez kolizje SOR w promieniu 100 m). Rozwiązania z wzorców SOR (pojazd, mechanizm, okoliczność) tylko dla spraw SOR.
- `config/effects.json` (effects-2): 42 działania w trzech horyzontach (doraźne, organizacyjne, infrastrukturalne), z adresatem, kosztem i siłą dowodu A/B/C/E. „E” = ocena ekspercka bez CMF (np. słupki przeciw parkowaniu) — pokazywane jako możliwa opcja. Nowe warunki: `require` (obiekt musi istnieć, np. sygnalizacja dla LPI), `min_reports` (powtarzający się problem). Działania doraźne i organizacyjne przeniesione z `workflow.json` i `interventions.json` (zostały audyty z warunkiem warstwy). Każdy kod problemu poza INNE ma rozwiązanie doraźne lub organizacyjne (test).
- Kolejność (`effects.order`): najpierw szybkie i tanie, potem największy szacowany spadek zdarzeń na jednostkę kosztu, ocena ekspercka na końcu; pierwsze = „najpilniejsze”. Pilność sprawy 0–100 (`effects.urgency`): ciężkość 35, narażeni 20, częstość 20, trend 15, prędkość i ruch 10 (wagi w configu, propozycja do zatwierdzenia). Paszport, pismo i panel mapy pokazują pilność.
- Profil ulicy z adresu sprawy (`streets.profile(name=…)`, do 150 m), najbliższy odcinek tylko awaryjnie; pole `matched_by`.
- UI: „ZASADNE/ODRZUCONE” → „SPEŁNIA WARUNKI / NIE SPEŁNIA WARUNKÓW”, odznaki „najpilniejsze”, „ocena ekspercka”, horyzont. Kliknięcie punktu SOR na mapie wysyła problem SOR (wcześniej DZIURA).
- Sprawdzone na danych demo: Św. Marcin 33 (auta na chodniku) → zakaz parkowania przy przejściu (najpilniejsze), kontrole SM, słupki, organizacja parkowania, poszerzenie chodnika; bez progów. Pilność 73/100. Testy: backend 47 passed. Opis i źródła: `../KATALOG_przyczyny_rozwiazania.md` (poza repo).
