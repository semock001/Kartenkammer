/* Regeln von Katz und Maus: Anlegen, Ablegen, Joker, volle Stapel, Hausregeln, Partner, KI. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, defaultOptions, teamsOf, optionOpen } from '../core/runtime.js';
import { runLesson } from '../tools/lektionen.mjs';
import makeGame from '../packs/games/katz-und-maus/game.js';
import makeBrain from '../packs/games/katz-und-maus/ai.js';

const read = (f) => JSON.parse(readFileSync(new URL(`../packs/games/katz-und-maus/${f}`, import.meta.url)));
const manifest = read('paket.json'); const game = makeGame(kit); const brain = makeBrain(kit);
const newTable = (players = 2, options = {}, seed = 1, rounds = 1) => new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, seed, rounds });
const id = (c) => (c.includes('.') ? c : `${c}.0`); const ids = (text) => text.split(' ').filter(Boolean).map(id);
const faces = (list) => list.map((c) => c.split('.')[0]).join(' ');
/** Lage bauen: je Sitz Hand, Vorrat (oberste zuletzt), Ablagen; mitte: Höhe je Stapel. */
function setup({ hand = [], vorrat = [], ablage = [], mitte = [], stapel = 'C3.1 C4.1 C5.1 C6.1 C7.1 C8.1 C9.1 CT.1 CJ.1 CQ.1' }, options = {}, players = 2) {
  const t = newTable(players, options); const s = t.state; s.turn = 0; s.zug = 1;
  s.hands = Array.from({ length: players }, (_, i) => ids(hand[i] || 'S9.1 ST.1 SJ.1 S9.0 SJ.0')); s.vorrat = Array.from({ length: players }, (_, i) => ids(vorrat[i] || 'D9.1 D8.1 D8.0'));
  s.ablage = s.ablage.map((a, i) => a.map((_, k) => ids(ablage[i]?.[k] || ''))); s.mitte = s.mitte.map((_, k) => Array.from({ length: mitte[k] || 0 }, (_, v) => `D${'A23456789TJQ'[v]}.${k + 5}`)); s.stapel = ids(stapel); return t;
}
const settle = (t) => { while (!t.roundOver && t.auto()) t.runAuto(); };
const can = (t, a) => t.legal(t.state.turn).some((x) => x.id === a); const all = (s) => [...s.hands.flat(), ...s.vorrat.flat(), ...s.ablage.flat(2), ...s.mitte.flat(), ...s.stapel];

test('Geben: 104 Karten, je fünf auf die Hand und 20 in den Vorrat, zu dritt und viert ein Kartenspiel mehr je Person', () => {
  for (const [n, total] of [[2, 104], [3, 156], [4, 208]]) { const { state } = newTable(n, {}, n); assert.equal(new Set(all(state)).size, total); assert.ok(state.hands.every((h) => h.length === 5)); assert.ok(state.vorrat.every((v) => v.length === 20)); }
  const s = newTable(2, { vorrat: 30, hand: 7, joker: 2, ablagen: 5, haufen: 8 }).state; assert.equal(all(s).length, 108); assert.deepEqual([s.hands[1].length, s.vorrat[0].length, s.ablage[0].length, s.mitte.length], [7, 30, 5, 8]);
});

test('Wer die höhere Vorratskarte hat, beginnt. Könige zählen nicht', () => {
  for (let seed = 1; seed < 40; seed++) { const s = newTable(2, {}, seed).state; const v = s.vorrat.map((x) => (kit.rank(x.at(-1)) === 'K' ? 0 : game.val(x.at(-1)))); if (v[0] !== v[1]) assert.equal(s.turn, v[0] > v[1] ? 0 : 1); }
  for (let seed = 1; seed < 10; seed++) { const t = newTable(2, { beginn: 'geber' }, seed); assert.equal(t.state.turn, 1 - t.dealer); }
});

