/* Start der App. */
import { settings, events, read, speaksDevice, textScale } from './store.js';
import { tr, loadLanguage } from './i18n.js';
import { app } from './app.js';
import { loadPacks } from './packs.js';
import { initBackdrop } from './backdrop.js';
import { unlock } from './audio.js';
import { tidy } from './tag.js';
import { bridge } from './nearby/bridge.js';
import { h, fill } from './dom.js';
import { LANGS } from './sprache.js';
import { mine } from './ui/turniere.js';

const root = document.getElementById('app');
function apply() {
  document.documentElement.lang = LANGS[settings.lang]?.html ?? settings.lang; document.documentElement.dir = LANGS[settings.lang]?.dir ?? 'ltr';
  document.documentElement.classList.toggle('no-crt', !settings.crt);
  document.documentElement.classList.toggle('calm', !settings.motion);
  const z = textScale(); document.documentElement.style.setProperty('--zoom', String(z)); document.documentElement.classList.toggle('large-text', z > 1);
}
if (!speaksDevice()) { document.documentElement.removeAttribute('translate'); document.querySelector('meta[name=google]')?.remove(); }   // index.html verbietet das Übersetzen durch den Browser
events.on('settings', apply); apply();
initBackdrop(document.getElementById('backdrop'));
for (const type of ['pointerdown', 'keydown']) addEventListener(type, unlock, { passive: true });
app.mount(root);

const daily = location.hash === '#tag';   // Link aus einem geteilten Ergebnis
const link = location.hash;
/** Links von außen: Einladung an einen Tisch, ein Turnier, eine Tischrunde. */
async function follow(hash) {
  const legal = { '#impressum': 'openImprint', '#datenschutz': 'openPrivacy', '#kontakt': 'openContact' }[hash]; if (legal) { (await import('./ui/rechtliches.js'))[legal](); return; }
  const [, what, value] = /^#(code|turnier|runde|rundencode)=([\w-]{4,60})$/.exec(hash) || []; if (!what) return;
  if (what === 'code' && value.length === 6) { const { joinByCode } = await import('./ui/online.js'); joinByCode(app, value.toUpperCase()); return; }
  history.replaceState(history.state, '', location.pathname + location.search); if (what !== 'code' && !await app.online.available()) { const { openOnline } = await import('./ui/online.js'); openOnline(app); return; }
  if (what === 'turnier') (await import('./ui/turniere.js')).openTournament(app, value); else if (what === 'runde') (await import('./ui/runden.js')).openCircle(app, value); else if (what === 'rundencode') (await import('./ui/runden.js')).joinCircleByCode(app, value.toUpperCase());
}
try {
  await Promise.all([loadLanguage(), loadPacks()]); tidy();
  await app.home();
  if (settings.online && read('seat', null)) await app.backToTable(); else if (settings.online && settings.name && mine().some((t) => t.checkinAt < Date.now() + 10 * 60e3)) app.online.connect().catch(() => {});   // gleich beginnt ein eigenes Turnier: da sein
  else app.backend.available().catch(() => {});
  addEventListener('hashchange', () => follow(location.hash));
  if (daily) { const { openCalendar } = await import('./ui/tag.js'); openCalendar(app); }
  follow(link);
  if (!link && !app.table) { const { isNew, openWelcome } = await import('./ui/willkommen.js'); if (isNew()) openWelcome(app); }
} catch (error) {
  console.error(error);
  fill(root, h('main.home', h('div.empty', h('p', tr('Die Kartenkammer konnte nicht geladen werden. Prüfe deine Verbindung und lade die Seite neu.', 'Kartenkammer could not be loaded. Check your connection and reload the page.')), h('button.btn.gold', { type: 'button', onclick: () => location.reload() }, tr('Neu laden', 'Reload')))));
}
// In der Android-App liegen alle Dateien schon auf dem Gerät. Teilen kann dort nur die App selbst.
if (bridge.here) navigator.share ??= async ({ text, url }) => { bridge.tell('share', { text: [text, url].filter(Boolean).join('\n') }); };
else if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
