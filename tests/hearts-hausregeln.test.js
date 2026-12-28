/* Hearts mit Hausregeln: Kartenwerte, teure Karten, Anmelden, Partnerschaft, zwei Kartenspiele, Weitergeben, Durchmarsch. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, cleanOptions, playerCounts, teamsOf } from '../core/runtime.js';
import makeGame from '../packs/games/hearts/game.js';
import makeBrain from '../packs/games/hearts/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/hearts/paket.json', import.meta.url)));
const game = makeGame(kit); const brain = makeBrain(kit);
const newTable = (players = 4, options = {}, seed = 1, extra = {}) => new Table({ game, manifest, players, options: cleanOptions(manifest, options), seed, ...extra });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => (c.includes('.') ? c : `${c}.0`));
/** Lage mitten im Spiel. won: Strafkarten, die schon verteilt sind. */
function setup(hands, { options = {}, turn = 0, count = 3, broken = true, won, tricks, up = '', sum, ...more } = {}) {
  const table = newTable(hands.length, options); const s = table.state;
  Object.assign(s, { hands: hands.map(ids), phase: 'spiel', turn, trick: [], count, broken, won: (won || hands.map(() => '')).map(ids), voids: hands.map(() => ({})), known: hands.map(() => ({})), gone: [], wahl: hands.map(() => []), doppelt: ids(up), rest: [], ...more });
  if (tricks) s.tricks = tricks; if (sum) { s.sum = sum; table.totals = sum.map((x) => 0 - x); } return table;
}
const cards = (table, seat) => table.legal(seat).map((a) => a.card.slice(0, 2)).join(' ');
const go = (table, text) => { for (const c of ids(text)) { table.act(table.turns()[0], `play:${c}`); while (!table.roundOver && table.auto()) table.runAuto(); } return table; };
const points = (t) => t.result.points.map((x) => 0 - x + 0);
const REST = 'H3 H4 H5 H6 H7 H8 H9 HT HJ HQ HA';   // alle Herzen außer Zwei und König

test('Herz nach Kartenwert: 104 Punkte für die Herzen, 25 für die Pik-Dame, Schluss bei 500', () => {
  const t = setup(['HK C3', 'H2 C4', 'C7 C5', 'SQ C6'], { options: { art: 'wert' }, won: ['', REST, '', ''], sum: [400, 390, 380, 370] }); assert.equal(t.goal, null); assert.equal(game.total(t.state), 129);
  go(t, 'HK H2 C7 SQ'); assert.deepEqual(points(t), [13 + 2 + 25, 3 + 4 + 5 + 6 + 7 + 8 + 9 + 10 + 11 + 12 + 14, 0, 0]); assert.ok(!t.over, 'keiner hat 500'); assert.match(t.view(0).round.de, /bis 500 Punkte/);
  const u = setup(['HK C3', 'H2 C4', 'C7 C5', 'SQ C6'], { options: { art: 'wert' }, won: ['', REST, '', ''], sum: [470, 390, 380, 370] }); go(u, 'HK H2 C7 SQ'); assert.ok(u.over, '510 sind genug'); assert.equal(u.totals[0], -510);
  const v = setup(['HK C3', 'H2 C4', 'C7 C5', 'SQ C6'], { options: { art: 'wert' }, won: ['', REST, '', ''], sum: [470, 390, 370, 370] }); go(v, 'HK H2 C7 SQ'); assert.ok(!v.over, 'vorn gleichauf: noch eine Runde');
});

