# Pedidos en línea, cotizaciones y eventos

Diseño funcional para pedidos hechos bajo pedido, separados del punto de venta.
El motor es genérico para cualquier negocio de comida; la casa de las papas es la
primera configuración.

## Principios

1. Un pedido no es una venta de mostrador. Tiene su propio ciclo, cotización,
   anticipos y entrega.
2. El anticipo es un pasivo (`Anticipos de clientes`), no ingreso, hasta que se
   entrega el pedido.
3. La venta se reconoce al entregar/recoger: ahí se crea la `Sale`, se consume
   inventario y se aplica lealtad.
4. El POS sigue igual: turno, GPS, cobro inmediato. Los pedidos no usan turno ni
   GPS de caja.
5. Las reglas del negocio viven en configuración (UI/BD), no en el código.
6. El pedido siempre pasa por cotización y revisión del operador antes de pagar.

## Tipos de servicio

| | Pedido normal | Evento |
|---|---|---|
| Flujo | Cotización → aceptar → confirmar → cocina | Cotización → aceptar → anticipos por etapa → producción |
| Anticipo default | 0% (configurable) | 30/30/40 (configurable por etapas) |
| Mínimo pickup | $0 | Cotización grande, configurable |
| Mínimo delivery | Configurable | Configurable |
| Slots | 30 min delivery / 15 min pickup | Fecha/hora específica, sin slots |
| Cancelación | Reglas por minutos/cocina | Reglas por etapas/fechas |
| Pago | Al entregar/recoger | Etapas: aceptación, días antes, entrega |

El cliente elige el tipo; el operador puede cambiarlo. Ambos usan el mismo motor
de cotización.

### Productos solo para eventos

- En **Catálogo → Ficha** de un producto terminado se puede activar
  **Solo eventos**.
- El producto sigue visible en el menú público, con la etiqueta **Solo eventos**.
- En la tienda en línea solo se puede agregar cuando el tipo de servicio es
  **Evento**. En pedido normal aparece deshabilitado con la leyenda para cambiar
  a Evento.
- El servidor rechaza el producto en pedidos normales y en cotizaciones de
  pedidos normales.
- En Caja se muestra la etiqueta, pero el operador puede venderlo manualmente.

### Productos componente

- Un producto terminado se puede marcar **Es componente** en su ficha.
- No aparece en el menú público ni en Caja, y no se puede pedir ni vender
  directo.
- Sirve como ingrediente de otro producto terminado. Ejemplo: la rebanada de
  rollo es un componente de la Papa Decembrina.
- Se produce en **Hornear** como cualquier producto. El sistema descuenta sus
  propios insumos y actualiza su costo.
- Las recetas aceptan insumos y productos componente. El sistema evita ciclos
  (un producto no puede terminar dependiendo de sí mismo).

## Estados

```text
DRAFT
  → REQUESTED        solicitud enviada, sin pagar
  → QUOTED           operador ajustó items/tiempo/precio
  → ACCEPTED         cliente aceptó la cotización
  → PENDING_DEPOSIT  solo si el servicio pide anticipo
  → CONFIRMED        pagó anticipo, o no aplica
  → IN_KITCHEN
  → READY
  → OUT_FOR_DELIVERY / PICKED_UP
  → DELIVERED
  → CLOSED

Alternos: EXPIRED, CANCELLED, NO_SHOW
```

- Sin anticipo: `ACCEPTED → CONFIRMED` directo, pero **no pasa a cocina hasta pagar**.
- Con anticipo: `ACCEPTED → PENDING_DEPOSIT → CONFIRMED` al pagar el anticipo.
- Evento: los pagos por etapa no cambian el estado; el pedido queda `CONFIRMED`
  con un calendario de pagos.
- `DELIVERED`/`PICKED_UP` solo después de cobrar el saldo (o si el saldo es 0).
- Al aceptar la cotización se aparta la hora por **5 minutos** (configurable por
  servicio). Si no se completa el pago requerido, el pedido pasa a `EXPIRED` y
  libera la hora. Si el pago llega después, el pedido se reactiva y se avisa.
