/**
 * Caso de Uso: Gestionar trámites por preparatoria (EQ-151 / HU10-6).
 * Lista hija independiente por plantel con validación de nombre único por preparatoria
 * y reemplazo completo en transacción para el editor de HU10-11.
 */
import { ErrorConocimiento } from "../dominio/errores.js";
import {
  normalizarTextoBusqueda,
  validarTramitePreparatoria,
} from "../dominio/validaciones-conocimiento.js";
import { verificarAdministrador } from "./autorizacion.js";

async function obtenerPreparatoriaExistente(repositorio, preparatoriaId) {
  const idLimpio = typeof preparatoriaId === "string" ? preparatoriaId.trim() : "";
  if (!idLimpio) {
    throw new ErrorConocimiento(
      400,
      "ID_INVALIDO",
      "El identificador de la preparatoria es obligatorio."
    );
  }

  const preparatoria = await repositorio.obtenerPreparatoriaPorId(idLimpio);
  if (!preparatoria) {
    throw new ErrorConocimiento(
      404,
      "PREPARATORIA_NO_ENCONTRADA",
      "No se encontró la preparatoria solicitada."
    );
  }

  return preparatoria;
}

function verificarNombreUnico(tramites, nombre, excluirId = null) {
  const objetivo = normalizarTextoBusqueda(nombre);
  const duplicado = tramites.find(
    (item) =>
      item.id !== excluirId && normalizarTextoBusqueda(item.nombre) === objetivo
  );
  if (duplicado) {
    throw new ErrorConocimiento(
      409,
      "TRAMITE_DUPLICADO",
      "Ya existe un trámite con ese nombre en esta preparatoria.",
      { nombre: "Ya existe un trámite con ese nombre en esta preparatoria." }
    );
  }
}

export class GestionarTramitesPreparatoriaCasoUso {
  /**
   * @param {Object} dependencias
   * @param {Object} dependencias.repositorio
   */
  constructor({ repositorio }) {
    this.repositorio = repositorio;
  }

  /**
   * @param {string} preparatoriaId
   * @param {Object} [contexto]
   */
  async listar(preparatoriaId, contexto = {}) {
    verificarAdministrador(contexto);
    const preparatoria = await obtenerPreparatoriaExistente(
      this.repositorio,
      preparatoriaId
    );
    const tramites = await this.repositorio.listarTramitesDePreparatoria(
      preparatoria.id
    );

    return {
      preparatoria: {
        id: preparatoria.id,
        alias: preparatoria.alias,
      },
      tramites,
      total: tramites.length,
    };
  }

  /**
   * @param {string} preparatoriaId
   * @param {Record<string, unknown>} [datos]
   * @param {Object} [contexto]
   */
  async crear(preparatoriaId, datos = {}, contexto = {}) {
    verificarAdministrador(contexto);
    const preparatoria = await obtenerPreparatoriaExistente(
      this.repositorio,
      preparatoriaId
    );

    if (!datos || typeof datos !== "object" || Array.isArray(datos)) {
      throw new ErrorConocimiento(
        400,
        "TRAMITE_INVALIDO",
        "Los datos del trámite deben enviarse como un objeto."
      );
    }

    const existentes = await this.repositorio.listarTramitesDePreparatoria(
      preparatoria.id
    );
    const maxOrden = existentes.reduce(
      (max, item) => Math.max(max, Number(item.orden) || 0),
      0
    );
    const ordenCalculado =
      datos.orden === undefined || datos.orden === null
        ? maxOrden + 1
        : datos.orden;

    const validado = validarTramitePreparatoria({
      ...datos,
      orden: ordenCalculado,
    });
    verificarNombreUnico(existentes, validado.nombre);

    const tramite = await this.repositorio.crearTramiteDePreparatoria(
      preparatoria.id,
      validado
    );

    return {
      tramite,
      mensaje: "Trámite registrado correctamente.",
    };
  }

  /**
   * @param {string} preparatoriaId
   * @param {string} tramiteId
   * @param {Record<string, unknown>} [datos]
   * @param {Object} [contexto]
   */
  async actualizar(preparatoriaId, tramiteId, datos = {}, contexto = {}) {
    verificarAdministrador(contexto);
    const preparatoria = await obtenerPreparatoriaExistente(
      this.repositorio,
      preparatoriaId
    );

    const tramIdLimpio = typeof tramiteId === "string" ? tramiteId.trim() : "";
    if (!tramIdLimpio) {
      throw new ErrorConocimiento(
        400,
        "ID_INVALIDO",
        "El identificador del trámite es obligatorio."
      );
    }

    if (!datos || typeof datos !== "object" || Array.isArray(datos)) {
      throw new ErrorConocimiento(
        400,
        "TRAMITE_INVALIDO",
        "Los datos del trámite deben enviarse como un objeto."
      );
    }

    const existentes = await this.repositorio.listarTramitesDePreparatoria(
      preparatoria.id
    );
    const actual = existentes.find((item) => item.id === tramIdLimpio);
    if (!actual) {
      throw new ErrorConocimiento(
        404,
        "TRAMITE_NO_ENCONTRADO",
        "No se encontró el trámite solicitado en esta preparatoria."
      );
    }

    const validado = validarTramitePreparatoria({
      nombre: datos.nombre !== undefined ? datos.nombre : actual.nombre,
      descripcion:
        datos.descripcion !== undefined ? datos.descripcion : actual.descripcion,
      orden: datos.orden !== undefined ? datos.orden : actual.orden,
    });
    verificarNombreUnico(existentes, validado.nombre, actual.id);

    const tramite = await this.repositorio.actualizarTramiteDePreparatoria(
      preparatoria.id,
      actual.id,
      validado
    );
    if (!tramite) {
      throw new ErrorConocimiento(
        404,
        "TRAMITE_NO_ENCONTRADO",
        "No se encontró el trámite solicitado en esta preparatoria."
      );
    }

    return {
      tramite,
      mensaje: "Trámite actualizado correctamente.",
    };
  }

