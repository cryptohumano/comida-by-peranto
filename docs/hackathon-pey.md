# Comida by Peranto — Hackathon PEY · CoDi y seguimiento de pedidos

> **Una dark kitchen completa, no solo un menú.**
>
> Comida by Peranto nació como el puesto de papas al horno **La Casa de la Papa**
> (antes El Irlandés), pero el motor es genérico: catálogo, inventario, recetas,
> producción, punto de venta, caja, tienda en línea, cotizaciones, eventos,
> membresías, promociones, contabilidad y pagos digitales con **PEY / CoDi**.
>
> La misma base puede montarse para cualquier dark kitchen: solo cambian el
> nombre, el menú, los precios, los horarios y la configuración del negocio.

---

## Instrucciones para el jurado

La evaluación se hace sobre la tienda de producción:

**https://comida.peranto.app**

1. Entra a la tienda y crea una cuenta o inicia sesión con **Google** (o con
   Aura/CiGo). Si no puedes entrar con Google, avísale al equipo.
2. Ve a **Pedir en línea** o abre `/pedir`.
3. Agrega **Servilleta de prueba** — cuesta **$0.01 MXN**.
4. Elige **Recoger**. Es importante: el mínimo de entrega es $100 y el pedido de
   la servilleta no lo alcanza.
5. Elige una hora disponible y deja tu WhatsApp y correo.
6. Envía la solicitud.
7. Cuando el equipo envíe la cotización, entra a **Mis pedidos** y acéptala.
8. Realiza el pago simbólico de **$0.01 MXN** con el **QR CoDi** o el link de
   pago. Es necesario para ver el flujo completo de pago. Si tienes algún
   problema, avísale al equipo.
9. El equipo atenderá el pedido durante la etapa de evaluación y posterior.
10. Puedes seguir el estado en **Mis pedidos**.

> La tienda es la de producción. Los pedidos de la servilleta son atendidos
> manualmente por el equipo para que el jurado pueda probar el flujo completo:
> solicitud, cotización, seguimiento y entrega.

---

## 1. Resumen para jueces

| Pregunta | Respuesta corta |
|---|---|
| ¿Qué es? | Un sistema operativo para un negocio de comida: vende, cobra, produce, inventaría, contabiliza y da seguimiento. |
| ¿Qué resuelve? | Que una dark kitchen pueda operar sin depender de cinco sistemas distintos. |
| ¿Dónde entra PEY? | En el cobro digital: QR CoDi sin comisión y link de pago con tarjeta/transferencia. |
| ¿Qué hace diferente la UX? | El cliente siempre sabe en qué va su pedido, cuánto falta pagar y cuánto tiempo tiene para conservar su hora. |
| ¿Qué se ve en la demo? | Menú → pedido → cotización → pago CoDi → seguimiento → venta/caja/contabilidad. |
| ¿Es solo para papas? | No. El catálogo, los servicios, horarios, precios y reglas son configurables. |

---

## 2. El problema

Una dark kitchen no solo necesita publicar un menú. Necesita:

- Saber qué hay, qué se acabó y cuánto cuesta producirlo.
- Cobrar en mostrador, a domicilio, por Uber Eats, por transferencia y por CoDi.
- Cotizar pedidos grandes o eventos sin perder el control del anticipo.
- Tener caja, turnos, fondo de cambio y reserva de insumos.
- Registrar compras, producción, merma y ajustes.
- Cerrar libros sin contratar un ERP.
- Avisar al cliente y al operador qué está pasando con cada pedido.
- No cobrar dos veces ni dejar pagos huérfanos.

La mayoría de los sistemas resuelven una parte. Comida by Peranto integra el ciclo completo.

---

## 3. La solución

Comida by Peranto es una aplicación web con dos caras:

1. **Cara del cliente:** menú público, tienda `/pedir`, pago y seguimiento.
2. **Cara del negocio:** pedidos, caja/POS, inventario, producción, compras, contabilidad, finanzas, metas, activos, promociones, membresías y administración.

