# HU 5 · Modelo de datos de la BD Alertas (EQ-163 · HU5-3)

**Reglas de origen:** `docs/EQ-161_HU5-1_definicion_funcional.md` (EQ-161), propuesta operativa del equipo.
**Migración:** `docker/postgres/migrations/12_alertas.sql`. Usa el número 12 porque ya hay dos migraciones 11.
**Código:** `src/modulos/alertas/`, con el dominio, un repositorio en memoria y otro en PostgreSQL, el cierre automático (EQ-166), los endpoints (EQ-167) el consumidor de eventos de HU 4 (EQ-164) la detección de inactividad (EQ-165) el panel de la pantalla principal (EQ-169), y el descarte definitivo con su menú (EQ-168 y EQ-170).

El desglose original decía «pendiente, atendida, descartada, eliminada». EQ-161 cambió «eliminada» por **cerrada automáticamente**: la alerta no se borra al aceptar o rechazar al aspirante, se cierra y conserva su trazabilidad.

## 1. Tablas (esquema `alertas`)

### `alertas.alerta`

| Columna | Tipo | Para qué |
|---|---|---|
| `id` | UUID | Identificador |
| `motivo` | `SOLICITUD_HUMANA` · `CONTINGENCIA_BOT` · `INACTIVIDAD` | Motivo principal |
| `motivos_complementarios` | TEXT[] | Por ejemplo, la contingencia dentro de una solicitud humana del mismo mensaje (RN-HU5-06) |
| `prioridad` | 1 · 2 · 3 | Fija por motivo; una restricción la amarra al motivo |
| `aspirante_id` | TEXT | Referencia por valor (sin FK entre esquemas) |
| `colaborador_id` | TEXT, nulo | Responsable. Nulo = bandeja sin asignar del campus (EQ-127) |
| `campus` | TEXT, nulo | Obligatorio si no hay colaborador |
| `conversacion_id`, `ciclo_id`, `mensaje_id`, `ultimo_mensaje_entrante_id` | TEXT | Referencias que identifican el ciclo, el mensaje o el episodio |
| `evento_origen_id` | TEXT | `eventId` del bus que creó la alerta |
| `ocurrio_en` | TIMESTAMPTZ | Cuándo pasó la causa |
| `creada_en` | TIMESTAMPTZ | Cuándo se registró; base del tiempo relativo del panel |
| `estado` | `PENDIENTE` · `ATENDIDA` · `DESCARTADA` · `CERRADA_AUTOMATICAMENTE` | Estado funcional (EQ-161 §7) |
| `atendida_en`, `atendida_por`, `accion_atencion` | | Solo en `ATENDIDA`. Acción: `TOMAR_CONVERSACION` o `RESPUESTA_ENVIADA` |
| `descartada_en`, `descartada_por` | | Solo en `DESCARTADA` |
| `cerrada_en`, `causa_cierre`, `evento_cierre_id` | | Solo en `CERRADA_AUTOMATICAMENTE`. Causa: `SOLICITUD_ACEPTADA` o `SOLICITUD_RECHAZADA` |
| `detalle` | JSONB | Contexto: texto del mensaje, último mensaje entrante, umbral alcanzado… |
| `actualizada_en` | TIMESTAMPTZ | Último cambio |

**Restricciones:**
- **Prioridad:** debe corresponder al motivo.
- **Destino:** colaborador o campus; al menos uno.
- **Fechas:** `ocurrio_en ≤ creada_en`.
- **Estados finales:** cada uno exige sus campos, y solo los suyos.
- **Motivos complementarios:** deben ser válidos y no repetir el principal.

### `alertas.alerta_llave`

Guarda las llaves de deduplicación (EQ-161 §10). La llave es la clave primaria, así que pertenece a una sola alerta, **sea cual sea su estado**. Por eso una ocurrencia descartada o atendida no reaparece por una reentrega del bus o por otra ejecución de la tarea de inactividad.

| Motivo | Llaves |
|---|---|
| Solicitud humana | `SOLICITUD_HUMANA:<conversación>:<ciclo>` y `MENSAJE:<mensaje que la abrió>` |
| Contingencia del bot | `MENSAJE:<mensaje entrante>` |
| Inactividad | `INACTIVIDAD:<aspirante>:<último mensaje entrante>` (una por episodio) |

