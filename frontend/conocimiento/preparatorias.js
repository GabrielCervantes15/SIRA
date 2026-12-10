/**
 * Pestaña Preparatorias del Centro de Conocimiento (EQ-155 / HU10-10).
 * Conecta con los endpoints reales administrativos de /api/v1/conocimiento/preparatorias.
 */
import { inicialesUsuario } from "../js/usuario.js";
import { inicializarBannerHu8, mostrarAvisoMensajesHu8 } from "./aviso-hu8.js";
import { crearEditorDocumentosTramites } from "./editor-documentos-tramites.js";
import {
  inicialesPreparatoria,
  normalizarCctCliente,
  validarArchivoLogoCliente,
  validarFormularioPreparatoria,
} from "./validaciones.js";

const TAMANO_PAGINA = 10;
const $ = (id) => document.getElementById(id);
let editorDocsTramites = null;

const estado = {
  pagina: 1,
  totalPaginas: 1,
  total: 0,
  busqueda: "",
  ordenarPor: "alias",
  cargando: false,
  guardando: false,
  editandoId: null,
  logoActualExistente: false,
  archivoLogoPendiente: null,
  quitarLogoSolicitado: false,
  urlPreviewTemporal: null,
  temporizadorBusqueda: null,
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

async function solicitarJson(ruta, opciones = {}) {
  const respuesta = await fetch(ruta, {
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      Accept: "application/json",
      ...(opciones.body ? { "Content-Type": "application/json" } : {}),
      ...(opciones.headers || {}),
    },
    ...opciones,
  });

  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) {
    if (respuesta.status === 401) {
      window.location.replace("/?expired=1");
    }
    const error = new Error(datos.mensaje || "No se pudo completar la operación.");
    error.status = respuesta.status;
    error.codigo = datos.codigo || "";
    error.errores = datos.errores || null;
    throw error;
  }
  return datos;
}

async function subirLogoBinario(preparatoriaId, archivo) {
  const respuesta = await fetch(
    `/api/v1/conocimiento/preparatorias/${encodeURIComponent(preparatoriaId)}/logo`,
    {
      method: "PUT",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        "Content-Type": archivo.type,
        "X-Nombre-Archivo": encodeURIComponent(archivo.name || "logo"),
        Accept: "application/json",
      },
      body: archivo,
    }
  );
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok) {
    if (respuesta.status === 401) {
      window.location.replace("/?expired=1");
    }
    const error = new Error(datos.mensaje || "No se pudo subir el logotipo.");
    error.status = respuesta.status;
    error.codigo = datos.codigo || "";
    throw error;
  }
  return datos;
}

function mostrarEstadoGeneral(texto = "", tipo = "") {
  const el = $("estado-conocimiento");
  el.textContent = texto;
  el.className = tipo
    ? `aviso-estado-conocimiento ${tipo}`
    : "aviso-estado-conocimiento";
  el.hidden = !texto;
}

function limpiarErroresFormulario() {
  const avisoModal = $("error-modal-preparatoria");
  avisoModal.textContent = "";
  avisoModal.hidden = true;

  for (const id of [
    "error-campo-alias",
    "error-campo-nombre",
    "error-campo-cct",
    "error-campo-logo",
  ]) {
    const campo = $(id);
    campo.textContent = "";
    campo.hidden = true;
  }
}

function mostrarErrorCampo(idElemento, mensaje) {
  const el = $(idElemento);
  if (!el) return;
  el.textContent = mensaje || "";
  el.hidden = !mensaje;
}

function liberarPreviewTemporal() {
  if (estado.urlPreviewTemporal) {
    URL.revokeObjectURL(estado.urlPreviewTemporal);
    estado.urlPreviewTemporal = null;
  }
}

function actualizarVistaPreviaLogo({ urlImagen = null, alias = "" } = {}) {
  const contenedor = $("vista-previa-logo");
  contenedor.replaceChildren();

  if (urlImagen) {
    const img = crearNodo("img", {
      atributos: {
        src: urlImagen,
        alt: `Vista previa del logotipo de ${alias || "la preparatoria"}`,
      },
    });
    img.addEventListener("error", () => {
      contenedor.replaceChildren(
        document.createTextNode(inicialesPreparatoria(alias))
      );
    });
    contenedor.append(img);
    return;
  }

  contenedor.textContent = inicialesPreparatoria(alias);
}

