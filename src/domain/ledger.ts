import { add, assertMinor, type CurrencyCode, type Minor, mulDiv } from './money';
import { isISODate, type ISODate } from './dates';
import {
  type Account,
  type AccountGroup,
  type AccountKind,
  type DataSet,
  type Holding,
  KIND_GROUP,
  type Posting,
  type Transaction,
  type TxKind,
} from './types';

export function uid(prefix = ''): string {
  const bytes = new Uint8Array(10);
  globalThis.crypto.getRandomValues(bytes);
  return prefix + Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 16);
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function groupOf(a: Pick<Account, 'kind'>): AccountGroup {
  return KIND_GROUP[a.kind];
}

/** +1 si el saldo natural es deudor (activos, gastos), −1 si es acreedor. */
export function naturalSign(a: Pick<Account, 'kind'>): 1 | -1 {
  const g = groupOf(a);
  return g === 'asset' || g === 'expense' ? 1 : -1;
}

// ---------- Cuentas del sistema ----------

export const SYS = {
  opening: { key: 'opening', name: 'Saldos iniciales', kind: 'equity' as AccountKind },
  adjust: { key: 'adjust', name: 'Ajustes de conciliación', kind: 'equity' as AccountKind },
  fx: { key: 'fx', name: 'Conversión de divisas', kind: 'equity' as AccountKind },
  realized: { key: 'realized', name: 'Ganancias realizadas', kind: 'income' as AccountKind },
  investIncome: { key: 'investIncome', name: 'Rendimientos y dividendos', kind: 'income' as AccountKind },
  interest: { key: 'interest', name: 'Intereses y comisiones financieras', kind: 'expense' as AccountKind },
  uncatExpense: { key: 'uncatExpense', name: 'Sin categoría', kind: 'expense' as AccountKind },
  uncatIncome: { key: 'uncatIncome', name: 'Otros ingresos', kind: 'income' as AccountKind },
} as const;
export type SysKey = keyof typeof SYS;

export function makeAccount(p: Partial<Account> & Pick<Account, 'name' | 'kind'>): Account {
  return { id: p.id ?? uid('a_'), currency: 'MXN', createdAt: nowIso(), ...p };
}

/** Garantiza que existan las cuentas del sistema (una por moneda en capital). */
export function ensureSystemAccounts(accounts: Account[], currency: CurrencyCode = 'MXN'): Account[] {
  const out = [...accounts];
  for (const s of Object.values(SYS)) {
    const sysKey = `${s.key}:${currency}`;
    if (!out.some((a) => a.system === sysKey)) {
      out.push(
        makeAccount({
          id: `sys_${s.key}_${currency}`,
          name: currency === 'MXN' ? s.name : `${s.name} (${currency})`,
          kind: s.kind,
          currency,
          system: sysKey,
        }),
      );
    }
  }
  return out;
}

export function sysAccountId(key: SysKey, currency: CurrencyCode = 'MXN'): string {
  return `sys_${SYS[key].key}_${currency}`;
}

// ---------- Validación ----------

export class LedgerError extends Error {}

