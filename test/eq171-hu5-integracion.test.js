/**
 * HU5-11 (EQ-171) · Pruebas unitarias y de integración de HU 5:
 * umbrales con reloj, deduplicación y aislamiento entre colaboradores.
 *
 * Usan el servidor completo con el reloj controlable (BASE-17), el bus en memoria, el webhook de
 * WhatsApp (EQ-115) y los módulos reales de Monitoreo, Mensajería y Alertas.
 * Criterios: docs/EQ-161_HU5-1_definicion_funcional.md §13 (CA-HU5-01…20).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { crearServidor } from "../src/servidor.js";
import { crearBusEnMemoria } from "../src/compartido/eventos/bus-en-memoria.js";
import { crearRelojControlable } from "../src/compartido/tiempo/reloj.js";
import { crearModuloMonitoreo } from "../src/modulos/monitoreo/index.js";
import { crearModuloMensajeria } from "../src/modulos/mensajeria/index.js";
import { crearReconciliacionCartera, RepositorioAlertasMemoria, TIPO_BAJA_CONFIRMADA } from "../src/modulos/alertas/index.js";
import { nuevaAlerta } from "./helpers/contrato-repositorio-alertas.js";

const T0 = Date.parse("2026-12-07T16:00:00.000Z"); // lunes 09:00 en Sonora
const MIN = 60_000;
const HORA = 60 * MIN;
const DIA = 24 * HORA;
const iso = (ms) => new Date(ms).toISOString();
const SEBASTIAN = { id: "00000252115", password: "Password123!" }; // cartera colab-001 (asp-001 Carlos, asp-007…)
const B = { id: "00000233231", password: "Password123!" };          // cartera de asp-004…

/** Servidor completo con reloj controlable; sin datos semilla de conversaciones. */
async function conSistema(fn, { avanza = false } = {}) {
  const reloj = crearRelojControlable({ inicio: iso(T0), avanza });
  const bus = crearBusEnMemoria();
  const moduloMonitoreo = crearModuloMonitoreo();
  const moduloMensajeria = crearModuloMensajeria({ repositorioMonitoreo: moduloMonitoreo.repositorio, bus, reloj: () => reloj.ahora() });
  moduloMensajeria.repositorio.mensajes.length = 0;
  moduloMensajeria.repositorio.conversaciones.clear();
  const servidor = crearServidor({
    bus, moduloMonitoreo, moduloMensajeria, relojControlable: reloj, duracionSesionMs: 30 * DIA, botActivo: false,
    programarTareas: true, tareaInactividad: { intervaloMs: 3_600_000, primeraEjecucionMs: 3_600_000 },
  });
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const sesiones = {};
  const sesion = async ({ id, password }) => (sesiones[id] ??= (await fetch(`${base}/api/v1/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identificador: id, password }),
  })).headers.get("set-cookie").split(";")[0]);
  const llamar = async (usuario, metodo, ruta, cuerpo) => {
    const r = await fetch(base + ruta, {
      method: metodo, headers: { Cookie: await sesion(usuario), "Content-Type": "application/json" }, body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    });
    return { status: r.status, json: await r.json() };
  };
  let n = 0;
  /** El aspirante escribe por WhatsApp (webhook de Meta). */
  const escribe = async (aspiranteId, texto, { wamid = `wamid.${++n}` } = {}) => {
    const a = await moduloMonitoreo.repositorio.obtenerAspirantePorId(aspiranteId);
    await bus.publicar("whatsapp.webhook.recibido", {
      eventId: `w-${wamid}`, tipo: "whatsapp.webhook.recibido", version: 1, publicadoEn: reloj.ahora().toISOString(),
      datos: { entry: [{ changes: [{ value: { messages: [{ from: a.telefono.replace("+", ""), id: wamid, timestamp: String(Math.floor(reloj.ahora().getTime() / 1000)), type: "text", text: { body: texto } }] } }] }] },
    });
  };
  const avanzar = (duracion) => llamar(SEBASTIAN, "POST", "/api/v1/reloj/avanzar", duracion);
  try {
    await fn({ servidor, bus, reloj, llamar, escribe, avanzar, monitoreo: moduloMonitoreo.repositorio, mensajeria: moduloMensajeria, repositorio: servidor.alertas.repositorio });
  } finally {
    await new Promise((resolve) => servidor.close(resolve));
  }
}

// ===========================================================================
// 1. Umbrales con reloj
// ===========================================================================
test("[EQ-171] Reloj: el tiempo relativo de la alerta avanza con el reloj del servidor y sola no se cierra antes del umbral (CA-HU5-10)", async () => {
  await conSistema(async ({ llamar, escribe, avanzar }) => {
    await escribe("asp-001", "Quiero hablar con una persona");
    const textos = [];
    for (const paso of [null, { minutos: 59 }, { minutos: 1 }, { horas: 23 }, { dias: 5, horas: 23 }]) {
      if (paso) await avanzar(paso);
      const { json } = await llamar(SEBASTIAN, "GET", "/api/v1/alertas");
      assert.equal(json.total, 1, "sigue pendiente");
      textos.push(json.alertas[0].tiempoTranscurrido.texto);
    }
    assert.deepEqual(textos, ["Hace un momento", "Hace 59 minutos", "Hace 1 hora", "Hace 1 día", "Hace 6 días"]);
  });
});

test("[EQ-171] Reloj: 168 h exactas desde el último entrante; los salientes de HU 1, bot o colaborador no reinician (CA-HU5-06/07)", async () => {
  await conSistema(async ({ llamar, escribe, avanzar, mensajeria }) => {
    await escribe("asp-001", "¿Qué documentos necesito?");
    const [conversacion] = [...mensajeria.repositorio.conversaciones.values()];
    for (const [remitenteTipo, dias] of [["SISTEMA", 2], ["BOT_IA", 4], ["COLABORADOR", 6]]) {
      await mensajeria.repositorio.agregarMensaje(conversacion.id, {
        direccion: "SALIENTE", remitenteTipo, contenido: "seguimiento", estadoEntrega: "ENTREGADO", fechaEnvio: iso(T0 + dias * DIA),
      });
    }
    await avanzar({ dias: 6, horas: 23, minutos: 59 });
    assert.equal((await llamar(SEBASTIAN, "GET", "/api/v1/alertas")).json.alertas.filter((a) => a.motivo === "INACTIVIDAD").length, 0, "167:59");
    await avanzar({ minutos: 1 });
    const inactividad = (await llamar(SEBASTIAN, "GET", "/api/v1/alertas")).json.alertas.filter((a) => a.motivo === "INACTIVIDAD");
    assert.equal(inactividad.length, 1, "168:00 aunque HU 1, el bot y el colaborador le escribieron");
    assert.equal(inactividad[0].ocurrioEn, iso(T0 + 7 * DIA));
  });
});

test("[EQ-171] Reloj: si la tarea corre tarde, el origen es el umbral y el panel cuenta desde el registro (CA-HU5-10)", async () => {
  await conSistema(async ({ servidor, reloj, escribe, llamar }) => {
    await escribe("asp-001", "Hola");
    reloj.fijar(iso(T0 + 10 * DIA), { avanza: false }); // se mueve sin avisar: la tarea no corre todavía
    assert.equal((await llamar(SEBASTIAN, "GET", "/api/v1/alertas/contador")).json.pendientes, 0);
    await servidor.alertas.inactividad.ejecutar();
    const [alerta] = (await llamar(SEBASTIAN, "GET", "/api/v1/alertas")).json.alertas.filter((a) => a.motivo === "INACTIVIDAD");
    assert.deepEqual([alerta.ocurrioEn, alerta.creadaEn, alerta.tiempoTranscurrido.texto], [iso(T0 + 7 * DIA), iso(T0 + 10 * DIA), "Hace un momento"]);
  });
});

test("[EQ-171] Reloj: volver a escribir abre un episodio nuevo solo después de otros 7 días (CA-HU5-08)", async () => {
  await conSistema(async ({ escribe, avanzar, llamar, repositorio }) => {
    await escribe("asp-001", "Hola");
    await avanzar({ dias: 7 });
    const primera = (await llamar(SEBASTIAN, "GET", "/api/v1/alertas")).json.alertas.find((a) => a.motivo === "INACTIVIDAD");
    await llamar(SEBASTIAN, "POST", `/api/v1/alertas/${primera.id}/descartar`, { confirmado: true });

    await escribe("asp-001", "Sigo interesado");
    await avanzar({ dias: 6 });
    assert.equal((await llamar(SEBASTIAN, "GET", "/api/v1/alertas/contador")).json.pendientes, 0);
    await avanzar({ dias: 1 });
    const segunda = (await llamar(SEBASTIAN, "GET", "/api/v1/alertas")).json.alertas.find((a) => a.motivo === "INACTIVIDAD");
    assert.ok(segunda && segunda.id !== primera.id, "otro episodio, otra alerta");
    assert.equal((await repositorio.obtener(primera.id)).estado, "DESCARTADA", "la anterior sigue descartada");
  });
});

// ===========================================================================
// 2. Deduplicación
// ===========================================================================
test("[EQ-171] Deduplicación: Meta reentrega el mismo mensaje y el bus lo entrega varias veces a la vez (CA-HU5-02/20)", async () => {
  await conSistema(async ({ escribe, llamar, repositorio }) => {
    await Promise.all(Array.from({ length: 5 }, () => escribe("asp-001", "Quiero hablar con una persona", { wamid: "wamid.mismo" })));
    await escribe("asp-001", "Quiero hablar con una persona", { wamid: "wamid.mismo" });
    assert.equal((await llamar(SEBASTIAN, "GET", "/api/v1/alertas/contador")).json.pendientes, 1);
    await escribe("asp-001", "¿Me pueden llamar? quiero hablar con un asesor");
    assert.equal(await repositorio.contarPendientes({ colaboradorId: SEBASTIAN.id }), 1, "mismo ciclo abierto: no se duplica");
  });
});

test("[EQ-171] Deduplicación: contingencia y solicitud del mismo mensaje en cualquier orden dan una sola alerta (CA-HU5-05)", async () => {
  await conSistema(async ({ bus, llamar, mensajeria }) => {
    const conv = await mensajeria.repositorio.crearConversacion({ aspiranteId: "asp-001", colaboradorId: "colab-001" });
    const datos = { conversacionId: conv.id, aspiranteId: "asp-001", colaboradorId: "colab-001", mensajeId: "msg-x", ocurrioEn: iso(T0) };
    await bus.publicar("mensajeria.contingencia_bot_registrada", { eventId: "c-1", datos });
    await bus.publicar("mensajeria.solicitud_humana_registrada", { eventId: "s-1", datos: { ...datos, cicloId: "ciclo-1", origen: "EXPRESION" } });
    await bus.publicar("mensajeria.contingencia_bot_registrada", { eventId: "c-1", datos });
    const { json } = await llamar(SEBASTIAN, "GET", "/api/v1/alertas");
    assert.equal(json.total, 1);
    assert.deepEqual([json.alertas[0].motivo, json.alertas[0].motivosComplementarios.map((m) => m.motivo)], ["SOLICITUD_HUMANA", ["CONTINGENCIA_BOT"]]);
  });
});

test("[EQ-171] Deduplicación: varias revisiones de inactividad al mismo tiempo y con el reloj moviéndose dan una alerta por episodio", async () => {
  await conSistema(async ({ servidor, escribe, avanzar, repositorio }) => {
    await escribe("asp-001", "Hola");
    await escribe("asp-007", "Buenas tardes");
    await Promise.all([avanzar({ dias: 8 }), servidor.alertas.inactividad.ejecutar(), servidor.alertas.inactividad.ejecutar()]);
    await Promise.all([servidor.alertas.inactividad.ejecutar(), avanzar({ horas: 1 }), servidor.alertas.inactividad.ejecutar()]);
    const { alertas } = await repositorio.listarPendientes({ colaboradorId: SEBASTIAN.id });
    assert.deepEqual(alertas.map((a) => a.aspiranteId).sort(), ["asp-001", "asp-007"]);
  });
});

// ===========================================================================
// 3. Aislamiento entre colaboradores
// ===========================================================================
test("[EQ-171] Aislamiento: cada alerta llega solo al responsable del aspirante; el otro no la ve ni la descarta (CA-HU5-19)", async () => {
  await conSistema(async ({ escribe, llamar }) => {
    await escribe("asp-001", "Quiero hablar con una persona"); // Sebastián
    await escribe("asp-004", "Quiero hablar con una persona"); // B
    const deS = (await llamar(SEBASTIAN, "GET", "/api/v1/alertas")).json;
    const deB = (await llamar(B, "GET", "/api/v1/alertas")).json;
    assert.deepEqual([deS.total, deS.alertas[0].aspirante.id, deB.total, deB.alertas[0].aspirante.id], [1, "asp-001", 1, "asp-004"]);

    const ajena = await llamar(SEBASTIAN, "POST", `/api/v1/alertas/${deB.alertas[0].id}/descartar`, { confirmado: true });
    assert.deepEqual([ajena.status, ajena.json.codigo], [404, "ALERTA_NO_ENCONTRADA"]);
    assert.equal((await llamar(B, "GET", "/api/v1/alertas/contador")).json.pendientes, 1);
  });
});

test("[EQ-171] Aislamiento: la bandeja sin asignar de un campus no aparece en la lista de ningún colaborador", async () => {
  await conSistema(async ({ repositorio, llamar }) => {
    await repositorio.registrar(nuevaAlerta({ colaboradorId: null, campus: "Campus Obregón Náinari", aspiranteId: "asp-006" }));
    for (const usuario of [SEBASTIAN, B]) assert.equal((await llamar(usuario, "GET", "/api/v1/alertas")).json.total, 0);
    assert.equal(await repositorio.contarPendientes({ colaboradorId: null, campus: "Campus Obregón Náinari" }), 1);
  });
});

test("[EQ-171] Transferencia manual (HU 6): la alerta pendiente pasa al nuevo responsable, la misma y sin duplicar (CA-HU5-18)", async () => {
  await conSistema(async ({ escribe, llamar, monitoreo, repositorio }) => {
    await escribe("asp-001", "Quiero hablar con una persona");
    const [original] = (await llamar(SEBASTIAN, "GET", "/api/v1/alertas")).json.alertas;
    const destino = (await monitoreo.obtenerAspirantePorId("asp-004")).colaboradorId; // alias de la cartera de B
    await monitoreo.transferirAspiranteManual({ aspiranteId: "asp-001", colaboradorDestino: destino });

    assert.equal((await llamar(SEBASTIAN, "GET", "/api/v1/alertas")).json.total, 0, "Sebastián deja de verla en cuanto consulta");
    const deB = (await llamar(B, "GET", "/api/v1/alertas")).json;
    assert.deepEqual([deB.total, deB.alertas[0].id], [1, original.id], "B la recibe: el mismo registro");
    const historial = await repositorio.historial(original.id);
    assert.deepEqual(historial.at(-1), {
      accion: "TRANSFERIDA", en: iso(T0), colaboradorAnterior: SEBASTIAN.id, colaboradorNuevo: B.id, operacionId: null,
    });
    await escribe("asp-001", "¿Sigue alguien ahí? quiero hablar con un asesor");
    assert.equal((await llamar(B, "GET", "/api/v1/alertas/contador")).json.pendientes, 1, "sin duplicados después de transferir");
  });
});

test("[EQ-171] Baja del colaborador (HU 6): al confirmarse, todas sus pendientes pasan a los receptores (CA-HU5-18)", async () => {
  const repositorio = new RepositorioAlertasMemoria();
  const cartera = new Map([["asp-1", "00000252115"], ["asp-2", "00000252115"], ["asp-3", "00000233231"]]);
  const reconciliacion = crearReconciliacionCartera({
    repositorio, resolverDestino: async (id) => ({ colaboradorId: cartera.get(id) ?? null }), reloj: () => new Date(T0),
  });
  const a1 = nuevaAlerta({ aspiranteId: "asp-1" });
  const a2 = nuevaAlerta({ motivo: "INACTIVIDAD", aspiranteId: "asp-2", ultimoMensajeEntranteId: "m-2" });
  const a3 = nuevaAlerta({ aspiranteId: "asp-3", colaboradorId: "00000233231", conversacionId: "c-3", mensajeId: "m-3" });
  for (const a of [a1, a2, a3]) await repositorio.registrar(a);

  cartera.set("asp-1", "00000233231");
  cartera.set("asp-2", "00000247933");
  const r = await reconciliacion.alConfirmarseBaja({ eventId: "baja-1", tipo: TIPO_BAJA_CONFIRMADA });
  assert.deepEqual([r.revisadas, r.transferidas.map((t) => [t.alertaId, t.a])], [3, [[a1.id, "00000233231"], [a2.id, "00000247933"]]]);
  assert.equal(await repositorio.contarPendientes({ colaboradorId: "00000252115" }), 0);
  assert.equal((await repositorio.obtener(a1.id)).historial.at(-1).operacionId, "baja-1");
  assert.deepEqual((await reconciliacion.reconciliar()).transferidas, [], "otra vez: nada que mover");

  cartera.delete("asp-3");
  assert.deepEqual((await reconciliacion.reconciliar()).transferidas, [], "sin responsable vigente se queda donde está");
  assert.throws(() => crearReconciliacionCartera({ repositorio }), /resolverDestino/);
});

test("[EQ-171] La baja confirmada en el bus reconcilia en el servidor, y la tarea programada cubre la transferencia manual", async () => {
  await conSistema(async ({ servidor, bus, escribe, monitoreo, repositorio }) => {
    await escribe("asp-001", "Quiero hablar con una persona");
    await escribe("asp-007", "Quiero hablar con una persona");
    const destino = (await monitoreo.obtenerAspirantePorId("asp-004")).colaboradorId;

    await monitoreo.transferirAspiranteManual({ aspiranteId: "asp-001", colaboradorDestino: destino });
    await bus.publicar(TIPO_BAJA_CONFIRMADA, { eventId: "baja-x", tipo: TIPO_BAJA_CONFIRMADA, datos: {} });
    assert.equal(await repositorio.contarPendientes({ colaboradorId: B.id }), 1, "por el evento de baja");

    await monitoreo.transferirAspiranteManual({ aspiranteId: "asp-007", colaboradorDestino: destino });
    await servidor.alertas.reconciliacion.reconciliar();
    assert.equal(await repositorio.contarPendientes({ colaboradorId: B.id }), 2, "por la revisión periódica");
    assert.equal(await repositorio.contarPendientes({ colaboradorId: SEBASTIAN.id }), 0);
  });
});
