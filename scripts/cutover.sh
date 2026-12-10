#!/usr/bin/env bash
# Corte manual a producción local.
#
#   ./scripts/cutover.sh --dry-run [--full]
#   ./scripts/cutover.sh --confirm --dump /ruta/prod-final.dump --railway-stopped
#   ./scripts/cutover.sh --finish
#
# El DNS NUNCA lo cambia este script. Se cambia a mano en Cloudflare.
# Railway tampoco se detiene desde aquí: el operador lo detiene y lo declara
# con --railway-stopped antes de restaurar el dump final.

set -euo pipefail
cd "$(dirname "$0")/.."

MODE=""
DUMP=""
ALLOW_OPEN_SHIFT=0
ALLOW_NO_NOTICES=0
RAILWAY_STOPPED=0
RUN_FULL=0
ASSUME_YES=0
SKIP_DNS=0

usage() {
  cat <<'EOF'
Uso:
  scripts/cutover.sh --dry-run [--full]
  scripts/cutover.sh --confirm --dump ARCHIVO --railway-stopped [opciones]
  scripts/cutover.sh --finish [--yes]
  scripts/cutover.sh --rollback

Opciones:
  --dump ARCHIVO        Dump final tomado de Railway (formato custom).
  --railway-stopped     Declara que el servicio web de Railway ya está detenido.
  --allow-open-shift    Permite continuar con un turno abierto (se preserva).
  --allow-no-notices    Permite continuar si Telegram/Resend no están completos.
  --skip-dns            Aceptado por compatibilidad; el DNS siempre es manual.
  --full                Corre typecheck, tests y build en el preflight.
  --yes                 No pide escribir CORTE/FIN (solo para automatización).
  --help                Muestra esta ayuda.

Flujo:
  1. Detén web en Railway y toma el dump final.
  2. --confirm restaura el dump, deja la app en mantenimiento y lista el DNS.
  3. Cambia el CNAME de comida.peranto.app al túnel local, a mano.
  4. Verifica https://comida.peranto.app y ejecuta --finish.
  5. --finish apaga el mantenimiento y avisa el resultado.
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) MODE="dry-run" ;;
    --confirm) MODE="confirm" ;;
    --finish) MODE="finish" ;;
    --rollback) MODE="rollback" ;;
    --dump)
      shift
      DUMP="${1:-}"
      ;;
    --railway-stopped) RAILWAY_STOPPED=1 ;;
    --allow-open-shift) ALLOW_OPEN_SHIFT=1 ;;
    --allow-no-notices) ALLOW_NO_NOTICES=1 ;;
    --skip-dns) SKIP_DNS=1 ;;
    --full) RUN_FULL=1 ;;
    --yes) ASSUME_YES=1 ;;
    --help|-h) usage; exit 0 ;;
    *)
      echo "Opción desconocida: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
  shift
done

if [ -z "$MODE" ]; then
  usage >&2
  exit 2
fi

if [ ! -f .env.production ]; then
  echo "Falta .env.production en $(pwd)" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1091
. ./.env.production
set +a

# Las herramientas del host hablan con Postgres por el puerto publicado.
export DATABASE_URL="postgresql://${PROD_POSTGRES_USER}:${PROD_POSTGRES_PASSWORD}@127.0.0.1:5441/${PROD_POSTGRES_DB}"
export APP_ENV="production"
export NODE_ENV="production"

BACKUP_DIR="${BACKUP_DIR:-/home/usuario/backups/el-irlandes}"
TUNNEL_CONFIG="${HOME}/.cloudflared/el-irlandes-prod.yml"
PUBLIC_ORIGIN="${PUBLIC_ORIGIN:-https://comida.peranto.app}"
LOCAL_BASE="http://127.0.0.1:8788"

if [ -t 1 ]; then
  C_OK=$'\033[32m'; C_WARN=$'\033[33m'; C_FAIL=$'\033[31m'; C_DIM=$'\033[2m'; C_OFF=$'\033[0m'
