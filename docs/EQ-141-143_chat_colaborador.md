# EQ-141 · EQ-142 · EQ-143 — Chat del colaborador

| Ticket | Historia | Puntos |
|---|---|---|
| EQ-141 | HU4-15 · Lista de conversaciones y panel de chat con origen, estados y carga incremental | 8 |
| EQ-142 | HU4-16 · Caja de texto: bloqueada/habilitada, IA pausada y devolver a la IA | 3 |
| EQ-143 | HU4-17 · Integración: el botón Chat del expediente abre la conversación real | 2 |

**Diseño:** Figma «CRM Admisiones – Alta fidelidad» › *Chat pantalla completa*: lista azul a la izquierda; a la derecha,
la conversación con las burbujas del aspirante en blanco y las de SIRA en azul con su ícono, la franja de «Respuestas
automáticas activas» y la caja de texto.
**Backend usado:** el API de EQ-133/134/135 (`/api/v1/chat/...`) y el canal SSE de EQ-139, a través de la conexión compartida de EQ-140.
No se agregaron rutas nuevas.

## Pantalla `/app/chat.html` (EQ-141)

- **Lista:** buscador, filtros (Todas / No leídas / Piden asesor / En atención), avatar con iniciales, vista previa con su origen
  («Asistente IA: …»), hora corta (hora, Ayer, día o fecha), contador de no leídos y estado si pide asesor o está en atención.
- **Carga incremental:** la lista trae 20 conversaciones y pide la siguiente página al acercarse al final.
  El historial trae los últimos 30 mensajes y los anteriores se cargan por cursor (`antes`), con el botón o al subir, sin perder la posición.
- **Origen de cada mensaje:**

  | Origen | Cómo se ve |
  |---|---|
  | Aspirante | A la izquierda, con sus iniciales |
  | Asistente IA | A la derecha, azul, con ícono de bot |
  | Asesor | A la derecha, verde, con ícono de persona |
  | Mensaje automático (HU 1) | A la derecha, gris, con ícono de sobre |

- **Estados:**
  - De la conversación, en un chip: IA activa / Pide un asesor / En atención humana / Cerrada.
  - De entrega: ✓ enviado, ✓✓ entregado, ✓✓ azul leído, «!» no se entregó (con su motivo).
- **En vivo** (sin abrir otra conexión):
  - `mensaje.nuevo` agrega el mensaje y sube la conversación al inicio de la lista.
  - `estado.entrega` mueve las palomitas, sin retroceder.
  - `no_leidos` actualiza los contadores.
  - `conversacion.actualizada` y `resincronizar` recargan por REST.
- Abrir una conversación la marca como leída. Si llega un mensaje con la pestaña visible, también se marca.
- Separadores por día (Hoy, Ayer…) en hora de Sonora. Todo el texto se pinta con `textContent`.
- El ícono global (EQ-140) ahora lleva a esta pantalla, y en ella su clic enfoca el buscador.
- El administrador no tiene chat: ve un aviso.

## Caja de texto (EQ-142)

Lo que muestra la caja depende de `GET …/caja` (EQ-134):

| Situación | Caja | Franja | Botón |
|---|---|---|---|
| Bloqueada (primera respuesta pendiente, sin respuesta del aspirante, otra persona tiene el control…) | Deshabilitada, con el motivo que da el servidor | Según el estado | — |
| IA activa | Habilitada | «Respuestas automáticas activas · La IA puede responder fuera del horario» | **Tomar conversación** |
| Pide un asesor | Habilitada | «El aspirante pidió hablar con un asesor…» | **Tomar conversación** |
| En atención humana | Habilitada | «IA pausada · Tú atiendes esta conversación…» | **Devolver a la IA** |
| Cerrada | Deshabilitada | — | — |

- Enviar también toma la conversación (EQ-135).
- Cada envío lleva una **clave de idempotencia**: si se reintenta el mismo texto, no se duplica. Escribir otro texto genera otra clave.
- Los errores se explican en palabras del colaborador: ventana de 24 h cerrada, otra persona tiene el control, WhatsApp no disponible o teléfono inválido.
  El texto no se borra para que se pueda reintentar.
- Enter envía y Shift+Enter agrega un salto de línea.

## Integración con el expediente (EQ-143)

- En `/app`, para el colaborador, el botón **Chat** del expediente lleva a `/app/chat.html?aspirante=ID` y abre su conversación real.
  El administrador conserva la vista de solo lectura de EQ-46.
- La acción principal de una alerta de solicitud humana (HU 5) toma la conversación, pausa la IA y abre el chat real. Las alertas de contingencia e inactividad abren el chat y se atienden al confirmar la primera respuesta humana.
- Desde el chat, el ícono ↗ de la cabecera abre el expediente (`/app?aspirante=ID`).
- Si el aspirante todavía no tiene conversación por WhatsApp, la lista lo avisa.

## Archivos

| Archivo | Qué es |
|---|---|
| `frontend/chat.html`, `frontend/css/chat.css`, `frontend/js/chat.js` | La pantalla |
| `frontend/js/chat-logica.js` | Lógica sin DOM: presentación, fusión de páginas, estados de entrega, caja y enlaces |
| `frontend/js/app.js` | EQ-143: botón Chat del expediente y «Abrir conversación» de las alertas |
| `frontend/js/chat-icono.js` | El ícono de EQ-140 ahora lleva a `/app/chat.html` |
| `test/eq141-143-chat-frontend.test.js` | 6 pruebas: lógica y recorrido completo contra el servidor real |
