#!/usr/bin/env node
/* Prüft die Tagesaufgaben im Voraus: Die starke KI spielt jede Aufgabe auf dem Platz des Menschen. Schafft sie es nicht,
   bekommt der Tag andere Karten (nächste Variante). Das Ergebnis steht in app/tage.js, ein Zeichen je Tag ab dem 1.12.2026.
   Aufruf: node tools/tage.mjs <bis, z. B. 2027-12-31> [--neu]     setzt die Liste fort, mit --neu beginnt sie von vorn */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { task, shiftDay, dayNumber, isDay, FIRST, KINDS } from '../app/tag.js';
import { VARIANTS } from '../app/tage.js';
import { Table, think, fallbackBrain } from '../core/runtime.js';
import { loadPack } from './pruefen.mjs';

const NEED = 2; const TRIES = 5;   // zwei Siege in höchstens fünf Versuchen
const cache = new Map(); const pack = async (id) => { if (!cache.has(id)) cache.set(id, await loadPack(fileURLToPath(new URL(`../packs/games/${id}`, import.meta.url)))); return cache.get(id); };

export async function playDay(t, level = 3) {
  const p = await pack(t.game); const table = new Table({ game: p.game, manifest: p.manifest, players: t.players, options: t.options, rounds: t.rounds, seed: t.seed, single: true });
  if (table.state.sure) return true;   // der Löser hat schon einen Weg gefunden
  for (let n = 0; !table.over && n < 5000; n++) { if (table.roundOver) table.nextRound(); else if (table.auto()) table.runAuto(); else { const s = table.turns()[0]; table.act(s, think(table, s, p.brain || fallbackBrain, s ? 2 : level)); } }
  return table.over && (t.rounds === 1 ? !!table.result.winners?.includes(0) : table.totals[0] === Math.max(...table.totals));
}
async function good(t) { let won = 0; for (let n = 0; n < TRIES && won + TRIES - n >= NEED; n++) { won += await playDay(t); if (won >= NEED || (won && t.players === 1)) return true; } return false; }

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const end = process.argv[2]; if (!isDay(end)) { console.log('Aufruf: node tools/tage.mjs <bis, z. B. 2027-12-31> [--neu]'); process.exit(1); }
  const file = new URL('../app/tage.js', import.meta.url); const head = (await readFile(file, 'utf8')).split('export const')[0]; const out = process.argv.includes('--neu') ? { solo: '', tisch: '' } : { ...VARIANTS };
  const save = () => writeFile(file, `${head}export const VARIANTS = {\n${KINDS.map((k) => `  ${k}: '${out[k]}',`).join('\n')}\n};\n`);
  for (let i = 0; i <= dayNumber(end) - dayNumber(FIRST); i++) for (const kind of KINDS) {
    if (out[kind].length > i) continue; const key = shiftDay(FIRST, i); let v = 0; while (v < 35 && !await good(task(key, kind, v))) v++;
    out[kind] += v.toString(36); if (v) console.log(key, kind, task(key, kind).game, `Variante ${v}`); if (i % 10 === 0) await save();
  }
  await save(); console.log(`Geprüft bis ${end}`); process.exit(0);
}
