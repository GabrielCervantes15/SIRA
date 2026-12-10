# EQ-161 — HU5-1: Definición funcional de alertas y notificaciones de inactividad

**Proyecto:** SIRA
**Sprint:** EQ Sprint 3
**Historia padre:** EQ-118 — HU 5: Alertas y notificaciones de inactividad
**Ticket:** EQ-161 — Definir eventos, motivos, tiempo, orden y regla de «no atendida»
**Responsable en Jira:** Nomar Alberto Limón Quintero
**Estimación:** 2 puntos
**Tipo de trabajo:** análisis y definición funcional; sin implementación de código
**Estado de esta definición:** propuesta operativa del equipo; pendiente de revisión interna
**Validación del PO:** no disponible. No se atribuye ninguna de estas decisiones al PO.

> **Control de decisiones:** las respuestas incluidas en este documento fueron seleccionadas por Nomar para permitir la continuidad del proyecto final. Se registran como decisiones/propuestas operativas del equipo, no como acuerdos aprobados por el Product Owner. El 10/12/2026 se ajustó la acción principal de la tarjeta `SOLICITUD_HUMANA`: al pulsarla, toma la conversación y abre el chat; el ajuste queda pendiente de revisión del PO. Las reglas que ya están documentadas en EQ-127, BASE-12, HU9 o el repositorio se identifican como referencias existentes.

---

## 1. Objetivo

Definir cuándo se generan alertas para un aspirante, qué motivo se muestra, cómo se determina su prioridad y antigüedad, cuándo se considera atendida, cómo se evitan duplicados y qué ocurre cuando cambia el estado de la solicitud o la asignación del aspirante.

La definición habilita las tareas posteriores de HU5, especialmente el modelo de datos, el consumidor de eventos, la detección programada de inactividad, los endpoints y el panel de alertas.

EQ-161 no implementa el panel, la base de datos, los endpoints, la tarea programada ni los eventos técnicos del bus.

## 2. Fuentes revisadas y alcance de la evidencia

La definición se elaboró revisando la exportación Jira `Jira(20261203-215706).csv` y el repositorio `SIRA(20261203-215753).zip`, en particular:

- Jira: EQ-118 y EQ-161 a EQ-172.
- `docs/decisiones/EQ-121_BASE-12_refinamiento_sprint3.md` — escenarios propuestos HU5-C01 a HU5-C05 y decisiones que EQ-161 debe precisar.
- `docs/decisiones/EQ-127_HU4-1_definicion_funcional.md` — estados de conversación, solicitud humana, ciclo de atención, devolución a IA y reglas de asignación.
- `docs/decisiones/HU9-configuracion-parametros.md` — zona horaria institucional y parámetros de tiempo existentes.
- `docs/eventos/catalogo-eventos-bus.md` — convención y eventos actualmente documentados.
- `docs/modelado/modelo-de-datos.md` y `docs/modelado/esquema-aspirantes-hu3.md` — actividad del aspirante, mensajes entrantes/salientes e historial.
- `src/modulos/registro-escolar/estados.js` — estados de solicitud y estados finales.

**Límite de evidencia:** el catálogo actual del bus todavía no incluye los eventos de HU4/HU5 que se requieren en Sprint 3. EQ-123 / BASE-14 es el ticket que debe ampliar el catálogo con los siete eventos previstos. Por eso este documento define los eventos por su significado funcional, no fija sus nombres finales de routing key ni sus payloads técnicos.

## 3. Dominios y motivos que generan alertas

HU5 manejará tres motivos funcionales de alerta. Una alerta se asocia a un aspirante y al colaborador responsable de su cartera, respetando las reglas de acceso por cartera y campus.

### 3.1 Solicitud explícita de atención humana

**Origen:** HU4, mediante la detección de solicitud humana definida en EQ-127 y la implementación de EQ-136.

Reglas:

- Cuando una conversación pasa de `ACTIVA` a `PENDIENTE_ASESOR` por una solicitud explícita del aspirante, se genera una alerta con motivo **Solicitud de atención humana**.
- Repetir la solicitud mientras la conversación siga en `PENDIENTE_ASESOR` no genera otra alerta para el mismo ciclo.
- Cuando el colaborador devuelve la conversación a la IA y posteriormente el aspirante vuelve a solicitar atención humana, comienza un nuevo ciclo y puede generarse una nueva alerta.
- La alerta debe conservar la referencia a la conversación y al ciclo de solicitud que la originó.
- Si el aspirante no tiene colaborador asignado, se conserva la regla de EQ-127: la solicitud humana queda en la bandeja sin asignar, visible únicamente para administradores del mismo campus con permiso explícito de intervención. No se asigna automáticamente a cualquier colaborador.
- Jira y las definiciones revisadas no establecen todavía el destinatario de las alertas por contingencia del bot o inactividad cuando el aspirante no tiene colaborador asignado. No se debe exponerlas a todos los colaboradores ni inventar una asignación automática; el equipo debe resolver su bandeja/destinatario antes de completar EQ-164/EQ-167.

