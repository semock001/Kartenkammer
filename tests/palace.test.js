/* Regeln von Palace: Geben, Tauschen, Legen, Sonderkarten, drei Phasen, alle Hausregeln, Ende, KI. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, clone, defaultOptions, checkLessons } from '../core/runtime.js';
import { runLesson } from '../tools/lektionen.mjs';
import makeGame from '../packs/games/palace/game.js';
import makeBrain from '../packs/games/palace/ai.js';

const read = (f) => JSON.parse(readFileSync(new URL(`../packs/games/palace/${f}`, import.meta.url)));
const manifest = read('paket.json'); const game = makeGame(kit); const brain = makeBrain(kit);
const newTable = (players = 3, options = {}, seed = 1, rounds = 3) => new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, seed, rounds, dealer: 0 });
const ids = (text) => (text || '').split(' ').filter(Boolean).map((c) => `${c}.0`); const faces = (list) => list.filter(Boolean).map((c) => c.slice(0, 2)).join(' ');
/** Lage bauen. Je Sitz „Hand | offen | verdeckt“, stock in Ziehfolge, pile von unten nach oben. */
function lage(sitze, { pile = '', stock = '', turn = 0, ...options } = {}) {
  const t = newTable(sitze.length, options); const s = t.state; const teile = sitze.map((x) => x.split('|').map((y) => ids(y.trim()))); const three = (l = []) => [...l, null, null, null].slice(0, Math.max(3, l.length));
  Object.assign(s, { phase: 'spiel', hands: teile.map((x) => x[0]), offen: teile.map((x) => three(x[1])), zu: teile.map((x) => three(x[2])), pile: ids(pile), stock: ids(stock), last: pile ? { seat: 1, n: 1 } : null, turn, fertig: sitze.map(() => true), wahl: sitze.map(() => null), neu: sitze.map(() => []), known: {}, raus: [], dir: 1 }); return t;
}
const acts = (t, seat) => t.legal(seat).map((a) => a.id); const settle = (t) => { while (!t.roundOver && t.auto()) t.runAuto(); };
const run = (t, ...moves) => { for (const m of moves) { const [seat, id] = m.split('|'); t.act(+seat, id.replace(/\b([CSHD][2-9TJQKA]|X[12])\b/, '$1.0')); } };
const passt = (pile, r, options = {}) => { const t = lage(['C4', 'C5', 'C6'], { pile, ...options }); return game.fits(t.state, r); };

test('Geben: drei verdeckte, drei offene, drei auf der Hand, zu sechst mit zwei Kartenspielen', () => {
  for (const n of [2, 3, 4, 5, 6]) {
    const { state: s } = newTable(n, {}, n); assert.equal(s.phase, 'tausch'); assert.ok([s.hands, s.offen, s.zu].every((l) => l.length === n && l.every((x) => x.length === 3))); const all = [...s.hands, ...s.offen, ...s.zu, s.stock].flat(); assert.equal(all.length, n === 6 ? 104 : 52); assert.equal(new Set(all).size, all.length); assert.equal(s.copies, n === 6 ? 2 : 1);
  }
  assert.equal(newTable(5, { zahl: 4 }).state.copies, 2, 'fünfmal elf Karten sind zu viel für ein Blatt'); const v = newTable(4, { zahl: 4, hand: 4 }).state; assert.equal(v.copies, 1); assert.equal(v.zu[0].length, 4); assert.equal(newTable(2, { blatt: 'zwei' }).state.copies, 2); assert.ok(newTable(3, { joker: 'raeumt' }).state.stock.length === 54 - 27); assert.equal(newTable(3, { hand: 6 }).state.hands[0].length, 6);
});

