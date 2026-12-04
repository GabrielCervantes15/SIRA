/**
 * HU5-3 (EQ-163) · Repositorio de alertas en PostgreSQL (esquema `alertas`, migración 12).
 *
 * `registrar` y `guardarTransicion` corren en una transacción:
 * - registrar toma un pg_advisory_xact_lock por cada llave (en orden), así dos eventos
 *   simultáneos con la misma llave no crean dos alertas.
 * - guardarTransicion actualiza solo si la alerta sigue PENDIENTE (UPDATE ... WHERE estado).
 */
import { combinarAlerta, ErrorAlerta } from "../dominio/alerta.js";
import { normalizarPaginacion } from "../dominio/repositorio-alertas.js";

const COLUMNAS = `
  a.id, a.motivo, a.motivos_complementarios AS "motivosComplementarios", a.prioridad,
  a.aspirante_id AS "aspiranteId", a.colaborador_id AS "colaboradorId", a.campus,
  a.conversacion_id AS "conversacionId", a.ciclo_id AS "cicloId", a.mensaje_id AS "mensajeId",
  a.ultimo_mensaje_entrante_id AS "ultimoMensajeEntranteId", a.evento_origen_id AS "eventoOrigenId",
  a.ocurrio_en AS "ocurrioEn", a.creada_en AS "creadaEn", a.estado,
  a.atendida_en AS "atendidaEn", a.atendida_por AS "atendidaPor", a.accion_atencion AS "accionAtencion",
  a.descartada_en AS "descartadaEn", a.descartada_por AS "descartadaPor",
  a.cerrada_en AS "cerradaEn", a.causa_cierre AS "causaCierre", a.evento_cierre_id AS "eventoCierreId",
  a.detalle, a.actualizada_en AS "actualizadaEn",
  COALESCE((SELECT array_agg(l.llave ORDER BY l.llave) FROM alertas.alerta_llave l WHERE l.alerta_id = a.id), '{}') AS llaves,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('accion', h.accion, 'en', h.en) || h.datos ORDER BY h.id)
            FROM alertas.alerta_historial h WHERE h.alerta_id = a.id), '[]'::jsonb) AS historial`;

const ORDEN = "ORDER BY a.prioridad, a.creada_en, a.id";
const iso = (valor) => (valor == null ? null : new Date(valor).toISOString());
const FECHAS = ["ocurrioEn", "creadaEn", "atendidaEn", "descartadaEn", "cerradaEn", "actualizadaEn"];

function aAlerta(fila) {
  if (!fila) return null;
  const alerta = { ...fila, prioridad: Number(fila.prioridad), motivosComplementarios: [...(fila.motivosComplementarios ?? [])] };
  for (const campo of FECHAS) alerta[campo] = iso(fila[campo]);
  alerta.llaves = [...(fila.llaves ?? [])];
  alerta.historial = (fila.historial ?? []).map((h) => ({ ...h, en: iso(h.en) }));
  alerta.detalle = fila.detalle ?? {};
  return alerta;
}

const valores = (a) => [
  a.id, a.motivo, a.motivosComplementarios, a.prioridad, a.aspiranteId, a.colaboradorId, a.campus,
  a.conversacionId, a.cicloId, a.mensajeId, a.ultimoMensajeEntranteId, a.eventoOrigenId,
  a.ocurrioEn, a.creadaEn, a.estado, a.atendidaEn, a.atendidaPor, a.accionAtencion,
  a.descartadaEn, a.descartadaPor, a.cerradaEn, a.causaCierre, a.eventoCierreId,
  JSON.stringify(a.detalle ?? {}), a.actualizadaEn,
];

export class RepositorioAlertasPostgres {
  /**
   * @param {{ db: { query: Function, connect?: Function }, enTransaccion?: boolean }} opciones
   */
  constructor({ db, enTransaccion = false }) {
    if (!db?.query) throw new Error("RepositorioAlertasPostgres requiere un pool o cliente de PostgreSQL.");
    this.db = db;
    this.enTransaccion = enTransaccion;
  }

  async transaccion(fn) {
    if (this.enTransaccion) return fn(this);
    if (typeof this.db.connect !== "function") throw new Error("transaccion() requiere un pool de PostgreSQL con connect().");
    const cliente = await this.db.connect();
    const repo = new RepositorioAlertasPostgres({ db: cliente, enTransaccion: true });
    try {
      await cliente.query("BEGIN");
      const resultado = await fn(repo);
      await cliente.query("COMMIT");
      return resultado;
    } catch (error) {
      await cliente.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      cliente.release?.();
    }
  }

