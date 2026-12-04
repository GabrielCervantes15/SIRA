# Matriz de trazabilidad de pruebas — SIRA

**Tarea:** EQ-173 · QA-1 — Actualizar plan de pruebas y matriz de trazabilidad de las 11 historias
**Proyecto:** SIRA — CRM de Seguimiento de Aspirantes
**Sprint:** EQ Sprint 3
**Corte de fuentes:** `Jira(20261204-023218).csv` y `SIRA(20261204-023306).zip`
**Estado del ticket:** En curso · Responsable en Jira: Nomar Alberto Limón Quintero

## 1. Propósito y alcance

Esta matriz relaciona cada historia con sus criterios o reglas funcionales, casos de prueba, nivel de prueba, evidencia disponible y tareas de Jira.

El alcance contempla **11 historias**. Jira conserva HU6 dividida en dos épicas (HU6A, EQ-4; y HU6B, EQ-5), pero para el conteo funcional se consolidan como una sola HU6. HU7 y HU11 se incluyen para mantener la trazabilidad de las 11 historias, aunque Jira las clasifica como **opcionales** y no forman parte del núcleo obligatorio.

| Historia | Épica Jira | Alcance Sprint 3 | Fuente funcional principal | Situación de evidencia en el repositorio |
|---|---|---|---|---|
| HU1 · Disparo de mensajes automáticos | EQ-74 | Base existente | EQ-77, `HU1-reglas-lote-envio.md` | Suite unitaria, integración y E2E existente |
| HU2 · Monitoreo y filtrado | EQ-2 | Base existente | EQ-27 y tareas EQ-26–39 | Pruebas de filtros, servicio, semáforo y frontend |
| HU3 · Expediente y trazabilidad | EQ-3 | Base existente | EQ-40, tareas EQ-41–50 y diseño HU2/HU3 | Pruebas de detalle, historial, conversación y E2E |
| HU4 · Mensajería híbrida IA-humano | EQ-116 | Núcleo | EQ-127 y BASE-12 | Definición funcional disponible; pruebas propias HU4 aún pendientes |
| HU5 · Alertas e inactividad | EQ-118 | Núcleo | EQ-161 y BASE-12 | Definición operativa del equipo; pruebas HU5 pendientes |
| HU6 · Colaboradores y distribución | EQ-4 y EQ-5 | Base existente | EQ-52 y tareas EQ-51–73 | Pruebas unitarias, integración, E2E y transferencia |
| HU7 · Baja con período y reactivación | EQ-119 | Opcional | EQ-178–183 | Evidencia parcial compartida con HU6B; alcance por confirmar |
| HU8 · Catálogo de mensajes | EQ-75 | Base existente | EQ-93 y `HU8-catalogo-mensajes.md` | Pruebas unitarias, integración y E2E |
| HU9 · Configuración de mensajes | EQ-76 | Base existente | EQ-102 y `HU9-configuracion-parametros.md` | Pruebas unitarias, integración, autorización y E2E |
| HU10 · Preparatorias y preguntas frecuentes | EQ-117 | Núcleo | EQ-146 | Modelo y endpoints de preparatorias probados parcialmente; resto pendiente |
| HU11 · Métricas y desempeño | EQ-120 | Opcional | EQ-184–190 | Sin pruebas específicas ni definición funcional consolidada |

## 2. Convenciones

### 2.1 Tipos de prueba

| Código | Tipo | Propósito |
|---|---|---|
| U | Unitaria | Reglas de dominio, validadores, funciones puras y componentes aislados |
| I | Integración | Comunicación entre módulos, repositorios, eventos, adaptadores y persistencia |
| E2E | Extremo a extremo | Recorrido funcional completo desde la interfaz/API hasta el resultado |
| S | Seguridad | Autenticación, autorización, aislamiento de cartera/campus, validación de entradas y XSS |
| PERF | Rendimiento | Tiempo de respuesta, volumen, concurrencia y consumo de recursos |
| USA | Usabilidad | Comprensión, navegación, accesibilidad y ejecución de tareas con personas usuarias |
| M | Manual | Validación visual, proveedor externo, demostración o aceptación humana |
| CI | Integración continua | Lint, suite automatizada, scripts y validación de contenedores |

### 2.2 Estados de cobertura

- **Automatizado:** existe evidencia de prueba en el repositorio y la suite local ejecutada terminó sin fallos.
- **Parcial:** existe cobertura automatizada de una parte de la regla, pero no del flujo completo.
- **Pendiente de implementación/prueba:** Jira contempla el trabajo, pero no se encontró evidencia de prueba específica en el ZIP.
- **Manual pendiente:** requiere validación visual, proveedor real, personas usuarias o aceptación del PO.
- **Pendiente de definición:** la fuente funcional o los criterios aún deben precisarse antes de declarar cobertura.

Los identificadores `CP-HU*-NN` son claves de trazabilidad de esta matriz; no sustituyen el nombre de los subtests de `node:test`.

### 2.3 Criterios y autoridad de las fuentes