function crearSvg(paths = []) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.9");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");

  for (const def of paths) {
    const el = document.createElementNS(ns, def.tag || "path");
    for (const [k, v] of Object.entries(def)) {
      if (k !== "tag") el.setAttribute(k, String(v));
    }
    svg.append(el);
  }
  return svg;
}

function construirMiniaturaTarjeta(preparatoria) {
  const marco = crearNodo("div", {
    clase: "miniatura-logo-prepa",
    atributos: { "aria-hidden": "true" },
  });

  if (preparatoria.logo?.ruta) {
    const urlLogo =
      `/api/v1/conocimiento/preparatorias/${encodeURIComponent(preparatoria.id)}/logo` +
      `?v=${encodeURIComponent(preparatoria.logo.ruta)}`;
    const img = crearNodo("img", {
      atributos: {
        src: urlLogo,
        alt: `Logotipo de ${preparatoria.alias}`,
      },
    });
    img.addEventListener("error", () => {
      marco.classList.add("sin-logo");
      marco.replaceChildren(
        document.createTextNode(inicialesPreparatoria(preparatoria.alias))
      );
    });
    marco.append(img);
  } else {
    marco.classList.add("sin-logo");
    marco.textContent = inicialesPreparatoria(preparatoria.alias);
  }

  return marco;
}

function renderizarListado(datos) {
  const contenedor = $("lista-preparatorias");
  const preparatorias = Array.isArray(datos.preparatorias) ? datos.preparatorias : [];
  estado.pagina = Number(datos.pagina) || 1;
  estado.totalPaginas = Number(datos.totalPaginas) || 0;
  estado.total = Number(datos.total) || 0;

  const inicio = estado.total === 0 ? 0 : (estado.pagina - 1) * TAMANO_PAGINA + 1;
  const fin = estado.total === 0 ? 0 : Math.min(inicio + preparatorias.length - 1, estado.total);
  $("texto-paginacion").textContent = `${inicio} - ${fin} de ${estado.total}`;
  $("btn-pag-anterior").disabled = estado.cargando || estado.pagina <= 1;
  $("btn-pag-siguiente").disabled =
    estado.cargando ||
    estado.totalPaginas === 0 ||
    estado.pagina >= estado.totalPaginas;

  $("resumen-preparatorias").textContent =
    estado.total === 1
      ? "Mostrando 1 preparatoria registrada."
      : `Mostrando ${preparatorias.length} de ${estado.total} preparatorias registradas.`;

  if (preparatorias.length === 0) {
    const mensajeVacio = estado.busqueda
      ? "No se encontraron preparatorias que coincidan con tu búsqueda."
      : "Aún no hay preparatorias registradas.";
    contenedor.replaceChildren(
      crearNodo("div", { clase: "estado-vacio-conocimiento" }, [
        crearNodo("p", { texto: mensajeVacio }),
      ])
    );
    return;
  }

  const tarjetas = preparatorias.map((prepa) => {
    const totalAspirantes = Number(prepa.numeroAspirantes) || 0;

    const btnEditar = crearNodo(
      "button",
      {
        clase: "btn-doc-prepa",
        atributos: {
          type: "button",
          title: `Editar ficha y logotipo de ${prepa.alias}`,
          "aria-label": `Editar ${prepa.alias}`,
          "data-editar-preparatoria": prepa.id,
        },
      },
      [
        crearSvg([
          { d: "M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" },
          { d: "M14 3v5h5" },
          { d: "M9 13h6" },
          { d: "M9 17h6" },
        ]),
      ]
    );
    btnEditar.addEventListener("click", () => abrirModalEdicion(prepa.id));

    return crearNodo("article", { clase: "tarjeta-preparatoria" }, [
      crearNodo("div", { clase: "identidad-prepa" }, [
        construirMiniaturaTarjeta(prepa),
        crearNodo("div", { clase: "titulos-tarjeta-prepa" }, [
          crearNodo("h3", {
            texto: prepa.alias,
            atributos: { title: prepa.alias },
          }),
          crearNodo("p", {
            clase: "nombre-completo-prepa",
            texto: prepa.nombreCompleto,
            atributos: { title: prepa.nombreCompleto },
          }),
          crearNodo("p", { clase: "conteo-aspirantes-prepa" }, [
            document.createTextNode("Num. Aspirantes"),
            crearNodo("strong", { texto: String(totalAspirantes) }),
          ]),
        ]),
      ]),
      crearNodo("div", { clase: "pie-tarjeta-prepa" }, [
        crearNodo("div", { clase: "ubicacion-prepa" }, [
          crearNodo("p", { clase: "fila-dato-prepa" }, [
            crearSvg([
              { d: "M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10z" },
              { tag: "circle", cx: 12, cy: 11, r: 2.2 },
            ]),
            crearNodo("span", {
              texto: prepa.direccion || "Sin dirección capturada",
            }),
          ]),
          crearNodo("p", { clase: "fila-dato-prepa" }, [
            crearSvg([
              { tag: "rect", x: 3, y: 7, width: 18, height: 13, rx: 2 },
              { d: "M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" },
            ]),
            crearNodo("span", {
              clase: "texto-cct-prepa",
              texto: prepa.cct || "Sin CCT",
            }),
          ]),
        ]),
        btnEditar,
      ]),
    ]);
  });

  contenedor.replaceChildren(...tarjetas);
}

