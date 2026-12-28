/* Regeln von Spades: Geben, Ansagen, Nil, Aufbrechen, Abrechnung, jede Hausregel, gedachte Verteilungen, KI. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, defaultOptions } from '../core/runtime.js';
import makeGame from '../packs/games/spades/game.js';
import makeBrain from '../packs/games/spades/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/spades/paket.json', import.meta.url)));
const game = makeGame(kit); const brain = makeBrain(kit); const lab = brain._lab;
const table = (options = {}, { players = 4, seed = 1, dealer = players - 1, totals, carry } = {}) => { const t = new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, seed, dealer }); if (totals || carry) { t.totals = totals || t.totals; t.carry = carry || null; t.round = 0; t._startRound(); } return t; };
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.0`);
const short = (list) => list.map((a) => (a.card || a.id).replace('.0', '')).join(' ');
/** Mitten im Spiel: vorgegebene Blätter und Ansagen. */
function lage(hands, { options = {}, bids = [3, 3, 3, 3], turn = 0, count = 3, broken = false, tricks, blind, totals } = {}) {
  const t = table({ ersteohne: false, ...options }, { players: hands.length, totals }); const n = hands.length; const s = t.state;
  Object.assign(s, { phase: 'spiel', hands: hands.map(ids), turn, trick: [], count, broken, bids: bids.slice(0, n), queue: [], task: null, stock: [], out: [], offen: null, frei: false, seen: s.seen.map(() => true), skip: s.skip.map(() => false), blind: blind || s.blind.map(() => false), tricks: tricks || s.tricks.map(() => 0), lim: hands.map(() => ({})), known: hands.map(() => ({})), pik: hands.map(() => null), played: hands.map(() => []), lauf: { side: -1, n: 0 } });
  return t;
}
const go = (t, text) => { for (const c of ids(text)) t.act(t.turns()[0], `play:${c}`); while (!t.roundOver && t.auto()) t.runAuto(); };
const can = (t, seat = t.turns()[0]) => short(t.legal(seat));
/** Fertige Runde abrechnen: Ansagen und Stiche je Sitz. */
function ende(bids, tricks, options = {}, more = {}) {
  const { players = bids.length, totals, carry, ...rest } = more; const t = table(options, { players, totals, carry }); const s = t.state; s.each = tricks.reduce((a, b) => a + b, 0);
  Object.assign(s, { phase: 'ende', turn: null, frei: false, bids, tricks, hands: s.hands.map(() => []), last: { winner: 0, cards: [] }, lauf: { side: -1, n: 0 } }, rest); return game.result(s);
}
const pairs = (r) => [r.points[0], r.points[1]];

test('Geben: 13 zu viert, 17 zu dritt ohne Kreuz-Zwei, zu zweit wird gezogen', () => {
  assert.deepEqual(table().state.hands.map((h) => h.length), [13, 13, 13, 13]); const three = table({}, { players: 3 }).state; assert.deepEqual(three.hands.map((h) => h.length), [17, 17, 17]); assert.ok(!three.hands.flat().includes('C2.0'));
  assert.equal(table({ karten: 'joker' }, { players: 3 }).state.each, 18); assert.ok(table({ karten: 'zweien' }, { players: 3 }).state.hands.flat().includes('C2.0'), 'als hohe Karte bleibt sie im Spiel');
  const t = table({}, { players: 2 }); assert.equal(t.state.phase, 'ziehen'); const first = t.state.offen; assert.equal(t.turns()[0], 0); t.act(0, 'behalten'); assert.deepEqual(t.state.hands[0], [first]); assert.equal(t.state.out[0].by, 0); const [second, third] = [t.state.offen, t.state.stock[0]]; t.act(1, 'weg'); assert.deepEqual(t.state.hands[1], [third]); assert.equal(t.state.out[1].card, second);
  while (t.state.phase === 'ziehen') t.act(t.turns()[0], 'weg'); assert.deepEqual(t.state.hands.map((h) => h.length), [13, 13]); assert.equal(t.state.phase, 'reizen'); assert.equal(table({ zuzweit: 'geben' }, { players: 2 }).state.hands[1].length, 13);
});

test('Ansagen: reihum ab links vom Geber, die Partner zählen zusammen', () => {
  const t = table(); assert.deepEqual(t.turns(), [0]); assert.equal(t.legal(0).length, 14); for (const x of [3, 4, 0, 2]) t.act(t.turns()[0], `bid:${x}`); assert.equal(t.state.phase, 'spiel'); assert.equal(t.state.turn, 0);
  assert.equal(game.need(t.state, 0), 3); assert.equal(game.need(t.state, 1), 6); assert.ok(game.isNil(t.state, 2)); assert.equal(t.view(1).meters[0].goal, 6);
});

