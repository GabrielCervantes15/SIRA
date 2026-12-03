/**
 * Adaptador PostgreSQL para IRepositorioConocimiento (esquema `conocimiento`, HU 10 · EQ-148).
 *
 * Opera exclusivamente sobre el esquema `conocimiento` (ADR-001) mediante consultas
 * SQL parametrizadas y traduce restricciones de unicidad/integridad a `ErrorConocimiento`.
 */
import { randomUUID } from "node:crypto";
import { ErrorConocimiento } from "../dominio/errores.js";
import {
  normalizarTextoBusqueda,
  validarCategoriaFaq,
  validarDocumentoPreparatoria,
  validarPreguntaFaq,
  validarPreparatoria,
  validarTramitePreparatoria,
} from "../dominio/validaciones-conocimiento.js";

const COLS_PREPARATORIA = `
  id,
  alias,
  nombre_completo AS "nombreCompleto",
  cct,
  direccion,
  logo_ruta AS "logoRuta",
  logo_mime AS "logoMime",
  informacion_adicional AS "informacionAdicional",
  activo,
  created_at AS "createdAt",
  updated_at AS "updatedAt"
`;

const COLS_DOCUMENTO = `
  id,
  preparatoria_id AS "preparatoriaId",
  tipo_documento_id AS "tipoDocumentoId",
  instrucciones,
  area_responsable AS "areaResponsable",
  requisitos,
  enlace_portal AS "enlacePortal",
  updated_at AS "updatedAt"
`;

const COLS_TRAMITE = `
  id,
  preparatoria_id AS "preparatoriaId",
  nombre,
  descripcion,
  orden,
  created_at AS "createdAt",
  updated_at AS "updatedAt"
`;

const COLS_CATEGORIA_FAQ = `
  id,
  nombre,
  orden,
  created_at AS "createdAt",
  updated_at AS "updatedAt"
`;

const COLS_PREGUNTA_FAQ = `
  id,
  categoria_id AS "categoriaId",
  pregunta,
  respuesta,
  alcance,
  programa_o_proceso AS "programaOProceso",
  llave_hu8 AS "llaveHu8",
  mensaje_hu8_id AS "mensajeHu8Id",
  orden,
  created_at AS "createdAt",
  updated_at AS "updatedAt"
`;

function isoSiExiste(valor) {
  if (!valor) return valor ?? null;
  return valor instanceof Date ? valor.toISOString() : String(valor);
}

function mapearTimestamps(fila) {
  if (!fila) return null;
  const copia = { ...fila };
  if ("createdAt" in copia) copia.createdAt = isoSiExiste(copia.createdAt);
  if ("updatedAt" in copia) copia.updatedAt = isoSiExiste(copia.updatedAt);
  return copia;
}

