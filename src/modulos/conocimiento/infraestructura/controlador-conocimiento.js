/**
 * Controlador HTTP del módulo Conocimiento (HU 10 · EQ-149).
 * Traduce solicitudes HTTP a casos de uso y serializa respuestas y errores de dominio.
 */
import { verificarAdministrador } from "../aplicacion/autorizacion.js";
import { ENLACE_CATALOGO_HU8 } from "../dominio/generador-mensajes-hu8.js";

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
    listarFaqCasoUso,
    gestionarCategoriasFaqCasoUso,
    gestionarPreguntasFaqCasoUso,
    sincronizadorHu8 = null,
  }) {
    this.repositorio = repositorio;
    this.listarPreparatoriasCasoUso = listarPreparatoriasCasoUso;
    this.obtenerPreparatoriaCasoUso = obtenerPreparatoriaCasoUso;
    this.crearPreparatoriaCasoUso = crearPreparatoriaCasoUso;
    this.actualizarPreparatoriaCasoUso = actualizarPreparatoriaCasoUso;
    this.eliminarPreparatoriaCasoUso = eliminarPreparatoriaCasoUso;
    this.listarFaqCasoUso = listarFaqCasoUso;
    this.gestionarCategoriasFaqCasoUso = gestionarCategoriasFaqCasoUso;
    this.gestionarPreguntasFaqCasoUso = gestionarPreguntasFaqCasoUso;
    this.sincronizadorHu8 = sincronizadorHu8;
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

  // ---------------------------------------------------------------------------
  // Preguntas Frecuentes (FAQ) — EQ-152 / HU10-7
  // ---------------------------------------------------------------------------

  async listarCategoriasFaq(req, res, contexto = {}) {
    try {
      const q = new URL(req.url, "http://localhost").searchParams;
      const resultado = await this.listarFaqCasoUso.listarCategorias(
        {
          busqueda: q.get("busqueda") ?? q.get("q") ?? "",
          alcance: q.get("alcance") ?? undefined,
        },
        contexto
      );
      return responder(res, 200, resultado);
    } catch (error) {
      return responderError(res, error, "No se pudieron consultar las categorías de preguntas frecuentes.");
    }
  }

  async crearCategoriaFaq(req, res, contexto = {}) {
    try {
      const cuerpo = await leerCuerpoJson(req);
      const resultado = await this.gestionarCategoriasFaqCasoUso.crearCategoria(cuerpo, contexto);
      return responder(res, 201, resultado);
    } catch (error) {
      return responderError(res, error, "No se pudo crear la categoría de preguntas frecuentes.");
    }
  }

  async actualizarCategoriaFaq(req, res, contexto = {}, idCrudo) {
    try {
      const id = decodificarId(idCrudo);
      const cuerpo = await leerCuerpoJson(req);
      const resultado = await this.gestionarCategoriasFaqCasoUso.actualizarCategoria(
        id,
        cuerpo,
        contexto
      );
      return responder(res, 200, resultado);
    } catch (error) {
      return responderError(res, error, "No se pudo actualizar la categoría de preguntas frecuentes.");
    }
  }

  async eliminarCategoriaFaq(_req, res, contexto = {}, idCrudo) {
    try {
      const id = decodificarId(idCrudo);
      const resultado = await this.gestionarCategoriasFaqCasoUso.eliminarCategoria(id, contexto);
      return responder(res, 200, resultado);
    } catch (error) {
      return responderError(res, error, "No se pudo eliminar la categoría de preguntas frecuentes.");
    }
  }

  async listarPreguntasFaq(req, res, contexto = {}) {
    try {
      const q = new URL(req.url, "http://localhost").searchParams;
      const resultado = await this.listarFaqCasoUso.listarPreguntas(
        {
          categoriaId: q.get("categoriaId") ?? q.get("categoria_id") ?? undefined,
          alcance: q.get("alcance") ?? undefined,
          programaOProceso: q.get("programaOProceso") ?? q.get("programa_o_proceso") ?? undefined,
          busqueda: q.get("busqueda") ?? q.get("q") ?? undefined,
        },
        contexto
      );
      return responder(res, 200, resultado);
    } catch (error) {
      return responderError(res, error, "No se pudieron consultar las preguntas frecuentes.");
    }
  }

  async crearPreguntaFaq(req, res, contexto = {}) {
    try {
      const cuerpo = await leerCuerpoJson(req);
      const resultado = await this.gestionarPreguntasFaqCasoUso.crearPregunta(cuerpo, contexto);
      return responder(res, 201, resultado);
    } catch (error) {
      return responderError(res, error, "No se pudo crear la pregunta frecuente.");
    }
  }

  async actualizarPreguntaFaq(req, res, contexto = {}, idCrudo) {
    try {
      const id = decodificarId(idCrudo);
      const cuerpo = await leerCuerpoJson(req);
      const resultado = await this.gestionarPreguntasFaqCasoUso.actualizarPregunta(
        id,
        cuerpo,
        contexto
      );
      return responder(res, 200, resultado);
    } catch (error) {
      return responderError(res, error, "No se pudo actualizar la pregunta frecuente.");
    }
  }

  async eliminarPreguntaFaq(_req, res, contexto = {}, idCrudo) {
    try {
      const id = decodificarId(idCrudo);
      const resultado = await this.gestionarPreguntasFaqCasoUso.eliminarPregunta(id, contexto);
      return responder(res, 200, resultado);
    } catch (error) {
      return responderError(res, error, "No se pudo eliminar la pregunta frecuente.");
    }
  }

  // ---------------------------------------------------------------------------
  // Sincronización y regeneración de mensajes en catálogo HU 8 (EQ-153 / HU10-8)
  // ---------------------------------------------------------------------------

  async regenerarMensajesHu8(_req, res, contexto = {}) {
    try {
      verificarAdministrador(contexto);
      if (typeof this.sincronizadorHu8?.regenerarTodo !== "function") {
        return responder(res, 200, {
          regenerados: 0,
          creados: 0,
          actualizados: 0,
          desactivados: 0,
          total: 0,
          ids: [],
          enlaceCatalogo: ENLACE_CATALOGO_HU8,
        });
      }
      const resultado = await this.sincronizadorHu8.regenerarTodo();
      return responder(res, 200, resultado);
    } catch (error) {
      return responderError(res, error, "No se pudieron regenerar los mensajes hacia el catálogo de HU 8.");
    }
  }
}