### 3.2 Contingencia del bot por falta de respuesta confiable

**Origen:** HU4-11 / EQ-137, utilizando el servicio de consulta FAQ de HU10-9 / EQ-154.

Reglas:

- Si la consulta del aspirante no alcanza el umbral de coincidencia definido por EQ-154, el bot no inventa una respuesta y se activa la contingencia.
- La contingencia genera una alerta con motivo **El asistente no encontró una respuesta confiable** para que el colaborador pueda dar seguimiento.
- Se genera como máximo una alerta por cada mensaje entrante del aspirante que termine en contingencia. La repetición técnica del mismo webhook o evento no debe duplicarla.
- Si el mismo mensaje entrante contiene una solicitud explícita de atención humana y también requiere contingencia del bot, se crea **una sola alerta**, no dos. El motivo principal será **Solicitud de atención humana** y se conserva la contingencia del bot como motivo complementario o dato de contexto.
- Si el mensaje solo activa la contingencia del bot, se genera una alerta independiente por ese mensaje.
- Crear una alerta no dispara por sí mismo un envío proactivo de WhatsApp al aspirante.

La puntuación y el umbral de coincidencia no se redefinen en EQ-161; pertenecen a EQ-154.

### 3.3 Inactividad sin actividad entrante

**Origen:** tarea programada de HU5-5 / EQ-165.

**Decisión operativa seleccionada:** generar una alerta después de **7 días naturales sin actividad entrante** del aspirante.

Reglas:

- El umbral es de siete días naturales, sin excluir sábados, domingos ni días festivos. Para la evaluación técnica se interpreta como siete periodos continuos de 24 horas (168 horas) desde el último mensaje entrante registrado del aspirante.
- Se considera actividad entrante el mensaje recibido del aspirante (`direccion = ENTRANTE`, `remitente_tipo = ASPIRANTE`) en el historial de conversación.
- Un mensaje saliente de `BOT_IA`, `COLABORADOR` o `SISTEMA` no reinicia este contador.
- Tampoco se utiliza `fecha_ultima_notificacion` de HU1, porque representa contacto saliente; ni se reutiliza el parámetro de contacto previo de HU1.
- El campo `fecha_ultima_actividad` existente se utiliza para actividad académica/operativa y el semáforo; no representa exclusivamente la última entrada de chat. Por ello no debe utilizarse como sustituto del último mensaje entrante para esta regla.
- Un nuevo mensaje entrante inicia un nuevo episodio de inactividad. Para ese nuevo episodio podrá generarse otra alerta cuando vuelvan a cumplirse los siete días.
- La deduplicación se realiza por episodio, no de forma global por aspirante.
- Si todavía no existe ningún mensaje entrante registrado, no hay un último mensaje entrante con el cual calcular el periodo. Como interpretación operativa inicial, no se genera alerta por este motivo hasta que exista la primera entrada; este caso debe conservarse identificado para revisión del equipo.

**Separación respecto a HU1 y HU9:** HU9 actualmente define `tiempoEsperaContactoPrevio` con valor inicial de 48 horas para excluir temporalmente aspirantes de los lotes de HU1. Ese periodo no es el umbral de inactividad de HU5 y no debe reutilizarse para esta alerta. HU5 utilizará la zona horaria institucional `America/Hermosillo` consultada desde HU9 para presentar y manejar fechas. Si posteriormente se requiere que el umbral de siete días sea configurable desde HU9, deberá agregarse un parámetro independiente, sin alterar el de HU1; esa ampliación no se da por aprobada ni se implementa dentro de EQ-161.

La alerta de inactividad no debe enviar automáticamente un WhatsApp. Su propósito es notificar al colaborador para que revise y dé seguimiento.

## 4. Prioridad y orden de presentación

**Decisión operativa seleccionada:** ordenar por prioridad funcional y, dentro de cada prioridad, por antigüedad.

| Prioridad | Motivo | Orden dentro del grupo |
|---:|---|---|
| 1 — Alta | Solicitud explícita de atención humana | Más antiguas primero |
| 2 — Media | Contingencia del bot sin respuesta confiable | Más antiguas primero |
| 3 — Baja | Inactividad de siete días | Más antiguas primero |

Una alerta que combine solicitud humana y contingencia del bot se clasifica en prioridad 1, porque su motivo principal es la solicitud humana.

La prioridad es una regla de presentación. No modifica los permisos, la asignación, el estado de la conversación ni el estado académico del aspirante.

## 5. Tiempo mostrado y zona horaria

**Decisión operativa seleccionada:** la lista presenta tiempo relativo y el detalle muestra fecha y hora exactas.

