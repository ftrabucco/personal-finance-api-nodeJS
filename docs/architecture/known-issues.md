# Known Issues

Problemas conocidos, todavía sin corregir. Cuando uno se resuelve, moverlo a la sección "Resueltos" con el PR.

## Abiertos

_(ninguno por ahora)_

## Resueltos

### Débitos automáticos: el gasto generado perdía `tipo_cambio_usado` y `moneda_origen`

- **Detectado**: 2026-10-03, analizando datos de producción.
- **Resuelto**: PR #45 (`fix/debito-automatico-currency-fields`).

**Síntoma**

- Todos los gastos con `tipo_origen = 'debito_automatico'` tenían `tipo_cambio_usado = NULL` (57 de 57 en la cuenta analizada), mientras los de los otros orígenes (`unico`, `recurrente`, `compra`) lo tenían siempre.
- Los débitos definidos en USD generaban gastos con `moneda_origen = 'ARS'`.

**Causa**

`AutomaticDebitExpenseStrategy` (`src/strategies/expenseGeneration/automaticDebitStrategy.js`) armaba el gasto sin pasar `moneda_origen` ni `tipo_cambio_usado` a `createGastoData`, a diferencia de `BaseRecurringStrategy`.

**Solución**

La estrategia copia `moneda_origen` del débito (por defecto `'ARS'`) y toma `tipo_cambio_usado` de `tipo_cambio_referencia`. Se agregaron tests unitarios de la estrategia (`tests/unit/strategies/automaticDebitStrategy.test.js`), que antes no existían.

**Pendiente**

Los gastos generados antes del fix no se recalcularon. Decidir si hace falta un backfill: antes hay que comprobar si el `monto_usd` histórico de esos gastos es confiable, porque el monto en ARS se toma del débito al generar y no se recalcula a la fecha del gasto.

**Cómo verificarlo en datos**

```sql
SELECT tipo_origen, COUNT(*) AS total,
       COUNT(*) FILTER (WHERE tipo_cambio_usado IS NULL) AS sin_tipo_cambio
FROM finanzas.gastos
GROUP BY tipo_origen;
```

Los gastos de `debito_automatico` generados después del fix no deberían tener `tipo_cambio_usado` nulo.

### Ingresos recurrentes en USD: el equivalente en ARS quedaba desactualizado y no había historial por mes

- **Detectado**: 2026-10-04, analizando el ahorro de una cuenta con ingresos en dólares.
- **Resuelto**: PR #47 (`fix/ingreso-recurrente-usd-exchange-rate`, migración `030_add_income_generation_columns.sql`).

**Síntoma**

Un ingreso recurrente en USD (por ejemplo, un sueldo) mostraba siempre el mismo equivalente en ARS en `/balance/evolucion`: el de la cotización del día en que se creó. Si el dólar subía después, el ahorro en pesos salía subvaluado todos los meses.

**Causa**

`ExchangeRateScheduler` actualiza a diario gastos recurrentes, débitos automáticos y compras, pero no `IngresoRecurrente`, y no existía un generador que materializara los ingresos recurrentes como filas con su propia cotización. `balance.service.js` sumaba el `monto_ars` de la plantilla en cada mes, así que todos los meses mostraban el valor congelado.

**Solución**

- Nuevo generador de ingresos recurrentes con el mismo patrón idempotente que los gastos: `ingresos_unico.ingreso_recurrente_id` más un índice único parcial sobre `(ingreso_recurrente_id, fecha)`, y `ingresos_recurrentes.ultima_fecha_generado`.
- Cada ocurrencia guarda `monto_ars`, `monto_usd` y `tipo_cambio_usado` con la cotización histórica de su propia fecha.
- El scheduler diario y "Procesar pendientes" lo ejecutan, con catch-up de los meses atrasados para la frecuencia mensual.
- `balance.service.js` ya no suma la plantilla aparte: usa las filas generadas.

**Límites conocidos**

- Se sigue usando el dólar oficial de venta (igual que el resto de los generadores). No se contempló MEP/blue.
- `/proyeccion` solo considera gastos.
- El catch-up de meses atrasados solo aplica a la frecuencia mensual; las demás generan únicamente la ocurrencia vigente.

**Cómo verificarlo en datos**

```sql
SELECT ir.descripcion, iu.fecha, iu.monto_usd, iu.monto_ars, iu.tipo_cambio_usado
FROM finanzas.ingresos_unico iu
JOIN finanzas.ingresos_recurrentes ir ON ir.id = iu.ingreso_recurrente_id
WHERE ir.moneda_origen = 'USD'
ORDER BY iu.fecha;
```

Cada mes debería mostrar un `tipo_cambio_usado` propio y no el mismo valor repetido.
