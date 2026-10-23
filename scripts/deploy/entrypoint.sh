#!/bin/sh
set -eu

# Never silently migrate an unknown live database. Only a deliberately enabled
# STAGING migration flag runs Alembic before the web service becomes public.
if [ "${CARUSEL_MIGRATE_ON_START:-0}" = "1" ]; then
  if [ "${CARUSEL_DEPLOYMENT_STAGE:-}" != "staging" ]; then
    echo "Refusing automatic migrations outside explicit staging mode" >&2
    exit 1
  fi
  if [ -z "${CARUSEL_DATABASE_URL:-}" ]; then
    echo "CARUSEL_DATABASE_URL is required for staging migrations" >&2
    exit 1
  fi
  echo "Running explicit staging Alembic upgrade..."
  cd /app/backend
  python -m app.db_setup
  cd /app
fi

case "${PORT:-8000}" in
  *[!0-9]*|"") echo "Invalid PORT" >&2; exit 1 ;;
esac

exec uvicorn app.main:app --app-dir /app/backend --host 0.0.0.0 \
  --port "${PORT:-8000}" --workers 1
