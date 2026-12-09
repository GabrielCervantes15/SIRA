/**
 * HU4-7 / EQ-133 · Rutas del chat (REST). Prefijo /api/v1/chat (también /api/chat).
 *
 *   GET  /conversaciones                        lista de la cartera (filtros + paginación)
 *   GET  /conversaciones/:id/mensajes           historial incremental (limit, antes, despues)
 *   POST /conversaciones/:id/leida              marcar como leída
 *   GET  /conversaciones/:id/caja               estado de la caja de texto (EQ-134)
 *
 * La sesión y el rol se verifican en el servidor antes de llegar aquí; este enrutador
 * recibe `contexto.usuario`.
 */
import { ErrorChat } from "./aplicacion/cartera.js";

function responder(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(JSON.stringify(payload));
}

export function crearEnrutadorChat({ listarConversaciones, obtenerMensajes, marcarLeida, obtenerCaja }) {
  return async function despacharChat(req, res, contexto = {}) {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    const ruta = url.pathname.replace(/^\/api\/v1\/chat/, "").replace(/^\/api\/chat/, "").replace(/\/+$/, "");
    const colaboradorId = contexto.usuario?.idInstitucional;

    const rutaMensajes = ruta.match(/^\/conversaciones\/([^/]+)\/mensajes$/);
    const rutaLeida = ruta.match(/^\/conversaciones\/([^/]+)\/leida$/);
    const rutaCaja = ruta.match(/^\/conversaciones\/([^/]+)\/caja$/);
    const esLista = ruta === "/conversaciones";
    if (!(esLista || rutaMensajes || rutaLeida || rutaCaja)) return false;

    const permitido = rutaLeida ? "POST" : "GET";
    if (req.method !== permitido) {
      res.setHeader?.("Allow", permitido);
      responder(res, 405, { codigo: "METODO_NO_PERMITIDO", mensaje: `Usa ${permitido} en esta ruta.` });
      return true;
    }

    try {
      const q = url.searchParams;
      if (esLista) {
        responder(res, 200, await listarConversaciones.ejecutar({
          colaboradorId, estado: q.get("estado"), soloNoLeidos: q.get("soloNoLeidos"), busqueda: q.get("busqueda"),
          carrera: q.get("carrera"), semaforo: q.get("semaforo"), limit: q.get("limit"), offset: q.get("offset"),
        }));
      } else {
        let conversacionId;
        try { conversacionId = decodeURIComponent((rutaMensajes || rutaLeida || rutaCaja)[1]); }
        catch { throw new ErrorChat(400, "PARAMETRO_INVALIDO", "Identificador de conversación inválido."); }
        if (rutaCaja) responder(res, 200, await obtenerCaja.ejecutar({ colaboradorId, conversacionId, rol: contexto.usuario?.rol }));
        else if (rutaMensajes) {
          responder(res, 200, await obtenerMensajes.ejecutar({ colaboradorId, conversacionId, limit: q.get("limit"), antes: q.get("antes"), despues: q.get("despues") }));
        } else responder(res, 200, await marcarLeida.ejecutar({ colaboradorId, conversacionId }));
      }
    } catch (error) {
      if (error instanceof ErrorChat) responder(res, error.status, { codigo: error.codigo, mensaje: error.message });
      else {
        console.error("[chat] error inesperado:", error);
        responder(res, 500, { codigo: "ERROR_INTERNO", mensaje: "No se pudo procesar la solicitud del chat." });
      }
    }
    return true;
  };
}
