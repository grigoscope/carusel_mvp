"""Migrations are explicit and backward-compatible with v1 account databases."""
from pathlib import Path
from uuid import uuid4

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text


def config():
    return Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))


def test_migrations_create_full_schema_on_empty_sqlite(tmp_path, monkeypatch):
    url = "sqlite:///" + str(tmp_path / "new.db")
    monkeypatch.setenv("CARUSEL_DATABASE_URL", url)
    command.upgrade(config(), "head")
    engine = create_engine(url)
    try:
        schema = inspect(engine)
        assert {"accounts", "login_sessions", "stored_projects",
                "account_action_tokens", "auth_throttles",
                "alembic_version"}.issubset(set(schema.get_table_names()))
        assert "email_verified_at" in {
            col["name"] for col in schema.get_columns("accounts")
        }
    finally:
        engine.dispose()


def test_migrations_preserve_legacy_user_and_project(tmp_path, monkeypatch):
    url = "sqlite:///" + str(tmp_path / "old.db")
    monkeypatch.setenv("CARUSEL_DATABASE_URL", url)
    command.upgrade(config(), "0001_base")
    engine = create_engine(url)
    user_id = str(uuid4())
    project_id = str(uuid4())
    with engine.begin() as db:
        db.execute(text("INSERT INTO accounts (id,email,password_hash,plan,created_at) "
                        "VALUES (:id,:email,:pwd,'free',100)"),
                   {"id":user_id,"email":"legacy@example.test","pwd":"legacy-hash"})
        db.execute(text("INSERT INTO stored_projects "
                        "(id,account_id,topic,draft,created_at,updated_at) "
                        "VALUES (:id,:aid,'Existing','{}',100,101)"),
                   {"id":project_id,"aid":user_id})
    engine.dispose()
    command.upgrade(config(), "head")
    engine = create_engine(url)
    try:
        with engine.connect() as db:
            row = db.execute(text("SELECT email,email_verified_at FROM accounts "
                                  "WHERE id=:id"), {"id":user_id}).one()
            assert row.email == "legacy@example.test"
            assert row.email_verified_at is None
            assert db.execute(text("SELECT topic FROM stored_projects WHERE id=:id"),
                              {"id":project_id}).scalar_one() == "Existing"
    finally:
        engine.dispose()