- El pago requerido para cocina se configura por servicio:
  - `FULL`: total pagado (default de pedido normal).
  - `DEPOSIT`: anticipo pagado (default de evento).
  - `NONE`: sin pago previo.

## Flujo de cotización

### Cliente

1. Arma el carrito.
2. Ve un tiempo estimado (“45-60 min, por confirmar”).
3. Envía la solicitud sin pagar.
4. Recibe la cotización: items disponibles, tiempo confirmado y total.
5. Acepta o rechaza. Al aceptar empieza la retención de la hora (5 min default).
6. Paga lo requerido: anticipo en eventos o total en pedidos normales. Puede
   pagar con QR CoDi o con link para teléfono/tarjeta.
7. Si no paga en la retención, el pedido expira y libera la hora.
8. Sigue el estado y paga el saldo al recoger/recibir cuando aplique.

### Operador de pedidos

1. Recibe la solicitud con sonido/alerta.
2. Revisa calculadora, cocina, horno e inventario.
3. Quita items sin disponibilidad o ajusta cantidades.
4. Corrige el tiempo si la calculadora no coincide.
5. Envía la cotización.
6. Si el cliente acepta y completa el pago requerido, el pedido pasa a cocina.
7. Si no paga dentro de la retención, el pedido expira y la hora se libera.
8. Puede cancelar con motivo y decidir el destino del dinero.

### Calculadora de tiempo

Fórmula base, configurable:

```text
tiempo = leadTime
       + (piezas en cola / capacidad por lote) × tiempo por lote
       + tiempo de preparación del pedido
       + tiempo de entrega por distancia
       + colchón del negocio
```

- Tiempo de preparación por producto.
- Capacidad y tiempo por lote del horno.
- Cola de pedidos `IN_KITCHEN` y `READY`.
- Distancia y velocidad promedio de reparto.
- El operador siempre puede corregir el tiempo; la calculadora es una sugerencia.

## Roles y permisos

| Rol | Alcance |
|---|---|
| ADMIN | Todo: configuración, pedidos, pagos, reembolsos, reportes |
| PEDIDOS | Solicitudes, cotizaciones, ajustar items/tiempo, confirmar, cancelar; ve cocina/inventario; no finanzas |
| REPARTIDOR | Solo pedidos asignados/listos; genera link de saldo; marca en camino/entregado/no-show; ve dirección/teléfono; no costos |
| HORNO | Pedidos confirmados, en cocina/listo; producción |
| CAJERO | Cobra saldo en efectivo, reembolsos autorizados, su turno |
| CLIENTE | Sus pedidos, pagos y cancelación según reglas |

Permisos: `orders.read`, `orders.review`, `orders.quote`, `orders.kitchen`,
`orders.collect`, `orders.deliver`, `orders.cancel`, `orders.refund`,
`orders.settings`.

## Pagos y PEY

- El checkout ofrece **dos formas de pago**:
  - **QR CoDi:** sin comisión; el cliente paga exactamente el monto base.
  - **Link para teléfono/tarjeta:** PEY suma su propia comisión en su página.
- **No sumamos nuestra comisión al monto que enviamos a PEY.** El monto base
  viaja limpio para evitar el doble cobro. El campo configurable
  `Comisión PEY por cargo` es una estimación para mostrar y registrar; PEY
  reporta la comisión real en el webhook (`amountBreakdown.fee`).
- La comisión es *pass-through*: no es venta ni utilidad.
- El QR y el link reutilizan el mismo cargo pendiente para evitar cobros
  duplicados si el cliente vuelve a abrir el checkout.
- El pago pendiente (link o QR vigente) aparece tanto en **Mis pedidos** del
  cliente como en **Pedidos** del punto de venta, para que cualquiera de los dos
  lo use sin regenerarlo.

Ejemplo pedido $200, anticipo 50% pagado con link (comisión observada $2.50):

