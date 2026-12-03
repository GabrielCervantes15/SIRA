import {
  ESTADOS,
  cajaDesbloqueada,
  puedeTomarConversacion,
  puedeVerConversacion,
  etiquetaEstado,
} from "./reglas.js";

const $ = (id) => document.getElementById(id);

const aspirantes = [
  { id: "lf", nombre: "Leonardo Flores Leyva", iniciales: "LF", programa: "ISW - COBACH", preview: "¿Entonces no tengo que presentar un examen de admisión?", fecha: "14:02", noLeidos: false, sinAsignar: false },
  { id: "rt", nombre: "Rodrigo Tovar Vidal", iniciales: "RT", programa: "ISW - COBACH", preview: "Hola, sí, este, lo que pasa es que ya no pude ir a Reg...", fecha: "Ayer", noLeidos: true, sinAsignar: false },
  { id: "yg", nombre: "Yuri Germán García López", iniciales: "YG", programa: "ISC - COBACH", preview: "Ahhhh sí cierto jajaja", fecha: "Ayer", noLeidos: false, sinAsignar: true },
  { id: "sh", nombre: "Sebastián Huerta Bórquez", iniciales: "SH", programa: "ISW - COBACH", preview: "Ok, eso haré entonces", fecha: "Ayer", noLeidos: false, sinAsignar: false },
  { id: "je", nombre: "Jesús Ernesto López Ibarra", iniciales: "JE", programa: "ISW - COBACH", preview: "Ohhhh muchísimas gracias! ♥", fecha: "Miércoles", noLeidos: true, sinAsignar: false },
  { id: "ja", nombre: "Johan Leyva Aldama", iniciales: "JA", programa: "ISC - COBACH", preview: "Pero no estoy tan seguro de hacerlo así, porque me comen...", fecha: "Miércoles", noLeidos: false, sinAsignar: false },
  { id: "dm", nombre: "Daniel Miramontes", iniciales: "DM", programa: "ISW - COBACH", preview: "Cómo consigo la constancia si en mi prepa...", fecha: "Miércoles", noLeidos: false, sinAsignar: false },
  { id: "rv", nombre: "Ramón Valencia Hernández", iniciales: "RV", programa: "ISW - COBACH", preview: "Gracias", fecha: "Martes", noLeidos: false, sinAsignar: false },
  { id: "am", nombre: "Andrés Manuel López Obrador", iniciales: "AM", programa: "ISC - COBACH", preview: "¿Por qué me rechazaron la constancia? ¿Qué puedo hacer h...", fecha: "Lunes", noLeidos: false, sinAsignar: false },
  { id: "ab", nombre: "Ariel Borbón Izaguirre", iniciales: "AB", programa: "ISW - COBACH", preview: "Quisiera contactarme con una persona por favor", fecha: "Lunes", noLeidos: true, sinAsignar: false },
];

const presets = {
  "contacto-bloqueado-integrado": { contexto: "Contacto", estado: "bloqueado", vista: "integrada", actor: "asignado" },
  "contacto-bloqueado-completo": { contexto: "Contacto", estado: "bloqueado", vista: "completa", actor: "asignado" },
  "contacto-humano-integrado": { contexto: "Contacto", estado: "humano", vista: "integrada", actor: "asignado" },
  "contacto-automatico-integrado": { contexto: "Contacto", estado: "automatico", vista: "integrada", actor: "asignado" },
  "historial-bloqueado-completo": { contexto: "Historial", estado: "bloqueado", vista: "completa", actor: "asignado" },
  "historial-humano-integrado": { contexto: "Historial", estado: "humano", vista: "integrada", actor: "asignado" },
  "historial-humano-completo": { contexto: "Historial", estado: "humano", vista: "completa", actor: "asignado" },
  "historial-automatico-integrado": { contexto: "Historial", estado: "automatico", vista: "integrada", actor: "asignado" },
  "solicitud-pendiente": { contexto: "Contacto", estado: "pendiente", vista: "integrada", actor: "asignado" },
  "sin-asignar": { contexto: "Contacto", estado: "sinAsignar", vista: "integrada", actor: "admin-autorizado" },
  "cerrada": { contexto: "Historial", estado: "cerrada", vista: "integrada", actor: "asignado" },
};

