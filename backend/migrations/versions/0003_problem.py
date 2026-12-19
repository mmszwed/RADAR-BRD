from alembic import op

revision = "0003"
down_revision = "0002"


def upgrade():
    op.execute("ALTER TABLE city.problems ADD COLUMN active boolean NOT NULL DEFAULT true")
    op.execute("ALTER TABLE city.official_cases DROP CONSTRAINT official_cases_problem_id_key")
    op.execute("ALTER TABLE city.official_cases ADD COLUMN snapshot_hash text")
    op.execute("CREATE UNIQUE INDEX official_snapshot ON city.official_cases(problem_id,snapshot_hash)")


def downgrade():
    op.execute("DROP INDEX city.official_snapshot")
    op.execute("ALTER TABLE city.official_cases DROP COLUMN snapshot_hash")
    op.execute("ALTER TABLE city.official_cases ADD UNIQUE(problem_id)")
    op.execute("ALTER TABLE city.problems DROP COLUMN active")