Todo comparte la misma base de datos y el mismo motor contable. Una venta de
mostrador, un pedido en línea y un pago CoDi terminan en los mismos libros.

### Módulos principales

| Módulo | Qué hace |
|---|---|
| Catálogo | Productos, insumos, recetas, componentes, costos, márgenes, fotos, descripciones, precios por canal. |
| Inventario | Existencias, mínimos, compras, producción, merma, ajustes y alertas. |
| Producción | Hornear consume la receta y actualiza el costo del producto terminado. |
| POS / Caja | Turnos, fondo de cambio, ventas, GPS, efectivo, tarjeta, transferencia, CoDi y link. |
| Tienda en línea | Menú, carrito, zona de entrega, horarios, mínimos, envío, programación y cupo. |
| Pedidos | Cotización, aceptación, anticipos, cocina, entrega, cancelación y cargos. |
| Membresías | Lealtad, estrellas, metas, regalos y precios con credencial CiGo/Aura. |
| Promociones | Descuentos por porcentaje o precio fijo, vigencia y precio efectivo. |
| Contabilidad | Partida doble, balanza, resultados, flujo de efectivo y auditoría. |
| Finanzas | Utilidad neta, utilidad de efectivo, retiros, reserva y colchón de caja. |
| Activos | Equipo, depreciación y recuperación de la inversión. |
| Administración | Personas, roles, credenciales, configuración, respaldos y mantenimiento. |
| Avisos | Telegram, correo y eventos de pedido/pago. |

---

## 4. Arquitectura

```mermaid
flowchart LR
  subgraph Cliente
    MENU[Menú público]
    SHOP[Tienda /pedir]
    MINE[Mis pedidos]
  end

  subgraph Operador
    ORD[Pedidos /pedidos]
    POS[POS /caja]
    ADMIN[Administración]
    KDS[Hornear / inventario]
  end

  API[Hono API]
  DB[(Postgres)]
  PEY[PEY · CoDi]
  TG[Telegram]
  MAIL[Resend]
  ID[DID/Aura · Google]

  MENU --> API
  SHOP --> API
  MINE --> API
  ORD --> API
  POS --> API
  ADMIN --> API
  KDS --> API
  API --> DB
  API --> PEY
  API --> TG
  API --> MAIL
  API --> ID
```

- **Frontend:** React 19 + Vite + Tailwind.
- **API:** Hono sobre Node/TypeScript.
- **Datos:** Postgres con Prisma ORM 8.
- **Contabilidad:** motor propio de partida doble.
- **Pagos:** PEY para CoDi y links; SPEI manual y efectivo como respaldo.
- **Identidad:** `did:peranto` (Aura/CiGo), Google ID token y correo/contraseña.
- **Despliegue:** Docker; producción en `comida.peranto.app`.

### Archivos clave

| Archivo | Responsabilidad |
|---|---|
| `src/server/index.ts` | API Hono, endpoints, webhooks, notificaciones. |
| `src/domain/orders.ts` | Ciclo del pedido, cotización, pagos, entrega y cancelación. |
| `src/domain/pey.ts` | Cliente PEY: QR CoDi, link y verificación de webhooks. |
| `src/domain/ledger.ts` | Cuentas, asientos, balanza y utilidad. |
| `src/domain/ops.ts` | Inventario, producción, ventas, turnos y ajustes. |
| `src/domain/finance.ts` | Utilidad acumulada, retiros y reserva. |
| `src/domain/loyalty.ts` | Lealtad, estrellas y regalos. |
| `src/domain/promotions.ts` | Promociones y precio efectivo. |
| `src/domain/credential-prices.ts` | Precios especiales por credencial. |
| `web/src/pedir.tsx` | Tienda, checkout, pago y seguimiento del cliente. |
| `web/src/pedidos.tsx` | Panel del operador de pedidos. |
| `web/src/pos.tsx` | Punto de venta y caja. |
| `web/src/admin.tsx` | Configuración, credenciales y personas. |
| `web/src/guest.tsx` | Menú público. |
| `docs/pey.md` | Detalle operativo de PEY. |
| `docs/orders.md` | Diseño funcional de pedidos. |

