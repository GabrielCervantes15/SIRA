/**
 * Caso de Uso: Listar preparatorias con búsqueda, paginación y conteo real de aspirantes (EQ-149 / HU10-4).
 */
import { ErrorConocimiento } from "../dominio/errores.js";
import { normalizarTextoBusqueda } from "../dominio/validaciones-conocimiento.js";
import { verificarAdministrador } from "./autorizacion.js";
import {
  construirMapaConteosNormalizados,
  formatearResumenPreparatoria,
  obtenerNumeroAspirantes,
} from "./formatear-preparatoria.js";

const CAMPOS_ORDEN = Object.freeze({
  alias: "alias",
  nombrecompleto: "nombreCompleto",
  nombre_completo: "nombreCompleto",
  numeroaspirantes: "numeroAspirantes",
  numero_aspirantes: "numeroAspirantes",
});

function parsearBooleano(valor, defecto = false) {
  if (valor === undefined || valor === null || valor === "") return defecto;
  if (typeof valor === "boolean") return valor;
  const texto = String(valor).trim().toLowerCase();
  if (texto === "true" || texto === "1") return true;
  if (texto === "false" || texto === "0") return false;
  throw new ErrorConocimiento(
    400,
    "PARAMETRO_INVALIDO",
    "El parámetro incluirInactivas debe ser booleano (true o false)."
  );
}

function parsearEntero(valor, nombre, { defecto, min, max }) {
  if (valor === undefined || valor === null || valor === "") return defecto;
  const num = Number(valor);
  if (!Number.isInteger(num) || num < min || (max !== undefined && num > max)) {
    const rango = max !== undefined ? `entre ${min} y ${max}` : `mayor o igual a ${min}`;
    throw new ErrorConocimiento(
      400,
      "PARAMETRO_INVALIDO",
      `El parámetro ${nombre} debe ser un entero ${rango}.`
    );
  }
  return num;
}

export class ListarPreparatoriasCasoUso {
  /**
   * @param {Object} dependencias
   * @param {Object} dependencias.repositorio
   * @param {() => Promise<Record<string, number>>} dependencias.contarAspirantesPorPreparatoria
   */
  constructor({ repositorio, contarAspirantesPorPreparatoria }) {
    this.repositorio = repositorio;
    this.contarAspirantesPorPreparatoria = contarAspirantesPorPreparatoria;
  }

  /**
   * @param {Object} [parametros]
   * @param {Object} [contexto]
   */
  async ejecutar(parametros = {}, contexto = {}) {
    verificarAdministrador(contexto);

    const busqueda = typeof parametros.busqueda === "string" ? parametros.busqueda.trim() : "";
    const pagina = parsearEntero(parametros.pagina, "pagina", { defecto: 1, min: 1 });
    const tamanoCrudo = parametros.tamano !== undefined ? parametros.tamano : parametros.limit;
    const tamano = parsearEntero(tamanoCrudo, "tamano", { defecto: 10, min: 1, max: 100 });
    const incluirInactivas = parsearBooleano(parametros.incluirInactivas, false);

    const ordenarPorCrudo =
      parametros.ordenarPor === undefined || parametros.ordenarPor === null || parametros.ordenarPor === ""
        ? "alias"
        : String(parametros.ordenarPor).trim().toLowerCase();
    const campoOrden = CAMPOS_ORDEN[ordenarPorCrudo];
    if (!campoOrden) {
      throw new ErrorConocimiento(
        400,
        "PARAMETRO_INVALIDO",
        "ordenarPor solo admite: alias, nombreCompleto o numeroAspirantes."
      );
    }

    const direccionCruda =
      parametros.ordenDireccion === undefined ||
      parametros.ordenDireccion === null ||
      parametros.ordenDireccion === ""
        ? "ASC"
        : String(parametros.ordenDireccion).trim().toUpperCase();
    if (direccionCruda !== "ASC" && direccionCruda !== "DESC") {
      throw new ErrorConocimiento(
        400,
        "PARAMETRO_INVALIDO",
        "ordenDireccion solo admite ASC o DESC."
      );
    }

    const [todas, conteos, tiposDocumento] = await Promise.all([
      this.repositorio.listarPreparatorias({ soloActivas: !incluirInactivas }),
      this.contarAspirantesPorPreparatoria(),
      this.repositorio.listarTiposDocumento({ soloActivos: true }),
    ]);

    const termino = normalizarTextoBusqueda(busqueda);
    const filtradas = termino
      ? todas.filter(
        (prep) =>
          normalizarTextoBusqueda(prep.alias).includes(termino) ||
            normalizarTextoBusqueda(prep.nombreCompleto).includes(termino) ||
            normalizarTextoBusqueda(prep.cct).includes(termino) ||
            normalizarTextoBusqueda(prep.direccion).includes(termino)
      )
      : todas;

    const mapaConteos = construirMapaConteosNormalizados(conteos);

    const enriquecidas = await Promise.all(
      filtradas.map(async (prep) => {
        const [documentos, tramites] = await Promise.all([
          this.repositorio.listarDocumentosDePreparatoria(prep.id),
          this.repositorio.listarTramitesDePreparatoria(prep.id),
        ]);
        return formatearResumenPreparatoria(prep, {
          numeroAspirantes: obtenerNumeroAspirantes(prep, mapaConteos),
          totalDocumentos: documentos.length,
          totalTramites: tramites.length,
        });
      })
    );

    const factor = direccionCruda === "DESC" ? -1 : 1;
    enriquecidas.sort((a, b) => {
      if (campoOrden === "numeroAspirantes") {
        return (
          (a.numeroAspirantes - b.numeroAspirantes) * factor ||
          normalizarTextoBusqueda(a.alias).localeCompare(normalizarTextoBusqueda(b.alias), "es") ||
          a.id.localeCompare(b.id)
        );
      }
      const valA = normalizarTextoBusqueda(a[campoOrden]);
      const valB = normalizarTextoBusqueda(b[campoOrden]);
      return valA.localeCompare(valB, "es") * factor || a.id.localeCompare(b.id);
    });

    const total = enriquecidas.length;
    const totalPaginas = total === 0 ? 0 : Math.ceil(total / tamano);
    const inicio = (pagina - 1) * tamano;
    const preparatorias = enriquecidas.slice(inicio, inicio + tamano);

    return {
      preparatorias,
      total,
      pagina,
      tamano,
      totalPaginas,
      tiposDocumento,
    };
  }
}
