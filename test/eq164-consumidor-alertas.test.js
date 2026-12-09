/**
 * HU5-4 (EQ-164) · Consumidor de eventos de HU 4 que crea y atiende alertas sin duplicar.
 * Reglas: docs/EQ-161_HU5-1_definicion_funcional.md (§3, §6, §10) y docs/eventos/catalogo-eventos-bus.md.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  crearConsumidorEventosHU4, RepositorioAlertasMemoria, TIPO_CONTINGENCIA_BOT, TIPO_CONVERSACION_TOMADA,
  TIPO_ESTADO_ENTREGA, TIPO_SOLICITUD_HUMANA, TIPOS_CONSUMIDOS,
} from "../src/modulos/alertas/index.js";
import { crearBusEnMemoria } from "../src/compartido/eventos/bus-en-memoria.js";
import { crearModuloMonitoreo } from "../src/modulos/monitoreo/index.js";
import { crearModuloMensajeria } from "../src/modulos/mensajeria/index.js";
import { crearServidor } from "../src/servidor.js";
import { nuevaAlerta } from "./helpers/contrato-repositorio-alertas.js";

const AHORA = new Date("2026-12-09T18:00:00.000Z");
const reloj = () => new Date(AHORA);

const solicitud = (cambios = {}) => ({
  eventId: `solicitud_humana:${cambios.cicloId ?? "ciclo-1"}`, tipo: TIPO_SOLICITUD_HUMANA, version: 1, publicadoEn: AHORA.toISOString(),
  datos: {
    conversacionId: "conv-1", aspiranteId: "asp-1", colaboradorId: "colab-001", cicloId: "ciclo-1", mensajeId: "msg-1",
    expresion: "Quiero hablar con una persona", origen: "EXPRESION", ocurrioEn: "2026-12-09T17:59:00.000Z", registradaEn: AHORA.toISOString(),
    ...cambios,
  },
});
const contingencia = (cambios = {}) => ({
  eventId: `contingencia:${cambios.mensajeId ?? "msg-1"}`, tipo: TIPO_CONTINGENCIA_BOT, version: 1, publicadoEn: AHORA.toISOString(),
  datos: { conversacionId: "conv-1", aspiranteId: "asp-1", colaboradorId: "colab-001", mensajeId: "msg-1", ocurrioEn: "2026-12-09T17:59:00.000Z", puntuacion: 0.31, texto: "¿Cuándo es el examen de admisión?", ...cambios },
});
const entrega = (cambios = {}) => ({
  eventId: "wamid.r:ENVIADO", tipo: TIPO_ESTADO_ENTREGA, version: 1, publicadoEn: AHORA.toISOString(),
  datos: { conversacionId: "conv-1", aspiranteId: "asp-1", colaboradorId: "colab-001", mensajeId: "resp-1", estadoAnterior: "PENDIENTE", estadoNuevo: "ENVIADO", fecha: AHORA.toISOString(), ...cambios },
});

/** Destino como el del servidor: alias de cartera → ID institucional; campus del aspirante. */
const resolverDestino = async (aspiranteId, alias) => (
  aspiranteId === "asp-sin" ? { colaboradorId: null, campus: "Campus Guaymas" }
    : aspiranteId === "asp-desconocido" ? null
      : { colaboradorId: alias === "colab-001" ? "00000252115" : alias, campus: "Campus Obregón Náinari" });

function armar({ mensajes = {} } = {}) {
  const repositorio = new RepositorioAlertasMemoria();
  let n = 0;
  const errores = [];
  const consumidor = crearConsumidorEventosHU4({
    repositorio, reloj, resolverDestino, generarId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
    obtenerMensaje: async (_c, id) => mensajes[id] ?? null, registrarError: (m) => errores.push(m),
  });
  return { repositorio, consumidor, errores };
}