function traducirErrorPostgres(error, contexto = "") {
  if (error instanceof ErrorConocimiento) return error;

  const codigo = error?.code;
  const restriccion = String(error?.constraint ?? "").toLowerCase();
  const detalle = String(error?.detail ?? "").toLowerCase();

  if (codigo === "23505") {
    if (restriccion.includes("cct") || detalle.includes("(cct)") || detalle.includes("upper(btrim(cct))")) {
      return new ErrorConocimiento(
        409,
        "CCT_DUPLICADA",
        "Ya existe una preparatoria registrada con esa CCT.",
        { cct: "La CCT ya está registrada en otra preparatoria." }
      );
    }
    if (restriccion.includes("alias") || restriccion.includes("preparatoria")) {
      return new ErrorConocimiento(
        409,
        "PREPARATORIA_DUPLICADA",
        "Ya existe una preparatoria registrada con ese alias.",
        { alias: "Ya existe una preparatoria con ese alias." }
      );
    }
    if (restriccion.includes("faq_categoria")) {
      return new ErrorConocimiento(
        409,
        "CATEGORIA_FAQ_DUPLICADA",
        "Ya existe una categoría de preguntas frecuentes con ese nombre.",
        { nombre: "Ya existe una categoría con ese nombre." }
      );
    }
    return new ErrorConocimiento(
      409,
      "CONFLICTO_UNICIDAD",
      "El registro viola una restricción de unicidad en el catálogo de conocimiento."
    );
  }

  if (codigo === "23503") {
    if (
      contexto === "eliminarCategoriaFaq" ||
      restriccion.includes("faq_pregunta_categoria")
    ) {
      return new ErrorConocimiento(
        409,
        "CATEGORIA_CON_PREGUNTAS",
        "No se puede eliminar una categoría que aún tiene preguntas frecuentes asociadas."
      );
    }
    if (restriccion.includes("tipo_documento")) {
      return new ErrorConocimiento(
        400,
        "TIPO_DOCUMENTO_INVALIDO",
        "El tipo de documento no pertenece al catálogo común permitido.",
        { tipoDocumentoId: "Tipo de documento no reconocido en el catálogo fijo." }
      );
    }
    if (restriccion.includes("preparatoria")) {
      return new ErrorConocimiento(
        404,
        "PREPARATORIA_NO_ENCONTRADA",
        "La preparatoria indicada no existe."
      );
    }
    if (restriccion.includes("categoria")) {
      return new ErrorConocimiento(
        404,
        "CATEGORIA_FAQ_NO_ENCONTRADA",
        "La categoría de preguntas frecuentes indicada no existe."
      );
    }
  }

  return error;
}

export class RepositorioConocimientoPostgres {
  /**
   * @param {Object} dependencias
   * @param {{ query: Function, connect?: Function }} dependencias.db
   * @param {boolean} [dependencias.enTransaccion]
   */
  constructor({ db, enTransaccion = false }) {
    if (!db || typeof db.query !== "function") {
      throw new Error("Se requiere un cliente o pool de PostgreSQL con método query(sql, params).");
    }
    this.db = db;
    this.enTransaccion = enTransaccion;
  }

  // ---------------------------------------------------------------------------
  // Preparatorias
  // ---------------------------------------------------------------------------

  async listarPreparatorias({ busqueda = "", soloActivas = false } = {}) {
    const termino = normalizarTextoBusqueda(busqueda);
    const { rows } = await this.db.query(
      `SELECT ${COLS_PREPARATORIA}
       FROM conocimiento.preparatoria
       WHERE ($1::boolean = FALSE OR activo = TRUE)
       ORDER BY alias ASC, id ASC;`,
      [Boolean(soloActivas)]
    );

    const mapeadas = rows.map(mapearTimestamps);
    if (!termino) return mapeadas;

    return mapeadas.filter(
      (p) =>
        normalizarTextoBusqueda(p.alias).includes(termino) ||
        normalizarTextoBusqueda(p.nombreCompleto).includes(termino) ||
        normalizarTextoBusqueda(p.cct).includes(termino)
    );
  }

  async obtenerPreparatoriaPorId(id) {
    const { rows } = await this.db.query(
      `SELECT ${COLS_PREPARATORIA}
       FROM conocimiento.preparatoria
       WHERE id = $1
       LIMIT 1;`,
      [String(id ?? "").trim()]
    );
    return mapearTimestamps(rows[0]);
  }

  async obtenerPreparatoriaPorNombre(nombre) {
    const objetivo = normalizarTextoBusqueda(nombre);
    if (!objetivo) return null;

    const { rows } = await this.db.query(
      `SELECT ${COLS_PREPARATORIA}
       FROM conocimiento.preparatoria
       ORDER BY alias ASC, id ASC;`
    );

    for (const fila of rows) {
      const prep = mapearTimestamps(fila);
      if (
        normalizarTextoBusqueda(prep.alias) === objetivo ||
        normalizarTextoBusqueda(prep.nombreCompleto) === objetivo
      ) {
        return prep;
      }
    }
    return null;
  }

