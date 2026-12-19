"""Officer inbox (T23): defects and requests created from report clusters by configurable thresholds."""

from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade():
    op.execute(
        """
        CREATE TABLE city.workflow_settings (
          key text PRIMARY KEY, value jsonb NOT NULL, updated_by text, updated_at timestamptz DEFAULT now());
        CREATE TABLE city.inbox_items (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(), cluster_key text NOT NULL UNIQUE,
          cluster_id uuid REFERENCES city.report_clusters ON DELETE SET NULL,
          kind text NOT NULL CHECK (kind IN ('defect','request')), problem_code text NOT NULL,
          status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','approved','rejected')),
          title text NOT NULL, address text, district text, report_count int NOT NULL, support_sum int NOT NULL,
          sor_cases int NOT NULL DEFAULT 0, dataset_id uuid, recipient text NOT NULL, recipient_reason text NOT NULL,
          threshold_reason text NOT NULL, first_at timestamptz, last_at timestamptz, decided_by text,
          decided_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
        CREATE TABLE city.inbox_history (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid NOT NULL REFERENCES city.inbox_items ON DELETE CASCADE,
          actor text NOT NULL, action text NOT NULL, reason text NOT NULL, at timestamptz DEFAULT clock_timestamp());
        """
    )


def downgrade():
    op.execute("DROP TABLE IF EXISTS city.inbox_history, city.inbox_items, city.workflow_settings")
