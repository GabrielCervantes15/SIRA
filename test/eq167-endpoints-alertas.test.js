/**
 * HU5-7 (EQ-167) · Endpoints de alertas: listar, contador y descartar.
 * Reglas: docs/EQ-161_HU5-1_definicion_funcional.md (§4, §5, §6, §7 y RN-HU5-21).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { atenderAlerta, presentarAlerta, tiempoTranscurrido } from "../src/modulos/alertas/index.js";
import { crearServidor } from "../src/servidor.js";
import { nuevaAlerta } from "./helpers/contrato-repositorio-alertas.js";

const AHORA = Date.parse("2026-12-09T17:00:00.000Z");
const SEBASTIAN = { id: "00000252115", password: "Password123!" };
const B = { id: "00000233231", password: "Password123!" };
const ADMIN = { id: "00000100001", password: "AdminPassword2026!" };
const hace = (ms) => new Date(AHORA - ms).toISOString();
const HORA = 3_600_000;

async function conServidor(fn) {
  const servidor = crearServidor({ reloj: () => AHORA, duracionSesionMs: 86_400_000, colaEnvioWhatsApp: { mensajesPorSegundo: 10_000 } });
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const sesion = async ({ id, password }) => (await fetch(`${base}/api/v1/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identificador: id, password }),
  })).headers.get("set-cookie").split(";")[0];
  const llamar = async (cookie, metodo, ruta, cuerpo) => {
    const r = await fetch(base + ruta, {
      method: metodo,
      headers: { ...(cookie ? { Cookie: cookie } : {}), ...(cuerpo !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: cuerpo === undefined ? undefined : (typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo)),
    });
    return { status: r.status, json: await r.json() };
  };
  try {
    await fn({ repositorio: servidor.alertas.repositorio, sesion, llamar });
  } finally {
    await new Promise((resolve) => servidor.close(resolve));
  }
}

/** Alertas de Sebastián (una por motivo, de distinta antigüedad) y una de B, con aspirantes de cada cartera. */
async function sembrar(repositorio) {
  const a = {
    inactividad: nuevaAlerta({ motivo: "INACTIVIDAD", aspiranteId: "asp-001", ultimoMensajeEntranteId: "m-i", creadaEn: hace(3 * 24 * HORA), ocurrioEn: hace(3 * 24 * HORA) }),
    contingencia: nuevaAlerta({ motivo: "CONTINGENCIA_BOT", aspiranteId: "asp-001", mensajeId: "m-c", creadaEn: hace(2 * HORA), ocurrioEn: hace(2 * HORA) }),
    humana: nuevaAlerta({ aspiranteId: "asp-007", conversacionId: "conv-7", mensajeId: "m-h", creadaEn: hace(5 * 60_000), ocurrioEn: hace(6 * 60_000) }),
    deB: nuevaAlerta({ colaboradorId: B.id, aspiranteId: "asp-004", conversacionId: "conv-4", mensajeId: "m-b", creadaEn: hace(HORA), ocurrioEn: hace(HORA) }),
  };
  for (const alerta of Object.values(a)) await repositorio.registrar(alerta);
  return a;
}

test("[EQ-167] tiempoTranscurrido: texto relativo desde la creación", () => {
  const ahora = new Date(AHORA);
  assert.deepEqual(tiempoTranscurrido(hace(30_000), ahora), { minutos: 0, texto: "Hace un momento" });
  assert.deepEqual(tiempoTranscurrido(hace(60_000), ahora), { minutos: 1, texto: "Hace 1 minuto" });
  assert.deepEqual(tiempoTranscurrido(hace(59 * 60_000), ahora), { minutos: 59, texto: "Hace 59 minutos" });
  assert.deepEqual(tiempoTranscurrido(hace(HORA), ahora), { minutos: 60, texto: "Hace 1 hora" });
  assert.deepEqual(tiempoTranscurrido(hace(23 * HORA + 59 * 60_000), ahora).texto, "Hace 23 horas");
  assert.deepEqual(tiempoTranscurrido(hace(24 * HORA), ahora).texto, "Hace 1 día");
  assert.deepEqual(tiempoTranscurrido(hace(9 * 24 * HORA), ahora).texto, "Hace 9 días");
  assert.equal(tiempoTranscurrido(new Date(AHORA + 5_000), ahora).texto, "Hace un momento", "un reloj desfasado no da negativos");
});