| Concepto | Monto |
|---|---:|
| Anticipo 50% | $100.00 |
| Comisión que cobra PEY en el link | $2.50 |
| Cargo al cliente | $102.50 |
| Ingreso negocio | $100.00 |
| Comisión PEY | $2.50 |

Con QR CoDi, el mismo anticipo se cobra en **$100.00** y no genera comisión.

## Contabilidad

### Anticipo

```text
Dr Banco / Caja                       anticipo
  Cr Anticipos de clientes            anticipo
```

La comisión del link la retiene PEY sobre el cargo al cliente; se registra como
dato del pago (`OrderPayment.feeCents`) y no como ingreso del negocio.

### Entrega: venta completa

```text
Dr Banco / Caja                       saldo
Dr Anticipos de clientes              anticipo
  Cr Ventas                           total del pedido

Dr Costo de ventas                    costo
  Cr Inventario de producto terminado costo
```

### Reembolso

```text
Dr Anticipos de clientes              monto reembolsado
  Cr PEY por cobrar / Banco / Caja    monto reembolsado
```

### Retención o saldo a favor

```text
Retención como ingreso:
Dr Anticipos de clientes              monto retenido
  Cr Ingresos por cancelación         monto retenido

Saldo a favor:
No se mueve de Anticipos de clientes; queda como crédito del cliente.
```

### Penalización sin anticipo

Si no hay anticipo y aplica penalización, se crea un **cargo al cliente**
(`CustomerCharge`). El cliente queda bloqueado para nuevos pedidos hasta pagarlo
o hasta que el admin lo condone. No es ingreso hasta que se cobra.

## Reglas de cancelación

Las reglas son configurables y se pueden agregar más desde Admin. Se evalúan por
prioridad; la primera que coincide aplica.

`CancellationRule`:

- `serviceType` (normal/evento/todos)
- `actor` (CLIENTE / ADMIN / OPERADOR / SISTEMA)
- `priority`
- `minMinutes` / `maxMinutes` (desde la confirmación o desde el inicio de cocina)
- `minDaysBefore` / `maxDaysBefore` (para eventos, respecto a la fecha del evento)
- `kitchenStarted` (sí/no/cualquiera)
- `penaltyBase` (`SUBTOTAL` o `TOTAL`)
- `penaltyPct`
- `refundPct`
- `creditPct`
- `retainPct`
- `chargePct` (cargo al cliente si no hay dinero pagado)
- `active`, `label`, `note`

La suma de `refund + credit + retain + charge` debe ser 100%.

### Defaults propuestos

| Regla | Condición | Penalización | Resto |
|---|---|---:|---|
| Cliente, primeros 5 min | ≤ 5 min | 0% | 100% reembolso o saldo a favor |
| Cliente, después de 5 min y cocina empezó | > 5 min + `IN_KITCHEN` | 50% | 50% reembolso/saldo a favor |
| Cliente, después de 5 min y cocina no empezó | > 5 min, sin cocina | 0% | 100% reembolso/saldo a favor |
| Admin/operador cancela | — | 0% | 100% reembolso por default; el admin puede elegir |
| No-show | — | 50% | 50% saldo a favor |
| Evento > 7 días | — | 0% | 100% reembolso |
| Evento 7-3 días | — | 50% | 50% reembolso/saldo a favor |
| Evento < 3 días | — | 100% | 0% |

- Si hay anticipo, la penalización se descuenta de lo pagado.
- Si no hay anticipo, la penalización se cobra como cargo al cliente y se bloquea
  la cuenta hasta pagar o condonar.
- Toda cancelación o reembolso lleva motivo. Si no fue el cliente, el motivo es
  obligatorio.
- Si el pedido ya fue entregado y pagado, no se cancela: solo se confirma
  entregado y se cierra.

## Sin anticipo: riesgo y control

El default para pedidos normales es **sin anticipo**. Eso facilita la adopción,
pero implica que si el cliente cancela después de que la cocina empezó, el negocio
ya gastó insumos y no tiene dinero retenido.

Control propuesto:

