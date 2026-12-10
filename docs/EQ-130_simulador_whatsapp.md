# EQ-130 · HU4-4 — Simulador de WhatsApp

**Historia:** HU 4 · Centro de mensajería · **Bloque:** Núcleo · **Puntos:** 5
**Justificación:** pantalla nueva completa con cambio de hora simulada.
**Responsable:** Leonel · **Definición:** [EQ-127 §7](decisiones/EQ-127_HU4-1_definicion_funcional.md): «Simular mensajes entrantes, respuestas y cambios de hora para validar los escenarios».

## Qué es

Es una pantalla donde se actúa **como aspirante**. Tiene un teléfono con WhatsApp desde el que se escribe a SIRA,
y desde ahí se ven las respuestas del asistente virtual y del asesor. Junto al teléfono están los controles de la hora del sistema, de los estados de
entrega y de los escenarios de HU 4.

El simulador no tiene atajos propios. Lo que hace el "aspirante" entra a SIRA **por el mismo camino que un
webhook real de Meta** (`whatsapp.webhook.recibido`), así que recorre la cadena completa:

conversación (EQ-131) → detección de solicitud humana (EQ-136) → bot y FAQ (EQ-137) → caja del colaborador (EQ-134)
→ alertas (HU 5) → canal en vivo del chat (EQ-139).

No hubo diseño en Figma para esta pantalla. Se construyó con el estilo del archivo «CRM Admisiones – Alta fidelidad»: la barra
superior, las tarjetas blancas sobre fondo gris, el azul institucional y las burbujas de las pantallas de Chat.

## Cómo usarlo

1. En `.env`:
   - `WHATSAPP_MOCK_ENABLED=true` (con Meta real el simulador se apaga; ver *Límites*).
   - `SIRA_RELOJ_CONTROLABLE=true` (para mover la hora; sin esto, todo funciona menos el reloj).
2. `node --env-file=.env src/index.js` e inicia sesión.
3. Entra a **Simulador WhatsApp** en la barra superior de `/app` (se abre en otra pestaña) o directamente en `/app/simulador.html`.
4. Elige un aspirante, escribe y envía. En la otra pestaña verás en vivo el chat, la caja y las alertas del colaborador.

| Zona | Qué hace |
|---|---|
| **Aspirantes** (izquierda) | Busca por nombre (sin importar los acentos) o por teléfono. El colaborador ve su cartera; el administrador, a todos (incluidos los que no tienen colaborador asignado). |
| **Teléfono** (centro) | Lo del aspirante va a la derecha (verde) y lo de SIRA a la izquierda, con su autor: *Asistente virtual*, *Asesor de admisiones* o *Admisiones*. Los mensajes se separan por día (Hoy, Ayer…) según la hora del servidor. Las palomitas muestran el estado de entrega. Enter envía y Shift+Enter agrega un salto de línea. |
| **Hora del sistema** | Hora de Sonora del servidor. Botones +1 hora, +1 día, +7 días, «Ir a una fecha y hora», pausar/reanudar y volver a la hora real (BASE-17). Al mover el reloj corre la detección de inactividad de HU 5. |
| **En SIRA** | Estado de la conversación (Activa · responde la IA / Esperando a un asesor / En atención humana / Cerrada), campus, cartera y enlace al expediente. |
| **Estado de entrega** | Toca un mensaje de SIRA en el teléfono y márcalo como Entregado, Leído o Falló. Solo se ofrecen los estados que van hacia adelante. «Abrir el chat en el teléfono» marca como leídos todos los pendientes. |
| **Escenarios rápidos** | Llenan el mensaje: pedir una persona, frase ambigua, negación, pregunta frecuente, pregunta sin respuesta y texto con HTML. «Reentregar el último mensaje» lo manda otra vez con el mismo id de WhatsApp. |

## Escenarios de EQ-127 que se pueden recorrer

| Escenario | Cómo |
|---|---|
| CA-01/03 Reutilizar la conversación abierta | Escribir varias veces: todo cae en la misma conversación |
| CA-04/06/07 Solicitud humana, sin duplicar, nuevo ciclo | «Pedir una persona» dos veces; después de atenderla, pedirla de nuevo |
| CA-05/14/21 IA mientras espera | Después de pedir una persona, hacer una pregunta frecuente |
| CA-11/12 Frase ambigua y negación | «Frase ambigua» / «Negación» |
| CA-15–18 Fuera de horario y siguiente apertura | Mover la hora a la noche o al fin de semana y escribir |
| CA-19 Primera respuesta automática | Escribir a un aspirante nuevo: el asistente responde primero. Con el proveedor simulado su respuesta ya sale como ENVIADO, así que la caja del colaborador se habilita al instante |
| HU4-C06 Reentrega e idempotencia | «Reentregar el último mensaje»: SIRA no lo duplica, y la pantalla lo confirma |
| Ventana de 24 h (EQ-132) | Avanzar más de 24 h desde el último mensaje del aspirante y responder desde el CRM: el envío se rechaza por ventana cerrada |
| HU 5 Inactividad de 7 días | Escribir y luego avanzar +7 días: aparece la alerta de inactividad |
| EQ-145 XSS | «Texto con HTML»: se ve como texto, en el teléfono y en el CRM |

