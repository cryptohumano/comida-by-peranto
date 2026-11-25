# Runbook — corte manual a producción local

El corte **no se programa**. Se ejecuta a mano con confirmación. La fecha se acuerda (propuesta: 22:00–23:00) y se puede mover sin cambiar código.

## Reglas

- Un solo escritor: mientras la local esté activa, Railway no escribe.
- El turno abierto **no se cierra automáticamente**. Se avisa y se preserva en el respaldo.
- El DNS se cambia manualmente en Cloudflare.
- Railway se detiene solo después de congelar escrituras.

## Antes del corte

```bash
sh scripts/verify-prod.sh
sh scripts/backup-prod.sh
```

- Congelar cambios de código.
- Pasar `npm run typecheck`, `npm test`, `npm run build:web`.
- Ensayar el corte con DNS sin cambiar.
- Confirmar accesos a Cloudflare, Railway, túnel y canal de avisos.
- Avisar al personal.
- Si hay turno abierto, decidir manualmente: cerrarlo o continuar.
- Activar modo mantenimiento:

```bash
# En .env.production
MAINTENANCE_MODE=1
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --force-recreate app
```

## Corte

1. Enviar aviso de inicio.
2. Verificar turnos abiertos y decidir.
3. Detener `web` en Railway:

```bash
railway service restart web   # o detener desde el panel
```

4. Tomar el dump final de Railway:

```bash
railway ssh --service Postgres --environment production -- \
  "pg_dump -Fc -Z9 --no-owner --no-privileges -U postgres -d railway" \
  > /home/usuario/backups/el-irlandes/prod-final.dump
```

5. Restaurar en local:

```bash
sh scripts/restore-prod.sh /home/usuario/backups/el-irlandes/prod-final.dump
```

6. Verificar:

```bash
sh scripts/verify-prod.sh
curl -fsS http://127.0.0.1:8788/api/reports/profit?from=2026-11-01&to=2026-11-25
```

7. Cambiar el CNAME de `comida` en Cloudflare al túnel local. Confirmar manualmente.
8. Verificar el dominio:

```bash
curl -sS -I https://comida.peranto.app
curl -fsS https://comida.peranto.app/api/ready
```

9. Monitorear 30–60 minutos.
10. Desactivar modo mantenimiento, avisar éxito/fallo y recordar cerrar turnos abiertos.

## Rollback

**Antes de escribir datos nuevos en local**

1. Cambiar DNS a Railway.
2. Arrancar `web` en Railway.
3. Verificar login y ventas.

**Después de escribir datos nuevos en local**

1. Tomar dump local:

```bash
sh scripts/backup-prod.sh
```

2. Restaurar ese dump en Railway.
3. Desplegar la misma versión en Railway.
4. Cambiar DNS a Railway.
5. Verificar.

**Si falla el equipo local**

- Restaurar el último backup en Railway o en otro equipo y cambiar DNS.

**Si falla Cloudflare**

- Usar la LAN: `http://<IP-LAN>:8788`.

## Avisos

Los avisos de inicio, resultado y turno abierto se envían por Telegram y Resend; requieren las credenciales en `.env.production`.