async function cargarPreparatorias() {
  estado.cargando = true;
  $("btn-pag-anterior").disabled = true;
  $("btn-pag-siguiente").disabled = true;

  const contenedor = $("lista-preparatorias");
  if (contenedor.children.length === 0) {
    contenedor.replaceChildren(
      crearNodo("div", { clase: "estado-vacio-conocimiento" }, [
        crearNodo("p", { texto: "Cargando preparatorias…" }),
      ])
    );
  }

  try {
    const params = new URLSearchParams({
      pagina: String(estado.pagina),
      tamano: String(TAMANO_PAGINA),
      ordenarPor: estado.ordenarPor,
      ordenDireccion: estado.ordenarPor === "numeroAspirantes" ? "DESC" : "ASC",
    });
    if (estado.busqueda) {
      params.set("busqueda", estado.busqueda);
    }

    const datos = await solicitarJson(
      `/api/v1/conocimiento/preparatorias?${params.toString()}`
    );
    estado.cargando = false;
    renderizarListado(datos);
  } catch (error) {
    estado.cargando = false;
    mostrarEstadoGeneral(error.message, "error");
    contenedor.replaceChildren(
      crearNodo("div", { clase: "estado-vacio-conocimiento" }, [
        crearNodo("p", {
          texto: "No fue posible cargar el catálogo de preparatorias.",
        }),
      ])
    );
  }
}

function abrirModalBase(titulo) {
  estado.ultimoFoco = document.activeElement;
  limpiarErroresFormulario();
  $("titulo-modal-preparatoria").textContent = titulo;
  $("capa-modal-preparatoria").hidden = false;
  $("campo-alias").focus();
}

function cerrarModal() {
  liberarPreviewTemporal();
  estado.editandoId = null;
  estado.logoActualExistente = false;
  estado.archivoLogoPendiente = null;
  estado.quitarLogoSolicitado = false;
  $("campo-logo-archivo").value = "";
  $("capa-modal-preparatoria").hidden = true;
  limpiarErroresFormulario();
  if (estado.ultimoFoco instanceof HTMLElement) {
    estado.ultimoFoco.focus();
  }
}

function abrirModalAlta() {
  liberarPreviewTemporal();
  estado.editandoId = null;
  estado.logoActualExistente = false;
  estado.archivoLogoPendiente = null;
  estado.quitarLogoSolicitado = false;

  $("form-preparatoria").reset();
  $("campo-logo-archivo").value = "";
  $("grupo-aspirantes-lectura").hidden = true;
  $("campo-numero-aspirantes").value = "0";
  $("btn-quitar-logo").hidden = true;
  $("estado-archivo-logo").textContent = "Sin logotipo seleccionado.";
  actualizarVistaPreviaLogo({ urlImagen: null, alias: "PR" });
  editorDocsTramites?.cargar({ documentos: [], tramites: [] });
  abrirModalBase("Agregar preparatoria");
}

