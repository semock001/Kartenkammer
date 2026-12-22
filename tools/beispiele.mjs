#!/usr/bin/env node
/* Packt jeden Ordner in examples/ als ZIP, damit man ihn in der App ausprobieren und herunterladen kann. */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { zip } from '../app/zip.js';

const root = new URL('../examples/', import.meta.url);
for (const entry of await readdir(root, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const files = {};
  for (const f of (await readdir(new URL(`${entry.name}/`, root))).sort()) files[`${entry.name}/${f}`] = new Uint8Array(await readFile(new URL(`${entry.name}/${f}`, root)));
  await writeFile(new URL(`${entry.name}.zip`, root), Buffer.from(await zip(files).arrayBuffer()));
  console.log(`${entry.name}.zip, ${Object.keys(files).length} Dateien`);
}
