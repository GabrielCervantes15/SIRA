/**
 * Caso de Uso: Obtener conteos agregados y catálogos de filtros para Métricas (EQ-187 / HU11-4).
 */
import { ErrorMetricas } from "../dominio/errores.js";
import {
  VALOR_SIN_ASIGNAR,
  validarFiltrosMetricas,
} from "../dominio/validaciones-metricas.js";

function verificarAdministrador(contexto = {}) {
  if (!contexto?.usuario) {
    throw new ErrorMetricas(
      401,
      "SESION_NO_VALIDA",
      "Debes iniciar sesión para consultar las métricas."
    );
  }
  if (contexto.usuario.rol !== "administrador") {
    throw new ErrorMetricas(
      403,
      "SIN_PERMISO",
      "Solo un administrador puede consultar las métricas."
    );
  }
}

function esLiteralTodos(valor) {
  const normalizado = String(valor ?? "").trim().toLowerCase();
  return normalizado === "todos" || normalizado === "todas";
}

function combinarCatalogoOrdenado(...listas) {
  const conjunto = new Set();
  for (const lista of listas) {
    if (!Array.isArray(lista)) continue;
    for (const item of lista) {
      if (typeof item === "string" && item.trim()) {
        conjunto.add(item.trim());
      }
    }
  }
  return [...conjunto].sort((a, b) => a.localeCompare(b, "es"));
}

export class ObtenerConteosMetricasCasoUso {
  /**
   * @param {Object} dependencias
   * @param {(filtros?: Object) => Promise<Object>} dependencias.obtenerResumenAgregado
   * @param {Object} dependencias.repositorioCupos
   * @param {() => Date} [dependencias.reloj]
   */
  constructor({ obtenerResumenAgregado, repositorioCupos, reloj = () => new Date() }) {
    this.obtenerResumenAgregado = obtenerResumenAgregado;
    this.repositorioCupos = repositorioCupos;
    this.reloj = typeof reloj === "function" ? reloj : () => new Date();
  }

  async _cargarCatalogos() {
    const [resumen, ofertas, periodoVigente] = await Promise.all([
      this.obtenerResumenAgregado({}),
      this.repositorioCupos.listarOfertas({}),
      this.repositorioCupos.obtenerPeriodoVigente(),
    ]);

    const cat = resumen?.catalogos || {};
    return {
      periodos: combinarCatalogoOrdenado(
        cat.periodos,
        ofertas.map((o) => o.periodo)
      ),
      campus: combinarCatalogoOrdenado(
        cat.campus,
        ofertas.map((o) => o.campus)
      ),
      carreras: combinarCatalogoOrdenado(
        cat.carreras,
        ofertas.map((o) => o.carrera)
      ),
      colaboradores: combinarCatalogoOrdenado(cat.colaboradores),
      periodoVigente: periodoVigente || null,
    };
  }

  /**
   * Devuelve los catálogos disponibles en servidor para alimentar los cuatro filtros.
   * @param {Object} [contexto]
   */
  async obtenerFiltros(contexto = {}) {
    verificarAdministrador(contexto);
    return this._cargarCatalogos();
  }

  /**
   * Valida los cuatro filtros y devuelve conteos deduplicados y advertencias.
   * @param {Record<string, unknown>} [filtrosCrudos]
   * @param {Object} [contexto]
   */
  async ejecutar(filtrosCrudos = {}, contexto = {}) {
    verificarAdministrador(contexto);

    const periodoCrudo = filtrosCrudos?.periodo;
    if (
      periodoCrudo === undefined ||
      periodoCrudo === null ||
      (typeof periodoCrudo === "string" && !periodoCrudo.trim())
    ) {
      throw new ErrorMetricas(
        400,
        "PERIODO_OBLIGATORIO",
        "El parámetro 'periodo' es obligatorio para consultar métricas.",
        { periodo: "Selecciona un periodo." }
      );
    }

    let filtros;
    try {
      filtros = validarFiltrosMetricas(filtrosCrudos, { requerirPeriodo: true });
    } catch (error) {
      if (error instanceof ErrorMetricas && error.codigo === "FILTROS_INVALIDOS") {
        throw new ErrorMetricas(400, "FILTROS_INVALIDOS", error.message, error.errores || null);
      }
      throw error;
    }

    const catalogos = await this._cargarCatalogos();
    const errores = {};

    if (!catalogos.periodos.includes(filtros.periodo)) {
      errores.periodo = "El periodo indicado no existe en el catálogo disponible.";
    }
    if (filtros.campus) {
      if (esLiteralTodos(filtros.campus) || !catalogos.campus.includes(filtros.campus)) {
        errores.campus = "El campus indicado no es válido o no existe en el catálogo.";
      }
    }
    if (filtros.carrera) {
      if (esLiteralTodos(filtros.carrera) || !catalogos.carreras.includes(filtros.carrera)) {
        errores.carrera = "La carrera indicada no es válida o no existe en el catálogo.";
      }
    }
    if (filtros.colaboradorId) {
      if (
        esLiteralTodos(filtros.colaboradorId) ||
        (filtros.colaboradorId !== VALOR_SIN_ASIGNAR &&
          !catalogos.colaboradores.includes(filtros.colaboradorId))
      ) {
        errores.colaboradorId =
          "El colaborador indicado no es válido o no existe en el catálogo.";
      }
    }

    if (Object.keys(errores).length > 0) {
      throw new ErrorMetricas(
        400,
        "FILTRO_INVALIDO",
        Object.values(errores)[0],
        errores
      );
    }

    const resumen = await this.obtenerResumenAgregado({
      periodo: filtros.periodo,
      campus: filtros.campus || undefined,
      carrera: filtros.carrera || undefined,
      colaboradorId: filtros.colaboradorId || undefined,
    });

    const total = Number(resumen?.total) || 0;
    const aceptadas = Number(resumen?.aceptadas) || 0;
    const rechazadas = Number(resumen?.rechazadas) || 0;
    const pendientes = Number(resumen?.pendientes) || 0;
    const concluidas = Number(resumen?.concluidas) || 0;
    const notificados = Number(resumen?.notificados) || 0;
    const desconocidos = Number(resumen?.desconocidos) || 0;

    const advertencias = desconocidos > 0 ? ["ESTADOS_DESCONOCIDOS"] : [];

    return {
      filtros: {
        periodo: filtros.periodo,
        campus: filtros.campus || null,
        carrera: filtros.carrera || null,
        colaboradorId: filtros.colaboradorId || null,
      },
      conteos: {
        total,
        aceptadas,
        rechazadas,
        pendientes,
        concluidas,
        notificados,
        desconocidos,
      },
      advertencias,
      generadoEn: new Date(this.reloj()).toISOString(),
    };
  }
}