test('Teure Einzelkarten: Herz-Dame dazu, Pik-Bube statt Dame oder keine', () => {
  const cost = (damen, art = 'klassisch') => { const t = newTable(4, { damen, art }); return [game.total(t.state), ...['SQ.0', 'SJ.0', 'HQ.0', 'H2.0'].map((c) => game.cost(t.state.rules, c))]; };
  assert.deepEqual(cost('pik'), [26, 13, 0, 1, 1]); assert.deepEqual(cost('herz'), [38, 13, 0, 13, 1]); assert.deepEqual(cost('bube'), [23, 0, 10, 1, 1]); assert.deepEqual(cost('keine'), [13, 0, 0, 1, 1]); assert.deepEqual(cost('herz', 'wert'), [104 - 12 + 25 + 25, 25, 0, 25, 2]);
  const t = setup(['HK C3', 'H2 C4', 'C7 C5', 'SJ C6'], { options: { damen: 'bube' }, won: ['', REST, '', ''] }); go(t, 'HK H2 C7 SJ'); assert.deepEqual(points(t), [12, 11, 0, 0]); assert.equal(t.result.title.de, 'Pik-Bube: {s0}');
  const k = setup(['HK C3', 'H2 C4', 'C7 C5', 'SQ C6'], { options: { damen: 'keine' }, won: ['', REST, '', ''] }); go(k, 'HK H2 C7 SQ'); assert.deepEqual(points(k), [2, 11, 0, 0]); assert.equal(k.result.title.de, 'Am wenigsten: {s2}, {s3}');
});

test('Kreuz-Zehn verdoppelt alles, was ihr Besitzer geholt hat. Die Runde wartet auf sie', () => {
  const t = setup(['HK CT', 'H2 C4', 'C7 CJ', 'SQ C6'], { options: { kreuzzehn: true }, won: ['', REST, '', ''] }); go(t, 'HK H2 C7 SQ'); assert.ok(!t.roundOver, 'die Kreuz-Zehn ist noch im Spiel');
  go(t, 'CT C4 CJ C6'); assert.deepEqual(points(t), [15, 11, 0, 0], 'Sitz 2 hat sie, aber keine Strafpunkte');
  const u = setup(['HK CA', 'H2 C4', 'C7 CT', 'SQ C6'], { options: { kreuzzehn: true, karobube: true }, won: ['DJ', REST, '', ''] }); go(u, 'HK H2 C7 SQ CA C4 CT C6'); assert.deepEqual(points(u), [(15 - 10) * 2, 11, 0, 0]);
});

test('Zehn Punkte zurück gibt es auch mit der Karo-Zehn', () => {
  const t = setup(['HK DT', 'H2 D4', 'DJ D3', 'SQ D6'], { options: { karobube: 'zehn' }, won: ['', REST, '', ''] }); go(t, 'HK H2 DJ SQ'); assert.ok(!t.roundOver); go(t, 'DT D4 D3 D6'); assert.deepEqual(points(t), [5, 11, 0, 0]);
});

test('Pik-Dame sofort loswerden: beim Abwerfen und unter König oder Ass, sonst nicht', () => {
  const options = { dameweg: true }; const t = setup(['D5 S2', 'SQ H3 S4', 'D9 S5', 'DK S6'], { options }); go(t, 'D5'); assert.equal(cards(t, 1), 'SQ'); assert.match(t.view(1).why['H3.0'].de, /muss jetzt weg/);
  const u = setup(['SK S2', 'SQ H3 S4', 'S9 S5', 'S7 S6'], { options }); go(u, 'SK'); assert.equal(cards(u, 1), 'SQ'); const v = setup(['ST S2', 'SQ H3 S4', 'S9 S5', 'S7 S6'], { options }); go(v, 'ST'); assert.equal(cards(v, 1), 'SQ S4', 'unter der Zehn ist es nicht sicher');
  const w = setup(['D5 S2', 'SQ H3 C4', 'D9 S5', 'DK S6'], { options, count: 0 }); go(w, 'D5'); assert.equal(cards(w, 1), 'C4', 'im ersten Stich bleibt sie verboten');
  const x = setup(['D5 S2', 'H8 H3 S4', 'D9 S5', 'DK SQ'], { options }); go(x, 'D5 H8'); assert.ok(x.state.ohne[1], 'wer etwas anderes abwirft, hat sie nicht'); const rng = makeRng(4); for (let k = 0; k < 20; k++) assert.ok(!game.determinize(x.state, 0, rng).hands[1].includes('SQ.0'));
});

