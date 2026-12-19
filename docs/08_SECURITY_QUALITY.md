# Bezpieczeństwo, jakość i granice automatyzacji

## Ochrona danych
- Zakładamy dopuszczone, zanonimizowane materiały hackathonu; status potwierdza organizator. Pseudonimizacja (ID zastępcze) nie jest równoznaczna z anonimizacją. Szczególne dane medyczne wymagają ustalenia podstaw i dostępu; przed produkcją konsultacja z IOD i dostawcami danych.
- Obrazy w PACS/strefie medycznej. DICOM metadata, private tags, identyfikujące napisy w pikselach/nakładkach i rozpoznawalne elementy obrazu wymagają osobnych kontroli. Nie ufaj samemu usunięciu PESEL.
- Miasto otrzymuje minimalne fakty i agregacje. Żadne surowe notatki, zdjęcia czy klucze w logach, telemetryce, Git, publicznym UI.
- Autoryzacja server-side, role i izolacja datasetów, ograniczenie wielkości przesyłanych plików; CSV injection: escape pola zaczynające się od znaków formuł przy eksporcie; bezpieczne nazwy i ścieżki plików; parametryzowane SQL. Ogranicz CORS do dozwolonego originu, sekrety tylko backend.
- Publiczne agregaty: konfigurowalny próg małej grupy (start >=5, nie gwarantuje anonimowości), dodatkowe tłumienie, brak kombinacji filtrów umożliwiającej odtworzenie pojedynczych danych. W razie wątpliwości wyłącz widok publiczny.
- Retencja, usuwanie i backup: wersjonowanie akceptacji nie oznacza bezterminowego przechowywania; procedury ustalone z IOD.
## Łańcuch dowodowy
Każdy wynik ma dataset/source_ref, input hash, prompt/schema/model/version, status i historię zmian. Dowód dostępny tylko dla uprawnionej roli; miasto widzi agregat. Snapshot danych zamrożony dla dokumentu. Nie klasyfikuj wszystkich urazów jako ciężkich na podstawie słowa „złamanie”, nie przeliczaj MAIS bez odpowiedniego zweryfikowanego mapowania.
## Odpowiedzialność
AI przygotowuje pełny szkic; człowiek zatwierdza i podpisuje po sprawdzeniu danych oraz kompetencji adresata. Brak krytycznych danych blokuje zatwierdzenie albo zmienia rodzaj sprawy na wniosek o weryfikację. Nie wysyłaj autonomicznie do jednostek publicznych. Oszacowania, CMF/koszty, SLA i terminy w przyszłości wyłącznie po potwierdzeniu źródła i metodologii.
## Referencje do dalszej implementacji
- HL7 FHIR DiagnosticReport: https://hl7.org/fhir/diagnosticreport.html
- DICOM PS3.15 confidentiality: https://dicom.nema.org/Medical/dicom/current/output/chtml/part15/sect_E.3.html
- Komisja Europejska — wyjaśnienie danych i anonimizacji: https://commission.europa.eu/law/law-topic/data-protection/information-business-and-organisations/application-gdpr_en
- Komisja Europejska — MAIS3+ i dane medyczne: https://road-safety.transport.ec.europa.eu/european-road-safety-observatory/data-and-analysis/serious-injuries_en
Powyższe punkty to założenia projektowe i referencje, nie zatwierdzenie zgodności prawnej/medycznej produktu.
