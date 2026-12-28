/* Regeln von Whist und seinen Verwandten: Geben, Trumpf, Abrechnung, Rubber, Bid Whist, Minnesota, Norwegisch, Knockout, Deutsch, jede Hausregel, gedachte Verteilungen, KI, Lektionen. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, defaultOptions, playerCounts, usualPlayers, validateManifest, checkLessons } from '../core/runtime.js';
import makeGame from '../packs/games/whist/game.js';
import makeBrain from '../packs/games/whist/ai.js';

const read = (f) => JSON.parse(readFileSync(new URL(`../packs/games/whist/${f}`, import.meta.url)));
const manifest = read('paket.json'); const game = makeGame(kit); const brain = makeBrain(kit); const lab = brain._lab;
for (const l of [2, 3]) Object.assign(lab.SKILL[l], { rounds: 1200, ms: 1e6, deals: 120, bidMs: 1e6 });   // feste Zahl von Durchgängen: Auch auf einem vollen Rechner kommt dasselbe heraus
const table = (options = {}, { players = 4, seed = 1, dealer = players - 1, carry } = {}) => new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, seed, dealer, carry });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.0`); const short = (list) => list.map((a) => (a.card || a.id).replace('.0', '')).join(' ');
const can = (t) => short(t.legal(t.turns()[0])); const act = (t, ...list) => list.forEach((id) => t.act(t.turns()[0], id));
const go = (t, text) => { for (const c of ids(text)) t.act(t.turns()[0], `play:${c}`); while (!t.roundOver && t.auto()) t.runAuto(); };
/** Mitten im Spiel mit festen Blättern. */
function lage(hands, { options = {}, trump = 'H', tief = false, turn = 0, players = hands.length, ...rest } = {}) { const t = table(options, { players }); Object.assign(t.state, { phase: 'spiel', hands: hands.map(ids), mode: { trump, tief, ass: true }, turn, queue: [], rest: [], offen: null, bids: hands.map(() => null), ...rest }); return t; }
/** Fertige Runde: Stiche je Sitz, dazu was der Zustand sonst braucht. */
function ende(tricks, options = {}, more = {}) { const t = table(options, { players: tricks.length }); Object.assign(t.state, { phase: 'ende', tricks, turn: null, hands: tricks.map(() => []), played: tricks.map(() => []), mode: { trump: 'H', tief: false, ass: true }, ...more }); return game.result(t.state); }
/** Spielt eine Runde mit zufälligen Zügen zu Ende. */
const finish = (t, rng = makeRng(3)) => { while (!t.roundOver) { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, rng.pick(t.legal(s)).id); } } return t.result; };

test('Manifest: Die Spielart legt fest, wie viele mitspielen', () => {
  assert.deepEqual(validateManifest(manifest), []); assert.deepEqual(playerCounts(manifest), [2, 3, 4, 5, 6, 7]); assert.equal(usualPlayers(manifest), 4);
  for (const [art, counts] of [['klassisch', [4]], ['bid', [4]], ['minnesota', [4]], ['norwegisch', [4]], ['knockout', [2, 3, 4, 5, 6, 7]], ['deutsch', [2]]]) assert.deepEqual(playerCounts(manifest, { art }), counts); assert.equal(usualPlayers(manifest, { art: 'deutsch' }), 2);
  assert.equal(table({}, { players: 2 }).state.art, 'deutsch', 'passt die Zahl nicht, gilt die übliche Spielart dafür'); assert.equal(table({ art: 'deutsch' }, { players: 5 }).state.art, 'knockout'); assert.equal(table({ art: 'deutsch' }).state.art, 'klassisch');
});

test('Klassisch: 13 Karten, die letzte des Gebers macht Trumpf und liegt offen bis nach dem ersten Stich', () => {
  const t = table(); const { state } = t; assert.deepEqual(state.hands.map((h) => h.length), [13, 13, 13, 13]); assert.equal(new Set(state.hands.flat()).size, 52); assert.equal(state.offen.seat, 3); assert.ok(state.hands[3].includes(state.offen.card)); assert.equal(state.mode.trump, state.offen.card[0]); assert.equal(state.turn, 0); assert.equal(t.view(1).zones.find((z) => z.id === 'letzte').cards[0].face, state.offen.card.slice(0, 2));
  for (let k = 0; k < 4; k++) act(t, t.legal(t.turns()[0])[0].id); t.runAuto(); assert.equal(t.view(1).zones.some((z) => z.id === 'letzte'), false); assert.deepEqual(t.view(0).round, { de: 'Runde 1, bis 5 Punkte', en: 'Round 1, to 5 points' });
});

test('Trumpf bestimmen: der Reihe nach, mit und ohne trumpflose Runde, gezogen, ohne', () => {
  const list = (trumpf, n) => { const t = table({ trumpf, ziel: 10 }); const out = []; for (let r = 0; r < n; r++) { out.push(t.state.mode.trump); finish(t); t.totals.fill(0); t.nextRound(); } return out; };
  assert.deepEqual(list('reihum', 5), ['H', 'C', 'D', 'S', 'H']); assert.deepEqual(list('reihumohne', 6), ['H', 'C', 'D', 'S', null, 'H']); assert.deepEqual(list('ohne', 2), [null, null]); assert.ok(new Set(Array.from({ length: 30 }, (_, seed) => table({ trumpf: 'ziehen' }, { seed }).state.mode.trump)).size === 4); assert.equal(table({ trumpf: 'ziehen' }).state.offen, null);
});

