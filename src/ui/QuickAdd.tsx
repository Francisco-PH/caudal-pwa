import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { addDays, formatDate, today } from '../domain/dates';
import { installmentAmounts } from '../domain/credit';
import { PAYMENT_METHODS } from '../domain/defaults';
import { buildExpense, buildIncome, buildSplitExpense, buildTransfer, groupOf, indexById, nowIso, uid } from '../domain/ledger';
import { formatMoney, minorToInput, parseMoney } from '../domain/money';
import type { InstallmentPlan, Transaction } from '../domain/types';
import { localKey } from '../storage/namespace';
import { store } from '../state/store';
import { accountSymbol, Glyph } from './Symbols';
import { balanceAccounts, categories, categoryLabel, frequentCategories, payingAccounts } from './helpers';
import { reviewSplit, SplitEditor, type SplitLine } from './SplitEditor';
import { Field, haptic, IS_PREVIEW, Icon, Seg, Sheet, Text, toast } from './kit';

type Mode = 'expense' | 'income' | 'transfer';

const MSI = [0, 3, 6, 9, 12, 18, 24];

/**
 * Captura rápida. Objetivo de diseño: un gasto cotidiano en 3 toques
 * (+ → monto → categoría → Guardar). La cuenta y la fecha recuerdan el último uso.
 */
