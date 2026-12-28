#!/usr/bin/env node
/* Prüft die Tagesaufgaben im Voraus: Die KI spielt jede Aufgabe auf dem Platz des Menschen. Schafft sie es nicht oft genug,
   bekommt der Tag andere Karten (nächste Variante). Dabei fällt auch auf, welche Zusatzaufgaben mit diesen Karten gelingen.
   Das Ergebnis steht in app/tage.js, ein Zeichen je Tag ab dem 1.12.2026.
   Aufruf: node tools/tage.mjs <bis, z. B. 2027-12-31> [--ab 2027-01-01]     setzt die Liste fort. Mit --ab werden die Tage ab da neu geprüft */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { task, extrasOf, reached, shiftDay, dayNumber, isDay, FIRST, PLAN, KINDS } from '../app/tag.js';
import { VARIANTS } from '../app/tage.js';
import { Table, makeRng, fallbackBrain } from '../core/runtime.js';
import { loadPack } from './pruefen.mjs';
import { playMatch, hurry } from './erfolge.mjs';

/* So oft muss es gelingen: [Siege, Versuche, Stärke auf dem Platz des Menschen]. Wo viel Glück im Spiel ist oder Kinder mitspielen, muss schon die mittlere
   Stärke meistens gewinnen: Dann liegt es an den Karten dieses Tages und nicht am Zufall. In Echtzeit ist die Uhr der Gegner auf „Ruhig“ gestellt, Menschen sind schneller. */
const USUAL = [2, 5, 3]; const LUCKY = [3, 5, 2];
const FAIR = { krieg: LUCKY, baccarat: LUCKY, blackjack: LUCKY, 'siebzehn-und-vier': LUCKY, 'schwarzer-peter': LUCKY, schlafmuetze: LUCKY, 'go-fish': LUCKY, quartett: LUCKY, 'paare-finden': [2, 5, 2], speed: [2, 5, 2], schwimmen: [2, 5, 2] };
const DEAL_MS = 600;   // länger soll das Geben einer Patience hier nicht dauern, ein Handy braucht viermal so lange
const cache = new Map(); const pack = async (id) => { if (!cache.has(id)) cache.set(id, await loadPack(fileURLToPath(new URL(`../packs/games/${id}`, import.meta.url)))); return cache.get(id); };

/** Spielt eine Aufgabe einmal. feats: was auf dem Platz des Menschen dabei gelungen ist. */
export async function playDay(t, level = 3, rng = Math.random) {
  const p = await pack(t.game); const feats = new Set(); const cpu = process.cpuUsage(); const table = new Table({ game: p.game, manifest: p.manifest, players: t.players, options: t.options, rounds: t.rounds, seed: t.seed, single: true });
  if (table.state.sure) { const x = process.cpuUsage(cpu); return { won: (x.user + x.system) / 1000 < DEAL_MS || t.key < PLAN, sure: true, feats }; }   // der Löser hat schon einen Weg gefunden
  const done = playMatch(table, p.brain || fallbackBrain, (s) => (s ? 2 : level), rng, (r) => r.feats?.[0]?.forEach((f) => feats.add(f)));
  return { won: done && reached(t, { totals: table.totals, winners: table.result.winners, teams: table.teams }), feats };
}
/** Genug Siege? Hört auf, sobald es feststeht. seen zählt die Erfolge aller Versuche mit. */
async function good(t, seen) {
  const [need, tries, level] = t.players > 1 ? FAIR[t.game] || USUAL : [1, 5, 3]; let won = 0; let n = 0;
  for (; n < tries && won < need && won + tries - n >= need; n++) { const r = await playDay(t, level, makeRng(`${t.seed} probe ${n}`)); won += r.won; if (r.sure) return r.won; r.feats.forEach((f) => { seen[f] = (seen[f] || 0) + 1; }); }
  return won >= need;
}
/** Ungefähr jeder zweite Tag bekommt eine Zusatzaufgabe: eine, die beim Prüfen mindestens zweimal gelungen ist, reihum aus der Liste des Spiels. 0 heißt keine. */
async function bonus(t, seen) {
  const list = extrasOf(t.key); const rng = makeRng(`zusatz ${t.key}`); if (!list.length || rng() < 0.4) return 0; const level = (FAIR[t.game] || USUAL)[2]; const turn = list.map((_, i) => (i + dayNumber(t.key)) % list.length);
  for (let n = 0; n < 5; n++) { const i = turn.find((k) => seen[list[k]] >= 2); if (i !== undefined) return i + 1; (await playDay(t, level, makeRng(`${t.seed} zusatz ${n}`))).feats.forEach((f) => { seen[f] = (seen[f] || 0) + 1; }); }
  const i = turn.find((k) => seen[list[k]] >= 2); return i === undefined ? 0 : i + 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const end = process.argv[2]; const at = process.argv.indexOf('--ab'); const from = at > 0 ? process.argv[at + 1] : null;
  if (!isDay(end) || (from && !isDay(from))) { console.log('Aufruf: node tools/tage.mjs <bis, z. B. 2027-12-31> [--ab 2027-01-01]'); process.exit(1); }
  if (from && from < PLAN) { console.log(`Tage vor dem ${PLAN} bleiben, wie sie sind.`); process.exit(1); }
  const file = new URL('../app/tage.js', import.meta.url); const head = (await readFile(file, 'utf8')).split('export const')[0]; const index = (key) => dayNumber(key) - dayNumber(FIRST); const LISTS = [...KINDS, 'zusatz'];
  const out = Object.fromEntries(LISTS.map((k) => [k, (VARIANTS[k] || '').slice(0, from ? index(from) : undefined)])); out.zusatz = out.zusatz.padEnd(index(PLAN), '0');
  const save = () => writeFile(file, `${head}export const VARIANTS = {\n${LISTS.map((k) => `  ${k}: '${out[k]}',`).join('\n')}\n};\n`);
  hurry(8);   // Die KI überlegt kürzer. Das spart Rechenzeit, und was sie so schafft, schafft ein Mensch erst recht
  for (let i = 0; i <= index(end); i++) {
    const key = shiftDay(FIRST, i);
    for (const kind of KINDS) {
      if (out[kind].length > i) continue; let v = 0; let seen = {}; while (v < 35 && !await good(task(key, kind, v), seen)) { v++; seen = {}; }
      out[kind] += v.toString(36); const extra = kind === 'tisch' && key >= PLAN ? await bonus(task(key, kind, v), seen) : 0; if (kind === 'tisch' && out.zusatz.length === i) out.zusatz += extra.toString(36);
      if (v > 9 || (kind === 'tisch' && i % 10 === 0)) console.log(key, kind, task(key, kind).game, `Variante ${v}`, extra ? `Zusatz ${extrasOf(key)[extra - 1]}` : '');
    }
    if (i % 5 === 0) await save();
  }
  await save(); console.log(`Geprüft bis ${end}`); process.exit(0);
}