const mensajesPorEstado = {
  bloqueado: [
    { tipo: "BOT_IA", texto: "¡Hola! 👋 Queremos avisarte que aún no has entregado tu certificado de preparatoria para concluir tu proceso de inscripción. Si tienes cualquier duda, házmelo saber.", hora: "08:32" },
  ],
  automatico: [
    { tipo: "ASPIRANTE", texto: "Hola, buenas noches. ¿Me podrían explicar cómo es el proceso de admisión?", hora: "22:14" },
    { tipo: "BOT_IA", texto: "¡Hola! 👋 Actualmente nuestros coordinadores se encuentran fuera de horario de atención, pero puedo brindarte información general sobre el proceso de admisión.", hora: "22:14" },
    { tipo: "ASPIRANTE", texto: "¿Qué documentos necesito y cómo sé si me aceptan?", hora: "22:15" },
    { tipo: "BOT_IA", texto: "Para el proceso necesitas tu constancia de calificaciones y tu certificado de preparatoria. La admisión se revisa con base en el promedio de preparatoria y en los requisitos de la carrera solicitada. Registro Escolar valida que el aspirante cumpla con el promedio requerido.", hora: "22:15" },
    { tipo: "ASPIRANTE", texto: "¿Entonces no tengo que presentar un examen de admisión?", hora: "22:16" },
    { tipo: "BOT_IA", texto: "No. Actualmente no se realiza examen de admisión. El proceso de ingreso se determina con base en el promedio de preparatoria. Si tienes más dudas, un coordinador podrá continuar la conversación durante nuestro horario de atención (lunes a viernes de 8:00 a.m. a 6:00 p.m.).", hora: "22:16" },
  ],
  humano: [
    { tipo: "ASPIRANTE", texto: "Hola, buenas noches. Quisiera contactarme con una persona, gracias.", hora: "13:14" },
    { tipo: "BOT_IA", texto: "¡Hola! 👋 En seguida te conecto con uno de nuestros colaboradores.", hora: "13:14" },
    { tipo: "COLABORADOR", texto: "Hola, mucho gusto. Soy el colaborador Edgar Ozuna y estoy a tus órdenes.", hora: "13:18" },
    { tipo: "ASPIRANTE", texto: "Hola. Mire, lo que pasa es que en este momento mi preparatoria está de vacaciones y no puedo sacar mi constancia. ¿Cómo le podría hacer en este caso?", hora: "13:27" },
    { tipo: "COLABORADOR", texto: "Ahh no pasa nada. El periodo de inscripciones termina después de que tu preparatoria regrese a operaciones. Sin embargo, no olvides solicitar tu constancia al poco tiempo, aunque aquí estaremos para recordarte.", hora: "13:32" },
    { tipo: "ASPIRANTE", texto: "Ahhh que bueno muchas gracias", hora: "14:02" },
  ],
  pendiente: [
    { tipo: "ASPIRANTE", texto: "Quiero hablar con una persona, por favor.", hora: "14:02" },
    { tipo: "BOT_IA", texto: "Claro, ya registré tu solicitud para que un colaborador continúe la conversación contigo. Mientras tanto, también puedo ayudarte con preguntas frecuentes.", hora: "14:02" },
    { tipo: "ASPIRANTE", texto: "¿También me pueden decir qué documentos necesito?", hora: "14:03" },
    { tipo: "BOT_IA", texto: "Sí. Para el proceso necesitas tu constancia de calificaciones y tu certificado de preparatoria.", hora: "14:03" },
  ],
  sinAsignar: [
    { tipo: "ASPIRANTE", texto: "Quisiera hablar con un colaborador, por favor.", hora: "10:12" },
    { tipo: "BOT_IA", texto: "Claro, ya registré tu solicitud. Mientras esperas, puedo ayudarte con preguntas frecuentes.", hora: "10:12" },
  ],
  cerrada: [
    { tipo: "ASPIRANTE", texto: "Muchas gracias por la información. Ya pude completar mi registro.", hora: "09:41" },
    { tipo: "COLABORADOR", texto: "¡Excelente! Te deseamos mucho éxito en tu proceso de admisión.", hora: "09:45" },
    { tipo: "SISTEMA", texto: "La conversación se encuentra cerrada. El historial se conserva para consulta.", hora: "09:46" },
  ],
};

