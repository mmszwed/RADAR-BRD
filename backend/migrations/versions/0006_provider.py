from alembic import op

revision = "0006"
down_revision = "0005"


def upgrade():
    op.execute(
        "ALTER TABLE radar.jobs ADD COLUMN provider text NOT NULL DEFAULT 'mock' CHECK(provider IN ('mock','pcss'))"
    )
    op.execute("UPDATE radar.jobs SET provider='pcss' WHERE split_part(dedup_key,chr(58),2)='pcss'")
    op.execute(
        """ALTER TABLE restricted.extractions DROP CONSTRAINT extractions_case_id_input_hash_model_prompt_version_key"""
    )
    op.execute(
        """CREATE UNIQUE INDEX current_input ON restricted.extractions(case_id,input_hash,model,prompt_version) WHERE current"""
    )


def downgrade():
    op.execute("DROP INDEX restricted.current_input")
    op.execute("ALTER TABLE restricted.extractions ADD UNIQUE(case_id,input_hash,model,prompt_version)")
    op.execute("ALTER TABLE radar.jobs DROP COLUMN provider")
