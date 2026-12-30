# Arquitectura de Caudal

## Visión general
PWA estática (HTML + JS + CSS) que corre por completo en el dispositivo. Sin servidor, sin
cuentas, sin red en tiempo de ejecución. Los datos viven en IndexedDB del origen donde se
instale la app.

```
src/
  domain/      lógica pura y probada
    money.ts       enteros, reparto de importes, escalas, precio implícito y divisas
    dates.ts       fechas de calendario ISO, aritmética de meses con fin de mes
    types.ts       modelo de datos (cuentas, movimientos, instrumentos, planes MSI…)
    ledger.ts      partida doble: validación, saldos, constructores de movimientos
    valuation.ts   precios, tipos de cambio, valor de mercado de cuentas e instrumentos
    reports.ts     patrimonio, flujos, variación patrimonial, distribución, patrones
    credit.ts      cortes, fechas límite, MSI, pago para no generar intereses
    planning.ts    amortización (francés, IVA), interés compuesto, metas, capacidad
    budgets.ts     presupuestos (proyección de cierre) y metas de ahorro
    recurring.ts   plantillas recurrentes (semanal, catorcenal, quincenal, mensual, anual)
    integrity.ts   revisión de consistencia y validación de respaldos importados
    io.ts          respaldo JSON, cifrado AES-GCM, CSV export/import
    defaults.ts    categorías iniciales para México
    seed.ts        datos de ejemplo ficticios
  storage/db.ts  IndexedDB: stores por entidad, commits atómicos, migraciones, instantáneas
  state/store.ts fuente de verdad en memoria; valida → escribe → emite
  ui/            Preact: pantallas, hojas modales, gráficas SVG propias
tests/           Vitest: dominio, almacenamiento (fake-indexeddb) e interfaz (happy-dom)
scripts/         check.mjs (puerta de calidad), persist.sh, icons.py, build-preview.mjs
```

## Tecnología
| Capa | Elección | Motivo |
|---|---|---|
| Plataforma | PWA instalable | Se desarrolla desde Windows, sin Mac ni cuota de Apple Developer; se instala desde Safari. Ver DECISIONS D-001. |
| UI | Preact 10 + TypeScript | API de React en 4 KB; sin runtime pesado. |
| Build | Vite 8 | Rápido, estándar, sin plugins de terceros (el SW se genera con un plugin propio de 40 líneas). |
| Datos | IndexedDB nativo | Transacciones atómicas multi-store, sin límite de 5 MB de localStorage. |
| Pruebas | Vitest + fake-indexeddb + happy-dom | Dominio, persistencia y flujos de interfaz. |
| Navegadores | Playwright + axe-core | Paquete en WebKit y Chromium con datos ficticios y servidor local. |

Dependencias de ejecución: **solo `preact`**. `npm audit`: 0 vulnerabilidades.

## Modelo de datos
- **Account**: cuentas de balance (activos/pasivos), categorías (ingreso/gasto, con
  subcategorías vía `parentId`) y cuentas del sistema (capital y resultados especiales).
- **Transaction**: fecha, descripción, tipo y `postings[]`. Cada posting: cuenta, importe
  en unidades menores con signo (cargo +, abono −), moneda, y opcionalmente instrumento + cantidad.
- **Holding** (instrumento), **PriceQuote** (precio con fecha y origen `manual|estimate|market`),
  **FxRate**, **InstallmentPlan** (MSI), **Budget**, **Goal**, **Recurring**, **Settings**.

Invariantes verificadas en `integrity.ts` y pruebas:
1. Cada movimiento suma cero por moneda.
2. La moneda del posting coincide con la de su cuenta.
3. Un instrumento solo se asienta en su cuenta de inversión; ninguna posición queda negativa.
4. Balance de comprobación global = 0 por moneda.

## Tratamiento contable
| Evento | Asientos | Efecto |
|---|---|---|
| Gasto con débito/efectivo | Gasto +, Banco − | Gasto y salida de efectivo |
| Gasto con tarjeta | Gasto +, Tarjeta − | Gasto (devengado) al comprar; sin salida de efectivo |
| Pago de tarjeta | Tarjeta +, Banco − | Solo salida de efectivo y reducción de pasivo; **no** es gasto |
| Transferencia propia | Destino +, Origen − | Ni ingreso ni gasto |
| Aportación a inversión | Inversión +, Banco − | Ni gasto ni ingreso; "aportación neta" |
| Compra de instrumento | Instrumento (+costo, +cantidad), efectivo − | Costo capitaliza comisiones |
| Venta | Destino +neto, Instrumento −costo promedio, Ganancia realizada −(neto−costo) | Ingreso por la ganancia |
| Dividendo / interés | Cuenta +, Rendimientos − | Ingreso por rendimiento |
| Pago de crédito | Crédito +capital, Intereses +(interés+IVA), Banco − | Solo intereses son gasto |
| Saldo inicial | Cuenta ±, Saldos iniciales ∓ (capital) | No es ingreso |
| Conciliación | Cuenta ±, Ajustes (capital) o "Sin categoría" | Elección explícita del usuario |
| Cambio de divisas | Cada moneda cuadra contra "Conversión de divisas" en esa moneda | Ni ingreso ni gasto |
| MSI | Gasto completo al comprar; plan MSI calcula lo exigible por corte | PNGI excluye mensualidades no facturadas |

