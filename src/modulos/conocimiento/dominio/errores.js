/**
 * Error de negocio del módulo Conocimiento (HU 10 · EQ-148).
 * Transporta estado HTTP, código estable y mapa opcional de errores por campo.
 */
export class ErrorConocimiento extends Error {
  /**
   * @param {number} status
   * @param {string} codigo
   * @param {string} mensaje
   * @param {Record<string, string>|null} [errores]
   */
  constructor(status, codigo, mensaje, errores = null) {
    super(mensaje);
    this.name = "ErrorConocimiento";
    this.status = status;
    this.codigo = codigo;
    if (errores && typeof errores === "object") {
      this.errores = { ...errores };
    }
  }
}