La llave `MENSAJE:` es la que une la solicitud humana y la contingencia de un mismo mensaje en **una sola alerta**. Si llegan las dos, la solicitud humana queda como motivo principal (prioridad 1) y la contingencia como complementaria.

### `alertas.alerta_historial`

Guarda la bitácora de cada alerta: `CREADA`, `COMBINADA`, `ATENDIDA`, `DESCARTADA`, `CERRADA_AUTOMATICAMENTE` y `TRANSFERIDA`, con fecha y datos (quién, causa, colaborador anterior y nuevo…). La usarán la línea de tiempo del expediente (EQ-168) y la trazabilidad de la reasignación (HU 6).

### Índices

- `ix_alerta_pendientes_colaborador`: panel y contador del colaborador, ordenados por prioridad y antigüedad.
- `ix_alerta_pendientes_sin_asignar`: bandeja sin asignar por campus.
- `ix_alerta_pendientes_aspirante`: cierre por aceptación o rechazo y transferencia.
- `ix_alerta_aspirante_fecha`: línea de tiempo del expediente.

## 2. Estados

```
            ┌─ TOMAR_CONVERSACION (solicitud humana) ─┐
PENDIENTE ──┤   RESPUESTA_ENVIADA (contingencia, inactividad) ├─→ ATENDIDA
            ├─ descartar (con confirmación) ────────────────→ DESCARTADA
            └─ solicitud ACEPTADA / RECHAZADA ─────────────→ CERRADA_AUTOMATICAMENTE
PENDIENTE ── reasignación HU 6 ──→ PENDIENTE (otro colaborador, misma alerta)
```

Los tres estados finales no se reabren. Consultar el expediente o leer el detalle no cambia el estado. La acción principal de una tarjeta `SOLICITUD_HUMANA` ejecuta `TOMAR_CONVERSACION`, pausa la IA y abre el chat; contingencia e inactividad siguen pendientes hasta la primera respuesta confirmada (RN-HU5-13/14/15).

## 3. API del módulo (`src/modulos/alertas/index.js`)

**Dominio (funciones puras; devuelven una alerta nueva):**
- `crearAlerta`, `combinarAlerta`, `atenderAlerta`, `descartarAlerta`, `cerrarAlertaAutomaticamente` y `transferirAlerta`.
- `causaCierrePorEstado(estado)`: devuelve la causa solo para `ACEPTADA` y `RECHAZADA`.
- `compararAlertas`: orden del panel.
- `superaUmbralInactividad(ultimoEntrante, ahora)`: 168 h exactas.
- `llavesDeduplicacion`.

Los errores son `ErrorAlerta` con `codigo` y `status`: `DATOS_INVALIDOS` y `MOTIVO_INVALIDO` (400), `ACCION_NO_VALIDA` (400), `ALERTA_NO_PENDIENTE` (409) y `ALERTA_NO_ENCONTRADA` (404).

**Repositorio:** el contrato está en `dominio/repositorio-alertas.js` y lo cumplen tanto memoria como PostgreSQL.
- **`registrar`:** es idempotente por llave y combina orígenes. En PostgreSQL, usa una transacción con bloqueo por llave, así que 6 registros simultáneos del mismo origen dan una sola alerta.
- **`guardarTransicion`:** solo guarda si la alerta seguía `PENDIENTE`. Así dos acciones al mismo tiempo no se pisan (409).
- **Consultas:** `listarPendientes` (con paginación y la bandeja por campus), `contarPendientes`, `pendientesDeAspirante`, `obtener`, `buscarPorLlave` y `historial`.

## 4. Cierre automático al aceptar o rechazar (EQ-166 · HU5-6)

`aplicacion/cerrar-alertas-por-estado.js` escucha `registro_escolar.solicitud.estado_cambiado`, el evento de Registro Escolar del Sprint 1 que hoy publica el adaptador simulado.

