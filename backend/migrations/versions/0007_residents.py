from alembic import op

revision = "0007"
down_revision = "0006"


def upgrade():
    op.execute("""CREATE TABLE restricted.citizen_reports (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), dataset_id uuid NOT NULL REFERENCES radar.datasets,
        receipt_hash text UNIQUE NOT NULL, category text NOT NULL, description text NOT NULL,
        geometry geometry(Point,4326) NOT NULL, status text NOT NULL DEFAULT 'received',
        created_at timestamptz NOT NULL DEFAULT now())""")
    op.execute("CREATE INDEX report_space ON restricted.citizen_reports USING gist(geometry)")


def downgrade():
    op.execute("DROP TABLE restricted.citizen_reports")
