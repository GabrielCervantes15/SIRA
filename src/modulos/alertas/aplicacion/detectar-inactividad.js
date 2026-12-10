/**
 * HU5-5 (EQ-165) · Detección de inactividad con tarea programada.
 *
 * Reglas de EQ-161 (§3.3, RN-HU5-07, §10):
 * - Inactivo = 168 h (7 días naturales) desde el ÚLTIMO MENSAJE ENTRANTE del aspirante. Los
 *   mensajes del bot, del colaborador o de HU 1 no cuentan; tampoco las 48 h de HU 1.
 * - Quien nunca ha escrito no tiene episodio: no hay alerta.
 * - Aspirantes ACEPTADOS o RECHAZADOS no generan alerta.
 * - Una alerta por episodio (llave = aspirante + último mensaje entrante). Si el aspirante vuelve a
 *   escribir y otra vez pasan 7 días, es otro episodio. Lo descartado no reaparece.
 * - De HU 9 se lee solo la zona horaria institucional (para el detalle de la alerta). El umbral es
 *   fijo en esta línea base; no se agrega un parámetro nuevo a HU 9.
 *
 * Escala: una consulta trae los candidatos (último entrante ≤ ahora − 168 h) y cada uno se registra
 * con la llave del episodio, que es idempotente. Dos ejecuciones nunca corren al mismo tiempo.
 */
import { randomUUID } from "node:crypto";
import { crearAlerta, ErrorAlerta, UMBRAL_INACTIVIDAD_MS } from "../dominio/alerta.js";
import { formatearEnZona, ZONA_HORARIA_INSTITUCIONAL } from "../../../compartido/tiempo/reloj.js";

export const TIPO_RELOJ_CAMBIADO = "sistema.reloj.cambiado";
export const INTERVALO_INACTIVIDAD_MS = 15 * 60 * 1000;
const ESTADOS_FINALES = new Set(["ACEPTADA", "RECHAZADA"]);

/**
 * @param {{
 *   repositorio: object,
 *   buscarUltimosEntrantes: (filtro: { hasta: Date }) => Promise<Array<{ aspiranteId: string, conversacionId: string, mensajeId: string, fechaEnvio: string }>>,
 *   resolverDestino: (aspiranteId: string, colaboradorId: null) => Promise<{ colaboradorId: string|null, campus: string|null, estadoSolicitud?: string|null } | null>,
 *   reloj?: () => Date,
 *   zonaHoraria?: () => string,
 *   generarId?: () => string,
 *   alCrearAlerta?: (alerta: object) => Promise<void> | void,
 *   registrarError?: (mensaje: string, detalle?: any) => void,
 * }} dependencias
 */
export function crearDeteccionInactividad({
  repositorio,
  buscarUltimosEntrantes,
  resolverDestino,
  reloj = () => new Date(),
  zonaHoraria = () => ZONA_HORARIA_INSTITUCIONAL,
  generarId = randomUUID,
  alCrearAlerta = async () => {},
  registrarError = () => {},
}) {
  if (!repositorio?.registrar) throw new Error("crearDeteccionInactividad requiere el repositorio de alertas.");
  if (typeof buscarUltimosEntrantes !== "function" || typeof resolverDestino !== "function") {
    throw new Error("crearDeteccionInactividad requiere buscarUltimosEntrantes y resolverDestino.");
  }
  let enCurso = null;
  let ultimaEjecucion = null;

  async function revisar() {
    const ahora = reloj();
    const zona = (() => { try { return zonaHoraria() || ZONA_HORARIA_INSTITUCIONAL; } catch { return ZONA_HORARIA_INSTITUCIONAL; } })();
    const candidatos = await buscarUltimosEntrantes({ hasta: new Date(ahora.getTime() - UMBRAL_INACTIVIDAD_MS) });
    const resumen = { ejecutadaEn: ahora.toISOString(), candidatos: candidatos.length, creadas: 0, existentes: 0, omitidos: 0, errores: 0 };
    for (const c of candidatos) {
      try {
        const destino = await resolverDestino(String(c.aspiranteId), null);
        if (!destino || (!destino.colaboradorId && !destino.campus) || ESTADOS_FINALES.has(destino.estadoSolicitud)) {
          resumen.omitidos += 1;
          continue;
        }
        const umbralEn = new Date(Date.parse(c.fechaEnvio) + UMBRAL_INACTIVIDAD_MS);
        const alerta = crearAlerta({
          id: generarId(), motivo: "INACTIVIDAD", aspiranteId: c.aspiranteId,
          colaboradorId: destino.colaboradorId, campus: destino.campus,
          conversacionId: c.conversacionId, ultimoMensajeEntranteId: c.mensajeId,
          ocurrioEn: umbralEn > ahora ? ahora : umbralEn, creadaEn: ahora,
          detalle: { ultimoMensajeEntranteEn: c.fechaEnvio, ultimoMensajeEntranteLocal: formatearEnZona(c.fechaEnvio, zona), zonaHoraria: zona },
        });
        const { alerta: guardada, creada } = await repositorio.registrar(alerta);
        if (creada) {
          resumen.creadas += 1;
          try { await alCrearAlerta(guardada); }
          catch (error) { registrarError(`[alertas] no se pudo notificar por correo la alerta ${guardada.id}`, error); }
        } else resumen.existentes += 1;
      } catch (error) {
        resumen.errores += 1;
        if (!(error instanceof ErrorAlerta)) registrarError(`[alertas] inactividad de ${c?.aspiranteId}: ${error.message}`, error);
      }
    }
    ultimaEjecucion = resumen;
    return resumen;
  }

  return {
    /** Revisa una vez. Si ya hay una revisión en curso, devuelve esa misma (no se encima). */
    ejecutar() {
      if (!enCurso) {
        enCurso = revisar()
          .catch((error) => {
            registrarError(`[alertas] la detección de inactividad falló: ${error.message}`, error);
            return { error: error.message };
          })
          .finally(() => { enCurso = null; });
      }
      return enCurso;
    },
    /** Resumen de la última revisión (para diagnóstico). */
    ultimaEjecucion: () => ultimaEjecucion,
  };
}

/**
 * Programa la detección: cada `intervaloMs` y en cuanto se mueve el reloj controlable (BASE-17),
 * para probar los 7 días sin esperar. El temporizador no mantiene vivo el proceso.
 * @returns {{ detener: () => void }}
 */
export function programarDeteccionInactividad(deteccion, { intervaloMs = INTERVALO_INACTIVIDAD_MS, primeraEjecucionMs = 5_000, bus } = {}) {
  const temporizadores = [
    setTimeout(() => deteccion.ejecutar(), primeraEjecucionMs),
    setInterval(() => deteccion.ejecutar(), intervaloMs),
  ];
  for (const t of temporizadores) t.unref?.();
  let activo = true;
  bus?.suscribir?.(TIPO_RELOJ_CAMBIADO, () => (activo ? deteccion.ejecutar() : undefined));
  return {
    detener() {
      activo = false;
      clearTimeout(temporizadores[0]);
      clearInterval(temporizadores[1]);
    },
  };
}