test('Bedienen, trumpfen, abwerfen, der höchste Trumpf gewinnt', () => {
  const t = lage(['SA C2', 'S3 D9', 'H2 C9', 'H4 DK']); go(t, 'SA'); assert.equal(can(t), 'S3'); assert.match(t.view(1).why['D9.0'].de, /Pik bedienen/); go(t, 'S3'); assert.equal(can(t), 'H2 C9'); go(t, 'H2 H4'); assert.equal(t.state.tricks[3], 1); assert.equal(t.state.turn, 3, 'der Gewinner spielt aus'); assert.equal(t.view(0).lastTrick.winner, 3);
});

test('Abrechnung klassisch: ein Punkt je Stich über sechs, Ende beim Punktziel', () => {
  assert.deepEqual(ende([5, 2, 4, 2]).points, [3, 0, 3, 0]); assert.deepEqual(ende([1, 6, 2, 4]).points, [0, 4, 0, 4]); assert.deepEqual(ende([7, 0, 6, 0]).points, [7, 0, 7, 0]);
  for (const ziel of [5, 7, 9, 10]) { const t = table({ ziel }); assert.equal(t.goal, ziel); t.totals = [ziel - 1, 0, ziel - 1, 0]; Object.assign(t.state, { phase: 'ende', tricks: [7, 0, 0, 6] }); assert.equal(game.result(t.state).points[0], 1); }
  const r = ende([7, 0, 6, 0]); assert.deepEqual(r.feats[0], ['neun', 'schlem', 'elf', 'selbst']); assert.deepEqual(r.feats[2], ['neun', 'schlem', 'elf', 'selbst']); assert.deepEqual(ende([5, 2, 4, 2]).feats, [['neun'], [], ['neun'], []]); assert.equal(ende([5, 3, 3, 2]).feats, undefined);
});

test('Honneurs: drei bringen zwei Punkte, vier bringen vier, nach alter Regel nicht kurz vor dem Ziel', () => {
  const played = (a, b, c = '', d = '') => [a, b, c, d].map(ids); const h = { honneurs: 'ja' };
  assert.deepEqual(ende([4, 3, 4, 2], h, { played: played('HA HK', 'HJ', 'HQ') }).points, [4, 0, 4, 0]); assert.deepEqual(ende([4, 3, 4, 2], h, { played: played('HA', 'HK HQ', '', 'HJ') }).points, [2, 2, 2, 2]); assert.deepEqual(ende([4, 3, 4, 2], h, { played: played('HA HK HQ', 'S2', 'HJ') }).points, [6, 0, 6, 0]); assert.deepEqual(ende([4, 3, 4, 2], h, { played: played('HA HK', 'HQ HJ') }).points, [2, 0, 2, 0]);
  assert.deepEqual(ende([4, 3, 4, 2], {}, { played: played('HA HK', 'HJ', 'HQ') }).points, [2, 0, 2, 0], 'voreingestellt zählen sie nicht'); assert.deepEqual(ende([4, 3, 4, 2], h, { played: played('HA HK HQ', '', 'HJ'), mode: { trump: null, tief: false, ass: true } }).points, [2, 0, 2, 0], 'ohne Trumpf keine Honneurs');
  const near = { played: played('HA', 'HK HQ', '', 'HJ'), sum: [0, 4, 0, 4] }; assert.deepEqual(ende([4, 3, 4, 2], { honneurs: 'grenze' }, near).points, [2, 0, 2, 0]); assert.deepEqual(ende([4, 3, 4, 2], h, near).points, [2, 2, 2, 2]);
  assert.deepEqual(ende([4, 3, 4, 2], h, { ...near, sum: [3, 4, 3, 4] }).points, [2, 0, 2, 0], 'Stiche zählen zuerst: Das andere Paar war schon fertig');
});

test('Rubber: zwei Spiele, dreifach, doppelt oder einfach, zwei Punkte für den Rubber', () => {
  const o = { rubber: true }; let r = ende([7, 0, 6, 0], o); assert.deepEqual(r.points, [3, 0, 3, 0]); assert.equal(r.matchOver, false); assert.deepEqual(r.carry, { spiel: [0, 0], spiele: [1, 0] });
  r = ende([5, 2, 4, 2], o); assert.deepEqual(r.points, [0, 0, 0, 0]); assert.deepEqual(r.carry, { spiel: [3, 0], spiele: [0, 0] }); assert.deepEqual(r.winners, [0, 2]);
  assert.deepEqual(ende([5, 2, 4, 2], o, { spiel: [3, 2] }).points, [2, 0, 2, 0]); assert.deepEqual(ende([5, 2, 4, 2], o, { spiel: [3, 3] }).points, [1, 0, 1, 0]); r = ende([5, 2, 4, 2], o, { spiel: [3, 3], spiele: [1, 1] }); assert.deepEqual(r.points, [3, 0, 3, 0]); assert.equal(r.matchOver, true);
  const t = table(o); t.totals.fill(0); finish(t); assert.equal(t.over, false); const { spiel } = t.result.carry; t.nextRound(); assert.deepEqual(t.state.spiel, spiel); assert.equal(t.view(0).facts.find((f) => f.label.de === 'Spiele').value, `${t.state.spiele[0]} : ${t.state.spiele[1]}`);
});

