import { minorToInput, parseMoney } from './money';
import { isISODate, type ISODate } from './dates';
import { buildExpense, buildIncome, indexById, naturalSign, sysAccountId } from './ledger';
import { type Account, type DataSet, SCHEMA_VERSION, STORE_NAMES, type Transaction } from './types';

// ---------- Respaldo JSON ----------

export function toBackup(ds: DataSet, now = new Date()): object {
  const data: Record<string, unknown> = { settings: { ...ds.settings, lockHash: undefined, lockSalt: undefined } };
  for (const n of STORE_NAMES) data[n] = ds[n];
  return { app: 'caudal', schemaVersion: SCHEMA_VERSION, exportedAt: now.toISOString(), data };
}

// ---------- Cifrado opcional del respaldo (AES-GCM + PBKDF2) ----------

const ITERATIONS = 600_000;

function b64(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function unb64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encryptBackup(plain: object, passphrase: string, iterations = ITERATIONS): Promise<object> {
  if (passphrase.length < 8) throw new Error('Usa una frase de al menos 8 caracteres');
  const salt = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(16)));
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const key = await deriveKey(passphrase, salt, iterations);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(plain))));
  return { app: 'caudal', encrypted: true, kdf: 'PBKDF2-SHA256', iterations, cipher: 'AES-256-GCM', salt: b64(salt), iv: b64(iv), data: b64(ct) };
}

export function isEncryptedBackup(o: unknown): boolean {
  return !!o && typeof o === 'object' && (o as Record<string, unknown>).encrypted === true;
}

export async function decryptBackup(o: Record<string, unknown>, passphrase: string): Promise<unknown> {
  const iterations = Number(o.iterations);
  if (!Number.isInteger(iterations) || iterations < 1000 || iterations > 5_000_000) throw new Error('Respaldo cifrado con parámetros inválidos');
  const key = await deriveKey(passphrase, unb64(String(o.salt)), iterations);
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(String(o.iv)) }, key, unb64(String(o.data)));
    return JSON.parse(new TextDecoder().decode(pt));
  } catch {
    throw new Error('Frase incorrecta o archivo dañado');
  }
}

// ---------- CSV ----------

