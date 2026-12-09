# EQ-154 · HU10-9 — API interna de consulta FAQ para el bot

**Proyecto:** SIRA — Sprint 3
**Historia padre:** EQ-117 — HU 10: Preparatorias y preguntas frecuentes
**Ticket consumidor:** EQ-137 — HU4-11: Bot, conocimiento, contingencia y escalamiento
**Responsable de implementación:** Nomar Alberto Limón Quintero (según asignación actual comunicada por el equipo)
**Estimación Jira:** 5 puntos
**Estado del umbral:** propuesta técnica provisional del equipo; pendiente de validación con el PO.

## 1. Objetivo

Exponer una interfaz interna del módulo Conocimiento para que el bot consulte las preguntas frecuentes (FAQ) registradas en HU10. El servicio busca por palabras clave, calcula una puntuación reproducible entre `0.00` y `1.00`, compara el resultado con un umbral configurable y entrega una respuesta únicamente cuando existe una coincidencia aplicable y suficientemente confiable.

El servicio no genera respuestas nuevas, no utiliza un modelo generativo y no decide la contingencia conversacional. Cuando no existe una respuesta utilizable, HU4/EQ-137 conserva la responsabilidad de aplicar la contingencia y el escalamiento definidos para el centro de mensajería.

## 2. Fuentes y decisiones

La implementación se alinea con:

- Jira EQ-154: «Búsqueda por palabras clave y contrato con HU4-11».
- `docs/EQ-146_Definicion_funcional.md`: FAQ generales y específicas, sin mezclar preguntas de preparatorias con conocimiento institucional.
- `docs/decisiones/EQ-121_BASE-12_refinamiento_sprint3.md`, escenario HU10-C05.
- `docs/decisiones/EQ-127_HU4-1_definicion_funcional.md`: HU4 consume el conocimiento y aplica la contingencia; EQ-154 define la coincidencia.
- `docs/EQ-161_HU5-1_definicion_funcional.md`: la falta de respuesta confiable puede originar una alerta por mensaje entrante; la puntuación y el umbral pertenecen a EQ-154.
- `docker/postgres/migrations/11_esquema_conocimiento.sql` y `datos-semilla/conocimiento.json`: estructura y alcances existentes.

### 2.1 Umbral

Se adopta `0.70` como valor inicial **provisional del equipo**, no como decisión aprobada por el PO. Se puede cambiar mediante la variable `SIRA_FAQ_UMBRAL` o mediante la opción `umbralCoincidenciaFaq` al crear el módulo.

El valor debe ser numérico y encontrarse entre `0.00` y `1.00`; cualquier valor fuera del rango impide inicializar el servicio.

### 2.2 Alcance de las FAQ

- `GENERAL`: puede utilizarse para cualquier aspirante.
- `ESPECIFICO`: solo puede utilizarse cuando el consumidor entrega el programa/proceso del aspirante y coincide con el valor almacenado, normalizando acentos, mayúsculas y espacios.
- Si no se proporciona el contexto o no coincide, la FAQ específica queda excluida de la búsqueda. No se debe inferir el programa del aspirante a partir del texto de la pregunta.
- Si una FAQ específica y una general aplicables obtienen la misma puntuación, se prioriza la específica.
- Si dos FAQ del mismo alcance empatan en puntuación y tienen respuestas distintas, el resultado se considera ambiguo y no se devuelve ninguna respuesta.

## 3. Algoritmo de puntuación inicial

El algoritmo se identifica como `palabras-clave-cobertura-v1`.

1. Normaliza mayúsculas, acentos, espacios y signos de puntuación.
2. Divide la consulta y la pregunta almacenada en palabras.
3. Elimina palabras comunes del español y reduce terminaciones verbales/nominales frecuentes para tolerar variaciones sencillas. Conserva interrogativos relevantes como «dónde», «cuándo», «cómo» y «qué», además de negaciones breves como «no» y «sí», para no confundir la intención de la pregunta.
4. Elimina términos duplicados.
5. Compara los términos de la consulta con los términos de la pregunta FAQ.
6. Calcula la puntuación ponderada:

   `puntuacion = 0.70 × (terminosConsultaCoincidentes / terminosConsulta) + 0.30 × (terminosFaqCoincidentes / terminosFaq)`

El resultado se limita matemáticamente al intervalo `0.00–1.00` y se presenta con cuatro decimales. Se requieren al menos dos términos útiles en la consulta; si no, el servicio responde `CONSULTA_INSUFICIENTE`.

La búsqueda compara la pregunta del aspirante con el campo `pregunta` de cada FAQ. No compara contra el texto de la respuesta para evitar seleccionar una FAQ solo porque su respuesta comparte palabras incidentales.

Este algoritmo es una primera línea base por palabras clave, no una búsqueda semántica. Sinónimos no definidos ni conceptos equivalentes no se presuponen.

## 4. Contrato interno para HU4 / EQ-137

La interfaz se expone dentro del monolito modular mediante `moduloConocimiento.consultaBot.consultar(entrada)`. No se publica una ruta HTTP anónima ni se reutiliza la API administrativa del Centro de Conocimiento.