const estado = {
  preset: "contacto-bloqueado-integrado",
  contexto: "Contacto",
  escenario: "bloqueado",
  vista: "integrada",
  actor: "asignado",
  chatAbierto: false,
  seleccionado: "lf",
  textoTemporal: "",
  intervencionAdmin: false,
  estadoPrevioAdmin: ESTADOS.PENDIENTE_ASESOR,
  escenarioPrevioAdmin: "pendiente",
  mensajesExtra: [],
};

let temporizadorToast;

function actorActual() {
  if (estado.actor === "admin-autorizado") {
    return { id: "admin-01", rol: "ADMIN", mismoCampus: true, permisoIntervencion: true, autorizado: true };
  }
  if (estado.actor === "admin-no-autorizado") {
    return { id: "admin-02", rol: "ADMIN", mismoCampus: false, permisoIntervencion: false, autorizado: false };
  }
  return { id: "colaborador-01", rol: "COLABORADOR", mismoCampus: true, permisoIntervencion: false, autorizado: true };
}

function conversacionActual() {
  const map = {
    bloqueado: { estado: ESTADOS.ACTIVA, primeraRespuestaBotTipo: "BOT_IA", primeraRespuestaBotEstado: "PENDIENTE", asignado: true, controlHumanoId: null },
    automatico: { estado: ESTADOS.ACTIVA, primeraRespuestaBotTipo: "BOT_IA", primeraRespuestaBotEstado: "ENVIADO", asignado: true, controlHumanoId: null },
    pendiente: { estado: ESTADOS.PENDIENTE_ASESOR, primeraRespuestaBotTipo: "BOT_IA", primeraRespuestaBotEstado: "ENVIADO", asignado: true, controlHumanoId: null },
    humano: { estado: ESTADOS.EN_ATENCION_HUMANA, primeraRespuestaBotTipo: "BOT_IA", primeraRespuestaBotEstado: "ENVIADO", asignado: true, controlHumanoId: estado.intervencionAdmin ? actorActual().id : "colaborador-01" },
    sinAsignar: { estado: estado.intervencionAdmin ? ESTADOS.EN_ATENCION_HUMANA : ESTADOS.PENDIENTE_ASESOR, primeraRespuestaBotTipo: "BOT_IA", primeraRespuestaBotEstado: "ENVIADO", asignado: false, controlHumanoId: estado.intervencionAdmin ? "admin-01" : null },
    cerrada: { estado: ESTADOS.CERRADA, primeraRespuestaBotTipo: "BOT_IA", primeraRespuestaBotEstado: "ENVIADO", asignado: true, controlHumanoId: null },
  };
  return map[estado.escenario];
}

function puedeVerActual() {
  const actor = actorActual();
  const conv = conversacionActual();
  const propietario = actor.rol === "COLABORADOR" && conv.asignado;
  return puedeVerConversacion({
    actorRol: actor.rol,
    esPropietario: propietario,
    mismoCampus: actor.mismoCampus,
    permisoIntervencion: actor.permisoIntervencion,
    sinAsignar: !conv.asignado,
  });
}

function obtenerAspirante() {
  return aspirantes.find((a) => a.id === estado.seleccionado) ?? aspirantes[0];
}

function mostrarToast(texto) {
  const toast = $("aviso-toast");
  toast.textContent = texto;
  toast.hidden = false;
  clearTimeout(temporizadorToast);
  temporizadorToast = setTimeout(() => { toast.hidden = true; }, 3200);
}

