"""Initial source, municipal and workflow storage."""

from pathlib import Path

from alembic import op

revision = "0001"
down_revision = None


def upgrade():
    for statement in Path(__file__).with_suffix(".sql").read_text().split(";"):
        if statement.strip():
            op.execute(statement)


def downgrade():
    for schema in ("city", "restricted", "radar"):
        op.execute(f"DROP SCHEMA {schema} CASCADE")