- **Qué cierra:** con `ACEPTADA` o `RECHAZADA`, cada alerta **pendiente** del aspirante pasa a `CERRADA_AUTOMATICAMENTE`. Guarda la causa (`SOLICITUD_ACEPTADA` o `SOLICITUD_RECHAZADA`), la hora del reloj del servidor y el `eventId`. La alerta no se borra.
- **Qué no cierra:**
  - Los estados `RECIBIDA`, `EN_REVISION` y `CONSTANCIA_RECHAZADA` no cierran nada (CA-HU5-17).
  - Las alertas ya atendidas o descartadas se quedan igual.
  - Si alguien atiende una alerta en el mismo momento, se respeta su acción.
- **Idempotente:** recuerda los `eventId` procesados. Si falla el guardado, el evento no se marca como procesado y se puede reintentar.
- **Dónde corre:** `crearServidor` crea el módulo (`servidor.alertas`) y lo suscribe al bus.

## 5. Endpoints (EQ-167 · HU5-7)

Están en `infraestructura/rutas-alertas.js` y también documentados en `docs/api/openapi.yaml`, etiqueta *Alertas*.

| Método y ruta | Qué hace |
|---|---|
| `GET /api/v1/alertas?limite=50&desde=0` | Pendientes de la cartera, por prioridad y antigüedad, con el nombre del aspirante, `tiempoTranscurrido` («Hace 2 días») y las fechas en hora de Sonora |
| `GET /api/v1/alertas/contador` | `{ pendientes }` |
| `POST /api/v1/alertas/:id/descartar` | Con `{ "confirmado": true }`, la alerta pasa a `DESCARTADA` y responde la alerta y el nuevo contador |

**Reglas:**
- **Quién puede usarlos:** solo el colaborador, porque las alertas son de su cartera. El administrador recibe 403.
- **Alertas ajenas:** una alerta de otra cartera responde **404**, igual que una que no existe, para no revelar nada.
- **Descarte:** sin `confirmado: true` responde 400 `CONFIRMACION_REQUERIDA`. Si la alerta ya no está pendiente, responde 409.
- **Identificador:** `colaboradorId` de la alerta es el **ID institucional** del colaborador, el mismo de la sesión. Quien cree alertas (EQ-164 y EQ-165) debe convertir el `colaboradorId` del aspirante (por ejemplo `colab-001`) con `cartera.idInstitucionalDe`.
- **Pendiente:**
  - El registro del descarte en la línea de tiempo del expediente es EQ-168.
  - La bandeja sin asignar del administrador queda para cuando se defina quién la atiende (EQ-161 §3.1).

## 6. Consumidor de eventos de HU 4 (EQ-164 · HU5-4)

`aplicacion/consumir-eventos-hu4.js` sigue el mismo patrón que el consumidor de resultados de HU 1 (EQ-87): escucha el bus, nunca lo deja caer y no duplica alertas, porque usa las llaves de EQ-163.

| Evento | Qué hace |
|---|---|
| `mensajeria.solicitud_humana_registrada` (EQ-136) | Crea `SOLICITUD_HUMANA`, una por `cicloId`. Guarda la expresión y el origen en `detalle`. |
| `mensajeria.contingencia_bot_registrada` (contrato propuesto; lo publicará EQ-137) | Crea `CONTINGENCIA_BOT`, una por mensaje. Si ese mensaje también pidió atención humana, se combina en la misma alerta. |
| `chat.conversacion.tomada` (EQ-135) | Atiende la `SOLICITUD_HUMANA` pendiente de esa conversación (`TOMAR_CONVERSACION`). |
| `mensajeria.estado_entrega_actualizado` (EQ-132) | Si un mensaje del **colaborador** pasa a `ENVIADO` (o `ENTREGADO`/`LEIDO` sin haber pasado por ENVIADO), atiende las de `CONTINGENCIA_BOT` e `INACTIVIDAD` del aspirante cuyo origen sea anterior a la respuesta (`RESPUESTA_ENVIADA`). Un envío fallido o un mensaje del bot no cuentan. |

**Detalles:**
- **Destino:** el servidor busca al aspirante en Monitoreo y convierte su colaborador (`colab-001`) al ID institucional (`00000252115`) con `idInstitucionalDe`. Si no tiene colaborador, la alerta va a la bandeja del campus del aspirante.
- **Fechas:** `ocurrioEn` es la hora del mensaje del aspirante; si viene en el futuro por un reloj desfasado, se usa la hora de registro.
- **Errores:** un evento con datos incompletos se omite. Un fallo del almacenamiento se registra con `console.error` y no detiene el bus.
- **De punta a punta:** una prueba sigue todo el camino. El aspirante escribe «Quiero hablar con una persona» por el webhook de WhatsApp, la alerta aparece en `GET /api/v1/alertas` y, al tomar la conversación desde el chat, queda atendida.

