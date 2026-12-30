import { describe, expect, it } from 'vitest';
import {
  balancesAt,
  buildAdjustment,
  buildExpense,
  buildIncome,
  buildInvestmentBuy,
  buildInvestmentIncome,
  buildInvestmentSell,
  buildLoanPayment,
  buildOpening,
  buildSplitExpense,
  buildTransfer,
  displayBalance,
  ensureSystemAccounts,
  indexById,
  LedgerError,
  makeAccount,
  positionOf,
  sysAccountId,
  trialBalance,
  validateTransaction,
} from '../src/domain/ledger';
import { flows, netWorthAt, netWorthChange } from '../src/domain/reports';
import { defaultSettings, type Account, type DataSet, type Holding, type Transaction } from '../src/domain/types';
import { PRICE_SCALE } from '../src/domain/money';

function world() {
  const checking = makeAccount({ name: 'Banco', kind: 'checking' });
  const savings = makeAccount({ name: 'Ahorro', kind: 'savings' });
  const card = makeAccount({ name: 'Tarjeta', kind: 'credit_card', creditCard: { cutDay: 5, dueDay: 25 } });
  const broker = makeAccount({ name: 'Broker', kind: 'investment' });
  const loan = makeAccount({ name: 'Crédito', kind: 'loan' });
  const food = makeAccount({ name: 'Comida', kind: 'expense', nature: 'variable' });
  const rent = makeAccount({ name: 'Renta', kind: 'expense', nature: 'fixed', essential: true });
  const salary = makeAccount({ name: 'Sueldo', kind: 'income' });
  const accounts = ensureSystemAccounts([checking, savings, card, broker, loan, food, rent, salary]);
  const etf: Holding = { id: 'h1', accountId: broker.id, symbol: 'ETF', name: 'ETF', assetClass: 'etf', currency: 'MXN', createdAt: '' };
  const ds: DataSet = {
    accounts,
    transactions: [],
    holdings: [etf],
    prices: [],
    fxRates: [],
    installmentPlans: [],
    budgets: [],
    goals: [],
    recurring: [],
    settings: defaultSettings(),
  };
  const add = (...t: Transaction[]) => {
    for (const x of t) {
      validateTransaction(x, indexById(ds.accounts), indexById(ds.holdings));
      ds.transactions.push(x);
    }
  };
  return { ds, add, checking, savings, card, broker, loan, food, rent, salary, etf };
}

const bal = (ds: DataSet, a: Account, asOf?: string) => displayBalance(a, balancesAt(ds.transactions, asOf));

