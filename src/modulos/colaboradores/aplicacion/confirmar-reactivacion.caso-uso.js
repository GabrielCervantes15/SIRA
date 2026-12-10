/**
 * Caso de Uso: confirmar la reactivación de un colaborador inactivo (HU7).
 *
 *   1. Valida el ID institucional y, si se envían, las carreras opcionales de su campus.
 *   2. Verifica que exista como colaborador y que esté inactivo (404 / 409).
 *   3. Dentro de `repositorio.transaccion`: lo marca activo, limpia su periodo de baja y
 *      asigna las carreras elegibles solicitadas, sin revertir aspirantes ya transferidos.
 *   4. Ya confirmado, publica `colaboradores.reactivacion.confirmada` en el bus.
 */
import { ErrorColaboradores } from "../dominio/errores.js";
import { EVENTO_REACTIVACION_CONFIRMADA, crearEventoReactivacionConfirmada } from "../eventos.js";

export { EVENTO_REACTIVACION_CONFIRMADA };

const PATRON_ID = /^\d{5,20}$/;

function limpiarCarreras(carreras) {
  if (carreras === undefined || carreras === null) return [];
  if (!Array.isArray(carreras)) {
    throw new ErrorColaboradores(400, "CARRERAS_INVALIDAS", "Las carreras deben enviarse en una lista.");
  }
  const limpias = [];
  for (const carrera of carreras) {
    if (typeof carrera !== "string" || !carrera.trim()) {
      throw new ErrorColaboradores(400, "CARRERAS_INVALIDAS", "Cada carrera debe ser un nombre válido.");
    }
    const nombre = carrera.trim();
    if (!limpias.includes(nombre)) limpias.push(nombre);
  }
  return limpias;
}

export class ConfirmarReactivacionCasoUso {
  constructor({ repositorioColaboradores, proveedorAutenticacion, catalogo, bus, reloj, registrarError }) {
    this.repositorio = repositorioColaboradores;
    this.proveedor = proveedorAutenticacion;
    this.catalogo = catalogo;
    this.bus = bus;
    this.reloj = reloj ?? (() => new Date());
    this.registrarError = registrarError ?? ((e) => console.error("[colaboradores]", e));
  }

  async _perfil(id) {
    try {
      return (await this.proveedor?.obtenerPorIdInstitucional?.(id)) ?? null;
    } catch {
      return null;
    }
  }

  /**
   * @param {{ idInstitucional: string, carreras?: string[] }} solicitud
   * @param {{ administradorId?: string|null }} [contexto]
   */
  async ejecutar(solicitud = {}, { administradorId = null } = {}) {
    const id = String(solicitud.idInstitucional ?? "").trim();
    if (!PATRON_ID.test(id)) {
      throw new ErrorColaboradores(400, "ID_INVALIDO", "El ID institucional no es válido.");
    }

    const carreras = limpiarCarreras(solicitud.carreras);
    const colaborador = await this.repositorio.obtenerPorId(id);
    if (!colaborador || colaborador.rol !== "colaborador") {
      throw new ErrorColaboradores(404, "COLABORADOR_NO_ENCONTRADO", "Este colaborador no está registrado en SIRA.");
    }
    if (colaborador.estado !== "inactivo") {
      throw new ErrorColaboradores(409, "YA_ACTIVO", "Este colaborador ya se encuentra activo.");
    }

    if (carreras.length > 0 && this.catalogo?.listarCarreras) {
      const disponibles = new Set(this.catalogo.listarCarreras(colaborador.campus) ?? []);
      const invalida = carreras.find((c) => !disponibles.has(c));
      if (invalida) {
        throw new ErrorColaboradores(
          400,
          "CARRERAS_INVALIDAS",
          `La carrera «${invalida}» no pertenece al campus ${colaborador.campus}.`
        );
      }
    }

    const fechaConfirmacion = this.reloj().toISOString();
    const bajaAnterior = {
      indefinida: !colaborador.bajaHasta,
      desde: colaborador.bajaDesde ?? null,
      hasta: colaborador.bajaHasta ?? null,
    };

    await this.repositorio.transaccion(async (tx) => {
      const aplicada = await tx.aplicarReactivacion({ idInstitucional: id, carreras });
      if (!aplicada) {
        throw new ErrorColaboradores(409, "YA_ACTIVO", "Este colaborador ya se encuentra activo.");
      }
    });

    const [perfil, actualizado] = await Promise.all([
      this._perfil(id),
      this.repositorio.obtenerPorId(id),
    ]);
    const carrerasFinales = [...(actualizado?.carreras ?? carreras)];

    const evento = crearEventoReactivacionConfirmada({
      colaboradorId: id,
      nombreCompleto: perfil?.nombreCompleto ?? null,
      correoInstitucional: perfil?.correoInstitucional ?? null,
      campus: colaborador.campus,
      carrerasAsignadas: carrerasFinales,
      bajaAnterior,
      realizadoPor: administradorId,
      fechaConfirmacion,
    });

    try {
      await this.bus?.publicar?.(EVENTO_REACTIVACION_CONFIRMADA, evento);
    } catch (error) {
      this.registrarError(error);
    }

    return {
      confirmado: true,
      colaborador: {
        idInstitucional: id,
        nombreCompleto: evento.nombreCompleto,
        campus: colaborador.campus,
        activo: true,
        carreras: carrerasFinales,
        periodoBaja: null,
      },
      evento,
    };
  }
}
