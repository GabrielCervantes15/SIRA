# Catálogo de Eventos del Bus (`crm.eventos`)

**Tarea:** EQ-24 · `[QA-5]`  
**Exchange:** `crm.eventos` (tipo `topic` en RabbitMQ / emulado en memoria por [bus-en-memoria.js](file:///c:/Users/sonic/OneDrive/Documentos/GitHub/SIRA/src/compartido/eventos/bus-en-memoria.js))

---

## 1. Arquitectura y Reglas de Enrutamiento

El bus de eventos desacopla los módulos de negocio para que ningún módulo necesite invocar efectos secundarios (correos, colas de WhatsApp, actualización de historiales o refresco de cachés) dentro de la transacción HTTP principal:

1. **Coincidencia de patrones (`topic`):**
   - Las claves de enrutamiento (`routingKey`) son palabras separadas por puntos (`<modulo>.<entidad>.<accion>[.<canal>]`).
   - `*` coincide con exactamente una palabra (p. ej. `disparo.envio.enviado.*` recibe tanto `.whatsapp` como `.correo`).
   - `#` coincide con cero o más palabras (p. ej. `colaboradores.#` recibe todos los eventos del módulo `Colaboradores`).
2. **Aislamiento de fallos:**
   - En [bus-en-memoria.js](file:///c:/Users/sonic/OneDrive/Documentos/GitHub/SIRA/src/compartido/eventos/bus-en-memoria.js), cada publicación clona el evento con `structuredClone` para evitar mutaciones compartidas entre suscriptores y captura cualquier excepción o rechazo de promesa de los consumidores sin interrumpir al publicador ni a los demás suscriptores.
   - Los eventos **solo se publican después de que la transacción de base de datos ha hecho `COMMIT`**. Si la transacción falla y hace `ROLLBACK`, no se publica ningún evento.
3. **Formatos de sobre coexistentes en el repositorio:**
   - **Sobre estándar con `datos` (`{ eventId, tipo, version, publicadoEn, datos }`):** Utilizado por `registro_escolar.solicitud.estado_cambiado`, `mensajes.configuracion.actualizada`, todos los eventos de `disparo.envio.*` y `whatsapp.webhook.recibido`.
   - **Sobre plano en raíz (`colaboradores.*`):** Utilizado por `colaboradores.registro.confirmado` y `colaboradores.baja.confirmada` (`{ eventId, tipo, colaboradorId, campus, ... }`), consumidos directamente por `consumidor-registro.js` y `consumidor-baja.js`.

---

## 2. Tabla Maestra de Eventos

| Routing Key | Tipo (`evento.tipo`) | Productor | Consumidor(es) | Idempotencia | Comportamiento ante Fallo / Reintento |
|---|---|---|---|---|---|
| `registro_escolar.solicitud.estado_cambiado` | `registro_escolar.solicitud.estado_cambiado` | `src/modulos/registro-escolar/adaptador-simulado.js` | `src/modulos/monitoreo/servicio.js` (`procesarEvento`); `crearCierreAlertasPorEstado` (`src/modulos/alertas/aplicacion/cerrar-alertas-por-estado.js`, `EQ-166`) | Monitoreo descarta `eventId` ya procesados (`eventosVistos`) e ignora eventos más antiguos que el estado actual. Alertas recuerda los `eventId` procesados y solo cierra alertas `PENDIENTE` con `ACEPTADA` o `RECHAZADA`. | Valida con `validarEventoEstadoCambiado`; eventos mal formados o de aspirantes desconocidos se ignoran sin lanzar error. |
| `colaboradores.registro.confirmado` | `colaboradores.registro.confirmado` | `ConfirmarRegistroCasoUso` (`EQ-59`) | `crearConsumidorRegistroConfirmado` (`src/modulos/notificaciones/consumidor-registro.js`, `EQ-61`) | Mapa `procesados` indexado por `eventId`. | Reintenta fallos SMTP temporales (`reintentable: true`) hasta 3 veces con backoff exponencial (`cola-envio.js`). Si agota intentos, registra en `fallidos()` sin revertir el alta. |
| `colaboradores.baja.confirmada` | `colaboradores.baja.confirmada` | `ConfirmarBajaCasoUso` (`HU6-18` / `EQ-69`) | `crearConsumidorBajaConfirmada` (`src/modulos/notificaciones/consumidor-baja.js`, `BASE-9`) | Mapa `procesados` indexado por `${eventId}:${receptor.colaboradorId}`. | Envía un correo independiente a cada receptor con reintentos exponenciales; el fallo de un destinatario no impide notificar a los demás ni revierte la baja. |
| `mensajes.configuracion.actualizada` | `mensajes.configuracion.actualizada` | `GuardarConfiguracionCasoUso` (`EQ-108`) | `crearInterfazLecturaConfiguracion` (`src/modulos/mensajes/aplicacion/servicio-lectura-configuracion.js`, `HU9-4`) | Sobrescribe la instantánea en memoria con `datos.valorNuevo` tras validar `validarEventoConfiguracionActualizada`. | Si el evento no pasa `validarEventoConfiguracionActualizada`, se ignora conservando la última configuración válida en memoria. |
| `disparo.envio.solicitado.whatsapp` | `disparo.envio.solicitado` | `CrearLoteEnvioCasoUso` (`EQ-83`) | `crearColaEnvioWhatsApp` (`src/modulos/disparo-automatico/aplicacion/cola-envio-whatsapp.js`, `EQ-85`) | `eventId === envio.id`. La cola descarta cualquier `envioId` ya encolado o procesado. | Controla ritmo (`20 msg/s`), ventana de horario de HU 9, tope de `250 contactos/24h` y hasta `5` intentos con backoff exponencial; emite `enviado`, `diferido` o `fallido`. |
| `disparo.envio.solicitado.correo` | `disparo.envio.solicitado` | `CrearLoteEnvioCasoUso` (`EQ-83`) | `crearColaEnvioCorreo` (`src/modulos/disparo-automatico/aplicacion/cola-envio-correo.js`, `EQ-91`) | `eventId === envio.id`. Descarta `envioId` duplicados. | Reintenta fallos temporales de correo hasta `maxIntentos` y publica `disparo.envio.enviado.correo` o `disparo.envio.fallido.correo`. |
| `disparo.envio.enviado.<canal>` | `disparo.envio.enviado` | `colaEnvioWhatsApp` / `colaEnvioCorreo` | `crearConsumidorResultadosEnvio` (`consumir-resultados-envio.js`, `EQ-87`) | `eventId = "${envioId}:disparo.envio.enviado"`. Además `lotesNotificados` garantiza sumar `vecesNotificado` a lo sumo 1 vez por `(loteId, aspiranteId)`. | Actualiza `disparo.envio`, actualiza `fechaUltimaNotificacion` y `vecesNotificado` en Monitoreo, agrega el mensaje a la conversación y registra evento `MENSAJE_AUTOMATICO`. |
| `disparo.envio.fallido.<canal>` | `disparo.envio.fallido` | `colaEnvioWhatsApp` / `colaEnvioCorreo` | `crearConsumidorResultadosEnvio` (`consumir-resultados-envio.js`, `EQ-87`) | `eventId = "${envioId}:disparo.envio.fallido"`. | Marca el envío como `FALLIDO` en el lote y registra el intento fallido en el historial del aspirante (`MENSAJE_AUTOMATICO`) sin incrementar `vecesNotificado`. |
| `disparo.envio.diferido.whatsapp` | `disparo.envio.diferido` | `colaEnvioWhatsApp` (`EQ-85`) | `crearConsumidorResultadosEnvio` (`consumir-resultados-envio.js`, `EQ-87`) | `eventId = "${envioId}:disparo.envio.diferido:${codigo}"` (`FUERA_DE_HORARIO` o `LIMITE_24H`). | Registra estado intermedio `DIFERIDO` con `reanudaEn` y deja constancia en el historial del aspirante mientras el envío aguarda reanudación en la cola. |
| `whatsapp.webhook.recibido` | `whatsapp.webhook.recibido` | `servicioWebhookWhatsApp` (`src/servidor.js`, `EQ-115`) | Suscriptores de mensajería entrante / estados de entrega (HU 4 / futuros consumidores). | Cada notificación verificada con HMAC recibe un `eventId` único y conserva los IDs de mensaje `wamid.*` de Meta en `datos`. | Solo se publica si la firma `X-Hub-Signature-256` sobre el cuerpo crudo es auténtica. |
| `mensajeria.estado_entrega_actualizado` | `mensajeria.estado_entrega_actualizado` | `ProcesarEstadosEntregaCasoUso` (`src/modulos/mensajeria/aplicacion/procesar-estados-entrega.caso-uso.js`, `EQ-132`) | Canal SSE de HU 4 (`EQ-139`), la regla de desbloqueo de la caja (`EQ-134`) y Alertas de HU 5 (`EQ-164`): un mensaje del COLABORADOR que pasa a `ENVIADO` (o posterior) atiende las alertas de contingencia e inactividad del aspirante. | `eventId = "${whatsappMessageId}:${estadoNuevo}"`; solo se publica cuando el estado realmente avanza, así que una reentrega del webhook no lo repite. | Sin reintentos propios: un estado viejo o repetido se descarta; uno sin mensaje queda pendiente hasta `aplicarPendientes(wamid)`. Incluye `cajaDesbloqueada` (EQ-134): `true` solo en el cambio que confirmó la primera respuesta de la IA y abrió la caja de texto. |
| `chat.conversacion.leida` | `chat.conversacion.leida` | `MarcarLeidaCasoUso` (`src/modulos/chat/aplicacion/marcar-leida.caso-uso.js`, `EQ-133`) | Canal SSE de HU 4 (`EQ-139`): sincroniza el contador de no leídos entre pestañas del mismo colaborador. | `eventId` UUID; solo se publica si había no leídos, así que marcar dos veces no lo repite. | Sin reintentos propios (el cliente ya recibió la respuesta HTTP). Datos: `conversacionId`, `aspiranteId`, `colaboradorId`, `leidosPor`, `noLeidosAntes`. |
| `mensajeria.solicitud_humana_registrada` | `mensajeria.solicitud_humana_registrada` | `RegistrarSolicitudHumanaCasoUso` (`src/modulos/mensajeria/aplicacion/registrar-solicitud-humana.caso-uso.js`, `EQ-136`) | Alertas de HU 5 (`crearConsumidorEventosHU4`, `EQ-164`): crea la alerta `SOLICITUD_HUMANA`, una por `cicloId`; el bot (`EQ-137`) envía la confirmación. | `eventId = "solicitud_humana:${cicloId}"`. Una solicitud por ciclo: solo se publica al pasar de `ACTIVA` a `PENDIENTE_ASESOR`, y un mensaje (`mensajeId`) nunca abre dos ciclos aunque Meta reenvíe el webhook. | Sin reintentos propios. Datos: `conversacionId`, `aspiranteId`, `colaboradorId` (cartera vigente; `null` si no tiene, CA-22), `cicloId` (= id de la solicitud, llave de deduplicación de HU5), `mensajeId`, `expresion`, `origen` (`EXPRESION` o `CONFIRMACION`), `ocurrioEn` (hora del mensaje del aspirante) y `registradaEn`. |
| `mensajeria.solicitud_humana_ambigua` | `mensajeria.solicitud_humana_ambigua` | `RegistrarSolicitudHumanaCasoUso` (`EQ-136`) | El bot (`EQ-137`): pide «¿Quieres que un colaborador continúe la conversación contigo?» sin cambiar el estado. | `eventId = "solicitud_humana_ambigua:${mensajeId}"`; se avisa una sola vez por mensaje mientras la conversación está `ACTIVA`. | Datos: `conversacionId`, `aspiranteId`, `mensajeId`, `ocurrioEn`. Si el aspirante confirma, el bot llama a `registrarSolicitudHumana.registrar({ origen: "CONFIRMACION" })`. |
| `chat.mensaje.enviado` | `chat.mensaje.enviado` | `IntervencionAsesorCasoUso.enviar` (`src/modulos/chat/aplicacion/intervencion-asesor.caso-uso.js`, `EQ-135`) | Canal SSE de HU 4 (`EQ-139`): muestra el mensaje en las demás pestañas del colaborador. | `eventId = "${mensajeId}:enviado"`; se publica una sola vez por mensaje (una `claveIdempotencia` repetida no lo republica). | Sin reintentos propios. Datos: `conversacionId`, `aspiranteId`, `colaboradorId`, `actorId`, `mensaje` (formato público del historial) y `tomoConversacion`. |
| `chat.conversacion.tomada` | `chat.conversacion.tomada` | `IntervencionAsesorCasoUso` (`enviar` o `tomar`, `EQ-135`) | Alertas de HU 5 (`EQ-164`: la solicitud humana de esa conversación se atiende al tomarla, con `actorId` como `atendidaPor`) y canal SSE (`EQ-139`). | `eventId = "${conversacionId}:tomada:${id de la intervención TOMAR}"`; solo se publica si hubo cambio de estado. | Sin reintentos propios. Datos: `conversacionId`, `aspiranteId`, `colaboradorId`, `actorId`, `estadoPrevio` (`ACTIVA` o `PENDIENTE_ASESOR`), `estadoNuevo` (`EN_ATENCION_HUMANA`) y `origen` (`ENVIO` o `BOTON`). |
| `chat.conversacion.devuelta_ia` | `chat.conversacion.devuelta_ia` | `IntervencionAsesorCasoUso.devolverIA` (`EQ-135`) | El bot de HU 4 (`EQ-137`) para reanudar sus respuestas, y el canal SSE (`EQ-139`). | `eventId = "${conversacionId}:devuelta_ia:${id de la intervención DEVOLVER_IA}"`. | Sin reintentos propios. Datos: `conversacionId`, `aspiranteId`, `colaboradorId`, `actorId`, `estadoPrevio` (`EN_ATENCION_HUMANA`) y `estadoNuevo` (`ACTIVA`). |
| `mensajeria.contingencia_bot_registrada` | `mensajeria.contingencia_bot_registrada` | `ResponderComoBotCasoUso` (`src/modulos/chat/aplicacion/bot-responder.caso-uso.js`, `EQ-137`) cuando la consulta FAQ (`EQ-154`) no devuelve una respuesta utilizable (umbral no alcanzado, consulta insuficiente, sin coincidencia, ambigua o error del servicio). Contrato propuesto por `EQ-164`. | Alertas de HU 5 (`crearConsumidorEventosHU4`, `EQ-164`): crea la alerta `CONTINGENCIA_BOT`; si el mismo mensaje también pidió atención humana, se combina en la misma alerta. | Recomendado `eventId = "contingencia:${mensajeId}"`; Alertas deduplica por `mensajeId` aunque el evento se repita. | Sobre estándar. Datos: `conversacionId`, `aspiranteId`, `colaboradorId` (cartera vigente o `null`), `mensajeId` (mensaje entrante del aspirante), `ocurrioEn` (hora de ese mensaje) y, opcionales, `puntuacion` (número) y `texto` (la pregunta; se guardan 500 caracteres). `EQ-137` agrega `motivoFaq` (el motivo de EQ-154 o `ERROR_CONOCIMIENTO`); se publica aunque WhatsApp no pueda entregar el aviso al aspirante. |
| `sistema.reloj.cambiado` | `sistema.reloj.cambiado` | API del reloj controlable (`src/compartido/tiempo/rutas-reloj.js`, `BASE-17` · `EQ-126`); solo fuera de producción. | Detección de inactividad de HU 5 (`programarDeteccionInactividad`, `EQ-165`): revisa en ese momento sin esperar su ciclo de 15 min. | `eventId` UUID; cada cambio manual del reloj es un evento. | Sobre estándar. Datos: `motivo` (`FIJAR`, `AVANZAR`, `PAUSAR`, `REANUDAR` o `RESTABLECER`), `anterior`, `ahora`, `zonaHoraria` y `cambiadoPor`. |
| `alertas.alerta.descartada` | `alertas.alerta.descartada` | `crearArchivadoDescarte` (`src/modulos/alertas/aplicacion/archivar-descarte.js`, `EQ-168`), después de `POST /api/v1/alertas/:id/descartar`. | Canal en tiempo real de HU 4 (`EQ-139`) para actualizar el panel de alertas en otras pestañas del colaborador. | `eventId = "${alertaId}:descartada"`; una alerta solo se descarta una vez. | Sin reintentos propios. Datos: `alertaId`, `aspiranteId`, `colaboradorId`, `motivo`, `descartadaPor`, `descartadaEn`. El registro en la línea de tiempo se hace directo en Monitoreo (`ALERTA_DESCARTADA`), no por este evento. |

---

## 3. Fichas Detalladas y Ejemplos JSON

### 3.1. `registro_escolar.solicitud.estado_cambiado` (`BASE-8` · `EQ-13`)
- **Definición y validador:** [src/modulos/registro-escolar/eventos.js](file:///c:/Users/sonic/OneDrive/Documentos/GitHub/SIRA/src/modulos/registro-escolar/eventos.js) (`crearEventoEstadoCambiado`, `validarEventoEstadoCambiado`).
- **Regla de negocio:** `motivoRechazo` solo se permite cuando `estadoNuevo` es `CONSTANCIA_RECHAZADA` o `RECHAZADA`.

```json
{
  "eventId": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "tipo": "registro_escolar.solicitud.estado_cambiado",
  "version": 1,
  "publicadoEn": "2026-11-26T17:15:00.000Z",
  "datos": {
    "aspiranteId": "asp-002",
    "estadoAnterior": "EN_REVISION",
    "estadoNuevo": "CONSTANCIA_RECHAZADA",
    "fechaCambio": "2026-11-26T17:14:58.000Z",
    "motivoRechazo": "El documento adjunto es ilegible o no cuenta con sello oficial."
  }
}
```

---

### 3.2. `colaboradores.registro.confirmado` (`HU6-9` · `EQ-59` / `HU6-14` · `EQ-61`)
- **Productor:** [confirmar-registro.caso-uso.js](file:///c:/Users/sonic/OneDrive/Documentos/GitHub/SIRA/src/modulos/colaboradores/aplicacion/confirmar-registro.caso-uso.js)
- **Consumidor:** [consumidor-registro.js](file:///c:/Users/sonic/OneDrive/Documentos/GitHub/SIRA/src/modulos/notificaciones/consumidor-registro.js) (envía el correo de bienvenida sin incluir nunca contraseñas).

```json
{
  "eventId": "evt-reg-9a8b7c6d5e4f",
  "tipo": "colaboradores.registro.confirmado",
  "colaboradorId": "00000260001",
  "nombreCompleto": "Valeria Ochoa Ruiz",
  "correoInstitucional": "valeria.ochoa260001@potros.itson.edu.mx",
  "campus": "Campus Navojoa",
  "carrerasAsignadas": [
    "Ingeniería en Software"
  ],
  "aspirantesAsignados": [
    "asp-014",
    "asp-015",
    "asp-016"
  ],
  "registradoPor": "00000100001",
  "fechaConfirmacion": "2026-11-26T18:00:00.000Z"
}
```

---

### 3.3. `colaboradores.baja.confirmada` (`HU6-10` · `EQ-69` / `HU6-18` / `BASE-9`)
- **Definición y validador:** [src/modulos/colaboradores/eventos.js](file:///c:/Users/sonic/OneDrive/Documentos/GitHub/SIRA/src/modulos/colaboradores/eventos.js) (`crearEventoBajaConfirmada`, `validarEventoBajaConfirmada`).
- **Consumidor:** [consumidor-baja.js](file:///c:/Users/sonic/OneDrive/Documentos/GitHub/SIRA/src/modulos/notificaciones/consumidor-baja.js) (notifica por correo a cada colaborador en `receptores`).

```json
{
  "eventId": "evt-baja-4f5e6d7c8b9a",
  "tipo": "colaboradores.baja.confirmada",
  "colaboradorId": "00000252115",
  "nombreCompleto": "Sebastián Bórquez Huerta",
  "correoInstitucional": "sebastian.borquez252115@potros.itson.edu.mx",
  "campus": "Campus Obregón Náinari",
  "baja": {
    "indefinida": false,
    "desde": "2026-11-26",
    "hasta": "2027-01-15"
  },
  "receptores": [
    {
      "colaboradorId": "00000252390",
      "nombreCompleto": "Gabriel Cervantes",
      "correoInstitucional": "gabriel.cervantes252390@potros.itson.edu.mx",
      "aspirantesRecibidos": 40,
      "carrerasRecibidas": [
        {
          "campus": "Campus Obregón Náinari",
          "carrera": "Ingeniería en Software",
          "aspirantes": 25
        },
        {
          "campus": "Campus Obregón Náinari",
          "carrera": "Licenciatura en Administración",
          "aspirantes": 15
        }
      ]
    }
  ],
  "realizadoPor": "00000100001",
  "fechaConfirmacion": "2026-11-26T18:30:00.000Z"
}
```

---

### 3.4. `mensajes.configuracion.actualizada` (`HU9-7` · `EQ-108`)
- **Definición y validador:** [src/modulos/mensajes/eventos.js](file:///c:/Users/sonic/OneDrive/Documentos/GitHub/SIRA/src/modulos/mensajes/eventos.js) (`crearEventoConfiguracionActualizada`, `validarEventoConfiguracionActualizada`).
- **Consumidor:** [servicio-lectura-configuracion.js](file:///c:/Users/sonic/OneDrive/Documentos/GitHub/SIRA/src/modulos/mensajes/aplicacion/servicio-lectura-configuracion.js) (actualiza inmediatamente la configuración consultada por `HU1-5` y `HU1-6`).

```json
{
  "eventId": "3d6f8a20-91b4-4c1e-8e52-71c9a0d12b34",
  "tipo": "mensajes.configuracion.actualizada",
  "version": 1,
  "publicadoEn": "2026-11-26T19:00:00.000Z",
  "datos": {
    "bitacoraId": "8b1e4c92-33f1-4a77-9b10-12a4f5e6d7c8",
    "usuarioId": "00000248910",
    "fechaCambio": "2026-11-26T19:00:00.000Z",
    "valorAnterior": {
      "zonaHoraria": "America/Hermosillo",
      "tiempoEsperaRespuesta": { "valor": 24, "unidad": "horas" },
      "tiempoEsperaContactoPrevio": { "valor": 48, "unidad": "horas" },
      "jornada": {
        "lunes": { "habilitado": true, "inicio": "08:00", "fin": "18:00" },
        "martes": { "habilitado": true, "inicio": "08:00", "fin": "18:00" },
        "miercoles": { "habilitado": true, "inicio": "08:00", "fin": "18:00" },
        "jueves": { "habilitado": true, "inicio": "08:00", "fin": "18:00" },
        "viernes": { "habilitado": true, "inicio": "08:00", "fin": "18:00" },
        "sabado": { "habilitado": false, "inicio": null, "fin": null },
        "domingo": { "habilitado": false, "inicio": null, "fin": null }
      }
    },
    "valorNuevo": {
      "zonaHoraria": "America/Hermosillo",
      "tiempoEsperaRespuesta": { "valor": 36, "unidad": "horas" },
      "tiempoEsperaContactoPrevio": { "valor": 2, "unidad": "dias" },
      "jornada": {
        "lunes": { "habilitado": true, "inicio": "08:00", "fin": "19:00" },
        "martes": { "habilitado": true, "inicio": "08:00", "fin": "19:00" },
        "miercoles": { "habilitado": true, "inicio": "08:00", "fin": "19:00" },
        "jueves": { "habilitado": true, "inicio": "08:00", "fin": "19:00" },
        "viernes": { "habilitado": true, "inicio": "08:00", "fin": "18:00" },
        "sabado": { "habilitado": false, "inicio": null, "fin": null },
        "domingo": { "habilitado": false, "inicio": null, "fin": null }
      }
    }
  }
}
```

---

### 3.5. `disparo.envio.solicitado.<canal>` (`HU1-7` · `EQ-83`)
- **Definición:** [src/modulos/disparo-automatico/eventos.js](file:///c:/Users/sonic/OneDrive/Documentos/GitHub/SIRA/src/modulos/disparo-automatico/eventos.js) (`crearEventoEnvioSolicitado`).
- **Routing keys:** `disparo.envio.solicitado.whatsapp` y `disparo.envio.solicitado.correo`.

```json
{
  "eventId": "9f8e7d6c-5b4a-4321-8765-1029384756ab",
  "tipo": "disparo.envio.solicitado",
  "version": 1,
  "publicadoEn": "2026-11-26T16:00:00.000Z",
  "datos": {
    "loteId": "11223344-5566-4777-8888-99aabbccddee",
    "envioId": "9f8e7d6c-5b4a-4321-8765-1029384756ab",
    "colaboradorId": "00000252115",
    "aspiranteId": "asp-001",
    "canal": "WHATSAPP",
    "destino": "+526441000001",
    "mensajeId": "reactivacion-lote-hu1",
    "texto": "Hola Mariana López Soto, notamos que tu solicitud para Ingeniería en Software sigue pendiente...",
    "parametros": [
      "Mariana López Soto",
      "Ingeniería en Software"
    ]
  }
}
```

---

### 3.6. Eventos de Resultado de Envío (`disparo.envio.enviado`, `fallido`, `diferido` · `EQ-85` y `EQ-87`)
- **Definición:** [src/modulos/disparo-automatico/eventos.js](file:///c:/Users/sonic/OneDrive/Documentos/GitHub/SIRA/src/modulos/disparo-automatico/eventos.js) (`crearEventoResultadoEnvio`).
- **Consumidor:** [consumir-resultados-envio.js](file:///c:/Users/sonic/OneDrive/Documentos/GitHub/SIRA/src/modulos/disparo-automatico/aplicacion/consumir-resultados-envio.js) (suscrito a `disparo.envio.enviado.*`, `disparo.envio.fallido.*` y `disparo.envio.diferido.*`).

#### A. `disparo.envio.enviado.whatsapp`
```json
{
  "eventId": "9f8e7d6c-5b4a-4321-8765-1029384756ab:disparo.envio.enviado",
  "tipo": "disparo.envio.enviado",
  "version": 1,
  "publicadoEn": "2026-11-26T16:00:01.000Z",
  "datos": {
    "loteId": "11223344-5566-4777-8888-99aabbccddee",
    "envioId": "9f8e7d6c-5b4a-4321-8765-1029384756ab",
    "colaboradorId": "00000252115",
    "aspiranteId": "asp-001",
    "canal": "WHATSAPP",
    "destino": "+526441000001",
    "mensajeId": "reactivacion-lote-hu1",
    "texto": "Hola Mariana López Soto...",
    "whatsappMessageId": "wamid.HBgNNTIxNjQ0MTAwMDAwMRUCABIYFjNFQjA...",
    "estadoEntrega": "ENVIADO",
    "intentos": 1,
    "enviadoEn": "2026-11-26T16:00:01.000Z"
  }
}
```

#### B. `disparo.envio.fallido.whatsapp`
```json
{
  "eventId": "9f8e7d6c-5b4a-4321-8765-1029384756ab:disparo.envio.fallido",
  "tipo": "disparo.envio.fallido",
  "version": 1,
  "publicadoEn": "2026-11-26T16:00:05.000Z",
  "datos": {
    "loteId": "11223344-5566-4777-8888-99aabbccddee",
    "envioId": "9f8e7d6c-5b4a-4321-8765-1029384756ab",
    "colaboradorId": "00000252115",
    "aspiranteId": "asp-001",
    "canal": "WHATSAPP",
    "destino": "+526441000001",
    "mensajeId": "reactivacion-lote-hu1",
    "codigo": "DESTINATARIO_INVALIDO",
    "motivo": "El número de teléfono no está registrado en WhatsApp.",
    "intentos": 1,
    "fallidoEn": "2026-11-26T16:00:05.000Z"
  }
}
```

#### C. `disparo.envio.diferido.whatsapp`
```json
{
  "eventId": "9f8e7d6c-5b4a-4321-8765-1029384756ab:disparo.envio.diferido:FUERA_DE_HORARIO",
  "tipo": "disparo.envio.diferido",
  "version": 1,
  "publicadoEn": "2026-11-27T01:00:00.000Z",
  "datos": {
    "loteId": "11223344-5566-4777-8888-99aabbccddee",
    "envioId": "9f8e7d6c-5b4a-4321-8765-1029384756ab",
    "colaboradorId": "00000252115",
    "aspiranteId": "asp-001",
    "canal": "WHATSAPP",
    "destino": "+526441000001",
    "mensajeId": "reactivacion-lote-hu1",
    "codigo": "FUERA_DE_HORARIO",
    "motivo": "Envío pospuesto hasta la siguiente apertura del horario laboral en America/Hermosillo.",
    "reanudaEn": "2026-11-27T15:00:00.000Z",
    "diferidoEn": "2026-11-27T01:00:00.000Z"
  }
}
```
