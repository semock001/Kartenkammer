/*
 * Feste Anordnung für Patiencen: Das Spiel nennt mit view.board und zone.at,
 * wo jede Zone steht (docs/PAKETFORMAT.md, Abschnitt „Brett“). Diese Datei
 * rechnet daraus Kartengröße und Plätze, zeichnet leere Felder und kümmert
 * sich um das Ziehen ganzer Folgen. Wird vom Spieltisch (table.js) benutzt.
 */
import { h } from '../dom.js';
import { tr } from '../i18n.js';
import { settings } from '../store.js';
import * as packs from '../packs.js';
import { suitIcon } from './common.js';

const BIG = 60;            // darunter sind die gedruckten Eckwerte zu klein

const GAP = 1.07;          // Abstand der Spalten in Kartenbreiten
const OPEN = [0.3, 0.42];  // so viel einer offenen Karte schaut unter der nächsten hervor, je nach Platz
const HIDDEN = 0.13;

/** Rechnet die Plätze aus und setzt alle Karten. t ist der Spieltisch. */
export function layoutTableau(t, deal) {
  const v = t.view; const W = t.felt.clientWidth; const H = t.felt.clientHeight; const ratio = packs.cardRatio();
  const wide = W / H > 1.05; const flat = wide && H < 430;
  t.felt.classList.add('board'); t.felt.classList.toggle('flat', flat); t.felt.classList.remove('tight', 'crowd');
  const cols = (wide && v.board.wide) || v.board.cols; const at = (z) => (wide && z.wide) || z.at || [0, 0];
  const beside = wide && !!v.board.dock;   // Knöpfe in einer freien Spalte statt unter den Reihen
  t.felt.classList.toggle('beside', beside); if (!beside) Object.assign(t.dock.style, { left: '', right: '', width: '', bottom: '6px' });   // erst einrichten, dann messen: Nach dem Drehen ist die Leiste sonst noch schmal und hoch
  t.felt.classList.toggle('duel', !!v.board.plates); const dockH = beside ? 0 : t.dock.offsetHeight; let pad = flat ? 4 : 8; const room = H - dockH - pad - (dockH ? 12 : 4);
  const size = (z) => (wide && z.wideSize) || z.size || 1;   // kleinere Karten, z. B. die Stapel der Gegner
  const deepOf = (z) => (wide && z.wideDeep) || z.deep;       // Platz für eine Reihe in Kartenhöhen, wenn darunter noch etwas liegt
  const need = Math.max(...v.zones.map((z) => at(z)[1] * GAP + (z.kind === 'column' ? deepOf(z) || 2.15 : (at(z)[2] === 'down' && deepOf(z)) || 1) * size(z)));
  const cw = Math.max(28, Math.min((W - 8) / (cols * GAP), room / (need * ratio), 126)); const ch = cw * ratio;
  if (v.board.plates) pad += Math.max(0, room - need * ch) * 0.4;   // Bretter für mehrere stehen mittig, Patiencen oben
  t.cw = cw; t.ch = ch; t.handTop = H; t.felt.style.setProperty('--cw', `${cw}px`); t.felt.style.setProperty('--ch', `${ch}px`);
  const left = (W - cols * cw * GAP) / 2; const px = (x) => left + (x + 0.5) * cw * GAP; const py = (y) => pad + ch * (y * GAP + 0.5);
  if (beside) Object.assign(t.dock.style, { left: `${px(v.board.dock[0]) - cw * 0.5}px`, right: 'auto', width: `${cw * (1 + (v.board.dock[1] - 1) * GAP)}px`, bottom: '8px' });

  const deep = Math.max(0, ...v.zones.filter((z) => z.kind === 'column').map((z) => at(z)[1])); const open = Math.min(OPEN[1], Math.max(OPEN[0], (room / ch - deep * GAP - 1 - 6 * HIDDEN) / 9));   // reicht ohne Zusammenrücken für neun offene Karten

  const { large: big, corner: own } = packs.currentCards().manifest;   // Großdruck braucht keine Hilfe, eigene große Eckzeichen nur im Randstreifen
  t.labels?.forEach((l) => l.remove()); t.labels = []; t.zoneBox = new Map(); const want = new Map();
  for (const z of v.zones) {
    const [zx, zy, dir] = at(z); const s = size(z); const cw = t.cw * s; const ch = t.ch * s; const x = px(zx + (s - 1) / 2); const y = pad + t.ch * (zy * GAP + s / 2); const n = z.cards.length;
    const put = (c, i, cx, cy, extra) => want.set(c.id, { c: { slot: `${z.id}.${i}`, ...c }, x: cx, y: cy, r: 0, s, z: 3 + i + (z.level || 0), corner: z.glance && cw < 34 ? 'full' : s < 0.7 && !big ? 'strip' : cw < BIG && !big && !own ? 'corner' : null, ...extra });
    let end = { x, y };
    if (z.kind === 'column' || (z.kind === 'row' && dir === 'down')) {
      const steps = z.cards.slice(0, -1).map((c) => (c.face == null ? HIDDEN : z.kind === 'row' ? 0.28 : open) * ch);
      const free = deepOf(z) ? (deepOf(z) - 1) * ch : H - dockH - (dockH ? 12 : 4) - (y - ch / 2) - ch; const sum = (l) => l.reduce((a, b) => a + b, 0);
      if (sum(steps) > free) {   // Lange Reihe: erst verdeckte Karten enger, dann alle
        z.cards.slice(0, -1).forEach((c, i) => { if (c.face == null) steps[i] = 0.05 * ch; });
        const seen = sum(steps.filter((_, i) => z.cards[i].face != null)); const shut = sum(steps) - seen; const k = seen > 0 ? Math.max(ch * 0.05, free - shut) / seen : 1;
        if (k < 1) z.cards.slice(0, -1).forEach((c, i) => { if (c.face != null) steps[i] *= k; });
      }
      let cy = y; z.cards.forEach((c, i) => { put(c, i, x, cy, i < n - 1 && (big || cw < BIG || steps[i] < ch * 0.29) ? { corner: 'strip' } : null); if (i < n - 1) cy += steps[i]; });
      end = { x, y: cy };
    } else if (z.kind === 'row') {
      const step = cw * (z.step || 0.34); z.cards.forEach((c, i) => put(c, i, dir === 'right' ? x + i * step : x - (n - 1 - i) * step, y));
      if (z.step && dir === 'right' && n) end = { x: x + (n - 1) * step, y };   // auch die letzte Karte gehört zum Feld
    } else z.cards.forEach((c, i) => put(c, i, x, y, i === n - 1 && z.count > n ? { cnt: z.badge || z.count } : null));
    t.zoneBox.set(z.id, { x: (x + end.x) / 2, y: (y + end.y) / 2, w: cw + end.x - x, h: ch + end.y - y, end });
    if (z.empty !== undefined) {
      const e = z.empty || {}; const slot = h(`span.slot${t.lesson && t.pointed.has(z.id) ? '.point' : ''}`, { style: { left: `${x}px`, top: `${y}px`, ...(s === 1 ? {} : { transform: `scale(${s})` }) }, 'aria-hidden': 'true' }, e.icon ? suitIcon(e.icon) : e.text ? h('b', t.text(e.text)) : null);
      t.labels.push(slot); t.layer.prepend(slot);
    }
  }
  const source = v.zones.find((z) => z.id === v.board.source); const s = source && t.zoneBox.get(source.id); t.center = s ? { x: s.x, y: s.y } : { x: W / 2, y: H / 2 };
  if (t.aims && !t.dragging) hideAims(t);
  t.spots = new Map();
  (v.board.plates || []).forEach((p, seat) => {   // Schilder der Gegner: Platz und Breite in Kartenbreiten
    const el = t.plates.get(seat); if (!p || !el) return; const [x, y] = (wide && p.wide) || p.at; const w = ((wide && p.wideWidth) || p.width || 2) * cw * GAP - 6; const cx = left + x * cw * GAP + w / 2 + 2; const top = pad + ch * y * GAP;
    el.style.setProperty('--pw', `${w}px`); el.style.left = `${cx}px`; el.style.top = `${top}px`; t.felt.classList.toggle('slim', w < 170); t.spots.set(seat, { x: cx, y: top, side: 'top' });
  });
  t.place(want, deal, t.spots); t.targets();
  const tip = t.legal?.find((a) => (a.id === t.tipCard || (t.lesson && t.wanted.has(a.id))) && a.card && a.zone);   // Rahmen nach dem Drehen wieder zeigen
  if (!t.dragging && tip) showAims(t, { id: tip.card }, tip); else if (!t.dragging && v.board.pair && t.selected) showAims(t, { id: t.selected });
}

