/**
 * Repositorio del catálogo en PostgreSQL (EQ-95, migración 05_catalogo_mensajes.sql).
 *
 *   mensajes.catalogo_mensaje   (un renglón por mensaje)
 *   mensajes.catalogo_variable  (variables del texto)
 *   mensajes.catalogo_llave     (llaves que se muestran en la lista)
 *   mensajes.catalogo_regla     (reglas de negocio, en orden)
 *
 * EQ-153 (HU10-8): sincronización interna transaccional para mensajes generados desde HU 10.
 */
import { normalizarMensajeGenerado } from "../dominio/catalogo.js";

const SELECT_MENSAJE = `
  SELECT
    m.id, m.categoria, m.nombre, m.orden, m.grupo, m.pregunta, m.disparador, m.canal,
    m.requiere_plantilla_meta AS "requierePlantillaMeta",
    m.plantilla_meta_referencia AS "plantillaMetaReferencia",
    m.plantilla_meta_estado AS "plantillaMetaEstado",
    m.texto,
    COALESCE((SELECT array_agg(v.nombre ORDER BY v.orden) FROM mensajes.catalogo_variable v WHERE v.mensaje_id = m.id), '{}') AS variables,
    COALESCE((SELECT json_agg(json_build_object('tipo', l.tipo, 'valor', l.valor) ORDER BY l.orden)
              FROM mensajes.catalogo_llave l WHERE l.mensaje_id = m.id), '[]') AS llaves,
    COALESCE((SELECT array_agg(r.descripcion ORDER BY r.orden) FROM mensajes.catalogo_regla r WHERE r.mensaje_id = m.id), '{}') AS reglas
  FROM mensajes.catalogo_mensaje m
  WHERE m.activo
`;

function mapear(fila) {
  return {
    id: fila.id,
    categoria: fila.categoria,
    nombre: fila.nombre,
    orden: Number(fila.orden),
    grupo: fila.grupo ?? null,
    pregunta: fila.pregunta ?? null,
    disparador: fila.disparador,
    canal: fila.canal,
    requierePlantillaMeta: Boolean(fila.requierePlantillaMeta),
    plantillaMeta: fila.requierePlantillaMeta
      ? { referencia: fila.plantillaMetaReferencia, estado: fila.plantillaMetaEstado }
      : null,
    texto: fila.texto,
    variables: [...(fila.variables ?? [])],
    llaves: (typeof fila.llaves === "string" ? JSON.parse(fila.llaves) : fila.llaves) ?? [],
    reglas: [...(fila.reglas ?? [])],
  };
}

function quitarMetadatosInternos(mensaje) {
  const copia = structuredClone(mensaje);
  delete copia.activo;
  delete copia.fuente;
  return copia;
}

export class RepositorioCatalogoPostgres {
  /** @param {{ db: { query(sql: string, params?: any[]): Promise<{ rows: any[], rowCount?: number }>, connect?: () => Promise<any> } }} dependencias */
  constructor({ db }) {
    if (!db || typeof db.query !== "function") {
      throw new Error("Se requiere un cliente o pool de PostgreSQL con método query(sql, params).");
    }
    this.db = db;
  }

  async listar({ categoria } = {}) {
    const { rows } = await this.db.query(
      `${SELECT_MENSAJE} AND ($1::text IS NULL OR m.categoria = $1) ORDER BY m.categoria, m.orden;`,
      [categoria ?? null]
    );
    return rows.map(mapear);
  }

  async obtenerPorId(id) {
    const { rows } = await this.db.query(`${SELECT_MENSAJE} AND m.id = $1;`, [String(id)]);
    return rows[0] ? mapear(rows[0]) : null;
  }

  async contarPorCategoria() {
    const { rows } = await this.db.query(
      "SELECT categoria, COUNT(*)::int AS total FROM mensajes.catalogo_mensaje WHERE activo GROUP BY categoria;"
    );
    const conteo = { ENVIO: 0, RESPUESTA: 0 };
    for (const r of rows) conteo[r.categoria] = Number(r.total);
    return conteo;
  }

  async _ejecutarEnTransaccion(fn) {
    const usaConnect = typeof this.db.connect === "function";
    const cliente = usaConnect ? await this.db.connect() : this.db;
    try {
      await cliente.query("BEGIN");
      const resultado = await fn(cliente);
      await cliente.query("COMMIT");
      return resultado;
    } catch (error) {
      await cliente.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      if (usaConnect) cliente.release?.();
    }
  }

