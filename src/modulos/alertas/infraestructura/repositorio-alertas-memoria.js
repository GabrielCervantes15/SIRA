/**
 * HU5-3 (EQ-163) · Repositorio de alertas en memoria. Mismo contrato que el de PostgreSQL.
 */
import { combinarAlerta, compararAlertas, ErrorAlerta } from "../dominio/alerta.js";
import { normalizarPaginacion } from "../dominio/repositorio-alertas.js";

const copiar = (alerta) => (alerta ? structuredClone(alerta) : null);

export class RepositorioAlertasMemoria {
  constructor({ alertas = [] } = {}) {
    this.alertas = new Map();
    this.llaves = new Map();
    for (const alerta of alertas) this.#guardar(alerta);
  }

  #guardar(alerta) {
    this.alertas.set(alerta.id, structuredClone(alerta));
    for (const llave of alerta.llaves) this.llaves.set(llave, alerta.id);
  }

  #filtrar({ colaboradorId, campus } = {}) {
    return [...this.alertas.values()].filter((a) => a.estado === "PENDIENTE"
      && (colaboradorId === undefined || a.colaboradorId === colaboradorId)
      && (campus === undefined || campus === null || a.campus === campus));
  }

  async registrar(alerta) {
    const existenteId = alerta.llaves.map((llave) => this.llaves.get(llave)).find(Boolean);
    if (!existenteId) {
      if (this.alertas.has(alerta.id)) throw new ErrorAlerta("ALERTA_DUPLICADA", "Ya existe una alerta con ese id.", 409);
      this.#guardar(alerta);
      return { alerta: copiar(alerta), creada: true, combinada: false };
    }
    const existente = this.alertas.get(existenteId);
    const { alerta: resultado, cambio } = combinarAlerta(existente, alerta, alerta.creadaEn);
    if (cambio) this.#guardar(resultado);
    return { alerta: copiar(resultado), creada: false, combinada: cambio };
  }

  async obtener(id) {
    return copiar(this.alertas.get(id));
  }

  async buscarPorLlave(llave) {
    const id = this.llaves.get(llave);
    return id ? copiar(this.alertas.get(id)) : null;
  }

  async listarPendientes({ colaboradorId, campus, ...paginacion } = {}) {
    const { limite, desde } = normalizarPaginacion(paginacion);
    const pendientes = this.#filtrar({ colaboradorId, campus }).sort(compararAlertas);
    return { alertas: pendientes.slice(desde, desde + limite).map(copiar), total: pendientes.length };
  }

  async contarPendientes(filtro = {}) {
    return this.#filtrar(filtro).length;
  }

  async pendientesDeAspirante(aspiranteId) {
    return [...this.alertas.values()]
      .filter((a) => a.estado === "PENDIENTE" && a.aspiranteId === aspiranteId)
      .sort(compararAlertas)
      .map(copiar);
  }

  async guardarTransicion(alerta) {
    const actual = this.alertas.get(alerta.id);
    if (!actual) throw new ErrorAlerta("ALERTA_NO_ENCONTRADA", "La alerta no existe.", 404);
    if (actual.estado !== "PENDIENTE") {
      throw new ErrorAlerta("ALERTA_NO_PENDIENTE", `La alerta ya está ${actual.estado.toLowerCase().replaceAll("_", " ")}.`, 409);
    }
    this.#guardar(alerta);
    return copiar(alerta);
  }

  async historial(id) {
    return structuredClone(this.alertas.get(id)?.historial ?? []);
  }
}