- En el panel se muestra una etiqueta relativa, por ejemplo: `Hace 2 días`.
- Al abrir el detalle se muestra la fecha y hora exactas de creación de la alerta.
- Para evitar confundir el momento en que ocurrió la causa con el momento en que se guardó la alerta, se conservan ambos instantes:
  - **Momento de origen (`ocurrioEn`):** cuándo se recibió la solicitud humana, se detectó la contingencia o se alcanzó el umbral de inactividad.
  - **Momento de creación (`creadaEn`):** cuándo la alerta quedó registrada en HU5.
- Para alertas de inactividad, el detalle también debe permitir identificar el último mensaje entrante que inició el episodio y el momento en que se alcanzó el umbral.
- Se conserva la fecha/hora en formato de instante (ISO 8601 / `TIMESTAMPTZ`) y se presenta al usuario en la zona horaria institucional `America/Hermosillo`, conforme a HU9.
- La etiqueta relativa de la lista se calcula desde `creadaEn`; el detalle muestra `creadaEn` y `ocurrioEn` para conservar trazabilidad.

## 6. Qué significa «no atendida» y cuándo se atiende una alerta

**Decisión operativa seleccionada:** atender y quitar de pendientes son acciones distintas. Pulsar la tarjeta principal descarta la alerta, actualiza el contador y abre el chat; no toma la conversación ni envía una respuesta. La atención funcional sigue dependiendo del motivo y se realiza desde el chat.

| Motivo | Acción que marca la alerta como atendida |
|---|---|
| Solicitud de atención humana | El colaborador usa `Tomar conversación` dentro del chat, lo que pasa la conversación a `EN_ATENCION_HUMANA` conforme a EQ-127 y pausa la IA. Pulsar la tarjeta principal solo descarta la alerta de pendientes y abre el chat. |
| Contingencia del bot | Se registra la primera respuesta saliente del colaborador y su envío queda confirmado como `ENVIADO`. |
| Inactividad | Se registra la primera respuesta saliente del colaborador y su envío queda confirmado como `ENVIADO`. |
| Solicitud humana + contingencia en un mismo mensaje | Se conserva el motivo complementario de contingencia. La tarjeta principal descarta la alerta; tomar la conversación desde el chat la marca como atendida. |

Reglas adicionales:

- `Abrir conversación` desde el menú y `Ver expediente` no cambian el estado de la alerta.
- El clic en la tarjeta principal descarta la alerta de pendientes sin tomar la conversación ni marcarla como atendida; el descarte queda trazado en el historial.
- En alertas de contingencia e inactividad, tomar nota o abrir el chat sin emitir una respuesta humana confirmada tampoco la marca como atendida.
- Un intento de envío fallido no marca la alerta como atendida.
- El contador de pendientes considera únicamente alertas que continúan sin atender, descartar o cierre automático.
- La lectura/visualización, si se registra como dato de interfaz, es independiente del estado funcional de atención.

## 7. Estados funcionales de una alerta

Los siguientes son estados funcionales propuestos para que EQ-163 los traduzca al modelo de datos. Los nombres definitivos de columnas y enumeraciones corresponden al ticket técnico.

| Estado funcional | Significado | Cómo se alcanza |
|---|---|---|
| Pendiente | La alerta fue generada y todavía requiere atención, descarte o cierre automático. | Al crearla. |
| Atendida | El colaborador realizó la acción de atención correspondiente al motivo. | Tomar conversación o primera respuesta humana confirmada, según la tabla de la sección 6. |
| Descartada | El colaborador quitó la alerta de pendientes. | Clic principal en la tarjeta (sin confirmación) o acción `Descartar alerta` del menú (con confirmación), ambas trazables conforme a EQ-167/EQ-168. |
| Cerrada automáticamente | La solicitud del aspirante llegó a un estado final y ya no requiere seguimiento. | Cambio a `ACEPTADA` o `RECHAZADA`. |

**Atendida, descartada y cerrada automáticamente son resultados distintos.** No se debe marcar como atendida una alerta que se cerró por un cambio de estado ni registrar como descarte una alerta que fue cerrada por el sistema.

El descarte definitivo debe conservarse en la línea de tiempo de HU3, conforme al escenario HU5-C04 de BASE-12 y al alcance de EQ-168. La misma ocurrencia descartada no debe reaparecer por una reentrega del evento o por otra ejecución de la tarea programada.

## 8. Cambios de estado de la solicitud y cierre automático

**Decisión operativa seleccionada:** al aceptar o rechazar definitivamente al aspirante, se cierran sus alertas pendientes.

- Si `estadoNuevo = ACEPTADA`, las alertas pendientes del aspirante pasan a **Cerrada automáticamente**.
- Si `estadoNuevo = RECHAZADA`, las alertas pendientes del aspirante pasan a **Cerrada automáticamente**.
- El cambio se procesa a partir del evento existente `registro_escolar.solicitud.estado_cambiado`.
- El cierre conserva la causa, la fecha, el evento de origen y la trazabilidad; no se transforma en atención humana ni en descarte.
- Los estados `RECIBIDA`, `EN_REVISION` y `CONSTANCIA_RECHAZADA` no son estados finales según `src/modulos/registro-escolar/estados.js`; por tanto, no disparan este cierre automático.
- Las alertas ya atendidas o descartadas permanecen como historial y no se reabren ni se alteran por este cierre.

