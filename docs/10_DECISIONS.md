# Decyzje implementacyjne MVP

| Obszar | Decyzja | Konsekwencja i weryfikacja |
|---|---|---|
| Uruchomienie | Jeden proces migracji przed API i workerem. Dwa loginy wykonawcze z losowymi hasłami na osobnym wolumenie. | Integracja sprawdza brak uprawnienia USAGE roli miasta do schematu restricted. |
| Import | CSV jest ograniczony przed parsowaniem multipart oraz na poziomie pliku. Oryginał pliku nie jest zapisywany. Transakcja obejmuje przypadki, notatki i zlecenie ekstrakcji. | Można powtórzyć plik lub dodać notatkę do istniejącego przypadku. Nowy materiał unieważnia stary fakt do czasu ponownej weryfikacji. |
| Jednostka analizy | Publikacja opiera się na city.case_facts z opcjonalnym event_id i location_id. | Cztery przypadki z próbki nie tworzą czterech domniemanych zdarzeń ani punktów na mapie. |
| Worker | PostgreSQL, SKIP LOCKED, dzierżawa, token właściciela, ograniczone ponowienia i trwały tryb dostawcy. | HTTP odbywa się poza transakcją. Restart pozwala przejąć wygasłe zadanie. Zadanie PCSS pozostaje przypisane do PCSS po zmianie konfiguracji. |
| Ekstrakcja | Wspólny JSON Schema dla mocka i PCSS. Weryfikacja cytatu, referencji, negacji i sprzeczności. PCSS obsłużył odpowiedź wymuszoną przez json_schema w próbie syntetycznej. | Model nie publikuje automatycznie swoich ustaleń. Analityk zatwierdza lub poprawia wynik, a starszy wynik pozostaje w historii. |
| Kontekst Poznania | Publiczny endpoint GET /api/v1/map/poznan/{layer} udostępnia wyłącznie cycling i tram z lokalnego wyciągu © OpenStreetMap contributors (ODbL, 19.12.2026). | Warstwy miejskie pozostają niezależne od filtrów i statystyk SOR. Brak lokalizacji zdarzeń pozostawia widok miasta. |
| Geometrie | WGS84/PostGIS. Punkt przypadku wymaga zatwierdzonego źródła miejsca i osobnego potwierdzenia współrzędnych. Niezależny seed infrastruktury ma jawne pochodzenie. | MapLibre pobiera kafle ulic z tile.openstreetmap.org. Żądania ujawniają oglądany obszar i przybliżenie. Bez WebGL przeglądarka osadza widok OSM i zachowuje wykaz tekstowy. Prawdziwe punkty wymagają dopuszczonych źródeł. |
| Decyzje i dokument | Katalog JSON jest wersjonowany w repo. SQL liczy przypadki. Szablon python-docx i podgląd pobierają ten sam zamrożony dokument. Hash wiąże jego treść, sprawę i numer wersji. | Brak kosztów i przewidywanej skuteczności pozostaje jawny. Nowe fakty unieważniają aktywne paszporty, a istniejące pisma zachowują snapshot. |
| Reguły przed LLM (v3) | Deterministyczny słownik z cytatem dowodu wypełnia pola; Bielik tylko dla listy powodów (brak trybu lub mechanizmu, konflikt). Zgodność reguła–LLM zastępuje pewność deklarowaną przez model. | Mniej wywołań PCSS i powtarzalne wyniki. Słownik jest wersjonowany i oceniany per pole tym samym `app.quality`. |
| Zgłoszenia Smart City (v3) | Adapter przyjmuje publiczny format (kategoria, adres, współrzędne, bez treści) i format z treścią. Dane zgłaszającego są odrzucane. Filtr transportowy ma trzy kroki od najtańszego. | Zgłoszenie jest sygnałem zagrożenia, nie przypadkiem SOR, i nigdy nie jest z nim sumowane. |
| Kontrola infrastruktury (v3) | Mapy służą tylko do sprawdzenia, czy proponowany element już istnieje. Katalog działań ma warunki `jeśli brak / jeśli jest`. | System nie proponuje drogi rowerowej tam, gdzie już jest; odrzucony wariant pokazuje się z powodem. |
| Dwa strumienie (v3) | Usterka idzie krótkim zgłoszeniem do adresata z reguły, a zmiana infrastruktury pełnym wnioskiem. Progi są jawne i konfigurowalne. | Wysyłka pozostaje ręcznie odnotowana po akceptacji, jak w F09. |
| Bez uczenia z decyzji (v3) | Odrzucenia urzędnika są zapisywane do raportu i nie zmieniają wag. | Ranking pozostaje jawny i powtarzalny. |
| Publiczność | Demonstracyjny portal dotyczy jednego syntetycznego zbioru. Publikowana jest jedna liczebność z progiem, bez przekrojów i filtrów. | Dla dostarczonych czterech przypadków liczba pozostaje ukryta. Włączenie publikacji rzeczywistych danych wymaga osobnego procesu. |

