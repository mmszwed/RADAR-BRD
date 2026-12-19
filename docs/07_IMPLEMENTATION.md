# Plan implementacji, testy i demo

## 0. Konwencje
Monorepo, feature branches, wspólne kontrakty API, małe PR. Nie commituj realnych danych. Przed każdym etapem uruchom testy. Dołącz .env.example; .env jest ignorowany. Konfiguracja demo działa bez PCSS.
## 1. Szkielet (pierwszy commit)
- frontend Next.js/TS, styles, podstawowy layout; backend FastAPI, settings, DB i health; worker entrypoint.
- Dockerfiles, migracja inicjalna i seed syntetyczny, checks.
- uruchom docker compose -f compose.yaml -f compose.app.yaml up --build; sprawdź health, widok UI.
## 2. Pionowy przepływ (najważniejszy)
- CSV mapping/import idempotentny + jobs; fixtures dla przypadku z 2 notatkami i duplikatem.
- Mock i PCSS adapter, extraction schema, walidator referencji, kolejka jakości, normalizacja.
- agregacje DISTINCT case_fact_id, raport braków i status importu.
- problem + prosty katalog + deterministyczny ranking, snapshot dowodów; gotowy szkic bez potrzeby LLM do samego renderu.
- panel sprawy z podglądem/edycją/eksportem DOCX i statusami/approval. Odtąd produkt nadaje się do demo.
## 3. Mapa / paszport
- FeatureCollections, warstwy syntetyczne osobno, filtry, brak lokalizacji jako osobna liczba.
- Import/seed infrastruktury. Poznańskie źródła otwartych danych/ZTM dopiero po potwierdzeniu dostępności i licencji; nie zakładaj lokalizacji zdarzeń.
## 4. Rozwinięcie
- publiczny widok agregatów, citizen reports i sugestie deduplikacji, status sprawy.
- rozszerzenia po działającym rdzeniu; obowiązkowa walidacja jakości i bezpieczeństwa.
## 5. Podział dla 4 osób
A backend/SRE: compose, migrations, jobs, auth, API i integracja. B AI/data: ekstrakcja, gold set, walidacja. C frontend: UX, paszport, panel, GIS. D analytics/documents: agregacje, katalog, ranking, DOCX, workflow i pitch. Najpierw uzgodnij API i schemat.
## 6. Testy obowiązkowe
- CSV z BOM, separatorami, brakami, multiline, identyczną notatką, identycznym ID z różnymi notatkami; powtórny import nie dubluje liczby przypadków.
- LLM: poprawny JSON, zły JSON, hallucinacja, negacja, podejrzenie, brak lokalizacji, sprzeczność, błędna referencja, tekst próbujący wstrzyknąć instrukcje, timeout, 429, 401.
- Analiza: kilka urazów jednej osoby, wykres wg pojazdu, missingness, data kontaktu vs zdarzenia. Zakaz mieszania real/synthetic.
- Workflow: edycja draftu, wersjonowanie, zatwierdzenie poprawnej wersji, konflikt 409, zakaz akceptacji starego hasha, przejścia statusów, eksport DOCX i otwarcie go, brak fikcyjnego podpisu.
- Prywatność: mieszkaniec/urzędnik nie może odczytać raw notes; małe komórki i kombinacje filtrów, log redaction; sekret nie występuje w bundle ani repo.
- E2E: import → job completed → dashboard → problem → sprawa → podgląd → approve → download → historia.
## 7. Definition of Done
- Repo uruchamia się z czystego clone przez udokumentowaną komendę compose (po ustawieniu haseł).
- Działają rzeczywista integracja po ustawieniu ważnego klucza oraz niezależny mock. Nie twierdź, że integracja przetestowana, jeśli nie była.
- Każda liczba pochodzi z bazy/SQL; testowalne dowody.
- Przycisk działa, stany loading/empty/error i komunikaty po polsku; brak martwych przycisków.
- Testy i lint przechodzą; migracje na pustej bazie; README zna ograniczenia.
## 8. Demo 3 min
Wariant v3 (po T19–T23): 1) zgłoszenie „koło wpadło w szyny” i notatka SOR z tej samej okolicy; 2) filtr: zgłoszenie o śmieciach odpada, o szynach zostaje, reguły wypełniły pola bez LLM (pokazać cytaty); 3) mapa: droga rowerowa jest, przejazd przez tory jest; 4) system nie proponuje drogi rowerowej, tylko wypełnienie rowków i audyt przejazdu; 5) wniosek → zatwierdź → DOCX. Wariant bazowy P0:
1. Pokaz problemu: opisowe notatki SOR, zanonimizowane/syntetyczne przykłady.
2. Import i wynik Bielika: realna strukturyzacja, negacja/brak danych, mierniki jakości.
3. Wybierz dominujący problem: pokaż liczbę, źródła, mapę tylko jeśli zlokalizowano zdarzenie, niezależne dane infrastruktury.
4. Otwórz gotowy wniosek z argumentem głównym i alternatywami; zatwierdź demonstracyjną wersję, pobierz DOCX.
5. Roadmapa: integracje, ocena efektu, mieszkańcy; jasno odróżnij prototyp od wdrożenia.
## 9. Komenda dla Codexa
„Przeczytaj AGENTS.md i wszystkie docs. Zaimplementuj RADAR BRD P0 w tym repozytorium, zaczynając od działającego pionowego przepływu. Korzystaj z contracts i config. Wykonaj testy end-to-end w trybie mock, przygotuj integrację PCSS przez env i aktualizuj README. Nie dodawaj niepotwierdzonych danych ani integracji. Raportuj, co działa i czego nie przetestowano.”
