/**
 * BASE-17 (EQ-126) · Reloj controlable y zona horaria única.
 *
 * Todo el servidor toma "ahora" de un solo reloj. En producción es el reloj del sistema;
 * en desarrollo y pruebas puede ser un reloj controlable para probar horario laboral,
 * siguiente apertura (HU 4), inactividad (HU 5) y tareas programadas sin esperar.
 *
 * Zona horaria única: America/Hermosillo (Sonora, UTC-7 todo el año, sin horario de verano).
 * Los instantes se guardan en UTC (ISO 8601 / TIMESTAMPTZ) y solo se convierten a esta zona
 * para decidir horarios o mostrarlos (EQ-121, EQ-127, EQ-161).
 */

export const ZONA_HORARIA_INSTITUCIONAL = "America/Hermosillo";

const DIAS_SEMANA = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const UNIDADES_MS = { dias: 86_400_000, horas: 3_600_000, minutos: 60_000, segundos: 1_000, ms: 1 };

export class ErrorReloj extends Error {
  constructor(codigo, mensaje) {
    super(mensaje);
    this.name = "ErrorReloj";
    this.codigo = codigo;
    this.status = 400;
  }
}

/** Convierte Date, número (ms) o texto ISO en Date; lanza ErrorReloj si no es válido. */
export function aInstante(valor) {
  const fecha = valor instanceof Date ? new Date(valor.getTime()) : new Date(valor);
  if (valor === null || valor === undefined || valor === "" || Number.isNaN(fecha.getTime())) {
    throw new ErrorReloj("INSTANTE_INVALIDO", "La fecha y hora no es válida. Usa ISO 8601, por ejemplo 2026-12-07T08:00:00-07:00.");
  }
  return fecha;
}

/** Suma de una duración `{ dias, horas, minutos, segundos, ms }` en milisegundos. */
export function duracionEnMs(duracion = {}) {
  if (!duracion || typeof duracion !== "object" || Array.isArray(duracion)) {
    throw new ErrorReloj("DURACION_INVALIDA", "Indica cuánto avanzar: dias, horas, minutos o segundos.");
  }
  const desconocidas = Object.keys(duracion).filter((clave) => !(clave in UNIDADES_MS));
  if (desconocidas.length) throw new ErrorReloj("DURACION_INVALIDA", `Unidad no válida: ${desconocidas.join(", ")}.`);
  let total = 0;
  for (const [unidad, factor] of Object.entries(UNIDADES_MS)) {
    if (duracion[unidad] === undefined) continue;
    const valor = duracion[unidad];
    if (typeof valor !== "number" || !Number.isFinite(valor)) throw new ErrorReloj("DURACION_INVALIDA", `${unidad} debe ser un número.`);
    total += valor * factor;
  }
  if (total === 0) throw new ErrorReloj("DURACION_INVALIDA", "Indica cuánto avanzar: dias, horas, minutos o segundos.");
  if (Math.abs(total) > 366 * UNIDADES_MS.dias) throw new ErrorReloj("DURACION_INVALIDA", "Solo se puede mover el reloj hasta un año por vez.");
  return total;
}

/**
 * Fecha y hora de un instante en la zona institucional.
 * @returns {{ anio:number, mes:number, dia:number, hora:number, minuto:number, segundo:number,
 *   diaSemana:number, nombreDia:string, fecha:string, horaTexto:string }}
 */
export function partesEnZona(instante, zonaHoraria = ZONA_HORARIA_INSTITUCIONAL) {
  const fecha = aInstante(instante);
  const partes = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: zonaHoraria, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", weekday: "short",
  }).formatToParts(fecha).map((p) => [p.type, p.value]));
  const diaSemana = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(partes.weekday);
  return {
    anio: Number(partes.year), mes: Number(partes.month), dia: Number(partes.day),
    hora: Number(partes.hour), minuto: Number(partes.minute), segundo: Number(partes.second),
    diaSemana, nombreDia: DIAS_SEMANA[diaSemana],
    fecha: `${partes.year}-${partes.month}-${partes.day}`,
    horaTexto: `${partes.hour}:${partes.minute}`,
  };
}

/** Texto para personas: "lunes 07/12/2026 08:00 (America/Hermosillo)". */
export function formatearEnZona(instante, zonaHoraria = ZONA_HORARIA_INSTITUCIONAL) {
  const p = partesEnZona(instante, zonaHoraria);
  const dosDigitos = (n) => String(n).padStart(2, "0");
  return `${p.nombreDia} ${dosDigitos(p.dia)}/${dosDigitos(p.mes)}/${p.anio} ${p.horaTexto} (${zonaHoraria})`;
}

/** Reloj del sistema: el que se usa en producción. */
export function crearRelojSistema({ zonaHoraria = ZONA_HORARIA_INSTITUCIONAL } = {}) {
  return {
    controlable: false,
    zonaHoraria,
    ahora: () => new Date(),
    alCambiar: () => () => {},
    estado() {
      const ahora = new Date();
      return { controlable: false, simulado: false, avanza: true, ahora: ahora.toISOString(), horaLocal: formatearEnZona(ahora, zonaHoraria), zonaHoraria, desfaseMs: 0 };
    },
  };
}

/**
 * Envuelve una función que devuelve la hora (Date o ms), como la que inyectan las pruebas
 * existentes en `crearServidor({ reloj })`. No se puede mover por la API.
 */