test('Tauschen: Hand gegen offen in beliebiger Folge, Beste nach vorn, dann beginnt die niedrigste Karte', () => {
  const t = newTable(3, {}, 4); const s = t.state; assert.deepEqual(t.turns(), [0, 1, 2]); const [a] = s.hands[0]; const b = s.offen[0][1];
  t.act(0, `wahl:${b}`); assert.ok(acts(t, 0).includes(`gegen:${a}`)); assert.deepEqual(t.view(1).zones, clone(t.view(1)).zones); assert.ok(!acts(t, 0).includes(`gegen:${s.offen[0][0]}`)); t.act(0, `gegen:${a}`); assert.ok(s.hands[0].includes(b)); assert.equal(s.offen[0][1], a); assert.equal(s.known[b], 0, 'die offene Karte haben alle gesehen');
  t.act(0, `wahl:${b}`); t.act(0, `wahl:${b}`); assert.equal(s.wahl[0], null); Object.assign(s, { hands: [ids('C2 DK H4'), ids('S5 S6 S7'), ids('D3 D8 HT')], offen: [ids('S4 HA DT'), ids('C5 C6 C7'), ids('D5 D6 D7')] });
  assert.ok(acts(t, 0).includes('beste')); t.act(0, 'beste'); assert.deepEqual(faces(s.offen[0]).split(' ').sort(), ['C2', 'DT', 'HA']); assert.ok(!acts(t, 0).includes('beste')); t.act(0, 'fertig'); assert.deepEqual(t.turns(), [1, 2]); assert.equal(t.view(1).seats[0].badges[0].text.de, 'bereit');
  t.act(2, 'fertig'); t.act(1, 'fertig'); assert.equal(s.phase, 'spiel'); assert.equal(s.turn, 2, 'die Drei ist die niedrigste'); assert.equal(newTable(3, { tauschen: false }).state.phase, 'spiel');
});

test('Legen: gleich hoch oder höher, mehrere gleiche, danach nachziehen', () => {
  const t = lage(['C7 H7 S4 | DA | D9', 'C9 | |', 'CJ | |'], { pile: 'D6', stock: 'H3 S3 D3' }); assert.deepEqual(acts(t, 0), ['leg:C7.0:2', 'leg:C7.0:1', 'leg:H7.0:2', 'leg:H7.0:1']); assert.match(t.view(0).why['S4.0'].de, /Sechs oder höher/); assert.equal(t.view(0).facts[0].value.de, 'ab 6');
  run(t, '0|leg:H7:2'); assert.equal(faces(t.state.hands[0]), 'H3 S3 S4'); assert.equal(faces(t.state.pile), 'D6 H7 C7'); assert.equal(t.state.turn, 1);
  assert.ok(passt('C8', '8') && passt('C8', '9') && !passt('C8', '7')); assert.ok(!passt('C8', '8', { gleich: false }) && passt('C8', '9', { gleich: false })); assert.ok(passt('', '3'));
});

test('Nichts passt: Der Tisch nimmt den Stapel auf, der Nächste beginnt oder derselbe noch einmal', () => {
  for (const nachnehmen of ['weiter', 'selbst']) { const t = lage(['C4 D5 | |', 'C9 | |', 'CJ | |'], { pile: 'D6 H9 HK', nachnehmen }); assert.equal(t.view(0).prompt.de, 'Nichts passt. Du nimmst den Stapel'); assert.deepEqual(t.auto(), { id: 'nimm', delay: 1500 }); t.runAuto(); const { state: s } = t; assert.equal(faces(s.hands[0]), 'C4 D5 D6 H9 HK'); assert.equal(s.known['HK.0'], 0); assert.deepEqual(s.pile, []); assert.equal(s.turn, nachnehmen === 'selbst' ? 0 : 1); assert.deepEqual(s.nahm, [1, 0, 0]); }
  const frei = lage(['C4 CK | |', 'C9 | |'], { pile: 'D6', freiwillig: true }); assert.deepEqual(acts(frei, 0), ['leg:CK.0:1', 'nimm']); run(frei, '0|nimm'); assert.equal(frei.state.hands[0].length, 3); assert.deepEqual(acts(lage(['C4 CK | |', 'C9 | |'], { pile: 'D6' }), 0), ['leg:CK.0:1']);
});

