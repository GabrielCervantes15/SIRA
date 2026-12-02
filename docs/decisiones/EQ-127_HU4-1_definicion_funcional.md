# EQ-127 · HU4-1 — Definición funcional del centro de mensajería

**Proyecto:** SIRA — Sprint 3  
**Ticket:** EQ-127  
**Historia padre:** EQ-116 — HU 4: Centro de mensajería híbrida y transición IA-humano  
**Responsable Jira:** Nomar Alberto Limón Quintero  
**Estimación Jira:** 2 puntos  
**Tipo de trabajo:** análisis y definición funcional; sin implementación de código  
**Versión:** 3.0 — consolidación de 42 decisiones de Nomar  
**Estado:** definición funcional consolidada por Nomar; pendiente de validación formal del PO de HU4

> **Control de aprobación:** este documento consolida las decisiones expresadas por Nomar en cinco rondas de respuestas (42 decisiones en total). No se atribuye aprobación al Product Owner (PO) si todavía no existe constancia de su revisión. La aprobación formal del PO es el último requisito de gobernanza para cerrar EQ-127.

------------------------------------------------------------------------

## 1. Objetivo

Definir de forma inequívoca cómo SIRA administra una conversación de WhatsApp entre un aspirante, el asistente automático (`BOT_IA`) y un colaborador. La definición establece:

- Estados de conversación y transiciones permitidas.
- Comportamiento de la IA mientras la conversación está activa, pendiente de atención humana o bajo atención humana.
- Detección de solicitudes explícitas de atención humana.
- Toma de conversación, intervención administrativa temporal y devolución de control.
- Reutilización de conversaciones abiertas y creación de una conversación nueva cuando el historial anterior está cerrado.
- Atención de preguntas frecuentes fuera del horario humano.
- Uso de HU9 para la jornada humana y para calcular la siguiente apertura.
- Regla de desbloqueo de la caja de texto mediante la primera respuesta `BOT_IA` confirmada como `ENVIADO` por webhook.
- Permisos por cartera/campus, bandeja sin asignar, auditoría e integración con HU5, HU6, HU9 y HU10.

EQ-127 define reglas funcionales. No implementa endpoints, migraciones, interfaz, webhooks ni el motor de respuestas FAQ.

## 2. Datos de Jira y alcance

Jira identifica EQ-127 como **HU4-1 · Definir con el PO estados de la conversación, pausa/reanudación de la IA, frases y “siguiente día”**. Está asignada a Nomar, pertenece al Sprint 3, tiene estimación inicial de 2 puntos y su justificación indica expresamente: análisis, muchas preguntas, sin código.

La historia padre es EQ-116 — HU 4: Centro de mensajería híbrida y transición IA-humano.

### 2.1. Entregable de EQ-127

El resultado de este ticket es:

1.  Una definición funcional única y sin contradicciones.
2.  Un catálogo de estados y transiciones.
3.  Reglas de detección y manejo de solicitudes humanas.
4.  Reglas de horario, FAQ y siguiente apertura.
5.  Reglas de asignación, intervención, permisos y auditoría.
6.  Criterios de aceptación en formato Dado/Cuando/Entonces.
7.  Dependencias concretas para que el equipo implemente EQ-128 a EQ-145.

No forma parte de EQ-127 construir o probar el módulo completo. Las pruebas de implementación pertenecen a EQ-144 y EQ-145.

## 3. Hallazgos verificados en el repositorio entregado

Los siguientes puntos describen el snapshot del repositorio SIRA revisado. Son hallazgos técnicos, no funcionalidades nuevas aprobadas ni cambios realizados.

### 3.1. Historial actual de HU3

- Existe la consulta `GET /api/monitoreo/aspirantes/:id/conversacion`.
- `ObtenerConversacionCasoUso` requiere un colaborador autenticado, verifica que el aspirante exista y valida que pertenezca a la cartera del colaborador. Si el aspirante no pertenece a su cartera, devuelve `403` (`SIN_PERMISO`).
- El historial contempla remitentes `ASPIRANTE`, `BOT_IA`, `COLABORADOR` y `SISTEMA`.
- La consulta devuelve los mensajes ordenados cronológicamente.
- El esquema `aspirantes.conversaciones_mensajes` ya registra dirección, tipo de remitente, identificador de remitente, contenido, tipo de contenido, estado de entrega e identificador de WhatsApp.
- El caso de uso de consulta de HU3 no implementa toma de conversación, intervención humana ni pausa/reanudación de IA.

### 3.2. Modelo de datos que debe resolver EQ-129

En el snapshot se observan dos tablas de historial:

- `aspirantes.conversaciones_mensajes`, creada en `docker/postgres/migrations/01_esquema_aspirantes.sql` y consultada por `RepositorioMonitoreoPostgres`.
- `aspirantes.conversacion_chat`, creada también en `docker/postgres/migrations/02_ajuste_llaves_historial.sql`, con una estructura distinta.

EQ-129 debe decidir y documentar una fuente canónica para el historial y la migración/conservación de los mensajes existentes. EQ-127 no elige ni modifica tablas.

El esquema actual de aspirantes permite que `colaborador_id` sea `NULL`, por lo que la regla funcional de bandeja sin asignar es necesaria.

### 3.3. Catálogo de mensajes HU8

`datos-semilla/mensajes-ia.json` contiene:

- `res-010`: «¿Puedo hablar con una persona en lugar del asistente automático?»
- Respuesta actual de `res-010`: «Claro, puedes solicitar hablar con una persona en cualquier momento dentro del horario de atención y un colaborador continuará la conversación contigo.»
- `env-003` y `env-007` también informan que el aspirante puede solicitar comunicarse con una persona.

La redacción actual de `res-010` contradice la decisión de permitir solicitudes en cualquier momento. Debe actualizarse para quitar la restricción «dentro del horario de atención». Además, la expresión de `res-010` se incluye en la lista inicial de detección humana.

