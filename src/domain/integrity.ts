import { isISODate } from './dates';
import { indexById, LedgerError, soldCost, SYS, validateTransaction } from './ledger';
import { add, marketValueMinor } from './money';
import { parseRatePct } from './planning';
import { netWorthAt } from './reports';
import { FREQ_LABEL } from './recurring';
import { type DataSet, defaultSettings, KIND_GROUP, SCHEMA_VERSION, STORE_NAMES } from './types';

export interface IntegrityIssue {
  level: 'error' | 'warning';
  message: string;
  ref?: string;
}

const text = (s: unknown): s is string => typeof s === 'string' && !!s.trim();
const currency = (s: unknown) => typeof s === 'string' && /^[A-Z]{3}$/.test(s);
const day = (n: number) => Number.isInteger(n) && n >= 1 && n <= 31;
const validRate = (s?: string) => {
  if (s === undefined) return true;
  if (typeof s !== 'string') return false;
  try { parseRatePct(s); return true; } catch { return false; }
};
const validQuote = (value: string, source: string) =>
  typeof value === 'string' && /^\d{1,30}$/.test(value) && BigInt(value) > 0n && ['estimate', 'manual', 'market'].includes(source);

const kinds = ['expense', 'income', 'transfer', 'card_payment', 'investment_buy', 'investment_sell',
  'investment_income', 'loan_payment', 'opening', 'adjustment', 'fx_transfer', 'split'];

