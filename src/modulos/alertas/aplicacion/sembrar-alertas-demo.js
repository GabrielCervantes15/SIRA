/**
 * HU5-9 (EQ-169) · Alertas de demostración para revisar el panel en localhost sin WhatsApp real.
 *
 * Solo se crean con SIRA_ALERTAS_DEMO=true y fuera de producción (igual que el reloj de BASE-17).
 * Por cada colaborador con aspirantes en trámite crea hasta 4 alertas: dos solicitudes humanas
 * (una combinada con contingencia), una contingencia y una inactividad, con distinta antigüedad.
 * Usan llaves `demo-*`, así que reiniciar el servidor no las duplica dentro de la misma memoria.
 */
import { crearAlerta } from "../dominio/alerta.js";

const HORA = 3_600_000;
const PLAN = [
  { motivo: "SOLICITUD_HUMANA", haceMs: 2 * HORA, conContingencia: false },
  { motivo: "SOLICITUD_HUMANA", haceMs: 1 * HORA, conContingencia: true },
  { motivo: "CONTINGENCIA_BOT", haceMs: 3 * HORA },
  { motivo: "INACTIVIDAD", haceMs: 2 * 24 * HORA },
];
const ESTADOS_FINALES = new Set(["ACEPTADA", "RECHAZADA"]);

export function demoAlertasActiva(env = process.env) {
  return String(env.SIRA_ALERTAS_DEMO || "").toLowerCase() === "true" && env.NODE_ENV !== "production";
}

/**
 * @param {{ repositorio: object, aspirantes: Array<object>, idInstitucionalDe: (alias: string) => string|null,
 *   reloj?: () => Date, generarId: () => string }} dependencias
 * @returns {Promise<number>} alertas creadas
 */
export async function sembrarAlertasDemo({ repositorio, aspirantes, idInstitucionalDe, reloj = () => new Date(), generarId }) {
  const ahora = reloj().getTime();
  const porColaborador = new Map();
  for (const a of aspirantes) {
    if (!a?.colaboradorId || ESTADOS_FINALES.has(a.estadoSolicitud)) continue;
    const lista = porColaborador.get(a.colaboradorId) ?? [];
    if (lista.length < PLAN.length) porColaborador.set(a.colaboradorId, [...lista, a]);
  }
  let creadas = 0;
  for (const [alias, lista] of porColaborador) {
    const colaboradorId = idInstitucionalDe(alias) ?? alias;
    for (const [i, aspirante] of lista.entries()) {
      const paso = PLAN[i];
      const momento = new Date(ahora - paso.haceMs).toISOString();
      const base = {
        aspiranteId: aspirante.id, colaboradorId, campus: aspirante.campus ?? null,
        conversacionId: `demo-conv-${aspirante.id}`, ocurrioEn: momento, creadaEn: momento, detalle: { demo: true },
      };
      const referencias = paso.motivo === "INACTIVIDAD"
        ? { ultimoMensajeEntranteId: `demo-msg-${aspirante.id}` }
        : { mensajeId: `demo-msg-${aspirante.id}`, ...(paso.motivo === "SOLICITUD_HUMANA" ? { cicloId: `demo-ciclo-${aspirante.id}` } : {}) };
      const { creada } = await repositorio.registrar(crearAlerta({ id: generarId(), motivo: paso.motivo, ...base, ...referencias }));
      if (creada) creadas += 1;
      if (paso.conContingencia) {
        await repositorio.registrar(crearAlerta({ id: generarId(), motivo: "CONTINGENCIA_BOT", ...base, mensajeId: `demo-msg-${aspirante.id}` }));
      }
    }
  }
  return creadas;
}
