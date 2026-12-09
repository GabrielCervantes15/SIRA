/**
 * HU4-7 / EQ-133 · Lista de conversaciones de la cartera del colaborador, con filtros y paginación.
 *
 * Filtros (todos opcionales y combinables):
 *   estado         ACTIVA | PENDIENTE_ASESOR | EN_ATENCION_HUMANA | CERRADA, uno o varios separados por coma,
 *                  o TODAS. Por omisión: las abiertas (todas menos CERRADA).
 *   soloNoLeidos   true → solo conversaciones con mensajes sin leer.
 *   busqueda       parte del nombre del aspirante (sin distinguir mayúsculas ni acentos).
 *   carrera        carrera solicitada (igual, sin distinguir mayúsculas ni acentos).
 *   semaforo       VERDE | NARANJA | ROJO.
 * Paginación: limit (1–100, por omisión 20) y offset, como en HU2. Orden: actividad más reciente primero.
 *
 * `totalNoLeidos` cuenta los no leídos de TODA la cartera, sin importar filtros ni página: es el número
 * del ícono global del chat (HU4-14).
 */
import { ESTADOS_CONVERSACION, ESTADOS_ABIERTOS } from "../../mensajeria/dominio/repositorio-mensajeria.js";
import { calcularCaja } from "./caja.js";
import { ErrorChat, idsCartera, conversacionesDeCartera, sumarNoLeidos, nombreDe, carreraDe, normalizar } from "./cartera.js";

const SEMAFOROS = Object.freeze(["VERDE", "NARANJA", "ROJO"]);
const LONGITUD_VISTA_PREVIA = 140;

const cadena = (v) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const verdadero = (v) => v === true || ["true", "1", "si", "sí"].includes(String(v ?? "").trim().toLowerCase());

export function vistaPrevia(texto) {
  const limpio = String(texto ?? "").replace(/\s+/g, " ").trim();
  return limpio.length > LONGITUD_VISTA_PREVIA ? `${limpio.slice(0, LONGITUD_VISTA_PREVIA - 1)}…` : limpio;
}

export class ListarConversacionesCasoUso {
  constructor({ repositorioMensajeria, repositorioMonitoreo }) {
    if (!repositorioMensajeria) throw new Error("Se requiere repositorioMensajeria.");
    if (!repositorioMonitoreo) throw new Error("Se requiere repositorioMonitoreo.");
    this.mensajeria = repositorioMensajeria;
    this.monitoreo = repositorioMonitoreo;
  }

  _estados(valor) {
    const texto = cadena(valor);
    if (!texto) return ESTADOS_ABIERTOS;
    if (texto.toUpperCase() === "TODAS") return ESTADOS_CONVERSACION;
    const pedidos = texto.split(",").map((e) => e.trim().toUpperCase()).filter(Boolean);
    const invalido = pedidos.find((e) => !ESTADOS_CONVERSACION.includes(e));
    if (invalido) throw new ErrorChat(400, "PARAMETRO_INVALIDO", `estado inválido: ${invalido}. Usa ${ESTADOS_CONVERSACION.join(", ")} o TODAS.`);
    return pedidos;
  }

  /**
   * @param {{ colaboradorId: string, estado?: string, soloNoLeidos?: any, busqueda?: string, carrera?: string,
   *           semaforo?: string, limit?: any, offset?: any }} params
   */
  async ejecutar(params = {}) {
    idsCartera(this.monitoreo, params.colaboradorId); // valida que haya colaborador antes de validar filtros
    const estados = this._estados(params.estado);
    const semaforo = cadena(params.semaforo)?.toUpperCase();
    if (semaforo && !SEMAFOROS.includes(semaforo)) {
      throw new ErrorChat(400, "PARAMETRO_INVALIDO", `semaforo inválido: ${semaforo}. Usa ${SEMAFOROS.join(", ")}.`);
    }
    const soloNoLeidos = verdadero(params.soloNoLeidos);
    const busqueda = normalizar(cadena(params.busqueda));
    const carrera = normalizar(cadena(params.carrera));

    const limite = parseInt(params.limit, 10);
    const limit = Number.isFinite(limite) && limite > 0 ? Math.min(limite, 100) : 20;
    const desplazamiento = parseInt(params.offset, 10);
    const offset = Number.isFinite(desplazamiento) && desplazamiento >= 0 ? desplazamiento : 0;

    const propias = await conversacionesDeCartera({
      repositorioMensajeria: this.mensajeria, repositorioMonitoreo: this.monitoreo, idInstitucional: params.colaboradorId,
    });
    const totalNoLeidos = sumarNoLeidos(propias);

    const filtradas = propias
      .filter(({ conversacion }) => estados.includes(conversacion.estado))
      .filter(({ conversacion }) => !soloNoLeidos || conversacion.noLeidos > 0)
      .filter(({ aspirante }) => !busqueda || normalizar(nombreDe(aspirante)).includes(busqueda))
      .filter(({ aspirante }) => !carrera || normalizar(carreraDe(aspirante)) === carrera)
      .filter(({ aspirante }) => !semaforo || String(aspirante.semaforo ?? "").toUpperCase() === semaforo)
      .sort((a, b) => Date.parse(b.conversacion.fechaUltimaActividad) - Date.parse(a.conversacion.fechaUltimaActividad)
        || a.conversacion.id.localeCompare(b.conversacion.id));

    const pagina = filtradas.slice(offset, offset + limit);
    const conversaciones = [];
    for (const { conversacion, aspirante } of pagina) {
      const mensajes = await this.mensajeria.listarMensajes(conversacion.id);
      const ultimo = mensajes[mensajes.length - 1] ?? null;
      const caja = await calcularCaja({
        repositorioMensajeria: this.mensajeria, repositorioMonitoreo: this.monitoreo, conversacion, mensajes, idInstitucional: params.colaboradorId,
      });
      conversaciones.push({
        id: conversacion.id,
        estado: conversacion.estado,
        noLeidos: conversacion.noLeidos,
        caja: { habilitada: caja.habilitada, motivo: caja.motivo },
        fechaUltimaActividad: conversacion.fechaUltimaActividad,
        aspirante: {
          id: aspirante.id, nombre: nombreDe(aspirante), carrera: carreraDe(aspirante),
          semaforo: aspirante.semaforo ?? null, estadoSolicitud: aspirante.estadoSolicitud ?? null,
        },
        ultimoMensaje: ultimo && {
          id: ultimo.id, direccion: ultimo.direccion, remitenteTipo: ultimo.remitenteTipo,
          contenido: vistaPrevia(ultimo.contenido), estadoEntrega: ultimo.estadoEntrega, fecha: ultimo.fechaEnvio,
        },
      });
    }
    return { conversaciones, total: filtradas.length, limit, offset, totalNoLeidos };
  }
}