async function abrirModalEdicion(id) {
  liberarPreviewTemporal();
  limpiarErroresFormulario();
  mostrarEstadoGeneral();

  try {
    const { preparatoria, tiposDocumento } = await solicitarJson(
      `/api/v1/conocimiento/preparatorias/${encodeURIComponent(id)}`
    );
    if (Array.isArray(tiposDocumento) && tiposDocumento.length > 0) {
      editorDocsTramites?.establecerTiposDocumento(tiposDocumento);
    }
    editorDocsTramites?.cargar({
      documentos: preparatoria.documentos || [],
      tramites: preparatoria.tramites || [],
    });

    estado.editandoId = preparatoria.id;
    estado.logoActualExistente = Boolean(preparatoria.logo?.ruta);
    estado.archivoLogoPendiente = null;
    estado.quitarLogoSolicitado = false;

    $("campo-alias").value = preparatoria.alias || "";
    $("campo-nombre-completo").value = preparatoria.nombreCompleto || "";
    $("campo-cct").value = preparatoria.cct || "";
    $("campo-direccion").value = preparatoria.direccion || "";
    $("campo-info-adicional").value = preparatoria.informacionAdicional || "";
    $("campo-logo-archivo").value = "";

    $("grupo-aspirantes-lectura").hidden = false;
    $("campo-numero-aspirantes").value = String(
      Number(preparatoria.numeroAspirantes) || 0
    );

    if (estado.logoActualExistente) {
      const urlLogo =
        `/api/v1/conocimiento/preparatorias/${encodeURIComponent(preparatoria.id)}/logo` +
        `?v=${encodeURIComponent(preparatoria.logo.ruta)}`;
      actualizarVistaPreviaLogo({
        urlImagen: urlLogo,
        alias: preparatoria.alias,
      });
      $("btn-quitar-logo").hidden = false;
      $("estado-archivo-logo").textContent = "Logotipo actual guardado.";
    } else {
      actualizarVistaPreviaLogo({
        urlImagen: null,
        alias: preparatoria.alias,
      });
      $("btn-quitar-logo").hidden = true;
      $("estado-archivo-logo").textContent = "Sin logotipo guardado.";
    }

    abrirModalBase(`Editar preparatoria · ${preparatoria.alias}`);
  } catch (error) {
    mostrarEstadoGeneral(error.message, "error");
  }
}

function manejarCambioArchivoLogo(evento) {
  mostrarErrorCampo("error-campo-logo", "");
  const archivo = evento.target.files?.[0] || null;
  if (!archivo) {
    return;
  }

  const validacion = validarArchivoLogoCliente(archivo);
  if (!validacion.valido) {
    mostrarErrorCampo("error-campo-logo", validacion.mensaje);
    evento.target.value = "";
    estado.archivoLogoPendiente = null;
    return;
  }

  liberarPreviewTemporal();
  estado.archivoLogoPendiente = archivo;
  estado.quitarLogoSolicitado = false;
  estado.urlPreviewTemporal = URL.createObjectURL(archivo);
  actualizarVistaPreviaLogo({
    urlImagen: estado.urlPreviewTemporal,
    alias: $("campo-alias").value,
  });
  $("btn-quitar-logo").hidden = false;
  $("estado-archivo-logo").textContent =
    `Archivo listo para guardar: ${archivo.name}`;
}

function manejarQuitarLogo() {
  liberarPreviewTemporal();
  mostrarErrorCampo("error-campo-logo", "");
  $("campo-logo-archivo").value = "";
  estado.archivoLogoPendiente = null;
  estado.quitarLogoSolicitado = estado.logoActualExistente;
  actualizarVistaPreviaLogo({
    urlImagen: null,
    alias: $("campo-alias").value,
  });
  $("btn-quitar-logo").hidden = true;
  $("estado-archivo-logo").textContent = estado.logoActualExistente
    ? "El logotipo actual se eliminará al guardar cambios."
    : "Sin logotipo seleccionado.";
}