1. Regla de 5 minutos libre.
2. Después de 5 minutos + cocina iniciada: penalización 50%.
3. Sin anticipo, la penalización se registra como **cargo al cliente**.
4. El cliente no puede hacer otro pedido hasta pagar el cargo o que el admin lo
   condone.
5. Después de 2 cargos impagos o 2 no-shows, el cliente requiere anticipo 100% o
   se bloquea.
6. El admin puede activar anticipo por servicio, por cliente o por monto.

## Pickup y delivery

### Pickup

- Sin mínimo de compra (configurable, default $0).
- Slots propios, con capacidad mayor que delivery (ej. cada 15 min, capacidad 10).
- El cliente elige hora de recogida o “lo antes posible” si la calculadora lo
  permite.
- El pedido pide y guarda la hora de recogida y se la pasa al operador.
- Sin envío ni radio.
- Aplica la misma cotización y reglas de cancelación.

### Delivery

- Mínimo configurable.
- Envío fijo o gratis desde cierto monto.
- Radio y centro configurables.
- Slots propios (ej. cada 30 min, capacidad 6).
- El cliente ingresa dirección y, si se puede, coordenadas; el servidor valida el
  radio.
- El repartidor cobra el saldo con PEY o efectivo y marca entregado.

## Límites

- Por cliente: 2 pedidos activos y 3 por día (configurable).
- Eventos: 1 activo por cliente (configurable).
- La capacidad por slot es del negocio, no del cliente.
- El admin puede autorizar excepciones.

## Inventario y disponibilidad

Fase 1:

- Al confirmar, checar stock/receta y avisar a cocina si hay que producir.
- El operador puede quitar items sin disponibilidad antes de cotizar.
- No se descuenta inventario hasta entregar.
- El cliente ve “sujeto a disponibilidad”; la cotización confirma.

Fase 2:

- Reserva suave de producto terminado (`reservedMilli`) para no sobrevender.
- Liberar reserva al cancelar.
- Planeación de producción por slot.

## Pantallas

- **Cliente:** menú, carrito, checkout, tiempo estimado, estado del pedido, pagos,
  cancelar, historial.
- **Pedidos (operador):** solicitudes, cotizaciones, cocina, listos, en camino,
  entregados, cancelados. Tarjeta con items, tiempo, dirección, pagos y acciones.
- **Repartidor:** solo pedidos asignados/listos; link de saldo; entregado/no-show.
- **Admin:** configuración de servicios, reglas, slots, radios, comisiones,
  límites, roles, sonido.
- **Cocina:** pedidos confirmados, en cocina, listos; producción.

## Sonido y notificaciones

- Sonido en la app para nueva solicitud/pedido.
- Botón “Activar sonido” (el navegador exige un gesto).
- Polling cada 5-10 s o SSE; comparar IDs para no repetir el sonido.
- Badge visual y notificación Telegram como respaldo (fase 2).
- El operador puede silenciar por turno.

## Modelo de datos propuesto

- `Order`: número, cliente, servicio, estado, fulfillment, fecha/hora, dirección,
  lat/lng, distancia, subtotal, envío, descuento, total, anticipo, saldo, notas,
  `saleId`, timestamps de estados.
- `OrderLine`: producto, cantidad, precio, costo, notas/modificadores.
- `OrderPayment`: tipo (`DEPOSIT`/`BALANCE`/`PENALTY`/`REFUND`), método, monto,
  comisión PEY, estado, referencia, fecha, actor.
- `OrderEvent`: historial de estados y actores.
- `OrderCancellation`: actor, motivo, regla aplicada, montos reembolsados,
  acreditados, retenidos y cargados.
- `CustomerCharge`: cargos por penalización sin anticipo; estado y bloqueo.
- `ServiceType` / `OrderSettings`: anticipo, etapas, mínimos, envío, slots,
  capacidad, lead time, radio, comisión PEY, límites, sonido.
- `CancellationRule`: reglas configurables.
- `CustomerAddress` (opcional).

Cuentas nuevas:

- `2110 Anticipos de clientes` (pasivo).
- `2115 PEY comisión por pagar` (pasivo) o cuenta de clearing.
- `1120 Caja de reparto` (activo, opcional).
- `4400 Ingresos por cancelación` (ingreso, opcional).
- `source_type` nuevo: `ORDER` / `ORDER_PAYMENT`.

## Configuración default para la casa de las papas

| Regla | Default |
|---|---|
| Pedido normal: anticipo | 0% |
| Evento: anticipo | 30% aceptación / 30% 7 días antes / 40% entrega |
| Pickup: mínimo | $0 |
| Delivery: mínimo | $100 |
| Envío | $20; gratis desde $300 |
| Slots delivery | 30 min, capacidad 6 |
| Slots pickup | 15 min, capacidad 10 |
| Lead time | 30 min |
| Cancelación cliente | 5 min libre; después 50% si cocina empezó |
| Cancelación negocio | Reembolso 100% default; admin decide |
| No-show | 50% penalización / 50% saldo a favor |
| Límites cliente | 2 activos / 3 por día |
| Pago para cocina | Normal: total; Evento: anticipo |
| Retención de hora | 5 min |
| Comisión PEY | Link: la que cobre PEY (aprox. $2.50); QR: $0 |
| Sonido | Solo app |

## Beta CiGo y testers

- El checkout muestra la credencial CiGo/Aura junto al resumen de cobro, no en
  los datos de contacto.
- Quien aún no tiene credencial puede unirse a la beta desde el checkout.
- La lista de interés guarda nombre, correo, WhatsApp y consentimiento
  explícito por canal (`BetaInterest`).
- El consentimiento cubre avisos de la beta, además de los avisos del pedido;
  se versiona con `consentVersion`.
- Administración → Clientes muestra la lista y permite copiarla como CSV.
- A futuro, la credencial verificable de CiGo preservará el precio de ruta en
  pedidos en línea.

## Acceso con Google en móvil

- En navegadores dentro de WhatsApp, Instagram u otras apps se muestra un aviso
  para abrir la página en Chrome o Safari; Google no permite el acceso ahí.
- Para móviles se puede activar el modo redirección de Google, más estable que
  la ventana emergente. Requiere registrar estas URLs como **Authorized redirect
  URIs** en el cliente OAuth de Google Cloud:
  - `https://comida.peranto.app/api/auth/google/redirect`
  - `https://ensayo.example.com/api/auth/google/redirect`
- Después de registrarlas, activar `GOOGLE_REDIRECT_LOGIN=1` y redeploy.
- Sin ese registro, el modo redirección falla con `redirect_uri_mismatch`.

## Nombre y metadata

- El título de la página y la meta descripción se toman del nombre configurado
  en **Administración**. El servidor los inyecta en el HTML inicial y el cliente
  los actualiza al cargar.
- Los enlaces de WhatsApp de **Pedidos** abren el chat con un mensaje
  prellenado, incluyendo el nombre del puesto.

## Acciones de Telegram

- Cada aviso de pedido incluye botones:
  - **Contactar**: abre WhatsApp con el cliente y mensaje prellenado.
  - **Seguimiento**: abre el panel de Pedidos.
  - **Cerrar aviso**: quita los botones del mensaje y marca el aviso como
    atendido.
- El botón **Activar botones en Telegram** en Administración → Configuración
  registra el webhook del bot para recibir esos clics.

## Mínimo de entrega sugerido

- En **Pedidos → Configuración**, cada servicio puede marcar
  **Mínimo de entrega sugerido**.
- Activo: el cliente puede pedir menos del mínimo; se le avisa y el pedido
  llega marcado en Pedidos y en la cotización para que el operador decida.
- Apagado: el mínimo se bloquea como regla dura, en el cliente y en el servidor.

## Estado de la tienda en línea

- En **Pedidos** aparece un recuadro con el estado:
  - **Activa** o **Inactiva**.
  - Si hay horario: **Abierta ahora** o **Cerrada por horario**, con la próxima
    apertura.
- El botón **Activar tienda / Desactivar tienda** cambia
  `orderEnabled` sin entrar a toda la configuración.
