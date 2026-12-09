# Chat en tiempo real (SSE) · EQ-139 · HU4-13

Canal para que el frontend del chat se actualice sin preguntar. Decisión BASE-15: **SSE con sondeo de respaldo** (no WebSocket real). El sondeo de respaldo son los endpoints REST de EQ-133: lista de conversaciones (con `noLeidos` y `caja`) e historial incremental (`despues=<mensajeId>`).

## Conexión

```js
const fuente = new EventSource("/api/v1/chat/eventos"); // misma sesión por cookie
fuente.addEventListener("mensaje.nuevo", (e) => { const d = JSON.parse(e.data); /* … */ });
```

- Requiere sesión y rol **colaborador** (`401` sin sesión, `403` administrador, `405` si no es GET, `503` con `Retry-After` si el servidor está al tope).
- Cada colaborador puede tener hasta **5** conexiones (pestañas); al abrir la sexta se cierra la más antigua con `cerrado { motivo: "demasiadas_conexiones" }`.
- El servidor manda un comentario `: ping` cada 25 s (`latidoMs` del evento `conectado`) y `retry: 3000`: `EventSource` reconecta solo a los 3 s.
- Al cerrar sesión o vencer la sesión se envía `cerrado { motivo: "sesion_expirada" }` y se corta; no se envía ningún dato más.

## Eventos

Todos con `id: <época>:<n>` y `data:` JSON. Nunca viajan el id de WhatsApp, el teléfono ni datos de otra cartera.

| Evento | Cuándo | `data` |
|---|---|---|
| `conectado` (sin id) | Al abrir | `{ colaboradorId, totalNoLeidos, epoca, latidoMs }` |
| `mensaje.nuevo` | Entra un mensaje del aspirante o sale uno del asesor o del bot | `{ conversacionId, mensaje }` (mismo formato que el historial REST) |
| `estado.entrega` | WhatsApp informa enviado, entregado, leído o fallido | `{ conversacionId, mensajeId, estadoAnterior, estadoNuevo, motivoFalla, fecha, cajaDesbloqueada }` |
| `no_leidos` | Cambia el contador de una conversación | `{ conversacionId, noLeidos, totalNoLeidos }` (`totalNoLeidos` es el del ícono global) |
| `conversacion.actualizada` | El asesor toma la conversación, la devuelve a la IA, o el aspirante pide una persona | `{ conversacionId, causa: "TOMADA"｜"DEVUELTA_IA"｜"SOLICITUD_HUMANA", estado, caja: { habilitada, motivo } }` |
| `resincronizar` | No se pudo recuperar lo perdido | `{ motivo: "servidor_reiniciado"｜"eventos_perdidos" }` |
| `cerrado` | El servidor cierra | `{ motivo: "sesion_expirada"｜"demasiadas_conexiones"｜"cliente_lento"｜"servidor_detenido" }` |

Reglas para el frontend:

- **Deduplicar por `mensaje.id`**: el asesor que envía recibe también su propio `mensaje.nuevo`.
- `estado.entrega.cajaDesbloqueada: true` significa que ese cambio confirmó la primera respuesta de la IA: la caja de ese chat se puede habilitar (el estado actual siempre está en `caja` de la lista o del historial).
- `conversacion.actualizada` trae la `caja` ya calculada para quien la recibe: el frontend no decide nada.
- Ante `resincronizar`, o si `EventSource` se queda sin conexión un rato largo, volver a pedir `GET /conversaciones` y el historial con `despues=<último mensajeId visto>`.

## Recuperación tras una caída

`EventSource` reenvía `Last-Event-ID` al reconectar. El servidor guarda los últimos 200 eventos y reenvía los posteriores a ese id, en orden y solo los que sigan siendo de la cartera de la conexión. Si el id es de otra época (el servidor se reinició) o ya salió del buffer, responde `resincronizar`.

## Aislamiento

Cada evento se entrega solo si la conversación pertenece **ahora** a la cartera de la conexión (dueño vigente del aspirante en Monitoreo), de modo que una reasignación corta el flujo de inmediato. La cartera ya implica el campus del colaborador (los casos especiales de otros campus entran como aspirantes transferidos a su cartera). La sesión se revalida en cada entrega y en cada latido.

## Eventos del bus que alimentan el canal

`mensajeria.respuesta_recibida`, `chat.mensaje.enviado`, `mensajeria.estado_entrega_actualizado`, `chat.conversacion.leida`, `chat.conversacion.tomada`, `chat.conversacion.devuelta_ia` y `mensajeria.solicitud_humana_registrada`. Para que un mensaje del **bot** (EQ-137) aparezca en vivo, basta con publicar `chat.mensaje.enviado` con `{ conversacionId, aspiranteId, colaboradorId, mensaje }` (formato público del historial).
