/**
 * Enrutador HTTP del módulo Métricas (HU 11 · EQ-187).
 * Atiende /api/v1/metricas/... y alias /api/metricas/...
 */
export function crearEnrutadorMetricas({ controlador }) {
  return async function despacharMetricas(req, res, contexto = {}) {
    const { pathname } = new URL(
      req.url,
      `http://${req.headers.host || "localhost"}`
    );

    const prefijo = pathname.match(/^\/api\/(?:v1\/)?metricas(?=\/|$)/);
    if (!prefijo) return false;

    const ruta = pathname.slice(prefijo[0].length) || "/";

    if ((ruta === "/filtros" || ruta === "/filtros/") && req.method === "GET") {
      await controlador.obtenerFiltros(req, res, contexto);
      return true;
    }

    if ((ruta === "/conteos" || ruta === "/conteos/") && req.method === "GET") {
      await controlador.obtenerConteos(req, res, contexto);
      return true;
    }

    if (
      (ruta === "/indicadores" || ruta === "/indicadores/" || ruta === "/") &&
      req.method === "GET"
    ) {
      await controlador.obtenerIndicadores(req, res, contexto);
      return true;
    }

    return false;
  };
}
