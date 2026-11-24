#!/bin/sh
set -eu

# Producción: migraciones y servidor. Nunca ejecuta seed.
./node_modules/.bin/prisma db update --yes
exec ./node_modules/.bin/tsx src/server/index.ts
