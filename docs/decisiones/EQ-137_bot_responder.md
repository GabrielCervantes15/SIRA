# EQ-137 · HU4-11 — El bot responde con el conocimiento de HU10, contingencia y escalamiento

**Código:** `src/modulos/chat/aplicacion/bot-responder.caso-uso.js` y `textos-bot.js` · **Pruebas:** `test/eq137-bot-responder.test.js`
**Contratos que consume:** EQ-154 (`moduloConocimiento.consultaBot.consultar`), EQ-136 (`registrarSolicitudHumana`), EQ-132 (envío de texto libre y estados). **Publica:** `mensajeria.contingencia_bot_registrada` (EQ-164/HU5) y `chat.mensaje.enviado` (EQ-139).

## 1. Qué hace

El bot escucha `mensajeria.respuesta_recibida` (cada mensaje del aspirante que guarda EQ-131) y decide una sola cosa por mensaje:

| Situación | Respuesta | Evento |
|---|---|---|
| Pregunta con FAQ utilizable (EQ-154) | La respuesta de HU10, tal cual | — |
| Pregunta sin respuesta confiable (`UMBRAL_NO_ALCANZADO`, `SIN_COINCIDENCIA_APLICABLE`, `CONSULTA_INSUFICIENTE`, `COINCIDENCIA_AMBIGUA`, o el servicio falla) | Texto de contingencia (provisional, ver §3) | `mensajeria.contingencia_bot_registrada` (uno por mensaje) |
| Pide una persona (EQ-136) | Un solo mensaje: confirmación (texto A) + FAQ o contingencia si el mismo mensaje trae una pregunta (§4.10) | `solicitud_humana_registrada` (EQ-136) y, si hay pregunta sin respuesta, también el de contingencia |
| Frase ambigua («¿El asesor está disponible?») | «¿Quieres que un colaborador continúe la conversación contigo?» | — (no cambia el estado) |
| Respuesta «sí» a esa aclaración | Texto A; registra la solicitud con `origen: CONFIRMACION` | `solicitud_humana_registrada` |
| Saludo, gracias, «ok», «sí»/«no» sueltos; imágenes, audios | Nada | — |

Reglas: solo con la conversación en `ACTIVA` o `PENDIENTE_ASESOR` (calla en `EN_ATENCION_HUMANA`, CA-09); nunca inventa una respuesta; la contingencia no cambia el estado de la conversación; repetir la solicitud mientras está pendiente no genera otra confirmación (CA-06) pero sí se responde la FAQ.

## 2. Detalles de implementación

- **Idempotencia:** cada respuesta guarda `enRespuestaA` (id del mensaje del aspirante); un mensaje ya respondido no se vuelve a responder, aunque Meta reenvíe el webhook. El `eventId` de la contingencia es fijo por mensaje (`contingencia:${mensajeId}`) y HU5 deduplica por `mensajeId`.
- **Sin depender del orden de los suscriptores:** el bot llama a `registrarSolicitudHumana.procesarRespuesta` (idempotente por mensaje), así que da igual si la suscripción de EQ-136 corrió antes o después.
- **Separar solicitud y pregunta:** se quita la expresión aprobada del texto (`quitarSolicitudHumana`) antes de consultar la FAQ; si lo que queda no tiene dos términos útiles, no hay pregunta y no se escala.
- **Contexto de la FAQ:** `programaOProceso` = carrera del aspirante (si ≤ 150 caracteres); la pregunta se acota a 500 caracteres.
- **Envío:** texto libre por el proveedor de WhatsApp (la ventana de 24 h se acaba de abrir con el mensaje del aspirante). Si el fallo es transitorio se reintenta 2 veces (300 ms y 1 s); si sigue fallando no se guarda nada y el aspirante queda sin respuesta automática, pero la contingencia **sí** se escala a HU5. Se guarda como `BOT_IA` (`origenBot`: `FAQ`, `CONTINGENCIA`, `CONFIRMACION_SOLICITUD` o `ACLARACION_SOLICITUD`) y se aplica `aplicarPendientes` por si el webhook de estado llegó antes.
- **Caja del asesor (EQ-134):** la primera respuesta del bot confirmada `ENVIADO` desbloquea la caja.
- **Apagado:** `crearServidor({ botActivo: false })` quita al bot (lo usan pruebas que no tratan de él). Sin consulta de FAQ, sin proveedor con `enviarTexto` o sin bus el chat funciona sin bot.

## 3. Pendiente de aprobación (no inventar)

1. **Texto de contingencia** (provisional, no lo ha aprobado el PO): «No encontré una respuesta confiable a tu pregunta, así que la dejé registrada para que un colaborador la revise y te dé seguimiento.» No promete tiempos ni disponibilidad (EQ-127 §4.9).
2. **Lista de cortesías** (saludos, gracias, despedidas, «sí»/«no»): decisión del equipo para no generar alertas por mensajes que no son preguntas. Agregar o quitar una es editar `CORTESIA` en `textos-bot.js`.
3. **Textos B y C** (fuera de horario, con o sin siguiente apertura de HU9): son de **EQ-138**. El bot recibe `textoConfirmacionSolicitud(mensajeEntrante)` (por omisión, el texto A); EQ-138 solo debe pasar una función que consulte `estaDentroDeHorarioPermitido` y `calcularSiguienteApertura` de HU9.
4. **Imágenes y audios:** hoy no se responden ni se escalan. Si HU5 debe alertar por ellos, falta definirlo.
5. **Umbral 0.70** de EQ-154: sigue provisional (ver su documento).
