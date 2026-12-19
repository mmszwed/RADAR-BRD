"""Install least-privilege runtime logins after the migration, before any service starts."""

import json
import os
import secrets
from pathlib import Path

from psycopg import sql

from app.core import engine


def provision(path):
    path = Path(path)
    existing = json.loads(path.read_text()) if path.exists() else {}
    new = {}
    with engine.begin() as conn:
        with conn.connection.driver_connection.cursor() as cur:
            for zone in ("city", "restricted"):
                key = "radar_" + zone
                password = existing.get(zone, {}).get("password") or secrets.token_urlsafe(36)
                cur.execute("SELECT 1 FROM pg_roles WHERE rolname=%s", (key,))
                verb = "ALTER" if cur.fetchone() else "CREATE"
                cur.execute(
                    sql.SQL(verb + " ROLE {} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD {}").format(
                        sql.Identifier(key), sql.Literal(password)
                    )
                )
                ident = sql.Identifier(key)
                cur.execute(sql.SQL("GRANT USAGE ON SCHEMA radar,city TO {}").format(ident))
                cur.execute(
                    sql.SQL("GRANT SELECT ON radar.datasets,radar.dataset_quality TO {}").format(ident)
                )
                cur.execute(sql.SQL("GRANT INSERT ON radar.audit TO {}").format(ident))
                cur.execute(
                    sql.SQL("GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA city TO {}").format(
                        ident
                    )
                )
                if zone == "restricted":
                    cur.execute(sql.SQL("GRANT USAGE ON SCHEMA restricted TO {}").format(ident))
                    cur.execute(
                        sql.SQL(
                            "GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA restricted,radar TO {}"
                        ).format(ident)
                    )
                new[zone] = {"user": key, "password": password}
    temp = path.with_suffix(".tmp")
    with open(temp, "w", opener=lambda file, flags: os.open(file, flags, 0o600)) as f:
        json.dump(new, f)
    temp.replace(path)


if __name__ == "__main__":
    provision(os.environ["ROLE_OUTPUT"])
