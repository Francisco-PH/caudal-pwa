# Guía de uso de Caudal

## Instalar en el iPhone

1. Abre en Safari la dirección HTTPS del sitio publicado. El botón **Cómo instalar** también muestra estas instrucciones en la bienvenida y en **Más → Ajustes**.
2. Toca **Compartir → Agregar a Inicio**. Activa **Abrir como app web** si aparece y toca **Agregar**. Si falta la acción, sigue la [guía de Apple](https://support.apple.com/es-mx/guide/iphone/iphea86e5236/ios).
3. Entra desde el ícono con conexión. En **Más → Ajustes → Instalación**, comprueba **Modo de apertura · App web** y **Uso sin conexión · Listo**. Si figura **Sin confirmar**, vuelve a abrir con red y recarga antes de probar sin conexión.
4. Con datos de ejemplo, cierra la app, activa el modo avión y vuelve a abrirla. Comprueba los movimientos. Recupera la conexión.
5. Si vienes de la app original, usa **Exportar respaldo cifrado** allí y **Restaurar respaldo** en la nueva instalación. La restauración reemplaza el contenido del destino. Verifica los saldos y movimientos antes de dejar de usar la original. Conserva ambas instalaciones hasta confirmar el traslado.

La disponibilidad sin conexión y la conservación de los datos son independientes. **Almacenamiento → Almacenamiento persistente** indica si el sistema concedió la solicitud. Conserva respaldos externos incluso cuando aparezca **Concedido**. Eliminar la app o limpiar los datos del sitio puede borrar tu información.

## Moverte por Caudal

En la bienvenida puedes agregar tu primera cuenta, explorar con datos de ejemplo o ir directamente a **Restaurar respaldo**. Al restaurar se sustituye el libro del destino y se guarda una instantánea de recuperación.

- En **Inicio** elige **3M**, **6M** o **1A** para acotar la gráfica al historial disponible. Desliza sobre la curva o usa las flechas del teclado para consultar un mes. Pulsa **Volver a hoy** para recuperar la cifra actual.
- Toca **Ingresos** o **Gastos** para abrir los movimientos del mes. En **Movimientos** puedes combinar búsqueda, fecha y tipo. La búsqueda acepta palabras sin acentos. **Limpiar** restablece la lista.
- La campana muestra **Pendientes**. El ojo oculta los importes. Toca cualquier operación reciente para consultar su detalle.
- En pantallas amplias, **Registrar** está en el menú lateral. En el teléfono se usa el **＋** central.

## Primeros pasos
1. **Cuentas → Agregar.** Da de alta cada cuenta con su saldo de hoy: nómina, ahorro, efectivo,
   inversión, tarjetas, créditos y bienes (auto, inmueble). El saldo inicial no es ingreso.
   - **Tarjeta de crédito:** día de corte, día límite, límite y, del último estado de cuenta, el
     *saldo al corte*, los *cargos desde el corte* y, si tienes compras a meses en curso, el
     *saldo MSI por facturar* y los *meses restantes*. Así el pago para no generar intereses es
     correcto desde el primer día.
   - **Crédito:** monto original, tasa anual, plazo, fecha del primer pago, si cobra IVA sobre
     intereses y el saldo insoluto de hoy.
   - **Inversión:** el efectivo sin invertir; luego, en Inversiones, agrega cada instrumento y su compra.
2. **＋** para registrar el día a día. Gasto con tarjeta = gasto hoy; pagar la tarjeta después
   es una **Transferencia** a la tarjeta (no se vuelve a contar como gasto).
3. **Más → Presupuestos** y **Metas** cuando tengas un par de semanas de datos.

## Dividir una compra

1. Toca **＋ → Gasto**. Escribe el total y selecciona la cuenta. Si elegiste una cuenta predeterminada en Ajustes se usa primero. En otro caso se recuerda la última cuenta de gasto disponible.
2. Toca **Dividir gasto**. Selecciona dos categorías diferentes. Para incluir más, usa **＋ Partida**. Cada importe debe ser positivo y estar en la moneda de la cuenta.
3. Escribe los importes. **Asignar restante** completa la primera partida vacía. Si te excedes o repites una categoría, corrige el reparto antes de guardar.
4. Para una tarjeta, selecciona los MSI si corresponde. En **Detalles** puedes escribir una descripción, una nota y el método de pago. Esta etiqueta es informativa. La cuenta seleccionada determina dónde se aplica el cargo.
5. Cuando veas **Total distribuido**, toca **Guardar**. En **Movimientos → detalle → Editar** puedes ajustar el reparto, el plazo o volver a una sola categoría. El registro conserva un solo cargo y un máximo de un plan MSI.

## Leer el tablero

**3 m**, **6 m** y **1 a** muestran hasta tres, seis o doce meses disponibles. El importe y la variación de arriba corresponden al patrimonio actual y al cambio durante el mes en curso. La gráfica termina en la fecha de hoy. El indicador de uso de crédito muestra un guion si falta algún límite o tipo de cambio.

## Conceptos
- **Patrimonio neto** = activos (inversiones a valor de mercado) − pasivos.
- **Patrimonio líquido** = efectivo, bancos, ahorro e inversiones − tarjetas.
- **Resultado del mes** = ingresos − gastos (devengado). **Tasa de ahorro** = resultado / ingresos.
- **Flujo de efectivo** = entradas − salidas de cuentas líquidas (aquí sí cuenta el pago de tarjeta,
  y no la compra con tarjeta).
- **Qué movió tu patrimonio:** resultado + plusvalía no realizada + saldos iniciales/ajustes +
  efecto cambiario. Transferencias y aportaciones no cambian el patrimonio.
- **Pago para no generar intereses:** saldo al último corte − mensualidades MSI aún no facturadas
  − pagos desde el corte. El pago mínimo depende de tu banco y no se calcula.
- **Inversiones:** costo promedio ponderado; comisiones de compra suman al costo; al vender, la
  diferencia contra el costo es *ganancia realizada* (ingreso). Los precios se capturan a mano
  y muestran fecha y origen; con más de 7 días se marcan como desactualizados.

## Conciliar
En cada cuenta, **Conciliar saldo** compara con tu banco y registra la diferencia como ajuste
(no afecta tus gastos) o, si fue un gasto olvidado, como gasto sin categoría. En inversiones se
concilia solo el efectivo de la cuenta.

## Respaldo y recuperación
- **Exportar respaldo (JSON):** completo; restáuralo en Ajustes → Restaurar respaldo.
- **Respaldo cifrado:** igual, protegido con una frase (AES-256). Sin la frase no se puede abrir.
- **CSV:** un renglón por asiento, para Excel.
- **Instantáneas.** En **Más → Ajustes y respaldo → Instantáneas de recuperación** puedes volver a un estado anterior. Se conservan hasta doce diarias y doce protectoras. También se guarda una antes de restaurar. Las instantáneas viven en la misma base que los movimientos, así que guarda también una copia externa.
- Si el respaldo está incompleto o contiene operaciones incompatibles, Caudal indica el error y conserva tus datos actuales. Si una compra que intentas quitar ya respalda una venta, revisa primero las operaciones posteriores.
- **Importar estado de cuenta (CSV):** columnas fecha, descripcion, importe (negativo = cargo) y
  opcional categoria. Los duplicados se comparan por cuenta, fecha, descripción e importe con signo. Cambiar la cuenta durante la vista previa obliga a elegir el archivo de nuevo.

## Privacidad
Nada sale de tu iPhone. El ojo de Inicio oculta importes en el tablero, las listas, los asientos y los resúmenes. Los formularios de captura y edición exponen los datos que estás cambiando. Los porcentajes, nombres y descripciones siguen visibles. Los archivos exportados contienen los importes. El código de bloqueo es una pantalla
de privacidad; la protección de fondo es el cifrado de tu iPhone (usa código y Face ID).
