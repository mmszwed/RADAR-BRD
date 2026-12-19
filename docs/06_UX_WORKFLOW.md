# UX — narzędzie, nie ściana wykresów

UI po polsku, jasny motyw, duże fonty, wysoki kontrast, responsywność i klawiatura. Styl: granat, jasne tło, akcent turkusowy, czerwony wyłącznie dla pilnych problemów. Minimalna liczba kroków; zaawansowane dane rozwijane na żądanie.

## Ekrany P0
1. **Przegląd:** trzy proste karty (przypadki SOR, sprawy do zatwierdzenia, problemy), dominujący problem z krótkim wyjaśnieniem, lista kolejnych spraw, mapa warstw. Przełącznik zbioru i okresu globalny.
2. **Problemy i paszport:** nazwa problemu, liczba i mianownik, pokrycie lokalizacji, okres, mechanizm, obrażenia, warstwy infrastruktury. Wyróżniony wariant działań i uzasadnienie; 1–3 słabsze alternatywy i ich ograniczenia; dowody i zastrzeżenia pod spodem.
3. **Sprawy:** kolejka gotowych projektów dokumentów (sort priorytet/status), wybór wiersza otwiera dokument.
4. **Sprawa:** podgląd przypominający pismo, duże przyciski Edytuj / Zatwierdź wersję / Pobierz DOCX / Oznacz przekazanie; historia, źródła, ostrzeżenia. Podpis zewnętrzny poza MVP. Braki krytyczne blokują zatwierdzenie, nie blokują zapisu szkicu.
5. **Źródła i jakość:** import, postęp, alerty o brakach, walidacja tylko dla uprawnionego analityka, tabela jakości pól. W trybie miasta nie pokazuj notatek.
6. **Mapa:** 2D domyślnie, 3D opcjonalne H3, prosta legenda, filtry okres, pojazd, problem, obszar. Wartości przedstawiają liczby/dostępne dane, nie domyślnie ryzyko. Osobna warstwa danych demonstracyjnych z widocznym oznaczeniem.

## Skrzynka urzędnika (v3, P1)
Dwie zakładki: **Usterki** (krótkie zgłoszenia do ZDM/ZTM z liczbą zgłoszeń i adresatem z reguły; zatwierdzanie zbiorcze „zatwierdź 14 usterek”) i **Wnioski** (pełne sprawy F08). Karta sprawy pokazuje w jednym wierszu: urazy SOR · zgłoszenia mieszkańców · (policja, jeśli dostępna), a pod spodem „Na mapie: droga rowerowa JEST, przejazd przez torowisko JEST” oraz odrzucony wariant z powodem („nowa droga rowerowa — już istnieje”). Pola z reguł i z LLM mają ten sam podgląd dowodu; źródło (reguła/LLM/analityk) jest widoczne.

## Wniosek (szablon)
- Tytuł / temat / numer sprawy / data, adresat (zweryfikowana jednostka lub do ustalenia).
- Lokalizacja: jawnie nieustalona, jeśli brak; w takim wypadku wniosek ogólnomiejski lub o weryfikację, nie o naprawę wymyślonej ulicy.
- Problem: krótkie streszczenie, okres, zakres danych.
- Podstawa: tabela liczba przypadków, potwierdzone urazy, okoliczności, pokrycie danych; źródła i data snapshotu.
- Wniosek: konkretne działanie, zakres, proponowany odpowiedzialny, ewentualny termin wyłącznie z danych lub jako pole do ustalenia.
- Stan infrastruktury z mapy (co jest, źródło i data warstwy) oraz działania w trzech horyzontach: od ręki / zmiana organizacji ruchu / przebudowa.
- Uzasadnienie wyboru i alternatywy (dlaczego słabsze, w tym „już istnieje”).
- Ograniczenia: liczebności SOR nie stanowią pełnej statystyki wypadków, bez dowodu nie deklaruj przyczyny.
- Miejsce na podpis, data akceptacji po stronie urzędu. DOCX editable, opcjonalny PDF. Bez fikcyjnej podstawy prawnej.

## P1 portal mieszkańca
Proste komunikaty, duża czcionka, filtry rejon/czas, zgłoszenie problemu, publiczna mapa agregatów. Nie ujawniaj źródłowych notatek, jednostkowych urazów i dokładnych czasów. Nie nazywaj braku danych „bezpiecznym obszarem”. Status zgłoszenia i feedback; prognoza terminu jedynie z realnej historii, inaczej „nieustalony”.
