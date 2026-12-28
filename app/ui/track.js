/*
 * Punktebrett (view.track): ein Holzbrett mit Löchern, auf dem jede Seite zwei Stifte hat. Der vordere zeigt den
 * Stand, der hintere den davor. Kommen Punkte dazu, springt der hintere über den vorderen, Loch für Loch.
 * Wie viele Löcher in einer Reihe liegen, richtet sich nach dem Platz: Das Brett ist so groß, wie es geht.
 */
import { h, fill } from '../dom.js';
import { tr, tx } from '../i18n.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, props = {}, ...children) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(props)) el.setAttribute(k, String(v)); el.append(...children.filter(Boolean)); return el; };
/* Stift: Farbe, Glanz, Rand */
const TONES = { red: ['#e2503f', '#ffb3a3', '#6d1613'], blue: ['#4a9fe0', '#cdeaff', '#123a61'], green: ['#4fc489', '#d0f7e0', '#114a31'], gold: ['#f2b542', '#fff0b8', '#6f430d'], muted: ['#cdbfdc', '#ffffff', '#443659'] };
const ORDER = ['red', 'blue', 'green', 'gold', 'muted']; const GROUP = 0.5; const EDGE = 2.3;   // Lücke nach je fünf Löchern, Rand für Start und Kehren
const whole = (n, max) => Math.max(0, Math.min(max, Math.round(Number(n) || 0)));

/** Maße des Bretts: goal Löcher, lanes Spuren, so groß wie möglich in width × height. */
export function measure(goal, lanes, width, height) {
  const holes = goal - 1; let best = null;
  for (const per of [60, 45, 40, 30, 20, 15, 10]) {
    if (per > holes || holes % per) continue; const rows = holes / per; const u = Math.min(14, (width - 12) / (per + (per / 5 - 1) * GROUP + 2 * EDGE)); const lane = Math.max(6.5, Math.min(11, u)); const tall = rows * lanes * lane + (rows - 1) * lane * 0.7 + lane * 1.1;
    const m = { per, rows, u, lane, height: tall }; const fits = tall <= height; if (!best || (fits && (!best.fits || u > best.u)) || (!fits && !best.fits && tall < best.height)) best = { ...m, fits };
  }
  return best || { per: holes, rows: 1, u: (width - 12) / (holes * 1.1 + 2 * EDGE), lane: 8, height: lanes * 8 + 9, fits: true };
}

export class PegBoard {
  constructor() { this.names = h('div.peg-names'); this.box = h('div.peg-wood'); this.el = h('div.pegboard', { role: 'img' }, this.names, this.box); this.sides = []; }

  /** Mitte von Loch at auf Spur k. 0 ist der Start (back: das Loch dahinter), goal das gemeinsame Zielloch. */
  spot(k, at, back) {
    const { per, rows, u, lane, goal, lanes, left } = this.m; const end = at >= goal; const i = end ? goal - 2 : Math.max(0, at - 1); const row = Math.floor(i / per); let c = i % per; const flip = row % 2; const x0 = (n) => left + n * u + Math.floor(n / 5) * GROUP * u;
    const line = end ? (lanes - 1) / 2 : flip ? lanes - 1 - k : k; const y = lane * 1.05 + row * (lanes * lane + lane * 0.7) + line * lane; if (at <= 0) return { x: left - (back ? 1.95 : 1.05) * u, y };
    if (flip) c = per - 1 - c; const x = x0(c) + (end ? (flip ? -1.35 : 1.35) * u : 0); return { x, y, rows };
  }

