/**
 * Dinero en unidades menores enteras (centavos). Nunca se usa punto flotante
 * para guardar o sumar importes. Las multiplicaciones por tasas/cantidades
 * pasan por BigInt con redondeo explícito (half away from zero).
 */

export type Minor = number; // entero seguro, en unidades menores (p. ej. centavos)
export type CurrencyCode = string; // ISO 4217: 'MXN', 'USD', 'EUR'...

export const BASE_CURRENCY: CurrencyCode = 'MXN';

const MINOR_DIGITS: Record<string, number> = { MXN: 2, USD: 2, EUR: 2, CAD: 2, GBP: 2, JPY: 0 };
export function minorDigits(currency: CurrencyCode): number {
  return MINOR_DIGITS[currency] ?? 2;
}

export function assertMinor(n: number, label = 'importe'): Minor {
  if (!Number.isSafeInteger(n)) throw new RangeError(`${label} no es un entero seguro: ${n}`);
  return n;
}

export function add(...xs: Minor[]): Minor {
  return sum(xs);
}

export function sum(xs: Iterable<Minor>): Minor {
  let s = 0;
  for (const x of xs) s = assertMinor(s + assertMinor(x), 'suma');
  return s;
}

/** División entera de BigInt con redondeo half away from zero. */
export function divRound(n: bigint, d: bigint): bigint {
  if (d === 0n) throw new RangeError('división entre cero');
  const neg = n < 0n !== d < 0n;
  const an = n < 0n ? -n : n;
  const ad = d < 0n ? -d : d;
  const q = an / ad;
  const r = an % ad;
  const rounded = r * 2n >= ad ? q + 1n : q;
  return neg ? -rounded : rounded;
}

export function toSafe(b: bigint, label = 'resultado'): number {
  if (b > BigInt(Number.MAX_SAFE_INTEGER) || b < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError(`${label} fuera de rango`);
  }
  return Number(b);
}

/** amount * num / den con redondeo, todo en enteros. */
export function mulDiv(amount: Minor, num: bigint, den: bigint): Minor {
  return toSafe(divRound(BigInt(amount) * num, den));
}

/** Diferencia contra el total del comprobante. Un reparto inválido nunca se considera saldado. */
export function splitRemainder(total: Minor, lines: (Minor | null)[]): Minor | null {
  if (!Number.isSafeInteger(total) || total < 0) return null;
  let assigned = 0;
  for (const amount of lines) {
    if (amount === null || amount < 0 || !Number.isSafeInteger(amount)) return null;
    assigned += amount;
    if (!Number.isSafeInteger(assigned)) return null;
  }
  return total - assigned;
}

/**
 * Reparte un importe en n partes que suman exactamente el total
 * (los centavos sobrantes van a las primeras partes).
 */
export function allocate(total: Minor, n: number): Minor[] {
  if (!Number.isInteger(n) || n <= 0) throw new RangeError('n debe ser entero positivo');
  const sign = total < 0 ? -1 : 1;
  const abs = Math.abs(total);
  const base = Math.floor(abs / n);
  const rem = abs - base * n;
  return Array.from({ length: n }, (_, i) => sign * (base + (i < rem ? 1 : 0)));
}

/**
 * Convierte texto de usuario a unidades menores sin pasar por float.
 * Acepta "1,234.56", "1234.5", "$ 1 234", "-20", "12.345,67" (coma decimal si
 * aparece después del último punto y tiene 1-2 dígitos).
 */