1. **Criterio aprobado por PO:** se identifica únicamente cuando el documento fuente lo declara expresamente.
2. **Línea base del equipo:** se utiliza para preparar pruebas, pero no se presenta como aprobación del PO.
3. **Criterio derivado de Jira/código:** se identifica como derivado cuando no hay un documento de aceptación consolidado en el repositorio.
4. El estado `Finalizada` de Jira no demuestra por sí solo que se ejecutó una prueba manual ni que existe un acta firmada de aceptación.

---

## 3. HU1 — Disparo de mensajes automáticos

**Épica:** EQ-74 · **Reglas funcionales:** EQ-77, aprobadas por el PO el 19/11/2026.
**Evidencia principal:** `docs/decisiones/HU1-reglas-lote-envio.md`, `docs/qa/HU1-aceptacion-po.md`.

| Criterio / regla | Caso de prueba | Tipo | Evidencia automatizada / manual | Jira | Estado |
|---|---|---|---|---|---|
| Aplicabilidad: cartera autenticada, semáforo distinto de verde, estados finales excluidos y contacto previo | CP-HU1-01 Verificar combinaciones de cartera, semáforo, estado y contacto previo | U, I | `eq90-unitarias-hu1.test.js`, `eq91-integracion-hu1.test.js` | EQ-81, EQ-83, EQ-90, EQ-91 | Automatizado |
| Inactividad mínima, unidades y límite inclusivo | CP-HU1-02 Probar días, semanas, meses y aspirantes justo en el límite temporal | U | `eq90-unitarias-hu1.test.js`, `eq81-vista-previa-lote.test.js` | EQ-81, EQ-90 | Automatizado |
| Filtros y vista previa | CP-HU1-03 Cambiar filtros, actualizar el conteo, impedir grupos vacíos y bloquear el envío con cero aspirantes | U, E2E | `eq90-unitarias-hu1.test.js`, `eq92-e2e-seguridad-hu1.test.js` | EQ-78, EQ-81, EQ-88, EQ-89, EQ-90, EQ-92 | Automatizado |
| Revalidación en servidor e idempotencia | CP-HU1-04 Recalcular al enviar y evitar lotes/eventos duplicados ante doble clic o reintento | U, I, E2E | `eq90-unitarias-hu1.test.js`, `eq91-integracion-hu1.test.js`, `eq92-e2e-seguridad-hu1.test.js` | EQ-83, EQ-90, EQ-91, EQ-92 | Automatizado |
| Mensaje personalizado desde HU8 | CP-HU1-05 Sustituir nombre y carrera; bloquear el envío si falta una variable | U | `eq84-mensaje-reactivacion.test.js`, `eq90-unitarias-hu1.test.js` | EQ-84, EQ-90 | Automatizado |
| WhatsApp: consentimiento, ventana, plantilla, reintentos y límite del proveedor | CP-HU1-06 Verificar elegibilidad del canal, plantilla y manejo de resultados del adaptador | U, I, M | `eq85-envio-whatsapp.test.js`, `eq91-integracion-hu1.test.js`, `eq92-e2e-seguridad-hu1.test.js`; envío real a número de prueba pendiente | EQ-79, EQ-85, EQ-90, EQ-91, EQ-92 | Parcial; proveedor real pendiente |
| Correo opcional e independencia de canales | CP-HU1-07 Enviar correo solo cuando se activa la casilla; comprobar fallos parciales sin detener el otro canal | U, I, E2E | `eq91-integracion-hu1.test.js`, `eq92-e2e-seguridad-hu1.test.js` | EQ-86, EQ-91, EQ-92 | Automatizado |
| Resultados, conteo e historial | CP-HU1-08 Registrar éxito/fallo por canal, actualizar última notificación y no alterar última actividad académica ni semáforo | U, I | `eq87-resultados-envio.test.js`, `eq91-integracion-hu1.test.js` | EQ-87, EQ-91 | Automatizado |
| Horario consultado desde HU9 | CP-HU1-09 Permitir consulta fuera de horario, rechazar envío y no programar el lote manual fuera de horario | U, I, E2E | `hu1-validacion-horario-servidor.test.js`, `eq90-unitarias-hu1.test.js`, `eq91-integracion-hu1.test.js`, `eq92-e2e-seguridad-hu1.test.js` | EQ-82, EQ-90, EQ-91, EQ-92 | Automatizado |
| Seguridad y aislamiento | CP-HU1-10 Rechazar rol incorrecto, sesión ausente, cartera ajena, entradas inválidas y valores maliciosos | S, E2E | `eq92-e2e-seguridad-hu1.test.js` | EQ-92 | Automatizado |
| Aceptación funcional y demostración | CP-HU1-11 Ejecutar la demostración completa y registrar resultado/observaciones del PO | M | `docs/qa/HU1-aceptacion-po.md`; acta y casillas siguen sin completar en el ZIP | EQ-92 | Manual pendiente |

**Nota:** la suite prueba el simulador/adaptadores y contiene un modo de simulacro de Cloud API. No se declara un envío real a Meta como ejecutado en esta revisión.

## 4. HU2 — Monitoreo y filtrado de aspirantes

