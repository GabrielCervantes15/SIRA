/**
 * HU7: modal «Reactivación de colaborador» (sigue el diseño de baja.js / registro.css).
 *   1. Al abrir, pide la vista previa: el servidor calcula la distribución equilibrada del campus.
 *   2. El administrador puede confirmar el cálculo automático o ajustar las carreras.
 *   3. «Reactivar» llama a POST /api/v1/colaboradores/:id/reactivar, reasigna cartera y recarga el listado.
 */
import { describirPeriodoBaja, describirCambioCarga } from './validaciones.js';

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
 *   alConfirmar?: () => void
 * }} dependencias
 * @returns {{ abrir: (colaborador: Object) => Promise<void> }}
 */
export function iniciarReactivacion({ solicitar, alConfirmar = () => {} }) {
  const estado = {
    colaborador: null,
    carreras: new Set(),
    vistaPrevia: null,
    enviando: false,
    calculando: false,
    hecho: false,
    consulta: 0,
    ultimoFoco: null,
  };

  function mensaje(texto = '', tipo = 'error') {
    const p = $('reactivar-estado');
    p.textContent = texto;
    p.className = `registro-mensaje ${tipo}`;
    p.hidden = !texto;
  }

  function actualizar() {
    $('reactivar-confirmar').disabled = !estado.vistaPrevia || estado.calculando || estado.enviando || estado.hecho;
    for (const input of $('reactivar-carreras').querySelectorAll('input[type="checkbox"]')) {
      input.disabled = estado.calculando || estado.enviando || estado.hecho;
    }
  }

  function pintarVista(vista) {
    $('reactivar-aspirantes').textContent = String(vista.totalAspirantes ?? 0);

    const contenedor = $('reactivar-carreras');
    contenedor.replaceChildren();
    if (!vista.carrerasDisponibles?.length) {
      contenedor.append(el('p', 'cuadricula-vacia', 'No hay carreras registradas para este campus en el catálogo.'));
    } else {
      for (const item of vista.carrerasDisponibles) {
        const etiqueta = el('label', 'opcion-carrera');
        const casilla = document.createElement('input');
        casilla.type = 'checkbox';
        casilla.value = item.carrera;
        casilla.checked = estado.carreras.has(item.carrera);
        casilla.addEventListener('change', () => {
          if (casilla.checked) estado.carreras.add(item.carrera);
          else estado.carreras.delete(item.carrera);
          cargarVistaPrevia([...estado.carreras]);
        });
        const conteo = el('span', 'sin-cantidad', `${item.aspirantes} aspirante(s)`);
        etiqueta.append(casilla, el('span', '', item.carrera), conteo);
        contenedor.append(etiqueta);
      }
    }

    const tbody = $('reactivar-cargas');
    tbody.replaceChildren();
    for (const c of vista.cargas ?? []) {
      const tr = document.createElement('tr');
      if (c.esReactivado) tr.className = 'es-nuevo';
      const nombre = c.nombreCompleto ?? `ID ${c.colaboradorId}`;
      const cambio = describirCambioCarga(c);
      const tdDespues = el('td', 'num', `${c.despues} (`);
      const spanCambio = el('span', c.despues > c.antes ? 'cambio-sube' : (c.despues < c.antes ? 'cambio-baja' : ''), cambio);
      tdDespues.append(spanCambio, ')');
      tr.append(el('td', '', nombre), el('td', 'num', String(c.antes)), tdDespues);
      tbody.append(tr);
    }
  }

  async function cargarVistaPrevia(carrerasExplicitas = null) {
    if (!estado.colaborador) return;
    const consulta = ++estado.consulta;
    estado.calculando = true;
    actualizar();
    try {
      const cuerpo = carrerasExplicitas === null ? {} : { carreras: carrerasExplicitas };
      const vista = await solicitar(
        `/api/v1/colaboradores/${encodeURIComponent(estado.colaborador.idInstitucional)}/reactivar/vista-previa`,
        { method: 'POST', body: JSON.stringify(cuerpo) }
      );
      if (consulta !== estado.consulta) return;
      estado.vistaPrevia = vista;
      estado.carreras = new Set(vista.carrerasSeleccionadas ?? []);
      pintarVista(vista);
      mensaje();
    } catch (error) {
      if (consulta !== estado.consulta) return;
      estado.vistaPrevia = null;
      mensaje(error.message);
    } finally {
      if (consulta === estado.consulta) {
        estado.calculando = false;
        actualizar();
      }
    }
  }

  async function abrir(colaborador) {
    estado.colaborador = colaborador;
    estado.carreras = new Set();
    estado.vistaPrevia = null;
    estado.enviando = false;
    estado.hecho = false;
    estado.ultimoFoco = document.activeElement;

    const nombre = colaborador.nombreCompleto ?? `ID ${colaborador.idInstitucional}`;
    $('reactivar-titulo').textContent = `Reactivación de ${nombre}`;
    $('reactivar-campus').textContent = colaborador.campus ?? '—';
    $('reactivar-periodo').textContent = describirPeriodoBaja(colaborador.periodoBaja);
    $('reactivar-aspirantes').textContent = '—';
    $('reactivar-carreras').replaceChildren(el('p', 'cuadricula-vacia', 'Calculando distribución…'));
    $('reactivar-cargas').replaceChildren();
    $('reactivar-confirmar').textContent = 'Reactivar';
    $('reactivar-cancelar').textContent = 'Cancelar';
    mensaje();

    $('capa-reactivar').hidden = false;
    document.body.style.overflow = 'hidden';
    actualizar();
    $('reactivar-cancelar').focus();
    await cargarVistaPrevia(null);
  }

  function cerrar() {
    estado.consulta++;
    $('capa-reactivar').hidden = true;
    document.body.style.overflow = '';
    estado.ultimoFoco?.focus?.();
  }

  async function confirmar() {
    if (!estado.colaborador || !estado.vistaPrevia || estado.enviando || estado.hecho) return;
    estado.enviando = true;
    $('reactivar-confirmar').textContent = 'Reactivando…';
    mensaje();
    actualizar();
    try {
      const carreras = [...estado.carreras];
      const r = await solicitar(
        `/api/v1/colaboradores/${encodeURIComponent(estado.colaborador.idInstitucional)}/reactivar`,
        {
          method: 'POST',
          body: JSON.stringify({ carreras }),
        }
      );
      estado.hecho = true;
      const total = r.asignacion?.totalAspirantesAsignados ?? 0;
      mensaje(
        `Colaborador reactivado: recibió ${total} aspirante(s) y ${r.colaborador.carreras.length} carrera(s). Ya puede volver a iniciar sesión en SIRA.`,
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
