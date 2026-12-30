import { add, BASE_CURRENCY, convertMinor, type Minor, ratioBp, sum } from './money';
import { addDays, addMonths, monthEnd, monthKey, monthRange, monthStart, parts, type ISODate } from './dates';
import { balancesAt, groupOf, indexById, rootCategoryId } from './ledger';
import { latestFx, valueAccount, type AccountValuation } from './valuation';
import { type Account, type AssetClass, type DataSet, LIQUID_KINDS, NON_FINANCIAL_KINDS, type Transaction } from './types';

export interface NetWorthSnapshot {
  asOf: ISODate;
  assets: Minor;
  liabilities: Minor;
  netWorth: Minor;
  /** Efectivo, cuentas bancarias y de ahorro. */
  liquid: Minor;
  /** Cuentas de inversión a valor de mercado. */
  investments: Minor;
  /** Bienes no financieros (inmuebles, vehículos, otros). */
  nonFinancial: Minor;
  receivables: Minor;
  creditCards: Minor;
  loans: Minor;
  /** Activos financieros líquidos (liquidez + inversiones) − tarjetas de crédito. */
  liquidNetWorth: Minor;
  /** Pasivos / activos, en puntos básicos. */
  debtRatioBp: number | null;
  unrealized: Minor;
  /** Cuentas que no se pudieron convertir por falta de tipo de cambio. */
  missingFx: string[];
  accounts: AccountValuation[];
}

export function netWorthAt(ds: DataSet, asOf: ISODate): NetWorthSnapshot {
  const balances = balancesAt(ds.transactions, asOf);
  const snap: NetWorthSnapshot = {
    asOf,
    assets: 0,
    liabilities: 0,
    netWorth: 0,
    liquid: 0,
    investments: 0,
    nonFinancial: 0,
    receivables: 0,
    creditCards: 0,
    loans: 0,
    liquidNetWorth: 0,
    debtRatioBp: null,
    unrealized: 0,
    missingFx: [],
    accounts: [],
  };
  for (const a of ds.accounts) {
    const g = groupOf(a);
    if (g !== 'asset' && g !== 'liability') continue;
    const v = valueAccount(a, balances, ds, asOf);
    snap.accounts.push(v);
    if (v.valueBase === null) {
      if (v.value !== 0) snap.missingFx.push(a.name);
      continue;
    }
    const x = v.valueBase;
    if (g === 'asset') {
      snap.assets = add(snap.assets, x);
      if (LIQUID_KINDS.includes(a.kind)) snap.liquid = add(snap.liquid, x);
      else if (a.kind === 'investment') snap.investments = add(snap.investments, x);
      else if (NON_FINANCIAL_KINDS.includes(a.kind)) snap.nonFinancial = add(snap.nonFinancial, x);
      else if (a.kind === 'receivable') snap.receivables = add(snap.receivables, x);
      if (a.kind === 'investment') {
        const fx = latestFx(ds.fxRates, a.currency, asOf);
        if (fx) snap.unrealized = add(snap.unrealized, convertMinor(v.unrealized, a.currency, BASE_CURRENCY, fx.rateE8));
      }
    } else {
      snap.liabilities = add(snap.liabilities, x);
      if (a.kind === 'credit_card') snap.creditCards = add(snap.creditCards, x);
      else snap.loans = add(snap.loans, x);
    }
  }
  snap.netWorth = add(snap.assets, -snap.liabilities);
  snap.liquidNetWorth = add(snap.liquid, snap.investments, -snap.creditCards);
  snap.debtRatioBp = ratioBp(snap.liabilities, snap.assets);
  return snap;
}

/** Uso agregado en MXN. Una tarjeta sin límite o tipo de cambio impide calcular el indicador. */
export function cardUsageBp(ds: DataSet, snap: NetWorthSnapshot): number | null {
  let limit = 0;
  let debt = 0;
  for (const { account, valueBase } of snap.accounts) {
    if (account.kind !== 'credit_card' || account.archived) continue;
    const creditLimit = account.creditCard?.creditLimit;
    const fx = latestFx(ds.fxRates, account.currency, snap.asOf);
    if (!creditLimit || !fx || valueBase === null) return null;
    limit = add(limit, convertMinor(creditLimit, account.currency, BASE_CURRENCY, fx.rateE8));
    debt = add(debt, Math.max(0, valueBase));
  }
  return ratioBp(debt, limit);
}

// ---------- Flujos de un periodo ----------

export interface CategoryAmount {
  accountId: string;
  rootId: string;
  amount: Minor; // en moneda base, positivo
}