**Épica:** EQ-2.
**Fuente:** EQ-27 y desglose EQ-26–39; `docs/diseno/vistas-hu2-hu3.md` sigue identificado como borrador pendiente de contraste visual con Figma.

| Criterio / regla | Caso de prueba | Tipo | Evidencia automatizada / manual | Jira | Estado |
|---|---|---|---|---|---|
| Reglas del semáforo | CP-HU2-01 Comprobar colores por estado/actividad, prioridad y orden de severidad | U | `semaforo.test.js` | EQ-27, EQ-37 | Automatizado |
| Catálogos de filtros y cartera | CP-HU2-02 Entregar filtros válidos y carreras correspondientes al colaborador autenticado | U, I | `monitoreo-filtros.test.js` | EQ-32, EQ-37, EQ-38 | Automatizado |
| Búsqueda y filtros combinables | CP-HU2-03 Combinar semáforo, carrera, preparatoria, período y estado; búsqueda parcial sin distinguir acentos/mayúsculas | U, I | `monitoreo-listar-aspirantes.test.js`, `monitoreo-servicio.test.js` | EQ-29, EQ-37, EQ-38 | Automatizado |
| Interruptor de aceptados | CP-HU2-04 Ocultar aceptados por defecto e incluirlos al activar el interruptor | U, E2E | `monitoreo-listar-aspirantes.test.js`, `monitoreo-servicio.test.js`, `frontend-hu6-hu2-funciones.test.js` | EQ-30, EQ-37, EQ-39 | Automatizado |
| Orden y paginación | CP-HU2-05 Ordenar por un campo, ascendente/descendente, con total y página acotada | U, I | `monitoreo-listar-aspirantes.test.js`, `monitoreo-servicio.test.js` | EQ-28, EQ-31, EQ-33, EQ-37 | Automatizado |
| Interfaz y estados | CP-HU2-06 Verificar filtros, limpiar, selección de fila, carga, error y estado vacío | U, E2E, USA | `frontend-hu6-hu2-funciones.test.js`; contraste visual de Figma pendiente | EQ-26, EQ-34, EQ-35, EQ-36 | Parcial |
| Autorización y aislamiento | CP-HU2-07 Impedir acceso sin sesión y exposición de aspirantes de otra cartera | I, S | `monitoreo-filtros.test.js`, `monitoreo-listar-aspirantes.test.js`, `monitoreo-servicio.test.js` | EQ-29, EQ-38 | Automatizado |
| Rendimiento con volumen | CP-HU2-08 Medir consultas y paginación con miles de aspirantes y registrar tiempos | PERF | No se encontró una prueba de carga reproducible en `test/` | EQ-28, EQ-39, EQ-22 | Pendiente |

**Nota:** la matriz conserva el comportamiento observado en pruebas. El documento de vistas de HU2/HU3 no debe tratarse como diseño visual aprobado mientras siga marcado como borrador.

## 5. HU3 — Consulta del expediente y trazabilidad del aspirante

**Épica:** EQ-3.
**Fuente:** EQ-40 y tareas EQ-41–50; `docs/diseno/vistas-hu2-hu3.md` y `docs/modelado/esquema-aspirantes-hu3.md`.

| Criterio / regla | Caso de prueba | Tipo | Evidencia automatizada / manual | Jira | Estado |
|---|---|---|---|---|---|
| Detalle del aspirante | CP-HU3-01 Devolver datos del expediente propio; 401 sin sesión, 403 cartera ajena y 404 inexistente | U, I, S | `monitoreo-detalle-caso-uso.test.js`, `monitoreo-detalle-http.test.js` | EQ-42, EQ-49 | Automatizado |
| Línea de tiempo unificada | CP-HU3-02 Mezclar eventos definidos y ordenar del más reciente al más antiguo con desempate estable | U, I | `monitoreo-historial.test.js`, `monitoreo-servicio.test.js` | EQ-40, EQ-43, EQ-48, EQ-49 | Automatizado |
| Filtros de historial y carga incremental | CP-HU3-03 Validar rangos, límites inclusivos, paginación y rechazo de rangos inválidos | U, I | `monitoreo-historial.test.js` | EQ-43, EQ-48, EQ-49 | Automatizado |
| Estado vacío y motivos | CP-HU3-04 Mostrar expediente sin movimientos y reflejar eventos/causas de rechazo cuando existan | I, E2E | `monitoreo-servicio.test.js`, `monitoreo-historial.test.js` | EQ-45, EQ-49 | Automatizado |
| Consulta de conversación | CP-HU3-05 Obtener mensajes del aspirante en orden cronológico y validar propiedad de cartera | U, I, S | `hu3-conversacion-rest.test.js` | EQ-44, EQ-49 | Automatizado |
| Recorrido completo | CP-HU3-06 Login → lista → expediente → historial → chat; comprobar errores y aislamiento | E2E, S, M | `eq50-e2e-expediente.test.js`; acta PO independiente no localizada | EQ-46, EQ-47, EQ-50 | Automatizado; aceptación manual no acreditada |

## 6. HU4 — Centro de mensajería híbrida y transición IA-humano