  async crearPreparatoria(datos) {
    const validada = validarPreparatoria(datos);
    const id =
      typeof datos?.id === "string" && datos.id.trim()
        ? datos.id.trim()
        : `prep-${randomUUID().slice(0, 8)}`;

    try {
      const { rows } = await this.db.query(
        `INSERT INTO conocimiento.preparatoria (
           id, alias, nombre_completo, cct, direccion, logo_ruta, logo_mime, informacion_adicional, activo
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING ${COLS_PREPARATORIA};`,
        [
          id,
          validada.alias,
          validada.nombreCompleto,
          validada.cct,
          validada.direccion,
          validada.logoRuta,
          validada.logoMime,
          validada.informacionAdicional,
          validada.activo,
        ]
      );
      return mapearTimestamps(rows[0]);
    } catch (error) {
      throw traducirErrorPostgres(error, "crearPreparatoria");
    }
  }

  async actualizarPreparatoria(id, datos = {}) {
    const idLimpio = String(id ?? "").trim();
    const actual = await this.obtenerPreparatoriaPorId(idLimpio);
    if (!actual) return null;

    const validada = validarPreparatoria({
      alias: datos.alias !== undefined ? datos.alias : actual.alias,
      nombreCompleto: datos.nombreCompleto !== undefined ? datos.nombreCompleto : actual.nombreCompleto,
      cct: datos.cct !== undefined ? datos.cct : actual.cct,
      direccion: datos.direccion !== undefined ? datos.direccion : actual.direccion,
      logoRuta: datos.logoRuta !== undefined ? datos.logoRuta : actual.logoRuta,
      logoMime: datos.logoMime !== undefined ? datos.logoMime : actual.logoMime,
      informacionAdicional:
        datos.informacionAdicional !== undefined
          ? datos.informacionAdicional
          : actual.informacionAdicional,
      activo: datos.activo !== undefined ? datos.activo : actual.activo,
    });

    try {
      const { rows } = await this.db.query(
        `UPDATE conocimiento.preparatoria
         SET alias = $2,
             nombre_completo = $3,
             cct = $4,
             direccion = $5,
             logo_ruta = $6,
             logo_mime = $7,
             informacion_adicional = $8,
             activo = $9,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING ${COLS_PREPARATORIA};`,
        [
          idLimpio,
          validada.alias,
          validada.nombreCompleto,
          validada.cct,
          validada.direccion,
          validada.logoRuta,
          validada.logoMime,
          validada.informacionAdicional,
          validada.activo,
        ]
      );
      return mapearTimestamps(rows[0]);
    } catch (error) {
      throw traducirErrorPostgres(error, "actualizarPreparatoria");
    }
  }

  async eliminarPreparatoria(id) {
    const { rowCount } = await this.db.query(
      "DELETE FROM conocimiento.preparatoria WHERE id = $1;",
      [String(id ?? "").trim()]
    );
    return rowCount > 0;
  }

  // ---------------------------------------------------------------------------
  // Tipos de documento y documentos por preparatoria
  // ---------------------------------------------------------------------------

  async listarTiposDocumento({ soloActivos = true } = {}) {
    const { rows } = await this.db.query(
      `SELECT id, nombre, orden, activo
       FROM conocimiento.tipo_documento
       WHERE ($1::boolean = FALSE OR activo = TRUE)
       ORDER BY orden ASC, id ASC;`,
      [Boolean(soloActivos)]
    );
    return rows.map((r) => ({ ...r, orden: Number(r.orden) }));
  }

  async listarDocumentosDePreparatoria(preparatoriaId) {
    const { rows } = await this.db.query(
      `SELECT
         d.id,
         d.preparatoria_id AS "preparatoriaId",
         d.tipo_documento_id AS "tipoDocumentoId",
         d.instrucciones,
         d.area_responsable AS "areaResponsable",
         d.requisitos,
         d.enlace_portal AS "enlacePortal",
         d.updated_at AS "updatedAt"
       FROM conocimiento.preparatoria_documento d
       JOIN conocimiento.tipo_documento td ON td.id = d.tipo_documento_id
       WHERE d.preparatoria_id = $1
       ORDER BY td.orden ASC, d.id ASC;`,
      [String(preparatoriaId ?? "").trim()]
    );
    return rows.map(mapearTimestamps);
  }

