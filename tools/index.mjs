#!/usr/bin/env node
/* Baut packs/index.json: alle mitgelieferten Pakete samt Beschreibung. Nach jeder Änderung an packs/ ausführen. */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { validateManifest } from '../core/runtime.js';

const root = new URL('../packs/', import.meta.url);
const list = [];
for (const kind of ['games', 'cards', 'coins', 'ai']) {
  for (const name of (await readdir(new URL(`${kind}/`, root))).sort()) {
    let manifest;
    try { manifest = JSON.parse(await readFile(new URL(`${kind}/${name}/paket.json`, root), 'utf8')); } catch (e) { console.warn(`übersprungen: ${kind}/${name} (${e.message})`); continue; }
    const problems = validateManifest(manifest);
    if (problems.length) { console.error(`${kind}/${name}:\n  ${problems.join('\n  ')}`); process.exitCode = 1; continue; }
    list.push({ path: `packs/${kind}/${name}/`, manifest });
  }
}
await writeFile(new URL('index.json', root), JSON.stringify(list, null, 1) + '\n');
console.log(`${list.length} Pakete im Index`);