function configurarPreset(id) {
  const preset = presets[id] ?? presets["contacto-bloqueado-integrado"];
  estado.preset = id;
  estado.contexto = preset.contexto;
  estado.escenario = preset.estado;
  estado.vista = preset.vista;
  estado.actor = preset.actor;
  estado.intervencionAdmin = false;
  estado.mensajesExtra = [];
  estado.seleccionado = estado.escenario === "sinAsignar" ? "yg" : "lf";
  $("actor-prueba").value = estado.actor;
  actualizarContexto();
  renderizarTodo();
}

function actualizarContexto() {
  const textos = {
    Contacto: "Vista de referencia: Contacto. El centro se abre desde el icono global de Mensajes.",
    Historial: "Vista de referencia: Historial. El chat conserva el mismo diseño y muestra la conversación histórica.",
  };
  $("contexto-descripcion").textContent = textos[estado.contexto];
}

function renderizarLista() {
  const contenedor = $("lista-conversaciones");
  const filtro = $("buscar-aspirante").value.trim().toLocaleLowerCase("es");
  const lista = aspirantes.filter((a) => `${a.nombre} ${a.preview}`.toLocaleLowerCase("es").includes(filtro));
  contenedor.replaceChildren();
  if (!lista.length) {
    const vacio = document.createElement("p");
    vacio.className = "sin-resultados";
    vacio.textContent = "No se encontraron conversaciones.";
    contenedor.append(vacio);
    return;
  }
  for (const aspirante of lista) {
    const boton = document.createElement("button");
    boton.type = "button";
    boton.className = "item-conversacion";
    boton.setAttribute("aria-selected", String(aspirante.id === estado.seleccionado));
    boton.addEventListener("click", () => {
      estado.seleccionado = aspirante.id;
      renderizarTodo();
    });
    const avatar = document.createElement("span");
    avatar.className = "avatar-lista";
    avatar.textContent = aspirante.iniciales;
    const detalle = document.createElement("span");
    detalle.className = "detalle-item";
    const nombre = document.createElement("strong");
    nombre.textContent = aspirante.nombre;
    const preview = document.createElement("small");
    preview.textContent = aspirante.preview;
    detalle.append(nombre, preview);
    if (estado.escenario === "sinAsignar" && aspirante.id === "yg") {
      const sinAsignar = document.createElement("span");
      sinAsignar.className = "etiqueta-sin-asignar";
      sinAsignar.textContent = "SIN ASIGNAR";
      detalle.append(sinAsignar);
    }
    const meta = document.createElement("span");
    meta.className = "meta-item";
    const fecha = document.createElement("span");
    fecha.textContent = aspirante.fecha;
    meta.append(fecha);
    if (aspirante.noLeidos) {
      const punto = document.createElement("span");
      punto.className = "no-leidos";
      punto.setAttribute("aria-label", "Mensaje sin leer");
      meta.append(punto);
    }
    boton.append(avatar, detalle, meta);
    contenedor.append(boton);
  }
}

function renderizarEncabezado() {
  const aspirante = obtenerAspirante();
  $("avatar-seleccionado").textContent = aspirante.iniciales;
  $("nombre-seleccionado").textContent = aspirante.nombre;
  $("programa-seleccionado").textContent = aspirante.programa;
}

