/**
 * Pestaña Preguntas frecuentes del Centro de Conocimiento (EQ-157 / HU10-12).
 * Conecta con /api/v1/conocimiento/faq/... (solo administrador). DOM con createElement y textContent.
 */
import {
  normalizarTextoComparacion,
  puedeEliminarCategoriaCliente,
  puedeEliminarPreguntaCliente,
  validarCategoriaFaqCliente,
  validarPreguntaFaqCliente,
} from "./validaciones.js";

const TAMANO_PAGINA = 10;
const RAIZ_API = "/api/v1/conocimiento/faq";
const $ = (id) => document.getElementById(id);

const estado = {
  categorias: [],
  cargado: false,
  cargando: false,
  pagina: 1,
  totalFiltradas: 0,
  filtroCategoria: "",
  filtroAlcance: "",
  busqueda: "",
  temporizadorBusqueda: null,
  editandoCategoriaId: null,
  editandoPreguntaId: null,
  accionConfirmada: null,
  guardando: false,
  ultimoFoco: null,
};

function crearNodo(etiqueta, opciones = {}, hijos = []) {
  const nodo = document.createElement(etiqueta);
  if (opciones.clase) nodo.className = opciones.clase;
  if (opciones.texto !== undefined) nodo.textContent = opciones.texto;
  if (opciones.atributos) {
    for (const [clave, valor] of Object.entries(opciones.atributos)) {
      if (valor !== undefined && valor !== null) nodo.setAttribute(clave, String(valor));
    }
  }
  for (const hijo of hijos) nodo.append(hijo);
  return nodo;
}

async function solicitarJson(ruta, opciones = {}) {
  const respuesta = await fetch(ruta, {
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      Accept: "application/json",
      ...(opciones.body ? { "Content-Type": "application/json" } : {}),
    },
    ...opciones,
  });
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) {
    if (respuesta.status === 401) window.location.replace("/?expired=1");
    const error = new Error(datos.mensaje || "No se pudo completar la operación.");
    error.status = respuesta.status;
    error.codigo = datos.codigo || "";
    error.errores = datos.errores || null;
    throw error;
  }
  return datos;
}

function mostrarEstado(texto = "", tipo = "") {
  const el = $("faq-estado");
  el.textContent = texto;
  el.className = tipo ? `aviso-estado-conocimiento ${tipo}` : "aviso-estado-conocimiento";
  el.hidden = !texto;
}

function mostrarError(idElemento, mensaje) {
  const el = $(idElemento);
  if (!el) return;
  el.textContent = mensaje || "";
  el.hidden = !mensaje;
}

function textoExito(base, respuesta) {
  return respuesta?.mensajesHu8
    ? `${base} El catálogo de mensajes predefinidos (HU 8) se actualizó.`
    : base;
}

// ---------- Filtrado y paginación en cliente ----------

function aplanarPreguntas() {
  const termino = normalizarTextoComparacion(estado.busqueda);
  const filas = [];
  for (const categoria of estado.categorias) {
    if (estado.filtroCategoria && categoria.id !== estado.filtroCategoria) continue;
    const coincideCategoria =
      termino && normalizarTextoComparacion(categoria.nombre).includes(termino);
    for (const pregunta of categoria.preguntas || []) {
      if (estado.filtroAlcance && pregunta.alcance !== estado.filtroAlcance) continue;
      if (termino && !coincideCategoria) {
        const texto = normalizarTextoComparacion(
          `${pregunta.pregunta} ${pregunta.respuesta} ${pregunta.programaOProceso || ""}`
        );
        if (!texto.includes(termino)) continue;
      }
      filas.push({ categoria, pregunta });
    }
  }
  return filas;
}

function poblarFiltroCategorias() {
  const select = $("faq-filtro-categoria");
  const valorActual = estado.filtroCategoria;
  const opciones = [crearNodo("option", { texto: "Categoría: todas", atributos: { value: "" } })];
  for (const categoria of estado.categorias) {
    opciones.push(
      crearNodo("option", { texto: categoria.nombre, atributos: { value: categoria.id } })
    );
  }
  select.replaceChildren(...opciones);
  const existe = estado.categorias.some((c) => c.id === valorActual);
  estado.filtroCategoria = existe ? valorActual : "";
  select.value = estado.filtroCategoria;
}

