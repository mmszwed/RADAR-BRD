# Kontrakt REST API v1
Prefix /api/v1. JSON, snake_case, UUID, ISO 8601. OpenAPI generowane przez FastAPI; frontend korzysta z typów (wygenerowanych lub ręcznie aktualizowanych w jednym pliku). Envelope błędu: {"error":{"code":"VALIDATION_ERROR","message":"...","request_id":"..."}}. Listy: items,total,limit,offset. Domyślne limit=50, max=200. Żadnych surowych danych medycznych w endpointach miejskich.

| Metoda | Ścieżka | Cel |
|---|---|---|
| GET | /health/live | proces działa |
| GET | /health/ready | DB dostępna, konfiguracja poprawna; brak kosztownego requestu do LLM |
| GET | /datasets | lista źródeł i tryb |
| POST | /imports | multipart CSV, dataset_name, mode; 202 import_id/job_id |
| GET | /imports/{id} | liczby poprawnych/błędnych i status |
| POST | /imports/{id}/extract | 202 job_id; idempotency key |
| GET | /jobs/{id} | postęp, błędy bez danych wrażliwych |
| GET | /review | kolejka jakości dostępna tylko dla uprawnionego analityka |
| PATCH | /review/{extraction_id} | approve/reject/correct, reason, expected_version |
| GET | /analytics/summary | metryki unikalnych przypadków i pokrycie |
| GET | /analytics/breakdown | group_by vehicle/mechanism/injury/time/age_band, filters |
| GET | /map/layers | metadane źródeł, dostępność, aktualność |
| GET | /map/features | GeoJSON wg layer/filter/bbox, bez pojedynczych prywatnych przypadków |
| POST | /problems/recompute | wygeneruj grupy problemów z aktualnego snapshotu, 202 |
| GET | /problems | lista grup, priority, count, evidence_quality |
| GET | /problems/{id} | paszport: fakty, zakres, alternatywy, ranking |
| POST | /problems/{id}/official-cases | idempotentne utworzenie sprawy i szkicu, 201/202 |
| GET | /official-cases | lista ze statusem, priorytetem, filtrem |
| GET | /official-cases/{id} | snapshot, uzasadnienie, dokumenty, audyt statusów |
| PATCH | /official-cases/{id} | dozwolona edycja projektu, expected_version |
| POST | /official-cases/{id}/documents | generowanie wersji dokumentu, 201/202 |
| GET | /official-cases/{id}/documents/{version} | podgląd tekstowy |
| GET | /official-cases/{id}/documents/{version}/download | DOCX, uprawnienie i bezpieczna nazwa |
| POST | /official-cases/{id}/approve | expected_version, document_hash, potwierdzenie, zapis aktora |
| POST | /official-cases/{id}/transition | dozwolony status, reason, expected_version |
| POST | /citizen/reports | P1: zgłoszenie tekst i miejsce, bez danych medycznych |
| GET | /public/summary | P1: bezpieczne agregaty, progi prywatności |

Filtry wspólne: dataset_id wymagany (lub jawna lista zgodnych zbiorów), date_from/to, vehicle, age_band, district, mechanism. Przy mieszaniu real/synthetic backend zwraca 422. Jeśli dzielnica wybrana, wyklucz nieznane lokalizacje i podaj pokrycie. Daty w odpowiedzi z etykietą rodzaju czasu (event_date lub contact_date).

## Przykład response /analytics/summary (syntetyczny)
```json
{
  "dataset_id": "00000000-0000-4000-8000-000000000001",
  "mode": "synthetic",
  "unit": "sor_cases",
  "time_basis": "contact_date",
  "case_count": 120,
  "confirmed_location_count": 30,
  "unknown_location_count": 90,
  "confirmed_injury_case_count": 75,
  "top_problem": {
    "code": "surface_defect",
    "case_count": 24,
    "denominator": 120,
    "label": "Nierówności nawierzchni"
  },
  "limitations": ["Nie jest to kompletna statystyka wypadków miasta."]
}
```

## Model sprawy
Statusy: draft → in_review → approved → exported → submitted (tylko po potwierdzonym faktycznym przekazaniu przez człowieka/integrację), in_progress → resolved → evaluated. rejected/reopened według uprawnień. Eksport draftu dopuszczalny z oznaczeniem PROJEKT. Nie oznaczaj wysłanego ani podpisanego dokumentu przez sam eksport. Zmiana treści po zatwierdzeniu tworzy nową wersję i unieważnia approval tej wersji. Akceptacja nie jest podpisem elektronicznym.

### Weryfikacja reguł v3

Analityk może wywołać `GET /api/v1/review/coverage?dataset_id=UUID`. Odpowiedź zawiera liczbę bieżących ekstrakcji total oraz rozłączne liczniki rules, manual, fixture, pcss i legacy. Dotyczą pierwotnej ścieżki ekstrakcji, także po decyzji człowieka. Lista /review zwraca dodatkowo route, ruleset_version, llm_reasons i proposal, z null dla starszych danych. Odpowiedź jest przeznaczona wyłącznie dla uprawnionego analityka.