## 9. Reasignación de cartera

**Decisión operativa seleccionada:** cuando el aspirante se reasigna permanentemente, sus alertas pendientes se transfieren al nuevo colaborador y conservan el historial.

Reglas:

- La reasignación permanente se ejecuta exclusivamente mediante HU6; HU5 no crea un flujo paralelo para cambiar al responsable del aspirante.
- Cuando HU6 confirma el cambio de responsable, las alertas pendientes asociadas al aspirante pasan a estar bajo la cartera del nuevo colaborador.
- Se conserva el mismo registro de alerta: no se crea una copia para el nuevo colaborador ni se pierde la fecha, motivo, origen o ciclo que la generó.
- Se conserva trazabilidad de colaborador anterior, colaborador nuevo, fecha y operación de transferencia, aprovechando la bitácora de HU6.
- Las alertas atendidas, descartadas o cerradas automáticamente permanecen como historial; no vuelven a estado pendiente por una transferencia.
- La visibilidad posterior debe respetar el aislamiento por cartera y campus.

La integración concreta con el evento o mecanismo de transferencia de HU6 se define en el contrato técnico correspondiente; EQ-161 no inventa un nuevo evento de reasignación.

## 10. Deduplicación y episodios

**Decisión operativa seleccionada:** aplicar una llave de deduplicación distinta según el origen de la alerta.

| Motivo | Regla funcional de deduplicación | Cuándo puede existir una nueva alerta |
|---|---|---|
| Solicitud humana | Una alerta por ciclo de solicitud humana de una conversación. Repeticiones mientras siga `PENDIENTE_ASESOR` no crean otra. | Después de que el colaborador devuelve la conversación a IA y el aspirante genera una nueva solicitud humana. |
| Contingencia del bot | Una alerta por mensaje entrante del aspirante que no alcanza el umbral FAQ. Una reentrega del mismo mensaje/evento no crea otra. | Cuando un mensaje entrante distinto vuelve a activar la contingencia. |
| Inactividad | Una alerta por episodio, identificado por el aspirante y el último mensaje entrante que inicia el periodo. | Después de una nueva actividad entrante que reinicia el episodio y de que transcurran nuevamente siete días naturales. |

Reglas comunes:

- El consumidor debe ser idempotente frente a reentregas del bus y reprocesamientos.
- Si una misma entrada produce más de un motivo, se aplica la regla de combinación de la sección 3.2 y se crea una sola alerta para esa entrada.
- El descarte definitivo bloquea la reaparición de la misma ocurrencia.
- Un nuevo ciclo de solicitud humana, un nuevo mensaje que active contingencia o un nuevo episodio de inactividad sí pueden generar una nueva alerta conforme a su regla.
- La deduplicación no debe basarse únicamente en `aspiranteId`, porque un aspirante puede tener alertas legítimas de distintos motivos o episodios.

Como detalle operativo, una nueva entrada del aspirante termina el episodio de inactividad anterior, pero no elimina automáticamente una alerta que ya se encuentre pendiente: esa alerta conserva su propio ciclo hasta ser atendida, descartada o cerrada por un estado final. Si más adelante se cumplen siete días sin nueva entrada, puede generarse una alerta correspondiente al nuevo episodio.

## 11. Eventos y contratos requeridos

EQ-161 establece los disparadores funcionales. Los nombres definitivos, `routingKey`, versión, sobre JSON, productores y consumidores se documentan en EQ-123 / BASE-14.

| Evento semántico requerido | Productor o fuente | Consumidor/efecto en HU5 |
|---|---|---|
| Solicitud humana registrada | HU4 / EQ-136 | Crear alerta de solicitud humana, una por ciclo. |
| Contingencia del bot por falta de respuesta confiable | HU4 / EQ-137, a partir del resultado de HU10 / EQ-154 | Crear alerta por mensaje entrante sin respuesta confiable; combinar con solicitud humana si corresponde. |
| Umbral de inactividad alcanzado | Tarea programada HU5 / EQ-165 | Crear alerta por episodio de siete días. |
| Cambio de estado de solicitud | Evento existente `registro_escolar.solicitud.estado_cambiado` | Cerrar pendientes cuando el estado nuevo sea `ACEPTADA` o `RECHAZADA`. |
| Transferencia de aspirante confirmada | Flujo de reasignación HU6 | Transferir propiedad de las alertas pendientes al nuevo colaborador sin duplicarlas. |

Los cinco eventos de conversación identificados en EQ-127 y los dos disparadores propios de HU5 completan los siete eventos que EQ-123 estima incorporar a BASE-14. Como referencia semántica (no como nombres técnicos definitivos), el catálogo deberá contemplar:

1. Solicitud humana registrada.
2. Estado de conversación cambiado.
3. Conversación tomada por un colaborador.
4. Intervención administrativa registrada.
5. Devolución de conversación a IA.
6. Contingencia del bot por falta de respuesta confiable.
7. Umbral de inactividad alcanzado.

EQ-123 debe asignar los nombres `tipo`, routing keys, versión y payload definitivos, reutilizando los contratos ya establecidos y sin duplicar semánticas. La transferencia de cartera se mantiene en el flujo autoritativo de HU6; no se añade como un octavo evento de este alcance sin revisar el catálogo y la estimación.

## 12. Reglas de negocio consolidadas

| ID | Regla |
|---|---|
| RN-HU5-01 | Los motivos de alerta son solicitud humana, contingencia del bot e inactividad de siete días sin actividad entrante. |
| RN-HU5-02 | Una solicitud humana genera una alerta por ciclo de conversación. |
| RN-HU5-03 | Repetir una solicitud mientras la conversación está `PENDIENTE_ASESOR` no genera duplicados. |
| RN-HU5-04 | Una nueva solicitud después de devolver la conversación a IA inicia un nuevo ciclo. |
| RN-HU5-05 | Una contingencia del bot genera una alerta por mensaje entrante sin respuesta FAQ confiable. |
| RN-HU5-06 | Si el mismo mensaje activa solicitud humana y contingencia, se crea una sola alerta con ambos motivos. |
| RN-HU5-07 | La inactividad se mide con siete días naturales (168 horas) desde el último mensaje entrante del aspirante. |
| RN-HU5-08 | El contador de HU5 es independiente de los 48 h de contacto previo de HU1 y de `fecha_ultima_notificacion`. |
| RN-HU5-09 | El contador de HU5 no reutiliza `fecha_ultima_actividad` del semáforo como sustituto del último mensaje entrante. |
| RN-HU5-10 | Un nuevo mensaje entrante inicia un nuevo episodio de inactividad. |
| RN-HU5-11 | El orden es prioridad: solicitud humana, contingencia del bot, inactividad; dentro de cada grupo, primero la más antigua. |
| RN-HU5-12 | La lista muestra tiempo relativo y el detalle fecha/hora exacta en `America/Hermosillo`. |
| RN-HU5-13 | Abrir conversación o expediente no atiende ni descarta una alerta. El clic en la tarjeta principal la descarta de pendientes y la archiva en el historial, sin tomar la conversación ni enviar una respuesta. |
| RN-HU5-14 | Una solicitud humana se atiende únicamente al tomar explícitamente la conversación desde el chat; esa transición pausa la IA. |
| RN-HU5-15 | Contingencia e inactividad se atienden con la primera respuesta humana confirmada como `ENVIADO`. |
| RN-HU5-16 | Descartar es distinto de atender y siempre queda trazado. El clic principal de la tarjeta descarta sin diálogo de confirmación; la opción explícita `Descartar alerta` del menú conserva su confirmación. |
| RN-HU5-17 | `ACEPTADA` y `RECHAZADA` cierran automáticamente las alertas pendientes del aspirante. |
| RN-HU5-18 | La reasignación permanente se realiza por HU6 y transfiere las alertas pendientes sin duplicarlas. |
| RN-HU5-19 | El consumidor es idempotente por evento y por ocurrencia funcional. |
| RN-HU5-20 | La creación de una alerta no dispara por sí misma un WhatsApp al aspirante. |
| RN-HU5-21 | Todas las consultas y acciones respetan el aislamiento de cartera y campus. |

## 13. Criterios de aceptación (Dado / Cuando / Entonces)

### CA-HU5-01 — Crear alerta por solicitud humana

**Dado** que una conversación de un aspirante asignado está en `ACTIVA`
**Cuando** el aspirante expresa una solicitud explícita de atención humana y HU4 la registra
**Entonces** HU5 crea una alerta pendiente para el colaborador responsable, con motivo y referencia al ciclo de solicitud.

### CA-HU5-02 — No duplicar solicitudes dentro del mismo ciclo

**Dado** que la conversación permanece en `PENDIENTE_ASESOR` y ya existe una alerta por ese ciclo
**Cuando** el aspirante repite la solicitud o se reentrega el mismo evento
**Entonces** no se crea otra alerta para el mismo ciclo.

### CA-HU5-03 — Nuevo ciclo de solicitud humana

**Dado** que el colaborador devolvió la conversación a IA y la conversación volvió a `ACTIVA`
**Cuando** el aspirante solicita nuevamente atención humana
**Entonces** HU5 permite crear una nueva alerta para el nuevo ciclo.

### CA-HU5-04 — Contingencia por FAQ sin coincidencia confiable

**Dado** que el aspirante envía un mensaje y la consulta de HU10 no alcanza el umbral definido por EQ-154
**Cuando** HU4 activa la contingencia del bot
**Entonces** HU5 crea una alerta pendiente por ese mensaje, sin inventar una respuesta ni generar un WhatsApp proactivo por la creación de la alerta.

### CA-HU5-05 — Combinar solicitud humana y contingencia