test('Offen anmelden: Pik-Dame doppelt, Herz-Ass verdoppelt jedes Herz, Karo-Bube minus 20, Kreuz-Zehn mal vier', () => {
  const lage = (up, options = {}) => setup(['HK C3', 'H2 C4', 'C7 C5', 'SQ C6'], { options: { melden: true, ...options }, won: ['', REST, '', ''], up });
  assert.deepEqual(points(go(lage('SQ'), 'HK H2 C7 SQ')), [2 + 26, 11, 0, 0]); assert.deepEqual(points(go(lage('HA'), 'HK H2 C7 SQ')), [4 + 13, 22, 0, 0]);
  const j = setup(['HK C3', 'H2 C4', 'C7 C5', 'SQ C6'], { options: { melden: true, karobube: true, kreuzzehn: true }, won: ['DJ', `${REST} CT`, '', ''], up: 'DJ CT' }); assert.deepEqual(points(go(j, 'HK H2 C7 SQ')), [15 - 20, 44, 0, 0]);
  const moon = setup(['HK C3', 'H2 C4', 'C7 C5', 'SQ C6'], { options: { melden: true }, won: [REST, '', '', ''], up: 'SQ' }); assert.deepEqual(points(go(moon, 'HK H2 C7 SQ')), [0, 39, 39, 39]);
});

test('Offen anmelden: alle entscheiden gleichzeitig, danach sieht jeder die Karte, und sie wartet den ersten Stich ihrer Farbe ab', () => {
  const t = newTable(4, { melden: true, weitergeben: 'nie' }); t.state.hands = ['C2 SQ S3', 'HA C4 S5', 'C5 S6 C6', 'C7 S8 C8'].map(ids); assert.equal(t.state.phase, 'melden'); assert.deepEqual(t.turns(), [0, 1, 2, 3]);
  assert.deepEqual(t.legal(2).map((a) => a.id), ['fertig']); assert.equal(t.view(2).prompt.de, 'Du hast keine Karte zum Anmelden'); t.act(0, 'zeig:SQ.0'); t.act(0, 'fertig'); assert.ok(!JSON.stringify(t.view(1)).includes('SQ.0'), 'noch geheim');
  t.act(1, 'fertig'); t.act(2, 'fertig'); t.act(3, 'fertig'); assert.deepEqual(t.state.doppelt, ['SQ.0']); assert.ok(t.view(1).zones.find((z) => z.id === 'offen0').cards[0].face === 'SQ'); assert.equal(t.view(1).seats[0].cards, 3);
  const rng = makeRng(2); for (let k = 0; k < 10; k++) assert.ok(game.determinize(t.state, 3, rng).hands[0].includes('SQ.0'));
  t.state.first = 'C2.0'; Object.assign(t.state, { phase: 'spiel', turn: 2, count: 2, broken: false }); go(t, 'S6 S8'); assert.equal(cards(t, 0), 'S3', 'nicht im ersten Pik-Stich'); assert.match(t.view(0).why['SQ.0'].de, /Offen angemeldet/);
  go(t, 'S3 S5'); t.state.turn = 0; assert.ok(cards(t, 0).includes('SQ'), 'danach schon');
});