test('Bedienen, stechen, Pik erst nach dem Aufbrechen', () => {
  const t = lage(['H5 C9 S4', 'H9 HK SA', 'S3 C4 D2', 'HT H2 D7']); assert.equal(can(t), 'H5 C9'); assert.match(t.view(0).why['S4.0'].de, /gesperrt/); go(t, 'H5'); assert.equal(can(t), 'H9 HK'); go(t, 'HK S3'); assert.ok(t.state.broken); go(t, 'HT'); assert.equal(t.state.tricks[2], 1); assert.equal(t.state.turn, 2);
  assert.deepEqual(t.state.lim[2].H, [1, 0], 'zeigt, dass er kein Herz hat'); assert.equal(can(lage(['S4 S9', 'H9 HK', 'S3 C4', 'HT H2'])), 'S4 S9', 'wer nur Pik hat, darf');
});

test('Pik ausspielen: ab dem zweiten oder vierten Stich oder immer', () => {
  const h = ['H5 S4', 'H9 HK', 'S3 C4', 'HT H2']; const x = (pikauf, count) => can(lage(h, { options: { pikauf }, count })); assert.equal(x('erster', 0), 'H5'); assert.equal(x('erster', 1), 'H5 S4'); assert.equal(x('vierter', 2), 'H5'); assert.equal(x('vierter', 3), 'H5 S4'); assert.equal(x('immer', 0), 'H5 S4');
});

test('Joker und hohe Zweien zählen als Pik und schlagen das Ass', () => {
  for (const [karten, top] of [['pikzwei', 'S2'], ['zweien', 'H2'], ['joker', 'X2'], ['jokerzwei', 'S2'], ['jokerzweien', 'D2']]) { const t = lage(['SA', 'S3', top, 'S4'], { options: { karten }, broken: true, count: 12 }); go(t, `SA S3 ${top} S4`); assert.equal(t.state.tricks[2], 1, karten); }
  const t = lage(['X2', 'X1', 'S2', 'SA'], { options: { karten: 'jokerzwei' }, count: 12 }); go(t, 'X2 X1 S2 SA'); assert.equal(t.state.tricks[1], 1);
  const d = lage(['D5 C3', 'D2 S5', 'D9 C4', 'DT C5'], { options: { karten: 'jokerzweien' } }); go(d, 'D5'); assert.equal(can(d), 'D2 S5', 'die Karo-Zwei muss kein Karo bedienen, sie ist Pik');
  const deck = table({ karten: 'joker' }).state.hands.flat(); assert.equal(deck.length, 52); assert.ok(!deck.includes('C2.0') && !deck.includes('H2.0') && deck.includes('X1.0'));
});

test('Zwei übrige Karten: der Geber tauscht damit, oder sie bleiben verdeckt', () => {
  const t = table({ karten: 'joker', reste: 'geber' }); assert.deepEqual(t.turns(), [3]); assert.equal(t.state.hands[3].length, 15); const [a, b] = t.state.hands[3]; t.act(3, `wahl:${a}`); t.act(3, `wahl:${b}`); t.act(3, 'geben'); assert.equal(t.state.hands[3].length, 13); assert.deepEqual(t.state.out.map((x) => x.by), [3, 3]); assert.equal(t.state.phase, 'reizen');
  const v = table({ karten: 'joker', reste: 'verdeckt' }); assert.equal(v.state.out.length, 2); assert.equal(v.state.out[0].by, null); assert.equal(v.state.phase, 'reizen');
});

test('Weitergeben: drei Karten an den Partner oder nach links', () => {
  for (const [weitergeben, step] of [['partner', 2], ['links', 1]]) { const t = table({ weitergeben }); assert.deepEqual(t.turns().sort(), [0, 1, 2, 3]); const before = t.state.hands.map((h) => h.slice(0, 3)); for (let i = 0; i < 4; i++) { for (const c of before[i]) t.act(i, `wahl:${c}`); t.act(i, 'geben'); } for (let i = 0; i < 4; i++) for (const c of before[i]) assert.ok(t.state.hands[(i + step) % 4].includes(c)); assert.equal(t.state.phase, 'reizen'); assert.equal(t.view(0).zones[0].cards.filter((c) => c.mark?.de === 'neu').length, 3); }
  assert.equal(table({ weitergeben: 'partner' }, { players: 3 }).state.phase, 'reizen', 'ohne Partner entfällt es');
});

