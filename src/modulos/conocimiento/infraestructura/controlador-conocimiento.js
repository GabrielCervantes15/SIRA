/**
 * Controlador HTTP del módulo Conocimiento (HU 10 · EQ-149).
 * Traduce solicitudes HTTP a casos de uso y serializa respuestas y errores de dominio.
 */
import { verificarAdministrador } from "../aplicacion/autorizacion.js";
import { TAMANO_MAXIMO_LOGO_BYTES } from "../aplicacion/gestionar-logo-preparatoria.caso-uso.js";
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

export function leerCuerpoBinario(req, maxBytes = TAMANO_MAXIMO_LOGO_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let excedido = false;
    let finalizado = false;
    const limiteCorte = maxBytes * 16;

    req.on("data", (chunk) => {
      if (finalizado) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        excedido = true;
        chunks.length = 0;
        if (totalBytes > limiteCorte) {
          finalizado = true;
          reject(
            Object.assign(
              new Error("El logotipo excede el tamaño máximo permitido de 1 MB."),
              {
                status: 413,
                codigo: "LOGO_DEMASIADO_GRANDE",
              }
            )
          );
          req.destroy();
          return;
        }
        req.resume();
        return;
      }
      chunks.push(buf);
    });

    req.on("end", () => {
      if (finalizado) return;
      finalizado = true;
      if (excedido) {
        reject(
          Object.assign(
            new Error("El logotipo excede el tamaño máximo permitido de 1 MB."),
            {
              status: 413,
              codigo: "LOGO_DEMASIADO_GRANDE",
            }
          )
        );
        return;
      }
      resolve(Buffer.concat(chunks));
    });

    req.on("error", (error) => {
      if (finalizado) return;
      finalizado = true;
      reject(error);
    });
  });
}

