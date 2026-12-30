import { useState } from 'preact/hooks';
import { budgetReport, budgetTotals, emergencyCoverage, goalProgress, unbudgetedExpenses } from '../domain/budgets';
import { addMonths, formatDate, formatMonth, monthKey, today } from '../domain/dates';
import { indexById, nowIso, uid } from '../domain/ledger';
import { formatBp, minorToInput, parseMoney } from '../domain/money';
import {
  amortizationSchedule,
  borrowingCapacity,
  compoundProjection,
  defaultScenarios,
  parseRatePct,
  realValue,
  scheduleTotals,
} from '../domain/planning';
import { averageMonthlyExpense, averageMonthlyIncome, flows, byRoot, monthFlows, spendingPatterns } from '../domain/reports';
import type { Budget, Goal } from '../domain/types';
import { store } from '../state/store';
import { accountSymbol, Badge } from './Symbols';
import { categories, categoryLabel } from './helpers';
import { moneyText, attempt, Bar, Empty, Field, go, Icon, Money, Section, Seg, Sheet, Text, toast, TopBar } from './kit';

// ---------- Presupuestos ----------

export function Budgets() {
  const ds = store.ds;
  const t = today();
  const [month, setMonth] = useState(monthKey(t));
  const [edit, setEdit] = useState<Budget | 'new' | null>(null);
  const asOf = month === monthKey(t) ? t : month < monthKey(t) ? `${month}-31` : `${month}-01`;
  const lines = budgetReport(ds, month, asOf > t ? t : asOf);
  const tot = budgetTotals(lines);
  const byId = indexById(ds.accounts);
  const unbudgeted = unbudgetedExpenses(ds, month, t);
  const prev = monthKey(addMonths(`${month}-01`, -1));
  const next = monthKey(addMonths(`${month}-01`, 1));
  return (
    <div class="page">
      <TopBar title="Presupuestos" back="mas" right={<button class="btn small accent" onClick={() => setEdit('new')}>Agregar</button>} />
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '0 0 12px' }}>
        <button class="icon-btn" aria-label="Mes anterior" onClick={() => setMonth(prev)}><span style={{ transform: 'rotate(180deg)', display: 'grid' }}><Icon.chev /></span></button>
        <strong style={{ textTransform: 'capitalize' }}>{formatMonth(month)}</strong>
        <button class="icon-btn" aria-label="Mes siguiente" onClick={() => setMonth(next)}><Icon.chev /></button>
      </div>
      {!lines.length ? (
        <Empty title="Sin presupuestos" text="Define un monto mensual por categoría. Caudal proyecta el cierre del mes y te avisa si vas a excederlo." action={<button class="btn accent" onClick={() => setEdit('new')}>Crear presupuesto</button>} />
      ) : (
        <>
          <div class="card pad hero budget-total">
            <div class="budget-totals">
              <div><div class="eyebrow">Gastado</div><div class="display" style={{ fontSize: 30 }}><Money v={tot.spent} /></div></div>
              <div style={{ textAlign: 'right' }}><div class="muted" style={{ fontSize: 13 }}>de <Money v={tot.budget} /></div><div class={`num ${tot.projected > tot.budget ? 'warn' : 'soft'}`} style={{ fontSize: 13 }}>Proyección <Money v={tot.projected} /></div></div>
            </div>
            <div style={{ marginTop: 12 }}><Bar label="Presupuesto mensual" value={tot.spent} max={tot.budget} tone={tot.spent > tot.budget ? 'neg' : tot.projected > tot.budget ? 'warn' : 'accent'} /></div>
          </div>
          <div class="card" style={{ marginTop: 12 }}>
            {lines.map((l) => (
              <button class="row" style={{ display: 'block' }} onClick={() => setEdit(l.budget)}>
                <div class="budget-line">
                  <Badge name={accountSymbol(l.category, byId)} />
                  <span class="title">{categoryLabel(l.category, byId)}</span>
                  <span class="num"><Money v={l.spent} /> <span class="muted">/ <Money v={l.budget.amount} /></span></span>
                </div>
                <div style={{ margin: '8px 0 6px' }}><Bar label={l.category.name} value={l.spent} max={l.budget.amount} tone={l.state === 'over' ? 'neg' : l.state === 'risk' || l.state === 'watch' ? 'warn' : 'accent'} /></div>
                <div class="subtitle" style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span class={l.state === 'over' ? 'neg' : l.state === 'risk' ? 'warn' : ''}>
                    {l.state === 'over' ? `Excedido por ${moneyText(-l.remaining)}` : l.state === 'risk' ? `Al ritmo actual cerrarías en ${moneyText(l.projected)}` : `Disponible ${moneyText(l.remaining)}`}
                  </span>
                  <span>{formatBp(l.usedBp, 0)}</span>
                </div>
              </button>
            ))}
          </div>
          {unbudgeted.length > 0 && (
            <Section title="Gasto sin presupuesto">
              <div class="card">
                {unbudgeted.slice(0, 6).map((c) => (
                  <div class="kv"><span class="k">{byId.get(c.rootId)?.name}</span><Money v={c.amount} /></div>
                ))}
              </div>
            </Section>
          )}
        </>
      )}
      {edit && <BudgetForm edit={edit === 'new' ? undefined : edit} month={month} onClose={() => setEdit(null)} />}
    </div>
  );
}

