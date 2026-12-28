/* Französisches Tarot: Geben, Bieten, Hund, Trumpfpflicht, Excuse, Zuschläge, Abrechnung, alle Hausregeln, zu fünft mit gerufenem König, KI, Lektionen. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, defaultOptions, validateManifest } from '../core/runtime.js';
import { runLesson } from '../tools/lektionen.mjs';
import makeGame from '../packs/games/tarot/game.js';
import makeBrain from '../packs/games/tarot/ai.js';

const read = (file) => readFileSync(new URL(`../packs/games/tarot/${file}`, import.meta.url), 'utf8');
const manifest = JSON.parse(read('paket.json')); const game = makeGame(kit); const brain = makeBrain(kit);
const newTable = (options = {}, { players = 4, seed = 2, dealer = 1, ...more } = {}) => new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, seed, dealer, ...more });
const ids = (text) => (text || '').split(' ').filter(Boolean).map((c) => `${c}.0`);
const faces = (list) => list.map((c) => c.replace('.0', '')).sort().join(' ');
const sorted = (text) => text.split(' ').sort().join(' ');
/** Gestelltes kurzes Spiel: So viele Stiche, wie jeder Karten hat. taker spielt, first legt aus. Es geht rückwärts: Nach Sitz 2 kommt Sitz 1. */
function lage(hands, { taker = 0, bid = 'garde', first = 0, aside = '', called = null, options = {}, taken = '', slam = false } = {}) {
  const n = hands.length; const t = newTable(options, { players: n, dealer: 0 }); const h = hands.map(ids);
  Object.assign(t.state, { phase: 'play', n, size: h[0].length, hands: h, dog: ids(aside), aside: ids(aside), taken: ids(taken), game: { seat: taker, bid }, called: called && `${called}.0`, first, turn: first, bids: h.map((_, i) => (i === taker ? bid : 'pass')), sec: null, slam }); return t;
}
const go = (t) => { while (!t.roundOver && t.auto()) t.runAuto(); };
const play = (t, text) => { for (const c of ids(text)) { t.act(t.turns()[0], `karte:${c}`); go(t); } };
const act = (t, ...list) => { for (const id of list) { t.act(t.turns()[0], id); go(t); } };
const can = (t, seat = t.turns()[0]) => t.legal(seat).map((a) => a.id);
const cards = (t, seat = t.turns()[0]) => faces(t.legal(seat).map((a) => a.card).filter(Boolean));
const rules = (o = {}) => ({ ...defaultOptions(manifest), ...o });
/** Abrechnung aus Zahlen, pts in ganzen Augen. */
const pay = (r, o) => game.settle(rules(o), { bid: 'garde', bouts: 2, petit: 0, poignees: [], slam: '', angesagt: false, ...r, pts: r.pts * 2 });

test('78 Karten, 91 Augen, drei Bouts, das Ass ist die kleinste Karte', () => {
  const deck = kit.buildDeck(manifest.deck); assert.equal(deck.length, 78); assert.equal(kit.sum(deck, game.worth), 182); assert.deepEqual(['T0.0', 'T1.0', 'T21.0', 'HK.0', 'HQ.0', 'HN.0', 'HJ.0', 'HT.0', 'HA.0', 'T20.0'].map(game.worth), [9, 9, 9, 9, 7, 5, 3, 1, 1, 1]);
  const t = lage(['HA', 'H2', 'HT', 'HJ']); play(t, 'HA HJ HT H2'); assert.equal(t.state.winners[0], 3, 'Bube vor Zehn vor Zwei vor Ass');
});

test('Geben: 18, 24 oder 15 Karten, Hund mit sechs oder drei, gegen den Uhrzeigersinn', () => {
  for (const [n, size, dog] of [[3, 24, 6], [4, 18, 6], [5, 15, 3]]) { const t = newTable({}, { players: n }); assert.ok(t.state.hands.every((h) => h.length === size)); assert.equal(t.state.dog.length, dog); assert.equal(new Set([...t.state.hands.flat(), ...t.state.dog]).size, 78); assert.equal(t.turns()[0], 0, 'rechts vom Geber beginnt'); assert.equal(t.state.order[1], n - 1); }
  const g = newTable({ hund5: 'acht' }, { players: 5 }); assert.deepEqual([g.state.hands[0].length, g.state.dog.length], [14, 8]);
  const z = newTable({ fuenf: 'aussetzen' }, { players: 5 }); assert.deepEqual(z.state.hands.map((h) => h.length), [18, 0, 18, 18, 18]); assert.ok(!z.state.order.includes(1)); assert.equal(z.view(1).idle, true); assert.match(JSON.stringify(z.view(0).seats[1].badges), /Setzt aus/);
});

test('Bieten: jeder einmal, immer höher, Garde contre beendet es, alle passen gibt der Nächste', () => {
  const t = newTable(); assert.deepEqual(can(t), ['pass', 'biete:petite', 'biete:garde', 'biete:sans', 'biete:contre']); act(t, 'biete:petite'); assert.equal(t.turns()[0], 3); assert.deepEqual(can(t), ['pass', 'biete:garde', 'biete:sans', 'biete:contre']); assert.deepEqual(game.tempting(t.state, 3).map((a) => a.id), ['biete:petite']);
  act(t, 'biete:garde', 'pass'); t.act(1, 'pass'); assert.deepEqual(t.state.game, { seat: 3, bid: 'garde' }); assert.equal(t.state.phase, 'hund');
  const c = newTable({ chelem: 'ohne' }); act(c, 'biete:contre'); assert.equal(c.state.game.bid, 'contre'); assert.equal(c.state.phase, 'play', 'niemand kann mehr überbieten');
  const p = newTable(); const old = p.state.hands[0].slice(); for (let i = 0; i < 4; i++) p.act(p.turns()[0], 'pass'); assert.equal(p.state.phase, 'neu'); p.runAuto(); assert.equal(p.state.dealer, 0); assert.equal(p.view(0).dealer, 0); assert.equal(p.turns()[0], 3); assert.notDeepEqual(p.state.hands[0], old);
});