function crearMensaje(mensaje) {
  const esSaliente = mensaje.tipo === "BOT_IA" || mensaje.tipo === "COLABORADOR";
  const fila = document.createElement("div");
  fila.className = `fila-mensaje ${esSaliente ? "saliente" : "entrante"}`;
  const avatar = document.createElement("span");
  avatar.className = `avatar-remitente ${mensaje.tipo === "BOT_IA" ? "bot" : mensaje.tipo === "COLABORADOR" ? "colaborador" : ""}`;
  avatar.setAttribute("aria-hidden", "true");
  if (mensaje.tipo === "BOT_IA") {
    const iconoBot = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    iconoBot.setAttribute("viewBox", "0 0 24 24");
    const trazoBot = document.createElementNS("http://www.w3.org/2000/svg", "path");
    trazoBot.setAttribute("d", "M12 2.5v2.2M8 4.7h8a4 4 0 0 1 4 4v7.1a2.7 2.7 0 0 1-2.7 2.7H6.7A2.7 2.7 0 0 1 4 15.8V8.7a4 4 0 0 1 4-4ZM8.5 10h.01M15.5 10h.01M8.5 14h7");
    iconoBot.append(trazoBot);
    avatar.append(iconoBot);
  } else {
    avatar.textContent = mensaje.tipo === "COLABORADOR" ? "EO" : obtenerAspirante().iniciales;
  }
  const contenido = document.createElement("div");
  contenido.className = "contenido-mensaje";
  if (estado.escenario === "humano" && mensaje.tipo === "COLABORADOR") {
    const etiqueta = document.createElement("span");
    etiqueta.className = "etiqueta-remitente";
    etiqueta.textContent = "Edgar Ozuna · Colaborador";
    contenido.append(etiqueta);
  }
  const texto = document.createElement("p");
  texto.textContent = mensaje.texto;
  const hora = document.createElement("time");
  hora.textContent = mensaje.hora;
  contenido.append(texto, hora);
  fila.append(avatar, contenido);
  return fila;
}

function renderizarMensajes() {
  const contenedor = $("mensajes");
  contenedor.replaceChildren();
  const base = mensajesPorEstado[estado.escenario] ?? mensajesPorEstado.bloqueado;
  const lista = [...base, ...estado.mensajesExtra];
  for (const mensaje of lista) contenedor.append(crearMensaje(mensaje));
  $("cuerpo-conversacion").scrollTop = $("cuerpo-conversacion").scrollHeight;
}

function mensajeEstado() {
  const conv = conversacionActual();
  if (estado.escenario === "bloqueado") return { clase: "estado-bloqueado", texto: "El aspirante no ha respondido al aviso automático." };
  if (estado.escenario === "automatico") return { clase: "estado-activo", texto: "Respuestas automáticas activas  |  La IA puede responder fuera de horario de atención." };
  if (estado.escenario === "pendiente") return { clase: "estado-pendiente", texto: "Solicitud de atención humana pendiente  |  La IA puede responder preguntas frecuentes." };
  if (estado.escenario === "sinAsignar" && !estado.intervencionAdmin) return { clase: "estado-pendiente", texto: "Sin asignar  |  Solo administradores autorizados del mismo campus pueden intervenir." };
  if (estado.escenario === "cerrada") return { clase: "estado-cerrado", texto: "Conversación cerrada  |  Historial disponible únicamente para consulta." };
  if (conv.estado === ESTADOS.EN_ATENCION_HUMANA) return { clase: "estado-activo", texto: "Atención humana activa  |  Respuestas automáticas pausadas." };
  return null;
}

function renderizarEstado() {
  const barra = $("barra-estado-chat");
  const info = mensajeEstado();
  barra.replaceChildren();
  barra.className = "barra-estado-chat";
  if (!info) return;
  barra.classList.add(info.clase);
  const punto = document.createElement("span");
  punto.className = "estado-punto";
  const texto = document.createElement("span");
  texto.textContent = info.texto;
  barra.append(punto, texto);
}

