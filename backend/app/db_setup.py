"""Initialize the version-one schema explicitly, not during web app startup.

Usage (local only):
  CARUSEL_ACCOUNTS_ENABLED=1 CARUSEL_DATABASE_URL=sqlite:///./swipelab.db python -m app.db_setup

For production use a privately accessible PostgreSQL database and manage
future schema alterations with migrations, not repeated create_all().
"""
from .database import Base, configured_engine

def main() -> None:
    engine = configured_engine()
    Base.metadata.create_all(engine)
    print("SwipeLab accounts schema initialized.")

if __name__ == "__main__":
    main()
