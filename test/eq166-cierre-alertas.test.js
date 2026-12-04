/**
 * HU5-6 (EQ-166) · Cierre automático de alertas pendientes al aceptar o rechazar la solicitud.
 * Reglas: docs/EQ-161_HU5-1_definicion_funcional.md §8 (CA-HU5-15, 16 y 17).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  atenderAlerta, crearCierreAlertasPorEstado, crearModuloAlertas, descartarAlerta, RepositorioAlertasMemoria,
} from "../src/modulos/alertas/index.js";
import { crearEventoEstadoCambiado, TIPO_ESTADO_CAMBIADO } from "../src/modulos/registro-escolar/eventos.js";
import { crearRegistroEscolarSimulado, ESTADOS_SOLICITUD } from "../src/modulos/registro-escolar/index.js";
import { crearBusEnMemoria } from "../src/compartido/eventos/bus-en-memoria.js";
import { crearServidor } from "../src/servidor.js";
import { nuevaAlerta } from "./helpers/contrato-repositorio-alertas.js";

const AHORA = new Date("2026-12-07T18:00:00.000Z");
const reloj = () => new Date(AHORA);

function evento(aspiranteId, estadoNuevo, cambios = {}) {
  return crearEventoEstadoCambiado({
    aspiranteId, estadoAnterior: "EN_REVISION", estadoNuevo, fechaCambio: "2026-12-07T17:59:00.000Z",
    motivoRechazo: estadoNuevo === "RECHAZADA" || estadoNuevo === "CONSTANCIA_RECHAZADA" ? "documentación incompleta" : null,
    ...cambios,
  }, { ahora: reloj });
}

/** Tres alertas pendientes de asp-1 (una por motivo) y una de asp-2. */
async function sembrar(repositorio) {
  const alertas = {
    humana: nuevaAlerta({ aspiranteId: "asp-1" }),
    contingencia: nuevaAlerta({ motivo: "CONTINGENCIA_BOT", aspiranteId: "asp-1", mensajeId: "msg-2" }),
    inactividad: nuevaAlerta({ motivo: "INACTIVIDAD", aspiranteId: "asp-1", ultimoMensajeEntranteId: "msg-3" }),
    otra: nuevaAlerta({ aspiranteId: "asp-2", conversacionId: "conv-2", mensajeId: "msg-4" }),
  };
  for (const a of Object.values(alertas)) await repositorio.registrar(a);
  return alertas;
}

test("[EQ-166] ACEPTADA cierra todas las pendientes del aspirante, con causa, fecha y evento de origen", async () => {
  const repositorio = new RepositorioAlertasMemoria();
  const a = await sembrar(repositorio);
  const cierre = crearCierreAlertasPorEstado({ repositorio, reloj });
  const ev = evento("asp-1", "ACEPTADA");

  const resultado = await cierre.procesar(ev);
  assert.equal(resultado.aplicado, true);
  assert.deepEqual(new Set(resultado.cerradas), new Set([a.humana.id, a.contingencia.id, a.inactividad.id]));
  for (const id of resultado.cerradas) {
    const alerta = await repositorio.obtener(id);
    assert.deepEqual([alerta.estado, alerta.causaCierre, alerta.eventoCierreId, alerta.cerradaEn],
      ["CERRADA_AUTOMATICAMENTE", "SOLICITUD_ACEPTADA", ev.eventId, AHORA.toISOString()]);
    assert.deepEqual([alerta.atendidaEn, alerta.descartadaEn], [null, null], "no cuenta como atención ni descarte");
    assert.deepEqual(alerta.historial.at(-1), { accion: "CERRADA_AUTOMATICAMENTE", en: AHORA.toISOString(), causa: "SOLICITUD_ACEPTADA", eventoId: ev.eventId });
  }
  assert.equal(await repositorio.contarPendientes({ colaboradorId: "00000252115" }), 1, "solo queda la de otro aspirante");
  assert.equal((await repositorio.obtener(a.otra.id)).estado, "PENDIENTE");
});