**Épica:** EQ-116 · **Línea base funcional:** EQ-127 y escenarios HU4-C01–C07 de BASE-12.
**Estado de autoridad:** EQ-127 contiene decisiones consolidadas del equipo y criterios detallados; el registro de validación del PO está pendiente.
**Tickets de prueba:** EQ-144 (unitarias/integración) y EQ-145 (E2E/seguridad/PO), ambos pendientes en el Jira recibido.

| Criterio / regla | Caso de prueba | Tipo | Evidencia esperada | Jira | Estado |
|---|---|---|---|---|---|
| Conversación abierta/cerrada | CP-HU4-01 Reutilizar conversación abierta; ante una cerrada sin otra abierta, crear una nueva sin modificar la anterior | U, I | Prueba de repositorio/caso de uso y webhook | EQ-129, EQ-131, EQ-144 | Pendiente |
| Entrada idempotente | CP-HU4-02 Reentregar el mismo `wamid`/webhook y comprobar que no duplica mensaje ni conversación | U, I | Prueba de webhook y deduplicación | EQ-131, EQ-144 | Pendiente |
| Solicitud humana | CP-HU4-03 Reconocer frases autorizadas, normalización, negación y ambigüedad; crear una solicitud por ciclo | U, I | Pruebas de detector y transición | EQ-127, EQ-136, EQ-144 | Pendiente |
| Estados y control de IA | CP-HU4-04 Verificar `ACTIVA`, `PENDIENTE_ASESOR`, `EN_ATENCION_HUMANA` y reglas de pausa/reanudación | U, I, E2E | Pruebas de estados, concurrencia y acciones | EQ-127, EQ-135, EQ-142, EQ-144 | Pendiente |
| Atención humana | CP-HU4-05 Tomar conversación, registrar actor/fecha, impedir respuestas IA simultáneas y devolver a IA | I, E2E | Prueba de flujo asesor/IA | EQ-135, EQ-142, EQ-145 | Pendiente |
| Primera respuesta confirmada | CP-HU4-06 Desbloquear caja solo tras webhook `ENVIADO` de primera salida `BOT_IA`; HTTP 200 sin confirmación no desbloquea | U, I | Pruebas de estado de entrega y regla de servidor | EQ-132, EQ-134, EQ-144 | Pendiente |
| FAQ y contingencia | CP-HU4-07 Responder con conocimiento HU10 solo si alcanza el umbral; si no, no inventar respuesta y escalar | U, I, E2E | Pruebas de integración HU10/EQ-154 y contingencia | EQ-137, EQ-154, EQ-144 | Pendiente |
| Horario y siguiente apertura | CP-HU4-08 Usar HU9 para apertura del mismo día, día posterior o `null`, sin inventar fecha | U, I | Pruebas con reloj controlado y zona institucional | EQ-126, EQ-138, EQ-144 | Pendiente |
| SSE, contador y reconexión | CP-HU4-09 Validar canal autenticado, no leídos, reconexión y aislamiento por cartera/campus | I, S, E2E | Pruebas de conexión, sesión y eventos | EQ-139, EQ-140, EQ-145 | Pendiente |
| Interfaz y seguridad | CP-HU4-10 Verificar lista, chat, origen, estados, caja bloqueada/habilitada, XSS y acceso desde expediente | E2E, S, USA | Pruebas visuales y E2E; Figma compartido como referencia visual, con validación visual pendiente | EQ-128, EQ-141, EQ-142, EQ-143, EQ-145 | Pendiente |

**Evidencia previa reutilizable:** `eq115-webhook-whatsapp.test.js` prueba el webhook de la integración base. No sustituye las pruebas de HU4, sus estados de conversación, intervención, SSE ni UI.

## 7. HU5 — Alertas y notificaciones de inactividad

**Épica:** EQ-118 · **Línea base funcional:** EQ-161 y escenarios HU5-C01–C05 de BASE-12.
**Estado de autoridad:** las siete selecciones de EQ-161 son propuestas operativas del equipo; el documento declara expresamente que no son acuerdos aprobados por el PO.
**Tickets de prueba:** EQ-171 (unitarias/integración) y EQ-172 (E2E/PO), pendientes en el Jira recibido.