### 3.4. HU9: jornada y siguiente apertura

- La zona horaria institucional del código es `America/Hermosillo`.
- La configuración inicial habilita lunes a viernes de 08:00 a 18:00; sábado y domingo comienzan deshabilitados. La configuración es editable.
- El módulo Mensajes expone `calcularSiguienteApertura(fecha)`.
- `calcularSiguienteAperturaDesdeConfig` revisa los desplazamientos de día 0 a 7 inclusive: la fecha actual y los siete días calendario siguientes.
- Solo devuelve una apertura cuyo instante sea posterior al instante consultado. Por eso, antes de la hora de apertura del mismo día puede devolver la apertura de ese mismo día.
- Devuelve `null` si no encuentra una apertura posterior en esa ventana de búsqueda.

**Decisión funcional de EQ-127:** HU9 será también la fuente oficial del horario de atención humana y de la siguiente apertura. No se creará un horario paralelo para el centro de mensajería dentro de este alcance.

**Precisión del mensaje:** si la función devuelve `null`, el texto al aspirante debe hablar de que no se encontró una apertura en la ventana de búsqueda de HU9. No debe afirmar que no existe ningún horario configurado ni prometer literalmente un plazo distinto del que implementa HU9.

### 3.5. WhatsApp: estado de envío y webhook

- `ESTADOS_ENTREGA_WHATSAPP` contempla `PENDIENTE`, `ENVIADO`, `ENTREGADO`, `LEIDO` y `FALLIDO`.
- `adaptador-cloud-api.js` documenta que una respuesta HTTP 200 de Meta solo significa que Meta aceptó la solicitud; el mensaje queda `PENDIENTE` hasta recibir la notificación de estado.
- El adaptador real devuelve `PENDIENTE` al recibir la aceptación HTTP de Meta.
- `webhook.js` verifica la firma y estructura del webhook y entrega el payload a `alRecibirEvento`. En el snapshot revisado, ese archivo no realiza por sí mismo la conversión del estado de Meta a `ENVIADO` ni actualiza el mensaje persistido.

**Decisión funcional de EQ-127:** la caja de texto se desbloquea cuando el webhook confirma `ENVIADO`. Un HTTP 200 de aceptación, por sí solo, no desbloquea la caja. La implementación del procesamiento de estados corresponde a EQ-132 y la regla de caja al EQ-134.

### 3.6. Permisos actuales

- `datos-semilla/permisos-sira.json` lista administradores para el simulador, pero no define un permiso granular específico para intervenir conversaciones ajenas.
- HU3 aplica aislamiento por cartera y devuelve `403` cuando un colaborador intenta consultar un aspirante ajeno.
- Por tanto, el permiso especial de intervención administrativa deberá quedar explícito y verificarse en servidor. No debe inferirse únicamente por el rol de administrador.

EQ-127 define el alcance funcional del permiso; su clave técnica, asignación y validación corresponden a la integración de autenticación/autorización y a los tickets de backend de HU4.

## 4. Decisiones funcionales consolidadas

Esta sección reemplaza las versiones anteriores del borrador. Cuando una respuesta inicial fue aclarada después, se conserva la regla final más específica.

### 4.1. Estados de conversación

Se utilizan cuatro estados:

| Estado               | Definición                                                                                                                                                                                                      |
|:---------------------|:----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `ACTIVA`             | Conversación abierta en la que la IA puede atender preguntas frecuentes de acuerdo con HU10. No hay una solicitud humana pendiente.                                                                             |
| `PENDIENTE_ASESOR`   | El aspirante solicitó atención humana. La solicitud está registrada y espera que el colaborador asignado o un administrador autorizado la atienda. Mientras espera, la IA continúa respondiendo FAQ permitidas. |
| `EN_ATENCION_HUMANA` | Un colaborador asignado o un administrador autorizado tomó temporalmente la conversación. La IA queda pausada y no responde en paralelo.                                                                        |
| `CERRADA`            | Estado reservado para representar una conversación cerrada por un proceso externo o posterior. No habrá botón ni transición de cierre implementada en este sprint.                                              |

`CERRADA` no se alcanza mediante una acción del centro de mensajería en Sprint 3. Si llega un nuevo mensaje a una conversación que ya está `CERRADA`, SIRA conserva la conversación anterior y crea una conversación nueva en `ACTIVA`.

### 4.2. Estado de conversación y comportamiento de IA

El estado de la conversación y el modo de atención de la IA son conceptos distintos. La regla final es:

| Estado               | Comportamiento de IA                                                                                      |
|:---------------------|:----------------------------------------------------------------------------------------------------------|
| `ACTIVA`             | IA habilitada para FAQ conforme al conocimiento y umbral de HU10.                                         |
| `PENDIENTE_ASESOR`   | IA sigue habilitada exclusivamente para responder FAQ permitidas por HU10 mientras espera al colaborador. |
| `EN_ATENCION_HUMANA` | IA pausada. No genera ni envía respuestas automáticas mientras el humano tiene el control.                |
| `CERRADA`            | IA pausada. No se envían respuestas automáticas en esa conversación cerrada.                              |

**Regla definitiva de pausa:** la IA no se pausa al detectar la solicitud humana. Se pausa únicamente cuando un colaborador autorizado pulsa «Tomar conversación» y la conversación pasa a `EN_ATENCION_HUMANA`.

Esta decisión resuelve la aparente contradicción de las primeras respuestas: la solicitud se registra inmediatamente, pero la IA continúa atendiendo FAQ durante la espera. Una vez que un colaborador toma el chat, la IA queda pausada.

**Reanudación:** solo mediante la acción explícita «Devolver a la IA» de un colaborador autorizado. No se reactiva automáticamente por tiempo, por inactividad ni por el envío de un mensaje humano.