test('Foul: Die andere Seite bekommt drei Punkte, beim Knockout scheidet man aus', () => {
  const foul = (o, players = 4) => { const t = table(o, { players }); t.state.phase = 'spiel'; t.state.turn = 0; if (o.art === 'bid') Object.assign(t.state, { bid: { level: 4, kind: 'h', seat: 1 } }); if (!t.state.mode.trump && o.art === 'knockout') t.state.mode.trump = 'H'; game.foul(t.state, 0); return game.result(t.state); };
  assert.deepEqual(foul({}).points, [0, 3, 0, 3]); assert.deepEqual(foul({ art: 'minnesota' }).points, [0, 3, 0, 3]); assert.deepEqual(foul({ art: 'norwegisch' }).points, [0, 12, 0, 12]); assert.deepEqual(foul({ art: 'bid' }).points, [0, 4, 0, 4]); assert.deepEqual(foul({ art: 'deutsch' }, 2).points, [0, 3]); const k = foul({ art: 'knockout' }, 3); assert.deepEqual(k.points, [0, 1, 1]); assert.deepEqual(k.carry.lebt, [false, true, true]);
});

/* ------------------------------------------------------------ Bid Whist */
const bid = (options = {}, more = {}) => table({ art: 'bid', ...options }, more);
test('Bid Whist: zwölf Karten und eine Blinde, mit und ohne Joker', () => {
  for (const [bidblatt, rest, all] of [['joker', 6, 54], ['ohne', 4, 52]]) { const { state } = bid({ bidblatt }); assert.deepEqual(state.hands.map((h) => h.length), [12, 12, 12, 12]); assert.equal(state.rest.length, rest); assert.equal(new Set([...state.hands.flat(), ...state.rest]).size, all); }
});

test('Gebote: Zahl, dann ohne Trumpf, hoch und tief gleich viel oder tief höher, kleinstes Gebot', () => {
  let t = bid(); assert.equal(t.legal(0).length, 16); act(t, 'bid:3h'); assert.equal(t.legal(1).some((a) => a.id === 'bid:3t'), false); assert.ok(t.legal(1).some((a) => a.id === 'bid:3n')); const no = game.tempting(t.state, 1); assert.deepEqual(no.map((a) => a.id), ['bid:3h', 'bid:3t']); assert.match(no[0].why.de, /mehr bieten als 3 hoch/); act(t, 'bid:3n'); assert.equal(t.legal(2)[1].id, 'bid:4h');
  t = bid({ rang: 'tief' }); act(t, 'bid:3h'); assert.ok(t.legal(1).some((a) => a.id === 'bid:3t')); act(t, 'bid:3t'); assert.equal(t.legal(2)[1].id, 'bid:3n'); t = bid({ mindestgebot: 4 }); assert.equal(t.legal(0)[1].id, 'bid:4h'); assert.equal(t.view(0).box.rows.length, 4); t = bid(); act(t, 'bid:7n'); assert.equal(t.state.phase, 'trumpf', 'höher geht es nicht, also endet das Bieten');
});

test('Passen alle: Der Geber muss bieten, oder es wird neu gegeben', () => {
  let t = bid(); act(t, 'passen', 'passen', 'passen'); assert.equal(t.legal(3).some((a) => a.id === 'passen'), false); assert.match(t.view(3).prompt.de, /musst bieten/); t = bid({ gebermuss: false }); act(t, 'passen', 'passen', 'passen', 'passen'); assert.equal(t.state.phase, 'bieten'); assert.equal(t.state.dealer, 0); assert.deepEqual(t.turns(), [1]);
});

test('Blinde aufnehmen, Trumpf nennen, weglegen, das zählt als erster Stich', () => {
  const t = bid({ kitzeigen: true }); const kitty = t.state.rest.slice(); act(t, 'bid:4h', 'passen', 'passen', 'passen'); assert.equal(can(t), 'trumpf:C trumpf:S trumpf:H trumpf:D'); assert.equal(t.state.hands[0].length, 18); assert.deepEqual(t.view(2).zones.find((z) => z.id === 'blinde').cards.map((c) => c.face), kitty.map((c) => c.slice(0, 2))); act(t, 'trumpf:S'); assert.equal(t.state.phase, 'ablegen');
  const six = t.state.hands[0].slice(0, 6); for (const c of six) act(t, `wahl:${c}`); assert.equal(t.legal(0).length, 7, 'nur noch abwählen oder fertig'); act(t, 'weg'); assert.equal(t.state.hands[0].length, 12); assert.deepEqual(t.state.rest.slice().sort(), six.slice().sort()); assert.equal(t.state.turn, 0); assert.equal(t.view(0).meters[0].value, 1);
  const n = bid(); act(n, 'bid:3n', 'passen', 'passen', 'passen'); assert.equal(can(n), 'richtung:hoch richtung:tief'); assert.equal(n.view(1).zones.some((z) => z.id === 'blinde'), false); act(n, 'richtung:tief'); assert.deepEqual(n.state.mode, { trump: null, tief: true, ass: true });
});

test('Reihenfolge: Joker, tief mit gutem und schlechtem Ass, wertlose Joker ohne Trumpf', () => {
  const up = (mode, text) => { const l = ids(text); for (let i = 1; i < l.length; i++) assert.ok(game.beats(mode, l[i - 1], l[i]), `${l[i - 1]} schlägt ${l[i]}`); }; up({ trump: 'S', tief: false, ass: true }, 'X1 X2 SA SK S2'); up({ trump: 'S', tief: true, ass: true }, 'X1 X2 SA S2 S3 SQ SK'); up({ trump: 'S', tief: true, ass: false }, 'X1 X2 S2 S3 SK SA'); assert.equal(game.beats({ trump: null, tief: false, ass: true }, 'X1.0', 'D2.0'), false); assert.ok(game.beats({ trump: null, tief: false, ass: true }, 'D2.0', 'X1.0'));
  const t = lage(['X1 C2', 'D3 S9', 'C9 DA', 'D4 S2'], { trump: null, options: { art: 'bid' }, bid: { level: 3, kind: 'n', seat: 0 }, vor: 0 }); go(t, 'X1'); assert.equal(can(t), 'D3 S9', 'auf einen wertlosen Joker darf alles folgen'); go(t, 'D3'); assert.equal(can(t), 'DA', 'die erste andere Karte bestimmt die Farbe'); go(t, 'DA D4'); assert.equal(t.state.tricks[2], 1);
  assert.equal(bid({ ass: false }).state.rules.ass, false); const s = bid({ ass: false }); act(s, 'bid:3t', 'passen', 'passen', 'passen', 'trumpf:H'); assert.deepEqual(s.state.mode, { trump: 'H', tief: true, ass: false });
});