**Patrimonio** = activos (inversiones a valor de mercado) − pasivos.
**Variación patrimonial** = resultado (ingresos − gastos) + Δ plusvalía no realizada +
saldos iniciales/ajustes + efecto cambiario. La prueba `netWorthChange … other = 0` verifica
que la descomposición cierra sin residuo cuando no hay divisas.

## Persistencia e iOS
- La instalación de Pages en `/caudal-pwa/` selecciona el nombre `caudal-pwa` en IndexedDB y el mismo prefijo en localStorage. Las demás rutas conservan `caudal`. No se comparten libros por accidente ni se migra un libro sin intervención del usuario. Las rutas del mismo origen comparten permisos del navegador.
- IndexedDB con `DB_VERSION` y mapa `MIGRATIONS`. Cada cambio lógico = una transacción IDB.
  Errores síncronos abortan explícitamente la transacción (bug encontrado y corregido en la
  auditoría 1: sin `abort()` las escrituras previas se confirmaban).
- `navigator.storage.persist()` al iniciar. WebKit lo concede por heurística, en particular a
  apps abiertas desde la pantalla de inicio; los orígenes persistentes quedan protegidos de la
  expulsión por inactividad o presión de almacenamiento.
- Cuota (Safari/iOS 17+): hasta 60 % del disco para apps de navegador; la app de pantalla de
  inicio tiene las mismas cuotas que en el navegador, pero **su almacenamiento está separado
  del de Safari**: los datos capturados en Safari no aparecen en la app instalada.
- Las instantáneas diarias se crean al iniciar con movimientos. Antes de una importación, restauración, eliminación o edición de movimientos se crea una protectora. Cada grupo conserva hasta 12 puntos. Si falla una protectora, la operación se cancela. Respaldo externo: JSON (opcionalmente AES-256-GCM + PBKDF2 600 000 iter.)
  y CSV para Excel. Si se elimina la app de la pantalla de inicio, iOS borra sus datos: el
  respaldo externo es la única protección contra esa pérdida.
- La app normal se detiene con una opción de reintento si no puede abrir IndexedDB. Solo la demo y las pruebas usan memoria por elección explícita.

## Seguridad
- CSP estricta (`default-src 'self'`, sin scripts inline, `connect-src 'self'`).
- Cero dependencias de terceros en ejecución salvo Preact; sin CDNs ni analítica.
- El código de bloqueo se guarda como hash PBKDF2 (210 000 iter., sal aleatoria) con retraso
  creciente tras 5 intentos. Es una pantalla de privacidad: la protección real en reposo es el
  cifrado del iPhone. El hash no se exporta en respaldos.
- Se validan las colecciones del respaldo, ids, referencias, estructuras de cuentas, periodos, monedas y asientos. Las preferencias de bloqueo se conservan en el dispositivo de destino.
- La cola de `AppStore` construye la propuesta sobre el último estado confirmado. `checkIntegrity` revisa el conjunto y reproduce las posiciones por fecha, creación e id. Una venta sin unidades suficientes o con costo histórico inconsistente detiene la escritura antes del commit. La cola solo coordina la instancia actual.

## Service worker
La compilación calcula una huella con los nombres y el contenido de JavaScript, CSS, HTML, manifiesto e íconos. Cada ámbito de instalación conserva su propia caché. La instalación solo avanza cuando ha precargado todos los recursos. El manifiesto y el registro del service worker se resuelven en la carpeta del sitio.
La navegación de la PWA consulta la red y puede volver al HTML precargado de esa versión. Para verificar la ruta se separan la búsqueda y el fragmento del hash. Los recursos estáticos se buscan primero en la caché de la instalación. El ajuste de `Vary` se limita a los archivos precargados. `scripts/browser-check.mjs` prueba la recarga directa de Movimientos y una nueva apertura desde el manifiesto con la red desactivada. Ajustes identifica cuándo el service worker de la ruta actual controla la página. Esta comprobación es independiente del permiso de persistencia de IndexedDB.

## Limitaciones conocidas
Ver `HANDOFF.md` § Limitaciones.
