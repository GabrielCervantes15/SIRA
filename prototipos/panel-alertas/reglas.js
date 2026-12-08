// Reglas de demostración de EQ-162, no sustituyen la autorización ni el dominio de HU5.
export const motivos = Object.freeze({
  SOLICITUD_HUMANA: { prioridad: 1, texto: 'Solicitud de atención humana', accion: 'Tomar conversación' },
  CONTINGENCIA_BOT: { prioridad: 2, texto: 'El asistente no encontró una respuesta confiable', accion: 'Respuesta humana confirmada como ENVIADO' },
  INACTIVIDAD: { prioridad: 3, texto: 'Sin mensajes del aspirante en 7 días', accion: 'Respuesta humana confirmada como ENVIADO' },
});
export const ahoraDemo = '2026-12-08T19:55:00.000Z';
export const actores = Object.freeze({ A: { id: 'A', nombre: 'Edgar Ozuna', campus: 'Obregón' }, B: { id: 'B', nombre: 'Ana Reyes', campus: 'Obregón' } });
export function pendientes(alertas, actor) {
  return alertas.filter(a => a.estado === 'PENDIENTE' && a.colaboradorId === actor.id && a.campus === actor.campus)
    .sort((a, b) => motivos[a.motivo].prioridad - motivos[b.motivo].prioridad || Date.parse(a.creadaEn) - Date.parse(b.creadaEn) || a.id.localeCompare(b.id));
}
export function tiempoRelativo(fecha, ahora = ahoraDemo) {
  const minutos = Math.max(0, Math.floor((Date.parse(ahora) - Date.parse(fecha)) / 60000));
  if (minutos === 0) return 'Hace un momento';
  if (minutos < 60) return `Hace ${minutos} ${minutos === 1 ? 'minuto' : 'minutos'}`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `Hace ${horas} ${horas === 1 ? 'hora' : 'horas'}`;
  const dias = Math.floor(horas / 24);
  return `Hace ${dias} ${dias === 1 ? 'día' : 'días'}`;
}
export function fechaSonora(fecha) {
  return new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Hermosillo' }).format(new Date(fecha));
}
export function descartar(alertas, id, actor, confirmado, ahora = ahoraDemo) {
  if (!confirmado || !pendientes(alertas, actor).some(a => a.id === id)) return alertas;
  return alertas.map(a => a.id === id ? { ...a, estado: 'DESCARTADA', descartadaEn: ahora, descartadaPor: actor.id } : a);
}
export function recibir(alertas, nueva) {
  return alertas.some(a => a.id === nueva.id) ? alertas : [...alertas, nueva];
}
export function resolver(alertas, id, actor, accion, ahora = ahoraDemo) {
  const a = pendientes(alertas, actor).find(x => x.id === id);
  if (!a || (a.motivo === 'SOLICITUD_HUMANA' ? accion !== 'TOMAR_CONVERSACION' : accion !== 'ENVIADO')) return alertas;
  return alertas.map(x => x.id === id ? { ...x, estado: 'ATENDIDA', atendidaEn: ahora } : x);
}
export function cerrarPorEstado(alertas, aspiranteId, estado) {
  if (!['ACEPTADA', 'RECHAZADA'].includes(estado)) return alertas;
  return alertas.map(a => a.aspiranteId === aspiranteId && a.estado === 'PENDIENTE' ? { ...a, estado: 'CERRADA_AUTOMATICAMENTE', causaCierre: estado } : a);
}
export function semillas() {
  const base = { campus: 'Obregón', colaboradorId: 'A', estado: 'PENDIENTE' };
  return [
    { ...base, id: 'a1', aspiranteId: 'demo-01', nombre: 'Mariana López', carrera: 'Ingeniería en Software', motivo: 'SOLICITUD_HUMANA', creadaEn: '2026-12-08T18:20:00Z', ocurrioEn: '2026-12-08T18:19:00Z' },
    { ...base, id: 'a2', aspiranteId: 'demo-02', nombre: 'Diego Martínez', carrera: 'Lic. en Administración', motivo: 'CONTINGENCIA_BOT', creadaEn: '2026-12-08T16:00:00Z', ocurrioEn: '2026-12-08T15:59:00Z' },
    { ...base, id: 'a3', aspiranteId: 'demo-03', nombre: 'Valeria García', carrera: 'Ingeniería Industrial', motivo: 'INACTIVIDAD', creadaEn: '2026-12-06T18:00:00Z', ocurrioEn: '2026-12-06T18:00:00Z', ultimoEntranteEn: '2026-11-29T18:00:00Z' },
    { ...base, id: 'a4', aspiranteId: 'demo-04', nombre: 'Daniel Torres', carrera: 'Lic. en Psicología', motivo: 'SOLICITUD_HUMANA', motivosComplementarios: ['CONTINGENCIA_BOT'], creadaEn: '2026-12-08T17:30:00Z', ocurrioEn: '2026-12-08T17:29:00Z' },
    { ...base, id: 'b1', aspiranteId: 'demo-05', nombre: 'Sofía Rivera', carrera: 'Ingeniería Civil', motivo: 'INACTIVIDAD', colaboradorId: 'B', creadaEn: '2026-12-07T18:00:00Z', ocurrioEn: '2026-12-07T18:00:00Z', ultimoEntranteEn: '2026-11-30T18:00:00Z' },
  ];
}