export interface PeriodFlows {
  from: ISODate;
  to: ISODate;
  income: Minor;
  /** Ingresos por rendimientos (dividendos, intereses, ganancias realizadas). */
  investmentIncome: Minor;
  expense: Minor;
  fixedExpense: Minor;
  variableExpense: Minor;
  /** Resultado: ingresos − gastos (devengado, sin transferencias ni pagos de tarjeta). */
  savings: Minor;
  savingsRateBp: number | null;
  /** Entradas y salidas de efectivo en cuentas líquidas (excluye traspasos entre ellas). */
  cashIn: Minor;
  cashOut: Minor;
  netCashFlow: Minor;
  /** Aportaciones netas a inversiones desde cuentas fuera de la cuenta de inversión. */
  netInvested: Minor;
  /** Capital amortizado de créditos y pagos de tarjeta. */
  debtPaid: Minor;
  expenseByCategory: CategoryAmount[];
  incomeByCategory: CategoryAmount[];
  missingFx: number;
}

/**
 * Convierte a moneda base con el tipo de cambio vigente en la fecha; si no hay uno anterior,
 * usa el primero posterior (mejor que omitir el movimiento). null solo si no hay ninguno.
 */
export function toBase(ds: Pick<DataSet, 'fxRates'>, amount: Minor, currency: string, date: ISODate): Minor | null {
  if (currency === BASE_CURRENCY) return amount;
  let fx = latestFx(ds.fxRates, currency, date);
  if (!fx) {
    const later = ds.fxRates.filter((r) => r.currency === currency).sort((a, b) => a.date.localeCompare(b.date))[0];
    if (later) fx = { rateE8: BigInt(later.rateE8), date: later.date };
  }
  return fx ? convertMinor(amount, currency, BASE_CURRENCY, fx.rateE8) : null;
}

export function flows(ds: DataSet, from: ISODate, to: ISODate): PeriodFlows {
  const acc = indexById(ds.accounts);
  const out: PeriodFlows = {
    from,
    to,
    income: 0,
    investmentIncome: 0,
    expense: 0,
    fixedExpense: 0,
    variableExpense: 0,
    savings: 0,
    savingsRateBp: null,
    cashIn: 0,
    cashOut: 0,
    netCashFlow: 0,
    netInvested: 0,
    debtPaid: 0,
    expenseByCategory: [],
    incomeByCategory: [],
    missingFx: 0,
  };
  const exp = new Map<string, number>();
  const inc = new Map<string, number>();
  for (const t of ds.transactions) {
    if (t.date < from || t.date > to) continue;
    const accts = t.postings.map((p) => acc.get(p.accountId));
    const touchesInvestment = accts.some((a) => a?.kind === 'investment');
    // Traspasos entre cuentas líquidas (incluso entre monedas) no son entradas ni salidas de efectivo;
    // los saldos iniciales tampoco.
    const allLiquid =
      t.kind === 'opening' || accts.every((a) => a && (LIQUID_KINDS.includes(a.kind) || a.system?.startsWith('fx:')));
    for (let i = 0; i < t.postings.length; i++) {
      const p = t.postings[i]!;
      const a = accts[i];
      if (!a) continue;
      const x = toBase(ds, p.amount, p.currency, t.date);
      if (x === null) {
        out.missingFx++;
        continue;
      }
      const g = groupOf(a);
      if (g === 'expense') {
        out.expense = add(out.expense, x);
        exp.set(a.id, add(exp.get(a.id) ?? 0, x));
        if (a.nature === 'fixed') out.fixedExpense = add(out.fixedExpense, x);
        else out.variableExpense = add(out.variableExpense, x);
      } else if (g === 'income') {
        out.income = add(out.income, -x);
        inc.set(a.id, add(inc.get(a.id) ?? 0, -x));
        if (a.system?.startsWith('realized') || a.system?.startsWith('investIncome')) out.investmentIncome = add(out.investmentIncome, -x);
      } else if (LIQUID_KINDS.includes(a.kind) && !allLiquid) {
        if (x > 0) out.cashIn = add(out.cashIn, x);
        else out.cashOut = add(out.cashOut, -x);
      }
      // Aportación neta = dinero que sale de cuentas de balance no-inversión hacia inversiones
      // (compras y traspasos), menos lo que regresa (ventas y retiros hacia esas cuentas).
      if (touchesInvestment && a.kind !== 'investment' && (g === 'asset' || g === 'liability')) out.netInvested = add(out.netInvested, -x);
      if (g === 'liability' && x > 0 && (t.kind === 'card_payment' || t.kind === 'loan_payment')) out.debtPaid = add(out.debtPaid, x);
    }
  }
  out.savings = add(out.income, -out.expense);
  out.savingsRateBp = out.income > 0 ? ratioBp(out.savings, out.income) : null;
  out.netCashFlow = out.cashIn - out.cashOut;
  const toList = (m: Map<string, number>): CategoryAmount[] =>
    [...m.entries()]
      .map(([accountId, amount]) => ({ accountId, rootId: rootCategoryId(acc, accountId), amount }))
      .sort((a, b) => b.amount - a.amount);
  out.expenseByCategory = toList(exp);
  out.incomeByCategory = toList(inc);
  return out;
}

