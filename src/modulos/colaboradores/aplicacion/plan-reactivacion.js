/**
 * Plan de reasignación al reactivar un colaborador inactivo (HU7).
 *
 * - Si el administrador indica carreras específicas, calcula la transferencia de esas carreras.
 * - Si no indica carreras, selecciona automáticamente un subconjunto de carreras del campus
 *   que reduzca el desequilibrio de carga (varianza) entre los colaboradores activos del campus
 *   y el colaborador que se reactiva.
 */
import { ErrorColaboradores } from "../dominio/errores.js";

const PATRON_ID = /^\d{5,20}$/;

export function limpiarCarrerasOpcionales(carreras) {
  if (carreras === undefined || carreras === null) return null;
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

function varianzaCargas(cargas) {
  const valores = [...cargas.values()];
  if (valores.length === 0) return 0;
  const media = valores.reduce((t, v) => t + v, 0) / valores.length;
  return valores.reduce((t, v) => t + (v - media) ** 2, 0);
}

/**
 * Selecciona carreras del campus para equilibrar la carga al reactivar a `id`.
 */
function elegirCarrerasBalanceadas({ id, activosCampus, afectadosCampus, conteo, carrerasCatalogo }) {
  const porCarrera = new Map();
  for (const c of carrerasCatalogo) {
    porCarrera.set(c, { carrera: c, total: 0, sinResponsable: 0, porDonador: new Map() });
  }
  for (const a of afectadosCampus) {
    const grupo = porCarrera.get(a.carrera) ?? { carrera: a.carrera, total: 0, sinResponsable: 0, porDonador: new Map() };
    porCarrera.set(a.carrera, grupo);
    grupo.total += 1;
    if (!a.colaboradorActual) {
      grupo.sinResponsable += 1;
    } else if (a.colaboradorActual !== id) {
      grupo.porDonador.set(a.colaboradorActual, (grupo.porDonador.get(a.colaboradorActual) ?? 0) + 1);
    }
  }

  const cargas = new Map([[id, conteo[id] ?? 0]]);
  for (const c of activosCampus) cargas.set(c.idInstitucional, conteo[c.idInstitucional] ?? 0);

  const candidatas = [...porCarrera.values()]
    .filter((g) => g.total > 0)
    .sort((a, b) => b.total - a.total || a.carrera.localeCompare(b.carrera, "es"));

  const seleccionadas = [];
  for (const grupo of candidatas) {
    const antes = varianzaCargas(cargas);
    const simuladas = new Map(cargas);
    let transferidos = 0;
    for (const [donador, cantidad] of grupo.porDonador) {
      if (simuladas.has(donador)) {
        simuladas.set(donador, Math.max(0, simuladas.get(donador) - cantidad));
      }
      transferidos += cantidad;
    }
    transferidos += grupo.sinResponsable;
    simuladas.set(id, (simuladas.get(id) ?? 0) + transferidos);

    const despues = varianzaCargas(simuladas);
    if (despues < antes || (grupo.sinResponsable > 0 && transferidos === grupo.sinResponsable)) {
      seleccionadas.push(grupo.carrera);
      for (const [k, v] of simuladas) cargas.set(k, v);
    }
  }

  // Si todas las carreras del campus tienen 0 aspirantes pero hay catálogo, no asigna vacío forzado;
  // si había 1 sola carrera con aspirantes y 1 donador, evita dejarlo en 0 salvo que se seleccione manualmente.
  return seleccionadas;
}

export async function construirPlanReactivacion({
  repositorio,
  cartera,
  catalogo,
  idInstitucional,
  carreras,
}) {
  const id = String(idInstitucional ?? "").trim();
  if (!PATRON_ID.test(id)) {
    throw new ErrorColaboradores(400, "ID_INVALIDO", "El ID institucional no es válido.");
  }

  const carrerasSolicitadas = limpiarCarrerasOpcionales(carreras);
  const colaborador = await repositorio.obtenerPorId(id);
  if (!colaborador || colaborador.rol !== "colaborador") {
    throw new ErrorColaboradores(404, "COLABORADOR_NO_ENCONTRADO", "Este colaborador no está registrado en SIRA.");
  }
  if (colaborador.estado !== "inactivo") {
    throw new ErrorColaboradores(409, "YA_ACTIVO", "Este colaborador ya se encuentra activo.");
  }

  const campus = colaborador.campus;
  const carrerasCatalogo = catalogo?.listarCarreras?.(campus) ?? [];

  if (carrerasSolicitadas && carrerasSolicitadas.length > 0 && catalogo?.listarCarreras) {
    const disponibles = new Set(carrerasCatalogo);
    const invalida = carrerasSolicitadas.find((c) => !disponibles.has(c));
    if (invalida) {
      throw new ErrorColaboradores(
        400,
        "CARRERAS_INVALIDAS",
        `La carrera «${invalida}» no pertenece al campus ${campus}.`
      );
    }
  }

  const [activosCampus, conteo, afectadosCampus] = await Promise.all([
    repositorio.listar({ campus, incluirInactivos: false }),
    cartera.contarPorColaborador(),
    carrerasCatalogo.length
      ? cartera.previsualizarAsignacion({ campus, carreras: carrerasCatalogo })
      : Promise.resolve([]),
  ]);

  // Si el cliente pasó carreras explícitamente (incluso []), respetamos su selección;
  // si omitió `carreras` (null/undefined), calculamos la distribución balanceada automática.
  const carrerasPlan =
    carrerasSolicitadas !== null
      ? carrerasSolicitadas
      : elegirCarrerasBalanceadas({ id, activosCampus, afectadosCampus, conteo, carrerasCatalogo });

  const conjuntoPlan = new Set(carrerasPlan);
  const afectadosPlan = afectadosCampus.filter((a) => conjuntoPlan.has(a.carrera));

  const conteoPorCarrera = new Map(carrerasCatalogo.map((c) => [c, 0]));
  for (const a of afectadosCampus) {
    conteoPorCarrera.set(a.carrera, (conteoPorCarrera.get(a.carrera) ?? 0) + 1);
  }

  const salenPorColaborador = new Map();
  let nuevosParaReactivado = 0;
  for (const a of afectadosPlan) {
    if (a.colaboradorActual === id) continue;
    nuevosParaReactivado += 1;
    if (a.colaboradorActual) {
      salenPorColaborador.set(a.colaboradorActual, (salenPorColaborador.get(a.colaboradorActual) ?? 0) + 1);
    }
  }

  const cargaAntes = conteo[id] ?? 0;
  const cargas = [
    {
      colaboradorId: id,
      esReactivado: true,
      antes: cargaAntes,
      despues: cargaAntes + nuevosParaReactivado,
    },
    ...[...salenPorColaborador]
      .map(([colaboradorId, salen]) => ({
        colaboradorId,
        esReactivado: false,
        antes: conteo[colaboradorId] ?? salen,
        despues: Math.max(0, (conteo[colaboradorId] ?? salen) - salen),
      }))
      .sort((a, b) => b.antes - a.antes || a.colaboradorId.localeCompare(b.colaboradorId)),
  ];

  return {
    colaborador,
    campus,
    carreras: carrerasPlan,
    carrerasDisponibles: carrerasCatalogo.map((c) => ({
      carrera: c,
      aspirantes: conteoPorCarrera.get(c) ?? 0,
      seleccionada: conjuntoPlan.has(c),
    })),
    totalAspirantes: nuevosParaReactivado,
    cargas,
  };
}
