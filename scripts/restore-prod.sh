#!/bin/sh
set -eu
set -a
. ./.env.production
set +a

DUMP="${1:?Uso: scripts/restore-prod.sh archivo.dump [--no-start]}"
NO_START="${2:-}"
COMPOSE="docker compose --env-file .env.production -f docker-compose.prod.yml"

$COMPOSE stop app

$COMPOSE exec -T postgres psql -U "$PROD_POSTGRES_USER" -d postgres -c \
  "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$PROD_POSTGRES_DB' AND pid <> pg_backend_pid();" > /dev/null
$COMPOSE exec -T postgres dropdb -U "$PROD_POSTGRES_USER" --if-exists "$PROD_POSTGRES_DB"
$COMPOSE exec -T postgres createdb -U "$PROD_POSTGRES_USER" -O "$PROD_POSTGRES_USER" "$PROD_POSTGRES_DB"

docker run --rm -i --network host postgres:18-alpine \
  pg_restore --no-owner --no-privileges \
  -d "postgresql://$PROD_POSTGRES_USER:$PROD_POSTGRES_PASSWORD@127.0.0.1:5441/$PROD_POSTGRES_DB" < "$DUMP"

$COMPOSE run --rm app ./scripts/prod-start.sh --migrate-only

if [ "$NO_START" = "--no-start" ]; then
  echo "Base restaurada y migrada. La app queda detenida (--no-start)."
  exit 0
fi

$COMPOSE up -d app

echo "Esperando a que la API responda…"
i=0
while [ "$i" -lt 40 ]; do
  if curl -fsS http://127.0.0.1:8788/api/ready > /dev/null 2>&1; then
    break
  fi
  i=$((i + 1))
  sleep 1
done

sh ./scripts/verify-prod.sh
