/**
 * Caso de Uso: confirmar la reactivación de un colaborador inactivo (HU7).
 *
 *   1. Calcula el plan de carreras/aspirantes (automático balanceado si no se envían carreras,
 *      o con las carreras elegidas por el administrador).
 *   2. Dentro de `repositorio.transaccion`: reasigna la cartera de esas carreras, marca al
 *      colaborador activo limpiando su periodo de baja, actualiza las carreras en el campus
 *      y registra la bitácora de transferencias. Si algo falla, compensa la cartera con `deshacer()`.
 *   3. Ya confirmado, publica `colaboradores.reactivacion.confirmada` en el bus.
 */
import { ErrorColaboradores } from "../dominio/errores.js";
import { EVENTO_REACTIVACION_CONFIRMADA, crearEventoReactivacionConfirmada } from "../eventos.js";
import { construirPlanReactivacion } from "./plan-reactivacion.js";

export { EVENTO_REACTIVACION_CONFIRMADA };

export class ConfirmarReactivacionCasoUso {
  constructor({ repositorioColaboradores, cartera, proveedorAutenticacion, catalogo, bus, reloj, registrarError }) {
    this.repositorio = repositorioColaboradores;
    this.cartera = cartera;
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
    const plan = await construirPlanReactivacion({
      repositorio: this.repositorio,
      cartera: this.cartera,
      catalogo: this.catalogo,
      idInstitucional: solicitud.idInstitucional,
      carreras: solicitud.carreras,
    });
    const { colaborador, campus, carreras } = plan;
    const id = colaborador.idInstitucional;

    const fechaConfirmacion = this.reloj().toISOString();
    const bajaAnterior = {
      indefinida: !colaborador.bajaHasta,
      desde: colaborador.bajaDesde ?? null,
      hasta: colaborador.bajaHasta ?? null,
    };

    let asignacion = null;
    try {
      await this.repositorio.transaccion(async (tx) => {
        const aplicada = await tx.aplicarReactivacion({ idInstitucional: id, carreras, campus });
        if (!aplicada) {
          throw new ErrorColaboradores(409, "YA_ACTIVO", "Este colaborador ya se encuentra activo.");
        }
        if (carreras.length > 0) {
          asignacion = await this.cartera.asignarCarreras({ colaboradorId: id, campus, carreras });
          await tx.registrarTransferencias(
            (asignacion.transferencias ?? []).map((t) => ({
              aspiranteId: t.aspiranteId,
              colaboradorOrigen: t.colaboradorAnterior ?? null,
              colaboradorDestino: id,
              motivo: "alta",
              realizadoPor: administradorId,
              realizadoEn: fechaConfirmacion,
            }))
          );
        }
      });
    } catch (error) {
      if (asignacion) {
        try {
          await asignacion.deshacer();
        } catch (errorCompensacion) {
          this.registrarError(errorCompensacion);
        }
      }
      throw error;
    }

    const [perfil, actualizado] = await Promise.all([
      this._perfil(id),
      this.repositorio.obtenerPorId(id),
    ]);
    const carrerasFinales = [...(actualizado?.carreras ?? carreras)];
    const aspirantesIds = [...(asignacion?.aspirantesIds ?? [])];

    const evento = crearEventoReactivacionConfirmada({
      colaboradorId: id,
      nombreCompleto: perfil?.nombreCompleto ?? null,
      correoInstitucional: perfil?.correoInstitucional ?? null,
      campus,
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
        campus,
        activo: true,
        carreras: carrerasFinales,
        periodoBaja: null,
      },
      asignacion: {
        campus,
        carreras: carrerasFinales,
        totalAspirantesAsignados: aspirantesIds.length,
        aspirantesIds,
      },
      evento,
    };
  }
}