test('Hausregeln beim Bieten: ohne Petite, mit Pousse, der Geber muss', () => {
  assert.deepEqual(can(newTable({ gebote: 'ohne' })), ['pass', 'biete:garde', 'biete:sans', 'biete:contre']); const p = newTable({ gebote: 'pousse' }); assert.ok(can(p).includes('biete:pousse')); assert.deepEqual(['petite', 'pousse', 'garde', 'sans', 'contre'].map((b) => game.factor(rules({ gebote: 'pousse' }), b)), [1, 2, 3, 4, 6]);
  const m = newTable({ passen: 'muss' }); act(m, 'pass', 'pass', 'pass'); assert.equal(m.turns()[0], 1); assert.ok(!can(m).includes('pass')); assert.match(m.view(1).prompt.de, /musst du spielen/); const n = newTable({ passen: 'muss' }); act(n, 'biete:petite', 'pass', 'pass'); assert.ok(can(n).includes('pass'), 'nur wenn noch niemand geboten hat');
});

test('Petit sec: neu geben, selbst entscheiden, unfangbar oder egal', () => {
  const find = (petitsec) => { for (let seed = 1; seed < 900; seed++) { const t = newTable({ petitsec }, { players: 5, seed }); const s = t.state.hands.findIndex(game.isSec); if (s >= 0) return [t, s]; } return null; };
  const [a, s] = find('neu'); assert.equal(a.state.phase, 'neu'); assert.match(a.view(s).prompt.de, /neu gegeben/); assert.equal(a.view((s + 1) % 5).zones[s].cards[0].face, 'T1', 'das Petit wird gezeigt'); a.runAuto(); assert.equal(a.state.dealer, 0);
  const [b, u] = find('darf'); assert.deepEqual(b.turns(), [u]); assert.deepEqual(can(b), ['neugeben', 'behalten']); b.act(u, 'behalten'); assert.equal(b.state.phase, 'bieten'); const [c, w] = find('darf'); c.act(w, 'neugeben'); assert.equal(c.state.dealer, 0); assert.equal(find('spielen')[0].state.phase, 'bieten');
  // Unfangbar: gespielt wie eine Excuse, 4½ Augen bleiben beim Besitzer, der Gewinner bekommt eine halbe
  const x = lage(['T5 H2', 'T1 H3', 'T6 H4', 'T7 H5'], { options: { petitsec: 'schutz' } }); x.state.schutz = 1; play(x, 'T5 T7 T6'); assert.equal(cards(x), sorted('T1 H3'), 'sie muss nicht fallen'); play(x, 'T1'); assert.equal(x.state.winners[0], 3); play(x, 'H5 H4 H3 H2'); assert.equal(game.tally(x.state).pts, 0); assert.equal(x.result.points[1] > 0, true); assert.equal(game.tally(x.state).petit, 0);
});

test('Hund aufnehmen und ablegen: keine Könige, keine Bouts, Trümpfe nur im Notfall und offen', () => {
  const t = newTable(); act(t, 'pass', 'pass', 'pass'); t.act(1, 'biete:garde'); assert.equal(t.view(3).zones.find((z) => z.id === 'hund').cards.filter((c) => c.face).length, 6, 'alle sehen den Hund'); t.runAuto(); assert.equal(t.state.hands[1].length, 24); assert.deepEqual(t.turns(), [1]); assert.equal(t.view(0).zones.find((z) => z.id === 'hund').cards.length, 6);
  const free = t.legal(1).map((a) => a.card); assert.ok(free.every((c) => c[0] !== 'T' && c[1] !== 'K')); for (const c of free.slice(0, 6)) t.act(1, `weg:${c}`); assert.equal(t.legal(1).filter((a) => a.card).length, 6, 'mehr geht nicht'); t.act(1, 'ablegen'); assert.equal(t.state.hands[1].length, 18); assert.deepEqual(t.state.aside, free.slice(0, 6)); assert.equal(t.turns()[0], 0); assert.ok(!JSON.stringify(t.view(0)).includes(`"${free[0]}"`) || t.state.taken.includes(free[0]) || t.state.hands[0].includes(free[0]), 'was abgelegt ist, sieht sonst niemand');
  // Fast nur Trümpfe und Könige: Dann müssen Trümpfe weg, und der Tisch sieht sie
  const u = newTable(); act(u, 'pass', 'pass', 'pass'); u.act(1, 'biete:garde'); u.state.hands[1] = ids('T0 T1 T2 T3 T4 T5 T6 T7 T8 T9 T10 T11 T12 T13 HK SK CK H2'); u.state.dog = ids('DK T14 T15 S2 S3 T21'); u.runAuto(); assert.equal(cards(u), sorted('H2 S2 S3 T2 T3 T4 T5 T6 T7 T8 T9 T10 T11 T12 T13 T14 T15'));
  assert.equal(u.view(1).why['T21.0'].de, 'Einen Bout darf man nicht ablegen'); assert.equal(u.view(1).why['HK.0'].de, 'Könige darf man nicht ablegen'); for (const c of ['T2', 'T3', 'T4']) u.act(1, `weg:${c}.0`); assert.ok(!can(u).includes('weg:T5.0'), 'drei Trümpfe genügen'); for (const c of ['H2', 'S2', 'S3']) u.act(1, `weg:${c}.0`); u.act(1, 'ablegen'); assert.equal(u.state.phase, 'offen'); assert.match(u.view(0).prompt.de, /2, 3, 4/); u.runAuto(); assert.equal(u.state.phase, 'play');
  const f = newTable({ ablegen: 'frei' }); act(f, 'pass', 'pass', 'pass', 'biete:garde'); assert.ok(can(f).some((id) => /^weg:T/.test(id))); assert.ok(!can(f).some((id) => /^weg:(T0|T1|T21|.K)\./.test(id)));
});

test('Garde sans und Garde contre: Der Hund bleibt zu und zählt für den Spieler oder gegen ihn', () => {
  const t = newTable(); act(t, 'biete:sans', 'pass', 'pass', 'pass'); assert.equal(t.state.phase, 'ansage'); assert.deepEqual(can(t), ['los', 'chelem']); assert.ok(t.view(0).zones.find((z) => z.id === 'hund').cards.every((c) => c.face === null)); act(t, 'los'); assert.equal(t.state.phase, 'play'); assert.equal(t.state.hands[0].length, 18);
  const end = (bid) => { const x = lage(['T5', 'H2', 'H3', 'H4'], { bid, aside: 'HK HQ T21 S2 S3 S4' }); play(x, 'T5 H4 H3 H2'); return game.tally(x.state); }; assert.deepEqual([end('sans').pts, end('sans').bouts], [9 + 7 + 9 + 3 + 4, 1]); assert.deepEqual([end('contre').pts, end('contre').bouts], [4, 0]);
});

