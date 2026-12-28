/* Canasta: Spielweisen (Samba, Bolivia, Hand and Foot, brasilianisch, Uruguay, italienisch), sechs und drei Spieler, alle neuen Hausregeln und die KI dazu. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, defaultOptions, goalOf, teamsOf, cleanOptions } from '../core/runtime.js';
import makeGame from '../packs/games/canasta/game.js';
import makeBrain from '../packs/games/canasta/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/canasta/paket.json', import.meta.url)));
const game = makeGame(kit); const brain = makeBrain(kit);
const newTable = (players = 4, options = {}, seed = 1, more = {}) => new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, seed, ...more });
/** „SK HK X“ → Karten-IDs, gleiche Karten zählen durch. */
const maker = () => { const seen = {}; return (text) => text.split(' ').filter(Boolean).map((c) => { const f = c === 'X' ? 'X1' : c; seen[f] = (seen[f] ?? -1) + 1; return `${f}.${seen[f]}`; }); };
/** Lage bauen. melds: je Team { K: 'SK HK DK', fH: 'H4 H5 H6' }, foot: je Sitz ein Text oder null, pile von unten nach oben, stock: zuletzt gezogen zuerst genannt. */
function setup({ hands, melds = [], foot, pile = 'C9', stock = 'S5 S6 S7 S8 S9 ST SJ SQ', options = {}, phase = 'spielen', sum, turn = 0, laid, reds, more }) {
  const ids = maker(); const t = newTable(hands.length, options, 1, more); const s = t.state;
  Object.assign(s, { hands: hands.map(ids), pile: ids(pile), stock: ids(stock), phase, turn, pick: [], neu: [], known: hands.map(() => []), laid: laid || hands.map(() => true), sum: sum || s.sum.map(() => 0), busy: false });
  s.melds = s.reds.map((_, i) => Object.fromEntries(Object.entries(melds[i] || {}).map(([r, text]) => [r, ids(text)]))); s.reds = s.reds.map((_, i) => ids(reds?.[i] || '')); if (s.foot) s.foot = hands.map((_, i) => (foot?.[i] ? ids(foot[i]) : null)); return t;
}
const pick = (t, text) => { const s = t.state; for (const f of text.split(' ')) { const c = s.hands[s.turn].find((x) => !s.pick.includes(x) && (f === 'X' ? game.isJoker(x) : x.startsWith(f))); assert.ok(c, `${f} fehlt`); t.act(s.turn, `wahl:${c}`); } };
const drop = (t, text) => { const s = t.state; t.act(s.turn, `wahl:${s.pick.find((x) => (text === 'X' ? game.isJoker(x) : x.startsWith(text)))}`); };
const can = (t, id) => t.legal(t.turns()[0]).some((a) => a.id === id);
const lay = (t, text, id = 'auslegen') => { pick(t, text); t.act(t.state.turn, id); };
const why = (t) => t.view(t.state.turn).prompt.de;
const line = (t, team, part) => game.account(t.state, team).lines.find((l) => l.de.includes(part))?.v;
const rest = ['C8', 'D8', 'H8'];                                   // Hände der anderen
const SIEBEN = { K: 'SK HK DK CK SK HK DK', Q: 'SQ HQ DQ CQ SQ HQ DQ' };

/* ---------------------------------------------------------------- Rahmen */
test('Spielweise bestimmt Kartenzahl, Handkarten, Ziel und erste Auslage', () => {
  for (const [art, n, cards, each, foot, need, goal] of [['klassisch', 4, 108, 11, 0, 50, 5000], ['klassisch', 6, 162, 13, 0, 50, 5000], ['samba', 4, 162, 15, 0, 50, 10000], ['samba', 6, 162, 13, 0, 50, 10000], ['bolivia', 4, 162, 15, 0, 50, 15000], ['brasil', 4, 108, 11, 0, 50, 10000], ['uruguay', 3, 108, 13, 0, 50, 5000], ['italien', 4, 162, 15, 0, 50, 15000], ['handfuss', 4, 270, 11, 11, 50, null], ['handfuss', 2, 162, 11, 11, 50, null], ['handfuss', 6, 378, 11, 11, 50, null]]) {
    const t = newTable(n, { art }, 3); const s = t.state; const all = [...s.hands.flat(), ...s.stock, ...s.pile, ...s.reds.flat(), ...(s.foot || []).flat()];
    assert.equal(new Set(all).size, cards, `${art} zu ${n}`); assert.deepEqual(s.hands.map((h) => h.length), Array(n).fill(each)); assert.deepEqual((s.foot || []).map((f) => f.length), foot ? Array(n).fill(foot) : []); assert.equal(game.need(s, 0), need); assert.equal(t.goal, goal);
  }
  assert.equal(goalOf(manifest, { art: 'samba', ziel: 2000, zielweit: 3000 }), 3000); assert.equal(goalOf(manifest, { art: 'handfuss', zielfuss: 5000 }), 5000); assert.equal(goalOf(manifest, {}), 5000);
  assert.equal(newTable(4, { art: 'samba', handkarten: 11 }).state.hands[0].length, 11); assert.equal(newTable(2, { handkarten: 11 }).state.hands[0].length, 11); assert.equal(newTable(4, { art: 'handfuss', handkarten: 13 }).state.foot[2].length, 13);
  assert.equal(cleanOptions(manifest, { art: 'handfuss', echt: true, zu: true }).zu, false, 'gilt dort ohnehin und ist ausgeblendet');
});

