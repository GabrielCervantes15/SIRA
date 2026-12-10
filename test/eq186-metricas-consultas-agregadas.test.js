/**
 * Pruebas para EQ-186 / [HU11-3]:
 * Consultas agregadas con índices y tabla de cupos para métricas.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  RepositorioMonitoreoMemoria,
  RepositorioMonitoreoPostgres,
  crearModuloMonitoreo,
} from "../src/modulos/monitoreo/index.js";
import {
  ErrorMetricas,
  RepositorioCuposMemoria,
  RepositorioCuposPostgres,
  VALOR_SIN_ASIGNAR,
  crearModuloMetricas,
  validarFiltrosMetricas,
  validarOfertaCupo,
} from "../src/modulos/metricas/index.js";

test("[EQ-186] Migración 13: esquema metricas, índices compuestos en aspirantes, semilla idempotente y sin FKs cruzadas", () => {
  const sql = readFileSync(
    path.join(process.cwd(), "docker/postgres/migrations/13_metricas_indices_y_cupos.sql"),
    "utf8"
  );
  const { aspirantes } = JSON.parse(
    readFileSync(path.join(process.cwd(), "datos-semilla/aspirantes.json"), "utf8")
  );
  const cuposJson = JSON.parse(
    readFileSync(path.join(process.cwd(), "datos-semilla/cupos-metricas.json"), "utf8")
  );

  assert.ok(/CREATE SCHEMA IF NOT EXISTS metricas\b/i.test(sql));
  assert.ok(/CREATE TABLE IF NOT EXISTS metricas\.oferta_cupo\b/i.test(sql));
  assert.ok(/PRIMARY KEY\s*\(\s*periodo\s*,\s*campus\s*,\s*carrera\s*\)/i.test(sql));
  assert.ok(/CHECK\s*\(\s*cupo IS NULL OR cupo >= 0\s*\)/i.test(sql));
  assert.equal(/\bREFERENCES\b/i.test(sql), false, "No debe crear FKs cruzadas (ADR-001)");

  assert.ok(
    /CREATE INDEX IF NOT EXISTS idx_aspirantes_metricas_filtros\s+ON aspirantes\.aspirantes\s*\(\s*periodo\s*,\s*campus\s*,\s*carrera_solicitada\s*,\s*colaborador_id\s*\)/i.test(sql)
  );
  assert.ok(
    /CREATE INDEX IF NOT EXISTS idx_aspirantes_periodo_estado\s+ON aspirantes\.aspirantes\s*\(\s*periodo\s*,\s*estado_solicitud\s*\)/i.test(sql)
  );
  assert.ok(/ON CONFLICT\s*\(\s*periodo\s*,\s*campus\s*,\s*carrera\s*\)\s*DO NOTHING/i.test(sql));

  // Todas las combinaciones periodo|campus|carrera de aspirantes.json deben existir en cupos-metricas.json y SQL
  const clavesJson = new Set(
    cuposJson.ofertas.map((o) => `${o.periodo}|${o.campus}|${o.carrera}`)
  );
  assert.equal(cuposJson.ofertas.length, 48);
  for (const a of aspirantes) {
    const clave = `${a.periodo}|${a.campus}|${a.carreraSolicitada}`;
    assert.ok(clavesJson.has(clave), `Falta cupo para ${clave}`);
    assert.ok(sql.includes(`'${a.periodo}', '${a.campus}', '${a.carreraSolicitada}'`));
  }
});

test("[EQ-186] RepositorioMonitoreoMemoria.obtenerResumenAgregado deduplica por id, filtra sin-asignar y combina por intersección", async () => {
  const repo = new RepositorioMonitoreoMemoria({
    aspirantes: [
      { id: "a1", periodo: "2027-1", campus: "Campus Obregón Centro", carreraSolicitada: "Ingeniería en Software", colaboradorId: "colab-001", estadoSolicitud: "ACEPTADA", vecesNotificado: 3 },
      // Duplicado accidental del mismo aspirante.id: debe contarse una sola vez
      { id: "a1", periodo: "2027-1", campus: "Campus Obregón Centro", carreraSolicitada: "Ingeniería en Software", colaboradorId: "colab-001", estadoSolicitud: "ACEPTADA", vecesNotificado: 3 },
      { id: "a2", periodo: "2027-1", campus: "Campus Obregón Centro", carreraSolicitada: "Ingeniería en Software", colaboradorId: "colab-001", estadoSolicitud: "RECHAZADA", vecesNotificado: 0 },
      { id: "a3", periodo: "2027-1", campus: "Campus Obregón Centro", carreraSolicitada: "Ingeniería en Software", colaboradorId: null, estadoSolicitud: "CONSTANCIA_RECHAZADA", vecesNotificado: 1 },
      { id: "a4", periodo: "2027-1", campus: "Campus Guaymas", carreraSolicitada: "Ingeniería Industrial", colaboradorId: "", estadoSolicitud: "EN_REVISION", vecesNotificado: 2 },
      { id: "a5", periodo: "2027-1", campus: "Campus Guaymas", carreraSolicitada: "Ingeniería Industrial", colaboradorId: "colab-002", estadoSolicitud: "RECIBIDA", vecesNotificado: 0 },
      { id: "a6", periodo: "2027-1", campus: "Campus Guaymas", carreraSolicitada: "Ingeniería Industrial", colaboradorId: "colab-002", estadoSolicitud: "ESTADO_RARO", vecesNotificado: 0 },
      { id: "a7", periodo: "2026-2", campus: "Campus Obregón Centro", carreraSolicitada: "Ingeniería en Software", colaboradorId: "colab-001", estadoSolicitud: "ACEPTADA", vecesNotificado: 1 },
    ],
  });

  // Todo 2027-1 (sin filtro de colaborador: incluye sin asignar y asignados)
  const total2027 = await repo.obtenerResumenAgregado({ periodo: "2027-1" });
  assert.equal(total2027.total, 6);
  assert.equal(total2027.aceptadas, 1);
  assert.equal(total2027.rechazadas, 1);
  assert.equal(total2027.concluidas, 2);
  assert.equal(total2027.pendientes, 3);
  assert.equal(total2027.notificados, 3);
  assert.equal(total2027.desconocidos, 1);
  assert.deepEqual(total2027.catalogos.periodos, ["2026-2", "2027-1"]);

  // Filtro sin-asignar: a3 y a4 (uno null, otro cadena vacía)
  const sinAsignar = await repo.obtenerResumenAgregado({
    periodo: "2027-1",
    colaboradorId: VALOR_SIN_ASIGNAR,
  });
  assert.equal(sinAsignar.total, 2);
  assert.equal(sinAsignar.pendientes, 2);
  assert.equal(sinAsignar.notificados, 2);

  // Intersección AND: periodo + campus + carrera + colaboradorId (usando ID institucional equivalente)
  const interseccion = await repo.obtenerResumenAgregado({
    periodo: "2027-1",
    campus: "Campus Obregón Centro",
    carrera: "Ingeniería en Software",
    colaboradorId: "00000252115",
  });
  assert.equal(interseccion.total, 2);
  assert.equal(interseccion.aceptadas, 1);
  assert.equal(interseccion.rechazadas, 1);
  assert.equal(interseccion.concluidas, 2);
  assert.equal(interseccion.pendientes, 0);
  assert.equal(interseccion.notificados, 1);
});

test("[EQ-186] moduloMonitoreo.metricas reproduce los conteos reales por periodo de EQ-184", async () => {
  const moduloMonitoreo = crearModuloMonitoreo();
  const r261 = await moduloMonitoreo.metricas.obtenerResumenAgregado({ periodo: "2026-1" });
  const r262 = await moduloMonitoreo.metricas.obtenerResumenAgregado({ periodo: "2026-2" });
  const r271 = await moduloMonitoreo.metricas.obtenerResumenAgregado({ periodo: "2027-1" });

  assert.equal(r261.total, 44);
  assert.equal(r261.aceptadas, 7);
  assert.equal(r261.rechazadas, 4);
  assert.equal(r261.pendientes, 33);

  assert.equal(r262.total, 43);
  assert.equal(r262.aceptadas, 11);
  assert.equal(r262.rechazadas, 3);
  assert.equal(r262.pendientes, 29);

  assert.equal(r271.total, 69);
  assert.equal(r271.aceptadas, 11);
  assert.equal(r271.rechazadas, 9);
  assert.equal(r271.pendientes, 49);
});

test("[EQ-186] RepositorioMonitoreoPostgres genera COUNT(DISTINCT id) y filtro IS NULL para sin-asignar", async () => {
  const consultas = [];
  const dbSimulado = {
    async query(sql, params = []) {
      consultas.push({ sql, params });
      if (sql.includes("COUNT(DISTINCT id)")) {
        return {
          rows: [{
            total: 10,
            aceptadas: 3,
            rechazadas: 2,
            pendientes: 5,
            notificados: 4,
            desconocidos: 0,
          }],
        };
      }
      return {
        rows: [{
          periodos: ["2027-1"],
          campus: ["Campus Obregón Centro"],
          carreras: ["Ingeniería en Software"],
          colaboradores: ["00000252115"],
        }],
      };
    },
  };

  const repoPg = new RepositorioMonitoreoPostgres({ db: dbSimulado });
  const resumen = await repoPg.obtenerResumenAgregado({
    periodo: "2027-1",
    campus: "Campus Obregón Centro",
    colaboradorId: "sin-asignar",
  });

  assert.equal(resumen.total, 10);
  assert.equal(resumen.concluidas, 5);
  assert.equal(resumen.pendientes, 5);
  assert.deepEqual(resumen.catalogos.periodos, ["2027-1"]);

  const consultaAgregada = consultas.find((c) => c.sql.includes("COUNT(DISTINCT id)"));
  assert.ok(consultaAgregada.sql.includes("colaborador_id IS NULL"));
  assert.deepEqual(consultaAgregada.params, ["2027-1", "Campus Obregón Centro"]);
});

test("[EQ-186] RepositorioCuposMemoria, RepositorioCuposPostgres y crearModuloMetricas", async () => {
  // Validaciones puras
  assert.throws(
    () => validarFiltrosMetricas({ periodo: "" }, { requerirPeriodo: true }),
    (err) => err instanceof ErrorMetricas && err.status === 400
  );
  assert.throws(
    () => validarOfertaCupo({ periodo: "2027-1", campus: "Campus Guaymas", carrera: "X", cupo: -1 }),
    (err) => err instanceof ErrorMetricas && err.status === 400
  );

  // Cupos en memoria con oferta con cupo null
  const repoCuposMem = new RepositorioCuposMemoria({
    periodoVigente: "2027-1",
    ofertas: [
      { periodo: "2027-1", campus: "Campus Guaymas", carrera: "Ingeniería Industrial", cupo: 22, fuente: "DEMO" },
      { periodo: "2027-1", campus: "Campus Guaymas", carrera: "Ingeniería en Software", cupo: 30, fuente: "DEMO" },
      { periodo: "2027-1", campus: "Campus Navojoa", carrera: "Ingeniería Industrial", cupo: null, fuente: "DEMO" },
    ],
  });

  const guaymas = await repoCuposMem.obtenerCupoAgregado({
    periodo: "2027-1",
    campus: "Campus Guaymas",
  });
  assert.equal(guaymas.cupoTotal, 52);
  assert.equal(guaymas.ofertasConsideradas, 2);

  // Al incluir una oferta con cupo null, cupoTotal pasa a null
  const todo = await repoCuposMem.obtenerCupoAgregado({ periodo: "2027-1" });
  assert.equal(todo.cupoTotal, null);
  assert.equal(todo.ofertasSinCupo, 1);

  // Integración módulo métricas <-> monitoreo.metricas
  const moduloMonitoreo = crearModuloMonitoreo();
  const moduloMetricas = crearModuloMetricas({
    obtenerResumenAgregado: (filtros) => moduloMonitoreo.metricas.obtenerResumenAgregado(filtros),
  });
  assert.equal(await moduloMetricas.obtenerPeriodoVigente(), "2027-1");
  const resumenM = await moduloMetricas.obtenerResumenAgregado({ periodo: "2027-1" });
  const cupoM = await moduloMetricas.obtenerCupoAgregado({ periodo: "2027-1" });
  assert.equal(resumenM.total, 69);
  assert.equal(cupoM.ofertasConsideradas, 16);
  assert.ok(cupoM.cupoTotal > 0);

  // RepositorioCuposPostgres simulado
  const consultasPg = [];
  const repoCuposPg = new RepositorioCuposPostgres({
    db: {
      async query(sql, params = []) {
        consultasPg.push({ sql, params });
        if (sql.includes("INSERT INTO metricas.oferta_cupo")) {
          return {
            rows: [{
              periodo: params[0],
              campus: params[1],
              carrera: params[2],
              cupo: params[3],
              fuente: params[4],
              actualizadoEn: new Date("2026-12-10T00:00:00Z"),
              actualizadoPor: params[5],
            }],
          };
        }
        return {
          rows: [{
            ofertasConsideradas: 2,
            ofertasConCupo: 2,
            ofertasSinCupo: 0,
            sumaCupo: 80,
            fuentes: ["DEMO"],
          }],
        };
      },
    },
  });

  const aggPg = await repoCuposPg.obtenerCupoAgregado({
    periodo: "2027-1",
    campus: "Campus Obregón Centro",
  });
  assert.equal(aggPg.cupoTotal, 80);
  assert.equal(aggPg.ofertasConsideradas, 2);

  const guardada = await repoCuposPg.guardarOferta({
    periodo: "2027-1",
    campus: "Campus Obregón Centro",
    carrera: "Ingeniería en Software",
    cupo: 45,
    fuente: "INSTITUCIONAL",
    actualizadoPor: "00000100001",
  });
  assert.equal(guardada.cupo, 45);
  assert.equal(guardada.fuente, "INSTITUCIONAL");
  assert.ok(consultasPg.some((q) => q.sql.includes("ON CONFLICT (periodo, campus, carrera) DO UPDATE")));
});