test('Zwei und Zehn: gehen immer, Neustart und Abräumen, auf Wunsch ganz normal', () => {
  assert.ok(passt('CA', '2') && passt('CA', 'T')); assert.ok(passt('CA C2', '3')); assert.ok(!passt('CA', '2', { zwei: 'normal' }) && !passt('C2', '2', { zwei: 'normal', gleich: false }) && passt('C2', '3', { zwei: 'normal' })); assert.ok(!passt('CJ', 'T', { zehn: 'normal' }) && passt('C9', 'T', { zehn: 'normal' }));
  const t = lage(['CT C4 | |', 'C9 | |', 'CJ | |'], { pile: 'D6 HA' }); assert.match(t.legal(0)[0].label.de, /abräumen/); run(t, '0|leg:CT:1'); assert.equal(t.state.phase, 'brennt'); assert.match(t.view(0).prompt.de, /Die Zehn räumt ab. Du bist dran/); settle(t); assert.deepEqual([t.state.turn, t.state.pile.length, t.state.weg], [0, 0, 3]);
  const n = lage(['CT C4 | |', 'C9 | |', 'CJ | |'], { pile: 'D6 HA', nochmal: false }); run(n, '0|leg:CT:1'); settle(n); assert.equal(n.state.turn, 1); const g = lage(['CT C4 | |', 'C9 CK | |', 'CJ | |'], { pile: 'D6', zehn: 'normal' }); run(g, '0|leg:CT:1'); assert.equal(g.state.turn, 1);
});

test('Vier Gleiche: über mehrere Spieler, nur auf einmal, gar nicht, und außer der Reihe eingeworfen', () => {
  const start = (vier, more = {}) => lage(['C8 D8 C4 | |', 'H8 CK | |', 'CJ CQ | |'], { pile: 'D6 S8', vier, ...more }); const a = start('stapel'); run(a, '0|leg:C8:2', '1|leg:H8:1'); assert.equal(a.state.phase, 'brennt'); assert.equal(a.state.vierer[1], 1); settle(a); assert.equal(a.state.turn, 1);
  for (const vier of ['einer', 'aus']) { const b = start(vier); run(b, '0|leg:C8:2', '1|leg:H8:1'); assert.equal(b.state.phase, 'spiel'); assert.equal(b.state.pile.length, 5); }
  const e = lage(['C8 D8 H8 S8 C4 | |', 'CK | |'], { vier: 'einer' }); run(e, '0|leg:C8:4'); assert.equal(e.state.phase, 'brennt'); const x = lage(['C8 D8 H8 S8 C4 | |', 'CK | |'], { vier: 'aus' }); run(x, '0|leg:C8:4'); assert.equal(x.state.turn, 1);
  const w = lage(['C8 C4 | |', 'C9 CK | |', 'S8 H8 CQ | |', 'CJ | |'], { pile: 'D8', einwurf: true }); run(w, '0|leg:C8:1'); assert.equal(w.state.phase, 'einwurf'); assert.deepEqual(w.turns(), [2]); assert.ok(!JSON.stringify(w.view(1)).includes('S8')); assert.equal(w.legal(2).at(-2).label.de, 'Zwei Achten einwerfen');
  const z = Table.restore(w.snapshot(), { game, manifest }); run(w, '2|rein'); assert.equal(w.state.phase, 'brennt'); settle(w); assert.deepEqual([w.state.turn, faces(w.state.hands[2])], [2, 'CQ']); run(z, '2|lass'); assert.deepEqual([z.state.phase, z.state.turn], ['spiel', 1]);
});

