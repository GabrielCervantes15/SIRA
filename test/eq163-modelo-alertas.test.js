/**
 * HU5-3 (EQ-163) · Modelo de datos de la BD Alertas.
 * Reglas: docs/EQ-161_HU5-1_definicion_funcional.md · Modelo: docs/modelado/alertas-hu5.md
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  atenderAlerta, causaCierrePorEstado, cerrarAlertaAutomaticamente, combinarAlerta, compararAlertas, crearAlerta,
  crearModuloAlertas, descartarAlerta, ESTADOS_ALERTA, llavesDeduplicacion, METODOS_REPOSITORIO_ALERTAS, MOTIVOS,
  RepositorioAlertasMemoria, RepositorioAlertasPostgres, superaUmbralInactividad, transferirAlerta, UMBRAL_INACTIVIDAD_MS,
} from "../src/modulos/alertas/index.js";
import { nuevaAlerta, pruebasContratoRepositorioAlertas } from "./helpers/contrato-repositorio-alertas.js";

const AHORA = "2026-12-07T15:00:00.000Z";

// ---------------------------------------------------------------------------
// Dominio
// ---------------------------------------------------------------------------
test("[EQ-163] Motivos, prioridades y estados de EQ-161", () => {
  assert.deepEqual(Object.entries(MOTIVOS).map(([m, v]) => [m, v.prioridad, v.accionAtencion]), [
    ["SOLICITUD_HUMANA", 1, "TOMAR_CONVERSACION"],
    ["CONTINGENCIA_BOT", 2, "RESPUESTA_ENVIADA"],
    ["INACTIVIDAD", 3, "RESPUESTA_ENVIADA"],
  ]);
  assert.deepEqual(ESTADOS_ALERTA, ["PENDIENTE", "ATENDIDA", "DESCARTADA", "CERRADA_AUTOMATICAMENTE"]);
  assert.equal(UMBRAL_INACTIVIDAD_MS, 168 * 3_600_000);
});

test("[EQ-163] crearAlerta guarda origen y creación por separado, sus llaves y la bitácora", () => {
  const alerta = crearAlerta({
    id: "a1", motivo: "INACTIVIDAD", aspiranteId: "asp-1", colaboradorId: "00000252115", ultimoMensajeEntranteId: "msg-1",
    ocurrioEn: "2026-12-07T08:00:00-07:00", creadaEn: new Date(AHORA), detalle: { ultimoMensajeEntranteEn: "2026-11-30T15:00:00.000Z" },
  });
  assert.deepEqual({ ...alerta, historial: undefined }, {
    id: "a1", motivo: "INACTIVIDAD", motivosComplementarios: [], prioridad: 3, aspiranteId: "asp-1", colaboradorId: "00000252115", campus: null,
    conversacionId: null, cicloId: null, mensajeId: null, ultimoMensajeEntranteId: "msg-1", llaves: ["INACTIVIDAD:asp-1:msg-1"],
    eventoOrigenId: null, ocurrioEn: "2026-12-07T15:00:00.000Z", creadaEn: AHORA, estado: "PENDIENTE",
    atendidaEn: null, atendidaPor: null, accionAtencion: null, descartadaEn: null, descartadaPor: null,
    cerradaEn: null, causaCierre: null, eventoCierreId: null,
    detalle: { ultimoMensajeEntranteEn: "2026-11-30T15:00:00.000Z" }, actualizadaEn: AHORA, historial: undefined,
  });
  assert.deepEqual(alerta.historial, [{ accion: "CREADA", en: AHORA, colaboradorId: "00000252115" }]);
});

test("[EQ-163] crearAlerta rechaza datos incompletos o inconsistentes", () => {
  const base = { id: "a1", motivo: "CONTINGENCIA_BOT", aspiranteId: "asp-1", colaboradorId: "c1", mensajeId: "m1", ocurrioEn: AHORA, creadaEn: AHORA };
  const casos = [
    [{ motivo: "OTRO" }, "MOTIVO_INVALIDO"],
    [{ aspiranteId: "  " }, "DATOS_INVALIDOS"],
    [{ mensajeId: null }, "DATOS_INVALIDOS"],
    [{ colaboradorId: null }, "DATOS_INVALIDOS"],
    [{ ocurrioEn: "ayer" }, "DATOS_INVALIDOS"],
    [{ ocurrioEn: "2026-12-08T00:00:00Z" }, "DATOS_INVALIDOS"],
    [{ detalle: [1] }, "DATOS_INVALIDOS"],
    [{ id: "x".repeat(201) }, "DATOS_INVALIDOS"],
  ];
  for (const [cambio, codigo] of casos) assert.throws(() => crearAlerta({ ...base, ...cambio }), { codigo }, JSON.stringify(cambio));
  assert.throws(() => crearAlerta({ ...base, motivo: "SOLICITUD_HUMANA", conversacionId: "c" }), { codigo: "DATOS_INVALIDOS" }, "falta cicloId");
  assert.throws(() => crearAlerta({ ...base, motivo: "INACTIVIDAD" }), { codigo: "DATOS_INVALIDOS" }, "falta ultimoMensajeEntranteId");
  assert.equal(crearAlerta({ ...base, colaboradorId: null, campus: "GUAYMAS" }).campus, "GUAYMAS", "sin asignar va a la bandeja del campus");
});

test("[EQ-163] Llaves de deduplicación: por ciclo, por mensaje entrante y por episodio", () => {
  assert.deepEqual(llavesDeduplicacion({ motivo: "SOLICITUD_HUMANA", conversacionId: "c1", cicloId: "k1", mensajeId: "m1" }),
    ["SOLICITUD_HUMANA:c1:k1", "MENSAJE:m1"]);
  assert.deepEqual(llavesDeduplicacion({ motivo: "SOLICITUD_HUMANA", conversacionId: "c1", cicloId: "k1" }), ["SOLICITUD_HUMANA:c1:k1"]);
  assert.deepEqual(llavesDeduplicacion({ motivo: "CONTINGENCIA_BOT", mensajeId: "m1" }), ["MENSAJE:m1"]);
  assert.deepEqual(llavesDeduplicacion({ motivo: "INACTIVIDAD", aspiranteId: "a1", ultimoMensajeEntranteId: "m1" }), ["INACTIVIDAD:a1:m1"]);
  const humana = nuevaAlerta();
  const inactividad = nuevaAlerta({ motivo: "INACTIVIDAD" });
  assert.ok(!humana.llaves.some((l) => inactividad.llaves.includes(l)), "inactividad nunca se combina con la de un mensaje");
});

test("[EQ-163] Combinar: la solicitud humana pasa a principal; una alerta cerrada no cambia", () => {
  const contingencia = nuevaAlerta({ motivo: "CONTINGENCIA_BOT" });
  const humana = nuevaAlerta();
  const { alerta, cambio } = combinarAlerta(contingencia, humana, AHORA);
  assert.equal(cambio, true);
  assert.deepEqual([alerta.id, alerta.motivo, alerta.prioridad, alerta.motivosComplementarios, alerta.cicloId],
    [contingencia.id, "SOLICITUD_HUMANA", 1, ["CONTINGENCIA_BOT"], "ciclo-1"]);
  assert.equal(combinarAlerta(alerta, humana, AHORA).cambio, false, "repetir el mismo origen no cambia nada");
  const descartada = descartarAlerta(contingencia, { por: "c1", en: AHORA });
  assert.equal(combinarAlerta(descartada, humana, AHORA).alerta, descartada);
  assert.equal(contingencia.motivo, "CONTINGENCIA_BOT", "las funciones no modifican la alerta recibida");
});

test("[EQ-163] Transiciones: cada motivo se atiende con su acción y los estados finales no se reabren", () => {
  const humana = nuevaAlerta();
  const inactividad = nuevaAlerta({ motivo: "INACTIVIDAD" });
  assert.throws(() => atenderAlerta(humana, { accion: "RESPUESTA_ENVIADA", por: "c1", en: AHORA }), { codigo: "ACCION_NO_VALIDA" },
    "abrir o responder no atiende una solicitud humana: hay que tomar la conversación");
  assert.throws(() => atenderAlerta(inactividad, { accion: "TOMAR_CONVERSACION", por: "c1", en: AHORA }), { codigo: "ACCION_NO_VALIDA" });
  assert.throws(() => atenderAlerta(inactividad, { accion: "LEER", por: "c1", en: AHORA }), { codigo: "ACCION_NO_VALIDA" });
  const atendida = atenderAlerta(inactividad, { accion: "RESPUESTA_ENVIADA", por: "c1", en: AHORA });
  assert.equal(atendida.estado, "ATENDIDA");

  for (const transicion of [
    (a) => descartarAlerta(a, { por: "c1", en: AHORA }),
    (a) => atenderAlerta(a, { accion: "RESPUESTA_ENVIADA", por: "c1", en: AHORA }),
    (a) => cerrarAlertaAutomaticamente(a, { causa: "SOLICITUD_RECHAZADA", en: AHORA }),
    (a) => transferirAlerta(a, { colaboradorNuevo: "c2", en: AHORA }),
  ]) assert.throws(() => transicion(atendida), { codigo: "ALERTA_NO_PENDIENTE", status: 409 });

  assert.throws(() => cerrarAlertaAutomaticamente(humana, { causa: "OTRA", en: AHORA }), { codigo: "DATOS_INVALIDOS" });
  assert.throws(() => descartarAlerta(humana, { por: "", en: AHORA }), { codigo: "DATOS_INVALIDOS" });
  assert.equal(transferirAlerta(humana, { colaboradorNuevo: humana.colaboradorId, en: AHORA }), humana, "mismo colaborador: sin cambio");
});

test("[EQ-163] Cierre automático solo por ACEPTADA o RECHAZADA (no por CONSTANCIA_RECHAZADA)", () => {
  assert.equal(causaCierrePorEstado("ACEPTADA"), "SOLICITUD_ACEPTADA");
  assert.equal(causaCierrePorEstado("RECHAZADA"), "SOLICITUD_RECHAZADA");
  for (const estado of ["RECIBIDA", "EN_REVISION", "CONSTANCIA_RECHAZADA", undefined]) assert.equal(causaCierrePorEstado(estado), null, estado);
});

test("[EQ-163] Orden del panel y umbral de 168 h", () => {
  const alertas = [
    nuevaAlerta({ id: "i", motivo: "INACTIVIDAD", creadaEn: "2026-12-01T00:00:00Z", ocurrioEn: "2026-12-01T00:00:00Z" }),
    nuevaAlerta({ id: "h2", creadaEn: "2026-12-05T00:00:00Z", ocurrioEn: "2026-12-05T00:00:00Z" }),
    nuevaAlerta({ id: "c", motivo: "CONTINGENCIA_BOT", creadaEn: "2026-12-02T00:00:00Z", ocurrioEn: "2026-12-02T00:00:00Z" }),
    nuevaAlerta({ id: "h1", creadaEn: "2026-12-03T00:00:00Z", ocurrioEn: "2026-12-03T00:00:00Z" }),
  ];
  assert.deepEqual(alertas.sort(compararAlertas).map((a) => a.id), ["h1", "h2", "c", "i"]);

  const ultimo = "2026-11-30T15:00:00.000Z";
  assert.equal(superaUmbralInactividad(ultimo, "2026-12-07T14:59:59.999Z"), false);
  assert.equal(superaUmbralInactividad(ultimo, "2026-12-07T15:00:00.000Z"), true, "168 h exactas cuentan");
  assert.equal(superaUmbralInactividad(null, AHORA), false, "sin mensaje entrante no hay episodio (EQ-161 §3.3)");
});

// ---------------------------------------------------------------------------
// Repositorio en memoria (contrato compartido con PostgreSQL)
// ---------------------------------------------------------------------------
pruebasContratoRepositorioAlertas(test, "Memoria", async () => new RepositorioAlertasMemoria());

test("[EQ-163] Memoria: lo que devuelve es una copia; el módulo usa memoria por omisión", async () => {
  const modulo = crearModuloAlertas();
  assert.ok(modulo.repositorio instanceof RepositorioAlertasMemoria);
  for (const metodo of METODOS_REPOSITORIO_ALERTAS) {
    assert.equal(typeof RepositorioAlertasMemoria.prototype[metodo], "function", `memoria.${metodo}`);
    assert.equal(typeof RepositorioAlertasPostgres.prototype[metodo], "function", `postgres.${metodo}`);
  }
  const alerta = nuevaAlerta();
  const { alerta: guardada } = await modulo.repositorio.registrar(alerta);
  guardada.estado = "ATENDIDA";
  guardada.historial.push({ accion: "X" });
  assert.equal((await modulo.repositorio.obtener(alerta.id)).estado, "PENDIENTE");
  assert.equal((await modulo.repositorio.historial(alerta.id)).length, 1);
});

// ---------------------------------------------------------------------------
// PostgreSQL: SQL de la transacción y migración
// ---------------------------------------------------------------------------
test("[EQ-163] PostgreSQL: registrar bloquea cada llave en orden dentro de una transacción y hace ROLLBACK si falla", async () => {
  const consultas = [];
  const cliente = {
    async query(sql, params) {
      consultas.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
      if (sql.includes("INSERT INTO alertas.alerta (")) throw new Error("violación");
      return { rows: [] };
    },
    release() { consultas.push({ sql: "RELEASE" }); },
  };
  const repo = new RepositorioAlertasPostgres({ db: { query: cliente.query, connect: async () => cliente } });
  await assert.rejects(repo.registrar(nuevaAlerta()), /violación/);
  const sqls = consultas.map((c) => c.sql);
  assert.equal(sqls[0], "BEGIN");
  assert.deepEqual(consultas.slice(1, 3).map((c) => c.params), [["alertas.llave:MENSAJE:msg-1"], ["alertas.llave:SOLICITUD_HUMANA:conv-1:ciclo-1"]]);
  assert.match(sqls[1], /pg_advisory_xact_lock\(hashtext\(\$1\)\)/);
  assert.match(sqls[3], /FROM alertas\.alerta_llave WHERE llave = ANY/);
  assert.deepEqual(sqls.slice(-2), ["ROLLBACK", "RELEASE"]);
  assert.ok(!sqls.includes("COMMIT"));
  assert.throws(() => new RepositorioAlertasPostgres({}), /pool o cliente/);
});

test("[EQ-163] Migración 12: esquema alertas, estados, restricciones e índices del panel", () => {
  const sql = readFileSync(new URL("../docker/postgres/migrations/12_alertas.sql", import.meta.url), "utf8");
  for (const fragmento of [
    "CREATE SCHEMA IF NOT EXISTS alertas",
    "CREATE TABLE IF NOT EXISTS alertas.alerta (",
    "CREATE TABLE IF NOT EXISTS alertas.alerta_llave (",
    "CREATE TABLE IF NOT EXISTS alertas.alerta_historial (",
    "'PENDIENTE', 'ATENDIDA', 'DESCARTADA', 'CERRADA_AUTOMATICAMENTE'",
    "'SOLICITUD_HUMANA', 'CONTINGENCIA_BOT', 'INACTIVIDAD'",
    "ocurrio_en ", "creada_en ",
    "CONSTRAINT ck_alerta_prioridad_motivo",
    "CONSTRAINT ck_alerta_destino",
    "ix_alerta_pendientes_colaborador",
    "ix_alerta_pendientes_aspirante",
  ]) assert.ok(sql.includes(fragmento), fragmento);
  assert.ok(!/REFERENCES\s+(?!alertas\.)/i.test(sql), "sin llaves foráneas a otros esquemas");
  assert.ok(!/CREATE (TABLE|INDEX|SCHEMA) (?!IF NOT EXISTS)/.test(sql), "se puede volver a ejecutar");
});
