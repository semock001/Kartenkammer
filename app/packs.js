/* Paketverwaltung: mitgelieferte Pakete aus packs/, importierte aus der Browser-Datenbank. */
import { validateManifest, missingFaces, buildDeck, face as faceOf, t, SUIT_NAMES, RANK_NAMES } from '../core/runtime.js';
import { Emitter } from './dom.js';
import { settings, setSetting } from './store.js';
import { unzip } from './zip.js';
import { tr, tx, say, translator, openArea } from './i18n.js';

const MAX_BYTES = 24 * 1024 * 1024;

export const events = new Emitter();
const packs = new Map();       // id → { id, kind, manifest, path, files, imported }
export let catalog = [];
export let phrases = [];
export let blocks = [];   // Bausteine für den Chat: Gruppen aus catalog/bausteine.json
export const useBlocks = (list) => { blocks = list; };

const dbOpen = () => new Promise((resolve, reject) => {
  const r = indexedDB.open('kartenkammer', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('packs', { keyPath: 'id' });
  r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
});
async function db(mode, fn) {
  const d = await dbOpen();
  try { return await new Promise((resolve, reject) => { const tx = d.transaction('packs', mode); const req = fn(tx.objectStore('packs')); tx.oncomplete = () => resolve(req?.result); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); }); } finally { d.close(); }
}

export async function loadPacks() {
  const [index, cat, phr, blk] = await Promise.all(['packs/index.json', 'catalog/games.json', 'catalog/phrases.json', 'catalog/bausteine.json'].map((u) => fetch(u).then((r) => { if (!r.ok) throw new Error(u); return r.json(); })));
  catalog = cat; phrases = phr; useBlocks(blk.gruppen);
  for (const { path, manifest, lessons } of index) packs.set(manifest.id, { id: manifest.id, kind: manifest.kind, manifest, path, ...(lessons ? { lessons } : {}), imported: false });   // lessons: wie viele Lektionen das Tutorial hat
  try { for (const p of (await db('readonly', (s) => s.getAll())) || []) if (!packs.has(p.id) || packs.get(p.id).imported) packs.set(p.id, { ...p, imported: true }); } catch { /* ohne Datenbank nur mitgelieferte */ }
}

export const all = (kind) => [...packs.values()].filter((p) => !kind || p.kind === kind);
export const pack = (id) => packs.get(id) || null;
export const game = (id) => { const p = packs.get(id); return p?.kind === 'game' ? p : null; };

const urls = new Map();
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', js: 'text/javascript', json: 'application/json', md: 'text/plain' };
/** Adresse einer Datei aus einem Paket. SVG ist bewusst nicht erlaubt (könnte Skripte enthalten). */
export function fileUrl(p, name) {
  if (!name) return '';
  if (!p.imported) return new URL(p.path + name, document.baseURI).href;
  const key = `${p.id}/${name}`;
  if (!urls.has(key)) { const data = p.files[name]; if (!data) return ''; urls.set(key, URL.createObjectURL(new Blob([data], { type: MIME[name.split('.').pop().toLowerCase()] || 'application/octet-stream' }))); }
  return urls.get(key);
}
export async function fileText(p, name) {
  if (p.imported) return new TextDecoder().decode(p.files[name] || new Uint8Array());
  const r = await fetch(p.path + name); if (!r.ok) throw new Error(name); return r.text();
}

/* ---------------------------------------------------------------- Import */
export class ImportError extends Error { constructor(list) { super(list.join('\n')); this.list = list; } }

export async function importZip(buffer) {
  if (buffer.byteLength > MAX_BYTES) throw new ImportError([tr('Das Paket ist größer als 24 MB.', 'The pack is larger than 24 MB.')]);
  let files;
  try { files = await unzip(buffer); } catch (e) { throw new ImportError([e.message === 'too-big' ? tr('Das Paket ist größer als 24 MB oder enthält zu viele Dateien.', 'The pack is larger than 24 MB or contains too many files.') : tr('Die Datei ist kein lesbares ZIP.', 'The file is not a readable ZIP.')]); }
  const at = Object.keys(files).filter((n) => n.split('/').pop() === 'paket.json').sort((a, b) => a.length - b.length)[0];
  if (!at) throw new ImportError([tr('Im ZIP fehlt die Datei paket.json.', 'The ZIP has no paket.json.')]);
  const prefix = at.slice(0, -'paket.json'.length);
  const inside = {};
  for (const [n, d] of Object.entries(files)) if (n.startsWith(prefix)) inside[n.slice(prefix.length)] = d;
  return importFiles(inside);
}

