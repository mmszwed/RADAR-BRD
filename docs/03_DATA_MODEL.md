# Model danych, geolokalizacja i analiza

## Kluczowe rozróżnienia
- Case = unikalny przypadek/kontakt w źródle; może mieć wiele notatek i badań.
- Event = zdarzenie drogowe, jeśli udowodnione; przypadki kilku osób mogą dotyczyć jednego zdarzenia. W MVP nie zakładaj automatycznego łączenia między osobami.
- Injury finding = ustalenie medyczne; wiele urazów w przypadku nie oznacza wielu przypadków.
- public datasets = agregaty, nie dokumentacja pacjenta.

## Relacje i schemat
Wszystkie encje mają UUID PK, created_at/updated_at, dataset_id gdzie potrzebne. FK i indeksy zgodnie z relacjami. Timestamp UTC, lokalna prezentacja Europe/Warsaw. NULL oznacza nieznane, nie false. Dane medyczne są minimalizowane przed udostępnieniem.

| Tabela | Pola kluczowe |
|---|---|
| datasets | id, name, source_type, mode real/synthetic, coverage_start/end, provenance, imported_at, sha256 |
| imports | dataset_id, status, rows_total/valid/invalid, unique_cases, error_summary |
| restricted.cases | id, dataset_id, source_case_key (unikat w źródle/dataset), contact_at, event_id nullable |
| restricted.notes | case_id, type, note_at, restricted_text, content_hash, source_row, version; unikat case+hash |
| restricted.imaging_studies | case_id, modality XR/CT/MR/US/OTHER, study_at nullable, external_ref nullable, deidentification_status |
| restricted.medical_reports | case_id, study_id nullable, report_type, status preliminary/final/amended/unknown, text, source_ref, content_hash |
| restricted.extractions | case_id, input_hash, schema_version, model, prompt_version, result_jsonb, status, validation_errors, supersedes_id |
| city.events | dataset_id, source_event_key nullable, event_date nullable, contact_date_bucket, vehicle, participant_role, mechanism, reported_circumstance, location_id nullable, geolocation_status, extraction_id_ref opaque, quality_status |
| city.injury_findings | event_id (lub case_fact_id per wdrożenie), case_fact_id, injury_type, body_region, laterality, assertion, source_type, evidence_ref, code_system nullable, code nullable, dedup_key |
| city.case_facts | id, dataset_id, event_id nullable, source_case_ref opaque, age_band nullable, contact_date_bucket, vehicle, mechanism, reported_circumstances array, documented_hospitalization nullable, documented_surgery nullable, outcome_status, quality_status; unikat dataset+source_case_ref |
| city.locations | geometry Point 4326 nullable, precision street/intersection/district/exact/unknown, source, verified, label (miejsce wypadku, nie adres zamieszkania), district |
| city.infrastructure | geometry Geometry 4326, category, source, external_id, attributes_jsonb, updated_at |
| city.reports | geometry, category, sanitized_description, status, incident_id nullable, provenance |
| city.problem_clusters | dataset_id, period_start/end, problem_code, area_geometry nullable, count_cases, count_geolocated, data_snapshot_jsonb, method, status |
| city.intervention_catalog | action_code unique, version, title, matching_problem, evidence_basis, applicable_conditions, cost_band nullable, effort_band nullable, verified |
| city.official_cases | cluster_id, owner_unit, status, priority, selected_action_code, evidence_snapshot_jsonb, version, assigned_to nullable |
| city.case_documents | official_case_id, version, template_version, content_jsonb, docx_path nullable, sha256 nullable, status, approver_id nullable, approved_at nullable |
| city.case_status_history | official_case_id, from_status, to_status, actor_id, reason, timestamp |
| jobs | type, entity_id, status, attempts, max_attempts, next_run_at, lease_until, dedup_key unique, progress, last_error_code |
| audit_logs | actor_id, action, entity_type/id, timestamp, safe_metadata (bez treści medycznej), correlation_id |