test('Unsichtbare Karte, danach tiefer, aussetzen und Richtungswechsel', () => {
  assert.ok(passt('CK', '3', { unsichtbar: '3' }) && !passt('CK C3', '9', { unsichtbar: '3' }) && passt('CK C3', 'A', { unsichtbar: '3' }) && passt('C3', '4', { unsichtbar: '3' })); assert.ok(passt('CK', '8', { unsichtbar: '8' }));
  assert.ok(passt('C7', '4', { tiefer: '7' }) && passt('C7', '7', { tiefer: '7' }) && !passt('C7', '8', { tiefer: '7' }) && passt('C7', 'T', { tiefer: '7' }) && !passt('C7', '7', { tiefer: '7', gleich: false })); assert.equal(lage(['C4', 'C5'], { pile: 'C7', tiefer: '7' }).view(0).facts[0].value.de, 'bis 7');
  const a = lage(['C8 D8 C4 | |', 'CK | |', 'CJ | |'], { aussetzen: '8' }); run(a, '0|leg:C8:2'); assert.equal(a.state.turn, 2, 'einer setzt aus, auch bei zwei Achten'); const zwei = lage(['CJ C4 | |', 'CK | |'], { aussetzen: 'J' }); run(zwei, '0|leg:CJ:1'); assert.equal(zwei.state.turn, 0);
  const r = lage(['C9 C4 | |', 'CK CJ | |', 'CQ CA | |'], { richtung: '9' }); run(r, '0|leg:C9:1'); assert.equal(r.state.turn, 2); run(r, '2|leg:CQ:1'); assert.equal(r.state.turn, 1); assert.equal(r.view(0).facts[1].value.de, 'rechts herum');
});

test('Ass und Joker', () => {
  assert.ok(!passt('CK', 'A', { ass: 'niedrig' }) && passt('CA', '3', { ass: 'niedrig' })); const w = lage(['CA C4 | |', 'CK | |', 'CJ CQ | |', 'D9 | |'], { ass: 'wahl', pile: 'C9' }); run(w, '0|leg:CA:1'); assert.equal(w.state.phase, 'wahl'); assert.deepEqual(acts(w, 0), ['an:1', 'an:2', 'an:3']); run(w, '0|an:2'); assert.equal(w.state.turn, 2); assert.equal(w.auto().id, 'nimm');
  const j = lage(['X1 C4 | |', 'X2 CA | |', 'CA C2 CT | |'], { joker: 'nehmen', pile: 'C9' }); run(j, '0|leg:X1:1'); assert.deepEqual(acts(j, 1), ['leg:X2.0:1'], 'nur ein Joker rettet'); run(j, '1|leg:X2:1'); assert.equal(j.auto().id, 'nimm'); settle(j); assert.equal(j.state.hands[2].length, 6);
  assert.ok(passt('CK X1', 'A', { joker: 'unsichtbar' }) && !passt('CK X1', 'Q', { joker: 'unsichtbar' })); const b = lage(['X1 C4 | |', 'CK | |'], { joker: 'raeumt', pile: 'C9' }); run(b, '0|leg:X1:1'); assert.equal(b.state.phase, 'brennt'); assert.match(b.view(0).prompt.de, /Der Joker räumt ab/);
});

test('Drei Phasen: Hand, offene, verdeckte Karten. Blind daneben heißt alles aufnehmen', () => {
  const t = lage(['CK | C9 D9 H4 | C5 SA S3', 'CA | HA | HK', 'CQ | |'], { pile: 'CJ' }); assert.deepEqual(acts(t, 0), ['leg:CK.0:1']); run(t, '0|leg:CK:1'); assert.equal(game.stage(t.state, 0), 'offen'); t.state.pile = ids('C8'); t.state.turn = 0; assert.deepEqual(acts(t, 0), ['leg:C9.0:2', 'leg:C9.0:1', 'leg:D9.0:2', 'leg:D9.0:1']); run(t, '0|leg:C9:2'); assert.deepEqual(t.state.offen[0], [null, null, 'H4.0']);
  t.state.pile = []; t.state.turn = 0; run(t, '0|leg:H4:1'); assert.equal(game.stage(t.state, 0), 'zu'); t.state.pile = ids('C8'); t.state.turn = 0; assert.deepEqual(acts(t, 0), ['blind:0', 'blind:1', 'blind:2']); const tray = t.view(0).zones.find((z) => z.id === 'tisch0'); assert.deepEqual(tray.cards.map((c) => c.id), ['?u0-0', '?u0-1', '?u0-2']);
  run(t, '0|blind:1'); assert.equal(t.state.phase, 'probe'); assert.equal(t.view(2).zones.find((z) => z.id === 'probe').cards[0].face, 'SA'); settle(t); assert.equal(faces(t.state.pile), 'C8 SA'); assert.equal(t.state.turn, 1); t.state.turn = 0; run(t, '0|blind:0'); assert.match(t.view(0).prompt.de, /Passt nicht/); settle(t); assert.equal(faces(t.state.hands[0]), 'C5 C8 SA'); assert.equal(game.stage(t.state, 0), 'hand', 'erst muss die Hand wieder leer werden'); assert.deepEqual(t.state.zu[0], [null, null, 'S3.0']);
});