test('Mitte: mit dem Ass anfangen, dann immer um eins höher, die Farbe ist egal', () => {
  const t = setup({ hand: ['HA C2 D4 S9 CQ'], mitte: [3] }); assert.ok(can(t, 'D4.0>m0')); assert.ok(can(t, 'HA.0>m1')); assert.ok(!can(t, 'C2.0>m0')); assert.ok(!can(t, 'S9.0>m1'));
  t.act(0, 'HA.0>m1'); assert.ok(can(t, 'C2.0>m1')); t.act(0, 'C2.0>m1'); assert.equal(t.state.mitte[1].length, 2); assert.equal(t.state.turn, 0, 'anlegen beendet den Zug nicht');
  const a = t.legal(0).find((x) => x.id === 'D4.0>m0'); assert.ok(!a.choose && !a.drag, 'ein Tipp genügt');
});

test('Gleiche Plätze nennt die Liste nur einmal zum Antippen, ziehen darf man überallhin', () => {
  const t = setup({ hand: ['HA C2 D4 S9 CQ'] }); const a = t.legal(0).filter((x) => x.card === 'HA.0' && x.zone[0] === 'm'); assert.deepEqual(a.map((x) => !!x.drag), [false, true, true]);
});

test('Joker: Könige passen überall und müssen erst ausgewählt werden', () => {
  const t = setup({ hand: ['CK S9 SJ ST H9'], mitte: [4, 7] }); const k = t.legal(0).filter((a) => a.card === 'CK.0'); assert.deepEqual(k.filter((a) => a.zone[0] === 'm').map((a) => a.zone).sort(), ['m0', 'm1', 'm2']); assert.ok(k.every((a) => a.choose));
  t.act(0, 'CK.0>m0'); const z = t.view(0).zones.find((x) => x.id === 'm0'); assert.deepEqual(z.cards[0].mark, { rank: '5' });
  const ass = setup({ hand: ['CK S9 SJ ST H9'], mitte: [4, 7] }, { jokerass: true }); assert.ok(!can(ass, 'CK.0>m2')); assert.ok(can(ass, 'CK.0>m1'));
  const none = setup({ hand: ['CK S9 SJ ST H9'], mitte: [4, 12] }, { koenige: false }); assert.ok(can(none, 'CK.0>m1'), 'als König auf die Dame'); assert.ok(!can(none, 'CK.0>m0')); none.act(0, 'CK.0>m1'); assert.equal(none.state.voll, 1, 'erst mit dem König voll');
  const echt = setup({ hand: ['X1 S9 SJ ST H9'], mitte: [4] }, { koenige: false, joker: 1 }); assert.ok(can(echt, 'X1.0>m0'));
});

test('Voller Stapel wird eingemischt', () => {
  const t = setup({ hand: ['CQ S9 SJ ST H9'], mitte: [11, 3] }); const n = t.state.stapel.length; t.act(0, 'CQ.0>m0'); assert.equal(t.state.voll, 0); assert.deepEqual(t.legal(0), []); assert.equal(t.auto().id, 'einmischen'); t.runAuto();
  assert.equal(t.state.mitte[0].length, 0); assert.equal(t.state.stapel.length, n + 12); assert.equal(t.state.turn, 0, 'der Zug geht weiter');
});

test('Vorrat und Ablagen: nur die oberste Karte ist frei', () => {
  const t = setup({ hand: ['S9 SJ ST H9 CJ'], vorrat: ['D9 D5'], ablage: [['H7 H6', 'C5']], mitte: [4] }); assert.ok(can(t, 'D5.0>m0')); assert.ok(can(t, 'C5.0>m0')); assert.ok(!can(t, 'H7.0>m0'));
  t.act(0, 'D5.0>m0'); assert.equal(t.state.vorrat[0].length, 1); assert.ok(can(t, 'H6.0>m0')); t.act(0, 'H6.0>m0'); assert.ok(can(t, 'H7.0>m0')); assert.equal(t.view(0).board.why['D9.0'].de, 'Dafür muss in der Mitte eine 8 liegen');
});

