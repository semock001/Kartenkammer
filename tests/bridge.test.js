/* Bridge: Reizung, Dummy, alle Wertungen, Hausregeln, Bietsystem und KI. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, defaultOptions, validateManifest, checkLessons } from '../core/runtime.js';
import { runLesson } from '../tools/lektionen.mjs';
import makeGame from '../packs/games/bridge/game.js';
import makeBrain from '../packs/games/bridge/ai.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../packs/games/bridge/${name}`, import.meta.url)));
const manifest = read('paket.json'); const game = makeGame(kit); const brain = makeBrain(kit); const ctx = { rng: makeRng(1), emit() {} };
const newTable = (options = {}, seed = 1, dealer = 0) => new Table({ game, manifest, players: 4, options: { ...defaultOptions(manifest), ...options }, seed, dealer });
/** „AK3.Q72.J94.T865“ in der Reihenfolge Pik, Coeur, Karo, Treff. */
const hand = (text) => text.split('.').flatMap((l, i) => [...l].map((r) => `${'SHDC'[i]}${r}.0`));
/** Tisch mit festen Blättern. Fehlende Blätter werden aus dem Rest gefüllt. */
function deal(hands, options = {}, dealer = 0) {
  const t = newTable({ durch: 'null', ...options }, 1, dealer); const given = hands.map((h) => (h ? hand(h) : null)); const rest = kit.buildDeck(manifest.deck).filter((c) => !given.flat().includes(c)); t.state.hands = [0, 1, 2, 3].map((i) => given[i] || rest.splice(0, 13)); t.state.hcp = t.state.hands.map((h) => game.look(h).hcp); return t;
}
const bidAll = (t, calls) => { for (const c of calls.split(' ')) t.act(t.turns()[0], `ruf:${c}`); return t; };
const ids = (t, seat = t.turns()[0]) => t.legal(seat).map((a) => a.id);
const auto = (t) => { while (t.auto()) t.runAuto(); };
/** Spielt zu Ende, ohne nachzudenken: immer die erste erlaubte Karte. */
const finish = (t) => { let n = 0; while (!t.roundOver) { assert.ok(n++ < 300); if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; t.act(s, t.legal(s).find((a) => a.card).id); } return t; };
/** Setzt ein Ergebnis: made Stiche für die Seite des Alleinspielers. */
function scored(contract, made, { options = {}, vul, match, nr = 1, sum } = {}) {
  const t = newTable({ honneurs: false, ...options }); const s = t.state; Object.assign(s, { phase: 'ende', contract: { x: 0, seat: 0, ...contract }, nr }); s.tricks = [0, 0, 0, 0]; s.tricks[s.contract.seat] = made; s.tricks[(s.contract.seat + 1) % 4] = 13 - made; if (vul) s.vul = vul; if (match) Object.assign(s.match, match); if (sum) s.sum = sum; return game.result(s);
}
const make = (text) => ({ level: +text[0], strain: 'CDHSN'.indexOf(text[1]), x: text.length - 2 });

test('Paket ist gültig, vier Lektionen laufen durch', () => {
  assert.deepEqual(validateManifest(manifest), []); const file = read('lektionen.json'); assert.deepEqual(checkLessons(file), []); assert.equal(file.lessons.length, 4);
  for (const l of file.lessons) { assert.deepEqual(runLesson({ game, manifest, brain }, l), []); for (const s of l.steps) for (const x of [s.say, s.ask, s.free, s.end, ...Object.values(s.no || {}), ...(s.answers || []).map((a) => a.say)]) if (x) for (const k of ['de', 'en']) assert.ok(x[k].length <= 170, `${l.id}: ${x[k]}`); }
});

test('Geben und Rangfolge der Gebote', () => {
  const t = newTable({}, 3, 2); assert.deepEqual(t.state.hands.map((h) => h.length), [13, 13, 13, 13]); assert.equal(new Set(t.state.hands.flat()).size, 52); assert.deepEqual(t.turns(), [2], 'der Geber beginnt');
  assert.equal(ids(t).length, 36, 'Passe und 35 Gebote'); bidAll(t, '1S'); assert.ok(!ids(t).includes('ruf:1H') && ids(t).includes('ruf:1N') && ids(t).includes('ruf:2C')); assert.ok(ids(t).includes('ruf:X') && !ids(t).includes('ruf:XX'));
  bidAll(t, 'P'); assert.ok(!ids(t).includes('ruf:X'), 'den eigenen Partner kontriert man nicht'); bidAll(t, 'P X'); assert.ok(ids(t).includes('ruf:XX') && !ids(t).includes('ruf:X')); bidAll(t, 'XX'); assert.ok(!ids(t).includes('ruf:X')); bidAll(t, '2C'); assert.ok(ids(t).includes('ruf:X'), 'ein neues Gebot löscht das Kontra');
  assert.equal(t.view(t.turns()[0]).log.cells.length, 6); const row = ids(t); assert.ok(row.includes('ruf:7N')); bidAll(t, '7N'); assert.deepEqual(ids(t), ['ruf:P', 'ruf:X'].filter((x) => ids(t).includes(x)));
});

