# Contrato del módulo de integración WhatsApp

**EQ-114 · BASE-10 · Sprint 2**
Código: `src/modulos/whatsapp/` · Pruebas: `test/eq114-whatsapp.test.js`

## 1. Alcance

Como BASE-7 (Autenticación), WhatsApp ofrece un puerto independiente del proveedor y un adaptador simulado para desarrollo y CI. El simulador funciona exclusivamente en memoria: no usa red, credenciales, base de datos ni envía mensajes reales. No se modifica el servidor HTTP, la interfaz de usuario ni los consumidores actuales de HU1.

EQ-115 se ocupa de la cuenta de pruebas y webhook; EQ-85 consume el evento y conecta el adaptador real, aplica reintentos, ritmo y publica resultados; EQ-79 tramita la aprobación de la plantilla. Las reglas de consentimiento, ventana de atención y selección de canal de `docs/decisiones/HU1-reglas-lote-envio.md` y HU8 deben ser aplicadas por el consumidor antes de invocar el puerto. La validación estructural del teléfono no prueba que el número exista ni que esté autorizado. El nombre de ejemplo no corresponde a una plantilla aprobada de Meta.

## 2. Puerto `IProveedorWhatsApp`

| Método | Resultado |
|---|---|
| `enviarPlantilla(solicitud)` | `Promise<EstadoEntregaWhatsApp>`: aceptación del envío o error tipado; aceptación no equivale a entrega. |
| `enviarTexto(solicitud)` | `Promise<EstadoEntregaWhatsApp>`: texto libre (EQ-132). Solo dentro de la ventana de atención de 24 h; si no, `VENTANA_CERRADA`. |
| `obtenerEstadoEntrega(whatsappMessageId)` | `Promise<EstadoEntregaWhatsApp\|null>`: último estado conocido, `null` para ID desconocido. |

No se presupone que Meta exponga una consulta directa de estado por ID. El adaptador real puede obtener su último estado conocido desde un registro alimentado por webhooks.

### Solicitud

| Campo | Regla |
|---|---|
| `telefono` | Texto con + y 8–15 dígitos, primer dígito distinto de cero (validación estructural del proyecto). |
| `plantilla` | Nombre técnico, minúsculas ASCII, números y guiones bajos, 1–512 caracteres. |
| `idioma` | Código como `es` o `es_MX`, explícito. |
| `parametros` | Array ordenado de textos no vacíos; opcional, por defecto `[]`. Corresponde a parámetros de texto del cuerpo. |

Este es el contrato inicial para plantillas de texto de SIRA, no una implementación de todos los formatos de Meta (multimedia, botones y encabezados quedan fuera).

### Estado de entrega

```json
{
  "whatsappMessageId": "sim-wa-ejemplo",
  "estadoEntrega": "ENVIADO",
  "fechaActualizacion": "2026-11-25T00:00:00.000Z",
  "motivoFalla": null
}
```

Los identificadores son opacos; `sim-wa-` identifica datos simulados y no es un `wamid` real. Estados alineados con el esquema `aspirantes`: `PENDIENTE`, `ENVIADO`, `ENTREGADO`, `LEIDO`, `FALLIDO`. El simulador comienza en ENVIADO al aceptar la solicitud, sin afirmar entrega al destinatario. Los estados no avanzan solos: las pruebas pueden simular la entrega, lectura o fallo. Se permiten saltos de estados intermedios y no se permite retroceder. Una notificación duplicada del mismo estado es inocua. FALLIDO requiere motivo. Las consultas devuelven copias.

### Errores

| Código | Reintentable | Significado |
|---|---|---|
| `SOLICITUD_INVALIDA` | No | Solicitud o ID inválido. |
| `SERVICIO_NO_DISPONIBLE` | Sí | Indisponibilidad temporal simulada, antes de aceptar un envío. |
| `ENVIO_RECHAZADO` | No | Rechazo simulado antes de aceptar. |
| `RESPUESTA_INVALIDA` | No | Identificador duplicado generado por el simulador. |
| `ESTADO_INVALIDO` | No | Transición o motivo inválido en un control de pruebas. |
| `MENSAJE_NO_ENCONTRADO` | No | ID desconocido al simular una transición. |

`ErrorWhatsApp` incluye `codigo`, `message`, `reintentable`. Un fallo posterior a la aceptación se representa mediante `estadoEntrega: FALLIDO`, no como una excepción de la consulta. El contrato no autoriza reintentos automáticos de envíos de resultado incierto; la estrategia de idempotencia y reintentos pertenece a EQ-85.