test('Ablegen beendet den Zug, danach füllt der Nächste auf', () => {
  const t = setup({ hand: ['S9 SJ ST H9 CJ', 'D7 D6'] }); t.act(0, 'S9.0>a0.2'); assert.deepEqual(t.state.ablage[0][2], ['S9.0']); assert.equal(t.state.turn, 1); assert.equal(t.state.hands[1].length, 5); assert.ok(!t.legal(1).some((a) => a.zone.startsWith('a0')), 'nicht auf fremde Ablagen');
  assert.deepEqual(t.legal(0), []);
});

test('Beste Ablage zuerst: absteigend, dann gleich, dann frei', () => {
  const t = setup({ hand: ['S9 SJ ST H9 CJ'], ablage: [['CT', 'C9', '', 'C3']] }); assert.deepEqual(game.drops(t.state, 0, 'S9.0'), [0, 1, 2, 3]);
});

test('Leere Hand: sofort fünf neue Karten, mit Hausregel erst im nächsten Zug', () => {
  const t = setup({ hand: ['H5'], mitte: [4] }); t.act(0, 'H5.0>m0'); assert.equal(t.state.hands[0].length, 5); assert.equal(t.state.turn, 0);
  const s = setup({ hand: ['H5'], mitte: [4], vorrat: ['D9 D6'] }, { weiter: false }); s.act(0, 'H5.0>m0'); assert.equal(s.state.hands[0].length, 0); assert.ok(can(s, 'D6.0>m0')); assert.ok(can(s, 'ende')); s.act(0, 'ende'); assert.equal(s.state.turn, 1);
  const aus = setup({ hand: ['H5'], mitte: [4] }, { weiter: false }); aus.act(0, 'H5.0>m0'); assert.equal(aus.auto().id, 'aussetzen'); aus.runAuto(); assert.equal(aus.state.turn, 1);
});

test('Asse und Zweien müssen in die Mitte, bevor der Zug endet', () => {
  const t = setup({ hand: ['HA C2 D9 S9 CQ'] }, { pflicht: 1, ohneablage: true }); assert.deepEqual(t.legal(0).map((a) => a.zone[0]), ['m', 'm', 'm']); assert.equal(t.view(0).board.why['S9.0'].de, 'Erst das Ass in die Mitte legen'); t.act(0, 'HA.0>m0'); assert.ok(can(t, 'S9.0>a0.0'), 'die Zwei darf bleiben'); assert.ok(can(t, 'ende'));
  const z = setup({ hand: ['HA C2 D9 S9 CQ'] }, { pflicht: 2 }); z.act(0, 'HA.0>m0'); assert.ok(!can(z, 'S9.0>a0.0')); z.act(0, 'C2.0>m0'); assert.ok(can(z, 'S9.0>a0.0'));
});

test('Streng ablegen: gleich oder eins niedriger, sonst nur, wenn gar nichts passt', () => {
  const t = setup({ hand: ['S8 S5'], ablage: [['C9', 'C9.1', 'CQ', 'C3']] }, { ablegen: 'folge' }); assert.deepEqual(t.legal(0).map((a) => a.id).sort(), ['S8.0>a0.0', 'S8.0>a0.1']);
  const u = setup({ hand: ['S6 S5'], ablage: [['C9', 'C9.1', 'CQ', 'C3']] }, { ablegen: 'folge' }); assert.equal(u.legal(0).length, 8, 'nichts passt: alles erlaubt');
  const v = setup({ hand: ['S6 CK'], ablage: [['C9', 'C9.1', 'CQ', 'C3']] }, { ablegen: 'folge', jokerablage: true }); assert.equal(v.legal(0).filter((a) => a.zone[0] === 'a').length, 4, 'der König darf nicht, also ist die Sechs frei');
});

test('Joker nicht ablegen, außer man hat nichts anderes', () => {
  assert.ok(!setup({ hand: ['CK S9'] }, { jokerablage: true }).legal(0).some((a) => a.card === 'CK.0' && a.zone[0] === 'a')); assert.ok(can(setup({ hand: ['CK DK'] }, { jokerablage: true }), 'CK.0>a0.0')); assert.ok(can(setup({ hand: ['CK S9'] }), 'CK.0>a0.0'));
});

