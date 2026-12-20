# Scenariusz prezentacji dla jury · RADAR BRD Poznań

Czas: 6–7 minut demo + pytania. Jedna osoba mówi, druga klika. Wszystkie liczby poniżej pochodzą z danych wczytanych w aplikacji.

## Przed wejściem na scenę (10 min wcześniej)

```
docker compose -f compose.yaml -f compose.app.yaml up -d
docker compose -f compose.yaml -f compose.app.yaml exec backend python -m app.city_reports   # jeśli baza jest pusta
docker compose -f compose.yaml -f compose.app.yaml exec backend python -m app.city_map
```

- Otwórz `http://localhost:3000`, rola **Analityk · demo**, zbiór **SOR · demo z miejscami (pitch)**.
- W zakładce **Skrzynka** kliknij raz **Odśwież skrzynkę** (z wybranym zbiorem pitch) — wnioski dostaną przypadki SOR.
- Druga karta przeglądarki: `http://localhost:3000/mieszkancy` (portal mieszkańca).
- Przygotuj na telefonie/pulpicie zdjęcie „dziury” do wysłania w portalu.
- Plan B: zrzuty ekranu każdego kroku w folderze prezentacji (gdyby sieć/laptop zawiódł).

## 1. Problem (30 s, bez klikania)

> „Szpital wie, że ktoś przewrócił się na hulajnodze. Miasto wie, że mieszkańcy od lat zgłaszają dziurę i zastawiony chodnik w tym samym miejscu. Te dwie wiedze nigdy się nie spotykają, a urzędnik dostaje tysiące pojedynczych zgłoszeń bez kontekstu.”

## 2. Przegląd — „Miasto w liczbach” (40 s)

Zakładka **Przegląd**, panel u góry.

- 124 819 zgłoszeń Smart City z lat 2019–2026, z czego 88 340 dotyczy ruchu drogowego.
- 554 skupiska problemów, ~36 tys. możliwych duplikatów odfiltrowanych.
- Kilkadziesiąt tysięcy obiektów infrastruktury z OpenStreetMap.

> „To prawdziwe, publiczne dane Poznania — nic nie jest wymyślone poza przypadkami SOR, które z powodów prawnych są syntetyczne.”

## 3. Zgłoszenia — filtr i uzasadnienie (45 s)

Zakładka **Zgłoszenia**.

- Tabela „Filtr transportowy według kategorii”: przy każdej decyzji widać **dlaczego** (np. wrak pojazdu → nietransportowe, sprawa porządkowa).
- Ramka „Źródło”: link do portalu, licencja, data pobrania, wersja reguł.
- Tabela „Skupiska”: kliknij pierwsze skupisko → lista zgłoszeń z uzasadnieniem i opisem duplikatu.

> „Algorytm, nie czarna skrzynka: każda decyzja ma powód i źródło. LLM uruchamiamy tylko tam, gdzie reguły nie wystarczą — oszczędzamy ok. 78% tokenów.”

## 4. Mapa — infrastruktura, która już jest (60 s)

Zakładka **Mapa**.

- Włączone: osiedla, drogi rowerowe, torowiska, liczniki rowerowe, skupiska, przypadki SOR.
- Przybliż centrum → włącz **Przejścia dla pieszych** i **Sygnalizację**.
- Kliknij zielony punkt SOR albo skupisko przy **Moście Teatralnym** → panel „Sprawdzenie infrastruktury”.

> „Tu jest serce: system **odrzuca** nietrafione rekomendacje. Nowa sygnalizacja? Odrzucone — sygnalizacja stoi 2 metry dalej, sprawdźmy jej działanie. Po co budować drogę rowerową, która już istnieje?”

## 5. Skrzynka urzędnika (90 s) — najważniejszy moment

Przełącz rolę na **Urzędnik · demo**, zakładka **Skrzynka**.

