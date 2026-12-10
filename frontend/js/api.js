/**
 * Adaptador de la pantalla de Gabriel a la autenticación y API oficiales de SIRA.
 * EQ-30: mostrar_aceptados se envía siempre de manera explícita.
 */

async function pedir(ruta, parametros = {}, opciones = {}) {
  const url = new URL(ruta, window.location.origin);
  // PUT/POST con cuerpo: opciones.body ya es el objeto a enviar, no query params.
  const sinCuerpo = !opciones.body;
  if (sinCuerpo) {
    for (const [clave, valor] of Object.entries(parametros)) {
      if (valor !== undefined && valor !== null && valor !== "") url.searchParams.set(clave, String(valor));
    }
  }
  const respuesta = await fetch(url, {
    method: opciones.method || "GET",
    headers: {
      ...(sinCuerpo ? { Accept: "application/json" } : { Accept: "application/json", "Content-Type": "application/json" }),
      ...(opciones.headers || {}),
    },
    credentials: "same-origin",
    cache: "no-store",
    body: opciones.body ? JSON.stringify(opciones.body) : undefined,
  });
  const cuerpo = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) {
    const error = new Error(cuerpo.mensaje ?? cuerpo?.error?.mensaje ?? "No se pudo completar la operación.");
    error.estado = respuesta.status;
    error.codigo = cuerpo.codigo ?? cuerpo?.error?.codigo ?? "ERROR";
    error.errores = cuerpo.errores;
    if (respuesta.status === 401 && ruta !== "/api/v1/auth/session") {
      window.location.replace("/?expired=1");
    }
    throw error;
  }
  return cuerpo;
}

const orden = {
  semaforo: "semaforo",
  nombre: "nombreCompleto",
  carrera: "carreraSolicitada",
  preparatoria: "preparatoriaProcedencia",
  fechaSolicitud: "fechaSolicitud",
  ultimaActividad: "fechaUltimaActividad",
};

function semaforoNormalizado(valor) {
  const nivel = String(typeof valor === "object" && valor !== null
    ? (valor.nivel ?? valor.color ?? "")
    : (valor ?? "")).trim().toUpperCase();
  return {
    nivel: nivel || "SIN_DATO",
    texto: (typeof valor === "object" && valor !== null ? valor.texto : null) ?? nivel,
  };
}

function adaptarAspirante(a) {
  const estadoSolicitud = String(a.estadoSolicitud ?? a.estado_solicitud ?? "").trim().toUpperCase();
  const semaforo = ["ACEPTADA", "ACEPTADO"].includes(estadoSolicitud)
    ? { nivel: "VERDE", texto: "Solicitud aceptada" }
    : semaforoNormalizado(a.semaforo);
  return {
    ...a,
    id: a.id ?? a.aspiranteId ?? a.idAspirante ?? a.idInstitucional,
    nombre: a.nombre ?? a.nombreCompleto ?? "Sin nombre",
    carrera: a.carrera ?? a.carreraSolicitada ?? "Sin carrera",
    preparatoria: a.preparatoria ?? a.preparatoriaProcedencia ?? "Sin preparatoria",
    fechaSolicitud: a.fechaSolicitud ?? null,
    ultimaActividad: a.ultimaActividad ?? a.fechaUltimaActividad ?? null,
    semaforo,
  };
}

function adaptarDetalle(cuerpo) {
  const d = cuerpo.aspirante ?? cuerpo.datos ?? cuerpo;
  const a = adaptarAspirante(d);
  const estadoRaw = d.estadoSolicitud ?? d.estado ?? "Sin estado";
  return {
    ...a,
    estado: typeof estadoRaw === "object" && estadoRaw !== null
      ? estadoRaw
      : { texto: String(estadoRaw).replaceAll("_", " ") },
    telefono: d.telefono ?? d.contacto?.telefono ?? d.datosContacto?.telefono ?? "—",
    correo: d.correo ?? d.correoElectronico ?? d.contacto?.correo ?? d.datosContacto?.correo ?? "—",
  };
}