test('Partnerschaft: Strafpunkte beider zählen zusammen, Durchmarsch allein oder gemeinsam', () => {
  assert.deepEqual(teamsOf(manifest, 4, { partner: 'allein' }), [0, 1, 0, 1]); assert.equal(teamsOf(manifest, 4, {}), null); assert.equal(teamsOf(manifest, 5, { partner: 'allein' }), null); assert.deepEqual(teamsOf(manifest, 6, { partner: 'gemeinsam' }), [0, 1, 2, 0, 1, 2]);
  const lage = (partner, won, more = {}) => go(setup(['HK C3', 'H2 C4', 'C7 C5', 'SQ C6'], { options: { partner, ...more }, won }), 'HK H2 C7 SQ');
  assert.deepEqual(points(lage('allein', ['', 'H3 H4', REST.slice(6), ''])), [24, 2, 24, 2]); const split = ['', '', REST, ''];
  assert.deepEqual(points(lage('allein', split)), [26, 0, 26, 0], 'keiner hat allein alles'); const g = lage('gemeinsam', split); assert.deepEqual(points(g), [0, 26, 0, 26]); assert.deepEqual(g.result.winners, [0, 2]); assert.equal(g.result.title.de, 'Durchmarsch: {s0} und {s2}'); assert.ok(!g.result.feats.flat().includes('mond'), 'das Siegel gibt es nur allein');
  assert.deepEqual(points(lage('gemeinsam', split, { durchmarsch: 'selbst' })), [-26, 0, -26, 0]); assert.deepEqual(points(lage('allein', [REST, '', '', ''])), [0, 26, 0, 26]); assert.deepEqual(lage('allein', [REST, '', '', '']).result.feats[0], ['mond']);
});

test('Alle Stiche: Mit jedem Stich zählt der Durchmarsch doppelt, und die Runde läuft dafür weiter', () => {
  const lage = (won, tricks, text, options = {}) => go(setup(['HK CA', 'H2 C4', 'C7 C5', 'SQ C6'], { options: { sonne: true, ...options }, won, tricks }), text); const t = lage([REST, '', '', ''], [11, 0, 0, 0], 'HK H2 C7 SQ'); assert.ok(!t.roundOver, 'ein Stich fehlt noch');
  go(t, 'CA C4 C5 C6'); assert.deepEqual(points(t), [0, 52, 52, 52]); assert.equal(t.result.title.de, 'Alle Stiche: {s0}'); const u = lage([REST, '', '', ''], [10, 1, 0, 0], 'HK H2 C7 SQ'); assert.ok(u.roundOver); assert.deepEqual(points(u), [0, 26, 26, 26]);
  assert.deepEqual(points(lage([REST, '', '', ''], [11, 0, 0, 0], 'HK H2 C7 SQ CA C4 C5 C6', { durchmarsch: 'selbst' })), [-52, 0, 0, 0]);
});

test('Durchmarsch nach Wahl oder gar nicht', () => {
  const lage = (options, sum) => go(setup(['HK C3', 'H2 C4', 'C7 C5', 'SQ C6'], { options, won: [REST, '', '', ''], sum }), 'HK H2 C7 SQ');
  for (const [pick, want] of [['andere', [0, 26, 26, 26]], ['selbst', [-26, 0, 0, 0]]]) { const t = lage({ durchmarsch: 'wahl' }); assert.equal(t.state.phase, 'mond'); assert.deepEqual(t.turns(), [0]); assert.deepEqual(t.legal(0).map((a) => a.label.de), ['Die anderen bekommen 26', 'Mir 26 abziehen']); t.act(0, `mond:${pick}`); assert.deepEqual(points(t), want); }
  assert.deepEqual(points(lage({ durchmarsch: 'nie' })), [26, 0, 0, 0]);
  const rng = makeRng(1); for (const level of [2, 3]) { assert.equal(think(lage({ durchmarsch: 'wahl' }, [90, 80, 60, 50]), 0, brain, level, rng), 'mond:selbst', 'sonst wäre sofort Schluss und verloren'); assert.equal(think(lage({ durchmarsch: 'wahl' }, [40, 80, 60, 50]), 0, brain, level, rng), 'mond:andere', 'damit ist gewonnen'); }
});

test('Genau auf dem Punktziel: Hälfte oder null', () => {
  const lauf = (genau) => { const t = setup(['HK C3', 'H2 C4', 'C7 C5', 'SQ C6'], { options: { genau }, won: ['H3', 'H4', REST.replace('H3 H4 ', ''), ''], sum: [84, 40, 70, 20] }); go(t, 'HK H2 C7 SQ'); return 0 - t.totals[0]; };
  assert.equal(lauf(false), 100); assert.equal(lauf(true), 50); assert.equal(lauf('null'), 0);
});