---

## 5. El viaje de un pedido

### 5.1 Cliente

1. Entra al menú público o a `/pedir`.
2. Ve productos con foto, descripción, precio de ruta, entrega y Uber Eats.
3. Elige **pedido normal** o **evento**.
4. Arma el carrito.
5. Elige recoger o entrega; si es entrega, valida la zona y la dirección.
6. Deja WhatsApp y correo.
7. Envía la solicitud **sin pagar**.
8. El operador cotiza: disponibilidad, tiempo y total.
9. El cliente revisa y acepta.
10. Paga lo requerido con **QR CoDi** o **link de pago**.
11. Sigue el estado en **Mis pedidos**.
12. Al recoger/recibir, paga el saldo si falta.
13. Al entregarse, puede calificar los productos.

### 5.2 Operador

1. Recibe el pedido con sonido y aviso de Telegram.
2. Revisa cocina, horno, inventario y calculadora de tiempo.
3. Ajusta cantidades, precios de envío o tiempos.
4. Envía la cotización.
5. Si el cliente acepta y paga lo requerido, el pedido pasa a cocina.
6. Avanza estados: cocina → listo → en camino/recogido.
7. Cobra el saldo si aplica.
8. Entrega y cierra.

### 5.3 Estados

```mermaid
stateDiagram-v2
  [*] --> REQUESTED
  REQUESTED --> QUOTED: operador cotiza
  REQUESTED --> CANCELLED
  QUOTED --> ACCEPTED: cliente acepta
  QUOTED --> CANCELLED
  ACCEPTED --> PENDING_DEPOSIT: servicio con anticipo
  ACCEPTED --> CONFIRMED: sin anticipo
  PENDING_DEPOSIT --> CONFIRMED: pago del anticipo
  PENDING_DEPOSIT --> EXPIRED: vence la retención
  CONFIRMED --> EXPIRED: no paga antes de cocina
  EXPIRED --> CONFIRMED: pago tardío
  CONFIRMED --> IN_KITCHEN: pago requerido completo
  IN_KITCHEN --> READY
  READY --> OUT_FOR_DELIVERY: entrega
  READY --> PICKED_UP: recoge
  OUT_FOR_DELIVERY --> DELIVERED
  PICKED_UP --> CLOSED
  DELIVERED --> CLOSED
  CONFIRMED --> CANCELLED
  IN_KITCHEN --> CANCELLED
```

La regla más importante:

> **Un pedido no pasa a cocina hasta que se cumple el pago requerido
> (`FULL`, `DEPOSIT` o `NONE`), configurable por servicio.**

---

## 6. Pagos con PEY y CoDi

### 6.1 Dos rieles, una misma orden

| | QR CoDi | Link de pago |
|---|---|---|
| Quién lo usa | Cliente en `/pedir` o cajero en POS | Cliente en `/pedir` o cajero en POS |
| Comisión | **$0** | PEY la suma en su página |
| Monto que enviamos | Monto base limpio | Monto base limpio |
| Vencimiento | 15 minutos | No vence |
| Compartir | No aplica | WhatsApp, copiar link |
| Reuso | Se reutiliza el QR vigente | Se reutiliza el link pendiente |
| Webhook | `codi.qr.payment_received` | `payment_link.status_updated` con `PAID` |
| Contabilidad | `BANCO` / `ANTICIPOS_CLIENTES` | `BANCO` / `ANTICIPOS_CLIENTES` |

**Decisión clave:** no sumamos nuestra comisión al monto que viaja a PEY.
El monto base va limpio para evitar el doble cobro. El campo configurable
`Comisión PEY por cargo` es una estimación para mostrar y registrar; la comisión
real del link llega en el webhook (`amountBreakdown.fee`).

Ejemplo con un anticipo de $100:

| Concepto | QR CoDi | Link |
|---|---:|---:|
| Anticipo | $100.00 | $100.00 |
| Comisión PEY | $0.00 | $2.50 (ejemplo) |
| Cargo al cliente | $100.00 | $102.50 |
| Ingreso del negocio | $100.00 | $100.00 |
| Comisión pass-through | $0.00 | $2.50 |

### 6.2 Flujo QR CoDi

```mermaid
sequenceDiagram
  actor C as Cliente
  participant W as Tienda /pedir
  participant A as API
  participant P as PEY
  participant B as Banco/CoDi
  participant T as Telegram

  C->>W: Acepta cotización y elige QR CoDi
  W->>A: POST /api/orders/:id/payment-qr
  A->>P: POST /codi/qr (monto, orderId, paymentType)
  P-->>A: id + qrString + qrImage
  A->>A: OrderPayment PENDING
  A-->>W: QR + vence en 15 min
  C->>B: Escanea y paga
  B-->>P: Pago CoDi
  P->>A: webhook codi.qr.payment_received
  A->>A: verifica firma + idempotencia
  A->>A: settleOrderPayment (PAID, pedido confirmado, asiento)
  A->>T: aviso de pago
  W->>A: polling /api/orders/:id
  A-->>W: estado actualizado
```

### 6.3 Flujo link de pago

```mermaid
sequenceDiagram
  actor C as Cliente
  participant W as Tienda /pedir
  participant A as API
  participant P as PEY
  participant T as Telegram

  C->>W: Elige pagar en teléfono o compartir link
  W->>A: POST /api/orders/:id/payment-link
  A->>P: POST /payment-link/create
  P-->>A: id + url
  A->>A: OrderPayment PENDING
  A-->>W: URL para abrir/compartir
  C->>P: Paga con tarjeta o transferencia
  P->>A: webhook payment_link.status_updated PAID
  A->>A: verifica firma + idempotencia
  A->>A: settleOrderPayment (PAID, pedido confirmado, asiento)
  A->>T: aviso de pago
  W->>A: polling /api/orders/:id
  A-->>W: estado actualizado
```

### 6.4 Seguridad del webhook

- Firma **Standard Webhooks**: HMAC-SHA256 sobre `id.timestamp.cuerpo`.
- Tolerancia de **5 minutos** en la marca de tiempo.
- **Idempotencia** por `webhook-id` guardado en `AuditLog`.
- El endpoint sigue disponible aunque la app esté en mantenimiento.
- Producción ignora eventos de otros entornos; si hay URL de reenvío, los manda a ensayo.
- Ensayo ignora eventos de producción.
- Las credenciales de PEY se guardan cifradas (AES-256-GCM) y nunca se muestran completas.

### 6.5 Reuso y recuperación

- Si el cliente vuelve a abrir el checkout, se reutiliza el **mismo cargo pendiente**.
- Si hay un QR vigente, se devuelve el mismo QR.
- Si el QR venció, se genera uno nuevo.
- Si hay un link pendiente, se reutiliza el mismo link.
- El link no vence; la **hora del pedido** sí tiene su propio contador.
- Si el pago llega después de que expiró la retención, el pedido se **reactiva** y se avisa.
- Si el pago no coincide con el monto esperado, no se aplica automáticamente: se registra para revisión.

### 6.6 Contabilidad del pago

Al confirmarse un pago de pedido:

```text
Dr Banco                  monto del pago
  Cr Anticipos de clientes        monto del pago
```

El anticipo es un **pasivo**, no ingreso. El ingreso se reconoce al entregar:

```text
Dr Anticipos de clientes  total del pedido
  Cr Ventas                       total del pedido

Dr Costo de ventas        costo de los productos
  Cr Inventario producto terminado costo
```

La comisión real de PEY se guarda en el pago (`feeCents`) para conciliación.
No se suma al monto base enviado a PEY.

### 6.7 Configuración

En **Administración → Configuración → PEY · CoDi**:

| Campo | Para qué |
|---|---|
| API key | Se crea en `portal.pey.mx`. |
| Secreto del webhook | `whsec_…`; se muestra al crear el webhook. |
| ID de cuenta bancaria | Opcional; si falta, se usa la ligada a la API key. |
| URL al pagar | Regreso después del pago. |
| URL al cancelar | Regreso si el cliente cancela. |

