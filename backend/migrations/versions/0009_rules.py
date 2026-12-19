from alembic import op

revision = "0009"
down_revision = "0008"


def upgrade():
    op.execute("""CREATE TABLE restricted.rule_extractions (
        extraction_id uuid PRIMARY KEY REFERENCES restricted.extractions ON DELETE CASCADE,
        ruleset_version text NOT NULL, route text NOT NULL CHECK(route IN ('rules','manual','fixture','pcss')),
        llm_reasons text[] NOT NULL, proposal jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now())""")


def downgrade():
    op.execute("DROP TABLE restricted.rule_extractions")
