import type { CurrencyCode, Minor } from './money';
import type { ISODate } from './dates';

/**
 * Modelo de partida doble. Cada movimiento tiene asientos (postings) que suman
 * cero por moneda. Convención: positivo = cargo (débito), negativo = abono (crédito).
 *  - Activos y gastos tienen saldo natural deudor (positivo).
 *  - Pasivos, ingresos y capital tienen saldo natural acreedor (negativo).
 * Las categorías de ingreso y gasto son cuentas de resultados.
 */
export type AccountGroup = 'asset' | 'liability' | 'income' | 'expense' | 'equity';

export type AccountKind =
  | 'cash'
  | 'checking'
  | 'savings'
  | 'investment'
  | 'receivable'
  | 'property'
  | 'vehicle'
  | 'other_asset'
  | 'credit_card'
  | 'loan'
  | 'other_liability'
  | 'income'
  | 'expense'
  | 'equity';

export const KIND_GROUP: Record<AccountKind, AccountGroup> = {
  cash: 'asset',
  checking: 'asset',
  savings: 'asset',
  investment: 'asset',
  receivable: 'asset',
  property: 'asset',
  vehicle: 'asset',
  other_asset: 'asset',
  credit_card: 'liability',
  loan: 'liability',
  other_liability: 'liability',
  income: 'income',
  expense: 'expense',
  equity: 'equity',
};

/** Activos que cuentan como liquidez inmediata. Inversiones se consideran líquidas aparte. */
export const LIQUID_KINDS: AccountKind[] = ['cash', 'checking', 'savings'];
export const NON_FINANCIAL_KINDS: AccountKind[] = ['property', 'vehicle', 'other_asset'];

export interface CreditCardMeta {
  cutDay: number; // día de corte (1-31; se ajusta al último día del mes)
  dueDay: number; // día límite de pago, posterior al corte
  creditLimit?: Minor;
  annualRatePct?: string; // tasa anual ordinaria informativa, p. ej. "54.5"
}

export interface LoanMeta {
  principal: Minor;
  annualRatePct: string; // tasa nominal anual, p. ej. "12.5"
  termMonths: number;
  startDate: ISODate; // fecha del primer pago
  ivaOnInterest?: boolean; // en México los créditos al consumo suelen cobrar IVA (16 %) sobre intereses
}

export interface Account {
  id: string;
  name: string;
  kind: AccountKind;
  currency: CurrencyCode;
  institution?: string;
  /** Subcategoría: id de la categoría padre (solo ingresos/gastos). */
  parentId?: string;
  /** Gasto fijo o variable (solo categorías de gasto). */
  nature?: 'fixed' | 'variable';
  /** Gasto esencial (para fondo de emergencia). */
  essential?: boolean;
  icon?: string;
  color?: string;
  archived?: boolean;
  /** Cuentas del sistema (saldos iniciales, ganancias realizadas...) no se pueden borrar. */
  system?: string;
  creditCard?: CreditCardMeta;
  loan?: LoanMeta;
  sort?: number;
  createdAt: string;
}

export type TxKind =
  | 'expense'
  | 'income'
  | 'transfer'
  | 'card_payment'
  | 'investment_buy'
  | 'investment_sell'
  | 'investment_income'
  | 'loan_payment'
  | 'opening'
  | 'adjustment'
  | 'fx_transfer'
  | 'split';

export interface Posting {
  accountId: string;
  amount: Minor; // en la moneda de la cuenta
  currency: CurrencyCode;
  /** Instrumento de inversión al que pertenece este asiento (cantidad en 1e-6). */
  holdingId?: string;
  quantity?: number;
  memo?: string;
}

export interface Transaction {
  id: string;
  date: ISODate;
  description: string;
  kind: TxKind;
  postings: Posting[];
  paymentMethod?: string;
  note?: string;
  tags?: string[];
  recurringId?: string;
  installmentPlanId?: string;
  createdAt: string;
  updatedAt: string;
}

export type AssetClass = 'equity' | 'etf' | 'fund' | 'fixed_income' | 'cetes' | 'crypto' | 'reit' | 'other';

