# BASE-17 · Reloj controlable y zona horaria única (Sonora)

**Ticket:** EQ-126 · BASE-17
**Lo usan:** HU4-4 (simulador: cambiar la hora simulada), HU4-12 (fuera de horario y siguiente apertura), HU5-5 (inactividad de 7 días) y las pruebas de HU 4, HU 5 y QA-2.
**Código:** `src/compartido/tiempo/reloj.js` y `src/compartido/tiempo/rutas-reloj.js`.

## 1. Decisiones

1. **Un solo reloj para el servidor.** `crearServidor` crea el reloj y lo pasa a todos los módulos. Ningún módulo nuevo debe usar `new Date()` o `Date.now()` para reglas de negocio: debe recibir `reloj` y llamar `reloj()`.
2. **Zona horaria única: `America/Hermosillo`.** Sonora está en UTC-7 todo el año, sin horario de verano.
   - **Guardar:** los instantes se guardan en UTC (ISO 8601 / `TIMESTAMPTZ`).
   - **Convertir:** solo se pasan a esta zona para decidir horarios o mostrarlos.
   - **Dónde se define:** la constante `ZONA_HORARIA_INSTITUCIONAL` vive en `src/compartido/tiempo/reloj.js`. HU 9 la reexporta, así que no hay dos valores.
3. **El frontend muestra las fechas en la hora de Sonora** (`timeZone: "America/Hermosillo"`), sin importar la zona del equipo de quien la usa.
4. **El reloj controlable solo existe fuera de producción.** Con `NODE_ENV=production` siempre se usa el reloj del sistema, aunque `SIRA_RELOJ_CONTROLABLE=true`.
5. **El tiempo simulado sigue corriendo.** El reloj guarda un desfase respecto a la hora real, así que las colas y esperas funcionan. En pausa se queda fijo.
6. **Las sesiones usan la hora real.** Adelantar el reloj 7 días para probar inactividad no cierra la sesión de quien prueba.
7. **Cada cambio manual publica `sistema.reloj.cambiado` en el bus.** Así una tarea programada (HU5-5) puede ejecutarse en ese momento sin esperar su siguiente ciclo.

## 2. Activarlo

En `.env`:

```dotenv
SIRA_RELOJ_CONTROLABLE=true
# Opcional: hora de arranque y si corre o se queda fija
SIRA_RELOJ_INICIO=2026-12-07T07:59:00-07:00
SIRA_RELOJ_AVANZA=true
```

Luego arranca el servidor con `node --env-file=.env src/index.js`.

## 3. API

Todas las rutas piden sesión. Sin el reloj controlable, solo funciona `GET`; las demás responden 404 `RELOJ_NO_CONTROLABLE`.

| Método y ruta | Cuerpo | Qué hace |
|---|---|---|
| `GET /api/v1/reloj` | — | Estado: `controlable`, `simulado`, `avanza`, `ahora` (UTC), `horaLocal`, `zonaHoraria`, `desfaseMs` |
| `PUT /api/v1/reloj` | `{ "instante": "2026-12-07T07:59:00-07:00", "avanza": false }` | Lleva el reloj a ese instante. `avanza` es opcional |
| `POST /api/v1/reloj/avanzar` | `{ "dias": 7 }`, `{ "horas": 1, "minutos": 30 }` | Adelanta (o atrasa con negativos), hasta un año por vez |
| `POST /api/v1/reloj/pausar` | — | Congela la hora simulada |
| `POST /api/v1/reloj/reanudar` | — | La hora simulada vuelve a correr |
| `DELETE /api/v1/reloj` | — | Vuelve a la hora real |

Errores (400): `INSTANTE_INVALIDO`, `DURACION_INVALIDA`, `AVANZA_INVALIDO`, `JSON_INVALIDO`. Cuerpo de más de 4 KB: 413.

**Evento `sistema.reloj.cambiado`** (versión 1):
`datos = { motivo: FIJAR|AVANZAR|PAUSAR|REANUDAR|RESTABLECER, anterior, ahora, zonaHoraria, cambiadoPor }`.

## 4. Uso en código y pruebas

```js
import { crearRelojControlable, partesEnZona, formatearEnZona } from "../src/compartido/tiempo/reloj.js";

const reloj = crearRelojControlable({ inicio: "2026-12-07T07:59:00-07:00", avanza: false });
const servidor = crearServidor({ relojControlable: reloj });   // o servidor.reloj
reloj.avanzar({ dias: 7 });
partesEnZona(reloj.ahora());        // { fecha: "2026-12-14", horaTexto: "07:59", nombreDia: "lunes", ... }
formatearEnZona(reloj.ahora());     // "lunes 14/12/2026 07:59 (America/Hermosillo)"
```

Las pruebas existentes que pasan `crearServidor({ reloj: () => ms })` siguen funcionando igual. Ese reloj no se puede mover por la API.

## 5. Pruebas

`test/base17-reloj-controlable.test.js` cubre:

- La zona horaria: la misma en HU 9, sin horario de verano y con cambio de día.
- Fijar, avanzar, pausar, reanudar y restablecer el reloj, y el aviso a los oyentes.
- La activación por entorno, que nunca ocurre en producción.
- La API: permisos, errores, evento publicado y que la sesión no se cierre.
- El efecto inmediato en el horario de HU 9: a las 07:59 está cerrado, a las 08:00 abierto y el sábado cerrado.

## 6. Pendiente para otros tickets

- **HU4-4 (simulador):** muestra la hora simulada (`GET /api/v1/reloj`) y los botones para moverla.
- **HU5-5:** se suscribe a `sistema.reloj.cambiado` para evaluar la inactividad en cuanto se mueve el reloj.
- **Otras pantallas:** `frontend/colaboradores/transferencia.js` y `baja.js` todavía usan la zona del navegador al mostrar fechas.
