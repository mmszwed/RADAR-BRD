from alembic import op

revision = "0008"
down_revision = "0007"


def upgrade():
    op.execute("ALTER TABLE restricted.notes ADD COLUMN source_type text NOT NULL DEFAULT 'clinical_note'")
    op.execute("""CREATE TABLE restricted.imaging_studies(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        case_id uuid NOT NULL REFERENCES restricted.cases, modality text NOT NULL, created_at timestamptz DEFAULT now())""")
    op.execute("""CREATE TABLE restricted.medical_reports(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        case_id uuid NOT NULL REFERENCES restricted.cases,note_id uuid UNIQUE NOT NULL REFERENCES restricted.notes,
        study_id uuid REFERENCES restricted.imaging_studies,status text NOT NULL,created_at timestamptz DEFAULT now())""")
    op.execute("ALTER TABLE city.injury_findings ADD COLUMN modality text NOT NULL DEFAULT 'unknown'")
    op.execute("""CREATE VIEW radar.dataset_quality AS SELECT c.dataset_id,count(*) AS imported_cases,
        count(*) FILTER(WHERE e.status='approved') AS approved_cases,count(*) FILTER(WHERE e.status='review') AS review_cases,
        count(*) FILTER(WHERE e.status='rejected') AS rejected_cases FROM restricted.cases c
        LEFT JOIN restricted.extractions e ON e.case_id=c.id AND e.current GROUP BY c.dataset_id""")


def downgrade():
    op.execute("DROP VIEW radar.dataset_quality")
    op.execute("ALTER TABLE city.injury_findings DROP COLUMN modality")
    op.execute("DROP TABLE restricted.medical_reports,restricted.imaging_studies")
    op.execute("ALTER TABLE restricted.notes DROP COLUMN source_type")
