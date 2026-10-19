"""Migration environment: explicit DB URL, never automatic app startup."""
import os
from logging.config import fileConfig

from alembic import context
from app.database import Base, make_engine

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def checked_url() -> str:
    value = os.getenv("CARUSEL_DATABASE_URL", "")
    if not value:
        raise RuntimeError("CARUSEL_DATABASE_URL is required for migrations")
    if os.getenv("CARUSEL_ENV") == "production" and not value.startswith("postgresql+psycopg://"):
        raise RuntimeError("Production migrations require PostgreSQL psycopg")
    return value


def run_migrations_offline() -> None:
    context.configure(url=checked_url(), target_metadata=target_metadata,
                      literal_binds=True, dialect_opts={"paramstyle": "named"})
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    engine = make_engine(checked_url())
    with engine.connect() as connection:
        context.configure(connection=connection, target_metadata=target_metadata,
                          render_as_batch=engine.dialect.name == "sqlite",
                          compare_type=True)
        with context.begin_transaction():
            context.run_migrations()
    engine.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
