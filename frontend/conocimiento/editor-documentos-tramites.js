/**
 * Editor de documentos del catálogo común fijo y trámites hijos por preparatoria (EQ-156 / HU10-11).
 * Construye el DOM solo con createElement y textContent para evitar inyección de datos dinámicos.
 */
import {
  moverTramiteEnLista,
  validarDocumentosPreparatoriaCliente,
  validarTramitesPreparatoriaCliente,
} from "./validaciones.js";

function crearEl(etiqueta, opciones = {}, hijos = []) {
  const el = document.createElement(etiqueta);
  if (opciones.clase) el.className = opciones.clase;
  if (opciones.texto !== undefined) el.textContent = opciones.texto;
  if (opciones.atributos) {
    for (const [clave, valor] of Object.entries(opciones.atributos)) {
      if (valor !== undefined && valor !== null) {
        el.setAttribute(clave, String(valor));
      }
    }
  }
  for (const hijo of hijos) {
    el.append(hijo);
  }
  return el;
}

/**
 * Crea la instancia del sub-editor de documentos y trámites dentro del formulario de preparatoria.
 * @param {Object} opciones
 * @param {HTMLElement} opciones.contenedorDocumentos
 * @param {HTMLElement} opciones.contenedorTramites
 * @param {HTMLButtonElement} opciones.botonAgregarTramite
 * @param {HTMLElement} [opciones.errorDocumentos]
 * @param {HTMLElement} [opciones.errorTramites]
 */
