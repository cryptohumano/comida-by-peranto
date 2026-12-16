# Comida by Peranto

Puesto de papas al horno (antes “El Irlandés”). El servicio lleva la producción, la compra de insumos, la caja, la merma y la contabilidad en partida doble.

La interfaz es Vite + React. La API es Hono. Los datos viven en Postgres con Prisma 8. Todo el stack es de código abierto.

> **Documentación de la plataforma:** arquitectura, módulos, pagos con CoDi y
> PEY, y experiencia de seguimiento de pedidos en
> [`docs/plataforma.md`](docs/plataforma.md).
>
> **Landing pública:** la página de presentación vive en `/landing/` y su
> documentación en [`docs/landing.md`](docs/landing.md).
>
> **Rama del hackatón:** [`hackathon-pey`](https://github.com/cryptohumano/comida-by-peranto/tree/hackathon-pey)
> queda congelada como entrega del Hackatón México. El desarrollo y producción
> continúan en `main`.

## Arranque

Postgres ya puede estar corriendo como `el-irlandes-postgres` en el puerto `5440`. Si no:

```bash
docker compose up -d
```

```bash
npm install
npm run seed
npm run dev
```

Abre http://localhost:5173. La API queda en http://127.0.0.1:8787.

El ambiente de desarrollo se distingue con una banda y un encabezado **fucsia**. Producción conserva el color normal, para no confundir las capturas entre entornos.

Contraseña de desarrollo, la misma para las cuatro cuentas: `Irlandes.2026`

| Correo | Puesto |
| --- | --- |
| admin@elirlandes.mx | Administración |
| cuentas@elirlandes.mx | Contabilidad |
| horno@elirlandes.mx | Horno |
| caja@elirlandes.mx | Caja |

## Identidad

El acceso principal sigue `did:peranto`, el protocolo de [dids-vc-ecotesting](https://github.com/cryptohumano/peranto-protocol).

1. El servidor entrega un reto de un solo uso.
2. Aura (o cualquier cartera EIP-1193) firma con la llave controladora del DID el mensaje `el-irlandes.auth.v1`.
3. El servidor recupera la dirección y solo abre sesión si ese DID ya está vinculado a una persona activa.

También se acepta una presentación `peranto_requestCredential` atada al mismo reto. El permiso no sale de la credencial: la credencial demuestra la identidad y el puesto vive en este sistema.

Si la credencial vive en **CiGo**, entra por **«Entrar con CiGo»** y comparte el QR. La opción **«Presentar credencial Member»** es para credenciales guardadas en **Aura**. La app normaliza presentaciones envueltas o sin `challenge`/`proof.message`, pero no convierte una credencial suelta en una presentación firmada.

Si la cartera no está, el correo y la contraseña siguen abriendo la sesión. Desde Administración se puede firmar y vincular el DID de quien ya entró.

Cada persona puede cambiar su contraseña desde **Menú → Cambiar contraseña** (personal) o **Perfil → Cambiar contraseña** (clientes). Quien entró con DID o Google y tiene correo también puede crear ahí una contraseña de respaldo. Al guardarla se cierran las demás sesiones de esa cuenta.

Para que Aura confíe en el origen hace falta `/.well-known/did-configuration.json`:

```bash
npm run did:config
```

Eso usa el SDK de `dids-vc-ecotesting` y escribe la llave de servicio solo en `.env`.

El archivo incluye siempre `https://comida.peranto.app`, el dominio de Railway y `localhost:5173`. Para probar en otro origen (por ejemplo el túnel de ensayo o la API local), agrégalo antes de generar:

```bash
LINK_ORIGINS="https://ensayo.example.com,http://localhost:8788" npm run did:config
```

En desarrollo puedes generar un archivo local que **no se sube a Git** y que solo se sirve cuando `APP_ENV` no es `production`:

```bash
LINK_ORIGINS="http://localhost:8788,http://192.168.1.10:5173" \
DID_CONFIG_OUT=well-known/did-configuration.local.json \
npm run did:config
```

El servidor reordena la credencial que coincide con el origen de la página, así Aura funciona en localhost, en la IP de la LAN o en el túnel de ensayo sin tocar el archivo público.

Después de regenerar, reconstruye la imagen de producción para que el contenedor sirva el archivo nuevo:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml build app
docker compose --env-file .env.production -f docker-compose.prod.yml up -d app
```

Si Aura dice `credentialSubject.origin does not match page origin`, verifica que el origen que aparece en la barra del navegador esté en la lista y que el sitio sirva la versión nueva del archivo.

### Google para clientes

Además de Aura/CiGo, los clientes pueden entrar con Google. Se usa Google Identity Services (ID token), así que solo hace falta el **Client ID** público; no se guarda el secreto.

1. En Google Cloud Console crea un proyecto y configura la pantalla de consentimiento (External, scopes `openid`, `email`, `profile`).
2. Crea un OAuth Client ID de tipo **Web application**.
3. Autoriza los orígenes JavaScript: `https://comida.peranto.app` y `http://localhost:8787`.
4. Copia el Client ID en `.env` y `.env.production`:
   ```bash
   GOOGLE_CLIENT_ID=...apps.googleusercontent.com
   ```
5. Reconstruye y reinicia `app`. El botón **Entrar con Google** aparece en `/login`.

El servidor verifica el ID token contra el Client ID, exige correo verificado y crea o vincula un `Actor` con rol `CLIENTE`. Si el correo ya es de personal, rechaza el acceso. Aura/CiGo siguen siendo el acceso principal; Google es adicional. La vinculación manual se hace en **Perfil → Accesos y seguridad**. Si el correo o el DID ya pertenecen a otra cuenta, el servidor rechaza la vinculación en lugar de fusionar historiales automáticamente.

## Cuenta y privacidad

En **Perfil → Accesos y seguridad** el cliente puede vincular o desvincular Google y su DID, cancelar los avisos de marketing, descargar una copia de sus datos en JSON y eliminar su cuenta. Para desvincular una identidad debe conservar otro método de acceso (contraseña o la otra identidad). Al desvincular el DID se revocan las credenciales activas y se limpian sus datos personales.

La eliminación de cuenta pide escribir `ELIMINAR`, se bloquea si hay un pedido en curso y, al completarse, anonimiza al cliente, borra direcciones, reseñas, lealtad y sesiones, limpia los datos personales de pedidos y credenciales, y conserva solo los importes, asientos contables/fiscales y registros mínimos de seguridad. Los textos publicados están en `/privacidad` y `/terminos`; los pendientes legales se llevan en [`docs/legal/checklist.md`](docs/legal/checklist.md).

## QR de la colonia (zona de entrega a pie)

El QR apunta al menú público (`/`), que ya se sirve por HTTPS. Sin coordenadas configuradas el bloque de entrega no aparece y el menú queda igual.

Configura en `.env` (o `.env.production` en producción):

```bash
DELIVERY_LAT=
DELIVERY_LNG=
DELIVERY_RADIUS_METERS=1000
UBER_EATS_URL=https://www.uber.com/eats/restaurants/ejemplo
ORDER_WHATSAPP_URL=https://wa.me/521234567890?text=Hola
```

> Las coordenadas reales del puesto van solo en `.env` / `.env.production`.
> No las subas al repositorio ni a los ejemplos.

Tienda actual de Uber Eats: `https://www.ubereats.com/mx-en/store/el-irlandes-mx/_VDo1FBVT7Gn8aJC9JMzPg`.

WhatsApp de apoyo del puesto: `https://wa.me/525621208481` (se usa para dudas y soporte, no para tomar pedidos).

Las coordenadas definen el círculo en Leaflet y son lo único necesario para que aparezca el bloque. Las URLs son opcionales: si faltan, el bloque muestra solo **Pedir en línea** y **Pedir para recoger**. La distancia se calcula en el navegador (Haversine); la ubicación del cliente no se guarda.

Dentro de la zona el botón principal es **Pedir en línea**; WhatsApp queda como apoyo al cliente (dudas, problemas para entrar o seguimiento) y solo se muestra cuando `ORDER_WHATSAPP_URL` es real. Los pedidos no se toman por WhatsApp para no saltarse la validación de zona, el pago ni el seguimiento. Fuera de la zona se ofrece Uber Eats (si está configurado) o recoger en el puesto.

La comprobación del navegador es solo orientativa. El servidor vuelve a validar la zona al crear el pedido: exige dirección y coordenadas, y rechaza cualquier punto fuera del radio. En **Pedidos** el operador ve la dirección declarada, la distancia y un enlace al mapa para confirmar que coinciden antes de aceptar. Si no coinciden, puede cancelar.

Genera el PNG para imprimir:

```bash
npm run campaign:qr
# o: npm run campaign:qr -- https://comida.peranto.app/?cmp=otro _local/marketing/qr-otro.png
```

En desarrollo (`APP_ENV=development`), si faltan las URLs se mantiene la comprobación de zona y el bloque se marca «Modo ensayo», pero ya no se muestran enlaces de ejemplo: el botón de pedido en línea sigue activo y los enlaces de WhatsApp/Uber Eats se ocultan hasta configurarlos.

El subdominio `ensayo.example.com` apunta al servidor de desarrollo (`127.0.0.1:8787`); `comida.peranto.app` sigue apuntando al contenedor de producción local (`8788`). Después de cambiar variables hay que reiniciar el servidor y reconstruir el front (`npm run build:web`) para que el menú público incluya el bloque nuevo.

## Tres canales de venta

- **Ruta (locales y estudiantes)**: se cobra al entregar desde Caja; usa `priceCents`.
- **Domicilio en radio**: mismo flujo de Caja, eligiendo «Domicilio en radio»; usa `deliveryPriceCents`.
- **Uber Eats**: se registra en Ventas → «Registrar Uber Eats» (Administración o Contabilidad); usa `uberPriceCents`, no pide turno ni GPS. El asiento es `BANCO` por el neto + `COMISIONES` por la comisión + `VENTAS` por el bruto, más `COGS`/`INV_PT`; la balanza sigue cuadrando.

Los tres precios se editan en Inventario → ficha del producto. Si el precio de un canal queda en 0, se usa el de ruta para no dejar una venta sin precio. En Ventas se ven el canal, la comisión y el neto.

La cuenta `5500 Comisiones de plataformas` la crea `ensureChart()` al arrancar. La migración `20261129T0837_tres_canales_precios` está aplicada en desarrollo y producción.

## Pedidos en línea

El cliente pide desde `/pedir` (o **Menú → Pedir en línea**). El operador revisa y cotiza en `/pedidos`; hasta que el cliente acepta y paga lo requerido, el pedido no pasa a cocina.

- **Pedido normal:** sin anticipo, pero debe pagar el total antes de cocina.
- **Evento:** paga el anticipo configurado antes de cocina.
- **Retención de hora:** al aceptar la cotización se aparta la hora por 5 minutos (configurable). Si no se paga, el pedido pasa a `EXPIRED` y libera la hora; un pago tardío lo reactiva.
- **Pago:** el checkout ofrece QR CoDi (sin comisión) o link para teléfono/tarjeta. PEY suma su propia comisión en el link; el monto base se envía sin duplicarla.
- **Tienda:** el catálogo de `/pedir` usa fotos, descripciones y el precio del canal elegido. El menú público muestra los precios de **ruta, entrega y Uber Eats**.
- **Datos del cliente:** el checkout pide WhatsApp y correo, guarda direcciones alternativas y prioriza las que están dentro de la zona de entrega. Permite vincular Aura o una credencial Member de CiGo cuando la cuenta aún no tiene DID.
- **Telegram:** cada pedido nuevo, cotización, aceptación, pago, cambio de estado, entrega o cancelación manda aviso al bot configurado. La cotización incluye un enlace `wa.me` con el mensaje para que el cliente apruebe en la página.
- **Roles:** `PEDIDOS` (revisión/cotización) y `REPARTIDOR` (entrega). Se asignan en Administración.
- **Configuración:** `/pedidos/config` controla servicios, mínimos, envíos, anticipos, pago para cocina, retención, límites y reglas de cancelación.
- **Cargos por cancelación:** si no hay anticipo y aplica penalización, queda un cargo pendiente que bloquea nuevos pedidos hasta pagarlo o condonarlo.

El diseño completo está en [`docs/orders.md`](docs/orders.md). Las migraciones de pedidos son `20261204T1038_pedidos_fase1`, `20261204T1042_pedidos_roles`, `20261204T1131_pedidos_pago_cocina` y `20261207T0438_cliente_checkout`.

## Activos fijos y recuperación de la inversión

En **Activos** se registra el equipo del puesto (horno, freidora, asador, bote tamalero, charola, coladera y otros). El dinero familiar se contabiliza como **capital**, no como deuda: el asiento es `Dr Equipo (1300) / Cr Capital (3100)`. El flete se prorratea entre las líneas, así que la suma de lo capitalizado es exactamente el total pagado.

La pantalla muestra dos indicadores:

- **Recuperación de efectivo (principal):** cuándo la utilidad de efectivo acumulada desde la compra cubre lo invertido. Incluye días estimados y piezas restantes al ritmo de los últimos 30 días.
- **Equilibrio contable (secundario):** utilidad neta acumulada ya con depreciación. La depreciación es línea recta, mensual e idempotente; se cierra con «Cerrar depreciación del mes» y publica `Dr Depreciación (5600) / Cr Depreciación acumulada (1310)`.

`ensureChart()` crea las cuentas `1300 Equipo y mobiliario`, `1310 Depreciación acumulada` y `5600 Depreciación de equipo` al arrancar. Las migraciones `20261130T1412_activos_fijos` y `20261130T1420_activos_asiento_compartido` están aplicadas en desarrollo y producción. Los activos también entran en respaldo, restauración y borrado del taller.

## Caja de cambio y reserva de insumos

La caja se divide en dos cuentas:

- `1100 Caja de cambio`: el efectivo del mostrador para dar cambio. El turno abre y cierra solo con esta cuenta; el objetivo es mantener `$300` o menos.
- `1115 Reserva de insumos`: el efectivo aparte para comprar insumos. No se cuenta en el turno.

Al abrir turno se declara el fondo de cambio, no todo el efectivo. Al cerrar, el esperado es `fondo inicial + ventas en efectivo - salidas en efectivo`; si sobra, se dejan `$300` en la caja de cambio y el excedente se mueve a la reserva con **Mover a reserva de insumos**. Los pagos de compras pueden salir de la reserva (`payWith: RESERVA`), y así no afectan el corte del turno.

`ensureChart()` crea `1115 Reserva de insumos`. La migración `20261203T0230_reserva_pay_with` agrega `RESERVA` como forma de pago.

## Utilidades: qué significa cada número

Todos los reportes salen del mismo motor (`profitReport`). Para que no se confundan:

- **Utilidad neta (devengada):** ventas netas − costo de ventas − merma − gastos del puesto − faltante de caja − comisiones de plataformas − ajuste de inventario − depreciación + sobrante de caja + otros ingresos + ingresos por cancelación.
- **Utilidad de efectivo:** ventas cobradas − insumos pagados − gastos del puesto − faltante − comisiones + sobrante + otros ingresos. Excluye lo que no es efectivo: merma, depreciación, ajuste de inventario y cancelaciones retenidas.
- **Utilidad neta acumulada generada:** suma de la utilidad neta desde la primera operación. Es la que usa Activos para el equilibrio contable y Metas para la recuperación de capital.
- **Utilidad retenida:** utilidad neta generada − retiros. Es la que queda dentro del negocio y la que usa el avance de capital en Metas.
- **Utilidad mensual estimada en Metas:** la utilidad neta del periodo llevada a 30 días. La versión **base** excluye los gastos de una vez; la **conservadora** los incluye mensualizados.

Ganancias muestra el desglose completo y una conciliación contra los libros. Metas muestra la conciliación entre utilidad del periodo, equivalente mensual, utilidad base/conservadora, utilidad generada y utilidad retenida. Finanzas muestra la utilidad neta acumulada, los retiros y lo que realmente se puede retirar sin bajar del colchón.

## Retiro de utilidad acumulada

En **Finanzas** se muestra la **utilidad disponible para retirar**: la utilidad neta acumulada menos los retiros ya registrados, topada por el efectivo disponible.

El botón **Retirar** sugiere el menor entre la utilidad acumulada pendiente y el **efectivo total menos el colchón de `$300`** de la caja de cambio. El monto se puede ajustar a la baja y se elige si sale de la reserva de insumos o de la caja de cambio; si sale de la caja de cambio, deben quedar al menos `$300`. La tarjeta muestra también la caja de cambio, la reserva, el colchón, el inventario y la **cobertura de insumos**: días de inventario al ritmo de costo de ventas más merma de los últimos 30 días, con aviso cuando quedan menos de 7 días. El modal muestra la utilidad de efectivo como referencia: si es negativa pero la utilidad neta es positiva, la ganancia está en inventario y solo se puede retirar el efectivo disponible.

El retiro publica `Dr Retiros de utilidad (3200) / Cr Reserva de insumos (1115)` o `Cr Caja de cambio (1100)`. No es un gasto: no vuelve a bajar la utilidad del reporte ni el payback, y no toca el capital invertido. Como la cuenta 3200 acumula todos los retiros, se descuentan del histórico para no retirar dos veces la misma ganancia. Si se necesita sacar más que la utilidad acumulada (recuperar capital), se usa **Sacar dinero**, que publica `Dr Capital (3100) / Cr Caja de cambio (1100)`.

`ensureChart()` crea las cuentas `1115 Reserva de insumos` y `3200 Retiros de utilidad` al arrancar.

## Libros

Cada compra recibida, lote, venta, cancelación, merma, pago a proveedores y diferencia de caja publica un asiento. Cargo y abono tienen que coincidir; la base también lo exige en cada línea. `npm run smoke` recorre un lote, una venta y una merma y comprueba que la balanza cierre.

## Permisos

| Puesto | Puede |
| --- | --- |
| Administración | Todo, incluido el catálogo y las personas |
| Contabilidad | Compras, libros, cancelar ventas, auditoría |
| Horno | Producir, merma y existencias |
| Caja | Turno, punto de venta y existencias |