Wdrożenie MVP: case_facts to podstawowa jednostka analizy; event_id jest opcjonalny, nie twórz fałszywych zdarzeń. Urazy przypisz najpierw do case_facts. Geometryczna warstwa odczytu może bazować na zweryfikowanej lokalizacji przypisanej do case fact, jeśli jedno zdarzenie nie zostało formalnie wyodrębnione (dodaj location_id do case_facts). Metryki liczą DISTINCT case_fact_id. Wdróż ten wariant jednoznacznie w Alembic.

### Indeksy
GIN dla tablic okoliczności, GIST dla geometrii, B-tree dla dataset_id, okresu, statusów, vehicle, FK i jobs(status,next_run_at). Dla źródłowego identyfikatora użyj kontrolowanej referencji w strefie ograniczonej; nie traktuj hashowania jako automatycznej anonimizacji.

## Badania obrazowe
Oryginalny DICOM pozostaje w PACS/strefie medycznej. Nie przechowuj zdjęć w panelu urzędu. Importuj podpisany/końcowy opis radiologiczny, modality, stwierdzenie, obszar anatomiczny i status. W MVP zwykły tekst opisu lub już zakodowane ustalenia. W przyszłości FHIR DiagnosticReport/Observation/ImagingStudy; obiekty obrazowe tylko w dopuszczonym magazynie medycznym, jeśli niezbędne (np. MinIO).
Nie wyciągaj MAIS z niepełnej notatki; używaj tylko udokumentowanych wskaźników lub zatwierdzonego mapowania. Każde finding ma negację/status i źródło. Nie wnioskuj hospitalizacji z samego SOR ani daty urazu z daty opisu. Jeśli raport skorygowano, wersjonuj i przelicz dotknięte statystyki.

Przykład syntetyczny: `RTG nadgarstka: złamanie kości promieniowej. Brak zwichnięcia.` → fracture confirmed wrist; dislocation excluded wrist. W agregatach urazów licz tylko potwierdzone, osobno podejrzenia.
## GIS i aggregacje
- Nie geokoduj adresu zamieszkania lub szpitala jako miejsca zdarzenia.
- Prawdziwy punkt/ulica tylko gdy źródło jednoznacznie wskazuje miejsce; zachowaj precision i verified. Lokalizacja brak = analiza ogólnomiejska dla zakresu zbioru, bez sztucznych punktów.
- Dane typu GeoJSON w WGS84 (EPSG:4326); odległości przez geography albo odpowiedni CRS.
- Osobne warstwy: przypadki z lokalizacją, zgłoszenia, drogi/torowiska, remonty, syntetyczne overlay. Legenda wskazuje liczbę i pokrycie, nie ryzyko bez mianownika.
- Wyszukiwanie skupisk MVP: grupuj po zatwierdzonym miejscu/dzielnicy lub siatce H3/komórkach przestrzennych, min n konfigurowalne. Poza geolokalizacją grupuj typ problemu. Proste progi i ranking liczebności, nie obiecuj istotności statystycznej.
- Zgłoszenie mieszkańca nie jest przypadkiem SOR. Można je zestawiać jako niezależne źródło dowodów, nie sumować jako wypadki.

## Rankingi i uzasadnienie
Grupuj przypadki wg pojazdu, okresu, udokumentowanego mechanizmu i okoliczności. Licz unikalne przypadki, udział z jawnie wskazanym mianownikiem, missingness i źródła. Główny problem = najwyższy transparentny priorytet w danym zakresie (nie dowód przyczyny); inne problemy i działania pokaż jako słabsze wraz z powodem. Katalog działań dopasowuje reguły. W MVP score = wagi konfigurowalne × ocenione składniki (skala 0–1) z jawnym rozbiciem; najpierw wymagane warunki wykonalności. Brak wiarygodnych danych kosztowych/skuteczności oznacz jako brak, nie generuj liczby. Można rankować jakościowo wg bezpośredniości związku, kompletności danych i wykonalności; nie udawaj zweryfikowanego modelu redukcji wypadków.
