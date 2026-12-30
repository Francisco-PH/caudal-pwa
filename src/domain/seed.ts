/**
 * Datos de ejemplo COMPLETAMENTE FICTICIOS para explorar la app y para pruebas.
 * No representan a ninguna persona real.
 */
import { addMonths, monthStart, type ISODate } from './dates';
import {
  buildExpense,
  buildIncome,
  buildInvestmentBuy,
  buildInvestmentIncome,
  buildLoanPayment,
  buildOpening,
  buildTransfer,
  makeAccount,
  nowIso,
  uid,
} from './ledger';
import { PRICE_SCALE } from './money';
import { amortizationSchedule } from './planning';
import { initialAccounts } from './defaults';
import { type Account, type DataSet, defaultSettings, type Holding, type InstallmentPlan, type Transaction } from './types';

function cat(accounts: Account[], name: string): Account {
  const a = accounts.find((x) => x.name === name && (x.kind === 'expense' || x.kind === 'income'));
  if (!a) throw new Error(`categoría ${name}`);
  return a;
}

export function demoDataSet(asOf: ISODate): DataSet {
  const accounts = initialAccounts();
  const checking = makeAccount({ name: 'Cuenta nómina', kind: 'checking', institution: 'Banco Ejemplo' });
  const savings = makeAccount({ name: 'Ahorro', kind: 'savings', institution: 'Banco Digital Ficticio' });
  const cash = makeAccount({ name: 'Efectivo', kind: 'cash' });
  const card = makeAccount({
    name: 'Tarjeta Oro',
    kind: 'credit_card',
    institution: 'Banco Ejemplo',
    creditCard: { cutDay: 5, dueDay: 25, creditLimit: 60_000_00, annualRatePct: '48' },
  });
  const broker = makeAccount({ name: 'Casa de bolsa', kind: 'investment', institution: 'Broker Ficticio' });
  const cetesAcc = makeAccount({ name: 'Cetes', kind: 'investment', institution: 'Gobierno (ejemplo)' });
  const car = makeAccount({ name: 'Auto', kind: 'vehicle' });
  const start = addMonths(monthStart(asOf), -5);
  const loan = makeAccount({
    name: 'Crédito automotriz',
    kind: 'loan',
    institution: 'Financiera Ejemplo',
    loan: { principal: 180_000_00, annualRatePct: '13.5', termMonths: 36, startDate: addMonths(start, 0, 10), ivaOnInterest: true },
  });
  accounts.push(checking, savings, cash, card, broker, cetesAcc, car, loan);

  const h = (accountId: string, symbol: string, name: string, assetClass: Holding['assetClass']): Holding => ({
    id: uid('h_'),
    accountId,
    symbol,
    name,
    assetClass,
    currency: 'MXN',
    createdAt: nowIso(),
  });
  const etf = h(broker.id, 'IVVPESO', 'ETF S&P 500 (ejemplo)', 'etf');
  const naftrac = h(broker.id, 'NAFTRAC', 'ETF IPC (ejemplo)', 'etf');
  const fibra = h(broker.id, 'FUNO11', 'FIBRA (ejemplo)', 'reit');
  const cetes = h(cetesAcc.id, 'CETES28', 'CETES 28 días (ejemplo)', 'cetes');
  const holdings = [etf, naftrac, fibra, cetes];

  const txs: Transaction[] = [];
  const d0 = addMonths(start, 0, 1);
  txs.push(buildOpening({ date: d0, account: checking, amount: 42_350_00 }));
  txs.push(buildOpening({ date: d0, account: savings, amount: 85_000_00 }));
  txs.push(buildOpening({ date: d0, account: cash, amount: 2_500_00 }));
  txs.push(buildOpening({ date: d0, account: broker, amount: 30_000_00 }));
  txs.push(buildOpening({ date: d0, account: car, amount: 240_000_00 }));
  txs.push(buildOpening({ date: d0, account: loan, amount: 180_000_00 }));

  const sched = amortizationSchedule(180_000_00, 13.5, 36, { ivaOnInterest: true });
  const plans: InstallmentPlan[] = [];
  const C = (n: string) => cat(accounts, n);

  for (let i = 0; i < 6; i++) {
    const m = addMonths(start, i);
    const day = (d: number) => addMonths(m, 0, d);
    if (day(1) > asOf) break;
    const inc = (d: number, amt: number, desc: string, c = 'Sueldo') => day(d) <= asOf && txs.push(buildIncome({ date: day(d), description: desc, amount: amt, category: C(c), to: checking }));
    const exp = (d: number, amt: number, desc: string, c: string, from: Account = card) =>
      day(d) <= asOf && txs.push(buildExpense({ date: day(d), description: desc, amount: amt, category: C(c), from }));
    inc(15, 28_500_00, 'Nómina 1a quincena');
    inc(30, 28_500_00, 'Nómina 2a quincena');
    exp(1, 14_500_00, 'Renta departamento', 'Renta o hipoteca', checking);
    exp(3, 689_00, 'Internet fibra', 'Internet y telefonía');
    exp(4, 420_00 + i * 15_00, 'Luz CFE', 'Luz', checking);
    exp(2, 299_00, 'Streaming', 'Suscripciones');
    exp(6, 899_00, 'Gimnasio', 'Deporte y bienestar');
    exp(7, 2_180_45, 'Supermercado semanal', 'Supermercado');
    exp(14, 1_960_30, 'Supermercado semanal', 'Supermercado');
    exp(21, 2_340_10, 'Supermercado semanal', 'Supermercado');
    exp(28, 1_875_90, 'Supermercado semanal', 'Supermercado');
    exp(9, 186_00, 'Café de especialidad', 'Café');
    exp(12, 1_250_00 + i * 40_00, 'Cena con amigos', 'Comida');
    exp(18, 980_00, 'Gasolina', 'Gasolina');
    exp(26, 1_020_00, 'Gasolina', 'Gasolina');
    exp(19, 245_00, 'Viaje en app', 'Apps de transporte', cash);
    exp(23, 320_00, 'Comida rápida', 'Entrega a domicilio');
    if (i === 2) exp(16, 3_400_00, 'Consulta y estudios', 'Consultas');
    if (i === 4) exp(11, 6_800_00, 'Fin de semana en Puerto Peñasco', 'Ocio y viajes');
    if (i === 3 && day(8) <= asOf) {
      const t = buildExpense({ date: day(8), description: 'Laptop a 12 MSI', amount: 32_400_00, category: C('Tecnología'), from: card });
      txs.push(t);
      plans.push({ id: uid('p_'), cardAccountId: card.id, txId: t.id, description: 'Laptop a 12 MSI', total: 32_400_00, months: 12, purchaseDate: day(8), createdAt: nowIso() });
    }
    // pago de la tarjeta (del periodo anterior) desde nómina
    if (i > 0 && day(20) <= asOf) txs.push(buildTransfer({ date: day(20), description: 'Pago Tarjeta Oro', amount: 11_800_00 + i * 350_00, from: checking, to: card }));
    // ahorro e inversión mensual
    if (day(16) <= asOf) txs.push(buildTransfer({ date: day(16), description: 'Traspaso a ahorro', amount: 5_000_00, from: checking, to: savings }));
    if (day(16) <= asOf) txs.push(buildTransfer({ date: day(16), description: 'Aportación a casa de bolsa', amount: 4_000_00, from: checking, to: broker }));
    if (day(17) <= asOf) txs.push(buildInvestmentBuy({ date: day(17), description: 'Compra IVVPESO', account: broker, holding: etf, quantity: 60_000_000 + i * 1_000_000, cost: 4_000_00 + i * 66_00 }));
    if (day(10) <= asOf) {
      const r = sched[i]!;
      txs.push(buildLoanPayment({ date: day(10), description: 'Mensualidad crédito auto', loan, from: checking, principal: r.principal, interest: r.interest, iva: r.iva }));
    }
    if (day(28) <= asOf) txs.push(buildInvestmentIncome({ date: day(28), description: 'Rendimiento cuenta de ahorro', amount: 640_00 + i * 5_00, to: savings }));
  }
  // compras iniciales del portafolio
  txs.push(buildInvestmentBuy({ date: addMonths(start, 0, 3), description: 'Compra NAFTRAC', account: broker, holding: naftrac, quantity: 200_000_000, cost: 11_200_00 }));
  txs.push(buildInvestmentBuy({ date: addMonths(start, 0, 3), description: 'Compra FUNO11', account: broker, holding: fibra, quantity: 400_000_000, cost: 9_600_00 }));
  txs.push(buildTransfer({ date: addMonths(start, 0, 4), description: 'Traspaso a Cetes', amount: 50_000_00, from: savings, to: cetesAcc }));
  txs.push(buildInvestmentBuy({ date: addMonths(start, 0, 4), description: 'Compra CETES 28', account: cetesAcc, holding: cetes, quantity: 5_049_000_000, cost: 50_000_00 - 21_31 }));

  const price = (holdingId: string, date: ISODate, major: string, source: 'manual' | 'estimate' = 'manual') => {
    const [i, f = ''] = major.split('.');
    return { id: uid('q_'), holdingId, date, priceE8: (BigInt(i!) * PRICE_SCALE + BigInt(f.padEnd(8, '0'))).toString(), source };
  };
  const prices = [
    price(etf.id, asOf, '68.42'),
    price(naftrac.id, asOf, '57.90'),
    price(fibra.id, asOf, '23.15'),
    price(cetes.id, asOf, '9.98', 'estimate'),
  ];

  return {
    accounts,
    transactions: txs.sort((a, b) => a.date.localeCompare(b.date)),
    holdings,
    prices,
    fxRates: [],
    installmentPlans: plans,
    budgets: [
      { id: uid('b_'), categoryId: C('Supermercado').id, amount: 8_500_00, createdAt: nowIso() },
      { id: uid('b_'), categoryId: C('Restaurantes').id, amount: 2_500_00, createdAt: nowIso() },
      { id: uid('b_'), categoryId: C('Transporte').id, amount: 2_800_00, createdAt: nowIso() },
      { id: uid('b_'), categoryId: C('Suscripciones').id, amount: 400_00, createdAt: nowIso() },
    ],
    goals: [
      { id: uid('g_'), name: 'Fondo de emergencia', kind: 'emergency', target: 0, months: 6, accountIds: [savings.id], createdAt: nowIso() },
      { id: uid('g_'), name: 'Viaje a Japón', kind: 'purchase', target: 90_000_00, targetDate: addMonths(asOf, 14), accountIds: [cetesAcc.id], monthlyContribution: 3_000_00, expectedAnnualReturnPct: '10', createdAt: nowIso() },
    ],
    recurring: [
      {
        id: uid('r_'),
        name: 'Streaming',
        frequency: 'monthly',
        nextDate: addMonths(monthStart(asOf), 1, 2),
        anchorDay: 2,
        active: true,
        template: { description: 'Streaming', kind: 'expense', postings: buildExpense({ date: asOf, description: 'x', amount: 299_00, category: C('Suscripciones'), from: card }).postings },
        createdAt: nowIso(),
      },
    ],
    settings: { ...defaultSettings(), onboarded: true, defaultAccountId: card.id },
  };
}