/** Suma por categoría raíz. */
export function byRoot(list: CategoryAmount[]): CategoryAmount[] {
  const m = new Map<string, number>();
  for (const c of list) m.set(c.rootId, (m.get(c.rootId) ?? 0) + c.amount);
  return [...m.entries()].map(([rootId, amount]) => ({ accountId: rootId, rootId, amount })).sort((a, b) => b.amount - a.amount);
}

export function monthFlows(ds: DataSet, key: string): PeriodFlows {
  const start = `${key}-01`;
  return flows(ds, start, monthEnd(start));
}

export interface MonthPoint {
  key: string;
  income: Minor;
  expense: Minor;
  savings: Minor;
  netWorth: Minor;
}

export function monthlySeries(ds: DataSet, endDate: ISODate, months: number): MonthPoint[] {
  const start = addMonths(monthStart(endDate), -(months - 1));
  return monthRange(start, endDate).map((key) => {
    const end = monthEnd(`${key}-01`);
    const asOf = end < endDate ? end : endDate;
    const f = flows(ds, key + '-01', asOf);
    const nw = netWorthAt(ds, asOf).netWorth;
    return { key, income: f.income, expense: f.expense, savings: f.savings, netWorth: nw };
  });
}

// ---------- Variación patrimonial ----------

export interface NetWorthChange {
  start: Minor;
  end: Minor;
  change: Minor;
  changeBp: number | null;
  /** Resultado del periodo (ingresos − gastos), incluye rendimientos realizados. */
  netIncome: Minor;
  /** Cambio en plusvalía/minusvalía no realizada. */
  unrealizedChange: Minor;
  /** Saldos iniciales y ajustes de conciliación (capital). */
  equityFlows: Minor;
  /** Efecto cambiario y otros no explicados por lo anterior. */
  other: Minor;
}

export function netWorthChange(ds: DataSet, from: ISODate, to: ISODate): NetWorthChange {
  const s = netWorthAt(ds, addDays(from, -1));
  const e = netWorthAt(ds, to);
  const f = flows(ds, from, to);
  let equityFlows = 0;
  const acc = indexById(ds.accounts);
  for (const t of ds.transactions) {
    if (t.date < from || t.date > to) continue;
    for (const p of t.postings) {
      const a = acc.get(p.accountId);
      if (a && groupOf(a) === 'equity' && !a.system?.startsWith('fx')) {
        const x = toBase(ds, -p.amount, p.currency, t.date);
        if (x !== null) equityFlows = add(equityFlows, x);
      }
    }
  }
  const change = add(e.netWorth, -s.netWorth);
  const unrealizedChange = add(e.unrealized, -s.unrealized);
  return {
    start: s.netWorth,
    end: e.netWorth,
    change,
    changeBp: s.netWorth !== 0 ? ratioBp(change, Math.abs(s.netWorth)) : null,
    netIncome: f.savings,
    unrealizedChange,
    equityFlows,
    other: add(change, -f.savings, -unrealizedChange, -equityFlows),
  };
}

// ---------- Composición ----------

export interface Slice {
  key: string;
  label: string;
  amount: Minor;
}

const CLASS_LABEL: Record<AssetClass, string> = {
  equity: 'Acciones',
  etf: 'ETFs',
  fund: 'Fondos',
  fixed_income: 'Renta fija',
  cetes: 'CETES',
  crypto: 'Cripto',
  reit: 'FIBRAs',
  other: 'Otros instrumentos',
};
export function assetClassLabel(c: AssetClass): string {
  return CLASS_LABEL[c];
}

/** Distribución de activos: liquidez, inversiones por clase, bienes y otros. */
export function assetAllocation(snap: NetWorthSnapshot, ds: DataSet): Slice[] {
  const m = new Map<string, Slice>();
  const addTo = (key: string, label: string, amount: Minor) => {
    const s = m.get(key) ?? { key, label, amount: 0 };
    s.amount += amount;
    m.set(key, s);
  };
  for (const v of snap.accounts) {
    if (groupOf(v.account) !== 'asset' || v.valueBase === null) continue;
    const fx = latestFx(ds.fxRates, v.account.currency, snap.asOf);
    const conv = (x: Minor) => (fx ? convertMinor(x, v.account.currency, BASE_CURRENCY, fx.rateE8) : 0);
    if (v.account.kind === 'investment') {
      let inHoldings = 0;
      for (const h of v.holdings) {
        addTo(`class:${h.holding.assetClass}`, CLASS_LABEL[h.holding.assetClass], conv(h.value));
        inHoldings += h.value;
      }
      const cash = v.value - inHoldings;
      if (cash !== 0) addTo('liquid', 'Liquidez', conv(cash));
    } else if (LIQUID_KINDS.includes(v.account.kind)) addTo('liquid', 'Liquidez', v.valueBase);
    else if (v.account.kind === 'property') addTo('property', 'Inmuebles', v.valueBase);
    else if (v.account.kind === 'vehicle') addTo('vehicle', 'Vehículos', v.valueBase);
    else if (v.account.kind === 'receivable') addTo('receivable', 'Cuentas por cobrar', v.valueBase);
    else addTo('other', 'Otros activos', v.valueBase);
  }
  return [...m.values()].filter((s) => s.amount !== 0).sort((a, b) => b.amount - a.amount);
}