function BudgetForm(p: { edit?: Budget; month: string; onClose: () => void }) {
  const ds = store.ds;
  const byId = indexById(ds.accounts);
  const cats = categories(ds, 'expense', false);
  const avg = averageMonthlyExpense(ds, today(), 3);
  const [cat, setCat] = useState(p.edit?.categoryId ?? cats.find((c) => !c.parentId && !ds.budgets.some((b) => b.categoryId === c.id))?.id);
  const [amount, setAmount] = useState(p.edit ? minorToInput(p.edit.amount) : '');
  const [scope, setScope] = useState<'base' | 'month'>(p.edit?.month ? 'month' : 'base');
  const hist = cat ? [1, 2, 3].map((i) => byRoot(monthFlows(ds, monthKey(addMonths(`${p.month}-01`, -i))).expenseByCategory).find((c) => c.rootId === cat)?.amount ?? 0) : [];
  const save = async () => {
    const amt = parseMoney(amount);
    if (!cat || !amt || amt <= 0) return toast('Elige categoría y monto');
    // cambiar de "todos los meses" a "solo este mes" crea una excepción; no reemplaza la base
    const sameScope = p.edit && !!p.edit.month === (scope === 'month');
    const b: Budget = { id: sameScope ? p.edit!.id : uid('b_'), categoryId: cat, amount: amt, createdAt: p.edit?.createdAt ?? nowIso(), ...(scope === 'month' ? { month: p.month } : {}) };
    if (await attempt(() => store.saveBudget(b), 'Presupuesto guardado')) p.onClose();
  };
  return (
    <Sheet title={p.edit ? 'Editar presupuesto' : 'Nuevo presupuesto'} onClose={p.onClose} action={{ label: 'Guardar', onClick: save }}>
      <Field label="Categoría">
        <select class="input" value={cat} onChange={(e) => setCat((e.target as HTMLSelectElement).value)} disabled={!!p.edit}>
          {cats.map((c) => <option value={c.id}>{categoryLabel(c, byId)}</option>)}
        </select>
      </Field>
      <Field label="Monto mensual" hint={hist.some((x) => x) ? `Últimos 3 meses: ${hist.map((x) => moneyText(x, 'MXN', { compact: true })).join(' · ')}` : `Gasto mensual promedio total: ${moneyText(avg.total)}`}>
        <Text inputMode="decimal" value={amount} onValue={setAmount} />
      </Field>
      <Seg value={scope} onChange={setScope} options={[['base', 'Todos los meses'], ['month', `Solo ${formatMonth(p.month).split(' ')[0]}`]]} />
      <p class="hint">Un presupuesto de categoría incluye sus subcategorías.</p>
      {p.edit && <button class="btn danger block" style={{ marginTop: 16 }} onClick={async () => { if (await attempt(() => store.deleteBudget(p.edit!.id), 'Presupuesto eliminado')) p.onClose(); }}>Eliminar</button>}
    </Sheet>
  );
}

// ---------- Metas ----------