test("[EQ-166] RECHAZADA (definitiva) también cierra; CONSTANCIA_RECHAZADA y los demás estados no", async () => {
  const repositorio = new RepositorioAlertasMemoria();
  const a = await sembrar(repositorio);
  const cierre = crearCierreAlertasPorEstado({ repositorio, reloj });

  for (const estado of ["RECIBIDA", "EN_REVISION", "CONSTANCIA_RECHAZADA"]) {
    const r = await cierre.procesar(evento("asp-1", estado));
    assert.deepEqual([r.aplicado, r.cerradas], [false, []], estado);
    assert.match(r.motivo, /no es final/);
  }
  assert.equal((await repositorio.pendientesDeAspirante("asp-1")).length, 3, "CA-HU5-17: la constancia rechazada se puede corregir");

  const r = await cierre.procesar(evento("asp-1", "RECHAZADA"));
  assert.equal(r.cerradas.length, 3);
  assert.equal((await repositorio.obtener(a.humana.id)).causaCierre, "SOLICITUD_RECHAZADA");
});

test("[EQ-166] Las alertas ya atendidas o descartadas se quedan como historial", async () => {
  const repositorio = new RepositorioAlertasMemoria();
  const a = await sembrar(repositorio);
  await repositorio.guardarTransicion(atenderAlerta(a.humana, { accion: "TOMAR_CONVERSACION", por: "00000252115", en: "2026-12-07T10:00:00Z" }));
  await repositorio.guardarTransicion(descartarAlerta(a.contingencia, { por: "00000252115", en: "2026-12-07T11:00:00Z" }));

  const r = await crearCierreAlertasPorEstado({ repositorio, reloj }).procesar(evento("asp-1", "ACEPTADA"));
  assert.deepEqual(r.cerradas, [a.inactividad.id]);
  assert.equal((await repositorio.obtener(a.humana.id)).estado, "ATENDIDA");
  assert.equal((await repositorio.obtener(a.contingencia.id)).estado, "DESCARTADA");
});

test("[EQ-166] Idempotente: el mismo evento dos veces no cambia nada; un aspirante sin alertas tampoco", async () => {
  const repositorio = new RepositorioAlertasMemoria();
  await sembrar(repositorio);
  const cierre = crearCierreAlertasPorEstado({ repositorio, reloj });
  const ev = evento("asp-1", "ACEPTADA");
  assert.equal((await cierre.procesar(ev)).cerradas.length, 3);
  const otraVez = await cierre.procesar(structuredClone(ev));
  assert.deepEqual([otraVez.aplicado, otraVez.motivo, otraVez.cerradas], [false, "evento repetido", []]);
  const sinAlertas = await cierre.procesar(evento("asp-99", "ACEPTADA"));
  assert.deepEqual([sinAlertas.aplicado, sinAlertas.cerradas], [true, []]);
});

test("[EQ-166] Eventos mal formados se ignoran sin lanzar error", async () => {
  const repositorio = new RepositorioAlertasMemoria();
  await sembrar(repositorio);
  const cierre = crearCierreAlertasPorEstado({ repositorio, reloj });
  const bueno = evento("asp-1", "ACEPTADA");
  for (const malo of [null, {}, { ...bueno, tipo: "otro" }, { ...bueno, version: 2 }, { ...bueno, datos: { ...bueno.datos, estadoNuevo: "ACEPTADISIMA" } }]) {
    const r = await cierre.procesar(malo);
    assert.deepEqual([r.aplicado, r.cerradas], [false, []]);
    assert.match(r.motivo, /evento inválido/);
  }
  assert.equal((await repositorio.pendientesDeAspirante("asp-1")).length, 3);
});

