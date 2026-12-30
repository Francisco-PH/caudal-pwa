# Resultados de pruebas · Caudal 0.3.0

**30 de diciembre de 2026.** Windows, Node 24.24.0, npm 11.21.3 y datos ficticios. La verificación se ejecutó contra esta copia local y su paquete de producción.

| Control | Resultado |
|---|---|
| `npm run check` | **CHECK OK**, TypeScript estricto, 135 pruebas en 8 archivos y dos compilaciones |
| `npm run test:browser` | **BROWSER OK**, 8 recorridos en `/` y 72 capturas |
| `npm run test:pages` | **BROWSER OK**, 8 recorridos en `/caudal-pwa/` y 72 capturas |
| `npm audit` | 0 vulnerabilidades reportadas al consultar las dependencias del proyecto |
| Paquete | 11 archivos, 193 KiB de JavaScript incluyendo el service worker, límite de 400 000 bytes |
| Vista previa | Inicio, navegación de las 4 pestañas, 7 secciones secundarias, captura rápida y 0 alertas |

En el control de 0.2.1 se abrió `dist-preview/caudal-preview.html` directamente desde disco, sin red, en WebKit y Chromium. Se verificaron el patrimonio de la demo, la entrada a captura y la apertura del editor de reparto.

La ejecución inicial del árbol recibido pasó 85 de 87 pruebas. Dos pruebas de interfaz comprobaron el estado antes de que terminara IndexedDB. Se sustituyó esa espera por la cola de escritura y una aserción del resultado. La suite conserva los 87 casos y añade 48.

## Cobertura automatizada

| Suite | Pruebas | Qué cubre |
|---|---|---|
| `money.test.ts` | 26 | Parseo de importes es-MX (miles, coma decimal, paréntesis, redondeo), formato, reparto sin perder centavos, BigInt, valor de mercado, divisas, fechas y fin de mes |
| `ledger.test.ts` | 12 | Partida doble, validación, transferencias ≠ ingreso/gasto, pago de tarjeta sin duplicar, aportaciones, valuación a mercado y descomposición patrimonial sin residuo, costo promedio y ventas con ganancia/pérdida, pagos de crédito con IVA, saldos iniciales y conciliación, gastos divididos, multimoneda |
| `credit-planning.test.ts` | 9 | Cortes y fechas límite en meses cortos, MSI facturados por corte, pago para no generar intereses, amortización al centavo (100 000 al 12 % 12 meses = 8 884.88), IVA, abonos a capital, tasa cero, capacidad de endeudamiento, interés compuesto, metas, CETES |
| `budgets-io.test.ts` | 17 | Datos de ejemplo íntegros, identidades patrimoniales, series, distribución, MSI, patrones, presupuestos y proyección, metas y fondo de emergencia, recurrentes (día ancla, quincenal), respaldo JSON ida y vuelta, rechazo de respaldos corruptos, cifrado AES-GCM, CSV export/import y duplicados |
| `storage.test.ts` | 6 | Separación de instalaciones, compatibilidad con las rutas anteriores, IndexedDB sobrevive a cerrar y reabrir, commits atómicos ante error, borrado, rotación de instantáneas, almacenamiento en memoria |
| `audit-regressions.test.ts` | 10 | Un caso por hallazgo de la auditoría: conciliación de inversiones, alta de tarjeta con corte pasado y MSI, aportación neta con ventas, promedios sin historia, pago nivelado con IVA, divisas sin tipo de cambio previo, presupuestos anidados, validación total del respaldo, fórmulas en CSV, instantáneas protectoras |
| `ui.test.tsx` | 16 | Exploración mensual del patrimonio, agenda, detalle de recientes, filtros de gastos, búsqueda sin acentos.  Flujos completos en DOM (happy-dom) + IndexedDB: bienvenida → cuenta → gasto en 3 toques → persistencia tras reabrir; deshacer; transferencia a tarjeta = pago; compra a MSI; navegación por las 14 pantallas; ocultar importes; presupuesto; bloqueo con código (el código no se guarda en claro); alta de tarjeta con MSI en curso, edición de un gasto dividido y su plan, privacidad en vistas secundarias, saldo mal escrito y doble toque |
| `release.test.ts` | 39 | Límites seguros, centavos y escalas, importaciones incompletas, cargos y abonos, costo histórico, instantáneas, concurrencia, fallos de escritura, meses cortos, fecha de reporte, divisas, presupuestos y proyecciones |
| **Total** | **135** | |

## Aceptación en navegador

