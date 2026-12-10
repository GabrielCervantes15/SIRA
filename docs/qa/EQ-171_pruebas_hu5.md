# EQ-171 · HU5-11 — Pruebas unitarias y de integración de HU 5

**Historia:** HU 5 · Alertas para colaboradores · **Bloque:** Núcleo · **Puntos:** 5
**Justificación:** umbrales con reloj, deduplicación y aislamiento.
**Fuente de los criterios:** [`docs/EQ-161_HU5-1_definicion_funcional.md`](../EQ-161_HU5-1_definicion_funcional.md) §13.

## Cómo correrlas

```bash
node --test test/eq16*.test.js test/eq17*.test.js           # solo HU 5
node --test --test-reporter=tap 2>&1 | grep -E "^not ok|^# (pass|fail)"   # suite completa
```

Las pruebas de integración de EQ-171 levantan el servidor completo en un puerto libre, con el reloj
controlable de BASE-17 (`/api/v1/reloj/avanzar`), el webhook de WhatsApp (EQ-115) y los módulos reales de
Monitoreo, Mensajería y Alertas. No usan base de datos ni red externa, y cada prueba crea su propio sistema.

## Qué agrega EQ-171

### 1. Umbrales con reloj (`test/eq171-hu5-integracion.test.js`)

| Prueba | Qué demuestra |
|---|---|
| El tiempo relativo avanza con el reloj del servidor | "Hace un momento" → "Hace 59 minutos" → "Hace 1 hora" → "Hace 1 día" → "Hace 6 días", y antes del umbral la alerta sigue pendiente |
| 168 h exactas desde el último entrante | A las 167:59 no hay alerta y a las 168:00 sí, aunque HU 1, el bot y el colaborador hayan escrito después |
| La tarea corre tarde | `ocurrioEn` es el umbral (día 7) y `creadaEn` es el momento del registro (día 10). El panel cuenta desde el registro |
| Episodio nuevo | Después de descartar, el aspirante vuelve a escribir. A los 6 días no hay alerta; a los 7 días aparece otra, distinta, y la anterior sigue descartada |

### 2. Deduplicación

| Prueba | Qué demuestra |
|---|---|
| Reentrega de Meta y entregas concurrentes del bus | 5 webhooks simultáneos con el mismo `wamid`, más una reentrega posterior, dan una sola alerta. Otra solicitud en el mismo ciclo tampoco la duplica |
| Contingencia y solicitud del mismo mensaje en cualquier orden | Queda una alerta: SOLICITUD_HUMANA como motivo principal y CONTINGENCIA_BOT como complementario. Repetir el evento no cambia nada |
| Revisiones de inactividad concurrentes con el reloj moviéndose | Queda una alerta por aspirante y episodio |

### 3. Aislamiento entre colaboradores

| Prueba | Qué demuestra |
|---|---|
| Cada alerta llega solo al responsable | Sebastián y B ven solo las de su cartera. Si Sebastián intenta descartar una de B, recibe 404 y el contador de B no cambia |
| Bandeja sin asignar | Una alerta de campus sin colaborador no aparece en la lista de ningún colaborador |
| Transferencia manual (HU 6) | La alerta pendiente pasa a B. Es el mismo registro, con `TRANSFERIDA` en su historial, sin duplicados, y Sebastián deja de verla |
| Baja del colaborador (HU 6), unitaria | Todas sus pendientes pasan a los receptores. Repetir la operación no hace nada, y una alerta sin responsable vigente se queda donde está |
| Baja confirmada en el bus y tarea programada | `colaboradores.baja.confirmada` reconcilia las alertas; la revisión periódica cubre las transferencias manuales |

## Corrección funcional encontrada (RN-HU5-18 / CA-HU5-18)

Al escribir las pruebas de aislamiento apareció un hueco: `transferirAlerta` existía en el dominio, pero nadie
la llamaba. Ni la baja de HU 6 (`colaboradores.baja.confirmada` solo lleva conteos) ni la transferencia
manual (no publica evento) le dicen a Alertas qué aspirantes cambiaron. Por eso el colaborador anterior
seguía viendo alertas de aspirantes que ya no eran suyos.