test('Hand and Foot dauert vier Runden, die erste Auslage braucht 50, 90, 120 und 150 Punkte', () => {
  const t = newTable(4, { art: 'handfuss' }); assert.equal(t.rounds, 4); const seen = [];
  for (let k = 0; k < 4; k++) { seen.push(game.need(t.state, 0)); t.state.phase = 'ende'; t._settle(); assert.equal(t.over, k === 3); if (k < 3) t.nextRound(); }
  assert.deepEqual(seen, [50, 90, 120, 150]); assert.equal(newTable(4, { art: 'handfuss', zielfuss: 5000 }).rounds, 99);
});

/* ---------------------------------------------------------------- Samba */
test('Samba: Folgen aus einer Farbe, ohne Joker, höchstens sieben Karten, die bringen 1500', () => {
  const options = { art: 'samba' }; let t = setup({ hands: ['H5 H6 H7 X C9 D4 S4', ...rest], melds: [{ K: 'SK HK DK' }], options });
  pick(t, 'H5 H6'); assert.ok(!can(t, 'auslegen'), 'zwei sind keine Folge'); pick(t, 'H7'); assert.ok(can(t, 'auslegen')); t.act(0, 'auslegen'); assert.deepEqual(t.state.melds[0].fH, ['H5.0', 'H6.0', 'H7.0']);
  t = setup({ hands: ['H4 H8 H9 HT X C9 D4', ...rest], melds: [{ fH: 'H5 H6 H7' }], options }); pick(t, 'X'); assert.ok(!can(t, 'auslegen') && !can(t, 'an:fH'), 'kein Joker in Folgen'); drop(t, 'X');
  lay(t, 'H4'); lay(t, 'H8 H9'); assert.equal(t.state.melds[0].fH.length, 6); lay(t, 'HT'); assert.deepEqual(t.state.melds[0].fH.map((c) => c.slice(0, 2)), ['H4', 'H5', 'H6', 'H7', 'H8', 'H9', 'HT']);
  assert.equal(line(t, 0, 'ein Samba'), 1500); assert.equal(t.view(0).zones.find((z) => z.id === 'm0fH').kind, 'stack');
  t = setup({ hands: ['HJ C9 D4', ...rest], melds: [{ fH: 'H4 H5 H6 H7 H8 H9 HT' }], options }); pick(t, 'HJ'); assert.ok(!can(t, 'auslegen'), 'sieben sind genug');
  t = setup({ hands: ['S5 H6 S7 C9 D4', ...rest], melds: [{ K: 'SK HK DK' }], options }); pick(t, 'S5 S7'); assert.ok(!can(t, 'auslegen'), 'mit Lücke geht es nicht');
});

test('Samba: gemischte Auswahl findet von selbst zu Folgen und gleichen Karten, und man darf die Reihe selbst wählen', () => {
  const options = { art: 'samba' }; let t = setup({ hands: ['H5 H6 H7 S7 D7 CK SK DK C4 D9', ...rest], options }); pick(t, 'H5 H6 H7 CK SK DK'); assert.match(why(t), /bringt 45|Erst 50 Punkte, das sind 45/); assert.ok(!can(t, 'auslegen'));
  t = setup({ hands: ['H5 H6 H7 H8 S7 D7 CK SK DK C4 D9', ...rest], options }); lay(t, 'H5 H6 H7 H8 CK SK DK'); assert.deepEqual(Object.keys(t.state.melds[0]).sort(), ['K', 'fH']); assert.equal(t.state.hands[0].length, 4);
  t = setup({ hands: ['H8 C4 D9', ...rest], melds: [{ fH: 'H5 H6 H7', 8: 'S8 D8 C8 S8' }], options }); pick(t, 'H8'); assert.ok(can(t, 'an:fH') && can(t, 'an:8')); t.act(0, 'an:8'); assert.equal(t.state.melds[0][8].length, 5); assert.equal(t.state.melds[0].fH.length, 3);
  t = setup({ hands: ['H8 C4 D9', ...rest], melds: [{ fH: 'H5 H6 H7', 8: 'S8 D8 C8' }], options }); lay(t, 'H8', 'an:fH'); assert.equal(t.state.melds[0].fH.length, 4);
});

