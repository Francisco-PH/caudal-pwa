import { useState } from 'preact/hooks';
import { cardStatus, lastCutDate } from '../domain/credit';
import { addDays, formatDate, today } from '../domain/dates';
import { balancesAt, buildAdjustment, buildLoanPayment, buildOpening, displayBalance, ensureSystemAccounts, groupOf, makeAccount, nowIso, uid } from '../domain/ledger';
import { formatBp, formatMoney, minorToInput, parseMoney } from '../domain/money';
import { amortizationSchedule, parseRatePct, remainingPayments, scheduleTotals } from '../domain/planning';
import { netWorthAt } from '../domain/reports';
import type { Account, AccountKind, InstallmentPlan, Transaction } from '../domain/types';
import { store } from '../state/store';
import { Activity } from './Activity';
import { balanceAccounts, KIND_GLYPH, KIND_LABEL, payingAccounts } from './helpers';
import { ask, attempt, Bar, Empty, Field, go, Icon, Money, Section, Seg, Sheet, Text, toast, Toggle, TopBar } from './kit';

const GROUPS: { title: string; kinds: AccountKind[] }[] = [
  { title: 'Liquidez', kinds: ['cash', 'checking', 'savings'] },
  { title: 'Inversiones', kinds: ['investment'] },
  { title: 'Bienes y otros activos', kinds: ['property', 'vehicle', 'receivable', 'other_asset'] },
  { title: 'Tarjetas de crédito', kinds: ['credit_card'] },
  { title: 'Créditos y otros pasivos', kinds: ['loan', 'other_liability'] },
];

