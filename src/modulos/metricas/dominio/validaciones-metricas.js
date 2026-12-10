/**
 * Validaciones puras para filtros y ofertas de cupo de Métricas (HU 11 · EQ-186).
 */
import { ErrorMetricas } from "./errores.js";

export const VALOR_SIN_ASIGNAR = "sin-asignar";
export const FUENTES_CUPO_PERMITIDAS = Object.freeze(["INSTITUCIONAL", "DEMO"]);

function limpiarCadenaOpcional(valor) {
  if (valor === undefined || valor === null) return "";
  if (typeof valor !== "string") return null;
  return valor.trim();
}

/**
 * Valida y normaliza los cuatro filtros permitidos para métricas (EQ-184 §3).
 * @param {Record<string, unknown>} [entrada]
 * @param {{ requerirPeriodo?: boolean }} [opciones]
 */
export function validarFiltrosMetricas(
  entrada = {},
  { requerirPeriodo = false } = {}
) {
  if (!entrada || typeof entrada !== "object" || Array.isArray(entrada)) {
    throw new ErrorMetricas(
      400,
      "FILTROS_INVALIDOS",
      "Los filtros de métricas deben enviarse como un objeto."
    );
  }

  const errores = {};
  const periodo = limpiarCadenaOpcional(entrada.periodo);
  const campus = limpiarCadenaOpcional(entrada.campus);
  const carrera = limpiarCadenaOpcional(entrada.carrera);
  const colaboradorId = limpiarCadenaOpcional(entrada.colaboradorId);

  if (periodo === null) {
    errores.periodo = "El periodo debe ser una cadena de texto.";
  } else if (requerirPeriodo && !periodo) {
    errores.periodo = "El periodo es obligatorio para consultar métricas.";
  } else if (periodo.length > 20) {
    errores.periodo = "El periodo no puede exceder 20 caracteres.";
  }

  if (campus === null) {
    errores.campus = "El campus debe ser una cadena de texto.";
  } else if (campus.length > 50) {
    errores.campus = "El campus no puede exceder 50 caracteres.";
  }

  if (carrera === null) {
    errores.carrera = "La carrera debe ser una cadena de texto.";
  } else if (carrera.length > 120) {
    errores.carrera = "La carrera no puede exceder 120 caracteres.";
  }

  if (colaboradorId === null) {
    errores.colaboradorId = "El colaborador debe ser una cadena de texto.";
  } else if (colaboradorId.length > 50) {
    errores.colaboradorId = "El identificador de colaborador no puede exceder 50 caracteres.";
  }

  if (Object.keys(errores).length > 0) {
    throw new ErrorMetricas(
      400,
      "FILTROS_INVALIDOS",
      Object.values(errores)[0],
      errores
    );
  }

  return {
    periodo,
    campus,
    carrera,
    colaboradorId,
  };
}

/**
 * Valida una fila de `metricas.oferta_cupo`.
 * @param {Record<string, unknown>} [datos]
 */
export function validarOfertaCupo(datos = {}) {
  if (!datos || typeof datos !== "object" || Array.isArray(datos)) {
    throw new ErrorMetricas(
      400,
      "OFERTA_CUPO_INVALIDA",
      "Los datos de la oferta de cupo deben enviarse como un objeto."
    );
  }

  const errores = {};
  const periodo = typeof datos.periodo === "string" ? datos.periodo.trim() : "";
  const campus = typeof datos.campus === "string" ? datos.campus.trim() : "";
  const carrera = typeof datos.carrera === "string" ? datos.carrera.trim() : "";
  const fuente =
    datos.fuente === undefined || datos.fuente === null || datos.fuente === ""
      ? "DEMO"
      : String(datos.fuente).trim().toUpperCase();

  if (!periodo || periodo.length > 20) {
    errores.periodo = "El periodo es obligatorio (máx. 20 caracteres).";
  }
  if (!campus || campus.length > 50) {
    errores.campus = "El campus es obligatorio (máx. 50 caracteres).";
  }
  if (!carrera || carrera.length > 120) {
    errores.carrera = "La carrera es obligatoria (máx. 120 caracteres).";
  }
  if (!FUENTES_CUPO_PERMITIDAS.includes(fuente)) {
    errores.fuente = "La fuente del cupo debe ser INSTITUCIONAL o DEMO.";
  }

  let cupo = null;
  if (datos.cupo !== undefined && datos.cupo !== null && datos.cupo !== "") {
    const numero = Number(datos.cupo);
    if (!Number.isInteger(numero) || numero < 0) {
      errores.cupo = "El cupo debe ser un entero mayor o igual a cero, o null.";
    } else {
      cupo = numero;
    }
  }

  const actualizadoPor =
    typeof datos.actualizadoPor === "string" && datos.actualizadoPor.trim()
      ? datos.actualizadoPor.trim().slice(0, 50)
      : null;

  if (Object.keys(errores).length > 0) {
    throw new ErrorMetricas(
      400,
      "OFERTA_CUPO_INVALIDA",
      Object.values(errores)[0],
      errores
    );
  }

  return {
    periodo,
    campus,
    carrera,
    cupo,
    fuente,
    actualizadoPor,
  };
}
