/**
 * Caso de Uso: Gestión de categorías de preguntas frecuentes (EQ-152 / HU10-7).
 *
 * Reglas garantizadas sin deadlocks:
 *   - RN-146-08 y RN-146-09: crear categoría o actualizarla en bloque con `preguntas` exige al menos
 *     una pregunta válida (`400 CATEGORIA_SIN_PREGUNTAS`) y ejecuta atómicamente en `transaccion()`.
 *   - CA-146-08: no se puede eliminar una categoría que aún conserve preguntas (`409 CATEGORIA_CON_PREGUNTAS`);
 *     para retirarla primero se reasignan sus preguntas a otra categoría mediante `PUT /faq/preguntas/:id`.
 *   - Hook opcional `sincronizadorHu8` reservado para `EQ-153`.
 */
import { ErrorConocimiento } from "../dominio/errores.js";
import {
  validarCategoriaFaq,
  validarPreguntaFaq,
} from "../dominio/validaciones-conocimiento.js";
import { verificarAdministrador } from "./autorizacion.js";

function traducirConflictoCategoria(error) {
  if (error instanceof ErrorConocimiento && error.codigo === "CATEGORIA_FAQ_DUPLICADA") {
    return new ErrorConocimiento(
      409,
      "CATEGORIA_DUPLICADA",
      error.message,
      error.errores || { nombre: "Ya existe una categoría con ese nombre." }
    );
  }
  return error;
}

function validarArregloPreguntasObligatorio(preguntasCrudas) {
  if (!Array.isArray(preguntasCrudas) || preguntasCrudas.length === 0) {
    throw new ErrorConocimiento(
      400,
      "CATEGORIA_SIN_PREGUNTAS",
      "Una categoría de preguntas frecuentes debe contener al menos una pregunta válida.",
      { preguntas: "Debes incluir al menos una pregunta válida." }
    );
  }

  const validadas = [];
  for (let i = 0; i < preguntasCrudas.length; i += 1) {
    const cruda = preguntasCrudas[i];
    if (!cruda || typeof cruda !== "object" || Array.isArray(cruda)) {
      throw new ErrorConocimiento(
        400,
        "DATOS_INVALIDOS",
        "Cada pregunta debe enviarse como un objeto válido.",
        { [`preguntas.${i}`]: "Pregunta con formato inválido." }
      );
    }

    try {
      const validada = validarPreguntaFaq({ orden: i + 1, ...cruda });
      validadas.push({
        ...(typeof cruda.id === "string" && cruda.id.trim() ? { id: cruda.id.trim() } : {}),
        ...validada,
      });
    } catch (err) {
      throw new ErrorConocimiento(
        400,
        "DATOS_INVALIDOS",
        err.message,
        err.errores || { [`preguntas.${i}`]: err.message }
      );
    }
  }
  return validadas;
}

export class GestionarCategoriasFaqCasoUso {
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
   * Crea una categoría junto con sus preguntas iniciales en una sola transacción.
   * @param {Record<string, unknown>} datos
   * @param {Object} [contexto]
   */
  async crearCategoria(datos = {}, contexto = {}) {
    verificarAdministrador(contexto);

    if (!datos || typeof datos !== "object" || Array.isArray(datos)) {
      throw new ErrorConocimiento(
        400,
        "DATOS_INVALIDOS",
        "Los datos de la categoría deben enviarse como un objeto."
      );
    }

    const preguntasValidadas = validarArregloPreguntasObligatorio(datos.preguntas);

    let categoriaValidada;
    try {
      categoriaValidada = validarCategoriaFaq(
        { nombre: datos.nombre, orden: datos.orden },
        { requerirPreguntas: false }
      );
    } catch (err) {
      if (err instanceof ErrorConocimiento && err.status === 400) {
        throw new ErrorConocimiento(400, "DATOS_INVALIDOS", err.message, err.errores || null);
      }
      throw err;
    }

    let creada;
    try {
      creada = await this.repositorio.crearCategoriaFaq({
        nombre: categoriaValidada.nombre,
        orden: categoriaValidada.orden,
        preguntas: preguntasValidadas,
      });
    } catch (error) {
      throw traducirConflictoCategoria(error);
    }

    const respuesta = {
      id: creada.id,
      nombre: creada.nombre,
      orden: creada.orden,
      createdAt: creada.createdAt,
      updatedAt: creada.updatedAt,
      totalPreguntas: creada.preguntas.length,
      preguntas: creada.preguntas,
    };

    const sync = await this.sincronizadorHu8?.alCrearCategoria?.(respuesta, contexto);
    const preguntasFinales = sync?.preguntas ?? respuesta.preguntas;
    const categoriaFinal = {
      ...respuesta,
      totalPreguntas: preguntasFinales.length,
      preguntas: preguntasFinales,
    };

    return {
      categoria: categoriaFinal,
      ...(sync?.resumen ? { mensajesHu8: sync.resumen } : {}),
    };
  }

