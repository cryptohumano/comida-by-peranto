# Tablero de estadísticas

Ruta: `/estadisticas` · API: `GET /api/stats?from=YYYY-MM-DD&to=YYYY-MM-DD`

## Acceso

- **Producción:** exige sesión con DID de un puesto de plataforma (administración,
  contabilidad, operación, caja o auditoría).
- **Desarrollo/ensayo:** además se puede abrir con la cuenta de administración y
  contraseña para probar cambios sin DID.

## Periodos

- Atajos: Hoy, Ayer, Últimos 7 días, Este mes, Mes anterior.
- Fechas personalizadas: desde/hasta, máximo 366 días.
- La comparación usa el mismo número de días inmediatamente anteriores al rango
  elegido. Por ejemplo, del 1 al 10 de diciembre se compara con el 21 al 30 de
  noviembre.

## Qué significa cada cifra

- **Ventas cobradas:** suma de tickets pagados del periodo. No incluye pedidos
  pendientes ni cotizaciones.
- **Tickets:** número de ventas cobradas.
- **Ticket promedio:** ventas cobradas ÷ tickets.
- **Piezas vendidas:** unidades de producto vendidas en el periodo.
- **Margen bruto:** ventas cobradas menos el costo de lo vendido.
- **Utilidad neta:** margen bruto menos merma, gastos, comisiones, depreciación
  y ajustes, más otros ingresos.
- **Merma:** costo del producto registrado como pérdida.
- **Producción:** piezas horneadas en el periodo.
- **Clientes nuevos:** cuentas de cliente creadas en el periodo.
- **Cómo se cobró:** reparto de las ventas por efectivo, tarjeta o transferencia.
- **De dónde vino:** reparto por puesto, domicilio o Uber Eats.
- **Lo que más se vendió:** top 10 por ventas del periodo; el margen solo se
  muestra a administración, contabilidad y auditoría.
- **Ahora en el puesto:** saldos de caja/reserva, personal y clientes actuales.
  No cambia al elegir otro periodo.

## Vista por día

- La gráfica permite alternar entre ventas, tickets y margen bruto.
- La tabla muestra cada día con ventas, tickets, ticket promedio, piezas, merma
  y margen bruto.
- Se pueden ocultar los días sin movimiento.
- Al hacer clic en una barra o en el nombre del día, el tablero se enfoca en ese
  día; después se puede volver con cualquiera de los atajos de periodo.

## Notas

- Los márgenes y la utilidad neta solo se incluyen para roles con permiso de
  utilidad (`ADMIN`, `CONTADOR`, `AUDITOR`). Los demás roles ven ventas,
  producción, merma, formas de pago y productos.
- Los importes están en pesos mexicanos y los días se calculan con la zona
  horaria de Ciudad de México.
