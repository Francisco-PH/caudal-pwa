import { useState } from 'preact/hooks';
import { store } from '../state/store';
import { InstallGuide } from './Installation';
import { attempt, go } from './kit';
import { Brand, Glyph } from './Symbols';

/** Paisaje trazado en capas, con el cauce del río como firma de la app. */
function Valley() {
  return (
    <svg class="valley" viewBox="0 0 420 345" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stop-color="#083b40"/><stop offset=".38" stop-color="#347977"/>
          <stop offset=".65" stop-color="#c1cda9"/><stop offset=".84" stop-color="#ffbf84"/>
        </linearGradient>
        <radialGradient id="glow">
          <stop stop-color="#ffebad" stop-opacity=".92"/><stop offset="1" stop-color="#fcd499" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="river" x2=".25" y2="1">
          <stop stop-color="#ffe5ac"/><stop offset=".5" stop-color="#9fc8ad"/><stop offset="1" stop-color="#43a59d"/>
        </linearGradient>
        <path id="pine" d="M0 0-3 11-1.5 10-5 18-2 17-7 26-1 25-1 30H1V25l6 1-5-9 3 1-3-8 1 1Z"/>
      </defs>
      <path fill="url(#sky)" d="M0 0h420v345H0z"/>
      <circle cx="262" cy="182" r="154" fill="url(#glow)"/>
      <circle cx="262" cy="182" r="43" fill="#fff0bd"/>
      <g fill="#fff6cd" opacity=".74">
        {Array.from({ length: 54 }, (_, i) => <circle cx={i * 137 % 420} cy={16 + i * i * 13 % 112} r={i % 6 === 2 ? 1 : .5} />)}
        <path d="M92 89h31l37 1H84zm177 60 41-2 21 1 32 1-28 1zm-211 5 93-2 34 2-73 1z"/>
      </g>
      <g stroke="#225356" stroke-width="1.6" fill="none" stroke-linecap="round">
        <path d="M116 125q6-2 11 3 3-6 11-7M148 107q5-1 8 3 3-5 8-6M158 137q4-1 7 2 1-3 6-4"/>
      </g>
      <path d="M0 190 56 151 93 171 112 168 153 190 192 172 213 184 231 182 270 200 326 173 352 178 403 139 420 136V244H0Z" fill="#84a793"/>
      <path d="M0 137 30 142 68 175 117 182 165 209 207 204 232 214 281 210 307 202 354 196 420 162V251H0Z" fill="#4f8981"/>
      <path d="M0 173 30 186 53 185 135 219 174 222 195 233 233 235 276 226 323 200 339 194 381 172 420 164V290H0Z" fill="#286a69"/>
      <path fill="#165356" d="M0 207 67 222 94 236 146 241 228 240 267 232 313 225 345 209 372 210 420 181V345H0Z"/>
      <path fill="url(#river)" d="M137 239H292c-44 5-103 4-103 11 0 8 161 7 161 26 0 23-197 15-197 45q0 10 109 24H25c-15-67 281-56 281-70 0-10-153-10-153-23 0-7 31-10 62-11Z"/>
      <g fill="none" stroke="#ffefb1" stroke-width="1.3" opacity=".77">
        <path d="M172 250q11 6 90 10m-88 0q24 4 66 5m35 0q79 8 33 16m-28 9q-127 10-151 23m-46 16q10-27 128-36"/>
      </g>
      <path fill="#0c4246" d="M0 220q57 17 98 46l74 8-117 28L0 322zm420 25q-38 60-196 72l115 28h81Z"/>
      <g fill="#103f43">
        {Array.from({ length: 35 }, (_, i) => <use href="#pine" transform={`translate(${i * 4 - 10} ${209 + i * 1.85 - i * 7 % 19}) scale(${.7 + (i * 7 % 19) / 30})`} />)}
        {Array.from({ length: 32 }, (_, i) => <use href="#pine" transform={`translate(${440 - i * 4} ${173 + i * 2 - i * 7 % 15}) scale(${.6 + (i * 7 % 15) / 28})`} />)}
      </g>
      <path fill="#092f34" d="m0 272 71 15-31 12-40 33zm420-29q-38 55-146 78l67 24h79Z"/>
      <g fill="#092f34">
        {Array.from({ length: 32 }, (_, i) => <use href="#pine" transform={`translate(${425 - i * 4} ${159 + i * 4.6 - i * 37 % 44}) scale(${3.7 - i / 10 + (i * 37 % 44) / 30})`} />)}
        <use href="#pine" transform="translate(18 153) scale(5)"/><use href="#pine" transform="translate(47 210) scale(3)"/>
      </g>
    </svg>
  );
}

export function Welcome(p: { onNewAccount: () => void }) {
  const [loading, setLoading] = useState(false);
  return (
    <div class="welcome">
      <div class="landscape">
        <Valley />
        <div class="welcome-head"><Brand /><InstallGuide /></div>
      </div>
      <div class="welcome-copy">
        <h1>Tu dinero, <em>en perspectiva.</em></h1>
        <p>Reúne tus cuentas, gastos e inversiones en un solo lugar. Tus datos se quedan en tu dispositivo.</p>
        <button class="btn accent block" onClick={p.onNewAccount}>Agregar mi primera cuenta <Glyph name="arrow" /></button>
        <button class="btn block demo" disabled={loading} onClick={async () => {
          setLoading(true);
          await attempt(() => store.loadDemo(), 'Datos de ejemplo cargados');
          setLoading(false);
        }}>{loading ? 'Cargando…' : 'Explorar con datos de ejemplo'}</button>
        <button class="link restore" onClick={() => go('mas/ajustes/respaldo')}><Glyph name="restore" size={17} />Restaurar respaldo</button>
      </div>
    </div>
  );
}
