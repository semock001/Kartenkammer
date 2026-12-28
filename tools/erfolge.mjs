#!/usr/bin/env node
/* Wie oft gelingen die besonderen Leistungen (feats)? Die KI spielt ganze Partien gegen sich selbst, auf jedem Platz eine andere Stärke.
   Aufruf: node tools/erfolge.mjs [spiel …] [--sekunden 20] [--partien 400] [--eile 6]     ohne Namen: alle Spiele
   Ausgabe: Anteil der Partien je Sitz, in denen etwas gelang. Nie und fast immer sind beide verdächtig.
   --eile lässt die Uhr für die KI schneller laufen: Sie überlegt kürzer und spielt etwas schwächer. */
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Table, think, fallbackBrain, usualPlayers, makeRng, LiveClock } from '../core/runtime.js';
import { loadPack } from './pruefen.mjs';

/* Leistungen, die es nur in einer Spielart gibt, brauchen einen Tisch mit dieser Spielart. Alle anderen Spiele laufen mit den üblichen Regeln. */
const TABLES = {
  belote: [{}, { options: { art: 'coinche' } }], baccarat: [{}, { options: { art: 'chemin' }, players: 4 }], briscola: [{}, { players: 4 }, { players: 5 }], canasta: [{ players: 4 }, { players: 2, options: { ziel: 2000 } }], durak: [{}, { options: { schieben: 'karte' } }], freecell: [{}, { options: { zellen: 3 } }, { options: { zellen: 2 } }, { options: { art: 'eightoff' } }],
  'go-fish': [{}, { players: 4 }], jass: [{}, { options: { art: 'differenzler' } }], pyramide: [{}, { options: { runden: 1 } }, { options: { art: 'giza' } }], quartett: [{}, { options: { art: 'trumpf' } }], solitaer: [{}, { options: { ziehen: 3 } }, { options: { art: 'neun' } }], spider: [{}, { options: { farben: 2 } }, { options: { art: 'skorpion' } }],
  schlafmuetze: [{}, { options: { taeuschen: true } }], whist: [{}, { options: { art: 'knockout' }, players: 4 }], 'paare-finden': [{}, { players: 1 }, { players: 3 }], praesident: [{ rounds: 8 }], scopa: [{}, { players: 2 }], pisti: [{}, { players: 2 }], 'mau-mau': [{}, { players: 4 }],
};

/** Die Uhr läuft für die KI schneller. Echte Zeit liefert clock(). */
export function hurry(times) { const real = performance.now.bind(performance); const day = Date.now.bind(Date); const p0 = real(); const d0 = day(); performance.now = () => p0 + (real() - p0) * times; Date.now = () => d0 + (day() - d0) * times; return real; }

/** Spielt eine Partie zu Ende. each(result) nach jeder Runde. In Echtzeit zieht, wessen Wecker zuerst klingelt. */
export function playMatch(table, brain, levelOf, rng, each, most = 60000) {
  const clock = new LiveClock(rng); let now = 0;
  for (let k = 0; k < most; k++) {
    if (table.roundOver) { each(table.result); if (table.over) return true; table.nextRound(); continue; }
    const auto = table.auto(); if (auto) { now += auto.delay ?? 700; table.runAuto({ now }); continue; }
    const next = table.live() && clock.next(table, levelOf, now); if (next) { now = Math.max(now, next.at); clock.done(next.seat); }
    const seat = next ? next.seat : table.turns()[0]; if (seat === undefined) return false; const legal = table.legal(seat); table.act(seat, legal.length === 1 ? legal[0].id : think(table, seat, brain, levelOf(seat), rng), { now });
  }
  return false;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2); const flag = (name, or) => { const i = args.indexOf(name); return i < 0 ? or : Number(args.splice(i, 2)[1]); }; const seconds = flag('--sekunden', 20); const most = flag('--partien', 400); const real = hurry(flag('--eile', 6));
  const root = new URL('../packs/games/', import.meta.url); const ids = args.length ? args : readdirSync(root);
  for (const id of ids) {
    const pack = await loadPack(fileURLToPath(new URL(id, root))); const { manifest: m, game } = pack; const brain = pack.brain || fallbackBrain; const list = TABLES[id] || [{}]; const rows = [];
    for (const t of list) {
      const players = t.players || usualPlayers(m, t.options); const end = real() + seconds * 1000 / list.length; const hits = {}; let n = 0; let rounds = 0;
      for (; n < most && real() < end; n++) {
        const table = new Table({ game, manifest: m, players, options: t.options, rounds: t.rounds, seed: 1000 + n }); const got = Array.from({ length: players }, () => new Set());
        const done = playMatch(table, brain, (s) => (players === 1 ? 3 : (s + n) % 3 + 1), makeRng(n + 1), (r) => { rounds++; r.feats?.forEach((f, s) => f.forEach((x) => got[s].add(x))); }, players === 1 ? 1500 : 60000); if (!done && players > 1) console.log(`${id}: Partie ${n} endet nicht`);   // Eine Patience, die mit so wenig Bedenkzeit nicht aufgeht, zählt als verloren
        for (const g of got) for (const x of g) hits[x] = (hits[x] || 0) + 1;
      }
      rows.push(`   ${players} Spieler ${JSON.stringify(t.options || {})}: ${n} Partien, ${rounds} Runden. ${(m.feats || []).map((f) => `${f.id} ${((hits[f.id] || 0) / n / players * 100).toFixed(1)}`).join('  ')}`);
    }
    console.log(`${id}\n${rows.join('\n')}`);
  }
  process.exit(0);
}
