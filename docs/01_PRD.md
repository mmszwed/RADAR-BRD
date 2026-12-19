# PRD — RADAR BRD Poznań

## 1. Problem i propozycja wartości
Dokumentacja SOR ma dużą wartość dla profilaktyki urazów, ale opisowa, niespójna i nie zawsze przestrzenna forma utrudnia wykorzystanie w decyzjach miejskich. RADAR przekształca opisy dotyczące rowerów i hulajnóg w ujednolicone fakty, liczy statystyki, łączy je z dostępnymi danymi miejskimi, identyfikuje problemy i przygotowuje pełny projekt sprawy do kontroli, podpisu i przekazania właściwej jednostce.

Hasło: **Od danych medycznych do bezpieczniejszych ulic.** Główny odbiorca: urzędnik/analityk BRD i inżynier ruchu. Korzyść dla mieszkańców: prewencja urazów, przejrzyste informacje i sprzężenie zwrotne. Nie obiecujemy spadku wypadkowości bez ewaluacji wdrożenia.

**Dlaczego SOR, a nie tylko policja.** W statystyce policji za 2025 r. infrastruktura jest prawie niewidoczna: „stan jezdni” to 50 wypadków w całej Polsce, „najechanie na dziurę” 49. Upadki z roweru lub hulajnogi na dziurze czy w szynie zwykle nie trafiają do policji, trafiają na SOR. W Wielkopolsce karetki wyjechały do wypadków komunikacyjnych 9 488 razy, a policja odnotowała 2 593 rannych. Szczegóły: [12_ANALIZA_PRZYCZYN.md](12_ANALIZA_PRZYCZYN.md).

**Dwa źródła sygnałów (kierunek v3).** Szpital pokazuje skutek (uraz), mieszkańcy pokazują zagrożenie, zanim ktoś ucierpi (zgłoszenia Smart City Poznań, 42 tys. zgłoszeń o infrastrukturze drogowej w latach 2019–2026). Miejsce, w którym występuje jedno i drugie, idzie wyżej w kolejce. Zgłoszenie nigdy nie zwiększa liczby przypadków SOR.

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

### Rozszerzenie v3: priorytet P1 po odbiorze P0
| ID | Wymaganie | Kryterium akceptacji |
|---|---|---|
| F11 | Reguły przed LLM | słownik i reguły wypełniają pola z cytatem dowodu; do LLM trafia tylko przypadek niepewny (brak trybu lub mechanizmu, sprzeczność, kilka pojazdów); odsetek rozwiązanych bez LLM i trafność per pole raportowane osobno |
| F12 | Adapter zgłoszeń Smart City | import publicznego formatu (kategoria, subkategoria, data, status, obslugujacy, adres, osiedle, wspolrzedne, poparcie) oraz formatu z treścią; dane zgłaszającego odrzucane przy imporcie; powtórny import nie dubluje |
| F13 | Filtr transportowy | trzy kroki od najtańszego: kategoria → słowa kluczowe → LLM tylko dla niepewnych; odrzucone zgłoszenia zostają w bazie z powodem |
| F14 | Kontrola „czy już istnieje” | działanie z katalogu ma warunek sprawdzany na warstwie infrastruktury (OSM/GTFS); system nie proponuje elementu, który już jest w promieniu z katalogu, i pokazuje odrzucony wariant z powodem |
| F15 | Dwa strumienie spraw | **usterka** (dziura, zgasła lampa, zepsuta sygnalizacja) → krótkie zgłoszenie do adresata z tabeli routingu, zatwierdzanie zbiorcze; **zmiana infrastruktury** → pełny wniosek jak F08; progi jawne i konfigurowalne (domyślnie w 12 mies.: ≥1 ciężki uraz, ≥3 urazy lub ≥5 niezależnych zgłoszeń) |
| F16 | Adresat z reguły | adresat proponowany z tabeli „podkategoria → jednostka” wyliczonej z historii zgłoszeń (np. nawierzchnia → ZDM 94%); urzędnik potwierdza |

Bez uczenia się z decyzji urzędników: powód odrzucenia trafia tylko do raportu, wagi pozostają stałe i jawne.

### Pozostałe P1
Publiczny portal o ograniczonym zakresie, zgłoszenia tekst/zdjęcie, sugestia deduplikacji, status sprawy, podstawowy PDF, podstawowy rejestr działań przed/po, dodatkowy collector infrastruktury z autoryzowanego pliku. Uproszczone role w trybie demo bez udawania produkcyjnego SSO.
## 5. P2 / przyszłość
CPR/112/999, ratownictwo, FHIR/PACS, dwustronna integracja Smart City (zwrot statusu do aplikacji; jednostronny import jest w F12), ZTM GTFS-RT, monitoring, AED, prognozowanie czasu i ryzyka, mikrosymulacja SUMO, automatyzacja obiegu EZD i e-podpis. Nie deklaruj ich jako dostępnych bez potwierdzenia.
## 6. Dane wejściowe
Obecnie wiemy o CSV z polami id_przypadku, data_kontaktu, data_notatki, narodowosc, tresc_notatki; zweryfikować rzeczywisty nagłówek i encoding na miejscu. W razie innych kolumn: mapowanie importu. Notatki dotyczą rowerów i hulajnóg. Kolumna narodowosc jest odrzucana przy imporcie i nie trafia do LLM ani do strefy miasta. Zgłoszenia mieszkańców: publiczny format Smart City opisuje [11_ZRODLA_DANYCH.md](11_ZRODLA_DANYCH.md) (bez treści zgłoszenia); format z treścią: `id_zgloszenia, data_zgloszenia, kategoria, tresc, lat, lon, adres, status`. Opisy radiologiczne/rozpoznania mogą wzbogacać wynik, jeśli organizatorzy je udostępnili. Nie zakładamy dostępu do obrazów, pełnej historii leczenia ani lokalizacji każdego zdarzenia.
## 7. Mierniki
- Trafność per pole na ręcznie oznaczonej próbce; osobno false positive, false negative, unknown, negacje i zgodność dowodu.
- Odsetek rekordów przetworzonych, walidowanych oraz z ustalonym miejscem; raport braków.
- Odsetek notatek i zgłoszeń rozwiązanych samymi regułami, bez LLM, oraz liczba tokenów na przypadek; trafność filtra transportowego (precyzja, czułość).
- Czas przygotowania projektu sprawy i liczba manualnych kroków; porównanie demonstracyjne z ręcznym workflow, nie wymyślaj wyników.
- Wyeksportowane, zatwierdzone sprawy i status realizacji; po wdrożeniu porównanie efektów przy odpowiedniej metodologii.
## 8. Ograniczenia
Liczba przypadków SOR ≠ liczba wypadków ani ryzyko w populacji. Data przyjęcia ≠ czas wypadku. Brak wiarygodnego mianownika = liczebności, nie wskaźnik ryzyka na przejazd. Korelacja ≠ przyczyna. Dane syntetyczne nigdy nie są mieszane z rzeczywistymi w agregatach. Model nie diagnozuje obrazów, nie podejmuje decyzji administracyjnych i nie podpisuje urzędnika.