export function validateTransaction(tx: Transaction, accounts: Map<string, Account>, holdings?: Map<string, Holding>): void {
  if (!isISODate(tx.date)) throw new LedgerError('Fecha inválida');
  if (typeof tx.description !== 'string' || !tx.description.trim()) throw new LedgerError('Falta la descripción');
  if (!Array.isArray(tx.postings) || tx.postings.length < 2) throw new LedgerError('Un movimiento necesita al menos dos asientos');
  const totals = new Map<string, bigint>();
  for (const p of tx.postings) {
    assertMinor(p.amount, 'asiento');
    const acc = accounts.get(p.accountId);
    if (!acc) throw new LedgerError(`Cuenta inexistente: ${p.accountId}`);
    if (acc.currency !== p.currency) throw new LedgerError(`Moneda ${p.currency} no coincide con la cuenta ${acc.name}`);
    if (p.quantity !== undefined) {
      if (!p.holdingId) throw new LedgerError('Una cantidad requiere instrumento');
      if (!Number.isSafeInteger(p.quantity)) throw new LedgerError('Cantidad inválida');
    }
    if (p.holdingId) {
      if (!p.quantity) throw new LedgerError('El instrumento requiere una cantidad');
      if (acc.kind !== 'investment') throw new LedgerError('Un instrumento solo puede asentarse en una cuenta de inversión');
      const h = holdings?.get(p.holdingId);
      if (holdings && !h) throw new LedgerError('Instrumento inexistente');
      if (h && h.accountId !== acc.id) throw new LedgerError('El instrumento pertenece a otra cuenta');
    }
    totals.set(p.currency, (totals.get(p.currency) ?? 0n) + BigInt(p.amount));
  }
  for (const [cur, t] of totals) {
    if (t !== 0n) throw new LedgerError(`El movimiento no cuadra en ${cur} (diferencia ${t})`);
  }
  if (tx.postings.every((p) => p.amount === 0 && !p.quantity)) throw new LedgerError('El importe no puede ser cero');
  if (tx.kind === 'investment_buy' || tx.kind === 'investment_sell') {
    const instruments = tx.postings.filter(p => p.holdingId);
    if (instruments.length !== 1) throw new LedgerError('La operación debe incluir un instrumento');
  }
  if (tx.kind === 'split') {
    const lines = tx.postings.filter(p => accounts.get(p.accountId)?.kind === 'expense' && p.amount > 0);
    const payment = tx.postings.find(p => p.amount < 0);
    if (lines.length < 2 || lines.length !== tx.postings.length - 1 || !payment) throw new LedgerError('Partidas de gasto inválidas');
    requireGroup(accounts.get(payment.accountId)!, ['asset', 'liability'], 'Cuenta de pago');
  }
}

// ---------- Saldos ----------

export interface Balance {
  /** Saldo con signo contable (débito +). */
  signed: Minor;
  /** Asientos sin instrumento: efectivo dentro de la cuenta. */
  cashSigned: Minor;
  /** Por instrumento: costo (signed) y cantidad. */
  holdings: Map<string, { cost: Minor; qty: number }>;
}

function emptyBalance(): Balance {
  return { signed: 0, cashSigned: 0, holdings: new Map() };
}

/** Saldos contables por cuenta al cierre de `asOf` (inclusive). */
export function balancesAt(transactions: Transaction[], asOf?: ISODate): Map<string, Balance> {
  const out = new Map<string, Balance>();
  for (const tx of transactions) {
    if (asOf && tx.date > asOf) continue;
    for (const p of tx.postings) {
      let b = out.get(p.accountId);
      if (!b) out.set(p.accountId, (b = emptyBalance()));
      b.signed = assertMinor(b.signed + p.amount, 'saldo');
      if (p.holdingId) {
        const h = b.holdings.get(p.holdingId) ?? { cost: 0, qty: 0 };
        h.cost = assertMinor(h.cost + p.amount, 'costo');
        h.qty = assertMinor(h.qty + (p.quantity ?? 0), 'cantidad');
        b.holdings.set(p.holdingId, h);
      } else {
        b.cashSigned = assertMinor(b.cashSigned + p.amount, 'efectivo');
      }
    }
  }
  return out;
}

/** Saldo en signo natural (lo que el usuario espera ver: deuda positiva en un pasivo). */
export function displayBalance(account: Account, balances: Map<string, Balance>): Minor {
  return naturalSign(account) * (balances.get(account.id)?.signed ?? 0) || 0;
}

// ---------- Constructores de movimientos ----------

interface Base {
  date: ISODate;
  description: string;
  note?: string;
  paymentMethod?: string;
  tags?: string[];
  id?: string;
}

