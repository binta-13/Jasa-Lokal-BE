#!/bin/sh
set -eu

: "${POSTGRES_USER:?POSTGRES_USER is required}"
: "${POSTGRES_ADMIN_PASSWORD:?POSTGRES_ADMIN_PASSWORD is required}"

psql_admin() {
  PGPASSWORD="$POSTGRES_ADMIN_PASSWORD" psql \
    -h postgres \
    -U "$POSTGRES_USER" \
    -d postgres \
    -v ON_ERROR_STOP=1 \
    "$@"
}

ensure_role() {
  role="$1"
  password="$2"

  if [ -z "$password" ]; then
    echo "Missing password for role $role" >&2
    exit 1
  fi

  if [ "$(psql_admin -t -A -c "SELECT 1 FROM pg_roles WHERE rolname = '$role'")" = "1" ]; then
    psql_admin -v role="$role" -v password="$password" <<'SQL'
ALTER ROLE :"role" WITH LOGIN PASSWORD :'password';
SQL
  else
    psql_admin -v role="$role" -v password="$password" <<'SQL'
CREATE ROLE :"role" LOGIN PASSWORD :'password';
SQL
  fi
}

ensure_database() {
  database="$1"
  owner="$2"

  if [ "$(psql_admin -t -A -c "SELECT 1 FROM pg_database WHERE datname = '$database'")" != "1" ]; then
    psql_admin -v database="$database" -v owner="$owner" <<'SQL'
CREATE DATABASE :"database" OWNER :"owner";
SQL
  fi

  psql_admin -v database="$database" -v owner="$owner" <<'SQL'
REVOKE ALL ON DATABASE :"database" FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE :"database" TO :"owner";
SQL
}

for entry in \
  "jasakita_auth:${AUTH_DB_PASSWORD:-}" \
  "jasakita_provider:${PROVIDER_DB_PASSWORD:-}" \
  "jasakita_catalog:${CATALOG_DB_PASSWORD:-}" \
  "jasakita_order:${ORDER_DB_PASSWORD:-}" \
  "jasakita_payment:${PAYMENT_DB_PASSWORD:-}" \
  "jasakita_search:${SEARCH_DB_PASSWORD:-}" \
  "jasakita_notification:${NOTIFICATION_DB_PASSWORD:-}" \
  "jasakita_review:${REVIEW_DB_PASSWORD:-}"
do
  role="${entry%%:*}"
  password="${entry#*:}"
  ensure_role "$role" "$password"
  ensure_database "$role" "$role"
done

echo "Database roles and databases are ready"
