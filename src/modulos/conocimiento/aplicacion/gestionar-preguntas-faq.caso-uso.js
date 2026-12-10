/**
 * Caso de Uso: Gestión individual de preguntas frecuentes (EQ-152 / HU10-7).
 *
 * Reglas aplicadas:
 *   - CA-146-09 y CA-146-10: alta y edición con alcance `GENERAL` o `ESPECIFICO` (`programaOProceso`
 *     obligatorio cuando el alcance es `ESPECIFICO`).
 *   - Reasignación: `PUT /faq/preguntas/:id` permite mover preguntas a otra categoría existente,
 *     habilitando vaciar una categoría origen sin perder preguntas para luego eliminarla (CA-146-08).
 *   - RN-146-09: `DELETE /faq/preguntas/:id` bloquea eliminar la última pregunta de su categoría
 *     con `409 ULTIMA_PREGUNTA_DE_CATEGORIA`.
 *   - Hook opcional `sincronizadorHu8` reservado para `EQ-153`.
 */
import { ErrorConocimiento } from "../dominio/errores.js";
import { validarPreguntaFaq } from "../dominio/validaciones-conocimiento.js";
import { verificarAdministrador } from "./autorizacion.js";

export class GestionarPreguntasFaqCasoUso {
  /**
   * @param {Object} dependencias
   * @param {Object} dependencias.repositorio
   * @param {Object|null} [dependencias.sincronizadorHu8] - Hook opcional para EQ-153.
   */
  constructor({ repositorio, sincronizadorHu8 = null }) {
    this.repositorio = repositorio;
    this.sincronizadorHu8 = sincronizadorHu8;
  }

  /**
   * Crea una pregunta frecuente dentro de una categoría existente.
   * @param {Record<string, unknown>} datos
   * @param {Object} [contexto]
   */
  async crearPregunta(datos = {}, contexto = {}) {
    verificarAdministrador(contexto);

    if (!datos || typeof datos !== "object" || Array.isArray(datos)) {
      throw new ErrorConocimiento(
        400,
        "DATOS_INVALIDOS",
        "Los datos de la pregunta frecuente deben enviarse como un objeto."
      );
    }

    const categoriaId = typeof datos.categoriaId === "string" ? datos.categoriaId.trim() : "";
    if (!categoriaId) {
      throw new ErrorConocimiento(
        400,
        "DATOS_INVALIDOS",
        "La categoría es obligatoria.",
        { categoriaId: "Debes indicar la categoría de la pregunta." }
      );
    }

    const categoria = await this.repositorio.obtenerCategoriaFaqPorId(categoriaId);
    if (!categoria) {
      throw new ErrorConocimiento(
        404,
        "CATEGORIA_NO_ENCONTRADA",
        "La categoría de preguntas frecuentes indicada no existe."
      );
    }

    let validada;
    try {
      validada = validarPreguntaFaq(datos);
    } catch (err) {
      if (err instanceof ErrorConocimiento && err.status === 400) {
        throw new ErrorConocimiento(400, "DATOS_INVALIDOS", err.message, err.errores || null);
      }
      throw err;
    }

    const creada = await this.repositorio.crearPreguntaFaq(categoriaId, validada);
    const sync = await this.sincronizadorHu8?.alCrearPregunta?.(creada, contexto);
    const preguntaFinal = sync?.faq ?? creada;

    return {
      pregunta: preguntaFinal,
      ...(sync?.resumen ? { mensajesHu8: sync.resumen } : {}),
    };
  }

