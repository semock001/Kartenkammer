#!/usr/bin/env node
/* Packt jeden Ordner in examples/ als ZIP, damit man ihn in der App ausprobieren und herunterladen kann. */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { zip } from '../app/zip.js';

const root = new URL('../examples/', import.meta.url);

/** Mau-Mau als Vorlage: gleicher Code wie im Regal, aber unter eigener ID, damit man es umbauen und importieren kann. */
const source = new URL('../packs/games/mau-mau/', import.meta.url);
const template = {};
for (const f of (await readdir(source)).sort()) template[`mein-mau-mau/${f}`] = new Uint8Array(await readFile(new URL(f, source)));
const manifest = JSON.parse(new TextDecoder().decode(template['mein-mau-mau/paket.json']));
Object.assign(manifest, { id: 'mein-mau-mau', name: { de: 'Mein Mau-Mau', en: 'My Mau-Mau' }, author: 'dein Name' });
template['mein-mau-mau/paket.json'] = new TextEncoder().encode(JSON.stringify(manifest, null, 2));
await writeFile(new URL('mein-mau-mau.zip', root), Buffer.from(await zip(template).arrayBuffer()));
for (const entry of await readdir(root, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const files = {};
  for (const f of (await readdir(new URL(`${entry.name}/`, root))).sort()) files[`${entry.name}/${f}`] = new Uint8Array(await readFile(new URL(`${entry.name}/${f}`, root)));
  await writeFile(new URL(`${entry.name}.zip`, root), Buffer.from(await zip(files).arrayBuffer()));
  console.log(`${entry.name}.zip, ${Object.keys(files).length} Dateien`);
}
