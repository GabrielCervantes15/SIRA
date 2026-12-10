/**
 * HU5-9 (EQ-169) · Frontend del panel de alertas.
 * La lógica de pantalla se prueba sin navegador (frontend/js/alertas-logica.js); la integración,
 * por HTTP contra el servidor con las alertas de demostración.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  idsNuevos, INTERVALO_SONDEO_MS, TEXTO_SIN_ALERTAS, textoAlerta, textoContador, textoMasPendientes, tiempoRelativo,
} from "../frontend/js/alertas-logica.js";
import { tiempoTranscurrido, demoAlertasActiva, RepositorioAlertasMemoria, sembrarAlertasDemo } from "../src/modulos/alertas/index.js";
import { api } from "../frontend/js/api.js";
import { crearServidor } from "../src/servidor.js";

const AHORA = Date.parse("2026-12-09T20:00:00.000Z");

test("[EQ-169] Contador del encabezado", () => {
  assert.equal(textoContador(4), "4 pendientes");
  assert.equal(textoContador(1), "1 pendiente");
  for (const vacio of [0, undefined, -1, 2.5]) assert.equal(textoContador(vacio), "Sin pendientes");
  assert.equal(TEXTO_SIN_ALERTAS, "No tienes alertas pendientes.");
});

test("[EQ-169] Texto de cada tarjeta según el motivo (prototipo EQ-162)", () => {
  const base = { aspirante: { id: "a", nombreCompleto: "Daniel Torres" }, motivosComplementarios: [] };
  assert.deepEqual(textoAlerta({ ...base, motivo: "SOLICITUD_HUMANA" }), { nombre: "Daniel Torres", frase: "solicitó comunicarse con un colaborador.", complementos: [] });
  assert.equal(textoAlerta({ ...base, motivo: "CONTINGENCIA_BOT" }).frase, "realizó una consulta que el asistente no pudo responder.");
  assert.equal(textoAlerta({ ...base, motivo: "INACTIVIDAD" }).frase, "lleva siete días sin enviar mensajes.");
  assert.deepEqual(textoAlerta({ ...base, motivo: "SOLICITUD_HUMANA", motivosComplementarios: [{ motivo: "CONTINGENCIA_BOT" }] }).complementos,
    ["El asistente tampoco pudo responder su consulta."]);
  assert.equal(textoAlerta({ motivo: "SOLICITUD_HUMANA", aspirante: { id: "x", nombreCompleto: null } }).nombre, "Aspirante", "sin nombre no queda vacío");
  assert.equal(textoAlerta({ motivo: "OTRO", motivoTexto: "Nuevo motivo", aspirante: {} }).frase, "— Nuevo motivo");
});

test("[EQ-169] Tiempo relativo igual al del servidor (EQ-167)", () => {
  const ahora = new Date(AHORA);
  for (const hace of [0, 30_000, 60_000, 59 * 60_000, 3_600_000, 23 * 3_600_000, 86_400_000, 9 * 86_400_000]) {
    const desde = new Date(AHORA - hace);
    assert.equal(tiempoRelativo(desde, ahora), tiempoTranscurrido(desde, ahora).texto, `${hace} ms`);
  }
  assert.equal(tiempoRelativo("no es fecha", ahora), "");
});

test("[EQ-169] Resalta solo las alertas nuevas entre una consulta y la siguiente", () => {
  assert.deepEqual(idsNuevos(null, [{ id: "a" }]), new Set(), "en la primera carga nada es nuevo");
  assert.deepEqual(idsNuevos([{ id: "a" }, { id: "b" }], [{ id: "b" }, { id: "c" }]), new Set(["c"]));
  assert.equal(textoMasPendientes(50, 73), "Mostrando 50 de 73 alertas.");
  assert.equal(textoMasPendientes(4, 4), "");
  assert.ok(INTERVALO_SONDEO_MS <= 30_000, "sondeo de respaldo frecuente mientras no haya SSE");
});

test("[EQ-169] Alertas de demostración: solo con SIRA_ALERTAS_DEMO=true y nunca en producción", async () => {
  assert.equal(demoAlertasActiva({}), false);
  assert.equal(demoAlertasActiva({ SIRA_ALERTAS_DEMO: "true", NODE_ENV: "production" }), false);
  assert.equal(demoAlertasActiva({ SIRA_ALERTAS_DEMO: "TRUE" }), true);

  const repositorio = new RepositorioAlertasMemoria();
  let n = 0;
  const aspirantes = [
    { id: "a1", colaboradorId: "colab-001", estadoSolicitud: "EN_REVISION", campus: "C" },
    { id: "a2", colaboradorId: "colab-001", estadoSolicitud: "RECIBIDA", campus: "C" },
    { id: "a3", colaboradorId: "colab-001", estadoSolicitud: "ACEPTADA", campus: "C" },
    { id: "a4", colaboradorId: "colab-001", estadoSolicitud: "EN_REVISION", campus: "C" },
    { id: "a5", colaboradorId: "colab-001", estadoSolicitud: "EN_REVISION", campus: "C" },
    { id: "a6", colaboradorId: "colab-001", estadoSolicitud: "EN_REVISION", campus: "C" },
  ];
  const sembrar = () => sembrarAlertasDemo({
    repositorio, aspirantes, idInstitucionalDe: (a) => (a === "colab-001" ? "00000252115" : null),
    reloj: () => new Date(AHORA), generarId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  });
  assert.equal(await sembrar(), 4);
  assert.equal(await sembrar(), 0, "no se duplican");
  const { alertas } = await repositorio.listarPendientes({ colaboradorId: "00000252115" });
  assert.deepEqual(alertas.map((a) => [a.aspiranteId, a.motivo]), [["a1", "SOLICITUD_HUMANA"], ["a2", "SOLICITUD_HUMANA"], ["a4", "CONTINGENCIA_BOT"], ["a5", "INACTIVIDAD"]]);
  assert.deepEqual(alertas[1].motivosComplementarios, ["CONTINGENCIA_BOT"], "una combinada");
  assert.ok(!alertas.some((a) => a.aspiranteId === "a3"), "nunca a aceptados");
});


test("[HU5-9] el cliente toma la conversación por el endpoint oficial de chat", async () => {
  const ventanaAnterior = globalThis.window;
  const fetchAnterior = globalThis.fetch;
  const llamadas = [];
  globalThis.window = { location: { origin: "http://sira.test", replace() {} } };
  globalThis.fetch = async (url, opciones) => {
    llamadas.push({ url: String(url), opciones });
    return new Response(JSON.stringify({ conversacion: { id: "conv-1", estado: "EN_ATENCION_HUMANA" }, yaLaTenia: false }), {
      status: 200, headers: { "Content-Type": "application/json" },
    });
  };
  try {
    const resultado = await api.chat.tomar("conv-1");
    assert.deepEqual(resultado.conversacion, { id: "conv-1", estado: "EN_ATENCION_HUMANA" });
    assert.equal(llamadas.length, 1);
    assert.equal(llamadas[0].url, "http://sira.test/api/v1/chat/conversaciones/conv-1/tomar");
    assert.equal(llamadas[0].opciones.method, "POST");
    assert.equal(llamadas[0].opciones.credentials, "same-origin");
  } finally {
    globalThis.fetch = fetchAnterior;
    if (ventanaAnterior === undefined) delete globalThis.window;
    else globalThis.window = ventanaAnterior;
  }
});

test("[EQ-169] La pantalla principal incluye el panel y sus archivos se sirven", async () => {
  const html = readFileSync(new URL("../frontend/index.html", import.meta.url), "utf8");
  assert.match(html, /<section class="tarjeta tarjeta-alertas" id="panel-alertas"[^>]*hidden><\/section>/);
  assert.match(html, /\/app\/css\/alertas\.css/);
  assert.doesNotMatch(html, /Prototipo EQ-78: datos ficticios, sin envío real\./, "la nota del prototipo no se muestra en la interfaz de entrega");
  const app = readFileSync(new URL("../frontend/js/app.js", import.meta.url), "utf8");
  assert.match(app, /inicializarPanelAlertas\(\{/);
  assert.match(app, /esColaborador: sesion\.usuario\?\.rol === "colaborador"/);
  const panel = readFileSync(new URL("../frontend/js/panel-alertas.js", import.meta.url), "utf8");
  assert.match(panel, /ejecutarAccionPrincipalAlerta\(alerta/);
  assert.match(panel, /Quitar alerta de pendientes y abrir chat/);
  assert.match(panel, /descartar: \(id\) => api\.alertas\.descartar\(id\)/);

  const servidor = crearServidor({ reloj: () => AHORA, alertasDemo: true });
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  try {
    const cookie = (await fetch(`${base}/api/v1/auth/login`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identificador: "00000252115", password: "Password123!" }),
    })).headers.get("set-cookie").split(";")[0];
    for (const ruta of ["/app/js/panel-alertas.js", "/app/js/alertas-logica.js", "/app/css/alertas.css"]) {
      assert.equal((await fetch(base + ruta, { headers: { Cookie: cookie } })).status, 200, ruta);
    }
    await new Promise((r) => setTimeout(r, 50));
    const lista = await (await fetch(`${base}/api/v1/alertas?limite=50`, { headers: { Cookie: cookie } })).json();
    assert.equal(lista.total, 4, "4 alertas de demostración para Sebastián");
    assert.deepEqual(lista.alertas.map((a) => a.motivo), ["SOLICITUD_HUMANA", "SOLICITUD_HUMANA", "CONTINGENCIA_BOT", "INACTIVIDAD"]);
    assert.ok(lista.alertas.every((a) => a.aspirante.nombreCompleto), "con nombre del aspirante para la tarjeta");
  } finally {
    await new Promise((resolve) => servidor.close(resolve));
  }
});
