export const METRICAS = [
 ['M01','Alumnos aceptados'],['M02','Tasa de aceptación'],['M03','Tasa de rechazo definitivo'],['M04','Procesos concluidos'],['M05','Procesos pendientes'],['M06','Cobertura de notificación automática']
];
const pendientes = new Set(['RECIBIDA','EN_REVISION','CONSTANCIA_RECHAZADA']);
const coincide = (e,f)=>e.periodo===f.periodo && (!f.campus||e.campus===f.campus) && (!f.carrera||e.carrera===f.carrera);
export function filtrar(expedientes,f){
  return [...new Map(expedientes.filter(e=>coincide(e,f)&&(!f.colaboradorId||(f.colaboradorId==='sin-asignar'?e.colaboradorId==null:e.colaboradorId===f.colaboradorId))).map(e=>[e.id,e])).values()];
}
export function indicador(id,n,d,estado=null,motivo=null){
  return {id,numerador:n,denominador:d,porcentaje:estado||d===null||d===0?null:Math.round(10000*n/d)/100,estado:estado||(d===0?'SIN_DATOS':'DISPONIBLE'),motivo:motivo||(d===0?'Sin solicitudes para calcular la tasa.':null)};
}
export function calcular(expedientes,ofertas,f,{catalogoCompleto=true}={}){
  const s=filtrar(expedientes,f); const total=s.length;
  const aceptadas=s.filter(e=>e.estado==='ACEPTADA').length, rechazadas=s.filter(e=>e.estado==='RECHAZADA').length;
  const p=s.filter(e=>pendientes.has(e.estado)).length, desconocidos=total-aceptadas-rechazadas-p;
  const notificados=s.filter(e=>e.vecesNotificado>0).length;
  const o=ofertas.filter(e=>coincide(e,f));
  const llave=e=>JSON.stringify([e.periodo,e.campus,e.carrera]);
  const llaves=new Set(o.map(llave));
  const incompleto=!catalogoCompleto||!o.length||llaves.size!==o.length||o.some(e=>!Number.isInteger(e.cupo)||e.cupo<0)||s.some(e=>!llaves.has(llave(e)));
  let m1;
  if(f.colaboradorId) m1=indicador('M01',aceptadas,null,'NO_APLICA','No hay cupos individuales por colaborador.');
  else if(incompleto) m1=indicador('M01',aceptadas,null,'CUPO_SIN_CONFIGURAR','Cupo sin configurar');
  else {const cupo=o.reduce((a,e)=>a+e.cupo,0); m1=cupo===0?indicador('M01',aceptadas,0,'CUPO_CERO','Cupo en cero'):indicador('M01',aceptadas,cupo);}
  if(m1.porcentaje>100) m1.motivo='Cupo superado';
  const tasa=(id,n)=>indicador(id,n,total,desconocidos?'DATOS_INCONSISTENTES':null,desconocidos?'Hay estados desconocidos; tasa no fiable.':null);
  return {total,aceptadas,rechazadas,pendientes:p,concluidas:aceptadas+rechazadas,notificados,estadosDesconocidos:desconocidos,metricas:[m1,tasa('M02',aceptadas),tasa('M03',rechazadas),tasa('M04',aceptadas+rechazadas),tasa('M05',p),indicador('M06',notificados,total)]};
}