export function parseMoney(input: string, currency: CurrencyCode = BASE_CURRENCY): Minor | null {
  let s = input.trim().replace(/[\s$\u00a0]/g, '').replace(/MXN|USD|EUR/gi, '');
  if (!s) return null;
  let neg = false;
  if (s.startsWith('-') || s.startsWith('−')) {
    neg = true;
    s = s.slice(1);
  } else if (s.startsWith('(') && s.endsWith(')')) {
    neg = true;
    s = s.slice(1, -1);
  }
  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  let decSep: string | null = null;
  if (lastDot >= 0 && lastComma >= 0) decSep = lastDot > lastComma ? '.' : ',';
  else if (lastComma >= 0) decSep = /,\d{1,2}$/.test(s) && (s.match(/,/g) ?? []).length === 1 ? ',' : null;
  else if (lastDot >= 0) decSep = (s.match(/\./g) ?? []).length === 1 ? '.' : null;
  let intPart = s;
  let fracPart = '';
  if (decSep) {
    const i = s.lastIndexOf(decSep);
    intPart = s.slice(0, i);
    fracPart = s.slice(i + 1);
  }
  if (/[.,']/.test(intPart)) {
    // Una sola convención de miles y grupos completos. «1,2,3» nunca debe ser 123.
    const grouped = /^\d{1,3}([.,'])\d{3}(?:\1\d{3})*$/.exec(intPart);
    if (!grouped || grouped[1] === decSep) return null;
    intPart = intPart.replace(/[.,']/g, '');
  }
  if (!/^\d*$/.test(intPart) || !/^\d*$/.test(fracPart)) return null;
  if (!intPart && !fracPart) return null;
  const digits = minorDigits(currency);
  const whole = intPart.replace(/^0+/, '') || '0';
  if (whole.length > 16 - digits) return null;
  const base = BigInt(whole + fracPart.slice(0, digits).padEnd(digits, '0'));
  const v = Number(fracPart[digits]) >= 5 ? base + 1n : base;
  return v > BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(neg ? -v : v);
}

const fmtCache = new Map<string, Intl.NumberFormat>();
function nf(currency: CurrencyCode, opts: { compact?: boolean; noSymbol?: boolean }): Intl.NumberFormat {
  const key = `${currency}|${opts.compact ? 1 : 0}|${opts.noSymbol ? 1 : 0}`;
  let f = fmtCache.get(key);
  if (!f) {
    const d = minorDigits(currency);
    f = new Intl.NumberFormat('es-MX', {
      style: opts.noSymbol ? 'decimal' : 'currency',
      currency,
      currencyDisplay: currency === 'MXN' ? 'narrowSymbol' : 'code',
      minimumFractionDigits: opts.compact ? 0 : d,
      maximumFractionDigits: opts.compact ? 1 : d,
      notation: opts.compact ? 'compact' : 'standard',
    });
    fmtCache.set(key, f);
  }
  return f;
}

/** Formatea unidades menores. La conversión a número decimal solo ocurre aquí, para mostrar. */
export function formatMoney(
  minor: Minor,
  currency: CurrencyCode = BASE_CURRENCY,
  opts: { compact?: boolean; noSymbol?: boolean; signed?: boolean } = {},
): string {
  const d = minorDigits(currency);
  const major = minor / 10 ** d;
  const formatter = nf(currency, opts);
  // En importes grandes el cociente binario ya no distingue centavos consecutivos.
  const s = !opts.compact && d > 0 && Math.abs(minor) >= 2 ** 52
    ? formatter.formatToParts(BigInt(Math.abs(minor)) / 10n ** BigInt(d))
        .map(part => part.type === 'fraction' ? String(Math.abs(minor)).slice(-d) : part.value).join('')
    : formatter.format(Math.abs(major));
  const sign = minor < 0 ? '−' : opts.signed && minor > 0 ? '+' : '';
  return sign + s;
}

/** Unidades menores -> texto editable "1234.56" (sin separadores de miles). */
export function minorToInput(minor: Minor, currency: CurrencyCode = BASE_CURRENCY): string {
  const d = minorDigits(currency);
  const neg = minor < 0;
  const abs = Math.abs(minor).toString().padStart(d + 1, '0');
  const int = d ? abs.slice(0, -d) : abs;
  const frac = d ? abs.slice(-d) : '';
  return (neg ? '-' : '') + int + (d ? '.' + frac : '');
}

/** Porcentaje en puntos básicos (1 % = 100 pb) a partir de una razón; null si no aplica. */
export function ratioBp(num: Minor, den: Minor): number | null {
  if (den === 0) return null;
  return toSafe(divRound(BigInt(num) * 10000n, BigInt(den)));
}

export function formatBp(bp: number | null, digits = 1): string {
  if (bp === null) return '—';
  return new Intl.NumberFormat('es-MX', {
    style: 'percent',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(bp / 10000);
}

// ---- Decimales escalados para precios, cantidades y tipos de cambio ----

/** Escalas fijas. */
export const QTY_SCALE = 1_000_000n; // cantidades en millonésimas (1e-6)
export const PRICE_SCALE = 100_000_000n; // precios/tipos de cambio en 1e-8 de unidad mayor

/** Parsea un decimal ("12.345678") a entero escalado. */
export function parseScaled(input: string, scale: bigint): bigint | null {
  const raw = input.trim();
  const s = /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(raw) ? raw.replace(/,/g, '') : raw.replace(',', '.');
  const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (!m[2] && !m[3])) return null;
  const decimals = scale.toString().length - 1;
  if ((m[3]?.length ?? 0) > decimals || (m[2]?.length ?? 0) > 22) return null;
  const frac = (m[3] ?? '').padEnd(decimals, '0');
  const v = BigInt((m[2] || '0') + frac);
  return m[1] === '-' ? -v : v;
}

export function formatScaled(v: bigint, scale: bigint, maxDigits = 6): string {
  const decimals = scale.toString().length - 1;
  const neg = v < 0n;
  const abs = (neg ? -v : v).toString().padStart(decimals + 1, '0');
  const int = abs.slice(0, -decimals);
  let frac = abs.slice(-decimals).slice(0, maxDigits).replace(/0+$/, '');
  const intFmt = new Intl.NumberFormat('es-MX').format(BigInt(int));
  if (frac.length < 2 && maxDigits >= 2 && scale === PRICE_SCALE) frac = frac.padEnd(2, '0');
  return (neg ? '−' : '') + intFmt + (frac ? '.' + frac : '');
}

/** Precio unitario en 1e-8 a partir del importe de la operación y los títulos en 1e-6. */
export function impliedPrice(amount: Minor, qtyMicro: number, currency: CurrencyCode): bigint {
  if (assertMinor(amount) < 0 || assertMinor(qtyMicro) <= 0) throw new RangeError('Importe o cantidad inválidos');
  return divRound(BigInt(amount) * PRICE_SCALE * QTY_SCALE, BigInt(qtyMicro) * 10n ** BigInt(minorDigits(currency)));
}

/**
 * Valor de mercado en unidades menores = cantidad × precio.
 * qty en 1e-6, precio en 1e-8 de unidad mayor.
 */
export function marketValueMinor(qtyMicro: number, priceE8: bigint, currency: CurrencyCode): Minor {
  const d = BigInt(minorDigits(currency));
  // minor = qty/1e6 * price/1e8 * 10^d
  return toSafe(divRound(BigInt(qtyMicro) * priceE8 * 10n ** d, QTY_SCALE * PRICE_SCALE), 'valor de mercado');
}

/** Convierte un importe con un tipo de cambio (1 unidad de `from` = rateE8/1e8 de `to`). */
export function convertMinor(minor: Minor, from: CurrencyCode, to: CurrencyCode, rateE8: bigint): Minor {
  if (from === to) return minor;
  const df = BigInt(minorDigits(from));
  const dt = BigInt(minorDigits(to));
  return toSafe(divRound(BigInt(minor) * rateE8 * 10n ** dt, PRICE_SCALE * 10n ** df), 'conversión');
}