  /**
   * Edita una categoría (nombre/orden y opcionalmente reemplaza en bloque sus preguntas en transacción).
   * @param {string} id
   * @param {Record<string, unknown>} datos
   * @param {Object} [contexto]
   */
  async actualizarCategoria(id, datos = {}, contexto = {}) {
    verificarAdministrador(contexto);

    const idLimpio = typeof id === "string" ? id.trim() : "";
    if (!idLimpio) {
      throw new ErrorConocimiento(400, "ID_INVALIDO", "El identificador de la categoría es obligatorio.");
    }

    if (!datos || typeof datos !== "object" || Array.isArray(datos)) {
      throw new ErrorConocimiento(
        400,
        "DATOS_INVALIDOS",
        "Los datos de la categoría deben enviarse como un objeto."
      );
    }

    const actual = await this.repositorio.obtenerCategoriaFaqPorId(idLimpio);
    if (!actual) {
      throw new ErrorConocimiento(
        404,
        "CATEGORIA_NO_ENCONTRADA",
        "No se encontró la categoría de preguntas frecuentes solicitada."
      );
    }

    let categoriaValidada;
    try {
      categoriaValidada = validarCategoriaFaq(
        {
          nombre: datos.nombre !== undefined ? datos.nombre : actual.nombre,
          orden: datos.orden !== undefined ? datos.orden : actual.orden,
        },
        { requerirPreguntas: false }
      );
    } catch (err) {
      if (err instanceof ErrorConocimiento && err.status === 400) {
        throw new ErrorConocimiento(400, "DATOS_INVALIDOS", err.message, err.errores || null);
      }
      throw err;
    }

    const preguntasValidadas =
      datos.preguntas !== undefined
        ? validarArregloPreguntasObligatorio(datos.preguntas)
        : null;

    let resultado;
    const preguntasEliminadas = [];
    try {
      resultado = await this.repositorio.transaccion(async (tx) => {
        const actualizada = await tx.actualizarCategoriaFaq(idLimpio, {
          nombre: categoriaValidada.nombre,
          orden: categoriaValidada.orden,
        });
        if (!actualizada) {
          throw new ErrorConocimiento(
            404,
            "CATEGORIA_NO_ENCONTRADA",
            "No se encontró la categoría de preguntas frecuentes solicitada."
          );
        }

        if (preguntasValidadas !== null) {
          const existentes = await tx.listarPreguntasFaq({ categoriaId: idLimpio });
          const idsExistentes = new Set(existentes.map((p) => p.id));
          const idsConservados = new Set();

          for (const preg of preguntasValidadas) {
            if (preg.id && idsExistentes.has(preg.id)) {
              const previa = existentes.find((e) => e.id === preg.id);
              await tx.actualizarPreguntaFaq(preg.id, {
                categoriaId: idLimpio,
                pregunta: preg.pregunta,
                respuesta: preg.respuesta,
                alcance: preg.alcance,
                programaOProceso: preg.programaOProceso,
                llaveHu8: preg.llaveHu8 ?? previa?.llaveHu8 ?? null,
                mensajeHu8Id: preg.mensajeHu8Id ?? previa?.mensajeHu8Id ?? null,
                orden: preg.orden,
              });
              idsConservados.add(preg.id);
            } else {
              const nueva = await tx.crearPreguntaFaq(idLimpio, {
                pregunta: preg.pregunta,
                respuesta: preg.respuesta,
                alcance: preg.alcance,
                programaOProceso: preg.programaOProceso,
                llaveHu8: preg.llaveHu8,
                mensajeHu8Id: preg.mensajeHu8Id,
                orden: preg.orden,
              });
              idsConservados.add(nueva.id);
            }
          }

          for (const vieja of existentes) {
            if (!idsConservados.has(vieja.id)) {
              preguntasEliminadas.push(vieja);
              await tx.eliminarPreguntaFaq(vieja.id);
            }
          }
        }

        const preguntasFinales = await tx.listarPreguntasFaq({ categoriaId: idLimpio });
        return {
          ...actualizada,
          totalPreguntas: preguntasFinales.length,
          preguntas: preguntasFinales,
        };
      });
    } catch (error) {
      throw traducirConflictoCategoria(error);
    }

    const sync = await this.sincronizadorHu8?.alActualizarCategoria?.(resultado, {
      ...contexto,
      preguntasEliminadas,
    });
    const preguntasFinales = sync?.preguntas ?? resultado.preguntas;
    const categoriaFinal = {
      ...resultado,
      totalPreguntas: preguntasFinales.length,
      preguntas: preguntasFinales,
    };

    return {
      categoria: categoriaFinal,
      ...(sync?.resumen ? { mensajesHu8: sync.resumen } : {}),
    };
  }

  /**
   * Elimina una categoría únicamente si ya no tiene preguntas asociadas (CA-146-08).
   * @param {string} id
   * @param {Object} [contexto]
   */
  async eliminarCategoria(id, contexto = {}) {
    verificarAdministrador(contexto);

    const idLimpio = typeof id === "string" ? id.trim() : "";
    if (!idLimpio) {
      throw new ErrorConocimiento(400, "ID_INVALIDO", "El identificador de la categoría es obligatorio.");
    }

    const actual = await this.repositorio.obtenerCategoriaFaqPorId(idLimpio);
    if (!actual) {
      throw new ErrorConocimiento(
        404,
        "CATEGORIA_NO_ENCONTRADA",
        "No se encontró la categoría de preguntas frecuentes solicitada."
      );
    }

    const preguntas = await this.repositorio.listarPreguntasFaq({ categoriaId: idLimpio });
    if (preguntas.length > 0) {
      throw new ErrorConocimiento(
        409,
        "CATEGORIA_CON_PREGUNTAS",
        `No se puede eliminar la categoría "${actual.nombre}" porque conserva ${preguntas.length} pregunta(s) asociada(s). Primero reasigna o elimina sus preguntas.`
      );
    }

    await this.repositorio.eliminarCategoriaFaq(idLimpio);
    await this.sincronizadorHu8?.alEliminarCategoria?.({ id: idLimpio, anterior: actual }, contexto);

    return {
      eliminada: true,
      id: idLimpio,
    };
  }
}
