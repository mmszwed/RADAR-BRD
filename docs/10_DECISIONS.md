# Decyzje implementacyjne MVP

| Obszar | Decyzja | Konsekwencja i weryfikacja |
|---|---|---|
| Uruchomienie | Jeden proces migracji przed API i workerem. Dwa loginy wykonawcze z losowymi hasłami na osobnym wolumenie. | Integracja sprawdza brak uprawnienia USAGE roli miasta do schematu restricted. |
| Import | CSV jest ograniczony przed parsowaniem multipart oraz na poziomie pliku. Oryginał pliku nie jest zapisywany. Transakcja obejmuje przypadki, notatki i zlecenie ekstrakcji. | Można powtórzyć plik lub dodać notatkę do istniejącego przypadku. Nowy materiał unieważnia stary fakt do czasu ponownej weryfikacji. |
| Jednostka analizy | Publikacja opiera się na city.case_facts z opcjonalnym event_id i location_id. | Cztery przypadki z próbki nie tworzą czterech domniemanych zdarzeń ani punktów na mapie. |
| Worker | PostgreSQL, SKIP LOCKED, dzierżawa, token właściciela, ograniczone ponowienia i trwały tryb dostawcy. | HTTP odbywa się poza transakcją. Restart pozwala przejąć wygasłe zadanie. Zadanie PCSS pozostaje przypisane do PCSS po zmianie konfiguracji. |
| Ekstrakcja | Wspólny JSON Schema dla mocka i PCSS. Weryfikacja cytatu, referencji, negacji i sprzeczności. PCSS obsłużył odpowiedź wymuszoną przez json_schema w próbie syntetycznej. | Model nie publikuje automatycznie swoich ustaleń. Analityk zatwierdza lub poprawia wynik, a starszy wynik pozostaje w historii. |
| Geometrie | WGS84/PostGIS. Punkt przypadku wymaga zatwierdzonego źródła miejsca i osobnego potwierdzenia współrzędnych. Niezależny seed infrastruktury ma jawne pochodzenie. | Mapa MapLibre i wykaz tekstowy działają lokalnie. Prawdziwe punkty wymagają dopuszczonych źródeł. |
| Decyzje i dokument | Katalog JSON jest wersjonowany w repo. SQL liczy przypadki. Szablon python-docx i podgląd pobierają ten sam zamrożony dokument. Hash wiąże jego treść, sprawę i numer wersji. | Brak kosztów i przewidywanej skuteczności pozostaje jawny. Nowe fakty unieważniają aktywne paszporty, a istniejące pisma zachowują snapshot. |
| Publiczność | Demonstracyjny portal dotyczy jednego syntetycznego zbioru. Publikowana jest jedna liczebność z progiem, bez przekrojów i filtrów. | Dla dostarczonych czterech przypadków liczba pozostaje ukryta. Włączenie publikacji rzeczywistych danych wymaga osobnego procesu. |
