/**
 * Validación defensiva de autorización para el módulo Conocimiento (CA-146-13 / HU10-C06).
 * El acceso administrativo al Centro de Conocimiento es exclusivo del rol `administrador`.
 */
import { ErrorConocimiento } from "../dominio/errores.js";

/**
 * Verifica que el contexto cuente con una sesión válida de rol `administrador`.
 * @param {{ usuario?: { rol?: string, idInstitucional?: string } }|null|undefined} contexto
 */
export function verificarAdministrador(contexto) {
  if (!contexto?.usuario) {
    throw new ErrorConocimiento(
      401,
      "SESION_NO_VALIDA",
      "Debes iniciar sesión para acceder a esta funcionalidad."
    );
  }

  if (contexto.usuario.rol !== "administrador") {
    throw new ErrorConocimiento(
      403,
      "SIN_PERMISO",
      "No tienes permisos para acceder a esta funcionalidad."
    );
  }
}
