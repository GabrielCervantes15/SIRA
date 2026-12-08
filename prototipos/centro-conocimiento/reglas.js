export const normalizar = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/\s+/g,' ');
export const cctNormalizada = v => String(v ?? '').trim().toUpperCase();
export function validarPrepa(p, lista=[]) {
  const e={}; const c=cctNormalizada(p.cct);
  if (!p.alias?.trim() || p.alias.trim().length>120) e.alias='Captura un alias de 1 a 120 caracteres.';
  if (!p.nombreCompleto?.trim() || p.nombreCompleto.trim().length>220) e.nombreCompleto='Captura un nombre de 1 a 220 caracteres.';
  if(c && !/^\d{2}[A-Z]{3}\d{4}[A-Z]$/.test(c)) e.cct='Formato inválido. Ejemplo: 26DCT0037G.';
  else if(c && lista.some(x=>x.id!==p.id && cctNormalizada(x.cct)===c)) e.cct='Esta CCT ya está registrada.';
  return e;
}
export function validarFaq(p) {
  const e={};
  if(!p.pregunta?.trim()) e.pregunta='Escribe la pregunta.';
  if(!p.respuesta?.trim()) e.respuesta='Escribe la respuesta.';
  if(p.alcance==='ESPECIFICO' && !p.programaOProceso?.trim()) e.programaOProceso='Indica el programa o proceso.';
  return e;
}
export function validarCategoria(c, lista=[], crear=true) {
  const e={};
  if(!c.nombre?.trim() || c.nombre.trim().length>120) e.nombre='Captura un nombre de 1 a 120 caracteres.';
  else if(lista.some(x=>x.id!==c.id && normalizar(x.nombre)===normalizar(c.nombre))) e.nombre='Ya existe esta categoría.';
  if(crear && (!c.preguntas?.length || c.preguntas.some(p=>Object.keys(validarFaq(p)).length))) e.preguntas='Agrega al menos una pregunta y completa todas las preguntas añadidas.';
  return e;
}
export const puedeEliminarPregunta=(p,lista)=>lista.filter(x=>x.categoriaId===p.categoriaId).length>1;
export const puedeEliminarCategoria=(id,lista)=>!lista.some(x=>x.categoriaId===id);
export function paginar(lista,pagina,tamano=10){ const total=lista.length; const paginas=Math.max(1,Math.ceil(total/tamano)); const actual=Math.min(Math.max(1,pagina),paginas); const inicio=(actual-1)*tamano; return {items:lista.slice(inicio,inicio+tamano),actual,paginas,total,desde:total?inicio+1:0,hasta:Math.min(inicio+tamano,total)}; }