function tx(kind: TxKind, b: Base, postings: Posting[]): Transaction {
  if (!isISODate(b.date)) throw new LedgerError('Fecha inválida');
  if (!b.description.trim()) throw new LedgerError('Falta la descripción');
  const t = nowIso();
  const out: Transaction = {
    id: b.id ?? uid('t_'),
    date: b.date,
    description: b.description.trim(),
    kind,
    postings,
    createdAt: t,
    updatedAt: t,
  };
  if (b.note) out.note = b.note;
  if (b.paymentMethod) out.paymentMethod = b.paymentMethod;
  if (b.tags?.length) out.tags = b.tags;
  return out;
}

function pos(a: Account, amount: Minor, extra: Partial<Posting> = {}): Posting {
  return { accountId: a.id, amount, currency: a.currency, ...extra };
}

function requireGroup(a: Account, groups: AccountGroup[], label: string): void {
  if (!groups.includes(groupOf(a))) throw new LedgerError(`${label}: tipo de cuenta no válido (${a.name})`);
}

function requirePositive(amount: Minor): void {
  assertMinor(amount);
  if (amount <= 0) throw new LedgerError('El importe debe ser mayor a cero');
}

/** Gasto pagado con un activo (efectivo, débito) o con un pasivo (tarjeta de crédito). */
export function buildExpense(b: Base & { amount: Minor; category: Account; from: Account }): Transaction {
  requirePositive(b.amount);
  requireGroup(b.category, ['expense'], 'Categoría');
  requireGroup(b.from, ['asset', 'liability'], 'Cuenta de pago');
  if (b.category.currency !== b.from.currency) throw new LedgerError('La categoría y la cuenta deben estar en la misma moneda');
  return tx('expense', b, [pos(b.category, b.amount), pos(b.from, -b.amount)]);
}

/** Ingreso depositado en un activo. */
export function buildIncome(b: Base & { amount: Minor; category: Account; to: Account }): Transaction {
  requirePositive(b.amount);
  requireGroup(b.category, ['income'], 'Categoría');
  requireGroup(b.to, ['asset', 'liability'], 'Cuenta destino');
  if (b.category.currency !== b.to.currency) throw new LedgerError('La categoría y la cuenta deben estar en la misma moneda');
  return tx('income', b, [pos(b.to, b.amount), pos(b.category, -b.amount)]);
}

/** Gasto dividido en varias categorías con un solo pago. */
export function buildSplitExpense(b: Base & { from: Account; lines: { category: Account; amount: Minor }[] }): Transaction {
  requireGroup(b.from, ['asset', 'liability'], 'Cuenta de pago');
  if (b.lines.length < 2) throw new LedgerError('Agrega al menos dos partidas');
  let total = 0;
  const postings: Posting[] = [];
  for (const l of b.lines) {
    requirePositive(l.amount);
    requireGroup(l.category, ['expense'], 'Categoría');
    if (l.category.currency !== b.from.currency) throw new LedgerError('Todas las partidas deben tener la moneda de la cuenta');
    postings.push(pos(l.category, l.amount));
    total = add(total, l.amount);
  }
  postings.push(pos(b.from, -total));
  return tx('split', b, postings);
}

/**
 * Transferencia entre cuentas propias. No es ingreso ni gasto.
 * Si el destino es tarjeta o crédito, se clasifica como pago de pasivo (no duplica el gasto).
 * Entre monedas distintas, cada lado cuadra contra "Conversión de divisas" en su moneda.
 */
export function buildTransfer(
  b: Base & { amount: Minor; from: Account; to: Account; toAmount?: Minor },
): Transaction {
  requirePositive(b.amount);
  requireGroup(b.from, ['asset', 'liability'], 'Origen');
  requireGroup(b.to, ['asset', 'liability'], 'Destino');
  if (b.from.id === b.to.id) throw new LedgerError('Origen y destino son la misma cuenta');
  if (b.from.currency !== b.to.currency) {
    const toAmount = b.toAmount ?? 0;
    requirePositive(toAmount);
    return tx('fx_transfer', b, [
      pos(b.from, -b.amount),
      { accountId: sysAccountId('fx', b.from.currency), amount: b.amount, currency: b.from.currency },
      pos(b.to, toAmount),
      { accountId: sysAccountId('fx', b.to.currency), amount: -toAmount, currency: b.to.currency },
    ]);
  }
  const kind: TxKind = groupOf(b.to) === 'liability' ? 'card_payment' : 'transfer';
  return tx(kind, b, [pos(b.from, -b.amount), pos(b.to, b.amount)]);
}