test("[EQ-166] Si otra acción la atendió en ese momento, se respeta; un fallo real no marca el evento como procesado", async () => {
  const repositorio = new RepositorioAlertasMemoria();
  const a = await sembrar(repositorio);
  const original = repositorio.guardarTransicion.bind(repositorio);
  let carrera = true;
  repositorio.guardarTransicion = async (alerta) => {
    if (carrera && alerta.id === a.humana.id) {
      carrera = false;
      await original(atenderAlerta(a.humana, { accion: "TOMAR_CONVERSACION", por: "00000252115", en: "2026-12-07T17:59:30Z" }));
    }
    return original(alerta);
  };
  const cierre = crearCierreAlertasPorEstado({ repositorio, reloj });
  const r = await cierre.procesar(evento("asp-1", "ACEPTADA"));
  assert.equal(r.cerradas.length, 2);
  assert.equal((await repositorio.obtener(a.humana.id)).estado, "ATENDIDA");

  const repo2 = new RepositorioAlertasMemoria();
  await sembrar(repo2);
  let fallar = true;
  const guardar = repo2.guardarTransicion.bind(repo2);
  repo2.guardarTransicion = async (alerta) => { if (fallar) throw new Error("base de datos caída"); return guardar(alerta); };
  const errores = [];
  const cierre2 = crearCierreAlertasPorEstado({ repositorio: repo2, reloj, registrarError: (m) => errores.push(m) });
  const ev = evento("asp-1", "ACEPTADA");
  assert.deepEqual((await cierre2.manejar(ev)).aplicado, false);
  assert.match(errores[0], /base de datos caída/);
  fallar = false;
  assert.equal((await cierre2.procesar(ev)).cerradas.length, 3, "el reintento del mismo evento sí cierra");
});

test("[EQ-166] De punta a punta: Registro Escolar simulado (Sprint 1) → bus → alertas cerradas", async () => {
  const bus = crearBusEnMemoria();
  const modulo = crearModuloAlertas({ bus, reloj });
  const a = await sembrar(modulo.repositorio);
  const registroEscolar = crearRegistroEscolarSimulado({
    solicitudes: [
      { aspiranteId: "asp-1", estado: ESTADOS_SOLICITUD.EN_REVISION, fechaEstado: "2026-12-01T00:00:00.000Z" },
      { aspiranteId: "asp-2", estado: ESTADOS_SOLICITUD.EN_REVISION, fechaEstado: "2026-12-01T00:00:00.000Z" },
    ],
    bus, ahora: reloj,
  });

  await registroEscolar.simularCambioDeEstado({ aspiranteId: "asp-1", estadoNuevo: ESTADOS_SOLICITUD.CONSTANCIA_RECHAZADA, motivoRechazo: "falta una hoja" });
  assert.equal((await modulo.repositorio.pendientesDeAspirante("asp-1")).length, 3);
  await registroEscolar.simularCambioDeEstado({ aspiranteId: "asp-1", estadoNuevo: ESTADOS_SOLICITUD.ACEPTADA });
  assert.equal((await modulo.repositorio.pendientesDeAspirante("asp-1")).length, 0);
  assert.equal((await modulo.repositorio.obtener(a.otra.id)).estado, "PENDIENTE");
});

test("[EQ-166] El servidor crea el módulo de alertas y lo conecta al bus", async () => {
  const bus = crearBusEnMemoria();
  const servidor = crearServidor({ bus, reloj: () => AHORA.getTime() });
  const { repositorio } = servidor.alertas;
  const alerta = nuevaAlerta({ id: randomUUID(), aspiranteId: "asp-srv" });
  await repositorio.registrar(alerta);
  await bus.publicar(TIPO_ESTADO_CAMBIADO, evento("asp-srv", "RECHAZADA"));
  const cerrada = await repositorio.obtener(alerta.id);
  assert.deepEqual([cerrada.estado, cerrada.causaCierre, cerrada.cerradaEn], ["CERRADA_AUTOMATICAMENTE", "SOLICITUD_RECHAZADA", AHORA.toISOString()]);
});
