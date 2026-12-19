# RADAR BRD — pakiet startowy dla Codexa

**Cel:** automatycznie przekształcać dokumentację SOR dotyczącą rowerów i hulajnóg oraz dane miejskie w uzasadnione, gotowe do weryfikacji, podpisania i wysłania sprawy urzędowe. Interfejs ma być prosty: problem → dowody → działanie → gotowy dokument.

## Start
1. Rozpakuj pakiet do nowego repozytorium (pliki w jego katalogu głównym).
2. W terminalu: `git init`, następnie `cp .env.example .env`.
3. Ustaw własne hasło bazy i klucz PCSS w lokalnym `.env`. Nie commituj klucza ani danych medycznych.
4. `docker compose up -d db` uruchamia PostgreSQL/PostGIS. 
5. Otwórz repo w Codexie i przekaż polecenie z `AGENTS.md` oraz `docs/07_IMPLEMENTATION.md`.
6. Po utworzeniu aplikacji i Dockerfile uruchom pełny system: `docker compose -f compose.yaml -f compose.app.yaml up --build`.

## Dokumentacja (kolejność czytania)
- [PRD](docs/01_PRD.md) — produkt, użytkownicy, funkcje i granice.
- [Architektura i stack](docs/02_ARCHITECTURE.md) — komponenty, przepływy, deployment.
- [Dane i baza](docs/03_DATA_MODEL.md) — encje, model medyczny, geolokalizacja.
- [Integracja LLM](docs/04_LLM.md) — endpoint PCSS, schemat, prompty, walidacja.
- [API](docs/05_API.md) — kontrakty frontend/backend.
- [UX i workflow](docs/06_UX_WORKFLOW.md) — ekrany, dokument, zatwierdzenie.
- [Implementacja i testy](docs/07_IMPLEMENTATION.md) — podział prac, DoD, scenariusz demo.
- [Bezpieczeństwo i jakość](docs/08_SECURITY_QUALITY.md).
- [Roadmapa](docs/09_ROADMAP.md).
- `contracts/medical-extraction.schema.json` — przykładowy ścisły kontrakt wyników AI.
- `config/interventions.json` — demonstracyjny katalog działań (do zatwierdzenia przez specjalistę).
- `compose.yaml`, `compose.app.yaml`, `.env.example` — konfiguracja startowa.
- `AGENTS.md` — instrukcje dla agentów kodujących.

**Status:** specyfikacja i konfiguracja startowa; brak zaimplementowanego frontendu/back-endu. Endpoint i model PCSS pochodzą z informacji zespołu; nie sprawdzano połączenia bez klucza. Dane demonstracyjne muszą być jawnie oznaczone. Nie zakładamy, że SOR reprezentuje wszystkie wypadki w Poznaniu.

## Próbki
`data/synthetic/sor_demo.csv` zawiera 4 fikcyjne przypadki i 5 notatek, a `contracts/medical-extraction.example.json` jest walidowanym przykładem wyniku dla SYN-001 (referencje notatek N1/N2 należy przypisać podczas importu). To mały fixture testowy, nie zbiór do wyznaczania statystyk miasta. Na Macu ARM sprawdź dostępność manifestu obrazu PostGIS; jeśli nie ma wersji ARM64, użyj zgodnego obrazu lub jawnego linux/amd64 z emulacją po weryfikacji.
