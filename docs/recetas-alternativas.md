# Recetas con alternativas (papa blanca o russel)

Una línea de receta puede tener una o varias **alternativas** del mismo tipo de
unidad. Sirve para ingredientes intercambiables, como Papa Blanca y Papa Russel.

## Cómo se configura

1. Catálogo → abre el producto → sección **Receta**.
2. En la línea de Papa Blanca, pulsa **+ Agregar alternativa**.
3. Elige Papa Russel. La cantidad es la misma que la del ingrediente principal.
4. Guarda la receta.

Si quieres que el horno gaste primero Papa Russel, ponla como ingrediente
principal y deja Papa Blanca como alternativa. El costo siempre se calcula con
la opción más cara, sin importar cuál se consuma.

## Cómo se produce

- El horno muestra las opciones de la línea y te deja **elegir cuál usar en ese
  lote**. Por defecto propone la principal o la primera que tenga existencia
  suficiente.
- La opción elegida debe tener existencia suficiente. Si no, puedes cambiarla
  antes de hornear.
- Si la API no recibe una selección, se usa la principal y, si falta, se reparte
  entre las alternativas en orden.

## Costos

- **Costo de receta / margen del catálogo:** usa la opción más cara. Así el
  precio de venta queda protegido aunque a veces se compre la papa en promoción.
- **Costo real de producción y contabilidad:** usa el costo del ingrediente que
  realmente se consumió. Los libros siguen cuadrando y la utilidad refleja el
  ahorro cuando se usa la papa más barata.

## Tamaños y productos

Las alternativas se eligen por producto. Si la Russel es pequeña (~150 g), úsala
como alternativa solo en los productos que sí llevan papa pequeña, por ejemplo
Papa Estudiante. Para Saitama o Ayanami deja la papa grande como principal y no
ofrezcas la Russel, o el horno podría usarla en una pieza que no corresponde.

## Requisitos

- Las alternativas deben ser insumos o productos componente.
- Deben usar la misma unidad que el ingrediente principal (por ejemplo, ambas
  en pieza o ambas en kilo).
- No se puede repetir el mismo ingrediente como principal y alternativa, ni usar
  la misma alternativa en dos líneas de la receta.