### 4.3. Reutilización y creación de conversaciones

- Para un aspirante y un canal, SIRA reutiliza la conversación abierta existente.
- Se consideran abiertas las conversaciones en `ACTIVA`, `PENDIENTE_ASESOR` y `EN_ATENCION_HUMANA`.
- Los mensajes entrantes se agregan a esa conversación; no se crea una nueva conversación por cada mensaje ni por cambio de día.
- Si no existe una conversación abierta y la conversación anterior está `CERRADA`, se crea una nueva conversación `ACTIVA` y se conserva la anterior como cerrada y visible en el historial.
- Si ya existe otra conversación abierta para el mismo aspirante y canal, se reutiliza esa conversación aunque exista una conversación cerrada anterior.
- Si los datos históricos contienen más de una conversación abierta para el mismo aspirante y canal, EQ-129 debe tratarlo como una inconsistencia de datos y definir una resolución segura. No se deben fusionar ni seleccionar registros arbitrariamente.

El alcance inicial de esta regla es el canal WhatsApp contemplado por HU4.

### 4.4. Solicitud humana y ciclo de alerta

Cuando el aspirante expresa una solicitud humana reconocida:

1.  Registrar la solicitud.
2.  Cambiar la conversación de `ACTIVA` a `PENDIENTE_ASESOR`.
3.  Emitir el evento acordado para HU5.
4.  Generar una alerta para el ciclo de solicitud actual.
5.  Mantener la IA habilitada para FAQ mientras la conversación siga pendiente.
6.  No duplicar la solicitud ni la alerta si el aspirante repite la petición mientras continúa `PENDIENTE_ASESOR`.

Cuando el colaborador devuelve la conversación a la IA y esta vuelve a `ACTIVA`, una nueva solicitud humana inicia un nuevo ciclo y genera una nueva solicitud/alerta.

Si un administrador termina una intervención sobre una conversación que sigue sin colaborador asignado, la conversación vuelve a `PENDIENTE_ASESOR` en la bandeja sin asignar, la IA vuelve a responder FAQ y no se genera una alerta duplicada por la misma solicitud.

La idempotencia del webhook y de la creación de solicitudes debe impedir que una reentrega técnica de WhatsApp genere mensajes, solicitudes o alertas duplicadas.

### 4.5. Toma de conversación

- El colaborador asignado toma la conversación mediante un botón explícito «Tomar conversación».
- Abrir el detalle o visualizar el chat no equivale a tomarlo.
- Al pulsar el botón, SIRA registra quién tomó la conversación y cuándo.
- La conversación cambia a `EN_ATENCION_HUMANA`.
- La IA pasa a `PAUSADA`.
- Solo el actor humano que tiene el control puede enviar mensajes en ese turno.
- No se permiten dos intervenciones humanas simultáneas sobre la misma conversación.

Si el colaborador asignado no está disponible, la solicitud permanece pendiente para ese colaborador. La intervención administrativa autorizada es la excepción temporal. Si el colaborador causa baja o debe cambiarse permanentemente la cartera, la reasignación se resuelve mediante HU6.

### 4.6. Conversaciones sin colaborador asignado

- Si el aspirante solicita atención humana y `colaborador_id` es `NULL`, la conversación pasa a `PENDIENTE_ASESOR`.
- La conversación aparece en una bandeja de solicitudes sin asignar.
- La bandeja solo es visible para administradores del mismo campus que tengan el permiso explícito de intervención.
- No se asigna automáticamente a cualquier colaborador.
- Un administrador autorizado del mismo campus puede tomarla temporalmente.
- Cuando termina esa intervención, la conversación regresa a `PENDIENTE_ASESOR` en la bandeja sin asignar.
- La IA vuelve a responder FAQ mientras espera.
- No se genera una alerta duplicada por la misma solicitud pendiente.
- La asignación permanente, cuando corresponda, se realiza exclusivamente mediante HU6.

### 4.7. Intervención administrativa temporal

Un administrador puede consultar e intervenir una conversación ajena únicamente si cumple ambas condiciones:

1.  Tiene el permiso explícito de intervención de conversaciones.
2.  Pertenece al mismo campus del aspirante/conversación.

El rol de administrador por sí solo no concede acceso global. No se permite intervenir conversaciones de otros campus con este permiso.

La intervención administrativa es temporal:

- No modifica la asignación original del aspirante.
- El administrador toma el control temporal mediante una acción explícita.
- La IA queda pausada mientras el administrador tiene el control humano.
- Al terminar, se restaura el responsable y el estado que correspondían antes de la intervención.
- Si existía colaborador asignado, el control vuelve al colaborador original; no se realiza una reasignación permanente.
- Si no existía colaborador asignado, se restaura `PENDIENTE_ASESOR` en la bandeja sin asignar, la IA vuelve a responder FAQ y no se duplica la alerta.
- No se permite que el administrador y el colaborador original envíen mensajes simultáneamente.

Una reasignación permanente no se realiza desde el centro de mensajería: se ejecuta mediante HU6.

### 4.8. Detección de frases humanas

La lista inicial aprobada por Nomar contiene nueve expresiones:

1.  «Quiero hablar con una persona».
2.  «Quiero hablar con un asesor».
3.  «Necesito que me atienda alguien».
4.  «¿Me puede atender una persona?».
5.  «Quiero comunicarme con un colaborador».
6.  «Necesito atención humana».
7.  «No quiero hablar con el asistente automático».
8.  «Pásame con una persona».
9.  «¿Puedo hablar con una persona en lugar del asistente automático?» (`res-010`).

La lista es una lista blanca inicial. Se permiten variantes de escritura y sinónimos/expresiones equivalentes previamente aprobados. Los nuevos sinónimos no se incorporan automáticamente: deben aprobarse y añadirse a la lista controlada.