test('Zug beenden ohne abzulegen', () => { const t = setup({ hand: ['S9 SJ'] }, { ohneablage: true }); t.act(0, 'ende'); assert.equal(t.state.turn, 1); assert.equal(t.state.hands[0].length, 2); assert.ok(!can(setup({}), 'ende')); });

test('Sieg: Vorrat leer, Punkte für die übrigen Karten und fünf für den Sieg', () => {
  const t = setup({ hand: ['S9 SJ'], vorrat: ['D5', 'D9.1 D8.1 D8'], mitte: [4] }); t.act(0, 'D5.0>m0'); assert.ok(t.over); assert.deepEqual(t.result.points, [8, 0]); assert.deepEqual(t.result.winners, [0]);
  const s = setup({ hand: ['S9 SJ'], vorrat: ['D5'], mitte: [4] }, { wertung: 'sieg' }); s.act(0, 'D5.0>m0'); assert.deepEqual(s.result.points, [1, 0]);
  const z = new Table({ game, manifest, players: 2, options: { ...defaultOptions(manifest), ziel: 25 }, seed: 1 }); assert.equal(z.goal, 25);
});

test('Erfolge: Stapel voll gemacht, drei Vorratskarten in einem Zug, Gegner abgehängt', () => {
  const t = setup({ hand: ['CQ S9'], vorrat: ['D7 D6 D5', 'D9.1 D8.1 D8'], mitte: [4, 11] }); t.state.groesse = 5; t.act(0, 'CQ.0>m1'); t.runAuto(); for (const c of ['D5', 'D6', 'D7']) t.act(0, `${c}.0>m0`);
  assert.deepEqual(t.result.feats, [['drei', 'abgehaengt'], []]); t.state.fertige = [3, 0]; assert.ok(!game.result(t.state).feats[0].includes('stapel')); t.state.fertige = [4, 0]; t.state.lauf = [5, 0]; assert.deepEqual(game.result(t.state).feats[0], ['stapel', 'drei', 'fuenf', 'abgehaengt']);
  const s = setup({ hand: ['S9'], vorrat: ['D5', 'D9.1 D8.1'], mitte: [4] }); s.state.groesse = 5; s.act(0, 'D5.0>m0'); assert.equal(s.result.feats, undefined);
});

test('Festgefahren: Die Mitte kommt zurück, hilft auch das nicht, gewinnt der kleinere Vorrat', () => {
  const t = setup({ hand: [' ', ' '], vorrat: ['D9 D8', 'D9.1 D7 D8.1'], mitte: [3], stapel: '' }); t.state.hands = [[], []]; t.runAuto(); t.runAuto(); assert.equal(t.state.mitte.flat().length, 0); assert.equal(all(t.state).length, 8); assert.equal(t.state.hands[0].length, 3, 'aus der Mitte neu gezogen');
  const u = setup({ vorrat: ['D9 D8', 'D9.1 D7 D8.1'], stapel: '' }); u.state.hands = [[], []]; u.runAuto(); u.runAuto(); assert.equal(u.state.grund, 'fest'); assert.deepEqual(u.result.points, [1, 0]);
  const v = setup({ vorrat: ['D9 D8', 'D9.1 D8.1'], stapel: '' }); v.state.hands = [[], []]; v.runAuto(); v.runAuto(); assert.deepEqual(v.result.points, [0, 0]); assert.equal(v.result.winners.length, 2);
});