/** Alle Karten, die mitkommen, wenn man k zieht: in einer Reihe auch die darüberliegenden. */
export function runOf(t, k) {
  const z = t.view.zones.find((x) => x.id === k.zone); if (!z || z.kind !== 'column') return [k];
  return z.cards.slice(z.cards.findIndex((c) => c.id === k.id)).map((c) => t.cards.get(c.id)).filter(Boolean);
}

/** Hat das Kartenset seine Eckzeichen vermessen (manifest.corner), stehen im Randstreifen dieselben Zeichen, nur größer und nebeneinander. */
const ZOOM = 1.3;
function cornerZoom(face) {
  const at = packs.currentCards().manifest.corner; if (!at) return null; const s = packs.faceStyle(face); const [cols, rows] = s.backgroundSize.split(' ').map((x) => parseFloat(x) / 100); const [px, py] = (s.backgroundPosition || '0% 0%').split(' ').map((x) => parseFloat(x) / 100);
  return [at.rank, at.suit].map(([x, y, w, hh]) => h('i', { style: { width: `calc(var(--cw) * ${(w / 100) * ZOOM})`, height: `calc(var(--ch) * ${(hh / 100) * ZOOM})`, backgroundImage: s.backgroundImage, backgroundSize: `calc(var(--cw) * ${cols * ZOOM}) calc(var(--ch) * ${rows * ZOOM})`, backgroundPosition: `calc(var(--cw) * ${-((cols - 1) * px + x / 100) * ZOOM}) calc(var(--ch) * ${-((rows - 1) * py + y / 100) * ZOOM})` } }));
}