test('Samba: höchstens zwei Joker je Reihe, von jedem Wert mehrere Reihen', () => {
  const options = { art: 'samba' }; let t = setup({ hands: ['X C2 D2 C4 D9 S9', ...rest], melds: [{ K: 'SK HK DK CK' }], options }); pick(t, 'X C2 D2'); assert.ok(!can(t, 'an:K')); t.act(0, `wahl:${t.state.pick[0]}`); t.act(0, 'an:K'); assert.equal(t.state.melds[0].K.length, 6); pick(t, 'X'); assert.ok(!can(t, 'an:K'), 'zwei liegen schon');
  t = setup({ hands: ['SK HK DK C4 D9', ...rest], melds: [SIEBEN], options }); lay(t, 'SK HK DK'); assert.equal(t.state.melds[0].K2.length, 3); assert.equal(t.state.melds[0].K.length, 7);
  t = setup({ hands: ['SK C4 D9', ...rest], melds: [SIEBEN], options }); lay(t, 'SK'); assert.equal(t.state.melds[0].K.length, 8, 'eine einzelne Karte kommt zum fertigen Canasta');
});

test('Samba: Das Paket gibt es mit einem Paar, für eine Folge oder eine angefangene Reihe, nicht mit Joker und nicht für fertige Canastas', () => {
  const lage = (hand, top, melds) => setup({ hands: [hand, ...rest], pile: `S4 H5 ${top}`, melds: [melds], options: { art: 'samba' }, phase: 'ziehen' });
  let t = lage('C6 C7 D9', 'H8', { fH: 'H5 H6 H7' }); t.act(0, 'paket'); assert.equal(t.state.melds[0].fH.length, 4); assert.equal(t.state.hands[0].length, 5);
  assert.ok(!can(lage('HQ X C6 C7', 'CQ', { K: 'SK HK DK' }), 'paket')); assert.ok(!can(lage('C6 C7 D9', 'CK', SIEBEN), 'paket')); t = lage('SK HK C6 C7', 'CK', SIEBEN); t.act(0, 'paket'); assert.equal(t.state.melds[0].K2.length, 3);
  t = setup({ hands: ['C6 C7 D9', ...rest], pile: 'S4 C2 H8', melds: [{ fH: 'H5 H6 H7' }], options: { art: 'samba' }, phase: 'ziehen' }); assert.ok(!can(t, 'paket'), 'gefroren');
  t = lage('C6 C7 D9', 'H8', { fH: 'H5 H6 H7', 8: 'S8 D8 C8 S8 D8 C8' }); t.act(0, 'paket'); assert.equal(t.state.melds[0][8].length, 7, 'das fertige Canasta geht vor');
});

test('Samba: Schluss mit zwei Canastas bringt 200, rote Dreien brauchen zwei Canastas, alle sechs zählen 1000', () => {
  const options = { art: 'samba' }; let t = setup({ hands: ['C5', 'C9 D9', 'D8', 'H8'], melds: [{ K: SIEBEN.K }, {}], options }); pick(t, 'C5'); assert.ok(!can(t, 'abwerfen'), 'ein Canasta reicht nicht');
  t = setup({ hands: ['C5', 'C9 D9', 'D8', 'H8'], melds: [{ ...SIEBEN, fH: 'H4 H5 H6 H7 H8 H9 HT' }, { 9: 'S9 H9 D9 C9 S9 H9 D9' }], reds: ['H3 D3', 'H3'], options }); lay(t, 'C5', 'abwerfen');
  assert.ok(t.roundOver); assert.deepEqual(t.result.points, [140 + 50 + 1000 + 1500 + 200 + 200 - 10, 70 + 500 - 100 - 30, 2880 + 200, 440]); 
  t = setup({ hands: ['C5', ...rest], melds: [SIEBEN], reds: ['H3 D3 H3 D3 H3 D3'], options }); assert.equal(line(t, 0, 'rote Dreien'), 1000); assert.equal(game.need(setup({ hands: ['C5', ...rest], sum: [7000, 0], options }).state, 0), 150);
});

/* ---------------------------------------------------------------- Bolivia, brasilianisch, Uruguay, italienisch */
test('Bolivia: Joker-Canasta 2500, zum Schluss gehört eine Folge, schwarze Dreien kosten 100', () => {
  const options = { art: 'bolivia' }; let t = setup({ hands: ['C5 C6', ...rest], melds: [{ ...SIEBEN, W: 'X X C2 D2 S2 H2 C2' }], options }); assert.equal(line(t, 0, 'Joker-Canasta'), 2500); pick(t, 'C5'); t.state.hands[0] = ['C5.0']; assert.ok(!can(t, 'abwerfen'), 'ohne Folge kein Schluss');
  t = setup({ hands: ['C5', 'C3 S3 C8', 'D8', 'H8'], melds: [{ K: SIEBEN.K, fH: 'H4 H5 H6 H7 H8 H9 HT' }, { 9: 'S9 H9 D9' }], options }); lay(t, 'C5', 'abwerfen'); assert.ok(t.roundOver); assert.equal(line(t, 0, 'eine Escalera'), 1500); assert.equal(line(t, 1, 'Karten auf der Hand'), -(200 + 10 + 10)); assert.ok(game.frozen(t.state, 0));
});

