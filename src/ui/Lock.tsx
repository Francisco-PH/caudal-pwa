import { useEffect, useState } from 'preact/hooks';
import { localKey } from '../storage/namespace';
import { store } from '../state/store';
import { Icon } from './kit';

export async function hashPin(pin: string, saltB64: string): Promise<string> {
  const salt = Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 210_000 }, key, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits)));
}

/** Retraso creciente tras intentos fallidos (protección contra fuerza bruta en el dispositivo). */
function delayFor(fails: number): number {
  return fails < 5 ? 0 : Math.min(300, 15 * 2 ** (fails - 5)) * 1000;
}

export function LockScreen(p: { onUnlock: () => void }) {
  const [pin, setPin] = useState('');
  const [msg, setMsg] = useState('Ingresa tu código');
  const [fails, setFails] = useState(Number(localStorage.getItem(localKey('fails')) ?? 0));
  const [until, setUntil] = useState(Number(localStorage.getItem(localKey('lockUntil')) ?? 0));
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const waiting = until > now;
  const press = async (k: string) => {
    if (waiting) return;
    const next = k === 'del' ? pin.slice(0, -1) : (pin + k).slice(0, 6);
    setPin(next);
    if (next.length === 6) {
      const s = store.ds.settings;
      const h = await hashPin(next, s.lockSalt ?? '');
      if (h === s.lockHash) {
        localStorage.setItem(localKey('fails'), '0');
        p.onUnlock();
      } else {
        const f = fails + 1;
        const u = Date.now() + delayFor(f);
        setFails(f);
        setUntil(u);
        localStorage.setItem(localKey('fails'), String(f));
        localStorage.setItem(localKey('lockUntil'), String(u));
        setMsg('Código incorrecto');
        setPin('');
      }
    }
  };
  return (
    <div class="lock">
      <div class="display" style={{ fontSize: 34 }}>Caudal</div>
      <div class="soft" role="status">{waiting ? `Demasiados intentos. Espera ${Math.ceil((until - now) / 1000)} s` : msg}</div>
      <div class="dots" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5].map((i) => <i class={i < pin.length ? 'on' : ''} />)}
      </div>
      <div class="keypad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((k) =>
          k ? (
            <button class="key num" onClick={() => press(k)} aria-label={k === 'del' ? 'Borrar' : k} disabled={waiting}>
              {k === 'del' ? <Icon.del /> : k}
            </button>
          ) : (
            <span />
          ),
        )}
      </div>
    </div>
  );
}
