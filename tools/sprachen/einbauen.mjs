#!/usr/bin/env node
/*
 * Übersetzungen ins Repo übernehmen und prüfen (docs/UEBERSETZEN.md).
 *
 *   node tools/sprachen/einbauen.mjs                    alle Dateien aus sprachen/neu/ einbauen, Verzeichnis und Abdeckung schreiben
 *   node tools/sprachen/einbauen.mjs datei.json …       bestimmte Dateien aus der Übersetzungswerkstatt einbauen
 *   node tools/sprachen/einbauen.mjs --pruefen          nichts schreiben, nur melden, was nicht stimmt
 * Schreibt auch sprachen/quelle/, die Vorlage für die Übersetzungswerkstatt in der App.
 *
 * sprachen/<code>/start.json      { "app": { englisch: übersetzt }, "<spiel>": { … }, "geschlecht": { "f": "wort wort" } }
 * sprachen/<code>/<spiel>.json    { "lektion": { … }, "regeln": { … } }
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { LANGS, isSource, problem } from '../../app/sprache.js';
import { unpack } from '../../app/eigene.js';
import { collect, games } from './quelle.mjs';

const root = new URL('../../sprachen/', import.meta.url); const check = process.argv.includes('--pruefen'); const files = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const load = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {}); const nice = (o) => `${JSON.stringify(o, null, 1)}\n`;
let bad = 0; const fail = (...a) => { bad++; if (bad <= 40) console.error('✗', ...a); };

const source = collect(); const ids = games();
/** Bereich im Quelltext → Datei und Schlüssel */
const placeOf = (area) => { const [kind, id] = area.split('/'); return kind === 'app' ? ['start', 'app'] : kind === 'spiel' ? ['start', id] : [id, kind]; };
const wanted = new Map(); for (const [area, map] of source) for (const en of map.keys()) wanted.set(`${area} ${en}`, placeOf(area));
const areasOf = new Map(); for (const [area, map] of source) for (const en of map.keys()) (areasOf.get(en) || areasOf.set(en, []).get(en)).push(area);

function read(lang) { const all = { start: load(new URL(`${lang}/start.json`, root)) }; for (const id of ids) all[id] = load(new URL(`${lang}/${id}.json`, root)); return all; }
/** Schreibt in der Reihenfolge des Quelltexts, damit Änderungen in Git lesbar bleiben. Was es dort nicht mehr gibt, fällt weg. */
function write(lang, all) {
  const out = { start: all.start.geschlecht ? { geschlecht: all.start.geschlecht } : {} };
  for (const [area, map] of source) { const [file, key] = placeOf(area); for (const en of map.keys()) { const x = all[file]?.[key]?.[en]; if (x) ((out[file] ||= {})[key] ||= {})[en] = x; } }
  mkdirSync(new URL(`${lang}/`, root), { recursive: true });
  for (const id of ['start', ...ids]) { const f = new URL(`${lang}/${id}.json`, root); if (out[id] && Object.keys(out[id]).length) writeFileSync(f, nice(out[id])); else if (existsSync(f)) rmSync(f); }
}
function take(data, name) {
  const got = unpack(data); if (got.fehler) { fail(`${name}: das ist keine Übersetzungsdatei der Kartenkammer`); return; }
  if (!LANGS[got.sprache] && check) { console.log(`${name}: ${got.anzahl} Texte für die neue Sprache ${got.name} (${got.sprache})${got.von ? ` von ${got.von}` : ''}${got.schlecht ? `, ${got.schlecht} unbrauchbar` : ''}`); return; }
  if (!LANGS[got.sprache]) { fail(`${name}: Die Sprache „${got.sprache}“ (${got.name}) ist noch nicht eingebaut. Bitte zuerst in app/sprache.js unter LANGS eintragen.`); return; }
  if (got.schlecht) console.warn(`${name}: ${got.schlecht} Einträge passen nicht zum Muster und bleiben weg.`);
  const all = read(got.sprache); let n = 0; let old = 0;
  for (const [area, d] of Object.entries(got.texte)) for (const [en, x] of Object.entries(d)) {
    const to = (areasOf.get(en) || []).filter((a) => area === 'app' ? a === 'app' : a.split('/')[1] === area); if (!to.length) { old++; continue; }
    for (const a of to) { const [file, key] = placeOf(a); ((all[file] ||= {})[key] ||= {})[en] = x; n++; }
  }
  if (!check) write(got.sprache, all); console.log(`${name}: ${n} Texte für ${LANGS[got.sprache].name}${got.von ? ` von ${got.von}` : ''}${old ? `, ${old} gibt es im Quelltext nicht mehr` : ''}`);
}