else
  C_OK=""; C_WARN=""; C_FAIL=""; C_DIM=""; C_OFF=""
fi

FAILS=0
WARNS=0
BLOCKS=0
NOTICES_READY=0
MAINTENANCE_ON=0
SAFETY_BACKUP=""

ok() { printf '  %sok%s      %s\n' "$C_OK" "$C_OFF" "$*"; }
warn() { WARNS=$((WARNS + 1)); printf '  %saviso%s   %s\n' "$C_WARN" "$C_OFF" "$*"; }
fail() { FAILS=$((FAILS + 1)); printf '  %sFALLA%s    %s\n' "$C_FAIL" "$C_OFF" "$*"; }
block() { BLOCKS=$((BLOCKS + 1)); printf '  %sbloqueo%s  %s\n' "$C_FAIL" "$C_OFF" "$*"; }
info() { printf '  %s%s%s\n' "$C_DIM" "$*" "$C_OFF"; }

json_flag() { printf '%s' "$1" | grep -Fq "\"$2\":$3"; }
json_text() { printf '%s' "$1" | grep -Fq "\"$2\":\"$3\""; }

psql_q() {
  PGPASSWORD="$PROD_POSTGRES_PASSWORD" psql \
    -h 127.0.0.1 -p 5441 -U "$PROD_POSTGRES_USER" -d "$PROD_POSTGRES_DB" \
    -tA -v ON_ERROR_STOP=1 -c "$1"
}

compose() {
  docker compose --env-file .env.production -f docker-compose.prod.yml "$@"
}

local_health() { curl -fsS --max-time 5 "$LOCAL_BASE/api/health" 2>/dev/null || true; }
local_ready() { curl -fsS --max-time 5 "$LOCAL_BASE/api/ready" 2>/dev/null || true; }
public_health() { curl -fsS --max-time 8 "$PUBLIC_ORIGIN/api/health" 2>/dev/null || true; }
public_ready() { curl -fsS --max-time 8 "$PUBLIC_ORIGIN/api/ready" 2>/dev/null || true; }

validate_dump() {
  local file="$1"
  [ -s "$file" ] || return 1
  docker run --rm -v "$(dirname "$file"):/backups:ro" postgres:18-alpine \
    pg_restore --list "/backups/$(basename "$file")" >/dev/null 2>&1
}

send_notice() {
  local stage="$1"
  local detail="$2"
  if [ "$NOTICES_READY" != "1" ]; then
    info "aviso '$stage' omitido: canal o credenciales incompletos"
    return 0
  fi
  if ! sh scripts/notify-prod.sh "$stage" "$detail"; then
    warn "No se pudo enviar el aviso '$stage'"
  fi
}

wait_ready() {
  local expected="$1"
  local body=""
  local i=0
  while [ "$i" -lt 60 ]; do
    body="$(local_ready)"
    if [ -n "$body" ] && json_flag "$body" maintenance "$expected"; then
      return 0
    fi
    i=$((i + 1))
    sleep 1
  done
  return 1
}

set_maintenance() {
  local value="$1"
  psql_q "UPDATE \"ShopSettings\" SET \"maintenanceMode\" = $value WHERE id = 'shop';" >/dev/null
}

latest_backup() {
  find "$BACKUP_DIR" -maxdepth 1 -name 'el-irlandes-prod-*.dump' -printf '%T@|%p\n' 2>/dev/null \
    | sort -n | tail -1
}

