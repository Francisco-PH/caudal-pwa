import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { budgetReport, unbudgetedExpenses } from '../src/domain/budgets';
import { cardUsageBp, averageMonthlyIncome, flows, monthlySeries, netWorthAt, spendingPatterns } from '../src/domain/reports';
import { compoundProjection, remainingPayments } from '../src/domain/planning';
import { cardStatus } from '../src/domain/credit';
import { parseBackup } from '../src/domain/integrity';
import { importStatementCsv, toBackup } from '../src/domain/io';
import {
  buildExpense, buildIncome, buildOpening, buildInvestmentBuy, buildInvestmentSell, buildSplitExpense, indexById,
  makeAccount, positionOf, validateTransaction,
} from '../src/domain/ledger';
import { parseScaled, PRICE_SCALE, QTY_SCALE, splitRemainder, impliedPrice, formatMoney, parseMoney, sum } from '../src/domain/money';
import { demoDataSet } from '../src/domain/seed';
import type { DataSet } from '../src/domain/types';
import { latestFx, latestQuote } from '../src/domain/valuation';
import { AppStore } from '../src/state/store';
import { idbStorage, memoryStorage, openIdb } from '../src/storage/db';

const date = '2026-12-29';
const base = { date, description: 'Prueba' };
const max = Number.MAX_SAFE_INTEGER;
const from = makeAccount({ name: 'Prueba', kind: 'cash' });
const category = makeAccount({ name: 'Categoría', kind: 'expense' });

describe('controles monetarios', () => {
  it('conserva los centavos al mostrar el límite y rechaza importes fuera de rango', () => {
    expect(formatMoney(max - 1)).toBe('$90,071,992,547,409.90');
    expect(parseMoney('90,071,992,547,409.91')).toBe(max);
    expect(parseMoney('90,071,992,547,409.92')).toBeNull();
    expect(() => sum([max, 2, -2])).toThrow();
    expect(() => sum([0.5, 0.5])).toThrow();
  });

  it('rechaza separadores inconsistentes sin multiplicar el importe', () => {
    for (const bad of ['12,34,56', '1..2', '3.4.5', '1,00.50', '1,2.3,4', '1,']) expect(parseMoney(bad), bad).toBeNull();
  });

  it('una diferencia de un centavo no desaparece al cuadrar un movimiento grande', () => {
    const tx = buildExpense({ ...base, category, from, amount: 1 });
    tx.postings = [max, 2, -max, -1].map(amount => ({ ...tx.postings[0]!, amount }));
    expect(() => validateTransaction(tx, indexById([category]))).toThrow(/cuadra/);
  });

  it('exige dos partidas positivas, pago válido, moneda común y suma segura', () => {
    const line = { category, amount: 1 };
    const split = (lines: typeof line[], payer = from) => buildSplitExpense({ ...base, from: payer, lines });
    expect(() => split([line])).toThrow();
    expect(() => split([line, line], category)).toThrow();
    expect(() => split([line, line], { ...from, currency: 'USD' })).toThrow();
    expect(() => split([line, { ...line, amount: max }])).toThrow();
    expect(() => split([line, { ...line, amount: 0 }])).toThrow();
  });

  it('el reparto distingue faltante, exceso, importe inválido y suma fuera de rango', () => {
    expect(splitRemainder(101, [50, 50])).toBe(1);
    expect(splitRemainder(101, [50, 52])).toBe(-1);
    expect(splitRemainder(101, [50, 51])).toBe(0);
    expect(splitRemainder(101, [-1, 102])).toBeNull();
    expect(splitRemainder(101, [max, 1])).toBeNull();
    expect(splitRemainder(101, [null, 1])).toBeNull();
  });

  it('precio implícito redondeado a ocho decimales en la moneda del instrumento', () => {
    expect(impliedPrice(200, 3_000_000, 'MXN')).toBe(66666667n);
    expect(impliedPrice(2, 3_000_000, 'JPY')).toBe(66666667n);
    expect(() => impliedPrice(100, 0, 'MXN')).toThrow();
  });

  it('MSI muestra la próxima cuota después de distribuir el centavo sobrante', () => {
    const card = makeAccount({ name: 'Tarjeta', kind: 'credit_card', creditCard: { cutDay: 15, dueDay: 30 } });
    const tx = buildExpense({ ...base, date: '2026-12-01', from: card, category, amount: 100 });
    const plan = { id: 'p', cardAccountId: card.id, txId: tx.id, total: 100, months: 3, purchaseDate: tx.date, createdAt: '', description: 'Prueba' };
    const st = cardStatus(card, [tx], [plan], date)!;
    expect(st.noInterestAtCut).toBe(34);
    expect(st.activePlans[0]!.monthly).toBe(33);
    expect(st.nextMsiCharges).toBe(33);
  });

  it('CSV distingue un abono de un cargo idéntico y omite solo el duplicado', () => {
    const ds = demoDataSet(date);
    const account = ds.accounts.find(a => a.kind === 'checking')!;
    ds.transactions = [buildExpense({ ...base, from: account, category, amount: 100 })];
    const csv = 'fecha,descripcion,importe\n' + [1, -1, -1].map(x => date + ',Prueba,' + x).join('\n');
    const result = importStatementCsv(csv, account, ds);
    expect(result.transactions.map(t => t.kind)).toEqual(['income', 'expense']);
    expect(result.skipped.map(x => x.line)).toEqual([3]);
  });
});