test('Alleinspieler ist, wer die Farbe auf seiner Seite zuerst genannt hat', () => {
  assert.deepEqual(game.settled('1H P 2H P 4H P P P'.split(' '), 0), { level: 4, strain: 2, x: 0, seat: 0 }); assert.deepEqual(game.settled('1C 1S P 2S X P P XX P P P'.split(' '), 3), { level: 2, strain: 3, x: 2, seat: 0 }); assert.equal(game.settled(['P', 'P', 'P', 'P'], 0), null); assert.equal(game.settled('1C 1H 2H 3C P P P'.split(' '), 0).seat, 3, 'die Farbe der Gegner zählt nicht mit');
  const t = bidAll(newTable({}, 1, 0), '1H P 2H P 4H P P P'); assert.equal(t.state.phase, 'spiel'); assert.deepEqual(t.turns(), [1], 'links vom Alleinspieler wird ausgespielt'); assert.equal(t.view(1).facts[0].value.de, 'Coeur');
});

test('Dummy: erst nach dem Ausspiel offen, der Alleinspieler legt für ihn, bedienen ist Pflicht', () => {
  const t = deal(['AKQ32.A32.A32.32', 'J.KQJ54.K54.KJ54', 'T987.T9.QJT.AQT9', null]); bidAll(t, '1S P 3S P 4S P P P'); assert.ok(t.view(0).zones[2].cards.every((c) => c.face === null)); t.act(1, 'karte:HK.0');
  const v = t.view(3); assert.ok(v.zones[2].open && v.zones[2].cards.every((c) => c.face)); assert.ok(v.zones[0].cards.every((c) => c.face === null)); assert.deepEqual(t.turns(), [0]); assert.deepEqual(ids(t), ['karte:HT.0', 'karte:H9.0']); assert.deepEqual(t.view(0).why['S7.0'], { de: 'Coeur muss bedient werden', en: 'You must follow hearts' }); assert.ok(t.view(0).seats[2].on);
  t.act(0, 'karte:H9.0'); assert.deepEqual(t.turns(), [3]);
});

test('Als Dummy beide Hände übernehmen: fragen, ja oder nein, wieder abgeben, gemerkt für die Partie', () => {
  const t = bidAll(newTable({}, 1, 2), '1H P 4H P P P'); const s = t.state; assert.equal(s.contract.seat, 2); assert.ok(ids(t, 0).includes('uebernehmen')); assert.equal(t.view(0).idle, true);
  t.act(0, 'uebernehmen'); assert.deepEqual(t.turns(), [2]); assert.deepEqual(ids(t), ['ja', 'nein']); assert.equal(think(t, 2, brain, 2), 'ja', 'die KI ist einverstanden'); t.act(2, 'nein'); assert.ok(!s.fuer); t.act(0, 'uebernehmen'); t.act(2, 'ja'); assert.ok(s.fuer);
  assert.ok(t.view(0).zones[2].cards.every((c) => c.face), 'jetzt sieht er das Blatt des Alleinspielers'); assert.ok(t.view(1).zones[2].cards.every((c) => c.face === null)); t.act(3, t.legal(3)[0].id); assert.deepEqual(t.turns(), [0]); while (t.state.turn !== 2) t.act(t.turns()[0], t.legal(t.turns()[0])[0].id); assert.deepEqual(t.turns(), [0], 'er legt auch für den Alleinspieler');
  assert.ok(s.match.fuer[0]); t.act(0, 'abgeben'); assert.deepEqual(t.turns(), [2]); assert.ok(!s.match.fuer[0]); assert.ok(!ids(bidAll(newTable({ dummy: 'zusehen' }, 1, 2), '1H P 4H P P P'), 0).length, 'nur zusehen');
});

