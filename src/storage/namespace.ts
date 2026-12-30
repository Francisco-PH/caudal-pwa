/** Las rutas de un mismo dominio de Pages comparten IndexedDB y localStorage.
 * La nueva instalación empieza vacía. Las rutas existentes conservan sus datos. */
export function storageNameFor(pathname: string): string {
  return /^\/caudal-pwa(?:\/|$)/.test(pathname) ? 'caudal-pwa' : 'caudal';
}

export const storageName = storageNameFor(typeof location === 'undefined' ? '/' : location.pathname);

export function localKey(key: 'lastAccount' | 'fails' | 'lockUntil'): string {
  return `${storageName}.${key}`;
}
