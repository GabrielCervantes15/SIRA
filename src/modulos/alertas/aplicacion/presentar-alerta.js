/**
 * HU5-7 (EQ-167) · Cómo se muestra una alerta en la API.
 *
 * EQ-161 §5: la lista muestra el tiempo relativo desde `creadaEn` ("Hace 2 días") y el detalle,
 * las fechas exactas de creación y de origen en America/Hermosillo.
 */
import { formatearEnZona } from "../../../compartido/tiempo/reloj.js";
import { MOTIVOS } from "../dominio/alerta.js";

const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

/** Tiempo transcurrido en minutos y en texto: "Hace un momento", "Hace 5 minutos", "Hace 1 hora", "Hace 3 días". */
export function tiempoTranscurrido(desde, ahora) {
  const ms = Math.max(0, new Date(ahora).getTime() - new Date(desde).getTime());
  const minutos = Math.floor(ms / MINUTO);
  let texto;
  if (ms < MINUTO) texto = "Hace un momento";
  else if (ms < HORA) texto = `Hace ${plural(minutos, "minuto", "minutos")}`;
  else if (ms < DIA) texto = `Hace ${plural(Math.floor(ms / HORA), "hora", "horas")}`;
  else texto = `Hace ${plural(Math.floor(ms / DIA), "día", "días")}`;
  return { minutos, texto };
}

/**
 * @param {object} alerta  alerta del repositorio
 * @param {{ ahora: Date, aspirante?: { id: string, nombreCompleto?: string } | null }} contexto
 */
export function presentarAlerta(alerta, { ahora, aspirante = null }) {
  return {
    id: alerta.id,
    estado: alerta.estado,
    motivo: alerta.motivo,
    motivoTexto: MOTIVOS[alerta.motivo].texto,
    motivosComplementarios: alerta.motivosComplementarios.map((m) => ({ motivo: m, texto: MOTIVOS[m].texto })),
    prioridad: alerta.prioridad,
    aspirante: { id: alerta.aspiranteId, nombreCompleto: aspirante?.nombreCompleto ?? null },
    conversacionId: alerta.conversacionId,
    tiempoTranscurrido: tiempoTranscurrido(alerta.creadaEn, ahora),
    creadaEn: alerta.creadaEn,
    creadaEnLocal: formatearEnZona(alerta.creadaEn),
    ocurrioEn: alerta.ocurrioEn,
    ocurrioEnLocal: formatearEnZona(alerta.ocurrioEn),
    ...(alerta.estado === "DESCARTADA" ? { descartadaEn: alerta.descartadaEn, descartadaPor: alerta.descartadaPor } : {}),
  };
}