/* ---------------------------------------------------------------- Wertung */
const points = (text, made, vul) => { const c = make(text); return game.count(c, made, vul).points * (made >= 6 + c.level ? 1 : -1); };
test('Turnierwertung: erfüllte Kontrakte', () => {
  for (const [c, made, no, yes] of [['1C', 7, 70, 70], ['1N', 7, 90, 90], ['1N', 9, 150, 150], ['2S', 8, 110, 110], ['3H', 10, 170, 170], ['4D', 10, 130, 130], ['3N', 9, 400, 600], ['3N', 10, 430, 630], ['4H', 10, 420, 620], ['4S', 12, 480, 680], ['5C', 11, 400, 600], ['6D', 12, 920, 1370], ['6S', 12, 980, 1430], ['6N', 13, 1020, 1470], ['7C', 13, 1440, 2140], ['7H', 13, 1510, 2210], ['7N', 13, 1520, 2220]]) { assert.equal(points(c, made, false), no, `${c} ${made}`); assert.equal(points(c, made, true), yes, `${c} ${made} in Gefahr`); }
});
test('Turnierwertung: Kontra und Rekontra mit Überstichen', () => {
  for (const [c, made, no, yes] of [['1CX', 7, 140, 140], ['1CX', 8, 240, 340], ['2CX', 8, 180, 180], ['2DX', 9, 280, 380], ['2SX', 8, 470, 670], ['1NX', 7, 180, 180], ['3NX', 11, 750, 1150], ['4SX', 10, 590, 790], ['1CXX', 7, 230, 230], ['1NXX', 7, 560, 760], ['1NXX', 8, 760, 1160], ['2CXX', 8, 560, 760], ['4HXX', 11, 1080, 1480], ['6SX', 12, 1210, 1660], ['7NXX', 13, 2280, 2980]]) { assert.equal(points(c, made, false), no, `${c} ${made}`); assert.equal(points(c, made, true), yes, `${c} ${made} in Gefahr`); }
});
test('Turnierwertung: Faller', () => {
  const down = (x, vul) => [1, 2, 3, 4, 5, 13].map((n) => game.penalty(n, x, vul));
  assert.deepEqual(down(0, false), [50, 100, 150, 200, 250, 650]); assert.deepEqual(down(0, true), [100, 200, 300, 400, 500, 1300]); assert.deepEqual(down(1, false), [100, 300, 500, 800, 1100, 3500]); assert.deepEqual(down(1, true), [200, 500, 800, 1100, 1400, 3800]); assert.deepEqual(down(2, false), [200, 600, 1000, 1600, 2200, 7000]); assert.deepEqual(down(2, true), [400, 1000, 1600, 2200, 2800, 7600]);
  const r = scored(make('4SX'), 8, { vul: [true, false] }); assert.deepEqual(r.points, [0, 500, 0, 500]); assert.deepEqual(r.winners, [1, 3]); assert.equal(r.title.de, '{s0}: 4 Pik im Kontra, 2 Faller');
});
test('Gefahr: Turnierplan, immer, nie, Chicago, Cavendish und Rubber', () => {
  const m = { north: 0, games: [0, 0] }; const text = (o, nr, dealer = 0, match = m) => game.danger({ wertung: 'turnier', gefahr: 'plan', ...o }, match, nr, dealer).map(Number).join('');
  assert.deepEqual(Array.from({ length: 16 }, (_, i) => text({}, i + 1)), ['00', '10', '01', '11', '10', '01', '11', '00', '01', '11', '00', '10', '11', '00', '10', '01']); assert.equal(text({}, 17), '00'); assert.equal(text({}, 2, 0, { north: 1, games: [0, 0] }), '01', 'Nord ist, wer zuerst gab'); assert.equal(text({ gefahr: 'immer' }, 1), '11'); assert.equal(text({ gefahr: 'nie' }, 4), '00');
  assert.deepEqual([1, 2, 3, 4].map((n) => text({ wertung: 'chicago' }, n, n - 1)), ['00', '01', '10', '11'], 'Seite des Gebers'); assert.deepEqual([2, 3].map((n) => text({ wertung: 'chicago', chicagogefahr: 'gegner' }, n, n - 1)), ['10', '01']); assert.equal(text({ wertung: 'rubber' }, 5, 0, { north: 0, games: [1, 0] }), '10');
});
test('Rubber: unter dem Strich sammeln, Vollspiel löscht Angefangenes, Prämie am Ende', () => {
  const options = { wertung: 'rubber' }; let r = scored(make('2S'), 9, { options }); assert.deepEqual(r.points, [90, 0, 90, 0], '60 unter dem Strich, 30 Überstich'); assert.deepEqual(r.carry.below, [60, 0]); assert.ok(!r.matchOver);
  r = scored(make('1N'), 7, { options, match: { below: [60, 80] } }); assert.deepEqual(r.carry.below, [0, 0], '60 und 40 sind ein Vollspiel, auch die 80 der Gegner sind weg'); assert.deepEqual(r.carry.games, [1, 0]); assert.equal(r.points[0], 40); assert.match(r.notes[0].de, /früheren Teilkontrakt/);
  r = scored(make('4H'), 10, { options, match: { games: [1, 0] } }); assert.ok(r.matchOver); assert.equal(r.points[0], 120 + 700); r = scored(make('4H'), 10, { options, match: { games: [1, 1] } }); assert.equal(r.points[0], 120 + 500); r = scored(make('6S'), 12, { options, vul: [true, false], match: { games: [1, 0] } }); assert.equal(r.points[0], 180 + 750 + 700);
  r = scored(make('2HX'), 9, { options }); assert.equal(r.points[0], 120 + 100 + 50, 'im Kontra zählen 2 Coeur unter dem Strich 120'); assert.deepEqual(r.carry.games, [1, 0]); assert.equal(scored(make('3N'), 7, { options, vul: [true, false] }).points[1], 200);
});
test('Chicago: vier Austeilungen, auf Wunsch gesammelte Teilkontrakte', () => {
  const options = { wertung: 'chicago' }; assert.equal(scored(make('2S'), 8, { options }).points[0], 110); assert.ok(!scored(make('2S'), 8, { options, nr: 3 }).matchOver); assert.ok(scored(make('2S'), 8, { options, nr: 4 }).matchOver); assert.ok(!scored(make('2S'), 8, { options: { ...options, chicagos: 2 }, nr: 4 }).matchOver);
  const teil = { ...options, teil: true }; let r = scored(make('2S'), 8, { options: teil }); assert.equal(r.points[0], 60); assert.deepEqual(r.carry.below, [60, 0]); r = scored(make('1N'), 7, { options: teil, nr: 2, match: { below: [60, 0] } }); assert.equal(r.points[0], 340); r = scored(make('1N'), 7, { options: teil, nr: 2, vul: [true, false], match: { below: [60, 0] } }); assert.equal(r.points[0], 540);
  r = scored(make('2S'), 8, { options: teil, nr: 4 }); assert.equal(r.points[0], 160, 'in der letzten Austeilung 100 für den Teilkontrakt'); assert.deepEqual(r.carry.below, [0, 0]);
});
test('Honneurs nur bei Rubber und Chicago', () => {
  const h = (text) => [hand(text), [], [], []]; assert.deepEqual(game.honours(h('AKQJ.2.3.4'), 3), { seat: 0, value: 100, n: 4 }); assert.equal(game.honours(h('AKQJT.2.3.4'), 3).value, 150); assert.equal(game.honours(h('AKQ.2.3.4'), 3), null); assert.equal(game.honours(h('A.A.A.A'), 4).value, 150); assert.equal(game.honours(h('A.A.A.K'), 4), null);
  for (const [options, extra] of [[{ wertung: 'rubber' }, 100], [{ wertung: 'rubber', honneurs: false }, 0], [{ wertung: 'chicago' }, 100], [{ wertung: 'turnier' }, 0]]) { const t = deal(['KQJT32.2.432.432', null, null, null], options); Object.assign(t.state, { phase: 'ende', contract: { ...make('2S'), seat: 0 }, tricks: [8, 5, 0, 0] }); const base = { rubber: 60, chicago: 110, turnier: 110 }[options.wertung]; assert.equal(game.result(t.state).points[0], base + extra, JSON.stringify(options)); }
});
test('IMP mit Ausgleich: Vergleich mit dem, was die Punkte erwarten lassen', () => {
  assert.deepEqual([20, 25, 30, 33, 40].map((p) => game.parOf(p, false)), [0, 300, 490, 900, 1300]); assert.deepEqual([24, 26, 33].map((p) => game.parOf(p, true)), [290, 520, 1350]); assert.deepEqual([10, 20, 120, 420, 600, 4000, -430].map(game.imps), [0, 1, 3, 9, 12, 24, -10]);
  const t = deal(['AKQ32.A32.A32.32', null, 'T987.K9.QJT.AQT9', null], { wertung: 'imp' }); Object.assign(t.state, { phase: 'ende', contract: { ...make('4S'), seat: 0 }, tricks: [11, 2, 0, 0] }); const sum = t.state.hcp[0] + t.state.hcp[2]; assert.equal(sum, 29); assert.deepEqual(game.result(t.state).points.map((x) => x + 0), [0, 0, 0, 0], '450 gegen erwartete 460'); t.state.tricks = [9, 4, 0, 0]; assert.deepEqual(game.result(t.state).points, [0, 11, 0, 11], 'minus 50 statt 460');
});

