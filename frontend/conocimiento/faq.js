/**
 * Pestaña Preguntas frecuentes del Centro de Conocimiento (EQ-157 / HU10-12).
 * Diseño alineado al prototipo Figma: tarjetas planas clicables, modal azul y edición al clic.
 * Construye todo el DOM con createElement y textContent (sin asignación HTML directa).
 */
import { mostrarAvisoMensajesHu8 } from "./aviso-hu8.js";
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
  filtroCategoria: "",
  filtroAlcance: "",
  busqueda: "",
  temporizadorBusqueda: null,
  editandoCategoriaId: null,
  editandoPregunta: null,
  editandoPreguntaCategoria: null,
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
      if (valor !== undefined && valor !== null) {
        nodo.setAttribute(clave, String(valor));
      }
    }
  }
  for (const hijo of hijos) {
    nodo.append(hijo);
  }
  return nodo;
}

function crearIconoBasura() {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");

  const partes = [
    { tag: "polyline", points: "3 6 5 6 21 6" },
    { tag: "path", d: "M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" },
    { tag: "path", d: "M10 11v6" },
    { tag: "path", d: "M14 11v6" },
    { tag: "path", d: "M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" },
  ];
  for (const def of partes) {
    const el = document.createElementNS(ns, def.tag);
    for (const [k, v] of Object.entries(def)) {
      if (k !== "tag") el.setAttribute(k, v);
    }
    svg.append(el);
  }
  return svg;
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
  el.className = tipo
    ? `aviso-estado-conocimiento ${tipo}`
    : "aviso-estado-conocimiento";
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

// ---------- Filtrado, tarjetas planas y paginación ----------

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
  const opciones = [
    crearNodo("option", { texto: "Categoría", atributos: { value: "" } }),
  ];
  for (const categoria of estado.categorias) {
    opciones.push(
      crearNodo("option", {
        texto: categoria.nombre,
        atributos: { value: categoria.id },
      })
    );
  }
  select.replaceChildren(...opciones);
  const existe = estado.categorias.some((c) => c.id === valorActual);
  estado.filtroCategoria = existe ? valorActual : "";
  select.value = estado.filtroCategoria;
}

function construirTarjetaPregunta(categoria, pregunta) {
  const tarjeta = crearNodo(
    "article",
    {
      clase: "tarjeta-faq",
      atributos: {
        role: "button",
        tabindex: "0",
        "data-faq-card": pregunta.id,
        "aria-label": `Editar pregunta: ${pregunta.pregunta}`,
      },
    },
    [
      crearNodo("span", { clase: "etiqueta-categoria-faq" }, [
        document.createTextNode("Categoría"),
        crearNodo("span", { texto: categoria.nombre }),
      ]),
      crearNodo("h4", { texto: pregunta.pregunta }),
      crearNodo("p", { clase: "respuesta-faq", texto: pregunta.respuesta }),
    ]
  );

  if (pregunta.alcance === "ESPECIFICO" && pregunta.programaOProceso) {
    tarjeta.append(
      crearNodo("p", {
        clase: "alcance-faq-tarjeta",
        texto: `Específico: ${pregunta.programaOProceso}`,
      })
    );
  }

  tarjeta.addEventListener("click", () => abrirModalPregunta(pregunta, categoria));
  tarjeta.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      abrirModalPregunta(pregunta, categoria);
    }
  });

  return tarjeta;
}