## 7. Detección de inactividad (EQ-165 · HU5-5)

`aplicacion/detectar-inactividad.js` aplica las reglas de EQ-161 §3.3 y RN-HU5-07:

- **Umbral:** 168 h exactas desde el **último mensaje entrante** del aspirante, en todas sus conversaciones.
  - Los mensajes del bot, del colaborador o los envíos de HU 1 no reinician el conteo.
  - No se usan las 48 h de HU 1 ni la «última actividad» del semáforo.
- **Excluidos:**
  - Quien nunca ha escrito (no tiene episodio).
  - Los aspirantes `ACEPTADA` o `RECHAZADA`.
  - Los aspirantes desconocidos.

  Si el aspirante no tiene colaborador, la alerta va a la bandeja de su campus.
- **Episodio:** la llave es `INACTIVIDAD:<aspirante>:<último entrante>`.
  - Otra ejecución no duplica la alerta, y la descartada no reaparece.
  - Si el aspirante vuelve a escribir y pasan otros 7 días, es un episodio nuevo.
- **Datos de la alerta:** `ocurrioEn` es el momento en que se cumplieron las 168 h. `detalle` guarda el último entrante en UTC y en la hora local, con la zona horaria **leída de HU 9**. El umbral es fijo: no se agregó un parámetro a HU 9 (EQ-161 §10).
- **Escala:** Mensajería agrega `ultimosEntrantesPorAspirante({ hasta })`, que recorre los mensajes una sola vez y devuelve solo los candidatos. La prueba con 5 000 aspirantes y 15 000 mensajes corre en una revisión, dentro de las pruebas normales. En PostgreSQL la misma consulta sería `DISTINCT ON (c.aspirante_id) … WHERE m.direccion = 'ENTRANTE' ORDER BY c.aspirante_id, m.fecha_envio DESC`.
- **Programación:** `programarDeteccionInactividad` revisa 5 s después de arrancar y luego cada 15 min. El temporizador no mantiene vivo el proceso.
  - **Reloj controlable:** también revisa en cuanto se mueve el reloj (`sistema.reloj.cambiado`, BASE-17). Así se prueba con `POST /api/v1/reloj/avanzar { "dias": 7 }` sin esperar.
  - **Ejecuciones simultáneas:** dos ejecuciones nunca se enciman.
  - **Dónde corre:** solo en el servidor real (`src/index.js` usa `programarTareas: true`), no en las pruebas que crean servidores. Se detiene al cerrar el servidor.
- **Con los datos semilla:** hoy no genera alertas. Los 4 aspirantes semilla con más de 7 días sin escribir ya están aceptados o rechazados. Se verá con mensajes nuevos del webhook o del simulador (EQ-130).

## 8. Panel de alertas en la pantalla principal (EQ-169 · HU5-9)

El panel está en la columna izquierda de **Aspirantes**, debajo de «Mensajes automáticos», con el diseño del prototipo EQ-162.
- **Código:** `frontend/js/panel-alertas.js` (pantalla), `frontend/js/alertas-logica.js` (textos, contador y tiempo relativo, sin DOM) y `frontend/css/alertas.css`.
- **Contenido:** encabezado con campana y contador («4 pendientes»), y la lista en el orden del servidor: solicitud humana, contingencia e inactividad, de la más antigua a la más reciente.
  - **Textos de cada tarjeta:**
    - Solicitud humana: «**Nombre** solicitó comunicarse con un colaborador.»
    - Contingencia: «**Nombre** realizó una consulta que el asistente no pudo responder.»
    - Inactividad: «**Nombre** lleva siete días sin enviar mensajes.»
  - **Motivo complementario:** se muestra en una línea aparte.
  - **Tiempo relativo:** se recalcula cada minuto.