test('Bedienen, trumpfen, übertrumpfen, auch über den Partner. Die Excuse geht immer', () => {
  const t = lage(['H5 S2', 'HK H2 T9 T0', 'T3 T8 T12 C2', 'T5 T10 T1 S7'].map((h) => h)); play(t, 'H5'); assert.equal(cards(t), sorted('T5 T10 T1'), 'kein Herz: Trumpf ist Pflicht'); assert.equal(t.view(3).why['S7.0'].de, 'Kein Herz: Du musst trumpfen'); play(t, 'T5'); assert.equal(cards(t), sorted('T8 T12'), 'höher, obwohl der Mitspieler führt'); assert.equal(t.view(2).why['T3.0'].de, 'Du musst höher trumpfen als die 5, denn du kannst es');
  play(t, 'T8'); assert.equal(cards(t), sorted('HK H2 T0'), 'bedienen oder Excuse'); assert.equal(t.view(1).why['T9.0'].de, 'Du musst Herz bedienen');
  const u = lage(['T15 S2', 'S7 C4', 'T3 T8', 'T5 T16']); play(u, 'T15'); assert.equal(cards(u), 'T16'); play(u, 'T16'); assert.equal(cards(u), sorted('T3 T8'), 'untertrumpfen, wenn es nicht höher geht'); play(u, 'T3'); assert.equal(cards(u), sorted('S7 C4'), 'ohne Trumpf frei');
  const x = lage(['T0 H4', 'H7 S4', 'S9 H8', 'S2 C5']); play(x, 'T0'); assert.match(x.view(3).prompt.de, /Excuse liegt vorn/); assert.equal(cards(x), sorted('S2 C5')); play(x, 'S2'); assert.equal(cards(x), 'S9', 'die zweite Karte bestimmt die Farbe'); play(x, 'S9 S4'); assert.equal(x.state.winners[0], 2);
});

test('Excuse: bleibt beim Besitzer, kostet eine halbe Karte, im letzten Stich ist sie weg', () => {
  const t = lage(['T0 H4 S5', 'HK S2 C2', 'H7 S3 C3', 'H8 S4 C4'], { first: 1, aside: 'D2 D3' }); play(t, 'HK T0 H8 H7'); assert.equal(t.state.winners[0], 1); play(t, 'S2 S5 S4 S3'); play(t, 'H4 C4 C3 C2'); assert.deepEqual([game.tally(t.state).pts, game.tally(t.state).bouts], [2 + 8 + 4 + 4, 1]);
  // Der Spieler hat vorher schon einen Stich verloren: Dann geht die Excuse im letzten Stich an den Gewinner
  const lost = (excuse) => { const x = lage(['S2 S5 T0', 'S9 S6 T7', 'S3 S7 C3', 'S4 S8 C4'], { first: 1, bid: 'contre', aside: 'D2', options: { excuse } }); play(x, 'S9 S2 S4 S3'); play(x, 'S6 S5 S8 S7'); play(x, 'C4 C3 T7 T0'); return x; };
  const a = game.tally(lost('verloren').state); assert.deepEqual([a.pts, a.bouts], [0, 0]); assert.equal(game.tally(lost('behalten').state).bouts, 0, 'ohne eigenen Stich ist auch sie verloren');
  const keep = (excuse) => { const x = lage(['S9 S5 T0', 'S2 S6 T7', 'S3 S7 C3', 'S4 S8 C4'], { options: { excuse } }); play(x, 'S9 S4 S3 S2'); play(x, 'S5 S8 S7 S6'); play(x, 'C4 C3 T7 T0'); return game.tally(x.state); }; assert.deepEqual([keep('verloren').pts, keep('verloren').bouts], [4, 0]); assert.deepEqual([keep('behalten').pts, keep('behalten').bouts], [12, 1]);
});

test('Chelem: Wer alle Stiche davor hat, gewinnt mit der Excuse auch den letzten, und das Petit zählt im vorletzten', () => {
  const t = lage(['T21 T1 T0', 'S2 S6 T7', 'S3 S7 C3', 'S4 S8 C4'], { aside: 'D2 D3' }); play(t, 'T21 S4 S3 T7'); play(t, 'T1 S8 S7 S6'); play(t, 'T0 C4 C3 S2'); assert.deepEqual(t.state.winners, [0, 0, 0]); const x = game.tally(t.state); assert.deepEqual([x.bouts, x.petit, x.tricks], [3, 1, 3]);
  assert.match(JSON.stringify(t.result.lines), /Chelem: alle Stiche/); assert.match(JSON.stringify(t.result.lines), /Petit au bout/); assert.deepEqual(t.result.feats[0], ['petit']);
  const v = 200 + 20 + 2 * (25 + Math.ceil(Math.abs(x.pts - 72) / 2)) * (x.pts >= 72 ? 1 : -1); assert.equal(t.result.points[1], -v);
  // Die Verteidiger machen alles
  const d = lage(['S2 S5', 'S9 ST', 'S3 S6', 'S4 S7'], { first: 1 }); play(d, 'S9 S2 S4 S3 ST S5 S7 S6'); assert.match(JSON.stringify(d.result.lines), /Chelem der Verteidiger/); assert.equal(d.result.points[1], 2 * (25 + 56) + 200);
});

test('Petit au bout: für die Seite, die den letzten Stich gewinnt', () => {
  const end = (options, hands = ['T1', 'S2', 'S3', 'S4']) => { const t = lage(hands, { options }); play(t, hands.map((_, i) => hands[(4 - i) % 4]).join(' ')); return t; }; const t = end(); assert.equal(game.tally(t.state).petit, 1); assert.deepEqual(t.result.feats?.[0], ['petit']);
  assert.match(JSON.stringify(t.result.lines), /Petit au bout.*\+20/); assert.match(JSON.stringify(end({ petitbout: 'fest' }).result.lines), /Petit au bout.*\+10/); assert.ok(!/Petit/.test(JSON.stringify(end({ petitbout: 'ohne' }).result.lines))); assert.equal(game.tally(end({}, ['T1', 'T2', 'S3', 'S4']).state).petit, -1);
});