### Pierwsza integracja v3

- Wspólny silnik z prototypes/reguly jest wykorzystywany przez adapter w workerze. Migracja 0009 wiąże propozycję, wersję reguł, ścieżkę i powody z konkretną ekstrakcją. Cytaty pozostają w restricted. Poprzednie ekstrakcje są rozpoznawane przez brak wpisu. Powtórzenie istniejącego importu zachowuje jego wynik.
- Decyzja o PCSS dotyczy całego przypadku, w tym opisów badań i sprzeczności między notatkami. Worker weryfikuje schemat i dowody tym samym walidatorem. Obecna wersja sprawdza konflikty reguła–model w pojeździe i mechanizmie. Zatwierdzenie rozbieżnego wyniku wymaga korekty analityka.
- Prototyp mierzy klasyfikację transportową. Pełny kontrakt v1 ma dodatkowe wymagania kliniczne. Priorytetem są dalsze testy na różnorodnych opisach oraz opracowanie węższego kontraktu dla uzupełnianych pól.

### Częściowa ekstrakcja (T19 + T24)

- **Uczestnik ruchu.** `vehicle` to rower lub hulajnoga, której dotyczy zdarzenie; `participant_role` to rola pacjenta. Pieszy potrącony przez rower lub hulajnogę: pojazd sprawcy, `pedestrian`, `pedestrian_collision`. Pieszy potrącony przez samochód lub tramwaj: `other`, `pedestrian`, `collision_motor_vehicle`. Pieszy potknięty o porzuconą hulajnogę: pojazd nieustalony, `fall`, okoliczność `obstacle`. Pasażer tramwaju lub autobusu: `other`, `passenger`; upadek przy hamowaniu to `fall` z okolicznością `vehicle_interaction`. Motocyklista: `other`, `rider`. Samo słowo „torowisko” lub „tramwajowa” nie oznacza jazdy tramwajem.
- **Miejsce.** Reguły proponują ulicę, skrzyżowanie lub osiedle z cytatem i zawsze z powodem `location_to_verify`. Adres zamieszkania, zameldowania, szpitala i przychodni nie jest miejscem zdarzenia.
- **Zmiana rozpoznania między notatkami** (podejrzenie w notatce, wykluczenie w RTG) nie jest sprzecznością wymagającą pełnego PCSS: propozycja zostaje, powód `assertion_check` kieruje ją do weryfikacji.
- **Kontrola modelu.** W wywołaniu częściowym `vehicle` i `mechanism` są zawsze ustalane niezależnie; zgodność z regułami jest mierzona, a rozbieżność blokuje automatyczną akceptację. `RULES_AUDIT_RATE` (domyślnie 0) wysyła losową, deterministyczną próbkę przypadków „tylko reguły” do pełnego PCSS, aby mierzyć jakość reguł na danych produkcyjnych.
- **Zbiory.** Przypadki do strojenia i kontrolne pisały osobne modele bez dostępu do słownika. Zbiór kontrolny służy wyłącznie do pomiaru.

### Rejestr przekazanych pism

Urzędnik odnotowuje przekazanie zatwierdzonego pisma, podając faktyczną datę i opcjonalną sygnaturę. Operacja zapisuje kopię treści oraz adresata. Kolejne pobrania odczytują tę kopię. Rejestr śledzi oczekiwanie na adresata, oczekiwanie na odpowiedź urzędu oraz zamknięcie korespondencji. Zmiany stanu są zapisywane w historii sprawy. Sam eksport pliku pozostawia rejestr bez zmian.

Podgląd pisma i eksport korzystają z tego samego wzoru. Publiczne dane kontaktowe jednostek są w `config/workflow.json` razem z odnośnikami do oficjalnych źródeł. Adres e-Doręczeń można skopiować. Faktyczne przekazanie nadal odbywa się poza aplikacją. Treść pism odnotowanych w rejestrze zachowuje wersję zapisaną przy przekazaniu.
