# AGENTS.md — Instrucciones para cualquier agente que trabaje en Caudal

Caudal es una PWA local-first de finanzas personales para iPhone (moneda base MXN).
Lee esto primero; después `HANDOFF.md` (estado actual) y `MEMORY.md` (contexto acumulado).

## Objetivo
Un centro de control financiero personal, real y confiable: patrimonio, flujo, tarjetas,
créditos, inversiones, presupuestos, metas y planeación. La precisión contable es innegociable.

## Principios
1. **Precisión antes que apariencia.** Ningún cálculo financiero sin prueba automatizada.
2. **Partida doble.** Todo movimiento es una lista de asientos que suma cero por moneda.
   Nunca agregues "saldos" sueltos: los saldos se derivan de los asientos.
3. **Dinero en enteros.** Importes en unidades menores (`number` entero seguro). Precios,
   cantidades y tipos de cambio como enteros escalados (`BigInt`, 1e-8 y 1e-6). Prohibido
   sumar o guardar importes en punto flotante. Las tasas usan reales y se redondean a centavos.
4. **Local-first y privado.** Ninguna llamada de red con datos del usuario. Sin analítica,
   sin CDNs, sin dependencias en tiempo de ejecución salvo Preact. `npm run check` lo verifica.
5. **Complejidad detrás de una interfaz simple.** Registrar un gasto: ≤3 toques.
6. **Nada se pierde en silencio.** Escrituras atómicas, instantánea antes de operaciones
   destructivas, validación total al importar.

## Reglas de arquitectura
- `src/domain/` es puro (sin DOM, sin IndexedDB). Toda la lógica financiera vive aquí.
- `src/storage/` solo persiste. `src/state/store.ts` valida → escribe → refleja en memoria.
- `src/ui/` solo presenta y llama al store. No calcula reglas contables por su cuenta.
- Las transferencias propias, pagos de tarjeta, aportaciones a inversión y saldos iniciales
  **no** son ingresos ni gastos. Ver `ARCHITECTURE.md` § Tratamiento contable.

## Estándares de código
- TypeScript estricto (`noUncheckedIndexedAccess`). Sin `any`. Nombres de dominio en español
  en la UI y comentarios; identificadores en inglés.
- Funciones de dominio pequeñas y testeables; constructores `build*` validan sus entradas.
- Textos de UI en español de México, tono profesional y claro.

## Procedimiento de trabajo
1. Lee `TASKS.md`, elige la siguiente tarea, márcala en progreso.
2. Escribe o ajusta la prueba primero cuando toques dominio.
3. Implementa. Ejecuta `npm run check` (tipos + pruebas + build + verificaciones de paquete).
4. Commit pequeño y coherente (mensaje en español). Ejecuta `scripts/persist.sh` para copiar
   el repositorio a la carpeta persistente si trabajas en el entorno de Claude.
5. Actualiza `TASKS.md`, `MEMORY.md` (descubrimientos) y `DECISIONS.md` (decisiones nuevas).

## Restricciones
- No uses datos financieros reales en código, pruebas, docs ni logs. Solo `src/domain/seed.ts` (ficticio).
- No publiques la app ni la subas a un hosting sin autorización explícita del usuario.
- No conectes instituciones financieras ni fuentes de precios sin autorización explícita.
- No agregues dependencias de ejecución sin justificarlas en `DECISIONS.md`.
- Cambios de esquema: incrementa `DB_VERSION`, añade migración en `src/storage/db.ts` y prueba.

## Criterios de calidad
- `npm run check` termina en `CHECK OK`.
- Cada módulo financiero tiene pruebas de casos normales y extremos.
- Accesibilidad: controles con nombre accesible, contraste AA, `prefers-reduced-motion`.
- Funciona en claro y oscuro, de iPhone SE (375 pt) a Pro Max (430 pt).

## Condiciones de finalización de una fase
Ver `ROADMAP.md`. Una función no está "hecha" si no persiste, no tiene prueba o no se puede
usar desde la interfaz. Documenta honestamente lo pendiente en `HANDOFF.md`.