export function crearEditorDocumentosTramites({
  contenedorDocumentos,
  contenedorTramites,
  botonAgregarTramite,
  errorDocumentos = null,
  errorTramites = null,
}) {
  let tiposDocumento = [];
  let estadosDocumentos = new Map();
  let tramites = [];

  function limpiarErrores() {
    if (errorDocumentos) {
      errorDocumentos.textContent = "";
      errorDocumentos.hidden = true;
    }
    if (errorTramites) {
      errorTramites.textContent = "";
      errorTramites.hidden = true;
    }
  }

  function inicializarMapaDocumentos(documentosActuales = []) {
    const mapaActual = new Map(
      (Array.isArray(documentosActuales) ? documentosActuales : []).map((d) => [
        String(d.tipoDocumentoId),
        d,
      ])
    );

    estadosDocumentos = new Map();
    for (const tipo of tiposDocumento) {
      const existente = mapaActual.get(String(tipo.id));
      estadosDocumentos.set(String(tipo.id), {
        tipoDocumentoId: String(tipo.id),
        tipoDocumentoNombre: tipo.nombre,
        activo: Boolean(existente),
        instrucciones: existente?.instrucciones || "",
        areaResponsable: existente?.areaResponsable || "",
        requisitos: existente?.requisitos || "",
        enlacePortal: existente?.enlacePortal || "",
      });
    }
  }

  function renderizarDocumentos() {
    if (!contenedorDocumentos) return;

    if (tiposDocumento.length === 0) {
      contenedorDocumentos.replaceChildren(
        crearEl("p", {
          clase: "ayuda-campo",
          texto: "No hay tipos de documento disponibles en el catálogo común.",
        })
      );
      return;
    }

    const tarjetas = tiposDocumento.map((tipo) => {
      const clave = String(tipo.id);
      const doc = estadosDocumentos.get(clave) || {
        tipoDocumentoId: clave,
        tipoDocumentoNombre: tipo.nombre,
        activo: false,
        instrucciones: "",
        areaResponsable: "",
        requisitos: "",
        enlacePortal: "",
      };
      estadosDocumentos.set(clave, doc);

      const checkbox = crearEl("input", {
        atributos: {
          type: "checkbox",
          id: `doc-activo-${clave}`,
          "data-doc-activo": clave,
        },
      });
      checkbox.checked = Boolean(doc.activo);

      const botonQuitar = crearEl("button", {
        clase: "btn-secundario-conocimiento btn-compacto",
        texto: "Quitar configuración",
        atributos: {
          type: "button",
          "data-doc-quitar": clave,
        },
      });
      botonQuitar.hidden = !doc.activo;

      const cuerpoCampos = crearEl("div", { clase: "campos-subtarjeta" });
      cuerpoCampos.hidden = !doc.activo;

      const inputInstrucciones = crearEl("textarea", {
        atributos: {
          id: `doc-instrucciones-${clave}`,
          rows: "2",
          placeholder: "Pasos y ventanilla para tramitar este documento",
          "data-doc-instrucciones": clave,
        },
      });
      inputInstrucciones.value = doc.instrucciones;
      inputInstrucciones.addEventListener("input", (e) => {
        doc.instrucciones = e.target.value;
      });

      const inputArea = crearEl("input", {
        atributos: {
          id: `doc-area-${clave}`,
          type: "text",
          maxlength: "150",
          placeholder: "Ej. Control Escolar",
          "data-doc-area": clave,
        },
      });
      inputArea.value = doc.areaResponsable;
      inputArea.addEventListener("input", (e) => {
        doc.areaResponsable = e.target.value;
      });

      const inputRequisitos = crearEl("input", {
        atributos: {
          id: `doc-requisitos-${clave}`,
          type: "text",
          placeholder: "Ej. Credencial vigente y comprobante",
          "data-doc-requisitos": clave,
        },
      });
      inputRequisitos.value = doc.requisitos;
      inputRequisitos.addEventListener("input", (e) => {
        doc.requisitos = e.target.value;
      });

      const inputPortal = crearEl("input", {
        atributos: {
          id: `doc-portal-${clave}`,
          type: "url",
          maxlength: "300",
          placeholder: "https://...",
          "data-doc-portal": clave,
        },
      });
      inputPortal.value = doc.enlacePortal;
      inputPortal.addEventListener("input", (e) => {
        doc.enlacePortal = e.target.value;
      });

      cuerpoCampos.append(
        crearEl("div", { clase: "grupo-campo-conocimiento" }, [
          crearEl("label", {
            texto: "Instrucciones de obtención *",
            atributos: { for: `doc-instrucciones-${clave}` },
          }),
          inputInstrucciones,
        ]),
        crearEl("div", { clase: "fila-dos-columnas" }, [
          crearEl("div", { clase: "grupo-campo-conocimiento" }, [
            crearEl("label", {
              texto: "Área responsable",
              atributos: { for: `doc-area-${clave}` },
            }),
            inputArea,
          ]),
          crearEl("div", { clase: "grupo-campo-conocimiento" }, [
            crearEl("label", {
              texto: "Enlace de portal",
              atributos: { for: `doc-portal-${clave}` },
            }),
            inputPortal,
          ]),
        ]),
        crearEl("div", { clase: "grupo-campo-conocimiento" }, [
          crearEl("label", {
            texto: "Requisitos",
            atributos: { for: `doc-requisitos-${clave}` },
          }),
          inputRequisitos,
        ])
      );

      checkbox.addEventListener("change", () => {
        doc.activo = checkbox.checked;
        cuerpoCampos.hidden = !doc.activo;
        botonQuitar.hidden = !doc.activo;
      });

      botonQuitar.addEventListener("click", () => {
        doc.activo = false;
        doc.instrucciones = "";
        doc.areaResponsable = "";
        doc.requisitos = "";
        doc.enlacePortal = "";
        renderizarDocumentos();
      });

      return crearEl("div", { clase: "subtarjeta-editor" }, [
        crearEl("div", { clase: "cabecera-subtarjeta" }, [
          crearEl("label", { clase: "interruptor-doc" }, [
            checkbox,
            crearEl("span", { texto: tipo.nombre }),
          ]),
          botonQuitar,
        ]),
        cuerpoCampos,
      ]);
    });

    contenedorDocumentos.replaceChildren(...tarjetas);
  }

  function renderizarTramites() {
    if (!contenedorTramites) return;

    if (tramites.length === 0) {
      contenedorTramites.replaceChildren(
        crearEl("p", {
          clase: "ayuda-campo sin-tramites-aviso",
          texto: "Sin trámites adicionales configurados para esta preparatoria.",
        })
      );
      return;
    }

    const filas = tramites.map((tramite, indice) => {
      const inputNombre = crearEl("input", {
        atributos: {
          id: `tramite-nombre-${indice}`,
          type: "text",
          maxlength: "150",
          placeholder: "Ej. Carta de buena conducta",
          "data-tramite-nombre": String(indice),
        },
      });
      inputNombre.value = tramite.nombre || "";
      inputNombre.addEventListener("input", (e) => {
        tramite.nombre = e.target.value;
      });

      const inputDesc = crearEl("textarea", {
        atributos: {
          id: `tramite-descripcion-${indice}`,
          rows: "2",
          placeholder: "Indicaciones del trámite en este plantel",
          "data-tramite-descripcion": String(indice),
        },
      });
      inputDesc.value = tramite.descripcion || "";
      inputDesc.addEventListener("input", (e) => {
        tramite.descripcion = e.target.value;
      });

      const btnSubir = crearEl("button", {
        clase: "btn-secundario-conocimiento btn-compacto",
        texto: "↑",
        atributos: {
          type: "button",
          title: "Subir trámite",
          "aria-label": `Subir trámite ${indice + 1}`,
          "data-tramite-subir": String(indice),
        },
      });
      btnSubir.disabled = indice === 0;
      btnSubir.addEventListener("click", () => {
        tramites = moverTramiteEnLista(tramites, indice, "subir");
        renderizarTramites();
      });

      const btnBajar = crearEl("button", {
        clase: "btn-secundario-conocimiento btn-compacto",
        texto: "↓",
        atributos: {
          type: "button",
          title: "Bajar trámite",
          "aria-label": `Bajar trámite ${indice + 1}`,
          "data-tramite-bajar": String(indice),
        },
      });
      btnBajar.disabled = indice === tramites.length - 1;
      btnBajar.addEventListener("click", () => {
        tramites = moverTramiteEnLista(tramites, indice, "bajar");
        renderizarTramites();
      });

      const btnEliminar = crearEl("button", {
        clase: "btn-peligro-conocimiento btn-compacto",
        texto: "Eliminar",
        atributos: {
          type: "button",
          "data-tramite-eliminar": String(indice),
        },
      });
      btnEliminar.addEventListener("click", () => {
        tramites.splice(indice, 1);
        tramites = tramites.map((item, idx) => ({ ...item, orden: idx + 1 }));
        renderizarTramites();
      });

      return crearEl("div", { clase: "subtarjeta-editor" }, [
        crearEl("div", { clase: "cabecera-subtarjeta" }, [
          crearEl("strong", {
            clase: "etiqueta-orden-tramite",
            texto: `Trámite #${indice + 1}`,
          }),
          crearEl("div", { clase: "acciones-orden-tramite" }, [
            btnSubir,
            btnBajar,
            btnEliminar,
          ]),
        ]),
        crearEl("div", { clase: "campos-subtarjeta" }, [
          crearEl("div", { clase: "grupo-campo-conocimiento" }, [
            crearEl("label", {
              texto: "Nombre del trámite *",
              atributos: { for: `tramite-nombre-${indice}` },
            }),
            inputNombre,
          ]),
          crearEl("div", { clase: "grupo-campo-conocimiento" }, [
            crearEl("label", {
              texto: "Descripción *",
              atributos: { for: `tramite-descripcion-${indice}` },
            }),
            inputDesc,
          ]),
        ]),
      ]);
    });

    contenedorTramites.replaceChildren(...filas);
  }

  if (botonAgregarTramite) {
    botonAgregarTramite.addEventListener("click", () => {
      limpiarErrores();
      tramites.push({
        nombre: "",
        descripcion: "",
        orden: tramites.length + 1,
      });
      renderizarTramites();
      const ultimoNombre = contenedorTramites?.querySelector(
        `[data-tramite-nombre="${tramites.length - 1}"]`
      );
      if (ultimoNombre instanceof HTMLElement) {
        ultimoNombre.focus();
      }
    });
  }

  return {
    establecerTiposDocumento(lista = []) {
      tiposDocumento = Array.isArray(lista) ? [...lista] : [];
      inicializarMapaDocumentos([]);
      renderizarDocumentos();
    },

    cargar({ documentos = [], tramites: tramitesIniciales = [] } = {}) {
      limpiarErrores();
      inicializarMapaDocumentos(documentos);
      tramites = (Array.isArray(tramitesIniciales) ? tramitesIniciales : [])
        .map((t, idx) => ({
          ...(t.id ? { id: String(t.id) } : {}),
          nombre: t.nombre || "",
          descripcion: t.descripcion || "",
          orden: Number(t.orden) || idx + 1,
        }))
        .sort((a, b) => a.orden - b.orden);
      renderizarDocumentos();
      renderizarTramites();
    },

    limpiarErrores,

    obtenerYValidar() {
      limpiarErrores();

      const listaDocumentos = [...estadosDocumentos.values()];
      const resDocs = validarDocumentosPreparatoriaCliente(
        listaDocumentos,
        tiposDocumento
      );
      if (!resDocs.valido && errorDocumentos) {
        errorDocumentos.textContent = resDocs.mensaje;
        errorDocumentos.hidden = false;
      }

      const resTramites = validarTramitesPreparatoriaCliente(tramites);
      if (!resTramites.valido && errorTramites) {
        errorTramites.textContent = resTramites.mensaje;
        errorTramites.hidden = false;
      }

      return {
        valido: resDocs.valido && resTramites.valido,
        documentos: resDocs.datos,
        tramites: resTramites.datos,
      };
    },
  };
}