test('Brasilianisch: ab 7000 Punkten nur mit ganzem Canasta, eine angefangene Joker-Reihe kostet 1000', () => {
  const options = { art: 'brasil' }; const hand = 'SK HK DK CK SQ HQ DQ CQ X C2 D2 C5 C6'; let t = setup({ hands: [hand, ...rest], sum: [7000, 0], options }); pick(t, 'SK HK DK CK SQ HQ DQ CQ'); assert.ok(!can(t, 'auslegen')); assert.match(why(t), /Canasta/);
  t = setup({ hands: [hand, ...rest], sum: [7000, 0], options }); t.act(0, 'fertige'); t.act(0, 'auslegen'); assert.equal(t.state.melds[0].K.length + (t.state.melds[0].Q?.length || 0), 7); assert.equal(game.need(setup({ hands: [hand, ...rest], sum: [5000, 0], options }).state, 0), 150);
  t = setup({ hands: ['C5', ...rest], melds: [{ W: 'X X C2 D2' }], options }); assert.equal(line(t, 0, 'angefangene'), -1000); t = setup({ hands: ['C5', ...rest], melds: [{ W: 'X X C2 D2 S2 H2 C2' }], options }); assert.equal(line(t, 0, 'Joker-Canasta'), 2000); assert.equal(line(t, 0, 'angefangene'), undefined);
});

test('Uruguay und italienisch: immer gefroren, Joker-Canasta, sieben Zweien zählen italienisch 3000', () => {
  let t = setup({ hands: ['C5 C6 C7', ...rest], melds: [{ K: 'SK HK DK' }], pile: 'C9 CK', phase: 'ziehen', options: { art: 'uruguay' } }); assert.ok(!can(t, 'paket')); assert.equal(t.view(0).zones.find((z) => z.id === 'pile').label.de, 'gefroren');
  const options = { art: 'italien' }; t = setup({ hands: ['C5', ...rest], melds: [{ ...SIEBEN, W: 'C2 D2 S2 H2 C2 D2 S2' }], reds: ['H3 D3 H3 D3'], options }); assert.equal(line(t, 0, 'Joker-Canasta'), 3000); assert.equal(line(t, 0, 'rote Dreien'), 800); lay(t, 'C5', 'abwerfen'); assert.equal(line(t, 0, 'Schluss gemacht'), 300);
  t = setup({ hands: ['C5', ...rest], melds: [{ W: 'C2 D2 S2 H2 C2 D2 X' }], options }); assert.equal(line(t, 0, 'Joker-Canasta'), 2000);
  for (let seed = 1; seed < 20; seed++) { const { state: s } = newTable(4, options, seed); const top = s.pile.at(-1); const n = { J: 11, Q: 12, K: 13, A: 14, T: 10, 3: 3 }[top[1]] || Number(top[1]); assert.ok(s.pile.length === n || (s.pile.length > n && s.pile.length < 8), `${top}: ${s.pile.length}`); }
});

/* ---------------------------------------------------------------- Hand and Foot */
test('Hand and Foot: Ist die Hand ausgelegt, geht es sofort mit dem Fuß weiter, nach dem Abwerfen erst im nächsten Zug', () => {
  const options = { art: 'handfuss' }; const foot = ['C4 D4 S4 H5', 'C6 D6', 'C7 D7', 'CT DT'];
  let t = setup({ hands: ['SK HK DK SQ HQ X', ...rest], foot, options }); assert.equal(t.view(0).zones.find((z) => z.id === 'fuss').count, 4); assert.ok(t.view(0).zones.find((z) => z.id === 'fuss').cards.every((c) => c.face === null), 'auch der eigene Fuß bleibt verdeckt');
  pick(t, 'SK HK DK SQ HQ X'); assert.equal(t.legal(0).find((a) => a.id === 'auslegen').label.de, 'Auslegen und Fuß nehmen'); t.act(0, 'auslegen'); assert.equal(t.state.turn, 0); assert.equal(t.state.hands[0].length, 4); assert.equal(t.state.foot[0], null); assert.equal(t.view(1).seats[0].badges[0].text.de, 'Fuß');
  t = setup({ hands: ['C5', ...rest], foot, options }); lay(t, 'C5', 'abwerfen'); assert.ok(!t.roundOver); assert.equal(t.state.turn, 1); assert.equal(t.state.hands[0].length, 4);
  t = setup({ hands: ['C5', ...rest], foot: ['H3 D4 S4', 'C6 D6', 'C7', 'CT'], stock: 'S5 S6 HA', options }); lay(t, 'C5', 'abwerfen'); assert.deepEqual(t.state.reds[0], ['H3.0']); assert.ok(t.state.hands[0].includes('HA.0'), 'rote Drei im Fuß wird ersetzt');
});