/* ---------------------------------------------------------------- Hausregeln */
test('Alle passen: neu geben, null Punkte oder Goulash', () => {
  let t = bidAll(newTable({ durch: 'null' }), 'P P P P'); assert.ok(t.roundOver); assert.deepEqual(t.result.points, [0, 0, 0, 0]); assert.equal(t.result.title.de, 'Durchgepasst');
  t = newTable({ durch: 'neu' }); const old = t.state.hands.map((h) => h.join()); bidAll(t, 'P P P P'); assert.equal(t.auto().id, 'neu'); auto(t); assert.notDeepEqual(t.state.hands.map((h) => h.join()), old); assert.deepEqual(t.turns(), [0], 'derselbe Geber'); assert.equal(t.state.calls.length, 0);
  let wild = 0; let calm = 0; for (let seed = 1; seed < 40; seed++) for (const durch of ['neu', 'goulash']) { t = bidAll(newTable({ durch }, seed), 'P P P P'); auto(t); assert.equal(new Set(t.state.hands.flat()).size, 52); const long = Math.max(...t.state.hands.flatMap((h) => game.look(h).len)); if (durch === 'goulash') wild += long; else calm += long; } assert.ok(wild > calm + 8, `Goulash gibt längere Farben: ${wild} gegen ${calm}`);
});
test('Blatt ohne Bild wird neu gegeben', () => {
  let found = 0; for (let seed = 1; seed < 400 && found < 2; seed++) { const t = newTable({ nullblatt: true }, seed); if (t.state.phase !== 'neu') continue; found++; const { seat } = t.state.why; assert.equal(t.state.hcp[seat], 0); assert.match(t.view(seat).prompt.de, /^Du hast keinen/); auto(t); assert.ok(t.state.hcp.every((p) => p > 0)); } assert.ok(found, 'kam nicht vor'); assert.equal(newTable({}, 1).state.phase, 'ansage');
});
test('Kontra abschalten, Erklärungen abschalten, Punkte zeigen', () => {
  const t = bidAll(newTable({ kontra: false }), '1S'); assert.ok(!ids(t).includes('ruf:X')); assert.ok(t.legal(1)[0].info); assert.equal(bidAll(newTable({ hilfe: false }), '1S').legal(1)[0].info, undefined);
  const tags = (o, seat) => newTable(o).view(seat).seats.map((s) => s.badges.some((b) => /Punkt/.test(b.text.de))); assert.deepEqual(tags({}, 0), [true, false, false, false]); assert.deepEqual(tags({ punkte: 'alle' }, 0), [true, true, true, true]); assert.deepEqual(tags({ punkte: 'keine' }, 0), [false, false, false, false]);
});
test('Minibridge: die stärkere Seite spielt, der Stärkere sieht den Dummy und wählt', () => {
  let seen = 0; for (let seed = 1; seed < 60; seed++) {
    const t = newTable({ mini: true }, seed, seed % 4); const s = t.state; const sum = [s.hcp[0] + s.hcp[2], s.hcp[1] + s.hcp[3]]; if (sum[0] === sum[1]) { assert.equal(s.why.id, 'gleich'); auto(t); seen++; continue; }
    const who = s.contract.seat; assert.equal(who % 2, sum[0] > sum[1] ? 0 : 1); assert.ok(s.hcp[who] >= s.hcp[(who + 2) % 4]); assert.deepEqual(t.turns(), [who]); assert.ok(t.view(who).zones[(who + 2) % 4].cards.every((c) => c.face)); assert.equal(t.legal(who).length, 20); assert.equal(t.view(who).box.rows.length, 4);
    const x = game.determinize(s, who, makeRng(seed)); assert.deepEqual(x.hands.map((h) => game.look(h).hcp), s.hcp, 'gedachte Blätter halten die genannten Punkte ein');
  } assert.ok(seen, '20 zu 20 kam vor');
  const t = newTable({ mini: true }, 2); auto(t); const who = t.turns()[0]; t.act(who, 'kontrakt:bD'); assert.deepEqual([t.state.contract.level, t.state.contract.strain], [5, 1]); assert.deepEqual(t.turns(), [(who + 1) % 4]); assert.deepEqual(['aC', 'bN', 'bS', 'cH', 'dN', '3S'].map((a) => game.parse(a).level), [1, 3, 4, 6, 7, 3]); const g = newTable({ mini: true, stufe: 'genau' }, 2); auto(g); assert.equal(g.legal(g.turns()[0]).length, 35);
});
test('Sichere Stiche werden abgekürzt', () => {
  const lage = (kurz) => { const t = deal(['AKQJT98765432...', '.AKQJT98765432..', null, null], { kurz }); bidAll(t, '7S P P P'); t.act(1, 'karte:HA.0'); let n = 0; while (!t.roundOver && n < 200) { n++; if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, t.legal(s)[0].id); } } return [t.state.log.length, t.result.points[0]]; }; assert.deepEqual(lage(true), [4, 1510]); assert.deepEqual(lage(false), [52, 1510]);
});
test('Siegel: Vollspiel als Alleinspieler, gereizter Schlemm, geschlagener Kontrakt im Kontra', () => {
  const end = (hands, calls, options) => finish(bidAll(deal(hands, options), calls)).result.feats || [[], [], [], []];
  const spades = ['AKQJT98765432...', null, null, null]; assert.deepEqual(end(spades, '7S P P P'), [['vollspiel', 'schlemm', 'genau'], [], ['schlemm'], []], 'ein Schlemm ist auch ein Vollspiel, der Partner hat mitgereizt');
  assert.deepEqual(end(spades, '4S P P P'), [['vollspiel'], [], [], []], 'nicht gereizt ist kein Schlemm'); assert.deepEqual(end(spades, '2S P P P'), [[], [], [], []]);
  const down = [null, 'AKQJT98765432...', null, null]; assert.deepEqual(end(down, '7N X P P P'), [[], ['kontra', 'abwehr'], [], ['kontra', 'abwehr']]); assert.deepEqual(end(down, '7N P P P'), [[], ['abwehr'], [], ['abwehr']], 'ohne Kontra ein Siegel weniger');
  assert.deepEqual(manifest.feats.map((f) => f.id).sort(), ['abwehr', 'genau', 'kontra', 'schlemm', 'vollspiel']);
});
test('Zahl der Austeilungen beendet die Partie, der Geber wandert', () => {
  const t = newTable({ austeilungen: 4, durch: 'null' }, 1, 2); const dealers = []; for (let i = 0; i < 4; i++) { dealers.push(t.state.dealer); assert.equal(t.view(0).round.de, `Austeilung ${i + 1} von 4`); bidAll(t, 'P P P P'); assert.equal(t.over, i === 3); if (i < 3) t.nextRound(); } assert.deepEqual(dealers, [2, 3, 0, 1]);
});
test('Spielhilfe Foul: Der Partner muss einmal passen, eine falsche Karte kostet einen Stich', () => {
  const t = newTable({}, 1, 0); t.setHelp(1, 'faul'); bidAll(t, '2S'); assert.ok(t.view(1).tries.some((a) => a.id === '!ruf:1C' && a.cell)); t.attempt(1, '!ruf:1C'); bidAll(t, 'P P'); assert.deepEqual(ids(t), ['ruf:P']); assert.deepEqual(t.turns(), [3]);
  const u = deal(['AKQ32.A32.A32.32', 'J.KQJ54.K54.KJ54', 'T987.T9.QJT.AQT9', null]); u.setHelp(0, 'faul'); bidAll(u, '1S P 3S P 4S P P P'); u.act(1, 'karte:HK.0'); const before = game.tricksOf; assert.equal(typeof before, 'function'); u.act(0, 'karte:H9.0'); u.act(3, u.legal(3)[0].id); u.attempt(0, '?SA.0'); assert.deepEqual(u.state.strafe, [1, 0]); finish(u); const made = game.tricksOf(u.state, 0) + (u.state.rest?.team === 0 ? u.state.rest.n : 0); assert.match(u.result.notes.map((n) => n.de).join(), /Falsche Karte/); assert.match(u.result.title.de, new RegExp(made - 1 >= 10 ? `mit ${made - 1} Stichen` : 'Faller'));
});

