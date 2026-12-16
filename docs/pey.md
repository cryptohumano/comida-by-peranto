# Pey · CoDi en los flujos de transferencia

Pey se usa para dos cosas en caja:

1. **QR CoDi** con el monto de la venta.
2. **Link de pago** para enviar al cliente.

En ambos casos el cobro se confirma por **webhook** y aparece en el puesto. Si el link se crea con un cliente autenticado en Caja (por ejemplo con CiGo), al confirmarse el pago el sistema **registra automáticamente la venta a su nombre**, con inventario, lealtad y contabilidad, y libera el punto de venta para el siguiente cliente. En QR y links de mostrador, **la venta la registra el cajero**: el sistema no asienta ni anula ventas automáticamente.

## Configuración

En **Administración → Configuración → Pey · CoDi**:

| Campo | Qué es |
| --- | --- |
| API key de Pey | Se crea en `portal.pey.mx` → Desarrollador |
| Secreto del webhook | `whsec_…`, se muestra al crear el webhook |
| ID de cuenta bancaria | Opcional; si se deja vacío se usa la cuenta ligada a la API key |
| URL al pagar | Opcional; por defecto `{PUBLIC_ORIGIN}/?pey=success` |
| URL al cancelar | Opcional; por defecto `{PUBLIC_ORIGIN}/?pey=cancelled` |

Los valores se guardan **cifrados** en `ShopSettings.notifyTarget`; el panel nunca muestra el valor ya guardado. También pueden definirse en `.env.production` (`PEY_API_KEY`, `PEY_WEBHOOK_SECRET`, `PEY_BANK_ACCOUNT_ID`, `PEY_SUCCESS_URL`, `PEY_BACK_URL`): si existen, tienen prioridad.

### Webhook

URL a configurar en el portal de Pey (Desarrollador → ícono de engrane de la API key → Crear Webhook):

- Antes del corte, mientras `comida.peranto.app` siga en Railway:
  `https://ensayo.example.com/api/webhooks/pey`
- Después del corte:
  `https://comida.peranto.app/api/webhooks/pey`

El subdominio de ensayo ya apunta al túnel local; es HTTPS público y no toca el DNS productivo. Al terminar las pruebas se debe borrar el CNAME `ensayo` en Cloudflare.

### Cuenta bancaria

Pey registra la CLABE con Banxico y tarda hasta **5 días hábiles** en pasar a `ACTIVE`. Mientras tanto se puede usar la cuenta de pruebas que documenta Pey:

- CLABE `012180015826225713`
- Nombre: Ramón Orraca Lascurain
- Solo montos pequeños: los pagos no se devuelven.

Si se usa una cuenta propia, su ULID de Pey se pega en **ID de cuenta bancaria**.

## Flujo en caja

1. **Cobro → Transferencia**. Si Pey está configurado, el modal muestra **CoDi (Pey)** y **SPEI / CLABE**.
2. En CoDi, pulsar **Generar QR CoDi** muestra el QR del monto exacto (vence en 15 minutos).
3. O pulsar **Crear link de pago** y enviar la URL al cliente.
4. Al pagar, Pey envía el webhook. El puesto consulta el estado cada 3 segundos y muestra **Pago CoDi confirmado** o **Pago con link confirmado**.
5. Si el link se creó con un cliente identificado en Caja, el pago registra la venta automáticamente a su nombre y Caja queda lista para otro cliente. Si fue un link de mostrador, el cajero pulsa **Ya llegó el pago — registrar venta**, igual que con SPEI o efectivo.

SPEI sigue disponible como respaldo y no depende de Pey.

## Webhooks soportados

| Evento | Efecto |
| --- | --- |
| `codi.qr.payment_received` | Marca el QR como pagado y avisa por Telegram/Resend |
| `payment_link.status_updated` con `status: PAID` | Marca el link como pagado, registra la venta si tiene cliente identificado y avisa |
| Otros eventos | Se registran en auditoría, sin cambios de estado |

Verificación:

- Firma **Standard Webhooks** (HMAC-SHA256 sobre `id.timestamp.cuerpo`).
- Tolerancia de 5 minutos en la marca de tiempo.
- Idempotencia por `webhook-id` guardado en `AuditLog`.
- El endpoint está permitido aunque la app esté en mantenimiento, para no perder cobros.

## Prueba recomendada

1. Configura API key, secreto y webhook.
2. Genera un QR CoDi de **$0.01 MXN** y paga con un banco real.
3. Revisa el historial de entregas en el portal de Pey y el badge en caja.
4. Comprueba `/api/pey/qr/:id` o `/api/pey/link/:id`: debe devolver `paid: true`.

## Respaldos y seguridad

- Ni la API key ni el secreto se guardan en texto plano; un `pg_dump` contiene solo el sobre cifrado.
- El cifrado usa AES-256-GCM con clave derivada de secretos del servidor. El corte preserva este campo si el dump de Railway lo trae vacío.
- Si Pey falla, el QR SPEI y el registro manual siguen funcionando. **Desactivar Pey** en el panel deja el puesto como estaba.
