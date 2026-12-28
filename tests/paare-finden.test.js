import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, Runner, think, makeRng, validateManifest } from '../core/runtime.js';
import { checkGame } from '../tools/pruefen.mjs';
import makeGame from '../packs/games/paare-finden/game.js';
import makeBrain from '../packs/games/paare-finden/ai.js';

const manifest = JSON.parse(await readFile(new URL('../packs/games/paare-finden/paket.json', import.meta.url), 'utf8'));
const game = makeGame(kit); const brain = makeBrain(kit);
const cs = (text) => (text ? text.trim().split(/\s+/).map((c) => (c.includes('.') ? c : `${c}.0`)) : []);
/** Tisch mit genau diesen Karten in dieser Reihenfolge, Sitz 0 beginnt. */
function exact(cards, players = 2, options = {}, stock = '') { const t = new Table({ game, manifest, players, dealer: players - 1, rounds: 1, seed: 1, options }); const s = t.state; s.karten = cs(cards); s.stapel = cs(stock).reverse(); s.zahl = s.karten.length + s.stapel.length; s.wann = s.karten.map(() => -1); s.mal = s.karten.map(() => 0); return t; }
const settle = (t, until) => { const events = []; while (t.auto() && t.auto().id !== until) events.push(...t.runAuto()); return events; };
/** Wer dran ist, dreht diese Plätze um. */
const flip = (t, ...spots) => { const events = []; for (const k of spots.slice(0, -1)) events.push(...t.act(t.turns()[0], `platz:${k}`)); events.push(...t.act(t.turns()[0], `platz:${spots.at(-1)}`)); return events; };
const go = (t, ...spots) => { const events = flip(t, ...spots); events.push(...settle(t)); return events; };
const field = (t, seat = 0) => t.view(seat).zones[0].cards;
const count = (list, fn) => { const out = {}; for (const c of list) out[fn(c)] = (out[fn(c)] || 0) + 1; return Object.values(out); };

