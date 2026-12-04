import { test } from "node:test";
import assert from "node:assert/strict";
import {
  RepositorioMensajeriaMemoria, migrarLegacyAMensajeria, crearModuloMensajeria,
  ESTADOS_CONVERSACION, METODOS_REPOSITORIO_MENSAJERIA,
} from "../src/modulos/mensajeria/index.js";

function repo(extra = {}) {
  return new RepositorioMensajeriaMemoria({ reloj: () => new Date("2026-11-24T12:00:00Z"), ...extra });
}

test("RepositorioMensajeriaMemoria implementa todos los métodos del puerto", () => {
  const r = repo();
  for (const metodo of METODOS_REPOSITORIO_MENSAJERIA) {
    assert.equal(typeof r[metodo], "function", `falta ${metodo}`);
  }
});

test("crearConversacion empieza siempre en ACTIVA, sin leídos y sin colaborador por defecto", async () => {
  const r = repo();
  const c = await r.crearConversacion({ aspiranteId: "asp-900" });
  assert.equal(c.estado, "ACTIVA");
  assert.equal(c.noLeidos, 0);
  assert.equal(c.colaboradorId, null);
  assert.ok(ESTADOS_CONVERSACION.includes(c.estado));
});

test("obtenerConversacionAbierta reutiliza la abierta y no una CERRADA", async () => {
  const r = repo();
  const cerrada = await r.crearConversacion({ aspiranteId: "asp-901" });
  await r.cambiarEstado(cerrada.id, "CERRADA");
  const nueva = await r.crearConversacion({ aspiranteId: "asp-901" });

  const abierta = await r.obtenerConversacionAbierta("asp-901");
  assert.equal(abierta.id, nueva.id);
  assert.notEqual(abierta.id, cerrada.id);
});

test("obtenerConversacionAbierta considera ACTIVA, PENDIENTE_ASESOR y EN_ATENCION_HUMANA como abiertas", async () => {
  const r = repo();
  for (const estado of ["PENDIENTE_ASESOR", "EN_ATENCION_HUMANA"]) {
    const c = await r.crearConversacion({ aspiranteId: `asp-${estado}` });
    await r.cambiarEstado(c.id, estado);
    assert.equal((await r.obtenerConversacionAbierta(`asp-${estado}`)).estado, estado);
  }
});

test("agregarMensaje guarda el mensaje, actualiza fechaUltimaActividad y cuenta no leídos solo en ENTRANTE", async () => {
  const r = repo();
  const c = await r.crearConversacion({ aspiranteId: "asp-902" });

  await r.agregarMensaje(c.id, { direccion: "SALIENTE", remitenteTipo: "BOT_IA", contenido: "Hola" });
  assert.equal((await r.obtenerConversacionPorId(c.id)).noLeidos, 0);

  await r.agregarMensaje(c.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "Hola, tengo una duda" });
  const actualizada = await r.obtenerConversacionPorId(c.id);
  assert.equal(actualizada.noLeidos, 1);
  assert.equal(actualizada.fechaUltimaActividad, "2026-11-24T12:00:00.000Z");

  const mensajes = await r.listarMensajes(c.id);
  assert.equal(mensajes.length, 2);
  assert.deepEqual(mensajes.map((m) => m.direccion), ["SALIENTE", "ENTRANTE"]); // orden cronológico
});

test("agregarMensaje rechaza direccion y remitenteTipo fuera del catálogo", async () => {
  const r = repo();
  const c = await r.crearConversacion({ aspiranteId: "asp-903" });
  await assert.rejects(r.agregarMensaje(c.id, { direccion: "OTRA", remitenteTipo: "BOT_IA", contenido: "x" }));
  await assert.rejects(r.agregarMensaje(c.id, { direccion: "ENTRANTE", remitenteTipo: "ROBOT", contenido: "x" }));
});

test("actualizarEstadoEntrega localiza el mensaje por whatsappMessageId (idempotencia del webhook)", async () => {
  const r = repo();
  const c = await r.crearConversacion({ aspiranteId: "asp-904" });
  await r.agregarMensaje(c.id, {
    direccion: "SALIENTE", remitenteTipo: "BOT_IA", contenido: "Hola", whatsappMessageId: "wamid-1",
  });
  const actualizado = await r.actualizarEstadoEntrega("wamid-1", "ENVIADO");
  assert.equal(actualizado.estadoEntrega, "ENVIADO");
  assert.equal(await r.actualizarEstadoEntrega("wamid-no-existe", "ENVIADO"), null);
});

test("cambiarEstado valida el catálogo y asignarColaborador/marcarLeida funcionan", async () => {
  const r = repo();
  const c = await r.crearConversacion({ aspiranteId: "asp-905" });
  await assert.rejects(r.cambiarEstado(c.id, "INVENTADO"));
  await r.cambiarEstado(c.id, "EN_ATENCION_HUMANA");
  assert.equal((await r.obtenerConversacionPorId(c.id)).estado, "EN_ATENCION_HUMANA");

  await r.asignarColaborador(c.id, "colab-900");
  assert.equal((await r.obtenerConversacionPorId(c.id)).colaboradorId, "colab-900");

  await r.agregarMensaje(c.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "hola" });
  assert.equal((await r.obtenerConversacionPorId(c.id)).noLeidos, 1);
  await r.marcarLeida(c.id);
  assert.equal((await r.obtenerConversacionPorId(c.id)).noLeidos, 0);
});