open_shift_details() {
  psql_q "SELECT s.id, a.\"displayName\",
                 to_char(s.\"openedAt\" AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD HH24:MI'),
                 (SELECT count(*) FROM \"Sale\" WHERE \"shiftId\" = s.id AND status = 'PAID'),
                 (SELECT COALESCE(SUM(\"totalCents\"), 0) FROM \"Sale\" WHERE \"shiftId\" = s.id AND status = 'PAID')
            FROM \"CashShift\" s
            JOIN \"Actor\" a ON a.id = s.\"cashierId\"
           WHERE s.status = 'OPEN'
           ORDER BY s.\"openedAt\";" 2>/dev/null \
    | while IFS='|' read -r id cashier opened sales total; do
        [ -n "$id" ] || continue
        printf '          turno %s · %s · abierto %s · %s ventas · $%s\n' \
          "${id:0:8}" "$cashier" "$opened" "$sales" "$(awk -v c="$total" 'BEGIN { printf "%.2f", c / 100 }')"
      done
}

run_check() {
  local label="$1"
  shift
  local log="/tmp/opencode/cutover-${label}.log"
  mkdir -p /tmp/opencode
  if "$@" >"$log" 2>&1; then
    ok "$label"
  else
    fail "$label (ver $log)"
  fi
}

preflight() {
  local now epoch
  now="$(date '+%Y-%m-%d %H:%M:%S %Z')"
  epoch="$(date +%s)"
  echo
  echo "== Preflight del corte — $now =="

  echo "-- Variables y contenedores"
  if [ "${PUBLIC_ORIGIN:-}" = "https://comida.peranto.app" ]; then
    ok "PUBLIC_ORIGIN=$PUBLIC_ORIGIN"
  else
    fail "PUBLIC_ORIGIN inesperado: ${PUBLIC_ORIGIN:-vacío}"
  fi
  if [ "${TRUST_PROXY:-}" = "cloudflare" ]; then ok "TRUST_PROXY=cloudflare"; else fail "TRUST_PROXY debe ser cloudflare"; fi
  case "${COOKIE_SECURE:-}" in
    true|1|yes) ok "COOKIE_SECURE activo" ;;
    *)
      if { [ "$MODE" = "confirm" ] && [ "$SKIP_DNS" != "1" ]; } || [ "$MODE" = "finish" ]; then
        block "COOKIE_SECURE debe ser true para el dominio HTTPS"
      else
        warn "COOKIE_SECURE=false (debe pasar a true antes del corte real)"
      fi
      ;;
  esac
  if [ "${INSTANCE_ID:-}" = "instancia-local" ]; then ok "INSTANCE_ID=instancia-local"; else block "INSTANCE_ID debe ser instancia-local"; fi
  case "${MAINTENANCE_MODE:-0}" in
    0|false|"") ok "MAINTENANCE_MODE=0 en el entorno" ;;
    *) block "MAINTENANCE_MODE está activo en .env.production" ;;
  esac
  for name in PROD_POSTGRES_USER PROD_POSTGRES_PASSWORD PROD_POSTGRES_DB BACKUP_DIR; do
    if [ -n "${!name:-}" ]; then ok "$name presente"; else fail "$name vacío"; fi
  done

  for container in el-irlandes-prod-postgres el-irlandes-prod-app; do
    local status
    status="$(docker inspect -f '{{.State.Health.Status}}' "$container" 2>/dev/null || true)"
    if [ "$status" = "healthy" ]; then ok "$container healthy"; else fail "$container no está healthy (${status:-no encontrado})"; fi
  done

  echo "-- API local"
  local body
  body="$(local_ready)"
  if [ -z "$body" ]; then
    fail "La API local no responde en $LOCAL_BASE"
  else
    json_flag "$body" ok true && json_flag "$body" db true && ok "API local y base listas" || fail "API local no reporta ok/db"
    if json_text "$body" instance "instancia-local"; then ok "La API local se identifica como instancia-local"; else fail "Falta INSTANCE_ID local (¿app sin reconstruir?)"; fi
    local maintenance
    maintenance="$(printf '%s' "$body" | sed -n 's/.*"maintenance":\(true\|false\).*/\1/p')"
    if [ "$MODE" = "finish" ]; then
      [ "$maintenance" = "true" ] && ok "Mantenimiento activo (esperado para --finish)" || fail "Mantenimiento debería estar activo"
    else
      [ "$maintenance" = "false" ] && ok "Mantenimiento apagado" || block "Mantenimiento ya activo; usa --finish o apágalo antes"
    fi
  fi

  echo "-- Datos"
  local row
  if row="$(psql_q "SELECT (SELECT count(*) FROM \"Actor\"),
                            (SELECT count(*) FROM \"Sale\"),
                            (SELECT count(*) FROM \"WasteRecord\"),
                            (SELECT count(*) FROM \"JournalLine\"),
                            (SELECT COALESCE(SUM(debit) - SUM(credit), 0) FROM \"JournalLine\"),
                            (SELECT count(*) FROM \"CashShift\" WHERE status = 'OPEN');" 2>/tmp/opencode/cutover-psql.log)"; then
    local actors sales wastes lines balance open_count
    IFS='|' read -r actors sales wastes lines balance open_count <<< "$row"
    if [ "${actors:-0}" -gt 0 ] && [ "${lines:-0}" -gt 0 ]; then
      ok "Datos: $actors actores, $sales ventas, $wastes mermas, $lines líneas"
    else
      fail "La base local está vacía o incompleta"
    fi
    if [ "${balance:-1}" = "0" ]; then ok "Balanza cuadrada"; else fail "Balanza descuadrada: $balance"; fi
    if [ "${open_count:-0}" -gt 0 ]; then
      warn "Hay $open_count turno(s) abierto(s); no se cierran automáticamente"
      open_shift_details
      if [ "$MODE" = "confirm" ] && [ "$ALLOW_OPEN_SHIFT" != "1" ]; then
        block "Repite con --allow-open-shift para preservarlo en el corte"
      fi
    else
      ok "Sin turnos abiertos"
    fi
  else
    fail "No se pudo consultar Postgres (ver /tmp/opencode/cutover-psql.log)"
  fi

  local settings_channel settings_maint
  settings_channel="$(psql_q "SELECT \"notifyChannel\" FROM \"ShopSettings\" WHERE id = 'shop';" 2>/dev/null || echo "")"
  settings_maint="$(psql_q "SELECT \"maintenanceMode\" FROM \"ShopSettings\" WHERE id = 'shop';" 2>/dev/null || echo "")"
  if [ "$MODE" != "finish" ] && [ "$settings_maint" = "t" ]; then
    block "ShopSettings ya tiene mantenimiento activo"
  fi

  echo "-- Respaldos"
  if [ ! -d "$BACKUP_DIR" ]; then
    fail "No existe $BACKUP_DIR"
  else
    local latest latest_path age use
    latest="$(latest_backup)"
    if [ -z "$latest" ]; then
      fail "No hay dumps en $BACKUP_DIR"
    else
      latest_path="${latest#*|}"
      local mtime="${latest%%|*}"
      age=$(( (epoch - ${mtime%.*}) / 60 ))
      if [ "$age" -le 30 ]; then
        ok "Último respaldo hace ${age} min ($(basename "$latest_path"))"
      elif [ "$age" -le 60 ]; then
        warn "Último respaldo hace ${age} min"
      else
        fail "Último respaldo hace ${age} min"
      fi
      if validate_dump "$latest_path"; then ok "El último dump se puede leer"; else fail "El último dump no es válido"; fi
    fi
    use="$(df -P "$BACKUP_DIR" | awk 'NR==2 { gsub("%", "", $5); print $5 }')"
    if [ -n "$use" ] && [ "$use" -ge 90 ]; then
      fail "Disco al ${use}%"
    elif [ -n "$use" ] && [ "$use" -ge 80 ]; then
      warn "Disco al ${use}%"
    else
      ok "Disco al ${use:-?}%"
    fi
  fi

  echo "-- Túnel Cloudflare"
  local uuid connections
  if [ ! -f "$TUNNEL_CONFIG" ]; then
    fail "Falta $TUNNEL_CONFIG"
  else
    uuid="$(awk '/^tunnel:/{print $2; exit}' "$TUNNEL_CONFIG")"
    if systemctl --user is-active --quiet el-irlandes-tunnel.service; then
      ok "el-irlandes-tunnel.service activo"
    else
      fail "el-irlandes-tunnel.service no está activo"
    fi
    connections="$(cloudflared tunnel list 2>/dev/null | awk -v id="$uuid" '$1 == id { print $5; exit }')"
    if [ -n "$connections" ]; then ok "Túnel $uuid con conexiones ($connections)"; else fail "Túnel sin conexiones"; fi
  fi

  echo "-- Avisos"
  case "$settings_channel" in
    telegram)
      if [ -n "${TELEGRAM_BOT_TOKEN:-}" ] && [ -n "${TELEGRAM_CHAT_ID:-}" ]; then
        NOTICES_READY=1; ok "Telegram configurado"
      else
        warn "Canal Telegram sin credenciales completas"
      fi
      ;;
    resend)
      if [ -n "${RESEND_API_KEY:-}" ] && [ -n "${RESEND_FROM:-}" ] && [ -n "${RESEND_TO:-}" ]; then
        NOTICES_READY=1; ok "Resend configurado"
      else
        warn "Canal Resend sin credenciales completas"
      fi
      ;;
    both)
      if [ -n "${TELEGRAM_BOT_TOKEN:-}" ] && [ -n "${TELEGRAM_CHAT_ID:-}" ] && \
         [ -n "${RESEND_API_KEY:-}" ] && [ -n "${RESEND_FROM:-}" ] && [ -n "${RESEND_TO:-}" ]; then
        NOTICES_READY=1; ok "Telegram y Resend configurados"
      else
        warn "Canal 'both' con credenciales incompletas"
      fi
      ;;
    none|"")
      warn "Canal de avisos en 'none'"
      ;;
    *)
      warn "Canal de avisos desconocido: $settings_channel"
      ;;
  esac
  if [ "$NOTICES_READY" != "1" ] && [ "$MODE" = "confirm" ] && [ "$SKIP_DNS" != "1" ] && [ "$ALLOW_NO_NOTICES" != "1" ]; then
    block "Completa Telegram/Resend o repite con --allow-no-notices"
  fi

  echo "-- Origen público"
  local pub
  pub="$(public_health)"
  if [ -z "$pub" ]; then
    ok "El dominio público no responde (compatible con Railway detenido)"
  elif json_text "$pub" instance "instancia-local"; then
    if [ "$MODE" = "confirm" ]; then
      block "El DNS ya apunta a esta instancia local; no es un corte nuevo"
    else
      warn "El DNS ya apunta a la instancia local"
    fi
  elif json_flag "$pub" ok true; then
    if [ "$MODE" = "confirm" ] && [ "$SKIP_DNS" != "1" ]; then
      block "Railway sigue respondiendo en $PUBLIC_ORIGIN; detenlo antes del corte"
    elif [ "$MODE" = "confirm" ]; then
      warn "Railway sigue respondiendo; es un ensayo y el DNS no se toca"
    else
      ok "El dominio público sigue en el origen anterior (Railway)"
    fi
  else
    warn "Respuesta inesperada del dominio público"
  fi
  if [ "$MODE" = "confirm" ] && [ "$RAILWAY_STOPPED" != "1" ] && [ "$SKIP_DNS" != "1" ]; then
    block "Falta --railway-stopped para declarar Railway detenido"
  fi

  echo "-- Repositorio y pruebas"
  local commit
  commit="$(git rev-parse --short HEAD 2>/dev/null || echo "sin git")"
  if [ -n "$(git status --porcelain 2>/dev/null || true)" ]; then
    if [ "$MODE" = "confirm" ]; then
      block "Hay cambios sin commitear (HEAD $commit)"
    else
      warn "Hay cambios sin commitear (HEAD $commit)"
    fi
  else
    ok "Repositorio limpio en $commit"
  fi
  if [ "$RUN_FULL" = "1" ] || [ "$MODE" = "confirm" ]; then
    run_check "typecheck" npm run typecheck
    run_check "tests" npm test
    run_check "build:web" npm run build:web
  else
    info "typecheck/tests/build no se ejecutan sin --full"
  fi

  echo
  echo "Resumen: $FAILS fallas, $BLOCKS bloqueos, $WARNS avisos."
  if [ "$FAILS" -gt 0 ]; then
    return 1
  fi
  if [ "$MODE" = "confirm" ] && [ "$BLOCKS" -gt 0 ]; then
    return 1
  fi
  if [ "$MODE" = "finish" ] && [ "$FAILS" -gt 0 ]; then
    return 1
  fi
  return 0
}