test('Abrechnung Bid Whist: geschafft, verfehlt, ohne Trumpf doppelt, alle Stiche, Ende', () => {
  const run = (tricks, level, kind, o = {}, more = {}) => ende(tricks, { art: 'bid', ...o }, { bid: { level, kind, seat: 0 }, vor: 0, ...more }); assert.deepEqual(run([5, 1, 4, 2], 4, 'h').points, [4, 0, 4, 0]); assert.deepEqual(run([5, 2, 3, 2], 4, 'h').points, [-4, 0, -4, 0]); assert.deepEqual(run([5, 2, 3, 2], 4, 'h').winners, [1, 3]);
  assert.deepEqual(run([5, 1, 4, 2], 4, 'n').points, [8, 0, 8, 0]); assert.deepEqual(run([5, 1, 4, 2], 4, 'n', { ohnewert: 'einfach' }).points, [4, 0, 4, 0]); assert.deepEqual(run([4, 2, 3, 3], 3, 'n').points, [-6, 0, -6, 0]);
  const all = [7, 0, 5, 0]; assert.deepEqual(run(all, 5, 'h').points, [7, 0, 7, 0]); assert.deepEqual(run(all, 5, 'h', { alle: 'doppelt' }).points, [14, 0, 14, 0]); let r = run(all, 5, 'h', { alle: 'sieg', zielbid: 21 }, { sum: [2, 11, 2, 11] }); assert.equal(r.points[0], 19, 'die Partie ist gewonnen'); assert.equal(r.matchOver, true); assert.deepEqual(r.feats[0], ['neun', 'schlem', 'elf', 'selbst']); assert.deepEqual(r.feats[2], ['neun', 'schlem', 'elf']);
  assert.equal(run([5, 1, 4, 2], 4, 'h', { zielbid: 5 }, { sum: [1, 0, 1, 0] }).matchOver, true); assert.equal(run([5, 1, 4, 2], 4, 'h', {}, { sum: [1, 0, 1, 0] }).matchOver, false); r = run([5, 2, 3, 2], 4, 'h', {}, { sum: [-3, 0, -3, 0] }); assert.equal(r.matchOver, true, 'minus sieben ist verloren'); assert.equal(run([5, 2, 3, 2], 4, 'h', { minusende: false }, { sum: [-3, 0, -3, 0] }).matchOver, false);
});

/* ------------------------------------------------------------ Minnesota und Norwegisch */
test('Minnesota: verdeckt wählen, reihum aufdecken, rechts vom Ansager beginnt', () => {
  const t = table({ art: 'minnesota' }); assert.equal(t.state.mode.trump, null); assert.deepEqual(t.turns(), [0, 1, 2, 3]); t.act(2, 'hoch'); assert.deepEqual(t.turns(), [0, 1, 3]); assert.equal(JSON.stringify(t.view(0)).includes('called high'), false); t.act(0, 'tief'); t.act(3, 'hoch'); t.act(1, 'tief'); assert.equal(t.state.phase, 'zeigen'); while (t.state.phase === 'zeigen') t.runAuto(); assert.equal(t.state.grand, 2); assert.equal(t.state.turn, 1); assert.equal(t.state.bids[3], null, 'danach muss niemand mehr aufdecken');
  const l = table({ art: 'minnesota' }); for (const i of [0, 1, 2, 3]) l.act(i, 'tief'); while (l.state.phase === 'zeigen') l.runAuto(); assert.equal(l.state.tief, true); assert.equal(l.state.turn, 0);
});

test('Abrechnung Minnesota und Norwegisch: hoch, gegen die Ansage, tief', () => {
  const run = (art, tricks, more, o = {}) => ende(tricks, { art, ...o }, more).points; const high = { grand: 0 }; const low = { tief: true };
  assert.deepEqual(run('minnesota', [5, 2, 4, 2], high), [3, 0, 3, 0]); assert.deepEqual(run('minnesota', [2, 4, 3, 4], high), [0, 4, 0, 4]); assert.deepEqual(run('minnesota', [2, 4, 3, 4], high, { gegenwert: 'einfach' }), [0, 2, 0, 2]); assert.deepEqual(run('minnesota', [2, 4, 3, 4], low), [2, 0, 2, 0]);
  assert.deepEqual(run('norwegisch', [5, 2, 4, 2], high), [12, 0, 12, 0]); assert.deepEqual(run('norwegisch', [2, 4, 3, 4], high), [0, 16, 0, 16]); assert.deepEqual(run('norwegisch', [2, 4, 3, 4], low), [4, 0, 4, 0]);
  assert.equal(ende([5, 2, 4, 2], { art: 'minnesota', zielminnesota: 7 }, { ...high, sum: [4, 0, 4, 0] }).matchOver, true); assert.equal(ende([5, 2, 4, 2], { art: 'minnesota' }, { ...high, sum: [4, 0, 4, 0] }).matchOver, false); assert.equal(ende([5, 2, 4, 2], { art: 'norwegisch', zielnorwegen: 25 }, { ...high, sum: [13, 0, 13, 0] }).matchOver, true); assert.equal(ende([5, 2, 4, 2], { art: 'norwegisch' }, { ...high, sum: [13, 0, 13, 0] }).matchOver, false);
});

