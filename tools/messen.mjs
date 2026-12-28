#!/usr/bin/env node
/* Misst, wie stark eine Stufe der KI ist: Zwei Stufen spielen dieselben Karten, einmal auf diesen und einmal auf jenen Plätzen.
   Aufruf: node tools/messen.mjs skat[,hearts …] [--a 4] [--b 3] [--runden 400] [--ms 400] [--minuten 10] [--spieler 3] [--optionen '{"spielart":"…"}'] [--tune '{"margin":2}'] [--kerne 4] [--json]
   Gemessen werden Punkte je Runde und Sitz. „Sigma“ sagt, wie sicher der Unterschied ist: ab 2 ist er kaum noch Zufall. */
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Table, think, makeRng, usualPlayers, LiveClock, sum } from '../core/runtime.js';
import { loadPack } from './pruefen.mjs';

/** Ein Paar: dieselben Karten zweimal, mit getauschten Plätzen. Liefert Punkte und Anteil am Sieg je Seite. */
export function pair({ game, manifest, brain }, { a, b, ms, tune, players, options, seed }) {
  const rng = makeRng(`messen ${seed}`); const out = { points: 0, wins: 0, moves: 0, time: 0, slow: 0 };
  for (const flip of [0, 1]) {
    const table = new Table({ game, manifest, players, options, rounds: 1, single: true, seed: `m${seed}`, dealer: seed % players });
    const isA = (s) => (s + flip) % 2 === 0; const clock = new LiveClock(rng); let now = 0;
    for (let n = 0; !table.over && !table.roundOver && n < 6000; n++) {
      const auto = table.auto(); if (auto) { now += auto.delay ?? 700; table.runAuto({ now }); continue; }
      const next = table.live() && clock.next(table, (x) => (isA(x) ? a : b), now); if (next) { now = Math.max(now, next.at); clock.done(next.seat); }
      const s = next ? next.seat : table.turns()[0]; const t = performance.now(); const id = think(table, s, brain, isA(s) ? a : b, rng, { ms, tune }); const d = performance.now() - t;
      if (isA(s) && table.legal(s).length > 1) { out.moves += 1; out.time += d; out.slow = Math.max(out.slow, d); }
      table.act(s, id, { now });
    }
    const p = table.result?.points || table.totals; const mean = (want) => { const l = p.filter((_, s) => isA(s) === want); return sum(l) / Math.max(1, l.length); };
    out.points += (mean(true) - mean(false)) / 2; const best = Math.max(...p); const w = p.map((x, s) => (x === best ? s : -1)).filter((s) => s >= 0); const share = w.filter(isA).length / w.length; const seats = p.filter((_, s) => isA(s)).length / players; out.wins += (share - seats) / 2;
  }
  return out;
}

if (!isMainThread) {
  const pack = await loadPack(workerData.dir); const until = Date.now() + workerData.minutes * 6e4;
  for (let n = workerData.from; n < workerData.pairs && Date.now() < until; n += workerData.step) parentPort.postMessage(pair(pack, { ...workerData, seed: n + (workerData.start || 0) }));
  parentPort.postMessage(null);
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2); const flag = (name, or) => { const i = args.indexOf(`--${name}`); return i < 0 ? or : args[i + 1]; };
  for (const id of (args[0] || '').split(',').filter(Boolean)) {
    const dir = fileURLToPath(new URL(`../packs/games/${id}`, import.meta.url)); const { manifest } = await loadPack(dir); const options = JSON.parse(flag('optionen', '{}'));
    const set = { dir, a: Number(flag('a', 4)), b: Number(flag('b', 3)), ms: Number(flag('ms', 400)), tune: JSON.parse(flag('tune', '{}')), players: Number(flag('spieler', usualPlayers(manifest, options))), options, minutes: Number(flag('minuten', 10)), pairs: Math.ceil(Number(flag('runden', 400)) / 2), start: Number(flag('start', 0)) };
    const cores = Number(flag('kerne', availableParallelism())); const got = [];
    await Promise.all(Array.from({ length: cores }, (_, from) => new Promise((done) => { const w = new Worker(new URL(import.meta.url), { workerData: { ...set, from, step: cores } }); w.on('message', (m) => { if (m) got.push(m); else { w.terminate(); done(); } }); w.on('error', (e) => { console.error(`${id}: ${e.stack}`); done(); }); })));
    const stat = (key) => { const m = sum(got.map((x) => x[key])) / got.length; const se = Math.sqrt(sum(got.map((x) => (x[key] - m) ** 2)) / Math.max(1, got.length - 1) / got.length); return { m, se, z: se ? m / se : 0 }; };
    const p = stat('points'); const w = stat('wins'); const time = sum(got.map((x) => x.time)) / sum(got.map((x) => x.moves));
    if (args.includes('--json')) console.log(JSON.stringify({ id, a: set.a, b: set.b, players: set.players, options, runden: got.length * 2, punkte: p, siege: w, ms: time }));
    else console.log(`${id.padEnd(18)} ${set.players} Spieler, Stufe ${set.a} gegen ${set.b}: ${p.m >= 0 ? '+' : ''}${p.m.toFixed(2)} Punkte je Runde (±${p.se.toFixed(2)}, ${p.z.toFixed(1)} Sigma), Siege ${w.m >= 0 ? '+' : ''}${(w.m * 100).toFixed(1)} Prozentpunkte (${w.z.toFixed(1)} Sigma), ${got.length * 2} Runden, ${time.toFixed(0)} ms je Zug`);
  }
}