| Criterio / regla | Caso de prueba | Tipo | Evidencia esperada | Jira | Estado |
|---|---|---|---|---|---|
| Solicitud humana por ciclo | CP-HU5-01 Crear alerta al pasar a `PENDIENTE_ASESOR`; reintentos o solicitudes repetidas no duplican el ciclo | U, I | Consumidor idempotente y llave por ciclo | EQ-136, EQ-163, EQ-164, EQ-171 | Pendiente |
| Contingencia del bot | CP-HU5-02 Crear alerta por mensaje entrante sin FAQ confiable; combinar solicitud humana y contingencia en una sola alerta | U, I | Pruebas por mensaje y reentrega de evento | EQ-137, EQ-154, EQ-164, EQ-171 | Pendiente |
| Inactividad | CP-HU5-03 Calcular siete días naturales/168 h desde último mensaje entrante, sin reutilizar contadores HU1 ni semáforo | U, I | Reloj controlado, casos frontera y tarea programada | EQ-165, EQ-171 | Pendiente |
| Nuevo episodio | CP-HU5-04 Un nuevo mensaje entrante inicia otro episodio; la misma ocurrencia no se duplica | U, I | Pruebas de deduplicación por episodio | EQ-165, EQ-171 | Pendiente |
| Prioridad y tiempo | CP-HU5-05 Ordenar solicitud humana, contingencia e inactividad; mostrar tiempo relativo y fecha exacta en `America/Hermosillo` | U, I, E2E | Pruebas de orden y formato de fechas | EQ-163, EQ-167, EQ-169, EQ-171 | Pendiente |
| Atención según motivo | CP-HU5-06 Abrir no atiende; tomar conversación atiende solicitud humana; respuesta humana `ENVIADO` atiende contingencia/inactividad; fallo conserva pendiente | U, I, E2E | Pruebas de transición por motivo y estado de envío | EQ-164, EQ-167, EQ-171 | Pendiente |
| Descarte y cierre automático | CP-HU5-07 Descartar con confirmación; `ACEPTADA`/`RECHAZADA` cierra pendientes; `CONSTANCIA_RECHAZADA` no los cierra | U, I | Pruebas de estado y línea de tiempo | EQ-166, EQ-168, EQ-171 | Pendiente |
| Reasignación | CP-HU5-08 Transferir alertas pendientes con el mismo registro e historial al nuevo responsable por HU6 | I, S | Pruebas de integración de cartera | EQ-166, EQ-171 | Pendiente |
| Acceso por cartera/campus | CP-HU5-09 Impedir listar, recibir o modificar alertas ajenas y validar permisos administrativos; mantener pendiente el destinatario de alertas de contingencia/inactividad cuando no existe colaborador asignado, porque EQ-161 no define esa ruta | I, S, E2E | Pruebas de autorización y SSE | EQ-167, EQ-169, EQ-172 | Pendiente |
| Panel y aceptación | CP-HU5-10 Validar contador, menú, chat, expediente, descarte y aceptación funcional | E2E, USA, M | Pruebas UI y acta de PO | EQ-162, EQ-169, EQ-170, EQ-172 | Pendiente |

## 8. HU6 — Registro, distribución, inactivación y transferencia

**Épicas:** EQ-4 (HU6A) y EQ-5 (HU6B), consolidadas como HU6 para el conteo de 11 historias.
**Fuente:** EQ-52 y tareas EQ-51–73. La matriz conserva los escenarios implementados y probados; no inventa una nueva acta de aceptación del PO.

| Criterio / regla | Caso de prueba | Tipo | Evidencia automatizada / manual | Jira | Estado |
|---|---|---|---|---|---|
| Identidad y borrador | CP-HU6-01 Consultar identidad, validar ID duplicado, exigir campus y guardar/recuperar borrador | U, I, E2E | `registro-colaboradores-http.test.js`, `borradores-colaboradores.test.js`, `hu6-colaboradores-http.test.js` | EQ-55, EQ-56, EQ-62 | Automatizado |
| Asignación de carreras | CP-HU6-02 Exigir al menos una carrera válida del campus y permitir recuperar selección | U, I | `hu6-20-unitarias-reparto-validaciones.test.js`, `hu6-colaboradores-http.test.js` | EQ-57, EQ-63, EQ-65 | Automatizado |
| Distribución equitativa | CP-HU6-03 Cubrir un colaborador, varios, carreras desbalanceadas/compartidas, inactivos, empates y determinismo | U | `hu6-20-unitarias-reparto-validaciones.test.js`, `distribucion-carreras.test.js` | EQ-58, EQ-65 | Automatizado |
| Confirmación transaccional | CP-HU6-04 Confirmar alta, conservar cartera/expediente, publicar evento y revertir si falla una operación | I | `hu6-21-integracion.test.js` | EQ-59, EQ-66 | Automatizado |
| Notificación de alta/cambio | CP-HU6-05 Enviar avisos con reintentos, evitar duplicados y no incluir datos sensibles innecesarios | I, S | `hu6-21-integracion.test.js`, `hu6-notificaciones-correo.test.js` | EQ-60, EQ-61, EQ-66 | Automatizado |
| Recorrido de registro | CP-HU6-06 Ejecutar registro completo, bloqueos por campus/carrera y validación de resultado | E2E | `hu6-registro-completo-e2e.test.js` | EQ-67 | Automatizado |
| Inactivación y reasignación | CP-HU6-07 Bloquear único colaborador activo; repartir solo entre activos del mismo campus; bloquear acceso posterior | U, I, E2E, S | `hu6-20-unitarias-reparto-validaciones.test.js`, `hu6-21-integracion.test.js`, `hu6-inactivar-colaborador.test.js`, `hu6-baja-colaborador.test.js`, `reasignacion-baja.test.js` | EQ-69, EQ-72 | Automatizado |
| Transferencia especial | CP-HU6-08 Exigir casilla habilitada, permitir solo expediente de otro campus, conservar bitácora y revertir ante fallo | U, I, S | `eq70-transferencia-manual.test.js`, `hu6-casos-especiales-frontend.test.js` | EQ-70, EQ-73 | Automatizado |
| Aislamiento, roles e interfaz | CP-HU6-09 Restringir administración, mostrar estados de carga/error y no exponer carteras ajenas | I, E2E, S, USA | `hu6-colaboradores-http.test.js`, `hu6-colaboradores-modulo.test.js`, `frontend-hu6-hu2-funciones.test.js` | EQ-62–68, EQ-72–73 | Automatizado; revisión visual manual pendiente |

