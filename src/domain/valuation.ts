import { BASE_CURRENCY, convertMinor, type CurrencyCode, marketValueMinor, type Minor } from './money';
import { diffDays, type ISODate } from './dates';
import { type Balance, groupOf, naturalSign } from './ledger';
import type { Account, DataSet, FxRate, Holding, PriceQuote, PriceSource } from './types';

export interface QuoteInfo {
  priceE8: bigint;
  date: ISODate;
  source: PriceSource;
}

/** Último precio en o antes de `asOf`. */
export function latestQuote(prices: PriceQuote[], holdingId: string, asOf?: ISODate): QuoteInfo | null {
  let best: PriceQuote | null = null;
  for (const p of prices) {
    if (p.holdingId !== holdingId) continue;
    if (asOf && p.date > asOf) continue;
    if (!best || p.date > best.date || (p.date === best.date && p.id > best.id)) best = p;
  }
  return best ? { priceE8: BigInt(best.priceE8), date: best.date, source: best.source } : null;
}

export function latestFx(rates: FxRate[], currency: CurrencyCode, asOf?: ISODate): { rateE8: bigint; date: ISODate } | null {
  if (currency === BASE_CURRENCY) return { rateE8: 100_000_000n, date: asOf ?? '0000-01-01' };
  let best: FxRate | null = null;
  for (const r of rates) {
    if (r.currency !== currency) continue;
    if (asOf && r.date > asOf) continue;
    if (!best || r.date > best.date) best = r;
  }
  return best ? { rateE8: BigInt(best.rateE8), date: best.date } : null;
}

export interface HoldingValuation {
  holding: Holding;
  qty: number;
  cost: Minor; // costo base (promedio)
  value: Minor; // valor de mercado (o costo si no hay precio)
  unrealized: Minor;
  quote: QuoteInfo | null;
  /** 'cost' cuando no hay precio y se valúa a costo. */
  basis: PriceSource | 'cost';
  stale: boolean; // precio con más de 7 días
}

export function valueHolding(
  holding: Holding,
  pos: { cost: Minor; qty: number },
  prices: PriceQuote[],
  asOf: ISODate,
): HoldingValuation {
  const quote = latestQuote(prices, holding.id, asOf);
  if (!quote || pos.qty === 0) {
    return { holding, qty: pos.qty, cost: pos.cost, value: pos.qty === 0 ? 0 : pos.cost, unrealized: 0, quote, basis: 'cost', stale: false };
  }
  const value = marketValueMinor(pos.qty, quote.priceE8, holding.currency);
  return {
    holding,
    qty: pos.qty,
    cost: pos.cost,
    value,
    unrealized: value - pos.cost,
    quote,
    basis: quote.source,
    stale: diffDays(quote.date, asOf) > 7,
  };
}

export interface AccountValuation {
  account: Account;
  /** Saldo natural en la moneda de la cuenta (activos a valor de mercado). */
  value: Minor;
  /** Saldo contable natural (inversiones a costo). */
  book: Minor;
  /** Valor en moneda base; null si falta tipo de cambio. */
  valueBase: Minor | null;
  holdings: HoldingValuation[];
  unrealized: Minor;
}

export function valueAccount(
  account: Account,
  balances: Map<string, Balance>,
  ds: Pick<DataSet, 'holdings' | 'prices' | 'fxRates'>,
  asOf: ISODate,
): AccountValuation {
  const b = balances.get(account.id);
  const book = naturalSign(account) * (b?.signed ?? 0) || 0;
  let value = book;
  let unrealized = 0;
  const holdings: HoldingValuation[] = [];
  if (account.kind === 'investment') {
    value = b?.cashSigned ?? 0;
    for (const h of ds.holdings) {
      if (h.accountId !== account.id) continue;
      const pos = b?.holdings.get(h.id) ?? { cost: 0, qty: 0 };
      if (h.archived && pos.qty === 0 && pos.cost === 0) continue;
      const hv = valueHolding(h, pos, ds.prices, asOf);
      holdings.push(hv);
      value += hv.value;
      unrealized += hv.unrealized;
    }
  }
  const fx = latestFx(ds.fxRates, account.currency, asOf);
  const valueBase = fx ? convertMinor(value, account.currency, BASE_CURRENCY, fx.rateE8) : null;
  return { account, value, book, valueBase, holdings, unrealized };
}

export function isBalanceSheet(a: Account): boolean {
  const g = groupOf(a);
  return g === 'asset' || g === 'liability';
}