export function Accounts(p: { onNew: () => void }) {
  const ds = store.ds;
  const t = today();
  const snap = netWorthAt(ds, t);
  const vals = new Map(snap.accounts.map((v) => [v.account.id, v]));
  const accounts = balanceAccounts(ds);
  const [showArchived, setShowArchived] = useState(false);
  const archived = balanceAccounts(ds, true).filter((a) => a.archived);
  return (
    <div class="page">
      <TopBar
        title="Cuentas"
        right={
          <button class="btn small accent" onClick={p.onNew}>
            Agregar
          </button>
        }
      />
      <div class="card" style={{ display: 'flex', justifyContent: 'space-around', padding: '14px 8px' }}>
        <div style={{ textAlign: 'center' }}>
          <div class="muted" style={{ fontSize: 12 }}>Activos</div>
          <Money v={snap.assets} />
        </div>
        <div style={{ textAlign: 'center' }}>
          <div class="muted" style={{ fontSize: 12 }}>Pasivos</div>
          <Money v={snap.liabilities} />
        </div>
        <div style={{ textAlign: 'center' }}>
          <div class="muted" style={{ fontSize: 12 }}>Patrimonio</div>
          <Money v={snap.netWorth} class="display" />
        </div>
      </div>
      {!accounts.length && <Empty title="Sin cuentas" text="Agrega tus cuentas con su saldo actual para empezar." />}
      {GROUPS.map((g) => {
        const list = accounts.filter((a) => g.kinds.includes(a.kind));
        if (!list.length) return null;
        const total = list.reduce((s, a) => s + (vals.get(a.id)?.valueBase ?? 0), 0);
        return (
          <Section title={g.title} action={<Money v={total} class="soft" />}>
            <div class="card">
              <ul class="list">
                {list.map((a) => {
                  const v = vals.get(a.id);
                  const st = a.kind === 'credit_card' ? cardStatus(a, ds.transactions, ds.installmentPlans, t) : null;
                  return (
                    <li>
                      <button class="row" onClick={() => go(`cuentas/${a.id}`)}>
                        <div class="ico" aria-hidden="true">{KIND_GLYPH[a.kind]}</div>
                        <div class="main">
                          <div class="title">{a.name}</div>
                          <div class="subtitle">
                            {st ? (st.noInterestRemaining > 0 ? `Pago ${st.daysToDue < 0 ? 'vencido el' : 'límite el'} ${formatDate(st.dueDate)}` : `Próximo corte ${formatDate(st.nextCut)}`) : [a.institution, KIND_LABEL[a.kind]].filter(Boolean).join(' · ')}
                          </div>
                        </div>
                        <div class="end">
                          <div class="a">
                            <Money v={v?.value ?? 0} cur={a.currency} />
                          </div>
                          {v && v.unrealized !== 0 && (
                            <div class="b">
                              <Money v={v.unrealized} signed tone /> no realizado
                            </div>
                          )}
                          {a.currency !== 'MXN' && v?.valueBase != null && (
                            <div class="b">
                              ≈ <Money v={v.valueBase} />
                            </div>
                          )}
                        </div>
                        <span class="chev"><Icon.chev /></span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </Section>
        );
      })}
      {archived.length > 0 && (
        <div style={{ marginTop: 20, textAlign: 'center' }}>
          <button class="btn small" onClick={() => setShowArchived((v) => !v)}>
            {showArchived ? 'Ocultar archivadas' : `Ver archivadas (${archived.length})`}
          </button>
          {showArchived && (
            <div class="card" style={{ marginTop: 10, textAlign: 'left' }}>
              {archived.map((a) => (
                <button class="row" onClick={() => go(`cuentas/${a.id}`)}>
                  <div class="main">
                    <div class="title">{a.name}</div>
                    <div class="subtitle">{KIND_LABEL[a.kind]}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function AccountDetail(p: { id: string }) {
  const ds = store.ds;
  const a = ds.accounts.find((x) => x.id === p.id);
  const [sheet, setSheet] = useState<'edit' | 'reconcile' | 'loan' | null>(null);
  if (!a) return <div class="page"><TopBar title="Cuenta" back="cuentas" /><Empty title="Cuenta no encontrada" /></div>;
  const t = today();
  const balances = balancesAt(ds.transactions, t);
  const bal = displayBalance(a, balances);
  // en inversiones solo se concilia el efectivo: los instrumentos se ajustan con precios y operaciones
  const cashBal = balances.get(a.id)?.cashSigned ?? 0;
  const snapAcc = netWorthAt(ds, t).accounts.find((v) => v.account.id === a.id);
  const st = a.kind === 'credit_card' ? cardStatus(a, ds.transactions, ds.installmentPlans, t) : null;
  return (
    <div class="page">
      <TopBar
        title={a.name}
        back="cuentas"
        right={
          <button class="btn small" onClick={() => setSheet('edit')}>
            Editar
          </button>
        }
      />
      <div class="card hero">
        <div class="eyebrow">{groupOf(a) === 'liability' ? 'Saldo adeudado' : a.kind === 'investment' ? 'Valor de mercado' : 'Saldo'}</div>
        <div class="amount display">
          <Money v={snapAcc?.value ?? bal} cur={a.currency} />
        </div>
        {a.kind === 'investment' && snapAcc && (
          <div class="delta">
            <span class="muted">Costo</span> <Money cur={a.currency} v={snapAcc.book} /> <span class={`pill ${snapAcc.unrealized >= 0 ? 'pos' : 'neg'}`}><Money cur={a.currency} v={snapAcc.unrealized} signed /></span>
          </div>
        )}
        <div class="btn-row" style={{ margin: '16px 0 10px' }}>
          <button class="btn small" onClick={() => setSheet('reconcile')}>Conciliar saldo</button>
          {a.kind === 'loan' && <button class="btn small accent" onClick={() => setSheet('loan')}>Registrar pago</button>}
          {a.kind === 'investment' && <button class="btn small accent" onClick={() => go('inversiones')}>Ver portafolio</button>}
        </div>
      </div>
      {a.archived && <div class="banner info">Cuenta archivada: no aparece en la captura rápida, pero su historial se conserva.</div>}
      {st && (
        <Section title="Estado de la tarjeta">
          <div class="card">
            <div class="kv"><span class="k">Pago para no generar intereses</span><strong><Money cur={a.currency} v={st.noInterestRemaining} /></strong></div>
            <div class="kv"><span class="k">Fecha límite de pago</span><span>{formatDate(st.dueDate, 'long')}{!st.noInterestRemaining ? ' · cubierto' : st.daysToDue >= 0 ? ` · ${st.daysToDue} días` : ' · vencida'}</span></div>
            <div class="kv"><span class="k">Saldo al corte ({formatDate(st.lastCut)})</span><Money cur={a.currency} v={st.statementBalance} /></div>
            {st.deferredMsi > 0 && <div class="kv"><span class="k">MSI aún no facturados al corte</span><Money cur={a.currency} v={-st.deferredMsi} signed /></div>}
            {st.paidSinceCut > 0 && <div class="kv"><span class="k">Pagos y abonos desde el corte</span><Money cur={a.currency} v={-st.paidSinceCut} signed /></div>}
            <div class="kv"><span class="k">Próximo corte</span><span>{formatDate(st.nextCut, 'long')}</span></div>
            {st.nextMsiCharges > 0 && <div class="kv"><span class="k">MSI que entran en el próximo corte</span><Money cur={a.currency} v={st.nextMsiCharges} /></div>}
            {st.available !== null && (
              <div style={{ padding: '10px 16px 14px', borderTop: '1px solid var(--line)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, marginBottom: 8 }}>
                  <span class="soft">Disponible <Money cur={a.currency} v={st.available} /></span>
                  <span class="muted">Uso {formatBp(st.utilizationBp, 0)}</span>
                </div>
                <Bar value={st.balance} max={a.creditCard?.creditLimit ?? 0} tone={(st.utilizationBp ?? 0) > 7000 ? 'warn' : 'accent'} />
              </div>
            )}
          </div>
          <p class="hint">El pago mínimo depende de la fórmula de tu banco y no se calcula. Pagar el monto para no generar intereses evita intereses ordinarios.</p>
          {st.activePlans.length > 0 && (
            <>
              <div class="section"><h2>Meses sin intereses</h2></div>
              <div class="card">
                {st.activePlans.map((x) => (
                  <div class="row">
                    <div class="main">
                      <div class="title">{x.plan.description}</div>
                      <div class="subtitle">{x.billed} de {x.plan.months} facturadas · siguiente <Money cur={a.currency} v={x.monthly} /></div>
                      <div style={{ marginTop: 8 }}><Bar value={x.billed} max={x.plan.months} /></div>
                    </div>
                    <div class="end"><div class="a"><Money cur={a.currency} v={x.remaining} /></div><div class="b">por facturar</div></div>
                  </div>
                ))}
              </div>
            </>
          )}
        </Section>
      )}
      {a.kind === 'loan' && a.loan && <LoanPanel a={a} balance={bal} />}
      <Section title="Movimientos">
        <Activity accountId={a.id} />
      </Section>
      {sheet === 'edit' && <AccountForm edit={a} onClose={() => setSheet(null)} />}
      {sheet === 'reconcile' && <Reconcile a={a} current={a.kind === 'investment' ? cashBal : bal} onClose={() => setSheet(null)} />}
      {sheet === 'loan' && <LoanPayment a={a} balance={bal} onClose={() => setSheet(null)} />}
    </div>
  );
}

function loanTerm(a: Account) {
  const t = today();
  const paid = store.ds.transactions.some(tx => tx.kind === 'loan_payment' && tx.date <= t &&
    tx.date.slice(0, 7) === t.slice(0, 7) && tx.postings.some(p => p.accountId === a.id));
  return remainingPayments(a.loan!, t, paid);
}

function LoanPanel(p: { a: Account; balance: number }) {
  const m = p.a.loan!;
  const rate = parseRatePct(m.annualRatePct);
  const remaining = loanTerm(p.a);
  let rows: ReturnType<typeof amortizationSchedule> = [];
  try {
    rows = p.balance > 0 ? amortizationSchedule(p.balance, rate, remaining, { ivaOnInterest: !!m.ivaOnInterest }) : [];
  } catch {
    rows = [];
  }
  const tot = scheduleTotals(rows);
  return (
    <Section title="Proyección de liquidación">
      <div class="card">
        <div class="kv"><span class="k">Progreso</span><span>{formatBp(m.principal ? Math.round(((m.principal - p.balance) * 10000) / m.principal) : null, 0)} pagado</span></div>
        <div style={{ padding: '0 16px 12px' }}><Bar value={m.principal - p.balance} max={m.principal} /></div>
        <div class="kv"><span class="k">Pagos restantes estimados</span><span>{rows.length}</span></div>
        <div class="kv"><span class="k">Pago mensual estimado</span><Money cur={p.a.currency} v={rows[0]?.payment ?? 0} /></div>
        <div class="kv"><span class="k">Intereses por pagar{m.ivaOnInterest ? ' (+IVA)' : ''}</span><Money cur={p.a.currency} v={tot.interest + tot.iva} /></div>
        <div class="kv"><span class="k">Tasa anual</span><span>{rate.toLocaleString('es-MX')} %</span></div>
      </div>
      <p class="hint">Proyección con el saldo actual, la tasa y los pagos restantes del plazo (sistema francés). Simula abonos a capital en Planeación.</p>
    </Section>
  );
}

function LoanPayment(p: { a: Account; balance: number; onClose: () => void }) {
  const ds = store.ds;
  const m = p.a.loan!;
  const remaining = loanTerm(p.a);
  let next = { principal: 0, interest: 0, iva: 0 };
  try {
    const r = amortizationSchedule(p.balance, parseRatePct(m.annualRatePct), remaining, { ivaOnInterest: !!m.ivaOnInterest })[0];
    if (r) next = r;
  } catch {
    /* sin proyección */
  }
  const accounts = payingAccounts(ds).filter(x => groupOf(x) === 'asset' && x.currency === p.a.currency);
  const [from, setFrom] = useState(accounts[0]?.id);
  const [principal, setPrincipal] = useState(minorToInput(next.principal));
  const [interest, setInterest] = useState(minorToInput(next.interest));
  const [iva, setIva] = useState(minorToInput(next.iva));
  const [date, setDate] = useState(today());
  const capital = parseMoney(principal, p.a.currency);
  const charges = parseMoney(interest, p.a.currency);
  const tax = parseMoney(iva, p.a.currency);
  const total = capital === null || charges === null || tax === null || capital < 0 || charges < 0 || tax < 0
    ? null : capital + charges + tax;
  const save = async () => {
    const f = ds.accounts.find((x) => x.id === from);
    if (!f) return toast('Elige la cuenta de pago');
    if (capital === null || charges === null || tax === null) return;
    const ok = await attempt(
      () => store.addTransaction(buildLoanPayment({ date, description: `Pago ${p.a.name}`, loan: p.a, from: f, principal: capital, interest: charges, iva: tax })),
      'Pago registrado',
    );
    if (ok) p.onClose();
  };
  return (
    <Sheet title="Pago de crédito" onClose={p.onClose} action={{ label: 'Guardar', onClick: save, disabled: total === null || !Number.isSafeInteger(total) || total <= 0 }}>
      <p class="hint">Sugerido según la tabla de amortización. Ajústalo a lo que diga tu estado de cuenta.</p>
      <Field label="Pagado desde">
        <select class="input" value={from} onChange={(e) => setFrom((e.target as HTMLSelectElement).value)}>
          {accounts.map((x) => <option value={x.id}>{x.name}</option>)}
        </select>
      </Field>
      <Field label="Capital" hint="Reduce tu deuda; no es gasto."><Text inputMode="decimal" value={principal} onValue={setPrincipal} /></Field>
      <Field label="Intereses" hint="Gasto financiero."><Text inputMode="decimal" value={interest} onValue={setInterest} /></Field>
      <Field label="IVA sobre intereses"><Text inputMode="decimal" value={iva} onValue={setIva} /></Field>
      <Field label="Fecha"><input class="input" type="date" value={date} onInput={(e) => setDate((e.target as HTMLInputElement).value)} /></Field>
      <div class="kv" style={{ fontWeight: 650 }}><span>Total del pago</span><span class="num">{total !== null && Number.isSafeInteger(total) ? formatMoney(total, p.a.currency) : 'Revisa los importes'}</span></div>
    </Sheet>
  );
}

function Reconcile(p: { a: Account; current: number; onClose: () => void }) {
  const [actual, setActual] = useState(minorToInput(p.current, p.a.currency));
  const [against, setAgainst] = useState<'adjust' | 'expense'>('adjust');
  const value = parseMoney(actual, p.a.currency);
  const diff = value === null ? 0 : value - p.current;
  const save = async () => {
    if (value === null) return;
    const cat = against === 'expense' ? store.ds.accounts.find((x) => x.system === `uncatExpense:${p.a.currency}`) : undefined;
    const tx = buildAdjustment({ date: today(), account: p.a, currentDisplay: p.current, actual: value, ...(cat ? { against: cat } : {}) });
    if (!tx) return p.onClose();
    const ok = await attempt(() => store.addTransaction(tx), 'Saldo conciliado');
    if (ok) p.onClose();
  };
  return (
    <Sheet title="Conciliar saldo" onClose={p.onClose} action={{ label: 'Ajustar', onClick: save, disabled: value === null || diff === 0 }}>
      <p class="soft">
        {p.a.kind === 'investment'
          ? 'Escribe el efectivo sin invertir que muestra tu casa de bolsa. Los instrumentos se ajustan con precios, compras y ventas.'
          : 'Escribe el saldo real que muestra tu banco o estado de cuenta. Caudal registrará la diferencia.'}
      </p>
      <Field label={groupOf(p.a) === 'liability' ? 'Saldo real adeudado' : p.a.kind === 'investment' ? 'Efectivo real en la cuenta' : 'Saldo real'}>
        <Text inputMode="decimal" value={actual} onValue={setActual} />
      </Field>
      <div class="kv"><span class="k">Saldo en Caudal</span><span class="num">{formatMoney(p.current, p.a.currency)}</span></div>
      <div class="kv"><span class="k">Diferencia</span><span class={`num ${diff ? 'warn' : ''}`}>{formatMoney(diff, p.a.currency, { signed: true })}</span></div>
      {diff !== 0 && ((groupOf(p.a) === 'asset' && diff < 0) || (groupOf(p.a) === 'liability' && diff > 0)) && (
        <>
          <div class="section"><h2>¿Cómo registrar la diferencia?</h2></div>
          <Seg value={against} onChange={setAgainst} options={[['adjust', 'Ajuste (no afecta gastos)'], ['expense', 'Gasto sin categoría']]} />
          <p class="hint">Si la diferencia es un gasto que olvidaste registrar, elige gasto para que tus reportes lo reflejen.</p>
        </>
      )}
    </Sheet>
  );
}

const KIND_OPTIONS: AccountKind[] = ['checking', 'savings', 'cash', 'credit_card', 'investment', 'loan', 'property', 'vehicle', 'receivable', 'other_asset', 'other_liability'];

export function AccountForm(p: { edit?: Account; onClose: () => void }) {
  const e = p.edit;
  const [name, setName] = useState(e?.name ?? '');
  const [kind, setKind] = useState<AccountKind>(e?.kind ?? 'checking');
  const [institution, setInstitution] = useState(e?.institution ?? '');
  const [currency, setCurrency] = useState(e?.currency ?? 'MXN');
  const [opening, setOpening] = useState('');
  const [openingDate, setOpeningDate] = useState(today());
  const [cutDay, setCutDay] = useState(String(e?.creditCard?.cutDay ?? ''));
  const [dueDay, setDueDay] = useState(String(e?.creditCard?.dueDay ?? ''));
  const [limit, setLimit] = useState(e?.creditCard?.creditLimit !== undefined ? minorToInput(e.creditCard.creditLimit) : '');
  const [cardRate, setCardRate] = useState(e?.creditCard?.annualRatePct ?? '');
  const [lPrincipal, setLPrincipal] = useState(e?.loan ? minorToInput(e.loan.principal) : '');
  const [lRate, setLRate] = useState(e?.loan?.annualRatePct ?? '');
  const [lTerm, setLTerm] = useState(String(e?.loan?.termMonths ?? ''));
  const [lStart, setLStart] = useState(e?.loan?.startDate ?? today());
  const [lIva, setLIva] = useState(e?.loan?.ivaOnInterest ?? true);
  const [cStatement, setCStatement] = useState('');
  const [cSince, setCSince] = useState('');
  const [cMsi, setCMsi] = useState('');
  const [cMsiMonths, setCMsiMonths] = useState('');
  const [err, setErr] = useState('');
  const isLiability = ['credit_card', 'loan', 'other_liability'].includes(kind);

  const save = async () => {
    setErr('');
    try {
      if (!name.trim()) throw new Error('Ponle un nombre a la cuenta');
      const optionalAmount = (input: string, label: string) => {
        if (!input.trim()) return undefined;
        const amount = parseMoney(input, currency);
        if (amount === null) throw new Error('Revisa el importe de ' + label);
        return amount;
      };
      const acc: Account = e ? { ...e } : makeAccount({ name: name.trim(), kind, currency });
      acc.name = name.trim();
      if (!e) acc.kind = kind;
      if (institution.trim()) acc.institution = institution.trim();
      else delete acc.institution;
      if (kind === 'credit_card') {
        const c = Number(cutDay);
        const d = Number(dueDay);
        if (!(c >= 1 && c <= 31) || !(d >= 1 && d <= 31)) throw new Error('Día de corte y día límite deben estar entre 1 y 31');
        const lim = optionalAmount(limit, 'límite de crédito');
        if (lim !== undefined && lim <= 0) throw new Error('Indica un límite positivo o deja el campo vacío');
        acc.creditCard = { cutDay: c, dueDay: d, ...(lim ? { creditLimit: lim } : {}), ...(cardRate ? { annualRatePct: cardRate } : {}) };
      }
      if (kind === 'loan') {
        const pr = parseMoney(lPrincipal);
        if (!pr || pr <= 0) throw new Error('Indica el monto original del crédito');
        parseRatePct(lRate);
        const term = Number(lTerm);
        if (!Number.isInteger(term) || term <= 0 || term > 1200) throw new Error('El plazo debe estar entre 1 y 1200 meses');
        acc.loan = { principal: pr, annualRatePct: lRate || '0', termMonths: term, startDate: lStart, ivaOnInterest: lIva };
      }
      const puts: Account[] = [acc];
      if (!e) puts.push(...ensureSystemAccounts(store.ds.accounts, currency).filter((x) => !store.ds.accounts.some((y) => y.id === x.id)));
      const txs: Transaction[] = [];
      const plans: InstallmentPlan[] = [];
      if (!e && kind === 'credit_card') {
        // El saldo al corte se fecha en el corte para que el "pago para no generar intereses" sea
        // correcto desde el primer día; lo cargado después del corte, hoy.
        const cut = lastCutDate(today(), acc.creditCard!.cutDay);
        const st = optionalAmount(cStatement, 'saldo al corte');
        const since = optionalAmount(cSince, 'cargos desde el corte');
        if (st) txs.push(buildOpening({ date: cut, account: acc, amount: st, description: `Saldo al corte · ${acc.name}` }));
        if (since) txs.push(buildOpening({ date: today(), account: acc, amount: since, description: `Cargos posteriores al corte · ${acc.name}` }));
        const msi = optionalAmount(cMsi, 'MSI por facturar');
        if ((msi ?? 0) < 0 || (cMsiMonths && !msi)) throw new Error('Indica el saldo positivo de los MSI pendientes');
        const months = Number(cMsiMonths);
        if (msi && msi > 0) {
          if (!Number.isInteger(months) || months < 1 || months > 48) throw new Error('Indica cuántas mensualidades MSI faltan por facturar');
          if (!st || msi > st) throw new Error('Los MSI pendientes deben estar incluidos en el saldo al corte');
          plans.push({ id: uid('p_'), cardAccountId: acc.id, txId: txs[0]!.id, description: 'MSI en curso al dar de alta', total: msi, months, purchaseDate: addDays(cut, 1), createdAt: nowIso() });
        }
      } else {
        const ob = optionalAmount(opening, 'saldo inicial') ?? (kind === 'loan' && !e ? acc.loan!.principal : null);
        if (!e && ob) txs.push(buildOpening({ date: openingDate, account: acc, amount: ob }));
      }
      await store.apply({ put: { accounts: puts, transactions: txs, installmentPlans: plans } });
      toast(e ? 'Cuenta actualizada' : 'Cuenta creada');
      p.onClose();
      if (!e) go(`cuentas/${acc.id}`);
    } catch (x) {
      setErr((x as Error).message);
    }
  };

  const archive = async () => {
    if (!e) return;
    await attempt(() => store.saveAccount({ ...e, archived: !e.archived }), e.archived ? 'Cuenta restaurada' : 'Cuenta archivada');
    p.onClose();
  };
  const remove = async () => {
    if (!e || !ask(`¿Eliminar "${e.name}"? Solo es posible si no tiene movimientos.`)) return;
    if (await attempt(() => store.deleteAccount(e.id), 'Cuenta eliminada')) {
      p.onClose();
      go('cuentas');
    }
  };

  return (
    <Sheet title={e ? 'Editar cuenta' : 'Nueva cuenta'} onClose={p.onClose} action={{ label: 'Guardar', onClick: save }}>
      {!e && (
        <Field label="Tipo">
          <select class="input" value={kind} onChange={(x) => setKind((x.target as HTMLSelectElement).value as AccountKind)}>
            {KIND_OPTIONS.map((k) => <option value={k}>{KIND_LABEL[k]}</option>)}
          </select>
        </Field>
      )}
      <Field label="Nombre"><Text value={name} onValue={setName} placeholder={kind === 'credit_card' ? 'Ej. Tarjeta Platino' : 'Ej. Cuenta nómina'} maxLength={60} /></Field>
      <Field label="Institución (opcional)"><Text value={institution} onValue={setInstitution} maxLength={60} /></Field>
      {!e && (
        <Field label="Moneda">
          <select class="input" value={currency} onChange={(x) => setCurrency((x.target as HTMLSelectElement).value)}>
            {['MXN', 'USD', 'EUR', 'CAD'].map((c) => <option>{c}</option>)}
          </select>
        </Field>
      )}
      {!e && kind !== 'loan' && kind !== 'credit_card' && (
        <>
          <Field label={isLiability ? 'Saldo que debes hoy' : kind === 'investment' ? 'Efectivo disponible en la cuenta' : 'Saldo actual'} hint={kind === 'investment' ? 'Registra tus instrumentos después en Inversiones.' : 'Se registra como saldo inicial, no como ingreso.'}>
            <Text inputMode="decimal" value={opening} onValue={setOpening} placeholder="0.00" />
          </Field>
          <Field label="Fecha del saldo"><input class="input" type="date" value={openingDate} onInput={(x) => setOpeningDate((x.target as HTMLInputElement).value)} /></Field>
        </>
      )}
      {kind === 'credit_card' && (
        <>
          <div class="grid2">
            <Field label="Día de corte"><Text inputMode="numeric" value={cutDay} onValue={setCutDay} placeholder="Ej. 5" /></Field>
            <Field label="Día límite de pago"><Text inputMode="numeric" value={dueDay} onValue={setDueDay} placeholder="Ej. 25" /></Field>
          </div>
          <Field label="Límite de crédito"><Text inputMode="decimal" value={limit} onValue={setLimit} /></Field>
          <Field label="Tasa anual (informativa, %)"><Text inputMode="decimal" value={cardRate} onValue={setCardRate} /></Field>
          {!e && (
            <>
              <div class="section"><h2>Saldo actual</h2></div>
              <Field label="Saldo al último corte" hint="Lo que dice tu último estado de cuenta, incluidas las compras a meses."><Text inputMode="decimal" value={cStatement} onValue={setCStatement} placeholder="0.00" /></Field>
              <Field label="Cargos desde el corte" hint="Compras posteriores al corte que aún no aparecen en un estado de cuenta."><Text inputMode="decimal" value={cSince} onValue={setCSince} placeholder="0.00" /></Field>
              <div class="grid2">
                <Field label="MSI por facturar"><Text inputMode="decimal" value={cMsi} onValue={setCMsi} placeholder="0.00" /></Field>
                <Field label="Meses restantes"><Text inputMode="numeric" value={cMsiMonths} onValue={setCMsiMonths} placeholder="Ej. 8" /></Field>
              </div>
              <p class="hint">Si tienes compras a meses en curso, indica el saldo que falta por facturar para que no se cuente en tu pago para no generar intereses.</p>
            </>
          )}
        </>
      )}
      {kind === 'loan' && (
        <>
          <Field label="Monto original"><Text inputMode="decimal" value={lPrincipal} onValue={setLPrincipal} /></Field>
          <div class="grid2">
            <Field label="Tasa anual %"><Text inputMode="decimal" value={lRate} onValue={setLRate} /></Field>
            <Field label="Plazo (meses)"><Text inputMode="numeric" value={lTerm} onValue={setLTerm} /></Field>
          </div>
          <Field label="Fecha del primer pago"><input class="input" type="date" value={lStart} onInput={(x) => setLStart((x.target as HTMLInputElement).value)} /></Field>
          <div class="card"><Toggle label="IVA sobre intereses (16 %)" sub="Común en créditos al consumo en México" checked={lIva} onChange={setLIva} /></div>
          {!e && (
            <Field label="Saldo insoluto hoy" hint="Lo que debes actualmente; si es nuevo, el monto original.">
              <Text inputMode="decimal" value={opening} onValue={setOpening} placeholder={lPrincipal || '0.00'} />
            </Field>
          )}
        </>
      )}
      {err && <div class="error-text" role="alert">{err}</div>}
      {e && !e.system && (
        <div class="btn-row" style={{ marginTop: 18 }}>
          <button class="btn" onClick={archive}>{e.archived ? 'Restaurar' : 'Archivar'}</button>
          <button class="btn danger" onClick={remove}>Eliminar</button>
        </div>
      )}
    </Sheet>
  );
}