## 9. HU7 — Baja con período y reactivación (opcional)

**Épica:** EQ-119 · **Alcance:** opcional.
**Pendiente clave:** EQ-178 debe confirmar qué parte ya cubrió HU6B y qué comportamiento adicional corresponde realmente a HU7.

| Criterio / regla | Caso de prueba | Tipo | Evidencia / dependencia | Jira | Estado |
|---|---|---|---|---|---|
| Delimitación de HU7 frente a HU6B | CP-HU7-01 Comparar baja indefinida, baja por período, reasignación e inactivación ya implementadas para evitar duplicar alcance | M | Jira EQ-69–73, `README`, `hu6-baja-colaborador.test.js`, `hu6-inactivar-colaborador.test.js` | EQ-178 | Pendiente de definición |
| Baja por período | CP-HU7-02 Validar fechas, período vencido, evento de baja y persistencia de inicio/fin | U, I | Hay cobertura parcial de validación/evento en pruebas compartidas de HU6; no demuestra reactivación | EQ-179, EQ-183 | Parcial |
| Reactivación y redistribución | CP-HU7-03 Probar reactivación manual/automática, reparto, correos, UI y recorrido completo | U, I, E2E, M | No se encontró suite específica de reactivación en el ZIP | EQ-180, EQ-181, EQ-182, EQ-183 | Pendiente |

**Nota:** el repositorio y README ya muestran soporte para representar bajas por período en parte del flujo. Esto no permite declarar HU7 completa: la reactivación manual/automática y sus criterios deben confirmarse en EQ-178 y probarse en EQ-183.

## 10. HU8 — Consulta de mensajes predefinidos de la IA

**Épica:** EQ-75 · **Definición funcional:** EQ-93, cerrada con el PO.
**Contrato:** `docs/decisiones/HU8-catalogo-mensajes.md` y `docs/contratos/catalogo-mensajes.md`.

| Criterio / regla | Caso de prueba | Tipo | Evidencia automatizada / manual | Jira | Estado |
|---|---|---|---|---|---|
| Modelo, semilla y variables | CP-HU8-01 Validar categorías ENVIO/RESPUESTA, variables, texto/llaves y equivalencia entre semilla JSON y SQL | U, I | `eq100-catalogo-mensajes.test.js` | EQ-95, EQ-100 | Automatizado |
| Listado | CP-HU8-02 Consultar por categoría, filtro, búsqueda y paginación; validar roles y 401 | U, I, S | `eq100-catalogo-mensajes.test.js` | EQ-96, EQ-100 | Automatizado |
| Detalle y vista previa | CP-HU8-03 Sustituir variables, mostrar reglas, limitar entradas, devolver 400/404 y no modificar catálogo | U, I | `eq100-catalogo-mensajes.test.js` | EQ-97, EQ-100 | Automatizado |
| Solo lectura y recorrido | CP-HU8-04 Recorrer ambas categorías, detalle y reglas; rechazar operaciones de escritura | I, E2E, S, M | `eq100-catalogo-mensajes.test.js`, `eq101-e2e-catalogo-mensajes.test.js`; aceptación del PO no se presume por el test automatizado | EQ-98, EQ-99, EQ-101 | Automatizado; aceptación manual no acreditada |

## 11. HU9 — Configuración del envío de mensajes automáticos

**Épica:** EQ-76 · **Definición funcional:** EQ-102, aprobada por el PO.
**Contrato:** `docs/decisiones/HU9-configuracion-parametros.md`.

| Criterio / regla | Caso de prueba | Tipo | Evidencia automatizada / manual | Jira | Estado |
|---|---|---|---|---|---|
| Modelo y parámetros | CP-HU9-01 Persistir jornada por día, zona horaria y contadores con valores iniciales definidos | U, I | `hu9-configuracion-mensajes.test.js` | EQ-104, EQ-111 | Automatizado |
| Validaciones y límites | CP-HU9-02 Rechazar valores inválidos, unidades no permitidas, rangos invertidos y horarios fuera de jornada | U | `hu9-pruebas-unitarias-validaciones-componentes.test.js`, `hu9-configuracion-mensajes.test.js` | EQ-107, EQ-111 | Automatizado |
| Zona horaria y siguiente apertura | CP-HU9-03 Comprobar fronteras horarias, fin de semana, jornada deshabilitada y siguiente apertura en `America/Hermosillo` | U, I | `hu9-configuracion-mensajes.test.js`, `hu9-pruebas-unitarias-validaciones-componentes.test.js` | EQ-105, EQ-111 | Automatizado |
| Autorización y UI | CP-HU9-04 Solo Administrador consulta/modifica; validar formulario, mensajes por campo y errores | U, I, S, E2E | `hu9-pruebas-unitarias-validaciones-componentes.test.js`, `hu9-configuracion-mensajes.test.js`, `hu9-navegacion-admin.test.js` | EQ-106, EQ-109, EQ-110, EQ-111 | Automatizado |
| Persistencia, bitácora e integración HU1 | CP-HU9-05 Guardar/leer, rollback, evento de refresco y efecto inmediato en vista previa/envío HU1 | I, S | `hu9-integracion-persistencia-autorizacion-hu1.test.js`, `hu9-bitacora-evento-configuracion.test.js` | EQ-108, EQ-112 | Automatizado |
| Aceptación del flujo | CP-HU9-06 Configurar, guardar, intentar valores inválidos y demostrar el efecto en HU1 | E2E, M | `hu9-integracion-persistencia-autorizacion-hu1.test.js`; aceptación PO según registro de EQ-113 | EQ-113 | Automatizado; acta independiente no localizada |