test('Neu geben lassen: ohne Pik, auf Wunsch auch mit schwachem Blatt', () => {
  const t = table({ neugeben: 'ohnepik' }); assert.ok(!t.legal(0).some((a) => a.id === 'neu')); t.state.hands[0] = ids('C3 C4 C5 C6 C7 C8 C9 H3 H4 H5 H6 H7 HA'); assert.ok(t.legal(0).some((a) => a.id === 'neu')); t.act(0, 'neu'); assert.equal(t.state.hands[0].length, 13); assert.equal(new Set(t.state.hands.flat()).size, 52); assert.deepEqual(t.turns(), [0]);
  const x = table({ neugeben: 'schwach' }); x.state.hands[0] = ids('S3 C4 C5 C6 C7 C8 C9 H3 H4 H5 H6 H7 HT'); assert.ok(x.legal(0).some((a) => a.id === 'neu'));
});

test('Regeln fürs Ansagen: Mindestansage, Haken, keine Eins, Rückstand fürs Nil, doppeltes Nil', () => {
  const bid = (t, ...list) => list.forEach((x) => t.act(t.turns()[0], `bid:${x}`)); const nums = (t) => t.legal(t.turns()[0]).map((a) => a.id.slice(4));
  let t = table({ mindest: 4 }); bid(t, 1, 0); assert.equal(nums(t)[0], '3'); bid(t, 3); assert.equal(nums(t)[0], '4', 'neben einem Nil mindestens vier'); assert.match(game.tempting(t.state, 3)[0].why.de, /mindestens 4/);
  t = table({ haken: true }); bid(t, 3, 3, 3); assert.ok(!nums(t).includes('4')); assert.ok(nums(t).includes('5')); assert.match(game.tempting(t.state, 3)[0].why.de, /nicht genau 13/);
  assert.ok(!nums(table({ keineeins: true })).includes('1')); assert.ok(!nums(table({ nilab: 50 })).includes('0')); assert.ok(nums(table({ nilab: 50, blindnil: 'nie' }, { totals: [0, 60, 0, 60] })).includes('0'));
  t = table({ doppelnil: 'verboten' }); bid(t, 0, 3); assert.ok(!nums(t).includes('0'));
});

test('Zweite Ansagerunde: bleiben oder erhöhen', () => {
  const t = table({ nachlegen: true }); for (const x of [3, 3, 2, 4]) t.act(t.turns()[0], `bid:${x}`); assert.equal(t.state.phase, 'nachlegen'); assert.equal(t.legal(0)[0].id, 'bleiben'); assert.equal(t.legal(0)[1].id, 'erhoehen:4'); t.act(0, 'erhoehen:4'); t.act(1, 'bleiben'); t.act(2, 'bleiben'); t.act(3, 'bleiben'); assert.deepEqual(t.state.bids, [4, 3, 2, 4]); assert.equal(t.state.phase, 'spiel');
  const h = table({ nachlegen: true, haken: true }); for (const x of [3, 3, 2, 4]) h.act(h.turns()[0], `bid:${x}`); h.act(0, 'erhoehen:4'); h.act(1, 'bleiben'); h.act(2, 'bleiben'); assert.ok(!h.legal(3).some((a) => a.id === 'bleiben'), 'bliebe er, ginge es genau auf');
});

test('Spielarten: Spiegel sagt von selbst an, Whiz lässt die Wahl, Suicide braucht ein Nil je Paar', () => {
  const pik = (h) => h.filter((c) => c[0] === 'S').length; const t = table({ art: 'mirror' }); while (t.auto()) t.runAuto(); assert.deepEqual(t.state.bids, t.state.hands.map(pik)); assert.equal(t.state.phase, 'spiel');
  const w = table({ art: 'whiz' }); assert.deepEqual(w.legal(0).map((a) => a.id), ['bid:0', `bid:${pik(w.state.hands[0])}`]);
  const s = table({ art: 'suicide', nil: 0 }); assert.equal(s.state.rules.nil, 100); assert.deepEqual(s.legal(0).slice(0, 2).map((a) => a.id), ['bid:0', 'bid:4']); s.act(0, 'bid:0'); s.act(1, 'bid:5'); assert.equal(s.legal(2)[0].id, 'bid:4'); s.act(2, 'bid:4'); assert.deepEqual(s.legal(3).map((a) => a.id), ['bid:0']);
  assert.equal(table({ art: 'suicide' }, { players: 3 }).state.rules.art, 'klassisch');
});