export function Goals() {
  const ds = store.ds;
  const t = today();
  const [edit, setEdit] = useState<Goal | 'new' | null>(null);
  const cov = emergencyCoverage(ds, t);
  const goals = ds.goals.filter((g) => !g.archived);
  return (
    <div class="page">
      <TopBar title="Metas y ahorro" back="mas" right={<button class="btn small accent" onClick={() => setEdit('new')}>Agregar</button>} />
      <div class="card pad">
        <div class="eyebrow">Cobertura de emergencia</div>
        <div class="display" style={{ fontSize: 30, margin: '6px 0' }}>{cov.months === null ? '—' : `${cov.months.toLocaleString('es-MX')} meses`}</div>
        <div class="muted" style={{ fontSize: 14 }}>Liquidez <Money v={cov.liquid} /> ÷ gasto esencial mensual <Money v={cov.monthlyExpense} /> (promedio de 3 meses).</div>
      </div>
      {!goals.length && <Empty title="Sin metas" text="Crea un fondo de emergencia o una meta de ahorro ligada a tus cuentas." />}
      {goals.map((g) => {
        const gp = goalProgress(ds, g, t);
        return (
          <button class="card pad" style={{ display: 'block', width: '100%', textAlign: 'left', marginTop: 12 }} onClick={() => setEdit(g)}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
              <strong>{g.name}</strong>
              {gp.onTrack !== null && <span class={`pill ${gp.onTrack ? 'pos' : 'warn'}`}>{gp.onTrack ? 'En camino' : 'Atrasada'}</span>}
            </div>
            <div style={{ margin: '10px 0 8px' }}><Bar label={gp.goal.name} value={gp.current} max={gp.target} tone={gp.current >= gp.target ? 'pos' : 'accent'} /></div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
              <span><Money v={gp.current} /> <span class="muted">de <Money v={gp.target} /></span></span>
              <span class="num">{formatBp(gp.progressBp, 0)}</span>
            </div>
            <div class="muted" style={{ fontSize: 13, marginTop: 8 }}>
              {g.kind === 'emergency' && `${g.months ?? 6} meses de gasto esencial. `}
              {gp.monthsLeft !== null && g.targetDate && `Fecha meta ${formatDate(g.targetDate)} · `}
              {gp.requiredMonthly !== null && gp.requiredMonthly > 0 && `Necesitas ${moneyText(gp.requiredMonthly)} al mes. `}
              {gp.projectedMonths !== null && gp.projectedMonths > 0 && `Con tu aportación la alcanzas en ${gp.projectedMonths} meses.`}
            </div>
            {gp.sharedAccounts.length > 0 && <div class="warn" style={{ fontSize: 12.5, marginTop: 6 }}>Comparte cuentas con otra meta: el avance puede contarse dos veces.</div>}
          </button>
        );
      })}
      {edit && <GoalForm edit={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function GoalForm(p: { edit?: Goal; onClose: () => void }) {
  const ds = store.ds;
  const accs = ds.accounts.filter((a) => !a.system && !a.archived && ['cash', 'checking', 'savings', 'investment'].includes(a.kind));
  const e = p.edit;
  const [kind, setKind] = useState<Goal['kind']>(e?.kind ?? 'savings');
  const [name, setName] = useState(e?.name ?? '');
  const [target, setTarget] = useState(e ? minorToInput(e.target) : '');
  const [months, setMonths] = useState(String(e?.months ?? 6));
  const [date, setDate] = useState(e?.targetDate ?? '');
  const [monthly, setMonthly] = useState(e?.monthlyContribution ? minorToInput(e.monthlyContribution) : '');
  const [rate, setRate] = useState(e?.expectedAnnualReturnPct ?? '');
  const [linked, setLinked] = useState<string[]>(e?.accountIds ?? []);
  const save = async () => {
    try {
      if (!name.trim()) throw new Error('Ponle nombre a la meta');
      parseRatePct(rate);
      const tgt = kind === 'emergency' ? 0 : parseMoney(target);
      if (kind !== 'emergency' && (!tgt || tgt <= 0)) throw new Error('Indica el monto objetivo');
      const contribution = monthly ? parseMoney(monthly) : 0;
      if (contribution === null || contribution < 0) throw new Error('Revisa la aportación mensual');
      const g: Goal = {
        id: e?.id ?? uid('g_'),
        name: name.trim(),
        kind,
        target: tgt ?? 0,
        accountIds: linked,
        createdAt: e?.createdAt ?? nowIso(),
        ...(date ? { targetDate: date } : {}),
        ...(monthly ? { monthlyContribution: contribution } : {}),
        ...(rate ? { expectedAnnualReturnPct: rate } : {}),
        ...(kind === 'emergency' ? { months: Math.max(1, Number(months) || 6) } : {}),
      };
      await store.saveGoal(g);
      toast('Meta guardada');
      p.onClose();
    } catch (x) {
      toast((x as Error).message);
    }
  };
  return (
    <Sheet title={e ? 'Editar meta' : 'Nueva meta'} onClose={p.onClose} action={{ label: 'Guardar', onClick: save }}>
      <Seg value={kind} onChange={setKind} options={[['emergency', 'Emergencia'], ['savings', 'Ahorro'], ['purchase', 'Compra']]} />
      <Field label="Nombre"><Text value={name} onValue={setName} placeholder={kind === 'emergency' ? 'Fondo de emergencia' : 'Ej. Enganche'} /></Field>
      {kind === 'emergency' ? (
        <Field label="Meses de gasto esencial a cubrir" hint="El objetivo se recalcula con tu gasto esencial promedio."><Text inputMode="numeric" value={months} onValue={setMonths} /></Field>
      ) : (
        <Field label="Monto objetivo"><Text inputMode="decimal" value={target} onValue={setTarget} /></Field>
      )}
      <Field label="Fecha meta (opcional)"><input class="input" type="date" value={date} onInput={(x) => setDate((x.target as HTMLInputElement).value)} /></Field>
      <div class="grid2">
        <Field label="Aportación mensual"><Text inputMode="decimal" value={monthly} onValue={setMonthly} /></Field>
        <Field label="Rendimiento anual %"><Text inputMode="decimal" value={rate} onValue={setRate} placeholder="0" /></Field>
      </div>
      <div class="section"><h2>Cuentas que cuentan para esta meta</h2></div>
      <div class="chips" style={{ flexWrap: 'wrap' }}>
        {accs.map((a) => (
          <button class="chip" aria-pressed={linked.includes(a.id)} onClick={() => setLinked((l) => (l.includes(a.id) ? l.filter((x) => x !== a.id) : [...l, a.id]))}>{a.name}</button>
        ))}
      </div>
      {e && <button class="btn danger block" style={{ marginTop: 16 }} onClick={async () => { if (await attempt(() => store.deleteGoal(e.id), 'Meta eliminada')) p.onClose(); }}>Eliminar meta</button>}
    </Sheet>
  );
}

// ---------- Planeación ----------

export function Planning() {
  const [tool, setTool] = useState<'compound' | 'loan' | 'capacity'>('compound');
  return (
    <div class="page">
      <TopBar title="Planeación" back="mas" />
      <Seg value={tool} onChange={setTool} options={[['compound', 'Inversión'], ['loan', 'Crédito'], ['capacity', 'Capacidad']]} />
      {tool === 'compound' && <CompoundTool />}
      {tool === 'loan' && <LoanTool />}
      {tool === 'capacity' && <CapacityTool />}
      <p class="hint">Simulaciones con supuestos que tú defines; no son recomendaciones ni garantizan rendimientos.</p>
    </div>
  );
}

function num(s: string): number {
  const n = Number(s.trim().replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

function CompoundTool() {
  const [initial, setInitial] = useState('100000');
  const [monthly, setMonthly] = useState('5000');
  const [rate, setRate] = useState('9');
  const [years, setYears] = useState('10');
  const [infl, setInfl] = useState('4');
  const months = Math.max(1, Math.min(600, Math.round(num(years) * 12)));
  const ini = parseMoney(initial) ?? 0;
  const mon = parseMoney(monthly) ?? 0;
  const scenarios = () => defaultScenarios(num(rate)).map((s) => ({ s, last: compoundProjection({ initial: ini, monthly: mon, annualRatePct: s.annualRatePct, months }).at(-1)! }));
  let scen: ReturnType<typeof scenarios> = [];
  try { scen = scenarios(); } catch { /* Se muestra el aviso sin perder los campos. */ }
  const base = scen[1]?.last;
  return (
    <>
      <div class="grid2">
        <Field label="Monto inicial"><Text inputMode="decimal" value={initial} onValue={setInitial} /></Field>
        <Field label="Aportación mensual"><Text inputMode="decimal" value={monthly} onValue={setMonthly} /></Field>
        <Field label="Rendimiento anual %"><Text inputMode="decimal" value={rate} onValue={setRate} /></Field>
        <Field label="Años"><Text inputMode="decimal" value={years} onValue={setYears} /></Field>
      </div>
      <Field label="Inflación anual % (para valor real)"><Text inputMode="decimal" value={infl} onValue={setInfl} /></Field>
      {!base ? <p class="error-text" role="alert">La proyección está fuera de rango. Revisa el monto, la tasa y los años.</p> : <>
      <div class="card pad">
        <div class="eyebrow">Valor estimado en {years} años</div>
        <div class="display" style={{ fontSize: 32, margin: '6px 0' }}>{moneyText(base.value)}</div>
        <div class="muted" style={{ fontSize: 14 }}>Aportado {moneyText(base.contributed)} · rendimiento {moneyText(base.growth)}</div>
        <div class="muted" style={{ fontSize: 14 }}>En pesos de hoy: {moneyText(realValue(base.value, num(infl), months))}</div>
      </div>
      <div class="card" style={{ marginTop: 12 }}>
        {scen.map(({ s, last }) => (
          <div class="kv"><span class="k">{s.label} · {s.annualRatePct.toLocaleString('es-MX')} %</span><span class="num">{moneyText(last.value)}</span></div>
        ))}
      </div>
      </>}
    </>
  );
}

function LoanTool() {
  const [amount, setAmount] = useState('250000');
  const [rate, setRate] = useState('14');
  const [months, setMonths] = useState('48');
  const [extra, setExtra] = useState('0');
  const [iva, setIva] = useState(true);
  let rows: ReturnType<typeof amortizationSchedule> = [];
  let base: ReturnType<typeof amortizationSchedule> = [];
  let err = '';
  try {
    const P = parseMoney(amount) ?? 0;
    const n = Math.max(1, Math.round(num(months)));
    if (P > 0) {
      base = amortizationSchedule(P, num(rate), n, { ivaOnInterest: iva });
      rows = amortizationSchedule(P, num(rate), n, { ivaOnInterest: iva, extraMonthly: parseMoney(extra) ?? 0 });
    }
  } catch (e) {
    err = (e as Error).message;
  }
  const tb = scheduleTotals(base);
  const tr = scheduleTotals(rows);
  return (
    <>
      <div class="grid2">
        <Field label="Monto del crédito"><Text inputMode="decimal" value={amount} onValue={setAmount} /></Field>
        <Field label="Tasa anual %"><Text inputMode="decimal" value={rate} onValue={setRate} /></Field>
        <Field label="Plazo (meses)"><Text inputMode="numeric" value={months} onValue={setMonths} /></Field>
        <Field label="Abono extra mensual"><Text inputMode="decimal" value={extra} onValue={setExtra} /></Field>
      </div>
      <Seg value={iva ? 'y' : 'n'} onChange={(v) => setIva(v === 'y')} options={[['y', 'Con IVA sobre intereses'], ['n', 'Sin IVA']]} />
      {err && <div class="error-text">{err}</div>}
      {rows.length > 0 && (
        <>
          <div class="card" style={{ marginTop: 12 }}>
            <div class="kv"><span class="k">Pago mensual{iva ? ' (incluye IVA)' : ''}</span><strong class="num">{moneyText(base[0]?.payment ?? 0)}</strong></div>
            <div class="kv"><span class="k">Intereses totales{iva ? ' + IVA' : ''}</span><span class="num">{moneyText(tr.interest + tr.iva)}</span></div>
            <div class="kv"><span class="k">Total pagado</span><span class="num">{moneyText(tr.paid)}</span></div>
            {(parseMoney(extra) ?? 0) > 0 && (
              <div class="kv"><span class="k">Con abono extra</span><span class="pos num">{tb.months - tr.months} meses menos · ahorras {moneyText(tb.interest + tb.iva - tr.interest - tr.iva)}</span></div>
            )}
          </div>
          <div class="card" style={{ marginTop: 12, maxHeight: 320, overflowY: 'auto' }}>
            <table class="table">
              <thead><tr><th>#</th><th>Pago</th><th>Interés</th><th>Capital</th><th>Saldo</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr><td>{r.n}</td><td class="num">{moneyText(r.payment, 'MXN', { compact: true })}</td><td class="num">{moneyText(r.interest + r.iva, 'MXN', { compact: true })}</td><td class="num">{moneyText(r.principal, 'MXN', { compact: true })}</td><td class="num">{moneyText(r.balance, 'MXN', { compact: true })}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

function CapacityTool() {
  const ds = store.ds;
  const t = today();
  const avgIncome = averageMonthlyIncome(ds, t);
  const [income, setIncome] = useState(!ds.settings.hideAmounts && avgIncome ? minorToInput(avgIncome) : '');
  const [debts, setDebts] = useState('0');
  const [pct, setPct] = useState('30');
  const [rate, setRate] = useState('12');
  const [months, setMonths] = useState('60');
  const cap = borrowingCapacity({ monthlyIncome: parseMoney(income) ?? 0, currentDebtPayments: parseMoney(debts) ?? 0, maxDebtServicePct: num(pct), annualRatePct: num(rate), months: Math.max(1, Math.round(num(months))) });
  return (
    <>
      <Field label="Ingreso mensual neto" hint={avgIncome ? `Tu promedio de los últimos 3 meses: ${moneyText(avgIncome)}` : undefined}><Text inputMode="decimal" value={income} onValue={setIncome} /></Field>
      <div class="grid2">
        <Field label="Pagos de deuda actuales"><Text inputMode="decimal" value={debts} onValue={setDebts} /></Field>
        <Field label="Tope de servicio de deuda %"><Text inputMode="decimal" value={pct} onValue={setPct} /></Field>
        <Field label="Tasa anual %"><Text inputMode="decimal" value={rate} onValue={setRate} /></Field>
        <Field label="Plazo (meses)"><Text inputMode="numeric" value={months} onValue={setMonths} /></Field>
      </div>
      <div class="card pad">
        <div class="eyebrow">Pago mensual máximo</div>
        <div class="display" style={{ fontSize: 28, margin: '6px 0' }}>{moneyText(cap.maxPayment)}</div>
        <div class="muted">Equivale a un crédito de hasta <strong>{moneyText(cap.maxPrincipal)}</strong> con esa tasa y plazo (sin IVA ni comisiones).</div>
      </div>
    </>
  );
}

// ---------- Análisis ----------

export function Insights() {
  const ds = store.ds;
  const t = today();
  const p = spendingPatterns(ds, t);
  const byId = indexById(ds.accounts);
  const days = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const maxDay = Math.max(1, ...p.byWeekday);
  const cur = flows(ds, monthKey(t) + '-01', t);
  const prev = monthFlows(ds, monthKey(addMonths(t, -1)));
  const roots = byRoot(cur.expenseByCategory);
  const prevRoots = byRoot(prev.expenseByCategory);
  return (
    <div class="page">
      <TopBar title="Análisis" back="mas" />
      {!ds.transactions.length && <Empty title="Aún sin datos" text="Registra movimientos para ver tendencias." />}
      <Section title={`Gasto por categoría · ${formatMonth(monthKey(t)).split(' ')[0]}`}>
        <div class="card">
          {roots.slice(0, 10).map((c) => {
            const before = prevRoots.find((x) => x.rootId === c.rootId)?.amount ?? 0;
            const d = c.amount - before;
            return (
              <div class="row" style={{ display: 'block' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{byId.get(c.rootId)?.name}</span><Money v={c.amount} /></div>
                <div style={{ margin: '6px 0 4px' }}><Bar label={byId.get(c.rootId)?.name} value={c.amount} max={roots[0]!.amount} /></div>
                <div class="subtitle">{before ? `${d >= 0 ? '+' : '−'}${moneyText(Math.abs(d))} vs mes anterior` : 'Sin gasto el mes anterior'}</div>
              </div>
            );
          })}
          {!roots.length && <div class="row"><span class="muted">Sin gastos este mes.</span></div>}
        </div>
      </Section>
      {p.anomalies.length > 0 && (
        <Section title="Fuera de lo habitual">
          <div class="card">
            {p.anomalies.map((a) => (
              <div class="kv"><span class="k">{byId.get(a.accountId)?.name}</span><span class="warn num">{moneyText(a.current)} vs promedio {moneyText(a.average)}</span></div>
            ))}
          </div>
        </Section>
      )}
      <Section title="Gasto por día de la semana (3 meses)">
        <div class="card pad" style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: 140 }}>
          {p.byWeekday.map((v, i) => (
            <div style={{ flex: 1, textAlign: 'center' }}>
              <div style={{ height: `${(v / maxDay) * 90}px`, background: 'var(--chart-2)', borderRadius: 6, minHeight: 2 }} />
              <div class="muted" style={{ fontSize: 11, marginTop: 6 }}>{days[i]}</div>
            </div>
          ))}
        </div>
      </Section>
      <Section title="Dónde más gastas (3 meses)">
        <div class="card">
          {p.topPayees.map((x) => (
            <div class="kv"><span class="k">{x.description} <span class="muted">· {x.count}×</span></span><Money v={x.total} /></div>
          ))}
        </div>
      </Section>
    </div>
  );
}

export function goBack() {
  go('mas');
}
