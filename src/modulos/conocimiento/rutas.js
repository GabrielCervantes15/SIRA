/**
 * Enrutador del módulo Conocimiento (HU 10 · EQ-149).
 * Atiende /api/v1/conocimiento/... y alias /api/conocimiento/...
 * Devuelve false si la ruta no pertenece al módulo o no corresponde a un recurso implementado.
 */
export function crearEnrutadorConocimiento({ controlador }) {
  return async function despacharConocimiento(req, res, contexto = {}) {
    const { pathname } = new URL(
      req.url,
      `http://${req.headers.host || "localhost"}`
    );

    const prefijo = pathname.match(/^\/api\/(?:v1\/)?conocimiento(?=\/|$)/);
    if (!prefijo) return false;

    const ruta = pathname.slice(prefijo[0].length) || "/";

    // Catálogo común fijo de tipos de documento (RN-146-05).
    if ((ruta === "/tipos-documento" || ruta === "/tipos-documento/") && req.method === "GET") {
      await controlador.listarTiposDocumento(req, res, contexto);
      return true;
    }

    // Colección de preparatorias (listar y crear).
    if (ruta === "/preparatorias" || ruta === "/preparatorias/") {
      if (req.method === "GET") {
        await controlador.listarPreparatorias(req, res, contexto);
        return true;
      }
      if (req.method === "POST") {
        await controlador.crearPreparatoria(req, res, contexto);
        return true;
      }
    }

    // Logotipo opcional de preparatoria (EQ-150 / HU10-5).
    const matchLogoPreparatoria = ruta.match(/^\/preparatorias\/([^/]+)\/logo\/?$/);
    if (matchLogoPreparatoria) {
      const idCrudo = matchLogoPreparatoria[1];
      if (req.method === "GET") {
        await controlador.obtenerLogoPreparatoria(req, res, contexto, idCrudo);
        return true;
      }
      if (req.method === "PUT") {
        await controlador.subirLogoPreparatoria(req, res, contexto, idCrudo);
        return true;
      }
      if (req.method === "DELETE") {
        await controlador.eliminarLogoPreparatoria(req, res, contexto, idCrudo);
        return true;
      }
    }

    // Trámites por preparatoria (EQ-151 / HU10-6).
    const matchTramiteIndividual = ruta.match(/^\/preparatorias\/([^/]+)\/tramites\/([^/]+)\/?$/);
    if (matchTramiteIndividual) {
      const idCrudo = matchTramiteIndividual[1];
      const tramiteIdCrudo = matchTramiteIndividual[2];
      if (req.method === "PUT") {
        await controlador.actualizarTramitePreparatoria(req, res, contexto, idCrudo, tramiteIdCrudo);
        return true;
      }
      if (req.method === "DELETE") {
        await controlador.eliminarTramitePreparatoria(req, res, contexto, idCrudo, tramiteIdCrudo);
        return true;
      }
    }

    const matchTramitesPreparatoria = ruta.match(/^\/preparatorias\/([^/]+)\/tramites\/?$/);
    if (matchTramitesPreparatoria) {
      const idCrudo = matchTramitesPreparatoria[1];
      if (req.method === "GET") {
        await controlador.listarTramitesPreparatoria(req, res, contexto, idCrudo);
        return true;
      }
      if (req.method === "POST") {
        await controlador.crearTramitePreparatoria(req, res, contexto, idCrudo);
        return true;
      }
      if (req.method === "PUT") {
        await controlador.reemplazarTramitesPreparatoria(req, res, contexto, idCrudo);
        return true;
      }
    }

    // Recurso individual de preparatoria (detalle, edición y eliminación).
    const matchPreparatoria = ruta.match(/^\/preparatorias\/([^/]+)$/);
    if (matchPreparatoria) {
      const idCrudo = matchPreparatoria[1];
      if (req.method === "GET") {
        await controlador.obtenerPreparatoria(req, res, contexto, idCrudo);
        return true;
      }
      if (req.method === "PUT") {
        await controlador.actualizarPreparatoria(req, res, contexto, idCrudo);
        return true;
      }
      if (req.method === "DELETE") {
        await controlador.eliminarPreparatoria(req, res, contexto, idCrudo);
        return true;
      }
    }

    // FAQ — Categorías (EQ-152 / HU10-7)
    if (ruta === "/faq/categorias" || ruta === "/faq/categorias/") {
      if (req.method === "GET") {
        await controlador.listarCategoriasFaq(req, res, contexto);
        return true;
      }
      if (req.method === "POST") {
        await controlador.crearCategoriaFaq(req, res, contexto);
        return true;
      }
    }

    const matchCategoriaFaq = ruta.match(/^\/faq\/categorias\/([^/]+)$/);
    if (matchCategoriaFaq) {
      const idCrudo = matchCategoriaFaq[1];
      if (req.method === "PUT") {
        await controlador.actualizarCategoriaFaq(req, res, contexto, idCrudo);
        return true;
      }
      if (req.method === "DELETE") {
        await controlador.eliminarCategoriaFaq(req, res, contexto, idCrudo);
        return true;
      }
    }

    // FAQ — Preguntas (EQ-152 / HU10-7)
    if (ruta === "/faq/preguntas" || ruta === "/faq/preguntas/") {
      if (req.method === "GET") {
        await controlador.listarPreguntasFaq(req, res, contexto);
        return true;
      }
      if (req.method === "POST") {
        await controlador.crearPreguntaFaq(req, res, contexto);
        return true;
      }
    }

    const matchPreguntaFaq = ruta.match(/^\/faq\/preguntas\/([^/]+)$/);
    if (matchPreguntaFaq) {
      const idCrudo = matchPreguntaFaq[1];
      if (req.method === "PUT") {
        await controlador.actualizarPreguntaFaq(req, res, contexto, idCrudo);
        return true;
      }
      if (req.method === "DELETE") {
        await controlador.eliminarPreguntaFaq(req, res, contexto, idCrudo);
        return true;
      }
    }

    // Regeneración idempotente de mensajes hacia catálogo HU 8 (EQ-153 / HU10-8)
    if (
      (ruta === "/mensajes-hu8/regenerar" || ruta === "/mensajes-hu8/regenerar/") &&
      req.method === "POST"
    ) {
      await controlador.regenerarMensajesHu8(req, res, contexto);
      return true;
    }

    return false;
  };
}
