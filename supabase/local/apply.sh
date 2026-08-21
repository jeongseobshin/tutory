#!/usr/bin/env bash
# Rebuild a throwaway database from the migrations. Used by `npm run db:test`.
set -euo pipefail
PGHOST=${PGHOST:-/tmp}
PGPORT=${PGPORT:-55432}
PGUSER=${PGUSER:-postgres}
DB=${1:-tutory_test}
export PGHOST PGPORT PGUSER
psql -q -d postgres -c "drop database if exists $DB;" -c "create database $DB;"
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f "$(dirname "$0")/00_shim.sql"
for f in "$(dirname "$0")"/../migrations/*.sql; do
  echo "  applying $(basename "$f")"
  psql -v ON_ERROR_STOP=1 -q -d "$DB" -f "$f"
done
echo "database $DB ready"
