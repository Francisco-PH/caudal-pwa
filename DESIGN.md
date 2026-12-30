# Sistema de diseño de Caudal

**Caudal** significa a la vez *flujo de agua* y *fortuna*. La identidad combina la sobriedad de
la banca privada con la claridad de una herramienta profesional.

## Experiencia 0.3.0

En la primera apertura, el paisaje de río y montaña da contexto al nombre. La primera pantalla ofrece alta de cuenta, demostración con datos ficticios y recuperación desde un respaldo. La guía de instalación queda en la parte superior. La ilustración y los pictogramas son SVG locales de [Welcome](src/ui/Welcome.tsx) y [Symbols](src/ui/Symbols.tsx).

La pantalla principal responde a tres preguntas en orden. Cuánto tengo, cómo va el mes y qué se ha registrado. La campana abre la agenda desde cualquier posición inicial sin que el usuario tenga que buscar los vencimientos entre los indicadores. Los importes de ingresos y gastos abren Movimientos con el mes y el tipo ya elegidos.

## Principios
1. **Una cifra protagonista por pantalla.** El patrimonio, el saldo o el valor del portafolio se
   muestran en la tipografía del sistema con mayor tamaño y peso.
2. **Calma.** Fondo ligeramente verdoso, tinta profunda y un acento marino. Signos, iconos y etiquetas acompañan al color.
3. **Precisión visible.** Números tabulares, signos explícitos (+ / −), origen y fecha de cada precio.
4. **Lo cotidiano, inmediato.** El botón central abre la captura rápida en cualquier pantalla.
5. **La complejidad bajo demanda.** Asientos contables, tablas de amortización y detalles viven
   un toque más adentro.

## Tipografía
- Interfaz: `-apple-system` (SF Pro en iPhone).
- Cifras protagonistas en la tipografía del sistema, peso 620–650. La marca y la bienvenida usan `ui-serif`.
- Números: `font-variant-numeric: tabular-nums` en todo importe.
- Escala de 33–46 px para patrimonio, 30 px para títulos, 17–18 px para secciones y 12–16 px para cifras auxiliares y texto.

## Color

| Uso | Claro | Oscuro |
|---|---|---|
| Fondo | `#f4f7f6` | `#0c1719` |
| Superficie | `#ffffff` | `#16272b` |
| Texto | `#102c30` | `#f1f9f6` |
| Acción | `#006e60` | `#74e0c2` |
| Ingreso | `#087356` | `#76e0b9` |
| Salida | `#b23d32` | `#ff998c` |

Las tarjetas de patrimonio y portafolio usan un fondo verde petróleo y la gráfica, una línea de menta. Las ondas de fondo son decorativas. Solo la curva con el punto destacado representa datos reales del libro.

## Componentes
- **Tarjeta** (radio 20, borde de 1 px + sombra suave), **fila de lista** (≥56 px de alto, área táctil completa).
- **Hoja modal** desde abajo, con Cancelar / título / acción; Escape y toque en el fondo cierran.
- **Inicio** combina firma de tres ondas, fecha local, ojo de privacidad y gráfica de 3 meses, 6 meses o 1 año. La variación numérica siempre es la del mes en curso. El cuadro de cuatro cifras separa saldos y liquidez con líneas finas.
- **Captura rápida**: monto grande, chips de cuenta, cuadrícula de 8 categorías frecuentes,
  teclado numérico propio (evita que el teclado del sistema tape la pantalla), fecha Hoy/Ayer, MSI.
- **Reparto de gastos**. Cada fila tiene una categoría y un importe. El texto de estado anuncia faltante, exceso, duplicados o total distribuido. Se conserva el selector de MSI y la acción de guardado.
- **Controles segmentados**, **interruptores** estilo iOS, **chips**, **barras de progreso** con tono de estado.
- **Gráficas SVG propias**: área (patrimonio), barras pareadas (ingresos/gastos), dona (distribución).
- **Estados**: vacío con glifo y siguiente paso, carga con esqueletos, errores en lenguaje llano, avisos con Deshacer.

## Navegación
Barra inferior translúcida: Inicio · Movimientos · **＋** · Cuentas · Más. Inversiones se abre
desde Cuentas e Inicio. Rutas por hash (`#/cuentas/<id>`) para que el botón atrás funcione.

## Movimiento
Transiciones de 0.2–0.32 s con curva `cubic-bezier(.2,.8,.2,1)`; hojas que suben, páginas que
aparecen 4 px. Todo se desactiva con `prefers-reduced-motion`.

## Accesibilidad
Nombres accesibles en botones de icono, `aria-pressed` en chips y segmentos, `role=progressbar`,
`aria-live` en el monto capturado y en avisos, foco visible, tamaño de texto respetado, áreas
táctiles ≥44 pt. El foco de las hojas recorre sus controles, Escape cierra y al salir se devuelve el foco. El modo privado sustituye los importes por marcadores y evita incluir las cifras originales en los avisos visibles. La captura y los campos editables muestran lo que se está modificando.

## Adaptación
Diseñado para 375–430 pt de ancho, con `safe-area-inset` para Dynamic Island y barra de inicio.
Desde 740 px la bienvenida usa dos columnas y los formularios se centran. Desde 960 px la barra pasa al lado izquierdo con accesos a todas las herramientas. Inicio presenta el balance y el flujo junto a movimientos, agenda e indicadores. La versión para computadora conserva el mismo libro y las mismas operaciones.

[Bienvenida](docs/capturas/bienvenida.png) · [Inicio móvil](docs/capturas/inicio-claro.png) · [Escritorio](docs/capturas/escritorio.png) · [Captura](docs/capturas/captura.png)