  async guardarDocumentoDePreparatoria(preparatoriaId, datos) {
    const prepId = String(preparatoriaId ?? "").trim();
    const validado = validarDocumentoPreparatoria(datos);
    const id =
      typeof datos?.id === "string" && datos.id.trim()
        ? datos.id.trim()
        : `doc-${randomUUID().slice(0, 8)}`;

    try {
      const { rows } = await this.db.query(
        `INSERT INTO conocimiento.preparatoria_documento (
           id, preparatoria_id, tipo_documento_id, instrucciones, area_responsable, requisitos, enlace_portal
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (preparatoria_id, tipo_documento_id)
         DO UPDATE SET
           instrucciones = EXCLUDED.instrucciones,
           area_responsable = EXCLUDED.area_responsable,
           requisitos = EXCLUDED.requisitos,
           enlace_portal = EXCLUDED.enlace_portal,
           updated_at = CURRENT_TIMESTAMP
         RETURNING ${COLS_DOCUMENTO};`,
        [
          id,
          prepId,
          validado.tipoDocumentoId,
          validado.instrucciones,
          validado.areaResponsable,
          validado.requisitos,
          validado.enlacePortal,
        ]
      );
      return mapearTimestamps(rows[0]);
    } catch (error) {
      throw traducirErrorPostgres(error, "guardarDocumentoDePreparatoria");
    }
  }

  async eliminarDocumentoDePreparatoria(preparatoriaId, tipoDocumentoId) {
    const { rowCount } = await this.db.query(
      `DELETE FROM conocimiento.preparatoria_documento
       WHERE preparatoria_id = $1 AND tipo_documento_id = $2;`,
      [String(preparatoriaId ?? "").trim(), String(tipoDocumentoId ?? "").trim()]
    );
    return rowCount > 0;
  }

  // ---------------------------------------------------------------------------
  // Trámites por preparatoria
  // ---------------------------------------------------------------------------

  async listarTramitesDePreparatoria(preparatoriaId) {
    const { rows } = await this.db.query(
      `SELECT ${COLS_TRAMITE}
       FROM conocimiento.preparatoria_tramite
       WHERE preparatoria_id = $1
       ORDER BY orden ASC, id ASC;`,
      [String(preparatoriaId ?? "").trim()]
    );
    return rows.map((r) => ({ ...mapearTimestamps(r), orden: Number(r.orden) }));
  }

  async crearTramiteDePreparatoria(preparatoriaId, datos) {
    const prepId = String(preparatoriaId ?? "").trim();
    const validado = validarTramitePreparatoria(datos);
    const id =
      typeof datos?.id === "string" && datos.id.trim()
        ? datos.id.trim()
        : `tram-${randomUUID().slice(0, 8)}`;

    try {
      const { rows } = await this.db.query(
        `INSERT INTO conocimiento.preparatoria_tramite (
           id, preparatoria_id, nombre, descripcion, orden
         )
         VALUES ($1, $2, $3, $4, $5)
         RETURNING ${COLS_TRAMITE};`,
        [id, prepId, validado.nombre, validado.descripcion, validado.orden]
      );
      return { ...mapearTimestamps(rows[0]), orden: Number(rows[0].orden) };
    } catch (error) {
      throw traducirErrorPostgres(error, "crearTramiteDePreparatoria");
    }
  }

