# EQ-147 · HU10-2 — Prototipo del Centro de Conocimiento

Base: Figma (ocho capturas proporcionadas por el equipo), EQ-146 y semilla EQ-148, commit ac86eae. Prototipo independiente: no cambia frontend productivo, servicios ni base de datos. Validación del PO pendiente; EQ-146 constituye la línea base operativa del equipo.

## Ejecución

Desde la raíz de SIRA, con Node.js 20 o superior:

```bash
node prototipos/centro-conocimiento/servidor.js
```

Abrir http://localhost:8003. No requiere Docker ni dependencias adicionales. Ctrl+C detiene el servidor. Si el puerto está ocupado, `PORT=8004 node prototipos/centro-conocimiento/servidor.js` (WSL).

## Recorrido de validación

| Paso | Acción | Resultado esperado |
|---|---|---|
| 1 | Abrir Preparatorias | 12 planteles, 10 por página, tres columnas en escritorio. |
| 2 | Filtrar por semáforo o buscar por alias, CCT o nombre | Tarjetas correspondientes; el filtro por semáforo considera los aspirantes asociados. Limpiar filtro recupera los resultados. |
| 3 | Avanzar y retroceder | Segunda página con dos planteles; contador consistente. |
| 4 | Agregar preparatoria | Registro deshabilitado hasta completar alias y nombre; CCT opcional. |
| 5 | Capturar 26DCT0037G en un registro nuevo | Se rechaza por duplicada. Formato inválido también se rechaza. |
| 6 | Cargar PNG/JPG/WebP de hasta 2 MB | Vista previa local; no sube el archivo a ningún servidor. |
| 7 | Guardar sin CCT; abrir botón de documento | Aparece el registro y se abre editor lateral. Número de aspirantes no editable. |
| 8 | Editar instrucciones de los dos tipos de documento y añadir trámite | Se conservan cambios en memoria; trámites independientes. |
| 9 | Cambiar a FAQ | 8 preguntas iniciales, categorías, filtros y búsqueda. |
| 10 | Agregar pregunta | Pregunta, respuesta y categoría. Alcance específico requiere programa o proceso. |
| 11 | Abrir una tarjeta y editar | Guarda cambios; mensaje simulado de actualización HU8. |
| 12 | Eliminar pregunta y cancelar | No se elimina. Confirmar elimina si no es la última de su categoría. |
| 13 | Agregar categoría | Debe incluir al menos una pregunta válida; añadir/quitar filas funciona. |
| 14 | Menú ⋯ de FAQ | Edición de categorías; eliminación bloqueada si contiene preguntas. Reasignar mediante edición de FAQ para vaciar la categoría. |
| 15 | Cambiar escenario a Sin registros, Cargando o Error | Estados simulados; Reintentar vuelve a Normal. Sin registros oculta temporalmente la semilla, no la borra. |
| 16 | Cambiar rol a Colaborador | Acceso visual restringido. Restablecer demo devuelve datos originales. |
| 17 | Reducir ancho a móvil | Una columna; editor lateral pasa a pantalla completa. |

## Pruebas

```bash
node --test test/eq147-prototipo-conocimiento.test.js
npm run lint
node --check prototipos/centro-conocimiento/app.js
node --check prototipos/centro-conocimiento/reglas.js
node --check prototipos/centro-conocimiento/datos.js
node --check prototipos/centro-conocimiento/servidor.js
```

Resultado local: 10/10 pruebas de reglas y datos. Lint de 202 archivos (incluye EQ-162 en el entorno de trabajo; el total puede variar en otras ramas). Servidor respondió HTTP 200. Chromium comprobó los recorridos de navegación, alta de preparatoria y CCT duplicada, alta de FAQ específica, confirmación/cancelación de eliminación, alta de categoría con dos preguntas, filtro, estados simulados, acceso restringido y ancho móvil sin errores JavaScript. Por restricción del navegador del entorno sobre localhost se probó el HTML autónomo, generado con los mismos JS/CSS y recursos embebidos. No se corrió la regresión general ni se probaron los endpoints reales.

## Decisiones visuales y alcance

- Navegación Conocimiento activa (algunas referencias mostraban Mensajes). Tarjetas de tres columnas, panel lateral de edición de preparatoria, modales centrales y confirmación roja.
- Datos tomados de `datos-semilla/conocimiento.json`, conteos por coincidencia del alias en `datos-semilla/aspirantes.json` sin copiar datos personales. Dos logos recortados de la referencia aportada; los demás muestran un birrete genérico. No se consultaron escuelas ni se verificaron datos oficiales.
- Se añadieron búsqueda, estados de carga/error/vacío, validaciones, aviso de éxito, alcance FAQ, sección de trámites y gestor de categorías siguiendo EQ-146. El alcance específico usa texto de programa/proceso (como la validación vigente); el catálogo productivo corresponde a la integración posterior.
- No se incluyen borrado de preparatorias ni gestión libre de tipos de documento; no aparecen en las capturas. Los dos tipos de documento permanecen fijos. El manejo de archivos y la relación con HU8 son simulados; no se generan llaves ni mensajes reales, no hay autorización real en servidor. Los datos vuelven a su estado inicial al recargar.
- La selección de semáforo filtra planteles que tengan al menos un aspirante de dicho color. Los controles de demostración no forman parte de la interfaz final.
- Pendientes de cierre: revisión manual del equipo, revisión por par, PR y merge según DoD. Integración real en las tareas posteriores HU10.