export async function importUrl(address) {
  let url;
  try { url = new URL(address); } catch { throw new ImportError([tr('Das ist keine gültige Adresse.', 'That is not a valid address.')]); }
  // GitHub-Seiten auf die Rohdateien umbiegen
  const gh = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:blob|tree)\/([^/]+)\/(.*)$/.exec(url.href);
  if (gh) url = new URL(`https://raw.githubusercontent.com/${gh[1]}/${gh[2]}/${gh[3]}/${gh[4]}`);
  const get = async (u) => { const r = await fetch(u, { credentials: 'omit', referrerPolicy: 'no-referrer' }); if (!r.ok) throw new Error(String(r.status)); if (Number(r.headers.get('content-length')) > MAX_BYTES) throw new ImportError([tr('Das Paket ist größer als 24 MB.', 'The pack is larger than 24 MB.')]); return r.arrayBuffer(); };
  try {
    if (/\.zip$/i.test(url.pathname)) return await importZip(await get(url));
    if (!/paket\.json$/.test(url.pathname)) url.pathname = `${url.pathname.replace(/\/?$/, '/')}paket.json`;
    const files = { 'paket.json': new Uint8Array(await get(url)) };
    const manifest = JSON.parse(new TextDecoder().decode(files['paket.json']));
    const problems = validateManifest(manifest, settings.lang);
    if (problems.length) throw new ImportError(problems);
    for (const n of wanted(manifest)) files[n] = new Uint8Array(await get(new URL(n, url)));
    return await importFiles(files);
  } catch (e) {
    if (e instanceof ImportError) throw e;
    throw new ImportError([tr('Unter dieser Adresse ist kein Paket erreichbar. Der Anbieter muss Abrufe von anderen Seiten erlauben (GitHub tut das).', 'No pack can be reached at this address. The provider must allow requests from other sites (GitHub does).')]);
  }
}

const wanted = (m) => [...new Set([m.entry, m.ai, m.back, m.sheet?.image, ...Object.values(m.rules || {}), ...Object.values(m.faces || {}), ...Object.values(m.suits || {}), ...(m.coins || []).map((c) => c.image), ...(m.characters || []).map((c) => c.portrait)].filter(Boolean))];

async function importFiles(files) {
  let manifest;
  try { manifest = JSON.parse(new TextDecoder().decode(files['paket.json'])); } catch { throw new ImportError([tr('paket.json ist kein gültiges JSON.', 'paket.json is not valid JSON.')]); }
  const problems = validateManifest(manifest, settings.lang);
  if (!problems.length) for (const n of wanted(manifest)) if (!files[n]) problems.push(tr(`Datei fehlt: ${n}`, `Missing file: ${n}`));
  const old = packs.get(manifest.id);
  if (old && !old.imported) problems.push(tr(`Die ID „${manifest.id}“ gehört zu einem mitgelieferten Paket. Nimm eine andere.`, `The id “${manifest.id}” belongs to a built-in pack. Choose another one.`));
  if (problems.length) throw new ImportError(problems);
  const keep = {};
  for (const n of ['paket.json', ...wanted(manifest)]) keep[n] = files[n];
  const record = { id: manifest.id, kind: manifest.kind, manifest, files: keep, at: Date.now() };
  if (manifest.entry) {
    const { LocalSession } = await import('./session/local.js');
    try { await LocalSession.probe({ ...record, imported: true }); } catch (e) { throw new ImportError([tr(`Der Programmcode läuft nicht: ${e.message}`, `The code does not run: ${e.message}`)]); }
  }
  forget(manifest.id);
  try { await db('readwrite', (s) => s.put(record)); } catch { /* bleibt bis zum Neuladen */ }
  packs.set(manifest.id, { ...record, imported: true });
  events.emit('change');
  return packs.get(manifest.id);
}
function forget(id) { for (const [k, u] of urls) if (k.startsWith(`${id}/`)) { URL.revokeObjectURL(u); urls.delete(k); } }
export async function removePack(id) {
  const p = packs.get(id);
  if (!p?.imported) return;
  packs.delete(id); forget(id);
  try { await db('readwrite', (s) => s.delete(id)); } catch { /* egal */ }
  if (settings.cards === id) setSetting('cards', '');
  if (settings.coins === id) setSetting('coins', 'messingtaler');
  events.emit('change');
}