function construirInsigniaAlcance(pregunta) {
  const texto =
    pregunta.alcance === "ESPECIFICO"
      ? `Específico: ${pregunta.programaOProceso || ""}`
      : "General";
  return crearNodo("span", {
    clase: `insignia-alcance-faq ${pregunta.alcance === "ESPECIFICO" ? "especifico" : "general"}`,
    texto,
  });
}

function construirTarjetaPregunta(categoria, pregunta) {
  const btnEditar = crearNodo("button", {
    clase: "btn-secundario-conocimiento btn-compacto",
    texto: "Editar / reasignar",
    atributos: { type: "button", "data-faq-editar": pregunta.id },
  });
  btnEditar.addEventListener("click", () => abrirModalPregunta(pregunta));

  const btnEliminar = crearNodo("button", {
    clase: "btn-peligro-conocimiento btn-compacto",
    texto: "Eliminar",
    atributos: { type: "button", "data-faq-eliminar": pregunta.id },
  });
  btnEliminar.addEventListener("click", () => pedirEliminarPregunta(categoria, pregunta));

  return crearNodo("article", { clase: "tarjeta-faq" }, [
    crearNodo("div", { clase: "cabecera-tarjeta-faq" }, [construirInsigniaAlcance(pregunta)]),
    crearNodo("h4", { texto: pregunta.pregunta }),
    crearNodo("p", { clase: "respuesta-faq", texto: pregunta.respuesta }),
    crearNodo("div", { clase: "acciones-tarjeta-faq" }, [btnEditar, btnEliminar]),
  ]);
}

function construirCabeceraCategoria(categoria) {
  const btnEditar = crearNodo("button", {
    clase: "btn-secundario-conocimiento btn-compacto",
    texto: "Editar categoría",
    atributos: { type: "button", "data-faq-editar-categoria": categoria.id },
  });
  btnEditar.addEventListener("click", () => abrirModalCategoria(categoria));

  const btnEliminar = crearNodo("button", {
    clase: "btn-peligro-conocimiento btn-compacto",
    texto: "Eliminar categoría",
    atributos: { type: "button", "data-faq-eliminar-categoria": categoria.id },
  });
  btnEliminar.addEventListener("click", () => pedirEliminarCategoria(categoria));

  const total = Number(categoria.totalPreguntas) || (categoria.preguntas || []).length;
  return crearNodo("div", { clase: "cabecera-categoria-faq" }, [
    crearNodo("div", { clase: "titulo-categoria-faq" }, [
      crearNodo("span", { texto: "Categoría" }),
      crearNodo("strong", { clase: "chip-categoria-faq", texto: categoria.nombre }),
      crearNodo("span", {
        clase: "conteo-categoria-faq",
        texto: total === 1 ? "1 pregunta" : `${total} preguntas`,
      }),
    ]),
    crearNodo("div", { clase: "acciones-categoria-faq" }, [btnEditar, btnEliminar]),
  ]);
}