test('Abrechnung: 25 plus Abstand, mal Gebot, halbe Augen zugunsten der Gewinner', () => {
  assert.equal(pay({ pts: 49 }).value, 66); assert.equal(pay({ pts: 49, bid: 'petite' }).value, 33); assert.equal(pay({ pts: 40 }).value, -52); assert.equal(pay({ pts: 41, bid: 'contre' }).value, 150); assert.equal(pay({ pts: 56, bouts: 0, bid: 'sans' }).value, 100); assert.equal(pay({ pts: 36, bouts: 3 }).won, true); assert.equal(pay({ pts: 50.5, bouts: 1 }).value, -52, 'ein halbes Auge zu wenig heißt mit 1 verloren'); assert.equal(pay({ pts: 41.5 }).value, 52);
  assert.equal(pay({ pts: 49, petit: 1, poignees: [0] }).value, 66 + 20 + 20); assert.equal(pay({ pts: 40, petit: -1, poignees: [2, 0] }).value, -52 - 20 - 40 - 20, 'die Poignée geht an die Gewinner'); assert.equal(pay({ pts: 49, poignees: [1] }, { poigneemal: true }).value, 66 + 60);
  assert.equal(pay({ pts: 87, slam: 'ja', angesagt: true }).value, 142 + 400); assert.equal(pay({ pts: 87, slam: 'ja' }).value, 142 + 200); assert.equal(pay({ pts: 80, angesagt: true }).value, 128 - 200); assert.equal(pay({ pts: 87, slam: 'ja' }, { chelem: 'angesagt' }).value, 142); assert.equal(pay({ pts: 87, slam: 'ja', angesagt: true }, { chelem: 'ohne' }).value, 142); assert.equal(pay({ pts: 0, bouts: 0, slam: 'gegen' }, { chelem: 'spieler' }).value, -162); assert.equal(pay({ pts: 0, bouts: 0, slam: 'gegen' }).value, -362);
  assert.equal(pay({ pts: 49, bid: 'sans', petit: 1 }, { wertung: 'sockel' }).value, 100 + 8 + 10); assert.equal(pay({ pts: 39, bid: 'petite' }, { wertung: 'sockel' }).value, -27); assert.equal(pay({ pts: 49 }, { rundung: 5 }).value, 70); assert.equal(pay({ pts: 49 }, { rundung: 10 }).value, 70); assert.equal(pay({ pts: 45 }, { rundung: 10 }).value, 50); assert.equal(pay({ pts: 49, bid: 'garde' }, { gebote: 'pousse' }).value, 99);
  const t = lage(['HK', 'H2', 'H3', 'H4'], { aside: 'T21 T1 CK SK DK CQ DQ SQ HQ' }); play(t, 'HK H4 H3 H2'); assert.equal(game.tally(t.state).pts, 45 + 28 + 9 + 3); assert.deepEqual(t.result.points, [54 * 3 + 600, -254, -254, -254]); assert.equal(t.result.total, '+762');
});

test('Zu dritt zahlen zwei, zu viert drei. Die Summe ist immer null', () => {
  const t = lage(['HK', 'H2', 'H3'], { aside: 'T21 T1 CK SK DK CQ DQ SQ HQ', options: { chelem: 'ohne' } }); play(t, 'HK H3 H2'); assert.equal(game.tally(t.state).pts, 84); assert.deepEqual(t.result.points, [104, -52, -52]); assert.match(t.result.title.de, /42 Augen/);
});

test('Poignée: vor der ersten Karte, Größe je Spielerzahl, die Excuse nur, wenn sie gebraucht wird', () => {
  assert.deepEqual([3, 4, 5].map((n) => game.sizes(rules(), n)), [[13, 15, 18], [10, 13, 15], [8, 10, 13]]); assert.deepEqual(game.sizes(rules({ poignee: 'gleich' }), 5), [10, 13, 15]);
  const many = 'T1 T2 T3 T4 T5 T6 T7 T8 T9 T10 T11 H2'; const t = lage([many, 'H3 H4 H5 H6 H7 H8 H9 HT HJ HN HQ HK', 'S2 S3 S4 S5 S6 S7 S8 S9 ST SJ SN SQ', 'T0 T12 T13 T14 T15 T16 T17 T18 T19 T20 C2 C3'], { first: 3 });
  assert.deepEqual(can(t).filter((x) => x.startsWith('poignee')), ['poignee:0']); t.act(3, 'poignee:0'); assert.ok(t.state.shown[3].includes('T0.0'), 'neun Trümpfe und die Excuse'); assert.deepEqual(t.view(0).zones[3].cards.filter((c) => c.face).length, 10); assert.equal(t.auto().id, 'gezeigt'); go(t); assert.ok(t.view(0).zones[3].cards.every((c) => !c.face)); assert.ok(!can(t).some((x) => x.startsWith('poignee')), 'nur einmal');
  const s = game.determinize(t.state, 0, makeRng(1)); assert.ok(['T12.0', 'T20.0', 'T0.0'].every((c) => s.hands[3].includes(c))); assert.ok(!s.hands[3].includes('T21.0'), 'mit der Excuse sind es alle Trümpfe');
  play(t, 'C2 S2 H3'); assert.deepEqual(can(t).filter((x) => x.startsWith('poignee')), ['poignee:0']); t.act(0, 'poignee:0'); assert.equal(faces(t.state.shown[0]), sorted('T2 T3 T4 T5 T6 T7 T8 T9 T10 T11'), 'das Petit bleibt verdeckt'); go(t); assert.match(JSON.stringify(t.view(1).seats[0].badges), /Poignée 10/);
  assert.ok(!can(lage([many, many, many, many], { options: { poignee: 'ohne' } }), 0).some((x) => x.startsWith('poignee')));
});

test('Misère: 10 Punkte von jedem, ohne Trumpf oder ohne Bild', () => {
  const hands = ['HK T5', 'H2 S3', 'H3 T7', 'H4 T0']; const t = lage(hands, { options: { misere: 'beide' } }); assert.deepEqual(can(t).filter((x) => x.startsWith('misere')), []); play(t, 'HK'); assert.deepEqual(can(t).filter((x) => x.startsWith('misere')), ['misere:bild'], 'mit der Excuse keine Misère im Trumpf'); play(t, 'H4 H3'); assert.deepEqual(can(t).filter((x) => x.startsWith('misere')), ['misere:trumpf', 'misere:bild']);
  t.act(1, 'misere:trumpf'); assert.ok(!can(t).some((x) => x.startsWith('misere'))); const s = game.determinize(t.state, 0, makeRng(4)); assert.ok(!s.hands[1].some((c) => c[0] === 'T')); play(t, 'H2 T5 T0 T7 S3'); const plain = lage(hands, {}); play(plain, 'HK H4 H3 H2 T5 T0 T7 S3'); assert.deepEqual(t.result.points.map((p, i) => p - plain.result.points[i]), [-10, 30, -10, -10]);
  assert.ok(!can(lage(['H2 S3', 'H3', 'H4', 'H5'], { options: { misere: 'trumpf' } })).includes('misere:bild')); assert.ok(!can(lage(['H2 S3', 'H3', 'H4', 'H5'])).some((x) => x.startsWith('misere')));
});