test('Blind vom Stapel probieren, offene Karte mitnehmen, letzte Handkarten mit offenen, nicht mit einer Sonderkarte enden', () => {
  const p = lage(['C4 D5 H5 | |', 'C9 | |'], { pile: 'CQ', stock: 'CK C3', probieren: true }); assert.deepEqual(acts(p, 0), ['probier', 'nimm']); run(p, '0|probier'); settle(p); assert.deepEqual([faces(p.state.pile), p.state.turn, p.state.hands[0].length], ['CQ CK', 1, 3]); const q = lage(['C4 D5 H5 | |', 'C9 | |'], { pile: 'CQ', stock: 'C3', probieren: true }); run(q, '0|probier'); settle(q); assert.equal(faces(q.state.hands[0]), 'C3 C4 D5 H5 CQ');
  const o = lage([' | C4 D5 | C9', 'CK | |'], { pile: 'CQ', offenmit: true }); assert.equal(o.auto(), null); assert.deepEqual(acts(o, 0), ['nimm:C4.0', 'nimm:D5.0']); run(o, '0|nimm:C4'); assert.equal(faces(o.state.hands[0]), 'C4 CQ'); assert.equal(faces(o.state.offen[0]), 'D5');
  const z = lage(['C9 | D9 H9 CK |', 'CA | |'], { pile: 'C8', zusammen: true }); assert.deepEqual(acts(z, 0), ['leg:C9.0:3', 'leg:C9.0:2', 'leg:C9.0:1']); run(z, '0|leg:C9:3'); assert.equal(faces(z.state.offen[0]), 'CK'); assert.deepEqual(acts(lage(['C9 | D9 H9 CK |', 'CA | |'], { pile: 'C8' }), 0), ['leg:C9.0:1']);
  const s = lage(['C2 | |', 'CA CK | |'], { pile: 'C8', schluss: true }); assert.equal(s.auto().id, 'nimm'); assert.match(s.view(0).why['C2.0'].de, /Sonderkarte/); assert.deepEqual(acts(lage(['C2 | |', 'CA CK | |'], { schluss: true }), 0), ['leg:C2.0:1'], 'auf leerem Tisch ist es erlaubt'); const b = lage([' | | CT', 'CA CK | |'], { pile: 'C8', schluss: true }); run(b, '0|blind:0'); assert.equal(b.state.probe.ok, false);
});

test('Ende: Plätze, Striche, nächster Geber, Zählen nach Plätzen und die Grenze gegen endlose Runden', () => {
  const t = lage(['CK | |', 'CA | |', 'C4 C5 C6 | |'], { pile: 'C8' }); run(t, '0|leg:CK:1'); assert.ok(!t.roundOver); assert.equal(t.view(0).idle, true); assert.equal(t.view(1).seats[0].badges[0].text.de, '1. fertig'); run(t, '1|leg:CA:1'); assert.ok(t.roundOver); assert.deepEqual(t.result.points.map((x) => x + 0), [0, 0, -1]); assert.deepEqual([t.result.winners, t.result.nextDealer, t.result.carry], [[0, 1], 2, { erster: 0, letzter: 2 }]); assert.equal(t.result.lines[2].value.de, 'noch 3 Karten'); assert.equal(t.result.title.de, 'Letzter: {s2}');
  const p = lage(['CK | |', 'CA | |', 'C4 | |'], { pile: 'C8', wertung: 'platz' }); run(p, '0|leg:CK:1', '1|leg:CA:1'); assert.deepEqual(p.result.points.map((x) => x + 0), [0, -1, -2]);
  const l = lage(['C4 | |', 'C5 C6 | |', 'C7 | C9 |'], { pile: 'C8' }); l.state.nahm = [10, 10, 9]; l.runAuto(); assert.ok(l.roundOver); assert.equal(l.state.letzter, 0, 'gleich viele Karten: Wer gerade aufnahm, verliert'); assert.match(l.result.notes[0].de, /30 Mal/);
  const z = newTable(2, { ziel: 3 }, 4); const rng = makeRng(2); let n = 0; while (!z.over && n++ < 9000) { if (z.roundOver) z.nextRound(); else if (z.auto()) z.runAuto(); else { const s = z.turns()[0]; z.act(s, think(z, s, brain, 2, rng)); } } assert.ok(z.over); assert.equal(Math.min(...z.totals), -3);
});

