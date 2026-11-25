#!/bin/sh
set -eu

# Producción: migraciones y servidor. Nunca ejecuta seed.
# SKIP_MIGRATIONS=1 permite desplegar código sin conexión de migración a la base.
if [ "${SKIP_MIGRATIONS:-}" = "1" ]; then
  echo "SKIP_MIGRATIONS=1: migraciones omitidas"
else
  ./node_modules/.bin/prisma db update --yes
fi
exec ./node_modules/.bin/tsx src/server/index.ts
