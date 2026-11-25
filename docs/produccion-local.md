# Producción local — Comida by Peranto

Este equipo es la producción primaria. Railway queda como respaldo frío y no recibe escrituras después del corte.

## Puertos y contenedores

| Servicio | Container | Puerto |
| --- | --- | --- |
| Postgres 18 | `el-irlandes-prod-postgres` | `127.0.0.1:5441` |
| App | `el-irlandes-prod-app` | `127.0.0.1:8788` |
| Desarrollo | `el-irlandes-postgres` | `127.0.0.1:5440` |
| API dev | — | `8787` |
| Vite dev | — | `5173` |

El proyecto de Compose de producción se llama `el-irlandes-prod`, separado del de desarrollo.

## Archivos

- `docker-compose.prod.yml`
- `.env.production` (no versionado, permisos `600`)
- `.env.production.example`
- `scripts/prod-start.sh`
- `scripts/backup-prod.sh`
- `scripts/restore-prod.sh`
- `scripts/verify-prod.sh`
- `scripts/ops-watch-prod.sh`
- `deploy/*.service` y `deploy/*.timer`

## Arranque

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml up -d
```

La app aplica migraciones y luego levanta Hono en `8788`. No ejecuta seed.

## Verificación

```bash
sh scripts/verify-prod.sh
```

Debe mostrar los conteos del dump (8 actores, 48 ventas, 11 mermas, 404 líneas), diferencia de balanza `0` y `/api/ready` en `ok`.

## Respaldos

```bash
sh scripts/backup-prod.sh
```

- Dumps `pg_dump -Fc -Z9` en `/home/usuario/backups/el-irlandes/`.
- Retención local: 7 días.
- Timer de usuario: `el-irlandes-backup.timer`, cada 15 minutos.
- Healthcheck: `el-irlandes-health.timer`, cada minuto.
- Vigilante de turno abierto y backup atrasado: `el-irlandes-ops-watch.timer`, cada 5 minutos.

```bash
systemctl --user list-timers --no-pager | grep el-irlandes
```

**Pendiente:** copiar el dump diario a la USB del homelab y, si se decide, una copia cifrada fuera del equipo. Las credenciales de Telegram/Resend para los avisos se cargan en **Administración → Configuración → Ajustes operativos**: campo de claves cifradas, estado, prueba de aviso y mantenimiento. Los valores de `.env.production` siguen funcionando y tienen prioridad.

**Pey / CoDi:** QR CoDi y links de pago con webhooks, configurables en Administración. Ver `docs/pey.md`. El ingress del túnel incluye `ensayo.example.com` para probar el webhook antes del corte.

**Pendiente de limpieza:** borrar en Cloudflare el CNAME temporal `ensayo.example.com` creado para la prueba externa, después de terminar las pruebas de Pey.

## Restauración

```bash
sh scripts/restore-prod.sh /ruta/al/backup.dump
```

Detiene la app, recrea la base, restaura con `pg_restore` de PostgreSQL 18, aplica migraciones, espera a `/api/ready` y verifica.

## Red y TLS

La app no se expone al WAN. Cloudflare Tunnel termina TLS y apunta a `http://127.0.0.1:8788`.

- Túnel: `el-irlandes-prod` (`<TUNNEL_UUID>`).
- Configuración: `/home/usuario/.cloudflared/el-irlandes-prod.yml`.
- Servicio de usuario: `el-irlandes-tunnel.service`.
- Plantilla: `deploy/cloudflared-config.yml.example`.

```bash
systemctl --user status el-irlandes-tunnel.service --no-pager
cloudflared tunnel info el-irlandes-prod
cloudflared tunnel ingress validate --config /home/usuario/.cloudflared/el-irlandes-prod.yml
```

El cambio de DNS de `comida.peranto.app` al túnel es manual y se hace en la Fase 5. Hasta entonces el dominio sigue en Railway. El procedimiento completo está en `docs/runbook-corte.md`.

`INSTANCE_ID=instancia-local` distingue esta instancia en `/api/health`; sirve para verificar que el DNS ya apunta aquí.

## Corte

```bash
./scripts/cutover.sh --dry-run --full
./scripts/cutover.sh --confirm --dump /ruta/prod-final.dump --railway-stopped
./scripts/cutover.sh --finish
```

- `--dry-run` no cambia nada.
- `--confirm` restaura el dump, deja la app en mantenimiento y muestra el DNS que hay que cambiar a mano.
- `--finish` apaga el mantenimiento solo después de comprobar que el dominio público responde desde esta instancia.
- Un turno abierto no se cierra automáticamente: el preflight lo muestra y exige `--allow-open-shift` para continuar.
- `--skip-dns` permite ensayar la restauración sin tocar DNS; deja la app en mantenimiento.

## Modo contingencia LAN

Si falla Internet o Cloudflare:

- la app sigue en `http://<IP-LAN>:8788`;
- publicar `8788` solo en la subred local con firewall;
- `COOKIE_SECURE=false` solo mientras se use HTTP en LAN;
- al volver el túnel, restaurar `COOKIE_SECURE=true`.

## Notas

- La contraseña de la base de producción local está en `.env.production`.
- Las credenciales de desarrollo son distintas y se fijan con `npm run dev:credentials`.
- No ejecutar seed en producción.