test("[EQ-167] presentarAlerta: motivo en texto, aspirante y fechas exactas en hora de Sonora", () => {
  const alerta = nuevaAlerta({ motivo: "CONTINGENCIA_BOT", creadaEn: "2026-12-09T15:00:00.000Z", ocurrioEn: "2026-12-09T14:58:00.000Z" });
  const vista = presentarAlerta(alerta, { ahora: new Date(AHORA), aspirante: { id: "asp-1", nombreCompleto: "Carlos Mendoza Armenta" } });
  assert.deepEqual(vista, {
    id: alerta.id, estado: "PENDIENTE", motivo: "CONTINGENCIA_BOT", motivoTexto: "El asistente no encontró una respuesta confiable",
    motivosComplementarios: [], prioridad: 2, aspirante: { id: "asp-1", nombreCompleto: "Carlos Mendoza Armenta" }, conversacionId: "conv-1",
    tiempoTranscurrido: { minutos: 120, texto: "Hace 2 horas" },
    creadaEn: "2026-12-09T15:00:00.000Z", creadaEnLocal: "miércoles 09/12/2026 08:00 (America/Hermosillo)",
    ocurrioEn: "2026-12-09T14:58:00.000Z", ocurrioEnLocal: "miércoles 09/12/2026 07:58 (America/Hermosillo)",
  });
});

test("[EQ-167] GET /api/v1/alertas: solo su cartera, por prioridad y antigüedad, con nombre y tiempo", async () => {
  await conServidor(async ({ repositorio, sesion, llamar }) => {
    const a = await sembrar(repositorio);
    const sebastian = await sesion(SEBASTIAN);
    const r = await llamar(sebastian, "GET", "/api/v1/alertas");
    assert.equal(r.status, 200);
    assert.deepEqual([r.json.total, r.json.limite, r.json.desde], [3, 50, 0]);
    assert.deepEqual(r.json.alertas.map((x) => x.id), [a.humana.id, a.contingencia.id, a.inactividad.id]);
    assert.deepEqual(r.json.alertas.map((x) => x.tiempoTranscurrido.texto), ["Hace 5 minutos", "Hace 2 horas", "Hace 3 días"]);
    assert.deepEqual(r.json.alertas.map((x) => x.motivoTexto), [
      "Solicitud de atención humana", "El asistente no encontró una respuesta confiable", "Sin mensajes del aspirante en 7 días",
    ]);
    assert.equal(r.json.alertas[1].aspirante.nombreCompleto, "Carlos Mendoza Armenta");
    assert.ok(!r.json.alertas.some((x) => x.id === a.deB.id), "no ve la alerta de B");

    const pagina = await llamar(sebastian, "GET", "/api/v1/alertas?limite=1&desde=1");
    assert.deepEqual([pagina.json.total, pagina.json.alertas.map((x) => x.id)], [3, [a.contingencia.id]]);

    const b = await llamar(await sesion(B), "GET", "/api/v1/alertas");
    assert.deepEqual(b.json.alertas.map((x) => x.id), [a.deB.id]);
  });
});

test("[EQ-167] GET /api/v1/alertas/contador cuenta solo las pendientes propias", async () => {
  await conServidor(async ({ repositorio, sesion, llamar }) => {
    const a = await sembrar(repositorio);
    const sebastian = await sesion(SEBASTIAN);
    assert.deepEqual((await llamar(sebastian, "GET", "/api/v1/alertas/contador")).json, { pendientes: 3 });
    await repositorio.guardarTransicion(atenderAlerta(a.humana, { accion: "TOMAR_CONVERSACION", por: SEBASTIAN.id, en: new Date(AHORA) }));
    assert.deepEqual((await llamar(sebastian, "GET", "/api/v1/alertas/contador")).json, { pendientes: 2 }, "la atendida sale del contador");
    assert.deepEqual((await llamar(await sesion(B), "GET", "/api/v1/alertas/contador")).json, { pendientes: 1 });
  });
});

