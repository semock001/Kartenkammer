/*
 * Eigene Übersetzungen auf diesem Gerät: Verbesserungen an eingebauten Sprachen und ganz neue Sprachen.
 * Das Verzeichnis (Code, Name, Anzahl) steht bei den Einstellungen, die Texte in einer eigenen Datenbank, denn sie werden groß.
 *
 * Austauschformat, auch zum Einreichen (docs/UEBERSETZEN.md):
 *   { "format": "kartenkammer-uebersetzung", "version": 1, "sprache": "it", "name": "Italiano", "von": "…",
 *     "texte": { "app": { "New game": "Nuova partita" }, "skat": { … } } }
 */
import { read, write } from './store.js';
import { LANGS, problem } from './sprache.js';

export const FORMAT = 'kartenkammer-uebersetzung';
export const list = () => Object.entries(read('sprachen', {})).map(([code, l]) => ({ code, ...l }));
export const entry = (code) => read('sprachen', {})[code] || null;
const count = (texts) => Object.values(texts).reduce((n, d) => n + Object.keys(d).length, 0);
/** Sprachkürzel wie im Browser: it, pl, pt, zh-Hant, sr-Latn */
export const isCode = (code) => /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-[A-Z]{2})?$/.test(code);

let opening = null;
function db() {
  opening ||= new Promise((ok, fail) => { const r = indexedDB.open('kartenkammer-sprachen', 1); r.onupgradeneeded = () => r.result.createObjectStore('texte'); r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); }).catch((e) => { opening = null; throw e; });
  return opening;
}
async function store(mode, fn) { const d = await db(); return new Promise((ok, fail) => { const x = d.transaction('texte', mode); const q = fn(x.objectStore('texte')); x.oncomplete = () => ok(q?.result); x.onerror = x.onabort = () => fail(x.error); }); }

/** { texte: { bereich: { englisch: übersetzt } } } */
export async function load(code) { if (!entry(code)) return { texte: {} }; try { return { texte: (await store('readonly', (s) => s.get(code))) || {} }; } catch { return { texte: {} }; } }
export async function save(code, name, texte) {
  for (const [area, d] of Object.entries(texte)) if (!Object.keys(d).length) delete texte[area];
  await store('readwrite', (s) => s.put(texte, code)); const all = read('sprachen', {}); const n = count(texte);
  if (!n && LANGS[code]) delete all[code]; else all[code] = { name: LANGS[code]?.name || name, anzahl: n, wann: Date.now() }; write('sprachen', all); return n;
}
export async function drop(code) { await store('readwrite', (s) => s.delete(code)).catch(() => {}); const all = read('sprachen', {}); delete all[code]; write('sprachen', all); }

/** Datei zum Weitergeben. */
export const pack = (code, name, texte, by = '') => ({ format: FORMAT, version: 1, sprache: code, name, ...(by ? { von: by.slice(0, 60) } : {}), texte });
/** Prüft eine Datei. Gibt { sprache, name, von, texte, schlecht } zurück oder { fehler }. schlecht: so viele Einträge waren unbrauchbar. */
export function unpack(data) {
  if (!data || data.format !== FORMAT || typeof data.sprache !== 'string' || !isCode(data.sprache) || data.sprache === 'de' || data.sprache === 'en' || !data.texte || typeof data.texte !== 'object') return { fehler: 'format' };
  const texte = {}; let schlecht = 0;
  for (const [area, d] of Object.entries(data.texte)) {
    if (!/^[a-z][a-z\d-]{0,40}$/.test(area) || !d || typeof d !== 'object') { schlecht++; continue; }
    for (const [en, x] of Object.entries(d)) if (typeof x === 'string' && x.trim() && x.length < 4000 && en.length < 4000 && !problem(en, x, data.sprache)) (texte[area] ||= {})[en] = x; else schlecht++;
  }
  return { sprache: data.sprache, name: String(data.name || data.sprache).slice(0, 40), von: String(data.von || '').slice(0, 60), texte, anzahl: count(texte), schlecht };
}
