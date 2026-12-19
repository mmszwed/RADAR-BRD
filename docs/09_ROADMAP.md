# Roadmapa poza hackathonem

## Przesunięte do hackathonu (P1, v3)
Rozpoznanie 19.12.2026 potwierdziło publiczną dostępność danych, więc część etapu 2 przechodzi do P1 (T19–T23): import publicznych zgłoszeń Smart City (format bez treści), warstwy OSM i ZTM GTFS do kontroli „czy już istnieje”, liczniki rowerowe jako częściowy mianownik ekspozycji, tabela adresatów z historii zgłoszeń. Opis: [11_ZRODLA_DANYCH.md](11_ZRODLA_DANYCH.md). Dostęp do treści zgłoszeń, zwrot statusu do aplikacji i dzienniki statusów nadal wymagają uzgodnienia z miastem.

## Etap 1 — pilotaż instytucjonalny
Dostęp do rzeczywistych, cyklicznych danych SOR; uzgodnienie z IOD/dostawcą, lokalizacje zdarzeń, walidacja medyczna, katalog działań uzgodniony z ZDM, workflow i pomiar czasu pracy.
## Etap 2 — enrichery i kolejne collectory
- GEOPOZ/OSM i dane drogowe, liczniki ruchu do mianownika ekspozycji, remonty, pogoda. Weryfikacja licencji/dostępności.
- 112/999/CPR i ratownictwo wyłącznie na podstawie właściwych uzgodnień; zweryfikowane łączenie rekordów, kolejka niepewnych. Nie przypisuj lokalizacji przez luźne dopasowanie.
- ZTM statyczny GTFS i GTFS-RT, utrudnienia i zgłoszenia. Oficjalne informacje: https://www.ztm.poznan.pl/otwarte-dane/gtfs-rt/ oraz https://www.poznan.pl/opendata. Dostęp do zgłoszeń i dzienników statusów wymaga potwierdzenia.
- HL7 FHIR/HL7 v2/PACS: import zatwierdzonych interpretacji badań, nie potrzeba udostępniać obrazu urzędnikowi.
## Etap 3 — interwencje i ewaluacja
Zatwierdzone środki prewencyjne, koszty, harmonogram, obieg dokumentów i integracja EZD/podpis. Porównania przed/po z okresem, ruchem, podobnymi miejscami, regresją do średniej i niepewnością; brak automatycznej deklaracji efektu. Współczynniki skuteczności tylko zweryfikowane, możliwa lokalna kalibracja.
## Etap 4 — mieszkańcy i dalsze moduły
Portal zgłoszeń, deduplikacja, prognozowanie czasu odpowiedzi/reakcji na podstawie historii (uwzględnij otwarte sprawy), komunikacja i aktualne utrudnienia, dostępność AED, opcjonalny Vision AI dla infrastruktury na dopuszczonych zdjęciach. Monitoring anonimowych zdarzeń po uzyskaniu dostępu, bez rozpoznawania osób. Prognoza ryzyka tylko po walidacji.
## Pozycjonowanie
RADAR BRD jest produktem urzędniczym; moduły mieszkańców, transportu i AED wykorzystują tę samą architekturę, nie rozmywają głównego celu. Każda nowa integracja ma adapter, kontrakt, źródło, licencję, freshness i metrykę jakości.