test('Weitergeben: Zahl der Karten, neue Richtungen, jedem eine und in die Mitte', () => {
  const weit = (n, weitergeben) => { const t = newTable(n, { weitergeben }); const out = []; for (let r = 0; r < n; r++) { t.round = r; t._startRound(); out.push(t.state.weit); } return out.join(''); };
  assert.equal(weit(4, 'rechts'), '3333'); assert.equal(weit(4, 'gegenueber'), '2222'); assert.equal(weit(4, 'immer'), '1321'); assert.equal(weit(6, 'reihum'), '152430'); assert.equal(weit(8, 'reihum'), '17263540');
  const pass = (t) => { const k = t.state.zahl; const was = t.state.hands.map((h) => h.slice()); for (let i = 0; i < t.players; i++) { assert.ok(!t.legal(i).some((a) => a.id === 'geben')); for (const c of was[i].slice(0, k)) t.act(i, `wahl:${c}`); t.act(i, 'geben'); } return was; };
  for (const zahl of [1, 2, 4, 5]) { const t = newTable(4, { zahl }); const was = pass(t); for (let i = 0; i < 4; i++) for (const c of was[i].slice(0, zahl)) assert.ok(t.state.hands[(i + 1) % 4].includes(c)); assert.ok(t.state.hands.every((h) => h.length === 13)); }
  const t = newTable(4, { weitergeben: 'streuen' }); assert.match(t.view(0).prompt.de, /der Reihe nach für \{s1\}, \{s2\}, \{s3\}/); const was = pass(t); for (let i = 0; i < 4; i++) was[i].slice(0, 3).forEach((c, k) => assert.ok(t.state.hands[(i + 1 + k) % 4].includes(c)));
  const u = newTable(4, { weitergeben: 'mitte' }); const all = pass(u); assert.deepEqual(u.state.hands.flat().sort(), all.flat().sort()); assert.ok(u.state.known.every((k) => !Object.keys(k).length), 'niemand weiß, wer was bekommen hat');
});

test('Die Runde beginnt links vom Geber mit einer beliebigen Karte ohne Strafpunkte', () => {
  const t = newTable(4, { anspiel: 'links', weitergeben: 'nie' }, 1, { dealer: 1 }); assert.equal(t.state.turn, 2); t.runAuto(); t.state.hands[2] = ids('H4 SQ C9 D3'); assert.deepEqual(t.turns(), [2]); assert.equal(cards(t, 2), 'C9 D3');
});

test('Zwei Kartenspiele: ab sechs Spielern, alle haben gleich viele Karten, 52 Strafpunkte', () => {
  assert.deepEqual(playerCounts(manifest), [3, 4, 5, 6, 7, 8]);
  for (const [n, options, decks, each, first] of [[4, {}, 1, 13, 'C2.0'], [6, {}, 2, 17, 'C2.0'], [7, {}, 2, 14, 'C3.0'], [8, {}, 2, 13, 'C2.0'], [5, { stapel: 5 }, 2, 20, 'C3.0'], [6, { stapel: 0 }, 1, 8, 'C3.0'], [7, { stapel: 0 }, 1, 7, 'C3.0'], [8, { stapel: 0 }, 1, 6, 'C3.0']]) {
    const { state } = newTable(n, options); assert.equal(state.decks, decks); assert.deepEqual(state.hands.map((h) => h.length), Array(n).fill(each)); assert.equal(state.first, first); assert.equal(new Set(state.hands.flat()).size, n * each); assert.equal(game.total(state), 26 * decks); assert.equal(kit.sum(state.hands.flat(), (c) => game.cost(state.rules, c)), 26 * decks, 'keine Strafkarte fehlt');
  }
});