// ---------------------------------------------------------------------------
// Crear alertas
// ---------------------------------------------------------------------------
test("[EQ-164] Solicitud humana → alerta al colaborador vigente (ID institucional), con origen y ciclo", async () => {
  const { repositorio, consumidor } = armar();
  const r = await consumidor.procesar(TIPO_SOLICITUD_HUMANA, solicitud());
  assert.equal(r.resultado, "CREADA");
  const alerta = await repositorio.obtener(r.alertaId);
  assert.deepEqual(
    [alerta.motivo, alerta.prioridad, alerta.colaboradorId, alerta.campus, alerta.cicloId, alerta.mensajeId, alerta.eventoOrigenId],
    ["SOLICITUD_HUMANA", 1, "00000252115", "Campus Obregón Náinari", "ciclo-1", "msg-1", "solicitud_humana:ciclo-1"]);
  assert.deepEqual([alerta.ocurrioEn, alerta.creadaEn], ["2026-12-09T17:59:00.000Z", AHORA.toISOString()], "origen y registro por separado");
  assert.deepEqual(alerta.detalle, { expresion: "Quiero hablar con una persona", origen: "EXPRESION" });
});

test("[EQ-164] Sin duplicar: reentrega del evento, mismo ciclo y mismo mensaje con contingencia", async () => {
  const { repositorio, consumidor } = armar();
  const primera = await consumidor.procesar(TIPO_SOLICITUD_HUMANA, solicitud());
  assert.equal((await consumidor.procesar(TIPO_SOLICITUD_HUMANA, solicitud())).resultado, "DUPLICADA", "reentrega del bus");
  const combinada = await consumidor.procesar(TIPO_CONTINGENCIA_BOT, contingencia());
  assert.deepEqual([combinada.resultado, combinada.alertaId], ["COMBINADA", primera.alertaId], "mismo mensaje: una sola alerta");
  const alerta = await repositorio.obtener(primera.alertaId);
  assert.deepEqual([alerta.motivo, alerta.motivosComplementarios], ["SOLICITUD_HUMANA", ["CONTINGENCIA_BOT"]]);
  assert.equal((await consumidor.procesar(TIPO_CONTINGENCIA_BOT, contingencia())).resultado, "DUPLICADA");

  assert.equal((await consumidor.procesar(TIPO_CONTINGENCIA_BOT, contingencia({ mensajeId: "msg-2" }))).resultado, "CREADA", "otro mensaje sin respuesta");
  assert.equal((await consumidor.procesar(TIPO_SOLICITUD_HUMANA, solicitud({ cicloId: "ciclo-2", mensajeId: "msg-3" }))).resultado, "CREADA", "ciclo nuevo");
  assert.equal(await repositorio.contarPendientes({ colaboradorId: "00000252115" }), 3);
});

test("[EQ-164] Contingencia: guarda la puntuación y la pregunta (recortada) como contexto", async () => {
  const { repositorio, consumidor } = armar();
  const r = await consumidor.procesar(TIPO_CONTINGENCIA_BOT, contingencia({ texto: "x".repeat(900) }));
  const alerta = await repositorio.obtener(r.alertaId);
  assert.deepEqual([alerta.motivo, alerta.prioridad, alerta.detalle.puntuacion, alerta.detalle.pregunta.length], ["CONTINGENCIA_BOT", 2, 0.31, 500]);
});

test("[EQ-164] Sin colaborador va a la bandeja del campus; sin destino o con datos incompletos se omite sin romper", async () => {
  const { repositorio, consumidor } = armar();
  const sinColaborador = await consumidor.procesar(TIPO_SOLICITUD_HUMANA, solicitud({ aspiranteId: "asp-sin", colaboradorId: null }));
  assert.equal(sinColaborador.resultado, "CREADA");
  assert.deepEqual((await repositorio.listarPendientes({ colaboradorId: null, campus: "Campus Guaymas" })).total, 1);

  for (const malo of [
    solicitud({ aspiranteId: "asp-desconocido", cicloId: "c-x", mensajeId: "m-x" }),
    solicitud({ cicloId: undefined, mensajeId: "m-y" }),
    solicitud({ mensajeId: undefined }),
    { eventId: "vacio" },
    null,
  ]) {
    assert.equal((await consumidor.procesar(TIPO_SOLICITUD_HUMANA, malo)).resultado, "OMITIDO", JSON.stringify(malo?.datos ?? malo));
  }
  const futuro = await consumidor.procesar(TIPO_SOLICITUD_HUMANA, solicitud({ cicloId: "c-f", mensajeId: "m-f", ocurrioEn: "2026-12-10T00:00:00Z" }));
  assert.equal((await repositorio.obtener(futuro.alertaId)).ocurrioEn, AHORA.toISOString(), "un reloj desfasado no pierde la alerta");
});