- Al desactivarla, `/pedir` deja de aceptar pedidos nuevos.
- Pueden hacerlo **ADMIN** y **PEDIDOS**.

## Horario de la tienda en línea

- En **Pedidos → Configuración** se activa **Usar horario** y se configuran
  días y horas, con varios lapsos por día.
- Si el horario está apagado, la tienda acepta pedidos 24/7.
- Con horario activo, solo se aceptan pedidos mientras la tienda está abierta
  y la hora prometida debe caer dentro de un lapso abierto.
- La hora debe respetar los lapsos de recoger/entrega configurados en cada
  servicio.
- El cliente ve un aviso de tienda cerrada y la próxima apertura.

## Caja y movimientos fuera de turno

- Los cobros en efectivo de pedidos en línea se asignan al turno abierto del
  cajero que cobra.
- Si no hay turno abierto, el movimiento queda fuera de turno y se muestra en
  **Caja** como **“Efectivo fuera de turno hoy”**, con su lista de movimientos.
- Al abrir o cerrar turno se debe tomar en cuenta ese efectivo para el fondo o
  el conteo, porque no está incluido en el esperado del turno.

## Confirmación y cobro en efectivo

- Un pedido cotizado puede confirmarse desde **Pedidos → Confirmar**.
- Si se cobra en efectivo el monto requerido de un pedido cotizado, pasa
  automáticamente a **Confirmado** y ya se puede mandar a cocina.
- El pago en efectivo se registra en Caja contra Anticipos de clientes; al
  entregar/recoger se reconoce la venta y se limpia el anticipo.

## Gracias, reseñas y apodo

- Al entregar o recoger un pedido aparece **Agradecer por WhatsApp** con un
  mensaje que incluye el link directo a la reseña del pedido.
- El link abre `/pedir?order=...` y muestra el ticket con las estrellas para
  calificar cada producto.
- El cliente puede definir un **apodo público** en su perfil. Se usa en las
  reseñas en lugar de su nombre; si no lo define, se usa el primer nombre.

## GPS y contacto por WhatsApp

- Al crear un pedido de entrega se guarda la ubicación del dispositivo, su
  precisión y la distancia entre esa ubicación y la dirección del pedido.
- Si el GPS está a más de 300 m de la dirección, **Pedidos** muestra un aviso
  y un botón **Contactar por WhatsApp** con un mensaje que pide confirmar la
  dirección.
- La notificación de Telegram también incluye la distancia y el enlace de
  WhatsApp cuando hay discrepancia.
- El operador siempre puede abrir el WhatsApp del cliente desde la tarjeta del
  pedido.

## Cotización y envío

- Al cotizar un pedido de entrega, el operador puede ajustar el **Envío** o
  pulsar **Quitar envío** para dejarlo en cero.
- El total que acepta el cliente se recalcula con ese ajuste.

## Dirección con link de Maps

- En el checkout se puede pegar un link de Google Maps o Apple Maps.
- La app extrae coordenadas y dirección del link.
- Si el link no trae coordenadas, se usa el GPS del dispositivo y la dirección
  del link.
- Luego se compara la ubicación del link con el GPS y se avisa si están lejos.
- El servidor sigue validando que el punto esté dentro de la zona de entrega.
- En **Pedidos** el operador ve dirección, distancia y mapa antes de aceptar.

## Visibilidad de productos

- Cada producto tiene **Visible en menú**. Si se apaga, el producto sigue
  disponible en el punto de venta, pero no aparece en el menú público ni en
  `/pedir`, y el servidor rechaza pedidos en línea de ese producto.
- Útil para precios de mostrador que no deben publicarse, como la Papa
  Estudiante.

## Acceso con CiGo

- El navegador crea un reto y muestra el QR.
- CiGo lo escanea y firma; la página del navegador consulta el reto cada dos
  segundos y entra sola cuando CiGo termina.
- En Android aparece el botón **Abrir CiGo**; en computadora se escanea el QR
  con la app CiGo.