const inbox = new URL('neu/', root); const waiting = files.length ? files : existsSync(inbox) ? readdirSync(inbox).filter((f) => f.endsWith('.json')).map((f) => new URL(f, inbox)) : [];
for (const f of waiting) { let data; try { data = JSON.parse(readFileSync(f, 'utf8')); } catch (e) { fail(`${f}: kein gültiges JSON (${e.message})`); continue; } take(data, basename(String(f))); if (!files.length && !check && !bad) rmSync(f); }

// Vorlage für die Werkstatt in der App: { spiel: { englisch: deutsch }, lektion: …, regeln: … }
const template = new Map(); for (const [area, map] of source) { const [kind, id = 'app'] = area.split('/'); if (!template.has(id)) template.set(id, {}); template.get(id)[kind] = Object.fromEntries([...map].map(([en, x]) => [en, x.de === en || /\$\{|`|\?\s*'|=>|\w\(/.test(x.de) ? '' : x.de])); }
if (!check) mkdirSync(new URL('quelle/', root), { recursive: true });
for (const [id, d] of template) { const f = new URL(`quelle/${id}.json`, root); const text = nice(d); if (check) { if ((existsSync(f) ? readFileSync(f, 'utf8') : '') !== text) fail(`sprachen/quelle/${id}.json ist veraltet. Bitte node tools/sprachen/einbauen.mjs ausführen.`); } else writeFileSync(f, text); }

// Alles prüfen, Verzeichnis schreiben
const index = {}; const total = [...source.values()].reduce((n, m) => n + m.size, 0);
for (const lang of Object.keys(LANGS).filter((l) => !isSource(l))) {
  if (!existsSync(new URL(`${lang}/`, root))) { if (check) fail(`sprachen/${lang}/ fehlt`); continue; }
  const all = read(lang); let have = 0; const missing = {};
  for (const [area, map] of source) { const [file, key] = placeOf(area); const d = all[file]?.[key] || {}; for (const en of map.keys()) { const x = d[en]; if (!x) { missing[area] = (missing[area] || 0) + 1; continue; } have++; const p = problem(en, x, lang); if (p) fail(`${lang} ${area}: ${p.what} (${p.kind}) in „${x.slice(0, 80)}“`); } }
  for (const [file, d] of Object.entries(all)) for (const [key, texts] of Object.entries(d)) { if (key === 'geschlecht') continue; const known = [...source].filter(([a]) => { const [f, k] = placeOf(a); return f === file && k === key; }).map(([, m]) => m); for (const en of Object.keys(texts)) if (!known.some((m) => m.has(en))) { if (check) console.warn(`${lang} ${file}/${key}: gibt es nicht mehr: „${en.slice(0, 60)}“`); } }
  index[lang] = { dateien: readdirSync(new URL(`${lang}/`, root)).filter((f) => f.endsWith('.json')).sort(), ...(LANGS[lang].fonts ? { schriften: LANGS[lang].fonts.map((f) => `assets/fonts/sprachen/${f}.woff2`) } : {}), fertig: Math.floor((have / total) * 1000) / 10 };
  const gaps = Object.entries(missing).sort((a, b) => b[1] - a[1]); console.log(`${LANGS[lang].name}: ${have} von ${total} Texten (${index[lang].fertig} %)${gaps.length ? `, es fehlen: ${gaps.slice(0, 6).map(([a, n]) => `${a} ${n}`).join(', ')}${gaps.length > 6 ? ' …' : ''}` : ''}`);
}
const at = new URL('index.json', root); const text = nice(index); if (check) { if ((existsSync(at) ? readFileSync(at, 'utf8') : '') !== text) fail('sprachen/index.json ist veraltet. Bitte node tools/sprachen/einbauen.mjs ausführen.'); } else { mkdirSync(root, { recursive: true }); writeFileSync(at, text); }
if (bad) { console.error(`${bad} Fehler`); process.exitCode = 1; }
