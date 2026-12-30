import { useEffect, useState } from 'preact/hooks';
import { Glyph } from './Symbols';
import { IS_PREVIEW, Section, Sheet } from './kit';

function inAppWindow(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches ||
    ('standalone' in navigator && navigator.standalone === true);
}

export function InstallGuide() {
  const [open, setOpen] = useState(false);
  if (IS_PREVIEW || inAppWindow()) return null;
  return (
    <>
      <button class="btn small" aria-haspopup="dialog" onClick={() => setOpen(true)}><Glyph name="share" size={16} />Cómo instalar</button>
      {open && (
        <Sheet title="Instalar en iPhone" onClose={() => setOpen(false)} closeLabel="Cerrar">
          <ol class="install-steps">
            <li>Abre esta página en <strong>Safari</strong> y toca <strong>Compartir</strong>.</li>
            <li>Elige <strong>Agregar a Inicio</strong>. Activa <strong>Abrir como app web</strong> si aparece y toca <strong>Agregar</strong>.</li>
            <li>Abre <strong>Caudal</strong> desde el ícono con conexión. En Más → Ajustes, verifica que el uso sin conexión esté listo.</li>
          </ol>
          <p class="banner info">Si ya tienes movimientos en otra instalación, exporta un respaldo y restáuralo en la nueva. Los datos no se copian automáticamente.</p>
        </Sheet>
      )}
    </>
  );
}

function workerControlsApp(): boolean {
  return navigator.serviceWorker?.controller?.scriptURL === new URL('./sw.js', location.href).href;
}

export function Installation() {
  const [ready, setReady] = useState(workerControlsApp);
  const [pending, setPending] = useState(true);
  const supported = window.isSecureContext && 'serviceWorker' in navigator &&
    import.meta.env.PROD && !import.meta.env.VITE_NO_SW;

  useEffect(() => {
    if (!supported) return;
    // El primer control de la página ocurre tras completar la precarga de esta ruta.
    const refresh = () => setReady(workerControlsApp());
    navigator.serviceWorker.addEventListener('controllerchange', refresh);
    refresh();
    const timeout = window.setTimeout(() => setPending(false), 15000);
    return () => {
      window.clearTimeout(timeout);
      navigator.serviceWorker.removeEventListener('controllerchange', refresh);
    };
  }, [supported]);

  if (IS_PREVIEW) return null;
  const waiting = supported && pending && !ready;
  return (
    <Section title="Instalación" action={<InstallGuide />}>
      <div class="card">
        <div class="kv"><span class="k">Modo de apertura</span><span>{inAppWindow() ? 'App web' : 'Navegador'}</span></div>
        <div class="kv">
          <span class="k">Uso sin conexión</span>
          <span role="status" class={ready ? 'pos' : ''}>{ready ? 'Listo' : waiting ? 'Preparando…' : 'Sin confirmar'}</span>
        </div>
      </div>
      {!ready && !waiting && <p class="hint">Abre la dirección HTTPS de la app con conexión y vuelve a cargarla antes de usarla sin red.</p>}
    </Section>
  );
}
