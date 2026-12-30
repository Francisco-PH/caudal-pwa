# Caudal · Estado de la entrega

**30 de diciembre de 2026 · 0.3.0 para GitHub Pages**. Paquete compilado y verificado en Windows. Queda pendiente la aceptación en iPhone físico. La publicación en Pages se controla de forma manual.

## Estado del repositorio

La carpeta recibida era una copia de archivos sin `.git`. El historial anterior a la carga se conserva en el equipo. La rama pública empieza con una copia de la versión 0.2.1 verificada. El historial previo y los artefactos de Claude citados en la entrega anterior están fuera de esta carpeta. El remoto `origin` apunta a [Francisco-PH/caudal-pwa](https://github.com/Francisco-PH/caudal-pwa). El proyecto original `caudal` se conserva aparte. El nuevo flujo exige una ejecución manual sobre `main`. Ver [publicación en Pages](docs/DEPLOY.md).

## Abrir y verificar

Desde la raíz del proyecto, con Node 24.24.0 y npm 11.21.3 en la verificación local.

```sh
npm ci
npm run check
npx playwright install webkit chromium --only-shell
npm run test:browser
npm run test:pages
```

- `dist-preview/caudal-preview.html` se abre como archivo local para explorar la app con datos ficticios en memoria. La demo se reinicia al recargar.
- `artifacts/caudal-0.3.0.zip` reúne los once archivos de producción en la raíz del ZIP.
- `dist/` contiene la PWA. Para probar el almacenamiento normal en un origen local se puede usar `npx vite preview --host 127.0.0.1` y abrir la dirección indicada por Vite.
- `artifacts/qa/` contiene las capturas generadas por el recorrido en navegadores. Las referencias seleccionadas están en [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md).
- [Auditoría](docs/AUDITS.md) y [decisiones D-013 a D-022](DECISIONS.md) explican los cambios. La base y los respaldos siguen con esquema 1.

## Funciones nuevas

La versión 0.3.0 renueva la bienvenida, la navegación y la lectura del patrimonio en móvil y escritorio. La gráfica se puede recorrer por mes. Los importes de flujo, la campana de pendientes y los movimientos recientes abren directamente su detalle. La captura incorpora iconos por categoría y cuenta. Consulta [diseño](DESIGN.md) y [guía de uso](docs/USER_GUIDE.md).

La bienvenida y Ajustes incluyen una guía para instalar la PWA en iPhone. Ajustes separa el estado de uso sin red del permiso de almacenamiento persistente. La carpeta `/caudal-pwa/` usa su propia base y preferencias. Para traer un libro de la instalación original, sigue los pasos de [respaldo y traslado](docs/USER_GUIDE.md#instalar-en-el-iphone).

La captura rápida permite dividir un comprobante entre categorías, completar el restante y editar el reparto y sus MSI. El método de pago se guarda en el movimiento y se incluye en CSV. Inicio cambia el periodo de la gráfica y agrupa indicadores. Se reforzaron validación de importaciones, costos de venta, saldos, privacidad, instantáneas y recarga sin conexión.

## Límites y siguientes pasos

1. Completar las pruebas de [iPhone físico](docs/TEST_RESULTS.md#pendiente-en-iphone-físico) en una instalación de prueba. El navegador de Windows no cubre Safari instalado, VoiceOver ni la hoja de compartir de iOS.
2. Los datos son locales. No hay sincronización ni resolución de escrituras simultáneas de distintas ventanas. Mantener respaldos externos. El código de acceso protege la pantalla. El cifrado opcional cubre el archivo de respaldo.
3. Compras y ventas de instrumentos y pagos de crédito se consultan y pueden eliminarse si el libro lo permite. Su edición directa sigue pendiente. La corrección de un saldo inicial se hace por conciliación.
4. Precios y tipos de cambio manuales. Sin conexión bancaria, cálculo de pago mínimo ni notificaciones del sistema.
5. No se han probado bases reales, migración desde la instalación publicada, presión de almacenamiento de iOS ni rendimiento de esta versión con historiales grandes. Ver [TASKS.md](TASKS.md).