function renderizarCompositor() {
  const conv = conversacionActual();
  const actor = actorActual();
  const autorizada = puedeVerActual();
  const controlId = conv.controlHumanoId;
  const desbloqueada = cajaDesbloqueada({
    estado: conv.estado,
    primeraRespuestaBotTipo: conv.primeraRespuestaBotTipo,
    primeraRespuestaBotEstado: conv.primeraRespuestaBotEstado,
    actorAutorizado: autorizada,
    controlHumanoId: controlId,
    actorId: actor.id,
  });
  const esCerrada = conv.estado === ESTADOS.CERRADA;
  const adminAunNoToma = estado.escenario === "sinAsignar" && !estado.intervencionAdmin;
  const bloqueado = !desbloqueada || esCerrada || adminAunNoToma;
  const input = $("texto-mensaje");
  input.disabled = bloqueado;
  input.placeholder = esCerrada ? "Conversación cerrada" : bloqueado ? "Escribe un mensaje..." : "Escribe un mensaje...";
  $("emoji").disabled = bloqueado;
  $("adjuntar").disabled = bloqueado;
  $("enviar-mensaje").disabled = bloqueado;
  $("formulario-mensaje").classList.toggle("bloqueado", bloqueado);
  input.setAttribute("aria-describedby", "barra-estado-chat");
}

function accionesMenu() {
  const conv = conversacionActual();
  const actor = actorActual();
  const acciones = [];
  if (estado.escenario === "pendiente" && puedeTomarConversacion({
    estado: conv.estado,
    actorId: actor.id,
    actorRol: actor.rol,
    colaboradorAsignadoId: "colaborador-01",
    mismoCampus: actor.mismoCampus,
    permisoIntervencion: actor.permisoIntervencion,
  })) {
    acciones.push({ id: "tomar", texto: "Tomar conversación" });
  }
  if (estado.escenario === "sinAsignar" && !estado.intervencionAdmin && actor.rol === "ADMIN" && actor.mismoCampus && actor.permisoIntervencion) {
    acciones.push({ id: "tomar-admin", texto: "Tomar intervención temporal" });
  }
  if (conv.estado === ESTADOS.EN_ATENCION_HUMANA && actor.id === conv.controlHumanoId) {
    acciones.push(estado.intervencionAdmin
      ? { id: "terminar-admin", texto: "Terminar intervención administrativa" }
      : { id: "devolver", texto: "Devolver a la IA" });
  }
  if (estado.escenario !== "cerrada") acciones.push({ id: "estado", texto: `Estado: ${etiquetaEstado(conv.estado)}`, disabled: true });
  return acciones;
}

function renderizarMenu() {
  const menu = $("menu-conversacion");
  menu.replaceChildren();
  for (const accion of accionesMenu()) {
    const boton = document.createElement("button");
    boton.type = "button";
    boton.role = "menuitem";
    boton.textContent = accion.texto;
    boton.disabled = Boolean(accion.disabled);
    if (!accion.disabled) boton.addEventListener("click", () => ejecutarAccion(accion.id));
    menu.append(boton);
  }
  if (!menu.children.length) {
    const vacio = document.createElement("button");
    vacio.type = "button";
    vacio.role = "menuitem";
    vacio.textContent = "No hay acciones disponibles";
    vacio.disabled = true;
    menu.append(vacio);
  }
}

function renderizarAcceso() {
  const conv = conversacionActual();
  const puedeVer = puedeVerActual();
  const cuerpo = $("cuerpo-conversacion");
  const header = $("encabezado-conversacion");
  const barra = $("barra-estado-chat");
  const compositor = $("formulario-mensaje");
  if (!puedeVer) {
    cuerpo.replaceChildren();
    const panel = document.createElement("div");
    panel.className = "acceso-denegado";
    const contenido = document.createElement("div");
    contenido.className = "acceso-denegado__contenido";
    const icono = document.createElement("div");
    icono.className = "acceso-denegado__icono";
    icono.textContent = "!";
    const titulo = document.createElement("h3");
    titulo.textContent = "Acceso no autorizado";
    const texto = document.createElement("p");
    texto.textContent = "No tienes permiso para consultar o intervenir esta conversación. El acceso administrativo requiere permiso explícito y pertenecer al mismo campus.";
    contenido.append(icono, titulo, texto);
    panel.append(contenido);
    cuerpo.append(panel);
    header.hidden = true;
    barra.hidden = true;
    compositor.hidden = true;
  } else {
    header.hidden = false;
    barra.hidden = false;
    compositor.hidden = false;
    renderizarMensajes();
    renderizarEstado();
    renderizarCompositor();
  }
}

