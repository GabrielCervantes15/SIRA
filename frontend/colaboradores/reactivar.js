/**
 * HU7: modal «Reactivación de colaborador» (sigue el diseño de baja.js / registro.css).
 *   1. Muestra la información actual del colaborador inactivo (campus, periodo de baja, estado).
 *   2. Permite opcionalmente seleccionar carreras elegibles de su campus para futuras asignaciones.
 *   3. «Reactivar» llama a POST /api/v1/colaboradores/:id/reactivar y recarga el listado.
 */
import { describirPeriodoBaja } from './validaciones.js';

const $ = (id) => document.getElementById(id);

function el(tag, clase, texto) {
  const e = document.createElement(tag);
  if (clase) e.className = clase;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

/**
 * @param {{
 *   solicitar: Function,
 *   obtenerCarrerasCampus?: (campus: string) => string[],
 *   alConfirmar?: () => void
 * }} dependencias
 * @returns {{ abrir: (colaborador: Object) => void }}
 */
export function iniciarReactivacion({
  solicitar,
  obtenerCarrerasCampus = () => [],
  alConfirmar = () => {},
}) {
  const estado = {
    colaborador: null,
    carreras: new Set(),
    enviando: false,
    hecho: false,
    ultimoFoco: null,
  };

  function mensaje(texto = '', tipo = 'error') {
    const p = $('reactivar-estado');
    p.textContent = texto;
    p.className = `registro-mensaje ${tipo}`;
    p.hidden = !texto;
  }

  function actualizar() {
    $('reactivar-confirmar').disabled = !estado.colaborador || estado.enviando || estado.hecho;
    for (const input of $('reactivar-carreras').querySelectorAll('input[type="checkbox"]')) {
      input.disabled = estado.enviando || estado.hecho;
    }
  }

  function pintarCarreras(campus) {
    const contenedor = $('reactivar-carreras');
    contenedor.replaceChildren();
    const disponibles = obtenerCarrerasCampus(campus) ?? [];
    if (!disponibles.length) {
      contenedor.append(el('p', 'cuadricula-vacia', 'No hay carreras registradas para este campus en el catálogo.'));
      return;
    }
    for (const carrera of disponibles) {
      const etiqueta = el('label', 'opcion-carrera');
      const casilla = document.createElement('input');
      casilla.type = 'checkbox';
      casilla.value = carrera;
      casilla.checked = estado.carreras.has(carrera);
      casilla.addEventListener('change', () => {
        if (casilla.checked) estado.carreras.add(carrera);
        else estado.carreras.delete(carrera);
      });
      etiqueta.append(casilla, el('span', '', carrera));
      contenedor.append(etiqueta);
    }
  }

  function abrir(colaborador) {
    estado.colaborador = colaborador;
    estado.carreras = new Set();
    estado.enviando = false;
    estado.hecho = false;
    estado.ultimoFoco = document.activeElement;

    const nombre = colaborador.nombreCompleto ?? `ID ${colaborador.idInstitucional}`;
    $('reactivar-titulo').textContent = `Reactivación de ${nombre}`;
    $('reactivar-campus').textContent = colaborador.campus ?? '—';
    $('reactivar-periodo').textContent = describirPeriodoBaja(colaborador.periodoBaja);
    $('reactivar-confirmar').textContent = 'Reactivar';
    $('reactivar-cancelar').textContent = 'Cancelar';
    mensaje();
    pintarCarreras(colaborador.campus);

    $('capa-reactivar').hidden = false;
    document.body.style.overflow = 'hidden';
    actualizar();
    $('reactivar-cancelar').focus();
  }

  function cerrar() {
    $('capa-reactivar').hidden = true;
    document.body.style.overflow = '';
    estado.ultimoFoco?.focus?.();
  }

  async function confirmar() {
    if (!estado.colaborador || estado.enviando || estado.hecho) return;
    estado.enviando = true;
    $('reactivar-confirmar').textContent = 'Reactivando…';
    mensaje();
    actualizar();
    try {
      const carreras = [...estado.carreras];
      await solicitar(
        `/api/v1/colaboradores/${encodeURIComponent(estado.colaborador.idInstitucional)}/reactivar`,
        {
          method: 'POST',
          body: JSON.stringify(carreras.length ? { carreras } : {}),
        }
      );
      estado.hecho = true;
      const detalleCarreras = carreras.length
        ? ` Se asignaron ${carreras.length} carrera(s) para futuras distribuciones.`
        : '';
      mensaje(
        `Colaborador reactivado correctamente. Ya puede volver a iniciar sesión en SIRA.${detalleCarreras}`,
        'exito'
      );
      $('reactivar-confirmar').textContent = 'Reactivado ✓';
      $('reactivar-cancelar').textContent = 'Cerrar';
      alConfirmar();
    } catch (error) {
      $('reactivar-confirmar').textContent = 'Reactivar';
      mensaje(error.message);
    } finally {
      estado.enviando = false;
      actualizar();
    }
  }

  $('cerrar-reactivar').addEventListener('click', cerrar);
  $('reactivar-cancelar').addEventListener('click', cerrar);
  $('reactivar-confirmar').addEventListener('click', confirmar);
  $('capa-reactivar').addEventListener('click', (e) => {
    if (e.target === $('capa-reactivar')) cerrar();
  });
  document.addEventListener('keydown', (e) => {
    if ($('capa-reactivar').hidden) return;
    if (e.key === 'Escape') {
      cerrar();
      return;
    }
    if (e.key !== 'Tab') return;
    const f = [...$('capa-reactivar').querySelectorAll('button, input, a[href]')]
      .filter((x) => !x.disabled && x.getClientRects().length);
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) {
      e.preventDefault();
      f.at(-1).focus();
    } else if (!e.shiftKey && document.activeElement === f.at(-1)) {
      e.preventDefault();
      f[0].focus();
    }
  });

  return { abrir };
}