// ---------------------------------------------------------------------------
// Atender alertas
// ---------------------------------------------------------------------------
test("[EQ-164] Tomar la conversación atiende la solicitud humana de esa conversación, no las demás", async () => {
  const { repositorio, consumidor } = armar();
  const humana = await consumidor.procesar(TIPO_SOLICITUD_HUMANA, solicitud());
  const otraConversacion = await consumidor.procesar(TIPO_SOLICITUD_HUMANA, solicitud({ conversacionId: "conv-9", cicloId: "c-9", mensajeId: "m-9" }));
  const cont = await consumidor.procesar(TIPO_CONTINGENCIA_BOT, contingencia({ mensajeId: "msg-2" }));

  const r = await consumidor.procesar(TIPO_CONVERSACION_TOMADA, {
    eventId: "conv-1:tomada:i1", datos: { conversacionId: "conv-1", aspiranteId: "asp-1", colaboradorId: "colab-001", actorId: "00000252115", estadoNuevo: "EN_ATENCION_HUMANA", origen: "BOTON" },
  });
  assert.deepEqual(r, { resultado: "ATENDIDAS", atendidas: [humana.alertaId] });
  const atendida = await repositorio.obtener(humana.alertaId);
  assert.deepEqual([atendida.estado, atendida.accionAtencion, atendida.atendidaPor], ["ATENDIDA", "TOMAR_CONVERSACION", "00000252115"]);
  assert.equal((await repositorio.obtener(otraConversacion.alertaId)).estado, "PENDIENTE");
  assert.equal((await repositorio.obtener(cont.alertaId)).estado, "PENDIENTE", "abrir o tomar no atiende una contingencia");
});

test("[EQ-164] La primera respuesta del colaborador confirmada como ENVIADO atiende contingencia e inactividad", async () => {
  const mensajes = {
    "resp-1": { id: "resp-1", remitenteTipo: "COLABORADOR", remitenteId: "00000252115", fechaEnvio: "2026-12-09T17:59:30.000Z" },
    "resp-vieja": { id: "resp-vieja", remitenteTipo: "COLABORADOR", remitenteId: "00000252115", fechaEnvio: "2026-12-01T00:00:00.000Z" },
    "bot-1": { id: "bot-1", remitenteTipo: "BOT_IA", fechaEnvio: "2026-12-09T17:59:30.000Z" },
  };
  const { repositorio, consumidor } = armar({ mensajes });
  const humana = await consumidor.procesar(TIPO_SOLICITUD_HUMANA, solicitud({ mensajeId: "msg-9", cicloId: "c-9" }));
  const cont = await consumidor.procesar(TIPO_CONTINGENCIA_BOT, contingencia());
  const inactividad = nuevaAlerta({ motivo: "INACTIVIDAD", aspiranteId: "asp-1", ultimoMensajeEntranteId: "msg-0", ocurrioEn: "2026-12-08T00:00:00Z", creadaEn: "2026-12-08T00:00:00Z" });
  await repositorio.registrar(inactividad);

  for (const [descripcion, evento] of [
    ["envío fallido", entrega({ estadoNuevo: "FALLIDO" })],
    ["mensaje del bot", entrega({ mensajeId: "bot-1" })],
    ["mensaje desconocido", entrega({ mensajeId: "no-existe" })],
    ["respuesta anterior a la contingencia", entrega({ mensajeId: "resp-vieja" })],
    ["ENTREGADO después de ENVIADO", entrega({ estadoAnterior: "ENVIADO", estadoNuevo: "ENTREGADO" })],
  ]) {
    const r = await consumidor.procesar(TIPO_ESTADO_ENTREGA, evento);
    assert.ok(["OMITIDO", "SIN_CAMBIOS"].includes(r.resultado), descripcion);
  }
  assert.equal((await repositorio.obtener(cont.alertaId)).estado, "PENDIENTE");

  const r = await consumidor.procesar(TIPO_ESTADO_ENTREGA, entrega());
  assert.deepEqual(new Set(r.atendidas), new Set([cont.alertaId, inactividad.id]));
  assert.deepEqual([(await repositorio.obtener(cont.alertaId)).accionAtencion, (await repositorio.obtener(cont.alertaId)).atendidaPor], ["RESPUESTA_ENVIADA", "00000252115"]);
  assert.equal((await repositorio.obtener(humana.alertaId)).estado, "PENDIENTE", "la solicitud humana se atiende al tomar, no al responder");
});

