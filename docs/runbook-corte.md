# Runbook — corte manual a producción local

El corte **no se programa**. Se ejecuta a mano con confirmación. La fecha se acuerda (propuesta: 22:00–23:00) y se puede mover sin cambiar código.

## Estado previo

- Producción local: `el-irlandes-prod-app` en `127.0.0.1:8788`, `el-irlandes-prod-postgres` en `127.0.0.1:5441`.
- Túnel creado: `el-irlandes-prod` (`<TUNNEL_UUID>`).
- Configuración: `/home/usuario/.cloudflared/el-irlandes-prod.yml`.
- Servicio: `el-irlandes-tunnel.service` (systemd de usuario, ya habilitado).
- `comida.peranto.app` **sigue apuntando a Railway**. El DNS no se toca hasta el corte.
- `COOKIE_SECURE=false` durante el ensayo local; **debe ser `true` para el corte real**.
- `INSTANCE_ID=instancia-local` permite comprobar que el dominio ya responde desde este equipo.

## Reglas

- Un solo escritor: mientras la local esté activa, Railway no escribe.
- El turno abierto **no se cierra automáticamente**. Se avisa y se preserva en el respaldo.
- El DNS se cambia manualmente en Cloudflare.
- Railway se detiene solo después de congelar escrituras, y el operador lo declara con `--railway-stopped`.
- Si algo falla, el mantenimiento queda activo y el DNS no se cambia.

## Preparación (T-7 a T-1)

```bash
# Preflight completo, sin cambios
./scripts/cutover.sh --dry-run --full

# Comprobar túnel y respaldos
systemctl --user status el-irlandes-tunnel.service --no-pager
cloudflared tunnel info el-irlandes-prod
sh scripts/verify-prod.sh
sh scripts/backup-prod.sh
```

- Congelar cambios de código y subirlos a `main`.
- Pasar `npm run typecheck`, `npm test` y `npm run build:web`.
- Reconstruir la imagen de producción con el commit congelado:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml build app
```

- Completar credenciales de Telegram/Resend y probar el aviso desde Administración.
- Configurar Pey (API key, secreto del webhook y cuenta bancaria) según `docs/pey.md`; probar con $0.01 MXN.
- Montar la USB y definir la copia externa.
- Confirmar accesos a Cloudflare, Railway, túnel y respaldos.
- Avisar al personal y acordar la ventana.
- Decidir qué hacer con el turno abierto:
  - cerrarlo manualmente antes del corte, o
  - continuar con `--allow-open-shift` y preservarlo en el dump.
- Pasar `COOKIE_SECURE=true` en `.env.production` antes del corte real:

```bash
# Editar .env.production: COOKIE_SECURE=true
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --force-recreate app
```

## Avisos

```bash
sh scripts/notify-prod.sh t-24h "Corte a producción local mañana a las 22:00. Se avisará al cerrar caja."
sh scripts/notify-prod.sh t-1h  "Corte a producción local en una hora. No registren operaciones nuevas."
```

Todo se configura en **Administración → Configuración → Ajustes operativos**, sin editar archivos ni reiniciar. Las claves se guardan cifradas en `ShopSettings.notifyTarget`; el panel nunca muestra el valor ya guardado. Los valores de `.env.production`, si existen, tienen prioridad y siguen siendo válidos.

### Cómo obtener las credenciales

**Telegram**

1. En Telegram abre `@BotFather`, envía `/newbot` y sigue las instrucciones. Copia el token (`123456:ABC…`).
2. Crea un grupo (o canal) de operación y agrega al bot como administrador.
3. Envía un mensaje al bot/grupo y consulta el chat id:

```bash
curl -fsS https://api.telegram.org/bot<TU_TOKEN>/getUpdates | grep -o '"chat":{"id":[-0-9]*'
```

**Resend (correo)**

1. Crea cuenta en `resend.com` y verifica tu dominio. Para probar rápido puedes usar `onboarding@resend.dev` como remitente.
2. En **API Keys** crea una clave con permiso de envío (`re_…`).

### Cómo cargarlas en el panel

1. Abre **Administración → Configuración → Ajustes operativos**.
2. Elige el canal (`Telegram`, `Correo` o `Ambos`) y guarda los ajustes.
3. Escribe las claves en los campos **Claves de los avisos** y pulsa **Guardar claves**:
   - `Token del bot de Telegram` y `Chat ID de Telegram`;
   - `API key de Resend`, `Remitente de Resend` y `Destinatarios de Resend` (separados por coma).
4. Los campos se muestran vacíos porque el valor guardado no se revela; déjalos vacíos para conservarlo o escribe otro para reemplazarlo. **Quitar claves** borra las guardadas.
5. Pulsa **Probar aviso**: las insignias deben pasar a “credenciales listas” y el resultado debe ser `enviado`.

No hace falta reiniciar: los avisos leen las claves cifradas de la base en cada envío. El corte preserva esas claves si el dump de Railway trae el campo vacío.

## Ensayo con el dump más reciente (opcional)

Sirve para probar restauración y verificación sin cambiar el DNS. Railway puede seguir activo porque la app local queda en mantenimiento y no recibe escrituras.

```bash
latest=$(find /home/usuario/backups/el-irlandes -maxdepth 1 \
  -name 'el-irlandes-prod-*.dump' -printf '%T@|%p\n' | sort -n | tail -1 | cut -d'|' -f2)

./scripts/cutover.sh --confirm --skip-dns --dump "$latest" \
  --allow-open-shift --allow-no-notices
