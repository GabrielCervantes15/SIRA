// Cohortes y cupos exclusivamente ficticios. Los códigos no son un calendario institucional.
export const periodos = [{id:'demo-2027-B',nombre:'Agosto - Diciembre 2027'},{id:'demo-2027-A',nombre:'Enero - Junio 2027'}];
export const campus = ['Obregón','Guaymas','Navojoa','Empalme'];
export const carreras = ['Ingeniería en Software','Ingeniería Industrial'];
export const colaboradores = [
  {id:'c1',nombre:'Edgar Ozuna',campus:'Obregón'}, {id:'c2',nombre:'Ana Reyes',campus:'Obregón'},
  {id:'c3',nombre:'Carlos López',campus:'Guaymas'}, {id:'c4',nombre:'María García',campus:'Navojoa'},
  {id:'c5',nombre:'Daniel Ruiz',campus:'Empalme'}, {id:'c6',nombre:'Sofía Torres',campus:'Obregón'},
  {id:'c7',nombre:'Luis Castro',campus:'Guaymas'}, {id:'c8',nombre:'Andrea Díaz',campus:'Empalme'},
  {id:'c9',nombre:'José Pérez',campus:'Navojoa'}
];
export const ofertas = periodos.flatMap((p,j)=>campus.flatMap((c,i)=>carreras.map((r,k)=>({periodo:p.id,campus:c,carrera:r,cupo:j===0?[[500,350],[300,250],[200,150],[150,100]][i][k]:200}))));
export const expedientes = periodos.flatMap((p,j)=>Array.from({length:j===0?1000:400},(_,i)=>{
  const c=campus[i%4], r=carreras[Math.floor(i/4)%2];
  const grupo=colaboradores.filter(x=>x.campus===c);
  // 30% aceptados, 10% rechazados, 60% pendientes; 75% notificados.
  const n=Math.floor(i/8)%20;
  return {id:`${p.id}-${i}`,periodo:p.id,campus:c,carrera:r,colaboradorId:i%11===0?null:grupo[Math.floor(i/8)%grupo.length].id,
    estado:n<6?'ACEPTADA':n<8?'RECHAZADA':n<12?'RECIBIDA':n<18?'EN_REVISION':'CONSTANCIA_RECHAZADA',vecesNotificado:i%100<25?0:1+i%3};
}));
// Reparto por bloques exactos de 100 para reproducir el 300 / 2000 de Figma.
for (let i=0;i<expedientes.length;i++) {
  const n=(i%100); expedientes[i].estado=n<30?'ACEPTADA':n<40?'RECHAZADA':n<60?'RECIBIDA':n<90?'EN_REVISION':'CONSTANCIA_RECHAZADA';
}