test('Hand and Foot: Canastas sind nach sieben Karten zu, das Paket bringt die obersten sieben', () => {
  const options = { art: 'handfuss' }; const foot = ['C4 D4', 'C6 D6', 'C7 D7', 'CT DT'];
  let t = setup({ hands: ['SK SK C5 C6', ...rest], foot, melds: [{ K: 'SK HK DK CK HK DK' }], options }); pick(t, 'SK SK'); assert.ok(!can(t, 'auslegen')); assert.match(why(t), /höchstens sieben/); drop(t, 'SK'); t.act(0, 'auslegen'); assert.equal(t.state.melds[0].K.length, 7); pick(t, 'SK'); assert.ok(!can(t, 'auslegen'));
  t = setup({ hands: ['SK HK DK SK C5 C6', ...rest], foot, melds: [{ K: 'SK HK DK CK HK DK' }], options }); lay(t, 'SK SK HK DK'); assert.deepEqual([t.state.melds[0].K.length, t.state.melds[0].K2.length], [7, 3]);
  t = setup({ hands: ['SK HK C5 C6', ...rest], foot, melds: [{ A: 'SA HA DA' }], pile: 'S4 S5 S6 S7 S8 S9 ST SJ DK', phase: 'ziehen', options }); assert.equal(t.legal(0).find((a) => a.id === 'paket').label.de, 'Paket nehmen (7)'); t.act(0, 'paket'); assert.deepEqual(t.state.pile, ['S4.0', 'S5.0']); assert.equal(t.state.hands[0].length, 2 + 6); assert.equal(t.state.melds[0].K.length, 3);
  t = setup({ hands: ['SK C5 C6', ...rest], foot, melds: [{ K: 'SK HK DK' }], pile: 'S4 DK', phase: 'ziehen', options }); assert.ok(!can(t, 'paket'), 'eine passende Karte reicht nie');
});

test('Hand and Foot: Schluss nur aus dem Fuß, mit echtem und gemischtem Canasta, der Fuß des Partners zählt minus', () => {
  const options = { art: 'handfuss', fragen: 'nein' }; const echt = { K: SIEBEN.K, Q: SIEBEN.Q }; const beide = { K: SIEBEN.K, 7: 'X S7 H7 D7 C7 S7 H7' };
  let t = setup({ hands: ['C5', ...rest], foot: [null, 'C6', 'C7', 'CT'], melds: [echt], options }); pick(t, 'C5'); assert.ok(!can(t, 'abwerfen'), 'das gemischte fehlt'); t = setup({ hands: ['C5 C4', ...rest], foot: [null, 'C6', 'C7', 'CT'], melds: [{ ...echt, 5: 'S5 H5 D5' }], options }); pick(t, 'C5'); assert.match(why(t), /gemischtes Canasta/);
  t = setup({ hands: ['C5', 'C8', 'D8 X', 'H8'], foot: [null, 'C6', 'C7 DA', null], melds: [beide, { 9: 'S9 H9 D9' }], options }); lay(t, 'C5', 'abwerfen'); assert.ok(t.roundOver); assert.deepEqual(t.result.points.slice(0, 2), [70 + 80 + 500 + 300 + 100 - 60 - 25, 30 - 20 - 5]); assert.equal(line(t, 0, 'Karten im Fuß'), -25);
});

/* ---------------------------------------------------------------- Partner fragen */
test('Partner fragen: Wer muss, macht erst nach einem Ja Schluss, ein Nein gilt für diesen Zug', () => {
  const lage = (fragen) => setup({ hands: ['SK C5', 'C8 S9', 'D8 D9', 'H8 H9'], melds: [{ K: 'CK HK DK CK HK DK' }, { 4: 'S4 H4 D4' }], options: { fragen } }); let t = lage('muss'); pick(t, 'SK'); assert.ok(!can(t, 'auslegen')); assert.match(why(t), /Partner/);
  t.act(0, 'fragen'); assert.deepEqual(t.turns(), [2]); assert.deepEqual(t.legal(0), []); assert.deepEqual(t.legal(2).map((a) => a.id), ['ja', 'nein']); assert.match(t.view(2).prompt.de, /\{s0\} fragt/); assert.match(t.view(2).tip.de, /20 Punkte minus/); assert.match(t.view(1).prompt.de, /fragt \{s2\}/);
  t.act(2, 'ja'); assert.ok(t.roundOver); assert.equal(t.state.winner, 0); assert.deepEqual(t.result.points.slice(0, 2), [70 + 500 + 100 - 20, 15 - 20 - 20]);
  t = lage('muss'); t.act(0, 'fragen'); t.act(2, 'nein'); assert.deepEqual(t.turns(), [0]); assert.ok(!can(t, 'fragen')); pick(t, 'SK'); assert.ok(!can(t, 'auslegen')); assert.match(why(t), /weiterspielen/); t.act(0, 'abwerfen'); assert.equal(t.state.turn, 1); assert.equal(t.state.antwort, null);
  t = lage('darf'); assert.ok(can(t, 'fragen')); pick(t, 'SK'); assert.ok(can(t, 'auslegen'), 'ohne zu fragen geht es auch'); t.act(0, 'fragen'); t.act(2, 'nein'); pick(t, 'SK'); assert.ok(!can(t, 'auslegen'), 'die Antwort gilt');
  t = lage(0); assert.ok(!can(t, 'fragen'), 'klassisch fragt niemand'); t = setup({ hands: ['SK C5', 'C8'], melds: [{ ...SIEBEN, K: 'CK HK DK CK HK DK' }], options: { fragen: 'muss' } }); assert.ok(!can(t, 'fragen'), 'zu zweit gibt es keinen Partner');
});

