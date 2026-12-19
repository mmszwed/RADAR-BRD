from alembic import op

revision = "0010"
down_revision = "0009"


def upgrade():
    op.execute("""ALTER TABLE restricted.rule_extractions
        DROP CONSTRAINT rule_extractions_route_check,
        ADD CONSTRAINT rule_extractions_route_check CHECK(route IN ('rules','partial','manual','fixture','pcss')),
        ADD COLUMN llm_fields text[] NOT NULL DEFAULT '{}',
        ADD COLUMN llm_calls integer NOT NULL DEFAULT 0,
        ADD COLUMN prompt_tokens integer NOT NULL DEFAULT 0,
        ADD COLUMN completion_tokens integer NOT NULL DEFAULT 0,
        ADD COLUMN total_tokens integer NOT NULL DEFAULT 0,
        ADD COLUMN latency_ms integer NOT NULL DEFAULT 0,
        ADD COLUMN attempts integer NOT NULL DEFAULT 1,
        ADD COLUMN comparison jsonb NOT NULL DEFAULT '{}'""")


def downgrade():
    op.execute("""DELETE FROM restricted.rule_extractions WHERE route='partial'""")
    op.execute("""ALTER TABLE restricted.rule_extractions
        DROP COLUMN llm_fields, DROP COLUMN llm_calls, DROP COLUMN prompt_tokens, DROP COLUMN completion_tokens,
        DROP COLUMN total_tokens, DROP COLUMN latency_ms, DROP COLUMN attempts, DROP COLUMN comparison,
        DROP CONSTRAINT rule_extractions_route_check,
        ADD CONSTRAINT rule_extractions_route_check CHECK(route IN ('rules','manual','fixture','pcss'))""")
