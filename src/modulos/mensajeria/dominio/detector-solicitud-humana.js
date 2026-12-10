/**
 * HU4-10 / EQ-136 · Detección de «quiero hablar con una persona» (EQ-127 §4.8).
 *
 * Función pura sobre el texto del aspirante. Resultado:
 *   SOLICITUD  el mensaje contiene una de las nueve expresiones aprobadas, sin negación → se registra la solicitud.
 *   AMBIGUA    habla de una persona/asesor/colaborador con un verbo de contacto pero sin ser una expresión
 *              aprobada («¿El asesor está disponible?», «Mi hermano habló con un asesor») → SIRA debe pedir
 *              confirmación y NO cambia nada hasta que el aspirante confirme.
 *   NINGUNA    cualquier otro caso, incluida la negación («No necesito hablar con un asesor»).
 *
 * Reglas (EQ-127 §4.8):
 *   - Lista blanca de nueve expresiones COMPLETAS; los sinónimos nuevos no se agregan solos: se aprueban y se
 *     añaden a EXPRESIONES_APROBADAS. Una palabra aislada («persona», «asesor») nunca basta.
 *   - Se compara sin mayúsculas, sin acentos, sin signos de puntuación y con espacios colapsados.
 *   - La expresión puede ir dentro de un mensaje más largo («Hola, quiero hablar con una persona y además…»).
 *   - Negación: «no», «ya no», «nunca», «tampoco», «sin» justo antes de la expresión la anulan, salvo la
 *     expresión 7 que ya empieza con «no» y sí es una solicitud.
 *   - El mensaje original se conserva intacto en el historial; aquí solo se analiza una copia normalizada.
 */

export const RESULTADOS_DETECCION = Object.freeze({ SOLICITUD: "SOLICITUD", AMBIGUA: "AMBIGUA", NINGUNA: "NINGUNA" });

/** Las nueve expresiones aprobadas por Nomar (EQ-127 §4.8), en su forma original. */
export const EXPRESIONES_APROBADAS = Object.freeze([
  "Quiero hablar con una persona",
  "Quiero hablar con un asesor",
  "Necesito que me atienda alguien",
  "¿Me puede atender una persona?",
  "Quiero comunicarme con un colaborador",
  "Necesito atención humana",
  "No quiero hablar con el asistente automático",
  "Pásame con una persona",
  "¿Puedo hablar con una persona en lugar del asistente automático?",
]);

const MAXIMO_CARACTERES_ANALIZADOS = 2000;
const NEGADORES = new Set(["no", "nunca", "tampoco", "sin", "jamas"]);
const TERMINOS_HUMANOS = new Set(["persona", "personas", "asesor", "asesora", "asesores", "colaborador", "colaboradora", "colaboradores", "humano", "humana", "alguien"]);
const RAICES_CONTACTO = ["habl", "atend", "atiend", "comunic", "contact", "llam", "platic", "pas", "transfer", "canaliz", "disponib"];
const VENTANA_NEGACION = 2; // palabras antes de la expresión donde se busca una negación

/** Minúsculas, sin acentos, puntuación fuera y espacios colapsados. */
export function normalizarTexto(texto) {
  return String(texto ?? "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const FRASES = EXPRESIONES_APROBADAS.map((original) => ({ original, tokens: normalizarTexto(original).split(" ") }));

function coincideEn(palabras, desde, tokens) {
  return tokens.every((t, i) => palabras[desde + i] === t);
}

/**
 * @param {unknown} texto
 * @returns {{ resultado: "SOLICITUD"|"AMBIGUA"|"NINGUNA", expresion: string|null }}
 *   `expresion`: la expresión aprobada que coincidió (solo en SOLICITUD).
 */
export function detectarSolicitudHumana(texto) {
  if (typeof texto !== "string" || !texto.trim()) return { resultado: RESULTADOS_DETECCION.NINGUNA, expresion: null };
  // Cada oración se analiza por separado: una negación de una frase no contamina a la siguiente.
  const oraciones = texto.slice(0, MAXIMO_CARACTERES_ANALIZADOS).split(/[.,;:!?¡¿\n\r]+/).map(normalizarTexto).filter(Boolean);
  // Las expresiones 4 y 9 llevan signos de interrogación: también se prueba el texto completo normalizado.
  const unidades = [...oraciones, normalizarTexto(texto.slice(0, MAXIMO_CARACTERES_ANALIZADOS))];

  let ambigua = false;
  for (const unidad of unidades) {
    const palabras = unidad.split(" ");
    for (let i = 0; i < palabras.length; i += 1) {
      for (const frase of FRASES) {
        if (!coincideEn(palabras, i, frase.tokens)) continue;
        const empiezaConNo = frase.tokens[0] === "no"; // expresión 7: la negación forma parte de la frase aprobada
        const previas = palabras.slice(Math.max(0, i - VENTANA_NEGACION), i);
        if (!empiezaConNo && previas.some((p) => NEGADORES.has(p))) continue;
        return { resultado: RESULTADOS_DETECCION.SOLICITUD, expresion: frase.original };
      }
    }
    if (!ambigua) ambigua = esAmbigua(palabras);
  }
  return { resultado: ambigua ? RESULTADOS_DETECCION.AMBIGUA : RESULTADOS_DETECCION.NINGUNA, expresion: null };
}

/** Término humano + verbo de contacto en la misma oración, sin negación cercana al verbo. */
function esAmbigua(palabras) {
  if (!palabras.some((p) => TERMINOS_HUMANOS.has(p))) return false;
  const indiceContacto = palabras.findIndex((p) => RAICES_CONTACTO.some((raiz) => p.startsWith(raiz)));
  if (indiceContacto < 0) return false;
  const previas = palabras.slice(Math.max(0, indiceContacto - 3), indiceContacto);
  return !previas.some((p) => NEGADORES.has(p));
}

/**
 * EQ-137 · El mensaje sin las expresiones aprobadas de solicitud (normalizado). Sirve para separar la solicitud de una
 * pregunta frecuente que venga en el mismo mensaje: «quiero hablar con una persona dónde entrego mi certificado» →
 * «donde entrego mi certificado».
 */
export function quitarSolicitudHumana(texto) {
  const palabras = normalizarTexto(String(texto ?? "").slice(0, MAXIMO_CARACTERES_ANALIZADOS)).split(" ").filter(Boolean);
  const restantes = [];
  for (let i = 0; i < palabras.length;) {
    const frase = FRASES.find((f) => coincideEn(palabras, i, f.tokens));
    if (frase) i += frase.tokens.length;
    else restantes.push(palabras[i++]);
  }
  return restantes.join(" ");
}
