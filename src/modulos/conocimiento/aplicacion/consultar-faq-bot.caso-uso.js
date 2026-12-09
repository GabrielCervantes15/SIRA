/**
 * Caso de uso interno HU10-9 / EQ-154.
 * Busca una FAQ aplicable para el bot y devuelve una respuesta solo si alcanza
 * el umbral configurado. La contingencia y el escalamiento pertenecen a HU4.
 */
import { ErrorConocimiento } from "../dominio/errores.js";
import { normalizarTextoBusqueda } from "../dominio/validaciones-conocimiento.js";
import {
  ALGORITMO_PUNTUACION_FAQ,
  puntuarCoincidenciaFaq,
  tokenizarPreguntaFaq,
} from "../dominio/puntuacion-faq.js";

export const UMBRAL_COINCIDENCIA_FAQ_PREDETERMINADO = 0.70;
export const LONGITUD_MAXIMA_CONSULTA_FAQ = 500;
export const LONGITUD_MAXIMA_CONTEXTO_FAQ = 150;

/**
 * Valida el umbral sin aceptar valores fuera del intervalo [0, 1].
 * @param {unknown} valor
 */
export function validarUmbralCoincidenciaFaq(valor) {
  const umbral = Number(valor);
  if (!Number.isFinite(umbral) || umbral < 0 || umbral > 1) {
    throw new RangeError("El umbral de coincidencia FAQ debe ser un número entre 0 y 1.");
  }
  return umbral;
}

function validarEntrada(entrada) {
  if (!entrada || typeof entrada !== "object" || Array.isArray(entrada)) {
    throw new ErrorConocimiento(
      400,
      "CONSULTA_FAQ_INVALIDA",
      "La consulta FAQ debe enviarse como un objeto."
    );
  }

  const pregunta = typeof entrada.pregunta === "string" ? entrada.pregunta.trim() : "";
  if (!pregunta) {
    throw new ErrorConocimiento(
      400,
      "PREGUNTA_REQUERIDA",
      "Debes proporcionar la pregunta del aspirante."
    );
  }
  if (pregunta.length > LONGITUD_MAXIMA_CONSULTA_FAQ) {
    throw new ErrorConocimiento(
      400,
      "PREGUNTA_DEMASIADO_LARGA",
      `La pregunta no puede exceder ${LONGITUD_MAXIMA_CONSULTA_FAQ} caracteres.`
    );
  }

  let programaOProceso = null;
  if (entrada.programaOProceso !== undefined && entrada.programaOProceso !== null) {
    if (typeof entrada.programaOProceso !== "string") {
      throw new ErrorConocimiento(
        400,
        "CONTEXTO_FAQ_INVALIDO",
        "El programa o proceso debe ser texto."
      );
    }
    programaOProceso = entrada.programaOProceso.trim() || null;
    if (programaOProceso && programaOProceso.length > LONGITUD_MAXIMA_CONTEXTO_FAQ) {
      throw new ErrorConocimiento(
        400,
        "CONTEXTO_FAQ_INVALIDO",
        `El programa o proceso no puede exceder ${LONGITUD_MAXIMA_CONTEXTO_FAQ} caracteres.`
      );
    }
  }

  return { pregunta, programaOProceso };
}

function faqAplicable(faq, programaOProceso) {
  const alcance = String(faq.alcance ?? "GENERAL").trim().toUpperCase();
  if (alcance === "GENERAL") return true;
  if (alcance !== "ESPECIFICO" || !programaOProceso) return false;
  return (
    normalizarTextoBusqueda(faq.programaOProceso) ===
    normalizarTextoBusqueda(programaOProceso)
  );
}

function redondearPuntuacion(valor) {
  return Math.round(valor * 10_000) / 10_000;
}

function mapearCandidata(faq, puntuacion) {
  return {
    preguntaId: faq.id,
    categoriaId: faq.categoriaId,
    pregunta: faq.pregunta,
    alcance: faq.alcance ?? "GENERAL",
    programaOProceso: faq.programaOProceso ?? null,
    puntuacion: redondearPuntuacion(puntuacion),
  };
}

function mismaRespuesta(a, b) {
  return normalizarTextoBusqueda(a.respuesta) === normalizarTextoBusqueda(b.respuesta);
}