```

Al terminar, el script imprime la ruta del respaldo de seguridad. Para volver al estado anterior:

```bash
sh scripts/restore-prod.sh /ruta/al/respaldo-de-seguridad.dump
```

## Corte real

1. Enviar el aviso de inicio y verificar turnos abiertos.
2. Detener `web` en Railway. Desde el panel: **Remove deployment**. Desde la CLI:

```bash
railway down --service web
```

3. Confirmar que Railway ya no responde:

```bash
curl -sS -o /dev/null -w '%{http_code}\n' https://comida.peranto.app/api/health
# debe fallar o devolver 5xx/1033; no debe devolver 200
```

4. Tomar el dump final:

```bash
railway ssh --service Postgres --environment production -- \
  "pg_dump -Fc -Z9 --no-owner --no-privileges -U postgres -d railway" \
  > /home/usuario/backups/el-irlandes/prod-final.dump
```

5. Validar que el dump se puede leer:

```bash
docker run --rm -v /home/usuario/backups/el-irlandes:/backups:ro postgres:18-alpine \
  pg_restore --list /backups/prod-final.dump > /dev/null && echo OK
```

6. Ejecutar el corte local:

```bash
./scripts/cutover.sh --confirm \
  --dump /home/usuario/backups/el-irlandes/prod-final.dump \
  --railway-stopped
```

Si hay un turno abierto y se decidió preservarlo, agregar `--allow-open-shift`.
Si faltan credenciales de avisos y se decide continuar, agregar `--allow-no-notices`.

El script:

- toma un respaldo de seguridad local;
- activa mantenimiento;
- restaura el dump final;
- vuelve a activar mantenimiento sobre la base restaurada;
- aplica migraciones y arranca la app;
- verifica conteos, balanza y turnos;
- deja la app en mantenimiento y muestra el destino del DNS.

7. Cambiar el CNAME de `comida` en Cloudflare, a mano:

| Campo | Valor |
| --- | --- |
| Nombre | `comida` |
| Destino | `<TUNNEL_UUID>.cfargotunnel.com` |
| Proxy | Activado |
| TTL | Automático o 60 s |

8. Verificar que el dominio ya responde desde este equipo:

```bash
curl -fsS https://comida.peranto.app/api/health
# debe incluir: "instance":"instancia-local","maintenance":true

curl -fsS https://comida.peranto.app/api/ready
curl -sS -I https://comida.peranto.app/
```

9. Apagar el mantenimiento y avisar el éxito:

```bash
./scripts/cutover.sh --finish
```

El script pide escribir `FIN`, verifica que el dominio público sea la instancia local, apaga el mantenimiento, comprueba `/api/ready` y envía el aviso de éxito.

10. Monitorear 30–60 minutos: caja, ventas, merma, libros y ganancias. Si quedó un turno abierto, recordar cerrarlo.

## Rollback

**Antes de escribir datos nuevos en local**

1. Cambiar el DNS de `comida` de vuelta a Railway.
2. Volver a desplegar `web` en Railway (panel: **Redeploy** del deployment anterior, o `railway up --detach` desde este repo).
3. Verificar login, ventas y `/api/ready`.
4. Dejar la app local en mantenimiento.

**Después de escribir datos nuevos en local**

1. Tomar un dump local:

```bash
sh scripts/backup-prod.sh
```

2. Restaurar ese dump en Railway.
3. Desplegar la misma versión en Railway.
4. Cambiar el DNS a Railway.
5. Verificar.

**Si falla la restauración o la verificación**

- No cambiar el DNS.
- El mantenimiento queda activo.
- Restaurar el respaldo de seguridad que imprimió el script:

```bash
sh scripts/restore-prod.sh /ruta/al/respaldo-de-seguridad.dump
```

**Si falla Cloudflare**

- La app local sigue en la LAN: `http://<IP-LAN>:8788`.
- `COOKIE_SECURE=false` solo durante la contingencia LAN.
- Al volver el túnel, restaurar `COOKIE_SECURE=true`.

## Túnel

```bash
systemctl --user status el-irlandes-tunnel.service --no-pager
journalctl --user -u el-irlandes-tunnel.service -n 50 --no-pager
cloudflared tunnel ingress validate --config /home/usuario/.cloudflared/el-irlandes-prod.yml
cloudflared tunnel ingress rule --config /home/usuario/.cloudflared/el-irlandes-prod.yml https://comida.peranto.app/
```

El túnel atiende `comida.peranto.app` desde `http://127.0.0.1:8788`. No cambia el DNS por sí solo.

### Prueba externa con subdominio temporal

Se creó `ensayo.example.com` apuntando al túnel y se agregó al ingress. Verificados desde Cloudflare: `/api/health`, `/api/ready`, portada (200), JS (1.2 MB), CSS (77 KB), `/api/public/menu`, DID y cabeceras de seguridad; todo respondió con `instance: instancia-local`.

Después se quitó el ingress temporal. **Pendiente de borrar en Cloudflare**: el registro CNAME `ensayo` (ahora devuelve 404 del borde, pero el registro existe). En el panel de Cloudflare: DNS → `peranto.app` → registro `ensayo` → Eliminar.

## Avisos

Los avisos de inicio, listo, éxito y fallo se envían por Telegram y Resend. Las credenciales se cargan en Administración y el canal se guarda en `ShopSettings`. También puedes dejarlas en `.env.production`; esos valores tienen prioridad.

## Pey / CoDi

QR CoDi, links de pago y webhooks están documentados en `docs/pey.md`. El webhook puede probarse antes del corte en `https://ensayo.example.com/api/webhooks/pey` y, después del corte, debe apuntar a `https://comida.peranto.app/api/webhooks/pey`. Pey no cierra ni registra ventas: solo confirma el cobro y avisa.
