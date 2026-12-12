#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
set -a
. ./.env.production
set +a

# Corre en el host; la base de producción está expuesta en 5441.
export DATABASE_URL="postgresql://$PROD_POSTGRES_USER:$PROD_POSTGRES_PASSWORD@127.0.0.1:5441/$PROD_POSTGRES_DB"
exec npx tsx src/scripts/health-watch.ts