test('Blind: nur mit Rückstand, vorher sieht man nichts, eine blinde Zahl gilt für beide', () => {
  assert.equal(table().state.phase, 'reizen'); const t = table({ blindansage: 'hinten' }, { totals: [0, 120, 0, 120] }); assert.equal(t.state.phase, 'blind'); assert.ok(t.view(0).zones[0].cards.every((c) => c.face === null)); assert.deepEqual(t.legal(0).slice(0, 3).map((a) => a.id), ['sehen', 'blind:0', 'blind:6']);
  t.act(0, 'sehen'); assert.ok(t.view(0).zones[0].cards.every((c) => c.face)); t.act(2, 'blind:7'); assert.equal(t.state.phase, 'reizen'); assert.ok(t.state.skip[0]); assert.deepEqual(t.turns(), [1]); t.act(1, 'bid:3'); t.act(3, 'bid:3'); assert.equal(game.need(t.state, 0), 7);
  const n = table({}, { totals: [0, 120, 0, 120] }); n.act(0, 'blind:0'); n.act(2, 'sehen'); for (const x of [3, 5, 3]) n.act(n.turns()[0], `bid:${x}`); assert.equal(n.state.phase, 'karten', 'beim blinden Nil werden zwei Karten getauscht'); assert.deepEqual(n.turns(), [0]); const gift = n.state.hands[0].slice(0, 2); for (const c of gift) n.act(0, `wahl:${c}`); n.act(0, 'geben'); assert.deepEqual(n.turns(), [2]); assert.ok(n.state.hands[2].includes(gift[0])); const back = n.state.hands[2].filter((c) => !gift.includes(c)).slice(0, 2); for (const c of back) n.act(2, `wahl:${c}`); n.act(2, 'geben'); assert.ok(n.state.hands[0].includes(back[1])); assert.deepEqual(n.state.hands.map((h) => h.length), [13, 13, 13, 13]);
  const solo = table({ blindansage: 'immer', nil: 0 }, { players: 3 }); assert.equal(solo.legal(solo.turns()[0])[1].id, 'blind:6', 'zu dritt ab sechs von 17');
});

test('Tauschen beim Nil: so viele Karten wie eingestellt, nicht wenn beide Nil spielen', () => {
  const t = table({ niltausch: 3 }); for (const x of [0, 3, 4, 3]) t.act(t.turns()[0], `bid:${x}`); assert.equal(t.state.task.list[0].k, 3); const d = table({ niltausch: 3 }); for (const x of [0, 3, 0, 3]) d.act(d.turns()[0], `bid:${x}`); assert.equal(d.state.phase, 'spiel');
});

test('Wer beginnt: links, Geber, höchste Ansage oder das kleinste Kreuz', () => {
  const first = (erster) => { const t = table({ erster }); for (const x of [2, 5, 1, 5]) t.act(t.turns()[0], `bid:${x}`); return t; }; assert.equal(first('links').state.turn, 0); assert.equal(first('geber').state.turn, 3); assert.equal(first('hoch').state.turn, 1); const k = first('kreuz'); assert.ok(k.state.hands[k.state.turn].includes('C2.0')); assert.equal(can(k), 'C2');
  const t = lage(['C5 C9 HA', 'D3 S4 H2', 'C3 CA H3', 'S5 S6 S7'], { options: { erster: 'kreuz' }, count: 0 }); assert.equal(can(t), 'C5'); go(t, 'C5'); assert.equal(can(t), 'D3 H2', 'ohne Kreuz kein Pik'); go(t, 'D3'); assert.equal(can(t), 'C3'); go(t, 'C3'); assert.equal(can(t), 'S5 S6 S7', 'außer es gibt nichts anderes');
});

test('Kein Pik im ersten Stich, Stechzwang, der große Joker fordert', () => {
  let t = lage(['H5 C9', 'S9 C3', 'H2 H3', 'H4 H6'], { options: { pikerster: true }, count: 0 }); go(t, 'H5'); assert.equal(can(t), 'C3'); assert.match(t.view(1).why['S9.0'].de, /ersten Stich/);
  t = lage(['H8 C9', 'H5 HT HK', 'S3 S9 C2', 'S5 ST D2'], { options: { stechzwang: true } }); go(t, 'H8'); assert.equal(can(t), 'HT HK'); go(t, 'HK'); assert.equal(can(t), 'S3 S9'); go(t, 'S9'); assert.equal(can(t), 'ST'); 
  t = lage(['H8 C9', 'H5 H7 C3', 'C4 C2', 'D5 D2'], { options: { stechzwang: true } }); go(t, 'H8'); assert.equal(can(t), 'H5 H7', 'wer nicht kann, ist frei'); go(t, 'H5'); assert.deepEqual(t.state.lim[1].H, [0, 6], 'hat also nichts über der Acht');
  t = lage(['X1 C9', 'S5 SK C3', 'S4 C2', 'D5 D2'], { options: { karten: 'joker', fordert: true }, broken: true }); go(t, 'X1'); assert.equal(can(t), 'SK');
});