### 4.1 Entrada

```js
{
  pregunta: "¿Dónde entrego mi certificado?",
  programaOProceso: "Ingeniería en Software" // opcional
}
```

- `pregunta`: texto obligatorio, máximo 500 caracteres.
- `programaOProceso`: texto opcional, máximo 150 caracteres. Debe provenir del contexto conocido del aspirante, no de una suposición del bot.

### 4.2 Respuesta utilizable

```js
{
  respuestaUtilizable: true,
  coincidencia: {
    preguntaId: "faq-001",
    categoriaId: "cat-documentos",
    pregunta: "¿Dónde entrego mi certificado?",
    alcance: "GENERAL",
    programaOProceso: null,
    puntuacion: 1,
    respuesta: "..."
  },
  mejorCandidata: { /* metadatos de la FAQ, sin duplicar la respuesta */ },
  puntuacion: 1,
  umbral: 0.7,
  algoritmo: "palabras-clave-cobertura-v1",
  motivo: null
}
```

### 4.3 Sin respuesta utilizable

Cuando la consulta no alcanza el umbral, no existe una FAQ aplicable, la consulta es insuficiente o existe ambigüedad:

- `respuestaUtilizable` es `false`.
- `coincidencia` es `null`.
- No se entrega el texto de ninguna respuesta FAQ.
- `motivo` identifica la razón.
- `mejorCandidata` puede contener únicamente metadatos y puntuación de la mejor candidata, nunca su respuesta.

Motivos posibles:

| Motivo | Significado | Acción de HU4 |
|---|---|---|
| `CONSULTA_INSUFICIENTE` | Menos de dos términos útiles | Aplicar contingencia |
| `SIN_COINCIDENCIA_APLICABLE` | No existe FAQ general o específica aplicable con términos coincidentes | Aplicar contingencia |
| `UMBRAL_NO_ALCANZADO` | La mejor puntuación es inferior al umbral | Aplicar contingencia |
| `COINCIDENCIA_AMBIGUA` | Empate entre FAQ del mismo alcance con respuestas distintas | Aplicar contingencia; no elegir arbitrariamente |

Los errores de entrada se notifican con `ErrorConocimiento` y estado `400`: `PREGUNTA_REQUERIDA`, `PREGUNTA_DEMASIADO_LARGA` o `CONTEXTO_FAQ_INVALIDO`.

### 4.4 Ejemplo de consumo

```js
const resultado = await moduloConocimiento.consultaBot.consultar({
  pregunta: mensajeEntrante.contenido,
  programaOProceso: contextoAspirante.programaOProceso ?? null,
});

if (resultado.respuestaUtilizable) {
  // HU4 envía resultado.coincidencia.respuesta.
} else {
  // HU4 aplica la contingencia definida en EQ-127/EQ-137.
  // No debe inventar ni improvisar una respuesta FAQ.
}
```

La API devuelve datos; no envía WhatsApp, no publica alertas y no cambia el estado de la conversación. Estas acciones permanecen en HU4/HU5.

## 5. Configuración

En `.env` se puede ajustar el valor sin modificar el código. `docker-compose.yml` lo inyecta al backend; si se ejecuta Node directamente desde PowerShell, se puede establecer la variable en esa sesión:

```env
SIRA_FAQ_UMBRAL=0.70
```

```powershell
$env:SIRA_FAQ_UMBRAL = "0.70"
```

El valor de ejemplo se documenta como provisional. No se debe presentar como validado por el PO hasta registrar esa aprobación.

## 6. Definición de terminado de EQ-154

- [x] Reutilizar el repositorio FAQ existente en memoria y PostgreSQL.
- [x] Implementar normalización de texto y puntuación reproducible por palabras clave.
- [x] Configurar umbral inicial `0.70` y validar el rango permitido.
- [x] Exponer interfaz interna de módulo para HU4/EQ-137.
- [x] Respetar alcance `GENERAL` y filtrar `ESPECIFICO` por programa/proceso.
- [x] Evitar entregar respuesta cuando no se alcanza el umbral.
- [x] Evitar selección arbitraria ante empate ambiguo.
- [x] Documentar contrato de entrada, salida y motivos de contingencia.
- [x] Agregar pruebas unitarias y de contrato.
- [ ] Revisión del contrato con Gabriel (consumidor EQ-137).
- [ ] Validar el umbral provisional con el PO.
- [ ] Calibrar con consultas reales anonimizadas y aprobadas para pruebas.
- [ ] Integración funcional completa con EQ-137 y pruebas E2E de HU4.

## 7. Límites y pendientes

- El valor `0.70` es provisional hasta validación del PO.
- La calidad de las respuestas depende de la exactitud y cobertura del catálogo FAQ cargado.
- No se incorpora búsqueda semántica, embeddings, IA generativa ni un catálogo nuevo de sinónimos.
- El servicio no reemplaza la contingencia, escalamiento ni generación de alertas de HU4/HU5.
- La integración E2E con el bot depende de EQ-137.