test('Norwegisch: reihum ansagen, hoch gilt sofort, passen alle, wird tief gespielt', () => {
  const t = table({ art: 'norwegisch' }); act(t, 'passen', 'hoch'); assert.equal(t.state.grand, 1); assert.equal(t.state.turn, 0); const l = table({ art: 'norwegisch' }); act(l, 'passen', 'passen', 'passen', 'passen'); assert.equal(l.state.tief, true); assert.equal(l.state.turn, 0);
});

/* ------------------------------------------------------------ Knockout */
const ko = (k, more = {}, options = {}) => table({ art: 'knockout', ...options }, { players: 4, dealer: 0, carry: { lebt: [true, true, true, true], hund: [false, false, false, false], gnade: [false, false, false, false], waehler: 1, k, ...more } });
test('Knockout: jede Runde eine Karte weniger, erst aufgedeckter Trumpf, dann wählt der Beste', () => {
  for (const knockkarten of [5, 6, 7]) assert.equal(table({ art: 'knockout', knockkarten }, { players: 7 }).state.hands[0].length, knockkarten); const t = table({ art: 'knockout' }, { players: 3 }); assert.equal(t.state.mode.trump, t.state.up[0]); assert.equal(t.view(0).zones.find((z) => z.id === 'trumpf').count, 52 - 21); finish(t); const { waehler } = t.result.carry; assert.equal(t.state.tricks[waehler], Math.max(...t.state.tricks)); if (!t.over) { t.nextRound(); assert.equal(t.state.k, 6); assert.equal(t.state.phase, 'trumpf'); assert.deepEqual(t.turns(), [waehler]); act(t, 'trumpf:D'); assert.equal(t.state.mode.trump, 'D'); assert.equal(t.state.turn, waehler); }
  const a = ko(5, {}, { knocktrumpf: 'aufdecken' }); assert.equal(a.state.phase, 'spiel'); assert.equal(a.state.mode.trump, a.state.up[0]);
});

test('Knockout: Wer keinen Stich hat, bekommt einmal eine Gnadenkarte oder scheidet aus', () => {
  const run = (gnade, tricks, more = {}) => ende(tricks, { art: 'knockout', gnade }, { nextW: 0, k: 5, ...more }); let r = run('erster', [3, 0, 2, 0]); assert.deepEqual(r.carry.lebt, [true, true, true, true]); assert.deepEqual(r.carry.hund, [false, true, false, true]); assert.deepEqual(r.points, [1, 0, 1, 0]); assert.equal(r.carry.k, 4);
  r = run('erster', [3, 0, 2, 0], { gnade: [false, false, true, false] }); assert.deepEqual(r.carry.lebt, [true, false, true, false], 'die Gnade ist schon vergeben'); r = run('jeder', [3, 0, 2, 0], { gnade: [false, true, true, false] }); assert.deepEqual(r.carry.lebt, [true, false, true, true]); assert.deepEqual(r.carry.hund, [false, false, false, true]); assert.deepEqual(run('nie', [3, 0, 2, 0]).carry.lebt, [true, false, true, false]);
  r = run('nie', [5, 0, 0, 0]); assert.equal(r.matchOver, true); assert.deepEqual(r.winners, [0]); assert.deepEqual(r.points, [10, 0, 0, 0]); assert.deepEqual(r.feats[0], ['ko']);
});

test('Gnadenkarte: eine einzige Karte, warten bis zum letzten Stich', () => {
  const t = ko(3, { hund: [true, false, false, false], gnade: [true, false, false, false] }); assert.deepEqual(t.state.hands.map((h) => h.length), [1, 3, 3, 3]); t.state.hands = ['HK', 'HA H4 C5', 'CQ D4 S7', 'C2 S9 DJ'].map(ids); act(t, 'trumpf:H'); go(t, 'HA D4 S9'); assert.equal(can(t), 'HK warten'); act(t, 'warten'); while (t.auto()) t.runAuto(); assert.equal(t.state.tricks[1], 1); go(t, 'C5 CQ C2 HK'); assert.equal(t.state.tricks[0], 1); assert.equal(t.state.turn, 1, 'ohne Karte spielt der Nächste aus'); go(t, 'H4 S7 DJ'); assert.ok(t.roundOver); assert.deepEqual(t.result.carry.lebt, [true, true, false, false]);
  const l = ko(2, { hund: [true, false, false, false], gnade: [true, false, false, false] }); l.state.hands = ['S2', 'HA H4', 'CQ D4', 'C2 S9'].map(ids); act(l, 'trumpf:H'); go(l, 'HA D4 S9'); act(l, 'warten'); while (l.auto()) l.runAuto(); go(l, 'H4 CQ C2'); assert.equal(can(l), 'S2', 'im letzten Stich muss er legen');
});

test('Knockout: Ausgeschiedene schauen zu, mit einer Karte spielt der Tisch von selbst', () => {
  const t = ko(4, { lebt: [true, false, true, true], waehler: 2 }); assert.equal(t.state.hands[1].length, 0); assert.equal(t.view(1).idle, 'over'); finish(t); assert.ok(t.result.aside.includes(1)); const one = ko(1, { waehler: 2 }); act(one, 'trumpf:C'); assert.deepEqual(one.turns(), []); while (!one.roundOver) one.runAuto(); assert.equal(one.result.matchOver, true); assert.equal(one.result.winners.length, 1);
  for (let seed = 1; seed < 12; seed++) { const g = table({ art: 'knockout' }, { players: 2 + (seed % 6), seed }); const rng = makeRng(seed); for (;;) { finish(g, rng); if (g.over) break; g.nextRound(); } assert.equal(g.result.winners.length, 1); assert.equal(g.totals.indexOf(Math.max(...g.totals)), g.result.winners[0], 'wer übrig bleibt, hat die meisten Punkte'); }
});

