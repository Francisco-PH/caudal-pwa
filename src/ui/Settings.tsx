import { useEffect, useState } from 'preact/hooks';
import { addDays, formatDate, isISODate, today } from '../domain/dates';
import { indexById, makeAccount, nowIso, uid } from '../domain/ledger';
import { checkIntegrity, parseBackup } from '../domain/integrity';
import { decryptBackup, encryptBackup, importStatementCsv, isEncryptedBackup, toBackup, transactionsToCsv } from '../domain/io';
import { parseScaled, PRICE_SCALE } from '../domain/money';
import { FREQ_LABEL, upcoming } from '../domain/recurring';
import type { Account, Frequency, Recurring } from '../domain/types';
import { store } from '../state/store';
import { balanceAccounts, categories, payingAccounts, categoryLabel, txSummary } from './helpers';
import { ask, attempt, moneyText, Empty, Field, go, Icon, Section, Seg, Sheet, Text, toast, Toggle, TopBar } from './kit';
import { Badge, destinations } from './Symbols';
import { Installation } from './Installation';
import { hashPin } from './Lock';

export function More() {
  const groups = [
    { title: 'Finanzas', items: destinations.slice(0, 4) },
    { title: 'Organización', items: destinations.slice(4, 7) },
    { title: 'Preferencias', items: destinations.slice(7) },
  ];
  return (
    <div class="page more-page">
      <TopBar title="Más" />
      {groups.map(group => (
        <Section title={group.title}>
          <div class="card">
            {group.items.map(({ path, name, hint, icon }) => (
              <button key={path} class="row" onClick={() => go(path)}>
                <Badge name={icon} />
                <div class="main"><div class="title">{name}</div><div class="subtitle">{hint}</div></div>
                <span class="chev"><Icon.chev /></span>
              </button>
            ))}
          </div>
        </Section>
      ))}
      <p class="hint" style={{ textAlign: 'center', marginTop: 24 }}>Caudal 0.3.0 · tus datos viven solo en este dispositivo</p>
    </div>
  );
}

// ---------- Recurrentes ----------