  async actualizarTramiteDePreparatoria(preparatoriaId, tramiteId, datos = {}) {
    const prepId = String(preparatoriaId ?? "").trim();
    const tramId = String(tramiteId ?? "").trim();
    const { rows: previos } = await this.db.query(
      `SELECT ${COLS_TRAMITE}
       FROM conocimiento.preparatoria_tramite
       WHERE id = $1 AND preparatoria_id = $2
       LIMIT 1;`,
      [tramId, prepId]
    );
    if (!previos[0]) return null;

    const actual = previos[0];
    const validado = validarTramitePreparatoria({
      nombre: datos.nombre !== undefined ? datos.nombre : actual.nombre,
      descripcion: datos.descripcion !== undefined ? datos.descripcion : actual.descripcion,
      orden: datos.orden !== undefined ? datos.orden : actual.orden,
    });

    const { rows } = await this.db.query(
      `UPDATE conocimiento.preparatoria_tramite
       SET nombre = $3, descripcion = $4, orden = $5, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND preparatoria_id = $2
       RETURNING ${COLS_TRAMITE};`,
      [tramId, prepId, validado.nombre, validado.descripcion, validado.orden]
    );
    return rows[0] ? { ...mapearTimestamps(rows[0]), orden: Number(rows[0].orden) } : null;
  }

  async eliminarTramiteDePreparatoria(preparatoriaId, tramiteId) {
    const { rowCount } = await this.db.query(
      `DELETE FROM conocimiento.preparatoria_tramite
       WHERE id = $1 AND preparatoria_id = $2;`,
      [String(tramiteId ?? "").trim(), String(preparatoriaId ?? "").trim()]
    );
    return rowCount > 0;
  }

  // ---------------------------------------------------------------------------
  // Categorías y preguntas FAQ
  // ---------------------------------------------------------------------------

  async listarCategoriasFaq() {
    const { rows } = await this.db.query(
      `SELECT ${COLS_CATEGORIA_FAQ}
       FROM conocimiento.faq_categoria
       ORDER BY orden ASC, id ASC;`
    );
    return rows.map((r) => ({ ...mapearTimestamps(r), orden: Number(r.orden) }));
  }

  async obtenerCategoriaFaqPorId(id) {
    const { rows } = await this.db.query(
      `SELECT ${COLS_CATEGORIA_FAQ}
       FROM conocimiento.faq_categoria
       WHERE id = $1
       LIMIT 1;`,
      [String(id ?? "").trim()]
    );
    return rows[0] ? { ...mapearTimestamps(rows[0]), orden: Number(rows[0].orden) } : null;
  }

  async crearCategoriaFaq(datos) {
    const validada = validarCategoriaFaq(datos, { requerirPreguntas: true });
    const catId =
      typeof datos?.id === "string" && datos.id.trim()
        ? datos.id.trim()
        : `cat-${randomUUID().slice(0, 8)}`;

    return this.transaccion(async (tx) => {
      try {
        const { rows: catRows } = await tx.db.query(
          `INSERT INTO conocimiento.faq_categoria (id, nombre, orden)
           VALUES ($1, $2, $3)
           RETURNING ${COLS_CATEGORIA_FAQ};`,
          [catId, validada.nombre, validada.orden]
        );
        const categoria = { ...mapearTimestamps(catRows[0]), orden: Number(catRows[0].orden) };

        const preguntas = [];
        for (const preg of validada.preguntas) {
          const pregId = `faq-${randomUUID().slice(0, 8)}`;
          const { rows: pregRows } = await tx.db.query(
            `INSERT INTO conocimiento.faq_pregunta (
               id, categoria_id, pregunta, respuesta, alcance, programa_o_proceso, llave_hu8, mensaje_hu8_id, orden
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             RETURNING ${COLS_PREGUNTA_FAQ};`,
            [
              pregId,
              catId,
              preg.pregunta,
              preg.respuesta,
              preg.alcance,
              preg.programaOProceso,
              preg.llaveHu8,
              preg.mensajeHu8Id,
              preg.orden,
            ]
          );
          preguntas.push({ ...mapearTimestamps(pregRows[0]), orden: Number(pregRows[0].orden) });
        }

        return { ...categoria, preguntas };
      } catch (error) {
        throw traducirErrorPostgres(error, "crearCategoriaFaq");
      }
    });
  }

