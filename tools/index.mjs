#!/usr/bin/env node
/* Baut packs/index.json, precache.json und den Stand in sw.js. Vor jeder Veröffentlichung ausführen.
   Mit --pruefen wird nichts geschrieben, nur gemeldet, was veraltet ist. */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { validateManifest } from '../core/runtime.js';

const root = new URL('../packs/', import.meta.url);
const check = process.argv.includes('--pruefen');   // nur nachsehen, ob alles aktuell ist
async function save(url, text) {
  const old = await readFile(url, 'utf8').catch(() => '');
  if (old === text) return;
  if (check) { console.error(`${url.pathname.split('/').at(-1)} ist veraltet. Bitte node tools/index.mjs ausführen.`); process.exitCode = 1; } else await writeFile(url, text);
}
const list = [];
for (const kind of ['games', 'cards', 'coins', 'ai']) {
  for (const name of (await readdir(new URL(`${kind}/`, root))).sort()) {
    let manifest;
    try { manifest = JSON.parse(await readFile(new URL(`${kind}/${name}/paket.json`, root), 'utf8')); } catch (e) { console.warn(`übersprungen: ${kind}/${name} (${e.message})`); continue; }
    const problems = validateManifest(manifest);
    if (problems.length) { console.error(`${kind}/${name}:\n  ${problems.join('\n  ')}`); process.exitCode = 1; continue; }
    const lessons = manifest.lessons ? JSON.parse(await readFile(new URL(`${kind}/${name}/${manifest.lessons}`, root), 'utf8')).lessons.length : 0;   // Für die Erfolge: Wann ist ein Tutorial ganz geschafft?
    list.push({ path: `packs/${kind}/${name}/`, manifest, ...(lessons ? { lessons } : {}) });
  }
}
await save(new URL('index.json', root), JSON.stringify(list, null, 1) + '\n');
console.log(`${list.length} Pakete im Index`);

// Liste aller Dateien für den Offline-Betrieb (sw.js)
const base = new URL('../', import.meta.url);
const files = ['index.html', 'manifest.webmanifest', 'docs/IMPRESSUM.md', 'docs/DATENSCHUTZ.md'];
async function walk(dir) {
  for (const e of (await readdir(new URL(dir, base), { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (e.isDirectory()) { if (`${dir}${e.name}` !== 'assets/fonts/sprachen') await walk(`${dir}${e.name}/`); }   // Schriften für einzelne Sprachen kommen mit der Sprache
    else if (!/\.(txt|map)$/.test(e.name)) files.push(`${dir}${e.name}`);
  }
}
for (const dir of ['app/', 'assets/', 'catalog/', 'core/', 'packs/']) await walk(dir);
await save(new URL('precache.json', base), JSON.stringify(files, null, 0) + '\n');
// Neuer Stand, neuer Speichername: So holen Geräte neue Spiele auch für den Offline-Betrieb nach.
const hash = createHash('sha256');
for (const f of files) if (f !== 'app/stand.js') hash.update(f).update(await readFile(new URL(f, base)));
// Weitere Sprachen stehen nicht in der Liste, die holt sw.js erst nach der Auswahl. Ändern sie sich, ist es trotzdem ein neuer Stand.
for (const lang of (await readdir(new URL('sprachen/', base), { withFileTypes: true })).filter((e) => e.isDirectory() && !['neu', 'quelle'].includes(e.name)).map((e) => e.name).sort()) for (const f of (await readdir(new URL(`sprachen/${lang}/`, base))).sort()) hash.update(f).update(await readFile(new URL(`sprachen/${lang}/${f}`, base)));
const sw = new URL('sw.js', base); const id = hash.digest('hex').slice(0, 10);
await save(sw, (await readFile(sw, 'utf8')).replace(/kartenkammer-[\w]+/, `kartenkammer-${id}`));
await save(new URL('app/stand.js', base), `/* Kennung dieses Stands, erzeugt von tools/index.mjs. Steht in den Einstellungen und unter /health. */\nexport const STAND = '${id.slice(0, 7)}';\n`);
console.log(`${files.length} Dateien für den Offline-Betrieb, Stand ${id}`);