**Normalización:**

- Comparar sin distinguir mayúsculas/minúsculas.
- Normalizar acentos.
- Eliminar espacios al inicio/final y reducir espacios repetidos.
- Normalizar variaciones equivalentes de puntuación.
- Conservar intacto el mensaje original en el historial.
- Reconocer expresiones completas o patrones aprobados; no transferir por palabras aisladas.

**Negación y contexto:**

- «No quiero hablar con el asistente automático» sí es una solicitud humana, porque está expresamente incluida en la lista aprobada.
- «No necesito hablar con un asesor» no es una solicitud humana.
- Una frase ambigua, por ejemplo «¿El asesor está disponible?» o «Mi hermano habló con un asesor», no cambia el estado automáticamente. SIRA solicita confirmación antes de registrar la solicitud.
- Una coincidencia aislada con «persona», «asesor», «colaborador» o «humano» no es suficiente.

**Texto sugerido para aclarar una frase ambigua:**

> ¿Quieres que un colaborador continúe la conversación contigo?

La aclaración no cambia el estado hasta que el aspirante confirme.

### 4.9. Preguntas frecuentes dentro y fuera del horario humano

HU9 es la fuente oficial del horario de atención humana y del cálculo de la siguiente apertura.

- Dentro del horario, la IA puede responder FAQ y registrar solicitudes humanas.
- Fuera del horario, la IA también puede responder FAQ si HU10 devuelve una coincidencia suficientemente confiable.
- El horario humano no apaga por sí mismo la capacidad de responder FAQ.
- Cuando se registra una solicitud humana, la IA sigue respondiendo FAQ mientras la conversación está `PENDIENTE_ASESOR`.
- Cuando el colaborador toma la conversación, la IA se pausa.
- Si HU10 no encuentra una respuesta con el umbral definido en EQ-154, se utiliza la contingencia que corresponda a HU10. La IA no inventa respuestas ni simula que hay colaboradores disponibles.

### 4.10. Solicitud humana y pregunta FAQ en el mismo mensaje

Si el aspirante solicita una persona y formula una pregunta FAQ en el mismo mensaje, SIRA:

1.  Registra la solicitud humana y cambia a `PENDIENTE_ASESOR`.
2.  Consulta la FAQ mediante el contrato de HU10.
3.  Envía un solo mensaje combinado que incluya la confirmación de solicitud y la respuesta FAQ, cuando exista una respuesta válida.
4.  Si está fuera del horario, agrega en ese mismo mensaje la siguiente apertura calculada por HU9.
5.  Si no hay respuesta FAQ confiable, incluye la confirmación de solicitud y aplica la contingencia de HU10.

No se envían dos mensajes separados cuando ambas respuestas pueden combinarse en un solo mensaje.

### 4.11. Textos aprobados para el aspirante

Los siguientes textos fueron aprobados por Nomar como base. Los valores entre corchetes son variables que deben sustituirse antes del envío.

**A. Solicitud dentro del horario**

> Claro, ya registré tu solicitud para que un colaborador continúe la conversación contigo. Mientras tanto, también puedo ayudarte con preguntas frecuentes.

**B. Solicitud fuera del horario, con siguiente apertura**

> Claro, ya registré tu solicitud. En este momento estamos fuera del horario de atención. La siguiente apertura está programada para \[día\] a las \[hora\], hora de Sonora. Mientras esperas, puedo seguir ayudándote con preguntas frecuentes.

**C. No se encontró una apertura en la ventana de búsqueda de HU9**

> No encontramos una apertura disponible en la ventana de búsqueda de HU9. Tu solicitud quedó registrada. Mientras tanto, puedo seguir ayudándote con preguntas frecuentes.

El texto C ajusta la redacción inicial «en los próximos siete días» para no contradecir el cálculo real de HU9, que revisa la fecha actual y los siete días calendario siguientes.

**Actualización de `res-010`:** eliminar la restricción «dentro del horario de atención». La posibilidad de solicitar una persona debe expresarse como disponible en cualquier momento. Fuera de horario, el mensaje informa la siguiente apertura si existe.

### 4.12. Cálculo de la siguiente apertura

- Consultar la configuración vigente mediante la interfaz pública de lectura de HU9.
- Utilizar `calcularSiguienteApertura(fecha)`.
- Respetar los días habilitados, hora de inicio y zona horaria configurada.
- La siguiente apertura puede ser el mismo día si todavía no llega la hora de inicio.
- No sumar 24 horas ni asumir que el día calendario siguiente es hábil.
- Si el servicio devuelve `null`, conservar la solicitud pendiente y utilizar el texto C.
- No inventar fechas ni afirmar que nunca habrá atención.
- Mostrar la hora en la zona horaria institucional `America/Hermosillo`, conforme a la configuración actual de HU9.

La búsqueda actual de HU9 contempla el día actual y los siete días calendario siguientes. Si el contrato de HU9 cambia posteriormente, EQ-138 debe consumir la función pública y reflejar su comportamiento vigente, sin duplicar el algoritmo.

### 4.13. Primera respuesta `BOT_IA` y desbloqueo de la caja

La primera respuesta que habilita la caja de texto es una respuesta saliente de `BOT_IA` cuyo estado de entrega haya sido confirmado como `ENVIADO` mediante webhook de WhatsApp.

Reglas:

