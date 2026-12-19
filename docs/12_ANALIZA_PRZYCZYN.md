# Analiza przyczyn wypadków i automatyzacja

Stan: 19.12.2026. Analiza na danych publicznych opisanych w [11_ZRODLA_DANYCH.md](11_ZRODLA_DANYCH.md). Silnik reguł i słownik opisuje [04_LLM.md](04_LLM.md), sekcja „Etap 0”. Prototyp silnika i słownika jest w [prototypes/reguly/](../prototypes/README.md); worker wykorzystuje pierwszą część T19.

## 1. Co mówią dane: główne wnioski

1. **Poznań ma dużo wypadków, ale mało ofiar śmiertelnych.** Wypadków jest 106 na 100 tys. mieszkańców (Polska 55,9, Warszawa 36,2), czyli 3. miejsce wśród dużych miast. Zabitych jest 1,68 na 100 tys., czyli mało. Dominują więc zdarzenia z rannymi, a te najczęściej trafiają na SOR.
2. **Policja prawie nie widzi infrastruktury.** W skali kraju w 2025 r. „stan jezdni” był przyczyną 50 wypadków, „najechanie na dziurę” 49 wypadków. Dla porównania zderzeń było 8 224. Upadki z roweru czy hulajnogi na dziurze albo w szynie zwykle nie trafiają do statystyk policji, ale trafiają na SOR. **To jest główny argument za łączeniem danych z SOR.**
3. **Karetek jest ok. 3,7 razy więcej niż rannych w statystyce policji.** Wielkopolska 2025: 9 488 wezwań do wypadków komunikacyjnych, a policja odnotowała 2 593 rannych. Wezwanie to nie to samo co ranny, ale skala „niewidocznych” zdarzeń jest duża.
4. **Mieszkańcy już zgłaszają problemy.** W aplikacji Smart City są 42 tys. zgłoszeń o infrastrukturze drogowej (2019–2026). 435 miejsc ma po 10 lub więcej zgłoszeń tego samego typu. Liczba zgłoszeń rośnie z roku na rok.

## 2. Powtarzające się schematy

| Schemat | Dane | Wniosek |
|---|---|---|
| Szczyt w godzinach 13–17, najwięcej o 14 | PSP Poznań, 2 627 zdarzeń 2021–2025; policja krajowa: szczyt 15–17 | Ruch powrotny z pracy i szkół. Wtedy sprawdzają się kontrole i dłuższe zielone dla pieszych |
| Najwięcej w piątek, najmniej w niedzielę (433 vs 266) | PSP | Zmęczenie i pośpiech na koniec tygodnia |
| Najwięcej w październiku, najmniej w styczniu (282 vs 162) | PSP; policja: sierpień 2× luty | Jesienią szybko robi się ciemno i jest mokro, latem jeździ więcej jednośladów |
| Deszcz: +15% zdarzeń, ulewa: +20% | PSP + IMGW (dni z opadem ≥1 mm i ≥10 mm) | Kłopot to mokra nawierzchnia, a nie śnieg |
| Śnieg: −23%, gołoledź: −30% | PSP + IMGW | Ludzie jeżdżą wtedy wolniej i rzadziej. Śliskość szkodzi głównie pieszym i jednośladom (SOR), a nie autom |
| Wymuszenie pierwszeństwa to przyczyna nr 1 (5 091), prędkość nr 2 (4 278, ale 536 zabitych) | Policja, Polska 2025 | Prędkość zabija, wymuszenia ranią |
| Przejścia dla pieszych: 2 530 wypadków, przejazdy rowerowe: 741 | Policja 2025 | Skrzyżowania i przejścia to główne miejsca, w które warto inwestować |
| Te same ulice wracają w zgłoszeniach: Dąbrowskiego, Szamarzewskiego, Głogowska, Bukowska, Grunwaldzka | Smart City | Kandydaci na pierwsze wnioski |
| Nawierzchnia: zgłoszeń przybywa zimą i wiosną (luty–marzec), mniej latem | Smart City | Po zimie potrzebny przegląd dróg rowerowych i chodników |

## 3. Przyczyna → co zrobić (katalog działań)

Kody przyczyn są te same co w słowniku reguł (T19). Docelowo tabela trafi do `config/interventions.json` jako warunki `jeśli brak / jeśli jest` (T22). Działanie wybieramy po sprawdzeniu na mapie (OSM), czy dany element już istnieje.

| Kod przyczyny | Typowy opis | Gdy tego brak na mapie | Gdy już jest |
|---|---|---|---|
| TOROWISKO | koło w szynie, śliskie szyny | wypełnienie rowków (gumowe wkładki), przejazd prostopadły do torów | przegląd torowiska (ZTM/MPK), oznakowanie |
| NAWIERZCHNIA | dziura, nierówność, kostka | naprawa (ZDM, tryb usterki) | wymiana na asfalt na drodze rowerowej |
| KRAWEZNIK | zjazd z krawężnika, wysoki krawężnik | obniżenie krawężnika na przejeździe | — |
| SLISKO | lód, mokre liście, mokre płyty | odśnieżanie i sprzątanie liści (zgłoszenie usterki) | zmiana nawierzchni (płyty → asfalt antypoślizgowy) |
| WYMUSZENIE / SKRECAJACY_POJAZD | auto skręcające nie ustąpiło | wyniesione przejście, osobna faza sygnalizacji | kamera lub kontrola, poprawa widoczności |
| OTWARTE_DRZWI | dooring | odsunięcie pasa rowerowego od parkowania (bufor) | kampania „holenderski chwyt” |
| PREDKOSC | jechał szybko | progi, zwężenia, strefa 30 | fotoradar lub odcinkowy pomiar (wniosek do MIR/CANARD) |
| WTARGNIECIE_PIESZEGO / BRAK_PRZEJSCIA | przechodzenie w miejscu bez pasów | nowe przejście, azyl | bariera, dłuższe zielone |
| ZLE_OSWIETLENIE | ciemno, nie świeci latarnia | doświetlenie przejścia | naprawa (usterka do ZDM) |
| OGRANICZONA_WIDOCZNOSC | krzaki, zaparkowane auta | przycięcie zieleni, zakaz parkowania 10 m przed przejściem | słupki blokujące parkowanie |
| PRZESZKODA | porzucona hulajnoga, słupek | strefa parkowania hulajnóg (Hop&Go) | egzekucja wobec operatora |
| HAMOWANIE_KM | upadek w tramwaju lub autobusie | szkolenie kierowców, uchwyty | analiza miejsca nagłych hamowań |