  /**
   * @param {string} preparatoriaId
   * @param {string} tramiteId
   * @param {Object} [contexto]
   */
  async eliminar(preparatoriaId, tramiteId, contexto = {}) {
    verificarAdministrador(contexto);
    const preparatoria = await obtenerPreparatoriaExistente(
      this.repositorio,
      preparatoriaId
    );

    const tramIdLimpio = typeof tramiteId === "string" ? tramiteId.trim() : "";
    if (!tramIdLimpio) {
      throw new ErrorConocimiento(
        400,
        "ID_INVALIDO",
        "El identificador del trámite es obligatorio."
      );
    }

    const eliminado = await this.repositorio.eliminarTramiteDePreparatoria(
      preparatoria.id,
      tramIdLimpio
    );
    if (!eliminado) {
      throw new ErrorConocimiento(
        404,
        "TRAMITE_NO_ENCONTRADO",
        "No se encontró el trámite solicitado en esta preparatoria."
      );
    }

    return {
      eliminado: true,
      id: tramIdLimpio,
      preparatoriaId: preparatoria.id,
      mensaje: "Trámite eliminado correctamente.",
    };
  }

  /**
   * Reemplaza de forma atómica la lista completa de trámites de una preparatoria.
   * @param {string} preparatoriaId
   * @param {Record<string, unknown>|Array<unknown>} [datos]
   * @param {Object} [contexto]
   */
  async reemplazarLista(preparatoriaId, datos = {}, contexto = {}) {
    verificarAdministrador(contexto);
    const preparatoria = await obtenerPreparatoriaExistente(
      this.repositorio,
      preparatoriaId
    );

    const listaCruda = Array.isArray(datos) ? datos : datos?.tramites;
    if (!Array.isArray(listaCruda)) {
      throw new ErrorConocimiento(
        400,
        "TRAMITES_INVALIDOS",
        "Debes enviar un arreglo en el campo 'tramites'."
      );
    }

    const nombresVistos = new Set();
    const validados = listaCruda.map((item, indice) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        throw new ErrorConocimiento(
          400,
          "TRAMITE_INVALIDO",
          `El trámite en la posición ${indice + 1} debe ser un objeto.`
        );
      }

      const ordenEntrada =
        item.orden === undefined || item.orden === null ? indice + 1 : item.orden;
      const validado = validarTramitePreparatoria({
        ...item,
        orden: ordenEntrada,
      });

      const claveNombre = normalizarTextoBusqueda(validado.nombre);
      if (nombresVistos.has(claveNombre)) {
        throw new ErrorConocimiento(
          409,
          "TRAMITE_DUPLICADO",
          `El nombre de trámite "${validado.nombre}" está repetido dentro de esta preparatoria.`,
          { nombre: "No se permiten nombres de trámites repetidos en la misma preparatoria." }
        );
      }
      nombresVistos.add(claveNombre);

      return {
        idOriginal: typeof item.id === "string" ? item.id.trim() : "",
        ...validado,
      };
    });

    const tramites = await this.repositorio.transaccion(async (tx) => {
      const repoTx = tx || this.repositorio;
      const actuales = await repoTx.listarTramitesDePreparatoria(preparatoria.id);
      const idsActuales = new Set(actuales.map((a) => a.id));

      for (const actual of actuales) {
        await repoTx.eliminarTramiteDePreparatoria(preparatoria.id, actual.id);
      }

      const idsUsados = new Set();
      const creados = [];
      for (const item of validados) {
        const preservarId =
          item.idOriginal &&
          idsActuales.has(item.idOriginal) &&
          !idsUsados.has(item.idOriginal);
        if (preservarId) {
          idsUsados.add(item.idOriginal);
        }

        const creado = await repoTx.crearTramiteDePreparatoria(preparatoria.id, {
          ...(preservarId ? { id: item.idOriginal } : {}),
          nombre: item.nombre,
          descripcion: item.descripcion,
          orden: item.orden,
        });
        creados.push(creado);
      }

      return creados.sort((a, b) => a.orden - b.orden || a.id.localeCompare(b.id));
    });

    return {
      preparatoria: {
        id: preparatoria.id,
        alias: preparatoria.alias,
      },
      tramites,
      total: tramites.length,
      mensaje: "Lista de trámites actualizada correctamente.",
    };
  }
}
