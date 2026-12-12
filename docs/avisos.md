# Avisos operativos

El vigilante `npm run ops:watch` revisa cada 5 minutos y avisa por Telegram y Resend cuando:

- queda un turno abierto después de la hora de cierre configurada;
- el turno lleva más de 12 horas abierto (se escala en el texto);
- el último dump tiene más de 30 minutos en horario de operación;
- hay un problema de base al ejecutar el vigilante.

No cierra turnos automáticamente. El cierre sigue siendo manual.

## Configuración

Variables en `.env` (producción) o en `.env` de desarrollo:

```text
NOTIFY_CHANNEL=both
TELEGRAM_BOT_TOKEN=
TELEGRAM_CHAT_ID=
RESEND_API_KEY=
RESEND_FROM=
RESEND_TO=
CLOSE_TIME=21:00
BACKUP_DIR=/home/usuario/backups/el-irlandes
```

En Administración también se pueden ajustar:

- hora de cierre;
- zona horaria;
- canal (`none`, `telegram`, `resend`, `both`);
- destino;
- modo mantenimiento;
- botón “Probar aviso”.

## Telegram

1. Habla con `@BotFather`, crea un bot y copia el token a `TELEGRAM_BOT_TOKEN`.
2. Envía un mensaje cualquiera al bot.
3. Consulta `https://api.telegram.org/bot<TOKEN>/getUpdates` y copia el `chat.id` a `TELEGRAM_CHAT_ID`.

## Resend

1. Crea una API key en Resend y ponla en `RESEND_API_KEY`.
2. Verifica un dominio de envío y usa un remitente como `Comida by Peranto <avisos@tudominio>` en `RESEND_FROM`.
3. Destinatarios en `RESEND_TO`, separados por comas.

## Alertas de caída y recuperación

El `el-irlandes-health-watch.timer` revisa cada minuto:

- `/api/ready` local en `http://127.0.0.1:8788`;
- `/api/ready` público en `https://comida.peranto.app`.

Avisa por Telegram cuando hay **dos fallos consecutivos**:

- `🚨 Producción caída`: la app local no responde.
- `⚠️ Sitio público caído`: la app local responde, pero el dominio no; normalmente túnel o Cloudflare.
- `✅ Producción restablecida`: al volver, con los minutos que estuvo caída.

El estado se guarda en `_local/health-watch-state.json` para no repetir el mismo aviso.

> Si se cae la máquina completa, la red o Cloudflare, este vigilante local no puede avisar. Para eso hace falta un monitor externo como UptimeRobot, Better Stack o Healthchecks.io apuntando a `https://comida.peranto.app/api/ready` y con Telegram como destino.

## Comandos del bot

El webhook acepta `message` además de `callback_query`. Solo responde al `TELEGRAM_CHAT_ID` configurado.

- `/status` — app, base, tienda, pedidos activos, instancia, commit y uptime.
- `/hoy` — ventas, tickets, ticket promedio, pedidos, clientes nuevos, producción y merma del día.
- `/clientes` — totales, activos, nuevos hoy/7 días/mes, en línea en los últimos 10 minutos y con compra o pedido en 30 días.
- `/ayuda` — lista de comandos.

Los comandos quedan registrados en auditoría como `telegram.command`.

## Prueba

```bash
npm run ops:watch
```

O en Administración: **Probar aviso**.

Si falta alguna credencial, el canal correspondiente se omite y se registra en logs; la app no se detiene.
