/**
 * Controlador HTTP del módulo Conocimiento (HU 10 · EQ-149).
 * Traduce solicitudes HTTP a casos de uso y serializa respuestas y errores de dominio.
 */
import { verificarAdministrador } from "../aplicacion/autorizacion.js";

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

  console.error("[conocimiento]", error);
  return responder(res, 500, {
    codigo: "ERROR_INTERNO",
    mensaje: mensajeGenerico,
  });
}

export function leerCuerpoJson(req, maxBytes = 65_536) {
  return new Promise((resolve, reject) => {
    let body = "";

    req.on("data", (chunk) => {
      body += chunk;
      if (Buffer.byteLength(body) > maxBytes) {
        reject(
          Object.assign(new Error("Solicitud demasiado grande."), {
            status: 413,
            codigo: "SOLICITUD_GRANDE",
          })
        );
        req.destroy();
      }
    });

    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(
          Object.assign(
            new Error("El cuerpo de la solicitud no contiene JSON válido."),
            { status: 400, codigo: "JSON_INVALIDO" }
          )
        );
      }
    });

    req.on("error", reject);
  });
}

function decodificarId(idCrudo) {
  try {
    return decodeURIComponent(idCrudo);
  } catch {
    throw Object.assign(new Error("El ID no es válido."), {
      status: 400,
      codigo: "ID_INVALIDO",
    });
  }
}

export class ConocimientoControlador {
  /**
   * @param {Object} dependencias
   * @param {Object} dependencias.repositorio
   * @param {Object} dependencias.listarPreparatoriasCasoUso
   * @param {Object} dependencias.obtenerPreparatoriaCasoUso
   * @param {Object} dependencias.crearPreparatoriaCasoUso
   * @param {Object} dependencias.actualizarPreparatoriaCasoUso
   * @param {Object} dependencias.eliminarPreparatoriaCasoUso
   */
  constructor({
    repositorio,
    listarPreparatoriasCasoUso,
    obtenerPreparatoriaCasoUso,
    crearPreparatoriaCasoUso,
    actualizarPreparatoriaCasoUso,
    eliminarPreparatoriaCasoUso,
  }) {
    this.repositorio = repositorio;
    this.listarPreparatoriasCasoUso = listarPreparatoriasCasoUso;
    this.obtenerPreparatoriaCasoUso = obtenerPreparatoriaCasoUso;
    this.crearPreparatoriaCasoUso = crearPreparatoriaCasoUso;
    this.actualizarPreparatoriaCasoUso = actualizarPreparatoriaCasoUso;
    this.eliminarPreparatoriaCasoUso = eliminarPreparatoriaCasoUso;
  }

  async listarTiposDocumento(_req, res, contexto = {}) {
    try {
      verificarAdministrador(contexto);
      const tiposDocumento = await this.repositorio.listarTiposDocumento({ soloActivos: true });
      return responder(res, 200, { tiposDocumento });
    } catch (error) {
      return responderError(res, error, "No se pudo consultar el catálogo de tipos de documento.");
    }
  }

  async listarPreparatorias(req, res, contexto = {}) {
    try {
      const q = new URL(req.url, "http://localhost").searchParams;
      const resultado = await this.listarPreparatoriasCasoUso.ejecutar(
        {
          busqueda: q.get("busqueda") ?? q.get("q") ?? "",
          pagina: q.get("pagina") ?? q.get("page") ?? undefined,
          tamano: q.get("tamano") ?? undefined,
          limit: q.get("limit") ?? undefined,
          incluirInactivas: q.get("incluirInactivas") ?? q.get("incluir_inactivas") ?? undefined,
          ordenarPor: q.get("ordenarPor") ?? q.get("ordenar_por") ?? undefined,
          ordenDireccion: q.get("ordenDireccion") ?? q.get("orden_direccion") ?? undefined,
        },
        contexto
      );
      return responder(res, 200, resultado);
    } catch (error) {
      return responderError(res, error, "No se pudo consultar el listado de preparatorias.");
    }
  }

  async obtenerPreparatoria(_req, res, contexto = {}, idCrudo) {
    try {
      const id = decodificarId(idCrudo);
      const resultado = await this.obtenerPreparatoriaCasoUso.ejecutar(id, contexto);
      return responder(res, 200, resultado);
    } catch (error) {
      return responderError(res, error, "No se pudo consultar el detalle de la preparatoria.");
    }
  }

  async crearPreparatoria(req, res, contexto = {}) {
    try {
      const cuerpo = await leerCuerpoJson(req);
      const resultado = await this.crearPreparatoriaCasoUso.ejecutar(cuerpo, contexto);
      return responder(res, 201, resultado);
    } catch (error) {
      return responderError(res, error, "No se pudo registrar la preparatoria.");
    }
  }

  async actualizarPreparatoria(req, res, contexto = {}, idCrudo) {
    try {
      const id = decodificarId(idCrudo);
      const cuerpo = await leerCuerpoJson(req);
      const resultado = await this.actualizarPreparatoriaCasoUso.ejecutar(id, cuerpo, contexto);
      return responder(res, 200, resultado);
    } catch (error) {
      return responderError(res, error, "No se pudo actualizar la preparatoria.");
    }
  }

  async eliminarPreparatoria(_req, res, contexto = {}, idCrudo) {
    try {
      const id = decodificarId(idCrudo);
      const resultado = await this.eliminarPreparatoriaCasoUso.ejecutar(id, contexto);
      return responder(res, 200, resultado);
    } catch (error) {
      return responderError(res, error, "No se pudo eliminar la preparatoria.");
    }
  }
}