test("[EQ-164] Un fallo del almacenamiento no tira el bus y se reporta", async () => {
  const { repositorio, consumidor, errores } = armar();
  repositorio.registrar = async () => { throw new Error("base de datos caída"); };
  const r = await consumidor.manejadorPara(TIPO_SOLICITUD_HUMANA)(solicitud());
  assert.deepEqual(r.resultado, "ERROR");
  assert.match(errores[0], /mensajeria\.solicitud_humana_registrada .*base de datos caída/);
  assert.deepEqual(TIPOS_CONSUMIDOS, [TIPO_SOLICITUD_HUMANA, TIPO_CONTINGENCIA_BOT, TIPO_CONVERSACION_TOMADA, TIPO_ESTADO_ENTREGA]);
  assert.equal((await consumidor.procesar("otro.evento", {})).resultado, "OMITIDO");
});

// ---------------------------------------------------------------------------
// De punta a punta: WhatsApp → HU 4 → alerta en la API → tomar
// ---------------------------------------------------------------------------
test("[EQ-164] De punta a punta: el aspirante pide una persona por WhatsApp, Sebastián ve la alerta y al tomar la conversación queda atendida", async () => {
  const bus = crearBusEnMemoria();
  const moduloMonitoreo = crearModuloMonitoreo();
  const moduloMensajeria = crearModuloMensajeria({ repositorioMonitoreo: moduloMonitoreo.repositorio, bus, reloj });
  const servidor = crearServidor({ bus, moduloMonitoreo, moduloMensajeria, reloj: () => AHORA.getTime(), duracionSesionMs: 86_400_000 });
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  try {
    const cookie = (await fetch(`${base}/api/v1/auth/login`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identificador: "00000252115", password: "Password123!" }),
    })).headers.get("set-cookie").split(";")[0];
    const carlos = await moduloMonitoreo.repositorio.obtenerAspirantePorId("asp-001");

    await bus.publicar("whatsapp.webhook.recibido", {
      eventId: "w-1", tipo: "whatsapp.webhook.recibido", version: 1, publicadoEn: AHORA.toISOString(),
      datos: { entry: [{ changes: [{ value: { messages: [{ from: carlos.telefono.replace("+", ""), id: "wamid.e2e1", timestamp: String(Math.floor(AHORA.getTime() / 1000) - 60), type: "text", text: { body: "Quiero hablar con una persona" } }] } }] }] },
    });

    const lista = await (await fetch(`${base}/api/v1/alertas`, { headers: { Cookie: cookie } })).json();
    assert.equal(lista.total, 1);
    assert.deepEqual([lista.alertas[0].motivo, lista.alertas[0].aspirante.nombreCompleto], ["SOLICITUD_HUMANA", "Carlos Mendoza Armenta"]);
    const conversacionId = lista.alertas[0].conversacionId;
    // EQ-134: el colaborador entra cuando el bot ya respondió (su confirmación quedó ENVIADA).
    await moduloMensajeria.repositorio.agregarMensaje(conversacionId, {
      direccion: "SALIENTE", remitenteTipo: "BOT_IA", contenido: "Claro, ya avisé a tu asesor.", estadoEntrega: "ENVIADO",
      whatsappMessageId: "wamid.bot1", fechaEnvio: new Date(AHORA.getTime() - 30_000).toISOString(),
    });

    const tomar = await fetch(`${base}/api/v1/chat/conversaciones/${conversacionId}/tomar`, {
      method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: "{}",
    });
    assert.equal(tomar.status, 200, await tomar.clone().text());
    assert.deepEqual(await (await fetch(`${base}/api/v1/alertas/contador`, { headers: { Cookie: cookie } })).json(), { pendientes: 0 });
    const alerta = await servidor.alertas.repositorio.obtener(lista.alertas[0].id);
    assert.deepEqual([alerta.estado, alerta.accionAtencion, alerta.atendidaPor], ["ATENDIDA", "TOMAR_CONVERSACION", "00000252115"]);
  } finally {
    await new Promise((resolve) => servidor.close(resolve));
  }
});