  async actualizarCategoriaFaq(id, datos = {}) {
    const idLimpio = String(id ?? "").trim();
    const actual = await this.obtenerCategoriaFaqPorId(idLimpio);
    if (!actual) return null;

    const validada = validarCategoriaFaq(
      {
        nombre: datos.nombre !== undefined ? datos.nombre : actual.nombre,
        orden: datos.orden !== undefined ? datos.orden : actual.orden,
      },
      { requerirPreguntas: false }
    );

    try {
      const { rows } = await this.db.query(
        `UPDATE conocimiento.faq_categoria
         SET nombre = $2, orden = $3, updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING ${COLS_CATEGORIA_FAQ};`,
        [idLimpio, validada.nombre, validada.orden]
      );
      return rows[0] ? { ...mapearTimestamps(rows[0]), orden: Number(rows[0].orden) } : null;
    } catch (error) {
      throw traducirErrorPostgres(error, "actualizarCategoriaFaq");
    }
  }

  async eliminarCategoriaFaq(id) {
    const idLimpio = String(id ?? "").trim();
    const { rows: asociadas } = await this.db.query(
      "SELECT 1 FROM conocimiento.faq_pregunta WHERE categoria_id = $1 LIMIT 1;",
      [idLimpio]
    );
    if (asociadas.length > 0) {
      throw new ErrorConocimiento(
        409,
        "CATEGORIA_CON_PREGUNTAS",
        "No se puede eliminar una categoría que aún tiene preguntas frecuentes asociadas."
      );
    }

    try {
      const { rowCount } = await this.db.query(
        "DELETE FROM conocimiento.faq_categoria WHERE id = $1;",
        [idLimpio]
      );
      return rowCount > 0;
    } catch (error) {
      throw traducirErrorPostgres(error, "eliminarCategoriaFaq");
    }
  }

  async listarPreguntasFaq({ categoriaId, alcance, programaOProceso, busqueda } = {}) {
    const catId = categoriaId ? String(categoriaId).trim() : null;
    const alcanceNorm = alcance ? String(alcance).trim().toUpperCase() : null;
    const programaNorm = programaOProceso ? normalizarTextoBusqueda(programaOProceso) : null;
    const termino = busqueda ? normalizarTextoBusqueda(busqueda) : "";

    const { rows } = await this.db.query(
      `SELECT ${COLS_PREGUNTA_FAQ}
       FROM conocimiento.faq_pregunta
       WHERE ($1::varchar IS NULL OR categoria_id = $1)
         AND ($2::varchar IS NULL OR alcance = $2)
       ORDER BY orden ASC, id ASC;`,
      [catId, alcanceNorm]
    );

    return rows
      .map((r) => ({ ...mapearTimestamps(r), orden: Number(r.orden) }))
      .filter((p) => {
        if (programaNorm && normalizarTextoBusqueda(p.programaOProceso) !== programaNorm) return false;
        if (termino) {
          return (
            normalizarTextoBusqueda(p.pregunta).includes(termino) ||
            normalizarTextoBusqueda(p.respuesta).includes(termino) ||
            normalizarTextoBusqueda(p.programaOProceso).includes(termino)
          );
        }
        return true;
      });
  }

  async obtenerPreguntaFaqPorId(id) {
    const { rows } = await this.db.query(
      `SELECT ${COLS_PREGUNTA_FAQ}
       FROM conocimiento.faq_pregunta
       WHERE id = $1
       LIMIT 1;`,
      [String(id ?? "").trim()]
    );
    return rows[0] ? { ...mapearTimestamps(rows[0]), orden: Number(rows[0].orden) } : null;
  }

