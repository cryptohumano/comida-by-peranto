#!/bin/sh
set -eu
set -a
. ./.env.production
set +a

# El vigilante corre en el host, no dentro de la red de Compose.
export DATABASE_URL="postgresql://$PROD_POSTGRES_USER:$PROD_POSTGRES_PASSWORD@127.0.0.1:5441/$PROD_POSTGRES_DB"
npx tsx src/scripts/ops-watch.ts
