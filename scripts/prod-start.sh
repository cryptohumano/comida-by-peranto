#!/bin/sh
set -eu

# Producción local: aplica migraciones desde el historial y arranca el servidor.
# Nunca ejecuta seed.
npx prisma db migrate --db "$DATABASE_URL"

if [ "${1:-}" = "--migrate-only" ]; then
  exit 0
fi

exec npx tsx src/server/index.ts
