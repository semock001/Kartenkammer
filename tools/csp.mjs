#!/usr/bin/env node
/* Trägt den Prüfwert des Sandbox-Skripts in die Content-Security-Policy von index.html ein. */
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { SANDBOX_SCRIPT } from '../app/session/sandbox.js';

export const hash = `'sha256-${createHash('sha256').update(SANDBOX_SCRIPT).digest('base64')}'`;
const file = new URL('../index.html', import.meta.url);
const html = await readFile(file, 'utf8');
const next = html.replace(/script-src 'self' blob:(?: 'sha256-[^']+')?/, `script-src 'self' blob: ${hash}`);
if (process.argv.includes('--pruefen')) { if (next !== html) { console.error('index.html: Prüfwert veraltet, bitte node tools/csp.mjs ausführen'); process.exit(1); } } else { await writeFile(file, next); console.log(hash); }
