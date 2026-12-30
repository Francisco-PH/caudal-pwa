# TASKS

## Completadas · Rediseño 0.3.0 · 30-dic-2026
- [x] Rediseñar la experiencia completa de Caudal, desde la bienvenida y el resumen hasta el registro, la navegación, la consulta y los ajustes. Verificar accesibilidad, persistencia y uso sin conexión.

## Completadas · 0.2.1 · 29-dic-2026
- [x] Crear el repositorio separado de GitHub y preparar el flujo de publicación manual.
- [x] Verificar el manifiesto, los íconos, el alcance de la caché y el arranque sin red en `/` y `/caudal-pwa/`.
- [x] Separar el almacenamiento de la app original, documentar el traslado mediante respaldo y añadir la guía de instalación en la interfaz.

## Completadas · 0.2.0 local · 29-dic-2026
- [x] Validar cuentas, referencias, importes y costo histórico antes de escribir o restaurar.
- [x] Proteger los reemplazos y borrados con instantáneas, incluso sin movimientos.
- [x] Registrar y editar un gasto dividido en varias categorías con MSI y método de pago.
- [x] Mostrar una gráfica de patrimonio con periodo seleccionable, mejorar contraste y ocultar importes en vistas secundarias.
- [x] Probar el paquete sin conexión y guardar capturas con WebKit y Chromium.
- [x] Actualizar instrucciones, auditoría, diseño y guía de uso.

## Bloqueadas (necesitan al usuario)
- [ ] Verificación en iPhone real (lista en `docs/TEST_RESULTS.md` § Pendiente en iPhone físico).

## Pendientes (siguiente fase, ver ROADMAP F2)
- [ ] Editar compras, ventas y pagos de crédito con validación de operaciones posteriores.
- [ ] Editar el saldo inicial de una cuenta existente (hoy: conciliar).
- [ ] Reglas de categorización automática al importar CSV.
- [ ] Comparación de capturas contra una referencia aprobada por plataforma. Se generan imágenes y se comprueba geometría.
- [ ] Comprobar escrituras desde dos ventanas independientes. La cola actual abarca un solo store.
- [ ] Cetes: estimar precio con tasa de colocación y días por vencer.

## Completadas (v0.1)
- [x] Publicada en GitHub Pages con despliegue automático tras `npm run check`.
- [x] Harness: AGENTS, CLAUDE, MEMORY, ROADMAP, TASKS, ARCHITECTURE, DESIGN, DECISIONS, HANDOFF; `npm run check`; `scripts/persist.sh`.
- [x] Dominio contable de partida doble con pruebas (87).
- [x] IndexedDB atómico con migraciones e instantáneas; respaldo JSON/cifrado/CSV; importación CSV.
- [x] Interfaz completa: Inicio, Movimientos, Cuentas (tarjetas, créditos, conciliación), Inversiones, Presupuestos, Metas, Análisis, Planeación, Recurrentes, Categorías, Ajustes; bloqueo; modo privado; claro/oscuro.
- [x] PWA: manifest, íconos, service worker generado, CSP.
- [x] Auditoría independiente: 18 hallazgos corregidos con pruebas de regresión.
- [x] Vista previa en un solo HTML como artefacto privado, con prueba de humo en `npm run check`.
- [x] Recordatorio de respaldo en Inicio (14 días).
