// Spielt dieselben Partien wie spur.txt mit dem JS-Netz und vergleicht
import fs from 'node:fs'; import { performance } from 'node:perf_hooks';
const src = fs.readFileSync('/home/claude/wt/ui/packs/games/skat/ai.js', 'utf8').replace('  return {\n    top: 4,', '  return { _x: { prepare, unpack, bit, nh, told, pickC, taste, dawn, lay, gauge, get turn() { return turn_; }, get ks() { return ks; }, get foes() { return foes; }, set(l, k) { laid_ = l; known_ = k; } },\n    top: 4,');
fs.writeFileSync('/tmp/skat-x.mjs', src); const rt = await import('/home/claude/wt/ui/core/runtime.js'); const kit = rt.kit || {}; const make = (await import('/tmp/skat-x.mjs')).default; const X = make(kit)._x; X.unpack();
const G = ['C', 'S', 'H', 'D', 'G']; const S = ['C', 'S', 'H', 'D']; const R = ['7', '8', '9', 'Q', 'K', 'T', 'A', 'J']; const BIDS = [18, 20, 22, 23, 24, 27, 30, 33, 35, 36, 40, 44, 45, 46, 48, 50, 54, 55, 59, 60, 63, 66, 70, 72]; const bin = (n) => (n === 0 ? 0 : n === 1 ? 1 : n < 6 ? 2 : n < 11 ? 3 : 4); const bbin = (n) => (n <= 1 ? 0 : n < 6 ? 1 : n < 11 ? 2 : n < 17 ? 3 : 4);
let same = 0; let all = 0; let dev = 0; let evals = 0; let time = 0;
for (let rep = 0; rep < (+process.argv[2] || 1); rep++) for (const line of fs.readFileSync('/home/claude/skatlab/spur.txt', 'utf8').trim().split('\n')) {
  const [a, b] = line.split(' |'); const v = a.split(' ').map(Number); const [d, g, hand, bid, h0, h1, h2, sk, s0, s1, s2] = v; X.prepare(G[g], d); const m = (raw) => { let o = 0; for (let c = 0; c < 32; c++) if ((raw >>> c) & 1) o |= 1 << X.bit[S[c >> 3] + R[c & 7]]; return o; };
  const h = [h0, h1, h2].map(m); const sh = [s0, s1, s2]; for (let r = 0; r < 3; r++) { X.nh[r] = h[(d + r) % 3]; X.told[r] = bin(sh[(d + r) % 3]); } X.told[3] = bbin(bid); X.told[4] = hand; X.set(m(sk), !hand); X.dawn((3 - d) % 3);
  const t0 = performance.now(); for (const x of b.trim().split(' ')) { const [c, val] = x.split(':').map(Number); const n = X.gauge(); let k = 0; for (let i = 1; i < n; i++) if (X.taste[i] > X.taste[k]) k = i; if (n > 1) { evals++; all++; if (X.pickC[k] === c) same++; dev += Math.abs(X.taste[k] - val); } X.lay(c); } time += performance.now() - t0;
}
console.log(`gleich ${same}/${all}, Abweichung im Mittel ${(dev / all).toFixed(4)}, ${(1000 * time / evals).toFixed(1)} µs je Bewertung`);
