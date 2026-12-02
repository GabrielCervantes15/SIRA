# BASE-12 — Refinamiento funcional del Sprint 3

**Ticket:** EQ-121  
**Responsable:** Nomar Alberto Limón Quintero  
**Sprint:** EQ Sprint 3  
**Fecha:** 01/12/2026  
**Estado:** Propuesta documentada; pendiente de validación con el PO  
**Alcance:** Núcleo · HU4, HU5 y HU10

## 1. Objetivo

Refinar los escenarios de aceptación en formato Dado/Cuando/Entonces, revisar la línea base del Sprint 2 e identificar decisiones que deben confirmarse antes de desarrollar los módulos. Los escenarios de este documento son propuestas de refinamiento basadas en Jira y el repositorio; no sustituyen la aprobación del PO ni los contratos técnicos de cada módulo.

Historias: EQ-116 (HU4, Centro de mensajería híbrida y transición IA-humano), EQ-117 (HU10, Preparatorias y preguntas frecuentes) y EQ-118 (HU5, Alertas y notificaciones de inactividad).

## 2. Revisión del Sprint 2

Fuente: exportación de Jira entregada el 01/12/2026 y copia del repositorio con HEAD `c15e465` en `main`.

| Verificación | Resultado observado |
|---|---|
| Tickets del Sprint 2 | 54 de 54 en estado Finalizada |
| `npm run lint` con Node v22.16.0 | 160 archivos JavaScript verificados, sin errores |
| `npm test` | 464 pruebas aprobadas, 0 fallidas, 0 omitidas |
| Integración continua | Existe `.github/workflows/ci.yml`, con Node 20/22 y validación Docker; no se ejecutó GitHub Actions en esta revisión |
| Alcance de la revisión | Copia local del repositorio; no se ejecutaron pruebas manuales con usuarios, envíos reales de WhatsApp ni validación de despliegue |

### 2.1. Capacidades reutilizables

| Historia / base | Evidencia en el repositorio | Uso en Sprint 3 |
|---|---|---|
| HU1 | `docs/decisiones/HU1-reglas-lote-envio.md`, `test/eq90-unitarias-hu1.test.js`, `test/eq91-integracion-hu1.test.js`, `test/eq92-e2e-seguridad-hu1.test.js` | Conservar lotes, idempotencia, historial, reglas de aplicabilidad y aislamiento |
| HU2 y HU3 | `docs/contratos/monitoreo.md`, `test/hu3-conversacion-rest.test.js` | Cartera, expediente, historial y punto de entrada al chat |
| HU6B | `docs/contratos/colaboradores.md`, `test/eq70-transferencia-manual.test.js`, `test/hu6-baja-colaborador.test.js` | Conservar la reasignación y el aislamiento tras una transferencia |
| HU8 | `docs/decisiones/HU8-catalogo-mensajes.md`, `test/eq100-catalogo-mensajes.test.js` | Reutilizar catálogo de solo lectura y reglas de mensajes |
| HU9 | `docs/decisiones/HU9-configuracion-parametros.md`, `test/hu9-integracion-persistencia-autorizacion-hu1.test.js` | Horario vigente y parámetros mediante interfaz pública |
| WhatsApp | `docs/contratos/whatsapp.md`, `test/eq114-whatsapp.test.js`, `test/eq115-webhook-whatsapp.test.js` | Adaptador simulado, puerto de integración, webhook y estados de entrega |

### 2.2. Pendientes de verificación y riesgos

No hay tickets abiertos del Sprint 2 en la exportación. Sin embargo, se deben distinguir los cierres administrativos de las siguientes verificaciones o dependencias:

| ID | Hallazgo | Acción / referencia |
|---|---|---|
| P-01 | `docs/decisiones/HU1-envio-whatsapp.md` indica revisión pendiente del equipo y PO para la propuesta de envío; documenta cola en memoria no durable. | Confirmar política de pendientes y alcance de durabilidad con el equipo; preservar HU1 durante HU4. EQ-132 y EQ-124. |
| P-02 | No se verificó aprobación externa de las plantillas ni ejecución real de Cloud API en esta revisión. | Confirmar evidencias de EQ-79/EQ-115; no enviar mensajes reales para pruebas ordinarias. EQ-132 y EQ-176. |
| P-03 | Consentimiento proactivo depende de datos verificables de Mi Admisión; el repositorio no controla dicho portal. | Mantener bloqueo sin autorización verificable, conforme a HU8 y HU1. EQ-127/EQ-132. |
| P-04 | HU8 señala estados de Registro Escolar provisionales en el contexto del recordatorio documental. | Confirmar correspondencia vigente con EQ-27 y los estados utilizados por HU4/HU5. EQ-127/EQ-161. |
| P-05 | `docs/qa/matriz-trazabilidad.md` sigue identificada como esqueleto del Sprint 1. | Actualizar con las 11 HU, evidencias y escenarios aprobados en EQ-173. |
| P-06 | La guía `docs/qa/HU1-aceptacion-po.md` contiene casillas de demostración sin marcar. | Confirmar evidencias de aceptación del PO, sin inferir que no se hizo la demo. EQ-173/EQ-176. |
| P-07 | El modelo documentado reserva los esquemas `alertas` y `conocimiento`; HU3 ya usa `aspirantes.conversaciones_mensajes`. | Extender sin romper historial ni duplicar fuentes de datos. EQ-129/EQ-148/EQ-163. |

