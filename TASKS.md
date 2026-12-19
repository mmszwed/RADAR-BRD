# Zadania RADAR BRD
Status odnosi się do kryterium w danym wierszu. Przebiegi weryfikacji i ograniczenia opisuje PROGRESS.md. P0 jest zakresem odbioru MVP. P1 następuje po rdzeniu, P2 wymaga uzgodnień zewnętrznych.

| ID | Priorytet | Zadanie | Zależy od | Kryterium odbioru | Status |
|---|---|---|---|---|---|
| T01 | P0 | Konfiguracja, obrazy, migracja, strefy DB, indeksy, UUID | — | Czysta baza ma PostGIS, tabele i izolowane schematy; migracja powtarzalna | Zweryfikowane |
| T02 | P0 | FastAPI, Next, proxy, role, stany błędów i health | T01 | UI i ready odpowiadają; rola miasta nie czyta źródeł | Zweryfikowane |
| T03 | P0 F01 | Import z mapowaniem, podgląd, BOM, separator, multiline, limity, raport błędów | T01–02 | 5 notatek w 4 przypadkach; ponowny import i duplikat niczego nie mnożą | Zweryfikowane |
| T04 | P0 F02 | Kolejka z lease, retry, limit prób, deduplikacja, odzyskanie pracy | T03 | Awaria i restart pozwalają wznowić zadanie; HTTP poza transakcją | Zweryfikowane |
| T05 | P0 F02–03 | PCSS i mock, walidacja kontraktu i dowodów, sprzeczności, ręczna korekta | T04 | Negacje i podejrzenia rozdzielone; błędy JSON, referencji i HTTP mają bezpieczną ścieżkę | Zweryfikowane |
| T06 | P0 F04 | Minimalizacja faktów, filtry zbioru, czasu, pojazdu, mechanizmu, wieku i obszaru | T05 | DISTINCT przypadków, liczności urazów potwierdzonych, osobne braki i czas kontaktu | Zweryfikowane |
| T07 | P0 F06–07 | Grupowanie i paszport, katalog, ranking warunkowy i alternatywy | T06 | Powtarzalny ranking, mianownik, okres, źródło, pokrycie; bez miejsca tylko działanie ogólne | Zweryfikowane |
| T08 | P0 F08 | Kompletny szkic, zamrożone liczby, edycja i eksport | T07 | Otwieralny DOCX zawiera treść, alternatywy, ograniczenia i miejsce na podpis | Zweryfikowane |
| T09 | P0 F09 | Role, wersje, akceptacja z hashem, przekazanie i historia | T08 | Konflikt 409 przy starym dokumencie, eksport nie oznacza przekazania | Zweryfikowane |
| T10 | P0 F05 | PostGIS, mapa warstw, filtry, syntetyczna infrastruktura | T06 | Tylko zweryfikowane geometrie, zliczone braki, oddzielne warstwy i legenda | Zweryfikowane |
| T11 | P0 F10 | Polski panel od importu przez sprawę do pobrania | T03–10 | Przepływ w przeglądarce bez klucza, role i oznaczenia demo, stany puste i błędy | Zweryfikowane |
| T12 | P0 F10 | Regresja, izolacja, instrukcja startu, pomiar jakości, smoke PCSS | T11 | Testy jednostkowe, integracyjne i E2E; udokumentowane wyniki i ograniczenia | Zweryfikowane |
| T13 | P1 | Portal z tłumieniem małych komórek, zgłoszenie i status, sugestie duplikatów | T12 | Brak jednostkowych danych, filtrowanie nie odtwarza ukrytych komórek | Zweryfikowane |
| T14 | P1 | Zdjęcia, PDF, rejestr przed/po i collector plików | T12 | Autoryzowany plik ze źródłem, bez metadanych prywatnych, sprawdzalny eksport i porównania | Backlog P1 |
| T15 | P2 | Pilotaż, IOD, katalog zatwierdzony przez ZDM, gold set 50–100 | T12, partnerzy | Zgodę, oceny specjalistów i wyniki per pole potwierdza partner | Roadmapa, wymaga partnerów |
| T16 | P2 | GEOPOZ/OSM, ekspozycja, remonty, pogoda, CPR/112/999, ZTM, FHIR/PACS | T15 | Każdy adapter ma dopuszczone źródło, kontrakt, świeżość i test jakości | Roadmapa, wymaga partnerów |
| T17 | P2 | Koszty, efekty, podpis/EZD, analizy przed/po i SUMO | T15–16 | Metodologia, autoryzacja wysyłki i potwierdzony odbiór | Roadmapa, wymaga partnerów |
| T19 | P1 v3 | Moduł reguł (słownik, negacje, gazeter ulic) przed ekstrakcją LLM; LLM tylko dla `llm_reasons` | T05 | Testy na zbiorach różnych autorów; raport % bez LLM i trafności per pole; ten sam walidator cytatu | W toku · częściowa ekstrakcja `poznan-2`: słownik medyczny, piesi i pasażerowie, miejsca do weryfikacji, Bielik tylko dla luk, porównanie reguła–model. Kontrolny zbiór 60 przypadków: 100% bez pełnego PCSS. Otwarte: próba na prawdziwym PCSS i danych szpitala |
| T20 | P1 v3 | Adapter Smart City (format publiczny i z treścią), deduplikacja, odrzucenie danych zgłaszającego | T13 | Import pliku publicznego bez dubli; brak PII zgłaszającego w bazie | Backlog P1 |
| T21 | P1 v3 | Filtr transportowy: kategoria → słowa → LLM; powód odrzucenia | T19–20 | Precyzja i czułość na zbiorze syntetycznym; odrzucone widoczne z powodem | Backlog P1 |
| T22 | P1 v3 | Warstwy OSM/GTFS w city.infrastructure i warunki `jeśli brak / jeśli jest` w katalogu | T10 | Paszport pokazuje stan infrastruktury i odrzucony wariant „już istnieje” | Backlog P1 |
| T23 | P1 v3 | Dwa strumienie: usterka (zbiorczo) i wniosek; progi; adresat z tabeli routingu | T08–09, T20 | Usterka bez pełnego wniosku; progi z konfiguracji; adresat proponowany, potwierdzany przez urzędnika | Backlog P1 |
| T24 | P1 v3 | Pomiar tokenów i czasu PCSS na przypadek (usage), porównanie z regułami | T19 | Raport tokenów na przypadek, bez treści danych w logach | W toku · zapis usage, czasu, prób i zgodności (migracja 0010), endpoint i panel skuteczności. Otwarte: pomiar na PCSS |
| T18 | P2 | Prognozy czasu/ryzyka, AED, monitoring, Vision AI infrastruktury | T15–16 | Dopuszczone dane, walidacja modelu i niepewność | Roadmapa, wymaga partnerów |

