/**
 * Repositorio del catálogo en memoria, cargado de datos-semilla/mensajes-ia.json (EQ-95):
 * el mismo catálogo que muestra la pantalla de Mensajes y que usa el envío de HU 1.
 * Valida el catálogo al arrancar: si la semilla está mal formada, el servidor no inicia
 * con mensajes rotos (por ejemplo, una variable usada que no se declaró).
 *
 * EQ-153 (HU10-8): soporta sincronización interna idempotente desde el módulo Conocimiento
 * (`guardarMensajeGenerado` y `desactivarMensajeGenerado`) sin exponer escritura HTTP en HU 8.
 */
import { readFileSync } from "node:fs";
import {
  catalogoDesdeSemilla,
  normalizarMensajeGenerado,
  validarCatalogo,
} from "../dominio/catalogo.js";

const RUTA_SEMILLA = new URL("../../../../datos-semilla/mensajes-ia.json", import.meta.url);

function copiar(m) {
  const clon = structuredClone(m);
  delete clon.activo;
  delete clon.fuente;
  return clon;
}

export class RepositorioCatalogoMemoria {
  /**
   * @param {Object} [opciones]
   * @param {Array} [opciones.mensajes] - En el formato de la semilla; si no se indica, se lee el archivo.
   */
  constructor({ mensajes } = {}) {
    const datos = catalogoDesdeSemilla(mensajes ?? JSON.parse(readFileSync(RUTA_SEMILLA, "utf8")).mensajes);
    const errores = validarCatalogo(datos);
    if (errores.length) {
      throw new Error(`Catálogo de mensajes inválido:\n- ${errores.join("\n- ")}`);
    }
    this.mensajes = datos
      .map((m) => ({ ...structuredClone(m), activo: true, fuente: m.fuente ?? "EQ-93" }))
      .sort((a, b) => a.categoria.localeCompare(b.categoria) || a.orden - b.orden);
  }

  async listar({ categoria } = {}) {
    return this.mensajes
      .filter((m) => m.activo !== false && (!categoria || m.categoria === categoria))
      .map(copiar);
  }

  async obtenerPorId(id) {
    const m = this.mensajes.find((x) => x.id === id && x.activo !== false);
    return m ? copiar(m) : null;
  }

  async contarPorCategoria() {
    const conteo = { ENVIO: 0, RESPUESTA: 0 };
    for (const m of this.mensajes) {
      if (m.activo !== false) conteo[m.categoria] += 1;
    }
    return conteo;
  }

  /**
   * Upsert idempotente de un mensaje `RESPUESTA` generado desde HU 10 (EQ-153).
   * @param {Object} entrada
   * @returns {Promise<{ accion: "CREADO"|"ACTUALIZADO", mensaje: Object }>}
   */
  async guardarMensajeGenerado(entrada) {
    const id = String(entrada?.id ?? "").trim();
    const indice = this.mensajes.findIndex((x) => x.id === id);

    if (indice >= 0) {
      const previo = this.mensajes[indice];
      const actualizado = normalizarMensajeGenerado(entrada, previo.orden);
      this.mensajes[indice] = actualizado;
      this.mensajes.sort((a, b) => a.categoria.localeCompare(b.categoria) || a.orden - b.orden);
      return { accion: "ACTUALIZADO", mensaje: copiar(actualizado) };
    }

    const maxOrden = this.mensajes
      .filter((m) => m.categoria === "RESPUESTA")
      .reduce((max, m) => Math.max(max, m.orden), 0);
    const creado = normalizarMensajeGenerado(entrada, maxOrden + 1);
    this.mensajes.push(creado);
    this.mensajes.sort((a, b) => a.categoria.localeCompare(b.categoria) || a.orden - b.orden);
    return { accion: "CREADO", mensaje: copiar(creado) };
  }

  /**
   * Desactiva de forma idempotente un mensaje generado cuando su origen en HU 10 se elimina (EQ-153).
   * @param {string} id
   * @returns {Promise<{ accion: "DESACTIVADO"|"OMITIDO", id: string }>}
   */
  async desactivarMensajeGenerado(id) {
    const idLimpio = String(id ?? "").trim();
    if (!idLimpio) return { accion: "OMITIDO", id: "" };

    const existente = this.mensajes.find((x) => x.id === idLimpio);
    if (!existente || existente.activo === false) {
      return { accion: "OMITIDO", id: idLimpio };
    }

    existente.activo = false;
    return { accion: "DESACTIVADO", id: idLimpio };
  }
}
