"""Public map layers: OSM infrastructure, district boundaries and bicycle counters (T22)."""

from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade():
    op.execute(
        """
        CREATE TABLE city.map_features (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(), layer text NOT NULL, source_id text, name text, kind text,
          properties jsonb NOT NULL DEFAULT '{}'::jsonb,
          geometry geometry(Geometry,4326) NOT NULL, geometry_m geometry(Geometry,2180) NOT NULL,
          source text NOT NULL, fetched_at timestamptz, imported_at timestamptz NOT NULL DEFAULT now());
        CREATE INDEX map_features_layer ON city.map_features(layer);
        CREATE INDEX map_features_gist ON city.map_features USING gist(geometry);
        CREATE INDEX map_features_gist_m ON city.map_features USING gist(geometry_m);
        """
    )


def downgrade():
    op.execute("DROP TABLE IF EXISTS city.map_features")