  draw(goal, lanes, width, height) {
    const m = measure(goal, lanes, width, height); const long = m.per * m.u + (m.per / 5 - 1) * GROUP * m.u; Object.assign(m, { goal, lanes, width, left: (width - long) / 2 + m.u / 2 }); this.m = m; const { u, lane } = m;
    const art = svg('svg', { viewBox: `0 0 ${width} ${m.height.toFixed(1)}`, 'aria-hidden': 'true', focusable: 'false' });
    for (let k = 0; k < lanes; k++) {                                                      // die Bahn je Spur: außen herum in die nächste Reihe
      let d = ''; for (let r = 0; r < m.rows; r++) { const a = this.spot(k, r * m.per + 1); const b = this.spot(k, Math.min(goal - 1, (r + 1) * m.per)); const dir = r % 2 ? -1 : 1; if (!r) d += `M${(a.x - 2 * u).toFixed(1)} ${a.y.toFixed(1)}`; d += `L${b.x.toFixed(1)} ${b.y.toFixed(1)}`; if (r < m.rows - 1) { const n = this.spot(k, (r + 1) * m.per + 1); const out = r % 2 ? k : lanes - 1 - k; const x = (b.x + dir * u * (0.95 + out * 0.55)).toFixed(1); d += `L${x} ${b.y.toFixed(1)}L${x} ${n.y.toFixed(1)}L${n.x.toFixed(1)} ${n.y.toFixed(1)}`; } }
      art.append(svg('path', { d, class: `lane ${this.tones[k]}`, 'stroke-width': (lane * 0.74).toFixed(1) }));
    }
    const q = Math.max(1.1, Math.min(2.6, u * 0.2)); let d = ''; for (let k = 0; k < lanes; k++) for (let at = -1; at < goal; at++) { const p = this.spot(k, at, at < 0); d += `M${(p.x - q).toFixed(1)} ${(p.y - q).toFixed(1)}h${2 * q}v${2 * q}h${-2 * q}z`; }
    art.append(svg('path', { d, class: 'holes' })); const z = this.spot(0, goal); const g = Math.max(3.4, lane * 0.55); art.append(svg('rect', { x: z.x - g, y: z.y - g, width: 2 * g, height: 2 * g, class: 'finish' }), svg('rect', { x: z.x - q, y: z.y - q, width: 2 * q, height: 2 * q, class: 'holes' }));
    for (const mark of this.marks) { const a = this.spot(0, mark.at); const b = this.spot(lanes - 1, mark.at); const first = (mark.at - 1) % m.per === 0; const dir = Math.floor((mark.at - 1) / m.per) % 2 ? -1 : 1; const x = a.x - dir * u * (first || (mark.at - 1) % 5 ? 0.5 : 0.5 + GROUP / 2); art.append(svg('path', { d: `M${x.toFixed(1)} ${(Math.min(a.y, b.y) - lane * 0.55).toFixed(1)}V${(Math.max(a.y, b.y) + lane * 0.55).toFixed(1)}`, class: 'mark' }, Object.assign(svg('title'), { textContent: tx(mark.text) }))); }
    const r = Math.max(4.3, Math.min(6.6, u * 0.62)); const eight = (n) => `M${-n * 0.45} ${-n}H${n * 0.45}L${n} ${-n * 0.45}V${n * 0.45}L${n * 0.45} ${n}H${-n * 0.45}L${-n} ${n * 0.45}V${-n * 0.45}Z`;
    this.sides = this.tones.map((tone, k) => ({ k, pegs: [1, 0].map((back) => { const [c, light, dark] = TONES[tone]; const el = svg('g', { class: 'peg' }, svg('path', { d: eight(r + 1.5), fill: '#1a0d14' }), svg('path', { d: eight(r), fill: dark }), svg('path', { d: eight(r - 1), fill: c }), svg('rect', { x: -r * 0.5, y: -r * 0.6, width: r * 0.5, height: r * 0.5, fill: light })); art.append(el); return { el, at: 0, back: !!back }; }) }));
    fill(this.box, art);
  }

  put(side, peg, at, back) { peg.at = at; peg.back = back; const p = this.spot(side.k, at, back); peg.el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`; peg.el.classList.toggle('back', back); return p; }

  /** Loch für Loch nach vorn, mit einem kleinen Hüpfer. */
  hop(side, peg, from, was, to, pace) {
    const path = [this.spot(side.k, from, was)]; for (let n = Math.max(1, from + 1); n <= to; n++) path.push(this.spot(side.k, n)); const last = path.length - 1; this.put(side, peg, to, false); peg.el.parentNode.append(peg.el);
    peg.el.animate?.(path.map((p, i) => ({ transform: `translate(${p.x.toFixed(1)}px, ${(p.y - (i && i < last ? this.m.lane * 0.35 : 0)).toFixed(1)}px) scale(${i && i < last ? 1.25 : 1})` })), { duration: Math.min(1100, 260 + last * 55) * pace, easing: 'linear' });
  }

  /** track: { goal, pegs: [{ seat, at, back, label?, tone? }], marks? }. name(peg) liefert den Namen dazu. */
  update(track, { name, width, height, motion, pace = 1 }) {
    const goal = Math.max(11, whole(track.goal, 1000)); const pegs = (track.pegs || []).slice(0, 5); this.tones = pegs.map((p, i) => (TONES[p.tone] ? p.tone : ORDER[i])); this.marks = (track.marks || []).filter((m) => m.at > 1 && m.at < goal);
    const key = [goal, this.tones, width, height, this.marks.map((m) => [m.at, tx(m.text)])].join(); const fresh = key !== this.key; if (fresh) { this.key = key; this.draw(goal, pegs.length, width, height); }
    pegs.forEach((p, i) => {
      const side = this.sides[i]; const at = whole(p.at, goal); const back = Math.min(at, whole(p.back ?? p.at, goal)); const [a, b] = side.pegs; const front = a.back ? b : a; const rear = a.back ? a : b;
      if (front.at === at && rear.at === back && !fresh) return;
      if (!fresh && motion && at > front.at && back === front.at) { const from = rear.at; this.put(side, front, back, true); this.hop(side, rear, from, true, at, pace); return; }   // der hintere Stift springt nach vorn
      if (!fresh && motion && at > front.at) { const from = front.at; this.put(side, rear, back, true); this.hop(side, front, from, false, at, pace); return; }
      this.put(side, rear, back, true); this.put(side, front, at, false);
    });
    const list = pegs.map((p) => ({ name: name(p), at: whole(p.at, goal) })); this.el.setAttribute('aria-label', `${tr(`Punktebrett bis ${goal}`, `Score board to ${goal}`)}: ${list.map((x) => `${x.name} ${x.at}`).join(', ')}`);
    fill(this.names, list.map((x, i) => { const el = h(`span.peg-name.${this.tones[i]}${this.shown && this.shown[i] !== x.at && !fresh ? '.bump' : ''}`, h('i'), h('span', x.name), h('b', String(x.at))); return el; })); this.shown = list.map((x) => x.at);
    return this.el;
  }
}
