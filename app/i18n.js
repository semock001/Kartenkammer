/*
 * Texte in der eingestellten Sprache: tr('Neue Partie', 'New game') für die Oberfläche, tx({ de, en }) für Pakete.
 * Deutsch und Englisch stehen im Quelltext. Alle weiteren Sprachen kommen aus sprachen/<code>/ (siehe sprache.js und
 * docs/UEBERSETZEN.md), dazu die eigenen Übersetzungen dieses Geräts (eigene.js). Was fehlt, erscheint auf Englisch.
 */
import { settings, setSetting } from './store.js';
import { t } from '../core/runtime.js';
import { LANGS, Translator, isSource } from './sprache.js';
import * as mine from './eigene.js';

let book = null;   // Wörterbuch der eingestellten Sprache, null bei Deutsch und Englisch
const loaded = new Map();   // Spiel → Zusage: Regeln und Tutorial sind geladen
const german = () => settings.lang === 'de';

export const tr = (de, en) => (german() ? de : book ? book.say(en) : en);
export const tx = (text) => {
  if (typeof text === 'string' && book?.info.dir && /\{s\d\}/.test(text)) return book.say(text);   // „{s0} +3, {s1} +1“: von rechts nach links braucht das Vorzeichen seinen Platz
  if (!book || text == null || typeof text !== 'object') return t(text, german() ? 'de' : 'en');
  return text[settings.lang] ?? book.say(text.en ?? t(text, 'en'));
};
/** Wie tx, setzt danach einen Wert in die Lücke {0} ein, samt passendem Artikel. */
export const fillIn = (text, value) => { const x = tx(text); return value == null ? x : book ? book.fill(x, { 0: value }) : x.replace('{0}', () => value); };
/** Für Texte, die nur auf Englisch vorliegen, etwa zusammengesetzte Kartennamen. */
export const say = (en) => (book ? book.say(en) : en);
export const translator = () => book;
/** Das Spiel, das gerade aufgeschlagen ist oder auf dem Tisch liegt. */
export const openArea = (id) => { book?.open(id); if (id) loadGame(id); };

/** Alle Sprachen zum Aussuchen: eingebaute und selbst angefangene. */
export const languages = () => [...Object.entries(LANGS).map(([code, l]) => ({ code, name: l.name })), ...mine.list().filter((l) => !LANGS[l.code]).map((l) => ({ code: l.code, name: l.name, own: true }))];
export const locale = () => LANGS[settings.lang]?.locale ?? settings.lang;

async function dictionary(file) { try { const r = await fetch(file); return r.ok ? await r.json() : {}; } catch { return {}; } }   // ohne Netz: was da ist, der Rest bleibt englisch

/** Lädt das Wörterbuch. Vor dem ersten Zeichnen und nach jedem Wechsel aufrufen. */
export async function loadLanguage() {
  const lang = settings.lang; loaded.clear();
  if (isSource(lang)) { book = null; return; }
  if (!languages().some((l) => l.code === lang)) { setSetting('lang', 'en'); book = null; return; }   // eigene Sprache wurde gelöscht
  const [start, own] = await Promise.all([LANGS[lang] ? dictionary(`sprachen/${lang}/start.json`) : {}, mine.load(lang)]); if (settings.lang !== lang) return;
  const next = new Translator(lang, { gender: start.geschlecht }); for (const [area, dict] of Object.entries(start)) if (area !== 'geschlecht') next.add(area, dict);
  for (const [area, dict] of Object.entries(own.texte)) next.add(area, dict);
  book = next; keepOffline(lang);
}
export async function changeLanguage(lang) { setSetting('lang', lang); await loadLanguage(); }
/** Regeln und Tutorial eines Spiels sind lang, sie kommen erst, wenn jemand sie aufschlägt. */
export function loadGame(id) {
  if (!book || !LANGS[settings.lang]) return Promise.resolve();
  if (!loaded.has(id)) { const to = book; loaded.set(id, Promise.all([dictionary(`sprachen/${settings.lang}/${id}.json`), mine.load(settings.lang)]).then(([d, own]) => { to.add(id, d.lektion); to.add(id, d.regeln); to.add(id, own.texte[id]); })); }
  return loaded.get(id);
}
/** Regeltext eines Pakets in der eingestellten Sprache. files: { de: 'regeln.de.md', en: … }, read: Datei → Text */
export async function rulesText(id, files, read) {
  const lang = german() ? 'de' : 'en'; const own = files[settings.lang]; if (own || !book) return read(own || files[lang] || files.en || Object.values(files)[0]);
  const [md] = await Promise.all([read(files.en || Object.values(files)[0]), loadGame(id)]); return book ? book.rules(md) : md;
}

/** Der Offline-Speicher holt nur die Sprachen, die jemand benutzt. */
function keepOffline(lang) {
  if (!LANGS[lang] || !globalThis.navigator?.serviceWorker) return;
  navigator.serviceWorker.ready.then((r) => r.active?.postMessage({ sprache: lang })).catch(() => {});
}

const COUNTRIES = 'AD AE AF AG AL AM AO AR AT AU AZ BA BB BD BE BF BG BH BI BJ BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CL CM CN CO CR CU CV CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FM FR GA GB GD GE GH GM GN GQ GR GT GW GY HK HN HR HT HU ID IE IL IN IQ IR IS IT JM JO JP KE KG KH KI KM KN KP KR KW KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MG MH MK ML MM MN MR MT MU MV MW MX MY MZ NA NE NG NI NL NO NP NR NZ OM PA PE PG PH PK PL PS PT PW PY QA RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SY SZ TD TG TH TJ TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VN VU WS XK YE ZA ZM ZW'.split(' ');
export function countries() {
  let names;
  try { names = new Intl.DisplayNames([locale()], { type: 'region' }); } catch { names = { of: (c) => c }; }
  return COUNTRIES.map((code) => ({ code, name: names.of(code) || code })).sort((a, b) => a.name.localeCompare(b.name, locale()));
}
export function countryName(code) {
  if (!code) return tr('Ohne Land', 'No country');
  try { return new Intl.DisplayNames([locale()], { type: 'region' }).of(code); } catch { return code; }
}
export const num = (n) => new Intl.NumberFormat(locale()).format(n).replace(/^-/, '−');
export const signed = (n) => (n > 0 ? `+${num(n)}` : n < 0 ? `−${num(-n)}` : '0');
