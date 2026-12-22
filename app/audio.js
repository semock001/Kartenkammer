/* Alle Klänge entstehen im Browser, es werden keine Tondateien geladen. */
import { settings } from './store.js';

let ctx; let out; let noise;
export function unlock() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  ctx = new AC(); out = ctx.createGain(); out.gain.value = 0.5; out.connect(ctx.destination);
  noise = ctx.createBuffer(1, ctx.sampleRate * 0.4, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
function tone(freq, at, len, { type = 'square', vol = 0.12, to } = {}) {
  const o = ctx.createOscillator(); const g = ctx.createGain(); const t = ctx.currentTime + at;
  o.type = type; o.frequency.setValueAtTime(freq, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(out); o.start(t); o.stop(t + len + 0.02);
}
function hiss(at, len, { freq = 2600, q = 0.8, vol = 0.25 } = {}) {
  const s = ctx.createBufferSource(); const f = ctx.createBiquadFilter(); const g = ctx.createGain(); const t = ctx.currentTime + at;
  s.buffer = noise; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  s.connect(f).connect(g).connect(out); s.start(t, Math.random() * 0.2, len + 0.02);
}
const N = (n) => 220 * 2 ** (n / 12);
const SOUNDS = {
  tap: () => tone(520, 0, 0.05, { vol: 0.06 }),
  lift: () => hiss(0, 0.04, { freq: 3800, vol: 0.1 }),
  card: () => { hiss(0, 0.07, { freq: 1900 + Math.random() * 700, vol: 0.32 }); tone(130, 0, 0.05, { type: 'sine', vol: 0.18, to: 70 }); },
  deal: () => { for (let i = 0; i < 7; i++) hiss(i * 0.06, 0.05, { freq: 2300 + i * 120, vol: 0.16 }); },
  flip: () => { hiss(0, 0.05, { freq: 3000, vol: 0.18 }); hiss(0.05, 0.05, { freq: 2100, vol: 0.18 }); },
  trick: () => { tone(N(12), 0, 0.08, { vol: 0.07 }); tone(N(19), 0.06, 0.12, { vol: 0.07 }); },
  big: () => { [12, 16, 19, 24].forEach((n, i) => tone(N(n), i * 0.055, 0.14, { vol: 0.09 })); },
  bonus: () => { [19, 24, 28].forEach((n, i) => tone(N(n), i * 0.07, 0.16, { type: 'triangle', vol: 0.18 })); },
  turn: () => { tone(N(12), 0, 0.09, { type: 'triangle', vol: 0.14 }); tone(N(17), 0.09, 0.14, { type: 'triangle', vol: 0.14 }); },
  say: () => tone(300 + Math.random() * 90, 0, 0.06, { type: 'triangle', vol: 0.12 }),
  coin: () => { tone(1240, 0, 0.05, { vol: 0.05 }); tone(1860, 0.04, 0.12, { vol: 0.05 }); },
  win: () => { [0, 4, 7, 12, 7, 12, 16].forEach((n, i) => tone(N(n + 12), i * 0.1, 0.2, { type: 'triangle', vol: 0.2 })); },
  lose: () => { [7, 5, 3, 0].forEach((n, i) => tone(N(n), i * 0.14, 0.24, { type: 'triangle', vol: 0.18 })); },
  book: () => { hiss(0, 0.22, { freq: 700, q: 0.6, vol: 0.3 }); hiss(0.16, 0.16, { freq: 1500, q: 0.6, vol: 0.2 }); },
  error: () => tone(150, 0, 0.12, { vol: 0.08, to: 100 }),
};
/** step hebt die Tonhöhe an, für hochzählende Punkte. */
export function play(name, step) {
  if (!settings.sound || !ctx || ctx.state !== 'running' || document.hidden) return;
  out.gain.value = settings.sound * 0.8;
  try { if (name === 'count') tone(N(12 + Math.min(24, (step || 0) * 2)), 0, 0.07, { vol: 0.08 }); else SOUNDS[name]?.(); } catch { /* Ton ist nie wichtig */ }
}
export function buzz(ms = 10) { try { if (settings.sound) navigator.vibrate?.(ms); } catch { /* egal */ } }
