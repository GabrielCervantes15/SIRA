/**
 * Servicio de Aplicación: Sincronizador idempotente HU 10 -> Catálogo HU 8 (EQ-153 / HU10-8).
 *
 * Respeta estrictamente la propiedad de esquemas (ADR-001): `Conocimiento` solo invoca
 * la interfaz interna `sincronizacionCatalogo` expuesta por `moduloCatalogoMensajes`.
 */
import {
  ENLACE_CATALOGO_HU8,
  construirMensajeHu8DesdeDocumento,
  construirMensajeHu8DesdeFaq,
  generarIdMensajeHu8Documento,
  generarIdMensajeHu8Faq,
} from "../dominio/generador-mensajes-hu8.js";

function crearResumen({ creados = 0, actualizados = 0, desactivados = 0, ids = [] } = {}) {
  return {
    creados,
    actualizados,
    desactivados,
    ids: [...new Set(ids)],
    enlaceCatalogo: ENLACE_CATALOGO_HU8,
  };
}

function combinarResumenes(resumenes = []) {
  let creados = 0;
  let actualizados = 0;
  let desactivados = 0;
  const ids = [];
  for (const r of resumenes) {
    if (!r) continue;
    creados += Number(r.creados ?? 0);
    actualizados += Number(r.actualizados ?? 0);
    desactivados += Number(r.desactivados ?? 0);
    for (const id of r.ids ?? []) ids.push(id);
  }
  return crearResumen({ creados, actualizados, desactivados, ids });
}

/**
 * @param {Object} dependencias
 * @param {Object} dependencias.repositorio - `IRepositorioConocimiento`
 * @param {{ guardarMensajeGenerado: Function, desactivarMensajeGenerado: Function }|null} [dependencias.sincronizacionCatalogo]
 */
