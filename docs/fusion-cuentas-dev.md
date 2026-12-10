# Fusión de cuentas · pruebas en desarrollo

> **Solo desarrollo.** Esta función todavía no está desplegada en producción.
> No reconstruyas ni reinicies el contenedor de producción para probarla.

Servicios de desarrollo:

- API: `http://127.0.0.1:8787`
- Interfaz: `http://127.0.0.1:5173`
- Admin: `admin@elirlandes.mx` / `Irlandes.2026`

## Preparar los datos de prueba

```sh
npm run dev:merge-fixtures
```

El comando crea dos pares de cuentas y muestra sus contraseñas. Se puede
volver a ejecutar cuantas veces haga falta: reemplaza los pares anteriores,
borra sus pedidos y direcciones y deja las ventas sin cliente para no mover
la contabilidad.

### Par A · autoservicio con correo y contraseña

| Papel | Correo | Contraseña | Historial |
| --- | --- | --- | --- |
| **Conserva** | `fusion.a@peranto.test` | `Fusion.A.2026` | 1 pedido cerrado con reseña, 1 dirección, 1 estrella |
| **Se integra** | `fusion.b@peranto.test` | `Fusion.B.2026` | 2 pedidos (1 en curso), 1 reseña, 1 dirección, 1 compra de 2 estrellas, DID y credencial |

### Par B · asistido desde administración

| Papel | Correo | Contraseña | Historial |
| --- | --- | --- | --- |
| **Conserva** | `fusion.c@peranto.test` | `Fusion.C.2026` | 1 pedido cerrado con reseña, 1 dirección, 1 estrella |
| **Se integra** | `fusion.d@peranto.test` | `Fusion.D.2026` | 1 pedido cerrado con reseña, 1 dirección, 1 compra de 2 estrellas |

## Flujo 1 · autoservicio

1. Entra a `http://127.0.0.1:5173` con `fusion.a@peranto.test` / `Fusion.A.2026`.
2. Abre tu perfil y entra a **Accesos y seguridad**.
3. En **Unificar otra cuenta**, elige **Usar correo y contraseña de la otra cuenta**.
4. Escribe `fusion.b@peranto.test` / `Fusion.B.2026` y pulsa **Comprobar cuenta**.
5. Revisa el resumen:
   - 2 pedidos de la otra cuenta, 1 en curso.
   - 1 compra en puesto con 2 estrellas y 1 reseña.
   - Lealtad del mes: **2 estrellas** (el mayor saldo, no 3).
   - Se integra el DID de la otra cuenta.
   - La contraseña de la otra cuenta se retira (`Contraseña` en “se retiran”).
6. Escribe `FUSIONAR` y confirma.
7. Verifica que tu perfil ahora muestra los pedidos, la reseña, la dirección y el DID de la cuenta integrada.
8. Cierra sesión e intenta entrar con `fusion.b@peranto.test`: ya no debe permitir el acceso.

## Flujo 2 · administración (CRM)

1. Entra al panel con `admin@elirlandes.mx` / `Irlandes.2026`.
2. Abre **CRM** y selecciona a **Cliente Fusión C** (`fusion.c@peranto.test`).
3. En la ficha aparece **Unificar otra cuenta**.
4. Elige a **Cliente Fusión D**, pulsa **Ver resumen** y revisa: 1 pedido, 1 compra de 2 estrellas, 1 reseña y 1 dirección.
5. Escribe `FUSIONAR` y confirma.
6. Verifica que **Cliente Fusión D** desaparece de la lista de clientes y que C conserva su historial.

## Flujo 3 · comprobación con Google (opcional)

En **Unificar otra cuenta**, usa el botón de Google con la cuenta que ya tengas
vinculada aquí. El resumen mostrará esa cuenta como la que se integra. **Ver el
resumen no cambia nada**; solo al escribir `FUSIONAR` se mueve el historial y
el acceso de Google a la cuenta que conservas.

## Flujo 4 · comprobación con Aura/DID (opcional)

En **Unificar otra cuenta**, pulsa **Probar con Aura** y firma con tu DID de
desarrollo. La cuenta con ese DID se propone como la que se integra. Igual que
con Google, el resumen es solo lectura hasta que escribas `FUSIONAR`.

Si Aura muestra **“Aura está bloqueada”**:

1. Introduce tu contraseña en esa misma ventana de Aura.
2. Después de desbloquear, pulsa **Aprobar** en la pantalla de autorización del
   sitio. No basta con desbloquear el vault: la primera vez hay que autorizar
   `ensayo-comida.peranto.app`.
3. Si no aparece la ventana, haz clic en el icono de Aura en la barra del
   navegador. La app espera hasta 90 segundos y reintenta sola.

Puedes revisar o revocar el sitio en Aura → **Ajustes → Sitios de confianza**.

> **No uses “Vincular con Aura” para esto.** Ese botón agrega un DID que todavía
> no tiene cuenta. Si el DID ya pertenece a otra cuenta, el sistema te manda a
> **Unificar otra cuenta**, que es el flujo correcto para combinar historial.

> Si confirmas con tu DID o tu Google reales, esa identidad se mueve a la cuenta
> de prueba que estés usando. Es desarrollo, pero avísame para dejar los datos
> como estaban.

## Qué debe cumplirse siempre

- La cuenta que conservas mantiene su acceso; la otra queda suspendida y ya no
  puede entrar, ni con contraseña, ni con Google, ni con DID.
- Los pedidos, compras, reseñas, direcciones, cargos, credenciales y sesiones de
  la cuenta integrada pasan a la que conserva.
- Se conservan por separado el nombre de Google y el nombre de Aura/DID. El
  **nombre visible** (`displayName`) sigue siendo el de la cuenta y el que se usa
  para contactar; entrar con Aura ya no lo sobrescribe.
- La lealtad del mes en curso queda en el **mayor saldo**, nunca en la suma. Los
  meses anteriores conservan su historial.
- Si cualquiera de las dos cuentas se dio de baja de marketing, la cuenta
  unificada respeta la baja y borra los datos de contacto de marketing.
- El DID y las credenciales que no se pueden mover se revocan y se desvinculan.
- La operación queda en auditoría (`account.merge` o `account.merge.admin`).