## API

Todas las rutas piden sesión (colaborador o administrador).

| Método y ruta | Cuerpo | Respuesta |
|---|---|---|
| `GET /api/v1/simulador-whatsapp/estado` | — | `{ disponible, motivo, relojControlable }` |
| `GET /api/v1/simulador-whatsapp/aspirantes?busqueda=&limite=` | — | `{ total, aspirantes[] }` (límite 1–200, 50 por omisión) |
| `GET /api/v1/simulador-whatsapp/aspirantes/:id/chat` | — | `{ aspirante, conversacion, mensajes[] }`, todas las conversaciones del aspirante en orden |
| `POST /api/v1/simulador-whatsapp/aspirantes/:id/mensajes` | `{ texto }` | 201 `{ whatsappMessageId, mensaje }` |
| `POST /api/v1/simulador-whatsapp/aspirantes/:id/mensajes` | `{ reentregar: whatsappMessageId }` | 200 `{ reentregado: true }` |
| `POST /api/v1/simulador-whatsapp/mensajes/:wamid/estado` | `{ estado: ENTREGADO\|LEIDO\|FALLIDO, motivo? }` | 200 `{ mensaje, aplicado }` (`aplicado: false` si WhatsApp no permite ese cambio, p. ej. retroceder) |

Errores:

| Código HTTP | Código | Cuándo |
|---|---|---|
| 401 | `SESION_NO_VALIDA` | No hay sesión |
| 404 | `ASPIRANTE_NO_ENCONTRADO` | El aspirante no existe o es de otra cartera (no se distingue, para no revelar nada) |
| 404 | `MENSAJE_NO_ENCONTRADO` | Se reentrega o cambia el estado de un mensaje ajeno, inexistente o entrante |
| 409 | `SIMULADOR_NO_DISPONIBLE` | El servidor no permite simular (ver *Límites*) |
| 409 | `ASPIRANTE_SIN_TELEFONO` | El aspirante no tiene teléfono registrado |
| 400 | `TEXTO_REQUERIDO` · `TEXTO_DEMASIADO_LARGO` (4096) · `ESTADO_INVALIDO` · `JSON_INVALIDO` · `PARAMETRO_INVALIDO` | Datos inválidos |
| 413 | — | Cuerpo de más de 16 KB |

Los ids de los mensajes del aspirante empiezan con `sim-in-` y los de SIRA con `sim-wa-`, así que no se confunden con un `wamid` real.
La hora la maneja la API del reloj de BASE-17 (`/api/v1/reloj`).

## Límites y seguridad

- **Solo con el proveedor simulado y fuera de producción.** Con `WHATSAPP_MOCK_ENABLED=false` y credenciales de Meta, las
  respuestas del bot saldrían a teléfonos reales. En ese caso la pantalla lo explica y la API responde 409. En `/app`
  el enlace «Simulador WhatsApp» solo aparece si el simulador está disponible.
- **Aislamiento:** un colaborador solo puede actuar como aspirante de su cartera (igual que en el resto de HU 4).
- **Sin HTML:** todo el texto se pinta con `textContent`. La prueba verifica que `simulador.js` no use `innerHTML`.
- El administrador entra por `/app/simulador.html`. Su pantalla de inicio es la de Colaboradores, que no tiene el enlace.

## Archivos

| Archivo | Qué es |
|---|---|
| `src/modulos/simulador-whatsapp/aplicacion/simulador.js` | Reglas: disponibilidad, acceso por cartera, payloads de Meta |
| `src/modulos/simulador-whatsapp/infraestructura/rutas-simulador.js` | API HTTP |
| `src/modulos/simulador-whatsapp/index.js` | Exportaciones del módulo |
| `frontend/simulador.html`, `frontend/css/simulador.css`, `frontend/js/simulador.js` | La pantalla |
| `frontend/js/simulador-logica.js` | Lógica sin DOM (días, palomitas, estados válidos, reloj), probada en Node |
| `frontend/js/enlace-simulador.js` | Muestra el enlace en la barra de `/app` solo si el simulador está disponible |
| `test/eq130-simulador-whatsapp.test.js` | 15 pruebas: lógica, disponibilidad, alcance, cadena completa, reentrega, estados, aislamiento, validaciones y pantalla |

Cambios en archivos existentes (también van en el `.patch`):

| Archivo | Cambio |
|---|---|
| `src/servidor.js` | `publicarWebhookWhatsApp` (el mismo publicador del webhook, ahora compartido) y el enrutador del simulador |
| `src/modulos/mensajeria/infraestructura/repositorio-mensajeria-memoria.js` | `listarPorAspirante(aspiranteId)` |
| `frontend/index.html` | Enlace `#nav-simulador` y el script `enlace-simulador.js` |
