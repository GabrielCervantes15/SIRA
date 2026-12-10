/**
 * Caso de Uso: Gestionar logotipo opcional de preparatorias (EQ-150 / HU10-5).
 * Permite subir/reemplazar, consultar y eliminar logotipos PNG, JPEG o WebP (máx. 1 MB)
 * validando magic bytes reales en servidor y protegiendo la ruta en disco.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { ErrorConocimiento } from "../dominio/errores.js";
import { verificarAdministrador } from "./autorizacion.js";
import { construirLogo } from "./formatear-preparatoria.js";

export const DIRECTORIO_LOGOS_POR_DEFECTO = path.resolve(
  process.cwd(),
  "datos-semilla/uploads/logos-preparatorias"
);

export const TAMANO_MAXIMO_LOGO_BYTES = 1024 * 1024;

export const TIPOS_MIME_LOGO_PERMITIDOS = [
  "image/png",
  "image/jpeg",
  "image/webp",
];

const EXTENSIONES_POR_MIME = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

function normalizarTipoMime(tipoMime) {
  if (typeof tipoMime !== "string") return "";
  return tipoMime.split(";")[0].trim().toLowerCase();
}

function sanitizarSegmentoArchivo(valor, fallback = "logo") {
  const texto = String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return texto || fallback;
}

/**
 * Detecta el tipo MIME real de una imagen a partir de sus magic bytes.
 * @param {Buffer} buffer
 * @returns {"image/png"|"image/jpeg"|"image/webp"|null}
 */
export function detectarTipoImagenPorMagicBytes(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 3) {
    return null;
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }

  // WebP: "RIFF" <4 bytes> "WEBP"
  if (
    buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }

  return null;
}

/**
 * Valida tamaño, MIME declarado y magic bytes reales del logotipo.
 * @param {{ buffer: Buffer, tipoMime?: string|null }} entrada
 * @returns {{ tipoMime: string, extension: string }}
 */
export function validarImagenLogo({ buffer, tipoMime = null } = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new ErrorConocimiento(
      400,
      "LOGO_VACIO",
      "Debes proporcionar una imagen válida para el logotipo."
    );
  }

  if (buffer.length > TAMANO_MAXIMO_LOGO_BYTES) {
    throw new ErrorConocimiento(
      413,
      "LOGO_DEMASIADO_GRANDE",
      "El logotipo excede el tamaño máximo permitido de 1 MB."
    );
  }

  const mimeDeclarado = normalizarTipoMime(tipoMime);
  if (mimeDeclarado && !TIPOS_MIME_LOGO_PERMITIDOS.includes(mimeDeclarado)) {
    throw new ErrorConocimiento(
      400,
      "TIPO_ARCHIVO_NO_PERMITIDO",
      "Solo se permiten logotipos en formato PNG, JPEG o WebP."
    );
  }

  const mimeReal = detectarTipoImagenPorMagicBytes(buffer);
  if (!mimeReal) {
    throw new ErrorConocimiento(
      400,
      "ARCHIVO_NO_ES_IMAGEN_VALIDA",
      "El contenido del archivo no corresponde a una imagen PNG, JPEG o WebP válida."
    );
  }

  if (mimeDeclarado && mimeDeclarado !== mimeReal) {
    throw new ErrorConocimiento(
      400,
      "TIPO_ARCHIVO_NO_COINCIDE",
      "El tipo MIME declarado no coincide con el formato real de la imagen."
    );
  }

  return {
    tipoMime: mimeReal,
    extension: EXTENSIONES_POR_MIME[mimeReal],
  };
}

function resolverRutaSeguraEnDirectorio(directorioBase, rutaRelativa) {
  const base = path.resolve(directorioBase);
  const nombreLimpio = path.basename(String(rutaRelativa ?? "").trim());
  if (!nombreLimpio || nombreLimpio === "." || nombreLimpio === "..") {
    throw new ErrorConocimiento(
      400,
      "RUTA_LOGO_INVALIDA",
      "La ruta del logotipo no es válida."
    );
  }

  const destino = path.resolve(base, nombreLimpio);
  const relativo = path.relative(base, destino);
  if (
    !relativo ||
    relativo.startsWith("..") ||
    path.isAbsolute(relativo)
  ) {
    throw new ErrorConocimiento(
      400,
      "RUTA_LOGO_INVALIDA",
      "La ruta del logotipo no es válida."
    );
  }

  return {
    rutaCompleta: destino,
    nombreArchivo: nombreLimpio,
  };
}

async function eliminarArchivoSilencioso(rutaArchivo) {
  if (!rutaArchivo) return;
  try {
    await unlink(rutaArchivo);
  } catch (error) {
    if (error?.code !== "ENOENT") {
      throw error;
    }
  }
}

export class GestionarLogoPreparatoriaCasoUso {
  /**
   * @param {Object} dependencias
   * @param {Object} dependencias.repositorio
   * @param {string} [dependencias.directorioLogos]
   */
  constructor({ repositorio, directorioLogos = DIRECTORIO_LOGOS_POR_DEFECTO }) {
    this.repositorio = repositorio;
    this.directorioLogos = path.resolve(directorioLogos || DIRECTORIO_LOGOS_POR_DEFECTO);
  }