**Dado** que un mismo mensaje entrante solicita atención humana y además no obtiene una respuesta FAQ confiable
**Cuando** HU4 procesa ambos resultados
**Entonces** HU5 crea una sola alerta, con solicitud humana como motivo principal y contingencia del bot como motivo complementario.

### CA-HU5-06 — Inactividad de siete días naturales

**Dado** que un aspirante tiene al menos un mensaje entrante registrado y no se ha recibido otro mensaje suyo durante siete periodos continuos de 24 horas
**Cuando** la tarea programada de EQ-165 evalúa al aspirante y este no está en un estado final de solicitud
**Entonces** HU5 genera una alerta por inactividad para el episodio correspondiente.

### CA-HU5-07 — Independencia de contadores HU1/HU5

**Dado** que el aspirante tiene una `fecha_ultima_notificacion` de HU1 o un valor de semáforo actualizado
**Cuando** la tarea de HU5 calcula la inactividad de conversación
**Entonces** utiliza el último mensaje entrante del aspirante y no sustituye ese dato por el contacto saliente de HU1 ni por la fecha de actividad usada por el semáforo.

### CA-HU5-08 — Nuevo episodio de inactividad

**Dado** que un aspirante recibió una alerta por un episodio de inactividad
**Cuando** envía un nuevo mensaje entrante y posteriormente vuelve a permanecer siete días naturales sin enviar otro
**Entonces** HU5 puede generar una nueva alerta para el nuevo episodio, sin duplicar la ocurrencia anterior.

### CA-HU5-09 — Prioridad y orden

**Dado** que existen alertas pendientes de distintos motivos
**Cuando** el colaborador consulta el panel
**Entonces** aparecen primero las solicitudes humanas, después las contingencias del bot y finalmente las de inactividad; dentro de cada grupo aparecen primero las más antiguas.

### CA-HU5-10 — Tiempo relativo y fecha exacta

**Dado** que una alerta tiene fecha de creación y fecha de origen
**Cuando** se muestra en el listado y se abre su detalle
**Entonces** el listado presenta tiempo relativo calculado desde la creación y el detalle presenta fechas/horas exactas de creación y origen en `America/Hermosillo`.

### CA-HU5-11 — Abrir conversación o expediente no cambia el estado

**Dado** que una alerta está pendiente
**Cuando** el colaborador utiliza `Abrir conversación` o `Ver expediente` desde el menú contextual
**Entonces** la alerta continúa pendiente y el panel conserva el contador.

### CA-HU5-12 — Quitar una alerta desde su tarjeta principal

**Dado** que existe una alerta pendiente de cualquier motivo
**Cuando** el colaborador pulsa la tarjeta principal
**Entonces** SIRA descarta la alerta sin pedir confirmación, la quita inmediatamente de la lista y del contador, registra `ALERTA_DESCARTADA` en la línea de tiempo y abre el chat del aspirante. Esta acción no toma la conversación ni la marca como atendida.

### CA-HU5-12A — Atender solicitud humana desde el chat

**Dado** que existe una alerta pendiente por solicitud humana
**Cuando** el colaborador abre el chat y pulsa `Tomar conversación`
**Entonces** SIRA ejecuta `TOMAR_CONVERSACION`, la conversación pasa a `EN_ATENCION_HUMANA`, la IA queda pausada y la alerta pasa a atendida.

### CA-HU5-13 — Atender contingencia o inactividad

**Dado** que existe una alerta pendiente por contingencia del bot o inactividad
**Cuando** el colaborador emite su primera respuesta y el envío queda confirmado como `ENVIADO`
**Entonces** la alerta pasa a atendida. Si el envío falla, permanece pendiente.

### CA-HU5-14 — Descarte independiente

**Dado** que una alerta está pendiente
**Cuando** el colaborador selecciona `Descartar alerta` en el menú y confirma la acción
**Entonces** la alerta pasa a descartada, se actualiza el contador y se registra el descarte en la línea de tiempo de HU3; la misma ocurrencia no vuelve a aparecer por reintentos o reentregas. La tarjeta principal permite el mismo descarte sin diálogo de confirmación.

### CA-HU5-15 — Cierre por aceptación

**Dado** que el aspirante tiene alertas pendientes
**Cuando** se recibe `registro_escolar.solicitud.estado_cambiado` con `estadoNuevo = ACEPTADA`
**Entonces** las alertas pendientes del aspirante se cierran automáticamente y se conserva la trazabilidad del cierre.

### CA-HU5-16 — Cierre por rechazo definitivo

**Dado** que el aspirante tiene alertas pendientes
**Cuando** se recibe `registro_escolar.solicitud.estado_cambiado` con `estadoNuevo = RECHAZADA`
**Entonces** las alertas pendientes del aspirante se cierran automáticamente y se conserva la trazabilidad del cierre.

### CA-HU5-17 — Rechazo de constancia no es cierre definitivo