function renderizar() {
  const contenedor = $("faq-lista");
  const filas = aplanarPreguntas();
  estado.totalFiltradas = filas.length;

  const totalPaginas = Math.max(1, Math.ceil(filas.length / TAMANO_PAGINA));
  if (estado.pagina > totalPaginas) estado.pagina = totalPaginas;
  const inicioIdx = (estado.pagina - 1) * TAMANO_PAGINA;
  const pagina = filas.slice(inicioIdx, inicioIdx + TAMANO_PAGINA);

  const inicio = filas.length === 0 ? 0 : inicioIdx + 1;
  const fin = filas.length === 0 ? 0 : inicioIdx + pagina.length;
  $("faq-texto-paginacion").textContent = `${inicio} - ${fin} de ${filas.length}`;
  $("faq-pag-anterior").disabled = estado.pagina <= 1;
  $("faq-pag-siguiente").disabled = estado.pagina >= totalPaginas || filas.length === 0;
  $("faq-resumen").textContent =
    estado.categorias.length === 1
      ? "1 categoría registrada."
      : `${estado.categorias.length} categorías registradas.`;

  if (pagina.length === 0) {
    const hayFiltros = estado.busqueda || estado.filtroAlcance || estado.filtroCategoria;
    contenedor.replaceChildren(
      crearNodo("div", { clase: "estado-vacio-conocimiento" }, [
        crearNodo("p", {
          texto: hayFiltros
            ? "No se encontraron preguntas que coincidan con los filtros."
            : "Aún no hay preguntas frecuentes registradas.",
        }),
      ])
    );
    return;
  }

  const grupos = [];
  for (const fila of pagina) {
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.categoria.id === fila.categoria.id) {
      ultimo.preguntas.push(fila.pregunta);
    } else {
      grupos.push({ categoria: fila.categoria, preguntas: [fila.pregunta] });
    }
  }

  contenedor.replaceChildren(
    ...grupos.map((grupo) =>
      crearNodo("section", { clase: "grupo-categoria-faq" }, [
        construirCabeceraCategoria(grupo.categoria),
        crearNodo(
          "div",
          { clase: "cuadricula-faq" },
          grupo.preguntas.map((p) => construirTarjetaPregunta(grupo.categoria, p))
        ),
      ])
    )
  );
}

async function cargarFaq() {
  if (estado.cargando) return;
  estado.cargando = true;
  try {
    const { categorias } = await solicitarJson(`${RAIZ_API}/categorias`);
    estado.categorias = Array.isArray(categorias) ? categorias : [];
    estado.cargado = true;
    poblarFiltroCategorias();
    renderizar();
  } catch (error) {
    mostrarEstado(error.message, "error");
    $("faq-lista").replaceChildren(
      crearNodo("div", { clase: "estado-vacio-conocimiento" }, [
        crearNodo("p", { texto: "No fue posible cargar las preguntas frecuentes." }),
      ])
    );
  } finally {
    estado.cargando = false;
  }
}

// ---------- Modales ----------

function abrirCapa(idCapa, focoId) {
  estado.ultimoFoco = document.activeElement;
  $(idCapa).hidden = false;
  if (focoId) $(focoId)?.focus();
}

function cerrarCapa(idCapa) {
  $(idCapa).hidden = true;
  if (estado.ultimoFoco instanceof HTMLElement) estado.ultimoFoco.focus();
}

// --- Categoría ---

function crearFilaPreguntaInicial() {
  const select = crearNodo("select", { atributos: { "data-ini-alcance": "1" } }, [
    crearNodo("option", { texto: "General", atributos: { value: "GENERAL" } }),
    crearNodo("option", { texto: "Específico", atributos: { value: "ESPECIFICO" } }),
  ]);
  const programa = crearNodo("input", {
    atributos: {
      type: "text",
      maxlength: "150",
      placeholder: "Programa o proceso",
      "data-ini-programa": "1",
    },
  });
  programa.hidden = true;
  select.addEventListener("change", () => {
    programa.hidden = select.value !== "ESPECIFICO";
  });

  const btnQuitar = crearNodo("button", {
    clase: "btn-peligro-conocimiento btn-compacto",
    texto: "Quitar",
    atributos: { type: "button" },
  });
  const fila = crearNodo("div", { clase: "subtarjeta-editor", atributos: { "data-fila-inicial": "1" } }, [
    crearNodo("div", { clase: "cabecera-subtarjeta" }, [
      crearNodo("strong", { texto: "Pregunta" }),
      btnQuitar,
    ]),
    crearNodo("div", { clase: "campos-subtarjeta" }, [
      crearNodo("input", {
        atributos: { type: "text", placeholder: "Pregunta", "data-ini-pregunta": "1" },
      }),
      crearNodo("textarea", {
        atributos: { rows: "3", placeholder: "Respuesta", "data-ini-respuesta": "1" },
      }),
      select,
      programa,
    ]),
  ]);
  btnQuitar.addEventListener("click", () => fila.remove());
  return fila;
}