/**
 * Saldo inicial. Para activos: monto que tiene. Para pasivos: monto que debe (positivo).
 * Contrapartida: capital "Saldos iniciales" (no es ingreso).
 */
export function buildOpening(b: Omit<Base, 'description'> & { account: Account; amount: Minor; description?: string }): Transaction {
  assertMinor(b.amount);
  if (b.amount === 0) throw new LedgerError('Saldo inicial en cero: no se registra');
  const signed = naturalSign(b.account) * b.amount;
  return tx('opening', { ...b, description: b.description ?? `Saldo inicial · ${b.account.name}` }, [
    pos(b.account, signed),
    { accountId: sysAccountId('opening', b.account.currency), amount: -signed, currency: b.account.currency },
  ]);
}

/**
 * Conciliación: lleva el saldo (natural) de la cuenta a `actual`.
 * La diferencia va contra "Ajustes de conciliación" (capital), salvo que se indique una categoría
 * de gasto/ingreso (p. ej. si la diferencia es un gasto no registrado).
 */
export function buildAdjustment(
  b: Omit<Base, 'description'> & {
    account: Account;
    currentDisplay: Minor;
    actual: Minor;
    against?: Account;
    description?: string;
  },
): Transaction | null {
  const diffNatural = b.actual - b.currentDisplay;
  if (diffNatural === 0) return null;
  const signed = naturalSign(b.account) * diffNatural;
  const counterId = b.against?.id ?? sysAccountId('adjust', b.account.currency);
  return tx('adjustment', { ...b, description: b.description ?? `Conciliación · ${b.account.name}` }, [
    pos(b.account, signed),
    { accountId: counterId, amount: -signed, currency: b.account.currency },
  ]);
}

/**
 * Compra de un instrumento. El costo (incluye comisiones) se capitaliza en el costo del instrumento.
 * Se paga con el efectivo de la misma cuenta de inversión o con otra cuenta propia (aportación).
 */
export function buildInvestmentBuy(
  b: Base & { account: Account; holding: Holding; quantity: number; cost: Minor; funding?: Account },
): Transaction {
  requirePositive(b.cost);
  if (!Number.isSafeInteger(b.quantity) || b.quantity <= 0) throw new LedgerError('Cantidad inválida');
  if (b.account.kind !== 'investment') throw new LedgerError('La cuenta debe ser de inversión');
  if (b.holding.accountId !== b.account.id) throw new LedgerError('El instrumento pertenece a otra cuenta');
  if (b.holding.currency !== b.account.currency) throw new LedgerError('El instrumento debe estar en la moneda de la cuenta');
  const funding = b.funding ?? b.account;
  if (funding.currency !== b.account.currency) throw new LedgerError('La cuenta de origen debe estar en la misma moneda');
  return tx('investment_buy', b, [
    pos(b.account, b.cost, { holdingId: b.holding.id, quantity: b.quantity }),
    pos(funding, -b.cost),
  ]);
}

/** Costo proporcional al vender. La última venta absorbe cualquier centavo residual. */
export function soldCost(position: { cost: Minor; qty: number }, quantity: number): Minor {
  requirePositive(quantity);
  if (quantity > position.qty) throw new LedgerError('No puedes vender más unidades de las que tienes');
  return quantity === position.qty ? position.cost : mulDiv(position.cost, BigInt(quantity), BigInt(position.qty));
}

/** Posición (costo y cantidad) de un instrumento a una fecha. */
export function positionOf(transactions: Transaction[], holdingId: string, asOf?: ISODate): { cost: Minor; qty: number } {
  let cost = 0;
  let qty = 0;
  for (const t of transactions) {
    if (asOf && t.date > asOf) continue;
    for (const p of t.postings) {
      if (p.holdingId === holdingId) {
        cost = add(cost, p.amount);
        qty = add(qty, p.quantity ?? 0);
      }
    }
  }
  return { cost, qty };
}

