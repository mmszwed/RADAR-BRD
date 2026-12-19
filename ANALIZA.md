Audyt RADAR BRD — 20 grudnia 2026
Patryk może integrować /v2 z origin/main. Backend obsługuje główny przepływ demonstracyjny, ale nie jest jeszcze gotowy do scalenia frontendu bez poprawek. Najważniejsze problemy to zmienna treść zatwierdzonego pisma, zależności /v2 od danych makiety oraz brak dat w warstwie GeoJSON skupisk.

Na main jest już działające Laboratorium zmian. Można je pokazać jako analizę rzeczywistych zgłoszeń Smart City wokół syntetycznych inwestycji. Do analizy wpływu inwestycji na urazy SOR potrzeba osobnego zestawu danych.
1. Stan gałęzi i wyniki testów
Wykonałem git fetch --all. Audyt dotyczy origin/main na 52703a1. Lokalny main pozostał na 23cf46e, a drzewo robocze jest czyste. Nie modyfikowałem plików repozytorium i nie wykonywałem merge. Testy przeprowadziłem na kopii commita i osobnej bazie, którą usunąłem po audycie.
Gałąź	Aktualny commit	Co zawiera
origin/main	52703a1	Backend Oliego, dotychczasowy UI, nowe Laboratorium zmian, profil ulicy z OSM i ranking w paszporcie sprawy.
origin/front-end	f136e8a	Siedem własnych commitów Patryka. Przebudowa panelu, /v2, mapa ciepła i oś czasu, nowe /v2/mieszkancy, pinezka i GPS, podgląd A4 oraz lokalny mock.
Różnica	1 / 7 commitów	Patryk nie ma jeszcze 52703a1. Zmiany po stronie jego gałęzi są w frontend/. Nie znalazłem tam osobnych, nieprzeniesionych zmian backendowych.