function csvCell(v: string): string {
  // evita inyección de fórmulas en Excel (=, +, -, @ al inicio) salvo números simples
  const safe = /^[=+\-@\t\r]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v) ? `'${v}` : v;
  return /[",\n;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * Exporta asientos (una fila por asiento) con importes en signo natural de la cuenta.
 * UTF-8 con BOM para que Excel lo abra con acentos.
 */
export function transactionsToCsv(ds: DataSet): string {
  const acc = indexById(ds.accounts);
  const hold = indexById(ds.holdings);
  const rows = [['fecha', 'id_movimiento', 'descripcion', 'tipo', 'cuenta', 'tipo_cuenta', 'importe', 'moneda', 'instrumento', 'cantidad', 'metodo_pago', 'nota']];
  const sorted = [...ds.transactions].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  for (const t of sorted) {
    for (const p of t.postings) {
      const a = acc.get(p.accountId);
      rows.push([
        t.date,
        t.id,
        t.description,
        t.kind,
        a?.name ?? p.accountId,
        a?.kind ?? '',
        minorToInput(a ? naturalSign(a) * p.amount : p.amount, p.currency),
        p.currency,
        p.holdingId ? (hold.get(p.holdingId)?.symbol ?? '') : '',
        p.quantity !== undefined ? (p.quantity / 1e6).toString() : '',
        t.paymentMethod ?? '',
        t.note ?? '',
      ]);
    }
  }
  return '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** Parser CSV mínimo con comillas (RFC 4180). Detecta separador ',' o ';'. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\ufeff/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = (firstLine.match(/;/g) ?? []).length > (firstLine.match(/,/g) ?? []).length ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (q) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

export interface CsvImportResult {
  transactions: Transaction[];
  skipped: { line: number; reason: string }[];
}

function normDate(s: string): ISODate | null {
  const t = s.trim();
  if (isISODate(t)) return t;
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(t); // dd/mm/aaaa (formato mexicano)
  if (m) {
    const d = `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
    return isISODate(d) ? d : null;
  }
  return null;
}

/**
 * Importa un estado de cuenta simple: columnas fecha, descripcion, importe y opcionalmente
 * categoria. Importe negativo = cargo (gasto), positivo = abono (ingreso). Las categorías se
 * buscan por nombre; si no existen, van a "Sin categoría" / "Otros ingresos".
 * Omite filas duplicadas (misma fecha, descripción e importe ya existentes en la cuenta).
 */
export function importStatementCsv(text: string, account: Account, ds: DataSet): CsvImportResult {
  const rows = parseCsv(text);
  const result: CsvImportResult = { transactions: [], skipped: [] };
  if (!rows.length) return result;
  const header = rows[0]!.map((h) => h.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
  const col = (names: string[]) => header.findIndex((h) => names.includes(h));
  const iDate = col(['fecha', 'date']);
  const iDesc = col(['descripcion', 'concepto', 'description']);
  const iAmt = col(['importe', 'monto', 'amount']);
  const iCat = col(['categoria', 'category']);
  if (iDate < 0 || iDesc < 0 || iAmt < 0) throw new Error('El CSV debe tener columnas fecha, descripcion e importe');
  const acc = indexById(ds.accounts);
  const byName = new Map(ds.accounts.filter((a) => a.currency === account.currency && !a.archived && (a.kind === 'expense' || a.kind === 'income')).map((a) => [`${a.kind}:${a.name.toLowerCase()}`, a]));
  // Duplicado = ya existía antes de importar. Se cuentan ocurrencias para que dos cargos
  // idénticos legítimos en el mismo archivo no se descarten.
  const existing = new Map<string, number>();
  for (const t of ds.transactions) {
    const p = t.postings.find((x) => x.accountId === account.id);
    if (!p) continue;
    const k = `${t.date}|${t.description.toLowerCase()}|${p.amount}`;
    existing.set(k, (existing.get(k) ?? 0) + 1);
  }
  rows.slice(1).forEach((r, idx) => {
    const line = idx + 2;
    const date = normDate(r[iDate] ?? '');
    const desc = (r[iDesc] ?? '').trim();
    const amt = parseMoney(r[iAmt] ?? '', account.currency);
    if (!date) return result.skipped.push({ line, reason: 'fecha inválida' });
    if (!desc) return result.skipped.push({ line, reason: 'sin descripción' });
    if (amt === null || amt === 0) return result.skipped.push({ line, reason: 'importe inválido' });
    const key = `${date}|${desc.toLowerCase()}|${amt}`;
    const prior = existing.get(key) ?? 0;
    if (prior > 0) {
      existing.set(key, prior - 1);
      return result.skipped.push({ line, reason: 'posible duplicado' });
    }
    const catName = iCat >= 0 ? (r[iCat] ?? '').trim().toLowerCase() : '';
    if (amt < 0) {
      const category = byName.get(`expense:${catName}`) ?? acc.get(sysAccountId('uncatExpense', account.currency));
      if (!category) return result.skipped.push({ line, reason: 'sin categoría de gasto' });
      result.transactions.push(buildExpense({ date, description: desc, amount: -amt, category, from: account }));
    } else if (account.kind === 'credit_card' || account.kind === 'loan' || account.kind === 'other_liability') {
      return result.skipped.push({ line, reason: 'abono a un pasivo: regístralo como pago o devolución' });
    } else {
      const category = byName.get(`income:${catName}`) ?? acc.get(sysAccountId('uncatIncome', account.currency));
      if (!category) return result.skipped.push({ line, reason: 'sin categoría de ingreso' });
      result.transactions.push(buildIncome({ date, description: desc, amount: amt, category, to: account }));
    }
    return undefined;
  });
  return result;
}
