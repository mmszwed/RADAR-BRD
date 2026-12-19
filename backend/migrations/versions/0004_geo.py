from alembic import op

revision = "0004"
down_revision = "0003"


def upgrade():
    op.execute("CREATE UNIQUE INDEX feature_source_key ON city.features(dataset_id,layer,source,label)")


def downgrade():
    op.execute("DROP INDEX city.feature_source_key")