## 12. HU10 — Preparatorias y preguntas frecuentes

**Épica:** EQ-117 · **Definición funcional:** EQ-146.
**Autoridad:** EQ-146 declara una línea base operativa del equipo y que la validación del PO no está disponible.
**Evidencia actual:** `eq148-modelo-conocimiento.test.js` y `eq149-preparatorias-http.test.js`. EQ-152 aparece En curso; EQ-147, EQ-150, EQ-151 y EQ-153–160 siguen pendientes en el Jira recibido.

| Criterio / regla | Caso de prueba | Tipo | Evidencia automatizada / manual | Jira | Estado |
|---|---|---|---|---|---|
| Separación de módulos y modelo | CP-HU10-01 Mantener Preparatorias y FAQ independientes; validar tablas, restricciones y semilla | U, I | `eq148-modelo-conocimiento.test.js` | EQ-148, EQ-159 | Automatizado parcialmente |
| CCT opcional y única | CP-HU10-02 Crear plantel sin CCT; normalizar, rechazar duplicados y proteger integridad | U, I, S | `eq148-modelo-conocimiento.test.js`, `eq149-preparatorias-http.test.js` | EQ-148, EQ-149, EQ-159 | Automatizado |
| Documentos e instrucciones | CP-HU10-03 Usar catálogo común fijo y conservar instrucciones distintas por plantel | U, I | `eq148-modelo-conocimiento.test.js`, `eq149-preparatorias-http.test.js` | EQ-148, EQ-149, EQ-151, EQ-156 | Automatizado parcialmente |
| Conteo de aspirantes | CP-HU10-04 Calcular el número desde registros de SIRA e ignorar un conteo enviado por el cliente | I, S | `eq148-modelo-conocimiento.test.js`, `eq149-preparatorias-http.test.js` | EQ-148, EQ-149 | Automatizado |
| Trámites por plantel | CP-HU10-05 Mantener lista hija de trámites y validar edición/eliminación en cascada | U, I | `eq148-modelo-conocimiento.test.js`; falta recorrido de interfaz | EQ-151, EQ-156, EQ-159 | Parcial |
| Categorías y FAQ | CP-HU10-06 Exigir al menos una pregunta válida, validar pregunta/respuesta y proteger categorías asociadas | U, I, S | `eq148-modelo-conocimiento.test.js`; endpoints FAQ de EQ-152 en desarrollo | EQ-152, EQ-157, EQ-159 | Parcial |
| Alcance general/específico | CP-HU10-07 No devolver FAQ específica de otro programa/proceso | U, I | Validaciones de dominio en `eq148-modelo-conocimiento.test.js`; consulta del bot aún pendiente | EQ-154, EQ-159 | Parcial |
| Integración idempotente con HU8 | CP-HU10-08 Crear/actualizar el mensaje `respuesta` con llave estable, sin duplicar ni dejar contenido obsoleto | U, I | No se encontró prueba específica de generación HU10→HU8 en el ZIP | EQ-153, EQ-159 | Pendiente |
| Logo, interfaz, consulta bot y aceptación | CP-HU10-09 Validar carga/entrega de logo, formularios, búsqueda, FAQ, API de bot y E2E | I, E2E, S, USA, M | No se encontró suite E2E/UI específica HU10 | EQ-147, EQ-150, EQ-154–160 | Pendiente |

## 13. HU11 — Métricas y desempeño (opcional)

**Épica:** EQ-120 · **Alcance:** opcional.
**Fuente disponible:** tareas EQ-184–190. No se encontró definición funcional consolidada de fórmulas, filtros ni cupo por carrera en el ZIP.

| Criterio / regla | Caso de prueba | Tipo | Evidencia / dependencia | Jira | Estado |
|---|---|---|---|---|---|
| Fórmulas y datos de entrada | CP-HU11-01 Definir con PO/equipo fórmulas, filtros, fuente y calidad del dato de cupo por carrera antes de crear oráculos | M | No existe línea base de aceptación en el ZIP | EQ-184 | Pendiente de definición |
| Consultas y endpoints | CP-HU11-02 Comparar conteos y seis métricas contra un conjunto de datos conocido; validar filtros y autorización | U, I, S, PERF | No se encontraron pruebas ni implementación específica HU11 | EQ-186, EQ-187, EQ-188, EQ-190 | Pendiente |
| Tablero y aceptación | CP-HU11-03 Validar gráficas, filtros, acceso exclusivo de Administrador, estados vacíos y usabilidad | E2E, S, USA, M | No se encontró suite de interfaz ni acta de aceptación | EQ-185, EQ-189, EQ-190 | Pendiente |

