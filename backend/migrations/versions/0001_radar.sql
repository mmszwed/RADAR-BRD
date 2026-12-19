CREATE EXTENSION IF NOT EXISTS postgis;
CREATE SCHEMA radar;
CREATE SCHEMA restricted;
CREATE SCHEMA city;
CREATE TABLE radar.datasets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, mode text NOT NULL CHECK(mode IN ('synthetic','real')),
 provenance text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(name,mode)
);
CREATE TABLE restricted.cases (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), dataset_id uuid NOT NULL REFERENCES radar.datasets, source_case_key text NOT NULL,
 contact_date date, UNIQUE(dataset_id,source_case_key)
);
CREATE TABLE restricted.notes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), case_id uuid NOT NULL REFERENCES restricted.cases, source_row int NOT NULL,
 note_at timestamptz, restricted_text text NOT NULL, content_hash text NOT NULL, UNIQUE(case_id,content_hash)
);
CREATE TABLE radar.imports (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), dataset_id uuid NOT NULL REFERENCES radar.datasets, sha256 text NOT NULL,
 report jsonb NOT NULL, created_at timestamptz DEFAULT now(), UNIQUE(dataset_id,sha256)
);
CREATE TABLE radar.import_cases (
 import_id uuid REFERENCES radar.imports, case_id uuid REFERENCES restricted.cases, PRIMARY KEY(import_id,case_id)
);
CREATE TABLE radar.jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), dataset_id uuid NOT NULL REFERENCES radar.datasets, entity_id uuid NOT NULL,
 dedup_key text UNIQUE NOT NULL, status text NOT NULL DEFAULT 'pending', attempts int NOT NULL DEFAULT 0, max_attempts int NOT NULL DEFAULT 3,
 next_run_at timestamptz DEFAULT now(), locked_at timestamptz, lease_until timestamptz, lease_token uuid,
 progress int DEFAULT 0, last_error_code text, created_at timestamptz DEFAULT now()
);
CREATE INDEX job_schedule ON radar.jobs(status,next_run_at);
CREATE TABLE restricted.extractions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), case_id uuid NOT NULL REFERENCES restricted.cases,
 input_hash text NOT NULL, schema_version text NOT NULL DEFAULT '1.0', model text NOT NULL, prompt_version text NOT NULL,
 result jsonb, errors jsonb NOT NULL, status text NOT NULL, version int NOT NULL DEFAULT 1,
 supersedes_id uuid REFERENCES restricted.extractions, current boolean DEFAULT true,
 created_at timestamptz DEFAULT now(), UNIQUE(case_id,input_hash,model,prompt_version)
);
CREATE UNIQUE INDEX current_extraction ON restricted.extractions(case_id) WHERE current;
CREATE TABLE city.locations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), geometry geometry(Point,4326) NOT NULL, label text NOT NULL,
 precision text NOT NULL, source text NOT NULL, verified boolean NOT NULL, district text
);
CREATE INDEX locations_gist ON city.locations USING gist(geometry);
CREATE TABLE city.events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), dataset_id uuid NOT NULL REFERENCES radar.datasets, source_event_key text);
CREATE TABLE city.case_facts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), dataset_id uuid NOT NULL REFERENCES radar.datasets, source_case_ref uuid NOT NULL,
 event_id uuid REFERENCES city.events, location_id uuid REFERENCES city.locations, extraction_ref uuid NOT NULL,
 contact_date date, event_date date, vehicle text NOT NULL, age_band text, mechanism text NOT NULL, participant_role text,
 circumstances text[] NOT NULL, hospitalization text, surgery text, UNIQUE(dataset_id,source_case_ref)
);
CREATE INDEX facts_period ON city.case_facts(dataset_id,contact_date,vehicle);
CREATE INDEX facts_circ ON city.case_facts USING gin(circumstances);
CREATE TABLE city.injury_findings (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), fact_id uuid NOT NULL REFERENCES city.case_facts ON DELETE CASCADE,
 injury_type text NOT NULL, assertion text NOT NULL, body_region text NOT NULL, laterality text NOT NULL, source_type text NOT NULL, evidence_ref uuid NOT NULL
);
CREATE INDEX findings_fact ON city.injury_findings(fact_id);
CREATE TABLE city.features (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), dataset_id uuid NOT NULL REFERENCES radar.datasets, layer text NOT NULL,
 geometry geometry(Geometry,4326) NOT NULL, label text NOT NULL, source text NOT NULL, district text, created_at timestamptz DEFAULT now()
);
CREATE INDEX features_gist ON city.features USING gist(geometry);
CREATE TABLE city.problems (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), dataset_id uuid NOT NULL REFERENCES radar.datasets, scope_hash text NOT NULL,
 code text NOT NULL, snapshot jsonb NOT NULL, updated_at timestamptz DEFAULT now(), UNIQUE(dataset_id,scope_hash,code)
);
CREATE TABLE city.official_cases (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), problem_id uuid NOT NULL REFERENCES city.problems, dataset_id uuid NOT NULL REFERENCES radar.datasets,
 snapshot jsonb NOT NULL, status text NOT NULL DEFAULT 'draft', version int NOT NULL DEFAULT 1, doc_version int NOT NULL DEFAULT 1,
 created_at timestamptz DEFAULT now(), UNIQUE(problem_id)
);
CREATE TABLE city.documents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), case_id uuid NOT NULL REFERENCES city.official_cases,
 version int NOT NULL, content jsonb NOT NULL, hash text NOT NULL, approved_by text, approved_at timestamptz,
 created_at timestamptz DEFAULT now(), UNIQUE(case_id,version)
);
CREATE TABLE city.history (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), case_id uuid NOT NULL REFERENCES city.official_cases, actor text NOT NULL,
 from_status text, to_status text NOT NULL, reason text NOT NULL, created_at timestamptz DEFAULT clock_timestamp()
);
CREATE TABLE radar.audit (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), entity_id uuid NOT NULL, actor text NOT NULL, action text NOT NULL,
 detail jsonb NOT NULL DEFAULT '{}', created_at timestamptz DEFAULT now()
);