function leerPreguntasIniciales() {
  return [...$("lista-preguntas-iniciales").querySelectorAll("[data-fila-inicial]")].map(
    (fila) => ({
      pregunta: fila.querySelector("[data-ini-pregunta]").value,
      respuesta: fila.querySelector("[data-ini-respuesta]").value,
      alcance: fila.querySelector("[data-ini-alcance]").value,
      programaOProceso: fila.querySelector("[data-ini-programa]").value,
    })
  );
}

function abrirModalCategoria(categoria = null) {
  estado.editandoCategoriaId = categoria ? categoria.id : null;
  mostrarError("error-modal-categoria", "");
  mostrarError("error-campo-categoria-nombre", "");
  mostrarError("error-preguntas-iniciales", "");
  $("titulo-modal-categoria").textContent = categoria ? "Editar categoría" : "Agregar categoría";
  $("campo-categoria-nombre").value = categoria ? categoria.nombre : "";
  $("grupo-preguntas-iniciales").hidden = Boolean(categoria);
  $("lista-preguntas-iniciales").replaceChildren(...(categoria ? [] : [crearFilaPreguntaInicial()]));
  abrirCapa("capa-modal-categoria", "campo-categoria-nombre");
}

async function guardarCategoria(evento) {
  evento.preventDefault();
  if (estado.guardando) return;
  mostrarError("error-modal-categoria", "");
  mostrarError("error-campo-categoria-nombre", "");
  mostrarError("error-preguntas-iniciales", "");

  const esEdicion = Boolean(estado.editandoCategoriaId);
  const validacion = validarCategoriaFaqCliente(
    {
      nombre: $("campo-categoria-nombre").value,
      preguntas: esEdicion ? [] : leerPreguntasIniciales(),
    },
    { requerirPreguntas: !esEdicion }
  );
  if (!validacion.valido) {
    mostrarError("error-campo-categoria-nombre", validacion.errores.nombre);
    mostrarError("error-preguntas-iniciales", validacion.errores.preguntas);
    return;
  }

  estado.guardando = true;
  $("guardar-categoria").disabled = true;
  try {
    const respuesta = esEdicion
      ? await solicitarJson(`${RAIZ_API}/categorias/${encodeURIComponent(estado.editandoCategoriaId)}`, {
        method: "PUT",
        body: JSON.stringify({ nombre: validacion.datos.nombre }),
      })
      : await solicitarJson(`${RAIZ_API}/categorias`, {
        method: "POST",
        body: JSON.stringify(validacion.datos),
      });
    cerrarCapa("capa-modal-categoria");
    mostrarEstado(
      textoExito(esEdicion ? "Categoría actualizada correctamente." : "Categoría registrada correctamente.", respuesta),
      "exito"
    );
    await cargarFaq();
  } catch (error) {
    mostrarError("error-modal-categoria", error.message);
    if (error.errores?.nombre) mostrarError("error-campo-categoria-nombre", error.errores.nombre);
    if (error.errores?.preguntas) mostrarError("error-preguntas-iniciales", error.errores.preguntas);
  } finally {
    estado.guardando = false;
    $("guardar-categoria").disabled = false;
  }
}

// --- Pregunta ---

function poblarSelectCategoriaPregunta(valor) {
  $("campo-pregunta-categoria").replaceChildren(
    ...estado.categorias.map((c) =>
      crearNodo("option", { texto: c.nombre, atributos: { value: c.id } })
    )
  );
  if (valor) $("campo-pregunta-categoria").value = valor;
}

function actualizarVisibilidadPrograma() {
  const especifico = $("campo-pregunta-alcance").value === "ESPECIFICO";
  $("grupo-pregunta-programa").hidden = !especifico;
}