export function QuickAdd(p: { onClose: () => void; edit?: Transaction; initialMode?: Mode }) {
  const ds = store.ds;
  const byId = indexById(ds.accounts);
  const editInfo = useMemo(() => (p.edit ? decompose(p.edit) : null), [p.edit]);
  const paying = payingAccounts(ds);
  const all = balanceAccounts(ds);
  const [last] = useState(lastPaymentAccount);
  const initial = paying.find(a => a.id === ds.settings.defaultAccountId) ?? paying.find(a => a.id === last);
  const existingPlan = p.edit ? ds.installmentPlans.find(x => x.txId === p.edit?.id) : undefined;
  const [method, setMethod] = useState(p.edit?.paymentMethod ?? '');
  const [lines, setLines] = useState<SplitLine[]>(editInfo?.lines ?? []);
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const choices = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<Mode>(editInfo?.mode ?? p.initialMode ?? 'expense');
  const [amount, setAmount] = useState(editInfo ? minorToInput(editInfo.amount, byId.get(editInfo.accountId ?? '')?.currency) : '');
  const [cat, setCat] = useState<string | undefined>(editInfo?.categoryId);
  const [acct, setAcct] = useState<string | undefined>(editInfo?.accountId ?? (initial ?? paying[0])?.id);
  const [toAcct, setToAcct] = useState<string | undefined>(editInfo?.toAccountId);
  const [toAmount, setToAmount] = useState('');
  const [date, setDate] = useState(p.edit?.date ?? today());
  const [desc, setDesc] = useState(p.edit?.description ?? '');
  const [note, setNote] = useState(p.edit?.note ?? '');
  const [msi, setMsi] = useState(existingPlan?.months ?? 0);
  const [showAllCats, setShowAllCats] = useState(false);
  const [more, setMore] = useState(!!p.edit);
  const [err, setErr] = useState('');

  const account = acct ? byId.get(acct) : undefined;
  const toAccount = toAcct ? byId.get(toAcct) : undefined;
  const cur = account?.currency ?? 'MXN';
  const minor = parseMoney(amount || '0', cur) ?? 0;
  const split = mode === 'expense' && lines.length > 0;
  const review = reviewSplit(minor, lines, cur, byId);
  const available = mode === 'transfer' ? [] : categories(ds, mode).filter(a => a.currency === cur);
  const catList = mode === 'transfer' ? [] : showAllCats || cur !== 'MXN' ? available : frequentCategories(ds, mode, 8, cur);
  const selected = cat ? byId.get(cat) : undefined;
  if (selected && selected.currency === cur && !catList.includes(selected)) catList.unshift(selected);
  useLayoutEffect(() => {
    const el = choices.current;
    const active = el?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (el && active) el.scrollLeft = active.offsetLeft - el.offsetLeft - (el.clientWidth - active.offsetWidth) / 2;
  }, [acct, mode]);
  const isCard = account?.kind === 'credit_card';
  const crossCurrency = mode === 'transfer' && account && toAccount && account.currency !== toAccount.currency;

  const press = (k: string) => {
    haptic();
    setErr('');
    setAmount((a) => {
      if (k === 'del') return a.slice(0, -1);
      if (k === '.') return a.includes('.') ? a : (a || '0') + '.';
      const [, dec] = a.split('.');
      if (dec !== undefined && dec.length >= 2) return a;
      if (a === '0') return k;
      if (a.replace('.', '').length >= 11) return a;
      return a + k;
    });
  };

  const accountChoices = mode === 'transfer' ? all : mode === 'income' ? all.filter(a => groupOf(a) === 'asset') : paying;
  const validDestination = !!toAccount && toAccount.id !== acct && (!crossCurrency || (parseMoney(toAmount, toAccount.currency) ?? 0) > 0);
  const canSave = !saving && minor > 0 && accountChoices.some(a => a.id === acct)
    && (mode === 'transfer' ? validDestination : split ? review.complete : selected?.currency === cur && selected.kind === mode);

  const save = async () => {
    if (!account || !canSave || pending.current) return;
    pending.current = true;
    setSaving(true);
    try {
      let tx: Transaction;
      const description = desc.trim() || (split ? 'Gasto dividido' : selected?.name ?? `Transferencia a ${toAccount?.name}`);
      const base = { date, description, note, id: p.edit?.id, paymentMethod: method, tags: p.edit?.tags };
      if (split) tx = buildSplitExpense({ ...base, from: account, lines: review.entries });
      else if (mode === 'expense') tx = buildExpense({ ...base, amount: minor, category: selected!, from: account });
      else if (mode === 'income') tx = buildIncome({ ...base, amount: minor, category: selected!, to: account });
      else {
        const toAmountMinor = crossCurrency ? parseMoney(toAmount, toAccount!.currency) ?? undefined : undefined;
        tx = buildTransfer({ ...base, amount: minor, from: account, to: toAccount!, toAmount: toAmountMinor });
      }
      if (p.edit) {
        tx.createdAt = p.edit.createdAt;
        if (p.edit.recurringId) tx.recurringId = p.edit.recurringId;
      }
      let plan: InstallmentPlan | undefined;
      if (mode === 'expense' && isCard && msi > 0) {
        plan = {
          id: existingPlan?.id ?? uid('p_'), cardAccountId: account.id, txId: tx.id,
          description, total: minor, months: msi, purchaseDate: date, createdAt: existingPlan?.createdAt ?? nowIso(),
        };
        tx.installmentPlanId = plan.id;
      }
      await store.apply({
        put: { transactions: [tx], ...(plan ? { installmentPlans: [plan] } : {}) },
        ...(existingPlan && !plan ? { del: { installmentPlans: [existingPlan.id] } } : {}),
      });
      if (p.edit) toast('Movimiento actualizado');
      else {
        if (mode === 'expense' && !IS_PREVIEW) {
          try { localStorage.setItem(localKey('lastAccount'), account.id); } catch { /* Preferencia opcional. El gasto ya se guardó. */ }
        }
        const label = mode === 'expense' ? 'Gasto' : mode === 'income' ? 'Ingreso' : 'Transferencia';
        toast(`${label} de ${formatMoney(minor, cur)} guardado`, () => store.deleteTransaction(tx.id), true);
      }
      p.onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  return (
    <Sheet title={p.edit ? 'Editar movimiento' : 'Nuevo movimiento'} onClose={p.onClose} action={{ label: 'Guardar', onClick: save, disabled: !canSave }}>
      {!p.edit && (
        <Seg
          label="Tipo"
          value={mode}
          onChange={(m) => {
            if (m === mode) return;
            setMode(m);
            setCat(undefined);
            setMsi(0);
            // un ingreso no puede depositarse en una tarjeta: vuelve a una cuenta válida
            if (m === 'expense' && !paying.some(a => a.id === acct)) setAcct((initial ?? paying[0])?.id);
            if (m === 'income' && account && groupOf(account) !== 'asset') setAcct(all.find((a) => groupOf(a) === 'asset')?.id);
          }}
          options={[
            ['expense', 'Gasto'],
            ['income', 'Ingreso'],
            ['transfer', 'Transferencia'],
          ]}
        />
      )}
      {!split && <div class="qa-amount" aria-live="polite">
        <span class="currency">{cur}</span>
        <div class={`v display num ${minor ? '' : 'zero'}`}>{formatMoney(minor, cur)}{amount.endsWith('.') && <span class="decimal-caret" />}</div>

      </div>}

      <div class="chips" ref={choices} role="group" aria-label={mode === 'income' ? 'Cuenta destino' : 'Cuenta'}>
        {accountChoices.map((a) => (
          <button class="chip" aria-pressed={acct === a.id} onClick={() => {
            if (a.currency !== cur) {
              setCat(undefined);
              setLines(lines.map(l => ({ ...l, categoryId: '' })));
            }
            setAcct(a.id);
          }}>
            <Glyph name={accountSymbol(a)} size={16} />{a.name}
          </button>
        ))}
        {!accountChoices.length && <span class="muted" style={{ fontSize: 14 }}>Primero agrega una cuenta en la pestaña Cuentas.</span>}
      </div>

      {split ? (
        <SplitEditor lines={lines} setLines={setLines} total={amount} setTotal={setAmount} currency={cur}
          categories={available} byId={byId} review={review}
          onCancel={() => { setCat(lines[0]?.categoryId || undefined); setLines([]); }} />
      ) : mode === 'transfer' ? (
        <>
          <div class="eyebrow" style={{ margin: '10px 2px 4px' }}>Hacia</div>
          <div class="chips" role="group" aria-label="Cuenta destino">
            {all
              .filter((a) => a.id !== acct)
              .map((a) => (
                <button class="chip" aria-pressed={toAcct === a.id} onClick={() => setToAcct(a.id)}>
                  {a.name}
                </button>
              ))}
          </div>
          {toAccount && groupOf(toAccount) === 'liability' && <div class="hint">Pago de pasivo: reduce la deuda y no se cuenta como gasto (el gasto se reconoció al comprar).</div>}
          {toAccount?.kind === 'investment' && <div class="hint">Aportación a inversión: no es gasto. Registra la compra del instrumento en Inversiones.</div>}
          {crossCurrency && (
            <Field label={`Monto recibido en ${toAccount!.currency}`}>
              <Text inputMode="decimal" value={toAmount} onValue={setToAmount} placeholder="0.00" />
            </Field>
          )}
        </>
      ) : (
        <>
          <div class="cat-grid" role="group" aria-label="Categoría">
            {catList.map((c) => (
              <button class="cat" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>
                <span class={`g symbol-${accountSymbol(c, byId)}`}><Glyph name={accountSymbol(c, byId)} size={19} /></span>
                <span>{c.name}</span>
              </button>
            ))}
          </div>
          <div class="split-actions">
            <button class="btn small" onClick={() => setShowAllCats(v => !v)} aria-expanded={showAllCats}>
              {showAllCats ? 'Ver frecuentes' : 'Todas las categorías'}
            </button>
            {mode === 'expense' && available.length > 1 && (
              <button class="btn small" onClick={() => setLines([{ categoryId: cat ?? '', amount: '' }, { categoryId: '', amount: '' }])}>
                <Glyph name="split" size={16} />Dividir gasto
              </button>
            )}
          </div>
        </>
      )}

      {!split && <div class="keypad" aria-label="Teclado numérico">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'].map((k) => (
          <button class="key num" onClick={() => press(k)} aria-label={k === 'del' ? 'Borrar' : k === '.' ? 'Punto decimal' : k}>
            {k === 'del' ? <Icon.del /> : k}
          </button>
        ))}
      </div>}

      <div class="chips" style={{ marginTop: 12 }} role="group" aria-label="Fecha">
        <button class="chip" aria-pressed={date === today()} onClick={() => setDate(today())}>
          Hoy
        </button>
        <button class="chip" aria-pressed={date === addDays(today(), -1)} onClick={() => setDate(addDays(today(), -1))}>
          Ayer
        </button>
        <label class="chip" style={{ position: 'relative' }}>
          {date !== today() && date !== addDays(today(), -1) ? formatDate(date) : 'Otra fecha'}
          <input type="date" value={date} onInput={(e) => (e.target as HTMLInputElement).value && setDate((e.target as HTMLInputElement).value)} style={{ position: 'absolute', inset: 0, opacity: 0 }} aria-label="Elegir fecha" />
        </label>
        <button class="chip" aria-pressed={more} onClick={() => setMore((m) => !m)}>
          Detalles
        </button>
      </div>

      {mode === 'expense' && isCard && (
        <>
          <div class="eyebrow" style={{ margin: '12px 2px 4px' }}>Meses sin intereses</div>
          <div class="chips" role="group" aria-label="Meses sin intereses">
            {(msi && !MSI.includes(msi) ? [...MSI, msi] : MSI).map((m) => (
              <button class="chip" aria-pressed={msi === m} onClick={() => setMsi(m)}>
                {m ? `${m} MSI` : 'De contado'}
              </button>
            ))}
          </div>
          {msi > 0 && minor > 0 && <div class="hint">{minor % msi === 0
            ? `${formatMoney(installmentAmounts({ total: minor, months: msi })[0]!, cur)} por corte.`
            : `Primera mensualidad de ${formatMoney(installmentAmounts({ total: minor, months: msi })[0]!, cur)}. Los primeros meses absorben los centavos sobrantes.`} El gasto se registra completo al comprar.</div>}
        </>
      )}

      {more && (
        <>
          <Field label="Descripción">
            <Text value={desc} onValue={setDesc} placeholder={cat ? byId.get(cat)?.name : 'Opcional'} maxLength={120} />
          </Field>
          <Field label="Nota">
            <Text value={note} onValue={setNote} placeholder="Opcional" maxLength={500} />
          </Field>
          <Field label="Método de pago (opcional)">
            <select class="input" value={method} onChange={e => setMethod(e.currentTarget.value)}>
              <option value="">Sin especificar</option>
              {method && !PAYMENT_METHODS.includes(method) && <option>{method}</option>}
              {PAYMENT_METHODS.map(m => <option>{m}</option>)}
            </select>
          </Field>
          {!split && cat && <div class="hint">Categoría: {categoryLabel(byId.get(cat)!, byId)}</div>}
        </>
      )}
      {err && <div class="error-text" role="alert">{err}</div>}
      <button class="btn accent block" style={{ marginTop: 16 }} disabled={!canSave} onClick={save}>
        Guardar
      </button>
    </Sheet>
  );
}