## 3. Reglas transversales vigentes que deben conservarse

- La cartera del colaborador determina el acceso al aspirante y su conversación. Los endpoints y eventos en tiempo real no deben revelar información de otra cartera.
- La zona horaria institucional es `America/Hermosillo`; se consulta la jornada vigente de HU9, no la hora del equipo cliente ni un horario fijo duplicado.
- HU9 define contadores independientes: espera de respuesta (24 h iniciales), contacto previo HU1 (48 h iniciales), recordatorio documental HU8 (24 h) y ventana WhatsApp (24 h desde el último entrante). Los dos primeros son configurables según HU9.
- La ventana WhatsApp abierta permite texto libre conforme a reglas aplicables; fuera de ella se requiere plantilla aprobada para el mensaje. Sin plantilla aplicable se bloquea. Los envíos proactivos requieren consentimiento verificable.
- HU8 permanece de solo lectura para Administrador y Colaborador. La generación de contenido desde HU10 no implica habilitar edición desde HU8.
- El envío saliente no modifica la última actividad académica ni el semáforo. Los módulos se comunican mediante interfaces públicas y eventos, respetando propiedad de esquemas.

## 4. HU4 — Centro de mensajería híbrida y transición IA-humano

### Escenarios propuestos de aceptación

| ID | Dado | Cuando | Entonces | Tickets relacionados |
|---|---|---|---|---|
| HU4-C01 | Un colaborador autenticado tiene aspirantes asignados con conversaciones | Abre el centro de mensajería o el botón Chat del expediente | Ve únicamente conversaciones de su cartera, puede abrir la correcta, consultar historial y distinguir origen y estado de los mensajes; el contador de no leídos se actualiza al marcarlos como leídos | EQ-133, EQ-139 a EQ-143 |
| HU4-C02 | Existe conversación sin primera respuesta entrante del aspirante | El colaborador intenta enviar texto libre | La caja permanece bloqueada y el servidor rechaza intentos no autorizados; al recibir la primera respuesta se vuelve a evaluar la disponibilidad de escritura según HU9, ventana WhatsApp y las reglas acordadas en EQ-127 | EQ-131, EQ-132, EQ-134, EQ-142 |
| HU4-C03 | La IA atiende una conversación de la cartera y el colaborador está autorizado para intervenir | El colaborador envía una respuesta manual o solicita intervenir | Se pausa la IA conforme al flujo acordado, se registra la intervención y el mensaje; al devolver la conversación a la IA se reanuda según la decisión de EQ-127, sin respuestas simultáneas ni mensajes duplicados | EQ-135, EQ-142 |
| HU4-C04 | El aspirante envía un mensaje solicitando atención humana, o su pregunta no tiene respuesta suficientemente confiable en HU10 | El sistema procesa el mensaje | Se registra el entrante una sola vez, se aplica contingencia sin inventar una respuesta y se escala conforme a la regla acordada; la petición de atención humana genera el evento para HU5 | EQ-131, EQ-136, EQ-137, EQ-154 |
| HU4-C05 | El aspirante inicia una conversación fuera de la jornada habilitada | El sistema consulta HU9 y procesa el primer entrante | Envía el aviso fuera de horario en lugar del saludo inicial; incluye el siguiente inicio de atención conforme a la definición que se apruebe en EQ-127. Los mensajes siguientes no repiten el aviso de inicio | EQ-126, EQ-138 |
| HU4-C06 | Se recibe dos veces el mismo identificador de mensaje o llega una actualización de entrega | Se procesa el webhook o simulador | No se duplica el mensaje; se actualiza el estado válido sin retroceder ni exponer información de otra cartera | EQ-130 a EQ-132, EQ-139 |
| HU4-C07 | El colaborador A intenta consultar o enviar en una conversación de B, o el mensaje incluye HTML/script | Se invoca el endpoint o se presenta el contenido | Se deniega acceso ajeno y el contenido se muestra como texto no ejecutable; se verifica también el aislamiento del canal SSE | EQ-133, EQ-135, EQ-139, EQ-145 |

