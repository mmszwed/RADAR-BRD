from alembic import op

revision = "0011"
down_revision = "0010"


def upgrade():
    # Public Smart City reports live in the city zone, apart from SOR data and from moderated citizen reports.
    op.execute("""CREATE TABLE city.report_sources (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, url text NOT NULL, portal text,
        license text NOT NULL, file_sha256 text NOT NULL, fetched_at timestamptz, rows_read integer NOT NULL,
        rows_imported integer NOT NULL, ruleset_version text NOT NULL, imported_at timestamptz NOT NULL DEFAULT now())""")
    op.execute("""CREATE TABLE city.report_clusters (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), problem_code text NOT NULL, report_count integer NOT NULL,
        support_sum integer NOT NULL, first_at timestamptz NOT NULL, last_at timestamptz NOT NULL,
        centroid geometry(Point,4326) NOT NULL, centroid_m geometry(Point,2180) NOT NULL, radius_m real NOT NULL,
        address text, district text, handler text, created_at timestamptz NOT NULL DEFAULT now())""")
    op.execute("CREATE INDEX report_clusters_space ON city.report_clusters USING gist(centroid_m)")
    op.execute("""CREATE TABLE city.reports (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_id uuid NOT NULL REFERENCES city.report_sources,
        source_key text UNIQUE NOT NULL, source_rows integer NOT NULL DEFAULT 1,
        reported_at timestamptz NOT NULL, category text NOT NULL, subcategory text NOT NULL, status text,
        handler text, district text, address text, support integer NOT NULL DEFAULT 0, description text,
        geometry geometry(Point,4326), geometry_m geometry(Point,2180),
        transport text NOT NULL CHECK(transport IN ('transport','other','uncertain')), transport_reason text NOT NULL,
        problem_code text NOT NULL, problem_type text NOT NULL, problem_reason text NOT NULL, problem_evidence text,
        duplicate_of uuid REFERENCES city.reports ON DELETE SET NULL, duplicate_reason text,
        cluster_id uuid REFERENCES city.report_clusters ON DELETE SET NULL,
        updated_at timestamptz NOT NULL DEFAULT now())""")
    op.execute("CREATE INDEX reports_space ON city.reports USING gist(geometry_m)")
    op.execute("CREATE INDEX reports_problem ON city.reports(problem_code, reported_at)")
    op.execute("CREATE INDEX reports_cluster ON city.reports(cluster_id)")


def downgrade():
    op.execute("DROP TABLE city.reports")
    op.execute("DROP TABLE city.report_clusters")
    op.execute("DROP TABLE city.report_sources")