/* ---------------------------------------------------------- Karten, Münzen, Figuren */
export const standardCards = () => packs.get(settings.lang === 'de' ? 'kammerblatt' : 'kammerblatt-int');
/**
 * Manche Spiele gehören zu einem bestimmten Bild, Schafkopf etwa zum deutschen Blatt. Solange
 * niemand selbst ein Kartenset gewählt hat, gilt am Tisch der Wunsch des Spiels (manifest.cards).
 */
let wish = null;
export const forGame = (manifest) => { wish = manifest?.cards || null; openArea(manifest?.id || null); };
const setOf = (id) => (packs.get(id)?.kind === 'cards' ? packs.get(id) : null);
/** "only": Das Spiel hat ein eigenes Blatt (Quartett), da hilft kein anderes Kartenset. */
export const currentCards = () => setOf(wish?.only) || setOf(settings.cards) || setOf(wish?.prefer) || standardCards();
/** Kartensets zum Aussuchen: ohne die, die nur zu einem bestimmten Spiel gehören. */
export const cardSets = () => all('cards').filter((p) => !p.manifest.for);
/** Zusammengehörige Sets mit B D K und J Q K: „glatt“ und „glatt-int“ sind eine Familie. */
export const familyOf = (id) => String(id || '').replace(/-int$/, '');
/** Das Set der Familie mit den Buchstaben der eingestellten Sprache, sonst das Set selbst. */
export const inLanguage = (id) => { const own = settings.lang === 'de' ? familyOf(id) : `${familyOf(id)}-int`; return setOf(own) ? own : id; };
export const missing = (cardPack, gameManifest) => missingFaces(cardPack.manifest, gameManifest.deck).length;

const styleCache = new Map();
/** CSS-Eigenschaften, die ein Blatt (oder null = Rückseite) zeichnen. */
export function faceStyle(face, set = currentCards()) {
  const key = `${set.id}|${face}`;
  if (styleCache.has(key)) return styleCache.get(key);
  const m = set.manifest;
  const base = { imageRendering: m.pixelated ? 'pixelated' : 'auto', backgroundRepeat: 'no-repeat' };
  let style;
  if (face == null) style = { ...base, backgroundImage: `url("${fileUrl(set, m.back)}")`, backgroundSize: '100% 100%' };
  else if (m.sheet && m.sheet.order.includes(face)) {
    const i = m.sheet.order.indexOf(face); const cols = m.sheet.columns; const rows = Math.ceil(m.sheet.order.length / cols);
    style = { ...base, backgroundImage: `url("${fileUrl(set, m.sheet.image)}")`, backgroundSize: `${cols * 100}% ${rows * 100}%`, backgroundPosition: `${cols > 1 ? (i % cols) / (cols - 1) * 100 : 0}% ${rows > 1 ? Math.floor(i / cols) / (rows - 1) * 100 : 0}%` };
  } else if (face[0] === 'X' && face !== 'X1') style = faceStyle('X1', set);
  else if (m.faces?.[face]) style = { ...base, backgroundImage: `url("${fileUrl(set, m.faces[face])}")`, backgroundSize: '100% 100%' };
  else if (set !== standardCards()) style = faceStyle(face, standardCards());
  else style = { ...base, backgroundColor: '#fff' };
  styleCache.set(key, style);
  return style;
}
events.on('change', () => styleCache.clear());
/** Rückseite am Tisch: der gewählte Kartenrücken, sonst der des Kartensets. Ein Spiel mit eigenem Blatt (Quartett) behält seinen. */
export function backStyle() {
  const set = currentCards(); const own = faceStyle(null, set); const { w, h } = set.manifest.size;
  return settings.back && !setOf(wish?.only) && Math.abs(h / w - 1.4) < 0.03 ? { ...own, imageRendering: 'pixelated', backgroundImage: `url("assets/backs/${settings.back}.png")` } : own;
}