describe('respaldo e integridad', () => {
  it('no acepta un respaldo truncado que sustituiría los datos por una base vacía', () => {
    expect(() => parseBackup({ app: 'caudal', schemaVersion: 1, data: {} })).toThrow();
  });

  const invalid: [string, (ds: DataSet) => void][] = [
    ['cuenta del sistema suplantada', ds => { ds.accounts.find(a => a.system)!.kind = 'cash'; }],
    ['tipo de movimiento desconocido', ds => { Object.assign(ds.transactions[0]!, { kind: 'desconocido' }); }],
    ['compra sin instrumento', ds => { ds.transactions[0]!.kind = 'investment_buy'; }],
    ['gasto dividido con contrapartidas de capital', ds => { ds.transactions[0]!.kind = 'split'; }],
    ['moneda', ds => { ds.accounts[0]!.currency = '??'; }],
    ['ciclo', ds => { ds.accounts[0]!.parentId = ds.accounts[0]!.id; }],
    ['presupuesto repetido', ds => { ds.budgets.push({ ...ds.budgets[0]!, id: 'otro' }); }],
    ['fecha de presupuesto', ds => { ds.budgets[0]!.month = '2026-13'; }],
    ['plan sin compra', ds => { ds.installmentPlans[0]!.txId = 'sin compra'; }],
    ['MSI mayor que el cargo', ds => { ds.installmentPlans[0]!.total++; }],
    ['gasto con descripción no textual', ds => { Object.assign(ds.transactions[0]!, { description: 10 }); }],
    ['día ancla imposible', ds => { ds.recurring[0]!.anchorDay = 0; }],
    ['precio negativo', ds => { ds.prices[0]!.priceE8 = '-1'; }],
    ['meta con fondos duplicados', ds => { ds.goals[0]!.accountIds.push(...ds.goals[0]!.accountIds); }],
  ];
  it.each(invalid)('rechaza %s', (_, mutate) => {
    const ds = demoDataSet(date);
    mutate(ds);
    expect(() => parseBackup(toBackup(ds))).toThrow();
  });
});

async function fixture() {
  const storage = idbStorage(await openIdb(new IDBFactory()));
  const store = new AppStore();
  await store.init(storage);
  await store.replaceAll(demoDataSet(date), 'prueba');
  return { store, storage };
}