/* ---------------------------------------------------------------- Bietsystem */
/** Was bietet das System mit diesem Blatt nach dieser Reizung? */
const says = (text, calls = '', options = {}) => { const list = calls.split(' ').filter(Boolean); const dealer = (4 - (list.length % 4)) % 4; const state = { calls: list, dealer, opt: { kontra: true, stark: options.zweier === 'stark', transfer: !!options.transfer } }; return game.pick(game.read(state), hand(text)); };
const means = (calls, options = {}) => { const list = calls.split(' '); return game.read({ calls: list, dealer: 0, opt: { kontra: true, stark: options.zweier === 'stark', transfer: !!options.transfer } }).sense.at(-1); };
test('System: Eröffnungen', () => {
  for (const [text, want] of [['AQJ74.K8.A62.853', '1S'], ['K8.AQJ74.A62.853', '1H'], ['KQ7.A84.KQ62.K53', '1N'], ['AQ7.AK4.KQ62.KJ3', '2C'], ['AQ7.AK4.KQ62.Q53', '2N'], ['K874.A3.KQ72.J53', '1D'], ['K87.A3.J72.KQ853', '1C'], ['KQJ984.82.965.73', '2S'], ['4.KQJ9742.865.73', '3H'], ['K874.73.Q72.J532', 'P'], ['AKQ987.AKQ4.A2.3', '2C'], ['Q874.KJ73.A72.J5', 'P']]) assert.equal(says(text), want, text);
  assert.equal(says('KQJ984.82.965.73', '', { zweier: 'stark' }), 'P'); assert.equal(says('AKQ984.AKQ.965.K', '', { zweier: 'stark' }), '2C'); assert.equal(says('AKQ94.AK2.965.K2', '', { zweier: 'stark' }), '2S');
});
test('System: Antworten, Stayman, Transfer, Assfrage', () => {
  for (const [text, calls, want] of [['K95.Q743.KQ54.72', '1S P', '3S'], ['K95.7432.K542.72', '1S P', '2S'], ['K954.AQ32.K542.7', '1S P', '4S'], ['2.7432.J542.Q732', '1S P', 'P'], ['Q2.K732.K542.732', '1S P', '1N'], ['K7.QJ85.A743.962', '1N P', '2C'], ['K7.Q85.A743.J962', '1N P', '3N'], ['QJT74.85.743.962', '1N P', '2S'], ['K7.QT5.9743.K962', '1N P', '2N'], ['K7.QJ85.A743.962', '1N P 2C P 2H P', '4H'], ['K7.QJ85.A743.962', '1N P 2C P 2S P', '3N'], ['8743.95.J84.9632', '2C P', '2D'], ['AQJ74.K8.A62.853', '1S P 3S P', '4S'], ['AQJ74.K8.Q62.853', '1S P 2S P', 'P'], ['AQJ74.K8.A62.853', '1S P 2S P', '3S'], ['AKJ742.A8.AK62.8', '1S P 3S P', '4N'], ['K965.A743.KQ54.2', '1S P 3S P 4N P', '5D']]) assert.equal(says(text, calls), want, `${calls}: ${text}`);
  assert.equal(says('QJT74.85.743.962', '1N P', { transfer: true }), '2H'); assert.equal(says('AQ4.AK72.K85.J83', '1N P 2H P', { transfer: true }), '2S'); assert.equal(means('1N P 2C').ask, 'stayman'); assert.equal(means('1N P 2H', { transfer: true }).ask, 'transfer');
});
test('System: Gegenreizung und beide Arten von Kontra', () => {
  for (const [text, calls, want] of [['KQ74.3.AJ52.K863', '1H', 'X'], ['AQJ74.83.A62.853', '1H', '1S'], ['KJ4.AQ3.KJ52.K63', '1H', '1N'], ['7532.83.AQ62.853', '1H', 'P'], ['9532.83.AQ62.853', '1H X P', '1S'], ['A8532.3.AQ62.853', '1H X P', '4S'], ['82.KQT94.K53.862', '1H X P', 'P']]) assert.equal(says(text, calls), want, `${calls}: ${text}`);
  assert.equal(means('1H X').force, 1, 'früh ist es eine Bitte'); assert.match(means('1N X').art.de, /Strafkontra/); assert.match(means('1S P 4S X').art.de, /Strafkontra|Auskunft/);
});
test('Jedes Gebot hat eine Erklärung, und die KI hält, was sie verspricht', () => {
  assert.equal(game.sense(means('1S')).de, '12 bis 21 Punkte und mindestens fünf Pik.'); assert.equal(game.sense(means('1N')).en, '15 to 17 points and an evenly spread hand.'); assert.match(game.explain({ calls: [], dealer: 0, turn: 0, opt: { kontra: true } }, 0, 'ruf:1S').de, /^das zeigt 12 bis 21/);
  let calls = 0; let off = 0; for (let seed = 1; seed < 160; seed++) {
    const t = newTable({ durch: 'null' }, seed, seed % 4); const { state } = t; while (state.phase === 'ansage') { const s = state.turn; const c = game.pick(game.read(state), state.hands[s]); const a = t.legal(s).find((x) => x.id === `ruf:${c}`); assert.ok(a, `${c} nach ${state.calls}`); assert.ok(a.info.de.length > 5 && a.info.en.length > 5); t.act(s, a.id); const m = game.read(state).sense.at(-1); const h = game.look(state.hands[s]); calls++; if (c !== 'P' && !m.odd && [0, 1, 2, 3].some((k) => h.len[k] < m.min[k])) off++; } }
  assert.ok(off / calls < 0.02, `${off} von ${calls} Geboten halten die Länge nicht ein`);
});
test('Reizung der KI: Vollspiele mit 25 Punkten, kaum Unsinn', () => {
  let games = 0; let strong = 0; let bad = 0; const n = 500; for (let seed = 1; seed <= n; seed++) { const t = newTable({ durch: 'null' }, seed, seed % 4); const { state } = t; const h = state.hands.map(game.look); while (state.phase === 'ansage') t.act(state.turn, `ruf:${game.pick(game.read(state), state.hands[state.turn])}`); const c = state.contract; const best = Math.max(h[0].hcp + h[2].hcp, h[1].hcp + h[3].hcp); const full = c && game.trickPoints({ ...c, x: 0 }) >= 100; if (best >= 27) { strong++; if (full) games++; } if (full && !c.x && h[c.seat].hcp + h[(c.seat + 2) % 4].hcp < 19) bad++; }
  assert.ok(games / strong > 0.9, `${games} von ${strong} starken Blättern im Vollspiel`); assert.ok(bad / n < 0.03, `${bad} Vollspiele ohne Punkte`);
});

