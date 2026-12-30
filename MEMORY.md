# MEMORY.md — memoria persistente del proyecto

## Requisitos del producto
- Rigor financiero de nivel profesional: no simplificar conceptos; tratamiento contable correcto.
- Desarrollo multiplataforma (incluido Windows); dispositivo final iPhone; moneda base MXN;
  contexto mexicano (MSI, fechas de corte, IVA sobre intereses, CETES, FIBRAs, SPEI).
- Plataforma: PWA. Exportación CSV compatible con hojas de cálculo (UTF-8 con BOM).
- Autonomía amplia en decisiones técnicas; pedir aprobación solo para gastos, publicación,
  credenciales, acciones irreversibles.

## Decisiones vigentes (detalle en DECISIONS.md)
PWA local-first · partida doble · centavos enteros + BigInt escalado · gasto con tarjeta
devengado, MSI reconocido completo · costo promedio · precios manuales con origen visible ·
solo Preact en ejecución · CSP estricta sin red.

## Descubrimientos técnicos
- IndexedDB: un error síncrono dentro de una transacción NO la aborta; las escrituras ya
  encoladas se confirman. Siempre `tx.abort()` en el catch (corregido en db.ts).
- `naturalSign * 0` produce `-0`; normalizar con `|| 0` donde se muestra.
- WebKit (Safari 17+): cuota hasta 60 % del disco; `persist()` se concede por heurística
  (app de pantalla de inicio ayuda); la app instalada no comparte almacenamiento con Safari;
  borrar el ícono borra los datos.
- Entorno Claude en la nube: sin navegadores para Playwright (descarga bloqueada); la carpeta
  compartida no admite `.git` → `scripts/persist.sh` (bundle + árbol).
- Vista previa como artefacto de Claude: iframe sin confirm(), descargas ni Web Share; rutas por
  hash no confiables → modo `VITE_PREVIEW` con rutas en memoria y almacenamiento en memoria.
- PBKDF2 210k en happy-dom es lento: pruebas que lo usan deben esperar por condición.

## Problemas encontrados y soluciones (auditoría ciclo 2)
Conciliación de inversiones duplicaba plusvalía → conciliar solo efectivo. PNGI en 0 al dar de
alta tarjeta → saldo al corte fechado en el corte + plan MSI de alta. Aportación neta ignoraba
ventas. Promedios dividían entre 3 sin historia. IVA no nivelado. Presupuestos anidados
duplicaban. Instantáneas diarias expulsaban las protectoras (comparación UTC vs local).
Respaldo malformado podía dejar la app en blanco → validación total + ErrorBoundary.

## Lecciones
- Probar el paquete construido, no solo el código fuente: la prueba de humo del HTML minificado
  encontró una carrera init/suscripción y la falta de structuredClone que las pruebas unitarias no veían.
- Una auditoría independiente con probes numéricos encontró 18 problemas reales tras 76 pruebas
  verdes: las pruebas cubrían lo que se diseñó, no los flujos de alta reales. Probar flujos de
  onboarding con fechas reales (corte ya pasado, crédito a mitad de plazo).

## Para continuar
Ver HANDOFF.md § Próximos pasos.

## Revisión de la entrega 0.2.0 · 29-dic-2026
- En Windows se recibió un árbol sin historial. Se guardó el original en un commit local. No se configuró remoto ni se publicó.
- El tiempo de una escritura en IndexedDB varía. En las pruebas espera `store.whenIdle()` y el resultado visible. Los retardos fijos provocaban fallos entre pruebas.
- `getAll()` devuelve movimientos en orden de clave. Para reproducir el costo de ventas se ordena por fecha, creación e id. El precio y el tipo de cambio corregidos reemplazan las cotizaciones del mismo día.
- Los identificadores ISO de instantáneas pueden coincidir al guardar dos veces muy rápido. Se avanza un milisegundo con la última clave dentro de la transacción.
- El motor de Chromium fallaba sin red cuando los recursos tenían `Vary: Origin`. La caché actual solo acepta rutas estáticas del paquete y normaliza el fragmento de navegación. Mantener el ensayo de recarga directa en `#/movimientos`.
- Hay navegadores de prueba disponibles en esta máquina. Ejecutar `npm run test:browser` después de `npm run check`. Ambos reconstruyen `dist/` y deben correr en secuencia.

## PWA 0.2.1 · 29-dic-2026
- Proyecto independiente `Francisco-PH/caudal-pwa`. Mantener intacto `Francisco-PH/caudal`. El despliegue exige una ejecución manual en Actions. Revisar [docs/DEPLOY.md](docs/DEPLOY.md) antes de publicar.
- Las rutas del mismo dominio comparten almacenamiento web. El nombre de la base, la última cuenta y los contadores de bloqueo se distinguen para la nueva ruta. Usar un respaldo para trasladar el libro.
- Ejecutar `npm run check`, `npm run test:pages` y `npm run test:browser` en secuencia. Ambas pruebas de navegador ocupan el puerto 4317. Comprobar la recarga y la apertura de una pestaña nueva sin red.
- En 375 px las instrucciones al pie de la bienvenida quedaban detrás de la barra inferior. La guía se abre desde la cabecera. En las pruebas seleccionar Movimientos dentro de la navegación porque Inicio también tiene un acceso con ese nombre.
- La rama pública parte del árbol revisado, con correo noreply. Mantener el historial anterior solo en local. El flujo de verificación de la rama principal carece de permisos de publicación.

## Rediseño 0.3.0 · 30-dic-2026
- La bienvenida tiene una acción directa para restaurar desde Ajustes. La ruta `#/mas/ajustes/respaldo` desplaza la vista a la sección de respaldos.
- La tarjeta mensual enlaza a `#/movimientos/expense/AAAA-MM` o `#/movimientos/income/AAAA-MM`. La lista admite búsqueda sin acentos. Al cambiar el filtro se ocultan los totales generales del mes para evitar confundirlos con un subtotal.
- El título de las hojas debe fijar su propio color de texto. De lo contrario hereda el blanco de la cabecera de bienvenida. Mantener la ilustración de la tarjeta dentro de su ancho.
- Las reglas comunes viven en `styles.css`. La identidad, composición adaptable y estilos específicos se documentan en `dashboard.css` y `DESIGN.md`.