- Un HTTP 200 de aceptación de Meta no es suficiente.
- Mientras el mensaje permanezca `PENDIENTE`, la caja sigue bloqueada.
- Un mensaje `FALLIDO` no desbloquea la caja.
- Mensajes entrantes de `ASPIRANTE`, mensajes `SISTEMA` y mensajes `COLABORADOR` no sustituyen la primera respuesta `BOT_IA`.
- La regla se calcula en servidor; el frontend solo representa el valor devuelto por el servidor.
- La caja también respeta el estado de conversación y los permisos del actor.
- Si el aspirante solicita atención humana antes de recibir la primera respuesta `BOT_IA`, SIRA envía primero la confirmación automática como `BOT_IA`. Si además incluye una FAQ, se envía el mensaje combinado definido en §4.10. Esa salida cuenta como primera respuesta cuando el webhook confirma `ENVIADO`.
- Una vez confirmada como `ENVIADO`, la caja puede habilitarse para el colaborador autorizado; esto no permite enviar mientras otro actor humano tenga el control.

### 4.14. Auditoría

Se deben registrar, como mínimo, las siguientes acciones:

- Consultar una conversación ajena mediante permiso administrativo.
- Tomar una conversación.
- Enviar un mensaje como colaborador o administrador.
- Devolver la IA.
- Terminar una intervención administrativa y devolver el control al responsable original.
- Reasignar mediante HU6.
- Intentar acceder sin permiso y recibir rechazo.

Cada registro debe identificar el actor, la conversación/aspirante afectado, la acción, la fecha/hora y el resultado. Cuando la acción cambie el estado o el responsable, se conserva el valor anterior y el nuevo. Los intentos rechazados se auditan sin revelar el contenido de una conversación no autorizada.

La auditoría de reasignación permanente pertenece a HU6; EQ-127 exige que el centro de mensajería no la realice por su cuenta.

## 5. Matriz de estados y transiciones

| Evento                                                      | Estado anterior           | Estado resultante                                 | IA                      | Resultado                                                           |
|:------------------------------------------------------------|:--------------------------|:--------------------------------------------------|:------------------------|:--------------------------------------------------------------------|
| Conversación normal sin solicitud humana                    | — / nueva                 | `ACTIVA`                                          | FAQ habilitada          | Reutilizar una conversación abierta o crear una nueva si no existe. |
| Aspirante solicita una persona                              | `ACTIVA`                  | `PENDIENTE_ASESOR`                                | FAQ habilitada          | Registrar solicitud y una alerta.                                   |
| Aspirante repite solicitud mientras sigue pendiente         | `PENDIENTE_ASESOR`        | `PENDIENTE_ASESOR`                                | FAQ habilitada          | No duplicar solicitud ni alerta.                                    |
| Aspirante envía una FAQ mientras espera                     | `PENDIENTE_ASESOR`        | `PENDIENTE_ASESOR`                                | FAQ habilitada          | Responder si HU10 encuentra coincidencia suficiente.                |
| Colaborador asignado pulsa «Tomar conversación»             | `PENDIENTE_ASESOR`        | `EN_ATENCION_HUMANA`                              | Pausada                 | Registrar actor y hora.                                             |
| Administrador autorizado toma temporalmente                 | Estado previo restaurable | `EN_ATENCION_HUMANA` durante intervención         | Pausada                 | Conservar asignación original y auditar.                            |
| Administrador termina y había colaborador asignado          | Estado previo             | Restaurar estado/control del colaborador original | Según estado restaurado | No reasignar permanentemente.                                       |
| Administrador termina y no había colaborador asignado       | `EN_ATENCION_HUMANA`      | `PENDIENTE_ASESOR`                                | FAQ habilitada          | Regresar a bandeja sin asignar; no duplicar alerta.                 |
| Colaborador pulsa «Devolver a la IA»                        | `EN_ATENCION_HUMANA`      | `ACTIVA`                                          | Activa                  | Registrar actor y hora.                                             |
| Nueva solicitud después de devolver IA                      | `ACTIVA`                  | `PENDIENTE_ASESOR`                                | FAQ habilitada          | Crear nuevo ciclo y nueva alerta.                                   |
| Mensaje entrante a conversación `CERRADA`, sin otra abierta | `CERRADA` anterior        | Nueva `ACTIVA`                                    | FAQ habilitada          | Conservar la cerrada y crear conversación nueva.                    |
| Mensaje entrante si ya hay conversación abierta             | Cualquier estado abierto  | Mismo estado abierto                              | Según estado            | Reutilizar la conversación existente.                               |

`CERRADA` no tiene transición de cierre desde la interfaz durante Sprint 3. La creación de una conversación nueva ante un mensaje entrante no reabre ni modifica la conversación cerrada anterior.

## 6. Criterios de aceptación (Dado / Cuando / Entonces)

### CA-01 · Reutilizar conversación abierta

**Dado** que un aspirante tiene una conversación abierta en WhatsApp  
**Cuando** llega otro mensaje de ese mismo aspirante  
**Entonces** SIRA agrega el mensaje a la conversación abierta existente y no crea otra conversación.

### CA-02 · Mensaje a una conversación cerrada

**Dado** que el historial del aspirante contiene una conversación `CERRADA` y no existe otra conversación abierta  
**Cuando** llega un nuevo mensaje de WhatsApp  
**Entonces** SIRA conserva la conversación cerrada y crea una conversación nueva en `ACTIVA`.

### CA-03 · No duplicar conversaciones abiertas

**Dado** que existe una conversación abierta para el mismo aspirante y canal  
**Cuando** se recibe un mensaje nuevo  
**Entonces** se reutiliza esa conversación. Si los datos históricos muestran varias abiertas, el sistema no las fusiona ni elige una arbitrariamente; la inconsistencia se deriva a resolución controlada.

### CA-04 · Solicitud explícita de atención humana

**Dado** que una conversación está `ACTIVA`  
**Cuando** el aspirante envía una de las nueve expresiones aprobadas o una variante autorizada  
**Entonces** SIRA registra la solicitud, cambia a `PENDIENTE_ASESOR` y genera una sola alerta para el ciclo actual.

### CA-05 · IA mientras espera

**Dado** que una conversación está `PENDIENTE_ASESOR`  
**Cuando** el aspirante envía una pregunta FAQ  
**Entonces** la IA puede responder utilizando únicamente el conocimiento y el umbral definidos por HU10.