La corrección está en `src/modulos/alertas/aplicacion/reconciliar-cartera.js`. Compara cada alerta pendiente
con el responsable vigente que da Monitoreo y transfiere las que no coinciden. Se ejecuta en tres momentos:

1. Antes de listar, contar o descartar las alertas de un colaborador (solo las suyas). Así el aislamiento es inmediato.
2. Al recibir `colaboradores.baja.confirmada` (todas las pendientes).
3. En cada ciclo de la tarea programada, antes de la detección de inactividad.

Si un aspirante se queda sin responsable, su alerta no se mueve. Esa reasignación le corresponde a HU 6.

`test/eq167-endpoints-alertas.test.js` usaba aspirantes de otra cartera en sus datos de ejemplo
(`asp-002`, `asp-010`). Ahora usa aspirantes de la cartera correcta (`asp-007`, `asp-004`); las aserciones no cambian.

## Trazabilidad CA-HU5 → pruebas

| CA | Criterio | Pruebas |
|---|---|---|
| 01 | Crear alerta por solicitud humana | EQ-164 #1, #8 (WhatsApp de punta a punta) |
| 02 | No duplicar en el mismo ciclo | EQ-163 llaves; EQ-164 #2; **EQ-171 dedup #1** |
| 03 | Nuevo ciclo de solicitud humana | EQ-163 llaves por ciclo; EQ-164 #2 |
| 04 | Contingencia por FAQ sin coincidencia | EQ-164 #3 |
| 05 | Combinar solicitud y contingencia | EQ-163 combinar; EQ-164 #2; **EQ-171 dedup #2** |
| 06 | Inactividad de 7 días | EQ-163 umbral; EQ-165 #2, #8; **EQ-171 reloj #2, #3** |
| 07 | Independencia de contadores HU 1/HU 5 | EQ-165 #2; **EQ-171 reloj #2** |
| 08 | Nuevo episodio de inactividad | EQ-165 #3; **EQ-171 reloj #4** |
| 09 | Prioridad y orden | EQ-163 orden; EQ-167 #3 |
| 10 | Tiempo relativo y fecha exacta | EQ-167 #1, #2; EQ-169 #3; **EQ-171 reloj #1, #3** |
| 11 | Consultar expediente no atiende | EQ-163 transiciones; la tarjeta principal `SOLICITUD_HUMANA` toma y abre el chat; `Ver expediente` no cambia el estado; contingencia/inactividad esperan primera respuesta |
| 12 | Atender solicitud humana | EQ-164 #5 |
| 13 | Atender contingencia o inactividad | EQ-164 #6; EQ-163 transiciones |
| 14 | Descarte independiente | EQ-167 #5; EQ-168 #1–#4; EQ-170 |
| 15 | Cierre por aceptación | EQ-166 #1, #7 |
| 16 | Cierre por rechazo definitivo | EQ-166 #2 |
| 17 | Rechazo de constancia no cierra | EQ-163 cierre; EQ-166 #2 |
| 18 | Transferencia de cartera | **EQ-171 aislamiento #3, #4, #5** (nuevo) |
| 19 | Aislamiento por cartera y campus | EQ-167 #3, #4, #6; **EQ-171 aislamiento #1, #2, #3** |
| 20 | Idempotencia del consumidor | EQ-164 #2; EQ-166 #4; EQ-165 #6; **EQ-171 dedup #1–#3** |

Las referencias `#n` cuentan las pruebas en el orden en que aparecen dentro de cada archivo.

## Resultado

- HU 5 (`eq16*` + `eq17*`): todas pasan.
- Suite completa sobre `main` f2be231 con esta rama: **850 pass / 5 fail**. Los 5 fallos ya estaban en `main`
  (BASE-16 #17, EQ-150 #309 y EQ-153 #319–321, por el cableado de `servidor.js` que se perdió en EQ-137) y no tienen relación con HU 5.
- `npm run lint`: sin errores.