export function crearRelojDesdeFuncion(funcion, { zonaHoraria = ZONA_HORARIA_INSTITUCIONAL } = {}) {
  const ahora = () => aInstante(funcion());
  return {
    controlable: false,
    zonaHoraria,
    ahora,
    alCambiar: () => () => {},
    estado() {
      const actual = ahora();
      return { controlable: false, simulado: true, avanza: null, ahora: actual.toISOString(), horaLocal: formatearEnZona(actual, zonaHoraria), zonaHoraria, desfaseMs: actual.getTime() - Date.now() };
    },
  };
}

/**
 * Reloj controlable. Guarda un desfase respecto al reloj real, así que, mientras
 * `avanza` sea verdadero, el tiempo simulado sigue corriendo (las colas y esperas funcionan);
 * en pausa se queda fijo en un instante.
 *
 * @param {{ inicio?: Date|string|number, avanza?: boolean, base?: () => number, zonaHoraria?: string }} [opciones]
 *   `base` es el reloj real en ms (se inyecta en pruebas).
 */
export function crearRelojControlable({ inicio, avanza = true, base = Date.now, zonaHoraria = ZONA_HORARIA_INSTITUCIONAL } = {}) {
  let desfaseMs = 0;
  let enPausa = !avanza;
  let fijoMs = null;
  const oyentes = new Set();

  const ahoraMs = () => (enPausa ? fijoMs : base() + desfaseMs);

  function colocar(objetivoMs) {
    if (enPausa) fijoMs = objetivoMs;
    else desfaseMs = objetivoMs - base();
  }

  function avisar(motivo, anteriorMs) {
    const cambio = { motivo, anterior: new Date(anteriorMs).toISOString(), ahora: new Date(ahoraMs()).toISOString() };
    for (const oyente of [...oyentes]) {
      try { oyente(cambio); } catch { /* un oyente no detiene a los demás */ }
    }
    return cambio;
  }

  if (enPausa) fijoMs = base();
  if (inicio !== undefined && inicio !== null && inicio !== "") colocar(aInstante(inicio).getTime());

  const reloj = {
    controlable: true,
    zonaHoraria,
    /** Instante actual (Date nueva en cada llamada). */
    ahora: () => new Date(ahoraMs()),
    /** Lleva el reloj a un instante; con `avanza` decide si sigue corriendo desde ahí. */
    fijar(instante, { avanza: siguiente } = {}) {
      const anterior = ahoraMs();
      const objetivo = aInstante(instante).getTime();
      if (siguiente === false) { enPausa = true; fijoMs = objetivo; }
      else if (siguiente === true) { enPausa = false; desfaseMs = objetivo - base(); }
      else colocar(objetivo);
      return avisar("FIJAR", anterior);
    },
    /** Adelanta (o atrasa, con valores negativos) el reloj: `{ dias, horas, minutos, segundos, ms }`. */
    avanzar(duracion) {
      const anterior = ahoraMs();
      colocar(anterior + duracionEnMs(duracion));
      return avisar("AVANZAR", anterior);
    },
    pausar() {
      const anterior = ahoraMs();
      if (!enPausa) { fijoMs = anterior; enPausa = true; }
      return avisar("PAUSAR", anterior);
    },
    reanudar() {
      const anterior = ahoraMs();
      if (enPausa) { desfaseMs = fijoMs - base(); enPausa = false; fijoMs = null; }
      return avisar("REANUDAR", anterior);
    },
    /** Vuelve a la hora real y en marcha. */
    restablecer() {
      const anterior = ahoraMs();
      desfaseMs = 0; enPausa = false; fijoMs = null;
      return avisar("RESTABLECER", anterior);
    },
    /** Avisa de cada cambio manual (no del paso normal del tiempo). Devuelve la función para dejar de escuchar. */
    alCambiar(oyente) {
      oyentes.add(oyente);
      return () => oyentes.delete(oyente);
    },
    estado() {
      const actual = ahoraMs();
      const desfase = actual - base();
      return {
        controlable: true,
        simulado: enPausa || desfase !== 0,
        avanza: !enPausa,
        ahora: new Date(actual).toISOString(),
        horaLocal: formatearEnZona(actual, zonaHoraria),
        zonaHoraria,
        desfaseMs: desfase,
      };
    },
  };
  return reloj;
}

/**
 * Elige el reloj según el entorno:
 * - `SIRA_RELOJ_CONTROLABLE=true` (fuera de producción) → reloj controlable;
 *   `SIRA_RELOJ_INICIO` (ISO) fija el arranque y `SIRA_RELOJ_AVANZA=false` lo deja en pausa.
 * - En cualquier otro caso, o con `NODE_ENV=production`, el reloj del sistema.
 */
export function crearRelojDesdeEntorno(env = process.env, { base } = {}) {
  const pedido = String(env.SIRA_RELOJ_CONTROLABLE || "").toLowerCase() === "true";
  if (!pedido || env.NODE_ENV === "production") return crearRelojSistema();
  return crearRelojControlable({
    inicio: env.SIRA_RELOJ_INICIO || undefined,
    avanza: String(env.SIRA_RELOJ_AVANZA || "true").toLowerCase() !== "false",
    ...(base ? { base } : {}),
  });
}