function renderizar() {
  const contenedor = $("faq-lista");
  const filas = aplanarPreguntas();

  const totalPaginas = Math.max(1, Math.ceil(filas.length / TAMANO_PAGINA));
  if (estado.pagina > totalPaginas) estado.pagina = totalPaginas;
  const inicioIdx = (estado.pagina - 1) * TAMANO_PAGINA;
  const pagina = filas.slice(inicioIdx, inicioIdx + TAMANO_PAGINA);

  const inicio = filas.length === 0 ? 0 : inicioIdx + 1;
  const fin = filas.length === 0 ? 0 : inicioIdx + pagina.length;
  $("faq-texto-paginacion").textContent = `${inicio} - ${fin} de ${filas.length}`;
  $("faq-pag-anterior").disabled = estado.pagina <= 1;
  $("faq-pag-siguiente").disabled =
    estado.pagina >= totalPaginas || filas.length === 0;
  $("faq-resumen").textContent =
    estado.categorias.length === 1
      ? "1 categoría registrada."
      : `${estado.categorias.length} categorías registradas.`;

  if (pagina.length === 0) {
    const hayFiltros =
      estado.busqueda || estado.filtroAlcance || estado.filtroCategoria;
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

  contenedor.replaceChildren(
    ...pagina.map(({ categoria, pregunta }) =>
      construirTarjetaPregunta(categoria, pregunta)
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
    if (!$("capa-modal-gestionar-categorias").hidden) {
      renderizarGestorCategorias();
    }
  } catch (error) {
    mostrarEstado(error.message, "error");
    $("faq-lista").replaceChildren(
      crearNodo("div", { clase: "estado-vacio-conocimiento" }, [
        crearNodo("p", {
          texto: "No fue posible cargar las preguntas frecuentes.",
        }),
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

// --- Modal de Categoría (Registro / Edición) ---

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

  const btnQuitar = crearNodo(
    "button",
    {
      clase: "btn-basura-rojo",
      atributos: {
        type: "button",
        "aria-label": "Quitar pregunta",
        title: "Quitar pregunta",
      },
    },
    [crearIconoBasura()]
  );

  const fila = crearNodo(
    "div",
    { clase: "subtarjeta-faq-inicial", atributos: { "data-fila-inicial": "1" } },
    [
      crearNodo("label", { texto: "Pregunta:" }),
      crearNodo("input", {
        atributos: {
          type: "text",
          placeholder: "Escribe la pregunta",
          "data-ini-pregunta": "1",
        },
      }),
      crearNodo("label", { texto: "Respuesta:" }),
      crearNodo("textarea", {
        atributos: {
          rows: "3",
          placeholder: "Escribe la respuesta",
          "data-ini-respuesta": "1",
        },
      }),
      crearNodo("label", { texto: "Alcance:" }),
      select,
      programa,
      crearNodo("div", { clase: "pie-subtarjeta-faq" }, [btnQuitar]),
    ]
  );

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

  $("titulo-modal-categoria").textContent = categoria
    ? "Editar categoría"
    : "Registro de categoría";
  $("guardar-categoria").textContent = categoria ? "Guardar" : "Registrar";
  $("campo-categoria-nombre").value = categoria ? categoria.nombre : "";
  $("grupo-preguntas-iniciales").hidden = Boolean(categoria);
  $("lista-preguntas-iniciales").replaceChildren(
    ...(categoria ? [] : [crearFilaPreguntaInicial()])
  );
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
      ? await solicitarJson(
        `${RAIZ_API}/categorias/${encodeURIComponent(estado.editandoCategoriaId)}`,
        {
          method: "PUT",
          body: JSON.stringify({ nombre: validacion.datos.nombre }),
        }
      )
      : await solicitarJson(`${RAIZ_API}/categorias`, {
        method: "POST",
        body: JSON.stringify(validacion.datos),
      });
    cerrarCapa("capa-modal-categoria");
    mostrarEstado(
      textoExito(
        esEdicion
          ? "Categoría actualizada correctamente."
          : "Categoría registrada correctamente.",
        respuesta
      ),
      "exito"
    );
    mostrarAvisoMensajesHu8(respuesta?.mensajesHu8);
    await cargarFaq();
  } catch (error) {
    mostrarError("error-modal-categoria", error.message);
    if (error.errores?.nombre) {
      mostrarError("error-campo-categoria-nombre", error.errores.nombre);
    }
    if (error.errores?.preguntas) {
      mostrarError("error-preguntas-iniciales", error.errores.preguntas);
    }
  } finally {
    estado.guardando = false;
    $("guardar-categoria").disabled = false;
  }
}

// --- Gestor de categorías (⋯) ---

function renderizarGestorCategorias() {
  mostrarError("error-gestionar-categorias", "");
  const lista = $("lista-gestionar-categorias");
  if (estado.categorias.length === 0) {
    lista.replaceChildren(
      crearNodo("p", {
        clase: "ayuda-campo",
        texto: "Aún no hay categorías registradas.",
      })
    );
    return;
  }

  lista.replaceChildren(
    ...estado.categorias.map((categoria) => {
      const total =
        Number(categoria.totalPreguntas) || (categoria.preguntas || []).length;
      const btnRenombrar = crearNodo("button", {
        clase: "btn-secundario-conocimiento btn-compacto",
        texto: "Editar nombre",
        atributos: {
          type: "button",
          "data-faq-editar-categoria": categoria.id,
        },
      });
      btnRenombrar.addEventListener("click", () => {
        cerrarCapa("capa-modal-gestionar-categorias");
        abrirModalCategoria(categoria);
      });

      const btnEliminar = crearNodo("button", {
        clase: "btn-peligro-conocimiento btn-compacto",
        texto: "Eliminar",
        atributos: {
          type: "button",
          "data-faq-eliminar-categoria": categoria.id,
        },
      });
      btnEliminar.addEventListener("click", () => pedirEliminarCategoria(categoria));

      return crearNodo("div", { clase: "fila-gestion-categoria" }, [
        crearNodo("div", { clase: "info-gestion-categoria" }, [
          crearNodo("strong", { texto: categoria.nombre }),
          crearNodo("span", {
            texto: total === 1 ? "1 pregunta" : `${total} preguntas`,
          }),
        ]),
        crearNodo("div", { clase: "acciones-gestion-categoria" }, [
          btnRenombrar,
          btnEliminar,
        ]),
      ]);
    })
  );
}

function abrirGestorCategorias() {
  renderizarGestorCategorias();
  abrirCapa("capa-modal-gestionar-categorias", "cerrar-modal-gestionar-categorias");
}

// --- Modal de Pregunta (Editar al hacer clic en tarjeta / Agregar) ---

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

function abrirModalPregunta(pregunta = null, categoria = null) {
  if (estado.categorias.length === 0) {
    mostrarEstado("Primero crea una categoría con al menos una pregunta.", "error");
    return;
  }

  estado.editandoPregunta = pregunta || null;
  estado.editandoPreguntaCategoria = categoria || null;

  for (const id of [
    "error-modal-pregunta",
    "error-campo-pregunta-categoria",
    "error-campo-pregunta-texto",
    "error-campo-pregunta-respuesta",
    "error-campo-pregunta-programa",
  ]) {
    mostrarError(id, "");
  }

  $("titulo-modal-pregunta").textContent = pregunta
    ? "Editar pregunta"
    : "Agregar pregunta";
  $("guardar-pregunta").textContent = pregunta ? "Guardar" : "Registrar";
  $("btn-eliminar-pregunta-modal").hidden = !pregunta;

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
  ]) {
    mostrarError(id, "");
  }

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

  const esEdicion = Boolean(estado.editandoPregunta?.id);
  estado.guardando = true;
  $("guardar-pregunta").disabled = true;
  try {
    const respuesta = await solicitarJson(
      esEdicion
        ? `${RAIZ_API}/preguntas/${encodeURIComponent(estado.editandoPregunta.id)}`
        : `${RAIZ_API}/preguntas`,
      {
        method: esEdicion ? "PUT" : "POST",
        body: JSON.stringify(validacion.datos),
      }
    );
    cerrarCapa("capa-modal-pregunta");
    mostrarEstado(
      textoExito(
        esEdicion
          ? "Pregunta actualizada correctamente."
          : "Pregunta registrada correctamente.",
        respuesta
      ),
      "exito"
    );
    mostrarAvisoMensajesHu8(respuesta?.mensajesHu8);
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
  const permiso = puedeEliminarPreguntaCliente(pregunta, categoria?.preguntas || []);
  if (!permiso.permitido) {
    mostrarError("error-modal-pregunta", permiso.mensaje);
    mostrarEstado(permiso.mensaje, "error");
    return;
  }
  pedirConfirmacion(
    "¡Atención!",
    `¿Eliminar la pregunta «${pregunta.pregunta}»? Esta acción no se puede deshacer.`,
    "Eliminar",
    async () => {
      const respuesta = await solicitarJson(
        `${RAIZ_API}/preguntas/${encodeURIComponent(pregunta.id)}`,
        { method: "DELETE" }
      );
      cerrarCapa("capa-modal-pregunta");
      mostrarAvisoMensajesHu8(respuesta?.mensajesHu8);
      return textoExito("Pregunta eliminada correctamente.", respuesta);
    }
  );
}

function pedirEliminarCategoria(categoria) {
  const permiso = puedeEliminarCategoriaCliente(categoria);
  if (!permiso.permitido) {
    mostrarError("error-gestionar-categorias", permiso.mensaje);
    mostrarEstado(permiso.mensaje, "error");
    return;
  }
  pedirConfirmacion(
    "¡Atención!",
    `¿Eliminar la categoría «${categoria.nombre}»?`,
    "Eliminar",
    async () => {
      await solicitarJson(
        `${RAIZ_API}/categorias/${encodeURIComponent(categoria.id)}`,
        { method: "DELETE" }
      );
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

  $("faq-btn-agregar-categoria").addEventListener("click", () =>
    abrirModalCategoria(null)
  );
  $("faq-btn-agregar-pregunta").addEventListener("click", () =>
    abrirModalPregunta(null, null)
  );
  $("faq-btn-gestionar-categorias").addEventListener("click", abrirGestorCategorias);

  $("btn-agregar-pregunta-inicial").addEventListener("click", () =>
    $("lista-preguntas-iniciales").append(crearFilaPreguntaInicial())
  );
  $("form-categoria").addEventListener("submit", guardarCategoria);
  $("cerrar-modal-categoria").addEventListener("click", () =>
    cerrarCapa("capa-modal-categoria")
  );
  $("cancelar-modal-categoria").addEventListener("click", () =>
    cerrarCapa("capa-modal-categoria")
  );

  $("form-pregunta").addEventListener("submit", guardarPregunta);
  $("campo-pregunta-alcance").addEventListener("change", actualizarVisibilidadPrograma);
  $("btn-eliminar-pregunta-modal").addEventListener("click", () => {
    if (estado.editandoPregunta) {
      pedirEliminarPregunta(
        estado.editandoPreguntaCategoria,
        estado.editandoPregunta
      );
    }
  });
  $("cerrar-modal-pregunta").addEventListener("click", () =>
    cerrarCapa("capa-modal-pregunta")
  );
  $("cancelar-modal-pregunta").addEventListener("click", () =>
    cerrarCapa("capa-modal-pregunta")
  );

  $("cerrar-modal-gestionar-categorias").addEventListener("click", () =>
    cerrarCapa("capa-modal-gestionar-categorias")
  );
  $("cerrar-btn-gestionar-categorias").addEventListener("click", () =>
    cerrarCapa("capa-modal-gestionar-categorias")
  );

  $("aceptar-confirmar-faq").addEventListener("click", aceptarConfirmacion);
  $("cancelar-confirmar-faq").addEventListener("click", () =>
    cerrarCapa("capa-confirmar-faq")
  );

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    for (const id of [
      "capa-confirmar-faq",
      "capa-modal-pregunta",
      "capa-modal-categoria",
      "capa-modal-gestionar-categorias",
    ]) {
      if (!$(id).hidden) {
        cerrarCapa(id);
        return;
      }
    }
  });
}

configurarEventos();