function lastPaymentAccount() {
  if (IS_PREVIEW) return null;
  try { return localStorage.getItem(localKey('lastAccount')); } catch { return null; }
}

/** Interpreta un movimiento simple para editarlo en la captura rápida. */
export function decompose(t: Transaction): { mode: Mode; amount: number; categoryId?: string; accountId?: string; toAccountId?: string; lines?: SplitLine[] } | null {
  const byId = indexById(store.ds.accounts);
  const g = (id: string) => {
    const a = byId.get(id);
    return a ? groupOf(a) : undefined;
  };
  if (t.kind === 'split') {
    const payment = t.postings.find(p => p.amount < 0);
    const expenses = t.postings.filter(p => g(p.accountId) === 'expense' && p.amount > 0);
    if (!payment || expenses.length < 2 || expenses.length !== t.postings.length - 1) return null;
    return {
      mode: 'expense', amount: -payment.amount, accountId: payment.accountId,
      lines: expenses.map(p => ({ categoryId: p.accountId, amount: minorToInput(p.amount, p.currency) })),
    };
  }
  if (t.postings.length !== 2) return null;
  const [a, b] = t.postings as [Transaction['postings'][0], Transaction['postings'][0]];
  if (t.kind === 'expense') {
    const c = g(a.accountId) === 'expense' ? a : b;
    const f = c === a ? b : a;
    return { mode: 'expense', amount: c.amount, categoryId: c.accountId, accountId: f.accountId };
  }
  if (t.kind === 'income') {
    const c = g(a.accountId) === 'income' ? a : b;
    const f = c === a ? b : a;
    return { mode: 'income', amount: -c.amount, categoryId: c.accountId, accountId: f.accountId };
  }
  if (t.kind === 'transfer' || t.kind === 'card_payment') {
    const from = a.amount < 0 ? a : b;
    const to = from === a ? b : a;
    return { mode: 'transfer', amount: to.amount, accountId: from.accountId, toAccountId: to.accountId };
  }
  return null;
}