finish_checks() {
  echo
  echo "== Verificación de cierre =="
  local pub pub_ready use
  case "${COOKIE_SECURE:-}" in
    true|1|yes) ok "COOKIE_SECURE activo" ;;
    *) fail "COOKIE_SECURE debe ser true antes de --finish" ;;
  esac
  if [ "${INSTANCE_ID:-}" = "instancia-local" ]; then
    ok "INSTANCE_ID=instancia-local"
  else
    fail "INSTANCE_ID no identifica a la instancia local"
  fi
  pub="$(public_health)"
  if [ -z "$pub" ]; then
    fail "El dominio público no responde"
  else
    if json_text "$pub" instance "instancia-local"; then
      ok "$PUBLIC_ORIGIN responde desde la instancia local"
    else
      fail "$PUBLIC_ORIGIN no responde desde la instancia local (¿DNS sin cambiar?)"
    fi
    if json_flag "$pub" maintenance true; then
      ok "La instancia pública está en mantenimiento"
    else
      warn "La instancia pública no reporta mantenimiento"
    fi
  fi
  pub_ready="$(public_ready)"
  if [ -n "$pub_ready" ] && json_flag "$pub_ready" maintenance true; then
    ok "El mantenimiento también se ve en /api/ready"
  fi
  local page_code
  page_code="$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "$PUBLIC_ORIGIN/" 2>/dev/null || true)"
  if [ "$page_code" = "200" ]; then
    ok "La portada pública responde 200"
  else
    fail "La portada pública no responde 200 (${page_code:-sin respuesta})"
  fi
  local body
  body="$(local_ready)"
  if [ -n "$body" ] && json_flag "$body" maintenance true && json_text "$body" instance "instancia-local"; then
    ok "La API local sigue en mantenimiento"
  else
    fail "La API local no está en mantenimiento o no es la instancia local"
  fi
  local balance
  balance="$(psql_q "SELECT COALESCE(SUM(debit) - SUM(credit), 0) FROM \"JournalLine\";" 2>/dev/null || echo "error")"
  if [ "$balance" = "0" ]; then ok "Balanza cuadrada"; else fail "Balanza descuadrada: $balance"; fi
  if systemctl --user is-active --quiet el-irlandes-tunnel.service; then ok "Túnel activo"; else fail "Túnel inactivo"; fi
  echo
  echo "Resumen: $FAILS fallas, $WARNS avisos."
  [ "$FAILS" -eq 0 ]
}