describe('escritura y recuperación', () => {
  it('restaura cuentas sin movimientos después de borrar', async () => {
    const storage = memoryStorage();
    const store = new AppStore();
    await store.init(storage);
    await store.saveAccount(from);
    await store.resetAll();
    const [snap] = await store.listSnapshots();
    expect(snap?.counts).toBe(0);
    await store.restoreSnapshot(snap!.id);
    expect((await storage.loadAll()).accounts).toContainEqual(from);
  });

  it('dos instantáneas en el mismo milisegundo sobreviven separadas', async () => {
    const { store, storage } = await fixture();
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const before = (await store.listSnapshots()).length;
      await storage.saveSnapshot(store.ds, 'A');
      await storage.saveSnapshot(store.ds, 'B');
      const after = await store.listSnapshots();
      expect(after).toHaveLength(before + 2);
      expect(after.slice(0, 2).map(s => s.reason)).toEqual(['B', 'A']);
    } finally { vi.useRealTimers(); }
  });

  it('dos ajustes rápidos se combinan en memoria y disco', async () => {
    const { store, storage } = await fixture();
    await Promise.all([store.saveSettings({ hideAmounts: true }), store.saveSettings({ theme: 'dark' })]);
    expect(store.ds.settings).toMatchObject({ hideAmounts: true, theme: 'dark' });
    expect((await storage.loadAll()).settings).toEqual(store.ds.settings);
  });

  it('un doble toque no duplica un recurrente', async () => {
    const { store, storage } = await fixture();
    const recurring = store.ds.recurring[0]!;
    const results = await Promise.allSettled([1, 2].map(() => store.registerRecurring(recurring, recurring.nextDate)));
    expect(results.filter(x => x.status === 'fulfilled')).toHaveLength(1);
    expect((await storage.loadAll()).transactions.filter(t => t.recurringId === recurring.id)).toHaveLength(1);
  });

  it('impide borrar la compra que respalda una venta o alterar su costo promedio histórico', async () => {
    const { store, storage } = await fixture();
    const holding = store.ds.holdings[1]!;
    const account = store.ds.accounts.find(a => a.id === holding.accountId)!;
    const buy = store.ds.transactions.find(t => t.postings.some(p => p.holdingId === holding.id))!;
    const position = positionOf(store.ds.transactions, holding.id);
    await store.addTransaction(buildInvestmentSell({ ...base, account, holding, position, quantity: position.qty, proceeds: 500 }));
    const before = await storage.loadAll();
    await expect(store.deleteTransaction(buy.id)).rejects.toThrow(/posición|venta/i);
    const retro = buildInvestmentBuy({ ...base, date: buy.date, account, holding, quantity: position.qty, cost: 300 });
    await expect(store.addTransaction(retro)).rejects.toThrow(/costo/i);
    expect((await storage.loadAll()).transactions).toEqual(before.transactions);
    expect(store.ds.transactions).toContainEqual(buy);
  });

  it('actualizar precio y tipo de cambio del día prevalece incluso al reabrir', async () => {
    const { store, storage } = await fixture();
    const price = store.ds.prices[0]!;
    for (const id of ['z', 'a']) {
      const value = id === 'a' ? '120000000' : '130000000';
      await store.addPrice({ ...price, id, priceE8: value });
      await store.addFx({ id, currency: 'USD', source: 'manual', date, rateE8: value });
    }
    for (const ds of [store.ds, await storage.loadAll()]) {
      expect(latestQuote(ds.prices, price.holdingId)?.priceE8).toBe(120000000n);
      expect(latestFx(ds.fxRates, 'USD')?.rateE8).toBe(120000000n);
    }
  });
});

describe('protección ante fallos', () => {
  it('no borra si la instantánea falla y la cola sigue funcionando', async () => {
    const { store, storage } = await fixture();
    const tx = store.ds.transactions[0]!;
    vi.spyOn(storage, 'saveSnapshot').mockRejectedValueOnce(new Error('Sin espacio'));
    await expect(store.deleteTransaction(tx.id)).rejects.toThrow('Sin espacio');
    expect((await storage.loadAll()).transactions).toContainEqual(tx);
    expect(store.ds.transactions).toContainEqual(tx);
    await store.deleteTransaction(tx.id);
    expect(store.ds.transactions).not.toContainEqual(tx);
  });

  it('eliminar una cuenta sin movimientos limpia precios y preserva un punto de retorno', async () => {
    const { store, storage } = await fixture();
    const broker = makeAccount({ name: 'Prueba', kind: 'investment' });
    const holding = { ...store.ds.holdings[0]!, id: 'vacía', accountId: broker.id };
    await store.saveAccount(broker);
    await store.saveHolding(holding);
    await store.addPrice({ ...store.ds.prices[0]!, id: 'precio', holdingId: holding.id });
    await store.deleteAccount(broker.id);
    const loaded = await storage.loadAll();
    expect(loaded.prices.some(p => p.holdingId === holding.id)).toBe(false);
    expect(loaded.holdings).not.toContainEqual(holding);
    const last = (await store.listSnapshots())[0]!;
    await store.restoreSnapshot(last.id);
    expect(store.ds.holdings).toContainEqual(holding);
    expect(store.ds.prices.some(p => p.holdingId === holding.id)).toBe(true);
  });

  it('un fallo de escritura no deja una compra sin precio ni un precio sin compra', async () => {
    const { store, storage } = await fixture();
    const holding = { ...store.ds.holdings[0]!, id: 'otro' };
    await store.saveHolding(holding);
    const account = store.ds.accounts.find(a => a.id === holding.accountId)!;
    const tx = buildInvestmentBuy({ ...base, holding, account, cost: 200, quantity: 3_000_000 });
    const commit = vi.spyOn(storage, 'commit').mockRejectedValueOnce(new Error('Sin espacio'));
    await expect(store.recordTrade(tx)).rejects.toThrow('Sin espacio');
    expect(store.ds.transactions).not.toContainEqual(tx);
    expect(store.ds.prices.some(p => p.holdingId === holding.id)).toBe(false);
    await store.recordTrade(tx);
    expect(commit).toHaveBeenCalledTimes(2);
    const loaded = await storage.loadAll();
    expect(loaded.transactions).toContainEqual(tx);
    expect(latestQuote(loaded.prices, holding.id)?.priceE8).toBe(66666667n);
  });
});