  async #insertarHistorial(alertaId, entradas) {
    for (const { accion, en, ...datos } of entradas) {
      await this.db.query(
        "INSERT INTO alertas.alerta_historial (alerta_id, accion, en, datos) VALUES ($1, $2, $3, $4::jsonb)",
        [alertaId, accion, en, JSON.stringify(datos)],
      );
    }
  }

  async #insertarLlaves(alertaId, llaves) {
    for (const llave of llaves) {
      await this.db.query(
        "INSERT INTO alertas.alerta_llave (llave, alerta_id) VALUES ($1, $2) ON CONFLICT (llave) DO NOTHING",
        [llave, alertaId],
      );
    }
  }

  async #actualizar(alerta, { soloPendiente }) {
    const { rows } = await this.db.query(`
      UPDATE alertas.alerta SET
        motivo = $2, motivos_complementarios = $3, prioridad = $4, aspirante_id = $5, colaborador_id = $6, campus = $7,
        conversacion_id = $8, ciclo_id = $9, mensaje_id = $10, ultimo_mensaje_entrante_id = $11, evento_origen_id = $12,
        ocurrio_en = $13, creada_en = $14, estado = $15, atendida_en = $16, atendida_por = $17, accion_atencion = $18,
        descartada_en = $19, descartada_por = $20, cerrada_en = $21, causa_cierre = $22, evento_cierre_id = $23,
        detalle = $24::jsonb, actualizada_en = $25
      WHERE id = $1${soloPendiente ? " AND estado = 'PENDIENTE'" : ""}
      RETURNING id`, valores(alerta));
    return rows.length > 0;
  }

  async registrar(alerta) {
    return this.transaccion(async (tx) => {
      for (const llave of [...alerta.llaves].sort()) {
        await tx.db.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`alertas.llave:${llave}`]);
      }
      const { rows } = await tx.db.query(
        "SELECT alerta_id AS \"alertaId\" FROM alertas.alerta_llave WHERE llave = ANY($1::text[]) ORDER BY llave LIMIT 1",
        [alerta.llaves],
      );
      if (!rows.length) {
        await tx.db.query(`
          INSERT INTO alertas.alerta (
            id, motivo, motivos_complementarios, prioridad, aspirante_id, colaborador_id, campus,
            conversacion_id, ciclo_id, mensaje_id, ultimo_mensaje_entrante_id, evento_origen_id,
            ocurrio_en, creada_en, estado, atendida_en, atendida_por, accion_atencion,
            descartada_en, descartada_por, cerrada_en, causa_cierre, evento_cierre_id, detalle, actualizada_en
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24::jsonb,$25)`,
        valores(alerta));
        await tx.#insertarLlaves(alerta.id, alerta.llaves);
        await tx.#insertarHistorial(alerta.id, alerta.historial);
        return { alerta: await tx.obtener(alerta.id), creada: true, combinada: false };
      }
      const existente = await tx.#obtenerParaActualizar(rows[0].alertaId);
      const { alerta: resultado, cambio } = combinarAlerta(existente, alerta, alerta.creadaEn);
      if (cambio) {
        await tx.#actualizar(resultado, { soloPendiente: true });
        await tx.#insertarLlaves(resultado.id, resultado.llaves);
        await tx.#insertarHistorial(resultado.id, resultado.historial.slice(existente.historial.length));
      }
      return { alerta: cambio ? await tx.obtener(resultado.id) : existente, creada: false, combinada: cambio };
    });
  }

  async #obtenerParaActualizar(id) {
    const { rows } = await this.db.query(`SELECT ${COLUMNAS} FROM alertas.alerta a WHERE a.id = $1 FOR UPDATE`, [id]);
    return aAlerta(rows[0]);
  }

  async obtener(id) {
    const { rows } = await this.db.query(`SELECT ${COLUMNAS} FROM alertas.alerta a WHERE a.id = $1`, [id]);
    return aAlerta(rows[0]);
  }

  async buscarPorLlave(llave) {
    const { rows } = await this.db.query(
      `SELECT ${COLUMNAS} FROM alertas.alerta a JOIN alertas.alerta_llave k ON k.alerta_id = a.id WHERE k.llave = $1`, [llave]);
    return aAlerta(rows[0]);
  }

  static #filtro({ colaboradorId, campus } = {}) {
    const condiciones = ["a.estado = 'PENDIENTE'"];
    const parametros = [];
    if (colaboradorId === null) condiciones.push("a.colaborador_id IS NULL");
    else if (colaboradorId !== undefined) { parametros.push(colaboradorId); condiciones.push(`a.colaborador_id = $${parametros.length}`); }
    if (campus !== undefined && campus !== null) { parametros.push(campus); condiciones.push(`a.campus = $${parametros.length}`); }
    return { where: condiciones.join(" AND "), parametros };
  }

  async listarPendientes({ colaboradorId, campus, ...paginacion } = {}) {
    const { limite, desde } = normalizarPaginacion(paginacion);
    const { where, parametros } = RepositorioAlertasPostgres.#filtro({ colaboradorId, campus });
    const { rows } = await this.db.query(
      `SELECT ${COLUMNAS} FROM alertas.alerta a WHERE ${where} ${ORDEN} LIMIT $${parametros.length + 1} OFFSET $${parametros.length + 2}`,
      [...parametros, limite, desde]);
    return { alertas: rows.map(aAlerta), total: await this.contarPendientes({ colaboradorId, campus }) };
  }

  async contarPendientes(filtro = {}) {
    const { where, parametros } = RepositorioAlertasPostgres.#filtro(filtro);
    const { rows } = await this.db.query(`SELECT count(*)::int AS total FROM alertas.alerta a WHERE ${where}`, parametros);
    return Number(rows[0]?.total ?? 0);
  }

  async pendientesDeAspirante(aspiranteId) {
    const { rows } = await this.db.query(
      `SELECT ${COLUMNAS} FROM alertas.alerta a WHERE a.estado = 'PENDIENTE' AND a.aspirante_id = $1 ${ORDEN}`, [aspiranteId]);
    return rows.map(aAlerta);
  }

  async guardarTransicion(alerta) {
    return this.transaccion(async (tx) => {
      const actual = await tx.#obtenerParaActualizar(alerta.id);
      if (!actual) throw new ErrorAlerta("ALERTA_NO_ENCONTRADA", "La alerta no existe.", 404);
      if (actual.estado !== "PENDIENTE" || !(await tx.#actualizar(alerta, { soloPendiente: true }))) {
        throw new ErrorAlerta("ALERTA_NO_PENDIENTE", `La alerta ya está ${actual.estado.toLowerCase().replaceAll("_", " ")}.`, 409);
      }
      await tx.#insertarHistorial(alerta.id, alerta.historial.slice(actual.historial.length));
      return tx.obtener(alerta.id);
    });
  }

  async historial(id) {
    return (await this.obtener(id))?.historial ?? [];
  }
}