## 14. Pruebas transversales

| Área | Caso de prueba | Tipo | Evidencia / referencia | Estado |
|---|---|---|---|---|
| Autenticación | CP-TR-01 Login válido, sesión, logout, usuario sin acceso y servicio de identidad no disponible | U, I, E2E, S | `autenticacion.test.js`, `login-http.test.js`, `login-redireccion-rol.test.js`, `integracion-login-gabriel.test.js` | Automatizado |
| Control por rol | CP-TR-02 Administrador/Colaborador: rutas y operaciones permitidas o denegadas en cada módulo | I, S | Pruebas específicas HU1, HU6, HU8, HU9 y HU10 | Automatizado en los módulos probados |
| Aislamiento de cartera/campus | CP-TR-03 Un colaborador no consulta ni modifica aspirantes/conversaciones/alertas ajenos | I, E2E, S | Pruebas HU1, HU2, HU3, HU6; HU4/HU5 deben ampliar el alcance | Parcial |
| Integridad de eventos | CP-TR-04 Eventos inválidos o duplicados no alteran estado ni duplican efectos | U, I | `bus-en-memoria.test.js`, `hu9-bitacora-evento-configuracion.test.js`, pruebas HU1/HU6 | Automatizado en flujos existentes |
| Contenido no confiable | CP-TR-05 Renderizar texto recibido como texto, no ejecutar HTML/script; validar entradas del servidor | S, E2E | EQ-92; ampliar a chat y FAQ en EQ-145/EQ-160 | Parcial |
| Regresión integrada | CP-TR-06 Ejecutar recorridos combinados HU1→HU3→HU4→HU5 y HU10→HU8→HU4 cuando los módulos estén implementados | E2E, CI | EQ-174 y pruebas de Sprint 3 | Pendiente |

## 15. Resumen de cobertura al corte

| Historia | Pruebas automatizadas existentes | Pruebas pendientes relevantes | Clasificación |
|---|---|---|---|
| HU1 | Sí: U/I/E2E/S | Cloud API real y acta PO | Alta; manual pendiente |
| HU2 | Sí: U/I y funciones de UI | Rendimiento con miles de registros y contraste Figma | Parcial |
| HU3 | Sí: U/I/E2E/S | Aceptación manual independiente | Alta; acta no localizada |
| HU4 | No hay suite HU4 específica | EQ-144 y EQ-145 | Pendiente |
| HU5 | No hay suite HU5 específica | EQ-171 y EQ-172 | Pendiente |
| HU6 | Sí: U/I/E2E/S | Revisión visual/aceptación documental | Alta |
| HU7 | Parcial por pruebas compartidas de baja HU6B | Reactivación y flujo completo | Opcional; parcial |
| HU8 | Sí: U/I/E2E | Evidencia independiente de aceptación PO | Alta; acta no localizada |
| HU9 | Sí: U/I/E2E/S | Evidencia de demostración/aceptación | Alta |
| HU10 | Parcial: modelo y endpoints de preparatorias | FAQ HTTP, generación HU8, logo/UI, bot y E2E | Parcial |
| HU11 | No | Definición, desarrollo y pruebas | Opcional; pendiente |

### 15.1 Límites de esta matriz

- La existencia de un archivo de prueba no demuestra que todos los criterios de la historia estén cubiertos.
- La ejecución local de la suite no equivale a ejecución de GitHub Actions ni a validación de contenedores.
- Las pruebas con repositorios simulados o clientes PostgreSQL falsos no equivalen a una prueba contra PostgreSQL desplegado.
- La integración real con Meta Cloud API, Active Directory y servicios externos no se declara validada por las pruebas simuladas.
- HU4, HU5 y HU10 tienen definiciones de equipo pendientes de validación formal del PO; HU5 lo declara expresamente.
- HU7 y HU11 siguen siendo opcionales; no deben desplazar la cobertura del núcleo sin decisión explícita del equipo.

## 16. Criterio de actualización

Esta matriz debe actualizarse cuando:
1. Se cierre una tarea de pruebas de Jira (por ejemplo EQ-144, EQ-145, EQ-159, EQ-160, EQ-171 o EQ-172).
2. Se agregue o modifique un criterio funcional.
3. Se incorpore una nueva prueba automatizada o evidencia manual.
4. Se cambie el estado de una historia opcional o se confirme su alcance.
5. Se ejecute una regresión, prueba no funcional o aceptación del PO.

**Regla de cierre:** marcar una fila como cubierta únicamente cuando exista un caso identificable, evidencia ejecutada y resultado registrado. Mantener como pendiente cualquier aceptación, prueba externa o validación que no esté documentada.
