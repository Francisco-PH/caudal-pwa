# Registro de decisiones

Formato: contexto → decisión → alternativas → consecuencias.

## D-001 · PWA instalable como primera versión
- **Contexto:** desarrollo desde Windows; destino iPhone; sin presupuesto declarado.
- **Decisión:** PWA local-first, instalable desde Safari ("Agregar a inicio").
- **Alternativas:** SwiftUI nativa (requiere Mac/Xcode y cuenta de desarrollador de 99 USD/año
  para instalar más de 7 días); React Native/Expo (requiere build en la nube de Expo o Mac para
  iOS, y TestFlight/App Store para uso continuo); Flutter (mismas restricciones de firma).
- **Consecuencias:** sin costos ni firma; actualización inmediata; acceso a IndexedDB, Web
  Crypto y service worker. Sin Face ID nativo, widgets ni notificaciones locales programadas
  (iOS 16.4+ soporta push web, pero requiere servidor). El dominio puro en TypeScript permite
  reutilizarlo en React Native o una WebView nativa más adelante. El usuario confirmó la PWA.

## D-002 · Contabilidad de partida doble
- **Decisión:** todo movimiento es un conjunto de asientos balanceados; las categorías son cuentas.
- **Alternativas:** modelo de "transacción con monto y categoría" (más simple, pero obliga a
  reglas especiales para transferencias, pagos de tarjeta e inversiones y es propenso a duplicar).
- **Consecuencias:** transferencias, pagos de tarjeta y aportaciones no se cuentan nunca como
  gasto por construcción; el patrimonio y la variación patrimonial se explican sin residuo.

## D-003 · Dinero en enteros, escalas fijas para precios
- **Decisión:** importes en centavos (`number` entero con verificación de rango seguro);
  precios y tipos de cambio en 1e-8 (`BigInt`), cantidades en 1e-6. Redondeo half away from zero.
- **Alternativa:** librería decimal (big.js/decimal.js): dependencia extra sin ganancia real con
  las escalas fijas.

## D-004 · Gasto con tarjeta = devengado; MSI reconocido completo al comprar
- **Decisión:** el gasto se reconoce al consumir (fecha de compra), no al pagar la tarjeta. Una
  compra a MSI se reconoce completa; el plan MSI solo afecta el "pago para no generar intereses".
- **Alternativa:** prorratear el gasto MSI por mes. Rechazada como regla por defecto porque
  distorsiona el patrimonio (la deuda existe completa desde la compra). Se podría ofrecer una
  vista "gasto prorrateado" como análisis (ROADMAP).

## D-005 · Costo promedio ponderado para inversiones
- **Decisión:** costo promedio (consistente con la práctica fiscal mexicana de costo promedio de
  adquisición); comisiones de compra capitalizadas; ganancia realizada como ingreso.
- **Consecuencia:** plusvalía no realizada fuera del libro (valuación), reflejada en patrimonio.

## D-006 · Sin precios de mercado automáticos en v1
- **Decisión:** precios capturados a mano con fecha y origen visibles ("Precio manual",
  "Estimado", "A costo"), aviso de desactualización a 7 días. Las operaciones registran un precio
  implícito como "Estimado".
- **Motivo:** cualquier API de cotizaciones (Banxico SIE, Yahoo, Alpha Vantage…) exige clave o
  proxy y revela el portafolio a un tercero; con CSP `connect-src 'self'` no hay salida de datos.
- **Siguiente paso:** opción explícita para consultar precios por clave de emisora únicamente
  (sin cantidades), con autorización del usuario (ROADMAP F3).

## D-007 · Sin framework de estado ni router
- **Decisión:** store propio de ~200 líneas y rutas por hash. Menos superficie, sin dependencias.

## D-008 · Gráficas SVG propias
- **Decisión:** tres gráficas a mano (área, barras, dona) en lugar de una librería de 50–200 KB.

## D-009 · Pruebas de UI en happy-dom
- **Contexto:** el entorno de desarrollo no permite descargar navegadores para Playwright.
- **Decisión:** pruebas de flujo completo con happy-dom + fake-indexeddb. Validación visual en
  iPhone real y en la vista previa. Agregar Playwright/WebKit cuando haya un entorno con navegador.

## D-010 · Conciliación contra capital por defecto
- **Decisión:** las diferencias de conciliación van a "Ajustes de conciliación" (capital) salvo
  que el usuario elija "gasto sin categoría". Evita inflar gastos con errores de captura y deja
  la elección explícita.