test('Zwei gleiche Karten heben sich auf. Bleibt keine übrig, wartet der Stich auf den nächsten Gewinner', () => {
  const six = (hands, options = {}, more = {}) => setup(hands, { options, decks: 2, ...more });
  const lage = ['DA.0 C3', 'D9 C4', 'DA.1 C5', 'DT H4', 'D2 C6', 'H9 C7']; for (const [gleich, who] of [['aufheben', 3], ['erste', 0], ['zweite', 2]]) { const t = go(six(lage, { gleich }), 'DA.0 D9 DA.1 DT D2 H9'); assert.equal(t.state.last.winner, who, gleich); assert.deepEqual(t.state.won[who], ['H9.0']); }
  const t = go(six(['DA.0 C3', 'DK.0 C4', 'DA.1 CJ', 'DK.1 H4', 'H5 C6', 'H9 C7']), 'DA.0 DK.0 DA.1 DK.1 H5 H9'); assert.equal(t.state.turn, 0, 'wer ausgespielt hat, ist wieder dran'); assert.deepEqual(t.state.won.flat(), []); assert.equal(t.state.liegt.length, 6); assert.equal(t.view(0).facts.find((f) => f.label.de === 'Bleibt liegen').value, '2');
  go(t, 'C3 C4 CJ H4 C6 C7'); assert.deepEqual(t.state.won[2].slice().sort(), ['H4.0', 'H5.0', 'H9.0']); assert.equal(t.state.tricks[2], 1);
  const last = go(six(['DA.0', 'DK.0', 'DA.1', 'DK.1', 'H5', 'H9'], {}, { won: ['', 'H2', '', '', '', ''] }), 'DA.0 DK.0 DA.1 DK.1 H5 H9'); assert.ok(last.roundOver); assert.deepEqual(points(last), [2, 1, 0, 0, 0, 0], 'den letzten Stich nimmt dann, wer ausgespielt hat');
});

test('Übrige Karten verdeckt: Sie gehen an den ersten Stich und zählen dort mit', () => {
  const { state } = newTable(5, { uebrig: 'stich', weitergeben: 'nie' }); assert.equal(state.rest.length, 2); assert.ok(!state.rest.includes('C2.0')); assert.equal(new Set([...state.hands.flat(), ...state.rest]).size, 52); assert.equal(newTable(4, { uebrig: 'stich' }).state.rest.length, 0);
  const t = setup(['C2 D3', 'C9 D4', 'C4 D5'], { options: { uebrig: 'stich' }, count: 0, rest: ids('H7 SQ'), won: ['', '', ''] }); assert.ok(!JSON.stringify(t.view(1)).includes('SQ')); go(t, 'C2 C9 C4'); assert.deepEqual(t.state.won[1], ['H7.0', 'SQ.0']); assert.deepEqual(t.state.rest, []); assert.equal(t.view(0).lastTrick.cards.length, 5, 'danach haben es alle gesehen');
});

test('Alte Spielstände ohne die neuen Felder laufen weiter', () => {
  const t = newTable(4); for (const k of ['lead', 'round', 'decks', 'rest', 'liegt', 'led', 'doppelt', 'teams', 'wie', 'zahl']) delete t.state[k]; t.state.rules = { durchmarsch: 'andere', karobube: true, maria: true, offen: false, dame: false, erster: false, genau: false }; t.options = { ziel: 100, weitergeben: 'reihum', durchmarsch: 'andere', karobube: true, maria: true, offen: false, dame: false, erster: false, genau: false };
  const again = Table.restore(JSON.parse(JSON.stringify(t.snapshot())), { game, manifest }); const rng = makeRng(2); let round = 0; while (round < 2) { if (again.roundOver) { round += 1; if (!again.over) again.nextRound(); continue; } if (again.auto()) { again.runAuto(); continue; } const s = again.turns()[0]; again.act(s, think(again, s, brain, 1 + (s % 2), rng)); }
  assert.equal(again.totals.length, 4); assert.equal(again.state.decks, 1);
});