export function crearSincronizadorHu8({ repositorio, sincronizacionCatalogo = null }) {
  async function resolverNombreCategoria(categoriaId, nombreSugerido = null) {
    if (nombreSugerido && String(nombreSugerido).trim()) return String(nombreSugerido).trim();
    if (!categoriaId) return "Preguntas frecuentes";
    const cat = await repositorio.obtenerCategoriaFaqPorId(categoriaId);
    return cat?.nombre ?? "Preguntas frecuentes";
  }

  /**
   * Genera/actualiza el mensaje de una FAQ en HU 8 y persiste `llaveHu8` + `mensajeHu8Id` en Conocimiento.
   */
  async function sincronizarFaq(faq, { categoriaNombre = null } = {}) {
    const nombreCat = await resolverNombreCategoria(faq.categoriaId, categoriaNombre);
    const { id, llaveHu8, mensajeCatalogo } = construirMensajeHu8DesdeFaq(faq, {
      categoriaNombre: nombreCat,
    });

    let faqActualizada = faq;
    if (faq.llaveHu8 !== llaveHu8 || faq.mensajeHu8Id !== id) {
      const guardada = await repositorio.actualizarPreguntaFaq(faq.id, {
        llaveHu8,
        mensajeHu8Id: id,
      });
      if (guardada) faqActualizada = guardada;
    }

    if (!sincronizacionCatalogo?.guardarMensajeGenerado) {
      return {
        faq: faqActualizada,
        resumen: crearResumen({ ids: [id] }),
      };
    }

    const { accion } = await sincronizacionCatalogo.guardarMensajeGenerado(mensajeCatalogo);
    return {
      faq: faqActualizada,
      resumen: crearResumen({
        creados: accion === "CREADO" ? 1 : 0,
        actualizados: accion === "ACTUALIZADO" ? 1 : 0,
        ids: [id],
      }),
    };
  }

  /**
   * Desactiva en HU 8 el mensaje correspondiente a una FAQ eliminada.
   */
  async function desactivarFaq(faq) {
    const id = generarIdMensajeHu8Faq(faq);
    if (!sincronizacionCatalogo?.desactivarMensajeGenerado) {
      return crearResumen();
    }
    const { accion } = await sincronizacionCatalogo.desactivarMensajeGenerado(id);
    return crearResumen({
      desactivados: accion === "DESACTIVADO" ? 1 : 0,
      ids: accion === "DESACTIVADO" ? [id] : [],
    });
  }

  /**
   * Sincroniza los documentos con instrucciones de una preparatoria y desactiva los retirados ( o todos si está inactiva).
   */
  async function sincronizarPreparatoria(
    preparatoria,
    { tiposDocumento = null, documentos = null, documentosAnteriores = [] } = {}
  ) {
    if (!sincronizacionCatalogo?.guardarMensajeGenerado) {
      return crearResumen();
    }

    const [tipos, docsActuales] = await Promise.all([
      tiposDocumento
        ? Promise.resolve(tiposDocumento)
        : repositorio.listarTiposDocumento({ soloActivos: false }),
      documentos
        ? Promise.resolve(documentos)
        : repositorio.listarDocumentosDePreparatoria(preparatoria.id),
    ]);

    if (preparatoria.activo === false) {
      const todosADesactivar = [...documentosAnteriores, ...docsActuales];
      return desactivarPreparatoria(preparatoria, { documentos: todosADesactivar });
    }

    const mapaTipos = new Map(tipos.map((t) => [t.id, t.nombre]));
    const parciales = [];
    const tiposVigentesConInstrucciones = new Set();

    for (const doc of docsActuales) {
      if (!doc?.instrucciones || !String(doc.instrucciones).trim()) continue;
      tiposVigentesConInstrucciones.add(doc.tipoDocumentoId);
      const { id, mensajeCatalogo } = construirMensajeHu8DesdeDocumento(preparatoria, doc, {
        tipoDocumentoNombre: mapaTipos.get(doc.tipoDocumentoId),
      });
      const { accion } = await sincronizacionCatalogo.guardarMensajeGenerado(mensajeCatalogo);
      parciales.push(
        crearResumen({
          creados: accion === "CREADO" ? 1 : 0,
          actualizados: accion === "ACTUALIZADO" ? 1 : 0,
          ids: [id],
        })
      );
    }

    for (const docPrevio of documentosAnteriores) {
      if (tiposVigentesConInstrucciones.has(docPrevio.tipoDocumentoId)) continue;
      const idPrevio = generarIdMensajeHu8Documento(preparatoria.id, docPrevio.tipoDocumentoId);
      const { accion } = await sincronizacionCatalogo.desactivarMensajeGenerado(idPrevio);
      if (accion === "DESACTIVADO") {
        parciales.push(crearResumen({ desactivados: 1, ids: [idPrevio] }));
      }
    }

    return combinarResumenes(parciales);
  }

  /**
   * Desactiva todos los mensajes generados de una preparatoria eliminada o inactivada.
   */
  async function desactivarPreparatoria(preparatoria, { documentos = [] } = {}) {
    if (!sincronizacionCatalogo?.desactivarMensajeGenerado) {
      return crearResumen();
    }
    const vistos = new Set();
    const parciales = [];
    for (const doc of documentos) {
      const id = generarIdMensajeHu8Documento(preparatoria.id, doc.tipoDocumentoId);
      if (vistos.has(id)) continue;
      vistos.add(id);
      const { accion } = await sincronizacionCatalogo.desactivarMensajeGenerado(id);
      if (accion === "DESACTIVADO") {
        parciales.push(crearResumen({ desactivados: 1, ids: [id] }));
      }
    }
    return combinarResumenes(parciales);
  }

  /**
   * Regenera de forma 100% idempotente todos los mensajes de FAQ y documentos de preparatorias en HU 8.
   */
  async function regenerarTodo() {
    const [categorias, preguntas, tiposDocumento, preparatorias] = await Promise.all([
      repositorio.listarCategoriasFaq(),
      repositorio.listarPreguntasFaq(),
      repositorio.listarTiposDocumento({ soloActivos: false }),
      repositorio.listarPreparatorias({ soloActivas: false }),
    ]);

    const mapaCategorias = new Map(categorias.map((c) => [c.id, c.nombre]));
    const parciales = [];

    for (const faq of preguntas) {
      const { resumen } = await sincronizarFaq(faq, {
        categoriaNombre: mapaCategorias.get(faq.categoriaId) ?? "Preguntas frecuentes",
      });
      parciales.push(resumen);
    }

    for (const prep of preparatorias) {
      const docs = await repositorio.listarDocumentosDePreparatoria(prep.id);
      const resumen = await sincronizarPreparatoria(prep, {
        tiposDocumento,
        documentos: docs,
      });
      parciales.push(resumen);
    }

    const consolidado = combinarResumenes(parciales);
    return {
      regenerados: consolidado.creados + consolidado.actualizados,
      creados: consolidado.creados,
      actualizados: consolidado.actualizados,
      desactivados: consolidado.desactivados,
      total: consolidado.ids.length,
      ids: consolidado.ids,
      enlaceCatalogo: ENLACE_CATALOGO_HU8,
    };
  }

  // Hooks compatibles con los casos de uso de FAQ creados en EQ-152.
  async function alCrearCategoria(categoria) {
    const parciales = [];
    const preguntasActualizadas = [];
    for (const preg of categoria.preguntas ?? []) {
      const { faq, resumen } = await sincronizarFaq(preg, { categoriaNombre: categoria.nombre });
      preguntasActualizadas.push(faq);
      parciales.push(resumen);
    }
    return {
      preguntas: preguntasActualizadas,
      resumen: combinarResumenes(parciales),
    };
  }

  async function alActualizarCategoria(categoria, contexto = {}) {
    const parciales = [];
    for (const eliminada of contexto.preguntasEliminadas ?? []) {
      parciales.push(await desactivarFaq(eliminada));
    }
    const preguntasActualizadas = [];
    for (const preg of categoria.preguntas ?? []) {
      const { faq, resumen } = await sincronizarFaq(preg, { categoriaNombre: categoria.nombre });
      preguntasActualizadas.push(faq);
      parciales.push(resumen);
    }
    return {
      preguntas: preguntasActualizadas,
      resumen: combinarResumenes(parciales),
    };
  }

  async function alEliminarCategoria() {
    return crearResumen();
  }

  async function alCrearPregunta(pregunta) {
    return sincronizarFaq(pregunta);
  }

  async function alActualizarPregunta(pregunta) {
    return sincronizarFaq(pregunta);
  }

  async function alEliminarPregunta(pregunta) {
    return desactivarFaq(pregunta);
  }

  return Object.freeze({
    sincronizarFaq,
    desactivarFaq,
    sincronizarPreparatoria,
    desactivarPreparatoria,
    regenerarTodo,
    alCrearCategoria,
    alActualizarCategoria,
    alEliminarCategoria,
    alCrearPregunta,
    alActualizarPregunta,
    alEliminarPregunta,
  });
}