function renderizarTodo() {
  $("menu-conversacion").hidden = true;
  $("abrir-menu").setAttribute("aria-expanded", "false");
  renderizarLista();
  renderizarEncabezado();
  renderizarMenu();
  renderizarAcceso();
  $("ventana-chat").classList.toggle("completa", estado.vista === "completa");
  $("ventana-chat").classList.toggle("integrada", estado.vista === "integrada");
  $("cambiar-vista").setAttribute("aria-label", estado.vista === "completa" ? "Volver a ventana integrada" : "Ampliar a pantalla completa");
  $("cambiar-vista").title = estado.vista === "completa" ? "Ventana integrada" : "Pantalla completa";
  $("abrir-chat").setAttribute("aria-expanded", String(estado.chatAbierto));
  $("ventana-chat").setAttribute("aria-hidden", String(!estado.chatAbierto));
  $("fondo-chat").hidden = !estado.chatAbierto;
  $("contexto-descripcion").textContent = estado.contexto === "Contacto"
    ? "Vista de referencia: Contacto. El centro se abre desde el icono global de Mensajes."
    : "Vista de referencia: Historial. El chat conserva el mismo diseño y muestra la conversación histórica.";
  $("preset-escenario").value = estado.preset;
  $("actor-prueba").value = estado.actor;
}

function abrirChat() {
  estado.chatAbierto = true;
  renderizarTodo();
  $("buscar-aspirante").focus();
}

function cerrarChat() {
  estado.chatAbierto = false;
  $("menu-conversacion").hidden = true;
  $("abrir-menu").setAttribute("aria-expanded", "false");
  renderizarTodo();
  $("abrir-chat").focus();
}

function ejecutarAccion(accion) {
  $("menu-conversacion").hidden = true;
  $("abrir-menu").setAttribute("aria-expanded", "false");
  if (accion === "tomar") {
    const actor = actorActual();
    if (actor.rol === "ADMIN") {
      estado.intervencionAdmin = true;
      estado.estadoPrevioAdmin = conversacionActual().estado;
      estado.escenarioPrevioAdmin = estado.escenario;
    }
    estado.escenario = "humano";
    estado.mensajesExtra = [];
    mostrarToast("Tomaste la conversación. La IA quedó pausada y la intervención quedó registrada en esta simulación.");
  } else if (accion === "tomar-admin") {
    estado.estadoPrevioAdmin = ESTADOS.PENDIENTE_ASESOR;
    estado.escenarioPrevioAdmin = "sinAsignar";
    estado.intervencionAdmin = true;
    estado.escenario = "sinAsignar";
    mostrarToast("Iniciaste una intervención administrativa temporal. La asignación original no se modifica.");
  } else if (accion === "devolver") {
    if (estado.intervencionAdmin) {
      estado.escenario = estado.escenarioPrevioAdmin;
      estado.intervencionAdmin = false;
      mostrarToast(estado.escenario === "sinAsignar"
        ? "Terminó la intervención. La conversación volvió a la bandeja sin asignar, sin duplicar la alerta."
        : "Terminó la intervención administrativa. Se restauró el estado y el responsable originales.");
    } else {
      estado.escenario = "automatico";
      mostrarToast("Devolviste la conversación a la IA. Las respuestas automáticas están activas.");
    }
    estado.mensajesExtra = [];
  } else if (accion === "terminar-admin") {
    estado.escenario = estado.escenarioPrevioAdmin;
    estado.intervencionAdmin = false;
    mostrarToast("La intervención temporal terminó. Se restauró el estado previo.");
  }
  renderizarTodo();
}