  /**
   * Edita una pregunta frecuente y permite opcionalmente reasignarla a otra categoría existente.
   * @param {string} id
   * @param {Record<string, unknown>} datos
   * @param {Object} [contexto]
   */
  async actualizarPregunta(id, datos = {}, contexto = {}) {
    verificarAdministrador(contexto);

    const idLimpio = typeof id === "string" ? id.trim() : "";
    if (!idLimpio) {
      throw new ErrorConocimiento(400, "ID_INVALIDO", "El identificador de la pregunta es obligatorio.");
    }

    if (!datos || typeof datos !== "object" || Array.isArray(datos)) {
      throw new ErrorConocimiento(
        400,
        "DATOS_INVALIDOS",
        "Los datos de la pregunta frecuente deben enviarse como un objeto."
      );
    }

    const actual = await this.repositorio.obtenerPreguntaFaqPorId(idLimpio);
    if (!actual) {
      throw new ErrorConocimiento(
        404,
        "PREGUNTA_NO_ENCONTRADA",
        "No se encontró la pregunta frecuente solicitada."
      );
    }

    const categoriaDestino =
      datos.categoriaId !== undefined ? String(datos.categoriaId ?? "").trim() : actual.categoriaId;
    if (!categoriaDestino) {
      throw new ErrorConocimiento(
        400,
        "DATOS_INVALIDOS",
        "La categoría es obligatoria.",
        { categoriaId: "Debes indicar una categoría válida." }
      );
    }

    const categoria = await this.repositorio.obtenerCategoriaFaqPorId(categoriaDestino);
    if (!categoria) {
      throw new ErrorConocimiento(
        404,
        "CATEGORIA_NO_ENCONTRADA",
        "La categoría destino indicada no existe."
      );
    }

    const alcanceNuevo = datos.alcance !== undefined ? datos.alcance : actual.alcance;
    const programaOProceso =
      datos.programaOProceso !== undefined
        ? datos.programaOProceso
        : String(alcanceNuevo).trim().toUpperCase() === "GENERAL"
          ? null
          : actual.programaOProceso;

    let validada;
    try {
      validada = validarPreguntaFaq({
        pregunta: datos.pregunta !== undefined ? datos.pregunta : actual.pregunta,
        respuesta: datos.respuesta !== undefined ? datos.respuesta : actual.respuesta,
        alcance: alcanceNuevo,
        programaOProceso,
        llaveHu8: datos.llaveHu8 !== undefined ? datos.llaveHu8 : actual.llaveHu8,
        mensajeHu8Id: datos.mensajeHu8Id !== undefined ? datos.mensajeHu8Id : actual.mensajeHu8Id,
        orden: datos.orden !== undefined ? datos.orden : actual.orden,
      });
    } catch (err) {
      if (err instanceof ErrorConocimiento && err.status === 400) {
        throw new ErrorConocimiento(400, "DATOS_INVALIDOS", err.message, err.errores || null);
      }
      throw err;
    }

    const actualizada = await this.repositorio.actualizarPreguntaFaq(idLimpio, {
      categoriaId: categoriaDestino,
      ...validada,
    });

    const sync = await this.sincronizadorHu8?.alActualizarPregunta?.(actualizada, {
      anterior: actual,
      ...contexto,
    });
    const preguntaFinal = sync?.faq ?? actualizada;

    return {
      pregunta: preguntaFinal,
      ...(sync?.resumen ? { mensajesHu8: sync.resumen } : {}),
    };
  }

  /**
   * Elimina una pregunta frecuente, bloqueando si es la última pregunta de su categoría (RN-146-09).
   * @param {string} id
   * @param {Object} [contexto]
   */
  async eliminarPregunta(id, contexto = {}) {
    verificarAdministrador(contexto);

    const idLimpio = typeof id === "string" ? id.trim() : "";
    if (!idLimpio) {
      throw new ErrorConocimiento(400, "ID_INVALIDO", "El identificador de la pregunta es obligatorio.");
    }

    const eliminada = await this.repositorio.transaccion(async (tx) => {
      const actual = await tx.obtenerPreguntaFaqPorId(idLimpio);
      if (!actual) {
        throw new ErrorConocimiento(
          404,
          "PREGUNTA_NO_ENCONTRADA",
          "No se encontró la pregunta frecuente solicitada."
        );
      }

      const preguntasDeCategoria = await tx.listarPreguntasFaq({
        categoriaId: actual.categoriaId,
      });
      if (preguntasDeCategoria.length <= 1) {
        throw new ErrorConocimiento(
          409,
          "ULTIMA_PREGUNTA_DE_CATEGORIA",
          "Una categoría no puede quedar sin preguntas. Reasigna la pregunta o elimina la categoría después de reasignarla."
        );
      }

      await tx.eliminarPreguntaFaq(idLimpio);
      return actual;
    });

    await this.sincronizadorHu8?.alEliminarPregunta?.(eliminada, contexto);

    return {
      eliminada: true,
      id: idLimpio,
    };
  }
}