## Zależności i szczegóły odbioru

- T01–02. Migrator przygotowuje strefy radar, restricted i city, klucze i indeksy, po czym nadaje uprawnienia. UI komunikuje się przez proxy. Warunkiem odbioru jest dostępność procesu, zapytanie do PostGIS i odmowa dostępu miejskiego loginu do schematu restricted.
- T03–05. Walidacja mapowania i kodowania poprzedza zapis. Raport zachowuje numery błędnych wierszy. Transakcja importu umieszcza zadanie w kolejce. Worker sprawdza aktualny hash wejścia, oddaje połączenie na czas HTTP, sprawdza źródło dowodów, a potem publikuje dopuszczony fakt lub tworzy pozycję do oceny. Ręczna korekta wymaga wersji oraz powodu.
- T06–07. Wszystkie zestawienia mają jeden dataset_id. Filtr czasu rozróżnia kontakt i zdarzenie. SQL liczy odrębne przypadki, potwierdzone urazy, brak danych i pokrycie. Paszport przechowuje zakres grupowania, udział, informację o jakości miejsca, możliwość realizacji działania oraz słabsze alternatywy.
- T08–09. Urzędnik otrzymuje gotowy dokument. Szablon ma temat, numer, datę, adresata, okres, zasięg, liczby, źródło, wnioskowane działanie, odpowiedzialnego, termin do ustalenia, alternatywy, ograniczenia i miejsce na podpis. Akceptacja dotyczy konkretnego hasha i wersji. Ręczne odnotowanie przekazania ma osobny krok.
- T10–11. Zweryfikowany punkt wymaga materiału źródłowego i współrzędnych. Niezależne warstwy nie zwiększają liczby kontaktów SOR. Odbiór UI obejmuje role, import i błędy, edycję, potwierdzenie, pobranie dokumentu oraz dostępny tekstowy wykaz mapy.
- T12. Odbiór techniczny i próba PCSS dotyczą syntetycznych danych. Niezależna ocena medyczna 50–100 przypadków jest osobną zależnością T15. W repozytorium jest narzędzie do pomiaru wyników per pole.
- T19–T24 (v3). Decyzje w docs/10_DECISIONS.md, opis reguł w docs/04_LLM.md (Etap 0), źródła w docs/11_ZRODLA_DANYCH.md. Kolejność: T19 → T20 → T21, równolegle T22; T23 po T20 i T22. T24 rozpocząć razem z walidacją T19. Szczegóły w PROGRESS.md.
- T13. Portal demonstracyjny przyjmuje tekst i pozycję, wydaje kod statusu i kieruje zgłoszenie do analityka. Sugestia potencjalnego duplikatu wynika z kategorii i sąsiedztwa. Publikacja rzeczywistych danych publicznych zależy od pilotażu.