También se pueden definir en `.env` / `.env.production`:
`PEY_API_KEY`, `PEY_WEBHOOK_SECRET`, `PEY_BANK_ACCOUNT_ID`,
`PEY_SUCCESS_URL`, `PEY_BACK_URL`.

Webhook:

```text
https://comida.peranto.app/api/webhooks/pey
```

### 6.8 Respaldos y fallas

- Si PEY falla, el **SPEI manual**, la **transferencia** y el **efectivo** siguen funcionando.
- Si se desactiva PEY, el puesto sigue cobrando como antes.
- Los pagos no se registran solos como venta: el pago confirma el pedido; la venta se crea al entregar.
- En POS, el cajero confirma “Ya llegó el pago — registrar venta” después de ver el badge.

---

## 7. Experiencia de usuario para estar al tanto del pedido

### 7.1 Lo que ve el cliente

**Antes de pagar**

- Estado de la tienda: activa/inactiva, abierta/cerrada por horario.
- Tipo de servicio: pedido normal o evento.
- Recoger o entrega; zona, dirección y GPS.
- Fecha/hora disponible.
- Carrito, subtotal, envío, total y mínimo.
- Aviso si está debajo del mínimo sugerido.
- Tiempo estimado “por confirmar”.

**Cotización**

- El pedido aparece en **Mis pedidos** con estado **Cotización lista**.
- El cliente ve items, total, hora confirmada y envío.
- Puede aceptar o cancelar.

**Pago**

- Modal claro: anticipo o saldo, monto, comisión estimada del link.
- Dos caminos: **Escanear QR CoDi** o **Pagar en mi teléfono / compartir link**.
- Contador de retención: “Tu hora se conserva por 04:59”.
- Contador del QR: “El QR vence en 14:32”.
- Si el QR vence, botón **Generar nuevo QR**.
- Si el link se comparte por WhatsApp, el pago se aplica al mismo pedido.
- Botón **Ya pagué · actualizar pedido**.
- La pantalla se actualiza sola mientras espera el pago.

**Seguimiento**

- Estados con lenguaje humano:

| Estado | Texto |
|---|---|
| `REQUESTED` | Solicitud enviada |
| `QUOTED` | Cotización lista |
| `ACCEPTED` | Aceptada |
| `PENDING_DEPOSIT` | Esperando anticipo |
| `CONFIRMED` | Confirmado |
| `IN_KITCHEN` | En cocina |
| `READY` | Listo |
| `OUT_FOR_DELIVERY` | En camino |
| `DELIVERED` | Entregado |
| `PICKED_UP` | Recogido |
| `EXPIRED` | Expirado |
| `CANCELLED` | Cancelado |

- Ve **Total**, **Pagado** y **Falta**.
- Si hay retención activa, ve la hora límite para pagar.
- Si expiró, se le explica que la hora se liberó.
- Si hay un cargo pendiente por cancelación, lo ve con su motivo.
- Al entregarse, ve un mensaje de gracias y puede **calificar cada producto**.
- La reseña se publica con su **nickname** o primer nombre.
- El agradecimiento por WhatsApp incluye un link directo a la reseña.

**Avisos**

- Telegram al operador en cada evento: nuevo pedido, cotización, aceptación,
  pago, cambio de estado, entrega y cancelación.
- Cada aviso incluye botones:
  - **💬 Contactar** → WhatsApp del cliente con mensaje contextual.
  - **📋 Seguimiento** → panel de Pedidos.
  - **✅ Cerrar aviso** → quita botones y marca el aviso como atendido.

### 7.2 Lo que ve el operador

En **Pedidos**:

- Tarjeta de estado de la tienda: activa/inactiva, abierta/cerrada por horario.
- Filtros por estado.
- Sonido para nuevos pedidos.
- Detalle del pedido: cliente, WhatsApp, correo, dirección, mapa, distancia,
  GPS vs. dirección, productos, notas, pagos, cargos.