describe('partida doble', () => {
  it('todo movimiento cuadra y el balance de comprobación es cero', () => {
    const w = world();
    w.add(
      buildOpening({ date: '2025-01-01', account: w.checking, amount: 10_000_00 }),
      buildIncome({ date: '2025-01-15', description: 'Nómina', amount: 20_000_00, category: w.salary, to: w.checking }),
      buildExpense({ date: '2025-01-16', description: 'Súper', amount: 1_234_56, category: w.food, from: w.card }),
    );
    for (const [, v] of trialBalance(w.ds)) expect(v).toBe(0);
  });

  it('rechaza movimientos que no cuadran o con moneda distinta', () => {
    const w = world();
    const acc = indexById(w.ds.accounts);
    const bad = buildExpense({ date: '2025-01-01', description: 'x', amount: 100, category: w.food, from: w.checking });
    bad.postings[0]!.amount = 101;
    expect(() => validateTransaction(bad, acc)).toThrow(LedgerError);
    const bad2 = buildExpense({ date: '2025-01-01', description: 'x', amount: 100, category: w.food, from: w.checking });
    bad2.postings[1]!.currency = 'USD';
    expect(() => validateTransaction(bad2, acc)).toThrow(/Moneda/);
    expect(() => buildExpense({ date: '2025-01-01', description: 'x', amount: 0, category: w.food, from: w.checking })).toThrow();
    expect(() => buildExpense({ date: '2025-01-01', description: 'x', amount: 100, category: w.salary, from: w.checking })).toThrow();
  });

  it('una transferencia entre cuentas propias no es ingreso ni gasto', () => {
    const w = world();
    w.add(
      buildOpening({ date: '2025-01-01', account: w.checking, amount: 10_000_00 }),
      buildTransfer({ date: '2025-01-10', description: 'A ahorro', amount: 3_000_00, from: w.checking, to: w.savings }),
    );
    const f = flows(w.ds, '2025-01-01', '2025-01-31');
    expect(f.income).toBe(0);
    expect(f.expense).toBe(0);
    expect(f.cashIn).toBe(0); // traspaso entre líquidas no es entrada de efectivo
    expect(bal(w.ds, w.checking)).toBe(7_000_00);
    expect(bal(w.ds, w.savings)).toBe(3_000_00);
    expect(netWorthAt(w.ds, '2025-01-31').netWorth).toBe(10_000_00);
  });

  it('el pago de la tarjeta no duplica el gasto', () => {
    const w = world();
    w.add(
      buildOpening({ date: '2025-01-01', account: w.checking, amount: 10_000_00 }),
      buildExpense({ date: '2025-01-03', description: 'Cena', amount: 1_500_00, category: w.food, from: w.card }),
    );
    expect(bal(w.ds, w.card)).toBe(1_500_00); // deuda positiva
    const pay = buildTransfer({ date: '2025-01-20', description: 'Pago', amount: 1_500_00, from: w.checking, to: w.card });
    expect(pay.kind).toBe('card_payment');
    w.add(pay);
    const f = flows(w.ds, '2025-01-01', '2025-01-31');
    expect(f.expense).toBe(1_500_00); // una sola vez, al consumir
    expect(f.cashOut).toBe(1_500_00); // la salida de efectivo ocurre al pagar
    expect(f.debtPaid).toBe(1_500_00);
    expect(bal(w.ds, w.card)).toBe(0);
    expect(netWorthAt(w.ds, '2025-01-31').netWorth).toBe(8_500_00);
  });

  it('la aportación a inversión no es gasto; el rendimiento sí es ingreso', () => {
    const w = world();
    w.add(
      buildOpening({ date: '2025-01-01', account: w.checking, amount: 10_000_00 }),
      buildTransfer({ date: '2025-01-05', description: 'Aportación', amount: 5_000_00, from: w.checking, to: w.broker }),
      buildInvestmentBuy({ date: '2025-01-06', description: 'Compra', account: w.broker, holding: w.etf, quantity: 100_000_000, cost: 5_000_00 }),
      buildInvestmentIncome({ date: '2025-01-28', description: 'Dividendo', amount: 25_00, to: w.broker }),
    );
    const f = flows(w.ds, '2025-01-01', '2025-01-31');
    expect(f.expense).toBe(0);
    expect(f.income).toBe(25_00);
    expect(f.investmentIncome).toBe(25_00);
    expect(f.netInvested).toBe(5_000_00);
    expect(netWorthAt(w.ds, '2025-01-31').netWorth).toBe(10_025_00);
  });

  it('valúa a mercado y separa plusvalía no realizada de ahorro', () => {
    const w = world();
    w.add(
      buildOpening({ date: '2025-01-01', account: w.broker, amount: 5_000_00 }),
      buildInvestmentBuy({ date: '2025-01-02', description: 'Compra', account: w.broker, holding: w.etf, quantity: 100_000_000, cost: 5_000_00 }),
      buildIncome({ date: '2025-02-15', description: 'Nómina', amount: 1_000_00, category: w.salary, to: w.checking }),
    );
    w.ds.prices.push({ id: 'q1', holdingId: w.etf.id, date: '2025-02-20', priceE8: (55n * PRICE_SCALE).toString(), source: 'manual' });
    const snap = netWorthAt(w.ds, '2025-02-28');
    expect(snap.investments).toBe(5_500_00);
    expect(snap.unrealized).toBe(500_00);
    const ch = netWorthChange(w.ds, '2025-02-01', '2025-02-28');
    expect(ch.change).toBe(1_500_00);
    expect(ch.netIncome).toBe(1_000_00);
    expect(ch.unrealizedChange).toBe(500_00);
    expect(ch.other).toBe(0);
  });

  it('venta con costo promedio registra ganancia realizada', () => {
    const w = world();
    w.add(
      buildOpening({ date: '2025-01-01', account: w.broker, amount: 3_000_00 }),
      buildInvestmentBuy({ date: '2025-01-02', description: 'C1', account: w.broker, holding: w.etf, quantity: 10_000_000, cost: 1_000_00 }),
      buildInvestmentBuy({ date: '2025-01-03', description: 'C2', account: w.broker, holding: w.etf, quantity: 10_000_000, cost: 2_000_00 }),
    );
    const pos = positionOf(w.ds.transactions, w.etf.id);
    expect(pos).toEqual({ cost: 3_000_00, qty: 20_000_000 });
    const sell = buildInvestmentSell({ date: '2025-02-01', description: 'Venta', account: w.broker, holding: w.etf, quantity: 5_000_000, proceeds: 1_000_00, position: pos });
    w.add(sell);
    // costo promedio 150/u × 5 = 750 → ganancia 250
    expect(positionOf(w.ds.transactions, w.etf.id)).toEqual({ cost: 2_250_00, qty: 15_000_000 });
    const f = flows(w.ds, '2025-02-01', '2025-02-28');
    expect(f.income).toBe(250_00);
    expect(() =>
      buildInvestmentSell({ date: '2025-02-02', description: 'x', account: w.broker, holding: w.etf, quantity: 99_000_000, proceeds: 1, position: positionOf(w.ds.transactions, w.etf.id) }),
    ).toThrow(/más unidades/);
  });

  it('venta total con pérdida deja costo en cero', () => {
    const w = world();
    w.add(
      buildOpening({ date: '2025-01-01', account: w.broker, amount: 1_000_00 }),
      buildInvestmentBuy({ date: '2025-01-02', description: 'C', account: w.broker, holding: w.etf, quantity: 3_000_000, cost: 1_000_00 }),
    );
    const pos = positionOf(w.ds.transactions, w.etf.id);
    w.add(buildInvestmentSell({ date: '2025-01-10', description: 'V', account: w.broker, holding: w.etf, quantity: 3_000_000, proceeds: 900_00, position: pos }));
    expect(positionOf(w.ds.transactions, w.etf.id)).toEqual({ cost: 0, qty: 0 });
    expect(flows(w.ds, '2025-01-01', '2025-01-31').income).toBe(-100_00);
  });

  it('pago de crédito separa capital, interés e IVA', () => {
    const w = world();
    w.add(
      buildOpening({ date: '2025-01-01', account: w.checking, amount: 50_000_00 }),
      buildOpening({ date: '2025-01-01', account: w.loan, amount: 100_000_00 }),
      buildLoanPayment({ date: '2025-01-10', description: 'Mensualidad', loan: w.loan, from: w.checking, principal: 2_000_00, interest: 1_000_00, iva: 160_00 }),
    );
    expect(bal(w.ds, w.loan)).toBe(98_000_00);
    const f = flows(w.ds, '2025-01-01', '2025-01-31');
    expect(f.expense).toBe(1_160_00);
    expect(f.debtPaid).toBe(2_000_00);
    expect(netWorthAt(w.ds, '2025-01-31').netWorth).toBe(50_000_00 - 100_000_00 - 1_160_00);
  });

  it('saldos iniciales y conciliación no cuentan como ingreso', () => {
    const w = world();
    w.add(buildOpening({ date: '2025-01-01', account: w.checking, amount: 1_000_00 }));
    const adj = buildAdjustment({ date: '2025-01-31', account: w.checking, currentDisplay: bal(w.ds, w.checking), actual: 950_00 })!;
    w.add(adj);
    expect(bal(w.ds, w.checking)).toBe(950_00);
    const f = flows(w.ds, '2025-01-01', '2025-01-31');
    expect(f.income).toBe(0);
    expect(f.expense).toBe(0);
    expect(buildAdjustment({ date: '2025-01-31', account: w.checking, currentDisplay: 950_00, actual: 950_00 })).toBeNull();
    const ch = netWorthChange(w.ds, '2025-01-01', '2025-01-31');
    expect(ch.equityFlows).toBe(950_00);
    expect(ch.other).toBe(0);
  });

  it('gasto dividido y saldo a fecha', () => {
    const w = world();
    w.add(
      buildSplitExpense({ date: '2025-01-05', description: 'Costco', from: w.card, lines: [{ category: w.food, amount: 800_00 }, { category: w.rent, amount: 200_00 }] }),
    );
    expect(bal(w.ds, w.card)).toBe(1_000_00);
    expect(bal(w.ds, w.card, '2025-01-04')).toBe(0);
    const f = flows(w.ds, '2025-01-01', '2025-01-31');
    expect(f.fixedExpense).toBe(200_00);
    expect(f.variableExpense).toBe(800_00);
  });

  it('transferencia entre monedas cuadra por moneda y se valúa con tipo de cambio', () => {
    const w = world();
    const usd = makeAccount({ name: 'Dólares', kind: 'savings', currency: 'USD' });
    w.ds.accounts = ensureSystemAccounts([...w.ds.accounts, usd], 'USD');
    w.add(
      buildOpening({ date: '2025-01-01', account: w.checking, amount: 20_000_00 }),
      buildTransfer({ date: '2025-01-02', description: 'Compra USD', amount: 17_500_00, toAmount: 1_000_00, from: w.checking, to: usd }),
    );
    const snapNoFx = netWorthAt(w.ds, '2025-01-31');
    expect(snapNoFx.missingFx).toEqual(['Dólares']);
    w.ds.fxRates.push({ id: 'fx', currency: 'USD', date: '2025-01-31', rateE8: (18n * PRICE_SCALE).toString(), source: 'manual' });
    const snap = netWorthAt(w.ds, '2025-01-31');
    expect(snap.netWorth).toBe(2_500_00 + 18_000_00);
    expect(flows(w.ds, '2025-01-01', '2025-01-31').expense).toBe(0);
    expect(sysAccountId('fx', 'USD')).toBe('sys_fx_USD');
  });
});