Weryfikacja na 52703a1
- Docker Compose, migracje PostGIS i produkcyjny build Next.js przeszły. Ruff, TypeScript i ESLint przeszły.
- 46/47 testów backendu przeszło. test_city_reports_import_summary_and_access nadal oczekuje skupiska dla punktów rozłożonych w łańcuchu, choć DBSCAN w tej konfiguracji wymaga odpowiedniej lokalnej gęstości. Import pełnego zbioru tworzy 554 skupiska.
- 5/6 scenariuszy Playwright przeszło. Scenariusz SOR doszedł do pobrania zatwierdzonego DOCX, po czym czekał na stare wywołania /map/poznan/*. Obecna mapa korzysta z /city/map/layer/*.
- Prawdziwy PCSS odpowiedział na dwa syntetyczne przypadki. Częściowa ekstrakcja zwróciła poprawny wynik walidacji w obu próbach i trafiła 7 z 8 sprawdzanych wartości. Zużyła średnio 884 tokeny i 2,29 s na wywołanie. To krótka próba modelu. Pełny przepływ kolejki i UI sprawdziłem z mockiem.
- Najnowszy commit Patryka f136e8a sprawdziłem w kodzie. Wyników testów z wcześniejszego bdeea6a nie przypisuję nowemu commitowi.
2. Gotowość backendu
Funkcja	Status	Dowód i ograniczenie
Import CSV SOR, kolejka i publikacja faktów	READY	ingestion.py, worker.py, /demo/import zwrócił 202, job zakończył się succeeded z postępem 100. Próbka dała 4 przypadki i 2 z potwierdzonym urazem.
Reguły i ekstrakcja przez Bielika	READY do demo	rules.py, medical.py, contracts/medical-extraction.schema.json. Dwa wywołania rzeczywistego PCSS przeszły walidację, a test przeglądarkowy pokazał reguły i dowody. Jakość na danych szpitalnych pozostaje UNVERIFIED.
Deduplikacja SOR i Smart City	READY w testowanym zakresie	SOR ma klucz przypadku w zbiorze i deduplikację importu. Dla Smart City city_reports.py zwija identyczne wiersze i oznacza prawdopodobne duplikaty przestrzenno-czasowe. Po imporcie publicznym było 27 identycznych wierszy i ok. 35,9 tys. oznaczonych duplikatów.
Import i agregacja publicznego Smart City	READY	Import przeczytał 124 846 wierszy i dał 124 819 zgłoszeń, w tym 88 340 transportowych. Działają listy, podsumowanie i skupiska.
Import opisów i klasyfikacja Smart City przez Bielika	PARTIAL	city_reports.py klasyfikuje po kategorii i słowach. Brakuje ścieżki LLM dla niejednoznacznych zgłoszeń. Test z fikcyjnym e-mailem potwierdził, że osobna kolumna jest pomijana, ale adres wpisany w opis pozostaje w danych przygotowanych do zapisu. Na demo używać publicznego pliku bez opisów.
Geolokalizacja i powiązanie SOR z miastem	PARTIAL	review.py, geo.py, city_reports.py. Zatwierdzone współrzędne trafiają na mapę. Po seedzie /map/features i /city/links zwróciły po 69 pozycji. Reguły znajdują kandydatów ulic, a potwierdzenie lokalizacji jest osobnym krokiem. Zwykła próbka SOR miała 0 punktów.
Grupowanie przestrzenne i dane dla osi czasu	PARTIAL	Import pełnego zbioru dał 554 skupiska. Test DBSCAN pozostaje czerwony. /city/clusters zwraca first_at i last_at, ale /city/map/layer/clusters pomija te pola. Żaden z nich nie zwraca liczby zgłoszeń w skupisku po dowolnym zawężeniu dat.
Statystyki i trendy	PARTIAL	/analytics/summary i /analytics/breakdown?group_by=time działają. Podział time zwraca daty dzienne według time_basis. Paszport skrzynki ma liczności roczne, Laboratorium serie miesięczne. Brakuje wspólnego API trendów miejskich po obszarze, miesiącu i ciężkości urazu.
Analiza infrastruktury OSM	READY dla bieżącego obrazu	city_map.py, streets.py. Dane w PostGIS, warstwy GeoJSON, kontrola istniejącej infrastruktury i profil najbliższej ulicy. Pokrycie i datę źródła należy pokazać w UI.
Rekomendacje i dobór adresata	PARTIAL	config/interventions.json, config/workflow.json, inbox.py, effects.py. Paszport zwraca horizons, ranking, propozycję adresata i uzasadnienie. Progi i routing są demonstracyjne. Skrzynka nie ma osobnego potwierdzenia adresata, a ranking miesza zgłoszenia i SOR w jednej liczbie.
Akceptacja i odrzucanie	PARTIAL	W official-cases akceptacja sprawdza wersję i hash. W inbox oba rozstrzygnięcia zwróciły 200, działa też zbiorcza akceptacja usterek. Zmiana progu z 30 na 29 i przebudowa skrzynki zmieniły treść pisma o statusie approved.
Eksport PDF i DOCX	READY do generowania	/inbox/{id}/document.pdf i .docx zwróciły 200. PDF miał nagłówek %PDF, DOCX otworzył się przez python-docx i miał 32 akapity. Starszy official-cases eksportuje DOCX. Trwałość zatwierdzonego eksportu ze skrzynki pozostaje problemem z poprzedniego wiersza.
Portal mieszkańca	READY jako demo	residents.py, /mieszkancy. Zgłoszenie zwróciło 201, a sprawdzenie kodu received. Test zdjęcia i moderacji przeszedł. Publiczne podsumowanie ukryło liczność poniżej progu 5. Portal wymaga próbki demo.
Laboratorium zmian	READY jako demo Smart City	52703a1, effects.py. Lista zwróciła 160 pozycji, szczegół serię miesięczną, biblioteka 20 kombinacji działania i typu ulicy. Profil oraz ranking zwróciły 200. Miarą efektu są zgłoszenia.
/v2, nowy portal i płynna animacja mapy	UNMERGED	bdeea6a, f136e8a na origin/front-end. W aktualnym kodzie /v2 nadal jest ds-pitch, a pismo zależy od passport.document. Nie są to kontrakty produkcyjnego API.
Analiza przyczynowa urazów i raport Impact przez Bielika	MISSING	effects.py analizuje zgłoszenia Smart City. Brakuje analizy liczby i ciężkości urazów przed/po, API scenariuszy z własnymi założeniami oraz generatora raportu Impact przez PCSS.


Ścieżki modułów w tabeli są w backend/app/, chyba że podano inny katalog.
3. Dane i zasilenie demo
Zbiór	Ścieżka w repozytorium	Zawartość i sposób użycia
Mała próbka SOR	data/synthetic/sor_demo.csv	5 wierszy, 4 przypadki, kontakty 3–5 czerwca 2026. POST /demo/import tworzy zbiór, job i warstwy demo. Dobra do pokazania importu, urazów i weryfikacji.
Duże zbiory SOR A i B	data/synthetic/sor_synthetic_A_10000.csv, sor_synthetic_B_10000.csv	12 219 i 12 258 wierszy, po 10 000 unikalnych przypadków, kontakty styczeń–grudzień 2025. Import przez /imports lub scripts/load_sor_datasets.py. Nadają się do obciążenia i porównania statystyk. sor_comparison_2025.csv ma 26 wierszy agregatów, więc trzeba go pominąć przy imporcie notatek, choć obecny loader próbuje go wysłać.
Wzorce ekstrakcji	contracts/medical-extraction.example.json, contracts/medical-extraction.schema.json, prototypes/reguly/testy/	120 przypadków z gold w czterech plikach przypadki_*.jsonl, w tym 60 kontrolnych. Dodatkowo 100 etykietowanych notatek SOR i 120 zgłoszeń testowych. gold to oczekiwane odpowiedzi. Wyniki wykonanej ekstrakcji powstają w restricted.extractions.result; nie znalazłem gotowego pełnego zrzutu wyników PCSS do wgrania.
SOR z punktami	scripts/seed_demo_links.py i prototypes/reguly/testy/	Uruchomiony seed dał 69 syntetycznych punktów i 69 połączeń z danymi miejskimi. Kontakt jest losowany w 2025 r. Wszystkie 69 ma event_date=null, a seed nie wstawia wpisów injury_findings. Zbiór nadaje się do mapy i powiązań, a panel obrażeń dla niego zwraca 0 potwierdzonych przypadków.
Publiczny Smart City	data/public/smart_city/zgloszenia_2019_2026.csv	124 846 wierszy, lipiec 2019 – grudzień 2026, daty, kategorie, adresy i współrzędne, bez opisów. Wczytuje python -m app.city_reports. Alternatywny eksport transportowy w data/public/poznan_opendata/ ma 93 234 wiersze i nie jest potrzebny do seeda.
OSM i warstwy miasta	data/public/osm_poznan/, data/public/poznan_opendata/	12 985 geometrii ulic do profilu, 4 425 odcinków rowerowych, 816 tramwajowych, 14 835 przejść, 3 558 sygnalizacji, 2 954 obiekty uspokojenia, 2 860 przejazdów przez tory, 42 osiedla i 38 liczników. python -m app.city_map ładuje warstwy obsługiwane przez mapę. Profil ulicy czyta ulice.geojson bezpośrednio.
Inwestycje demo	data/synthetic/zmiany_infrastruktury.csv, scripts/generate_infra_changes.py	160 syntetycznych zmian, 10 typów, rzeczywiste ulice OSM. Start od marca 2019 do grudnia 2025, zakończenie do lutego 2026. CSV czyta effects.py, bez importu do nowej tabeli.
Sprawy, rekomendacje i pisma	config/workflow.json, config/interventions.json, config/effects.json, backend/app/inbox.py	POST /inbox/rebuild tworzy na pełnym zbiorze ok. 110 spraw już bez SOR. dataset_id dodaje kontekst punktów SOR. Paszporty i dokumenty generują się przez API. Repozytorium nie wymaga gotowych plików PDF/DOCX ani zrzutu skrzynki.


4. RADAR Impact Engine
Niezależny prototyp można zrobić bez zmian w istniejącym backendzie. W wersji finałowej wykorzystałbym obecne /effects/* dla analizy zgłoszeń i osobny, jawnie syntetyczny scenariusz do zilustrowania analizy urazów. Obie metryki powinny mieć własne opisy i wykresy.
Potrzebne dane	Stan faktyczny
Daty i lokalizacje zdarzeń	Rzeczywiste daty i punkty zgłoszeń Smart City. SOR ma pola event_date, contact_date, location_id i mechanizm weryfikacji, ale repozytorium nie zawiera rzeczywistej historii pacjentów połączonej z punktami zdarzeń. W 69 punktach demo jest wyłącznie syntetyczna data kontaktu.
Urazy, ciężkość, pojazdy i mechanizmy	Kontrakt i baza obsługują rodzaj urazu, potwierdzenie, okolicę ciała, pojazd, mechanizm, hospitalizację i operację. Brak wspólnej skali ciężkości i wieloletniego zbioru SOR z datą, lokalizacją i urazem w tym samym rekordzie. Hospitalizacja i operacja mogą być osobnymi wskaźnikami, jeśli tak je nazwiemy.
Historyczna infrastruktura, terminy i typy inwestycji	Rzeczywisty wyciąg OSM obrazuje stan z grudnia 2026. Syntetyczny CSV ma typ, lokalizację i daty realizacji. Brak rzeczywistego rejestru wykonanych inwestycji i historycznego stanu infrastruktury dla badanych odcinków.
Koszty	Brak rzeczywistych kwot. Ranking ma etykiety mały, średni, duży z config/effects.json. Nie ma podstawy do obliczania złotówek na uniknięty uraz.
Natężenie ruchu	Rzeczywiste dane częściowe. Plik 38 liczników rowerowych zawiera m.in. średnią dzienną, sumę i datę aktualizacji. Brakuje porównywalnych historycznych szeregów ekspozycji dla odcinków, okresów i typów uczestników.
Obszary porównawcze	Częściowe. Są granice osiedli, geometra ulic, klasy ulic i dane zgłoszeń. Laboratorium porównuje lokalizację z resztą miasta oddaloną o ponad 300 m od zarejestrowanych zmian. Nie dobiera obszarów o podobnej ekspozycji ani trendzie przed interwencją.
Inne rzeczywiste źródła	data/public/psp_zdarzenia/psp_poznan_drogowe_2021_2025.csv ma 2 627 rekordów z datą, pojazdem, przyczyną, rannymi i zabitymi, bez współrzędnych odcinka. Są też 60 agregatów miesięcznych PSP i 738 rekordów BDL w data/public/gus_bdl/bdl_dane.csv. To kontekst do trendów, dostępny w plikach, bez wpięcia do Impact API.


Co potwierdziłem w Laboratorium. API zwróciło zakres od lipca 2020 do listopada 2026. Spośród 160 zmian 107 miało okna przed i po, a 53 były poza zakresem umożliwiającym ocenę. Metoda liczy deduplikowane zgłoszenia w promieniu 100 m, używa symetrycznych okien 12–24 miesięcy i wyłącza czas budowy z porównania. Zwraca liczności, wartość oczekiwaną, iloraz theta i przedział. Testy odzyskują sztucznie wstrzyknięte efekty. Nie weryfikują wpływu rzeczywistej inwestycji.

Na ekranie zmieniłbym etykiety typu „pomogło” na „mniej zgłoszeń niż w wariancie porównawczym” z widoczną informacją o syntetycznym rejestrze. Łączenie lokalnego wskaźnika zgłoszeń z zagranicznymi mnożnikami wypadków traktowałbym jako założenie scenariusza. Przedział z API nie uwzględnia wszystkich źródeł błędu, takich jak wybór miejsca interwencji, zmiany ruchu i regresja do średniej. rank() sumuje też pasujące SOR z całego wybranego zbioru ze zgłoszeniami z 12 miesięcy. Te liczby powinny być pokazane osobno.

Minimalny dodatkowy zestaw syntetyczny do pokazu urazów. Wystarczą 2 odcinki z różnymi interwencjami i po 2 porównywalne odcinki kontrolne, 12 pełnych miesięcy przed i po oraz osobny okres budowy. Dwa pliki lub dwa źródła w niezależnym module:
- interventions i sites — ID odcinka, geometria lub obszar, typ ulicy, typ zmiany, daty budowy, grupa porównawcza i opcjonalny koszt demonstracyjny.
- monthly_outcomes — odcinek, miesiąc, liczba zdarzeń, liczby urazów według jawnej skali demo, pojazd, mechanizm i ekspozycja. Jawne wartości 0, osobno oznaczone braki, source=synthetic w każdym rekordzie.
Dla wariantu „co, jeśli” można policzyć zakres przy zadanym mnożniku, podać założenia i pokazać wynik obok obserwacji. Bielik może później objaśniać policzone wcześniej liczby. Obecne API nie ma generatora takich raportów.
5. Handoff dla Patryka
Uruchomienie i dane
Z katalogu repozytorium na wersji zawierającej 52703a1, z lokalnym .env przygotowanym z .env.example:
docker compose -f compose.yaml -f compose.app.yaml up -d --build
docker compose -f compose.yaml -f compose.app.yaml exec -T backend python -m app.city_reports
docker compose -f compose.yaml -f compose.app.yaml exec -T backend python -m app.city_map

curl -fsS -X POST -H 'Authorization: Bearer demo-analyst' \
  http://127.0.0.1:8000/api/v1/demo/import
Z odpowiedzi zapisać dataset_id i job_id. Czekać na GET /jobs/{job_id} ze statusem succeeded. Do powiązań na mapie załadować drugi zbiór:
docker compose -f compose.yaml -f compose.app.yaml cp \
  prototypes/reguly/testy backend:/tmp/testy
docker compose -f compose.yaml -f compose.app.yaml exec -T backend \
  python - /tmp/testy < scripts/seed_demo_links.py

curl -fsS -X POST -H 'Authorization: Bearer demo-analyst' \
  'http://127.0.0.1:8000/api/v1/inbox/rebuild?dataset_id=<UUID-zbioru-pitch>'
UUID zbioru SOR · demo z miejscami (pitch) zwraca GET /datasets. Próbkę 4 przypadków warto zachować osobno na ekran urazów i importu. Przed demem zbudować skrzynkę raz i wstrzymać zmianę progów oraz ponowną przebudowę po akceptacji spraw, dopóki trwałość pisma nie zostanie poprawiona.
Ustawienie	Wartość
Porty domyślne	Next.js 3000, FastAPI 8000, PostgreSQL 5432. Nadpisania przez RADAR_UI_PORT, RADAR_API_PORT, RADAR_DB_PORT.
Baza i migracje	POSTGRES_PASSWORD wymagane, POSTGRES_DB=radar_brd, POSTGRES_USER=radar domyślnie. Compose uruchamia db, migrate, backend, worker, frontend. migrate nadaje role, aplikacja korzysta z RADAR_DB_ROLES wewnątrz kontenera.
Proxy Next.js	W Compose BACKEND_INTERNAL_URL=http://backend:8000. Dla Next.js uruchomionego na hoście http://127.0.0.1:8000. Frontend odpytuje własne /api/v1/*. Wyłączyć albo usunąć RADAR_LOCAL_MOCK=1 w przebiegu odbiorowym.
Role	DEMO_AUTH_ENABLED=true dla demo. Bearer demo-analyst, demo-officer, demo-manager. Analityk obsługuje import, recenzję SOR i moderację, urzędnik lub kierownik podejmują decyzje. RADAR_ACCOUNTS to konfiguracja kont imiennych. Publiczny portal nie wymaga tokena.
Bielik	Stabilny przebieg z LLM_MODE=mock. Dla próby PCSS LLM_MODE=pcss, PCSS_API_KEY wyłącznie w środowisku workera, PCSS_API_URL=https://llm.hpc.psnc.pl/v1/chat/completions, PCSS_MODEL=Bielik-11B-v3.0-Instruct. ALLOW_REAL_IMPORT=false na pokaz.


Kontrakt HTTP
Ścieżki poniżej mają prefiks /api/v1. Pełne parametry i schematy wejść są w Swagger UI i OpenAPI JSON po uruchomieniu backendu. Wiele odpowiedzi FastAPI nie ma zadeklarowanego response_model, więc typy frontendowe warto oprzeć również na rzeczywistych odpowiedziach oraz kodzie zwracającym pola.

scope oznacza wymagany dataset_id typu UUID i opcjonalne date_from, date_to, vehicle, age_band, district, mechanism, problem, time_basis=contact_date|event_date. Standardowa paginacja to limit=50, offset=0, maks. 200. bbox podaje się jako west,south,east,north. Daty w zapytaniach są w formacie YYYY-MM-DD.
Obszar	Metody i ścieżki	Wejście i wynik
Stan aplikacji	GET /health/live, /health/ready, /session	Stan usług. Sesja zwraca role, actor, demo, llm_mode.
Zbiory i import	GET /datasets; POST /imports/preview, /imports, /demo/import; GET /imports/{id}; POST /imports/{id}/extract	Preview i import używają multipart/form-data. file, opcjonalne mapping jako JSON w polu tekstowym. Import dodatkowo dataset_name, mode=synthetic|real, opcjonalne cleared. Wynik zawiera raport walidacji, a import także import_id, job_id, dataset_id.
Zadania	GET /jobs?dataset_id=…, /jobs/{id}; POST /jobs/{id}/retry	Paginacja dla listy. Job zwraca m.in. status, progress, last_error_code.
Recenzja SOR	GET /review, /review/coverage, /review/effectiveness z dataset_id; PATCH /review/{id}	Lista ma result, errors, version, notes, dane reguł. PATCH przyjmuje decision=approve|reject|correct, reason, expected_version, opcjonalne result zgodne ze schematem ekstrakcji i location z longitude, latitude, district, source. Strefa analityka.
Analiza SOR	GET /analytics/summary, /analytics/breakdown; POST /problems/recompute; GET /problems, /problems/{id}	scope dla zestawień i przeliczenia. breakdown wymaga group_by=vehicle|mechanism|injury|time|age_band. Zwraca m.in. items[{key,count}], przy urazach także assertion. Podsumowanie zwraca liczności i pokrycie.
Mapa zbioru	GET /map/layers, /map/features, /map/poznan/{layer}	Pierwsze dwa używają scope. features wymaga layer=cases|infrastructure|reports|works, opcjonalnie bbox, zwraca FeatureCollection. Publiczna ścieżka /map/poznan obsługuje cycling i tram.
Smart City	POST /city/reports/import; GET /city/reports/summary, /city/reports, /city/clusters, /city/links	Import ładuje publiczny plik z obrazu. Lista przyjmuje problem, transport=transport|other|uncertain, cluster_id, duplicates, paginację. Skupiska przyjmują problem, opcjonalny dataset_id, limit do 500 i zwracają items, reason. Powiązania wymagają dataset_id.
Mapa miasta	POST /city/map/import; GET /city/map/layers, /city/map/layer/{layer}, /city/map/check	Katalog zwraca items[{layer,label,count,geometry,source}]. Warstwa przyjmuje bbox i zwraca GeoJSON. Kontrola przyjmuje lat, lon, problem i zwraca działania oraz uzasadnienia.
Skrzynka	GET /inbox, /inbox/{id}; POST /inbox/rebuild, /inbox/{id}/decision, /inbox/approve-batch; GET i PUT /inbox/settings	Lista kind=defect|request, status=new|approved|rejected. Paszport zwraca m.in. years, sor, horizons, ranking, history, recipient, recipient_reason, document:null. Rebuild przyjmuje opcjonalny dataset_id. Decyzja {"status":"approved","reason":"…"} albo rejected. Zbiorczo tylko usterki {"ids":["UUID"],"confirmed":true}. PUT przyjmuje defect.min_reports, request.min_reports, request.min_sor_cases.
Dokument ze skrzynki	GET /inbox/{id}/document, /document.pdf, /document.docx	JSON ma number, date, recipient, subject, body[], sources, limitations, status. Pliki zwracane binarnie z Content-Disposition.
Wersjonowane sprawy SOR	POST /problems/{id}/official-cases; GET /official-cases, /official-cases/{id}; PATCH /official-cases/{id}	Lista używa scope, paginacji i opcjonalnego status. Edycja przyjmuje expected_version, recipient, subject, requested_action, justification.
Wersjonowanie, decyzja i eksport SOR	POST /official-cases/{id}/documents, /approve, /transition; GET /official-cases/{id}/documents/{version}, /documents/{version}/download	Utworzenie wersji przyjmuje expected_version. Akceptacja dodatkowo document_hash i confirmed. Przejście przyjmuje status, reason, expected_version, opcjonalne confirmed. Typowe przejścia to in_review, rejected, reopened, submitted, in_progress, resolved, evaluated. Download zwraca DOCX i może zmienić status na exported.
Portal	GET /public/summary; POST /citizen/reports, /citizen/status; GET /citizen/moderation, /citizen/moderation/{id}/photo; PATCH /citizen/moderation/{id}	Zgłoszenie przyjmuje category=surface|crossing|obstacle|other, description, latitude, longitude, opcjonalne photo w base64. Status przyjmuje {"receipt":"…"}. Moderacja wymaga analityka, lista używa dataset_id, PATCH przyjmuje status=published|dismissed.
Impact	GET /effects/changes, /effects/changes/{change_id}, /effects/library, /effects/profile, /effects/rank	Lista ma opcjonalny verdict, zwraca data_from, data_to, summary, method, items. Szczegół dodaje series[]. Biblioteka ma version, note, items. Profil i ranking wymagają lat, lon. Ranking przyjmuje też problem i opcjonalny dataset_id, zwraca place, tram, causes, ranking, rejected, note.


Przykłady z audytu, skrócone do pól potrzebnych w UI
{
  "case_count": 4,
  "confirmed_location_count": 0,
  "unknown_location_count": 4,
  "confirmed_injury_case_count": 2,
  "unknown_event_date_count": 4,
  "mode": "synthetic",
  "time_basis": "contact_date"
}
{
  "data_from": "2020-07",
  "data_to": "2026-11",
  "summary": {
    "pomogło": 13,
    "za mało zdarzeń": 59,
    "brak pewnego efektu": 31,
    "nie do oceny": 53,
    "pogorszyło": 4
  }
}
{
  "id": "ZM-001",
  "measure": "zgłoszenia transportowe Smart City (wszystkie)",
  "series": [
    {"month": "2020-07", "phase": "przed", "site": 0, "comparison": 21}
  ]
}
{"status": "received"}
Najważniejsze ryzyka integracyjne
1. ds-pitch powoduje 422. Każde wywołanie SOR musi użyć UUID z /datasets. W /v2 są też zapasowe liczby, w tym 69 SOR, wyświetlane po błędzie API. Pokazać stan ładowania, brak danych albo błąd.
2. Paszport zwraca document:null. Należy pobierać /inbox/{id}/document osobno. /inbox/{id}/decision dopuszcza approved i rejected. Nie obsługuje przywrócenia do new, które występuje w UI makiety.
3. Filtr czasu wymaga decyzji o semantyce. Do pokazania aktywnych historycznie skupisk potrzebne są ich daty w GeoJSON. Do mapy „ile zgłoszeń wpłynęło w tych dniach” potrzeba dodatkowo agregacji zgłoszeń wewnątrz wybranego okna. Filtr na first_at/`last_at` z zachowaniem całkowitego report_count tego nie daje.
4. Uprawnienia i błędy są częścią UI. /review i /review/effectiveness zwracają 403 urzędnikowi. Pokazywać analitykowi sekcję recenzji. Obsłużyć 409 przy konflikcie wersji, 422 przy walidacji i error.request_id w zgłoszeniach problemów. Datę kontaktu i datę zdarzenia opisywać osobno.
5. Kolejność seedów ma znaczenie. Laboratorium i ranking potrzebują danych Smart City i OSM. evaluate_all() zakłada, że ma miesiące z danymi. Na świeżej bazie przed seedem brakuje obsługi pustego stanu. Dla demo warto mieć jeden przebieg startowy, który sprawdza liczności i odpowiedzi API przed pokazem.
6. Decyzje na finał
1. Czy Oli wrzucił wszystko, czego potrzebuje Patryk? Prawie wszystko do podstawowego UI. Brakuje poprawnego kontraktu mapy w czasie, trwałej wersji zatwierdzonego pisma i pustych stanów Laboratorium. Pełny Impact medyczny ma osobne braki danych i API.
2. Czy Patryk może rozpocząć integrację z main? Tak. Może od razu integrować przegląd, warstwy, skrzynkę, osobny endpoint dokumentu, portal i ekran Laboratorium. Odbiór powinien nastąpić z FastAPI i wyłączonym mockiem frontendu.
3. Czy mamy komplet danych demonstracyjnych na prezentację? Tak dla przepływu miejskiego, importu SOR, mapy, pisma i Laboratorium zgłoszeń. Na prezentację wpływu inwestycji na ciężkość urazów potrzeba dodatkowego, wieloletniego scenariusza syntetycznego.
4. Czy możemy stworzyć niezależny RADAR Impact Engine na obecnych danych? Tak jako prototyp. Obecne API wystarcza do widoku przed/po dla Smart City. Pokaz medyczny można dołożyć z osobnego pliku syntetycznego. Brakuje podstaw do oceny rzeczywistego efektu zdrowotnego lub wiarygodnej predykcji.
5. Czego konkretnie brakuje? Zamrożenia pisma i potwierdzenia adresata, czasowej warstwy skupisk, ochrony opisów Smart City i zielonych testów regresji. Dla medycznego Impact dodatkowo rzeczywistego rejestru inwestycji, historii infrastruktury, ekspozycji, kosztów i wieloletnich geolokalizowanych urazów ze spójną skalą ciężkości.
6. Podział pracy. Oli: najpierw zamrozić zatwierdzony dokument, domknąć kontrakt dat i pustych stanów oraz ujednolicić definicję i test DBSCAN. Patryk: usunąć zależności /v2 od ds-pitch, podpiąć dokument, role i /effects/*, oznaczyć źródła oraz odtworzyć test E2E od CSV do pobrania pisma. Jeśli czas będzie krótki, na finał pokazać jedną działającą ścieżkę decyzji i jeden przykład z Laboratorium. Integrację GTFS, streszczanie przez Bielika i predykcję zostawić poza krytyczną ścieżką.