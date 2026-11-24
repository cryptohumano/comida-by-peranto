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

## Prueba

```bash
npm run ops:watch
```

O en Administración: **Probar aviso**.

Si falta alguna credencial, el canal correspondiente se omite y se registra en logs; la app no se detiene.
