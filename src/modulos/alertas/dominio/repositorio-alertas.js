/**
 * HU5-3 (EQ-163) · Puerto del repositorio de alertas (esquema `alertas`, migración 12).
 *
 * Dos implementaciones con el mismo comportamiento: memoria (pruebas y demo) y PostgreSQL.
 * Las fechas entran y salen como texto ISO 8601 (UTC). No hay llaves foráneas a otros esquemas:
 * `aspiranteId`, `colaboradorId` y `conversacionId` son referencias por valor (EQ-77 §12).
 *
 * - registrar(alerta)                     → { alerta, creada, combinada }
 *     Idempotente por llaves: si alguna llave de la alerta ya existe, no crea otra; la combina con
 *     la existente (combinarAlerta) o la deja igual si ya no está pendiente.
 * - obtener(id)                           → alerta | null
 * - listarPendientes({ colaboradorId?, campus?, limite?, desde? }) → { alertas, total }
 *     Ordenadas por prioridad y antigüedad (compararAlertas). `colaboradorId: null` con `campus`
 *     lista la bandeja sin asignar de ese campus.
 * - contarPendientes({ colaboradorId?, campus? }) → número
 * - pendientesDeAspirante(aspiranteId)    → alertas pendientes del aspirante (cierre y transferencia)
 * - guardarTransicion(alerta)             → alerta guardada
 *     Guarda una transición hecha con las funciones del dominio. Solo se aplica si la alerta seguía
 *     PENDIENTE en el almacén; si no, lanza ErrorAlerta ALERTA_NO_PENDIENTE (409), para que dos
 *     acciones simultáneas no se pisen.
 * - historial(id)                         → bitácora de la alerta, de la más antigua a la más reciente
 * - buscarPorLlave(llave)                 → alerta | null
 */
export const METODOS_REPOSITORIO_ALERTAS = Object.freeze([
  "registrar", "obtener", "listarPendientes", "contarPendientes",
  "pendientesDeAspirante", "guardarTransicion", "historial", "buscarPorLlave",
]);

export const LIMITE_LISTADO_MAXIMO = 100;

export function normalizarPaginacion({ limite = 50, desde = 0 } = {}) {
  const l = Number.isInteger(limite) ? Math.min(Math.max(limite, 1), LIMITE_LISTADO_MAXIMO) : 50;
  const d = Number.isInteger(desde) && desde >= 0 ? desde : 0;
  return { limite: l, desde: d };
}