## 4. Automatyzacja: algorytm zamiast AI

**Pomysł:** najpierw słownik i reguły (darmowe i natychmiastowe), a LLM tylko gdy reguły nie są pewne. Silnik (prototyp `silnik.py`):
- zamienia tekst na małe litery bez ogonków (pisownia „bez ogonków” działa tak samo jak z ogonkami);
- szuka wzorców ze słownika (`slownik.py`: tryb, mechanizm, 16 przyczyn, typ miejsca, warunki, kask, alkohol, ciężkość);
- rozumie negacje przed słowem i po nim („nie stwierdzono złamania”, „LOC neg.”, „Kask: nie”);
- rozpoznaje ulice z listy 2 400 nazw z OSM, ale tylko gdy słowo jest pisane wielką literą (żeby „Polna” nie myliła się z „polna droga”);
- zapisuje **dowód**, czyli fragment tekstu, z którego wziął każde pole, żeby urzędnik mógł to sprawdzić;
- oznacza do LLM tylko przypadki niepewne: brak trybu, brak mechanizmu, kilka pojazdów naraz, więcej niż 2 przyczyny.

**Test na różnych autorach.** 100 notatek SOR w 10 stylach (pełne zdania, telegraficzne, bez ogonków, skróty medyczne, literówki, cytaty pacjenta, negacje, wtrącenia po angielsku) oraz 120 zgłoszeń mieszkańców:

| Pole | Trafność |
|---|---|
| tryb (rower / hulajnoga / pieszy…) | 88% |
| mechanizm (upadek / zderzenie / potrącenie…) | 96% |
| druga strona | 90% |
| przyczyny | precyzja 90%, czułość 82% |
| typ miejsca | 82% |
| ulica | 83% |
| kask | 100% |
| ciężkość | 74% |
| **notatki rozwiązane bez AI** | **89%** (na 1 500 notatkach syntetycznych: 96%) |
| filtr „transportowe czy nie” w zgłoszeniach | 96% (precyzja 100%, czułość 94%) |
| kod problemu w zgłoszeniu | 88% |
| **zgłoszenia rozwiązane bez AI** | **92%** |

Najsłabszy styl to **negacje** (tryb 30%), np. „Nie był potrącony, upadł sam”, gdzie nie pada słowo „hulajnoga” ani „rower”. Takie zdania i tak idą do LLM, bo reguła zgłasza „brak trybu”.

**Prawdziwe zgłoszenia Smart City** nie mają w publicznym API treści, tylko kategorię. Filtr działa więc na samej kategorii, w 100% bez AI: 93 tys. z 125 tys. zgłoszeń to sprawy transportowe. Plik `routing_zgloszen.csv` mówi od razu, do kogo trafia dana podkategoria (np. nawierzchnia → ZDM 94%, znak/sygnalizacja → ZDM 84%, czasem ZTM lub MIR).

## 5. Ile to oszczędza tokenów (szacunek)

Gdyby każdą notatkę wysyłać do LLM: ok. 600 tokenów instrukcji i schematu, 80 tokenów notatki i 150 tokenów odpowiedzi, razem ok. 830 tokenów na notatkę.
- Przy regułach do LLM idzie tylko ok. 10% notatek, czyli **ok. 9 razy mniej wywołań**.
- Do LLM można wysłać tylko brakujące pola (np. „ustal tryb”) z gotowymi już wynikami. To krótszy prompt i krótsza odpowiedź, więc oszczędność w tokenach rośnie do ok. 15–20 razy.
- Dodatkowe zyski na później: wspólny, zapamiętywany (cache) prompt systemowy; najtańszy model do niepewnych przypadków; grupowanie kilku notatek w jednym wywołaniu.

## 6. Ograniczenia (uczciwie)

- Zbiory testowe są syntetyczne (pisał je model, w różnych stylach). Prawdziwe notatki będą bardziej chaotyczne, więc trafność trzeba sprawdzić na 50–100 prawdziwych notatkach, które ręcznie oznaczy człowiek.
- Słownik dopasowywano do tych samych zbiorów, na których go testujemy, więc wyniki są trochę zawyżone. Kolejny krok to nowy, niewidziany zbiór testowy.
- Dane PSP to tylko zdarzenia z udziałem straży (poważniejsze kolizje), bez ulic. Wzorce czasowe są wiarygodne, wzorce miejsc nie.
- Wpływ pogody to korelacja dni, a nie przyczyna.
