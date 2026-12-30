import { useEffect, useState } from 'preact/hooks';
import { store, useStore } from '../state/store';
import { AccountDetail, AccountForm, Accounts } from './Accounts';
import { Activity } from './Activity';
import { ErrorBoundary } from './ErrorBoundary';
import { Brand, destinations, Glyph } from './Symbols';
import { balanceAccounts } from './helpers';
import { Home } from './Home';
import { Investments } from './Investments';
import { go, Icon, IS_PREVIEW, Toaster, useRoute } from './kit';
import { LockScreen } from './Lock';
import { Budgets, Goals, Insights, Planning } from './Plan';
import { QuickAdd } from './QuickAdd';
import { Categories, More, RecurringScreen, SettingsScreen } from './Settings';

const TABS: [string, string, () => preact.JSX.Element][] = [
  ['inicio', 'Inicio', Icon.home],
  ['movimientos', 'Movimientos', Icon.list],
  ['+', '', Icon.plus],
  ['cuentas', 'Cuentas', Icon.wallet],
  ['mas', 'Más', Icon.more],
];

export function App() {
  const s = useStore();
  const route = useRoute();
  const [adding, setAdding] = useState(false);
  const [newAccount, setNewAccount] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const theme = s.ds.settings.theme;

  useEffect(() => {
    if (theme === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // al volver de segundo plano tras 2 minutos se vuelve a bloquear
  useEffect(() => {
    let hiddenAt = 0;
    const on = () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 120_000) setUnlocked(false);
    };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);

  if (!s.status.ready) {
    return (
      <div class="page" style={{ paddingTop: 60 }} aria-busy="true">
        <div class="skeleton" style={{ height: 22, width: 120 }} />
        <div class="skeleton" style={{ height: 180, marginTop: 18, borderRadius: 18 }} />
        <div class="skeleton" style={{ height: 80, marginTop: 12, borderRadius: 18 }} />
      </div>
    );
  }
  if (s.status.error) {
    return (
      <div class="page" style={{ paddingTop: 60 }}>
        <h1>No se pudo abrir tu base de datos</h1>
        <p class="soft">{s.status.error}</p>
        <p class="soft">Tus datos no se han modificado. Cierra otras ventanas de Caudal y vuelve a abrir la app.</p>
        <button class="btn" onClick={() => location.reload()}>Reintentar</button>
      </div>
    );
  }
  if (s.ds.settings.lockEnabled && s.ds.settings.lockHash && !unlocked) return <LockScreen onUnlock={() => setUnlocked(true)} />;

  const [top, sub] = route;
  let screen;
  switch (top) {
    case 'movimientos':
      screen = <Activity preset={sub === 'income' || sub === 'expense' ? sub : undefined} month={route[2]} />;
      break;
    case 'cuentas':
      screen = sub ? <AccountDetail id={sub} /> : <Accounts onNew={() => setNewAccount(true)} />;
      break;
    case 'inversiones':
      screen = <Investments />;
      break;
    case 'mas':
      screen =
        sub === 'presupuestos' ? <Budgets /> : sub === 'metas' ? <Goals /> : sub === 'planeacion' ? <Planning /> : sub === 'analisis' ? <Insights /> : sub === 'recurrentes' ? <RecurringScreen /> : sub === 'categorias' ? <Categories /> : sub === 'ajustes' ? <SettingsScreen backup={route[2] === 'respaldo'} /> : <More />;
      break;
    default:
      screen = <Home onAdd={() => setAdding(true)} onNewAccount={() => setNewAccount(true)} />;
  }
  const onboarding = top === 'inicio' && !balanceAccounts(s.ds, true).length;
  const activeTab = top === 'inversiones' ? 'cuentas' : top;

  return (
    <div class={onboarding ? 'shell onboarding' : 'shell'}>
      {IS_PREVIEW && (
        <div class="preview-strip">Vista previa con datos ficticios · Sin guardado</div>
      )}
      {s.status.snapshotWarning && <div class="page"><div class="banner" role="alert">{s.status.snapshotWarning}</div></div>}
      {!IS_PREVIEW && s.status.storageKind === 'memory' && (
        <div class="page"><div class="banner"><span>⚠︎</span><span>Modo vista previa: este entorno no permite guardar datos y se perderán al cerrar.</span></div></div>
      )}
      <main key={route.join('/')}>
        <ErrorBoundary resetKey={route.join('/')}>{screen}</ErrorBoundary>
      </main>
      {!onboarding && <div class="tabbar">
        <div class="side-brand"><Brand /></div>
        <nav aria-label="Secciones">
          {TABS.map(([k, label, I]) =>
            k === '+' ? (
              <button class="fab" aria-label="Registrar movimiento" onClick={() => setAdding(true)}>
                <I /><span class="side-caption">Registrar</span>
              </button>
            ) : (
              <button class="tab" aria-current={activeTab === k ? 'page' : undefined} onClick={() => route.join('/') === k ? window.scrollTo(0, 0) : go(k)}>
                <I />
                {label}
              </button>
            ),
          )}
          <div class="side-extra">
            <span>Herramientas</span>
            {destinations.map(({ name, icon, path }) => (
              <button class="side-item" key={path} onClick={() => go(path)}
                aria-current={route.join('/').startsWith(path) ? 'page' : undefined}>
                <Glyph name={icon} />{name}
              </button>
            ))}
          </div>
        </nav>
      </div>}
      {adding && <QuickAdd onClose={() => setAdding(false)} />}
      {newAccount && <AccountForm onClose={() => setNewAccount(false)} />}
      <Toaster />
    </div>
  );
}

export { store };
