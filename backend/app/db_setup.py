"""Explicitly migrate the database; never run create_all() on production.

First use, on an EMPTY database:
  cd backend && CARUSEL_DATABASE_URL=sqlite:///./swipelab-dev.db python -m app.db_setup

For an existing v1 database made with Base.metadata.create_all() before
migrations were introduced, first run:
  alembic stamp 0001_base
  alembic upgrade head

Back up your existing PostgreSQL database before migrations.
"""
from pathlib import Path
from alembic import command
from alembic.config import Config


def main() -> None:
    cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    command.upgrade(cfg, "head")
    print("SwipeLab accounts schema migrated to head.")


if __name__ == "__main__":
    main()