**Dado** que el aspirante tiene una alerta pendiente
**Cuando** su solicitud cambia a `CONSTANCIA_RECHAZADA`
**Entonces** la alerta no se cierra automáticamente, porque ese estado permite corregir y volver a entregar la constancia.

### CA-HU5-18 — Transferencia de cartera

**Dado** que un aspirante tiene alertas pendientes y HU6 confirma una reasignación permanente
**Cuando** se actualiza el responsable del aspirante
**Entonces** las alertas pendientes quedan asociadas al nuevo responsable, conservan el mismo registro e historial y no se duplican.

### CA-HU5-19 — Aislamiento por cartera y campus

**Dado** que dos colaboradores pertenecen a carteras diferentes
**Cuando** uno consulta, recibe o intenta modificar una alerta de la cartera del otro
**Entonces** el sistema no revela ni permite modificar la alerta ajena. La bandeja sin asignar de solicitudes humanas respeta además las restricciones de campus y permiso de EQ-127.

### CA-HU5-20 — Idempotencia del consumidor

**Dado** que el bus reentrega un evento ya procesado o la tarea programada vuelve a evaluar la misma ocurrencia
**Cuando** HU5 procesa nuevamente el origen
**Entonces** no crea una alerta duplicada para la misma llave funcional.

## 14. Dependencias y distribución de HU5

| Ticket | Responsable en Jira | Trabajo habilitado por EQ-161 |
|---|---|---|
| EQ-162 — HU5-2 | Nomar | Prototipo del panel: motivos, prioridad, tiempo relativo, pendientes y estados. |
| EQ-163 — HU5-3 | Leonel | Modelo de datos: motivo, origen, tiempos, prioridad, responsable, estado y llave de deduplicación. |
| EQ-164 — HU5-4 | Leonel | Consumidor idempotente para solicitud humana y contingencia del bot. |
| EQ-165 — HU5-5 | Leonel | Tarea programada de inactividad, siete días naturales, lectura de zona horaria HU9 y evaluación escalable. |
| EQ-166 — HU5-6 | Leonel | Cierre de pendientes cuando la solicitud llega a `ACEPTADA` o `RECHAZADA`. |
| EQ-167 — HU5-7 | Leonel | Endpoints de listado, contador y descarte, con autorización por cartera. |
| EQ-168 — HU5-8 | Leonel | Descarte definitivo y registro en la línea de tiempo de HU3. |
| EQ-169 — HU5-9 | Leonel | Panel en tiempo real, reutilizando el canal SSE autenticado de HU4-13 / EQ-139. |
| EQ-170 — HU5-10 | Leonel | Menú contextual para chat, expediente y descarte con confirmación. |
| EQ-171 — HU5-11 | Leonel | Pruebas unitarias e integración de umbrales, deduplicación, estados y aislamiento. |
| EQ-172 — HU5-12 | Nomar | Pruebas E2E y aceptación de HU5 después de la implementación. |

## 15. Puntos de coordinación técnica que no cambian las decisiones funcionales

1. **BASE-14 / EQ-123:** registrar las claves técnicas y payloads de los eventos requeridos. Evitar duplicar eventos de solicitud humana ya definidos por EQ-127 y cubrir contingencia e inactividad.
2. **HU9:** consultar la configuración pública para la zona horaria institucional `America/Hermosillo`. No reutilizar `tiempoEsperaContactoPrevio` (48 h de HU1) como umbral de HU5. Si se requiere configuración del umbral, proponer un parámetro nuevo e independiente antes de modificar el contrato de HU9.
3. **EQ-163:** almacenar de forma separada el momento de origen y el momento de creación; conservar el identificador del mensaje/ciclo/episodio que permite deduplicar.
4. **EQ-165:** la tarea programada debe consultar el último mensaje entrante y escalar a miles de aspirantes sin recorrer repetidamente todo el historial. La estrategia de índices, paginación/lotes y frecuencia de ejecución pertenece a la implementación.
5. **EQ-166 y HU6:** los cierres por estado final y los cambios de responsable deben reaccionar a fuentes autoritativas; no duplicar reglas de Registro Escolar ni de transferencias.
6. **EQ-169 / EQ-139 / EQ-124:** actualizar el panel por SSE autenticado y conservar la estrategia de respaldo definida en BASE-15. EQ-161 no fija la frecuencia de sondeo.
7. **EQ-167 / EQ-168:** el contador considera pendientes; el descarte definitivo requiere confirmación y auditoría en HU3.

## 16. Fuera del alcance de EQ-161

- Construir o ajustar el prototipo del panel (EQ-162).
- Crear tablas, migraciones o índices (EQ-163).
- Implementar consumidores, tarea programada o endpoints (EQ-164 a EQ-167).
- Implementar el descarte y la línea de tiempo (EQ-168).
- Implementar SSE o el frontend (EQ-169/EQ-170).
- Ejecutar las pruebas de implementación o E2E (EQ-171/EQ-172).
- Cambiar los parámetros actuales de HU9 o modificar la configuración de 48 horas de HU1.
- Definir el umbral de coincidencia FAQ, que corresponde a EQ-154.
- Enviar mensajes de WhatsApp automáticamente por el simple hecho de crear una alerta.

