# Architektura i stack

## Decyzje
| Warstwa | Technologia | Uzasadnienie |
|---|---|---|
| UI | Next.js, TypeScript, Tailwind, shadcn/ui, Lucide | szybkie składanie prostego panelu |
| Wykresy | Recharts | maksymalnie 1–2 wykresy na ekran, szczegóły na żądanie |
| GIS | MapLibre GL JS; deck.gl opcjonalnie | warstwy GeoJSON, klastery i opcjonalne 3D |
| API | Python 3.12, FastAPI, Pydantic v2, httpx | typowane kontrakty i integracja LLM |
| DB | PostgreSQL 16 + PostGIS, SQLAlchemy 2, Alembic | relacje, agregacje i geometrie |
| Dane | pandas; standardowa biblioteka CSV dla importu strumieniowego | szybka analiza |
| Dokumenty | python-docx, Jinja2 (StrictUndefined) | gotowy edytowalny DOCX; opcjonalny PDF |
| Testy | pytest, Playwright, testy TypeScript | kontrola przekrojowa |
| Dev/Deploy | Docker Compose | jedna komenda; bez K8s/Kafki |
Wybierz aktualnie wspierane wersje paczek na etapie implementacji i zapisz lockfile. Nie dodawaj zależności bez potrzeby.

## Kontenery i sieć
- db (PostGIS): port 5432 na localhost w dev; named volume; healthcheck; rozszerzenie PostGIS w init.
- backend: FastAPI z uvicorn, wewnętrzny port 8000, DB przez host db, sekret PCSS tylko po stronie serwera.
- worker: ten sam obraz co backend, uruchamia `python -m app.worker`; przetwarza trwałe zadania z PostgreSQL.
- frontend: Next.js, port 3000 na localhost; proxy /api do backendu (server-side). Brak publicznego klucza PCSS.
- worker i backend używają tej samej migracji. Backend startuje po zdrowej DB; przed startem aplikacji migracja `alembic upgrade head` w jednym procesie. Ustal i przetestuj procedurę, unikaj jednoczesnych migracji.
- tryb demo: mock stubs, brak kontaktu z PCSS; jawny baner. Dla wdrożenia: reverse proxy TLS, SSO, backup, autoryzacja, monitoring, retencja; nie wystawiać DB publicznie.

## Przepływ
```mermaid
flowchart TD
  A[CSV SOR / dopuszczone opisy badań] --> B[Import + kontrola jakości]
  B --> C[(Strefa medyczna / ograniczony dostęp)]
  C --> D[Worker ekstrakcji]
  D --> R[Etap 0: słownik i reguły z cytatem]
  R -->|pewne| F
  R -->|niepewne| E[PCSS Bielik]
  E --> F[Walidacja JSON + reguły dowodów]
  F -->|niepewne| G[Weryfikacja uprawnionego analityka]
  F --> H[Ustrukturyzowane fakty]
  G --> H
  H --> I[Agregacje w Postgres]
  S[Zgłoszenia Smart City] --> SA[Adapter: bez danych zgłaszającego]
  SA --> SF[Filtr transportowy: kategoria → słowa → LLM]
  SF --> K
  J[Infrastruktura OSM / GTFS / utrudnienia] --> K[PostGIS / geolokalizacja]
  K --> I
  J --> X[Kontrola: czy element już istnieje]
  X --> L
  I --> L[Silnik decyzji + katalog działań]
  L --> M[Generator spraw: usterka albo wniosek]
  M --> N[Panel urzędnika: weryfikacja, podpis i eksport]
  N --> O[Rejestr interwencji / ocena efektu]
  I --> P[Widok publiczny: tylko bezpieczne agregaty]
```

## Moduły backendu
- ingestion: source adapters, import CSV i raport, idempotency hash, walidacja, mapowanie.
- rules (v3): słownik wzorców, okno negacji, gazeter ulic Poznania; zwraca pola z cytatem i listę powodów do LLM. Deterministyczny, bez sieci, testowalny bez klucza.
- residents (v3): adapter Smart City, filtr transportowy, łączenie duplikatów (to samo miejsce i problem), tabela routingu adresatów.
- medical: ekstrakcja LLM i kontrola zgodności, normalizacja taksonomii, wersjonowanie źródeł.
- analytics: SQL agregacji, liczebności i pokrycie danych; bez generowania liczb przez LLM.
- geospatial: geokodowanie tylko miejsca zdarzenia z dozwolonego źródła, dokładność, warstwy publiczne; bez automatycznego wysyłania opisów do geokoderów zewnętrznych.
- decisions: grupowanie, ranking z metrykami i jawnymi wagami, wersjonowanie katalogu, gotowy pakiet dowodów.
- documents: szablon i render DOCX, wersjonowane snapshoty, walidacja wymaganych pól.
- reports: odczyt/eksport agregatów + workflow i monitoring.
- core: settings, db, auth, audit, errors, job queue.

## Kolejka zadań (bez Redis)
Tabela jobs: pending/running/retry/succeeded/failed/cancelled, attempts/max_attempts, next_run_at, locked_at/lease_until, progress, dedup_key. Worker pobiera w transakcji za pomocą SELECT FOR UPDATE SKIP LOCKED, zatwierdza lease przed zapytaniem HTTP. Retry z backoff, odzyskanie porzuconych lease, idempotentne upsert wyników. Nie trzymaj transakcji DB podczas zapytania LLM. Domyślna współbieżność 2 (konfigurowalna); dostosuj do limitów PCSS.

## Strefy danych
W MVP jedna instancja z odrębnymi schematami/rolami restricted i city (syntetyczne dane mogą działać w całym środowisku). Docelowo osobne systemy, eksport tylko zatwierdzonej i zminimalizowanej warstwy. Panel miejskiego urzędnika nie może pobierać surowych notatek ani obrazów. Ref dowodu to identyfikator źródłowy bez ujawniania treści, uprawniony analityk może sprawdzić materiał w swojej strefie.
