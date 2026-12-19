"""Photos attached to resident submissions (re-encoded JPEG without camera metadata)."""

from alembic import op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade():
    op.execute(
        """CREATE TABLE restricted.citizen_photos (
             report_id uuid PRIMARY KEY REFERENCES restricted.citizen_reports ON DELETE CASCADE,
             content bytea NOT NULL, width int NOT NULL, height int NOT NULL, sha256 text NOT NULL,
             created_at timestamptz NOT NULL DEFAULT now())"""
    )


def downgrade():
    op.execute("DROP TABLE restricted.citizen_photos")