### CA-06 · No duplicar alerta durante la espera

**Dado** que la conversación ya está `PENDIENTE_ASESOR`  
**Cuando** el aspirante repite la solicitud humana o WhatsApp reentrega el mismo webhook  
**Entonces** no se crea otra solicitud ni otra alerta para el mismo ciclo.

### CA-07 · Nuevo ciclo de solicitud

**Dado** que una conversación volvió a `ACTIVA` mediante «Devolver a la IA»  
**Cuando** el aspirante solicita nuevamente atención humana  
**Entonces** SIRA registra un nuevo ciclo de solicitud y genera una nueva alerta.

### CA-08 · Toma explícita

**Dado** que una conversación está `PENDIENTE_ASESOR`  
**Cuando** el colaborador asignado pulsa «Tomar conversación»  
**Entonces** cambia a `EN_ATENCION_HUMANA`, la IA se pausa y queda registrado quién la tomó. Abrir el chat sin pulsar el botón no cambia el estado.

### CA-09 · No responder en paralelo con humano

**Dado** que la conversación está `EN_ATENCION_HUMANA`  
**Cuando** llega un mensaje del aspirante  
**Entonces** el mensaje se registra, pero la IA no envía una respuesta automática mientras el actor humano conserve el control.

### CA-10 · Devolver a la IA

**Dado** que un colaborador autorizado tiene una conversación en atención humana  
**Cuando** pulsa «Devolver a la IA»  
**Entonces** la conversación vuelve a `ACTIVA`, la IA se habilita y se registra quién realizó la acción y cuándo.

### CA-11 · Frase ambigua

**Dado** que el mensaje contiene una referencia ambigua a una persona asesora sin expresar claramente que desea atención humana  
**Cuando** el detector analiza el mensaje  
**Entonces** SIRA solicita confirmación y no cambia el estado hasta que el aspirante confirme.

### CA-12 · Negación y lista blanca

**Dado** que el aspirante escribe «No necesito hablar con un asesor»  
**Cuando** se analiza el mensaje  
**Entonces** no se crea una solicitud humana. La expresión aprobada «No quiero hablar con el asistente automático» sí se reconoce como solicitud humana.

### CA-13 · Normalización

**Dado** que una frase aprobada llega con diferencias de mayúsculas, acentos, espacios o puntuación  
**Cuando** el detector compara el mensaje  
**Entonces** reconoce la variante autorizada y conserva el texto original sin modificaciones en el historial.

### CA-14 · FAQ y solicitud humana en el mismo mensaje

**Dado** que un mismo mensaje contiene una solicitud humana y una pregunta FAQ con respuesta válida en HU10  
**Cuando** SIRA procesa el mensaje  
**Entonces** registra la solicitud y envía un único mensaje combinado con la confirmación y la respuesta FAQ.

### CA-15 · FAQ fuera de horario

**Dado** que el aspirante escribe fuera del horario de HU9 y no hay una conversación en atención humana  
**Cuando** pregunta algo que HU10 puede responder con suficiente confianza  
**Entonces** la IA responde la FAQ sin simular que un colaborador está disponible.

### CA-16 · Siguiente apertura del mismo día

**Dado** que el aspirante solicita atención humana antes de la apertura del mismo día  
**Cuando** HU9 devuelve una apertura posterior para esa misma fecha  
**Entonces** el mensaje informa la hora de apertura de ese mismo día, en la zona horaria institucional.

### CA-17 · Siguiente apertura posterior

**Dado** que el aspirante solicita atención humana fuera del horario y la próxima apertura es otro día  
**Cuando** HU9 calcula la siguiente apertura  
**Entonces** SIRA informa el día y hora devueltos por HU9, sin sumar 24 horas ni asumir un día hábil fijo.

### CA-18 · Sin apertura encontrada

**Dado** que HU9 devuelve `null` en su ventana de búsqueda  
**Cuando** se registra una solicitud humana fuera del horario  
**Entonces** SIRA conserva la solicitud y muestra el mensaje de que no encontró una apertura disponible en la ventana de búsqueda de HU9, sin inventar una fecha.

### CA-19 · Primera respuesta automática

**Dado** que la caja de texto está bloqueada  
**Cuando** el webhook confirma `ENVIADO` para la primera respuesta saliente `BOT_IA` de la conversación  
**Entonces** el servidor habilita la caja para el colaborador autorizado.

### CA-20 · Aceptación HTTP no desbloquea

**Dado** que Meta responde HTTP 200 a una solicitud de envío, pero el estado del mensaje permanece `PENDIENTE`  
**Cuando** se consulta el estado de la caja de texto  
**Entonces** la caja continúa bloqueada hasta que el webhook confirme `ENVIADO`.

### CA-21 · Solicitud humana antes de la primera respuesta

**Dado** que el aspirante solicita una persona antes de recibir una respuesta `BOT_IA`  
**Cuando** SIRA registra la solicitud  
**Entonces** envía una confirmación automática como `BOT_IA` (o el mensaje combinado si también hay una FAQ) y esa salida cuenta como primera respuesta solo después de que el webhook confirme `ENVIADO`.

### CA-22 · Colaborador sin asignación

**Dado** que el aspirante solicita atención humana y no tiene colaborador asignado  
**Cuando** SIRA registra la solicitud  
**Entonces** la conversación queda `PENDIENTE_ASESOR` en la bandeja sin asignar y no se asigna automáticamente a cualquier colaborador.

### CA-23 · Administrador mismo campus y permiso

**Dado** que un administrador intenta consultar o intervenir una conversación ajena  
**Cuando** tiene permiso explícito y pertenece al mismo campus del aspirante  
**Entonces** puede realizar la intervención temporal y todas sus acciones quedan auditadas.

