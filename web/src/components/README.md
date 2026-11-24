# Kit UI (staff)

Convenciones para pantallas operativas en móvil:

- **Una acción principal** por vista; historial en lista scroll, no bloques fijos arriba.
- **PageHeader**: `text-2xl`, subtítulo `text-sm`.
- **StatCard**: métricas en `text-2xl` (tablero, finanzas).
- **Segmented** / **ChipRow**: selección horizontal, sin `<select>` en flujos frecuentes.
- **BottomBar**: CTA fijo; el contenedor padre usa `pb-20` para no tapar contenido.
- **Sheet**: confirmaciones y formularios secundarios (sustituye modales altos).
- **ConfirmAction**: acciones destructivas en dos toques.

Importar desde `./components` o `./components/index.ts`.