function abrirModalPregunta(pregunta = null) {
  if (estado.categorias.length === 0) {
    mostrarEstado("Primero crea una categoría con al menos una pregunta.", "error");
    return;
  }
  estado.editandoPreguntaId = pregunta ? pregunta.id : null;
  for (const id of [
    "error-modal-pregunta",
    "error-campo-pregunta-categoria",
    "error-campo-pregunta-texto",
    "error-campo-pregunta-respuesta",
    "error-campo-pregunta-programa",
  ]) mostrarError(id, "");

  $("titulo-modal-pregunta").textContent = pregunta ? "Editar pregunta" : "Agregar pregunta";
  poblarSelectCategoriaPregunta(
    pregunta ? pregunta.categoriaId : estado.filtroCategoria || estado.categorias[0].id
  );
  $("campo-pregunta-texto").value = pregunta ? pregunta.pregunta : "";
  $("campo-pregunta-respuesta").value = pregunta ? pregunta.respuesta : "";
  $("campo-pregunta-alcance").value = pregunta ? pregunta.alcance : "GENERAL";
  $("campo-pregunta-programa").value = pregunta?.programaOProceso || "";
  actualizarVisibilidadPrograma();
  abrirCapa("capa-modal-pregunta", "campo-pregunta-texto");
}

async function guardarPregunta(evento) {
  evento.preventDefault();
  if (estado.guardando) return;
  for (const id of [
    "error-modal-pregunta",
    "error-campo-pregunta-categoria",
    "error-campo-pregunta-texto",
    "error-campo-pregunta-respuesta",
    "error-campo-pregunta-programa",
  ]) mostrarError(id, "");

  const validacion = validarPreguntaFaqCliente({
    categoriaId: $("campo-pregunta-categoria").value,
    pregunta: $("campo-pregunta-texto").value,
    respuesta: $("campo-pregunta-respuesta").value,
    alcance: $("campo-pregunta-alcance").value,
    programaOProceso: $("campo-pregunta-programa").value,
  });
  if (!validacion.valido) {
    mostrarError("error-campo-pregunta-categoria", validacion.errores.categoriaId);
    mostrarError("error-campo-pregunta-texto", validacion.errores.pregunta);
    mostrarError("error-campo-pregunta-respuesta", validacion.errores.respuesta);
    mostrarError("error-campo-pregunta-programa", validacion.errores.programaOProceso);
    return;
  }

  const esEdicion = Boolean(estado.editandoPreguntaId);
  estado.guardando = true;
  $("guardar-pregunta").disabled = true;
  try {
    const respuesta = await solicitarJson(
      esEdicion
        ? `${RAIZ_API}/preguntas/${encodeURIComponent(estado.editandoPreguntaId)}`
        : `${RAIZ_API}/preguntas`,
      { method: esEdicion ? "PUT" : "POST", body: JSON.stringify(validacion.datos) }
    );
    cerrarCapa("capa-modal-pregunta");
    mostrarEstado(
      textoExito(esEdicion ? "Pregunta actualizada correctamente." : "Pregunta registrada correctamente.", respuesta),
      "exito"
    );
    await cargarFaq();
  } catch (error) {
    mostrarError("error-modal-pregunta", error.message);
  } finally {
    estado.guardando = false;
    $("guardar-pregunta").disabled = false;
  }
}

// --- Eliminación con confirmación ---

function pedirConfirmacion(titulo, texto, textoBoton, accion) {
  $("titulo-confirmar-faq").textContent = titulo;
  $("texto-confirmar-faq").textContent = texto;
  $("aceptar-confirmar-faq").textContent = textoBoton;
  estado.accionConfirmada = accion;
  abrirCapa("capa-confirmar-faq", "cancelar-confirmar-faq");
}

function pedirEliminarPregunta(categoria, pregunta) {
  const permiso = puedeEliminarPreguntaCliente(pregunta, categoria.preguntas || []);
  if (!permiso.permitido) {
    mostrarEstado(permiso.mensaje, "error");
    return;
  }
  pedirConfirmacion(
    "¡Atención!",
    `¿Eliminar la pregunta «${pregunta.pregunta}»? Esta acción no se puede deshacer.`,
    "Eliminar pregunta",
    async () => {
      const respuesta = await solicitarJson(
        `${RAIZ_API}/preguntas/${encodeURIComponent(pregunta.id)}`,
        { method: "DELETE" }
      );
      return textoExito("Pregunta eliminada correctamente.", respuesta);
    }
  );
}