### 2.1 Texto libre y ventana de atención de 24 h (EQ-132 · HU4-6)

`enviarTexto({ telefono, texto, ultimoEntranteEn })` manda un mensaje sin plantilla. WhatsApp solo lo permite durante las **24 h posteriores al último mensaje que el aspirante envió**; fuera de ese plazo hay que usar una plantilla aprobada (`enviarPlantilla`, que no se ve afectada).

| Campo | Regla |
|---|---|
| `telefono` | Igual que en plantillas. |
| `texto` | Cadena no vacía (se rechaza si solo hay espacios), máximo 4096 caracteres. |
| `ultimoEntranteEn` | Fecha ISO/`Date` del último mensaje **entrante** del aspirante, o `null` si nunca escribió. Lo aporta quien llama (HU4-9 lo lee de la conversación). |

- La ventana está abierta mientras `ahora < ultimoEntranteEn + 24 h`; a las 24 h exactas ya está cerrada (`evaluarVentanaAtencion`).
- Se valida **antes** de llamar a Meta, con el reloj del proveedor (el reloj controlable de BASE-17 en el simulador). Si aun así Meta responde `131047` (mensaje fuera de ventana), se informa como `META_131047` no reintentable.
- Es distinta del **límite de contactos nuevos en 24 h** de la cola de HU1 (`WHATSAPP_LIMITE_CONTACTOS_24H`): aquel limita a cuántas personas se puede iniciar contacto; esta decide si se puede escribir libremente a una persona concreta.
- Resultado: el simulador devuelve `ENVIADO`; Cloud API devuelve `PENDIENTE` y el webhook confirma el avance.

| Código nuevo | Reintentable | Significado |
|---|---|---|
| `VENTANA_CERRADA` | No | El aspirante no ha escrito, o su último mensaje tiene 24 h o más. |

### 2.2 Estados de entrega por webhook (EQ-132 · HU4-6)

`extraerEstadosEntrega(payload)` (`src/modulos/whatsapp/estados-entrega.js`) traduce los `statuses[]` de Meta: `sent`→`ENVIADO`, `delivered`→`ENTREGADO`, `read`→`LEIDO`, `failed`→`FALLIDO` (con el motivo del primer error de Meta, nunca vacío). Cualquier otro status (p. ej. `deleted`) se ignora. `crearPayloadEstadoMeta(...)` genera esa misma forma para pruebas y para el simulador de WhatsApp.

`ProcesarEstadosEntregaCasoUso` (módulo Mensajería) consume `whatsapp.webhook.recibido` y:

- El estado **solo avanza** (`PENDIENTE → ENVIADO → ENTREGADO → LEIDO`; se permiten saltos; `FALLIDO` es definitivo). Repeticiones o estados viejos no cambian nada ni republican el evento.
- Publica `mensajeria.estado_entrega_actualizado` (ver catálogo de eventos) con `conversacionId`, `aspiranteId`, `colaboradorId`, `mensajeId`, `whatsappMessageId`, `estadoAnterior`, `estadoNuevo`, `motivoFalla`, `fecha` y `cajaDesbloqueada` (EQ-134: `true` solo en el cambio que confirma la primera respuesta de la IA).
- No modifica la última actividad de la conversación ni `noLeidos`.
- Si el estado llega **antes** de que se guarde el mensaje (o es de un mensaje del lote de HU1, que vive en Monitoreo), queda pendiente (máx. 500) y se aplica con `aplicarPendientes(whatsappMessageId)`, que HU4-9 debe llamar justo después de guardar un saliente.
- Mantiene al día `proveedor.registrarEstadoEntrega(...)` (Cloud API) para que `obtenerEstadoEntrega` refleje el webhook.

### 2.3 Caja de texto del colaborador (EQ-134 · HU4-8)

El webhook de estado (2.2) es lo que desbloquea la caja: un HTTP 200 de Meta deja el mensaje `PENDIENTE` y no basta. La regla vive en `src/modulos/mensajeria/dominio/regla-caja.js` (funciones puras `evaluarCaja`, `evaluarPrimeraRespuesta`, `controladorActual`) y se consulta en `GET /api/v1/chat/conversaciones/:id/caja`. EQ-135 debe llamar a `evaluarCaja` antes de enviar el texto del asesor: el frontend nunca decide.

### 2.4 Solicitud de contacto humano (EQ-136 · HU4-10)