test('Partner fragen im Dreierteam: Beide Partner müssen zustimmen', () => {
  const lage = () => setup({ hands: ['SK C5', 'C8', 'D8 D9', 'H8', 'C9 S9', 'H9'], melds: [{ K: 'CK HK DK CK HK DK', Q: SIEBEN.Q }], options: { fragen: 'muss', sechs: 'dreier' } }); let t = lage(); t.act(0, 'fragen'); assert.deepEqual(t.turns(), [2]); t.act(2, 'ja'); assert.deepEqual(t.turns(), [4]); t.act(4, 'ja'); assert.ok(t.roundOver);
  t = lage(); t.act(0, 'fragen'); t.act(2, 'nein'); assert.deepEqual(t.turns(), [0]);
});

/* ---------------------------------------------------------------- Sechs und drei Spieler */
test('Zu sechst: drei Paare oder zwei Dreierteams, vier rote Dreien zählen 400, fünf 1000, alle sechs 1200', () => {
  assert.deepEqual(teamsOf(manifest, 6, {}), [0, 1, 2, 0, 1, 2]); assert.deepEqual(teamsOf(manifest, 6, { sechs: 'dreier' }), [0, 1, 0, 1, 0, 1]); assert.deepEqual(teamsOf(manifest, 4, { sechs: 'dreier' }), [0, 1, 0, 1]);
  const reds = ['H3 D3 H3 D3', 'H3 D3 H3 D3 H3', 'H3 D3 H3 D3 H3 D3']; const hands = ['C5 C6', 'C8', 'D8', 'H8', 'C9', 'S9'];
  [400, 1000, 1200].forEach((v, i) => { const t = setup({ hands, melds: [{ K: 'SK HK DK' }], reds: [reds[i]] }); assert.equal(line(t, 0, 'rote Dreien'), v); });
  const t = setup({ hands, melds: [{ K: SIEBEN.K }] }); assert.equal(t.state.rules.goals, 2); assert.equal(t.state.rules.draw, 1); assert.equal(t.view(0).zones.filter((z) => z.band).length, 1); assert.equal(t.view(0).seats[3].badges[0].text.de, 'Partner');
});

test('Zu dritt einer gegen zwei: Wer zuerst das Paket nimmt, spielt allein, die anderen zählen zusammen', () => {
  const t = setup({ hands: ['C5 C6', 'CK HK C7 C6', 'D8 D9'], melds: [{ Q: 'SQ HQ DQ' }, { A: 'SA HA DA' }, { Q: 'CQ SQ HQ', 9: 'S9 H9 D9' }], reds: ['H3', '', 'D3'], pile: 'S4 DK', phase: 'ziehen', turn: 1, sum: [100, 0, 1600], options: { dritt: 'solo' } }); assert.deepEqual(t.state.team, [0, 1, 2]);
  t.act(1, 'paket'); const s = t.state; assert.equal(s.allein, 1); assert.deepEqual(s.team, [1, 0, 1]); assert.equal(s.melds[1].Q.length, 6); assert.equal(s.melds[1][9].length, 3); assert.equal(s.reds[1].length, 2); assert.equal(s.sum[1], 1600, 'es gilt die höhere Hürde'); assert.equal(t.view(0).seats[2].badges[0].text.de, 'Partner'); assert.equal(t.view(0).seats[1].badges[0].text.de, 'allein');
  s.phase = 'ende'; t._settle(); assert.equal(t.result.points[0], t.result.points[2]); assert.equal(t.result.points[0], 60 + 30 + 200 - 10 - 20); assert.notEqual(t.result.points[0], t.result.points[1]); assert.equal(setup({ hands: ['C5', 'C6', 'C7'] }).state.je, undefined);
});

/* ---------------------------------------------------------------- Einzelne Hausregeln */
test('Schwarze Dreien auf der Hand kosten 50 oder 100', () => {
  for (const [schwarz, v] of [[0, -15], [50, -105], [100, -205]]) assert.equal(line(setup({ hands: ['C3 S3 C5', 'C8', 'D8', 'H8'], options: { schwarz, sechs: 'paare' } }), 0, 'Karten auf der Hand'), v - 10);
});

test('Schluss machen: echtes Canasta als Pflicht, letzte Karte muss abgeworfen werden', () => {
  const mix = { 9: 'X S9 H9 D9 C9 S9 H9' }; let t = setup({ hands: ['C5', ...rest], melds: [mix], options: { echt: true } }); pick(t, 'C5'); assert.ok(!can(t, 'abwerfen')); t = setup({ hands: ['C5', ...rest], melds: [{ K: SIEBEN.K }], options: { echt: true } }); pick(t, 'C5'); assert.ok(can(t, 'abwerfen'));
  t = setup({ hands: ['C5 S9', ...rest], melds: [{ ...mix, 5: 'S5 H5 D5' }], options: { abwurf: true } }); pick(t, 'C5 S9'); assert.ok(!can(t, 'auslegen')); assert.match(why(t), /zum Abwerfen/); t.act(0, `wahl:${t.state.pick[0]}`); assert.ok(can(t, 'auslegen')); t = setup({ hands: ['C5 S9', ...rest], melds: [{ ...mix, 5: 'S5 H5 D5' }] }); pick(t, 'C5 S9'); assert.ok(can(t, 'auslegen'));
});