  /**
   * Upsert transaccional e idempotente de un mensaje `RESPUESTA` generado desde HU 10 (EQ-153).
   * @param {Object} entrada
   * @returns {Promise<{ accion: "CREADO"|"ACTUALIZADO", mensaje: Object }>}
   */
  async guardarMensajeGenerado(entrada) {
    // Validación temprana antes de abrir transacción.
    normalizarMensajeGenerado(entrada, 1);
    const id = String(entrada.id).trim();

    return this._ejecutarEnTransaccion(async (cliente) => {
      const { rows: existentes } = await cliente.query(
        "SELECT id, orden FROM mensajes.catalogo_mensaje WHERE id = $1 FOR UPDATE;",
        [id]
      );

      let accion = "ACTUALIZADO";
      let orden = existentes[0] ? Number(existentes[0].orden) : null;

      if (orden === null) {
        accion = "CREADO";
        const { rows: maxRows } = await cliente.query(
          "SELECT COALESCE(MAX(orden), 0)::int + 1 AS siguiente FROM mensajes.catalogo_mensaje WHERE categoria = 'RESPUESTA';"
        );
        orden = Number(maxRows[0]?.siguiente ?? 1);
      }

      const mensaje = normalizarMensajeGenerado(entrada, orden);

      await cliente.query(
        `INSERT INTO mensajes.catalogo_mensaje (
           id, categoria, nombre, orden, grupo, pregunta, disparador, canal,
           requiere_plantilla_meta, plantilla_meta_referencia, plantilla_meta_estado,
           texto, activo, fuente, updated_at
         )
         VALUES ($1, 'RESPUESTA', $2, $3, $4, $5, 'RESPUESTA', $6, FALSE, NULL, NULL, $7, TRUE, 'HU10', CURRENT_TIMESTAMP)
         ON CONFLICT (id) DO UPDATE SET
           categoria = 'RESPUESTA',
           nombre = EXCLUDED.nombre,
           grupo = EXCLUDED.grupo,
           pregunta = EXCLUDED.pregunta,
           disparador = 'RESPUESTA',
           canal = EXCLUDED.canal,
           requiere_plantilla_meta = FALSE,
           plantilla_meta_referencia = NULL,
           plantilla_meta_estado = NULL,
           texto = EXCLUDED.texto,
           activo = TRUE,
           fuente = 'HU10',
           updated_at = CURRENT_TIMESTAMP;`,
        [
          mensaje.id,
          mensaje.nombre,
          mensaje.orden,
          mensaje.grupo,
          mensaje.pregunta,
          mensaje.canal,
          mensaje.texto,
        ]
      );

      await cliente.query("DELETE FROM mensajes.catalogo_variable WHERE mensaje_id = $1;", [mensaje.id]);
      for (let i = 0; i < mensaje.variables.length; i += 1) {
        await cliente.query(
          "INSERT INTO mensajes.catalogo_variable (mensaje_id, nombre, orden) VALUES ($1, $2, $3);",
          [mensaje.id, mensaje.variables[i], i + 1]
        );
      }

      await cliente.query("DELETE FROM mensajes.catalogo_llave WHERE mensaje_id = $1;", [mensaje.id]);
      for (let i = 0; i < mensaje.llaves.length; i += 1) {
        await cliente.query(
          "INSERT INTO mensajes.catalogo_llave (mensaje_id, orden, tipo, valor) VALUES ($1, $2, $3, $4);",
          [mensaje.id, i + 1, mensaje.llaves[i].tipo, mensaje.llaves[i].valor]
        );
      }

      await cliente.query("DELETE FROM mensajes.catalogo_regla WHERE mensaje_id = $1;", [mensaje.id]);
      for (let i = 0; i < mensaje.reglas.length; i += 1) {
        await cliente.query(
          "INSERT INTO mensajes.catalogo_regla (mensaje_id, orden, descripcion) VALUES ($1, $2, $3);",
          [mensaje.id, i + 1, mensaje.reglas[i]]
        );
      }

      return { accion, mensaje: quitarMetadatosInternos(mensaje) };
    });
  }

  /**
   * Desactiva de forma idempotente un mensaje generado desde HU 10 (EQ-153).
   * @param {string} id
   * @returns {Promise<{ accion: "DESACTIVADO"|"OMITIDO", id: string }>}
   */
  async desactivarMensajeGenerado(id) {
    const idLimpio = String(id ?? "").trim();
    if (!idLimpio) return { accion: "OMITIDO", id: "" };

    const resultado = await this.db.query(
      "UPDATE mensajes.catalogo_mensaje SET activo = FALSE, updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND activo = TRUE;",
      [idLimpio]
    );
    const desactivado = Number(resultado?.rowCount ?? 0) > 0;
    return { accion: desactivado ? "DESACTIVADO" : "OMITIDO", id: idLimpio };
  }
}
