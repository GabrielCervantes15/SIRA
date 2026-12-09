/**
 * Puntuación determinista de preguntas frecuentes por palabras clave.
 *
 * La versión inicial usa tokens normalizados y una cobertura ponderada:
 * 70 % de términos de la consulta cubiertos + 30 % de términos de la FAQ cubiertos.
 * No utiliza IA generativa ni búsqueda semántica.
 */
import { normalizarTextoBusqueda } from "./validaciones-conocimiento.js";

export const ALGORITMO_PUNTUACION_FAQ = "palabras-clave-cobertura-v1";

const PALABRAS_VACIAS = new Set([
  "a", "al", "algo", "algun", "alguna", "algunas", "alguno", "algunos",
  "ante", "antes", "asi", "aun", "aunque", "bajo", "cada", "casi",
  "con", "contra",
  "de", "del", "desde", "durante", "e", "el", "ella",
  "ellas", "ello", "ellos", "en", "entre", "era", "erais", "eran", "eras",
  "eres", "es", "esa", "esas", "ese", "eso", "esos", "esta", "estaba",
  "estaban", "estado", "estan", "estar", "estas", "este", "esto", "estos",
  "fue", "fueron", "ha", "hace", "hacen", "hacer", "hacia", "han", "hasta",
  "hay", "la", "las", "le", "les", "lo", "los", "mas", "me", "mi", "mis",
  "mientras", "muy", "nada", "ni", "nos", "nosotros", "o", "os", "otra",
  "otras", "otro", "otros", "para", "pero", "poco", "por", "porque",
  "se", "sea", "ser", "sin", "sobre", "son", "su",
  "sus", "tambien", "te", "tiene", "tienen", "todo", "todos", "tu", "tus",
  "un", "una", "uno", "unos", "unas", "y", "ya", "yo",
  "favor", "porfa", "porfavor", "gracias", "quiero", "quisiera", "necesito",
  "puedo", "puede", "puedes", "podria", "podrias", "saber", "informacion",
  "debo", "debes", "deben", "deberia", "deberias",
]);

const PALABRAS_CORTAS_RELEVANTES = new Set(["no", "si"]);

const SUFIJOS = [
  "amientos", "imientos", "aciones", "uciones", "adoras", "adores", "amiento",
  "imiento", "acion", "ucion", "mente", "ando", "iendo", "ados", "adas",
  "idos", "idas", "aron", "ieron", "arme", "arte", "erme", "erte", "irme",
  "irse", "arse", "ado", "ido", "ada", "ida", "es", "os", "as", "ar", "er",
  "ir", "o", "a",
].sort((a, b) => b.length - a.length);

function reducirToken(token) {
  if (token.length <= 4) return token;
  for (const sufijo of SUFIJOS) {
    if (token.endsWith(sufijo) && token.length - sufijo.length >= 3) {
      return token.slice(0, -sufijo.length);
    }
  }
  return token;
}

/**
 * Convierte una pregunta en un conjunto de palabras clave normalizadas.
 * @param {unknown} texto
 * @returns {string[]}
 */
export function tokenizarPreguntaFaq(texto) {
  const normalizado = normalizarTextoBusqueda(texto);
  const palabras = normalizado.match(/[\p{L}\p{N}]+/gu) ?? [];
  const tokens = palabras
    .filter((palabra) => !PALABRAS_VACIAS.has(palabra))
    .map(reducirToken)
    .filter(
      (palabra) =>
        (palabra.length >= 3 || PALABRAS_CORTAS_RELEVANTES.has(palabra)) &&
        !PALABRAS_VACIAS.has(palabra)
    );
  return [...new Set(tokens)];
}

/**
 * Calcula una cobertura ponderada entre la consulta y la pregunta almacenada.
 * Se prioriza que los términos útiles del aspirante estén cubiertos (70 %) y
 * se penaliza que la FAQ aporte demasiados términos no presentes en la consulta (30 %).
 * El resultado siempre se encuentra entre 0 y 1.
 * @param {string} consulta
 * @param {string} preguntaFaq
 * @returns {number}
 */
export function puntuarCoincidenciaFaq(consulta, preguntaFaq) {
  const consultaTokens = tokenizarPreguntaFaq(consulta);
  const faqTokens = tokenizarPreguntaFaq(preguntaFaq);
  if (consultaTokens.length === 0 || faqTokens.length === 0) return 0;

  const faqSet = new Set(faqTokens);
  const interseccion = consultaTokens.reduce(
    (total, token) => total + (faqSet.has(token) ? 1 : 0),
    0
  );
  const coberturaConsulta = interseccion / consultaTokens.length;
  const coberturaFaq = interseccion / faqTokens.length;
  return 0.7 * coberturaConsulta + 0.3 * coberturaFaq;
}
