/**
 * HU4-4 (EQ-130) · API del simulador de WhatsApp. Todas piden sesión (colaborador o administrador).
 *
 *   GET  /api/v1/simulador-whatsapp/estado                         { disponible, motivo, relojControlable }
 *   GET  /api/v1/simulador-whatsapp/aspirantes?busqueda=&limite=   aspirantes que el usuario puede simular
 *   GET  /api/v1/simulador-whatsapp/aspirantes/:id/chat            conversación vista desde el teléfono
 *   POST /api/v1/simulador-whatsapp/aspirantes/:id/mensajes        { texto } o { reentregar: whatsappMessageId }
 *   POST /api/v1/simulador-whatsapp/mensajes/:wamid/estado         { estado: ENTREGADO|LEIDO|FALLIDO, motivo? }
 *
 * Sin simulador disponible (producción o Cloud API real) todo, salvo /estado, responde 409.
 * La hora simulada se maneja con la API del reloj de BASE-17 (/api/v1/reloj).
 */
import { ErrorSimulador } from "../aplicacion/simulador.js";

export const RUTA_SIMULADOR = "/api/v1/simulador-whatsapp";
const MAX_CUERPO = 16_384;

function responder(res, status, cuerpo) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(JSON.stringify(cuerpo));
}

function leerJson(req) {
  return new Promise((resolve, reject) => {
    let cuerpo = "";
    let excedido = false;
    req.on("data", (trozo) => {
      if (excedido) return;
      cuerpo += trozo;
      if (Buffer.byteLength(cuerpo) > MAX_CUERPO) {
        excedido = true;
        reject(new ErrorSimulador("CUERPO_DEMASIADO_GRANDE", "Solicitud demasiado grande.", 413));
      }
    });
    req.on("end", () => {
      if (excedido) return;
      try {
        const valor = cuerpo ? JSON.parse(cuerpo) : {};
        if (!valor || typeof valor !== "object" || Array.isArray(valor)) throw new Error();
        resolve(valor);
      } catch {
        reject(new ErrorSimulador("JSON_INVALIDO", "El cuerpo debe ser un objeto JSON."));
      }
    });
    req.on("error", reject);
  });
}

function limiteDeConsulta(url) {
  const texto = url.searchParams.get("limite");
  if (texto === null || texto === "") return 50;
  if (!/^\d{1,3}$/.test(texto) || Number(texto) < 1 || Number(texto) > 200) {
    throw new ErrorSimulador("PARAMETRO_INVALIDO", "limite debe ser un número entre 1 y 200.");
  }
  return Number(texto);
}

function segmento(texto) {
  try {
    return decodeURIComponent(texto);
  } catch {
    throw new ErrorSimulador("RUTA_INVALIDA", "Ruta inválida.");
  }
}

/**
 * @param {{ simulador: ReturnType<typeof import("../aplicacion/simulador.js").crearSimuladorWhatsApp>,
 *   obtenerSesion: (req: any) => any, relojControlable?: () => boolean,
 *   registrarError?: (mensaje: string, error?: any) => void }} dependencias
 */
export function crearEnrutadorSimulador({ simulador, obtenerSesion, relojControlable = () => false, registrarError = () => {} }) {
  return async function enrutar(req, res, url) {
    const ruta = url.pathname.replace(/\/+$/, "");
    if (ruta !== RUTA_SIMULADOR && !ruta.startsWith(`${RUTA_SIMULADOR}/`)) return false;

    const sesion = obtenerSesion(req);
    if (!sesion) {
      responder(res, 401, { codigo: "SESION_NO_VALIDA", mensaje: "Debes iniciar sesión para usar el simulador." });
      return true;
    }
    const usuario = sesion.usuario;
    const resto = ruta.slice(RUTA_SIMULADOR.length);
    const chat = resto.match(/^\/aspirantes\/([^/]+)\/chat$/);
    const mensajes = resto.match(/^\/aspirantes\/([^/]+)\/mensajes$/);
    const estado = resto.match(/^\/mensajes\/([^/]+)\/estado$/);

    try {
      if (resto === "/estado" && req.method === "GET") {
        responder(res, 200, { ...simulador.disponibilidad(), relojControlable: Boolean(relojControlable()) });
      } else if (resto === "/aspirantes" && req.method === "GET") {
        const aspiranteId = url.searchParams.get("aspiranteId");
        if (aspiranteId !== null && !/^[A-Za-z0-9._-]{1,50}$/.test(aspiranteId)) {
          throw new ErrorSimulador("PARAMETRO_INVALIDO", "aspiranteId debe ser un identificador válido.");
        }
        responder(res, 200, await simulador.listarAspirantes({
          usuario,
          busqueda: (url.searchParams.get("busqueda") ?? "").slice(0, 100),
          limite: limiteDeConsulta(url),
          aspiranteId,
        }));
      } else if (chat && req.method === "GET") {
        responder(res, 200, await simulador.obtenerChat({ usuario, aspiranteId: segmento(chat[1]) }));
      } else if (mensajes && req.method === "POST") {
        const cuerpo = await leerJson(req);
        const aspiranteId = segmento(mensajes[1]);
        if (cuerpo.reentregar !== undefined) {
          responder(res, 200, await simulador.reentregar({ usuario, aspiranteId, whatsappMessageId: cuerpo.reentregar }));
        } else {
          responder(res, 201, await simulador.enviarComoAspirante({ usuario, aspiranteId, texto: cuerpo.texto }));
        }
      } else if (estado && req.method === "POST") {
        const cuerpo = await leerJson(req);
        responder(res, 200, await simulador.cambiarEstado({
          usuario, whatsappMessageId: segmento(estado[1]), estado: cuerpo.estado, motivo: cuerpo.motivo,
        }));
      } else {
        const conocida = resto === "/estado" || resto === "/aspirantes" || chat || mensajes || estado;
        responder(res, conocida ? 405 : 404, conocida
          ? { codigo: "METODO_NO_PERMITIDO", mensaje: "Método no permitido." }
          : { codigo: "NO_ENCONTRADO", mensaje: "Recurso del simulador no encontrado." });
      }
    } catch (error) {
      if (error instanceof ErrorSimulador) {
        responder(res, error.status, { codigo: error.codigo, mensaje: error.message });
      } else {
        registrarError(`[simulador-whatsapp] ${error?.message}`, error);
        responder(res, 500, { codigo: "ERROR_INTERNO", mensaje: "No se pudo completar la simulación." });
      }
    }
    return true;
  };
}
