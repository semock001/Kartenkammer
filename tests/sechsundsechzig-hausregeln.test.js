/* Sechsundsechzig: Hausregeln, der aussetzende Geber zu dritt und Kreuz-Sechsundsechzig zu viert. Was beide Spiele teilen, prüft tests/schnapsen-hausregeln.test.js. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, clone, defaultOptions, goalOf, playerCounts, teamsOf } from '../core/runtime.js';
import makeGame from '../packs/games/sechsundsechzig/game.js';
import makeBrain from '../packs/games/sechsundsechzig/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/sechsundsechzig/paket.json', import.meta.url), 'utf8'));
const game = makeGame(kit); const brain = makeBrain(kit);
const newTable = (options = {}, players = 2, seed = 1, dealer = players - 1) => new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, seed, dealer });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.0`);
const verbs = (t, seat) => t.legal(seat).map((a) => a.id.replace('play:', '').replace('.0', ''));
const go = (t) => { while (!t.roundOver && t.auto()) t.runAuto(); }; const play = (t, seat, card) => { t.act(seat, `play:${card}.0`); go(t); };
function duo({ options = {}, haende, talon = '', trumpf = talon[0] || 'H', eyes = [0, 0], tricks = [0, 0], players = 2, sum }) {
  const t = newTable(options, players); const x = ids(talon); Object.assign(t.state, { hands: haende.map(ids), talon: x, up: x[0] || null, trump: trumpf, eyes: [...eyes], tricks: [...tricks], turn: 0 }); if (sum) { t.totals = sum; t.state.sum = sum.slice(); } return t;
}
function kreuz({ options = {}, haende, trumpf = 'H', eyes = [0, 0, 0, 0], tricks = [0, 0, 0, 0] }) {
  const t = newTable({ art: 'kreuz', ...options }, 4); Object.assign(t.state, { hands: haende.map(ids), trump: trumpf, up: null, known: [[], [], [], []], eyes, tricks }); return t;
}
const trick = (t, cards) => cards.split(' ').forEach((c) => play(t, t.turns()[0], c));

test('Vorgaben: ohne Hausregeln wie bisher, letzter Stich zählt 10, Tauschen braucht einen Stich', () => {
  const { state, goal } = newTable(); const { rules } = state; assert.equal(goal, 7); assert.deepEqual([rules.last, rules.mehr, rules.fixed, rules.needTrick, rules.late, rules.winnerDeals], [10, true, false, true, false, true]);
  assert.deepEqual([playerCounts(manifest, {}), playerCounts(manifest, { art: 'kreuz' })], [[2, 3], [4]]); assert.equal(goalOf(manifest, { art: 'kreuz' }), 7); assert.deepEqual(teamsOf(manifest, 4, {}), [0, 1, 0, 1]); assert.equal(newTable({ art: 'kreuz' }, 2).state.art, 'klassisch'); assert.equal(newTable({}, 4).state.art, 'kreuz');
});

test('Letzter Stich: zehn Augen, keine, oder er gewinnt selbst', () => {
  const end = (schluss, eyes) => { const t = duo({ options: { schluss }, haende: ['CJ', 'CA'], trumpf: 'H', eyes, tricks: [5, 5] }); play(t, 0, 'CJ'); play(t, 1, 'CA'); return t.result.points; };
  assert.deepEqual(end('zehn', [60, 40]), [0, 1], '40 + 13 + 10 sind 63'); assert.deepEqual(end('augen', [60, 40]), [1, 0], '60 zu 53'); assert.deepEqual(end('stich', [60, 20]), [0, 1]);
  const zu = duo({ haende: ['CA', 'CJ'], talon: 'HA DJ DQ DK', eyes: [50, 0], tricks: [3, 1] }); zu.act(0, 'zu'); play(zu, 0, 'CA'); play(zu, 1, 'CJ'); assert.deepEqual(zu.result.points, [0, 2], 'nach dem Decken gibt es die zehn nicht: 63 reichen nicht');
});

test('Trumpf-Neun: jederzeit tauschen, oder noch schnell, wenn der Gegner deckt', () => {
  const lage = { haende: ['H9 CJ', 'SJ DT'], talon: 'HA DJ DQ CA' }; assert.ok(!verbs(duo(lage), 0).includes('tauschen')); const t = duo({ ...lage, options: { tausch: 'gleich' } }); t.act(0, 'tauschen'); assert.ok(t.state.hands[0].includes('HA.0'));
  const zu = (tricks, options = {}) => { const x = duo({ options: { nachtausch: true, ...options }, haende: ['SA CJ', 'H9 DT'], talon: 'HA DJ DQ CA', tricks }); x.act(0, 'zu'); return x; }; const x = zu([2, 1]); assert.deepEqual(x.turns(), [1]); x.act(1, 'tauschen'); assert.ok(x.state.hands[1].includes('HA.0')); assert.deepEqual(x.turns(), [0]);
  assert.deepEqual(zu([2, 0]).turns(), [0], 'ohne Stich darf auch hier nicht getauscht werden'); assert.deepEqual(zu([2, 0], { tausch: 'gleich' }).turns(), [1]); const nein = zu([2, 1]); nein.act(1, 'weiter'); assert.ok(nein.state.hands[1].includes('H9.0')); assert.deepEqual(nein.turns(), [0]);
});

test('Decken vor dem Nachziehen: mit fünf Karten, und ein Paar gilt dabei noch', () => {
  const t = duo({ options: { vorziehen: true }, haende: ['CA HK HQ', 'CJ DJ SJ'], talon: 'H9 DQ DK SQ', eyes: [15, 0], tricks: [1, 0] }); play(t, 0, 'CA'); play(t, 1, 'CJ'); assert.equal(t.state.phase, 'vorher'); t.act(0, 'zu'); assert.deepEqual(t.state.hands.map((h) => h.length), [2, 2]); play(t, 0, 'HQ'); assert.ok(t.roundOver); assert.deepEqual(t.result.points, [3, 0], '15 + 13 + 40 sind 68, und der Gegner hat keinen Stich');
});

test('Zu null zählt doppelt, Sätze, und der Stand beim Decken', () => {
  const t = duo({ options: { bummerl: 2, schneider: true }, haende: ['HA', 'CJ'], trumpf: 'H', eyes: [60, 40], tricks: [4, 4], sum: [6, 0] }); play(t, 0, 'HA'); play(t, 1, 'CJ'); assert.ok(t.over); assert.match(t.result.notes[0].de, /Zu null, das zählt als zwei Sätze: \{s0\}/);
  const u = duo({ options: { wertung: 'moment' }, haende: ['CJ SA', 'CQ SJ'], talon: 'HA DJ DQ DK', eyes: [56, 0], tricks: [3, 0] }); u.act(0, 'zu'); play(u, 0, 'CJ'); play(u, 1, 'CQ'); play(u, 1, 'SJ'); play(u, 0, 'SA'); assert.deepEqual(u.result.points, [3, 0], 'beim Decken hatte er noch keinen Stich');
});

test('Zu dritt: Der Geber setzt aus, bekommt dasselbe, und gegeben wird reihum', () => {
  const t = duo({ players: 3, haende: ['CA', 'CJ'], trumpf: 'H', eyes: [60, 20], tricks: [5, 5], sum: [0, 0, 3] }); play(t, 0, 'CA'); play(t, 1, 'CJ'); assert.deepEqual(t.result.points, [2, 0, 2]); assert.equal(t.result.nextDealer, undefined); t.nextRound(); assert.equal(t.state.dealer, 0); assert.deepEqual(t.state.who, [1, 2]); assert.equal(t.view(0).idle, true);
});

test('Kreuz: acht Karten, die letzte des Gebers bestimmt Trumpf, mit 24 Karten sechs', () => {
  const t = newTable({ art: 'kreuz' }, 4, 5); assert.deepEqual(t.state.hands.map((h) => h.length), [8, 8, 8, 8]); assert.equal(new Set(t.state.hands.flat()).size, 32); const up = t.state.hands[3].at(-1); assert.equal(t.state.trump, up[0]); assert.deepEqual(t.turns(), [0]); assert.ok(t.view(0).facts.some((f) => /Aufgedeckt/.test(f.label.de))); assert.ok(game.determinize(t.state, 0, makeRng(1)).hands[3].includes(up));
  const u = newTable({ art: 'kreuz', kreuzblatt: 24 }, 4, 5); assert.deepEqual(u.state.hands.map((h) => h.length), [6, 6, 6, 6]); assert.ok(u.state.hands.flat().every((c) => !'78'.includes(c[1])));
});

test('Kreuz: gespielt wird bis zum letzten Stich, 66, 100 oder alle Stiche', () => {
  const end = (eyes, tricks) => { const t = kreuz({ haende: ['HA C7', 'H7 C8', 'HT C9', 'H8 CJ'], eyes, tricks }); trick(t, 'HA H7 HT H8'); assert.ok(!t.roundOver, 'auch über 66 geht es weiter'); trick(t, 'C7 C8 C9 CJ'); return t.result; };
  assert.deepEqual(end([45, 34, 0, 8], [3, 2, 0, 1]).points, [1, 0, 1, 0], '45 + 21 sind 66, die anderen 42 und 12'); assert.deepEqual(end([80, 7, 0, 0], [5, 1, 0, 0]).points, [2, 0, 2, 0], '101'); assert.deepEqual(end([30, 57, 0, 0], [3, 3, 0, 0]).points, [0, 1, 0, 1], '57 + 2 + 10 sind 69');
  const alle = kreuz({ haende: ['HA CA', 'H7 C8', 'HT C9', 'H8 CJ'], eyes: [86, 0, 0, 0], tricks: [6, 0, 0, 0] }); trick(alle, 'HA H7 HT H8 CA C8 C9 CJ'); assert.deepEqual(alle.result.points, [3, 0, 3, 0]); assert.match(alle.result.lines.at(-1).label.de, /keinen Stich/);
  const gleich = kreuz({ haende: ['C7', 'C8', 'C9', 'CJ'], eyes: [65, 53, 0, 0], tricks: [4, 3, 0, 0] }); trick(gleich, 'C7 C8 C9 CJ'); assert.deepEqual(gleich.result.points, [0, 0, 0, 0]); assert.deepEqual(gleich.result.aside, [0, 1, 2, 3]);
});

test('Kreuz bis 66: Paare zählen, die Runde endet sofort, sonst entscheidet das Ende', () => {
  const lage = { options: { kreuzart: 'stopp' }, haende: ['HK HQ', 'C8 S8', 'C9 S9', 'CJ SJ'], tricks: [2, 2, 1, 1] }; const t = kreuz({ ...lage, eyes: [16, 20, 10, 13] }); play(t, 0, 'HK'); assert.deepEqual(t.result.points, [1, 0, 1, 0], '26 und 40, die Gegner haben 33');
  const ohne = kreuz({ ...lage, options: {}, eyes: [16, 20, 10, 13] }); play(ohne, 0, 'HK'); assert.equal(ohne.state.bonus[0], 0); const u = kreuz({ ...lage, options: { kreuzart: 'stopp', schluss: 'stich' }, haende: ['C7', 'C8', 'C9', 'CJ'], eyes: [50, 30, 0, 20] }); trick(u, 'C7 C8 C9 CJ'); assert.deepEqual(u.result.points, [0, 1, 0, 1], 'der letzte Stich gewinnt');
});

test('Kreuz: Verdecktes bleibt verdeckt, auch Siebenen und Achten, und das Wissen stimmt', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const t = newTable({ art: 'kreuz', kreuzart: seed % 2 ? 'ganz' : 'stopp' }, 4, seed); const rng = makeRng(seed);
    while (!t.roundOver) {
      if (t.auto()) { t.runAuto(); continue; }
      for (let s = 0; s < 4; s++) {
        const json = JSON.stringify(t.view(s)); for (const c of t.state.hands.flatMap((h, i) => (i === s ? [] : h))) assert.ok(!json.includes(`"${c}"`), `Sitz ${s} sieht ${c}`);
        const d = game.determinize(t.state, s, rng); assert.ok(!d.loose); assert.deepEqual(game.view(clone(d), s), game.view(t.state, s)); assert.deepEqual(d.hands.flat().sort(), t.state.hands.flat().sort());
        for (let o = 0; o < 4; o++) { for (const c of t.state.known[o]) assert.ok(d.hands[o].includes(c)); for (const c of t.state.hands[o]) assert.ok('789JQKTA'.indexOf(c[1]) <= t.state.limit[o][c[0]]); }
      }
      const s = t.turns()[0]; const id = rng.pick(t.legal(s)).id; assert.ok(game.explain(t.state, s, id).de); t.act(s, id);
    }
  }
});

test('KI zu viert: gibt dem Partner Augen und schenkt den Gegnern keine', () => {
  const lage = (h1) => { const t = kreuz({ haende: ['CA CJ DJ', h1, 'CT C7 DQ', 'CQ C8 DK'], trumpf: 'H', eyes: [20, 20, 15, 10], tricks: [2, 2, 1, 0] }); play(t, 0, 'CA'); play(t, 1, h1.slice(0, 2)); return t; }; const rng = makeRng(3);
  for (const level of [2, 3]) assert.equal(think(lage('CK S7 S8'), 2, brain, level, rng), 'play:CT.0', 'das Ass des Partners steht'); assert.equal(think(lage('H7 S7 S8'), 2, brain, 3, rng), 'play:C7.0', 'der Gegner hat gestochen');
  const t = newTable({ art: 'kreuz', ziel: 3 }, 4, 9); while (!t.over) { if (t.roundOver) t.nextRound(); else if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, think(t, s, brain, 1, rng)); } } assert.ok(Math.max(...t.totals) >= 3); assert.equal(t.totals[0], t.totals[2]);
});
