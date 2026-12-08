import { actores, motivos, semillas, pendientes, tiempoRelativo, fechaSonora, descartar, recibir, resolver, ahoraDemo } from './reglas.js';
const $ = id => document.getElementById(id);
let alertas = semillas(), actor = actores.A, escenario = 'normal', seleccion = null, menuAbierto = null;
let vistas = new Set(), soloNoVistas = false, orden = 'prioridad';
const texto = (tag, valor, clase) => { const e = document.createElement(tag); e.textContent = valor; if (clase) e.className = clase; return e; };
function boton(valor, fn, clase) { const b = texto('button', valor, clase); b.type = 'button'; b.addEventListener('click', fn); return b; }
function avisar(mensaje) { $('aviso').textContent = mensaje; }
function cerrarMenu() { if (menuAbierto) { menuAbierto.menu.hidden = true; menuAbierto.boton.setAttribute('aria-expanded','false'); menuAbierto = null; } }
function mostrarMenu(menu, disparador) {
  const ya = menuAbierto?.menu === menu; cerrarMenu(); if (ya) return;
  menu.hidden = false; disparador.setAttribute('aria-expanded','true');
  const rect = disparador.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(rect.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${rect.bottom + menu.offsetHeight + 8 > window.innerHeight ? Math.max(8, rect.top - menu.offsetHeight) : rect.bottom + 4}px`;
  menuAbierto = {menu, boton:disparador}; menu.querySelector('button').focus();
}
function render() {
  cerrarMenu(); $('usuario').textContent = actor.nombre; $('saludo').textContent = `Bienvenido, ${actor.nombre}!`; $('iniciales').textContent = actor.nombre.split(' ').map(x=>x[0]).join('');
  const todas = escenario === 'normal' ? pendientes(alertas, actor) : [];
  const visibles = todas.filter(a=>!soloNoVistas || !vistas.has(a.id));
  if(orden==='antiguedad') visibles.sort((a,b)=>Date.parse(a.creadaEn)-Date.parse(b.creadaEn));
  $('filtro-activo').hidden = !soloNoVistas && orden==='prioridad';
  $('filtro-activo').textContent = [soloNoVistas?'Solo no vistas':'',orden==='antiguedad'?'Vista temporal: más antiguas primero':''].filter(Boolean).join(' · ');
  $('filtro-vistas').textContent = soloNoVistas?'Mostrar todas las pendientes':'Mostrar solo no vistas';
  $('contador').textContent = ['cargando','error'].includes(escenario) ? '— pendientes' : `${todas.length} ${todas.length === 1 ? 'pendiente' : 'pendientes'}`;
  $('lista').replaceChildren(); const estado = $('estado'); estado.replaceChildren(); estado.hidden = visibles.length > 0;
  if (!visibles.length) {
    estado.append(texto('p', escenario === 'cargando' ? 'Cargando alertas…' : escenario === 'error' ? 'No se pudieron cargar las alertas.' : todas.length ? 'No tienes alertas sin visualizar.' : 'No tienes alertas pendientes.'));
    if (escenario === 'error') estado.append(boton('Reintentar', () => cambiarEscenario('normal')));
  }
  for (const a of visibles) {
    const li = texto('li','',`item${vistas.has(a.id)?' vista':''}`);
    const mensaje = a.motivo==='SOLICITUD_HUMANA'?' solicitó comunicarse con un colaborador.':a.motivo==='CONTINGENCIA_BOT'?' realizó una consulta que el asistente no pudo responder.':' lleva siete días sin enviar mensajes.';
    const abrir = boton('', () => abrirDestino(a,'Chat'), 'abrir');
    abrir.append(texto('strong',a.nombre), document.createTextNode(mensaje), texto('time',tiempoRelativo(a.creadaEn)));
    abrir.title = `${motivos[a.motivo].texto} · ${fechaSonora(a.creadaEn)} (Sonora)`;
    const menu = texto('div','','menu'); menu.hidden = true;
    const puntos = boton('⋯', () => mostrarMenu(menu,puntos),'puntos');
    puntos.setAttribute('aria-label',`Opciones de ${a.nombre}`); puntos.setAttribute('aria-expanded','false');
    menu.append(boton('Abrir conversación',()=>abrirDestino(a,'Chat')),boton('Ver expediente',()=>abrirDestino(a,'Expediente')),boton('Ver detalle',()=>detalle(a)),boton('Descartar alerta',()=>confirmacion(a),'rojo'));
    li.append(abrir,puntos,menu); $('lista').append(li);
  }
}
function cambiarEscenario(valor) { escenario=valor; $('escenario').value=valor; $('destino').hidden=true; avisar(''); render(); }
function detalle(a) {
  seleccion=a; vistas.add(a.id); cerrarMenu(); render(); const dl=texto('dl','');
  const datos=[['Aspirante',a.nombre],['Carrera',a.carrera],['Motivo',motivos[a.motivo].texto],['Estado','Pendiente'],['Creada',fechaSonora(a.creadaEn)],['Origen',fechaSonora(a.ocurrioEn)],['Zona horaria','America/Hermosillo'],['Se atiende con',motivos[a.motivo].accion]];
  if(a.motivosComplementarios?.length) datos.push(['Motivo complementario',a.motivosComplementarios.map(m=>motivos[m].texto).join(', ')]);
  if(a.ultimoEntranteEn) datos.push(['Último mensaje entrante',fechaSonora(a.ultimoEntranteEn)]);
  for(const [k,v] of datos) dl.append(texto('dt',k),texto('dd',v)); $('detalle-contenido').replaceChildren(dl); $('detalle').showModal();
}
function abrirDestino(a,tipo) {
  cerrarMenu(); if($('detalle').open) $('detalle').close(); seleccion=a;
  vistas.add(a.id); render();
  $('destino-titulo').textContent=`${tipo} · ${a.nombre}`; $('destino-texto').textContent=`Aspirante ${a.aspiranteId} · ${a.carrera}`; $('destino').hidden=false; $('acciones-destino').replaceChildren(); $('historial').replaceChildren();
  if(tipo==='Chat') {
    const accion=a.motivo==='SOLICITUD_HUMANA'?'TOMAR_CONVERSACION':'ENVIADO';
    $('acciones-destino').append(boton(a.motivo==='SOLICITUD_HUMANA'?'Simular tomar conversación':'Simular respuesta enviada',()=>{ alertas=resolver(alertas,a.id,actor,accion); $('acciones-destino').replaceChildren(); render(); avisar('Atención simulada registrada.'); },'primario'));
    if(accion==='ENVIADO') $('acciones-destino').append(boton('Simular envío fallido',()=>avisar('Envío fallido: la alerta sigue pendiente.')));
  } else {
    for(const x of alertas.filter(x=>x.aspiranteId===a.aspiranteId && x.colaboradorId===actor.id && x.estado==='DESCARTADA')) $('historial').append(texto('p',`Alerta descartada · ${fechaSonora(x.descartadaEn)}`));
  }
  $('destino').focus(); $('destino').scrollIntoView({block:'nearest'}); avisar('Abrir el destino no modifica el estado de la alerta.');
}
function confirmacion(a) { cerrarMenu(); seleccion=a; $('confirmar-texto').textContent=`Se descartará la alerta de ${a.nombre}: ${motivos[a.motivo].texto}.`; $('confirmacion').showModal(); $('cancelar').focus(); }
$('cerrar-detalle').onclick=()=>$('detalle').close(); $('detalle-chat').onclick=()=>abrirDestino(seleccion,'Chat'); $('detalle-expediente').onclick=()=>abrirDestino(seleccion,'Expediente');
$('cancelar').onclick=()=>$('confirmacion').close(); $('confirmar').onclick=()=>{const a=seleccion; alertas=descartar(alertas,a.id,actor,true); $('confirmacion').close(); abrirDestino(a,'Expediente'); render(); avisar('Alerta descartada. Se actualizó el contador y el historial simulado.');};
$('cerrar-destino').onclick=()=>{$('destino').hidden=true;};
$('actor').onchange=()=>{actor=actores[$('actor').value]; soloNoVistas=false; orden='prioridad'; $('destino').hidden=true; seleccion=null; avisar(''); render();};
$('escenario').onchange=()=>cambiarEscenario($('escenario').value);
$('reiniciar').onclick=()=>{alertas=semillas(); vistas.clear(); soloNoVistas=false; orden='prioridad'; actor=actores.A; $('actor').value='A'; cambiarEscenario('normal');};
$('evento').onclick=()=>{const nueva={id:`evento-${actor.id}`,aspiranteId:`demo-evento-${actor.id}`,nombre:'Alex Fernández',carrera:'Ingeniería en Software',colaboradorId:actor.id,campus:actor.campus,estado:'PENDIENTE',motivo:'SOLICITUD_HUMANA',creadaEn:ahoraDemo,ocurrioEn:ahoraDemo}; const anterior=alertas; alertas=recibir(alertas,nueva); cambiarEscenario('normal'); avisar(anterior===alertas?'Evento repetido: no se duplicó la alerta.':'Nueva alerta simulada recibida.');};
$('menu-general').onclick=()=>mostrarMenu($('opciones-generales'),$('menu-general'));
$('marcar-vistas').onclick=()=>{for(const a of pendientes(alertas,actor)) vistas.add(a.id); render(); avisar('Alertas marcadas como vistas. El contador de pendientes no cambia.');};
$('orden-prioridad').onclick=()=>{orden='prioridad';render();};
$('orden-antiguedad').onclick=()=>{orden='antiguedad';render();};
$('filtro-vistas').onclick=()=>{soloNoVistas=!soloNoVistas;render();};
window.addEventListener('resize',cerrarMenu);
window.addEventListener('scroll',cerrarMenu,true);
const filas = ['Juan Miguel López Cruz','Leonardo Flores Leyva','José Guadalupe Hernández','Agustín Emiliano Flores','Jesús Alberto Duarte','Yuri Germán García','Luis Fernando Rosas','Sebastián Huerta','Daniel Miramontes','Jesús Ernesto López','Johan Leyva','Leobardo Alcántar','Rodrigo Tovar'];
filas.forEach((nombre,i)=>{const tr=texto('tr','');const td=texto('td','');const punto=texto('span','','semaforo');punto.style.background=i<8?'#e60000':i<11?'#ff8500':'#f1c900';td.append(punto);tr.append(td);for(const v of [nombre,['Ingeniería en Software','Ingeniería en Mecatrónica','Ingeniería Industrial'][i%3],['CBTIS 37','COBACH 1','CBETA'][i%3],['02/02/2027','14/02/2027','21/02/2027'][i%3],['Hace 3 días','Hace 23 horas','Hace 1 semana'][i%3]])tr.append(texto('td',v));$('tabla-demo').append(tr);});
document.addEventListener('click',e=>{if(menuAbierto&&!menuAbierto.menu.contains(e.target)&&!menuAbierto.boton.contains(e.target))cerrarMenu();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&menuAbierto){const b=menuAbierto.boton;cerrarMenu();b.focus();}});
render();