cutover_failed() {
  local reason="$1"
  echo
  echo "${C_FAIL}Corte detenido:${C_OFF} $reason" >&2
  if [ "$MAINTENANCE_ON" = "1" ]; then
    echo "El mantenimiento sigue activo y la app local no debe recibir ventas." >&2
  fi
  if [ -n "$SAFETY_BACKUP" ]; then
    echo "Respaldo de seguridad previo: $SAFETY_BACKUP" >&2
  fi
  send_notice "fail" "Corte detenido: $reason. Instancia local en mantenimiento; DNS sin cambiar."
  echo "Revisa docs/runbook-corte.md (sección Rollback)." >&2
  exit 1
}

confirm_cutover() {
  if [ -z "$DUMP" ]; then
    echo "Falta --dump con el dump final de Railway." >&2
    exit 2
  fi
  if [ ! -f "$DUMP" ]; then
    echo "No existe el dump: $DUMP" >&2
    exit 2
  fi
  if ! validate_dump "$DUMP"; then
    echo "El archivo no es un dump válido o está vacío: $DUMP" >&2
    exit 2
  fi
  local dump_age dump_mtime
  dump_mtime="$(stat -c %Y "$DUMP")"
  dump_age=$(( ($(date +%s) - dump_mtime) / 60 ))
  if [ "$dump_age" -gt 120 ]; then
    echo "El dump final tiene ${dump_age} min; confirma que sea el definitivo." >&2
  fi

  preflight || cutover_failed "El preflight no pasó"

  if [ "$ASSUME_YES" != "1" ]; then
    echo
    echo "Esto restaurará $DUMP sobre la base local y dejará la app en mantenimiento."
    echo "El DNS todavía NO se cambia."
    printf 'Escribe CORTE para continuar: '
    read -r answer
    if [ "$answer" != "CORTE" ]; then
      echo "Cancelado."
      exit 1
    fi
  fi

  local notice_prefix=""
  if [ "$SKIP_DNS" = "1" ]; then notice_prefix="ENSAYO (DNS sin cambiar). "; fi
  send_notice "start" "${notice_prefix}Restaurando el dump. La app local quedará en mantenimiento."
  echo
  echo "== 1/6 Respaldo de seguridad local =="
  if ! SAFETY_BACKUP="$(sh scripts/backup-prod.sh)"; then
    cutover_failed "No se pudo crear el respaldo de seguridad local"
  fi
  echo "$SAFETY_BACKUP"

  # Las claves de avisos guardadas en Administración viven en ShopSettings.notifyTarget.
  # El dump de Railway puede traer ese campo vacío; conservamos las locales si es así.
  NOTIFY_TARGET_LOCAL="$(psql_q "SELECT \"notifyTarget\" FROM \"ShopSettings\" WHERE id = 'shop';" 2>/dev/null || echo "")"

  echo "== 2/6 Activar mantenimiento =="
  if ! set_maintenance true; then
    cutover_failed "No se pudo activar el mantenimiento en la base"
  fi
  MAINTENANCE_ON=1
  compose restart app >/dev/null
  if ! wait_ready true; then
    cutover_failed "La API no confirmó el modo mantenimiento"
  fi
  ok "Mantenimiento activo"

  echo "== 3/6 Restaurar dump final =="
  if ! sh scripts/restore-prod.sh "$DUMP" --no-start; then
    cutover_failed "Falló la restauración del dump final"
  fi

  echo "== 4/6 Reactivar mantenimiento en la base restaurada =="
  # Tras migrar desde un dump antiguo la tabla puede existir sin fila 'shop'.
  if ! psql_q "INSERT INTO \"ShopSettings\" (id) VALUES ('shop') ON CONFLICT (id) DO NOTHING;" >/dev/null; then
    cutover_failed "No se pudo crear la fila de ShopSettings"
  fi
  if ! set_maintenance true; then
    cutover_failed "No se pudo activar el mantenimiento después de restaurar"
  fi
  if [ -n "$NOTIFY_TARGET_LOCAL" ]; then
    local notify_target_restored
    notify_target_restored="$(psql_q "SELECT \"notifyTarget\" FROM \"ShopSettings\" WHERE id = 'shop';" 2>/dev/null || echo "")"
    if [ -z "$notify_target_restored" ]; then
      if psql_q "UPDATE \"ShopSettings\" SET \"notifyTarget\" = '$NOTIFY_TARGET_LOCAL' WHERE id = 'shop';" >/dev/null; then
        ok "Credenciales de avisos preservadas del respaldo local"
      else
        warn "No se pudieron preservar las credenciales de avisos; vuelve a escribirlas en Administración"
      fi
    else
      warn "El dump trae credenciales de avisos; se conservan las del dump"
    fi
  fi
  if ! compose up -d app >/dev/null; then
    cutover_failed "No se pudo arrancar la app local"
  fi
  if ! wait_ready true; then
    cutover_failed "La app no arrancó en mantenimiento después de restaurar"
  fi
  ok "App local en mantenimiento con los datos del dump final"

  echo "== 5/6 Verificar datos =="
  if ! sh scripts/verify-prod.sh; then
    cutover_failed "La verificación de datos falló"
  fi
  echo "Turnos abiertos preservados (si hay):"
  open_shift_details

  echo "== 6/6 Listo =="
  echo
  echo "La instancia local ya tiene los datos del dump y está en mantenimiento."
  echo "Respaldo de seguridad previo: $SAFETY_BACKUP"
  if [ "$SKIP_DNS" = "1" ]; then
    echo
    echo "Ensayo terminado con --skip-dns: el DNS sigue sin cambiar y Railway puede seguir activo."
    echo "Para volver al estado anterior:"
    echo "  sh scripts/restore-prod.sh $SAFETY_BACKUP"
    echo "El mantenimiento seguirá activo hasta que restaures ese respaldo."
  else
    echo
    echo "Cambia a mano el CNAME de comida.peranto.app en Cloudflare al túnel local:"
    echo "  destino: $(awk '/^tunnel:/{print $2; exit}' "$TUNNEL_CONFIG").cfargotunnel.com"
    echo "  proxy: activado · TTL: automático/60 s"
    echo "Después verifica https://comida.peranto.app/api/health y ejecuta:"
    echo "  ./scripts/cutover.sh --finish"
  fi
  send_notice "ready" "${notice_prefix}Datos restaurados y app local en mantenimiento. Falta cambiar el DNS y ejecutar --finish."
}