  async crearPreguntaFaq(categoriaId, datos) {
    const catId =
      typeof categoriaId === "object" && categoriaId !== null
        ? String(categoriaId.categoriaId ?? "").trim()
        : String(categoriaId ?? "").trim();
    const payload =
      typeof categoriaId === "object" && categoriaId !== null ? categoriaId : datos;

    const validada = validarPreguntaFaq(payload);
    const id =
      typeof payload?.id === "string" && payload.id.trim()
        ? payload.id.trim()
        : `faq-${randomUUID().slice(0, 8)}`;

    try {
      const { rows } = await this.db.query(
        `INSERT INTO conocimiento.faq_pregunta (
           id, categoria_id, pregunta, respuesta, alcance, programa_o_proceso, llave_hu8, mensaje_hu8_id, orden
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING ${COLS_PREGUNTA_FAQ};`,
        [
          id,
          catId,
          validada.pregunta,
          validada.respuesta,
          validada.alcance,
          validada.programaOProceso,
          validada.llaveHu8,
          validada.mensajeHu8Id,
          validada.orden,
        ]
      );
      return { ...mapearTimestamps(rows[0]), orden: Number(rows[0].orden) };
    } catch (error) {
      throw traducirErrorPostgres(error, "crearPreguntaFaq");
    }
  }

  async actualizarPreguntaFaq(id, datos = {}) {
    const idLimpio = String(id ?? "").trim();
    const actual = await this.obtenerPreguntaFaqPorId(idLimpio);
    if (!actual) return null;

    const categoriaDestino =
      datos.categoriaId !== undefined ? String(datos.categoriaId).trim() : actual.categoriaId;
    const alcanceNuevo = datos.alcance !== undefined ? datos.alcance : actual.alcance;
    const programaOProceso =
      datos.programaOProceso !== undefined
        ? datos.programaOProceso
        : String(alcanceNuevo).trim().toUpperCase() === "GENERAL"
          ? null
          : actual.programaOProceso;

    const validada = validarPreguntaFaq({
      pregunta: datos.pregunta !== undefined ? datos.pregunta : actual.pregunta,
      respuesta: datos.respuesta !== undefined ? datos.respuesta : actual.respuesta,
      alcance: alcanceNuevo,
      programaOProceso,
      llaveHu8: datos.llaveHu8 !== undefined ? datos.llaveHu8 : actual.llaveHu8,
      mensajeHu8Id: datos.mensajeHu8Id !== undefined ? datos.mensajeHu8Id : actual.mensajeHu8Id,
      orden: datos.orden !== undefined ? datos.orden : actual.orden,
    });

    try {
      const { rows } = await this.db.query(
        `UPDATE conocimiento.faq_pregunta
         SET categoria_id = $2,
             pregunta = $3,
             respuesta = $4,
             alcance = $5,
             programa_o_proceso = $6,
             llave_hu8 = $7,
             mensaje_hu8_id = $8,
             orden = $9,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING ${COLS_PREGUNTA_FAQ};`,
        [
          idLimpio,
          categoriaDestino,
          validada.pregunta,
          validada.respuesta,
          validada.alcance,
          validada.programaOProceso,
          validada.llaveHu8,
          validada.mensajeHu8Id,
          validada.orden,
        ]
      );
      return rows[0] ? { ...mapearTimestamps(rows[0]), orden: Number(rows[0].orden) } : null;
    } catch (error) {
      throw traducirErrorPostgres(error, "actualizarPreguntaFaq");
    }
  }

  async eliminarPreguntaFaq(id) {
    const { rowCount } = await this.db.query(
      "DELETE FROM conocimiento.faq_pregunta WHERE id = $1;",
      [String(id ?? "").trim()]
    );
    return rowCount > 0;
  }

  // ---------------------------------------------------------------------------
  // Transaccionalidad
  // ---------------------------------------------------------------------------

  /**
   * @template T
   * @param {(repositorio: RepositorioConocimientoPostgres) => Promise<T>} fn
   * @returns {Promise<T>}
   */
  async transaccion(fn) {
    if (this.enTransaccion) return fn(this);
    if (typeof this.db.connect !== "function") {
      throw new Error("transaccion() requiere un pool de PostgreSQL con connect().");
    }
    const cliente = await this.db.connect();
    const repoTx = new RepositorioConocimientoPostgres({
      db: cliente,
      enTransaccion: true,
    });
    try {
      await cliente.query("BEGIN");
      const resultado = await fn(repoTx);
      await cliente.query("COMMIT");
      return resultado;
    } catch (error) {
      await cliente.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      cliente.release?.();
    }
  }
}