test("[EQ-167] POST /descartar: con confirmación sale de la lista y del contador, y no se puede repetir", async () => {
  await conServidor(async ({ repositorio, sesion, llamar }) => {
    const a = await sembrar(repositorio);
    const sebastian = await sesion(SEBASTIAN);
    const ruta = `/api/v1/alertas/${a.contingencia.id}/descartar`;

    for (const cuerpo of [{}, { confirmado: "true" }, { confirmado: 1 }]) {
      const r = await llamar(sebastian, "POST", ruta, cuerpo);
      assert.deepEqual([r.status, r.json.codigo], [400, "CONFIRMACION_REQUERIDA"], JSON.stringify(cuerpo));
    }
    assert.equal((await repositorio.obtener(a.contingencia.id)).estado, "PENDIENTE");

    const r = await llamar(sebastian, "POST", ruta, { confirmado: true });
    assert.equal(r.status, 200);
    assert.deepEqual([r.json.alerta.estado, r.json.alerta.descartadaPor, r.json.alerta.descartadaEn, r.json.pendientes],
      ["DESCARTADA", SEBASTIAN.id, new Date(AHORA).toISOString(), 2]);
    const lista = await llamar(sebastian, "GET", "/api/v1/alertas");
    assert.ok(!lista.json.alertas.some((x) => x.id === a.contingencia.id));

    const otraVez = await llamar(sebastian, "POST", ruta, { confirmado: true });
    assert.deepEqual([otraVez.status, otraVez.json.codigo], [409, "ALERTA_NO_PENDIENTE"]);
    const historial = await repositorio.historial(a.contingencia.id);
    assert.deepEqual(historial.map((h) => h.accion), ["CREADA", "DESCARTADA"]);
  });
});

test("[EQ-167] Seguridad: sin sesión 401, administrador 403, alerta ajena o inexistente 404 sin revelar nada", async () => {
  await conServidor(async ({ repositorio, sesion, llamar }) => {
    const a = await sembrar(repositorio);
    for (const [metodo, ruta] of [["GET", "/api/v1/alertas"], ["GET", "/api/v1/alertas/contador"], ["POST", `/api/v1/alertas/${a.humana.id}/descartar`]]) {
      assert.equal((await llamar(null, metodo, ruta, metodo === "POST" ? { confirmado: true } : undefined)).status, 401, ruta);
    }
    const admin = await sesion(ADMIN);
    const r = await llamar(admin, "GET", "/api/v1/alertas");
    assert.deepEqual([r.status, r.json.codigo], [403, "SIN_PERMISO"]);

    const b = await sesion(B);
    const ajena = await llamar(b, "POST", `/api/v1/alertas/${a.humana.id}/descartar`, { confirmado: true });
    const inexistente = await llamar(b, "POST", `/api/v1/alertas/${randomUUID()}/descartar`, { confirmado: true });
    const malFormada = await llamar(b, "POST", "/api/v1/alertas/..%2F..%2Fetc/descartar", { confirmado: true });
    for (const respuesta of [ajena, inexistente]) assert.deepEqual([respuesta.status, respuesta.json.codigo], [404, "ALERTA_NO_ENCONTRADA"]);
    assert.equal(malFormada.status, 404);
    assert.equal(ajena.json.mensaje, inexistente.json.mensaje, "mismo mensaje: no se sabe si existe");
    assert.equal((await repositorio.obtener(a.humana.id)).estado, "PENDIENTE");
  });
});

test("[EQ-167] Entradas inválidas: parámetros de paginación, JSON y rutas desconocidas", async () => {
  await conServidor(async ({ repositorio, sesion, llamar }) => {
    const a = await sembrar(repositorio);
    const sebastian = await sesion(SEBASTIAN);
    for (const q of ["limite=0", "limite=101", "limite=abc", "limite=-1", "desde=1.5", "desde=-2", "limite=1e3"]) {
      const r = await llamar(sebastian, "GET", `/api/v1/alertas?${q}`);
      assert.deepEqual([r.status, r.json.codigo], [400, "PARAMETRO_INVALIDO"], q);
    }
    const ruta = `/api/v1/alertas/${a.humana.id}/descartar`;
    assert.deepEqual((await llamar(sebastian, "POST", ruta, "{no es json")).json.codigo, "JSON_INVALIDO");
    assert.deepEqual((await llamar(sebastian, "POST", ruta, "[true]")).json.codigo, "JSON_INVALIDO");
    assert.equal((await llamar(sebastian, "POST", ruta, { confirmado: true, relleno: "x".repeat(2_000) })).status, 413);
    assert.equal((await llamar(sebastian, "DELETE", "/api/v1/alertas")).status, 404);
    assert.equal((await llamar(sebastian, "GET", `/api/v1/alertas/${a.humana.id}/descartar`)).status, 404);
    assert.equal((await repositorio.obtener(a.humana.id)).estado, "PENDIENTE");
  });
});