function enviarMensaje(evento) {
  evento.preventDefault();
  const texto = $("texto-mensaje").value.trim();
  if (!texto) return;
  const conv = conversacionActual();
  if (!puedeVerActual()) {
    mostrarToast("No tienes permiso para enviar mensajes en esta conversación.");
    return;
  }
  if (!cajaDesbloqueada({
    estado: conv.estado,
    primeraRespuestaBotTipo: conv.primeraRespuestaBotTipo,
    primeraRespuestaBotEstado: conv.primeraRespuestaBotEstado,
    actorAutorizado: true,
    controlHumanoId: conv.controlHumanoId,
    actorId: actorActual().id,
  })) {
    mostrarToast("La caja continúa bloqueada hasta que el webhook confirme ENVIADO para la primera respuesta BOT_IA.");
    return;
  }
  if (estado.escenario === "sinAsignar" && !estado.intervencionAdmin) {
    mostrarToast("Primero debes tomar la intervención temporal.");
    return;
  }
  if (estado.escenario !== "humano" && estado.escenario !== "sinAsignar") {
    const confirmar = window.confirm("Al enviar como colaborador, tomarás el control y la IA quedará pausada. ¿Deseas continuar?");
    if (!confirmar) return;
    const actor = actorActual();
    if (actor.rol === "ADMIN") {
      estado.intervencionAdmin = true;
      estado.estadoPrevioAdmin = conv.estado;
      estado.escenarioPrevioAdmin = estado.escenario;
    }
    estado.escenario = "humano";
    mostrarToast("La conversación pasó a atención humana. La IA quedó pausada en esta simulación.");
  }
  estado.mensajesExtra.push({ tipo: "COLABORADOR", texto, hora: new Intl.DateTimeFormat("es-MX", { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date()) });
  $("texto-mensaje").value = "";
  renderizarTodo();
}

function cambiarActor(actor) {
  estado.actor = actor;
  if (estado.escenario === "sinAsignar" || estado.intervencionAdmin) estado.intervencionAdmin = false;
  renderizarTodo();
}

$("abrir-chat").addEventListener("click", () => estado.chatAbierto ? cerrarChat() : abrirChat());
$("cambiar-vista").addEventListener("click", () => {
  estado.vista = estado.vista === "completa" ? "integrada" : "completa";
  renderizarTodo();
});
$("abrir-menu").addEventListener("click", () => {
  const menu = $("menu-conversacion");
  renderizarMenu();
  menu.hidden = !menu.hidden;
  $("abrir-menu").setAttribute("aria-expanded", String(!menu.hidden));
});
$("buscar-aspirante").addEventListener("input", renderizarLista);
$("formulario-mensaje").addEventListener("submit", enviarMensaje);
$("preset-escenario").addEventListener("change", (e) => configurarPreset(e.target.value));
$("actor-prueba").addEventListener("change", (e) => cambiarActor(e.target.value));
$("restablecer").addEventListener("click", () => {
  configurarPreset("contacto-bloqueado-integrado");
  estado.chatAbierto = false;
  renderizarTodo();
  mostrarToast("Prototipo restablecido al escenario inicial.");
});
$("buscar-en-chat").addEventListener("click", () => mostrarToast("La búsqueda en el historial está representada visualmente; su consulta real corresponde a la implementación.") );
$("emoji").addEventListener("click", () => mostrarToast("Selector de emojis representado como control de interfaz.") );
$("adjuntar").addEventListener("click", () => mostrarToast("Adjuntar archivos queda representado visualmente; no se cargan archivos en este prototipo.") );
$("demo-iniciar").addEventListener("click", () => mostrarToast("La tarjeta de mensajes automáticos pertenece al dashboard. El centro de mensajería se abre con el icono global.") );

// Escape cierra el menú o el centro integrado; no altera estados de conversación.
document.addEventListener("keydown", (evento) => {
  if (evento.key === "Escape") {
    if (!$("menu-conversacion").hidden) {
      $("menu-conversacion").hidden = true;
      $("abrir-menu").setAttribute("aria-expanded", "false");
    } else if (estado.chatAbierto && estado.vista === "integrada") {
      cerrarChat();
    }
  }
});

configurarPreset(estado.preset);
if (new URLSearchParams(window.location.search).get("open") === "1") abrirChat();
