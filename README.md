# RADAR BRD · Poznań

RADAR BRD prowadzi analityka i urzędnika od importu notatek SOR przez weryfikację dowodów do zatwierdzonej wersji pisma w DOCX. Dostarczona próbka zawiera cztery fikcyjne przypadki i pięć notatek. Dwa przypadki mają potwierdzony uraz. We wszystkich czterech lokalizacja zdarzenia jest nieustalona.

## Start

Wymagany jest Docker z Compose v2. W katalogu RADAR-BRD wykonaj:

```sh
# Tylko przy pierwszym uruchomieniu, jeśli brakuje lokalnej konfiguracji
test -f .env || cp .env.example .env
```

Ustaw własne POSTGRES_PASSWORD w .env przed utworzeniem wolumenu. Domyślny LLM_MODE=mock pozwala uruchomić demonstrację bez klucza. Pierwsze budowanie obrazów wymaga pobrania zależności.

```sh
docker compose -f compose.yaml -f compose.app.yaml up -d --build
docker compose -f compose.yaml -f compose.app.yaml ps
```

Panel działa pod [localhost:3000](http://localhost:3000). Kontrakt API jest dostępny w [OpenAPI](http://localhost:8000/docs), a gotowość usług można sprawdzić przez [proxy Next.js](http://localhost:3000/api/v1/health/ready). PostgreSQL 16 z PostGIS używa wolumenu radar_db. Migrator jednorazowo wykonuje Alembic i nadaje prawa dwóm loginom SQL. Hasła loginów zapisuje w lokalnym wolumenie radar_roles. Kontenery aplikacyjne odczytują ten wolumen. Klucz PCSS jest przekazywany tylko workerowi. Obraz PostGIS działa na tym Macu ARM przez emulację linux/amd64.

## Demonstracja od CSV do DOCX

1. Jako **Analityk · demo** wybierz **Źródła i jakość → Wczytaj próbkę SOR**. Ten sam importer przyjmuje własny syntetyczny CSV, pozwala przypisać nagłówki, obejrzeć podgląd i raport błędnych wierszy. Plik ma limit 5 MB. Rozpoznawane kodowania to UTF-8 z opcjonalnym BOM i Windows-1250. Obsługiwane separatory to przecinek, średnik i tabulator.
2. Poczekaj na zakończenie ekstrakcji. **Przegląd** pokazuje liczby z SQL. **Źródła i jakość** pokazują stan zadań, procent przetworzenia, przypadki do weryfikacji i braki. Mock ma adnotacje dla tekstów dostarczonej próbki. Inny tekst trafia do kolejki analityka. Analityk może porównać wynik z notatką, poprawić go, zatwierdzić lub odrzucić z uzasadnieniem.
3. Wybierz **Urzędnik · demo**, ten sam zbiór i **Otwórz paszport**. Przy zmienionych filtrach użyj **Problemy → Przelicz problemy**. Paszport zawiera okres, licznik i mianownik, pokrycie lokalizacji, mechanizm, działania, składniki oceny i alternatywy. Wiarygodność katalogu wymaga potwierdzenia przez inżyniera. Dla tej próbki proponowane działanie ma zakres ogólnomiejski.
4. Wybierz **Utwórz projekt sprawy → Edytuj projekt**. Wpisz demonstracyjnego adresata, zapisz wersję i wybierz **Przekaż do zatwierdzenia**. Po sprawdzeniu treści oraz adresata zaznacz potwierdzenie i wybierz **Zatwierdź wersję → Pobierz DOCX**. Historia rejestruje wersje, akceptację i eksport. Oznaczenie faktycznego przekazania wymaga osobnego potwierdzenia i powodu.
5. Na **Mapie** przełączaj warstwy i filtry. Próbka nie ma punktów medycznych. Osobna warstwa pokazuje fikcyjną infrastrukturę i zgłoszenie. Podkład ulic Poznania wymaga połączenia z [OpenStreetMap](https://www.openstreetmap.org/copyright). Przycisk **Pokaż Poznań** przywraca widok centrum. Trasy rowerowe i torowiska pochodzą z lokalnych plików OSM i można je przełączać także przy niedostępności kafli. Filtry zbioru dotyczą wyłącznie jego obiektów. Obiekty mają też wykaz tekstowy dostępny bez WebGL.

Próbkę można również wczytać przez tę samą ścieżkę HTTP poleceniem:

```sh
docker compose -f compose.yaml -f compose.app.yaml exec -T backend python -m app.seed_demo
```

## Porównanie dwóch zbiorów po 10 000 przypadków

W trybie mock wczytaj [wariant A](data/synthetic/sor_synthetic_A_10000.csv) i [wariant B](data/synthetic/sor_synthetic_B_10000.csv) pod różnymi nazwami. W panelu przełączaj zbiory z tym samym filtrem daty kontaktu. Wszystkie daty kontaktu w 2025 r. są sparowane. W A przeważają nierówności nawierzchni, w B przejazdy przez torowiska. [Zestawienie miesięczne i roczne](data/synthetic/sor_comparison_2025.csv) zawiera oczekiwane liczności po deduplikacji. Każdy wariant ma 100 celowo powtórzonych wierszy.

Generator korzysta z pięciu syntetycznych tekstów obsługiwanych przez mock. Pozwala sprawdzić import i agregacje przy większym obciążeniu. Wszystkie lokalizacje i daty zdarzenia są nieustalone.

Polecenie `python3 scripts/generate_comparison.py` odtwarza trzy pliki. Przy uruchomionym lokalnym API i zainstalowanych zależnościach backendu `backend/.venv/bin/python scripts/generate_comparison.py --load` dodatkowo importuje oba warianty, przelicza problemy i sprawdza wyniki roczne oraz miesięczne.

## Dostęp i PCSS

Lokalne role demonstracyjne działają wyłącznie na zbiorach synthetic. Przełącznik ról służy do prezentacji. Konta imienne ustawia się przez RADAR_ACCOUNTS jako tablicę obiektów z polami actor, role, token i datasets. Dopuszczone role to analyst, officer i manager. Datasets zawiera nazwy dozwolonych źródeł. Token jest obsługiwany w panelu **Konto imienne** oraz jako Bearer w API. Dla środowiska imiennego ustaw DEMO_AUTH_ENABLED=false. Wysłanie rzeczywistego pliku wymaga dodatkowo ALLOW_REAL_IMPORT=true, trybu PCSS, uprawnionego analityka oraz potwierdzenia uprzedniej anonimizacji i dopuszczenia materiału. Aplikacja nie anonimizuje samodzielnie swobodnego tekstu.

Ustaw LLM_MODE=pcss i PCSS_API_KEY w lokalnym .env i odtwórz usługi poleceniem startowym. Worker korzysta z https://llm.hpc.psnc.pl/v1/chat/completions i modelu Bielik-11B-v3.0-Instruct. Wysyła pseudolosową referencję przypadku, ograniczony zestaw nagłówków notatki oraz dopuszczony tekst. Pomija źródłowy identyfikator pacjenta i narodowość. Każdy rzeczywisty wynik modelu wymaga analityka przed publikacją. Kolejka ponawia timeout, 429 i 5xx, respektuje Retry-After i domyślnie wykonuje maksymalnie trzy próby. Po naprawie konfiguracji analityk może ponowić nieudane zadanie.

Niezależna próba połączenia przesyła jedno ustalone fikcyjne zdanie. Działa także przy LLM_MODE=mock i wymaga ważnego klucza:

```sh
docker compose -f compose.yaml -f compose.app.yaml exec -T worker python -m app.smoke_pcss
```

Sprawdzono rzeczywisty endpoint, model, obsługę response_format=json_schema oraz zgodność wartości bicycle i cytatu na tej próbce. Do pomiaru jakości klinicznej wciąż potrzebny jest niezależnie oceniony zbiór.

## Model danych i reguły

- Przypadek jest unikalny w obrębie źródła i trybu. Import rozróżnia przypadek, wersje notatek, ustalenia medyczne oraz opcjonalne zdarzenie drogowe. Wielu urazów jednego przypadku nie sumuje się jako wielu przypadków. Powtórzenie importu jest idempotentne.
- Opcjonalne kolumny typ_zrodla, modalnosc i status_opisu zachowują metadane wcześniej sporządzonego opisu. Wartości obejmują odpowiednio clinical_note/radiology_report/hospital_diagnosis/other, XR/CT/MR/US/OTHER/unknown i final/preliminary/amended/unknown. Opisy i oznaczenia badań pozostają w schemacie restricted.
- Etap miejski otrzymuje zatwierdzone kategorie oraz niejawne referencje. Cytaty, źródłowe klucze i uzasadnienia korekt pozostają w strefie ograniczonej. Widok jakości udostępnia liczności. Domyślną podstawą czasu jest data kontaktu. Filtr dzielnicy wymaga zweryfikowanego miejsca zdarzenia.
- Ranking najpierw sprawdza warunki katalogu, następnie łączy bezpośredniość działania, pokrycie lokalizacji i udział przypadków. Wagi oraz minimalną liczność grupy definiuje .env.example. Liczebności i podstawa źródłowa są zamrażane przy tworzeniu projektu. Edycja zatwierdzonego pisma tworzy nową wersję wymagającą akceptacji.
- [Portal demonstracyjny mieszkańca](http://localhost:3000/mieszkancy) publikuje wyłącznie zbiorczą liczebność syntetycznej próbki po przekroczeniu lub osiągnięciu progu (domyślnie 5). Publiczne filtry są wyłączone. Zgłoszenie tekstowe można śledzić kodem odbioru. Analityk widzi sąsiednie zgłoszenia tej samej kategorii do 50 m i decyduje o publikacji punktu. Warstwa miejska zawiera wyłącznie kategorię i geometrię. Zgłoszenie nie zwiększa liczby przypadków SOR.

## Weryfikacja

Pełny odbiór wymaga dodatkowo Node.js 22.13+ i lokalnego Google Chrome. Skrypt tworzy osobny projekt Compose z pustą bazą i losowymi portami localhost, uruchamia migracje, Ruff, pytest, sprawdzenie TypeScript, ESLint i Playwright. Po teście usuwa kontenery i wolumeny tej instancji. Operacyjny zbiór demonstracyjny zachowuje stan.

```sh
./scripts/test-stack.sh
python3 scripts/check-secrets.py
```

Praca nad pojedynczym modułem:

```sh
cd backend
python3.12 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python -m pytest -q
.venv/bin/ruff check app migrations tests
cd ../frontend
npm ci
npm run typecheck
npm run lint
npm run build
```

Lokalne pytest bez RADAR_TEST_DB=1 pomija testy wymagające migrowanego PostGIS. Pełny odbiór wykonuje je na prawdziwej bazie. Do oceny na oznaczonych danych służy python -m app.quality GOLD.jsonl PREDICTIONS.jsonl uruchamiane w strefie ograniczonej. Każdy wiersz ma strukturę kontraktu, z tym samym case_ref w parze plików. Wynik zawiera TP, FP, FN, precision, recall, F1 i liczbę nieznanych wartości per pole, oddzielnie dla statusów urazu.

## Kierunek v3 i stan integracji

Kolejny etap łączy urazy z SOR ze zgłoszeniami mieszkańców ze Smart City Poznań. Elementy planu:
- reguły przed PCSS, pomiar ich pokrycia i walidacja dowodów;
- filtr spraw transportowych;
- sprawdzanie na mapie, czy proponowany element już istnieje;
- dwa strumienie spraw: usterka i wniosek o zmianę.

Worker uruchamia reguły dla nowych ekstrakcji. Analityk w **Źródła i jakość** widzi pochodzenie wyniku, powody skierowania do dalszej oceny i cytaty. Starsze wyniki zachowują poprzednie wersje. Próbki mock mają osobny licznik. Przy niepełnym dopasowaniu tryb mock kieruje rekord do analityka, a tryb PCSS korzysta z pełnego kontraktu ekstrakcji. Ograniczony zestaw jednoznacznych konstrukcji może ominąć PCSS. Weryfikacja analityka pozostaje obowiązkowa dla wyników reguł i modelu.

Uruchom `backend/.venv/bin/python scripts/evaluate_rules.py` z katalogu projektu, aby sprawdzić kwalifikację całych przypadków do PCSS bez wysyłania danych. Wyniki i kolejność prac zawiera [PROGRESS.md](PROGRESS.md). Dla nowej wersji wykonaj komendę startową z przebudową obrazów. Migracja 0009 zapisuje ślad reguł w strefie ograniczonej.

Działający prototyp słownika i reguł ze zbiorami testowymi i danymi miejskimi jest w [prototypes/](prototypes/README.md) (`python3 -I prototypes/reguly/silnik.py ocen`, bez Dockera i klucza). Zakres i kryteria: F11–F16 w [PRD](docs/01_PRD.md), zadania T19–T24 w [TASKS.md](TASKS.md), decyzje v3 w [10_DECISIONS.md](docs/10_DECISIONS.md).

## Dokumentacja i granice wdrożenia

[Zadania](TASKS.md) · [Checkpointy](CHECKPOINTS.md) · [Postęp i wyniki](PROGRESS.md) · [Decyzje implementacyjne](docs/10_DECISIONS.md)

[Źródła danych](docs/11_ZRODLA_DANYCH.md) · [Analiza przyczyn](docs/12_ANALIZA_PRZYCZYN.md)

[PRD](docs/01_PRD.md) · [Architektura](docs/02_ARCHITECTURE.md) · [Dane](docs/03_DATA_MODEL.md) · [LLM](docs/04_LLM.md) · [API](docs/05_API.md) · [UX](docs/06_UX_WORKFLOW.md) · [Implementacja](docs/07_IMPLEMENTATION.md) · [Bezpieczeństwo](docs/08_SECURITY_QUALITY.md) · [Roadmapa](docs/09_ROADMAP.md)

MVP obejmuje lokalny obieg pisma do eksportu i ręcznego odnotowania przekazania. Rzeczywisty podpis elektroniczny, EZD, automatyczna wysyłka, zewnętrzne źródła miejskie i integracje medyczne wymagają odrębnego wdrożenia. Dokumentacja SOR w tym zakresie nie daje mianownika ekspozycji ani pełnej liczby wypadków w mieście. Przed pilotażem pozostają uzgodnienia z dostawcami i IOD, procedury dostępu i retencji, backup i odtwarzanie, katalog zatwierdzony przez specjalistę oraz ocena ekstrakcji na niezależnych danych.

### Rejestr korespondencji w panelu miejskim

Rozwiń sprawę w skrzynce i otwórz **Pismo A4**. Po zatwierdzeniu i faktycznym przekazaniu pisma poza RADAR wybierz **Odnotuj przekazanie**. W zakładce **Wysłane wnioski** znajdziesz adresata, działania z pisma, czas od przekazania oraz aktualny stan odpowiedzi. Aplikacja nie wysyła pism do jednostek miejskich. Przy aktualizacji istniejącej bazy Compose uruchamia migrację 0015.
