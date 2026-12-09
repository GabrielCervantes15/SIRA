/**
 * HU4-7 / EQ-133 · Rutas del chat (REST). Prefijo /api/v1/chat (también /api/chat).
 *
 *   GET  /conversaciones                        lista de la cartera (filtros + paginación)
 *   GET  /conversaciones/:id/mensajes           historial incremental (limit, antes, despues)
 *   POST /conversaciones/:id/leida              marcar como leída
 *   GET  /conversaciones/:id/caja               estado de la caja de texto (EQ-134)
 *   POST /conversaciones/:id/mensajes           el asesor envía un mensaje (EQ-135); toma la conversación y pausa la IA
 *   POST /conversaciones/:id/tomar              botón «Tomar conversación» (EQ-135)
 *   POST /conversaciones/:id/devolver-ia        «Devolver a la IA» (EQ-135)
 *   GET  /eventos                               tiempo real por SSE: mensajes, estados de entrega y no leídos (EQ-139)
 *
 * La sesión y el rol se verifican en el servidor antes de llegar aquí; este enrutador
 * recibe `contexto.usuario`.
 */
import { ErrorChat } from "./aplicacion/cartera.js";

function responder(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(JSON.stringify(payload));
}

const MAXIMO_CUERPO_BYTES = 32_768;

/** Lee un cuerpo JSON (objeto). Exige Content-Type application/json para que un formulario de otro sitio no pueda enviarlo. */
async function leerCuerpoJson(req) {
  if (!/^application\/json\b/i.test(String(req.headers["content-type"] ?? ""))) {
    throw new ErrorChat(415, "TIPO_NO_SOPORTADO", "El cuerpo debe enviarse como application/json.");
  }
  const trozos = [];
  let total = 0;
  for await (const trozo of req) {
    total += trozo.length;
    if (total > MAXIMO_CUERPO_BYTES) throw new ErrorChat(413, "CUERPO_DEMASIADO_GRANDE", "El cuerpo de la solicitud es demasiado grande.");
    trozos.push(trozo);
  }
  try {
    const cuerpo = JSON.parse(Buffer.concat(trozos).toString("utf8") || "{}");
    if (!cuerpo || typeof cuerpo !== "object" || Array.isArray(cuerpo)) throw new Error("no es un objeto");
    return cuerpo;
  } catch {
    throw new ErrorChat(400, "CUERPO_INVALIDO", "El cuerpo de la solicitud no es un JSON válido.");
  }
}

export function crearEnrutadorChat({ listarConversaciones, obtenerMensajes, marcarLeida, obtenerCaja, intervencion, canal }) {
  return async function despacharChat(req, res, contexto = {}) {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    const ruta = url.pathname.replace(/^\/api\/v1\/chat/, "").replace(/^\/api\/chat/, "").replace(/\/+$/, "");
    const colaboradorId = contexto.usuario?.idInstitucional;

    const rutaMensajes = ruta.match(/^\/conversaciones\/([^/]+)\/mensajes$/);
    const rutaLeida = ruta.match(/^\/conversaciones\/([^/]+)\/leida$/);
    const rutaCaja = ruta.match(/^\/conversaciones\/([^/]+)\/caja$/);
    const rutaTomar = ruta.match(/^\/conversaciones\/([^/]+)\/tomar$/);
    const rutaDevolver = ruta.match(/^\/conversaciones\/([^/]+)\/devolver-ia$/);
    const esLista = ruta === "/conversaciones";
    if (ruta === "/eventos") {
      if (req.method !== "GET") {
        res.setHeader?.("Allow", "GET");
        responder(res, 405, { codigo: "METODO_NO_PERMITIDO", mensaje: "Usa GET en esta ruta." });
      } else if (!canal) {
        responder(res, 501, { codigo: "NO_IMPLEMENTADO", mensaje: "El canal de tiempo real no está configurado." });
      } else {
        try { await canal.conectar(req, res, { usuario: contexto.usuario, sesionVigente: contexto.sesionVigente }); }
        catch (error) {
          if (res.headersSent) res.end();
          else if (error instanceof ErrorChat) responder(res, error.status, { codigo: error.codigo, mensaje: error.message });
          else { console.error("[chat] error al abrir el canal de tiempo real:", error); responder(res, 500, { codigo: "ERROR_INTERNO", mensaje: "No se pudo abrir el canal de tiempo real." }); }
        }
      }
      return true;
    }
    const coincide = rutaMensajes || rutaLeida || rutaCaja || rutaTomar || rutaDevolver;
    if (!(esLista || coincide)) return false;

    const permitidos = rutaMensajes ? ["GET", "POST"] : (rutaLeida || rutaTomar || rutaDevolver) ? ["POST"] : ["GET"];
    if (!permitidos.includes(req.method)) {
      res.setHeader?.("Allow", permitidos.join(", "));
      responder(res, 405, { codigo: "METODO_NO_PERMITIDO", mensaje: `Usa ${permitidos.join(" o ")} en esta ruta.` });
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
        try { conversacionId = decodeURIComponent(coincide[1]); }
        catch { throw new ErrorChat(400, "PARAMETRO_INVALIDO", "Identificador de conversación inválido."); }
        if (rutaCaja) responder(res, 200, await obtenerCaja.ejecutar({ colaboradorId, conversacionId, rol: contexto.usuario?.rol }));
        else if (rutaMensajes && req.method === "POST") {
          const cuerpo = await leerCuerpoJson(req);
          const claveIdempotencia = cuerpo.claveIdempotencia ?? req.headers["idempotency-key"] ?? undefined;
          const { duplicado, ...resultado } = await intervencion.enviar({ colaboradorId, conversacionId, contenido: cuerpo.contenido, claveIdempotencia });
          responder(res, duplicado ? 200 : 201, { ...resultado, duplicado });
        } else if (rutaTomar) responder(res, 200, await intervencion.tomar({ colaboradorId, conversacionId }));
        else if (rutaDevolver) responder(res, 200, await intervencion.devolverIA({ colaboradorId, conversacionId }));
        else if (rutaMensajes) {
          responder(res, 200, await obtenerMensajes.ejecutar({ colaboradorId, conversacionId, limit: q.get("limit"), antes: q.get("antes"), despues: q.get("despues") }));
        } else responder(res, 200, await marcarLeida.ejecutar({ colaboradorId, conversacionId }));
      }
    } catch (error) {
      if (error instanceof ErrorChat) responder(res, error.status, { codigo: error.codigo, mensaje: error.message, ...error.detalle });
      else {
        console.error("[chat] error inesperado:", error);
        responder(res, 500, { codigo: "ERROR_INTERNO", mensaje: "No se pudo procesar la solicitud del chat." });
      }
    }
    return true;
  };
}