test('Abrechnung: zehn je angesagtem Stich, Überstiche, zehn davon kosten 100', () => {
  assert.deepEqual(pairs(ende([3, 4, 2, 2], [4, 3, 2, 4])), [51, 61]); assert.deepEqual(pairs(ende([3, 4, 4, 2], [3, 4, 2, 4])), [-70, 62]);
  const r = ende([3, 4, 2, 2], [4, 3, 3, 3], {}, { carry: { sacke: [9, 0], tief: [0, 0] } }); assert.deepEqual(pairs(r), [50 + 2 - 100, 60]); assert.deepEqual(r.carry.sacke, [1, 0]); assert.match(r.lines[2].label.de, /zehn Überstiche/);
  assert.deepEqual(ende([5, 4, 6], [5, 6, 6], {}).points, [50, 42, 60], 'zu dritt jeder für sich'); assert.deepEqual(ende([3, 4, 2, 2], [4, 3, 2, 4], { partner: 'einzeln' }).points, [31, -40, 20, 22]);
});

test('Überstiche anders: je fünf, minus eins, minus zehn, nur plus, gar nicht', () => {
  const x = (sacke, more) => ende([3, 4, 2, 2], [4, 3, 3, 3], { sacke }, more).points[0]; assert.equal(x('minus1'), 48); assert.equal(x('minus10'), 30); assert.equal(x('plus'), 52); assert.equal(x('null'), 50); assert.equal(x('fuenf', { carry: { sacke: [4, 0], tief: [0, 0] } }), 50 + 2 - 50);
});

test('Nil: 100 oder 50, blind doppelt, geplatzte Stiche je nach Regel', () => {
  assert.deepEqual(pairs(ende([0, 4, 4, 3], [0, 4, 5, 4])), [141, 71]); assert.equal(ende([0, 4, 4, 3], [0, 4, 5, 4], { nil: 50 }).points[0], 91); assert.equal(ende([0, 4, 4, 3], [0, 4, 5, 4], {}, { blind: [true, false, false, false] }).points[0], 241);
  const lost = (o) => ende([0, 4, 4, 3], [2, 4, 3, 4], o).points[0]; assert.equal(lost({}), -100 - 40 + 2); assert.equal(lost({ nilstiche: 'partner' }), -100 + 41); assert.equal(lost({ nilstiche: 'nichts' }), -140);
  assert.equal(ende([0, 4, 4, 3], [1, 4, 4, 4], { nilreisst: true }).points[0], -100 - 40 + 1); assert.equal(ende([0, 4, 4, 3], [1, 4, 4, 4], {}).points[0], -100 + 40 + 1);
  assert.equal(ende([0, 4, 4, 3], [0, 4, 5, 4], { nil: 0 }).points[0], 41, 'ohne Nil ist null eine gewöhnliche Zahl');
});

test('Doppeltes Nil: einzeln, 500 oder Sieg', () => {
  const x = (doppelnil) => ende([0, 7, 0, 5], [0, 7, 0, 6], { doppelnil }); assert.equal(x('einzeln').points[0], 200); assert.equal(x('500').points[0], 500); const s = x('sieg'); assert.ok(s.matchOver); assert.equal(s.points[0], 500, 'genug für das Punktziel');
});

test('Zehn für 200, zu viele Stiche, Strafe bei verfehlter Ansage', () => {
  const x = (o, tricks = [6, 1, 5, 1]) => ende([5, 1, 5, 1], tricks, o).points[0]; assert.equal(x({}), 101); assert.equal(x({ zehn: 'mind' }), 201); assert.equal(x({ zehn: 'genau' }), -200); assert.equal(x({ zehn: 'genau' }, [5, 2, 5, 1]), 200); assert.equal(x({ zehn: 'mind' }, [5, 2, 4, 2]), -200);
  const y = (ueber, a) => ende([2, 3, 2, 3], [a, 13 - a - 1, 1, 0], { ueber }).points[0]; assert.equal(y('drei', 6), -40); assert.equal(y('drei', 5), 42); assert.equal(y('doppelt', 7), -40); assert.equal(y('doppelt', 6), 43);
  const z = (fehlt) => ende([4, 3, 4, 2], [3, 4, 3, 3], { fehlt }).points[0]; assert.equal(z('ansage'), -80); assert.equal(z('fehlende'), -20); assert.equal(z('null'), 0);
});

