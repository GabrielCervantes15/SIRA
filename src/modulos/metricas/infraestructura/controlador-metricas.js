/**
 * Controlador HTTP del módulo Métricas (HU 11 · EQ-187).
 */
function responder(res, status, cuerpo) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(cuerpo));
}

function responderError(res, error, mensajeGenerico) {
  if (error?.status && error?.codigo) {
    const payload = {
      codigo: error.codigo,
      mensaje: error.message,
    };
    if (error.errores && typeof error.errores === "object") {
      payload.errores = error.errores;
    }
    return responder(res, error.status, payload);
  }

  console.error("[metricas]", error);
  return responder(res, 500, {
    codigo: "ERROR_INTERNO",
    mensaje: mensajeGenerico,
  });
}

export class ControladorMetricas {
  /**
   * @param {Object} dependencias
   * @param {Object} dependencias.obtenerConteosCasoUso
   * @param {Object} [dependencias.obtenerMetricasCasoUso]
   */
  constructor({ obtenerConteosCasoUso, obtenerMetricasCasoUso = null }) {
    this.obtenerConteosCasoUso = obtenerConteosCasoUso;
    this.obtenerMetricasCasoUso = obtenerMetricasCasoUso;
  }

  async obtenerFiltros(_req, res, contexto = {}) {
    try {
      const catalogos = await this.obtenerConteosCasoUso.obtenerFiltros(contexto);
      return responder(res, 200, catalogos);
    } catch (error) {
      return responderError(res, error, "No se pudieron obtener los catálogos de filtros.");
    }
  }

  async obtenerConteos(req, res, contexto = {}) {
    try {
      const q = new URL(req.url, "http://localhost").searchParams;
      const resultado = await this.obtenerConteosCasoUso.ejecutar(
        {
          periodo: q.get("periodo") ?? undefined,
          campus: q.get("campus") ?? undefined,
          carrera: q.get("carrera") ?? undefined,
          colaboradorId: q.get("colaboradorId") ?? q.get("colaborador_id") ?? undefined,
        },
        contexto
      );
      return responder(res, 200, resultado);
    } catch (error) {
      return responderError(res, error, "No se pudieron calcular los conteos de métricas.");
    }
  }

  async obtenerIndicadores(req, res, contexto = {}) {
    try {
      const q = new URL(req.url, "http://localhost").searchParams;
      const resultado = await this.obtenerMetricasCasoUso.ejecutar(
        {
          periodo: q.get("periodo") ?? undefined,
          campus: q.get("campus") ?? undefined,
          carrera: q.get("carrera") ?? undefined,
          colaboradorId: q.get("colaboradorId") ?? q.get("colaborador_id") ?? undefined,
        },
        contexto
      );
      return responder(res, 200, resultado);
    } catch (error) {
      return responderError(res, error, "No se pudieron calcular los indicadores de métricas.");
    }
  }
}