test('Nächste Runde: wer beginnt, und der Kartentausch wie beim Präsidenten', () => {
  const next = (options) => { const t = lage(['CK | |', 'CA | |', 'C4 | |'], { pile: 'C8', tauschen: false, ...options }); run(t, '0|leg:CK:1', '1|leg:CA:1'); t.nextRound(); return t; };
  assert.equal(next({ anfang: 'verlierer' }).state.turn, 2); assert.equal(next({ anfang: 'sieger' }).state.turn, 0); const l = next({ anfang: 'links' }); assert.deepEqual([l.dealer, l.state.turn], [2, 0]);
  for (const [erbe, k] of [['eine', 1], ['zwei', 2]]) { const s = next({ erbe, tauschen: true }).state; assert.equal(s.neu[0].length, k); assert.equal(s.neu[2].length, k); assert.ok(s.neu[0].every((c) => s.hands[0].includes(c) && s.known[c] === 0) && s.neu[2].every((c) => s.hands[2].includes(c) && s.known[c] === 2)); assert.deepEqual(s.hands.map((h) => h.length), [3, 3, 3]); const v = (c) => (game.special(s.o, c[1]) ? 20 : 0) + game.ORDER.indexOf(c[1]); assert.ok(s.hands[2].every((c) => s.neu[2].includes(c) || v(c) <= Math.min(...s.neu[0].map(v)))); }
  assert.deepEqual(next({}).state.neu, [[], [], []]);
});

test('Erfolge: vier Gleiche, alles blind getroffen, nie aufgenommen', () => {
  const t = lage(['C8 | | C9', 'H8 D8 CA CK | |', 'C4 | |'], { pile: 'S8' }); run(t, '0|leg:C8:1', '1|leg:H8:2'); settle(t); run(t, '1|leg:CA:1'); assert.equal(t.auto().id, 'nimm'); t.runAuto(); run(t, '0|blind:0'); settle(t); while (!t.roundOver) { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, think(t, s, brain, 2, makeRng(1))); } }
  assert.deepEqual(t.state.vierer, [0, 1, 0]); assert.ok(t.result.feats[1].includes('vierling')); assert.ok(t.result.feats[0].includes('federleicht')); assert.ok(!t.result.feats[2].includes('federleicht'));
  const h = lage([' | | C9 CJ CK', 'C5 C6 | |'], { pile: 'C8' }); for (const [k, pile] of [[0, 'C8'], [1, 'C8'], [2, 'C8']]) { h.state.pile = ids(pile); h.state.turn = 0; run(h, `0|blind:${k}`); settle(h); } assert.ok(h.roundOver); assert.deepEqual(h.result.feats, [['hellseher', 'federleicht', 'erster'], []]);
  const d = lage([' | | C4 CJ CK', 'C5 C6 | |'], { pile: 'C8' }); run(d, '0|blind:0'); settle(d); assert.ok(d.state.blind[0] < 0, 'einmal daneben, kein Hellseher');
});