test('Jeder für sich im Paar, genau getroffen, letzter Stich, die ersten sechs', () => {
  assert.equal(ende([4, 3, 2, 3], [3, 4, 3, 3], { jeder: true }).points[0], -40 + 20 + 1); assert.equal(ende([4, 3, 2, 3], [3, 4, 3, 3]).points[0], 60); assert.equal(ende([4, 3, 2, 3], [3, 4, 3, 3], { genau: true }).points[0], 70); assert.deepEqual(pairs(ende([4, 3, 2, 3], [3, 4, 3, 3], { letzter: true })), [70, 61]);
  const b = (n) => ende([4, 3, 2, 3], [3, 4, 3, 3], { bemo: true }, { bemo: [6, 0], lauf: { side: 0, n } }).points[0]; assert.equal(b(6), 120); assert.equal(b(5), 0);
  const t = table({ bemo: true }); t.act(0, 'bemo:6'); assert.equal(t.state.bemo[0], 6); assert.ok(!t.legal(0).some((a) => a.id === 'bemo:9')); t.act(0, 'bid:7'); assert.ok(t.legal(1).some((a) => a.id === 'bemo:9'));
});

test('Boston, erste Runde ohne Ansagen', () => {
  const x = (boston, more) => ende([5, 0, 5, 0], [7, 0, 6, 0], { boston, nil: 0 }, more); assert.equal(x('aus').points[0], 103); assert.equal(x('200').points[0], 200); const s = x('sieg', { totals: [100, 450, 100, 450] }); assert.ok(s.matchOver); assert.equal(s.points[0], 400);
  const t = table({ ersteohne: true }); assert.equal(t.state.phase, 'spiel'); assert.ok(t.state.frei); const r = ende([null, null, null, null], [4, 3, 3, 3], { ersteohne: true }, { frei: true }); assert.deepEqual(pairs(r), [70, 60]); assert.equal(table({ ersteohne: true }, { totals: [70, 60, 70, 60] }).state.frei, true); const second = table({ ersteohne: true }); second.round = 1; second._startRound(); assert.equal(second.state.phase, 'reizen');
});

test('Partie: Punktziel, Schluss im Minus, zweimal verfehlt', () => {
  const run = (options, totals, bids, tricks, carry) => { const t = table(options, { totals, carry }); Object.assign(t.state, { phase: 'ende', turn: null, bids, tricks, hands: [[], [], [], []], last: { winner: 0, cards: [] } }); t._settle(); return t; };
  let t = run({}, [450, 400, 450, 400], [3, 4, 2, 2], [4, 3, 2, 4]); assert.ok(t.over); assert.equal(t.totals[0], 501); assert.ok(!run({ ziel: 1000 }, [450, 400, 450, 400], [3, 4, 2, 2], [4, 3, 2, 4]).over); assert.ok(run({ ziel: 300 }, [250, 200, 250, 200], [3, 4, 2, 2], [4, 3, 2, 4]).over);
  const low = [-150, 0, -150, 0]; assert.ok(!run({}, low, [4, 3, 4, 2], [3, 4, 3, 3]).over); assert.ok(run({ verloren: 200 }, low, [4, 3, 4, 2], [3, 4, 3, 3]).over); assert.ok(!run({ verloren: 500 }, low, [4, 3, 4, 2], [3, 4, 3, 3]).over);
  t = run({ reihe: 2 }, [300, 100, 300, 100], [4, 3, 4, 2], [3, 4, 3, 3], { sacke: [0, 0], tief: [1, 0] }); assert.ok(t.over); assert.deepEqual(t.totals.slice(0, 2), [100 + 52 - 10, 152], 'wer zweimal verfehlt, liegt am Ende hinten'); assert.ok(!run({ reihe: 3 }, [300, 100, 300, 100], [4, 3, 4, 2], [3, 4, 3, 3], { sacke: [0, 0], tief: [1, 0] }).over);
});