- Cotización editable: cantidades, hora, envío, notas.
- Aviso si el pedido está debajo del mínimo sugerido.
- Botones de acción según estado: aceptar, cobrar, cocina, listo, en camino,
  entregado, cancelar.
- Avisos de retención y pagos vencidos.
- Historial de eventos y auditoría.

En **Telegram**:

- Aviso inmediato con resumen y botones.
- El botón **Contactar** abre WhatsApp con el mensaje correcto:
  - Cotización: liga para aprobar.
  - GPS discordante: pide confirmar dirección.
  - Entrega: agradecimiento y link de reseña.
- **Cerrar aviso** no cancela el pedido: solo cierra la notificación.

### 7.3 Principios de UX

1. **Nunca dejar al cliente a ciegas.** Siempre hay un estado, un monto y un
   siguiente paso.
2. **Contadores visibles.** La retención y el QR tienen tiempo; se muestra el
   tiempo restante y qué hacer si vence.
3. **Un solo cobro.** Se reutiliza el cargo pendiente; no se generan QR o links
   duplicados.
4. **Errores recuperables.** QR vencido → regenerar. Pago tardío → reactivar.
   Link compartido → mismo pedido.
5. **Mobile first.** El checkout y el seguimiento se usan desde el teléfono.
6. **El operador tiene contexto.** El aviso de Telegram y el panel muestran
   cliente, dirección, GPS, monto y acciones.
7. **Contabilidad invisible para el cliente, pero correcta por dentro.**
   Anticipo ≠ ingreso; venta al entregar; comisión pass-through.

---

## 8. Cómo se adapta a cualquier dark kitchen

La configuración vive en base de datos y en el panel de administración, no en el
código. Para montar otra cocina:

1. Cambiar nombre, logo y metadata del sitio.
2. Crear catálogo: productos, insumos, recetas, fotos, descripciones.
3. Definir precios por canal: ruta, entrega y Uber Eats.
4. Configurar servicios: pedido normal y evento; anticipos, mínimos, envíos,
   tiempos, cupo y reglas de cancelación.
5. Configurar horarios de tienda por día y por lapsos.
6. Configurar zona de entrega y radio.
7. Configurar roles y personas.
8. Cargar credenciales de PEY, Telegram y correo.
9. Definir promociones, lealtad y precios con credencial.
10. Probar un pedido completo y un pago CoDi de $0.01.

### Reglas configurables

- Anticipo por servicio (`0%`, `30%`, etc.).
- Pago requerido para cocina: total, anticipo o ninguno.
- Retención de hora (default 5 min).
- Mínimo de compra y mínimo sugerido.
- Envío y envío gratis desde.
- Slots, capacidad, lead time y días máximos.
- Horario por día y múltiples lapsos.
- Cancelación por minutos, cocina, días antes y penalización.
- Límite de pedidos activos y por día.
- Productos solo para eventos.
- Productos componente (por ejemplo, una rebanada de rollo que se produce y se
  usa en otro producto).
- Precios especiales por credencial CiGo/Aura.
- Promociones por porcentaje o precio.
- Lealtad: estrellas, metas y regalos.

---

## 9. Guion de demo (5–7 minutos)

1. **Menú público (30 s).** Mostrar fotos, descripciones, precios de ruta,
   entrega y Uber Eats; etiquetas de temporada y solo eventos.
2. **Tienda (60 s).** Agregar productos, elegir entrega, validar zona, elegir
   hora y dejar WhatsApp/correo.
3. **Solicitud (20 s).** Enviar sin pagar. Mostrar “Solicitud enviada”.
4. **Panel del operador (60 s).** Mostrar el pedido, el aviso de Telegram, la
   calculadora, la cotización y el botón de contacto.
5. **Cotización (30 s).** Enviar cotización; el cliente acepta.
6. **Pago CoDi (90 s).** Generar QR, mostrar el contador de 15 min, pagar con
   banco (o mostrar el webhook en ensayo), ver el badge “Pago confirmado” y el
   pedido pasar a confirmado.
