/**
 * Adaptador PostgreSQL 16 del catálogo de cupos de Métricas (`metricas.oferta_cupo`, EQ-186).
 */
import { validarFiltrosMetricas, validarOfertaCupo } from "../dominio/validaciones-metricas.js";

const COLS_OFERTA = `
  periodo,
  campus,
  carrera,
  cupo,
  fuente,
  actualizado_en AS "actualizadoEn",
  actualizado_por AS "actualizadoPor"
`;

function mapearOferta(fila) {
  if (!fila) return null;
  return {
    periodo: fila.periodo,
    campus: fila.campus,
    carrera: fila.carrera,
    cupo: fila.cupo === null || fila.cupo === undefined ? null : Number(fila.cupo),
    fuente: fila.fuente,
    actualizadoEn:
      fila.actualizadoEn instanceof Date
        ? fila.actualizadoEn.toISOString()
        : fila.actualizadoEn ?? null,
    actualizadoPor: fila.actualizadoPor ?? null,
  };
}

export class RepositorioCuposPostgres {
  /**
   * @param {Object} dependencias
   * @param {{ query: (sql: string, params?: unknown[]) => Promise<{ rows: Array }> }} dependencias.db
   * @param {string|null} [dependencias.periodoVigente]
   */
  constructor({ db, periodoVigente = "2027-1" }) {
    if (!db || typeof db.query !== "function") {
      throw new Error("Se requiere un cliente o pool de PostgreSQL con método query(sql, params).");
    }
    this.db = db;
    this.periodoVigente = periodoVigente;
  }

  async obtenerPeriodoVigente() {
    if (this.periodoVigente) return this.periodoVigente;
    const { rows } = await this.db.query(
      "SELECT periodo FROM metricas.oferta_cupo ORDER BY periodo DESC LIMIT 1;"
    );
    return rows[0]?.periodo ?? null;
  }

  async listarOfertas(filtros = {}) {
    const { periodo, campus, carrera } = validarFiltrosMetricas(filtros, {
      requerirPeriodo: false,
    });
    const condiciones = [];
    const params = [];

    if (periodo) {
      params.push(periodo);
      condiciones.push(`periodo = $${params.length}`);
    }
    if (campus) {
      params.push(campus);
      condiciones.push(`campus = $${params.length}`);
    }
    if (carrera) {
      params.push(carrera);
      condiciones.push(`carrera = $${params.length}`);
    }

    const where = condiciones.length > 0 ? `WHERE ${condiciones.join(" AND ")}` : "";
    const { rows } = await this.db.query(
      `SELECT ${COLS_OFERTA}
       FROM metricas.oferta_cupo
       ${where}
       ORDER BY periodo ASC, campus ASC, carrera ASC;`,
      params
    );
    return rows.map(mapearOferta);
  }

  async obtenerCupoAgregado(filtros = {}) {
    const { periodo, campus, carrera } = validarFiltrosMetricas(filtros, {
      requerirPeriodo: true,
    });
    const params = [periodo];
    const condiciones = ["periodo = $1"];

    if (campus) {
      params.push(campus);
      condiciones.push(`campus = $${params.length}`);
    }
    if (carrera) {
      params.push(carrera);
      condiciones.push(`carrera = $${params.length}`);
    }

    const { rows } = await this.db.query(
      `SELECT
         COUNT(*)::int AS "ofertasConsideradas",
         COUNT(*) FILTER (WHERE cupo IS NOT NULL)::int AS "ofertasConCupo",
         COUNT(*) FILTER (WHERE cupo IS NULL)::int AS "ofertasSinCupo",
         COALESCE(SUM(cupo), 0)::int AS "sumaCupo",
         ARRAY(
           SELECT DISTINCT fuente
           FROM metricas.oferta_cupo
           WHERE ${condiciones.join(" AND ")} AND fuente IS NOT NULL
           ORDER BY fuente
         ) AS fuentes
       FROM metricas.oferta_cupo
       WHERE ${condiciones.join(" AND ")};`,
      params
    );

    const fila = rows[0] || {};
    const ofertasConsideradas = Number(fila.ofertasConsideradas) || 0;
    const ofertasConCupo = Number(fila.ofertasConCupo) || 0;
    const ofertasSinCupo = Number(fila.ofertasSinCupo) || 0;
    const cupoTotal =
      ofertasConsideradas === 0 || ofertasSinCupo > 0 ? null : Number(fila.sumaCupo) || 0;

    return {
      cupoTotal,
      ofertasConsideradas,
      ofertasConCupo,
      ofertasSinCupo,
      fuentes: Array.isArray(fila.fuentes) ? fila.fuentes : [],
    };
  }

  async guardarOferta(datos) {
    const validada = validarOfertaCupo(datos);
    const { rows } = await this.db.query(
      `INSERT INTO metricas.oferta_cupo (periodo, campus, carrera, cupo, fuente, actualizado_por)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (periodo, campus, carrera) DO UPDATE
         SET cupo = EXCLUDED.cupo,
             fuente = EXCLUDED.fuente,
             actualizado_en = CURRENT_TIMESTAMP,
             actualizado_por = EXCLUDED.actualizado_por
       RETURNING ${COLS_OFERTA};`,
      [
        validada.periodo,
        validada.campus,
        validada.carrera,
        validada.cupo,
        validada.fuente,
        validada.actualizadoPor,
      ]
    );
    return mapearOferta(rows[0]);
  }
}