test('Zu fünft: Wer den gerufenen König hat, ist geheim, bis er fällt', () => {
  const t = newTable({}, { players: 5 }); act(t, 'pass', 'pass', 'pass', 'pass'); t.act(1, 'biete:garde'); assert.equal(t.state.phase, 'ruf', 'erst rufen, dann der Hund'); assert.equal(can(t).length, 4); const suit = 'CSHD'.split('').find((x) => !t.state.hands[1].includes(`${x}K.0`) && !t.state.dog.includes(`${x}K.0`)); t.act(1, `ruf:${suit}K`); assert.equal(t.state.phase, 'hund'); go(t);
  const p = game.partnerOf(t.state); assert.ok(p !== null && p !== 1); for (const s of [0, 1, 2, 3, 4].filter((x) => x !== p)) assert.ok(!/Partner/.test(JSON.stringify(t.view(s).seats[p].badges)), 'niemand sonst weiß es'); assert.match(JSON.stringify(t.view(p).seats[p].badges), /Du bist Partner/); assert.deepEqual(t.view(0).meters, []);
  // Aufteilung: Spieler doppelt, Partner einfach
  const x = lage(['HQ T21', 'H2 S2', 'HK S3', 'H4 S4', 'H5 S5'], { called: 'HK', aside: 'T1 CK SK', options: { entame: false, chelem: 'ohne' } }); play(x, 'HQ H5 H4'); const e = x.act(2, 'karte:HK.0'); assert.ok(e.some((y) => y.text?.de === 'Partner!')); assert.match(JSON.stringify(x.view(4).seats[2].badges), /Partner/); play(x, 'H2'); assert.equal(x.state.winners[0], 2); play(x, 'S3 S2 T21 S5 S4');
  assert.equal(game.tally(x.state).pts, 27 + 9 + 7 + 3 + 9 + 4); const v = -(25 + 12) * 2; assert.deepEqual(x.result.points, [2 * v, -v, v, -v, -v]); assert.deepEqual(x.result.winners, [4, 3, 1]);
});

test('Zu fünft: gerufene Farbe im ersten Stich tabu, König im Hund heißt allein gegen vier', () => {
  const hands = ['HQ T21', 'H2 S2', 'HK S3', 'H4 S4', 'H5 S5']; const t = lage(hands, { called: 'HK', first: 4 }); assert.equal(cards(t), 'S5'); assert.match(t.view(4).why['H5.0'].de, /tabu/); assert.equal(cards(lage(hands, { called: 'HK', first: 2 })), sorted('HK S3'), 'der König selbst darf'); assert.equal(cards(lage(hands, { called: 'HK', first: 4, options: { entame: false } })), sorted('H5 S5'));
  const a = lage(['T21 T5', 'H2 S2', 'H3 S3', 'H4 S4', 'H5 S5'], { called: 'HK', bid: 'sans', aside: 'HK C2 C3', options: { chelem: 'ohne' } }); play(a, 'T21 S5 S4 S3 S2'); assert.ok(a.view(2).seats.every((x, i) => i === 2 || !/Verteidiger|"Partner"/.test(JSON.stringify(x.badges))), 'liegt er im verdeckten Hund, weiß es niemand'); play(a, 'T5 H5 H4 H3 H2'); assert.equal(a.result.points[0], -4 * a.result.points[1]); assert.match(a.result.notes[1].de, /lag im Hund/);
  // Offener Hund: Liegt der König darin, wissen es alle sofort
  let found = null; for (let seed = 1; !found; seed++) { const o = newTable({}, { players: 5, seed }); if (o.state.phase !== 'bieten') continue; act(o, 'pass', 'pass', 'pass', 'pass'); o.act(1, 'biete:garde'); const k = o.state.dog.find((c) => c[1] === 'K'); if (k && can(o).includes(`ruf:${k.slice(0, 2)}`)) { o.act(1, `ruf:${k.slice(0, 2)}`); found = o; } }
  go(found); assert.equal(game.partnerOf(found.state), null); assert.match(JSON.stringify(found.view(0).seats[2].badges), /Verteidiger/); assert.ok(!can(found).includes(`weg:${found.state.called}`));
});

test('Zu fünft: vier Könige rufen eine Dame, wahlweise nicht. Rufen nach dem Hund', () => {
  const four = (options, extra = '') => { const t = newTable(options, { players: 5 }); act(t, 'pass', 'pass', 'pass', 'pass'); const deck = kit.buildDeck(manifest.deck); const mine = ids(`HK SK CK DK ${extra} T21 T20 T19 T18 T17 T16 T15 T14 T13 T12 T11`.trim().replace(/\s+/g, ' ')).slice(0, 15); const rest = deck.filter((c) => !mine.includes(c)); t.state.hands = [0, 1, 2, 3, 4].map((s) => (s === 1 ? mine : rest.splice(0, 15))); t.state.dog = rest; t.act(1, 'biete:garde'); return t; };
  assert.deepEqual(can(four({})).sort(), ['ruf:CK', 'ruf:CQ', 'ruf:DQ', 'ruf:HQ', 'ruf:SQ']); assert.ok(can(four({}, 'HQ SQ CQ DQ')).includes('ruf:HN')); assert.deepEqual(can(four({ ruf: 'koenig' })).sort(), ['ruf:CK', 'ruf:DK', 'ruf:HK', 'ruf:SK']);
  const t = four({}); t.act(1, 'ruf:HQ'); go(t); assert.equal(t.state.called, 'HQ.0'); const s = game.determinize(t.state, 0, makeRng(3)); assert.ok(['HK.0', 'SK.0', 'CK.0', 'DK.0'].every((c) => s.hands[1].includes(c)), 'wer eine Dame ruft, hat alle Könige');
  const n = newTable({ rufzeit: 'nach' }, { players: 5 }); act(n, 'pass', 'pass', 'pass', 'pass', 'biete:garde'); assert.equal(n.state.phase, 'ruf'); assert.equal(n.state.taken.length, 3); n.act(1, can(n)[0]); assert.equal(n.state.phase, 'ablegen'); if (n.state.hands[1].includes(n.state.called)) assert.ok(!can(n).includes(`weg:${n.state.called}`));
});