## 17. Registro de decisiones

| # | Tema | Selección de Nomar | Tratamiento en esta definición |
|---:|---|---|---|
| 1 | Contingencia del bot | C — alerta por falta de respuesta; si coincide con solicitud humana en el mismo mensaje, una alerta combinada. | Incorporada como regla operativa del equipo. |
| 2 | Inactividad | B — siete días naturales sin actividad entrante, independiente de HU1. | Incorporada; se precisa como 168 horas desde el último mensaje entrante. |
| 3 | Orden | A — prioridad humana, contingencia del bot, inactividad; antigüedad dentro del grupo. | Incorporada. |
| 4 | Tiempo mostrado | A — tiempo relativo en lista y fecha/hora exacta en detalle. | Incorporada; se conservan fecha de origen y creación. |
| 5 | No atendida | A — abrir no atiende; tomar conversación o primera respuesta humana según el motivo. | Incorporada con regla por motivo. |
| 6 | Estado y reasignación | A — aceptación/rechazo definitivo cierra pendientes; reasignación transfiere al nuevo responsable conservando historial. | Incorporada; la reasignación permanente continúa siendo responsabilidad de HU6. |
| 7 | Deduplicación | A — solicitud por ciclo, bot por mensaje entrante, inactividad por episodio. | Incorporada. |

### Decisiones operativas derivadas que se dejan explícitas

- La etiqueta relativa se calcula desde `creadaEn`; el detalle conserva también `ocurrioEn`.
- El reloj de inactividad inicia con un mensaje entrante registrado; si no existe ninguno, no se genera todavía alerta de inactividad.
- Una nueva entrada inicia otro episodio, pero no borra automáticamente una alerta pendiente del episodio anterior.
- El umbral de siete días es fijo para la línea base inicial de HU5. No se agrega silenciosamente un parámetro nuevo a HU9; cualquier parametrización debe ser una decisión técnica documentada aparte.
- La primera respuesta humana que atiende alertas de contingencia/inactividad debe quedar confirmada como `ENVIADO`; un intento fallido no cuenta.

Estas precisiones son propuestas operativas del equipo para hacer implementable el alcance. No se presentan como decisiones aprobadas por el PO.

## 18. Definición de terminado (DoD) de EQ-161

- [x] Revisar el ticket EQ-161 y la historia padre EQ-118 en Jira.
- [x] Revisar los escenarios HU5-C01 a HU5-C05 de BASE-12.
- [x] Revisar los estados y ciclos de solicitud humana de EQ-127.
- [x] Revisar parámetros y zona horaria vigentes de HU9.
- [x] Distinguir el contador de HU5 del contacto previo de HU1 (48 h).
- [x] Definir los tres motivos de alerta y su origen funcional.
- [x] Definir combinación de contingencia del bot y solicitud humana en un solo mensaje.
- [x] Definir umbral de siete días naturales y fuente temporal de la actividad entrante.
- [x] Definir prioridad, orden y presentación del tiempo.
- [x] Definir cuándo una alerta está pendiente, atendida, descartada o cerrada automáticamente.
- [x] Definir cierre por `ACEPTADA`/`RECHAZADA` y transferencia por HU6.
- [x] Definir deduplicación por ciclo, mensaje y episodio.
- [x] Documentar criterios de aceptación y dependencias para EQ-162 a EQ-172.
- [x] Distinguir propuestas del equipo de decisiones aprobadas por el PO.
- [ ] Revisión interna por al menos otro integrante del equipo.
- [ ] Incorporar el archivo al repositorio y registrar el commit en Jira.

## 19. Criterio de cierre del ticket

EQ-161 puede considerarse completado como **definición funcional operativa del equipo para el proyecto final** una vez que el documento se incorpore al repositorio y se realice una revisión interna.

El cierre en Jira no debe describirse como «aprobado por el PO», porque no se cuenta con su validación. El comentario de cierre debe indicar que las reglas se consolidaron con base en Jira, BASE-12, EQ-127, HU9, el modelo de datos y las siete respuestas de Nomar, y que las decisiones no confirmadas se registran como línea base operativa del equipo.

## 20. Referencias internas

- Jira: EQ-118, EQ-161 a EQ-172, EQ-123, EQ-136, EQ-137, EQ-139 y EQ-154.
- `docs/decisiones/EQ-121_BASE-12_refinamiento_sprint3.md`.
- `docs/decisiones/EQ-127_HU4-1_definicion_funcional.md`.
- `docs/decisiones/HU9-configuracion-parametros.md`.
- `docs/eventos/catalogo-eventos-bus.md`.
- `docs/modelado/modelo-de-datos.md`.
- `docs/modelado/esquema-aspirantes-hu3.md`.
- `src/modulos/registro-escolar/estados.js`.