test('Foul: Die eigene Ansage gilt als verfehlt, die der anderen als geschafft', () => {
  const t = lage(['H5 C9 S4', 'H9 HK SA', 'S3 C4 D2', 'HT H2 D7']); t.setHelp(0, 'faul'); t.attempt(0, '?S4.0'); assert.ok(t.roundOver); assert.deepEqual(t.result.points, [-60, 60, -60, 60]);
});

test('Erfolge: genau getroffen, Nil, blindes Nil', () => {
  assert.deepEqual(ende([3, 4, 2, 3], [3, 4, 2, 4]).feats, [['genau'], [], ['genau'], []]); assert.deepEqual(ende([0, 4, 4, 3], [0, 4, 5, 4], {}, { blind: [true, false, false, false] }).feats[0], ['nil', 'blind']); assert.equal(ende([0, 4, 4, 3], [1, 4, 4, 4]).feats, undefined);
  let f = ende([5, 4, 1, 4], [5, 3, 2, 3]).feats; assert.deepEqual(f[0], ['viel', 'gesetzt']); assert.deepEqual(f[2], ['gesetzt']); assert.deepEqual(f[1], []); f = ende([5, 4, 1, 3], [4, 4, 1, 4]).feats; assert.deepEqual(f, [[], ['gesetzt'], [], ['gesetzt']], 'fünf angesagt, aber nur vier geholt');
});

test('Gedachte Verteilungen passen zu allem, was der Sitz weiß, auch mit Hausregeln', () => {
  const rng = makeRng(5); const sets = [[4, {}], [4, { karten: 'jokerzweien', reste: 'geber', weitergeben: 'links', stechzwang: true }], [4, { art: 'mirror', karten: 'joker', fordert: true, erster: 'kreuz' }], [4, { niltausch: 2, art: 'suicide' }], [3, { pikerster: true, art: 'whiz' }], [2, {}]];
  for (const [players, options] of sets) for (let seed = 1; seed < 4; seed++) {
    const t = table(options, { players, seed }); let steps = 0;
    while (!t.roundOver) {
      if (t.auto()) { t.runAuto(); continue; } const seat = rng.pick(t.turns());
      if (steps++ % 4 === 0) for (let s = 0; s < players; s++) {
        const x = game.determinize(t.state, s, rng); assert.deepEqual(game.view(x, s), game.view(t.state, s)); const all = (y) => [...y.hands.flat(), ...y.stock, ...y.out.map((o) => o.card), ...(y.offen ? [y.offen] : [])].sort(); assert.deepEqual(all(x), all(t.state));
        x.hands.forEach((h, i) => { assert.equal(h.length, t.state.hands[i].length); if (i === s) return; for (const c of h) { const l = t.state.lim[i][game.group(t.state.rules, c)]; const v = game.height(t.state.rules, c); assert.ok(!l || (v >= l[0] && v <= l[1]), 'hat eine Karte, die er nicht haben kann'); } if (t.state.pik[i] !== null) assert.equal(h.filter((c) => game.group(t.state.rules, c) === 'S').length, t.state.pik[i], 'der Spiegel verrät die Zahl der Pik'); });
      }
      t.act(seat, rng.pick(t.legal(seat)).id);
    }
  }
});

test('KI: rechnet mit denselben Regeln wie das Spiel', () => {
  const rng = makeRng(3); let seen = 0;
  for (let k = 0; k < 60; k++) {
    const options = Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.3 : rng() < 0.5 ? o.default : rng.pick(o.choices).value])); const t = table(options, { players: 2 + (k % 3), seed: k });
    while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } const [s] = t.turns(); const l = t.legal(s); if (t.state.phase === 'spiel') { const w = lab.world(game.determinize(t.state, s, rng), s, game); const g = lab.fresh(w); lab.load(w, g); lab.moves(g); const mine = w.name.filter((_, c) => lab.L[(c / 20) | 0] >> c % 20 & 1).sort(); assert.deepEqual(mine, l.map((a) => a.card).sort()); seen++; } t.act(s, rng.pick(l).id); }
  }
  assert.ok(seen > 500);
});

test('KI: spielt auf allen Stufen erlaubte Züge bis zum Ende, auch blind und mit Tausch', () => {
  for (const [players, options, totals] of [[4, { niltausch: 2, blindansage: 'immer', blindnil: 'immer', nachlegen: true }, [0, 420, 0, 420]], [3, { karten: 'joker', weitergeben: 'links' }], [2, {}], [4, { karten: 'jokerzwei', reste: 'geber', neugeben: 'schwach', art: 'whiz', partner: 'einzeln' }]]) {
    const t = table(options, { players, seed: 7, totals }); const rng = makeRng(3); let steps = 0; while (!t.roundOver) { assert.ok(steps++ < 400, 'hängt'); if (t.auto()) { t.runAuto(); continue; } const [s] = t.turns(); t.act(s, think(t, s, brain, (s % 2) + 1, rng)); } assert.equal(t.result.points.length, players);
  }
});

