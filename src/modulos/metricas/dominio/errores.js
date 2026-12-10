/**
 * Errores de dominio para el módulo Métricas (HU 11 · EQ-186).
 */
export class ErrorMetricas extends Error {
  /**
   * @param {number} status
   * @param {string} codigo
   * @param {string} mensaje
   * @param {Record<string, string>|null} [errores]
   */
  constructor(status, codigo, mensaje, errores = null) {
    super(mensaje);
    this.name = "ErrorMetricas";
    this.status = status;
    this.codigo = codigo;
    if (errores) {
      this.errores = errores;
    }
  }
}