/* ------------------------------------------------------------ Deutsches Whist */
test('Deutsch: Der Gewinner nimmt die offene Karte, der Verlierer die verdeckte, dann zählen 13 Stiche', () => {
  const t = table({ art: 'deutsch' }, { players: 2 }); const { state } = t; assert.equal(state.stock.length, 26); assert.equal(state.mode.trump, state.up[0]); const [open, hidden] = state.stock; act(t, t.legal(0)[0].id); act(t, t.legal(1)[0].id); t.runAuto(); const w = t.state.tricks[0] ? 0 : 1; assert.ok(t.state.hands[w].includes(open)); assert.ok(t.state.hands[1 - w].includes(hidden)); assert.equal(t.state.known[w][open], 1 - w); assert.equal(JSON.stringify(t.view(w)).includes(hidden), false, 'die verdeckte Karte sieht nur, wer sie bekommt'); const trump = t.state.mode.trump;
  const rng = makeRng(4); while (t.state.teil === 1) { if (t.auto()) t.runAuto(); else act(t, rng.pick(t.legal(t.turns()[0])).id); } assert.equal(t.state.mode.trump, trump); assert.deepEqual(t.state.tricks, [0, 0]); assert.deepEqual(t.state.hands.map((h) => h.length), [13, 13]); finish(t); assert.equal(t.state.tricks[0] + t.state.tricks[1], 13); assert.equal(t.over, true);
});

test('Deutsch: Punkte über sechs, mehrere Spiele, alle 26 Stiche', () => {
  const two = (tricks, o = {}, more = {}) => ende(tricks, { art: 'deutsch', ...o }, more); assert.deepEqual(two([9, 4]).points, [3, 0]); assert.equal(two([9, 4]).matchOver, true); assert.equal(two([9, 4], { zieldeutsch: 7 }).matchOver, false); assert.equal(two([9, 4], { zieldeutsch: 7 }, { sum: [4, 0] }).matchOver, true); assert.equal(two([9, 4], { zieldeutsch: 13 }, { sum: [4, 0] }).matchOver, false); assert.deepEqual(two([10, 16], { deutschzaehlt: 'alle' }).points, [0, 3]); assert.equal(two([13, 13], { deutschzaehlt: 'alle' }).winners.length, 0);
  const t = table({ art: 'deutsch', deutschzaehlt: 'alle' }, { players: 2 }); finish(t); assert.equal(t.state.tricks[0] + t.state.tricks[1], 26);
});

/* ------------------------------------------------------------ Wissen und KI */
test('Gedachte Verteilungen passen zu dem, was der Sitz weiß', () => {
  const rng = makeRng(8); const arts = [['klassisch', 4], ['bid', 4], ['minnesota', 4], ['norwegisch', 4], ['knockout', 5], ['deutsch', 2]];
  for (let n = 0; n < 60; n++) {
    const [art, players] = arts[n % 6]; const t = table({ art, kitzeigen: n % 4 < 2 }, { players, seed: n }); let k = 0; while (!t.roundOver && k++ < 10 + (n % 30)) { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; act(t, rng.pick(t.legal(s)).id); } } const { state } = t; if (state.phase === 'ende') continue; const seat = n % players; const x = game.determinize(state, seat, rng);
    assert.deepEqual(x.hands[seat].slice().sort(), state.hands[seat].slice().sort()); assert.deepEqual(x.hands.map((h) => h.length), state.hands.map((h) => h.length)); const all = (s) => [...s.hands.flat(), ...s.rest, ...s.stock].sort(); assert.deepEqual(all(x), all(state)); if (state.up && state.teil) assert.equal(x.stock[0], state.up);
    x.hands.forEach((h, i) => { if (i === seat) return; for (const c of h) assert.ok(!state.lim[i][game.group(state.mode, c)], 'hat eine Farbe, die er nicht mehr haben kann'); for (const c of Object.keys(state.known[i])) if (state.known[i][c] === seat) assert.ok(h.includes(c)); if (state.offen?.seat === i) assert.ok(h.includes(state.offen.card)); });
  }
});

test('Der schnelle Motor der KI rechnet wie die echten Regeln', () => {
  const rng = makeRng(2); for (const [art, players, seed] of [['klassisch', 4, 1], ['bid', 4, 2], ['norwegisch', 4, 3], ['knockout', 5, 4], ['deutsch', 2, 5]]) {
    const t = table({ art }, { players, seed }); while (t.state.phase !== 'spiel') { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; act(t, rng.pick(t.legal(s)).id); } } const w = lab.world(t.state, t.state.turn, game); const g = lab.fresh(players); lab.load(w, g);
    while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; assert.equal(g.turn, s); const list = t.legal(s).map((a) => a.id); const c = lab.habit(g, rng); const id = `play:${w.name[c]}`; assert.ok(list.includes(id), `${art}: ${id} ist erlaubt`); lab.play(g, c); t.act(s, id); } assert.deepEqual([...g.tricks], t.state.tricks);
  }
});

