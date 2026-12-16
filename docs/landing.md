# Landing pública — Comida por Peranto

Landing de marketing del proyecto. Vive en `web/public/landing/` y se sirve como
archivo estático en `/landing/` (Vite lo copia a `web/dist/landing/` durante
`npm run build:web`).

## Archivos

| Archivo | Uso |
| --- | --- |
| `index.html` | Contenido y estructura de la página |
| `styles.css` | Sistema visual, responsive y animaciones |
| `app.js` | Navegación móvil, tabs accesibles, QR decorativo, copiar comandos y FAQ |
| `init.js` | Activa la clase `js` antes del primer pintado, sin scripts inline |
| `assets/favicon.svg` | Ícono del sitio |
| `assets/og.png` | Imagen para compartir en redes |
| `assets/screens/` | Carpeta para capturas reales del producto (ver su README) |

## Verla en local

Con el servidor de desarrollo de la app:

```bash
npm run dev
```

Abre <http://localhost:5173/landing/>.

También se puede servir sola, sin levantar la API:

```bash
python3 -m http.server 4173 --directory web/public/landing
```

Abre <http://localhost:4173>.

## Publicarla

`npm run build:web` genera `web/dist/landing/`. El servidor Hono sirve ese
directorio antes del fallback de la SPA, así que en producción queda en:

```text
https://comida.peranto.app/landing/
```

Si actualizas `styles.css`, `app.js` o `init.js`, cambia el sufijo `?v=` en
`index.html` para invalidar la caché de Cloudflare. Las fuentes y la imagen OG
pueden conservar su URL.

El menú público y la pantalla de acceso enlazan a esa ruta. Si cambias el
dominio, actualiza también `og:image`, `twitter:image` y `canonical` en
`index.html`.

En desarrollo, la raíz del dominio configurado en `PUBLIC_ORIGIN` (hoy
`https://ensayo-comida.peranto.app`) redirige a `/landing/`. La app sigue
disponible en `/login`, `/menu`, `/pedir` y `/pedidos`. Producción conserva la
portada operativa en `/`.

Los activos usan rutas absolutas `/landing/...` y el servidor redirige
`/landing` a `/landing/`. Así Safari y los navegadores móviles no intentan
resolver el CSS contra la raíz del dominio cuando falta la barra final.

```text
https://ensayo-comida.peranto.app/          → /landing/
https://ensayo-comida.peranto.app/landing/  → landing
https://ensayo-comida.peranto.app/menu      → menú de desarrollo
```

## Contenido

- **Hero:** propuesta de valor, CoDi PEY, identidad Peranto y código abierto.
- **Origen:** Hackatón México y el emprendimiento familiar de papas al horno.
- **Producto:** proyecciones, inventario/merma, contabilidad, POS CoDi, tienda,
  menú digital, clientes/compliance y roles.
- **Cobros:** flujo de cuatro pasos del QR CoDi al asiento contable.
- **Identidad:** credenciales con vigencia, inicio de sesión con un toque y
  pseudo-anonimato con `did:peranto`. Se explica que el protocolo es opcional:
  solo hace falta para membresías, puntos de lealtad y promociones verificables.
  Incluye un manifiesto sobre soberanía tecnológica, identidad como derecho
  humano y digital, y responsabilidad compartida frente a oligopolios.
- **Ecosistema:** enlaces de referencia a CiGo y Aura Wallet, marcados como
  implementaciones externas opcionales.
- **Administración:** API keys de PEY CoDi, Google Auth, Telegram y Resend.
- **Agentes:** ejemplo de operación con agente y comandos del proyecto.
- **Open source:** instalación con Docker, stack y enlaces al repositorio en la
  rama `hackathon-pey`, que queda congelada como entrega del hackatón; el
  desarrollo continúa en `main`.
- **Preguntas:** límites, datos, respaldos de pago y uso general.

## Notas de diseño

- Tipografía: Fraunces para display, Plus Jakarta Sans para texto e IBM Plex
  Mono para datos técnicos. Las fuentes se sirven localmente desde
  `assets/fonts/`, sin depender de Google Fonts en tiempo de ejecución.
- Paleta: papel, pino, cobre y musgo (`--paper`, `--pine`, `--copper`, `--moss`).
- Los mockups (tablero, QR, credencial y panel de administración) son HTML/CSS;
  no dependen de capturas ni de la API.
- Las llaves que aparecen en el panel son demostrativas. No hay secretos reales
  en el repositorio.
- La página respeta `prefers-reduced-motion` y usa tabs, `details` y foco
  visible para navegación con teclado.
