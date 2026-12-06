import { test } from "node:test";
import assert from "node:assert/strict";
import { RepositorioMensajeriaMemoria, ProcesarWebhookEntranteCasoUso, EVENTO_RESPUESTA_RECIBIDA } from "../src/modulos/mensajeria/index.js";
import { crearBusEnMemoria } from "../src/compartido/eventos/bus-en-memoria.js";
import { RepositorioMonitoreoMemoria } from "../src/modulos/monitoreo/infraestructura/repositorio-monitoreo-memoria.js";

test("[EQ-131] RepositorioMonitoreoMemoria.buscarPorTelefono compara solo dígitos y tolera el código de país", async () => {
  const r = new RepositorioMonitoreoMemoria({
    aspirantes: [{ id: "asp-5", telefono: "+52 644 123 4567", colaboradorId: "colab-1" }],
    estados: [{ aspiranteId: "asp-5", estado: "RECIBIDA", fechaActualizacion: "2026-01-01T00:00:00Z" }],
    actividades: [],
  });
  assert.equal((await r.buscarPorTelefono("526441234567")).id, "asp-5"); // formato de WhatsApp, sin + ni espacios
  assert.equal((await r.buscarPorTelefono("6441234567")).id, "asp-5");   // sin código de país, por los últimos 10 dígitos
  assert.equal(await r.buscarPorTelefono("529999999999"), null);
  assert.equal(await r.buscarPorTelefono(""), null);
});

function repositorioMonitoreoFalso(aspirantes) {
  return {
    async buscarPorTelefono(telefono) {
      const digitos = String(telefono).replace(/\D/g, "");
      return aspirantes.find((a) => a.telefono.replace(/\D/g, "").endsWith(digitos.slice(-10))) || null;
    },
  };
}

function payloadTexto({ from, id, body, timestamp = "1732450000" }) {
  return { entry: [{ changes: [{ value: { messages: [{ from, id, timestamp, type: "text", text: { body } }] } }] }] };
}

function armar(aspirantes = [{ id: "asp-1", telefono: "+526441234567", colaboradorId: "colab-1" }]) {
  const mensajeria = new RepositorioMensajeriaMemoria({ reloj: () => new Date("2026-11-24T12:00:00Z") });
  const bus = crearBusEnMemoria();
  const caso = new ProcesarWebhookEntranteCasoUso({
    repositorioMensajeria: mensajeria, repositorioMonitoreo: repositorioMonitoreoFalso(aspirantes), bus,
    reloj: () => new Date("2026-11-24T12:00:00Z"),
  });
  return { mensajeria, bus, caso };
}

test("asocia por teléfono, crea la conversación y guarda el mensaje entrante", async () => {
  const { mensajeria, caso } = armar();
  const r = await caso.procesarPayload(payloadTexto({ from: "526441234567", id: "wamid.1", body: "Hola, tengo una duda" }));
  assert.deepEqual(r, { procesados: 1, ignorados: 0 });

  const conversacion = await mensajeria.obtenerConversacionAbierta("asp-1");
  assert.ok(conversacion);
  assert.equal(conversacion.colaboradorId, "colab-1");
  const mensajes = await mensajeria.listarMensajes(conversacion.id);
  assert.equal(mensajes.length, 1);
  assert.equal(mensajes[0].contenido, "Hola, tengo una duda");
  assert.equal(mensajes[0].direccion, "ENTRANTE");
  assert.equal(mensajes[0].remitenteTipo, "ASPIRANTE");
  assert.equal(mensajes[0].whatsappMessageId, "wamid.1");
});

test("reutiliza la conversación abierta si ya existe, en vez de crear otra", async () => {
  const { mensajeria, caso } = armar();
  await caso.procesarPayload(payloadTexto({ from: "526441234567", id: "wamid.1", body: "primero" }));
  await caso.procesarPayload(payloadTexto({ from: "526441234567", id: "wamid.2", body: "segundo" }));

  assert.equal(mensajeria.conversaciones.size, 1);
  const conversacion = await mensajeria.obtenerConversacionAbierta("asp-1");
  assert.equal((await mensajeria.listarMensajes(conversacion.id)).length, 2);
});

test("el mismo whatsappMessageId dos veces no duplica el mensaje (idempotencia del webhook)", async () => {
  const { mensajeria, caso } = armar();
  const payload = payloadTexto({ from: "526441234567", id: "wamid.repetido", body: "hola" });
  await caso.procesarPayload(payload);
  await caso.procesarPayload(payload); // reentrega de Meta

  const conversacion = await mensajeria.obtenerConversacionAbierta("asp-1");
  assert.equal((await mensajeria.listarMensajes(conversacion.id)).length, 1);
});

test("teléfono sin aspirante conocido: se ignora (no crea conversación) y se registra", async () => {
  const { mensajeria, caso } = armar();
  const r = await caso.procesarPayload(payloadTexto({ from: "529999999999", id: "wamid.x", body: "hola" }));
  assert.deepEqual(r, { procesados: 0, ignorados: 1 });
  assert.equal(mensajeria.conversaciones.size, 0);
  assert.equal(caso.mensajesSinAspirante.length, 1);
  assert.equal(caso.mensajesSinAspirante[0].telefono, "529999999999");
});

test("un mensaje que no es de texto no se descarta silenciosamente: se guarda con una nota del tipo", async () => {
  const { mensajeria, caso } = armar();
  await caso.procesarPayload({ entry: [{ changes: [{ value: { messages: [{ from: "526441234567", id: "wamid.img", timestamp: "1732450000", type: "image" }] } }] }] });
  const conversacion = await mensajeria.obtenerConversacionAbierta("asp-1");
  const [mensaje] = await mensajeria.listarMensajes(conversacion.id);
  assert.match(mensaje.contenido, /tipo image/);
});

test("ignora las entradas de 'statuses' (son de EQ-132) sin fallar", async () => {
  const { caso } = armar();
  const r = await caso.procesarPayload({ entry: [{ changes: [{ value: { statuses: [{ id: "wamid.1", status: "delivered" }] } }] }] });
  assert.deepEqual(r, { procesados: 0, ignorados: 0 });
});

test("publica mensajeria.respuesta_recibida con la conversación y el wamid correctos", async () => {
  const { bus, caso } = armar();
  const recibidos = [];
  bus.suscribir(EVENTO_RESPUESTA_RECIBIDA, (e) => recibidos.push(e));
  await caso.procesarPayload(payloadTexto({ from: "526441234567", id: "wamid.evento", body: "hola" }));
  assert.equal(recibidos.length, 1);
  assert.equal(recibidos[0].whatsappMessageId, "wamid.evento");
  assert.equal(recibidos[0].aspiranteId, "asp-1");
});

test("suscribir() conecta este caso de uso al evento crudo de EQ-115 (whatsapp.webhook.recibido)", async () => {
  const { mensajeria, bus, caso } = armar();
  caso.suscribir(bus);
  await bus.publicar("whatsapp.webhook.recibido", { datos: payloadTexto({ from: "526441234567", id: "wamid.bus", body: "por el bus" }) });
  await new Promise((r) => setTimeout(r, 0)); // deja correr el manejador async del bus
  const conversacion = await mensajeria.obtenerConversacionAbierta("asp-1");
  assert.equal((await mensajeria.listarMensajes(conversacion.id))[0].contenido, "por el bus");
});