/** Großer Eckwert über dem gedruckten: für kleine Karten und eng liegende Reihen. „strip“ füllt den ganzen sichtbaren Rand. */
/** kind: 'corner' Ecke, 'strip' Randstreifen, 'full' die ganze Karte als großer Wert mit Farbe, für winzige Karten bei den Gegnern. */
export function corner(k, face, kind) {
  k.corner = kind && face ? kind + face : null; k.el.querySelector('.corner')?.remove(); if (!k.corner || !'CSHD'.includes(face[0])) return;
  const own = packs.currentCards().manifest.colors?.[face[0]]; const zoom = kind !== 'full' && cornerZoom(face); if (zoom) { k.el.querySelector('.f.a').append(h('span.corner.strip.own', { 'aria-hidden': 'true' }, zoom)); return; }
  const red = !own && 'HD'.includes(face[0]) && !packs.suitRename(); const rank = face[1] === 'T' ? '10' : /\d/.test(face[1]) ? face[1] : packs.rankLetter(face[1]);
  k.el.querySelector('.f.a').append(h(`span.corner.${kind}${red ? '.red' : ''}${packs.suitRename() ? '.de' : ''}${rank.length > 1 ? '.two' : ''}`, { 'aria-hidden': 'true', ...(own ? { style: { color: own } } : {}) }, h('b', rank), own ? h('i.suit.plain', { style: { maskImage: `url("assets/suits/${face[0]}-form.png")`, webkitMaskImage: `url("assets/suits/${face[0]}-form.png")` } }) : suitIcon(face[0])));
}

