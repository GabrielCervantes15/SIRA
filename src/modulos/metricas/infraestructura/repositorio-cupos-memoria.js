/**
 * Adaptador en memoria del catálogo de cupos de Métricas (`metricas.oferta_cupo`, EQ-186).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validarFiltrosMetricas, validarOfertaCupo } from "../dominio/validaciones-metricas.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../../../..");

function cargarSemillaCuposPorDefecto() {
  try {
    const ruta = path.join(ROOT, "datos-semilla/cupos-metricas.json");
    return JSON.parse(readFileSync(ruta, "utf8"));
  } catch {
    return { periodoVigente: null, ofertas: [] };
  }
}

function claveOferta(periodo, campus, carrera) {
  return `${periodo}\u0000${campus}\u0000${carrera}`;
}

export class RepositorioCuposMemoria {
  /**
   * @param {Object} [opciones]
   * @param {Object} [opciones.datosSemilla]
   * @param {Array<Object>} [opciones.ofertas]
   * @param {string|null} [opciones.periodoVigente]
   * @param {() => Date|number} [opciones.reloj]
   */
  constructor(opciones = {}) {
    const semilla = opciones.datosSemilla || cargarSemillaCuposPorDefecto();
    const ofertasIniciales = Array.isArray(opciones.ofertas)
      ? opciones.ofertas
      : Array.isArray(semilla.ofertas)
        ? semilla.ofertas
        : [];

    this.reloj = typeof opciones.reloj === "function" ? opciones.reloj : () => new Date();
    this.periodoVigente =
      opciones.periodoVigente !== undefined
        ? opciones.periodoVigente
        : semilla.periodoVigente ?? null;
    this.ofertas = new Map();

    for (const oferta of ofertasIniciales) {
      const validada = validarOfertaCupo(oferta);
      this.ofertas.set(claveOferta(validada.periodo, validada.campus, validada.carrera), {
        ...validada,
        actualizadoEn: oferta.actualizadoEn || new Date(this.reloj()).toISOString(),
      });
    }
  }

  async obtenerPeriodoVigente() {
    return this.periodoVigente;
  }

  async listarOfertas(filtros = {}) {
    const { periodo, campus, carrera } = validarFiltrosMetricas(filtros, {
      requerirPeriodo: false,
    });

    return [...this.ofertas.values()]
      .filter((o) => {
        if (periodo && o.periodo !== periodo) return false;
        if (campus && o.campus !== campus) return false;
        if (carrera && o.carrera !== carrera) return false;
        return true;
      })
      .sort(
        (a, b) =>
          a.periodo.localeCompare(b.periodo) ||
          a.campus.localeCompare(b.campus) ||
          a.carrera.localeCompare(b.carrera)
      )
      .map((o) => ({ ...o }));
  }

  async obtenerCupoAgregado(filtros = {}) {
    const { periodo, campus, carrera } = validarFiltrosMetricas(filtros, {
      requerirPeriodo: true,
    });

    const coincidentes = await this.listarOfertas({ periodo, campus, carrera });
    const ofertasConsideradas = coincidentes.length;
    let ofertasConCupo = 0;
    let ofertasSinCupo = 0;
    let suma = 0;
    const fuentes = new Set();

    for (const oferta of coincidentes) {
      if (oferta.fuente) fuentes.add(oferta.fuente);
      if (oferta.cupo === null || oferta.cupo === undefined) {
        ofertasSinCupo += 1;
      } else {
        ofertasConCupo += 1;
        suma += Number(oferta.cupo);
      }
    }

    const cupoTotal =
      ofertasConsideradas === 0 || ofertasSinCupo > 0 ? null : suma;

    return {
      cupoTotal,
      ofertasConsideradas,
      ofertasConCupo,
      ofertasSinCupo,
      fuentes: [...fuentes].sort(),
    };
  }

  async guardarOferta(datos) {
    const validada = validarOfertaCupo(datos);
    const registro = {
      ...validada,
      actualizadoEn: new Date(this.reloj()).toISOString(),
    };
    this.ofertas.set(claveOferta(validada.periodo, validada.campus, validada.carrera), registro);
    return { ...registro };
  }
}