1. **Usterki (65) / Wnioski (61)** — podział automatyczny: usterka idzie do zarządcy, wniosek wymaga decyzji o zmianie.
2. Rozwiń **Progi tworzenia spraw** — „miasto samo ustala, od ilu zgłoszeń powstaje sprawa”.
3. **Wnioski** → kliknij **Pojazd na chodniku · Święty Marcin 33**:
   - „Dlaczego sprawa powstała”: 212 zgłoszeń + 7 przypadków SOR w pobliżu.
   - Tabela lat: od 3 zgłoszeń w 2020 do 68 w 2025 — problem rośnie.
   - Adresat z uzasadnieniem: Miejski Inżynier Ruchu (dotąd zgłoszenia trafiały do Straży Miejskiej — gasiła objawy).
   - **Trzy horyzonty, pilność 73/100**: doraźnie zakaz parkowania przy przejściu (**najpilniejsze**), kontrole SM i słupki (ocena ekspercka); organizacyjnie zmiana organizacji parkowania; infrastrukturalnie poszerzenie chodnika. Wszystkie **spełniają warunki**. Progów nie ma, bo problemem jest parkowanie, a nie prędkość.
4. **Podgląd pisma** → **Pobierz PDF** — gotowe pismo łączące 4 źródła, z akapitem „o co NIE wnioskujemy i dlaczego”.
5. Wróć do **Usterki** → zaznacz kilka → **Zatwierdź zaznaczone** — „rutynowe usterki jednym kliknięciem; wnioski zawsze indywidualnie”.

## 6. Mieszkaniec ze zdjęciem (40 s)

Karta `/mieszkancy`: kategoria, opis, współrzędne, **zdjęcie** → Zapisz.

> „Zdjęcie jest zmniejszane w telefonie, a lokalizacja GPS i dane aparatu są usuwane przed wysłaniem — prywatność od początku.”

Wróć do panelu (rola Analityk) → **Źródła i jakość** → zbiór „Próbka SOR · Poznań” → moderacja → **Pokaż zdjęcie**.

## 7. Zamknięcie (30 s)

> „RADAR BRD zamienia rozproszone sygnały — SOR, zgłoszenia mieszkańców, mapę miasta — w gotowe, uzasadnione sprawy dla właściwego urzędu. Urzędnik decyduje, system przygotowuje. Działa na prawdziwych danych Poznania już dziś.”

## Pytania, których się spodziewać

| Pytanie | Odpowiedź |
|---|---|
| Skąd dane SOR? | Prawdziwych nie możemy pokazać (RODO, tajemnica medyczna). Format i ekstrakcja są gotowe na dane ze szpitali; w demo przypadki syntetyczne. |
| Czy AI zgaduje? | Nie zgaduje miejsca, wieku ani przyczyny. Reguły + słownik medyczny, LLM (Bielik na PCSS) tylko dla luk; każda decyzja ma dowód. |
| Ile to kosztuje w tokenach? | Ok. 78% mniej niż pełna ekstrakcja LLM na zbiorze kontrolnym; 98–100% przypadków bez pełnego wywołania. |
| Wydajność? | Test 10 równoległych użytkowników, 500 żądań: 0 błędów, mediana 0,2–0,9 s, p95 ≤ 1,4 s (`scripts/perf_test.py`). |
| Czy rekomendacje są wiążące? | Nie. Katalog działań i progi są demonstracyjne, do zatwierdzenia przez inżyniera ruchu; system pokazuje też odrzucone opcje z powodem. |
| Dlaczego Straż Miejska nie wystarczy? | Dane pokazują nawroty w tych samych miejscach przez lata — doraźne kontrole nie rozwiązują przyczyny, stąd horyzont organizacyjny i infrastrukturalny. |

## Ograniczenia, które mówimy uczciwie

- Publiczne zgłoszenia nie mają treści — rodzaj problemu z podkategorii aplikacji.
- Status zgłoszeń w pliku to liczba bez opisu.
- Brak warstwy latarni — oświetlenie tylko z propozycją kontroli.
- Przypadki SOR w zbiorze pitch mają miejsca przypisane do ulic po adresach zgłoszeń (oznaczone jako demo).
