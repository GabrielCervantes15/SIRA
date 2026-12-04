/**
 * Caso de Uso: Consulta de categorías y preguntas frecuentes (EQ-152 / HU10-7).
 */
import { ErrorConocimiento } from "../dominio/errores.js";
import {
  ALCANCES_FAQ_PERMITIDOS,
  normalizarTextoBusqueda,
} from "../dominio/validaciones-conocimiento.js";
import { verificarAdministrador } from "./autorizacion.js";

function validarAlcanceFiltro(alcanceCrudo) {
  if (alcanceCrudo === undefined || alcanceCrudo === null || alcanceCrudo === "") {
    return null;
  }
  const normalizado = String(alcanceCrudo).trim().toUpperCase();
  if (!ALCANCES_FAQ_PERMITIDOS.includes(normalizado)) {
    throw new ErrorConocimiento(
      400,
      "PARAMETRO_INVALIDO",
      "El parámetro alcance debe ser GENERAL o ESPECIFICO."
    );
  }
  return normalizado;
}

export class ListarFaqCasoUso {
  /**
   * @param {Object} dependencias
   * @param {Object} dependencias.repositorio
   */
  constructor({ repositorio }) {
    this.repositorio = repositorio;
  }

  /**
   * Lista las categorías ordenadas con sus preguntas anidadas y `totalPreguntas`.
   * Soporta filtros opcionales `busqueda` y `alcance`.
   * @param {{ busqueda?: string, alcance?: string }} [parametros]
   * @param {Object} [contexto]
   */
  async listarCategorias(parametros = {}, contexto = {}) {
    verificarAdministrador(contexto);

    const alcance = validarAlcanceFiltro(parametros.alcance);
    const busqueda = typeof parametros.busqueda === "string" ? parametros.busqueda.trim() : "";
    const termino = normalizarTextoBusqueda(busqueda);

    const [categorias, todasPreguntas] = await Promise.all([
      this.repositorio.listarCategoriasFaq(),
      this.repositorio.listarPreguntasFaq({ alcance: alcance ?? undefined }),
    ]);

    const preguntasPorCategoria = new Map();
    for (const preg of todasPreguntas) {
      const lista = preguntasPorCategoria.get(preg.categoriaId) || [];
      lista.push(preg);
      preguntasPorCategoria.set(preg.categoriaId, lista);
    }

    const resultado = [];
    for (const cat of categorias) {
      const preguntasCat = preguntasPorCategoria.get(cat.id) || [];

      let preguntasFiltradas = preguntasCat;
      if (termino) {
        const coincideCategoria = normalizarTextoBusqueda(cat.nombre).includes(termino);
        if (!coincideCategoria) {
          preguntasFiltradas = preguntasCat.filter(
            (p) =>
              normalizarTextoBusqueda(p.pregunta).includes(termino) ||
              normalizarTextoBusqueda(p.respuesta).includes(termino) ||
              normalizarTextoBusqueda(p.programaOProceso).includes(termino)
          );
          if (preguntasFiltradas.length === 0) continue;
        }
      } else if (alcance && preguntasFiltradas.length === 0) {
        continue;
      }

      resultado.push({
        ...cat,
        totalPreguntas: preguntasFiltradas.length,
        preguntas: preguntasFiltradas,
      });
    }

    return { categorias: resultado };
  }

  /**
   * Lista plana de preguntas frecuentes filtrable por categoría, alcance, programa/proceso y búsqueda.
   * @param {{ categoriaId?: string, alcance?: string, programaOProceso?: string, busqueda?: string }} [parametros]
   * @param {Object} [contexto]
   */
  async listarPreguntas(parametros = {}, contexto = {}) {
    verificarAdministrador(contexto);

    const alcance = validarAlcanceFiltro(parametros.alcance);
    const categoriaId =
      typeof parametros.categoriaId === "string" && parametros.categoriaId.trim()
        ? parametros.categoriaId.trim()
        : undefined;
    const programaOProceso =
      typeof parametros.programaOProceso === "string" && parametros.programaOProceso.trim()
        ? parametros.programaOProceso.trim()
        : undefined;
    const busqueda =
      typeof parametros.busqueda === "string" && parametros.busqueda.trim()
        ? parametros.busqueda.trim()
        : undefined;

    const [categorias, preguntas] = await Promise.all([
      this.repositorio.listarCategoriasFaq(),
      this.repositorio.listarPreguntasFaq({
        categoriaId,
        alcance: alcance ?? undefined,
        programaOProceso,
        busqueda,
      }),
    ]);

    const nombreCategoria = new Map(categorias.map((c) => [c.id, c.nombre]));
    const enriquecidas = preguntas.map((p) => ({
      ...p,
      categoriaNombre: nombreCategoria.get(p.categoriaId) ?? null,
    }));

    return {
      preguntas: enriquecidas,
      total: enriquecidas.length,
    };
  }
}
