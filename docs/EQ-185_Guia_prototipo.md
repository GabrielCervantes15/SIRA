# EQ-185 · HU11-2 — Prototipo del módulo de métricas

Equipo 4 · SIRA · Sprint 3 · 2 puntos · Nomar Alberto Limón Quintero.

## Alcance
Prototipo independiente basado en la captura Figma Administrador–Métricas y el documento `docs/decisiones/EQ-184_HU11-1_definicion_funcional.md`. No cambia frontend, backend, datos semilla ni CI. Las fórmulas siguen la definición EQ-184 entregada; la aprobación del PO no se presume. Los controles de rol, carga y error son exclusivamente simulaciones visuales, no seguridad o comunicación real.

## Ejecución
Desde la raíz de SIRA, con Node.js 20 o superior:

```sh
node prototipos/metricas/servidor.js
```
Abrir http://localhost:8004. Seleccionar el icono de gráficas en la barra superior. No se necesita Docker ni instalar paquetes. Los controles de demostración están debajo del listado de colaboradores. En móvil, cerrar el panel para cambiar un escenario y volver a abrirlo.

## Diseño
- Panel derecho sobre Colaboradores, cabecera Métricas, botón cerrar, tarjeta gris clara, anillo verde/gris, porcentaje y conteo, semestre azul.
- Sección desplegable «Más filtros» para campus, carrera y colaborador. Cinco indicadores adicionales en tarjetas con desplazamiento interno. No se alteran las vistas productivas.
- Fondo de referencia con nombres ficticios y avatares de iniciales, no fotografías ni registros personales reales. Los filtros de fondo salvo búsqueda son representaciones estáticas.
- Los periodos y cupos de demostración son ficticios; no se vinculan a los códigos institucionales. «Alumnos aceptados» significa expedientes en ACEPTADA, no matrícula.

## Validación manual
| Acción | Resultado esperado |
|---|---|
| Abrir icono de gráficas | 15%, 300 de 2,000, Agosto–Diciembre 2027 |
| Consultar indicadores adicionales | 30%, 10%, 40%, 60%, 75% |
| Cambiar semestre | Cambia la cohorte de 1,000 a 400 expedientes |
| Abrir Más filtros, elegir campus y carrera | Se recalculan conteos y cupo según intersección |
| Elegir colaborador o Sin asignar | M01 N/D; los demás indicadores se recalculan |
| Limpiar filtros | Restaura filtros opcionales, conserva semestre |
| Escenario Sin solicitudes | M01 0% con cupo conocido; M02–M06 N/D |
| Cupo sin configurar o en cero | M01 N/D y motivo |
| Cupo superado | 3,750% en periodo inicial y filtros limpios; anillo lleno |
| Estado desconocido | Aviso y M02–M05 N/D |
| Cargando o Error de consulta | No se presentan indicadores ficticios; reintentar restaura escenario normal |
| Rol Colaborador o Sin sesión | Icono oculto y, si el panel estaba abierto, acceso denegado |
| Cerrar o Escape | Se cierra el panel y se restaura el foco al icono si disponible |
| Pantalla móvil | Panel de ancho disponible y desplazamiento interno |

## Pruebas automatizadas
```sh
node --test test/eq185-prototipo-metricas.test.js
npm test
npm run lint
```
Se verificaron ocho pruebas de cálculo, deduplicación, filtros, cupo incompleto, cupo cero, ausencia de solicitudes, sobrecupo y estados desconocidos. Se comprobó el HTML autónomo en Chromium con carga de contenido (la navegación file:// está restringida en el entorno de prueba). El lint del proyecto no recorre prototipos; verificar sus cuatro JS mediante `node --check`.

## Entrega a Sebastián y Leonel
`datos.js` es un conjunto de demostración de 1,400 expedientes y 16 ofertas. `reglas.js` produce conteos y seis indicadores con estructura de EQ-184. `app.js` consume ese resultado local. En EQ-189 reemplazar esa fuente por la respuesta autorizada de los endpoints EQ-187/EQ-188 y utilizar catálogos reales. No incorporar los controles demo ni confiar en el selector de rol para autorización. EQ-190 debe validar los datos reales, filtros, seguridad y aceptación del PO.
