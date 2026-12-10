/**
 * Caso de Uso: Vista previa de reactivación de colaborador (HU7).
 * Calcula las carreras y aspirantes que recibiría el colaborador al reactivarse sin modificar datos.
 */
import { construirPlanReactivacion } from "./plan-reactivacion.js";

export class PrevisualizarReactivacionCasoUso {
  constructor({ repositorioColaboradores, cartera, catalogo, proveedorAutenticacion }) {
    this.repositorio = repositorioColaboradores;
    this.cartera = cartera;
    this.catalogo = catalogo;
    this.proveedor = proveedorAutenticacion;
  }

  async _nombre(id) {
    try {
      return (await this.proveedor?.obtenerPorIdInstitucional?.(id))?.nombreCompleto ?? null;
    } catch {
      return null;
    }
  }

  async ejecutar({ idInstitucional, carreras } = {}) {
    const plan = await construirPlanReactivacion({
      repositorio: this.repositorio,
      cartera: this.cartera,
      catalogo: this.catalogo,
      idInstitucional,
      carreras,
    });

    const nombres = new Map(
      await Promise.all(plan.cargas.map(async (c) => [c.colaboradorId, await this._nombre(c.colaboradorId)]))
    );

    return {
      colaborador: {
        idInstitucional: plan.colaborador.idInstitucional,
        nombreCompleto: nombres.get(plan.colaborador.idInstitucional) ?? null,
        campus: plan.campus,
      },
      carrerasSeleccionadas: plan.carreras,
      carrerasDisponibles: plan.carrerasDisponibles,
      totalAspirantes: plan.totalAspirantes,
      cargas: plan.cargas.map((c) => ({
        ...c,
        nombreCompleto: nombres.get(c.colaboradorId) ?? null,
      })),
    };
  }
}
