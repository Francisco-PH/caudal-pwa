import { useMemo, useState } from 'preact/hooks';
import { formatDate, formatMonth, monthKey, today } from '../domain/dates';
import { indexById, naturalSign } from '../domain/ledger';
import { formatScaled, QTY_SCALE } from '../domain/money';
import { flows } from '../domain/reports';
import type { Account, Transaction } from '../domain/types';
import { accountSymbol, Badge, Glyph, type SymbolName } from './Symbols';
import { store } from '../state/store';
import { TX_LABEL, txSummary } from './helpers';
import { ask, attempt, Empty, Icon, Money, Sheet, toast, TopBar } from './kit';
import { decompose, QuickAdd } from './QuickAdd';

function searchKey(value: string) {
  return value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function newestFirst(a: Transaction, b: Transaction) {
  return b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt);
}

function movementSymbol(t: Transaction, byId: Map<string, Account>): SymbolName {
  if (t.kind === 'expense') {
    const category = t.postings.map(p => byId.get(p.accountId)).find(a => a?.kind === 'expense');
    return category ? accountSymbol(category, byId) : 'tag';
  }
  if (t.kind === 'split') return 'split';
  if (t.kind === 'card_payment') return 'card';
  if (t.kind.startsWith('investment')) return 'chart';
  if (t.kind === 'income') return 'incoming';
  return t.kind === 'opening' ? 'bank' : 'transfer';
}

export function MovementRow(p: {
  tx: Transaction; byId: Map<string, Account>; accountId?: string; recent?: boolean; onOpen: (t: Transaction) => void;
}) {
  const { tx: t, byId, accountId } = p;
  const s = txSummary(t, byId);
  const account = accountId ? byId.get(accountId) : undefined;
  const amount = account
    ? t.postings.filter(x => x.accountId === account.id).reduce((a, x) => a + x.amount, 0) * naturalSign(account)
    : s.sign < 0 ? -s.amount : s.amount;
  return (
    <li>
      <button class="row movement" onClick={() => p.onOpen(t)}>
        <Badge name={movementSymbol(t, byId)} />
        <div class="main">
          <div class="title">{t.description}</div>
          <div class="subtitle">{s.counterpart || TX_LABEL[t.kind]}{t.installmentPlanId ? ' · MSI' : ''}</div>
        </div>
        <div class="end">
          <div class={`a ${!account && s.sign > 0 ? 'pos' : ''}`}>
            <Money v={amount} cur={account?.currency ?? s.currency} signed={!!account || s.sign !== 0} />
          </div>
          <div class="b">{p.recent ? formatDate(t.date) : TX_LABEL[t.kind]}</div>
        </div>
      </button>
    </li>
  );
}

type Filter = 'all' | 'expense' | 'income' | 'transfer' | 'invest';