export const cardRatio = (set = currentCards()) => set.manifest.size.h / set.manifest.size.w;

/** Name einer Karte im gewählten Kartenset, z. B. „Eichel Ober“. */
export function cardLabel(id) {
  const f = faceOf(id); const own = wish?.titles?.[f] || currentCards().manifest.titles?.[f]; if (own) return tx(own); if (f[0] === 'X') return 'Joker'; if (!SUIT_NAMES[f[0]] || !RANK_NAMES[f[1]]) return tr('Karte', 'Card');
  const names = suitRename(); const to = translator(); if (to) { const own = say(`${RANK_NAMES[f[1]].en} of ${SUIT_NAMES[f[0]].en.toLowerCase()}`); return names ? to.deck(own, names) : own; }
  const german = settings.lang === 'de'; const pick = (k) => t(names?.[k] || SUIT_NAMES[k] || RANK_NAMES[k], german ? 'de' : 'en'); return german ? `${pick(f[0])}-${pick(f[1])}` : `${pick(f[1])} of ${pick(f[0])}`;
}
/** Buchstabe, der bei Bube, Dame oder König in der Kartenecke steht. */
export const rankLetter = (r) => currentCards().manifest.letters?.[r] || t(suitRename()?.[r] || RANK_NAMES[r], settings.lang === 'de' ? 'de' : 'en').charAt(0);   // das Kartenbild kennt nur B D K und J Q K
/** Eigene Farbnamen des Kartensets (z. B. Eichel statt Kreuz) oder null. */
export const suitRename = () => { const { id, names } = currentCards().manifest; return names ? { ...names, ...(id === wish?.prefer && wish.names || {}) } : null; };   // die Namen des Spiels gelten nur für sein eigenes Kartenbild
/** Kleines Bild einer Farbe, wenn das Kartenset eigene mitbringt. */
export const suitImage = (code) => { const set = currentCards(); const file = set.manifest.suits?.[code]; return file ? fileUrl(set, file) : null; };

export function coinSet() { const p = packs.get(settings.coins); return p?.kind === 'coins' ? p : packs.get('messingtaler'); }
/** Zerlegt einen Betrag in Münzen, größte zuerst. */
export function coinsFor(amount) {
  const set = coinSet(); const list = set.manifest.coins.slice().sort((a, b) => b.value - a.value); const out = []; let rest = Math.max(0, Math.round(amount));
  for (const c of list) { const n = Math.floor(rest / c.value); rest -= n * c.value; if (n) out.push({ value: c.value, n, url: fileUrl(set, c.image) }); }
  return out;
}

export function characters(gameId) {
  return all('ai').filter((p) => { const g = p.manifest.games; return !g || g.includes('*') || !gameId || g.includes(gameId); })
    .flatMap((p) => p.manifest.characters.map((c) => ({ ...c, pack: p.id, key: `${p.id}/${c.id}`, url: c.portrait ? fileUrl(p, c.portrait) : 'assets/avatars/drache.png', hasBrain: !!p.manifest.entry, imported: p.imported })));
}
export const character = (key) => characters().find((c) => c.key === key || c.id === key) || characters()[0];
export const AVATARS = ['fuchs', 'eule', 'baer', 'frosch', 'hase', 'rabe', 'igel', 'drache'];
/** Zum Freischalten, siehe erfolge.js. */
export const EXTRA_AVATARS = ['otter', 'dachs', 'wolf', 'phoenix', 'krake', 'loewe'];
export const avatarUrl = (id) => `assets/avatars/${AVATARS.includes(id) || EXTRA_AVATARS.includes(id) ? id : 'fuchs'}.png`;

/** Beispielkarten für Vorschauen. */
export const sampleFaces = (deck) => (deck ? [...new Set(buildDeck(deck).map(faceOf))].slice(-4) : ['CJ', 'SQ', 'HK', 'DA']);