/**
 * Venta con costo promedio ponderado. Produce:
 *  destino +ingreso neto, instrumento −costo vendido, "Ganancias realizadas" −(ingreso − costo).
 */
export function buildInvestmentSell(
  b: Base & {
    account: Account;
    holding: Holding;
    quantity: number;
    proceeds: Minor;
    to?: Account;
    position: { cost: Minor; qty: number };
  },
): Transaction {
  requirePositive(b.proceeds);
  if (!Number.isSafeInteger(b.quantity) || b.quantity <= 0) throw new LedgerError('Cantidad inválida');
  if (b.account.kind !== 'investment' || b.holding.accountId !== b.account.id || b.holding.currency !== b.account.currency)
    throw new LedgerError('El instrumento no corresponde a esta cuenta');
  const costSold = soldCost(b.position, b.quantity);
  const to = b.to ?? b.account;
  if (to.currency !== b.account.currency) throw new LedgerError('La cuenta destino debe estar en la misma moneda');
  const gain = b.proceeds - costSold;
  const postings: Posting[] = [
    pos(to, b.proceeds),
    pos(b.account, -costSold, { holdingId: b.holding.id, quantity: -b.quantity }),
  ];
  if (gain !== 0) postings.push({ accountId: sysAccountId('realized', b.account.currency), amount: -gain, currency: b.account.currency });
  return tx('investment_sell', b, postings);
}

/** Dividendos, intereses o cupones recibidos. Son ingreso (rendimiento), no aportación. */
export function buildInvestmentIncome(b: Base & { amount: Minor; to: Account; category?: Account }): Transaction {
  requirePositive(b.amount);
  const catId = b.category?.id ?? sysAccountId('investIncome', b.to.currency);
  return tx('investment_income', b, [pos(b.to, b.amount), { accountId: catId, amount: -b.amount, currency: b.to.currency }]);
}

/** Pago de crédito: capital reduce el pasivo; intereses (+IVA) son gasto financiero. */
export function buildLoanPayment(
  b: Base & { loan: Account; from: Account; principal: Minor; interest: Minor; iva?: Minor; interestCategory?: Account },
): Transaction {
  assertMinor(b.principal);
  assertMinor(b.interest);
  const iva = b.iva ?? 0;
  if (b.principal < 0 || b.interest < 0 || iva < 0) throw new LedgerError('Importes negativos');
  const total = add(b.principal, b.interest, iva);
  requirePositive(total);
  if (groupOf(b.loan) !== 'liability') throw new LedgerError('La cuenta del crédito debe ser un pasivo');
  const catId = b.interestCategory?.id ?? sysAccountId('interest', b.loan.currency);
  const postings: Posting[] = [pos(b.from, -total)];
  if (b.principal) postings.push(pos(b.loan, b.principal));
  if (b.interest + iva) postings.push({ accountId: catId, amount: b.interest + iva, currency: b.loan.currency });
  return tx('loan_payment', b, postings);
}

export function indexById<T extends { id: string }>(xs: T[]): Map<string, T> {
  return new Map(xs.map((x) => [x.id, x]));
}

/** Categoría raíz de una subcategoría. */
export function rootCategoryId(accounts: Map<string, Account>, id: string): string {
  let cur = accounts.get(id);
  let guard = 0;
  while (cur?.parentId && guard++ < 10) cur = accounts.get(cur.parentId);
  return cur?.id ?? id;
}

/** Comprueba el balance global: la suma de todos los asientos por moneda es cero. */
export function trialBalance(ds: Pick<DataSet, 'transactions'>): Map<CurrencyCode, Minor> {
  const m = new Map<CurrencyCode, Minor>();
  for (const t of ds.transactions) for (const p of t.postings) m.set(p.currency, (m.get(p.currency) ?? 0) + p.amount);
  return m;
}