test('Gedachte Verteilungen und KI: jede Mischung der Hausregeln läuft durch, ohne etwas zu verraten', () => {
  const rng = makeRng(9); const warn = console.warn; const trouble = []; console.warn = (...a) => trouble.push(a.map(String).join(' '));
  try {
    for (let k = 0; k < 36; k++) {
      const options = {}; for (const o of manifest.options) options[o.id] = o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value; const n = 3 + (k % 6); const t = newTable(n, options, k + 1); let steps = 0; const all = [...t.state.hands.flat(), ...t.state.rest].sort();
      while (!t.roundOver) {
        assert.ok(steps++ < 900, 'hängt'); if (t.auto()) { t.runAuto(); continue; } const s = rng.pick(t.turns());
        if (steps % 9 === 0) for (let i = 0; i < n; i++) { const x = game.determinize(t.state, i, rng); assert.deepEqual(game.view(x, i), game.view(t.state, i)); assert.deepEqual([...x.hands.flat(), ...x.rest].sort(), [...t.state.hands.flat(), ...t.state.rest].sort()); x.hands.forEach((h, j) => { if (j !== i) for (const c of h) assert.ok(!t.state.voids[j][c[0]]); }); }
        const l = t.legal(s); t.act(s, k % 2 ? think(t, s, brain, 1 + (s % 2), rng) : (l.find((a) => a.id === 'geben') || rng.pick(l)).id);
      }
      assert.ok(all.length >= n * 6); const sides = t.teams && options.partner !== 'nein' ? new Set(t.teams).size : n; assert.ok(sides >= 2); assert.ok(t.result.points.every(Number.isInteger));
    }
  } finally { console.warn = warn; }
  assert.deepEqual(trouble, []);
});

test('Gedachte Verteilungen gehen auch auf, wenn mehrere Fehlfarben ineinandergreifen', () => {
  const t = setup(['C3 C4 C5', 'D3 D4 S3', 'S4 S5 H3', 'H4 H5 D5'], { broken: true }); const { state } = t; state.voids[1] = { C: true, H: true }; state.voids[2] = { C: true, D: true }; state.voids[3] = { C: true, S: true }; const rng = makeRng(8); const seen = new Set();
  for (let k = 0; k < 400; k++) { const { hands } = game.determinize(state, 0, rng); hands.forEach((h, i) => { assert.equal(h.length, 3); if (i) for (const c of h) assert.ok(!state.voids[i][c[0]], `${c} bei Sitz ${i}`); }); seen.add(hands.map((h) => h.join()).join('|')); } assert.ok(seen.size > 5, 'und bleiben verschieden');
});

test('KI: meldet die Pik-Dame nur an, wenn sie sie gut loswird, und gibt sie dem Partner nicht', () => {
  const lage = (hand) => { const t = newTable(4, { melden: true, weitergeben: 'nie' }); const mine = ids(hand); const rest = kit.shuffle(kit.buildDeck(manifest.deck).filter((c) => !mine.includes(c)), makeRng(3)); t.state.hands = [mine, rest.slice(0, 13), rest.slice(13, 26), rest.slice(26)]; return t; };
  const rng = makeRng(1); assert.equal(think(lage('S2 S3 S4 S5 S6 SQ C2 C3 H2 H3 H4 C5 C6'), 0, brain, 3, rng), 'zeig:SQ.0', 'viele kleine Pik und eine Farbe fehlt'); assert.equal(think(lage('SQ SK SA H8 H9 CT C9 C8 C7 DT D9 D8 D7'), 0, brain, 3, rng), 'fertig');
  const t = setup(['D5 D6 S3', 'D9 DT S5', 'SQ C3 S4', 'D2 S6 S7'], { options: { partner: 'allein' }, turn: 3 }); t.state.trick = [{ seat: 0, card: 'DK.0' }, { seat: 1, card: 'D9.0' }]; t.state.hands[0] = ids('D6 S3'); t.state.hands[1] = ids('DT S5'); t.state.turn = 2; for (const level of [2, 3]) assert.equal(think(t, 2, brain, level, rng), 'play:C3.0', 'der Stich gehört dem Partner');
});