describe('consistencia entre pantallas y límites de fecha', () => {
  it('los gastos de mañana no aparecen en la gráfica ni en los patrones del día', () => {
    const ds = demoDataSet(date);
    const actual = flows(ds, '2026-12-01', date);
    const patterns = spendingPatterns(ds, date);
    const payer = ds.accounts.find(a => a.kind === 'cash')!;
    const food = ds.accounts.find(a => a.kind === 'expense')!;
    ds.transactions.push(buildExpense({ ...base, date: '2026-12-30', category: food, from: payer, amount: 9000000 }));
    expect(monthlySeries(ds, date, 3).at(-1)!.expense).toEqual(actual.expense);
    expect(spendingPatterns(ds, date)).toEqual(patterns);
  });

  it('no incluye en gasto sin presupuesto las partidas de una hija que sí tiene límite', () => {
    const ds = demoDataSet(date);
    const coffee = ds.accounts.find(a => a.name === 'Café')!;
    const food = ds.accounts.find(a => a.name === 'Comida')!;
    const payer = ds.accounts.find(a => a.kind === 'cash')!;
    ds.budgets = [{ id: 'b', categoryId: coffee.id, amount: 700, createdAt: '' }];
    ds.transactions = [buildSplitExpense({ ...base, from: payer, lines: [{ category: coffee, amount: 100 }, { category: food, amount: 200 }] })];
    expect(budgetReport(ds, '2026-12', date)[0]?.spent).toBe(100);
    expect(unbudgetedExpenses(ds, '2026-12', date)).toMatchObject([{ rootId: food.parentId, amount: 200 }]);
  });

  it('los ingresos promedio consideran solo meses cerrados con historia', () => {
    const ds = demoDataSet(date);
    ds.transactions = [buildIncome({ ...base, date: '2026-11-01', amount: 100, to: from, category: ds.accounts.find(a => a.kind === 'income')! })];
    expect(averageMonthlyIncome(ds, date)).toBe(100);
    expect(averageMonthlyIncome(ds, '2026-11-01')).toBe(0);
  });

  it('respeta la fecha de pago en febrero, fin de mes y antes del primer vencimiento', () => {
    const loan = { startDate: '2026-01-31', termMonths: 12 };
    expect(remainingPayments(loan, '2025-12-15', false)).toBe(12);
    expect(remainingPayments(loan, '2026-02-01', false)).toBe(11);
    expect(remainingPayments(loan, '2026-02-28', false)).toBe(11);
    expect(remainingPayments(loan, '2026-02-28', true)).toBe(10);
    expect(remainingPayments(loan, '2026-03-15', false)).toBe(10);
  });

  it('uso de crédito pondera límites en MXN y no inventa un porcentaje si faltan tipos', () => {
    const ds = demoDataSet(date);
    const a = makeAccount({ name: 'Uno', kind: 'credit_card', creditCard: { cutDay: 3, dueDay: 20, creditLimit: 1000 } });
    const b = makeAccount({ name: 'Dos', kind: 'credit_card', currency: 'USD', creditCard: { cutDay: 3, dueDay: 20, creditLimit: 100 } });
    ds.accounts = [a, b];
    ds.transactions = [buildOpening({ account: a, date, amount: 100 }), buildOpening({ account: b, date, amount: 50 })];
    expect(cardUsageBp(ds, netWorthAt(ds, date))).toBeNull();
    ds.fxRates = [{ id: 'd', date, currency: 'USD', rateE8: '2000000000', source: 'manual' }];
    expect(cardUsageBp(ds, netWorthAt(ds, date))).toBe(3667);
  });

  it('no transforma una coma decimal en miles ni trunca títulos por debajo de la escala', () => {
    expect(parseScaled('1,5', QTY_SCALE)).toBe(1500000n);
    expect(parseScaled('1,005.05', PRICE_SCALE)).toBe(100505000000n);
    expect(parseScaled('1.0000009', QTY_SCALE)).toBeNull();
    expect(parseScaled('1,0,5', QTY_SCALE)).toBeNull();
  });

  it('no entrega patrimonio ni proyecciones con centavos inseguros', () => {
    const ds = demoDataSet(date);
    const assets = ds.accounts.filter(a => a.kind === 'cash' || a.kind === 'checking');
    ds.transactions = assets.map(account => buildOpening({ date, amount: max, account }));
    expect(() => netWorthAt(ds, date)).toThrow();
    expect(() => parseBackup(toBackup(ds))).toThrow();
    expect(() => compoundProjection({ initial: max, monthly: 1, annualRatePct: 0, months: 2 })).toThrow();
  });
});