## D-011 · Bloqueo como pantalla de privacidad
- **Decisión:** código de 6 dígitos con hash PBKDF2 y retraso exponencial; no cifra la base.
- **Motivo:** cifrar IndexedDB con una clave derivada de 6 dígitos no añade protección real ante
  quien ya tiene el dispositivo desbloqueado y complica la recuperación; iOS cifra el almacenamiento.
  WebAuthn (Face ID) queda en ROADMAP.

## D-012 · Repositorio local + bundle persistente
- **Contexto:** la carpeta compartida del entorno no soporta `.git` directamente.
- **Decisión:** se trabaja en un clon local y `scripts/persist.sh` guarda `caudal.bundle` + el
  árbol de HEAD en la carpeta persistente.

## D-013 · Comprobar el conjunto resultante antes de escribir
Un asiento puede cuadrar y aun así dejar una venta con costo equivocado. El store valida el estado propuesto dentro de su cola, incluidos los vínculos de MSI y el historial de posiciones. Si una operación anterior alteraría el costo de una venta, se bloquea y se indica su fecha. El usuario conserva el control de las correcciones. El costo es recorrer el libro al escribir.

## D-014 · Un comprobante por gasto dividido
El total capturado se compara con dos o más partidas de la misma moneda. Se conserva un cargo y, cuando corresponde, un plan MSI. Se reutilizan `split`, `paymentMethod` e `installmentPlans`. El esquema de IndexedDB y el formato de respaldo siguen en versión 1.

## D-015 · Recuperación y almacenamiento temporal
La app de uso diario muestra un error si falla la apertura de IndexedDB. La vista previa usa memoria explícitamente. Antes de borrar, sustituir datos, importar o editar movimientos se exige una instantánea. Si falla, se cancela el cambio. Las automáticas y protectoras conservan doce puntos cada una.

## D-016 · Verificar el paquete en navegador
Playwright y axe-core son herramientas de desarrollo fijadas en el archivo de bloqueo. El paquete conserva Preact como única dependencia de ejecución. Las pruebas sobre el servidor local usan perfiles temporales y datos ficticios. La comprobación de navegadores es independiente de `npm run check` para poder ejecutar las pruebas de dominio en entornos sin binarios de navegador.

## D-017 · Caché por instalación
El service worker limita la búsqueda al origen, la ruta de instalación y los archivos precargados de la versión actual. Solo en esa lista se ignora la variación de encabezados. Así el JS y el CSS precargados se encuentran al recargar sin red y la activación no retira cachés de otras rutas.

## D-018 · Conservar la instalación original
Una ruta nueva en el mismo dominio no obtiene automáticamente otra base de datos. Reservamos el nombre `caudal-pwa` para la carpeta nueva y sus preferencias de captura y bloqueo. La raíz y las ubicaciones anteriores conservan sus nombres. Sin cambios en el esquema 1. El traslado se hace con respaldo explícito. Los nombres separados evitan mezclas accidentales, pero los scripts del mismo origen conservan acceso al almacenamiento de ese origen.

## D-019 · Publicar por decisión explícita
El flujo de Pages admite `workflow_dispatch` sobre `main`. La compilación solo lee el repositorio, ejecuta las comprobaciones y prueba la ruta de Pages en dos motores. El trabajo de despliegue recibe exclusivamente el paquete `dist/` y los permisos para publicarlo. El momento de exposición del sitio queda bajo control del propietario.

## D-020 · Instalación y funcionamiento sin conexión
El inicio y el ámbito relativos permiten servir los mismos archivos en la raíz y en una carpeta. La caché incorpora cambios de contenido en el manifiesto, HTML e íconos. El indicador de Ajustes se activa solo bajo control del service worker de la carpeta. Se muestra por separado el permiso para conservar los datos locales.

## D-021 · De los totales al detalle
Las tarjetas de flujo enlazan al listado por tipo y mes. El selector de fecha sustituye una segunda tira de botones y la búsqueda normaliza acentos. Inicio y Movimientos comparten la misma fila y el detalle del comprobante. Los puntos del gráfico proceden de la serie mensual del dominio. El control nativo de rango admite teclado y tacto.

## D-022 · Una interfaz adaptable y recursos propios
Se mantiene el registro central en el teléfono. En escritorio se muestra una barra lateral con los mismos destinos y una distribución en dos columnas. Iconos, paisaje y gráfica son SVG de la propia aplicación. No cambia la base de datos ni se agregan servicios o dependencias.
