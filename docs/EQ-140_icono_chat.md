# EQ-140 · HU4-14 — Ícono global del chat con contador y reconexión

**Historia:** HU 4 · Centro de mensajería · **Bloque:** Núcleo · **Puntos:** 3
**Justificación:** componente en todas las pantallas, más la reconexión.
**Diseño:** Figma «CRM Admisiones – Alta fidelidad» › *Nav Tab Bar Aspirantes* › **Chat trigger**: botón de 36×36 junto al usuario, con el ícono *message-filled* en azul.

## Qué hace

- Muestra el ícono del chat en la barra superior de **todas las pantallas**: `/app`, Colaboradores (listado, registro y transferencia), Conocimiento y el Simulador de WhatsApp.
- El **contador rojo** muestra los mensajes sin leer de toda la cartera del colaborador. Se oculta en 0 y muestra «99+» a partir de 100.
  Se actualiza en vivo con el canal SSE de EQ-139 (`conectado` trae el total y `no_leidos` lo actualiza). No pregunta al servidor cada cierto tiempo.
- Solo lo ven los **colaboradores**, porque el chat es suyo (EQ-133). El administrador no lo ve.
- **Accesible:** la etiqueta y el tooltip dicen «Chat: 3 mensajes sin leer · Reconectando…», y el lector de pantalla anuncia los mensajes nuevos.
- **Clic:** publica `sira:abrir-chat` en `window`. La lista del chat (EQ-141) lo atiende con `preventDefault()`.
  Si la pantalla no lo atiende, lleva a `/app?vista=chat`. Esa vista la agrega EQ-141; mientras no exista, el clic solo recarga `/app`.

## Reconexión

Un punto pequeño sobre el ícono muestra el estado de la conexión. Si todo va bien, no aparece.

| Estado | Punto | Qué pasa |
|---|---|---|
| `conectado` | — | Eventos en vivo |
| `conectando` / `reconectando` | naranja, parpadea | Se cayó la red o el servidor. Se reintenta solo |
| `pausado` | gris | El servidor la cerró porque hay más de 5 pestañas abiertas. Se reanuda al volver a esta pestaña, para no expulsar a las demás |
| `detenido` | gris | La sesión expiró (se lleva al login) o el usuario no tiene chat |

Cómo se reintenta:

1. Si el navegador puede reintentar solo (EventSource en `CONNECTING`), se le deja. Así manda `Last-Event-ID` y el servidor reenvía lo que se perdió.
2. Si la conexión quedó cerrada (error HTTP o evento `cerrado` del servidor), primero se revisa la sesión y luego se abre otra.
   La espera crece así: 1 s, 2 s, 4 s, 8 s, 16 s y 30 s como máximo, con ±20 % de variación para que no lleguen todas las pestañas a la vez.
   Como una conexión nueva no manda `Last-Event-ID`, al conectar se avisa `resincronizar` para que la lista del chat recargue por REST.
3. El evento `resincronizar` del servidor pide el total por REST (`GET /api/v1/chat/conversaciones?limit=1`).
4. Al recuperar internet (`online`) o volver a la pestaña, reconecta de inmediato.

Las sesiones viven en memoria. Si el servidor se reinicia, la sesión deja de existir: la reconexión lo detecta y lleva al login, igual que el resto de `/app`.

## Para EQ-141/142: usar la misma conexión

No abras otro `EventSource`. Usa la conexión de la pestaña:

```js
import { obtenerCanalChat } from "./chat-canal.js";
const canal = obtenerCanalChat();
canal.en("mensaje.nuevo", ({ conversacionId, mensaje }) => { /* … */ });
canal.en("estado.entrega", (datos) => { /* … */ });
canal.en("conversacion.actualizada", (datos) => { /* … */ });
canal.en("resincronizar", () => { /* recargar lista e historial por REST */ });
window.addEventListener("sira:abrir-chat", (e) => { e.preventDefault(); /* mostrar la lista */ });
```

## Archivos

| Archivo | Qué es |
|---|---|
| `frontend/js/chat-canal.js` | Conexión SSE compartida y su máquina de estados de reconexión (sin DOM, se prueba en Node) |
| `frontend/js/chat-icono.js` | El ícono: se monta solo en `#usuario`, carga su CSS y arranca el canal para colaboradores |
| `frontend/css/chat-icono.css` | Estilos del ícono, el contador y el indicador de conexión |
| 6 páginas HTML | Una línea `<script src="/app/js/chat-icono.js" type="module">` antes de `</body>` |
| `test/eq140-icono-chat.test.js` | 13 pruebas: textos, esperas, conexión, reconexión del navegador y propia, reinicio, sesión, pestañas, red, SSE real y páginas |