test("listarPorColaborador solo trae las conversaciones de esa cartera, de más reciente a más antigua", async () => {
  let ahora = new Date("2026-11-24T12:00:00Z");
  const r = repo({ reloj: () => ahora });
  const a = await r.crearConversacion({ aspiranteId: "asp-906", colaboradorId: "colab-A" });
  const b = await r.crearConversacion({ aspiranteId: "asp-907", colaboradorId: "colab-A" });
  await r.crearConversacion({ aspiranteId: "asp-908", colaboradorId: "colab-B" });
  ahora = new Date("2026-11-24T13:00:00Z"); // una hora después
  await r.agregarMensaje(b.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "x" }); // mueve b al frente

  const deA = await r.listarPorColaborador("colab-A");
  assert.equal(deA.length, 2);
  assert.equal(deA[0].id, b.id);
  assert.equal(deA[1].id, a.id);
});

test("registrarIntervencion valida la acción contra el catálogo", async () => {
  const r = repo();
  const c = await r.crearConversacion({ aspiranteId: "asp-909" });
  const i = await r.registrarIntervencion({ conversacionId: c.id, actorId: "colab-1", actorTipo: "COLABORADOR", accion: "TOMAR" });
  assert.equal(i.accion, "TOMAR");
  await assert.rejects(r.registrarIntervencion({ conversacionId: c.id, actorId: "x", actorTipo: "COLABORADOR", accion: "VOLAR" }));
});

// ---------- Migración de datos legados (HU1/HU3 → HU4) ----------

test("migrarLegacyAMensajeria agrupa por aspirante, ordena cronológicamente y hereda el colaborador", () => {
  const legado = {
    aspirantes: [{ id: "asp-1", colaboradorId: "colab-9" }, { id: "asp-2", colaboradorId: null }],
    conversaciones: [
      { id: "m2", aspiranteId: "asp-1", direccion: "SALIENTE", remitenteTipo: "BOT_IA", contenido: "segundo", fechaEnvio: "2026-11-02T00:00:00Z" },
      { id: "m1", aspiranteId: "asp-1", direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "primero", fechaEnvio: "2026-11-01T00:00:00Z" },
    ],
  };
  const { conversaciones, mensajes } = migrarLegacyAMensajeria(legado);

  assert.equal(conversaciones.length, 1); // asp-2 no tiene mensajes: no genera conversación vacía
  const [c] = conversaciones;
  assert.equal(c.aspiranteId, "asp-1");
  assert.equal(c.estado, "ACTIVA");
  assert.equal(c.colaboradorId, "colab-9");
  assert.equal(c.creadaEn, "2026-11-01T00:00:00Z");
  assert.equal(c.fechaUltimaActividad, "2026-11-02T00:00:00Z");
  assert.equal(c.noLeidos, 1); // solo "primero" es ENTRANTE

  assert.equal(mensajes.length, 2);
  assert.deepEqual(mensajes.map((m) => m.contenido), ["primero", "segundo"]); // quedó ordenado
  assert.ok(mensajes.every((m) => m.conversacionId === c.id));
});

test("una conversación migrada puede seguir recibiendo mensajes nuevos con el repositorio normal", async () => {
  const legado = {
    aspirantes: [{ id: "asp-1", colaboradorId: "colab-9" }],
    conversaciones: [{ id: "m1", aspiranteId: "asp-1", direccion: "SALIENTE", remitenteTipo: "BOT_IA", contenido: "hola", fechaEnvio: "2026-11-01T00:00:00Z" }],
  };
  const { conversaciones, mensajes } = migrarLegacyAMensajeria(legado);
  const r = new RepositorioMensajeriaMemoria({ conversaciones, mensajes, reloj: () => new Date("2026-11-24T00:00:00Z") });

  const abierta = await r.obtenerConversacionAbierta("asp-1");
  assert.ok(abierta);
  await r.agregarMensaje(abierta.id, { direccion: "ENTRANTE", remitenteTipo: "ASPIRANTE", contenido: "ya respondí" });
  assert.equal((await r.listarMensajes(abierta.id)).length, 2);
});

test("crearModuloMensajeria() migra de verdad los datos semilla reales del proyecto", async () => {
  const { repositorio } = crearModuloMensajeria();
  assert.ok(repositorio.conversaciones.size > 0, "debe migrar al menos una conversación de datos-semilla/aspirantes.json");
  const alguna = [...repositorio.conversaciones.values()][0];
  assert.ok((await repositorio.listarMensajes(alguna.id)).length > 0);
});