export interface Holding {
  id: string;
  accountId: string; // cuenta de inversión que lo custodia
  symbol: string;
  name: string;
  assetClass: AssetClass;
  currency: CurrencyCode;
  archived?: boolean;
  createdAt: string;
}

/** Origen de un precio: manual (capturado), estimado (calculado) o de mercado (fuente externa). */
export type PriceSource = 'manual' | 'estimate' | 'market';

export interface PriceQuote {
  id: string;
  holdingId: string;
  date: ISODate;
  /** Precio por unidad en 1e-8 de la unidad mayor, como string decimal de un BigInt. */
  priceE8: string;
  source: PriceSource;
  note?: string;
}

export interface FxRate {
  id: string;
  currency: CurrencyCode; // 1 unidad de esta moneda = rateE8/1e8 MXN
  date: ISODate;
  rateE8: string;
  source: PriceSource;
}

/** Compra a meses sin intereses (MSI) en una tarjeta. */
export interface InstallmentPlan {
  id: string;
  cardAccountId: string;
  txId: string;
  description: string;
  total: Minor;
  months: number;
  purchaseDate: ISODate;
  createdAt: string;
}

export interface Budget {
  id: string;
  categoryId: string;
  amount: Minor; // por mes
  /** Si se define, aplica solo a ese mes 'YYYY-MM'; si no, es el monto base mensual. */
  month?: string;
  createdAt: string;
}

export interface Goal {
  id: string;
  name: string;
  kind: 'emergency' | 'savings' | 'purchase';
  target: Minor;
  targetDate?: ISODate;
  accountIds: string[];
  monthlyContribution?: Minor;
  expectedAnnualReturnPct?: string;
  /** Para fondo de emergencia: meses de gasto esencial a cubrir. */
  months?: number;
  archived?: boolean;
  createdAt: string;
}

export type Frequency = 'weekly' | 'biweekly' | 'semimonthly' | 'monthly' | 'yearly';

export interface Recurring {
  id: string;
  name: string;
  frequency: Frequency;
  nextDate: ISODate;
  /** Día ancla para frecuencias mensuales/anuales (evita que el 31 derive a 28). */
  anchorDay?: number;
  template: Pick<Transaction, 'description' | 'kind' | 'postings' | 'paymentMethod' | 'tags'>;
  active: boolean;
  createdAt: string;
}

export interface Settings {
  id: 'settings';
  baseCurrency: CurrencyCode;
  defaultAccountId?: string;
  hideAmounts: boolean;
  theme: 'system' | 'light' | 'dark';
  lockEnabled: boolean;
  lockHash?: string; // PBKDF2 del PIN, nunca el PIN
  lockSalt?: string;
  lastBackupAt?: string;
  onboarded: boolean;
  schemaVersion: number;
}

export interface DataSet {
  accounts: Account[];
  transactions: Transaction[];
  holdings: Holding[];
  prices: PriceQuote[];
  fxRates: FxRate[];
  installmentPlans: InstallmentPlan[];
  budgets: Budget[];
  goals: Goal[];
  recurring: Recurring[];
  settings: Settings;
}

export const STORE_NAMES = [
  'accounts',
  'transactions',
  'holdings',
  'prices',
  'fxRates',
  'installmentPlans',
  'budgets',
  'goals',
  'recurring',
] as const;
export type StoreName = (typeof STORE_NAMES)[number];

export const SCHEMA_VERSION = 1;

export function defaultSettings(): Settings {
  return {
    id: 'settings',
    baseCurrency: 'MXN',
    hideAmounts: false,
    theme: 'system',
    lockEnabled: false,
    onboarded: false,
    schemaVersion: SCHEMA_VERSION,
  };
}

export function emptyDataSet(): DataSet {
  return {
    accounts: [],
    transactions: [],
    holdings: [],
    prices: [],
    fxRates: [],
    installmentPlans: [],
    budgets: [],
    goals: [],
    recurring: [],
    settings: defaultSettings(),
  };
}
