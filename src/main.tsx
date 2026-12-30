import { render } from 'preact';
import { App } from './ui/App';
import { store } from './state/store';
import './ui/styles.css';
import './ui/dashboard.css';

import { IS_PREVIEW } from './ui/kit';
import { memoryStorage } from './storage/db';

void store.init(IS_PREVIEW ? memoryStorage() : undefined).then(async () => {
  // Vista previa: arranca con datos ficticios para poder recorrer la app.
  if (IS_PREVIEW && !store.ds.transactions.length) await store.loadDemo().catch(() => undefined);
});
render(<App />, document.getElementById('app')!);

// Service worker: solo en producción y en contexto seguro (HTTPS o localhost).
if ('serviceWorker' in navigator && import.meta.env.PROD && window.isSecureContext && !import.meta.env.VITE_NO_SW) {
  addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).catch(() => undefined);
  });
}