  /**
   * @param {Object} entrada
   * @param {string} entrada.preparatoriaId
   * @param {Buffer} entrada.buffer
   * @param {string|null} [entrada.tipoMime]
   * @param {string|null} [entrada.nombreArchivo]
   * @param {Object} [contexto]
   */
  async subirLogo(
    { preparatoriaId, buffer, tipoMime = null, nombreArchivo = null },
    contexto = {}
  ) {
    verificarAdministrador(contexto);

    const idLimpio = typeof preparatoriaId === "string" ? preparatoriaId.trim() : "";
    if (!idLimpio) {
      throw new ErrorConocimiento(
        400,
        "ID_INVALIDO",
        "El identificador de la preparatoria es obligatorio."
      );
    }

    const preparatoria = await this.repositorio.obtenerPreparatoriaPorId(idLimpio);
    if (!preparatoria) {
      throw new ErrorConocimiento(
        404,
        "PREPARATORIA_NO_ENCONTRADA",
        "No se encontró la preparatoria solicitada."
      );
    }

    const { tipoMime: mimeValidado, extension } = validarImagenLogo({
      buffer,
      tipoMime,
    });

    const baseNombre = nombreArchivo
      ? path.basename(String(nombreArchivo), path.extname(String(nombreArchivo)))
      : "logo";
    const prefijoId = sanitizarSegmentoArchivo(preparatoria.id, "prep");
    const nombreSanitizado = sanitizarSegmentoArchivo(baseNombre, "logo");
    const archivoDestino = `${prefijoId}-${nombreSanitizado}-${randomUUID().slice(0, 8)}.${extension}`;

    const { rutaCompleta, nombreArchivo: nombreGuardado } = resolverRutaSeguraEnDirectorio(
      this.directorioLogos,
      archivoDestino
    );

    await mkdir(this.directorioLogos, { recursive: true });
    await writeFile(rutaCompleta, buffer);

    let actualizada;
    try {
      actualizada = await this.repositorio.actualizarPreparatoria(preparatoria.id, {
        logoRuta: nombreGuardado,
        logoMime: mimeValidado,
      });
    } catch (error) {
      await eliminarArchivoSilencioso(rutaCompleta);
      throw error;
    }

    if (preparatoria.logoRuta && preparatoria.logoRuta !== nombreGuardado) {
      try {
        const anterior = resolverRutaSeguraEnDirectorio(
          this.directorioLogos,
          preparatoria.logoRuta
        );
        await eliminarArchivoSilencioso(anterior.rutaCompleta);
      } catch {
        // Si el registro anterior apuntaba a una ruta inválida, se omite el borrado físico.
      }
    }

    return {
      preparatoria: {
        id: actualizada.id,
        alias: actualizada.alias,
        logo: construirLogo(actualizada),
      },
      mensaje: "Logotipo actualizado correctamente.",
    };
  }

  /**
   * @param {string} preparatoriaId
   * @param {Object} [contexto]
   */
  async obtenerLogo(preparatoriaId, contexto = {}) {
    verificarAdministrador(contexto);

    const idLimpio = typeof preparatoriaId === "string" ? preparatoriaId.trim() : "";
    if (!idLimpio) {
      throw new ErrorConocimiento(
        400,
        "ID_INVALIDO",
        "El identificador de la preparatoria es obligatorio."
      );
    }

    const preparatoria = await this.repositorio.obtenerPreparatoriaPorId(idLimpio);
    if (!preparatoria) {
      throw new ErrorConocimiento(
        404,
        "PREPARATORIA_NO_ENCONTRADA",
        "No se encontró la preparatoria solicitada."
      );
    }

    if (!preparatoria.logoRuta) {
      throw new ErrorConocimiento(
        404,
        "LOGO_NO_ENCONTRADO",
        "La preparatoria no tiene un logotipo configurado."
      );
    }

    const { rutaCompleta, nombreArchivo } = resolverRutaSeguraEnDirectorio(
      this.directorioLogos,
      preparatoria.logoRuta
    );

    let buffer;
    try {
      buffer = await readFile(rutaCompleta);
    } catch (error) {
      if (error?.code === "ENOENT") {
        throw new ErrorConocimiento(
          404,
          "LOGO_NO_ENCONTRADO",
          "El archivo del logotipo no se encuentra disponible."
        );
      }
      throw error;
    }

    const tipoMime =
      preparatoria.logoMime ||
      detectarTipoImagenPorMagicBytes(buffer) ||
      "application/octet-stream";

    return {
      buffer,
      tipoMime,
      nombreArchivo,
    };
  }

  /**
   * @param {string} preparatoriaId
   * @param {Object} [contexto]
   */
  async eliminarLogo(preparatoriaId, contexto = {}) {
    verificarAdministrador(contexto);

    const idLimpio = typeof preparatoriaId === "string" ? preparatoriaId.trim() : "";
    if (!idLimpio) {
      throw new ErrorConocimiento(
        400,
        "ID_INVALIDO",
        "El identificador de la preparatoria es obligatorio."
      );
    }

    const preparatoria = await this.repositorio.obtenerPreparatoriaPorId(idLimpio);
    if (!preparatoria) {
      throw new ErrorConocimiento(
        404,
        "PREPARATORIA_NO_ENCONTRADA",
        "No se encontró la preparatoria solicitada."
      );
    }

    const rutaAnterior = preparatoria.logoRuta;
    const actualizada = await this.repositorio.actualizarPreparatoria(preparatoria.id, {
      logoRuta: null,
      logoMime: null,
    });

    if (rutaAnterior) {
      try {
        const anterior = resolverRutaSeguraEnDirectorio(this.directorioLogos, rutaAnterior);
        await eliminarArchivoSilencioso(anterior.rutaCompleta);
      } catch {
        // Si la ruta anterior no era local, no bloquea el limpiado en repositorio.
      }
    }

    return {
      eliminado: Boolean(rutaAnterior),
      preparatoria: {
        id: actualizada.id,
        alias: actualizada.alias,
        logo: null,
      },
      mensaje: rutaAnterior
        ? "Logotipo eliminado correctamente."
        : "La preparatoria no tenía logotipo configurado.",
    };
  }
}