test('Geheim bleibt geheim, auch die eigenen verdeckten Karten, und Aufgenommenes bleibt im Gedächtnis', () => {
  for (const options of [{}, { einwurf: true, joker: 'unsichtbar', probieren: true, erbe: 'zwei', offenmit: true }]) {
    const t = newTable(4, options, 8, 2); const rng = makeRng(2); let known = 0;
    for (let n = 0; n < 700 && !t.over; n++) {
      if (t.roundOver) { t.nextRound(); continue; }
      for (let s = 0; s < 4; s++) {
        const json = JSON.stringify(t.view(s)); for (let o = 0; o < 4; o++) { if (o !== s) for (const c of t.state.hands[o]) assert.ok(!json.includes(`"${c}"`), `Sitz ${s} sieht ${c}`); for (const c of t.state.zu[o]) if (c) assert.ok(!json.includes(`"${c}"`), `${c} liegt verdeckt`); }
        const d = game.determinize(t.state, s, rng); assert.deepEqual(game.view(clone(d), s), game.view(t.state, s)); assert.deepEqual(game.legal(d, s), game.legal(t.state, s)); const all = (x) => [...x.hands, ...x.zu, x.stock].flat().filter(Boolean).sort(); assert.deepEqual(all(d), all(t.state));
        for (const [c, who] of Object.entries(t.state.known)) { assert.ok(t.state.hands[who].includes(c), `${c} ist nicht mehr bei ${who}`); assert.ok(d.hands[who].includes(c)); known++; }
      }
      if (t.auto()) { t.runAuto(); continue; } const s = rng.pick(t.turns()); const id = rng() < 0.3 ? rng.pick(t.legal(s)).id : think(t, s, brain, 1 + (n % 2), rng); const why = game.explain(t.state, s, id); assert.ok(why.de && why.en); t.act(s, id);
    }
    assert.ok(known > 50);
  }
});

test('KI: spart Sonderkarten, legt Niedriges und Gleiches, räumt ab und macht fertig, wenn es geht', () => {
  const rng = makeRng(1); const best = (t, level) => think(t, t.turns()[0], brain, level, rng);
  const a = lage(['C5 C9 C2 | HA | S3', 'CK CQ CJ | DA | S4', 'D4 D5 D6 | SA | S5'], { pile: 'C4', stock: 'H3 H4 H5 H6 H7 H9' }); for (const level of [2, 3]) assert.equal(best(a, level), 'leg:C5.0:1');
  const p = lage(['C6 D6 CA | HA | S3', 'CK CQ CJ | DA | S4'], { pile: 'C4', stock: 'H3 H4 H5 H7 H9' }); assert.equal(best(p, 2), 'leg:C6.0:2'); const v = lage(['C8 D8 CQ | HA | S3', 'CK CJ | DA | S4'], { pile: 'C4 H8 S8' }); for (const level of [2, 3]) assert.equal(best(v, level), 'leg:C8.0:2');
  const f = lage(['CK DK | |', 'C3 | HA | S4', 'C4 | DA | S5'], { pile: 'CQ' }); for (const level of [1, 2, 3]) if (level > 1) assert.equal(best(f, level), 'leg:CK.0:2'); const s = newTable(3, {}, 3); s.state.hands[0] = ids('CT CA C2'); s.state.offen[0] = ids('C3 C4 C5'); assert.equal(best(s, 3), 'beste');
  const e = lage(['C8 C4 | |', 'C9 CK | |', 'S8 H8 CQ | |', 'CJ | |'], { pile: 'D8', einwurf: true }); run(e, '0|leg:C8:1'); assert.equal(best(e, 2), 'rein');
});

test('KI: stark schlägt mittel, mittel schlägt schwach', () => {
  const rng = makeRng(4); const duel = (a, b, rounds) => { let d = 0; for (let g = 0; g < rounds; g++) { const t = new Table({ game, manifest, players: 2, rounds: 1, options: defaultOptions(manifest), seed: 900 + (g >> 1), dealer: 0 }); while (!t.over) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; t.act(s, think(t, s, brain, (s + g) % 2 ? b : a, rng)); } d += t.totals[g % 2] - t.totals[1 - (g % 2)]; } return d / rounds; };
  assert.ok(duel(2, 1, 200) > 0.05);
});