### Decisiones pendientes — EQ-127

- Estados y transiciones de la conversación (incluida solicitud de humano), nombres técnicos y responsable de cada transición.
- Cuándo se pausa y reanuda la IA: intervención, envío, devolución manual o automática y tratamiento de mensajes concurrentes.
- Frases y variaciones de solicitud humana, y tratamiento de coincidencias ambiguas.
- Cómo conviven el primer entrante, el bloqueo temporal de HU9 y la expiración de ventana WhatsApp; precisar inicio de contacto mediante plantilla y vía de UI.
- Significado de siguiente día: propuesta de siguiente inicio de jornada habilitada, incluidos fines de semana; definir qué mostrar si no hay días habilitados y si la IA responde fuera del horario.
- Texto de contingencia y condición de escalamiento cuando HU10 no alcanza el umbral; coordinación con EQ-122 y EQ-154.

## 5. HU10 — Preparatorias y preguntas frecuentes

### Escenarios propuestos de aceptación

| ID | Dado | Cuando | Entonces | Tickets relacionados |
|---|---|---|---|---|
| HU10-C01 | Un administrador abre la pestaña Preparatorias | Busca una preparatoria o registra/edita una con datos válidos y logo opcional | Se muestra la lista con búsqueda y paginación; se guardan los datos válidos y el logo permitido; se rechazan CCT inválidos y duplicados según EQ-146 | EQ-148 a EQ-150, EQ-155 |
| HU10-C02 | Una preparatoria existe y el administrador dispone de sus documentos y trámites | Agrega o modifica los elementos del editor | Los elementos válidos se asocian a la preparatoria y permanecen disponibles para consulta, sin crear registros duplicados | EQ-151, EQ-156 |
| HU10-C03 | Un administrador edita una categoría de preguntas frecuentes | Guarda una categoría con al menos una pregunta válida o intenta guardarla vacía | Se persisten las preguntas y respuestas válidas; una categoría sin preguntas se rechaza con validación visible | EQ-152, EQ-157 |
| HU10-C04 | Se guardan datos de conocimiento aptos para generar mensajes | Se vuelve a guardar o modificar el mismo contenido | Se generan o regeneran los mensajes predefinidos de HU8 sin duplicados, conforme a las llaves acordadas; se muestra aviso y enlace al catálogo de solo lectura | EQ-153, EQ-158 |
| HU10-C05 | El bot consulta conocimiento para una pregunta del aspirante | Se encuentra o no una coincidencia que alcanza el umbral | Se devuelve una coincidencia y su puntuación si es aplicable, o ausencia de respuesta utilizable; HU4 decide contingencia y escalamiento, sin inventar datos | EQ-154, EQ-137 |
| HU10-C06 | Un colaborador sin privilegios administrativos intenta modificar conocimiento | Envía una solicitud de escritura | Se deniega la modificación en servidor; se conserva el acceso permitido al catálogo HU8 | EQ-149, EQ-152, EQ-160 |

### Decisiones pendientes — EQ-146

- Campos obligatorios de preparatoria, documentos y trámites; catálogo o captura libre; reglas de edición/eliminación.
- CCT: formato, normalización, unicidad y tratamiento de registros existentes sin CCT; validar contra datos reales o solo estructura según alcance.
- Categorías de FAQ, campos requeridos, duplicados y tratamiento de categorías vacías al eliminar su última pregunta.
- Llaves estables de mensajes HU8, variables, regeneración y comportamiento cuando se modifica o elimina el dato de origen.
- Tipos, dimensiones o tamaño permitido del logo, y fallback si no existe.
- Umbral y criterios de consulta del bot: decisión conjunta con EQ-127/EQ-154.

## 6. HU5 — Alertas y notificaciones de inactividad

### Escenarios propuestos de aceptación