`detectarSolicitudHumana(texto)` (`src/modulos/mensajeria/dominio/detector-solicitud-humana.js`) devuelve `SOLICITUD`, `AMBIGUA` o `NINGUNA` según EQ-127 §4.8:

- **Lista blanca de nueve expresiones completas** (`EXPRESIONES_APROBADAS`). Un sinónimo nuevo no se reconoce solo: hay que aprobarlo y agregarlo a esa lista.
- Se normaliza (mayúsculas, acentos, signos, espacios) y la expresión puede ir dentro de un mensaje más largo. El mensaje original se guarda intacto.
- **Negación:** «no», «ya no», «nunca», «tampoco» o «sin» justo antes de la expresión la anulan («No necesito hablar con un asesor» no es solicitud); la expresión 7 («No quiero hablar con el asistente automático») sí lo es.
- **Ambigua:** un término humano (persona, asesor, colaborador, humano, alguien) con un verbo de contacto que no sea expresión aprobada («¿El asesor está disponible?»). No cambia el estado: se publica `mensajeria.solicitud_humana_ambigua` para que el bot pida confirmación.
- Solo se analizan los primeros 2000 caracteres y solo mensajes de texto del aspirante.

`RegistrarSolicitudHumanaCasoUso` reacciona a `mensajeria.respuesta_recibida` (EQ-131). Con una solicitud desde `ACTIVA`: pasa a `PENDIENTE_ASESOR`, guarda **una** `SolicitudHumana` (su `id` es el `cicloId`) y publica `mensajeria.solicitud_humana_registrada` para HU5. Repetirla mientras está pendiente o con un colaborador atendiendo no duplica nada; tras «Devolver a la IA» una solicitud nueva abre un ciclo nuevo. No envía texto al aspirante (confirmación y FAQ son del bot, EQ-137; la hora de apertura, EQ-138).

## 3. Uso desde desarrollo o pruebas

```js
import { crearProveedorWhatsAppSimulado } from './src/modulos/whatsapp/index.js';

const whatsapp = crearProveedorWhatsAppSimulado();
const envio = await whatsapp.enviarPlantilla({
  telefono: '+12025550123', // número ficticio de prueba
  plantilla: 'reactivacion_prueba',
  idioma: 'es_MX',
  parametros: ['Aspirante QA', 'Carrera QA'],
});
whatsapp.simularEstadoEntrega(envio.whatsappMessageId, 'ENTREGADO');
console.log(await whatsapp.obtenerEstadoEntrega(envio.whatsappMessageId));
```

Controles exclusivos de prueba: `simularEstadoEntrega(id, estado, motivo)`, `simularIndisponibilidad(boolean)`, `simularRechazoSiguiente()`, `reiniciar()`. Se puede inyectar `reloj` y `generarId` para resultados deterministas. Los estados se pierden al reiniciar el proceso; no es almacenamiento de producción. No se guardan teléfonos ni parámetros en el almacén simulado.

## 3.1 Adaptador real de Cloud API (EQ-85)

`crearProveedorWhatsAppCloudApi({ token, phoneNumberId, urlBase })` implementa el mismo puerto con `POST {urlBase}/{phone-number-id}/messages`.

- **Cuándo se usa:** el servidor lo usa en lugar del simulador cuando `WHATSAPP_MOCK_ENABLED=false` y existen `WHATSAPP_ACCESS_TOKEN` y `WHATSAPP_PHONE_NUMBER_ID` (`leerConfiguracionCloudApi`).
- **`enviarPlantilla`:** manda la plantilla con `parametros` como variables de texto del cuerpo, y devuelve el `wamid` de Meta con estado `PENDIENTE`. Un 200 solo significa «aceptado».
- **Errores:** se clasifican por el código de Meta en `reintentable: true` (ritmo, servicio no disponible, 5xx, sin red, sin respuesta) o `false` (token, parámetros, plantilla, número sin WhatsApp, políticas). El código queda como `META_<código>`.
- **`obtenerEstadoEntrega`:** devuelve el último estado conocido; el webhook de EQ-115 lo actualizará.

Ver `docs/decisiones/HU1-envio-whatsapp.md`.

## 4. Verificación

```sh
node --test test/eq114-whatsapp.test.js
npm test
npm run lint
```

La prueba de EQ-114 no requiere Docker, Internet, token de Meta ni un teléfono real. No valida la cuenta Cloud API ni el webhook de EQ-115.