Se sirve `dist/` en `127.0.0.1:4317`. Playwright 1.66.1 abre un perfil temporal por combinación. Se fija la fecha ficticia de la demo en el 29 de diciembre y se activa la preferencia de movimiento reducido.

| Motor | 375 × 667 claro | 375 × 667 oscuro | 430 × 932 claro | 430 × 932 oscuro |
|---|---|---|---|---|
| WebKit | Pasa | Pasa | Pasa | Pasa |
| Chromium | Pasa | Pasa | Pasa | Pasa |

En cada recorrido se comprueban bienvenida, carga de ejemplo, Inicio, visibilidad de la cuenta seleccionada, reparto de un gasto a MSI, guardado, detalle, cierre con Escape y navegación. Al quedar la página bajo control del service worker se desactiva la red y se recarga Movimientos. Se cierra la pestaña, se abre otra desde la URL inicial del manifiesto, se exige recuperar el gasto desde IndexedDB y se comprueba que el modo privado oculte las dos cifras de la cabecera de Inicio.

La matriz se ejecutó dos veces, en la raíz y bajo la ruta prevista de Pages. Se validaron el manifiesto, el alcance y el script del service worker, la guía de instalación, la indicación de disponibilidad sin red y el mantenimiento de la última cuenta de la ruta original. La prueba utiliza un servidor de producción local. No requiere publicar la aplicación.

Ambos motores comprueban desbordamiento horizontal en contenedores principales, alertas inesperadas, excepciones de página y peticiones HTTP fuera de la ruta de instalación. En 375 px y tema claro se selecciona un CSV ficticio y se comprueba que cambiar la cuenta invalida la vista previa pendiente.

En Chromium de 375 px, axe-core 4.14.1 comprobó 16 vistas por tema y ruta con las etiquetas WCAG 2.0 y 2.1 A y AA. Sin infracciones detectadas por esas reglas. La revisión automática se complementa con inspección visual y pruebas manuales de tecnología asistiva.

Las capturas completas quedan en `artifacts/qa/` y `artifacts/qa/pages/`. Se conservaron ocho referencias de WebKit con datos de la semilla. El recorrido detecta desbordamientos y cambios funcionales. La comparación de imágenes es manual.

| Inicio claro · 375 px | Inicio oscuro · 430 px |
|---|---|
| ![Patrimonio y saldos](capturas/inicio-claro.png) | ![Patrimonio con tema oscuro](capturas/inicio-oscuro.png) |

[Captura rápida](capturas/captura.png) · [Gasto dividido en tres mensualidades](capturas/reparto.png)

| Guía de instalación · 375 px | Estado sin conexión · 375 px |
|---|---|
| ![Pasos para instalar desde Safari](capturas/instalacion.png) | ![Ajustes con el uso sin conexión listo](capturas/estado-pwa.png) |

## Verificación del rediseño

El primer recorrido de la versión 0.3.0 detectó un desborde del adorno del panel de patrimonio y texto blanco heredado en el título de la guía de instalación. Se acotó la ilustración al ancho del panel y se fijó el color de la hoja. Se mantuvieron las comprobaciones de geometría y contraste.

En Chromium de escritorio se comprobó la selección mensual por teclado, volver a hoy, abrir y cerrar la agenda, abrir gastos del mes, limpiar filtros y buscar sin acentos. Se verificó el ancho del documento a 375, 390, 430, 960, 1024, 1200 y 1440 px. [Captura de escritorio](capturas/escritorio.png) · [Nueva bienvenida](capturas/bienvenida.png).

## Reproducción

```sh
npm ci
npm run check
npx playwright install webkit chromium --only-shell
npm run test:browser
npm run test:pages
npm audit
```

`check` verifica además las dimensiones de los PNG, los enlaces del manifiesto y del ícono para iOS, la lista de archivos precargados, la presencia de CSP, dependencias de ejecución y referencias externas en el paquete. Los comandos de compilación se ejecutan en secuencia. La auditoría de npm requiere acceso al registro.

## Pendiente en iPhone físico

Usar una instalación de prueba y la semilla ficticia. Registrar modelo, versión de iOS, resultado y capturas sin datos personales.

- Apariencia real en Safari iOS (tipografía New York, safe areas, modo oscuro, desenfoque de la barra).
- Instalación "Agregar a inicio", arranque sin conexión con el service worker, concesión de `persist()`.
- Hoja de compartir para exportar respaldos (Web Share con archivos) y selector de archivos para importar.
- Teclado numérico y desplazamiento de hojas modales con gestos.
- VoiceOver y tamaños de texto grandes (Dynamic Type no aplica a web; se respeta el zoom).
