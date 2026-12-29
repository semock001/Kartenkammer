// Nur Reizen, Drücken und Spielwahl vergleichen: Alle Karten spielt das bloße Netz. node reizen.mjs <A> <B> <paare> <ms> <ab> [optionen]. Spieler: pfad@stufe[@{tune}]
import fs from 'node:fs'; import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
const UI = process.env.UI || '/home/claude/wt/ui'; const rt = await import(`${UI}/core/runtime.js`); const { Table, think, makeRng } = rt; const { loadPack } = await import(`${UI}/tools/pruefen.mjs`);
export function greedy() {
  const s = fs.readFileSync(`${UI}/packs/games/skat/ai.js`, 'utf8'); const a = 'const steps = storyOf(s0); const plain ='; if (!s.includes(a)) throw new Error('Stelle fehlt');
  return s.replace(a, `if (!nul) { const st = storyOf(s0); const me = (seat - d + 3) % 3; nh.fill(-1); dawn(st.length ? (st[0].p - d + 3) % 3 : me); for (const x of st) lay(x.c); nh[me] = maskOf(s0.hands[seat]); known_ = me === 0 && !s0.hand; laid_ = known_ ? maskOf(s0.skat) : 0; return cards[bits.indexOf(habit())] ?? cards[0]; }\n    ${a}`);
}
if (!isMainThread) {
  const { A, B, n, ms, step, from, start, options } = workerData; const base = await loadPack(`${UI}/packs/games/skat`); const g = `/tmp/gier-${process.pid}-${from}.mjs`; fs.writeFileSync(g, greedy()); const play = rt.wake((await import(g)).default);
  const load = async (x) => { const [file, level, tune] = x.split('@'); const brain = rt.wake((await import(file)).default); if (tune) Object.assign(brain._lab.PROFI, JSON.parse(tune)); return { brain, level: +level, time: 0 }; }; const P = [await load(A), await load(B)];
  for (let i = from; i < n; i += step) {
    const seed = start + i; const rng = makeRng(`messen ${seed}`); let diff = 0; const solo = [];
    for (const flip of [0, 1]) {
      const table = new Table({ game: base.game, manifest: base.manifest, players: 3, options, rounds: 1, single: true, seed: `m${seed}`, dealer: seed % 3 }); const is = (s) => (s + flip) % 2;
      for (let k = 0; !table.over && !table.roundOver && k < 6000; k++) { if (table.auto()) { table.runAuto({ now: 0 }); continue; } const s = table.turns()[0]; const x = P[is(s)]; const t = performance.now(); const card = !process.env.VOLL && table.state.phase === 'play' && table.state.game !== 'N'; const id = card ? think(table, s, play, 4, rng, { ms: 100 }) : think(table, s, x.brain, x.level, rng, { ms: table.state.phase === 'play' && !process.env.VOLL ? 60 : ms }); if (!card) x.time += performance.now() - t; table.act(s, id, { now: 0 }); }
      const p = table.result?.points || table.totals; const mean = (w) => { const l = p.filter((_, s) => is(s) === w); return l.reduce((a, b) => a + b, 0) / l.length; }; diff += (mean(0) - mean(1)) / 2; const s = table.state; if (s.declarer != null && s.game) solo.push([is(s.declarer), s.game === 'N' ? 'Null' : s.game === 'G' ? 'Grand' : 'Farbe', !!s.hand, p[s.declarer]]);
    }
    parentPort.postMessage({ diff, solo });
  }
  parentPort.postMessage({ end: P.map((x) => x.time) });
} else if (process.argv[1].endsWith('reizen.mjs')) {
  const [A, B, n, ms = 400, start = 0, opt = '{}'] = process.argv.slice(2); const cores = +(process.env.KERNE || 2); const got = []; const time = [0, 0];
  await Promise.all(Array.from({ length: cores }, (_, from) => new Promise((ok, no) => { const w = new Worker(new URL(import.meta.url), { workerData: { A, B, n: +n, ms: +ms, step: cores, from, start: +start, options: JSON.parse(opt) } }); w.on('error', no); w.on('message', (m) => { if (m.end) { time[0] += m.end[0]; time[1] += m.end[1]; ok(); } else got.push(m); }); })));
  const m = got.reduce((a, x) => a + x.diff, 0) / got.length; const se = Math.sqrt(got.reduce((a, x) => a + (x.diff - m) ** 2, 0) / got.length / got.length); console.log(`Reizen zusammen: A besser um ${m.toFixed(2)} ± ${se.toFixed(2)} Punkte je Runde, ${got.length} Paare, ms je Runde A ${(time[0] / got.length / 2).toFixed(0)}, B ${(time[1] / got.length / 2).toFixed(0)}`);
  const all = got.flatMap((x) => x.solo); for (const k of [0, 1]) { const l = all.filter((x) => x[0] === k); const f = (g) => { const q = l.filter((x) => x[1] === g); return `${g} ${(100 * q.length / l.length).toFixed(0)}% (gewinnt ${(100 * q.filter((x) => x[3] > 0).length / Math.max(1, q.length)).toFixed(0)}%, ${(q.reduce((a, x) => a + x[3], 0) / Math.max(1, q.length)).toFixed(0)})`; }; console.log(`  ${'AB'[k]}: ${l.length} Alleinspiele, gewinnt ${(100 * l.filter((x) => x[3] > 0).length / l.length).toFixed(1)}%, im Schnitt ${(l.reduce((a, x) => a + x[3], 0) / l.length).toFixed(1)}, ${['Farbe', 'Grand', 'Null'].map(f).join(', ')}, Hand ${(100 * l.filter((x) => x[2]).length / l.length).toFixed(1)}%`); }
}
