/**
 * Pruebas unitarias, de contrato e integración para EQ-148 / [HU10-3]:
 * Modelo de datos de conocimiento y unificación con el catálogo de preparatorias semilla.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { crearServidor } from "../src/servidor.js";
import {
  ErrorConocimiento,
  METODOS_REPOSITORIO_CONOCIMIENTO,
  RepositorioConocimientoMemoria,
  RepositorioConocimientoPostgres,
  crearModuloConocimiento,
  implementaRepositorioConocimiento,
  normalizarCct,
  validarCategoriaFaq,
  validarCct,
  validarPreguntaFaq,
  validarPreparatoria,
} from "../src/modulos/conocimiento/index.js";
import { RepositorioMonitoreoPostgres } from "../src/modulos/monitoreo/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

async function iniciarSesionColaborador(puerto, idInstitucional = "00000252115") {
  const respuesta = await fetch(`http://127.0.0.1:${puerto}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identificador: idInstitucional, password: "Password123!" }),
  });
  assert.equal(respuesta.status, 200);
  const cookie = respuesta.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  return cookie;
}

// =============================================================================
// 1. Migración SQL 11_esquema_conocimiento.sql
// =============================================================================

test("[EQ-148] Migración 11_esquema_conocimiento.sql define esquema, 6 tablas, restricciones y cero FKs entre esquemas", () => {
  const ruta = path.join(ROOT, "docker/postgres/migrations/11_esquema_conocimiento.sql");
  const sql = readFileSync(ruta, "utf8");

  assert.match(sql, /CREATE SCHEMA IF NOT EXISTS conocimiento;/);
  for (const tabla of [
    "conocimiento.preparatoria",
    "conocimiento.tipo_documento",
    "conocimiento.preparatoria_documento",
    "conocimiento.preparatoria_tramite",
    "conocimiento.faq_categoria",
    "conocimiento.faq_pregunta",
  ]) {
    assert.ok(
      sql.includes(`CREATE TABLE IF NOT EXISTS ${tabla}`),
      `Falta tabla idempotente ${tabla}`
    );
  }

  // Propiedad de esquemas (ADR-001): ninguna FK hacia otros esquemas.
  assert.doesNotMatch(sql, /REFERENCES\s+(aspirantes|usuarios|mensajes|notificaciones|auditoria)\./i);

  // Unicidad parcial de CCT normalizada y unicidad funcional de alias/categoría.
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS uq_preparatoria_cct[\s\S]*WHERE cct IS NOT NULL;/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS uq_preparatoria_alias_norm/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS uq_faq_categoria_nombre/);

  // CHECK de alcance FAQ (RN-146-10 y RN-146-11).
  assert.match(sql, /CHECK\s*\(\s*alcance IN \('GENERAL', 'ESPECIFICO'\)\s*\)/);
  assert.match(sql, /CONSTRAINT ck_faq_alcance_programa CHECK/);

  // CA-146-08: faq_pregunta.categoria_id NO debe tener ON DELETE CASCADE.
  const bloqueFaq = sql.slice(
    sql.indexOf("CREATE TABLE IF NOT EXISTS conocimiento.faq_pregunta"),
    sql.indexOf("CREATE INDEX IF NOT EXISTS idx_faq_pregunta_categoria_orden")
  );
  assert.match(bloqueFaq, /REFERENCES conocimiento\.faq_categoria\(id\)/);
  assert.doesNotMatch(bloqueFaq, /ON DELETE CASCADE/i);

  // Semillas idempotentes.
  assert.ok((sql.match(/ON CONFLICT[\s\S]*?DO NOTHING;/g) || []).length >= 6);
});

// =============================================================================
// 2. Semilla unificada datos-semilla/conocimiento.json
// =============================================================================

test("[EQ-148] datos-semilla/conocimiento.json conserva las 12 preparatorias exactas de aspirantes.json y los tipos de documento de mensajes-ia.json", () => {
  const conocimiento = JSON.parse(
    readFileSync(path.join(ROOT, "datos-semilla/conocimiento.json"), "utf8")
  );
  const aspirantes = JSON.parse(
    readFileSync(path.join(ROOT, "datos-semilla/aspirantes.json"), "utf8")
  );
  const mensajesIa = JSON.parse(
    readFileSync(path.join(ROOT, "datos-semilla/mensajes-ia.json"), "utf8")
  );

  const prepasAspirantes = Array.from(
    new Set(aspirantes.aspirantes.map((a) => a.preparatoriaProcedencia).filter(Boolean))
  ).sort();
  const prepasConocimiento = conocimiento.preparatorias.map((p) => p.alias).sort();

  assert.equal(prepasAspirantes.length, 12);
  assert.deepEqual(prepasConocimiento, prepasAspirantes);

  const tiposEsperados = Array.from(
    new Set(
      (mensajesIa.mensajes || [])
        .flatMap((m) => m.llaves || [])
        .filter((l) => l.tipo === "Documento")
        .map((l) => l.valor)
    )
  ).sort();
  const tiposConocimiento = conocimiento.tiposDocumento.map((t) => t.nombre).sort();
  assert.deepEqual(tiposConocimiento, tiposEsperados);

  const faqsMensajesIa = (mensajesIa.mensajes || [])
    .flatMap((m) => m.llaves || [])
    .filter((l) => l.tipo === "FAQ")
    .map((l) => l.valor);
  const preguntasConocimiento = new Set(conocimiento.preguntasFaq.map((p) => p.pregunta));
  for (const faq of faqsMensajesIa) {
    assert.ok(preguntasConocimiento.has(faq), `Falta pregunta FAQ semilla de mensajes-ia.json: ${faq}`);
  }

  // Todas las preguntas semilla pasan la validación de dominio y cubren GENERAL y ESPECIFICO.
  assert.ok(conocimiento.categoriasFaq.length >= 2);
  assert.ok(conocimiento.preguntasFaq.length >= 7);
  const alcances = new Set(conocimiento.preguntasFaq.map((p) => p.alcance));
  assert.ok(alcances.has("GENERAL"));
  assert.ok(alcances.has("ESPECIFICO"));
  for (const pregunta of conocimiento.preguntasFaq) {
    assert.doesNotThrow(() => validarPreguntaFaq(pregunta));
  }
});

// =============================================================================
// 3. Validaciones de dominio (RN-146-02 a RN-146-11)
// =============================================================================

test("[EQ-148] Validaciones de dominio: CCT opcional/normalizada, preparatoria, categoría y alcance FAQ", () => {
  assert.equal(normalizarCct(null), null);
  assert.equal(normalizarCct("   "), null);
  assert.equal(validarCct(""), null);
  assert.equal(validarCct("  26dct0037g "), "26DCT0037G");

  assert.throws(
    () => validarCct("INVALIDA"),
    (err) => err instanceof ErrorConocimiento && err.status === 400 && err.codigo === "CCT_INVALIDA"
  );

  const prep = validarPreparatoria({
    alias: "  Prepa ITSON Demo ",
    nombreCompleto: "  Preparatoria Institucional Demo ",
    cct: " 26ecb0099x ",
  });
  assert.equal(prep.alias, "Prepa ITSON Demo");
  assert.equal(prep.cct, "26ECB0099X");
  assert.equal(prep.activo, true);

  assert.throws(
    () => validarPreparatoria({ alias: "", nombreCompleto: "Sin alias" }),
    (err) => err instanceof ErrorConocimiento && err.status === 400 && err.codigo === "PREPARATORIA_INVALIDA"
  );

  assert.throws(
    () => validarCategoriaFaq({ nombre: "Categoría vacía", preguntas: [] }),
    (err) => err instanceof ErrorConocimiento && err.status === 400 && err.codigo === "CATEGORIA_FAQ_INVALIDA"
  );

  assert.throws(
    () => validarPreguntaFaq({ pregunta: "¿Cuál?", respuesta: "R", alcance: "ESPECIFICO" }),
    (err) => err instanceof ErrorConocimiento && err.status === 400 && err.codigo === "FAQ_INVALIDA"
  );

  assert.throws(
    () =>
      validarPreguntaFaq({
        pregunta: "¿Cuál?",
        respuesta: "R",
        alcance: "GENERAL",
        programaOProceso: "Ingeniería en Software",
      }),
    (err) => err instanceof ErrorConocimiento && err.status === 400 && err.codigo === "FAQ_INVALIDA"
  );

  const faqEspecifica = validarPreguntaFaq({
    pregunta: "¿Cuál es el requisito de Software?",
    respuesta: "Consultar Oferta Educativa.",
    alcance: "especifico",
    programaOProceso: "Ingeniería en Software",
  });
  assert.equal(faqEspecifica.alcance, "ESPECIFICO");
  assert.equal(faqEspecifica.programaOProceso, "Ingeniería en Software");
});

// =============================================================================
// 4. RepositorioConocimientoMemoria (contrato, unicidad, integridad y rollback)
// =============================================================================

test("[EQ-148] RepositorioConocimientoMemoria implementa el contrato, valida CCT única y soporta búsqueda sin acentos", async () => {
  const repo = new RepositorioConocimientoMemoria();
  assert.equal(implementaRepositorioConocimiento(repo), true);
  assert.equal(METODOS_REPOSITORIO_CONOCIMIENTO.length, 25);

  const iniciales = await repo.listarPreparatorias();
  assert.equal(iniciales.length, 12);

  // Búsqueda insensible a acentos y mayúsculas.
  const buscadas = await repo.listarPreparatorias({ busqueda: "obregon" });
  assert.ok(buscadas.some((p) => p.alias === "COBACH Obregón 1"));
  assert.ok(buscadas.some((p) => p.alias === "Bachilleres de Sonora Plantel Obregón"));

  const porNombre = await repo.obtenerPreparatoriaPorNombre("cobach obregon 1");
  assert.equal(porNombre?.id, "prep-cobach-obregon-1");

  // Varias preparatorias sin CCT están permitidas (RN-146-03).
  const sinCct1 = await repo.crearPreparatoria({
    alias: "Prepa Sin CCT 1",
    nombreCompleto: "Preparatoria Sin Clave 1",
    cct: null,
  });
  const sinCct2 = await repo.crearPreparatoria({
    alias: "Prepa Sin CCT 2",
    nombreCompleto: "Preparatoria Sin Clave 2",
    cct: "   ",
  });
  assert.equal(sinCct1.cct, null);
  assert.equal(sinCct2.cct, null);

  // CCT duplicada con minúsculas y espacios debe rechazarse con 409 CCT_DUPLICADA.
  await assert.rejects(
    () =>
      repo.crearPreparatoria({
        alias: "Prepa CCT Repetida",
        nombreCompleto: "Preparatoria CCT Repetida",
        cct: "  26dct0037g ",
      }),
    (err) => err instanceof ErrorConocimiento && err.status === 409 && err.codigo === "CCT_DUPLICADA"
  );

  // Alias duplicado (sin acentos/mayúsculas) -> 409 PREPARATORIA_DUPLICADA.
  await assert.rejects(
    () =>
      repo.crearPreparatoria({
        alias: "cobach obregon 1",
        nombreCompleto: "Otro Nombre",
      }),
    (err) =>
      err instanceof ErrorConocimiento &&
      err.status === 409 &&
      err.codigo === "PREPARATORIA_DUPLICADA"
  );
});

test("[EQ-148] RepositorioConocimientoMemoria administra documentos fijos, trámites en cascada y protege categorías FAQ con preguntas (CA-146-08)", async () => {
  const repo = new RepositorioConocimientoMemoria();

  const tipos = await repo.listarTiposDocumento();
  assert.equal(tipos.length, 2);

  const nueva = await repo.crearPreparatoria({
    alias: "Prepa Prueba Trámites",
    nombreCompleto: "Preparatoria Prueba Trámites",
    cct: "26ECB0999A",
  });

  // Rechaza tipo de documento fuera del catálogo común fijo (RN-146-05).
  await assert.rejects(
    () =>
      repo.guardarDocumentoDePreparatoria(nueva.id, {
        tipoDocumentoId: "tipo-inexistente",
        instrucciones: "Acudir a oficina.",
      }),
    (err) =>
      err instanceof ErrorConocimiento &&
      err.status === 400 &&
      err.codigo === "TIPO_DOCUMENTO_INVALIDO"
  );

  // Upsert de documento y CRUD de trámite hijo independiente.
  const doc1 = await repo.guardarDocumentoDePreparatoria(nueva.id, {
    tipoDocumentoId: "certificado",
    instrucciones: "Versión inicial.",
  });
  const doc2 = await repo.guardarDocumentoDePreparatoria(nueva.id, {
    tipoDocumentoId: "certificado",
    instrucciones: "Versión actualizada.",
    areaResponsable: "Control Escolar",
  });
  assert.equal(doc2.id, doc1.id);
  assert.equal(doc2.instrucciones, "Versión actualizada.");

  const tramite = await repo.crearTramiteDePreparatoria(nueva.id, {
    nombre: "Constancia con sello",
    descripcion: "Solicitar en ventanilla.",
    orden: 1,
  });
  assert.equal((await repo.listarTramitesDePreparatoria(nueva.id)).length, 1);

  // Al eliminar preparatoria se eliminan sus documentos y trámites hijos.
  assert.equal(await repo.eliminarPreparatoria(nueva.id), true);
  assert.equal((await repo.listarDocumentosDePreparatoria(nueva.id)).length, 0);
  assert.equal((await repo.listarTramitesDePreparatoria(nueva.id)).length, 0);
  assert.equal(await repo.eliminarTramiteDePreparatoria(nueva.id, tramite.id), false);

  // Categoría FAQ con pregunta inicial y protección CA-146-08.
  const cat = await repo.crearCategoriaFaq({
    nombre: "Becas y pagos",
    orden: 3,
    preguntas: [
      {
        pregunta: "¿Cuándo abre la convocatoria de becas?",
        respuesta: "Al inicio de cada semestre.",
        alcance: "GENERAL",
      },
    ],
  });
  assert.equal(cat.preguntas.length, 1);

  await assert.rejects(
    () => repo.eliminarCategoriaFaq(cat.id),
    (err) =>
      err instanceof ErrorConocimiento &&
      err.status === 409 &&
      err.codigo === "CATEGORIA_CON_PREGUNTAS"
  );

  // Una vez eliminadas sus preguntas, sí puede eliminarse la categoría.
  assert.equal(await repo.eliminarPreguntaFaq(cat.preguntas[0].id), true);
  assert.equal(await repo.eliminarCategoriaFaq(cat.id), true);
});

test("[EQ-148] RepositorioConocimientoMemoria revierte cambios cuando falla una transacción", async () => {
  const repo = new RepositorioConocimientoMemoria();
  const totalAntes = (await repo.listarPreparatorias()).length;

  await assert.rejects(
    () =>
      repo.transaccion(async (tx) => {
        await tx.crearPreparatoria({
          alias: "Prepa Temporal Rollback",
          nombreCompleto: "Preparatoria Temporal Rollback",
          cct: "26ECB0777Z",
        });
        throw new Error("Fallo simulado dentro de transacción");
      }),
    /Fallo simulado/
  );

  const totalDespues = (await repo.listarPreparatorias()).length;
  assert.equal(totalDespues, totalAntes);
  assert.equal(await repo.obtenerPreparatoriaPorNombre("Prepa Temporal Rollback"), null);
});

// =============================================================================
// 5. RepositorioConocimientoPostgres y RepositorioMonitoreoPostgres (pool doble)
// =============================================================================

test("[EQ-148] RepositorioConocimientoPostgres traduce errores 23505/23503 y maneja BEGIN/COMMIT/ROLLBACK", async () => {
  const consultas = [];
  let liberado = 0;

  const clienteFalso = {
    async query(sql, params) {
      consultas.push({ sql: sql.trim(), params });
      if (sql.includes("INSERT INTO conocimiento.preparatoria")) {
        const err = new Error("duplicate key value violates unique constraint");
        err.code = "23505";
        err.constraint = "uq_preparatoria_cct";
        throw err;
      }
      return { rows: [], rowCount: 0 };
    },
    release() {
      liberado += 1;
    },
  };

  const poolFalso = {
    async query(sql, params) {
      consultas.push({ sql: sql.trim(), params });
      if (sql.includes("FROM conocimiento.faq_pregunta WHERE categoria_id")) {
        return { rows: [{ "?column?": 1 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    async connect() {
      return clienteFalso;
    },
  };

  const repoPg = new RepositorioConocimientoPostgres({ db: poolFalso });
  assert.equal(implementaRepositorioConocimiento(repoPg), true);

  // Transacción fallida por CCT duplicada (23505) ejecuta BEGIN -> ROLLBACK -> release y lanza 409 CCT_DUPLICADA.
  await assert.rejects(
    () =>
      repoPg.transaccion(async (tx) => {
        await tx.crearPreparatoria({
          alias: "Prepa PG",
          nombreCompleto: "Preparatoria PG",
          cct: "26DCT0037G",
        });
      }),
    (err) => err instanceof ErrorConocimiento && err.status === 409 && err.codigo === "CCT_DUPLICADA"
  );
  assert.equal(consultas[0].sql, "BEGIN");
  assert.equal(consultas[consultas.length - 1].sql, "ROLLBACK");
  assert.equal(liberado, 1);

  // Transacción exitosa ejecuta BEGIN -> COMMIT -> release.
  consultas.length = 0;
  await repoPg.transaccion(async (tx) => {
    await tx.listarTiposDocumento();
  });
  assert.equal(consultas[0].sql, "BEGIN");
  assert.equal(consultas[consultas.length - 1].sql, "COMMIT");
  assert.equal(liberado, 2);

  // Eliminar categoría con preguntas bloquea con 409 CATEGORIA_CON_PREGUNTAS.
  await assert.rejects(
    () => repoPg.eliminarCategoriaFaq("cat-documentos"),
    (err) =>
      err instanceof ErrorConocimiento &&
      err.status === 409 &&
      err.codigo === "CATEGORIA_CON_PREGUNTAS"
  );
});

test("[EQ-148] RepositorioMonitoreoPostgres.contarAspirantesPorPreparatoria agrupa por preparatoria_procedencia", async () => {
  let sqlEjecutado = "";
  const repoMonitoreoPg = new RepositorioMonitoreoPostgres({
    db: {
      async query(sql) {
        sqlEjecutado = sql;
        return {
          rows: [
            { preparatoria: "CBTIS 37", total: 17 },
            { preparatoria: "COBACH Guaymas", total: 20 },
          ],
        };
      },
    },
  });

  const conteo = await repoMonitoreoPg.contarAspirantesPorPreparatoria();
  assert.match(sqlEjecutado, /FROM aspirantes\.aspirantes/);
  assert.match(sqlEjecutado, /GROUP BY preparatoria_procedencia/);
  assert.deepEqual(conteo, { "CBTIS 37": 17, "COBACH Guaymas": 20 });
});

// =============================================================================
// 6. Integración entre Conocimiento y Monitoreo vía servidor
// =============================================================================

test("[EQ-148] Integración: crear preparatoria en Conocimiento la refleja en GET /api/monitoreo/filtros y conteo coincide con aspirantes.json", async () => {
  const servidor = crearServidor();
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  const puerto = servidor.address().port;

  try {
    assert.ok(servidor.modulos.conocimiento);
    assert.ok(servidor.modulos.monitoreo.cartera.contarAspirantesPorPreparatoria);

    // 1. Verificar conteo exacto de aspirantes por preparatoria contra aspirantes.json.
    const aspirantesJson = JSON.parse(
      readFileSync(path.join(ROOT, "datos-semilla/aspirantes.json"), "utf8")
    );
    const esperado = {};
    for (const asp of aspirantesJson.aspirantes) {
      esperado[asp.preparatoriaProcedencia] = (esperado[asp.preparatoriaProcedencia] || 0) + 1;
    }

    const conteoMonitoreo =
      await servidor.modulos.monitoreo.cartera.contarAspirantesPorPreparatoria();
    const conteoConocimiento =
      await servidor.modulos.conocimiento.contarAspirantesPorPreparatoria();

    assert.deepEqual(conteoMonitoreo, esperado);
    assert.deepEqual(conteoConocimiento, esperado);
    assert.equal(Object.keys(conteoConocimiento).length, 12);
    assert.equal(
      Object.values(conteoConocimiento).reduce((acc, n) => acc + n, 0),
      aspirantesJson.aspirantes.length
    );

    // 2. Crear una nueva preparatoria en Conocimiento y confirmar que aparece en GET /api/monitoreo/filtros.
    const aliasNueva = "CBTIS 999 Nueva Integración";
    await servidor.modulos.conocimiento.repositorio.crearPreparatoria({
      alias: aliasNueva,
      nombreCompleto: "Centro de Bachillerato Tecnológico Industrial y de Servicios No. 999",
      cct: "26DCT0999K",
    });

    const cookie = await iniciarSesionColaborador(puerto);
    const resp = await fetch(`http://127.0.0.1:${puerto}/api/monitoreo/filtros`, {
      headers: { Cookie: cookie },
    });
    assert.equal(resp.status, 200);
    const filtros = await resp.json();

    assert.ok(
      filtros.preparatorias.includes(aliasNueva),
      `Expected ${aliasNueva} in filtros.preparatorias`
    );
    assert.ok(filtros.preparatorias.includes("CBTIS 37"));
    assert.equal(filtros.preparatorias.length, 13);

    // 3. Verificar crearModuloConocimiento standalone con repositorio por defecto.
    const moduloStandalone = crearModuloConocimiento();
    const nombres = await moduloStandalone.catalogoPreparatorias.listarNombresPreparatorias();
    assert.equal(nombres.length, 12);
  } finally {
    await new Promise((resolve) => servidor.close(resolve));
  }
});