/* ---------------------------------------------------------------- Wissen und KI */
test('Gedachte Verteilungen passen zu allem, was der Sitz weiß', () => {
  const rng = makeRng(5); for (let seed = 1; seed < 14; seed++) {
    const t = newTable({ punkte: seed % 3 ? 'eigene' : 'alle', mini: seed % 5 === 0 }, seed); let steps = 0; while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0];
      if (steps++ % 4 === 0) for (let i = 0; i < 4; i++) { const x = game.determinize(t.state, i, rng); assert.deepEqual(game.view(x, i), game.view(t.state, i)); assert.deepEqual(game.legal(x, i), game.legal(t.state, i)); assert.deepEqual(x.hands.flat().sort(), t.state.hands.flat().sort()); const none = game.voids(t.state); x.hands.forEach((h, k) => { if (k !== i) for (const c of h) assert.ok(!none[k][c[0]] || t.state.hands[k].includes(c)); }); }
      const l = t.legal(s); t.act(s, (l.find((a) => a.id === 'ruf:P' && rng() < 0.7) || rng.pick(l)).id); }
  }
});
test('KI: spielt auf allen Stufen und mit Hausregeln erlaubte Züge bis zum Ende', () => {
  for (const [options, seed] of [[{ austeilungen: 1 }, 7], [{ mini: true, austeilungen: 1 }, 5], [{ wertung: 'rubber', transfer: true, zweier: 'stark' }, 11]]) { const t = newTable(options, seed); const rng = makeRng(3); let n = 0; while (!t.roundOver) { assert.ok(n++ < 200, 'hängt'); if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const id = think(t, s, brain, (s % 3) + 1, rng); assert.ok(ids(t, s).includes(id)); t.act(s, id); } assert.equal(t.result.points.length, 4); }
});
/** Endspiel: Hände, Kontrakt, wer ausspielt. */
function ending(hands, contract, turn, done = 0) {
  const t = newTable(); const s = t.state; Object.assign(s, { phase: 'spiel', contract: { x: 0, seat: 0, ...make(contract) }, open: true, hands: hands.map(hand), turn, trick: [], calls: [], tricks: [done, 0, 0, 0] }); const used = new Set(s.hands.flat()); const rest = kit.buildDeck(manifest.deck).filter((c) => !used.has(c)); const by = {}; for (const c of rest) (by[c[0]] ||= []).push(c); const pile = Object.values(by).flat(); s.log = pile.map((card, i) => ({ seat: i % 4, card })).slice(0, 52 - used.size); return t;
}
test('KI: sticht mit der höchsten Karte, macht den Schnitt und trumpft', () => {
  const rng = makeRng(1);
  let t = ending(['A2...', 'K...A', '54...', 'QJ...'], '1N', 0, 6); for (const level of [2, 3, 4]) assert.equal(think(t, 0, brain, level, rng), 'karte:SA.0', 'ein Stich fehlt noch');
  t = ending(['43...', 'K5...', 'AQ...', 'JT...'], '3N', 0, 7); t.act(0, 'karte:S3.0'); t.act(1, 'karte:S5.0'); for (const level of [3, 4]) assert.equal(think(t, 0, brain, level, rng), 'karte:SQ.0', 'nur der Schnitt bringt zwei Stiche');
  t = ending(['.2.A3.', '.K.K4.', '.3.65.', '.A.Q7.'], '4C', 1); t.state.contract.strain = 2; t.act(1, 'karte:DK.0'); assert.deepEqual(ids(t, 0), ['karte:D6.0', 'karte:D5.0']);
});
test('Profi: reizt und spielt Erlaubtes zu Ende, blufft nicht, bietet den Schlemm und hält die Zeit ein', (c) => {
  const lab = brain._lab; const old = { ...lab.PROFI }; c.after(() => Object.assign(lab.PROFI, old)); Object.assign(lab.PROFI, { ms: 1e9, most: 24 }); const rng = makeRng(3);
  for (const [options, seed] of [[{ austeilungen: 1 }, 7], [{ wertung: 'rubber', transfer: true, zweier: 'stark' }, 11], [{ mini: true, austeilungen: 1 }, 5]]) { const t = newTable(options, seed); let n = 0; while (!t.roundOver) { assert.ok(n++ < 200, 'hängt'); if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const id = think(t, s, brain, 4, rng, { ms: 60 }); assert.ok(ids(t, s).includes(id)); t.act(s, id); } assert.equal(t.result.points.length, 4); }
  Object.assign(lab.PROFI, { most: 80 }); const says = (text, calls, seat) => { const t = deal([0, 1, 2, 3].map((i) => (i === seat ? text : null)), {}, 0); t.state.calls = calls.split(' ').filter(Boolean); t.state.turn = seat; return think(t, seat, brain, 4, makeRng(5)); };
  assert.equal(says('J953.QT87.A.T754', '1S P 1N', 3), 'ruf:P', 'mit sieben Punkten über 1 Ohne Trumpf hat niemand etwas zu suchen'); assert.equal(says('KQT.AQ3.KQ92.A87', '2N P', 2), 'ruf:6N', '40 Punkte zusammen gehören in den Schlemm');
  Object.assign(lab.PROFI, { ms: 0, most: 1e9 }); const t = newTable({}, 3); const at = performance.now(); think(t, t.turns()[0], brain, 4, rng, { ms: 60 }); assert.ok(performance.now() - at < 1500, 'die Uhr begrenzt das Rechnen');
});
test('KI: gutes Ausspiel gegen Ohne Trumpf und Farbe', () => {
  const lead = (text, calls) => { const t = deal([null, null, null, text], {}, 2); const list = calls.split(' '); t.state.calls = list; t.state.contract = game.settled(list, 2); t.state.phase = 'spiel'; t.state.turn = 3; return think(t, 3, brain, 2, makeRng(2)); };
  assert.equal(lead('K3.QJT94.854.J62', '1N P 3N P P P'), 'karte:HQ.0', 'höchste einer Folge aus der langen Farbe'); assert.equal(lead('KQJ4.854.8532.62', '1H P 3H P 4H P P P'), 'karte:SK.0');
});