test('Zu viert: Karten des Partners spielen, gewonnen wird zusammen', () => {
  const lage = { hand: ['S9 SJ'], vorrat: ['D7 D5', '', 'H9 H6'], ablage: [[], [], ['C7']], mitte: [4] };
  const t = setup(lage, {}, 4); assert.deepEqual(teamsOf(manifest, 4, {}), [0, 1, 0, 1]); t.act(0, 'D5.0>m0'); assert.ok(can(t, 'H6.0>m0')); t.act(0, 'H6.0>m0'); assert.ok(can(t, 'C7.0>m0'), 'auch von seiner Ablage'); assert.ok(can(t, 'D7.0>m0'));
  t.act(0, 'D7.0>m0'); assert.equal(t.roundOver, false, 'der Partner hat noch eine Karte'); t.state.vorrat[2] = ['H8.0']; t.act(0, 'H8.0>m0'); assert.deepEqual(t.result.winners, [0, 2]); assert.deepEqual(t.result.points, [11, 0, 11, 0]);
  const nur = setup(lage, { hilfe: 'vorrat' }, 4); nur.act(0, 'D5.0>m0'); nur.act(0, 'H6.0>m0'); assert.ok(!can(nur, 'C7.0>m0'));
  const nichts = setup(lage, { hilfe: 'nichts', sieg: 'einer' }, 4); nichts.act(0, 'D5.0>m0'); assert.ok(!can(nichts, 'H6.0>m0'));
  const einer = setup({ hand: ['S9 SJ'], vorrat: ['D5'], mitte: [4] }, { sieg: 'einer' }, 4); einer.act(0, 'D5.0>m0'); assert.deepEqual(einer.result.winners, [0, 2]);
  const allein = setup(lage, { partner: 'einzeln' }, 4); allein.act(0, 'D5.0>m0'); assert.ok(!can(allein, 'H6.0>m0')); const o = manifest.options.find((x) => x.id === 'hilfe'); assert.ok(!optionOpen(o, { partner: 'einzeln' }));
});

test('Brett: elf Stapel und zwei Vorräte, Ablagen versetzt, nichts Geheimes', () => {
  const t = setup({ hand: ['H2 H3'], ablage: [['CQ CJ CT']] }); const v = t.view(0); const piles = v.zones.filter((z) => /^[amv]/.test(z.id)); assert.equal(piles.length, 13); assert.equal(v.zones.find((z) => z.id === 'a0.0').cards.length, 3); assert.equal(v.zones.find((z) => z.id === 'v1').cards.length, 1); assert.ok(!JSON.stringify(v.zones).includes(t.state.hands[1][0])); assert.ok(v.board.plates[1] && !v.board.plates[0]);
  assert.ok(!t.view(-1).zones.some((z) => z.id.startsWith('h:')));
});

test('Gedachte Verteilungen: Bekanntes bleibt, auch der eigene Vorrat ist unter der ersten Karte unbekannt', () => {
  const rng = makeRng(2); const t = newTable(2, {}, 4); let other = false; for (let i = 0; i < 10; i++) { const d = t.sample(0, rng); assert.deepEqual(d.hands[0], t.state.hands[0]); assert.equal(d.vorrat[0].at(-1), t.state.vorrat[0].at(-1)); assert.equal(new Set(all(d)).size, 104); other ||= faces(d.vorrat[0]) !== faces(t.state.vorrat[0]); } assert.ok(other);
});

test('KI: spielt den Vorrat, baut lange Ketten dorthin und legt dem Gegner nichts hin', () => {
  const rng = makeRng(1); const pick = (t, l) => think(t, 0, brain, l, rng);
  for (const l of [2, 3]) {
    assert.equal(pick(setup({ hand: ['S9 SJ HA'], vorrat: ['D9 D5'], mitte: [4] }), l), 'D5.0>m0');
    const t = setup({ hand: ['C5 C6 CK S9 SJ'], vorrat: ['D9 D8'], mitte: [4] }); for (const want of ['C5.0>m0', 'C6.0>m0', 'CK.0>m0', 'D8.0>m0']) { const a = pick(t, l); assert.equal(a, want); t.act(0, a); }
  }
  let held = 0; for (let i = 0; i < 10; i++) if (pick(setup({ hand: ['C5 SJ SQ S9 ST'], vorrat: ['D9 DQ', 'D9.1 H6'], mitte: [4] }), 3)[0] !== 'C' ) held += 1; assert.equal(held, 10, 'die Fünf würde dem Gegner die Sechs öffnen');
});