- **Clic en la tarjeta principal:** descarta la alerta de pendientes (estado `DESCARTADA`), actualiza contador y lista, y abre el expediente en la pestaña **Chat**. El descarte queda en la línea de tiempo y no equivale a atender la conversación.
- **Estados:** «Cargando alertas…», «No tienes alertas pendientes.» y error con **Reintentar**. Si una consulta posterior falla, se queda la última lista.
- **Quién lo ve:** solo el colaborador. El administrador no tiene cartera, así que el panel se oculta.
- **Tiempo real:** el canal SSE de HU 4 (EQ-139) todavía no está. Mientras tanto, el panel usa el **sondeo de respaldo** del ADR de BASE-15:
  - Consulta cada 20 s con la pestaña visible y al volver a la pestaña.
  - También consulta cuando otra parte de la app dispara `window.dispatchEvent(new Event("sira:alertas-cambiaron"))`.
  - Las alertas nuevas se resaltan un momento.

  Cuando exista el SSE, basta con llamar a `refrescar()` al recibir el evento.
- **Alertas de demostración:** con `SIRA_ALERTAS_DEMO=true` en `.env` (nunca en producción), al arrancar se crean hasta 4 alertas por colaborador con aspirantes en trámite: dos solicitudes humanas (una combinada con contingencia), una contingencia y una inactividad. Sirven para revisar el panel en localhost sin WhatsApp real.

## 9. Descarte definitivo y menú de cada alerta (EQ-168 · HU5-8 y EQ-170 · HU5-10)

**Descarte definitivo (EQ-168).** `POST /api/v1/alertas/:id/descartar` deja la alerta `DESCARTADA`. Después, `aplicacion/archivar-descarte.js`:
- **Línea de tiempo:** registra en el expediente el evento `ALERTA_DESCARTADA` con el título «Alerta descartada», el motivo, quién y cuándo. En `metadatos` guarda el id de la alerta, sus motivos, las fechas y la conversación. La alerta no se borra.
- **Bus:** publica `alertas.alerta.descartada` para el canal en tiempo real de HU 4 (EQ-139).
- **Respuesta:** incluye `archivadoEnHistorial`. Si el historial falla, el descarte se mantiene y el error se registra.
- **Definitivo:** la llave de la alerta impide que la misma ocurrencia reaparezca, ya sea por una reentrega del bus o por otra ejecución de la tarea de inactividad, aunque el aspirante siga sin escribir. Solo un episodio nuevo (otro mensaje y 7 días más) crea otra alerta.
- **Correo al responsable:** al crear una alerta asignada se publica `alertas.alerta.creada`; el consumidor HU5 de Notificaciones resuelve el correo institucional del colaborador y reutiliza el servicio SMTP/simulado y la cola de reintentos existente. Las alertas de bandeja por campus sin responsable individual no generan un correo masivo.
- **PostgreSQL:** la migración `13_historial_alerta_descartada.sql` agrega `ALERTA_DESCARTADA` a los tipos de `aspirantes.historial_eventos`. Se puede volver a ejecutar, y se probó con las 14 migraciones en orden.

**Menú de cada alerta (EQ-170).** Es el botón **⋯** de cada tarjeta del panel, con tres opciones:
- **Abrir conversación:** abre el expediente en la pestaña Chat sin cambiar el estado de la alerta.
- **Ver expediente:** abre el expediente en la pestaña Contacto.
- **Descartar alerta:** desde el menú pide confirmación en un diálogo modal. La tarjeta principal también permite un descarte directo con un clic, sin diálogo; ambos caminos usan el mismo endpoint, sacan la alerta de pendientes y registran el evento en el historial. Si el expediente de ese aspirante está abierto en Actividades, el descarte aparece al momento.

Si el servidor responde 409 o 404, el panel avisa («Esta alerta ya fue atendida o descartada.») y actualiza la lista. El menú se usa con teclado (flechas y Escape) y se cierra al dar clic fuera.

## 10. Lo que queda para los siguientes tickets

- **EQ-137 (bot):** publicar `mensajeria.contingencia_bot_registrada` con los datos de la sección 6 para que se creen las alertas de contingencia.
- **Sin decidir (EQ-161 §3.1):** el destino de las alertas de contingencia e inactividad cuando el aspirante no tiene colaborador asignado. El modelo ya soporta la bandeja por campus.
