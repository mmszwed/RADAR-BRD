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