### CA-24 · Acceso administrativo no autorizado

**Dado** que el administrador no tiene el permiso explícito o pertenece a otro campus  
**Cuando** intenta consultar o intervenir la conversación  
**Entonces** el servidor rechaza el acceso y registra el intento sin revelar el contenido.

### CA-25 · Intervención administrativa temporal con asignación

**Dado** que existe un colaborador asignado y un administrador autorizado interviene temporalmente  
**Cuando** el administrador termina su intervención  
**Entonces** se restaura el responsable/estado previo del colaborador original y no se modifica la asignación permanente.

### CA-26 · Intervención administrativa temporal sin asignación

**Dado** que una conversación sin colaborador asignado está en atención por un administrador autorizado  
**Cuando** el administrador termina su intervención  
**Entonces** vuelve a `PENDIENTE_ASESOR` en la bandeja sin asignar, la IA vuelve a responder FAQ y no se duplica la alerta.

### CA-27 · Reasignación permanente

**Dado** que se requiere cambiar permanentemente al colaborador responsable  
**Cuando** se realiza la reasignación  
**Entonces** se utiliza el flujo de HU6 y se conserva su auditoría; el centro de mensajería no realiza una reasignación paralela.

### CA-28 · Estado cerrado sin botón

**Dado** que una conversación tiene estado `CERRADA`  
**Cuando** se consulta desde el centro de mensajería  
**Entonces** se representa como cerrada y no ofrece botón de cierre ni permite respuestas automáticas en esa conversación.

### CA-29 · Auditoría administrativa

**Dado** que un administrador consulta, toma, envía, devuelve IA o intenta acceder sin permiso  
**Cuando** realiza la acción  
**Entonces** SIRA conserva el actor, acción, conversación, fecha/hora y resultado; las reasignaciones permanentes se auditan mediante HU6.

## 7. Dependencias y responsabilidades de Jira

| Ticket          | Responsable según Jira | Dependencia o contrato definido por EQ-127                                                                                                                                       |
|:----------------|:-----------------------|:---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| EQ-123          | Gabriel                | Incorporar los eventos de solicitud humana, cambio de estado, toma, intervención y devolución a IA al catálogo del bus.                                                          |
| EQ-125          | Sebastián              | Preparar datos semilla alineados con conversaciones `ACTIVA`, `PENDIENTE_ASESOR`, `EN_ATENCION_HUMANA`, `CERRADA` y sin asignación.                                              |
| EQ-126          | Leonel                 | Proveer reloj controlable y zona horaria Sonora para probar horarios y siguiente apertura.                                                                                       |
| EQ-128          | Nomar                  | Representar lista, estados, chat, caja bloqueada/habilitada, bandeja sin asignar y acciones autorizadas.                                                                         |
| EQ-129          | Gabriel                | Modelo canónico de conversación, mensaje e intervención; conservar/migrar historial de HU1/HU3; permitir varias conversaciones históricas por aspirante y una abierta por canal. |
| EQ-130          | Leonel                 | Simular mensajes entrantes, respuestas y cambios de hora para validar los escenarios.                                                                                            |
| EQ-131          | Gabriel                | Asociar el teléfono con aspirante/conversación e implementar idempotencia del webhook entrante.                                                                                  |
| EQ-132          | Gabriel                | Procesar estados de entrega de WhatsApp y soportar texto libre sin romper HU1. La confirmación webhook `ENVIADO` es requisito para EQ-134.                                       |
| EQ-133          | Gabriel                | Endpoints de lista/historial con paginación y autorización por cartera/campus.                                                                                                   |
| EQ-134          | Gabriel                | Regla de servidor para habilitar caja solo tras primera salida `BOT_IA` confirmada `ENVIADO`.                                                                                    |
| EQ-135          | Gabriel                | Toma, envío humano, pausa de IA, registro de intervención, evento y devolución manual.                                                                                           |
| EQ-136          | Gabriel                | Lista blanca de nueve expresiones, normalización, negación/contexto, solicitud única por ciclo y evento para HU5.                                                                |
| EQ-137          | Gabriel                | Responder FAQ usando HU10; en `PENDIENTE_ASESOR`, permitir FAQ; en `EN_ATENCION_HUMANA` y `CERRADA`, no responder automáticamente.                                               |
| EQ-138          | Gabriel                | Consumir HU9 para horario humano y siguiente apertura; respetar apertura del mismo día y `null`.                                                                                 |
| EQ-139          | Gabriel                | Canal SSE autenticado y aislamiento de mensajes/estados por colaborador y campus.                                                                                                |
| EQ-140 a EQ-143 | Leonel                 | Mostrar ícono, lista, panel de chat, caja, controles y acceso desde expediente conforme a estas reglas.                                                                          |
| EQ-144          | Gabriel                | Pruebas unitarias y de integración de los flujos de HU4.                                                                                                                         |
| EQ-145          | Nomar                  | Pruebas E2E, seguridad de cartera/XSS y aceptación con el PO de HU4.                                                                                                             |
| EQ-154          | Sebastián              | Definir/implementar puntuación y umbral de coincidencia FAQ consumido por EQ-137.                                                                                                |
| EQ-161          | Nomar                  | Definir tiempos, motivos, orden y regla de «no atendida» para HU5. EQ-127 solo establece cuándo se crea una solicitud/alerta y cuándo se evita duplicarla.                       |

### 7.1. Contratos que no deben duplicarse

- **Asignación permanente:** HU6 es la única vía de reasignación.
- **Horario y siguiente apertura:** HU9 es la única fuente; no crear un calendario paralelo.
- **FAQ y umbral:** HU10/EQ-154 define la coincidencia y la contingencia; HU4 consume ese contrato.
- **Estados de entrega:** EQ-132 procesa el webhook de estado; EQ-134 aplica el desbloqueo.
- **Eventos:** EQ-123 define nombres y payloads definitivos; EQ-127 establece el momento funcional que debe generar el evento.
- **Modelo de datos:** EQ-129 define tablas y migración; EQ-127 no prescribe nombres de columnas ni tablas nuevas.