- La cámara para leer el código de respuesta se abre directo al pulsar el
  botón.

## Precios con credencial

- Un producto puede tener uno o varios **precios con credencial**.
- En **Inventario → Catálogo → Ficha** se elige la credencial (por ejemplo
  CiGo Member), el precio y una etiqueta.
- El menú muestra el precio especial como precio de la beta; si el cliente
  tiene la credencial activa, ese es el precio que paga.
- El servidor valida la credencial al crear o cotizar el pedido; no confía en
  el precio que manda el navegador.
- Los clientes sin credencial ven el precio normal y un llamado a unirse a la
  beta.
- El login con Google aparece primero como acceso fácil; CiGo/Aura quedan como
  vinculación de credencial.

## Reseñas de productos

- Solo el cliente que pidió puede calificar un producto de un pedido
  **entregado, recogido o cerrado**.
- Cada producto del pedido se califica una vez con 1 a 5 estrellas y un
  comentario opcional; se puede editar después.
- Las reseñas publicadas muestran solo el primer nombre del cliente.
- El promedio y el número de reseñas aparecen en el menú público y en `/pedir`.
- **Administración → Reseñas** permite ocultar, volver a publicar o eliminar
  reseñas.
- La descripción de un producto admite hasta 2000 caracteres.

## Menú: orden y temporada

- Cada producto tiene un `sortOrder`; el número menor aparece primero.
- En **Inventario → Catálogo** hay un botón **Ordenar menú** para subir o bajar
  productos y guardar el orden. También se puede editar el campo
  **Orden en el menú** en la ficha del producto.
- El interruptor **De temporada** muestra la etiqueta «De temporada» en el menú
  público, en la ficha del producto y en `/pedir`.
- Los productos inactivos conservan su lugar en el orden, pero no se muestran.

## WhatsApp de apoyo

- El pedido en línea se hace en `https://comida.peranto.app/pedir` y requiere
  cuenta (CiGo, Aura, Google o correo).
- WhatsApp no es el canal principal de pedidos: sirve para dudas, problemas
  para entrar, direcciones, estado del pedido o pedidos especiales.
- No conviene tomar pedidos por WhatsApp porque se saltan la validación de
  zona, el pago y el seguimiento.
- Respuesta sugerida: “¡Hola! Para pedir entra a
  https://comida.peranto.app/pedir, crea tu cuenta o usa Google/CiGo/Aura. Ahí
  eliges, ves el total y pagas. Si tienes problema, dime y te ayudo.”

## Versión visible

- La barra lateral de administración y el menú público muestran versión y
  commit corto del build (`v0.1.0 · <commit>`), inyectados por Vite.

## Fases

### Fase 1

- Modelo `Order` y configuración por servicio.
- Cotización y revisión manual.
- Pickup/delivery, radio, slots.
- Sin anticipo default; anticipo opcional.
- Evento con anticipo simple o por etapas.
- Reglas de cancelación configurables (5 min / 50%).
- Cargo al cliente por penalización sin anticipo.
- Panel de pedidos con sonido.
- PEY con metadata `orderId`, `customerId`, `paymentType`, QR CoDi y link;
  el monto base se envía sin duplicar la comisión.
- Contabilidad de anticipos y venta al entregar.
- Roles PEDIDOS, REPARTIDOR, HORNO, CAJERO, ADMIN.
- Historial del cliente.

### Fase 2

- Etapas de evento completas y contrato.
- Reserva de inventario/producción.
- Asignación de repartidores y rutas.
- Notificaciones al cliente (email/WhatsApp).
- Direcciones guardadas, reembolsos automáticos.
- Lealtad en pedidos en línea.
- Reportes de pedidos, cancelaciones y comisiones.

## Decisiones abiertas

1. Confirmar default de evento: 30/30/40.
2. Confirmar que la penalización sin anticipo se cobra como cargo al cliente +
   bloqueo hasta pagar/condonar.
3. Confirmar si la comisión PEY aplica también a la penalización.
4. Google Client ID para login de clientes.