/** Reproduce el libro en orden contable. IndexedDB devuelve las filas en orden de id. */
function checkHistory(ds: DataSet) {
  const positions = new Map<string, { cost: number; qty: number }>();
  const balances = new Map<string, number>();
  const ordered = [...ds.transactions].sort((a, b) =>
    a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  for (const tx of ordered) {
    for (const p of tx.postings) {
      const key = p.holdingId ?? p.accountId;
      if (!p.holdingId) {
        balances.set(key, add(balances.get(key) ?? 0, p.amount));
        continue;
      }
      const pos = positions.get(key) ?? { cost: 0, qty: 0 };
      const qty = p.quantity!;
      if (qty < 0) {
        if (tx.kind !== 'investment_sell' || -qty > pos.qty)
          throw new LedgerError(`La venta del ${tx.date} dejaría una posición negativa`);
        if (-p.amount !== soldCost(pos, -qty))
          throw new LedgerError(`Cambiaría el costo promedio de la venta del ${tx.date}. Corrige primero las ventas posteriores.`);
      } else if (tx.kind !== 'investment_buy' || p.amount <= 0) {
        throw new LedgerError('La posición requiere una compra válida');
      }
      positions.set(key, { qty: add(pos.qty, qty), cost: add(pos.cost, p.amount) });
    }
  }
  // Además de cada cuenta, los agregados y la conversión deben caber en centavos seguros.
  if (ordered.length) netWorthAt(ds, '9999-12-31');
  const holdings = indexById(ds.holdings);
  for (const p of ds.prices) {
    const h = holdings.get(p.holdingId)!;
    marketValueMinor(positions.get(h.id)?.qty ?? 0, BigInt(p.priceE8), h.currency);
  }
}

/** Revisión completa de consistencia contable y referencial. */
export function checkIntegrity(ds: DataSet): IntegrityIssue[] {
  const issues: IntegrityIssue[] = [];
  const error = (message: string, ref?: string) => issues.push({ level: 'error', message, ref });
  const s = ds.settings;
  if (s.baseCurrency !== 'MXN' || !['system', 'dark', 'light'].includes(s.theme) || typeof s.hideAmounts !== 'boolean' ||
      (s.lastBackupAt !== undefined && (!text(s.lastBackupAt) || !Number.isFinite(Date.parse(s.lastBackupAt))))) error('Preferencias inválidas');
  for (const name of STORE_NAMES) {
    const ids = new Set<string>();
    for (const row of ds[name]) {
      if (!row || !text(row.id)) error(`Registro sin id en ${name}`);
      else if (ids.has(row.id)) error(`Id duplicado en ${name}`, row.id);
      else ids.add(row.id);
    }
  }
  if (issues.length) return issues;
  const accounts = indexById(ds.accounts);
  const holdings = indexById(ds.holdings);
  const txs = indexById(ds.transactions);
  for (const a of ds.accounts) {
    if (!text(a.name) || !Object.hasOwn(KIND_GROUP, a.kind) || !currency(a.currency) ||
        (a.institution !== undefined && typeof a.institution !== 'string') || (a.icon !== undefined && typeof a.icon !== 'string'))
      error('Nombre, tipo o moneda de cuenta inválidos', a.id);
    if (a.system || a.id.startsWith('sys_')) {
      const def = Object.values(SYS).find(v => a.system === v.key + ':' + a.currency);
      if (!def || def.kind !== a.kind || a.id !== 'sys_' + def.key + '_' + a.currency) error('Cuenta del sistema inválida', a.id);
    }
    if (a.parentId) {
      const parent = accounts.get(a.parentId);
      if (!parent || parent.id === a.id || parent.parentId || parent.kind !== a.kind ||
          parent.currency !== a.currency || !['expense', 'income'].includes(a.kind))
        error('La subcategoría debe pertenecer a una categoría principal del mismo tipo y moneda', a.id);
    }
    const c = a.creditCard;
    if (c && (!day(c.cutDay) || !day(c.dueDay) || !validRate(c.annualRatePct) ||
        (c.creditLimit !== undefined && (!Number.isSafeInteger(c.creditLimit) || c.creditLimit <= 0))))
      error(`Tarjeta con días, límite o tasa inválidos: ${a.name}`, a.id);
    const l = a.loan;
    if (l && (!Number.isSafeInteger(l.principal) || l.principal <= 0 || !Number.isInteger(l.termMonths) ||
        l.termMonths < 1 || l.termMonths > 1200 || !isISODate(l.startDate) || !validRate(l.annualRatePct))) error(`Crédito con datos inválidos: ${a.name}`, a.id);
  }
  for (const t of ds.transactions) {
    try {
      if (!kinds.includes(t.kind) || typeof t.createdAt !== 'string' ||
          (t.note !== undefined && typeof t.note !== 'string') || (t.paymentMethod !== undefined && typeof t.paymentMethod !== 'string') ||
          (t.tags !== undefined && (!Array.isArray(t.tags) || !t.tags.every(text)))) throw new LedgerError('Datos del movimiento inválidos');
      validateTransaction(t, accounts, holdings);
    } catch (e) {
      error(`${t.date}: ${(e as Error).message}`, t.id);
    }
  }
  for (const h of ds.holdings) {
    const a = accounts.get(h.accountId);
    if (a?.kind !== 'investment' || a.currency !== h.currency || !text(h.name) || !text(h.symbol) ||
        !['equity','etf','fund','fixed_income','cetes','crypto','reit','other'].includes(h.assetClass)) error('Instrumento inválido', h.id);
  }
  for (const p of ds.prices) {
    if (!holdings.has(p.holdingId) || !isISODate(p.date) || !validQuote(p.priceE8, p.source)) error('Precio con formato o instrumento inválido', p.id);
  }
  const plans = new Map<string, string>();
  for (const pl of ds.installmentPlans) {
    const tx = txs.get(pl.txId);
    const charge = tx && Array.isArray(tx.postings) && tx.postings.find(p => p?.accountId === pl.cardAccountId && p.amount < 0);
    const matches = tx && charge && (tx.kind === 'opening'
      ? pl.total <= -charge.amount && pl.purchaseDate >= tx.date
      : ['expense', 'split'].includes(tx.kind) && pl.total === -charge.amount && pl.purchaseDate === tx.date);
    if (!matches || accounts.get(pl.cardAccountId)?.kind !== 'credit_card' || plans.has(pl.txId) ||
        !text(pl.description) || !Number.isInteger(pl.months) || pl.months < 1 || pl.months > 120 ||
        !Number.isSafeInteger(pl.total) || pl.total <= 0 || !isISODate(pl.purchaseDate)) error('Plan MSI inválido o sin cargo correspondiente', pl.id);
    plans.set(pl.txId, pl.id);
  }
  for (const t of ds.transactions) {
    if (t.installmentPlanId && plans.get(t.id) !== t.installmentPlanId) error('Compra sin su plan MSI', t.id);
  }
  for (const r of ds.fxRates) {
    if (!isISODate(r.date) || !validQuote(r.rateE8, r.source) || !currency(r.currency)) error('Tipo de cambio con formato inválido', r.id);
  }
  const periods = new Set<string>();
  const budgeted = new Set(ds.budgets.map(b => b.categoryId));
  for (const b of ds.budgets) {
    const cat = accounts.get(b.categoryId);
    const key = JSON.stringify([b.categoryId, b.month]);
    if (cat?.kind !== 'expense' || !Number.isSafeInteger(b.amount) || b.amount < 0 ||
        (b.month !== undefined && (!text(b.month) || !isISODate(b.month + '-01')))) error('Presupuesto inválido', b.id);
    if (periods.has(key) || (cat?.parentId && budgeted.has(cat.parentId))) error('Presupuesto duplicado o anidado', b.id);
    periods.add(key);
  }
  for (const g of ds.goals) {
    if (!text(g.name) || !['emergency', 'purchase', 'savings'].includes(g.kind) ||
        !Number.isSafeInteger(g.target) || g.target < (g.kind === 'emergency' ? 0 : 1) ||
        (g.months !== undefined && (!Number.isSafeInteger(g.months) || g.months < 1)) ||
        !Array.isArray(g.accountIds) || g.accountIds.some(id => !accounts.has(id)) || new Set(g.accountIds).size !== g.accountIds.length ||
        !validRate(g.expectedAnnualReturnPct) || (g.targetDate !== undefined && !isISODate(g.targetDate)) ||
        (g.monthlyContribution !== undefined && (!Number.isSafeInteger(g.monthlyContribution) || g.monthlyContribution < 0)))
      error(`Meta inválida o con cuentas faltantes: ${g.name}`, g.id);
  }
  for (const r of ds.recurring) {
    if (!text(r.name) || typeof r.active !== 'boolean' || !Object.hasOwn(FREQ_LABEL, r.frequency) ||
        (r.anchorDay !== undefined && !day(r.anchorDay)) || !isISODate(r.nextDate) ||
        !r.template || !['expense', 'income', 'transfer', 'card_payment', 'split'].includes(r.template.kind)) {
      error('Recurrente inválido', r.id);
      continue;
    }
    try {
      validateTransaction({ ...r.template, id: r.id, date: r.nextDate, createdAt: '', updatedAt: '' }, accounts, holdings);
    } catch (e) {
      error(`Recurrente ${r.name}: ${(e as Error).message}`, r.id);
    }
  }
  if (!issues.length) {
    try { checkHistory(ds); } catch (e) { error((e as Error).message); }
  }
  return issues;
}

/**
 * Valida y normaliza datos importados (respaldo JSON). Lanza si la estructura es inválida;
 * no confía en el contenido: todo se revalida.
 */
export function parseBackup(raw: unknown): DataSet {
  if (!raw || typeof raw !== 'object') throw new LedgerError('Archivo de respaldo inválido');
  const o = raw as Record<string, unknown>;
  if (o.app !== 'caudal') throw new LedgerError('El archivo no es un respaldo de Caudal');
  const data = o.data as Record<string, unknown> | undefined;
  if (!data || typeof data !== 'object') throw new LedgerError('Respaldo sin datos');
  const version = o.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) throw new LedgerError('Versión de respaldo inválida');
  if (version > SCHEMA_VERSION) throw new LedgerError('El respaldo es de una versión más nueva de la app');
  if (!data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings)) throw new LedgerError('Faltan los ajustes del respaldo');
  const settings = { ...defaultSettings(), ...data.settings, id: 'settings' as const, lockEnabled: false };
  delete settings.lockHash;
  delete settings.lockSalt;
  const ds = { settings } as DataSet;
  for (const name of STORE_NAMES) {
    const arr = data[name];
    if (!Array.isArray(arr)) throw new LedgerError(`Sección inválida: ${name}`);
    (ds as unknown as Record<string, unknown>)[name] = arr;
  }
  const errors = checkIntegrity(ds).filter((i) => i.level === 'error');
  if (errors.length) throw new LedgerError(`El respaldo tiene ${errors.length} error(es): ${errors[0]!.message}`);
  return ds;
}