test('Beschreibung ist gültig, Regeltexte kurz genug und ohne Gedankenstriche', async () => {
  assert.deepEqual(validateManifest(manifest), []);
  for (const file of Object.values(manifest.rules)) { const text = await readFile(new URL(`../packs/games/paare-finden/${file}`, import.meta.url), 'utf8'); const words = text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length; assert.ok(words >= 200 && words <= 550, `${file}: ${words}`); assert.doesNotMatch(text, /[–—]/); assert.match(text, /## (Hausregeln|House rules)/); }
  for (const o of manifest.options) { assert.ok(o.label.de.length <= 40 && o.label.en.length <= 40, o.id); assert.ok(o.help.de && o.help.en && o.group.de, o.id); }
});

test('Auslegen: Jede Karte hat einen Partner, bei jeder Zahl und jeder Art von Paar', () => {
  for (const karten of [16, 24, 32, 52]) for (const paar of ['wert', 'farbe', 'zebra', 'gleich']) for (const joker of [false, true]) {
    const s = new Table({ game, manifest, players: 2, seed: 5, options: { karten, paar, joker } }).state; const left = s.karten.slice(); assert.equal(left.length, karten + (joker ? 2 : 0)); assert.equal(new Set(left).size, left.length);
    while (left.length) { const a = left.pop(); const j = left.findIndex((b) => game.match(s, a, b)); assert.ok(j >= 0, `${karten} ${paar}: ${a} bleibt allein`); left.splice(j, 1); }
  }
  const small = new Table({ game, manifest, players: 2, seed: 5, options: { karten: 16 } }).state; assert.deepEqual(count(small.karten, (c) => c[1]), Array(8).fill(2), 'bei 16 Karten jeder Wert genau zweimal');
});

test('Verdeckte Karten verraten in der Ansicht nichts, auch nicht nach dem Zudecken', () => {
  const t = exact('H7 D8 C7 S9 S8 C9'); const clean = () => field(t).filter((c) => c.face === null).every((c) => /^\?platz\d+$/.test(c.id)); assert.ok(clean()); flip(t, 0, 1); assert.deepEqual(field(t, 1).filter((c) => c.face).map((c) => c.id), cs('H7 D8')); assert.ok(clean()); settle(t); assert.ok(field(t).every((c) => c.face === null)); assert.ok(!/"(H7|D8|C7|S9)\./.test(JSON.stringify(t.view(0))));
});

test('Passt nicht: kurz ansehen, zudecken, der Nächste ist dran', () => {
  const t = exact('H7 D8 C7 S9 S8 C9'); flip(t, 0); assert.equal(t.view(0).prompt.de, 'Wo liegt noch eine 7?'); assert.ok(!t.legal(0).some((a) => a.id === 'platz:0')); assert.deepEqual(t.legal(1), []); flip(t, 1); assert.equal(t.state.phase, 'zeigen'); assert.equal(t.auto().delay, 1700); settle(t); assert.deepEqual(t.turns(), [1]); assert.deepEqual(t.state.versuche, [1, 0]);
});

test('Ein Paar: einsammeln, noch einmal, die Plätze bleiben', () => {
  const t = exact('H7 D8 C7 S9 S8 C9'); const events = go(t, 0, 2); assert.ok(events.some((e) => e.type === 'say' && e.text.de === 'Ein Paar!')); assert.deepEqual(t.turns(), [0]); assert.deepEqual(field(t).map((c) => c.slot), [1, 3, 4, 5]); assert.equal(t.view(0).zones[0].slots, 6); assert.equal(t.view(1).seats[0].badges[0].text.de, '1 Paar'); assert.equal(t.view(1).lastTrick.winner, 0);
  go(t, 1, 4); go(t, 3, 5); assert.equal(t.roundOver, true); assert.deepEqual(t.result.points, [3, 0]); assert.equal(t.result.title.de, 'Die meisten Paare: {s0}'); const u = exact('H7 C7 D8 S8', 2, { weiter: false }); go(u, 0, 1); assert.deepEqual(u.turns(), [1]); go(u, 2, 3); assert.deepEqual(u.result.winners, [0, 1]);
});

test('Was ein Paar ist: Wert, Farbe, Rot und Schwarz, genau gleich, Joker', () => {
  const m = (art, a, b) => game.match({ art }, cs(a)[0], cs(b)[0]); assert.ok(m('wert', 'H7', 'C7') && m('wert', 'H7', 'D7') && !m('wert', 'H7', 'H8')); assert.ok(m('farbe', 'H7', 'D7') && !m('farbe', 'H7', 'C7')); assert.ok(m('zebra', 'H7', 'C7') && !m('zebra', 'H7', 'D7')); assert.ok(m('gleich', 'H7.0', 'H7.1') && !m('gleich', 'H7', 'D7')); assert.ok(m('wert', 'X1', 'X2') && !m('wert', 'X1', 'H7'));
  const ask = (art, c) => { const t = exact(`${c} D8 C9 S9`, 2, { paar: art }); flip(t, 0); return t.view(0).prompt.de; }; assert.equal(ask('farbe', 'HQ'), 'Wo liegt Karo-Dame?'); assert.equal(ask('zebra', 'HK'), 'Wo liegt ein König in Schwarz?'); assert.equal(ask('gleich', 'HA'), 'Wo liegt noch einmal Herz-Ass?'); assert.equal(ask('wert', 'X1'), 'Wo liegt der andere Joker?');
});

test('Dritte Karte: gehört sie zu einer der beiden, zählt das Paar', () => {
  const t = exact('H7 D8 C7 S9 S8 C9', 2, { dritte: true }); flip(t, 0, 1); assert.equal(t.state.phase, 'suchen'); assert.equal(t.view(0).prompt.de, 'Passt nicht. Eine dritte darfst du noch'); flip(t, 4); assert.equal(t.state.phase, 'paar'); assert.deepEqual(t.state.paar, [1, 4]); assert.equal(field(t).find((c) => c.id === 'H7.0').dim, true); settle(t); assert.equal(t.state.karten[0], 'H7.0'); go(t, 0, 3, 5); assert.deepEqual(t.state.gefunden[0].length, 2, 'die dritte passt zur zweiten'); const u = exact('H7 D8 CT S9 S8 C9 C7 ST', 2, { dritte: true }); go(u, 0, 1, 2); assert.deepEqual(u.turns(), [1]);
});

test('Verrückt: Karten, die nicht passen, tauschen die Plätze', () => { const t = exact('H7 D8 C7 S9 S8 C9', 2, { tausch: true }); flip(t, 0, 3); t.runAuto(); assert.equal(t.state.phase, 'tauschen'); assert.deepEqual(field(t).filter((c) => c.face).map((c) => [c.slot, c.id]), [[0, 'S9.0'], [3, 'H7.0']]); settle(t); assert.deepEqual(t.state.karten, cs('S9 D8 C7 H7 S8 C9')); });

test('Lücken auffüllen, und neu mischen, wenn kein Paar mehr ausliegt', () => {
  const s = new Table({ game, manifest, players: 2, seed: 3, options: { karten: 52, nachlegen: true } }).state; assert.equal(s.karten.length, 16); assert.equal(s.stapel.length, 36); assert.equal(new Table({ game, manifest, players: 2, seed: 3, options: { karten: 16, nachlegen: true } }).state.stapel.length, 0);
  const t = exact('H7 C7 D8 S9', 2, {}, 'S8 C9'); go(t, 0, 1); assert.deepEqual(t.state.karten, cs('S8 C9 D8 S9')); assert.equal(t.view(0).facts.some((f) => f.label.de === 'Kommen noch'), false);
  const u = exact('H7 C7 D8 S9', 2, {}, 'HT HJ S8 C9 ST SJ'); const events = go(u, 0, 1); assert.ok(events.some((e) => e.type === 'deal')); assert.equal(u.state.karten.length + u.state.stapel.length, 8); assert.match(u.view(0).tip.de, /neu gemischt/); assert.ok(u.state.karten.some((a, i) => u.state.karten.some((b, j) => j > i && game.match(u.state, a, b))));
});

test('Punkte nach Wert, Joker doppelt, Zeit zum Merken', () => {
  const t = exact('HA CA D8 S8', 2, { wertung: 'wert' }); go(t, 0, 1); go(t, 2, 3); assert.deepEqual(t.result.points, [19, 0]); const u = exact('X1 X2 D8 S8'); go(u, 0, 1); go(u, 2, 3); assert.deepEqual(u.result.points, [3, 0]); assert.match(u.result.notes[0].de, /Joker zwei/);
  for (const [zeit, delay] of [['kurz', 900], ['lang', 3200]]) { const v = exact('H7 D8 C7 S8', 2, { zeit }); flip(v, 0, 1); assert.equal(v.auto().delay, delay); }
});

test('Allein: Es zählen die Versuche, das Ziel steht oben', () => {
  const t = exact('H7 D8 C7 S8', 1); assert.equal(t.view(0).facts[1].value.de, '0, Ziel 5'); go(t, 0, 1); assert.deepEqual(t.turns(), [0]); go(t, 0, 2); go(t, 1, 3); assert.equal(t.roundOver, true); assert.deepEqual(t.result.points, [67]); assert.deepEqual(t.result.winners, [0]); assert.equal(t.result.heads[0].de, 'Geschafft!');
  const u = exact('H7 D8 C7 S8', 1); for (let i = 0; i < 4; i++) go(u, 0, 1); go(u, 0, 2); go(u, 1, 3); assert.deepEqual(u.result.winners, []); assert.equal(u.result.heads[0].de, 'Alles gefunden!');
});

test('Siegel: drei Paare hintereinander, mehr als die Hälfte zu dritt, allein mit Elefantengedächtnis', () => {
  const t = exact('H7 C7 D8 S8 H9 C9 HT CT', 3); go(t, 0, 1); go(t, 2, 3); go(t, 4, 5); go(t, 6, 7); assert.deepEqual(t.result.feats, [['lauf', 'haelfte'], [], []]);
  const u = new Table({ game, manifest, players: 1, rounds: 1, seed: 4 }); while (!u.over) { if (u.auto()) { u.runAuto(); continue; } const [a, b] = (() => { const h = game.hidden(u.state); return [h[0], h.find((k) => k !== h[0] && game.match(u.state, u.state.karten[h[0]], u.state.karten[k]))]; })(); flip(u, a, b); } assert.deepEqual(u.result.points, [100]); assert.ok(u.result.feats[0].includes('elefant'));
});

test('Gedachte Verteilungen ändern nur, was noch niemand gesehen hat', () => {
  const rng = makeRng(2); let moved = 0; for (let seed = 1; seed <= 6; seed++) { const t = new Table({ game, manifest, players: 2 + (seed % 3), rounds: 1, seed, options: { nachlegen: seed % 2 === 0, tausch: seed % 3 === 0 } }); while (!t.over) { if (t.auto()) { t.runAuto(); continue; } const x = game.determinize(t.state, 0, rng); t.state.karten.forEach((c, k) => { if (c && t.state.wann[k] >= 0) assert.equal(x.karten[k], c); }); assert.deepEqual([...x.karten, ...x.stapel].sort(), [...t.state.karten, ...t.state.stapel].sort()); if (JSON.stringify(x.karten) !== JSON.stringify(t.state.karten)) moved++; const s = t.turns()[0]; t.act(s, think(t, s, brain, 2, rng)); } } assert.ok(moved > 50);
});

test('Stufe 3 holt bekannte Paare und fängt sonst mit etwas Neuem an', () => {
  const t = exact('H7 D8 C7 S9 S8 C9 HT ST'); go(t, 0, 1); go(t, 2, 3); assert.ok(['platz:0', 'platz:2'].includes(think(t, 0, brain, 3, makeRng(1)))); flip(t, 0); assert.equal(think(t, 0, brain, 3, makeRng(1)), 'platz:2'); assert.equal(game.explain(t.state, 0, 'platz:2').de, 'da lag der Partner');
  const u = exact('H7 D8 C7 S9 S8 C9 HT ST'); go(u, 0, 1); for (let i = 0; i < 10; i++) assert.ok(!['platz:0', 'platz:1'].includes(think(u, 1, brain, 3, makeRng(i))));
});

test('Zufallspartien mit allen Hausregeln ohne Auffälligkeit', () => { const { errors, steps } = checkGame({ game, manifest }, { rounds: 30, seed: 700 }); assert.deepEqual(errors, []); assert.ok(steps > 5000); });

/** Vorsprung in Standardfehlern, zu zweit. */
function match(a, b, games) {
  const diffs = []; const rng = makeRng(4); for (let i = 0; i < games; i++) { const t = new Table({ game, manifest, players: 2, rounds: 1, seed: 40 + (i >> 1), dealer: 0 }); while (!t.over) { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, think(t, s, brain, (s + i) % 2 ? b : a, rng)); } } const p = t.result.points; diffs.push((p[0] - p[1]) * (i % 2 ? -1 : 1)); }
  const mean = kit.sum(diffs) / games; return mean / Math.sqrt(kit.sum(diffs, (x) => (x - mean) ** 2) / (games - 1) / games);
}
test('Wer sich mehr merkt, gewinnt öfter', () => { assert.ok(match(2, 1, 60) > 2.5); assert.ok(match(3, 2, 60) > 2.5); });

/** n Paare zu je zwei Farben, von den ersten k Paaren weiß man, wo eine Karte liegt. Die bekannten liegen auf 0 bis k − 1, ihre Partner n Plätze weiter. */
function known(n, k, options = {}) { const R = '789TJQK'; const t = exact([...R.slice(0, n)].map((r) => `H${r}`).concat([...R.slice(0, n)].map((r) => `D${r}`)).join(' '), 2, { paar: 'farbe', ...options }); const s = t.state; s.wann = s.karten.map((_, i) => (i < k ? i + 1 : -1)); s.mal = s.karten.map((_, i) => (i < k ? 1 : 0)); s.zug = 20; return t; }
const spot = (t, seat = t.turns()[0], seed = 1) => Number(think(t, seat, brain, 4, makeRng(seed), { ms: 2000 }).split(':')[1]);
test('Profi weiß, wann die zweite Karte eine neue und wann eine bekannte sein muss, und wann man gar nichts verrät', () => {
  for (const [n, k, old] of [[3, 0, false], [3, 1, true], [3, 2, false], [4, 1, false], [4, 2, true], [6, 3, false], [7, 3, true], [7, 5, true]]) { const t = known(n, k); assert.ok(spot(t) >= k, `${n} Paare, ${k} bekannt: erst etwas Neues`); flip(t, k); assert.equal(spot(t) < k, old, `${n} Paare, ${k} bekannt`); }
  const t = known(7, 6); assert.ok(spot(t) < 6, 'fast alles bekannt: Wer jetzt aufdeckt, schenkt dem Nächsten eine Serie'); flip(t, spot(t)); assert.ok(spot(t) < 6); go(t, spot(t)); assert.deepEqual(t.turns(), [1]); assert.ok(spot(t) >= 6, 'hat der Vorige gepasst, geht es weiter');
  const u = known(3, 1); flip(u, 3); assert.notEqual(u.state.karten[3], null);
});
test('Profi liest nichts, was noch niemand gesehen hat, und spielt in allen Spielarten gültig', () => {
  const t = known(6, 3); flip(t, 3); const before = [1, 2, 3, 4, 5].map((i) => spot(t, 0, i)); const s = t.state; const hidden = [4, 5, 6, 7, 8, 9, 10, 11]; const cards = hidden.map((k) => s.karten[k]).reverse(); hidden.forEach((k, i) => { s.karten[k] = cards[i]; }); assert.deepEqual([1, 2, 3, 4, 5].map((i) => spot(t, 0, i)), before);
  let i = 0; for (const karten of [16, 32]) for (const paar of ['wert', 'farbe', 'zebra', 'gleich']) for (const more of [{}, { joker: true, dritte: true }, { weiter: false, tausch: true }]) { const x = new Table({ game, manifest, players: 1 + (i % 4), rounds: 1, seed: ++i, options: { karten, paar, ...more } }); const rng = makeRng(i); for (let n = 0; !x.roundOver && n < 900; n++) if (x.auto()) x.runAuto(); else x.act(x.turns()[0], think(x, x.turns()[0], brain, 4, rng, { ms: 60 })); assert.equal(x.state.grund, 'alle', `${karten} ${paar}`); }
});

test('Läuft im Taktgeber von allein durch', async () => {
  const table = new Table({ game, manifest, players: 4, rounds: 1, seed: 12 }); await new Promise((done, fail) => { const timer = setTimeout(() => fail(new Error('hängt')), 20000); const runner = new Runner({ table, pace: 0, seats: Array.from({ length: 4 }, () => ({ kind: 'ai', level: 2, brain, delay: 0 })), onUpdate: () => { if (table.over) { clearTimeout(timer); runner.stop(); done(); } } }); runner.start(); }); assert.ok(table.over);
});