/** Erlaubte Ziele beim Ziehen hervorheben, oder nur das eine aus dem Tipp. */
export function showAims(t, k, only) {
  hideAims(t); t.aims = [];
  for (const a of only ? [only] : t.byCard.get(k.id) || []) {
    const b = t.zoneBox.get(a.zone); if (!b) continue;
    const el = h('span.aim', { style: { left: `${b.end.x}px`, top: `${b.end.y}px` } }); t.aims.push(el); t.layer.append(el);
  }
}
export function hideAims(t) { for (const el of t.aims || []) el.remove(); t.aims = null; }

/** Wo wurde losgelassen? Liefert die Aktion mit der größten Überdeckung oder null. */
export function dropAction(t, k, x, y) {
  let best = null; let most = 0;
  for (const a of t.byCard.get(k.id) || []) {
    const b = t.zoneBox.get(a.zone); if (!b) continue;
    // Gezählt wird auch der Platz unterhalb der Reihe: Dort lässt man lange Folgen gern los.
    const w = Math.min(x, b.x) + t.cw - Math.max(x, b.x); const top = b.y - b.h / 2; const hh = Math.min(y + t.ch / 2, top + b.h + t.ch * 0.6) - Math.max(y - t.ch / 2, top - t.ch * 0.2);
    const area = w > t.cw * 0.2 && hh > t.ch * 0.1 ? w * hh : 0; if (area > most) { most = area; best = a; }
  }
  return best;
}

/** Über welchem Feld wurde losgelassen, auch wenn die Karte dort nicht hindarf? Kleine Rutscher zählen nicht. */
export function dropZone(t, k, x, y) {
  let best = null; let most = t.cw * t.ch * 0.35;
  for (const [id, b] of t.zoneBox) {
    if (id === k.zone || id === t.view.board.source) continue; const w = Math.min(x, b.x) + t.cw - Math.max(x, b.x); const top = b.y - b.h / 2; const hh = Math.min(y + t.ch / 2, top + b.h) - Math.max(y - t.ch / 2, top); const area = w > 0 && hh > 0 ? w * hh : 0; if (area > most) { most = area; best = id; }
  }
  return best;
}

/** Gewonnen: Die Karten springen von den Ablagen, wie es sich gehört. */
export function cheer(t, faces) {
  if (!settings.motion || !t.layer.animate) return;
  const homes = [...t.zoneBox.entries()].filter(([id]) => t.view.zones.find((z) => z.id === id)?.home).map(([, b]) => b.end); if (!homes.length) return;
  const H = t.felt.clientHeight; const W = t.felt.clientWidth;
  faces.forEach((face, i) => {
    const from = homes[i % homes.length]; let { x, y } = from; let vx = (Math.random() < 0.5 ? -1 : 1) * (3 + Math.random() * 9) * (W / 700); let vy = -Math.random() * 9; const frames = [];
    for (let f = 0; f < 46; f++) { frames.push({ transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)` }); x += vx * 2; vy += 2.1; y += vy * 2; if (y > H - t.ch / 2) { y = H - t.ch / 2; vy *= -0.74; } }
    const el = h('div.card.party', h('div.in', h('div.f.a'))); Object.assign(el.querySelector('.f').style, packs.faceStyle(face)); el.style.transform = frames[0].transform; el.style.zIndex = String(300 - i); t.layer.append(el);
    el.animate(frames, { duration: 1700, delay: i * (2000 / faces.length), easing: 'linear', fill: 'forwards' }).onfinish = () => el.remove();
  });
}
export const zoneName = (t, id) => { const z = t.view.zones.find((x) => x.id === id); return z?.label ? t.text(z.label) : tr('Tisch', 'Table'); };