## 8. Fuera del alcance de EQ-127

- Crear o modificar tablas, migraciones o índices.
- Elegir la tabla canónica del historial.
- Implementar endpoints REST, webhook, SSE o adaptadores.
- Construir el prototipo o pantallas finales.
- Implementar la detección automática o el motor de FAQ.
- Definir el umbral numérico de coincidencia de FAQ.
- Cambiar la asignación permanente desde el chat.
- Crear el botón o proceso para cerrar conversaciones.
- Configurar una cuenta real de WhatsApp Cloud API.
- Definir tiempos de alertas no atendidas de HU5; corresponde a EQ-161.

## 9. Validación del Product Owner

Jira solicita expresamente definir estos puntos **con el PO**. Las 42 decisiones de este documento son las decisiones consolidadas de Nomar; para cerrar formalmente EQ-127 debe quedar constancia de la validación del PO de HU4.

| Punto a validar con el PO   | Propuesta consolidada                                                                                                        |
|:----------------------------|:-----------------------------------------------------------------------------------------------------------------------------|
| Estados                     | `ACTIVA`, `PENDIENTE_ASESOR`, `EN_ATENCION_HUMANA`, `CERRADA` reservado sin botón de cierre.                                 |
| Pausa de IA                 | La IA sigue respondiendo FAQ en `PENDIENTE_ASESOR`; se pausa al tomar el colaborador.                                        |
| Reanudación                 | Acción manual «Devolver a la IA».                                                                                            |
| Detección humana            | Nueve expresiones iniciales, variantes normalizadas y sinónimos aprobados; ambigüedad requiere confirmación.                 |
| Solicitudes y alertas       | Una solicitud/alerta por ciclo; no duplicar mientras siga pendiente; nueva alerta tras reanudar IA y nueva solicitud.        |
| Conversación                | Reutilizar una conversación abierta por aspirante/canal; si la anterior está cerrada y no hay otra abierta, crear una nueva. |
| Sin asignación              | Bandeja sin asignar; administrador del mismo campus con permiso explícito puede intervenir temporalmente.                    |
| Intervención administrativa | Temporal, auditada, mismo campus; devolver al responsable/estado previo.                                                     |
| Horario                     | HU9 es la fuente oficial de jornada humana y siguiente apertura.                                                             |
| Primera respuesta           | La caja se habilita con webhook `ENVIADO` de la primera respuesta `BOT_IA`.                                                  |
| Mensaje combinado           | Solicitud humana y FAQ en un solo mensaje cuando ambas respuestas estén disponibles.                                         |
| Textos                      | Aprobar los tres textos de §4.11 y actualizar `res-010`.                                                                     |

**Registro de aprobación:**

- PO de HU4: pendiente de registrar.
- Fecha de revisión: pendiente.
- Resultado: pendiente de registrar.
- Observaciones del PO: pendiente de registrar.

No se debe marcar «aprobado por el PO» hasta completar este registro.

## 10. Checklist de entrega de EQ-127

- [x] Revisar la descripción, estimación y relación padre de EQ-127 en Jira.
- [x] Consolidar las 42 decisiones expresadas por Nomar.
- [x] Resolver la contradicción sobre el momento de pausa de la IA.
- [x] Definir estados, transiciones y comportamiento FAQ durante la espera.
- [x] Definir toma, intervención administrativa, devolución y bandeja sin asignar.
- [x] Definir reutilización de conversaciones y comportamiento ante `CERRADA`.
- [x] Definir frases, normalización, negación y aclaración.
- [x] Definir horario, siguiente apertura y mensaje cuando HU9 devuelve `null`.
- [x] Definir primera respuesta `BOT_IA` y confirmación webhook `ENVIADO`.
- [x] Definir auditoría, permisos y dependencias de otros tickets.
- [x] Redactar criterios de aceptación Dado/Cuando/Entonces.
- [ ] Revisar y aprobar con el PO de HU4.
- [ ] Adjuntar la versión aprobada a EQ-127 y actualizar Jira conforme al proceso del equipo.

## 11. Referencias revisadas

**Jira:** - EQ-127 — HU4-1. - EQ-116 — HU 4: Centro de mensajería híbrida y transición IA-humano. - EQ-123, EQ-125, EQ-126 y EQ-128 a EQ-145. - EQ-154 y EQ-161.

**Código y documentación SIRA:** - `src/modulos/monitoreo/aplicacion/obtener-conversacion.caso-uso.js` - `src/modulos/monitoreo/infraestructura/repositorio-monitoreo-postgres.js` - `src/modulos/mensajes-ia/` - `datos-semilla/mensajes-ia.json` - `src/modulos/mensajes/aplicacion/servicio-lectura-configuracion.js` - `src/modulos/mensajes/dominio/repositorio-configuracion.js` - `src/modulos/whatsapp/interfaz.js` - `src/modulos/whatsapp/adaptador-cloud-api.js` - `src/modulos/whatsapp/webhook.js` - `datos-semilla/permisos-sira.json` - `docker/postgres/migrations/01_esquema_aspirantes.sql` - `docker/postgres/migrations/02_ajuste_llaves_historial.sql` - `test/hu3-conversacion-rest.test.js` - `test/eq115-webhook-whatsapp.test.js` - `docs/decisiones/HU9-configuracion-parametros.md`

------------------------------------------------------------------------

**Resultado esperado:** EQ-127 queda funcionalmente definido por Nomar y listo para revisión del PO. Tras la aprobación formal, esta versión será la referencia de comportamiento para EQ-128 a EQ-145. No se requiere implementar código dentro de EQ-127.
