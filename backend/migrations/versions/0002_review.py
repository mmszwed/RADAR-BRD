from alembic import op

revision = "0002"
down_revision = "0001"


def upgrade():
    op.execute("""CREATE TABLE restricted.review_history(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        extraction_id uuid NOT NULL REFERENCES restricted.extractions,version int NOT NULL,previous_result jsonb,
        reason text NOT NULL,actor text NOT NULL,created_at timestamptz DEFAULT now())""")


def downgrade():
    op.execute("DROP TABLE restricted.review_history")
