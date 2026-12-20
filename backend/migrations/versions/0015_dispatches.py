"""Record acknowledged outbound correspondence and response status."""

from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def upgrade():
    op.execute(
        """CREATE TABLE city.inbox_dispatches (
             item_id uuid PRIMARY KEY REFERENCES city.inbox_items(id),
             document jsonb NOT NULL,
             sent_on date NOT NULL,
             reference text NOT NULL,
             status text NOT NULL DEFAULT 'awaiting_recipient'
                 CHECK (status IN ('awaiting_recipient', 'awaiting_us', 'closed')),
             note text NOT NULL DEFAULT '',
             registered_by text NOT NULL,
             updated_at timestamptz NOT NULL DEFAULT now(),
             version integer NOT NULL DEFAULT 1
        )"""
    )


def downgrade():
    op.execute("DROP TABLE city.inbox_dispatches")
