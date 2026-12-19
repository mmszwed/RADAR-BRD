# PRD — RADAR BRD Poznań

## 1. Problem i propozycja wartości
Dokumentacja SOR ma dużą wartość dla profilaktyki urazów, ale opisowa, niespójna i nie zawsze przestrzenna forma utrudnia wykorzystanie w decyzjach miejskich. RADAR przekształca opisy dotyczące rowerów i hulajnóg w ujednolicone fakty, liczy statystyki, łączy je z dostępnymi danymi miejskimi, identyfikuje problemy i przygotowuje pełny projekt sprawy do kontroli, podpisu i przekazania właściwej jednostce.

Hasło: **Od danych medycznych do bezpieczniejszych ulic.** Główny odbiorca: urzędnik/analityk BRD i inżynier ruchu. Korzyść dla mieszkańców: prewencja urazów, przejrzyste informacje i sprzężenie zwrotne. Nie obiecujemy spadku wypadkowości bez ewaluacji wdrożenia.

## 2. Role
- **Analityk:** import, jakość danych, walidacja rozbieżności, identyfikacja problemów.
- **Urzędnik/inżynier:** widzi kolejkę spraw, dowody, dominujący problem, preferowane działanie i słabsze alternatywy; edytuje, zatwierdza, eksportuje i przekazuje sprawę.
- **Kierownik:** stan realizacji, podsumowania i efekty przed/po.
- **Mieszkaniec:** publiczne agregaty, prosta mapa i zgłoszenie problemu; brak dostępu do dokumentacji i indywidualnych kart.
- **Administrator:** konfiguracja źródeł, katalog działań i uprawnienia.
- **Dostawca medyczny:** autoryzowana strefa przetwarzania danych; oddzielna od panelu miejskiego.

## 3. Zakres MVP — P0
| ID | Wymaganie | Kryterium akceptacji |
|---|---|---|
| F01 | Import CSV | mapowanie kolumn, podgląd, raport błędów; powtórny import nie dubluje przypadków |
| F02 | Ekstrakcja PCSS | zadanie w tle, wynik zgodny ze schematem, źródła pól, brak danych nie jest zgadywany |
| F03 | Walidacja | wyniki niespójne/niepoparte dowodem do kolejki; odróżnienie nieznane/potwierdzone/podejrzewane/wykluczone |
| F04 | Agregacja | unikalne przypadki SOR, rozkłady pojazdów, urazów, mechanizmów i czasu; zakres danych jawny |
| F05 | Mapa | warstwy zdarzeń z potwierdzoną lokalizacją, infrastruktury i zgłoszeń; filtr okresu/pojazdu/obszaru |
| F06 | Katalog działań | reguły wiążą problem z działaniami, rankingi obliczane deterministycznie; źródła i ograniczenia |
| F07 | Paszport problemu/miejsca | dominująca okoliczność, liczby, źródła, alternatywy i uzasadnienie wyboru; brak miejsca nie blokuje analizy miejskiej |
| F08 | Wniosek | kompletny szkic z adresatem, treścią, dowodami, zakresem działania i ograniczeniami; podgląd, edycja, eksport DOCX |
| F09 | Workflow | statusy, zatwierdzenie przez uprawnionego użytkownika, wersja dokumentu i audyt; brak samoczynnej wysyłki do urzędu |
| F10 | Demo i jakość | tryb syntetyczny wyraźnie oznaczony; scenariusz end-to-end działa również z mockiem LLM |

## 4. P1 (jeżeli P0 działa)
Publiczny portal o ograniczonym zakresie, zgłoszenia tekst/zdjęcie, sugestia deduplikacji, status sprawy, podstawowy PDF, podstawowy rejestr działań przed/po, dodatkowy collector infrastruktury z autoryzowanego pliku. Uproszczone role w trybie demo bez udawania produkcyjnego SSO.
## 5. P2 / przyszłość
CPR/112/999, ratownictwo, FHIR/PACS, pełna integracja Smart City, ZTM GTFS-RT, monitoring, AED, prognozowanie czasu i ryzyka, mikrosymulacja SUMO, automatyzacja obiegu EZD i e-podpis. Nie deklaruj ich jako dostępnych bez potwierdzenia.
## 6. Dane wejściowe
Obecnie wiemy o CSV z polami id_przypadku, data_kontaktu, data_notatki, narodowosc, tresc_notatki; zweryfikować rzeczywisty nagłówek i encoding na miejscu. W razie innych kolumn: mapowanie importu. Notatki dotyczą rowerów i hulajnóg. Opisy radiologiczne/rozpoznania mogą wzbogacać wynik, jeśli organizatorzy je udostępnili. Nie zakładamy dostępu do obrazów, pełnej historii leczenia ani lokalizacji każdego zdarzenia.
## 7. Mierniki
- Trafność per pole na ręcznie oznaczonej próbce; osobno false positive, false negative, unknown, negacje i zgodność dowodu.
- Odsetek rekordów przetworzonych, walidowanych oraz z ustalonym miejscem; raport braków.
- Czas przygotowania projektu sprawy i liczba manualnych kroków; porównanie demonstracyjne z ręcznym workflow, nie wymyślaj wyników.
- Wyeksportowane, zatwierdzone sprawy i status realizacji; po wdrożeniu porównanie efektów przy odpowiedniej metodologii.
## 8. Ograniczenia
Liczba przypadków SOR ≠ liczba wypadków ani ryzyko w populacji. Data przyjęcia ≠ czas wypadku. Brak wiarygodnego mianownika = liczebności, nie wskaźnik ryzyka na przejazd. Korelacja ≠ przyczyna. Dane syntetyczne nigdy nie są mieszane z rzeczywistymi w agregatach. Model nie diagnozuje obrazów, nie podejmuje decyzji administracyjnych i nie podpisuje urzędnika.
