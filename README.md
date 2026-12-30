# Caudal · 0.3.0

[Bienvenida](docs/capturas/bienvenida.png) · [Modo oscuro](docs/capturas/inicio-oscuro.png) · [Guía visual](DESIGN.md)

![Inicio de Caudal en escritorio con datos ficticios](docs/capturas/escritorio.png)

**PWA para iPhone.** [Publicación manual en GitHub Pages](docs/DEPLOY.md) · [Instalación y traslado de datos](docs/USER_GUIDE.md#instalar-en-el-iphone).

Consulta [estado y pendientes](HANDOFF.md), [resultados de pruebas](docs/TEST_RESULTS.md) y [guía de uso](docs/USER_GUIDE.md).

Finanzas personales privadas para iPhone. PWA local-first: tus datos viven solo en tu dispositivo.

Patrimonio neto explicado, flujo de efectivo, tasa de ahorro, tarjetas con fecha de corte y
pago para no generar intereses (con meses sin intereses), créditos con amortización e IVA,
inversiones a costo promedio con plusvalía no realizada, presupuestos con proyección de cierre,
fondo de emergencia, metas, simuladores y respaldo cifrado. Contabilidad de partida doble con
centavos enteros: una transferencia nunca se cuenta como gasto y un pago de tarjeta nunca
duplica la compra.

## Requisitos para desarrollar (Windows, macOS o Linux)
- Node.js 22.12 o superior (verificado con 24.24.0 en Windows).
- Git.

```bash
# Desde la raíz del proyecto
npm ci
npm run dev        # servidor de desarrollo en http://localhost:5173
npm run check      # tipos, pruebas, build, verificación del paquete y vista previa
npm run build      # genera dist/ (lo que se publica)
npm run preview    # sirve dist/ en http://localhost:4173
npm run build:preview  # un solo HTML con datos ficticios (vista previa)
npx playwright install webkit chromium --only-shell  # una vez, para las pruebas de navegador
npm run test:browser   # 8 recorridos sobre la raíz del sitio
npm run test:pages     # 8 recorridos sobre /caudal-pwa/
```

## Instalar en el iPhone
La [guía de publicación](docs/DEPLOY.md) explica cómo servir la versión de producción por HTTPS. El flujo de GitHub Actions necesita una ejecución manual. El archivo de vista previa es una demo temporal.

1. En Safari abre el sitio publicado y elige **Compartir → Agregar a Inicio**.
2. Activa **Abrir como app web** si aparece y toca **Agregar**.
3. Abre el ícono con conexión y verifica **Más → Ajustes → Instalación → Uso sin conexión · Listo**.
4. Si ya usabas Caudal, exporta un respaldo cifrado de la instalación anterior y restáuralo en la nueva. Las rutas `/caudal/` y `/caudal-pwa/` mantienen libros separados. Conserva el respaldo externo.

## Manual básico
- **＋ (centro):** registra gasto, ingreso o transferencia. Monto con el teclado, categoría,
  Guardar. Usa **Dividir gasto** para repartir un solo pago y **Detalles** para indicar el método de pago. En tarjetas puedes elegir meses sin intereses.
- **Inicio:** patrimonio neto y su evolución, el mes en curso, qué movió tu patrimonio,
  pendientes (pagos de tarjeta, recurrentes, presupuestos en riesgo), indicadores y distribución.
- **Movimientos:** busca y filtra; toca uno para editarlo o ver sus asientos contables.
- **Cuentas:** saldos por grupo. En cada cuenta: conciliar saldo, estado de la tarjeta,
  proyección del crédito, registrar pagos. Inversiones desde Inicio o la cuenta de inversión.
- **Inversiones:** agrega instrumentos, registra compras, ventas, dividendos y precios.
- **Más:** presupuestos, metas, análisis, planeación, recurrentes, categorías, ajustes y respaldo.
- **Privacidad:** el ojo en Inicio oculta importes; en Ajustes puedes activar un código de bloqueo.

Más detalle en `docs/USER_GUIDE.md`. Arquitectura en `ARCHITECTURE.md`; estado y pendientes en `HANDOFF.md`.