export const api = {
  async sesion() {
    const respuesta = await pedir("/api/v1/auth/session");
    return { nombre: respuesta.usuario?.nombreCompleto ?? "Usuario SIRA", usuario: respuesta.usuario };
  },
  cerrarSesion: () => pedir("/api/v1/auth/logout", {}, { method: "POST" }),
  // HU 5 (EQ-167/EQ-169): alertas de la cartera del colaborador.
  alertas: {
    listar: (params = {}) => pedir("/api/v1/alertas", params),
    contador: () => pedir("/api/v1/alertas/contador"),
    // EQ-170: descarte con confirmación explícita (EQ-167/EQ-168).
    descartar: (id) => pedir(`/api/v1/alertas/${encodeURIComponent(id)}/descartar`, {}, { method: "POST", body: { confirmado: true } }),
  },
  // HU4 (EQ-135): tomar la conversación desde la acción principal de una alerta humana.
  chat: {
    tomar: (conversacionId) => pedir(`/api/v1/chat/conversaciones/${encodeURIComponent(conversacionId)}/tomar`, {}, { method: "POST" }),
  },
  // HU 9 (EQ-109, EQ-110): configuración de envío, solo administrador.
  // HU 8 (EQ-98, EQ-99): catálogo de mensajes predefinidos de la IA.
  mensajesIA: {
    listar: (params) => pedir("/api/v1/mensajes-ia", params),
  },
  // HU 1 (EQ-86, EQ-88, EQ-89): disparo de mensajes automáticos.
  disparoMensajes: {
    vistaPrevia: (filtros) => pedir("/api/v1/disparo-mensajes/vista-previa", {
      semaforos: filtros.semaforos.join(","), carreras: filtros.carreras.join(","),
      inactividadValor: filtros.inactividadValor, inactividadUnidad: filtros.inactividadUnidad,
    }),
    // EQ-83: la misma clave en un reintento devuelve el mismo lote en vez de crear otro.
    enviar: (filtros, claveIdempotencia) => pedir("/api/v1/disparo-mensajes/enviar", {}, {
      method: "POST", body: filtros, headers: claveIdempotencia ? { "Idempotency-Key": claveIdempotencia } : {},
    }),
  },
  configuracionEnvio: {
    // HU9: el panel usa el módulo Mensajes y sus permisos administrativos.
    obtener: () => pedir("/api/v1/mensajes/configuracion"),
    guardar: (payload) => pedir("/api/v1/mensajes/configuracion", {}, { method: "PUT", body: payload }),
  },
  async listarAspirantes({ pagina = 1, tamano = 13, ordenarPor = "semaforo", direccion = "desc", incluirAceptados = false, busqueda = "" } = {}) {
    const limite = tamano;
    const offset = (pagina - 1) * limite;
    const cuerpo = await pedir("/api/monitoreo/aspirantes", {
      limit: limite,
      offset,
      ordenar_por: orden[ordenarPor] ?? "semaforo",
      orden_direccion: String(direccion).toUpperCase(),
      mostrar_aceptados: incluirAceptados,
      estado_solicitud: incluirAceptados ? "ACEPTADA" : undefined,
      nombre: busqueda.trim(),
    });
    const datos = (cuerpo.aspirantes ?? cuerpo.datos ?? []).map(adaptarAspirante);
    const totalResultados = Number(cuerpo.total ?? cuerpo.paginacion?.totalResultados ?? datos.length);
    return {
      datos,
      paginacion: {
        pagina,
        totalResultados,
        totalPaginas: Math.ceil(totalResultados / limite),
      },
    };
  },
  // Estas rutas son las candidatas en el módulo de monitoreo existente.
  // Su disponibilidad y sus respuestas deben verificarse en el proyecto completo.
  async detalle(id) {
    const cuerpo = await pedir(`/api/monitoreo/aspirantes/${encodeURIComponent(id)}`);
    return adaptarDetalle(cuerpo);
  },
  // EQ-46 · HU3-7: conversación de solo lectura.
  async conversacion(id) {
    const cuerpo = await pedir(`/api/monitoreo/aspirantes/${encodeURIComponent(id)}/conversacion`);
    const datos = cuerpo.mensajes ?? cuerpo.datos ?? [];
    return { datos: datos.map((m) => ({ ...m, fecha: m.fecha ?? m.fechaEnvio })) };
  },
  async actividades(id, rango = {}) {
    const cuerpo = await pedir(`/api/monitoreo/aspirantes/${encodeURIComponent(id)}/actividades`, rango);
    const datos = cuerpo.actividades ?? cuerpo.datos ?? [];
    return {
      datos: datos.map((a) => ({
        ...a,
        fecha: a.fecha ?? a.fechaActividad ?? a.fechaEvento,
        tipo: a.tipo ?? a.tipoActividad ?? "ACTIVIDAD",
        texto: a.texto ?? a.descripcion ?? "Actividad registrada",
      })),
    };
  },
};
