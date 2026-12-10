/**
 * HU5-7 (EQ-167) · Endpoints de alertas del colaborador.
 *
 *   GET  /api/v1/alertas?limite=50&desde=0   pendientes de su cartera, por prioridad y antigüedad
 *   GET  /api/v1/alertas/contador            { pendientes }
 *   POST /api/v1/alertas/:id/descartar       { "confirmado": true }
 *
 * Reglas (EQ-161):
 * - Solo el colaborador dueño ve o descarta sus alertas. Una alerta de otra cartera responde 404,
 *   igual que una que no existe, para no revelar nada (RN-HU5-21).
 * - El administrador no tiene cartera: 403. La bandeja sin asignar por campus (EQ-127) queda para
 *   cuando se defina quién la atiende (EQ-161 §3.1).
 * - Descartar pide confirmación explícita y solo aplica a alertas PENDIENTES (409 si ya no lo está).
 *   Después se archiva en la línea de tiempo del expediente (EQ-168, `alDescartar`).
 * - `colaboradorId` de la alerta es el ID institucional del colaborador (el mismo de la sesión).
 */
import { descartarAlerta, ErrorAlerta } from "../dominio/alerta.js";
import { LIMITE_LISTADO_MAXIMO } from "../dominio/repositorio-alertas.js";
import { presentarAlerta } from "../aplicacion/presentar-alerta.js";

export const RUTA_ALERTAS = "/api/v1/alertas";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_CUERPO = 1_024;

function responder(res, status, cuerpo) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(JSON.stringify(cuerpo));
}

const error = (status, codigo, mensaje) => new ErrorAlerta(codigo, mensaje, status);

function leerJson(req) {
  return new Promise((resolve, reject) => {
    let cuerpo = "";
    let excedido = false;
    req.on("data", (trozo) => {
      if (excedido) return;
      cuerpo += trozo;
      if (Buffer.byteLength(cuerpo) > MAX_CUERPO) { excedido = true; reject(error(413, "CUERPO_DEMASIADO_GRANDE", "Solicitud demasiado grande.")); }
    });
    req.on("end", () => {
      if (excedido) return;
      try {
        const valor = cuerpo ? JSON.parse(cuerpo) : {};
        if (!valor || typeof valor !== "object" || Array.isArray(valor)) throw new Error();
        resolve(valor);
      } catch {
        reject(error(400, "JSON_INVALIDO", "El cuerpo debe ser un objeto JSON."));
      }
    });
    req.on("error", reject);
  });
}

function enteroDeConsulta(url, nombre, { minimo, maximo, porOmision }) {
  const texto = url.searchParams.get(nombre);
  if (texto === null || texto === "") return porOmision;
  if (!/^\d{1,6}$/.test(texto)) throw error(400, "PARAMETRO_INVALIDO", `${nombre} debe ser un número entero.`);
  const valor = Number(texto);
  if (valor < minimo || valor > maximo) throw error(400, "PARAMETRO_INVALIDO", `${nombre} debe estar entre ${minimo} y ${maximo}.`);
  return valor;
}

/**
 * @param {{ repositorio: object, obtenerSesion: (req:any)=>any, reloj: () => Date,
 *   obtenerAspirante?: (id: string) => Promise<{ id: string, nombreCompleto?: string } | null>,
 *   alDescartar?: (alerta: object) => Promise<{ archivado: boolean }>,
 *   antesDeConsultar?: (colaboradorId: string) => Promise<unknown> }} dependencias
 *   `antesDeConsultar` (EQ-171) mueve al responsable vigente las alertas del colaborador que ya no son suyas.
 * @returns {(req:any, res:any, url:URL) => Promise<boolean>} true si atendió la petición.
 */
export function crearEnrutadorAlertas({
  repositorio, obtenerSesion, reloj, obtenerAspirante = async () => null, alDescartar = async () => ({ archivado: false }),
  antesDeConsultar = async () => {},
}) {
  async function presentar(alertas, ahora) {
    const nombres = new Map();
    for (const id of new Set(alertas.map((a) => a.aspiranteId))) {
      nombres.set(id, await obtenerAspirante(id).catch(() => null));
    }
    return alertas.map((a) => presentarAlerta(a, { ahora, aspirante: nombres.get(a.aspiranteId) }));
  }

  async function listar(colaboradorId, url) {
    const limite = enteroDeConsulta(url, "limite", { minimo: 1, maximo: LIMITE_LISTADO_MAXIMO, porOmision: 50 });
    const desde = enteroDeConsulta(url, "desde", { minimo: 0, maximo: 999_999, porOmision: 0 });
    const { alertas, total } = await repositorio.listarPendientes({ colaboradorId, limite, desde });
    return { alertas: await presentar(alertas, reloj()), total, limite, desde };
  }

  async function descartar(colaboradorId, id, req) {
    const cuerpo = await leerJson(req);
    const alerta = UUID.test(id) ? await repositorio.obtener(id) : null;
    if (!alerta || alerta.colaboradorId !== colaboradorId) throw error(404, "ALERTA_NO_ENCONTRADA", "La alerta no existe.");
    if (cuerpo.confirmado !== true) {
      throw error(400, "CONFIRMACION_REQUERIDA", "Confirma que quieres descartar la alerta: no volverá a aparecer.");
    }
    const guardada = await repositorio.guardarTransicion(descartarAlerta(alerta, { por: colaboradorId, en: reloj() }));
    const { archivado } = await alDescartar(guardada).catch(() => ({ archivado: false }));
    const [presentada] = await presentar([guardada], reloj());
    return { alerta: presentada, archivadoEnHistorial: archivado, pendientes: await repositorio.contarPendientes({ colaboradorId }) };
  }

  return async function enrutar(req, res, url) {
    const ruta = url.pathname.replace(/\/+$/, "");
    if (ruta !== RUTA_ALERTAS && !ruta.startsWith(`${RUTA_ALERTAS}/`)) return false;

    const sesion = obtenerSesion(req);
    if (!sesion) {
      responder(res, 401, { codigo: "SESION_NO_VALIDA", mensaje: "Debes iniciar sesión para acceder a esta funcionalidad." });
      return true;
    }
    if (sesion.usuario?.rol !== "colaborador") {
      responder(res, 403, { codigo: "SIN_PERMISO", mensaje: "Las alertas son de la cartera de cada colaborador." });
      return true;
    }
    const colaboradorId = String(sesion.usuario.idInstitucional);
    const descarte = ruta.match(/^\/api\/v1\/alertas\/([^/]+)\/descartar$/);
    try {
      // EQ-171 (CA-HU5-19): si un aspirante ya no es de esta cartera, su alerta pasa al responsable vigente antes de responder.
      await antesDeConsultar(colaboradorId).catch(() => {});
      if (ruta === RUTA_ALERTAS && req.method === "GET") {
        responder(res, 200, await listar(colaboradorId, url));
      } else if (ruta === `${RUTA_ALERTAS}/contador` && req.method === "GET") {
        responder(res, 200, { pendientes: await repositorio.contarPendientes({ colaboradorId }) });
      } else if (descarte && req.method === "POST") {
        responder(res, 200, await descartar(colaboradorId, descarte[1], req));
      } else {
        responder(res, 404, { codigo: "NO_ENCONTRADO", mensaje: "Recurso no encontrado." });
      }
    } catch (e) {
      if (!(e instanceof ErrorAlerta)) throw e;
      responder(res, e.status, { codigo: e.codigo, mensaje: e.message });
    }
    return true;
  };
}