const pick = (t, level = 3, n = 1) => think(t, t.turns()[0], brain, level, makeRng(n));
test('KI: klare Lagen im Spiel', () => {
  let t = lage(['S5 S4', 'SA C2', 'S9 D2', 'SK S3'], { turn: 1, tricks: [3, 3, 3, 2], count: 11 }); go(t, 'SA S9 SK'); assert.equal(pick(t), 'play:S4.0', 'der Stich ist weg, also klein');
  t = lage(['SK S2 D3', 'C9 C8 C7', 'SQ D9 D8', 'S5 C3 C4'], { trump: 'H', turn: 2, count: 10, tricks: [3, 2, 2, 3] }); go(t, 'SQ S5'); assert.notEqual(pick(t), 'play:D3.0'); t = lage(['S3 H2', 'S9 D4', 'C5 C6', 'SA D5'], { turn: 1, count: 11, tricks: [3, 3, 3, 2] }); go(t, 'S9 C5 SA'); assert.equal(pick(t), 'play:S3.0');
  t = lage(['H2 D4', 'SA C9', 'S4 S3', 'S8 D9'], { turn: 1, count: 11, tricks: [3, 3, 3, 2] }); go(t, 'SA S4 S8'); assert.equal(pick(t), 'play:H2.0', 'ohne Pik sticht sie das Ass');
  t = lage(['DA D2', 'D9 C9', 'D8 S3', 'DK S8'], { trump: null, tief: true, options: { art: 'minnesota' }, turn: 1, count: 11, tricks: [3, 3, 3, 2] }); go(t, 'D9 D8 DK'); assert.equal(pick(t), 'play:D2.0', 'beim Tiefspiel bleibt sie drunter');
});

test('KI: Gebote, Trumpf und Ablage beim Bid Whist', () => {
  const t = bid({}, { seed: 4 }); const mine = ids('SA SK SQ SJ ST S9 S8 X1 H8 D8 C8 C7'); const other = kit.shuffle(kit.buildDeck({ ...manifest.deck, jokers: 2 }).filter((c) => !mine.includes(c)), makeRng(3)); t.state.hands = [mine, other.slice(0, 12), other.slice(12, 24), other.slice(24, 36)]; t.state.rest = other.slice(36); assert.match(pick(t), /^bid:[4567][hn]$/, 'mit acht hohen Trümpfen bietet sie hoch oder ohne'); act(t, 'bid:4h', 'passen', 'passen', 'passen'); assert.equal(pick(t), 'trumpf:S'); act(t, 'trumpf:S');
  let k = 0; while (t.state.phase === 'ablegen' && k++ < 12) act(t, pick(t)); assert.equal(k, 7, 'sechs Karten und fertig, ohne Hin und Her'); assert.ok(ids('SA SK SQ SJ ST S9 S8 X1').every((c) => t.state.hands[0].includes(c)));
  const weak = bid({}, { seed: 4 }); const poor = ids('S9 S8 HT H9 H7 D9 D8 DT CT C9 C8 C7'); const rest = kit.buildDeck({ ...manifest.deck, jokers: 2 }).filter((c) => !poor.includes(c)); weak.state.hands = [poor, rest.slice(0, 12), rest.slice(12, 24), rest.slice(24, 36)]; weak.state.rest = rest.slice(36); assert.equal(pick(weak), 'passen');
});

test('KI: bietet auch vernünftig, wenn die Uhr sofort abläuft', (c) => {
  const old = { ...lab.SKILL[3] }; c.after(() => Object.assign(lab.SKILL[3], old)); Object.assign(lab.SKILL[3], { bidMs: 0, ms: 0 }); const deck = kit.buildDeck({ ...manifest.deck, jokers: 2 });
  const says = (text, n, art = 'bid') => { const mine = ids(text); const all = art === 'bid' ? deck : deck.filter((c) => c[0] !== 'X'); const rest = kit.shuffle(all.filter((c) => !mine.includes(c)), makeRng(n + 50)); const t = table({ art }, { seed: n }); const k = art === 'bid' ? 12 : 13; t.state.hands = [mine, rest.slice(0, k), rest.slice(k, 2 * k), rest.slice(2 * k, 3 * k)]; t.state.rest = rest.slice(3 * k); return pick(t, 3, n); };
  for (let n = 1; n < 7; n++) { assert.match(says('SA SK SQ SJ ST S9 S8 X1 H8 D8 C8 C7', n), /^bid:[45][hn]$/); assert.equal(says('S9 S8 HT H9 H7 D9 D8 DT CT C9 C8 C7', n), 'passen'); assert.equal(says('SA SK SQ S5 HA HK H4 DA DK D3 CA CQ C2', n, 'minnesota'), 'hoch'); assert.equal(says('S2 S3 S5 S7 H2 H4 H6 D3 D5 D8 C2 C4 C6', n, 'minnesota'), 'tief'); }
  const b = lab.book(game, { trump: 'S', tief: false, ass: true }); const sum = (l) => l.reduce((x, y) => x + y, 0); const mean = (text) => { const h = lab.thumb(ids(text), b); return sum(h.map((v, k) => v * k)) / sum(h); }; assert.ok(mean('SA SK SQ SJ ST S9 S8 X1 H8 D8 C8 C7') > mean('SA SK SQ S9 S8 H3 H4 D3 D4 C4 C2 C5') + 1, 'die Faustregel sieht den Unterschied');
});