function decodificarBase64Logo(contenidoBase64) {
  if (typeof contenidoBase64 !== "string" || !contenidoBase64.trim()) {
    throw Object.assign(
      new Error("Debes proporcionar el contenido de la imagen en base64."),
      { status: 400, codigo: "LOGO_BASE64_INVALIDO" }
    );
  }

  let base64Limpio = contenidoBase64.trim();
  let tipoMimeDataUri = null;
  const matchDataUri = base64Limpio.match(/^data:([^;,\s]+);base64,([\s\S]+)$/i);
  if (matchDataUri) {
    tipoMimeDataUri = matchDataUri[1].trim().toLowerCase();
    base64Limpio = matchDataUri[2].trim();
  }

  base64Limpio = base64Limpio.replace(/\s+/g, "");
  if (
    !base64Limpio ||
    base64Limpio.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(base64Limpio)
  ) {
    throw Object.assign(
      new Error("El contenido base64 proporcionado no es válido."),
      { status: 400, codigo: "LOGO_BASE64_INVALIDO" }
    );
  }

  return {
    buffer: Buffer.from(base64Limpio, "base64"),
    tipoMimeDataUri,
  };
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
    gestionarLogoPreparatoriaCasoUso = null,
    gestionarTramitesPreparatoriaCasoUso = null,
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
    this.gestionarLogoPreparatoriaCasoUso = gestionarLogoPreparatoriaCasoUso;
    this.gestionarTramitesPreparatoriaCasoUso = gestionarTramitesPreparatoriaCasoUso;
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

  async subirLogoPreparatoria(req, res, contexto = {}, idCrudo) {
    try {
      const id = decodificarId(idCrudo);
      const contentType = String(req.headers["content-type"] || "");
      const mimeHeader = contentType.split(";")[0].trim().toLowerCase();

      let buffer;
      let tipoMime = null;
      let nombreArchivo = req.headers["x-nombre-archivo"]
        ? String(req.headers["x-nombre-archivo"])
        : null;

      if (mimeHeader === "application/json") {
        const bufferJson = await leerCuerpoBinario(
          req,
          Math.ceil(TAMANO_MAXIMO_LOGO_BYTES * 1.5) + 16_384
        );
        let cuerpo = {};
        try {
          const textoJson = bufferJson.toString("utf8");
          cuerpo = textoJson ? JSON.parse(textoJson) : {};
        } catch {
          throw Object.assign(
            new Error("El cuerpo de la solicitud no contiene JSON válido."),
            { status: 400, codigo: "JSON_INVALIDO" }
          );
        }
        const decodificado = decodificarBase64Logo(cuerpo?.contenidoBase64);
        buffer = decodificado.buffer;
        tipoMime =
          typeof cuerpo?.tipoMime === "string" && cuerpo.tipoMime.trim()
            ? cuerpo.tipoMime.trim()
            : decodificado.tipoMimeDataUri;
        if (typeof cuerpo?.nombreArchivo === "string" && cuerpo.nombreArchivo.trim()) {
          nombreArchivo = cuerpo.nombreArchivo.trim();
        }
      } else {
        buffer = await leerCuerpoBinario(req, TAMANO_MAXIMO_LOGO_BYTES);
        if (mimeHeader && mimeHeader !== "application/octet-stream") {
          tipoMime = mimeHeader;
        }
      }

      const resultado = await this.gestionarLogoPreparatoriaCasoUso.subirLogo(
        {
          preparatoriaId: id,
          buffer,
          tipoMime,
          nombreArchivo,
        },
        contexto
      );
      return responder(res, 200, resultado);
    } catch (error) {
      return responderError(res, error, "No se pudo guardar el logotipo de la preparatoria.");
    }
  }

  async obtenerLogoPreparatoria(_req, res, contexto = {}, idCrudo) {
    try {
      const id = decodificarId(idCrudo);
      const { buffer, tipoMime } =
        await this.gestionarLogoPreparatoriaCasoUso.obtenerLogo(id, contexto);
      res.writeHead(200, {
        "Content-Type": tipoMime,
        "Content-Length": buffer.length,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(buffer);
      return;
    } catch (error) {
      return responderError(res, error, "No se pudo obtener el logotipo de la preparatoria.");
    }
  }

  async eliminarLogoPreparatoria(_req, res, contexto = {}, idCrudo) {
    try {
      const id = decodificarId(idCrudo);
      const resultado = await this.gestionarLogoPreparatoriaCasoUso.eliminarLogo(
        id,
        contexto
      );
      return responder(res, 200, resultado);
    } catch (error) {
      return responderError(res, error, "No se pudo eliminar el logotipo de la preparatoria.");
    }
  }

  // ---------------------------------------------------------------------------
  // Trámites por preparatoria — EQ-151 / HU10-6
  // ---------------------------------------------------------------------------

  async listarTramitesPreparatoria(_req, res, contexto = {}, idCrudo) {
    try {
      const id = decodificarId(idCrudo);
      const resultado = await this.gestionarTramitesPreparatoriaCasoUso.listar(
        id,
        contexto
      );
      return responder(res, 200, resultado);
    } catch (error) {
      return responderError(res, error, "No se pudieron consultar los trámites de la preparatoria.");
    }
  }

  async crearTramitePreparatoria(req, res, contexto = {}, idCrudo) {
    try {
      const id = decodificarId(idCrudo);
      const cuerpo = await leerCuerpoJson(req);
      const resultado = await this.gestionarTramitesPreparatoriaCasoUso.crear(
        id,
        cuerpo,
        contexto
      );
      return responder(res, 201, resultado);
    } catch (error) {
      return responderError(res, error, "No se pudo registrar el trámite de la preparatoria.");
    }
  }

  async actualizarTramitePreparatoria(req, res, contexto = {}, idCrudo, tramiteIdCrudo) {
    try {
      const id = decodificarId(idCrudo);
      const tramiteId = decodificarId(tramiteIdCrudo);
      const cuerpo = await leerCuerpoJson(req);
      const resultado = await this.gestionarTramitesPreparatoriaCasoUso.actualizar(
        id,
        tramiteId,
        cuerpo,
        contexto
      );
      return responder(res, 200, resultado);
    } catch (error) {
      return responderError(res, error, "No se pudo actualizar el trámite de la preparatoria.");
    }
  }

  async eliminarTramitePreparatoria(_req, res, contexto = {}, idCrudo, tramiteIdCrudo) {
    try {
      const id = decodificarId(idCrudo);
      const tramiteId = decodificarId(tramiteIdCrudo);
      const resultado = await this.gestionarTramitesPreparatoriaCasoUso.eliminar(
        id,
        tramiteId,
        contexto
      );
      return responder(res, 200, resultado);
    } catch (error) {
      return responderError(res, error, "No se pudo eliminar el trámite de la preparatoria.");
    }
  }

  async reemplazarTramitesPreparatoria(req, res, contexto = {}, idCrudo) {
    try {
      const id = decodificarId(idCrudo);
      const cuerpo = await leerCuerpoJson(req);
      const resultado = await this.gestionarTramitesPreparatoriaCasoUso.reemplazarLista(
        id,
        cuerpo,
        contexto
      );
      return responder(res, 200, resultado);
    } catch (error) {
      return responderError(res, error, "No se pudo reemplazar la lista de trámites de la preparatoria.");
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