test('KI: duckt sich beim Nil, rettet das Nil des Partners, nimmt den nötigen Stich', () => {
  const rng = makeRng(1); const ask = (t, level) => think(t, t.turns()[0], brain, level, rng);
  for (const level of [2, 3, 4]) {
    let t = lage(['HT C5', 'HJ H4', 'H9 C4', 'S5 C9'], { bids: [4, 0, 3, 4], count: 11, broken: true, tricks: [3, 0, 4, 4] }); go(t, 'HT'); assert.equal(ask(t, level), 'play:H4.0', `Stufe ${level}: unter der Zehn bleiben`);
    t = lage(['H9 C5', 'H3 C4', 'HA H2', 'S5 C9'], { bids: [0, 4, 6, 3], count: 11, broken: true, tricks: [0, 4, 6, 1] }); go(t, 'H9 H3'); assert.equal(ask(t, level), 'play:HA.0', `Stufe ${level}: das Nil retten`);
    t = lage(['HK C5', 'H3 C4', 'H9 S2', 'C9 S5'], { bids: [3, 5, 3, 2], count: 11, broken: true, tricks: [3, 4, 3, 1] }); go(t, 'HK H3 H9'); assert.equal(ask(t, level), 'play:S5.0', `Stufe ${level}: stechen, der Stich fehlt noch`);
  }
});

Object.assign(lab.PROFI, { ms: 1e9, most: 80, rounds: 60, bids: 60 });   // Profi rechnet hier mit fester Zahl von Verteilungen, nicht nach der Uhr
test('Profi: spielt jede Spielart mit Erlaubtem zu Ende, bewertet nur, was der Sitz sieht, und hält die Zeit ein', () => {
  for (const [players, options] of [[4, {}], [4, { partner: 'einzeln', art: 'whiz' }], [3, { karten: 'joker', stechzwang: true }], [2, {}], [4, { karten: 'jokerzwei', erster: 'kreuz', niltausch: 1, jeder: true }]]) {
    const t = table(options, { players, seed: 9 }); const rng = makeRng(3); let steps = 0; let k = 0;
    while (!t.roundOver) {
      assert.ok(steps++ < 400, 'hängt'); if (t.auto()) { t.runAuto(); continue; }
    const s = t.turns()[0]; if (t.state.phase === 'spiel' && t.legal(s).length > 1 && k++ % 3 === 0) { const [a, b] = [1, 2].map((n) => { const w = lab.world(game.determinize(t.state, s, makeRng(n)), s, game); const g = lab.fresh(w); lab.load(w, g); const m = lab.gauge(g); return JSON.stringify([...lab.CC.slice(0, m), ...lab.CV.slice(0, m)]); }); assert.equal(a, b, 'die Bewertung einer Karte hängt nur an dem, was der Sitz sieht'); }
      t.act(s, think(t, s, brain, 4, rng));
    } assert.equal(t.result.points.length, players);
  }
  const old = { ...lab.PROFI }; Object.assign(lab.PROFI, { ms: 0, most: 1e9, rounds: 1e9, bids: 1e9 }); try { const x = table({}, { seed: 3 }); while (x.auto()) x.runAuto(); const at = performance.now(); think(x, x.turns()[0], brain, 4, makeRng(1), { ms: 60 }); assert.ok(performance.now() - at < 1500, 'die Uhr begrenzt das Rechnen'); } finally { Object.assign(lab.PROFI, old); }
});
test('KI: ein Blatt voller Asse sagt hoch an, ein Blatt ohne hohe Karten spielt Nil', () => {
  const rng = makeRng(2); const bid = (hand, level = 3) => { const t = table({ blindnil: 'nie' }, { seed: 3 }); const want = ids(hand); const rest = t.state.hands.flat().filter((c) => !want.includes(c)); t.state.hands = [want, rest.slice(0, 13), rest.slice(13, 26), rest.slice(26)]; return Number(think(t, 0, brain, level, rng).slice(4)); };
  for (const level of [3, 4]) { assert.ok(bid('SA SK SQ SJ S9 HA HK DA DK CA C4 C3 D3', level) >= 7); assert.equal(bid('S3 H2 H4 H5 H7 D2 D3 D6 D8 C3 C4 C6 C7', level), 0); }
});