finish_cutover() {
  finish_checks || cutover_failed "La verificación de cierre no pasó"
  if [ "$ASSUME_YES" != "1" ]; then
    echo
    printf 'Escribe FIN para apagar el mantenimiento: '
    read -r answer
    if [ "$answer" != "FIN" ]; then
      echo "Cancelado. El mantenimiento sigue activo."
      exit 1
    fi
  fi

  echo "== Apagar mantenimiento =="
  if ! set_maintenance false; then
    cutover_failed "No se pudo apagar el mantenimiento"
  fi
  compose restart app >/dev/null
  if ! wait_ready false; then
    cutover_failed "La API no confirmó el fin del mantenimiento"
  fi
  ok "Mantenimiento apagado"

  local pub
  pub="$(public_ready)"
  if [ -z "$pub" ] || ! json_flag "$pub" maintenance false; then
    cutover_failed "El dominio público no confirma el fin del mantenimiento"
  fi
  if ! json_text "$pub" instance "instancia-local"; then
    cutover_failed "El dominio público dejó de apuntar a la instancia local"
  fi
  ok "Producción local atendiendo en $PUBLIC_ORIGIN"
  send_notice "success" "Corte completado. La producción local atiende $PUBLIC_ORIGIN y el mantenimiento quedó apagado."
  echo
  echo "Corte completado. Revisa caja, ventas y ganancias durante los próximos 30–60 minutos."
}

rollback_help() {
  cat <<'EOF'
Rollback — no lo ejecuta este script.

Antes de escribir datos nuevos en local:
  1. Cambia el CNAME de comida.peranto.app de vuelta a Railway en Cloudflare.
  2. Arranca/despliega web en Railway.
  3. Verifica login, ventas y /api/ready.
  4. Deja la app local en mantenimiento.

Después de escribir datos nuevos en local:
  1. Toma un dump local: sh scripts/backup-prod.sh
  2. Restaura ese dump en Railway.
  3. Despliega la misma versión en Railway.
  4. Cambia el DNS a Railway y verifica.

Si falla Cloudflare: usa la LAN en http://<IP-LAN>:8788 con COOKIE_SECURE=false.
Detalle completo: docs/runbook-corte.md
EOF
}

case "$MODE" in
  dry-run)
    preflight || exit 1
    echo
    echo "Dry-run terminado. No se cambió nada."
    echo "Para el corte real: detén Railway, toma el dump final y usa --confirm --dump ARCHIVO --railway-stopped."
    ;;
  confirm)
    confirm_cutover
    ;;
  finish)
    finish_cutover
    ;;
  rollback)
    rollback_help
    ;;
esac
