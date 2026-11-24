#!/bin/sh
set -eu
./node_modules/.bin/prisma db update --yes
./node_modules/.bin/tsx src/scripts/seed.ts
exec ./node_modules/.bin/tsx src/server/index.ts
