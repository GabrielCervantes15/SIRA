/**
 * BASE-17 (EQ-126) · API del reloj para el simulador y las pruebas manuales.
 *
 *   GET    /api/v1/reloj           estado del reloj (hora del servidor y zona)
 *   PUT    /api/v1/reloj           { instante, avanza? }       fija la hora simulada
 *   POST   /api/v1/reloj/avanzar   { dias?, horas?, minutos?, segundos? }
 *   POST   /api/v1/reloj/pausar    congela la hora simulada
 *   POST   /api/v1/reloj/reanudar  la hora simulada vuelve a correr
 *   DELETE /api/v1/reloj           vuelve a la hora real
 *
 * Todas piden sesión. Los cambios solo existen con el reloj controlable
 * (SIRA_RELOJ_CONTROLABLE=true y fuera de producción); si no, responden 404.
 * Cada cambio se publica en el bus como `sistema.reloj.cambiado` para que las tareas
 * programadas (HU5-5) se ejecuten al momento sin esperar.
 */
import { randomUUID } from "node:crypto";
import { ErrorReloj } from "./reloj.js";

export const RUTA_RELOJ = "/api/v1/reloj";
export const TIPO_EVENTO_RELOJ_CAMBIADO = "sistema.reloj.cambiado";
const MAX_CUERPO = 4_096;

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
        reject(Object.assign(new ErrorReloj("CUERPO_DEMASIADO_GRANDE", "Solicitud demasiado grande."), { status: 413 }));
      }
    });
    req.on("end", () => {
      if (excedido) return;
      try {
        const valor = cuerpo ? JSON.parse(cuerpo) : {};
        if (!valor || typeof valor !== "object" || Array.isArray(valor)) throw new Error();
        resolve(valor);
      } catch {
        reject(new ErrorReloj("JSON_INVALIDO", "El cuerpo debe ser un objeto JSON."));
      }
    });
    req.on("error", reject);
  });
}

/**
 * @param {{ reloj: any, obtenerSesion: (req:any)=>any, bus?: { publicar: Function } }} dependencias
 * @returns {(req:any, res:any, url:URL) => Promise<boolean>} true si atendió la petición.
 */
export function crearEnrutadorReloj({ reloj, obtenerSesion, bus }) {
  async function publicarCambio(cambio, sesion) {
    if (!bus?.publicar) return;
    await bus.publicar(TIPO_EVENTO_RELOJ_CAMBIADO, {
      eventId: randomUUID(), tipo: TIPO_EVENTO_RELOJ_CAMBIADO, version: 1, publicadoEn: cambio.ahora,
      datos: { ...cambio, zonaHoraria: reloj.zonaHoraria, cambiadoPor: sesion.usuario?.idInstitucional ?? null },
    });
  }

  return async function enrutar(req, res, url) {
    const ruta = url.pathname.replace(/\/+$/, "");
    if (ruta !== RUTA_RELOJ && !ruta.startsWith(`${RUTA_RELOJ}/`)) return false;

    const sesion = obtenerSesion(req);
    if (!sesion) {
      responder(res, 401, { codigo: "SESION_NO_VALIDA", mensaje: "Debes iniciar sesión para acceder a esta funcionalidad." });
      return true;
    }
    if (ruta === RUTA_RELOJ && req.method === "GET") {
      responder(res, 200, reloj.estado());
      return true;
    }
    if (!reloj.controlable) {
      responder(res, 404, { codigo: "RELOJ_NO_CONTROLABLE", mensaje: "El reloj controlable no está activo (SIRA_RELOJ_CONTROLABLE=true, fuera de producción)." });
      return true;
    }

    const acciones = {
      [`PUT ${RUTA_RELOJ}`]: (c) => reloj.fijar(c.instante, typeof c.avanza === "boolean" ? { avanza: c.avanza } : {}),
      [`DELETE ${RUTA_RELOJ}`]: () => reloj.restablecer(),
      [`POST ${RUTA_RELOJ}/avanzar`]: (c) => reloj.avanzar(c),
      [`POST ${RUTA_RELOJ}/pausar`]: () => reloj.pausar(),
      [`POST ${RUTA_RELOJ}/reanudar`]: () => reloj.reanudar(),
    };
    const accion = acciones[`${req.method} ${ruta}`];
    if (!accion) {
      responder(res, 404, { codigo: "NO_ENCONTRADO", mensaje: "Recurso no encontrado." });
      return true;
    }
    try {
      const cuerpo = req.method === "PUT" || req.method === "POST" ? await leerJson(req) : {};
      if (req.method === "PUT" && typeof cuerpo.avanza !== "undefined" && typeof cuerpo.avanza !== "boolean") {
        throw new ErrorReloj("AVANZA_INVALIDO", "avanza debe ser verdadero o falso.");
      }
      const cambio = accion(cuerpo);
      await publicarCambio(cambio, sesion);
      responder(res, 200, { ...reloj.estado(), anterior: cambio.anterior, motivo: cambio.motivo });
    } catch (error) {
      if (!(error instanceof ErrorReloj)) throw error;
      responder(res, error.status, { codigo: error.codigo, mensaje: error.message });
    }
    return true;
  };
}
