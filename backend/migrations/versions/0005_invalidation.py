from alembic import op

revision = "0005"
down_revision = "0004"


def upgrade():
    op.execute("""CREATE FUNCTION city.invalidate_problems() RETURNS trigger LANGUAGE plpgsql AS $$
       BEGIN
         UPDATE city.problems SET active=false WHERE dataset_id=COALESCE(NEW.dataset_id,OLD.dataset_id) AND active;
         RETURN NULL;
       END $$""")
    op.execute("""CREATE TRIGGER invalidate_problems AFTER INSERT OR UPDATE OR DELETE ON city.case_facts
          FOR EACH ROW EXECUTE FUNCTION city.invalidate_problems()""")


def downgrade():
    op.execute("DROP TRIGGER invalidate_problems ON city.case_facts")
    op.execute("DROP FUNCTION city.invalidate_problems()")
