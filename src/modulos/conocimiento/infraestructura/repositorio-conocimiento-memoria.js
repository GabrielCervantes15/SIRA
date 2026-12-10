/**
 * Adaptador en memoria para IRepositorioConocimiento (HU 10 · EQ-148).
 * Carga la semilla unificada de `datos-semilla/conocimiento.json` y replica
 * las restricciones de unicidad, integridad referencial y transaccionalidad
 * definidas en `docker/postgres/migrations/11_esquema_conocimiento.sql`.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ErrorConocimiento } from "../dominio/errores.js";
import {
  normalizarCct,
  normalizarTextoBusqueda,
  validarCategoriaFaq,
  validarDocumentoPreparatoria,
  validarPreguntaFaq,
  validarPreparatoria,
  validarTramitePreparatoria,
} from "../dominio/validaciones-conocimiento.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../../../..");

function cargarSemillaConocimiento() {
  try {
    const ruta = path.join(ROOT, "datos-semilla/conocimiento.json");
    return JSON.parse(readFileSync(ruta, "utf8"));
  } catch {
    return {
      tiposDocumento: [
        { id: "constancia-calificaciones", nombre: "Constancia de Calificaciones", orden: 1, activo: true },
        { id: "certificado", nombre: "Certificado", orden: 2, activo: true },
      ],
      preparatorias: [],
      documentos: [],
      tramites: [],
      categoriasFaq: [],
      preguntasFaq: [],
    };
  }
}

function ordenarPorOrdenYId(a, b) {
  return (a.orden ?? 1) - (b.orden ?? 1) || String(a.id).localeCompare(String(b.id));
}

export class RepositorioConocimientoMemoria {
  /**
   * @param {Object} [opciones]
   * @param {Object} [opciones.datosSemilla]
   * @param {() => Date|number} [opciones.reloj]
   */
  constructor(opciones = {}) {
    const semilla = opciones.datosSemilla ?? cargarSemillaConocimiento();
    this._reloj = opciones.reloj || (() => new Date());
    const ahora = this._ahoraIso();

    this.tiposDocumento = new Map();
    this.preparatorias = new Map();
    this.documentos = new Map();
    this.tramites = new Map();
    this.categoriasFaq = new Map();
    this.preguntasFaq = new Map();

    for (const tipo of semilla.tiposDocumento ?? []) {
      this.tiposDocumento.set(tipo.id, {
        id: String(tipo.id),
        nombre: String(tipo.nombre),
        orden: Number(tipo.orden ?? 1),
        activo: tipo.activo !== false,
      });
    }

    for (const prep of semilla.preparatorias ?? []) {
      this.preparatorias.set(prep.id, {
        id: String(prep.id),
        alias: String(prep.alias),
        nombreCompleto: String(prep.nombreCompleto),
        cct: normalizarCct(prep.cct),
        direccion: prep.direccion ?? null,
        logoRuta: prep.logoRuta ?? null,
        logoMime: prep.logoMime ?? null,
        informacionAdicional: prep.informacionAdicional ?? null,
        activo: prep.activo !== false,
        createdAt: prep.createdAt ?? ahora,
        updatedAt: prep.updatedAt ?? ahora,
      });
    }

    for (const doc of semilla.documentos ?? []) {
      this.documentos.set(doc.id, {
        id: String(doc.id),
        preparatoriaId: String(doc.preparatoriaId),
        tipoDocumentoId: String(doc.tipoDocumentoId),
        instrucciones: String(doc.instrucciones),
        areaResponsable: doc.areaResponsable ?? null,
        requisitos: doc.requisitos ?? null,
        enlacePortal: doc.enlacePortal ?? null,
        updatedAt: doc.updatedAt ?? ahora,
      });
    }

    for (const tram of semilla.tramites ?? []) {
      this.tramites.set(tram.id, {
        id: String(tram.id),
        preparatoriaId: String(tram.preparatoriaId),
        nombre: String(tram.nombre),
        descripcion: String(tram.descripcion),
        orden: Number(tram.orden ?? 1),
        createdAt: tram.createdAt ?? ahora,
        updatedAt: tram.updatedAt ?? ahora,
      });
    }

    for (const cat of semilla.categoriasFaq ?? []) {
      this.categoriasFaq.set(cat.id, {
        id: String(cat.id),
        nombre: String(cat.nombre),
        orden: Number(cat.orden ?? 1),
        createdAt: cat.createdAt ?? ahora,
        updatedAt: cat.updatedAt ?? ahora,
      });
    }

    for (const preg of semilla.preguntasFaq ?? []) {
      this.preguntasFaq.set(preg.id, {
        id: String(preg.id),
        categoriaId: String(preg.categoriaId),
        pregunta: String(preg.pregunta),
        respuesta: String(preg.respuesta),
        alcance: preg.alcance ?? "GENERAL",
        programaOProceso: preg.programaOProceso ?? null,
        llaveHu8: preg.llaveHu8 ?? null,
        mensajeHu8Id: preg.mensajeHu8Id ?? null,
        orden: Number(preg.orden ?? 1),
        createdAt: preg.createdAt ?? ahora,
        updatedAt: preg.updatedAt ?? ahora,
      });
    }

    this._cola = Promise.resolve();
    this._enTransaccion = false;
  }

  _ahoraIso() {
    const valor = this._reloj();
    return (valor instanceof Date ? valor : new Date(valor)).toISOString();
  }

  _verificarUnicidadPreparatoria({ alias, cct, excluirId = null }) {
    const aliasNorm = normalizarTextoBusqueda(alias);
    const cctNorm = normalizarCct(cct);

    for (const actual of this.preparatorias.values()) {
      if (excluirId && actual.id === excluirId) continue;

      if (cctNorm !== null && actual.cct !== null && normalizarCct(actual.cct) === cctNorm) {
        throw new ErrorConocimiento(
          409,
          "CCT_DUPLICADA",
          `Ya existe una preparatoria registrada con la CCT ${cctNorm}.`,
          { cct: "La CCT ya está registrada en otra preparatoria." }
        );
      }

      if (normalizarTextoBusqueda(actual.alias) === aliasNorm) {
        throw new ErrorConocimiento(
          409,
          "PREPARATORIA_DUPLICADA",
          `Ya existe una preparatoria registrada con el alias "${alias}".`,
          { alias: "Ya existe una preparatoria con ese alias." }
        );
      }
    }
  }

  _verificarUnicidadCategoriaFaq({ nombre, excluirId = null }) {
    const nombreNorm = normalizarTextoBusqueda(nombre);
    for (const actual of this.categoriasFaq.values()) {
      if (excluirId && actual.id === excluirId) continue;
      if (normalizarTextoBusqueda(actual.nombre) === nombreNorm) {
        throw new ErrorConocimiento(
          409,
          "CATEGORIA_FAQ_DUPLICADA",
          `Ya existe una categoría de preguntas frecuentes llamada "${nombre}".`,
          { nombre: "Ya existe una categoría con ese nombre." }
        );
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Preparatorias
  // ---------------------------------------------------------------------------

  async listarPreparatorias({ busqueda = "", soloActivas = false } = {}) {
    const termino = normalizarTextoBusqueda(busqueda);
    const resultados = [];

    for (const prep of this.preparatorias.values()) {
      if (soloActivas && !prep.activo) continue;
      if (termino) {
        const coincide =
          normalizarTextoBusqueda(prep.alias).includes(termino) ||
          normalizarTextoBusqueda(prep.nombreCompleto).includes(termino) ||
          normalizarTextoBusqueda(prep.cct).includes(termino);
        if (!coincide) continue;
      }
      resultados.push({ ...prep });
    }

    return resultados.sort((a, b) => a.alias.localeCompare(b.alias, "es"));
  }

  async obtenerPreparatoriaPorId(id) {
    const prep = this.preparatorias.get(String(id ?? "").trim());
    return prep ? { ...prep } : null;
  }

  async obtenerPreparatoriaPorNombre(nombre) {
    const objetivo = normalizarTextoBusqueda(nombre);
    if (!objetivo) return null;

    for (const prep of this.preparatorias.values()) {
      if (
        normalizarTextoBusqueda(prep.alias) === objetivo ||
        normalizarTextoBusqueda(prep.nombreCompleto) === objetivo
      ) {
        return { ...prep };
      }
    }
    return null;
  }

  async crearPreparatoria(datos) {
    const validada = validarPreparatoria(datos);
    this._verificarUnicidadPreparatoria({ alias: validada.alias, cct: validada.cct });

    const ahora = this._ahoraIso();
    const id =
      typeof datos?.id === "string" && datos.id.trim()
        ? datos.id.trim()
        : `prep-${randomUUID().slice(0, 8)}`;

    if (this.preparatorias.has(id)) {
      throw new ErrorConocimiento(
        409,
        "PREPARATORIA_DUPLICADA",
        `Ya existe una preparatoria con el identificador ${id}.`
      );
    }

    const registro = {
      id,
      ...validada,
      createdAt: ahora,
      updatedAt: ahora,
    };
    this.preparatorias.set(id, registro);
    return { ...registro };
  }

  async actualizarPreparatoria(id, datos = {}) {
    const idLimpio = String(id ?? "").trim();
    const actual = this.preparatorias.get(idLimpio);
    if (!actual) return null;

    const combinado = {
      alias: datos.alias !== undefined ? datos.alias : actual.alias,
      nombreCompleto: datos.nombreCompleto !== undefined ? datos.nombreCompleto : actual.nombreCompleto,
      cct: datos.cct !== undefined ? datos.cct : actual.cct,
      direccion: datos.direccion !== undefined ? datos.direccion : actual.direccion,
      logoRuta: datos.logoRuta !== undefined ? datos.logoRuta : actual.logoRuta,
      logoMime: datos.logoMime !== undefined ? datos.logoMime : actual.logoMime,
      informacionAdicional:
        datos.informacionAdicional !== undefined
          ? datos.informacionAdicional
          : actual.informacionAdicional,
      activo: datos.activo !== undefined ? datos.activo : actual.activo,
    };

    const validada = validarPreparatoria(combinado);
    this._verificarUnicidadPreparatoria({
      alias: validada.alias,
      cct: validada.cct,
      excluirId: idLimpio,
    });

    const actualizado = {
      ...actual,
      ...validada,
      updatedAt: this._ahoraIso(),
    };
    this.preparatorias.set(idLimpio, actualizado);
    return { ...actualizado };
  }

  async eliminarPreparatoria(id) {
    const idLimpio = String(id ?? "").trim();
    if (!this.preparatorias.has(idLimpio)) return false;

    this.preparatorias.delete(idLimpio);
    for (const [docId, doc] of this.documentos.entries()) {
      if (doc.preparatoriaId === idLimpio) this.documentos.delete(docId);
    }
    for (const [tramId, tram] of this.tramites.entries()) {
      if (tram.preparatoriaId === idLimpio) this.tramites.delete(tramId);
    }
    return true;
  }

  // ---------------------------------------------------------------------------
  // Tipos de documento (catálogo común fijo) y documentos por preparatoria
  // ---------------------------------------------------------------------------

  async listarTiposDocumento({ soloActivos = true } = {}) {
    return [...this.tiposDocumento.values()]
      .filter((t) => (!soloActivos ? true : t.activo))
      .sort(ordenarPorOrdenYId)
      .map((t) => ({ ...t }));
  }

  async listarDocumentosDePreparatoria(preparatoriaId) {
    const prepId = String(preparatoriaId ?? "").trim();
    const ordenTipo = (tipoId) => this.tiposDocumento.get(tipoId)?.orden ?? 999;

    return [...this.documentos.values()]
      .filter((d) => d.preparatoriaId === prepId)
      .sort((a, b) => ordenTipo(a.tipoDocumentoId) - ordenTipo(b.tipoDocumentoId) || a.id.localeCompare(b.id))
      .map((d) => ({ ...d }));
  }

  async guardarDocumentoDePreparatoria(preparatoriaId, datos) {
    const prepId = String(preparatoriaId ?? "").trim();
    if (!this.preparatorias.has(prepId)) {
      throw new ErrorConocimiento(
        404,
        "PREPARATORIA_NO_ENCONTRADA",
        "La preparatoria indicada no existe."
      );
    }

    const validado = validarDocumentoPreparatoria(datos);
    const tipo = this.tiposDocumento.get(validado.tipoDocumentoId);
    if (!tipo || !tipo.activo) {
      throw new ErrorConocimiento(
        400,
        "TIPO_DOCUMENTO_INVALIDO",
        "El tipo de documento no pertenece al catálogo común permitido.",
        { tipoDocumentoId: "Tipo de documento no reconocido en el catálogo fijo." }
      );
    }

    const ahora = this._ahoraIso();
    let existente = null;
    for (const doc of this.documentos.values()) {
      if (doc.preparatoriaId === prepId && doc.tipoDocumentoId === validado.tipoDocumentoId) {
        existente = doc;
        break;
      }
    }

    if (existente) {
      const actualizado = {
        ...existente,
        ...validado,
        updatedAt: ahora,
      };
      this.documentos.set(existente.id, actualizado);
      return { ...actualizado };
    }

    const id =
      typeof datos?.id === "string" && datos.id.trim()
        ? datos.id.trim()
        : `doc-${randomUUID().slice(0, 8)}`;

    const creado = {
      id,
      preparatoriaId: prepId,
      ...validado,
      updatedAt: ahora,
    };
    this.documentos.set(id, creado);
    return { ...creado };
  }

  async eliminarDocumentoDePreparatoria(preparatoriaId, tipoDocumentoId) {
    const prepId = String(preparatoriaId ?? "").trim();
    const tipoId = String(tipoDocumentoId ?? "").trim();

    for (const [docId, doc] of this.documentos.entries()) {
      if (doc.preparatoriaId === prepId && doc.tipoDocumentoId === tipoId) {
        this.documentos.delete(docId);
        return true;
      }
    }
    return false;
  }

  // ---------------------------------------------------------------------------
  // Trámites por preparatoria (lista hija independiente)
  // ---------------------------------------------------------------------------

  async listarTramitesDePreparatoria(preparatoriaId) {
    const prepId = String(preparatoriaId ?? "").trim();
    return [...this.tramites.values()]
      .filter((t) => t.preparatoriaId === prepId)
      .sort(ordenarPorOrdenYId)
      .map((t) => ({ ...t }));
  }

  async crearTramiteDePreparatoria(preparatoriaId, datos) {
    const prepId = String(preparatoriaId ?? "").trim();
    if (!this.preparatorias.has(prepId)) {
      throw new ErrorConocimiento(
        404,
        "PREPARATORIA_NO_ENCONTRADA",
        "La preparatoria indicada no existe."
      );
    }

    const validado = validarTramitePreparatoria(datos);
    const ahora = this._ahoraIso();
    const id =
      typeof datos?.id === "string" && datos.id.trim()
        ? datos.id.trim()
        : `tram-${randomUUID().slice(0, 8)}`;

    const creado = {
      id,
      preparatoriaId: prepId,
      ...validado,
      createdAt: ahora,
      updatedAt: ahora,
    };
    this.tramites.set(id, creado);
    return { ...creado };
  }

  async actualizarTramiteDePreparatoria(preparatoriaId, tramiteId, datos = {}) {
    const prepId = String(preparatoriaId ?? "").trim();
    const tramId = String(tramiteId ?? "").trim();
    const actual = this.tramites.get(tramId);
    if (!actual || actual.preparatoriaId !== prepId) return null;

    const combinado = {
      nombre: datos.nombre !== undefined ? datos.nombre : actual.nombre,
      descripcion: datos.descripcion !== undefined ? datos.descripcion : actual.descripcion,
      orden: datos.orden !== undefined ? datos.orden : actual.orden,
    };
    const validado = validarTramitePreparatoria(combinado);

    const actualizado = {
      ...actual,
      ...validado,
      updatedAt: this._ahoraIso(),
    };
    this.tramites.set(tramId, actualizado);
    return { ...actualizado };
  }

  async eliminarTramiteDePreparatoria(preparatoriaId, tramiteId) {
    const prepId = String(preparatoriaId ?? "").trim();
    const tramId = String(tramiteId ?? "").trim();
    const actual = this.tramites.get(tramId);
    if (!actual || actual.preparatoriaId !== prepId) return false;

    this.tramites.delete(tramId);
    return true;
  }

  // ---------------------------------------------------------------------------
  // Categorías y preguntas FAQ
  // ---------------------------------------------------------------------------

  async listarCategoriasFaq() {
    return [...this.categoriasFaq.values()]
      .sort(ordenarPorOrdenYId)
      .map((c) => ({ ...c }));
  }

  async obtenerCategoriaFaqPorId(id) {
    const cat = this.categoriasFaq.get(String(id ?? "").trim());
    return cat ? { ...cat } : null;
  }

  async crearCategoriaFaq(datos) {
    const validada = validarCategoriaFaq(datos, { requerirPreguntas: true });

    return this.transaccion(async () => {
      this._verificarUnicidadCategoriaFaq({ nombre: validada.nombre });

      const ahora = this._ahoraIso();
      const id =
        typeof datos?.id === "string" && datos.id.trim()
          ? datos.id.trim()
          : `cat-${randomUUID().slice(0, 8)}`;

      const categoria = {
        id,
        nombre: validada.nombre,
        orden: validada.orden,
        createdAt: ahora,
        updatedAt: ahora,
      };
      this.categoriasFaq.set(id, categoria);

      const preguntasCreadas = [];
      for (let i = 0; i < validada.preguntas.length; i += 1) {
        const pregunta = validada.preguntas[i];
        const cruda = Array.isArray(datos?.preguntas) ? datos.preguntas[i] : null;
        const pregId =
          typeof cruda?.id === "string" && cruda.id.trim()
            ? cruda.id.trim()
            : `faq-${randomUUID().slice(0, 8)}`;
        const registro = {
          id: pregId,
          categoriaId: id,
          ...pregunta,
          createdAt: ahora,
          updatedAt: ahora,
        };
        this.preguntasFaq.set(pregId, registro);
        preguntasCreadas.push({ ...registro });
      }

      return {
        ...categoria,
        preguntas: preguntasCreadas,
      };
    });
  }

  async actualizarCategoriaFaq(id, datos = {}) {
    const idLimpio = String(id ?? "").trim();
    const actual = this.categoriasFaq.get(idLimpio);
    if (!actual) return null;

    const combinado = {
      nombre: datos.nombre !== undefined ? datos.nombre : actual.nombre,
      orden: datos.orden !== undefined ? datos.orden : actual.orden,
    };
    const validada = validarCategoriaFaq(combinado, { requerirPreguntas: false });
    this._verificarUnicidadCategoriaFaq({ nombre: validada.nombre, excluirId: idLimpio });

    const actualizada = {
      ...actual,
      nombre: validada.nombre,
      orden: validada.orden,
      updatedAt: this._ahoraIso(),
    };
    this.categoriasFaq.set(idLimpio, actualizada);
    return { ...actualizada };
  }

  async eliminarCategoriaFaq(id) {
    const idLimpio = String(id ?? "").trim();
    if (!this.categoriasFaq.has(idLimpio)) return false;

    const tienePreguntas = [...this.preguntasFaq.values()].some(
      (p) => p.categoriaId === idLimpio
    );
    if (tienePreguntas) {
      throw new ErrorConocimiento(
        409,
        "CATEGORIA_CON_PREGUNTAS",
        "No se puede eliminar una categoría que aún tiene preguntas frecuentes asociadas."
      );
    }

    this.categoriasFaq.delete(idLimpio);
    return true;
  }

  async listarPreguntasFaq({ categoriaId, alcance, programaOProceso, busqueda } = {}) {
    const catId = categoriaId ? String(categoriaId).trim() : null;
    const alcanceNorm = alcance ? String(alcance).trim().toUpperCase() : null;
    const programaNorm = programaOProceso ? normalizarTextoBusqueda(programaOProceso) : null;
    const termino = busqueda ? normalizarTextoBusqueda(busqueda) : "";

    const resultados = [];
    for (const preg of this.preguntasFaq.values()) {
      if (catId && preg.categoriaId !== catId) continue;
      if (alcanceNorm && preg.alcance !== alcanceNorm) continue;
      if (programaNorm && normalizarTextoBusqueda(preg.programaOProceso) !== programaNorm) continue;
      if (termino) {
        const coincide =
          normalizarTextoBusqueda(preg.pregunta).includes(termino) ||
          normalizarTextoBusqueda(preg.respuesta).includes(termino) ||
          normalizarTextoBusqueda(preg.programaOProceso).includes(termino);
        if (!coincide) continue;
      }
      resultados.push({ ...preg });
    }

    return resultados.sort(ordenarPorOrdenYId);
  }

  async obtenerPreguntaFaqPorId(id) {
    const preg = this.preguntasFaq.get(String(id ?? "").trim());
    return preg ? { ...preg } : null;
  }

  async crearPreguntaFaq(categoriaId, datos) {
    const catId =
      typeof categoriaId === "object" && categoriaId !== null
        ? String(categoriaId.categoriaId ?? "").trim()
        : String(categoriaId ?? "").trim();
    const payload =
      typeof categoriaId === "object" && categoriaId !== null ? categoriaId : datos;

    if (!this.categoriasFaq.has(catId)) {
      throw new ErrorConocimiento(
        404,
        "CATEGORIA_FAQ_NO_ENCONTRADA",
        "La categoría de preguntas frecuentes indicada no existe."
      );
    }

    const validada = validarPreguntaFaq(payload);
    const ahora = this._ahoraIso();
    const id =
      typeof payload?.id === "string" && payload.id.trim()
        ? payload.id.trim()
        : `faq-${randomUUID().slice(0, 8)}`;

    const registro = {
      id,
      categoriaId: catId,
      ...validada,
      createdAt: ahora,
      updatedAt: ahora,
    };
    this.preguntasFaq.set(id, registro);
    return { ...registro };
  }

  async actualizarPreguntaFaq(id, datos = {}) {
    const idLimpio = String(id ?? "").trim();
    const actual = this.preguntasFaq.get(idLimpio);
    if (!actual) return null;

    const categoriaDestino =
      datos.categoriaId !== undefined ? String(datos.categoriaId).trim() : actual.categoriaId;
    if (!this.categoriasFaq.has(categoriaDestino)) {
      throw new ErrorConocimiento(
        404,
        "CATEGORIA_FAQ_NO_ENCONTRADA",
        "La categoría de preguntas frecuentes indicada no existe."
      );
    }

    const alcanceNuevo = datos.alcance !== undefined ? datos.alcance : actual.alcance;
    const programaOProceso =
      datos.programaOProceso !== undefined
        ? datos.programaOProceso
        : String(alcanceNuevo).trim().toUpperCase() === "GENERAL"
          ? null
          : actual.programaOProceso;

    const combinado = {
      pregunta: datos.pregunta !== undefined ? datos.pregunta : actual.pregunta,
      respuesta: datos.respuesta !== undefined ? datos.respuesta : actual.respuesta,
      alcance: alcanceNuevo,
      programaOProceso,
      llaveHu8: datos.llaveHu8 !== undefined ? datos.llaveHu8 : actual.llaveHu8,
      mensajeHu8Id: datos.mensajeHu8Id !== undefined ? datos.mensajeHu8Id : actual.mensajeHu8Id,
      orden: datos.orden !== undefined ? datos.orden : actual.orden,
    };

    const validada = validarPreguntaFaq(combinado);
    const actualizada = {
      ...actual,
      categoriaId: categoriaDestino,
      ...validada,
      updatedAt: this._ahoraIso(),
    };
    this.preguntasFaq.set(idLimpio, actualizada);
    return { ...actualizada };
  }

  async eliminarPreguntaFaq(id) {
    const idLimpio = String(id ?? "").trim();
    if (!this.preguntasFaq.has(idLimpio)) return false;
    this.preguntasFaq.delete(idLimpio);
    return true;
  }

  // ---------------------------------------------------------------------------
  // Transaccionalidad
  // ---------------------------------------------------------------------------

  /**
   * Ejecuta `fn(this)` de forma atómica y serializada; si falla, restaura el estado previo.
   * @template T
   * @param {(repositorio: RepositorioConocimientoMemoria) => Promise<T>} fn
   * @returns {Promise<T>}
   */
  async transaccion(fn) {
    if (this._enTransaccion) return fn(this);

    const ejecutar = async () => {
      const snapshot = {
        tiposDocumento: structuredClone(this.tiposDocumento),
        preparatorias: structuredClone(this.preparatorias),
        documentos: structuredClone(this.documentos),
        tramites: structuredClone(this.tramites),
        categoriasFaq: structuredClone(this.categoriasFaq),
        preguntasFaq: structuredClone(this.preguntasFaq),
      };

      this._enTransaccion = true;
      try {
        return await fn(this);
      } catch (error) {
        this.tiposDocumento = snapshot.tiposDocumento;
        this.preparatorias = snapshot.preparatorias;
        this.documentos = snapshot.documentos;
        this.tramites = snapshot.tramites;
        this.categoriasFaq = snapshot.categoriasFaq;
        this.preguntasFaq = snapshot.preguntasFaq;
        throw error;
      } finally {
        this._enTransaccion = false;
      }
    };

    const promesa = this._cola.then(ejecutar, ejecutar);
    this._cola = promesa.catch(() => {});
    return promesa;
  }
}
