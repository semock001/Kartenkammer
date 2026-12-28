/* Alle Klänge entstehen im Browser, es werden keine Tondateien geladen. */
import { settings } from './store.js';

let ctx; let out; let noise;
export function unlock() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  ctx = new AC(); out = ctx.createGain(); out.gain.value = 0.5;
  const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -9; limit.ratio.value = 8; limit.attack.value = 0.002; limit.release.value = 0.12; out.connect(limit).connect(ctx.destination);   // mehrere Töne zugleich übersteuern nicht
  noise = ctx.createBuffer(1, ctx.sampleRate * 0.4, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
function tone(freq, at, len, { type = 'square', vol = 0.12, to, rise = 0.006 } = {}) {
  const o = ctx.createOscillator(); const g = ctx.createGain(); const t = ctx.currentTime + at;
  o.type = type; o.frequency.setValueAtTime(freq, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + rise); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(out); o.start(t); o.stop(t + len + 0.02);
}
function hiss(at, len, { freq = 2600, q = 0.8, vol = 0.25, to, rise = 0 } = {}) {
  const s = ctx.createBufferSource(); const f = ctx.createBiquadFilter(); const g = ctx.createGain(); const t = ctx.currentTime + at;
  s.buffer = noise; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; if (to) { f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(to, t + len); }
  if (rise) { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + rise); } else g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  s.connect(f).connect(g).connect(out); s.loop = true; s.start(t, Math.random() * 0.2); s.stop(t + len + 0.02);
}
const N = (n) => 220 * 2 ** (n / 12);
/** Ein Schlag mit den Knöcheln auf Holz. */
const rap = (at, vol = 0.5) => { tone(210, at, 0.09, { type: 'sine', vol, to: 95, rise: 0.002 }); tone(540, at, 0.07, { type: 'triangle', vol: vol * 1.1, to: 330, rise: 0.002 }); tone(1150, at, 0.03, { type: 'triangle', vol: vol * 0.6, to: 800, rise: 0.002 }); hiss(at, 0.025, { freq: 1700, q: 1.2, vol: vol * 1.4 }); };
/** Glöckchen: Grundton und zwei schiefe Obertöne. */
const bell = (f, at, len = 0.6, vol = 0.16) => { tone(f, at, len, { type: 'sine', vol, rise: 0.003 }); tone(f * 2.76, at, len * 0.45, { type: 'sine', vol: vol * 0.45, rise: 0.003 }); tone(f * 5.4, at, len * 0.2, { type: 'sine', vol: vol * 0.25, rise: 0.003 }); };
let climb = 0; let climbed = 0;
const SOUNDS = {
  tap: () => tone(520, 0, 0.05, { vol: 0.06 }),
  lift: () => hiss(0, 0.04, { freq: 3800, vol: 0.1 }),
  card: () => { hiss(0, 0.07, { freq: 1900 + Math.random() * 700, vol: 0.65 }); tone(130, 0, 0.05, { type: 'sine', vol: 0.18, to: 70 }); },
  deal: () => { for (let i = 0; i < 7; i++) hiss(i * 0.06, 0.05, { freq: 2300 + i * 120, vol: 0.42 }); },
  flip: () => { hiss(0, 0.05, { freq: 3000, vol: 0.48 }); hiss(0.05, 0.05, { freq: 2100, vol: 0.48 }); },
  trick: () => { tone(N(12), 0, 0.08, { vol: 0.07 }); tone(N(19), 0.06, 0.12, { vol: 0.07 }); },
  big: () => { [12, 16, 19, 24].forEach((n, i) => tone(N(n), i * 0.055, 0.14, { vol: 0.09 })); },
  bonus: () => { [19, 24, 28].forEach((n, i) => tone(N(n), i * 0.07, 0.16, { type: 'triangle', vol: 0.18 })); },
  turn: () => { tone(N(12), 0, 0.09, { type: 'triangle', vol: 0.14 }); tone(N(17), 0.09, 0.14, { type: 'triangle', vol: 0.14 }); },
  say: () => tone(300 + Math.random() * 90, 0, 0.06, { type: 'triangle', vol: 0.12 }),
  peg: () => { tone(860, 0, 0.05, { type: 'triangle', vol: 0.34, to: 520, rise: 0.002 }); tone(230, 0, 0.07, { type: 'sine', vol: 0.3, to: 120, rise: 0.002 }); hiss(0, 0.018, { freq: 2400, q: 1.4, vol: 0.5 }); },   // Holzstift im Loch
  coin: () => { tone(1240, 0, 0.05, { vol: 0.05 }); tone(1860, 0.04, 0.12, { vol: 0.05 }); },
  win: () => { [0, 4, 7, 12, 7, 12, 16].forEach((n, i) => tone(N(n + 12), i * 0.1, 0.2, { type: 'triangle', vol: 0.2 })); },
  lose: () => { [7, 5, 3, 0].forEach((n, i) => tone(N(n), i * 0.14, 0.24, { type: 'triangle', vol: 0.18 })); },
  book: () => { hiss(0, 0.22, { freq: 700, q: 0.6, vol: 0.3 }); hiss(0.16, 0.16, { freq: 1500, q: 0.6, vol: 0.2 }); },
  fail: () => { tone(233, 0, 0.12, { vol: 0.12, to: 208 }); tone(156, 0.14, 0.24, { vol: 0.13, to: 131 }); },   // zwei fallende Töne: „mööp“
  foul: () => { [[7, 0, 0.17], [6, 0.2, 0.17], [5, 0.4, 0.17], [4, 0.6, 0.62]].forEach(([n, at, len], i) => { tone(N(n), at, len, { type: 'sawtooth', vol: 0.2, rise: 0.025, to: N(n - (i === 3 ? 1.4 : 0.3)) }); tone(N(n - 12), at, len, { type: 'triangle', vol: 0.16, rise: 0.025, to: N(n - 12 - (i === 3 ? 1.4 : 0.3)) }); }); },   // traurige Posaune
  error: () => tone(150, 0, 0.12, { vol: 0.08, to: 100 }),
  /* Bewegungen der Karten */
  draw: () => hiss(0, 0.13, { freq: 1300, to: 2700, q: 1, vol: 0.3, rise: 0.045 }),
  take: () => { for (let i = 0; i < 9; i++) hiss(i * 0.032, 0.03, { freq: 1300 + i * 170, q: 1.4, vol: 0.4 }); },
  meld: () => { [12, 16, 19].forEach((n, i) => { hiss(i * 0.085, 0.05, { freq: 1700, vol: 0.3 }); tone(N(n), i * 0.085, 0.1, { type: 'triangle', vol: 0.16 }); }); },
  home: () => { const now = Date.now(); climb = now - climbed < 700 ? Math.min(climb + 1, 14) : 0; climbed = now; tone(N(19 + climb), 0, 0.12, { type: 'triangle', vol: 0.24 }); hiss(0, 0.03, { freq: 2600, vol: 0.16 }); },
  sweep: () => { hiss(0, 0.36, { freq: 1900, to: 380, q: 0.7, vol: 0.3, rise: 0.1 }); tone(150, 0.27, 0.1, { type: 'sine', vol: 0.26, to: 70 }); },
  undo: () => { hiss(0, 0.15, { freq: 2100, to: 700, q: 1, vol: 0.2, rise: 0.03 }); tone(560, 0.02, 0.15, { type: 'triangle', vol: 0.12, to: 270 }); },
  /* Was jemand tut oder sagt */
  knock: () => { rap(0, 0.4); rap(0.15, 0.4); rap(0.3, 0.5); },
  slide: () => { hiss(0, 0.34, { freq: 420, to: 980, q: 0.9, vol: 0.36, rise: 0.14 }); tone(N(2), 0.02, 0.32, { type: 'sine', vol: 0.15, to: N(9), rise: 0.12 }); },   // Karte über Filz: dunkel und weich, kein Zischen
  pass: () => { tone(N(7), 0, 0.12, { type: 'triangle', vol: 0.34 }); tone(N(2), 0.12, 0.2, { type: 'triangle', vol: 0.34 }); },
  bid: () => { tone(N(17), 0, 0.05, { vol: 0.17 }); tone(N(17), 0.09, 0.1, { vol: 0.17 }); },
  announce: () => { [12, 12, 19].forEach((n, i) => { const at = [0, 0.11, 0.2][i]; const len = i < 2 ? 0.08 : 0.3; tone(N(n), at, len, { type: 'sawtooth', vol: 0.15, rise: 0.015 }); tone(N(n - 12), at, len, { type: 'square', vol: 0.1, rise: 0.015 }); }); },
  double: () => { tone(150, 0, 0.26, { type: 'sine', vol: 0.5, to: 48, rise: 0.002 }); hiss(0, 0.1, { freq: 700, q: 0.6, vol: 0.9 }); for (const n of [0, 7, 12]) tone(N(n), 0.02, 0.42, { type: 'sawtooth', vol: 0.11, rise: 0.01 }); },
  redouble: () => { for (const [at, n] of [[0, 0], [0.19, 5]]) { tone(150, at, 0.2, { type: 'sine', vol: 0.5, to: 48, rise: 0.002 }); hiss(at, 0.08, { freq: 760, q: 0.6, vol: 0.8 }); for (const k of [0, 7, 12]) tone(N(n + k), at + 0.02, at ? 0.4 : 0.15, { type: 'sawtooth', vol: 0.11, rise: 0.01 }); } },
  pair: () => { bell(N(24), 0); bell(N(31), 0.14, 0.75); },
  close: () => { for (let i = 0; i < 6; i++) { hiss(i * 0.058, 0.022, { freq: 3100 - i * 240, q: 3, vol: 1.3 }); tone(1150 - i * 95, i * 0.058, 0.022, { vol: 0.13 }); } tone(200, 0.4, 0.16, { type: 'sine', vol: 0.5, to: 70, rise: 0.002 }); tone(430, 0.4, 0.09, { type: 'triangle', vol: 0.5, to: 240, rise: 0.002 }); hiss(0.4, 0.06, { freq: 900, q: 0.8, vol: 1 }); },
  swap: () => { for (const [at, f, n] of [[0, 1300, 3], [0.14, 1750, 8]]) { hiss(at, 0.06, { freq: f, q: 0.9, vol: 0.26, rise: 0.01 }); tone(N(n) / 2, at, 0.08, { type: 'sine', vol: 0.2, to: N(n) / 3, rise: 0.004 }); } },   // zwei leise Karten nacheinander: der Ton kommt in jedem Zug, deshalb ohne Wischen
  last: () => { for (const at of [0, 0.17]) { tone(1568, at, 0.14, { type: 'triangle', vol: 0.3 }); tone(3136, at, 0.06, { type: 'sine', vol: 0.13 }); } },
  done: () => { [[19, 0, 0.08], [19, 0.1, 0.08], [24, 0.2, 0.4], [28, 0.2, 0.4], [31, 0.2, 0.4]].forEach(([n, at, len]) => tone(N(n), at, len, { type: 'triangle', vol: 0.13 })); },
  fire: () => { for (let i = 0; i < 16; i++) hiss(i * 0.034 + Math.random() * 0.02, 0.03, { freq: 700 + Math.random() * 2600, q: 2, vol: 0.5 + Math.random() * 0.7 }); hiss(0, 0.6, { freq: 300, to: 1500, q: 0.7, vol: 0.5, rise: 0.3 }); tone(90, 0, 0.5, { type: 'sawtooth', vol: 0.09, to: 420, rise: 0.2 }); },
  lie: () => { tone(233, 0, 0.2, { type: 'sawtooth', vol: 0.25, to: 196, rise: 0.02 }); tone(185, 0.23, 0.42, { type: 'sawtooth', vol: 0.25, to: 116, rise: 0.02 }); },
  truth: () => { [12, 16, 19, 24].forEach((n) => tone(N(n), 0, 0.42, { type: 'triangle', vol: 0.1, rise: 0.01 })); },
  bust: () => { tone(620, 0, 0.42, { vol: 0.17, to: 80 }); tone(110, 0.42, 0.18, { type: 'sine', vol: 0.5, to: 48 }); hiss(0.42, 0.1, { freq: 420, vol: 0.35 }); },
  stake: () => { [0, 0.05, 0.085, 0.14].forEach((at, i) => { tone(2350 + i * 270, at, 0.045, { type: 'triangle', vol: 0.26 }); tone(4100 - i * 330, at, 0.03, { type: 'sine', vol: 0.16 }); hiss(at, 0.012, { freq: 5200, q: 1, vol: 0.4 }); }); },
};
const LOUD = new Set(['knock', 'slide', 'pass', 'bid', 'announce', 'double', 'redouble', 'pair', 'close', 'swap', 'last', 'done', 'fire', 'lie', 'truth', 'bust', 'stake', 'meld', 'sweep', 'take', 'fail', 'foul']);
/** Kennt die App diesen Ton? Pakete nennen ihn in ihren Ereignissen: { type: 'say', …, sound: 'knock' }. */
export const hasSound = (name) => typeof name === 'string' && Object.hasOwn(SOUNDS, name);
/** Alle Töne zum Anhören, in der Reihenfolge der Liste in den Einstellungen. */
export const SOUND_LIST = ['knock', 'slide', 'pass', 'bid', 'announce', 'double', 'redouble', 'pair', 'close', 'swap', 'last', 'done', 'fire', 'lie', 'truth', 'bust', 'stake', 'peg', 'card', 'draw', 'take', 'meld', 'home', 'sweep', 'undo', 'deal', 'flip', 'trick', 'big', 'bonus', 'turn', 'coin', 'win', 'lose', 'fail', 'foul'];
/** step hebt die Tonhöhe an, für hochzählende Punkte. */
export function play(name, step) {
  if (!settings.sound || !ctx || ctx.state !== 'running' || document.hidden) return;
  out.gain.value = settings.sound * (LOUD.has(name) ? 1.5 : 0.8);   // Ansagen und Klopfen sollen auch auf dem Handy auffallen
  try { if (name === 'count') tone(N(12 + Math.min(24, (step || 0) * 2)), 0, 0.07, { vol: 0.08 }); else SOUNDS[name]?.(); } catch { /* Ton ist nie wichtig */ }
}
export function buzz(ms = 10) { try { if (settings.sound) navigator.vibrate?.(ms); } catch { /* egal */ } }