test('Der Geber setzt aus: vier spielen, er bleibt bei null und ist nächstes Mal dabei', () => {
  const t = newTable({ fuenf: 'aussetzen' }, { players: 5, rounds: 2 }); const rng = makeRng(2); while (!t.roundOver) { if (t.auto()) t.runAuto(); else { const [s] = t.turns(); t.act(s, rng.pick(t.legal(s).filter((a) => !a.quiet)).id); } } const d = t.state.dealer; assert.equal(t.result.points[d], 0); assert.deepEqual(t.result.aside, [d]); assert.equal(kit.sum(t.result.points), 0); t.nextRound(); assert.equal(t.dealer, (d + 4) % 5); assert.equal(t.state.hands[d].length, 18);
});

test('Chelem ansagen: Der Spieler spielt aus, auf Wunsch nicht', () => {
  for (const [chelemvor, first] of [[true, 3], [false, 0]]) { const t = newTable({ chelemvor }); act(t, 'pass', 'biete:garde', 'pass', 'pass'); for (const a of t.legal(3).slice(0, 6)) t.act(3, a.id); assert.ok(can(t).includes('chelem')); t.act(3, 'chelem'); assert.ok(!t.view(0).seats[3].badges.some((b) => b.text.de === 'Chelem'), 'noch geheim'); t.act(3, 'ablegen'); go(t); assert.equal(t.turns()[0], first); assert.ok(t.view(0).seats[3].badges.some((b) => b.text.de === 'Chelem')); }
});

test('Foul: Die Seite des Fehlers verliert, die Karte heißt Trumpf und nicht Tarock', () => {
  const t = newTable({}, { help: ['faul', 'faul', 'faul', 'faul'] }); Object.assign(t.state, lage(['H5 S2', 'HK T9', 'T3 C2', 'T5 S7']).state); play(t, 'H5'); t.attempt(3, '?S7.0'); assert.ok(t.roundOver); assert.deepEqual(t.result.points, [150, -50, -50, -50]); assert.match(t.result.lines[0].label.de, /falsch gespielt/);
  const u = newTable({}, { help: ['faul', 'faul', 'faul', 'faul'] }); Object.assign(u.state, lage(['H5 S2', 'HK T0', 'T3 C2', 'T5 S7'], { taker: 1 }).state); play(u, 'H5 T5'); u.state.hands[2] = ids('H2 T8'); u.attempt(2, '?T8.0'); assert.equal(u.result.points[1], 150); assert.match(u.result.notes[0].de, /^Falsche Karte: Trumpf 8\./); assert.match(u.result.notes[0].en, /^Wrong card: Trump 8\./);
  assert.match(validateManifest({ ...manifest, cards: { only: 'tarockblatt', titles: { T0: 5 } } }).join(), /titles/); assert.deepEqual(validateManifest(manifest), []);
});

test('Gedachte Verteilungen: Die echte ist immer eine davon, und nichts Verdecktes sickert durch', () => {
  const rng = makeRng(8);
  for (let seed = 1; seed < 31; seed++) {
    const players = 3 + seed % 3; const options = {}; if (seed % 2) for (const o of manifest.options) options[o.id] = o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value; const t = newTable(options, { players, seed, rounds: 1 });
    for (let k = 0; !t.over; k++) {
      if (t.state.phase !== 'end' && k % 4 === 0) for (const s of t.state.order) {
        const { others, hidden, down, may } = game.unknown(t.state, s); others.forEach((o, i) => { for (const c of t.state.hands[o]) assert.ok(may(i, c), `Sitz ${s} hält ${c} bei ${o} für unmöglich (Startwert ${seed})`); }); if (hidden) for (const c of t.state[down]) assert.ok(may(others.length, c), `${c} liegt im Hund oder Abgelegten (Startwert ${seed})`);
        const x = game.determinize(t.state, s, rng); assert.ok(!x.loose); assert.deepEqual(game.view(x, s), game.view(t.state, s)); const all = (y) => faces([...y.hands.flat(), ...(y.aside.length ? y.aside : y.dog)]); assert.equal(all(x), all(t.state));
      }
      if (t.auto()) { t.runAuto(); continue; } const [s] = t.turns(); const l = t.legal(s); const bid = t.state.phase === 'bieten' && rng() < 0.5 ? l.at(-1) : rng.pick(l); t.act(s, bid.id);
    }
    assert.equal(kit.sum(t.result.points), 0);
  }
});

test('Der Rechenkern der KI spielt und zählt wie das Spiel', () => {
  const lab = brain._lab; const rng = makeRng(5);
  for (let n = 0; n < 120; n++) {
    const o = rules(n % 2 ? { excuse: rng.pick(['verloren', 'behalten']), petitbout: rng.pick(['mal', 'fest', 'ohne']), petitsec: rng.pick(['spielen', 'schutz']), entame: rng() < 0.5, chelem: rng.pick(['alle', 'ohne']) } : {}); const t = newTable(o, { players: 3 + n % 3, seed: n + 1, rounds: 1 }); let idx = null;
    while (!t.over) {
      if (t.auto()) { t.runAuto(); continue; } const st = t.state; const [s] = t.turns(); const l = t.legal(s); let a = rng.pick(l); if (st.phase === 'bieten' && rng() < 0.5) a = l[1] || l[0];
      if (st.phase === 'play') {
        if (!idx) {
          idx = (q) => st.order.indexOf(q); const f = game.factor(o, st.game.bid); lab.set({ N: st.n, SIZE: st.size, decl: idx(st.game.seat), called: st.called ? lab.codeOf(st.called) : -1, entame: o.entame, safe: st.schutz === null ? -1 : idx(st.schutz), rules: { keep: o.excuse === 'behalten', petit: { ohne: 0, fest: 1, mal: f }[o.petitbout], slam: o.chelem === 'ohne' ? 0 : 3, told: st.slam, f, base: 25, poignee: 0 } });
          lab.H.fill(0); st.hands.forEach((h, q) => h.forEach((c) => { const k = lab.codeOf(c); lab.H[idx(q) * 5 + (k >> 5)] |= 1 << (k & 31); })); lab.begin(idx(st.turn), st.aside.map(lab.codeOf), st.game.bid !== 'contre');
        }
        const ok = l.filter((x) => x.card); lab.legalOf(idx(s)); const mine = []; for (let g = 0; g < 5; g++) for (let i = 0; i < 22; i++) if (lab.allow[g] >> i & 1) mine.push(lab.idOf(g * 32 + i)); assert.equal(faces(mine), faces(ok.map((x) => x.card))); const c = lab.idOf(lab.pick(idx(s))); a = rng() < 0.6 ? ok.find((x) => x.card === c) : rng.pick(ok); assert.ok(a, c); lab.play(idx(s), lab.codeOf(a.card));
      }
      t.act(s, a.id);
    }
    const st = t.state; const mate = game.partnerOf(st); const foe = st.order.find((q) => q !== st.game.seat && q !== mate); assert.equal(lab.value(st.game.bid !== 'contre'), 0 - t.result.points[foe], `Startwert ${n + 1}`);
  }
});