test('Ganze Partien mit gewürfelten Hausregeln, Zufall und KI', () => {
  const rng = makeRng(5);
  for (let k = 0; k < 40; k++) {
    const options = Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value])); const t = newTable(2 + (k % 5), options, 70 + k, 2); let steps = 0;
    while (!t.over && t.round < 3 && steps++ < 6000) { if (t.roundOver) { t.nextRound(); continue; } if (t.auto()) { t.runAuto(); continue; } const s = rng.pick(t.turns()); t.act(s, k % 2 ? rng.pick(t.legal(s)).id : think(t, s, brain, 1 + (s % 2), rng)); }
    assert.ok(steps < 6000, `Partie ${k} endet nicht: ${JSON.stringify(options)}`);
  }
});

test('Lektionen: Inhalt in Ordnung und von vorn bis hinten spielbar', () => {
  const file = read('lektionen.json'); assert.deepEqual(checkLessons(file), []); for (const lesson of file.lessons) assert.deepEqual(runLesson({ game, manifest, brain }, lesson), []);
});

/* Stufe 4: mit fester Zahl gedachter Partien, damit nichts an der Rechenzeit hängt. */
test('Profi: legt Gutes offen hin, spart Sonderkarten, macht fertig und spielt jede Hausregel zu Ende', () => {
  const profi = makeBrain(kit, { welten: 300, zeit: 1e6, tausch: 1e6 }); const rng = makeRng(3); const ask = (t, s) => think(t, s, profi, 4, rng, { ms: 1e6 });
  const swap = newTable(4, {}, 6); swap.state.hands[0] = ids('SA C2 H4'); swap.state.offen[0] = ids('C3 D5 HT'); const taken = new Set(ids('SA C2 H4 C3 D5 HT')); const spare = kit.buildDeck({ copies: 1, jokers: 0 }).filter((c) => !taken.has(c)); const rest = () => spare.pop(); swap.state.hands = swap.state.hands.map((h, i) => (i ? h.map(rest) : h)); swap.state.offen = swap.state.offen.map((h, i) => (i ? h.map(rest) : h)); swap.state.zu = swap.state.zu.map((h) => h.map(rest)); swap.state.stock = spare;
  let n = 0; while (!swap.state.fertig[0] && n++ < 20) swap.act(0, ask(swap, 0)); assert.ok(swap.state.fertig[0]); const open = faces(swap.state.offen[0]); assert.ok(open.includes('HT') && !open.includes('C3'), open);
  assert.equal(ask(lage(['C9 | |', 'CJ C4 | | D3', 'CQ C5 | | D4'], { pile: 'D6' }), 0), 'leg:C9.0:1'); const low = ask(lage(['C7 CT HQ | DA | D9', 'C9 C8 S6 | D8 | S4', 'CJ HJ S7 | DJ | S5'], { pile: 'D6', stock: 'H3 S3 D3 H5 C5 D5 H8 S9' }), 0); assert.equal(low, 'leg:C7.0:1', 'die Zehn bleibt für später');
  const quick = makeBrain(kit, { welten: 6, zeit: 1e6, tausch: 1e6 }); [{}, { joker: 'raeumt', vier: 'einer', einwurf: false, zahl: 4, hand: 4 }, { joker: 'nehmen', einwurf: true, unsichtbar: '3', tiefer: '7', aussetzen: '8' }, { ass: 'wahl', richtung: '9', freiwillig: true, probieren: true, nachnehmen: 'selbst' }, { joker: 'unsichtbar', offenmit: true, zusammen: true, schluss: true, wertung: 'platz', erbe: 'zwei' }, { zwei: 'normal', zehn: 'normal', gleich: false, ass: 'niedrig', tauschen: false, blatt: 'zwei' }].forEach((o, i) => { const t = newTable(2 + (i % 5), o, 200 + i, 2); let g = 0; while (!t.over && g++ < 6000) { if (t.roundOver) { t.nextRound(); continue; } if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const id = think(t, s, quick, 4, rng, { ms: 1e6 }); assert.ok(t.legal(s).some((a) => a.id === id)); t.act(s, id); } assert.ok(t.over, JSON.stringify(o)); });
});