function pedirEliminarCategoria(categoria) {
  const permiso = puedeEliminarCategoriaCliente(categoria);
  if (!permiso.permitido) {
    mostrarEstado(permiso.mensaje, "error");
    return;
  }
  pedirConfirmacion(
    "¡Atención!",
    `¿Eliminar la categoría «${categoria.nombre}»?`,
    "Eliminar categoría",
    async () => {
      await solicitarJson(`${RAIZ_API}/categorias/${encodeURIComponent(categoria.id)}`, {
        method: "DELETE",
      });
      return "Categoría eliminada correctamente.";
    }
  );
}

async function aceptarConfirmacion() {
  const accion = estado.accionConfirmada;
  if (!accion || estado.guardando) return;
  estado.guardando = true;
  $("aceptar-confirmar-faq").disabled = true;
  try {
    const mensaje = await accion();
    cerrarCapa("capa-confirmar-faq");
    mostrarEstado(mensaje, "exito");
    await cargarFaq();
  } catch (error) {
    cerrarCapa("capa-confirmar-faq");
    mostrarEstado(error.message, "error");
  } finally {
    estado.accionConfirmada = null;
    estado.guardando = false;
    $("aceptar-confirmar-faq").disabled = false;
  }
}

// ---------- Eventos ----------

function configurarEventos() {
  $("tab-faq").addEventListener("click", () => {
    if (!estado.cargado) cargarFaq();
  });

  $("faq-filtro-categoria").addEventListener("change", (e) => {
    estado.filtroCategoria = e.target.value;
    estado.pagina = 1;
    renderizar();
  });
  $("faq-filtro-alcance").addEventListener("change", (e) => {
    estado.filtroAlcance = e.target.value;
    estado.pagina = 1;
    renderizar();
  });
  $("faq-buscar").addEventListener("input", (e) => {
    window.clearTimeout(estado.temporizadorBusqueda);
    const termino = e.target.value.trim();
    estado.temporizadorBusqueda = window.setTimeout(() => {
      estado.busqueda = termino;
      estado.pagina = 1;
      renderizar();
    }, 200);
  });
  $("faq-pag-anterior").addEventListener("click", () => {
    if (estado.pagina > 1) {
      estado.pagina -= 1;
      renderizar();
    }
  });
  $("faq-pag-siguiente").addEventListener("click", () => {
    estado.pagina += 1;
    renderizar();
  });

  $("faq-btn-agregar-categoria").addEventListener("click", () => abrirModalCategoria(null));
  $("faq-btn-agregar-pregunta").addEventListener("click", () => abrirModalPregunta(null));

  $("btn-agregar-pregunta-inicial").addEventListener("click", () =>
    $("lista-preguntas-iniciales").append(crearFilaPreguntaInicial())
  );
  $("form-categoria").addEventListener("submit", guardarCategoria);
  $("cerrar-modal-categoria").addEventListener("click", () => cerrarCapa("capa-modal-categoria"));
  $("cancelar-modal-categoria").addEventListener("click", () => cerrarCapa("capa-modal-categoria"));

  $("form-pregunta").addEventListener("submit", guardarPregunta);
  $("campo-pregunta-alcance").addEventListener("change", actualizarVisibilidadPrograma);
  $("cerrar-modal-pregunta").addEventListener("click", () => cerrarCapa("capa-modal-pregunta"));
  $("cancelar-modal-pregunta").addEventListener("click", () => cerrarCapa("capa-modal-pregunta"));

  $("aceptar-confirmar-faq").addEventListener("click", aceptarConfirmacion);
  $("cancelar-confirmar-faq").addEventListener("click", () => cerrarCapa("capa-confirmar-faq"));

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    for (const id of ["capa-confirmar-faq", "capa-modal-pregunta", "capa-modal-categoria"]) {
      if (!$(id).hidden) {
        cerrarCapa(id);
        return;
      }
    }
  });
}

configurarEventos();
