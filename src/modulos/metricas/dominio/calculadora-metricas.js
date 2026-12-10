/**
 * Dominio puro: cálculo de las seis métricas de desempeño y admisión (EQ-188 / HU11-5).
 * Alineado a EQ-184 y prototipos/metricas/reglas.js.
 */

export const CATALOGO_METRICAS = Object.freeze([
  ["M01", "Alumnos aceptados"],
  ["M02", "Tasa de aceptación"],
  ["M03", "Tasa de rechazo definitivo"],
  ["M04", "Procesos concluidos"],
  ["M05", "Procesos pendientes"],
  ["M06", "Cobertura de notificación automática"],
]);

const NOMBRE_POR_ID = new Map(CATALOGO_METRICAS);

/**
 * Calcula porcentaje redondeado a dos decimales o `null` cuando el denominador es 0/nulo.
 * @param {number} numerador
 * @param {number|null|undefined} denominador
 * @returns {number|null}
 */
export function redondearPorcentaje(numerador, denominador) {
  if (denominador === null || denominador === undefined || denominador === 0) {
    return null;
  }
  const resultado = Math.round((10000 * Number(numerador)) / Number(denominador)) / 100;
  return Number.isFinite(resultado) ? resultado : null;
}

function construirIndicador(id, numerador, denominador, estadoForzado = null, motivoForzado = null) {
  const porcentaje = estadoForzado
    ? null
    : redondearPorcentaje(numerador, denominador);
  const estado = estadoForzado || (denominador === 0 ? "SIN_DATOS" : "DISPONIBLE");
  const motivo = motivoForzado || (denominador === 0 ? "Sin solicitudes para calcular la tasa." : null);

  return {
    id,
    nombre: NOMBRE_POR_ID.get(id) || id,
    numerador,
    denominador,
    porcentaje,
    estado,
    motivo,
  };
}

/**
 * Calcula exactamente las seis métricas M01–M06 sobre conteos agregados y cupo total.
 * @param {Object} entrada
 * @param {{ total?: number, aceptadas?: number, rechazadas?: number, pendientes?: number, concluidas?: number, notificados?: number, desconocidos?: number }} entrada.conteos
 * @param {number|null} [entrada.cupoTotal]
 * @param {boolean} [entrada.filtradoPorColaborador]
 */
export function calcularSeisMetricas({
  conteos = {},
  cupoTotal = null,
  filtradoPorColaborador = false,
} = {}) {
  const total = Number(conteos.total) || 0;
  const aceptadas = Number(conteos.aceptadas) || 0;
  const rechazadas = Number(conteos.rechazadas) || 0;
  const pendientes = Number(conteos.pendientes) || 0;
  const concluidas =
    conteos.concluidas !== undefined ? Number(conteos.concluidas) || 0 : aceptadas + rechazadas;
  const notificados = Number(conteos.notificados) || 0;
  const desconocidos = Number(conteos.desconocidos) || 0;

  let m1;
  if (filtradoPorColaborador) {
    m1 = construirIndicador(
      "M01",
      aceptadas,
      null,
      "NO_APLICA",
      "No hay cupos individuales por colaborador."
    );
  } else if (cupoTotal === null || cupoTotal === undefined) {
    m1 = construirIndicador(
      "M01",
      aceptadas,
      null,
      "CUPO_SIN_CONFIGURAR",
      "Cupo sin configurar."
    );
  } else if (Number(cupoTotal) === 0) {
    m1 = construirIndicador("M01", aceptadas, 0, "SIN_CUPO", "Cupo en cero.");
  } else {
    m1 = construirIndicador("M01", aceptadas, Number(cupoTotal));
    if (m1.porcentaje !== null && m1.porcentaje > 100) {
      m1.motivo = "Cupo superado.";
    }
  }

  const calcularTasa = (id, numerador) => {
    if (desconocidos > 0) {
      return construirIndicador(
        id,
        numerador,
        total,
        "DATOS_INCONSISTENTES",
        "Hay estados desconocidos; tasa no fiable."
      );
    }
    return construirIndicador(id, numerador, total);
  };

  return [
    m1,
    calcularTasa("M02", aceptadas),
    calcularTasa("M03", rechazadas),
    calcularTasa("M04", concluidas),
    calcularTasa("M05", pendientes),
    construirIndicador("M06", notificados, total),
  ];
}