| ID | Dado | Cuando | Entonces | Tickets relacionados |
|---|---|---|---|---|
| HU5-C01 | Se recibe un evento de solicitud de atención humana de HU4 para un aspirante asignado | El consumidor procesa el evento una o varias veces | Se crea una alerta para el colaborador correspondiente, con motivo y tiempo, sin duplicar la misma ocurrencia; se actualiza el contador y el panel | EQ-136, EQ-163, EQ-164, EQ-167, EQ-169 |
| HU5-C02 | Un aspirante satisface las condiciones de inactividad/elegibilidad acordadas y los parámetros de HU9 | La tarea programada detecta que alcanzó el umbral | Se genera la alerta aplicable una sola vez mientras permanezca en la misma condición; no se confunde el contacto previo de HU1 con inactividad académica y no se envía WhatsApp automáticamente por crear una alerta | EQ-165, EQ-171 |
| HU5-C03 | El aspirante tiene una alerta pendiente y su solicitud cambia a aceptada | Se procesa el cambio de estado | Se retiran las alertas pendientes conforme a la regla de HU5 y se conserva la trazabilidad que se acuerde en EQ-161 | EQ-166 |
| HU5-C04 | El colaborador tiene una alerta en su panel | Abre el menú y elige Chat, Expediente o Descartar | Navega al aspirante correcto o confirma el descarte definitivo; se actualiza el contador y se registra el descarte en la línea de tiempo de HU3, sin reaparecer por la misma ocurrencia | EQ-167 a EQ-170 |
| HU5-C05 | Existen alertas de dos colaboradores | Un colaborador consulta, recibe actualizaciones o intenta descartar una alerta ajena | Solo recibe sus alertas; se deniega la acción ajena y no se altera ningún dato | EQ-167, EQ-169, EQ-171, EQ-172 |

### Decisiones pendientes — EQ-161

- Eventos concretos que generan alertas y sus motivos; distinguir petición humana, contingencia del bot e inactividad.
- Origen del tiempo mostrado, formato relativo/absoluto, umbral de cada alerta y orden por prioridad o fecha.
- Definición de «no atendida», acción que marca atención y relación con leer, abrir chat o responder.
- Llave de deduplicación, momento en que se permite una nueva ocurrencia, descarte definitivo y archivado.
- Comportamiento al aceptar, rechazar o reasignar aspirantes; decidir tratamiento de alertas previas y nuevas.
- Frecuencia de evaluación de inactividad, eventos de actualización y comportamiento sin conexión SSE.

## 7. Dependencias y distribución del trabajo

| Definición / tarea | Habilita principalmente |
|---|---|
| EQ-121 | EQ-127, EQ-146, EQ-161 y coordinación BASE-13 a BASE-17 |
| EQ-127 | EQ-128 y desarrollo HU4 de Gabriel y Leonel |
| EQ-146 | EQ-147 y desarrollo HU10 de Sebastián |
| EQ-161 | EQ-162 y desarrollo HU5 de Leonel |
| EQ-122, EQ-154 | EQ-137: bot y conocimiento |
| EQ-136, EQ-139 | EQ-164 y EQ-169: alertas y tiempo real |
| EQ-128, EQ-147, EQ-162 | Referencias visuales para implementaciones de los módulos |
| EQ-145, EQ-160, EQ-172 | E2E, seguridad y aceptación después de implementar las historias |
| EQ-173 a EQ-176 | Trazabilidad, regresión, no funcionales y cierre documental |

Las historias opcionales HU7 (EQ-119) y HU11 (EQ-120) no son parte de este refinamiento. Se prioriza el núcleo; se atienden los opcionales según acuerdo del equipo y capacidad restante.

## 8. Validación del PO y criterio de cierre

- [x] Revisar estado del Sprint 2 en la exportación Jira.
- [x] Revisar repositorio, documentación y dependencias.
- [x] Ejecutar línea base automatizada y registrar resultados.
- [x] Redactar escenarios Dado/Cuando/Entonces para HU4, HU5 y HU10.
- [x] Identificar preguntas, riesgos y tickets que detallarán decisiones.
- [ ] Revisar escenarios con el PO y equipo; confirmar/corregir alcance.
- [ ] Registrar fecha, participantes, decisiones aprobadas y desacuerdos pendientes.
- [ ] Incorporar ajustes acordados y cerrar EQ-121 en Jira.

**Registro de validación:** pendiente. No se declara una reunión, aceptación del PO ni ejecución de pruebas de las nuevas historias que no hayan sucedido.

## 9. Referencias internas

- Jira: EQ-116 a EQ-176, exportación del Sprint 3; tickets del Sprint 2 y sus estados.
- `docs/decisiones/HU1-reglas-lote-envio.md`
- `docs/decisiones/HU1-envio-whatsapp.md`
- `docs/decisiones/HU8-catalogo-mensajes.md`
- `docs/decisiones/HU9-configuracion-parametros.md`
- `docs/contratos/monitoreo.md`, `docs/contratos/whatsapp.md`, `docs/contratos/colaboradores.md`
- `docs/modelado/modelo-de-datos.md`, `docs/arquitectura/propiedad-esquemas.md`
- `docs/qa/matriz-trazabilidad.md`, `docs/qa/HU1-aceptacion-po.md`
- `.github/workflows/ci.yml`, `package.json`