7. **Alternativa link (30 s).** Mostrar el link y el botón de WhatsApp.
8. **Seguimiento (60 s).** Mostrar estados: cocina → listo → en camino/recogido
   → entregado. Mostrar el agradecimiento y la reseña.
9. **Contabilidad y caja (30 s).** Mostrar el asiento del anticipo, la venta al
   entregar, el COGS y la caja.
10. **Adaptabilidad (30 s).** Mostrar que el nombre, menú, precios y reglas se
    configuran sin tocar código.

---

## 10. Estado actual y siguientes pasos

### Implementado

- Menú público y tienda con precios por canal.
- Carrito, checkout, direcciones, GPS y zona de entrega.
- Pedidos normales y eventos.
- Cotización, aceptación, anticipos, saldo y cancelación.
- Retención de hora y expiración/reactivación.
- QR CoDi y link PEY, con webhook firmado, idempotencia y reuso.
- Seguimiento de pedido con estados, contadores y avisos.
- Telegram con Contactar, Seguimiento y Cerrar aviso.
- Reseñas por producto y agradecimiento por WhatsApp.
- POS, turnos, caja, reserva, efectivo, tarjeta, transferencia y PEY.
- Inventario, compras, producción, recetas, componentes, merma y ajustes.
- Contabilidad de partida doble, balanza, resultados, activos y utilidades.
- Lealtad, promociones y precios con credencial.
- Administración, roles, respaldos y mantenimiento.

### Siguientes pasos

- SSE/WebSocket para seguimiento en tiempo real (hoy hay polling).
- WhatsApp API para avisos automáticos (hoy se usa `wa.me`).
- Asignación de repartidor y rutas.
- Capacidad real de slots y cocina.
- Reembolsos automáticos PEY.
- Sub-recetas con rendimiento variable.
- Multi-sucursal / multi-tenant.
- Conciliación bancaria automática.

---

## 11. Cómo correr el proyecto

```bash
npm install
npm run seed
npm run dev
```

- Frontend: `http://localhost:5173`
- API: `http://127.0.0.1:8787`
- Postgres: ver `docker compose` / `README.md`

Pruebas:

```bash
npm run typecheck
npm test
npm run build:web
```

Configuración de PEY: ver `docs/pey.md`.
Diseño de pedidos: ver `docs/orders.md`.

---

## 12. Capturas sugeridas para la presentación

Si se van a usar imágenes en la demo o en el README del hackathon, estas son las
más útiles:

1. Menú público con productos y etiquetas.
2. Checkout con tipo de servicio, entrega y carrito.
3. Modal de pago con QR CoDi y contador.
4. Modal de link de pago con botón de WhatsApp.
5. Seguimiento del pedido con estados y “Pagado/Falta”.
6. Panel de Pedidos con aviso de Telegram y botones.
7. POS/Caja con cobro CoDi confirmado.
8. Administración → Configuración → PEY/CoDi.
9. Contabilidad: asiento de anticipo y venta.
10. Finanzas: utilidad, retiros y colchón.

Mientras se agregan las capturas, los diagramas Mermaid de este documento
explican los flujos principales.

---

## 13. Stack y créditos

- **Frontend:** React 19, Vite 8, Tailwind 4.
- **API:** Hono 4, TypeScript, Node.
- **Base de datos:** Postgres + Prisma ORM 8.
- **Pagos:** PEY (CoDi y links), SPEI manual, efectivo.
- **Identidad:** `did:peranto` (Aura/CiGo), Google, correo/contraseña.
- **Avisos:** Telegram y Resend.
- **Contabilidad:** motor propio de partida doble.
- **Origen:** emprendimiento de papas al horno **La Casa de la Papa**.
- **Visión:** que cualquier dark kitchen pueda operar con la misma base.

---

> **Comida by Peranto no vende solo comida: vende certeza.**
>
> El cliente sabe cuánto paga, cuándo llega y en qué va su pedido.
> El negocio sabe qué vendió, qué costó, qué cobró y dónde está su dinero.
