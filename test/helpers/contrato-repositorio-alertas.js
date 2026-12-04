/**
 * HU5-3 (EQ-163) · Pruebas de contrato del repositorio de alertas.
 * Las corren el repositorio en memoria (test/eq163-modelo-alertas.test.js) y, con una base
 * de datos real, el de PostgreSQL: ambos deben comportarse igual.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { atenderAlerta, cerrarAlertaAutomaticamente, crearAlerta, descartarAlerta, transferirAlerta } from "../../src/modulos/alertas/index.js";

const T0 = Date.parse("2026-12-07T15:00:00.000Z");
const en = (minutos) => new Date(T0 + minutos * 60_000).toISOString();

export function nuevaAlerta(cambios = {}) {
  const base = {
    id: randomUUID(), aspiranteId: "asp-1", colaboradorId: "00000252115", ocurrioEn: en(0), creadaEn: en(0),
  };
  const motivo = cambios.motivo ?? "SOLICITUD_HUMANA";
  const porMotivo = {
    SOLICITUD_HUMANA: { conversacionId: "conv-1", cicloId: "ciclo-1", mensajeId: "msg-1" },
    CONTINGENCIA_BOT: { conversacionId: "conv-1", mensajeId: "msg-1" },
    INACTIVIDAD: { ultimoMensajeEntranteId: "msg-1" },
  }[motivo];
  return crearAlerta({ ...base, motivo, ...porMotivo, ...cambios });
}

/**
 * @param {(nombre: string, fn: () => Promise<void>) => void} prueba  función `test` de node:test
 * @param {string} etiqueta
 * @param {() => Promise<object>} crearRepositorio  repositorio vacío para cada prueba
 */