test('KI: bietet mit starkem Blatt, passt mit schwachem, legt nur Erlaubtes ab', () => {
  const bid = (hand, players = 4, level = 3) => { const t = newTable({}, { players }); const deck = kit.buildDeck(manifest.deck); const mine = ids(hand); const rest = kit.shuffle(deck.filter((c) => !mine.includes(c)), makeRng(4)); t.state.hands = t.state.hands.map((_, s) => (s === 0 ? mine : rest.splice(0, mine.length))); t.state.dog = rest; return think(t, 0, brain, level, makeRng(1)); };
  for (const level of [1, 2, 3]) { assert.equal(bid('H2 H3 H5 HT S2 S4 S7 SJ C3 C5 C8 C9 D2 D6 D8 DT T3 T9', 4, level), 'pass', `Stufe ${level}`); assert.match(bid('T0 T1 T21 T20 T18 T16 T14 T11 T9 T5 HK HQ H4 SK S3 CK C2 D5', 4, level), /biete:(garde|sans|contre)/); }
  assert.match(bid('T0 T1 T21 T20 T19 T18 T17 T16 T14 T11 T9 T5 HK HQ SK SQ CK CQ'), /biete:(sans|contre)/); assert.match(bid('T0 T21 T18 T16 T14 T9 T5 HK HQ H4 SK S3 CQ C2 D5', 5), /biete:/); assert.equal(bid('H2 H3 H5 HT S2 S4 S7 SJ C3 C5 C8 D2 D6 T3 T9', 5), 'pass');
});

/** Ein Zug der KI in einer gestellten Lage mit vollen Händen. */
const calm = makeBrain(kit); Object.assign(calm._lab.SKILL[3], { ms: 5000, tries: 150, keep: 60 });   // feste Zahl statt Uhr, damit ein voller Rechner nichts ändert
const ask = (t) => { const [s] = t.turns(); return think(t, s, calm, 3, makeRng(3)); };
test('KI in klaren Lagen: Petit retten, Augen geben, Excuse rechtzeitig, Partner erkennen', () => {
  // Sitz 0 ist Verteidiger und als Letzter dran, der Mitspieler gewinnt sicher: Augen hinein
  const a = lage(['HQ H2 S4 C4', 'H3 S2 S3 C2', 'HK S5 S6 C3', 'H5 S7 S8 C5'], { taker: 3, first: 3, aside: 'D2 D3 D4 D5 D6 D7' }); play(a, 'H5 HK H3'); assert.equal(ask(a), 'karte:HQ.0');
  // Der Spieler gewinnt sicher: nichts schenken
  const b = lage(['HQ H2 S4 C4', 'H3 S2 S3 C2', 'H6 S5 S6 C3', 'HK S7 S8 C5'], { taker: 3, first: 3, aside: 'D2 D3 D4 D5 D6 D7' }); play(b, 'HK H6 H3'); assert.equal(ask(b), 'karte:H2.0');
  // Niemand kann mehr übertrumpfen: jetzt das Petit
  const c = lage(['T1 T9 T12 S4', 'H3 T5 T8 T14', 'H6 T6 T7 T15', 'HK T4 T10 T20'], { taker: 0, first: 3, aside: 'D2 D3 D4 D5 D6 D7' }); play(c, 'HK H6 H3'); assert.equal(ask(c), 'karte:T1.0');
  // Vorletzter Stich: Die Excuse muss heraus
  const d = lage(['T0 T20 H2', 'H3 T5 T8', 'H6 T6 T7', 'H9 T4 T10'], { taker: 3, first: 3, aside: 'D2 D3 D4 D5 D6 D7' }); play(d, 'H9 H6 H3 H2'); assert.equal(d.turns()[0], 3); play(d, 'T4 T6 T8'); assert.equal(d.turns()[0], 0); assert.match(ask(d), /karte:T0|karte:T20/);
});

test('KI: spielt auf allen Stufen und mit bunten Hausregeln nur Erlaubtes', () => {
  const rng = makeRng(6); const warn = console.warn; const heard = []; console.warn = (...x) => heard.push(x.join(' '));
  try {
    for (let seed = 1; seed <= 9; seed++) { const options = {}; if (seed > 3) for (const o of manifest.options) options[o.id] = o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value; const t = newTable(options, { players: 3 + seed % 3, seed, rounds: 1 }); while (!t.over) { if (t.auto()) { t.runAuto(); continue; } const [s] = t.turns(); const legal = t.legal(s); const id = brain.choose({ legal, seat: s, level: seed % 9 ? 1 + s % 2 : 3, rng, sample: () => t.sample(s, rng), game, view: t.view(s), options: t.options }); assert.ok(legal.some((a) => a.id === id), `${id} in ${t.state.phase}`); assert.ok(game.explain(t.state, s, id)?.de, id); t.act(s, id); } }
  } finally { console.warn = warn; } assert.deepEqual(heard, []);
});