export function Activity(p: { accountId?: string; preset?: 'income' | 'expense'; month?: string }) {
  const ds = store.ds;
  const byId = indexById(ds.accounts);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>(p.preset ?? 'all');
  const [month, setMonth] = useState<string>(p.month && /^\d{4}-\d{2}$/.test(p.month) ? p.month : 'all');
  const [open, setOpen] = useState<Transaction | null>(null);
  const [limit, setLimit] = useState(100);
  const months = useMemo(() => {
    const values = new Set(ds.transactions.map(t => monthKey(t.date)));
    if (month !== 'all') values.add(month);
    return [...values].sort().reverse();
  }, [ds.transactions, month]);

  const needle = searchKey(q);
  const filtered = !!needle || filter !== 'all' || month !== 'all';
  const reset = () => { setMonth('all'); setFilter('all'); setQ(''); setLimit(100); };
  const list = ds.transactions
    .filter((t) => !p.accountId || t.postings.some((x) => x.accountId === p.accountId))
    .filter((t) => month === 'all' || monthKey(t.date) === month)
    .filter((t) => {
      if (filter === 'all') return true;
      if (filter === 'expense') return t.kind === 'expense' || t.kind === 'split';
      if (filter === 'income') return t.kind === 'income' || t.kind === 'investment_income';
      if (filter === 'transfer') return ['transfer', 'card_payment', 'fx_transfer', 'loan_payment'].includes(t.kind);
      return ['investment_buy', 'investment_sell', 'investment_income'].includes(t.kind);
    })
    .filter((t) => {
      if (!needle) return true;
      return [t.description, t.note, ...t.postings.map(x => byId.get(x.accountId)?.name)]
        .some(value => value && searchKey(value).includes(needle));
    })
    .sort(newestFirst);

  const groups = new Map<string, Transaction[]>();
  for (const t of list.slice(0, limit)) {
    const g = groups.get(t.date) ?? [];
    g.push(t);
    groups.set(t.date, g);
  }
  const mf = month !== 'all' ? flows(ds, `${month}-01`, `${month}-31`) : null;

  return (
    <div class={p.accountId ? '' : 'page'}>
      {!p.accountId && <TopBar title="Movimientos" right={filtered && <button class="link" onClick={reset}>Limpiar</button>} />}
      <div class="activity-tools">
      <div class="search">
        <Icon.search />
        <input class="input" type="search" placeholder="Buscar en movimientos" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} aria-label="Buscar movimientos" />
      </div>
      {months.length > 0 && <label class={`month-picker ${month !== 'all' ? 'active' : ''}`}>
        <Glyph name="calendar" size={19} />
        {month === 'all' ? 'Fecha' : formatMonth(month, 'short')}
        <select aria-label="Filtrar por mes" value={month} onChange={e => setMonth(e.currentTarget.value)}>
          <option value="all">Todas las fechas</option>
          {months.map(m => <option value={m}>{formatMonth(m)}</option>)}
        </select>
      </label>}
      </div>
      <div class="chips filters" role="group" aria-label="Filtrar por tipo">
        {(
          [
            ['all', 'Todos'],
            ['expense', 'Gastos'],
            ['income', 'Ingresos'],
            ['transfer', 'Transferencias y pagos'],
            ['invest', 'Inversiones'],
          ] as [Filter, string][]
        ).map(([v, l]) => (
          <button class="chip" aria-pressed={filter === v} onClick={() => setFilter(v)}>
            {l}
          </button>
        ))}
      </div>
      {filtered && <div class="result-count" role="status">
        <span>{list.length === 1 ? '1 movimiento' : `${list.length} movimientos`}</span>
        {p.accountId && <button class="link" onClick={reset}>Limpiar filtros</button>}
      </div>}
      {mf && !p.accountId && filter === 'all' && !needle && (
        <div class="card" style={{ display: 'flex', justifyContent: 'space-around', padding: '12px 8px', marginTop: 6 }}>
          <div style={{ textAlign: 'center' }}>
            <div class="muted" style={{ fontSize: 12 }}>Ingresos</div>
            <Money v={mf.income} class="pos" />
          </div>
          <div style={{ textAlign: 'center' }}>
            <div class="muted" style={{ fontSize: 12 }}>Gastos</div>
            <Money v={mf.expense} />
          </div>
          <div style={{ textAlign: 'center' }}>
            <div class="muted" style={{ fontSize: 12 }}>Resultado</div>
            <Money v={mf.savings} tone />
          </div>
        </div>
      )}
      {!list.length && <Empty title="Sin movimientos" text={q || filter !== 'all' || month !== 'all' ? 'Nada coincide con los filtros.' : 'Registra tu primer movimiento con el botón +.'} />}
      {[...groups.entries()].map(([date, txs]) => (
        <>
          <div class="day-head">
            <span>{date === today() ? 'Hoy' : formatDate(date, 'long')}</span>
          </div>
          <div class="card">
            <ul class="list">
              {txs.map(t => <MovementRow key={t.id} tx={t} byId={byId} accountId={p.accountId} onOpen={setOpen} />)}
            </ul>
          </div>
        </>
      ))}
      {list.length > limit && (
        <button class="btn block" style={{ marginTop: 14 }} onClick={() => setLimit(n => n + 100)}>
          Ver más movimientos ({limit} de {list.length})
        </button>
      )}
      {open && <TxSheet tx={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** Detalle con asientos y edición para movimientos simples y gastos divididos. */
export function TxSheet(p: { tx: Transaction; onClose: () => void }) {
  const editable = decompose(p.tx) !== null;
  const [edit, setEdit] = useState(false);
  const byId = indexById(store.ds.accounts);
  const hold = indexById(store.ds.holdings);
  if (edit) return <QuickAdd edit={p.tx} onClose={p.onClose} />;
  const del = async () => {
    if (!ask('¿Eliminar este movimiento? Se ajustarán los saldos.')) return;
    const backup = p.tx;
    const plan = store.ds.installmentPlans.find((x) => x.txId === backup.id);
    const ok = await attempt(() => store.deleteTransaction(p.tx.id));
    if (ok) {
      p.onClose();
      toast('Movimiento eliminado', () => store.addTransaction(backup, plan ? { plan } : {}));
    }
  };
  return (
    <Sheet title={TX_LABEL[p.tx.kind]} onClose={p.onClose} {...(editable ? { action: { label: 'Editar', onClick: () => setEdit(true) } } : {})}>
      <h2 style={{ margin: '6px 0 2px', fontSize: 20 }}>{p.tx.description}</h2>
      <div class="muted">{formatDate(p.tx.date, 'long')}</div>
      {p.tx.paymentMethod && <p class="soft">{p.tx.paymentMethod}</p>}
      {p.tx.note && <p class="soft">{p.tx.note}</p>}
      <div class="section">
        <h2>Asientos contables</h2>
      </div>
      <div class="card">
        <table class="table">
          <thead>
            <tr>
              <th>Cuenta</th>
              <th>Cargo</th>
              <th>Abono</th>
            </tr>
          </thead>
          <tbody>
            {p.tx.postings.map((x) => (
              <tr>
                <td>
                  {byId.get(x.accountId)?.name ?? '—'}
                  {x.holdingId && (
                    <div class="muted" style={{ fontSize: 11.5 }}>
                      {hold.get(x.holdingId)?.symbol} · {store.ds.settings.hideAmounts ? '•••' : formatScaled(BigInt(x.quantity ?? 0), QTY_SCALE)} u
                    </div>
                  )}
                </td>
                <td class="num">{x.amount > 0 ? <Money v={x.amount} cur={x.currency} /> : ''}</td>
                <td class="num">{x.amount < 0 ? <Money v={-x.amount} cur={x.currency} /> : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p class="hint">Cada movimiento cuadra: cargos = abonos. Así se evita duplicar gastos o ingresos.</p>
      <button class="btn danger block" style={{ marginTop: 14 }} onClick={del}>
        Eliminar movimiento
      </button>
    </Sheet>
  );
}
