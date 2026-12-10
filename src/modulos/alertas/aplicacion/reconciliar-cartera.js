/**
 * HU5-11 (EQ-171) · Las alertas pendientes siguen al responsable vigente del aspirante.
 *
 * EQ-161 RN-HU5-18 / CA-HU5-18: cuando HU 6 reasigna un aspirante (baja del colaborador o
 * transferencia manual), sus alertas pendientes pasan al nuevo responsable como el MISMO registro,
 * con su historial (TRANSFERIDA) y sin duplicarse. RN-HU5-21 / CA-HU5-19: el colaborador anterior
 * deja de verlas.
 *
 * HU 6 no publica qué aspirantes cambiaron, así que Alertas compara cada alerta pendiente con el
 * responsable actual que da Monitoreo (`resolverDestino`) y transfiere las que no coinciden. Corre:
 * - antes de listar, contar o descartar las alertas de un colaborador (solo las suyas: aislamiento inmediato);
 * - al confirmarse una baja (`colaboradores.baja.confirmada`), sobre todas las pendientes;
 * - en cada ciclo de la tarea programada (cubre la transferencia manual, que no publica evento).
 */
import { ErrorAlerta, transferirAlerta } from "../dominio/alerta.js";
import { LIMITE_LISTADO_MAXIMO } from "../dominio/repositorio-alertas.js";

export const TIPO_BAJA_CONFIRMADA = "colaboradores.baja.confirmada";

/**
 * @param {{ repositorio: object,
 *   resolverDestino: (aspiranteId: string, colaboradorId: null) => Promise<{ colaboradorId: string|null } | null>,
 *   reloj?: () => Date, registrarError?: (mensaje: string, detalle?: any) => void }} dependencias
 */
export function crearReconciliacionCartera({ repositorio, resolverDestino, reloj = () => new Date(), registrarError = () => {} }) {
  if (!repositorio?.listarPendientes || typeof resolverDestino !== "function") {
    throw new Error("crearReconciliacionCartera requiere el repositorio de alertas y resolverDestino.");
  }

  async function pendientes(colaboradorId) {
    const todas = [];
    for (let desde = 0; ; desde += LIMITE_LISTADO_MAXIMO) {
      const { alertas, total } = await repositorio.listarPendientes({ colaboradorId, limite: LIMITE_LISTADO_MAXIMO, desde });
      todas.push(...alertas);
      if (desde + LIMITE_LISTADO_MAXIMO >= total || alertas.length === 0) return todas;
    }
  }

  /**
   * @param {{ colaboradorId?: string }} [filtro] sin colaborador revisa todas las pendientes.
   * @returns {Promise<{ revisadas: number, transferidas: Array<{ alertaId: string, de: string|null, a: string }> }>}
   */
  async function reconciliar({ colaboradorId, operacionId = null } = {}) {
    const alertas = await pendientes(colaboradorId);
    const destinos = new Map();
    const transferidas = [];
    for (const alerta of alertas) {
      if (!destinos.has(alerta.aspiranteId)) {
        destinos.set(alerta.aspiranteId, await resolverDestino(alerta.aspiranteId, null).catch(() => null));
      }
      const vigente = destinos.get(alerta.aspiranteId)?.colaboradorId;
      // Sin responsable vigente no hay a quién transferir: se queda como está.
      if (!vigente || vigente === alerta.colaboradorId) continue;
      try {
        await repositorio.guardarTransicion(transferirAlerta(alerta, { colaboradorNuevo: vigente, en: reloj(), operacionId }));
        transferidas.push({ alertaId: alerta.id, de: alerta.colaboradorId, a: vigente });
      } catch (error) {
        if (error instanceof ErrorAlerta && error.codigo === "ALERTA_NO_PENDIENTE") continue;
        registrarError(`[alertas] no se pudo transferir la alerta ${alerta.id}: ${error.message}`, error);
      }
    }
    return { revisadas: alertas.length, transferidas };
  }

  return {
    reconciliar,
    /** Para `bus.suscribir(TIPO_BAJA_CONFIRMADA, …)`: revisa todas las pendientes; nunca deja caer el bus. */
    async alConfirmarseBaja(evento) {
      try {
        return await reconciliar({ operacionId: evento?.eventId ?? null });
      } catch (error) {
        registrarError(`[alertas] la reconciliación tras la baja falló: ${error.message}`, error);
        return { revisadas: 0, transferidas: [], error: error.message };
      }
    },
  };
}