test('Erfolge: Spieler, Petit au bout und ohne Hund', () => {
  const t = lage(['T21 T1', 'SQ SN', 'CQ CN', 'DQ DN'], { bid: 'sans', aside: 'HK CK SK DK HQ HN' }); play(t, 'T21 DQ CQ SQ T1 DN CN SN'); assert.deepEqual(t.result.feats, [['spieler', 'petit', 'ohnehund'], [], [], []]); assert.deepEqual(manifest.feats.map((f) => f.id), ['spieler', 'petit', 'ohnehund', 'gefangen', 'oudlers']);
  const f = (hands, text, more) => { const x = lage(hands, more); play(x, text); return x.result.feats || [[], [], [], []]; };
  assert.deepEqual(f(['T21 S2', 'S3 S5', 'S4 S6', 'T1 S7'], 'T21 T1 S4 S3 S2 S7 S6 S5'), [['gefangen'], [], [], []], 'der Spieler fängt sie'); assert.deepEqual(f(['T1 S2', 'T20 S5', 'S4 S6', 'S3 S7'], 'T1 S3 S4 T20 S5 S2 S7 S6')[1], ['gefangen']); assert.deepEqual(f(['S2 S8', 'T20 C5', 'T1 C6', 'S3 S7'], 'S2 S3 T1 T20 C5 S8 S7 C6').flat(), [], 'die eigene Seite');
  const drei = (own) => f([own, 'S2 S5 S9', 'S3 S6 H2', 'S4 S7 H3'], own === 'T21 T1 T0' ? 'T21 S4 S3 S2 T1 S7 S6 S5 T0 H3 H2 S9' : 'T21 S4 S3 S2 T5 S7 S6 S5 T0 H3 H2 S9', { aside: 'HK CK SK DK HQ CQ SQ DQ HN CN SN DN' })[0]; assert.ok(drei('T21 T1 T0').includes('oudlers')); assert.ok(!drei('T21 T5 T0').includes('oudlers'));
});

test('Texte: Hinweise und Gründe in allen Phasen, zu jeder Karte ein Name', () => {
  for (const f of ['T0', 'T1', 'T21']) assert.ok(manifest.cards.titles[f].de && manifest.cards.titles[f].en); assert.equal(Object.keys(manifest.cards.titles).length, 22);
  const rng = makeRng(12); for (let seed = 60; seed < 66; seed++) { const t = newTable({}, { players: 3 + seed % 3, seed, rounds: 1 }); while (!t.over) { if (t.auto()) { assert.ok(t.view(0).prompt.de); t.runAuto(); continue; } const [s] = t.turns(); const v = t.view(s); assert.ok(v.tip?.de && v.tip?.en, v.phase); assert.ok(!/undefined|null|NaN/.test(JSON.stringify([v.prompt, v.tip, v.facts, v.why || 0]))); if (v.phase === 'play') for (const c of t.state.hands[s]) assert.ok(can(t, s).includes(`karte:${c}`) || v.why[c]?.en, c); t.act(s, rng.pick(t.legal(s)).id); } }
});

test('Die Lektionen laufen, und die Zahlen darin stimmen', () => {
  const { lessons } = JSON.parse(read('lektionen.json')); assert.equal(lessons.length, 4); for (const l of lessons) { const out = []; assert.deepEqual(runLesson({ game, manifest, brain }, l, { print: (x) => out.push(x) }), []); if (l.id === 'verteidigung') assert.match(out.join('\n'), /Nötig 51 \(1 Bout\)/); }
});

/* ---------------------------------------------------------------- Profi (Stufe 4) */
/** Feste Zahl von Verteilungen und Runden statt Uhr, damit ein voller Rechner nichts ändert. Fehler im Gehirn fängt think() ab, deshalb werden sie hier gesammelt. */
const profi = makeBrain(kit); Object.assign(profi._lab.PROFI, { rounds: 120, most: 40 }); const failed = [];
const steady = { top: 4, choose(x) { try { const id = profi.choose(x); if (!x.legal.some((a) => a.id === id)) failed.push(`unerlaubt: ${id}`); return id; } catch (e) { failed.push(e.stack); throw e; } } };
const pro = (t, seat = t.turns()[0], seed = 5) => think(t, seat, steady, 4, makeRng(seed), { ms: 60000 });

test('Profi: spielt in jeder Spielart erlaubt zu Ende', () => {
  for (const [players, options] of [[4, {}], [3, { gebote: 'ohne' }], [5, {}]]) {
    const t = new Table({ game, manifest, players, options, rounds: 1, single: true, seed: 11 }); let steps = 0;
    while (!t.roundOver) { assert.ok(steps++ < 600, 'hängt'); if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; t.act(s, pro(t, s, steps)); } assert.deepEqual(failed, [], JSON.stringify(options));
  }
});

test('Profi: hält die Zeit ein', (ctx) => {
  // Eine erfundene Uhr, die bei jedem Blick weiterläuft: So hängt nichts daran, wie schnell der Rechner ist.
  let clock = 0; ctx.mock.method(performance, 'now', () => (clock += 0.5)); const own = makeBrain(kit); const t = new Table({ game, manifest, players: 4, rounds: 1, single: true, seed: 12 }); const rng = makeRng(3); let steps = 0;
  while (!t.roundOver && steps++ < 40) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const from = clock; const id = think(t, s, own, 4, rng, { ms: 40 }); assert.ok(clock - from <= 44, `${id}: ${clock - from}`); t.act(s, id); }
});

test('Profi: rettet das Petit, schmiert dem Freund, schenkt dem Spieler nichts', () => {
  const aside = 'D2 D3 D4 D5 D6 D7'; const a = lage(['HQ H2 S4 C4', 'H3 S2 S3 C2', 'HK S5 S6 C3', 'H5 S7 S8 C5'], { taker: 3, first: 3, aside }); play(a, 'H5 HK H3'); assert.equal(pro(a), 'karte:HQ.0');
  const b = lage(['HQ H2 S4 C4', 'H3 S2 S3 C2', 'H6 S5 S6 C3', 'HK S7 S8 C5'], { taker: 3, first: 3, aside }); play(b, 'HK H6 H3'); assert.equal(pro(b), 'karte:H2.0');
  const c = lage(['T1 T9 T12 S4', 'H3 T5 T8 T14', 'H6 T6 T7 T15', 'HK T4 T10 T20'], { taker: 0, first: 3, aside }); play(c, 'HK H6 H3'); assert.equal(pro(c), 'karte:T1.0');
  const d = lage(['T0 T20 H2', 'H3 T5 T8', 'H6 T6 T7', 'H9 T4 T10'], { taker: 3, first: 3, aside }); play(d, 'H9 H6 H3 H2 T4 T6 T8'); assert.equal(d.turns()[0], 0); assert.match(pro(d), /karte:T0|karte:T20/, 'die Excuse verliert im letzten Stich');
});