async function manejarGuardarPreparatoria(evento) {
  evento.preventDefault();
  if (estado.guardando) return;
  limpiarErroresFormulario();

  const cctNormalizada = normalizarCctCliente($("campo-cct").value);
  $("campo-cct").value = cctNormalizada;

  const validacion = validarFormularioPreparatoria({
    alias: $("campo-alias").value,
    nombreCompleto: $("campo-nombre-completo").value,
    cct: cctNormalizada,
    direccion: $("campo-direccion").value,
    informacionAdicional: $("campo-info-adicional").value,
  });

  const resultadoEditor = editorDocsTramites
    ? editorDocsTramites.obtenerYValidar()
    : { valido: true, documentos: [], tramites: [] };

  if (!validacion.valido || !resultadoEditor.valido) {
    mostrarErrorCampo("error-campo-alias", validacion.errores.alias);
    mostrarErrorCampo("error-campo-nombre", validacion.errores.nombreCompleto);
    mostrarErrorCampo("error-campo-cct", validacion.errores.cct);
    return;
  }

  const cuerpoPreparatoria = {
    ...validacion.datos,
    documentos: resultadoEditor.documentos,
  };

  estado.guardando = true;
  const botonGuardar = $("guardar-preparatoria");
  const textoOriginal = botonGuardar.textContent;
  botonGuardar.disabled = true;
  botonGuardar.textContent = "Guardando…";

  const eraEdicion = Boolean(estado.editandoId);
  try {
    let respuestaPrep;
    if (eraEdicion) {
      respuestaPrep = await solicitarJson(
        `/api/v1/conocimiento/preparatorias/${encodeURIComponent(estado.editandoId)}`,
        {
          method: "PUT",
          body: JSON.stringify(cuerpoPreparatoria),
        }
      );
    } else {
      respuestaPrep = await solicitarJson(
        "/api/v1/conocimiento/preparatorias",
        {
          method: "POST",
          body: JSON.stringify(cuerpoPreparatoria),
        }
      );
    }

    const preparatoriaId = respuestaPrep.preparatoria?.id || estado.editandoId;
    // Si recién se creó la ficha, conservar su ID por si falla la subida de logo.
    if (!eraEdicion && preparatoriaId) {
      estado.editandoId = preparatoriaId;
    }

    if (preparatoriaId) {
      await solicitarJson(
        `/api/v1/conocimiento/preparatorias/${encodeURIComponent(preparatoriaId)}/tramites`,
        {
          method: "PUT",
          body: JSON.stringify({ tramites: resultadoEditor.tramites }),
        }
      );
    }

    if (estado.archivoLogoPendiente && preparatoriaId) {
      await subirLogoBinario(preparatoriaId, estado.archivoLogoPendiente);
    } else if (eraEdicion && estado.quitarLogoSolicitado && preparatoriaId) {
      await solicitarJson(
        `/api/v1/conocimiento/preparatorias/${encodeURIComponent(preparatoriaId)}/logo`,
        { method: "DELETE" }
      );
    }

    cerrarModal();
    mostrarEstadoGeneral(
      eraEdicion
        ? "Preparatoria actualizada correctamente."
        : "Preparatoria registrada correctamente.",
      "exito"
    );
    mostrarAvisoMensajesHu8(respuestaPrep?.mensajesHu8);
    await cargarPreparatorias();
  } catch (error) {
    const aviso = $("error-modal-preparatoria");
    aviso.textContent = error.message;
    aviso.hidden = false;

    if (error.errores) {
      mostrarErrorCampo("error-campo-alias", error.errores.alias);
      mostrarErrorCampo("error-campo-nombre", error.errores.nombreCompleto);
      mostrarErrorCampo("error-campo-cct", error.errores.cct);
    }
    if (error.codigo?.includes("LOGO") || error.codigo?.includes("ARCHIVO")) {
      mostrarErrorCampo("error-campo-logo", error.message);
    }
  } finally {
    estado.guardando = false;
    botonGuardar.disabled = false;
    botonGuardar.textContent = textoOriginal;
  }
}

function seleccionarPestana(nombre) {
  const esPrepa = nombre === "preparatorias";
  $("tab-preparatorias").classList.toggle("activo", esPrepa);
  $("tab-preparatorias").setAttribute("aria-selected", String(esPrepa));
  $("tab-faq").classList.toggle("activo", !esPrepa);
  $("tab-faq").setAttribute("aria-selected", String(!esPrepa));
  $("panel-preparatorias").hidden = !esPrepa;
  $("panel-faq").hidden = esPrepa;
}