test('KI: nur Erlaubtes mit allen Hausregeln, und die Starke gewinnt öfter', () => {
  const rng = makeRng(8); let won = 0; const sets = [{ vorrat: 10 }, { vorrat: 10, koenige: false, ablegen: 'folge' }, { vorrat: 5, joker: 2, jokerablage: true, jokerass: true, pflicht: 2, weiter: false }, { vorrat: 10, haufen: 8, ablagen: 3, ohneablage: true }];
  for (let g = 0; g < 40; g++) { const t = newTable(g % 8 === 7 ? 4 : 2, sets[g % 4], 50 + (g >> 1)); const strong = (s) => (s + g) % 2 === 0; let n = 0; while (!t.over && n++ < 5000) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const a = think(t, s, brain, strong(s) ? 3 : 1, rng); assert.ok(t.legal(s).some((x) => x.id === a)); t.act(s, a); } assert.ok(t.over); if (t.result.winners.every(strong)) won += 1; }
  assert.ok(won >= 26, `${won} von 40`);
});

/* Stufe 4 mit fester Zahl gedachter Verteilungen, damit nichts an der Rechenzeit hängt. */
test('Profi: spielt den Vorrat frei, öffnet dem Gegner nichts und lässt keine fertige Kette liegen', () => {
  const profi = makeBrain(kit, { welten: 80, zeit: 1e6 }); const rng = makeRng(1); const pick = (t) => think(t, 0, profi, 4, rng, { ms: 1e6 });
  const t = setup({ hand: ['C5 C6 CK S9 SJ'], vorrat: ['D9 D8'], mitte: [4] }); for (const want of ['C5.0>m0', 'C6.0>m0', 'CK.0>m0', 'D8.0>m0']) { const a = pick(t); assert.equal(a, want); t.act(0, a); }
  const whole = (x) => { const used = new Set([...x.state.hands.flat(), ...x.state.vorrat.flat(), ...x.state.ablage.flat(2)]); x.state.stapel = kit.shuffle([0, 1].flatMap((k) => ['C', 'S', 'H', 'D'].flatMap((c) => [...'A23456789TJQK'].map((r) => `${c}${r}.${k}`))).filter((c) => !used.has(c)), makeRng(4)); return x; };   // sonst fast nur Kreuz im Stapel
  for (let i = 0; i < 5; i++) assert.notEqual(pick(whole(setup({ hand: ['C5 SJ SQ S9 S3'], vorrat: ['D9 D2 S2', 'D9.1 D3 H6'], mitte: [4] })))[0], 'C', 'die Fünf würde dem Gegner die Sechs öffnen');
  assert.equal(pick(setup({ hand: ['C9 ST'], vorrat: ['D9 S3 S4 S5 S6 DJ', 'D8 C2 C3 C4 C5 H5'], ablage: [['S2', 'S8', '', ''], ['H4', '', '', '']], mitte: [9, 1] })), 'ST.0>m0', 'mit der Zehn passt der Bube vom Vorrat');
});
test('Profi: gültige Züge mit allen Hausregeln, auch zu dritt und zu viert', () => {
  const quick = makeBrain(kit, { welten: 3, zeit: 1e6 }); const rng = makeRng(8); const sets = [{ vorrat: 5 }, { vorrat: 5, koenige: false, ablegen: 'folge' }, { vorrat: 5, joker: 2, jokerablage: true, jokerass: true, pflicht: 2, weiter: false }, { vorrat: 5, haufen: 8, ablagen: 3, ohneablage: true }, { vorrat: 5, hilfe: 'vorrat', sieg: 'einer' }];
  sets.forEach((o, g) => { const t = newTable([2, 3, 2, 4, 4][g], o, 70 + g); let n = 0; while (!t.over && n++ < 5000) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const a = think(t, s, quick, 4, rng, { ms: 1e6 }); assert.ok(t.legal(s).some((x) => x.id === a)); t.act(s, a); } assert.ok(t.over, JSON.stringify(o)); });
});

test('Lektionen laufen durch', () => { for (const l of read('lektionen.json').lessons) assert.deepEqual(runLesson({ game, manifest, brain }, l), []); });