// ---------- Patrones de consumo ----------

export interface Patterns {
  byWeekday: Minor[]; // 0 = domingo
  topPayees: { description: string; count: number; total: Minor }[];
  /** Categorías cuyo gasto del mes supera en >25 % su promedio de los 3 meses previos. */
  anomalies: { accountId: string; current: Minor; average: Minor }[];
}

export function spendingPatterns(ds: DataSet, asOf: ISODate): Patterns {
  const acc = indexById(ds.accounts);
  const from = addMonths(monthStart(asOf), -2);
  const byWeekday = [0, 0, 0, 0, 0, 0, 0];
  const payees = new Map<string, { description: string; count: number; total: number }>();
  for (const t of ds.transactions) {
    if (t.date < from || t.date > asOf) continue;
    const e = sum(t.postings.filter((p) => acc.get(p.accountId)?.kind === 'expense')
      .map(p => toBase(ds, p.amount, p.currency, t.date) ?? 0));
    if (e <= 0) continue;
    const { y, m, day } = parts(t.date);
    byWeekday[new Date(Date.UTC(y, m - 1, day)).getUTCDay()]! += e;
    const k = t.description.trim().toLowerCase();
    const pe = payees.get(k) ?? { description: t.description.trim(), count: 0, total: 0 };
    pe.count++;
    pe.total += e;
    payees.set(k, pe);
  }
  const cur = flows(ds, monthStart(asOf), asOf);
  const prev = closedMonths(ds, asOf, 3);
  const anomalies: Patterns['anomalies'] = [];
  for (const c of byRoot(cur.expenseByCategory)) {
    if (!prev.length) break;
    const avg = Math.round(sum(prev.map((p) => byRoot(p.expenseByCategory).find((x) => x.rootId === c.rootId)?.amount ?? 0)) / prev.length);
    if (avg > 0 && c.amount > avg * 1.25) anomalies.push({ accountId: c.rootId, current: c.amount, average: avg });
  }
  return {
    byWeekday,
    topPayees: [...payees.values()].sort((a, b) => b.total - a.total).slice(0, 5),
    anomalies,
  };
}

/** Desde el primer movimiento real, contando los meses intermedios sin actividad. */
function closedMonths(ds: DataSet, asOf: ISODate, n: number): PeriodFlows[] {
  const first = ds.transactions.filter(t => t.kind !== 'opening')
    .reduce<string | null>((m, t) => !m || t.date < m ? t.date : m, null);
  const periods: PeriodFlows[] = [];
  for (let i = 1; first && i <= n; i++) {
    const key = monthKey(addMonths(monthStart(asOf), -i));
    if (key < monthKey(first)) break;
    periods.push(monthFlows(ds, key));
  }
  return periods;
}

export function averageMonthlyIncome(ds: DataSet, asOf: ISODate, n = 3): Minor {
  const periods = closedMonths(ds, asOf, n);
  return periods.length ? Math.round(sum(periods.map(f => f.income)) / periods.length) : 0;
}

/** Promedio mensual de gasto (total y esencial) de los últimos n meses cerrados. */
export function averageMonthlyExpense(ds: DataSet, asOf: ISODate, n = 3): { total: Minor; essential: Minor } {
  const acc = indexById(ds.accounts);
  let total = 0;
  let essential = 0;
  const periods = closedMonths(ds, asOf, n);
  const months = periods.length;
  for (const f of periods) {
    total = add(total, f.expense);
    for (const c of f.expenseByCategory) {
      const a = acc.get(c.accountId);
      const root = acc.get(c.rootId);
      if (a?.essential || root?.essential) essential = add(essential, c.amount);
    }
  }
  if (!months) return { total: 0, essential: 0 };
  return { total: Math.round(total / months), essential: Math.round(essential / months) };
}

export function txTouches(t: Transaction, accountId: string): boolean {
  return t.postings.some((p) => p.accountId === accountId);
}

export function isCategory(a: Account): boolean {
  const g = groupOf(a);
  return g === 'income' || g === 'expense';
}