test('KI: hoch mit hohen Karten, tief mit kleinen, Trumpf beim Knockout, Gnadenkarte zur rechten Zeit', () => {
  const deck = kit.buildDeck(manifest.deck); for (const art of ['minnesota', 'norwegisch']) for (const [text, want] of [['SA SK SQ S5 HA HK H4 DA DK D3 CA CQ C2', 'hoch'], ['S2 S3 S5 S7 H2 H4 H6 D3 D5 D8 C2 C4 C6', art === 'minnesota' ? 'tief' : 'passen']]) { const t = table({ art }); const mine = ids(text); const rest = kit.shuffle(deck.filter((c) => !mine.includes(c)), makeRng(6)); t.state.hands = [mine, rest.slice(0, 13), rest.slice(13, 26), rest.slice(26)]; assert.equal(pick(t), want, `${art}: ${want}`); }
  const t = ko(5, { waehler: 0 }); t.state.hands[0] = ids('CA CK CJ D3 S2'); t.state.hands = [t.state.hands[0], ...[0, 1, 2].map((k) => deck.filter((c) => !t.state.hands[0].includes(c)).slice(k * 9, k * 9 + 5))]; t.state.rest = deck.filter((c) => !t.state.hands.flat().includes(c)); assert.equal(pick(t), 'trumpf:C');
  const d = ko(3, { hund: [true, false, false, false], gnade: [true, false, false, false] }); d.state.hands = ['HJ', 'HA H4 C5', 'CQ D4 S7', 'C2 S9 DJ'].map(ids); d.state.rest = deck.filter((c) => !d.state.hands.flat().includes(c)); act(d, 'trumpf:H'); go(d, 'HA D4 S9'); assert.equal(pick(d), 'warten'); act(d, 'warten'); while (d.auto()) d.runAuto(); go(d, 'C5 CQ C2'); assert.equal(pick(d), 'play:HJ.0');
});

test('KI: spielt jede Spielart mit allen Stärken nur mit Erlaubtem zu Ende und begründet ihre Züge', () => {
  const old = Object.fromEntries([2, 3].map((l) => [l, { ...lab.SKILL[l] }])); for (const l of [2, 3]) Object.assign(lab.SKILL[l], { rounds: 60, deals: 10 }); const rng = makeRng(12);
  for (const [art, players] of [['klassisch', 4], ['bid', 4], ['minnesota', 4], ['norwegisch', 4], ['knockout', 6], ['deutsch', 2]]) { const t = table({ art }, { players, seed: 5 }); while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const id = think(t, s, brain, 1 + (s % 3), rng); assert.ok(t.legal(s).some((a) => a.id === id), id); const why = game.explain(t.state, s, id); assert.ok(why.de && why.en, id); const v = t.view(s); assert.ok(v.prompt.de && v.prompt.en); t.act(s, id); } } Object.assign(lab.SKILL, old);
});

Object.assign(lab.PROFI, { ms: 1e9, most: 80, rounds: 60, bids: 60 });   // Profi rechnet hier mit fester Zahl von Verteilungen, nicht nach der Uhr
test('Profi: spielt jede Spielart mit Erlaubtem zu Ende, bewertet nur, was der Sitz sieht, und hält die Zeit ein', () => {
  for (const [players, options] of [[4, {}], [4, { art: 'bid' }], [4, { art: 'minnesota' }], [4, { art: 'norwegisch' }], [5, { art: 'knockout' }], [2, { art: 'deutsch' }]]) {
    const t = table(options, { players, seed: 9 }); const rng = makeRng(3); let steps = 0; let k = 0;
    while (!t.roundOver) {
      assert.ok(steps++ < 400, 'hängt'); if (t.auto()) { t.runAuto(); continue; }
    const s = t.turns()[0]; if (t.state.phase === 'spiel' && t.legal(s).length > 1 && k++ % 3 === 0) { const [a, b] = [1, 2].map((n) => { const w = lab.world(game.determinize(t.state, s, makeRng(n)), s, game); const g = lab.fresh(w.n); lab.load(w, g); const m = lab.gauge(g); return JSON.stringify([...lab.CC.slice(0, m), ...lab.CV.slice(0, m)]); }); assert.equal(a, b, 'die Bewertung einer Karte hängt nur an dem, was der Sitz sieht'); }
      t.act(s, think(t, s, brain, 4, rng));
    } assert.equal(t.result.points.length, players);
  }
  const old = { ...lab.PROFI }; Object.assign(lab.PROFI, { ms: 0, most: 1e9, rounds: 1e9, bids: 1e9 }); try { const x = table({}, { seed: 3 }); while (x.auto()) x.runAuto(); const at = performance.now(); think(x, x.turns()[0], brain, 4, makeRng(1), { ms: 60 }); assert.ok(performance.now() - at < 1500, 'die Uhr begrenzt das Rechnen'); } finally { Object.assign(lab.PROFI, old); }
});
test('Profi: klare Lagen beim Whist', () => {
  let t = lage(['S5 S4', 'SA C2', 'S9 D2', 'SK S3'], { turn: 1, tricks: [3, 3, 3, 2], count: 11 }); go(t, 'SA S9 SK'); assert.equal(pick(t, 4), 'play:S4.0', 'der Stich ist weg, also klein');
  t = lage(['H2 D4', 'SA C9', 'S4 S3', 'S8 D9'], { turn: 1, count: 11, tricks: [3, 3, 3, 2] }); go(t, 'SA S4 S8'); assert.equal(pick(t, 4), 'play:H2.0', 'ohne Pik sticht sie das Ass');
  t = lage(['DA D2', 'D9 C9', 'D8 S3', 'DK S8'], { trump: null, tief: true, options: { art: 'minnesota' }, turn: 1, count: 11, tricks: [3, 3, 3, 2] }); go(t, 'D9 D8 DK'); assert.equal(pick(t, 4), 'play:D2.0', 'beim Tiefspiel bleibt sie drunter');
});

test('Lektionen: alle vier laufen durch', () => { assert.deepEqual(checkLessons(read('lektionen.json')), []); });