test('Erste Auslage: andere Mindestpunkte und eine Reihe ohne Joker', () => {
  const need = (options, sum, round) => { const t = newTable(4, options); t.round = (round || 1) - 1; t._startRound(); t.state.sum = [sum, 0]; return game.need(t.state, 0); };
  assert.deepEqual([need({ mindest: 'fest' }, 4000), need({ mindest: 'runde' }, 0, 3), need({ mindest: 'runde' }, 0, 9), need({ mindest: 'hoch' }, 0), need({ mindest: 'hoch' }, 3000), need({ mindest: 'hoch' }, 5000), need({ mindest: 'hoch' }, -5), need({ art: 'handfuss', mindest: 'fest' }, 0, 4)], [50, 120, 150, 125, 155, 180, 15, 50]);
  let t = setup({ hands: ['SA HA X C5 C6 C7', ...rest], options: { erst: true } }); pick(t, 'SA HA X'); assert.ok(!can(t, 'auslegen')); assert.match(why(t), /ohne Joker/); t = setup({ hands: ['SA HA X S4 H4 D4 C6 C7', ...rest], options: { erst: true } }); lay(t, 'SA HA X S4 H4 D4'); assert.equal(t.state.melds[0].A.length, 3);
});

test('Paket: nie mit Joker, nur die obersten fünf Karten', () => {
  const lage = (options) => setup({ hands: ['HQ X C7 C6', ...rest], melds: [{ K: 'SK HK DK' }], pile: 'S4 CQ', phase: 'ziehen', options }); assert.ok(can(lage({}), 'paket')); assert.ok(!can(lage({ griff: true }), 'paket'));
  const t = setup({ hands: ['C7 C6', ...rest], melds: [{ K: 'SK HK DK' }], pile: 'S4 S5 S6 S7 S8 S9 CK', phase: 'ziehen', options: { nimm: 5 } }); t.act(0, 'paket'); assert.deepEqual(t.state.pile.map((c) => c.slice(0, 2)), ['S4', 'S5']); assert.equal(t.state.hands[0].length, 6); assert.equal(setup({ hands: ['C7 C6', ...rest], pile: 'S4 S5 S6 S7 S8 S9 S4 S5 CK', options: { art: 'handfuss', nimm: 'alles' }, foot: ['C4', 'C4', 'C4', 'C4'] }).state.rules.nimm, 0);
});

test('Canastas: höchstens zwei Joker je Reihe, nach sieben Karten zu, angefangene Joker-Reihe kostet', () => {
  let t = setup({ hands: ['X C5 C6', ...rest], melds: [{ K: 'C2 D2 SK HK DK' }], options: { wilde: 2 } }); pick(t, 'X'); assert.ok(!can(t, 'an:K')); t = setup({ hands: ['X C5 C6', ...rest], melds: [{ K: 'C2 D2 SK HK DK' }] }); pick(t, 'X'); assert.ok(can(t, 'an:K'));
  t = setup({ hands: ['CK C5 C6', ...rest], melds: [{ K: SIEBEN.K }], options: { zu: true } }); pick(t, 'CK'); assert.ok(!can(t, 'auslegen')); t = setup({ hands: ['CK C5 C6', ...rest], melds: [{ K: SIEBEN.K }] }); pick(t, 'CK'); assert.ok(can(t, 'auslegen'));
  assert.equal(line(setup({ hands: ['C5', ...rest], melds: [{ W: 'X C2 D2' }], options: { joker: 1000, offen: true } }), 0, 'angefangene'), -1000);
});

test('Alte Spielstände ohne die neuen Felder laufen weiter', () => {
  const t = newTable(4, {}, 7); const s = t.state; s.rules = { goals: 1, draw: 1, gefroren: false, fertig: false, joker: 0, dreien: false }; delete s.antwort; delete s.frage; t.options = { ziel: 5000, schluss: 0, ziehen: 0, gefroren: false, fertig: false, joker: 0, dreien: false }; const rng = makeRng(3); const old = Table.restore(JSON.parse(JSON.stringify(t.snapshot())), { game, manifest }); let n = 0;
  while (!old.roundOver && n++ < 3000) { const x = old.turns()[0]; old.act(x, think(old, x, brain, 2, rng)); } assert.ok(old.roundOver); assert.equal(old.result.points.length, 4); old.nextRound(); assert.equal(old.state.rules.art, 'klassisch'); assert.equal(old.state.hands[0].length, 11);
});

