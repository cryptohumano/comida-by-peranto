#!/bin/sh
set -eu
set -a
. ./.env.production
set +a

DIR="${BACKUP_DIR:-/home/usuario/backups/el-irlandes}"
COMPOSE="docker compose --env-file .env.production -f docker-compose.prod.yml"
mkdir -p "$DIR"

FILE="$DIR/el-irlandes-prod-$(date +%Y%m%d-%H%M).dump"
$COMPOSE exec -T postgres pg_dump -Fc -Z9 -U "$PROD_POSTGRES_USER" -d "$PROD_POSTGRES_DB" > "$FILE"
chmod 600 "$FILE"

# Comprueba que el archivo es un dump válido y no está vacío.
docker run --rm -i -v "$DIR:/backups:ro" postgres:18-alpine \
  pg_restore --list "/backups/$(basename "$FILE")" > /dev/null

# Retención local de 7 días para los dumps automáticos.
find "$DIR" -maxdepth 1 -name 'el-irlandes-prod-*.dump' -mtime +7 -delete

echo "$FILE"