export class ConsultarFaqBotCasoUso {
  /**
   * @param {{ repositorio: any, umbral?: number }} dependencias
   */
  constructor({ repositorio, umbral = UMBRAL_COINCIDENCIA_FAQ_PREDETERMINADO }) {
    if (!repositorio || typeof repositorio.listarPreguntasFaq !== "function") {
      throw new TypeError("ConsultarFaqBotCasoUso requiere un repositorio con listarPreguntasFaq().");
    }
    this.repositorio = repositorio;
    this.umbral = validarUmbralCoincidenciaFaq(umbral);
  }

  /**
   * @param {{ pregunta: string, programaOProceso?: string|null }} entrada
   * @returns {Promise<object>}
   */
  async ejecutar(entrada) {
    const { pregunta, programaOProceso } = validarEntrada(entrada);
    const terminosConsulta = tokenizarPreguntaFaq(pregunta);

    if (terminosConsulta.length < 2) {
      return {
        respuestaUtilizable: false,
        coincidencia: null,
        mejorCandidata: null,
        puntuacion: 0,
        umbral: this.umbral,
        algoritmo: ALGORITMO_PUNTUACION_FAQ,
        motivo: "CONSULTA_INSUFICIENTE",
      };
    }

    const preguntas = await this.repositorio.listarPreguntasFaq();
    const candidatas = (preguntas ?? [])
      .filter((faq) => faqAplicable(faq, programaOProceso))
      .map((faq) => ({ faq, puntuacion: puntuarCoincidenciaFaq(pregunta, faq.pregunta) }))
      .filter((item) => item.puntuacion > 0)
      .sort((a, b) => {
        if (b.puntuacion !== a.puntuacion) return b.puntuacion - a.puntuacion;
        const aEspecifica = String(a.faq.alcance).toUpperCase() === "ESPECIFICO";
        const bEspecifica = String(b.faq.alcance).toUpperCase() === "ESPECIFICO";
        if (aEspecifica !== bEspecifica) return aEspecifica ? -1 : 1;
        return (
          Number(a.faq.orden ?? 1) - Number(b.faq.orden ?? 1) ||
          String(a.faq.id).localeCompare(String(b.faq.id))
        );
      });

    if (candidatas.length === 0) {
      return {
        respuestaUtilizable: false,
        coincidencia: null,
        mejorCandidata: null,
        puntuacion: 0,
        umbral: this.umbral,
        algoritmo: ALGORITMO_PUNTUACION_FAQ,
        motivo: "SIN_COINCIDENCIA_APLICABLE",
      };
    }

    const mejor = candidatas[0];
    const empate = candidatas.find((item, indice) => {
      if (indice === 0 || Math.abs(item.puntuacion - mejor.puntuacion) > 1e-9) return false;
      const mejorEspecifica = String(mejor.faq.alcance).toUpperCase() === "ESPECIFICO";
      const itemEspecifica = String(item.faq.alcance).toUpperCase() === "ESPECIFICO";
      if (mejorEspecifica !== itemEspecifica) return false;
      return !mismaRespuesta(mejor.faq, item.faq);
    });

    if (empate) {
      return {
        respuestaUtilizable: false,
        coincidencia: null,
        mejorCandidata: null,
        candidatasAmbiguas: [
          mapearCandidata(mejor.faq, mejor.puntuacion),
          mapearCandidata(empate.faq, empate.puntuacion),
        ],
        puntuacion: redondearPuntuacion(mejor.puntuacion),
        umbral: this.umbral,
        algoritmo: ALGORITMO_PUNTUACION_FAQ,
        motivo: "COINCIDENCIA_AMBIGUA",
      };
    }

    const mejorCandidata = mapearCandidata(mejor.faq, mejor.puntuacion);
    if (mejor.puntuacion < this.umbral) {
      return {
        respuestaUtilizable: false,
        coincidencia: null,
        mejorCandidata,
        puntuacion: mejorCandidata.puntuacion,
        umbral: this.umbral,
        algoritmo: ALGORITMO_PUNTUACION_FAQ,
        motivo: "UMBRAL_NO_ALCANZADO",
      };
    }

    return {
      respuestaUtilizable: true,
      coincidencia: {
        ...mejorCandidata,
        respuesta: mejor.faq.respuesta,
      },
      mejorCandidata,
      puntuacion: mejorCandidata.puntuacion,
      umbral: this.umbral,
      algoritmo: ALGORITMO_PUNTUACION_FAQ,
      motivo: null,
    };
  }
}