export function RecurringScreen() {
  const ds = store.ds;
  const byId = indexById(ds.accounts);
  const [creating, setCreating] = useState(false);
  return (
    <div class="page">
      <TopBar title="Recurrentes" back="mas" right={<button class="btn small accent" onClick={() => setCreating(true)}>Agregar</button>} />
      {!ds.recurring.length && <Empty title="Sin recurrentes" text="Crea plantillas a partir de un movimiento existente: Caudal te recordará registrarlas en su fecha." />}
      <div class="card">
        {ds.recurring.map((r) => {
          const s = txSummary({ ...r.template, id: '', date: r.nextDate, createdAt: '', updatedAt: '' }, byId);
          return (
            <div class="row recurring-row">
              <div class="main">
                <div class="title">{r.name}</div>
                <div class="subtitle">{FREQ_LABEL[r.frequency]} · próximo {formatDate(r.nextDate)}{r.active ? '' : ' · pausado'}</div>
              </div>
              <div class="end">
                <div class="a num">{moneyText(s.amount, s.currency)}</div>
                <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                  <button class="btn small" onClick={() => attempt(() => store.saveRecurring({ ...r, active: !r.active }))}>{r.active ? 'Pausar' : 'Activar'}</button>
                  <button class="btn small" onClick={() => attempt(() => store.skipRecurring(r), 'Ocurrencia omitida')}>Omitir</button>
                  <button class="btn small danger" aria-label={`Eliminar ${r.name}`} onClick={() => ask('¿Eliminar plantilla?') && attempt(() => store.deleteRecurring(r.id))}>×</button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <p class="hint">Las ocurrencias vencidas aparecen en Inicio para registrarlas con un toque. Caudal no registra nada sin tu confirmación.</p>
      {creating && <RecurringForm onClose={() => setCreating(false)} />}
    </div>
  );
}

function RecurringForm(p: { onClose: () => void }) {
  const ds = store.ds;
  const byId = indexById(ds.accounts);
  const candidates = [...ds.transactions]
    .filter((t) => ['expense', 'income', 'transfer', 'card_payment'].includes(t.kind))
    .sort((a, b) => b.date.localeCompare(a.date))
    .filter((t, i, arr) => arr.findIndex((x) => x.description === t.description) === i)
    .slice(0, 40);
  const [txId, setTxId] = useState(candidates[0]?.id);
  const [freq, setFreq] = useState<Frequency>('monthly');
  const [next, setNext] = useState(addDays(today(), 1));
  const save = async () => {
    const t = ds.transactions.find((x) => x.id === txId);
    if (!t) return toast('Elige un movimiento base');
    const r: Recurring = {
      id: uid('r_'),
      name: t.description,
      frequency: freq,
      nextDate: next,
      anchorDay: Number(next.slice(8, 10)),
      active: true,
      template: { description: t.description, kind: t.kind, postings: t.postings.map((x) => ({ ...x })), ...(t.paymentMethod ? { paymentMethod: t.paymentMethod } : {}) },
      createdAt: nowIso(),
    };
    if (await attempt(() => store.saveRecurring(r), 'Recurrente creado')) p.onClose();
  };
  const preview = txId && isISODate(next) ? upcoming({ id: '', name: '', frequency: freq, nextDate: next, active: true, template: { description: '', kind: 'expense', postings: [] }, createdAt: '' }, next, 70) : [];
  return (
    <Sheet title="Nuevo recurrente" onClose={p.onClose} action={{ label: 'Crear', onClick: save, disabled: !candidates.length || !isISODate(next) }}>
      {!candidates.length && <p class="muted">Primero registra el movimiento una vez; luego conviértelo en recurrente.</p>}
      <Field label="Basado en">
        <select class="input" value={txId} onChange={(e) => setTxId((e.target as HTMLSelectElement).value)}>
          {candidates.map((t) => {
            const s = txSummary(t, byId);
            return <option value={t.id}>{t.description} · {moneyText(s.amount, s.currency)}</option>;
          })}
        </select>
      </Field>
      <Field label="Frecuencia">
        <select class="input" value={freq} onChange={(e) => setFreq((e.target as HTMLSelectElement).value as Frequency)}>
          {(Object.keys(FREQ_LABEL) as Frequency[]).map((f) => <option value={f}>{FREQ_LABEL[f]}</option>)}
        </select>
      </Field>
      <Field label="Próxima fecha"><input class="input" type="date" value={next} onInput={(e) => setNext((e.target as HTMLInputElement).value)} /></Field>
      {preview.length > 0 && <p class="hint">Siguientes: {preview.slice(0, 4).map((d) => formatDate(d)).join(', ')}</p>}
    </Sheet>
  );
}

// ---------- Categorías ----------

export function Categories() {
  const ds = store.ds;
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [edit, setEdit] = useState<Account | 'new' | null>(null);
  const byId = indexById(ds.accounts);
  const list = categories(ds, kind, false);
  return (
    <div class="page">
      <TopBar title="Categorías" back="mas" right={<button class="btn small accent" onClick={() => setEdit('new')}>Agregar</button>} />
      <Seg value={kind} onChange={setKind} options={[['expense', 'Gastos'], ['income', 'Ingresos']]} />
      <div class="card" style={{ marginTop: 12 }}>
        {list.map((c) => (
          <button class="row" onClick={() => setEdit(c)} style={c.parentId ? { paddingLeft: 36 } : undefined}>
            <div class="main">
              <div class="title">{c.parentId ? c.name : categoryLabel(c, byId)}</div>
              {kind === 'expense' && <div class="subtitle">{c.nature === 'fixed' ? 'Fijo' : 'Variable'}{c.essential ? ' · esencial' : ''}</div>}
            </div>
            <span class="chev"><Icon.chev /></span>
          </button>
        ))}
      </div>
      {edit && <CategoryForm kind={kind} edit={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function CategoryForm(p: { kind: 'expense' | 'income'; edit?: Account; onClose: () => void }) {
  const ds = store.ds;
  const e = p.edit;
  const [name, setName] = useState(e?.name ?? '');
  const [parent, setParent] = useState(e?.parentId ?? '');
  const [nature, setNature] = useState<'fixed' | 'variable'>(e?.nature ?? 'variable');
  const [essential, setEssential] = useState(e?.essential ?? false);
  const roots = categories(ds, p.kind, false).filter((c) => !c.parentId && c.id !== e?.id);
  const save = async () => {
    if (!name.trim()) return toast('Ponle nombre');
    const a: Account = e ? { ...e } : makeAccount({ name: name.trim(), kind: p.kind });
    a.name = name.trim();
    if (parent) a.parentId = parent;
    else delete a.parentId;
    if (p.kind === 'expense') {
      a.nature = nature;
      a.essential = essential;
    }
    if (await attempt(() => store.saveAccount(a), 'Categoría guardada')) p.onClose();
  };
  return (
    <Sheet title={e ? 'Editar categoría' : 'Nueva categoría'} onClose={p.onClose} action={{ label: 'Guardar', onClick: save }}>
      <Field label="Nombre"><Text value={name} onValue={setName} maxLength={40} /></Field>
      <Field label="Dentro de (opcional)">
        <select class="input" value={parent} onChange={(x) => setParent((x.target as HTMLSelectElement).value)}>
          <option value="">— Categoría principal —</option>
          {roots.map((r) => <option value={r.id}>{r.name}</option>)}
        </select>
      </Field>
      {p.kind === 'expense' && (
        <>
          <Seg value={nature} onChange={setNature} options={[['variable', 'Variable'], ['fixed', 'Fijo']]} />
          <div class="card" style={{ marginTop: 12 }}><Toggle label="Gasto esencial" sub="Cuenta para calcular tu fondo de emergencia" checked={essential} onChange={setEssential} /></div>
        </>
      )}
      {e && (
        <div class="btn-row" style={{ marginTop: 16 }}>
          <button class="btn" onClick={async () => { if (await attempt(() => store.saveAccount({ ...e, archived: true }), 'Categoría archivada')) p.onClose(); }}>Archivar</button>
          <button class="btn danger" onClick={async () => { if (ask('¿Eliminar? Solo si no tiene movimientos.') && (await attempt(() => store.deleteAccount(e.id), 'Eliminada'))) p.onClose(); }}>Eliminar</button>
        </div>
      )}
    </Sheet>
  );
}

// ---------- Ajustes ----------

async function shareOrDownload(name: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const file = new File([blob], name, { type: mime });
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return true;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return false;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return true;
}

function readFile(): Promise<string | null> {
  return new Promise((res) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,.csv,application/json,text/csv,text/plain';
    input.oncancel = () => res(null);
    input.onchange = async () => {
      try { res(input.files?.[0] ? await input.files[0].text() : null); }
      catch { toast('No se pudo leer el archivo. Vuelve a elegirlo.'); res(null); }
    };
    input.click();
  });
}

export function SettingsScreen(p: { backup?: boolean }) {
  useEffect(() => {
    if (p.backup) document.getElementById('backup')?.scrollIntoView?.({ block: 'start' });
  }, [p.backup]);
  const ds = store.ds;
  const s = ds.settings;
  const st = store.status;
  const [snaps, setSnaps] = useState<{ id: string; reason: string; counts: number }[]>([]);
  const [sheet, setSheet] = useState<'encrypt' | 'decrypt' | 'pin' | 'csv' | 'fx' | null>(null);
  const [pending, setPending] = useState<Record<string, unknown> | null>(null);
  useEffect(() => {
    void store.listSnapshots().then(setSnaps);
  }, [ds]);
  const issues = checkIntegrity(ds);
  const stamp = today();
  const exportJson = async () => {
    if (await shareOrDownload(`caudal-respaldo-${stamp}.json`, JSON.stringify(toBackup(ds), null, 1), 'application/json')) await store.saveSettings({ lastBackupAt: nowIso() });
  };
  const importJson = async () => {
    const text = await readFile();
    if (!text) return;
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return toast('El archivo no es JSON válido');
    }
    if (isEncryptedBackup(raw)) {
      setPending(raw as Record<string, unknown>);
      setSheet('decrypt');
      return;
    }
    await restore(raw);
  };
  const restore = async (raw: unknown) => {
    try {
      const next = parseBackup(raw);
      if (!ask(`Se reemplazarán tus datos actuales por el respaldo (${next.transactions.length} movimientos). Antes se guarda una instantánea para poder volver. ¿Continuar?`)) return;
      await store.replaceAll(next, 'importar respaldo');
      toast('Respaldo restaurado');
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const days = s.lastBackupAt ? Math.floor((Date.now() - Date.parse(s.lastBackupAt)) / 86400000) : null;
  const fmtBytes = (n?: number) => (n === undefined ? '—' : n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${(n / 1e6).toFixed(1)} MB`);
  return (
    <div class="page">
      <TopBar title="Ajustes" back="mas" />
      {st.storageKind === 'memory' && <div class="banner"><span>⚠︎</span><span>Este navegador no permite guardar datos aquí: los cambios se perderán al cerrar. Abre Caudal desde Safari e instálala en tu pantalla de inicio.</span></div>}
      <Section title="Apariencia y privacidad">
        <div class="card">
          <div style={{ padding: '12px 16px' }}><Seg value={s.theme} label="Apariencia" onChange={(v) => attempt(() => store.saveSettings({ theme: v }))} options={[['system', 'Sistema'], ['light', 'Claro'], ['dark', 'Oscuro']]} /></div>
          <Toggle label="Ocultar importes" sub="Útil en lugares públicos" checked={s.hideAmounts} onChange={(v) => attempt(() => store.saveSettings({ hideAmounts: v }))} />
          <Toggle label="Bloqueo con código" sub="Pide un código de 6 dígitos al abrir" checked={s.lockEnabled} onChange={(v) => (v ? setSheet('pin') : attempt(() => store.saveSettings({ lockEnabled: false, lockHash: undefined, lockSalt: undefined }), 'Bloqueo desactivado'))} />
        </div>
        <p class="hint">El bloqueo es una pantalla de privacidad. Tus datos están protegidos por el cifrado de tu iPhone; usa un código de dispositivo y Face ID.</p>
      </Section>
      <Section title="Cuenta predeterminada para gastos">
        <div class="card" style={{ padding: '4px 12px' }}>
          <select aria-label="Cuenta predeterminada para gastos" class="input" style={{ border: 0 }} value={s.defaultAccountId ?? ''} onChange={(e) => store.saveSettings({ defaultAccountId: (e.target as HTMLSelectElement).value || undefined })}>
            <option value="">La última usada</option>
            {payingAccounts(ds).map((a) => <option value={a.id}>{a.name}</option>)}
          </select>
        </div>
      </Section>
      <Section title="Tipos de cambio" action={<button class="link" onClick={() => setSheet('fx')}>Registrar</button>}>
        <div class="card">
          {['USD', 'EUR', 'CAD'].map((c) => {
            const r = ds.fxRates.filter((x) => x.currency === c).sort((a, b) => b.date.localeCompare(a.date))[0];
            return r ? <div class="kv"><span class="k">1 {c}</span><span class="num">{moneyText(Number((BigInt(r.rateE8) * 100n) / PRICE_SCALE))} · {formatDate(r.date)}</span></div> : null;
          })}
          {!ds.fxRates.length && <div class="kv"><span class="k muted">Solo necesarios si tienes cuentas en otra moneda.</span></div>}
        </div>
      </Section>
      <div id="backup" />
      <Section title="Respaldo y exportación">
        <div class={`banner ${days !== null && days < 14 ? 'info' : ''}`}>
          <span>{days !== null && days < 14 ? '✓' : '⚠︎'}</span>
          <span>{days === null ? 'Aún no has hecho un respaldo. Guárdalo en Archivos o iCloud Drive.' : `Último respaldo hace ${days} día${days === 1 ? '' : 's'}.`} En iOS los datos de una app web viven solo en este iPhone: si la borras de la pantalla de inicio, se borran.</span>
        </div>
        <div class="card">
          <button class="row" onClick={exportJson}><div class="main"><div class="title">Exportar respaldo (JSON)</div><div class="subtitle">Completo, para restaurar en Caudal</div></div></button>
          <button class="row" onClick={() => setSheet('encrypt')}><div class="main"><div class="title">Exportar respaldo cifrado</div><div class="subtitle">AES-256 con una frase que solo tú conoces</div></div></button>
          <button class="row" onClick={() => shareOrDownload(`caudal-movimientos-${stamp}.csv`, transactionsToCsv(ds), 'text/csv')}><div class="main"><div class="title">Exportar movimientos (CSV)</div><div class="subtitle">Para Excel: un renglón por asiento contable</div></div></button>
          <button class="row" onClick={importJson}><div class="main"><div class="title">Restaurar respaldo</div><div class="subtitle">Reemplaza los datos actuales (con instantánea previa)</div></div></button>
          <button class="row" onClick={() => setSheet('csv')}><div class="main"><div class="title">Importar estado de cuenta (CSV)</div><div class="subtitle">Columnas: fecha, descripción, importe, categoría</div></div></button>
        </div>
      </Section>
      <Section title="Instantáneas de recuperación">
        <div class="card">
          {!snaps.length && <div class="kv"><span class="k muted">Se crea una al día y antes de cada importación o borrado.</span></div>}
          {snaps.map((x) => (
            <div class="row">
              <div class="main"><div class="title">{new Date(x.id).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}</div><div class="subtitle">{x.reason} · {x.counts} movimientos</div></div>
              <button class="btn small" onClick={() => ask('¿Volver a este punto? Tus datos actuales se guardan antes en otra instantánea.') && attempt(() => store.restoreSnapshot(x.id), 'Instantánea restaurada')}>Restaurar</button>
            </div>
          ))}
        </div>
      </Section>
      <Installation />
      <Section title="Almacenamiento">
        <div class="card">
          <div class="kv"><span class="k">Motor</span><span>{st.storageKind === 'indexeddb' ? 'IndexedDB (local)' : 'Memoria temporal'}</span></div>
          <div class="kv"><span class="k">Almacenamiento persistente</span><span>{st.persisted === null ? 'No disponible' : st.persisted ? 'Concedido' : 'No concedido'}</span></div>
          <div class="kv"><span class="k">Uso</span><span>{fmtBytes(st.usage)} de {fmtBytes(st.quota)}</span></div>
          <div class="kv"><span class="k">Integridad contable</span><span class={issues.some((i) => i.level === 'error') ? 'neg' : 'pos'}>{issues.length ? `${issues.length} aviso(s)` : 'Todo cuadra'}</span></div>
          {issues.slice(0, 5).map((i) => <div class="kv"><span class="k" style={{ fontSize: 13 }}>{i.message}</span></div>)}
        </div>
        {st.persisted === false && <p class="hint">El sistema puede liberar espacio eliminando datos locales. Guarda un respaldo externo con regularidad.</p>}
      </Section>
      <Section title="Datos">
        <div class="card">
          <button class="row" onClick={() => ask('Se reemplazarán tus datos por datos ficticios de ejemplo (con instantánea previa). ¿Continuar?') && attempt(() => store.loadDemo(), 'Datos de ejemplo cargados')}><div class="main"><div class="title">Cargar datos de ejemplo</div><div class="subtitle">Ficticios, para explorar</div></div></button>
          <button class="row" onClick={() => ask('¿Borrar todos los datos? Se guarda una instantánea por si te arrepientes.') && attempt(() => store.resetAll(), 'Datos borrados')}><div class="main"><div class="title neg">Borrar todo</div><div class="subtitle">Empieza de cero</div></div></button>
        </div>
      </Section>
      {sheet === 'encrypt' && <EncryptSheet onClose={() => setSheet(null)} onDone={() => store.saveSettings({ lastBackupAt: nowIso() })} />}
      {sheet === 'decrypt' && pending && <DecryptSheet data={pending} onClose={() => setSheet(null)} onPlain={restore} />}
      {sheet === 'pin' && <PinSheet onClose={() => setSheet(null)} />}
      {sheet === 'csv' && <CsvSheet onClose={() => setSheet(null)} />}
      {sheet === 'fx' && <FxSheet onClose={() => setSheet(null)} />}
    </div>
  );
}

function EncryptSheet(p: { onClose: () => void; onDone: () => void }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [busy, setBusy] = useState(false);
  const go_ = async () => {
    if (a.length < 8) return toast('Usa al menos 8 caracteres');
    if (a !== b) return toast('Las frases no coinciden');
    setBusy(true);
    try {
      const enc = await encryptBackup(toBackup(store.ds), a);
      if (await shareOrDownload(`caudal-respaldo-cifrado-${today()}.json`, JSON.stringify(enc), 'application/json')) p.onDone();
      p.onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet title="Respaldo cifrado" onClose={p.onClose} action={{ label: busy ? 'Cifrando…' : 'Exportar', onClick: go_, disabled: busy }}>
      <p class="soft">Si olvidas la frase, el respaldo no se puede recuperar. Caudal no la guarda.</p>
      <Field label="Frase"><input class="input" type="password" autoComplete="new-password" value={a} onInput={(e) => setA((e.target as HTMLInputElement).value)} /></Field>
      <Field label="Repite la frase"><input class="input" type="password" autoComplete="new-password" value={b} onInput={(e) => setB((e.target as HTMLInputElement).value)} /></Field>
    </Sheet>
  );
}

function DecryptSheet(p: { data: Record<string, unknown>; onClose: () => void; onPlain: (raw: unknown) => Promise<void> }) {
  const [a, setA] = useState('');
  const [busy, setBusy] = useState(false);
  const go_ = async () => {
    setBusy(true);
    try {
      const plain = await decryptBackup(p.data, a);
      p.onClose();
      await p.onPlain(plain);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet title="Respaldo cifrado" onClose={p.onClose} action={{ label: busy ? 'Descifrando…' : 'Abrir', onClick: go_, disabled: busy || !a }}>
      <Field label="Frase del respaldo"><input class="input" type="password" autoComplete="current-password" value={a} onInput={(e) => setA((e.target as HTMLInputElement).value)} /></Field>
    </Sheet>
  );
}

function PinSheet(p: { onClose: () => void }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const save = async () => {
    if (!/^\d{6}$/.test(a)) return toast('El código debe tener 6 dígitos');
    if (a !== b) return toast('Los códigos no coinciden');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const saltB64 = btoa(String.fromCharCode(...salt));
    const hash = await hashPin(a, saltB64);
    if (await attempt(() => store.saveSettings({ lockEnabled: true, lockHash: hash, lockSalt: saltB64 }), 'Bloqueo activado')) p.onClose();
  };
  return (
    <Sheet title="Código de bloqueo" onClose={p.onClose} action={{ label: 'Guardar', onClick: save }}>
      <Field label="Nuevo código (6 dígitos)"><input class="input num" inputMode="numeric" type="password" maxLength={6} value={a} onInput={(e) => setA((e.target as HTMLInputElement).value)} /></Field>
      <Field label="Confirma el código"><input class="input num" inputMode="numeric" type="password" maxLength={6} value={b} onInput={(e) => setB((e.target as HTMLInputElement).value)} /></Field>
      <p class="hint">Se guarda solo un hash (PBKDF2), nunca el código. Si lo olvidas, puedes restaurar un respaldo en otra instalación.</p>
    </Sheet>
  );
}

function CsvSheet(p: { onClose: () => void }) {
  const accounts = balanceAccounts(store.ds).filter((a) => ['checking', 'savings', 'cash', 'credit_card'].includes(a.kind));
  const [acc, setAcc] = useState(accounts[0]?.id);
  const [result, setResult] = useState<ReturnType<typeof importStatementCsv> | null>(null);
  const pick = async () => {
    const a = accounts.find((x) => x.id === acc);
    if (!a) return toast('Elige una cuenta');
    const text = await readFile();
    if (!text) return;
    try {
      setResult(importStatementCsv(text, a, store.ds));
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const commit = async () => {
    if (!result?.transactions.length) return;
    if (await attempt(() => store.importTransactions(result.transactions), `${result.transactions.length} movimientos importados`)) p.onClose();
  };
  return (
    <Sheet title="Importar CSV" onClose={p.onClose} action={result ? { label: 'Importar', onClick: commit, disabled: !result.transactions.length } : { label: 'Elegir', onClick: pick }}>
      <Field label="Cuenta del estado de cuenta">
        <select class="input" value={acc} onChange={(e) => { setResult(null); setAcc((e.target as HTMLSelectElement).value); }}>{accounts.map((a) => <option value={a.id}>{a.name}</option>)}</select>
      </Field>
      <p class="hint">Formato: encabezados fecha, descripcion, importe y opcional categoria. Fechas AAAA-MM-DD o DD/MM/AAAA. Importe negativo = cargo, positivo = abono. Se omiten duplicados.</p>
      {!result && <button class="btn block" onClick={pick}>Elegir archivo</button>}
      {result && (
        <div class="card" style={{ marginTop: 12 }}>
          <div class="kv"><span class="k">Listos para importar</span><strong>{result.transactions.length}</strong></div>
          <div class="kv"><span class="k">Omitidos</span><span>{result.skipped.length}</span></div>
          {result.skipped.slice(0, 6).map((x) => <div class="kv"><span class="k" style={{ fontSize: 13 }}>Línea {x.line}</span><span style={{ fontSize: 13 }}>{x.reason}</span></div>)}
        </div>
      )}
    </Sheet>
  );
}

function FxSheet(p: { onClose: () => void }) {
  const [cur, setCur] = useState('USD');
  const [rate, setRate] = useState('');
  const [date, setDate] = useState(today());
  const save = async () => {
    const r = parseScaled(rate, PRICE_SCALE);
    if (!r || r <= 0n) return toast('Tipo de cambio inválido');
    if (await attempt(() => store.addFx({ id: uid('fx_'), currency: cur, date, rateE8: r.toString(), source: 'manual' }), 'Tipo de cambio guardado')) p.onClose();
  };
  return (
    <Sheet title="Tipo de cambio" onClose={p.onClose} action={{ label: 'Guardar', onClick: save }}>
      <Seg value={cur} onChange={setCur} options={[['USD', 'USD'], ['EUR', 'EUR'], ['CAD', 'CAD']]} />
      <Field label={`Pesos por 1 ${cur}`} hint="Por ejemplo, el tipo de cambio FIX del Banco de México del día."><Text inputMode="decimal" value={rate} onValue={setRate} placeholder="17.2345" /></Field>
      <Field label="Fecha"><input class="input" type="date" value={date} onInput={(e) => setDate((e.target as HTMLInputElement).value)} /></Field>
    </Sheet>
  );
}