function configurarEventos() {
  $("tab-preparatorias").addEventListener("click", () =>
    seleccionarPestana("preparatorias")
  );
  $("tab-faq").addEventListener("click", () => seleccionarPestana("faq"));

  $("ordenar-preparatorias").addEventListener("change", (evento) => {
    estado.ordenarPor = evento.target.value || "alias";
    estado.pagina = 1;
    cargarPreparatorias();
  });

  $("buscar-preparatoria").addEventListener("input", (evento) => {
    window.clearTimeout(estado.temporizadorBusqueda);
    const termino = evento.target.value.trim();
    estado.temporizadorBusqueda = window.setTimeout(() => {
      estado.busqueda = termino;
      estado.pagina = 1;
      cargarPreparatorias();
    }, 220);
  });

  $("btn-pag-anterior").addEventListener("click", () => {
    if (estado.pagina <= 1 || estado.cargando) return;
    estado.pagina -= 1;
    cargarPreparatorias();
  });

  $("btn-pag-siguiente").addEventListener("click", () => {
    if (estado.pagina >= estado.totalPaginas || estado.cargando) return;
    estado.pagina += 1;
    cargarPreparatorias();
  });

  $("btn-nueva-preparatoria").addEventListener("click", abrirModalAlta);
  $("cerrar-modal-preparatoria").addEventListener("click", cerrarModal);
  $("cancelar-modal-preparatoria").addEventListener("click", cerrarModal);
  $("capa-modal-preparatoria").addEventListener("click", (evento) => {
    if (evento.target === $("capa-modal-preparatoria")) {
      cerrarModal();
    }
  });
  document.addEventListener("keydown", (evento) => {
    if (evento.key === "Escape" && !$("capa-modal-preparatoria").hidden) {
      cerrarModal();
    }
  });

  $("campo-alias").addEventListener("input", (evento) => {
    if (!estado.archivoLogoPendiente && !estado.logoActualExistente) {
      actualizarVistaPreviaLogo({ urlImagen: null, alias: evento.target.value });
    }
  });
  $("campo-cct").addEventListener("blur", (evento) => {
    evento.target.value = normalizarCctCliente(evento.target.value);
  });
  $("campo-logo-archivo").addEventListener("change", manejarCambioArchivoLogo);
  $("btn-quitar-logo").addEventListener("click", manejarQuitarLogo);
  $("form-preparatoria").addEventListener("submit", manejarGuardarPreparatoria);

  $("cerrar-sesion").addEventListener("click", async () => {
    $("cerrar-sesion").disabled = true;
    try {
      await solicitarJson("/api/v1/auth/logout", { method: "POST" });
      window.location.replace("/");
    } catch {
      $("cerrar-sesion").disabled = false;
      mostrarEstadoGeneral("No se pudo cerrar sesión.", "error");
    }
  });
}

async function iniciar() {
  try {
    const { usuario } = await solicitarJson("/api/v1/auth/session");
    if (usuario?.rol !== "administrador") {
      window.location.replace("/app");
      return;
    }
    $("nombre-usuario").textContent = usuario.nombreCompleto;
    $("avatar-usuario").textContent = inicialesUsuario(usuario.nombreCompleto);
  } catch (error) {
    mostrarEstadoGeneral(
      error.message || "No se pudo validar la sesión.",
      "error"
    );
    return;
  }

  editorDocsTramites = crearEditorDocumentosTramites({
    contenedorDocumentos: $("editor-documentos-lista"),
    contenedorTramites: $("editor-tramites-lista"),
    botonAgregarTramite: $("btn-agregar-tramite"),
    errorDocumentos: $("error-seccion-documentos"),
    errorTramites: $("error-seccion-tramites"),
  });
  try {
    const { tiposDocumento } = await solicitarJson(
      "/api/v1/conocimiento/tipos-documento"
    );
    editorDocsTramites.establecerTiposDocumento(tiposDocumento || []);
  } catch (error) {
    mostrarEstadoGeneral(error.message, "error");
  }

  configurarEventos();
  inicializarBannerHu8({
    alError: (mensaje) => mostrarEstadoGeneral(mensaje, "error"),
  });
  await cargarPreparatorias();
}

iniciar();
