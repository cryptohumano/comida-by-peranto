# Comida by Peranto

Puesto de papas al horno (antes “El Irlandés”). El servicio lleva la producción, la compra de insumos, la caja, la merma y la contabilidad en partida doble.

La interfaz es Vite + React. La API es Hono. Los datos viven en Postgres con Prisma 8. Todo el stack es de código abierto.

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

Si la cartera no está, el correo y la contraseña siguen abriendo la sesión. Desde Administración se puede firmar y vincular el DID de quien ya entró.

Para que Aura confíe en el origen hace falta `/.well-known/did-configuration.json`:

```bash
npm run did:config
```

Eso usa el SDK de `dids-vc-ecotesting` y escribe la llave de servicio solo en `.env`.

El archivo incluye siempre `https://comida.peranto.app`, el dominio de Railway y `localhost:5173`. Para probar en otro origen (por ejemplo el túnel de ensayo o la API local), agrégalo antes de generar:

```bash
LINK_ORIGINS="https://ensayo.example.com,http://localhost:8788" npm run did:config
```

Después de regenerar, reconstruye la imagen de producción para que el contenedor sirva el archivo nuevo:

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml build app
docker compose --env-file .env.production -f docker-compose.prod.yml up -d app
```

Si Aura dice `credentialSubject.origin does not match page origin`, verifica que el origen que aparece en la barra del navegador esté en la lista y que el sitio sirva la versión nueva del archivo.

## Libros

Cada compra recibida, lote, venta, cancelación, merma, pago a proveedores y diferencia de caja publica un asiento. Cargo y abono tienen que coincidir; la base también lo exige en cada línea. `npm run smoke` recorre un lote, una venta y una merma y comprueba que la balanza cierre.

## Permisos

| Puesto | Puede |
| --- | --- |
| Administración | Todo, incluido el catálogo y las personas |
| Contabilidad | Compras, libros, cancelar ventas, auditoría |
| Horno | Producir, merma y existencias |
| Caja | Turno, punto de venta y existencias |
