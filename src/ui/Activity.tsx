import { useMemo, useState } from 'preact/hooks';
import { formatDate, formatMonth, monthKey, today } from '../domain/dates';
import { indexById, naturalSign } from '../domain/ledger';
import { formatScaled, QTY_SCALE } from '../domain/money';
import { flows } from '../domain/reports';
import type { Transaction } from '../domain/types';
import { store } from '../state/store';
import { TX_LABEL, txSummary } from './helpers';
import { ask, attempt, Empty, Icon, Money, Sheet, toast, TopBar } from './kit';
import { decompose, QuickAdd } from './QuickAdd';

type Filter = 'all' | 'expense' | 'income' | 'transfer' | 'invest';

export function Activity(p: { accountId?: string }) {
  const ds = store.ds;
  const byId = indexById(ds.accounts);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [month, setMonth] = useState<string>('all');
  const [open, setOpen] = useState<Transaction | null>(null);
  const [limit, setLimit] = useState(100);
  const months = useMemo(() => [...new Set(ds.transactions.map((t) => monthKey(t.date)))].sort().reverse(), [ds.transactions]);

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
      if (!q.trim()) return true;
      const s = q.trim().toLowerCase();
      return t.description.toLowerCase().includes(s) || t.postings.some((x) => byId.get(x.accountId)?.name.toLowerCase().includes(s)) || (t.note ?? '').toLowerCase().includes(s);
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  const groups = new Map<string, Transaction[]>();
  for (const t of list.slice(0, limit)) {
    const g = groups.get(t.date) ?? [];
    g.push(t);
    groups.set(t.date, g);
  }
  const mf = month !== 'all' ? flows(ds, `${month}-01`, `${month}-31`) : null;

  return (
    <div class={p.accountId ? '' : 'page'}>
      {!p.accountId && <TopBar title="Movimientos" />}
      <div class="search">
        <Icon.search />
        <input class="input" type="search" placeholder="Buscar descripción, cuenta o nota" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} aria-label="Buscar movimientos" />
      </div>
      <div class="chips" style={{ marginTop: 10 }}>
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
      {months.length > 0 && (
        <div class="chips">
          <button class="chip" aria-pressed={month === 'all'} onClick={() => setMonth('all')}>
            Todo
          </button>
          {months.map((m) => (
            <button class="chip" aria-pressed={month === m} onClick={() => setMonth(m)}>
              {formatMonth(m, 'short')}
            </button>
          ))}
        </div>
      )}
      {mf && !p.accountId && (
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
              {txs.map((t) => {
                const s = txSummary(t, byId);
                let amount = s.amount;
                let sign = s.sign;
                if (p.accountId) {
                  const acc = byId.get(p.accountId)!;
                  amount = t.postings.filter((x) => x.accountId === p.accountId).reduce((a, x) => a + x.amount, 0) * naturalSign(acc);
                  sign = 0;
                }
                return (
                  <li>
                    <button class="row" onClick={() => setOpen(t)}>
                      <div class="main">
                        <div class="title">{t.description}</div>
                        <div class="subtitle">
                          {s.counterpart || TX_LABEL[t.kind]}
                          {t.installmentPlanId ? ' · MSI' : ''}
                        </div>
                      </div>
                      <div class="end">
                        <div class={`a ${sign > 0 ? 'pos' : ''}`}>
                          <Money v={sign < 0 ? -amount : amount} cur={p.accountId ? byId.get(p.accountId)?.currency : s.currency} signed={sign !== 0 || !!p.accountId} />
                        </div>
                        <div class="b">{TX_LABEL[t.kind]}</div>
                      </div>
                    </button>
                  </li>
                );
              })}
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