export function pruebasContratoRepositorioAlertas(prueba, etiqueta, crearRepositorio) {
  prueba(`[EQ-163] ${etiqueta}: registrar es idempotente por llave y devuelve la alerta guardada`, async () => {
    const repo = await crearRepositorio();
    const alerta = nuevaAlerta({ detalle: { texto: "quiero hablar con alguien" } });
    const primera = await repo.registrar(alerta);
    assert.deepEqual([primera.creada, primera.combinada], [true, false]);
    assert.deepEqual(primera.alerta, alerta);

    const reentrega = await repo.registrar(nuevaAlerta());
    assert.deepEqual([reentrega.creada, reentrega.combinada, reentrega.alerta.id], [false, false, alerta.id], "mismo ciclo, otra alerta no");
    assert.equal(await repo.contarPendientes({ colaboradorId: "00000252115" }), 1);
    assert.deepEqual(await repo.obtener(alerta.id), alerta);
    assert.equal((await repo.buscarPorLlave("SOLICITUD_HUMANA:conv-1:ciclo-1")).id, alerta.id);
    assert.equal(await repo.obtener(randomUUID()), null);
  });

  prueba(`[EQ-163] ${etiqueta}: solicitud humana y contingencia del mismo mensaje quedan en una sola alerta`, async () => {
    const repo = await crearRepositorio();
    const contingencia = nuevaAlerta({ motivo: "CONTINGENCIA_BOT", creadaEn: en(1), ocurrioEn: en(1) });
    await repo.registrar(contingencia);
    const humana = await repo.registrar(nuevaAlerta({ creadaEn: en(2), ocurrioEn: en(2) }));
    assert.deepEqual([humana.creada, humana.combinada, humana.alerta.id], [false, true, contingencia.id]);
    assert.equal(humana.alerta.motivo, "SOLICITUD_HUMANA", "la solicitud humana pasa a principal");
    assert.equal(humana.alerta.prioridad, 1);
    assert.deepEqual(humana.alerta.motivosComplementarios, ["CONTINGENCIA_BOT"]);
    assert.deepEqual(humana.alerta.llaves, ["MENSAJE:msg-1", "SOLICITUD_HUMANA:conv-1:ciclo-1"]);
    assert.deepEqual((await repo.historial(contingencia.id)).map((h) => h.accion), ["CREADA", "COMBINADA"]);
    assert.equal(await repo.contarPendientes({ colaboradorId: "00000252115" }), 1);

    const otroMensaje = await repo.registrar(nuevaAlerta({ motivo: "CONTINGENCIA_BOT", mensajeId: "msg-2", creadaEn: en(3), ocurrioEn: en(3) }));
    assert.equal(otroMensaje.creada, true, "otro mensaje sin respuesta confiable es otra alerta");
  });

  prueba(`[EQ-163] ${etiqueta}: pendientes por prioridad y antigüedad, paginadas y aisladas por colaborador`, async () => {
    const repo = await crearRepositorio();
    const inactividad = nuevaAlerta({ motivo: "INACTIVIDAD", aspiranteId: "asp-3", creadaEn: en(0), ocurrioEn: en(0) });
    const contingencia = nuevaAlerta({ motivo: "CONTINGENCIA_BOT", aspiranteId: "asp-2", mensajeId: "msg-9", creadaEn: en(5), ocurrioEn: en(5) });
    const humanaReciente = nuevaAlerta({ aspiranteId: "asp-4", conversacionId: "conv-4", mensajeId: "msg-4", creadaEn: en(10), ocurrioEn: en(10) });
    const humanaAntigua = nuevaAlerta({ creadaEn: en(7), ocurrioEn: en(7) });
    const ajena = nuevaAlerta({ colaboradorId: "00000233231", aspiranteId: "asp-b", conversacionId: "conv-b", mensajeId: "msg-b" });
    const sinAsignar = nuevaAlerta({ colaboradorId: null, campus: "GUAYMAS", aspiranteId: "asp-g", conversacionId: "conv-g", mensajeId: "msg-g" });
    for (const a of [inactividad, contingencia, humanaReciente, humanaAntigua, ajena, sinAsignar]) await repo.registrar(a);

    const { alertas, total } = await repo.listarPendientes({ colaboradorId: "00000252115" });
    assert.equal(total, 4);
    assert.deepEqual(alertas.map((a) => a.id), [humanaAntigua.id, humanaReciente.id, contingencia.id, inactividad.id]);
    const pagina = await repo.listarPendientes({ colaboradorId: "00000252115", limite: 2, desde: 2 });
    assert.deepEqual([pagina.total, pagina.alertas.map((a) => a.id)], [4, [contingencia.id, inactividad.id]]);
    assert.deepEqual((await repo.listarPendientes({ colaboradorId: "00000233231" })).alertas.map((a) => a.id), [ajena.id]);
    const bandeja = await repo.listarPendientes({ colaboradorId: null, campus: "GUAYMAS" });
    assert.deepEqual(bandeja.alertas.map((a) => a.id), [sinAsignar.id]);
    assert.equal(await repo.contarPendientes({ colaboradorId: null, campus: "NAVOJOA" }), 0);
  });

  prueba(`[EQ-163] ${etiqueta}: atender, descartar y cerrar salen del contador y no se reabren`, async () => {
    const repo = await crearRepositorio();
    const humana = nuevaAlerta();
    const contingencia = nuevaAlerta({ motivo: "CONTINGENCIA_BOT", mensajeId: "msg-2" });
    const inactividad = nuevaAlerta({ motivo: "INACTIVIDAD", ultimoMensajeEntranteId: "msg-3" });
    for (const a of [humana, contingencia, inactividad]) await repo.registrar(a);

    const atendida = await repo.guardarTransicion(atenderAlerta(humana, { accion: "TOMAR_CONVERSACION", por: "00000252115", en: en(30) }));
    assert.deepEqual([atendida.estado, atendida.accionAtencion, atendida.atendidaEn], ["ATENDIDA", "TOMAR_CONVERSACION", en(30)]);
    const descartada = await repo.guardarTransicion(descartarAlerta(contingencia, { por: "00000252115", en: en(31) }));
    assert.deepEqual([descartada.estado, descartada.descartadaPor], ["DESCARTADA", "00000252115"]);
    const cerrada = await repo.guardarTransicion(cerrarAlertaAutomaticamente(inactividad, { causa: "SOLICITUD_ACEPTADA", eventoId: "ev-1", en: en(32) }));
    assert.deepEqual([cerrada.estado, cerrada.causaCierre, cerrada.eventoCierreId], ["CERRADA_AUTOMATICAMENTE", "SOLICITUD_ACEPTADA", "ev-1"]);
    assert.equal(await repo.contarPendientes({ colaboradorId: "00000252115" }), 0);
    assert.deepEqual((await repo.historial(contingencia.id)).map((h) => h.accion), ["CREADA", "DESCARTADA"]);

    await assert.rejects(repo.guardarTransicion(descartarAlerta(humana, { por: "00000252115", en: en(40) })), { codigo: "ALERTA_NO_PENDIENTE", status: 409 },
      "una acción con datos viejos no pisa la atención");
    const reaparece = await repo.registrar(nuevaAlerta({ motivo: "CONTINGENCIA_BOT", mensajeId: "msg-2", creadaEn: en(50), ocurrioEn: en(50) }));
    assert.deepEqual([reaparece.creada, reaparece.alerta.estado], [false, "DESCARTADA"], "la ocurrencia descartada no vuelve");
    assert.equal((await repo.registrar(nuevaAlerta({ creadaEn: en(51), ocurrioEn: en(51) }))).creada, false, "el mismo ciclo atendido tampoco");
    assert.equal((await repo.registrar(nuevaAlerta({ cicloId: "ciclo-2", mensajeId: "msg-7", creadaEn: en(52), ocurrioEn: en(52) }))).creada, true,
      "un ciclo nuevo sí crea otra alerta");
    await assert.rejects(repo.guardarTransicion(nuevaAlerta({ id: randomUUID(), cicloId: "x" })), { codigo: "ALERTA_NO_ENCONTRADA" });
  });

  prueba(`[EQ-163] ${etiqueta}: pendientes del aspirante y transferencia al nuevo colaborador`, async () => {
    const repo = await crearRepositorio();
    const a1 = nuevaAlerta({ aspiranteId: "asp-t" });
    const a2 = nuevaAlerta({ motivo: "INACTIVIDAD", aspiranteId: "asp-t", ultimoMensajeEntranteId: "msg-5", creadaEn: en(5), ocurrioEn: en(5) });
    const otra = nuevaAlerta({ aspiranteId: "asp-x", conversacionId: "conv-x", mensajeId: "msg-x" });
    for (const a of [a1, a2, otra]) await repo.registrar(a);
    const pendientes = await repo.pendientesDeAspirante("asp-t");
    assert.deepEqual(pendientes.map((a) => a.id), [a1.id, a2.id]);

    for (const alerta of pendientes) {
      await repo.guardarTransicion(transferirAlerta(alerta, { colaboradorNuevo: "00000233231", en: en(60), operacionId: "op-1" }));
    }
    assert.equal(await repo.contarPendientes({ colaboradorId: "00000233231" }), 2);
    assert.equal(await repo.contarPendientes({ colaboradorId: "00000252115" }), 1);
    const movida = await repo.obtener(a1.id);
    assert.equal(movida.creadaEn, a1.creadaEn, "conserva su fecha");
    assert.deepEqual(movida.historial.at(-1), {
      accion: "TRANSFERIDA", en: en(60), colaboradorAnterior: "00000252115", colaboradorNuevo: "00000233231", operacionId: "op-1",
    });
  });
}