/* ---------------------------------------------------------------- KI */
test('KI: macht ein Samba voll, holt sich das Paket für die Folge und legt für den Fuß die ganze Hand aus', () => {
  const go = (t, level) => { const ids = []; for (let i = 0; i < 40; i++) { const s = t.turns()[0]; if (s !== 0) break; const id = think(t, 0, brain, level, makeRng(1)); ids.push(id); t.act(0, id); if (t.state.turn !== 0 || t.roundOver) break; } return ids; };
  const samba = () => setup({ hands: ['HT C4 D6 SQ', 'C8 C9', 'D8 D9', 'H8 H9'], melds: [{ fH: 'H4 H5 H6 H7 H8 H9', T: 'ST CT DT' }, { 4: 'S4 H4 D4' }], stock: 'S5 S6 S7 S8 S9 ST SJ SQ C5 C6 C7 C8', options: { art: 'samba' } });
  for (const level of [2, 3]) { const t = samba(); go(t, level); assert.equal(t.state.melds[0].fH.length, 7, `Stufe ${level}`); }
  for (const level of [2, 3]) { const t = setup({ hands: ['C6 C7 D9 DQ', 'C8 S4 D5', 'D8 S6 H4', 'H8 CJ D7'], melds: [{ fH: 'H5 H6 H7 H8 H9 HT' }, { A: 'SA HA DA' }], pile: 'S4 C5 D6 CT HJ', stock: 'S5 S6 S7 S8 S9 ST SJ SQ C5 C6 C7 C8', phase: 'ziehen', options: { art: 'samba' } }); assert.equal(think(t, 0, brain, level, makeRng(1)), 'paket'); }
  for (const level of [2, 3]) { const t = setup({ hands: ['SK HK DK SQ HQ X C5', ...rest], foot: ['C4 D4 S4 H5', 'C6 D6', 'C7 D7', 'CT DT'], stock: 'S5 S6 S7 S8 S9 ST SJ SQ C5 C6 C7 C8', options: { art: 'handfuss' } }); go(t, level); assert.equal(t.state.foot[0], null, `Stufe ${level}`); }
});

test('KI als Partner: Nein, solange sie viel auf der Hand oder den Fuß hat, Ja, wenn die Gegner gleich fertig sind', () => {
  const lage = (partner, enemy, foot) => { const t = setup({ hands: ['SK C5', enemy, partner, 'H8 H9 HT HJ C9 S9'], foot: foot && [null, null, foot, null], melds: [{ K: 'CK HK DK CK HK DK', 7: 'X S7 H7 D7 C7 S7 H7' }, { ...SIEBEN, 4: 'X S4 H4 D4 C4 S4 H4', K: '' }].map((m) => Object.fromEntries(Object.entries(m).filter(([, x]) => x))), stock: 'S5 S6 S7 S8 S9 ST SJ SQ C5 C6 C7 C8', options: { art: foot === undefined ? 'klassisch' : 'handfuss', fragen: 'muss' } }); t.act(0, 'fragen'); return t; };
  const say = (t, level) => think(t, 2, brain, level, makeRng(1)); const viel = 'SA HA DA CA X X D2 S2'; assert.equal(say(lage(viel, 'C8 C9 D5 D6 H6 S6'), 2), 'nein'); assert.equal(say(lage(viel, 'C8 C9 D5 D6 H6 S6'), 3), 'nein'); assert.equal(say(lage('C4 D9', 'C8 C9 D5'), 2), 'ja'); assert.equal(say(lage('C4', 'C8'), 3), 'ja'); assert.equal(say(lage('C4 D9', 'C8 C9 D5 D6 S6', 'SA HA DA CA X X D2 S2 C2 H2 SK'), 2), 'nein');
});

test('KI: spielt jede Spielweise und Spielerzahl erlaubt zu Ende, ohne sich im Kreis zu drehen', () => {
  const list = [['samba', 4, {}], ['samba', 3, { dritt: 'solo' }], ['bolivia', 4, { fragen: 'darf' }], ['brasil', 2, {}], ['uruguay', 6, { sechs: 'dreier', fragen: 'muss' }], ['italien', 4, { zu: true }], ['handfuss', 4, {}], ['handfuss', 6, { sechs: 'dreier' }], ['handfuss', 2, { joker: 2000, erst: true }], ['klassisch', 3, { dritt: 'solo', abwurf: true, echt: true }], ['klassisch', 6, { mindest: 'hoch', wilde: 2, griff: true }]];
  list.forEach(([art, n, more], k) => { const t = newTable(n, { art, ...more }, k + 1); const rng = makeRng(k); let since = 0; let turn = -1; while (!t.roundOver) { if (t.state.turns !== turn) { turn = t.state.turns; since = 0; } assert.ok(since++ < 90, `${art} zu ${n}: dreht sich im Kreis`); const s = t.turns()[0]; const id = think(t, s, brain, 1 + (s % 2), rng); t.act(s, id); } assert.ok(!t.state.dry || !t.state.stock.length, `${art} zu ${n}: läuft bis zum Schluss oder bis der Stapel leer ist`); });
});
