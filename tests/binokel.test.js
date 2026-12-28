/* Regeln von Binokel: Geben, Reizen, Dabb, Melden, Stichzwang, Abrechnung, Sonderspiele, Hausregeln, gedachte Verteilungen, KI, Lektionen. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, defaultOptions, teamsOf } from '../core/runtime.js';
import { runLesson } from '../tools/lektionen.mjs';
import makeGame from '../packs/games/binokel/game.js';
import makeBrain from '../packs/games/binokel/ai.js';

const read = (f) => JSON.parse(readFileSync(new URL(`../packs/games/binokel/${f}`, import.meta.url)));
const manifest = read('paket.json'); const game = makeGame(kit); const brain = makeBrain(kit); const base = defaultOptions(manifest);
const newTable = (players = 3, options = {}, seed = 1, more = {}) => new Table({ game, manifest, players, options: { ...base, ...options }, seed, ...more });
/** „HA HK HK“ → Karten-IDs, die zweite gleiche bekommt das andere Exemplar, auch über mehrere Hände hinweg. */
const deal = (hands) => { const n = {}; return hands.map((h) => h.split(' ').filter(Boolean).map((c) => { n[c] = (n[c] ?? -1) + 1; return `${c}.${n[c]}`; })); };
const melds = (text, trumpf, opt = {}) => { const m = game.findMelds(deal([text])[0], trumpf, { ...base, ...opt }); return [m.sum, m.list.map((x) => x.id).join(' ')]; };
/** Lage im Spiel: Hände, Spieler, Gebot, Trumpf. Meldungen aus den Händen, außer meld nennt sie. */
function setup(hands, { boss = 0, bid = 150, trumpf = 'H', art = 'trumpf', options = {}, weg = '', turn, meld, dealer, ...more } = {}) {
  const t = newTable(hands.length, options, 1, { dealer: dealer ?? hands.length - 1 }); const s = t.state; const all = deal([...hands, weg]); const cards = all.slice(0, hands.length);
  Object.assign(s, { hands: cards, weg: all.at(-1), boss, bid, trumpf, art, phase: 'play', turn: turn ?? boss, dabb: [], blind: [], size: Math.max(...cards.map((h) => h.length)) }, more);
  s.melds = cards.map((h, i) => (art !== 'trumpf' ? { sum: 0, list: [] } : meld ? { sum: meld[i], list: [] } : game.findMelds(h, trumpf, s.opt))); return t;
}
const cards = (t, seat) => t.legal(seat).filter((a) => a.card).map((a) => a.card.slice(0, 2)).join(' ');
const settle = (t) => { while (!t.roundOver && t.auto()) t.runAuto(); };
/** Spielt Karten der Reihe nach, wer dran ist, legt die genannte. */
const go = (t, text) => { for (const c of text.split(' ')) { const s = t.turns()[0]; const a = t.legal(s).find((x) => x.card?.startsWith(c)); assert.ok(a, `${c} geht nicht, erlaubt: ${cards(t, s)}`); t.act(s, a.id); settle(t); } };
const bids = (t, list) => { for (const b of list) t.act(t.turns()[0], b === 'weg' ? 'weg' : `bid:${b}`); };
const say = (x) => (x == null ? '' : typeof x === 'string' ? x : x.de);

test('Geben: Handkarten und Dabb nach Blatt, Spielerzahl und Hausregel', () => {
  const sizes = [[3, {}, 12, 4], [3, { dabb: 'gross' }, 11, 7], [3, { blatt: 48 }, 15, 3], [3, { blatt: 48, dabb: 'gross' }, 14, 6], [4, {}, 9, 4], [4, { dabb: 'gross' }, 8, 8], [4, { blatt: 48 }, 11, 4], [4, { blatt: 48, dabb: 'gross' }, 10, 8], [2, {}, 12, 4], [2, { blatt: 48 }, 15, 3]];
  for (const [n, o, hand, dabb] of sizes) {
    const { state: s } = newTable(n, o); assert.deepEqual(s.hands.map((h) => h.length), Array(n).fill(hand)); assert.equal(s.dabb.length, dabb); assert.equal(s.blind.length, n === 2 ? hand : 0);
    const all = [...s.hands.flat(), ...s.dabb, ...s.blind]; assert.equal(new Set(all).size, o.blatt || 40); assert.equal(all.some((c) => c[1] === '7'), o.blatt === 48);
  }
  const t = newTable(4, { vier: 'aussetzen' }, 1, { dealer: 2 }); assert.deepEqual(t.state.hands.map((h) => h.length), [12, 12, 0, 12]); assert.deepEqual(t.state.seats, [3, 0, 1]); assert.equal(t.view(2).idle, true); assert.equal(t.teams, null);
  assert.deepEqual(newTable(4).teams, [0, 1, 0, 1]); assert.equal(teamsOf(manifest, 4, { vier: 'aussetzen' }), null); assert.equal(newTable(3).teams, null);
});

test('Reizen: reihum, mindestens einen Schritt höher, der Letzte bekommt den Dabb', () => {
  const t = newTable(3, {}, 1, { dealer: 2 }); assert.deepEqual(t.turns(), [0]); assert.equal(t.legal(0)[1].value, 150); bids(t, [150]); assert.deepEqual(t.turns(), [1]); assert.equal(t.legal(1)[1].value, 160); bids(t, [200, 'weg']); assert.deepEqual(t.turns(), [0], 'Sitz 2 ist weg');
  bids(t, [210, 'weg']); assert.equal(t.state.phase, 'dabb'); assert.equal(t.state.boss, 0); assert.equal(t.state.bid, 210); assert.equal(t.view(1).zones.find((z) => z.id === 'dabb').cards.filter((c) => c.face).length, 4, 'alle sehen den Dabb');
  t.runAuto(); assert.equal(t.state.hands[0].length, 16); assert.equal(t.view(1).zones[0].cards.length, 16); assert.ok(t.view(1).zones[0].cards.every((c) => c.face === null));
  const x = newTable(3, { schritt: 50, mindest: 200, offen: false }, 1, { dealer: 2 }); assert.equal(x.legal(0)[1].value, 200); bids(x, [200]); assert.equal(x.legal(1)[1].value, 250); bids(x, ['weg', 'weg']); assert.equal(x.view(1).zones.find((z) => z.id === 'dabb').cards.filter((c) => c.face).length, 0); x.runAuto(); assert.deepEqual(x.state.dabb, []);
  assert.equal(newTable(3, { schritt: 20 }, 1, { dealer: 2 }).legal(0)[2].value, 170);
});

test('Reizen zu zweit gegeneinander: Der Dritte wartet, bis einer weg ist', () => {
  const t = newTable(3, { reizart: 'duell' }, 1, { dealer: 2 }); bids(t, [150]); assert.deepEqual(t.turns(), [1]); bids(t, [160]); assert.deepEqual(t.turns(), [0], 'noch nicht der Dritte'); bids(t, ['weg']); assert.deepEqual(t.turns(), [2]); bids(t, [170]); assert.deepEqual(t.turns(), [1]); bids(t, ['weg']); assert.equal(t.state.boss, 2);
  const x = newTable(4, { reizart: 'duell' }, 1, { dealer: 3 }); bids(x, ['weg']); assert.deepEqual(x.turns(), [1], 'niemand hat geboten: der Übrige fängt an'); bids(x, ['weg', 'weg', 150]); assert.equal(x.state.phase, 'dabb'); assert.equal(x.state.boss, 3);
});

test('Alle weg: neu geben, oder der Geber oder Vorhand muss', () => {
  const t = newTable(3, {}, 1, { dealer: 2 }); const before = t.state.hands[0].join(); bids(t, ['weg', 'weg', 'weg']); assert.equal(t.state.phase, 'neu'); t.runAuto(); assert.equal(t.state.phase, 'reizen'); assert.notEqual(t.state.hands[0].join(), before); assert.deepEqual(t.turns(), [0]);
  for (const [passen, boss] of [['geber', 2], ['vorhand', 0]]) { const x = newTable(3, { passen, mindest: 100 }, 1, { dealer: 2 }); bids(x, ['weg', 'weg', 'weg']); assert.equal(x.state.phase, 'dabb'); assert.equal(x.state.boss, boss); assert.equal(x.state.bid, 100); }
});

test('Drücken: genau so viele wie im Dabb, danach lässt es sich noch ändern', () => {
  const t = newTable(3, {}, 1, { dealer: 2 }); bids(t, [150, 'weg', 'weg']); t.runAuto(); const mine = t.state.hands[0].slice(); assert.ok(!t.legal(0).some((a) => a.id === 'druecken')); t.act(0, `wahl:${mine[0]}`); assert.equal(game.tempting(t.state, 0)[0].id, 'druecken');
  for (const c of mine.slice(1, 4)) t.act(0, `wahl:${c}`); assert.equal(t.legal(0).filter((a) => a.card).length, 4, 'mehr als vier gehen nicht'); assert.ok(t.view(0).why[mine[9]]); t.act(0, 'druecken'); assert.deepEqual(t.state.hands[0].length, 12); assert.deepEqual(t.view(0).zones.find((z) => z.id === 'weg').cards.length, 4); assert.ok(!t.view(1).zones.some((z) => z.id === 'weg'));
  t.act(0, 'zurueck'); assert.equal(t.state.phase, 'druecken'); assert.equal(t.state.hands[0].length, 16); t.act(0, 'druecken'); t.act(0, 'trumpf:H'); assert.equal(t.state.trumpf, 'H'); assert.ok(['melden', 'zeigen'].includes(t.state.phase));
});

test('Meldungen: Werte, Trumpf, Binokel, Rundgang, doppelte', () => {
  assert.deepEqual(melds('HK HQ CK CQ', 'H'), [60, 'paar:H paar:C']);
  assert.deepEqual(melds('HA HT HK HQ HJ', 'H'), [150, 'familie:H']); assert.deepEqual(melds('HA HT HK HQ HJ', 'C'), [100, 'familie:H']); assert.deepEqual(melds('HA HT HK HQ HJ HK HQ', 'H'), [190, 'familie:H paar:H']);
  assert.deepEqual(melds('SQ DJ', 'H'), [40, 'binokel']); assert.deepEqual(melds('SQ SQ DJ', 'H'), [40, 'binokel']); assert.deepEqual(melds('SQ SQ DJ DJ', 'H'), [300, 'doppel']); assert.equal(melds('CQ DJ', 'H')[0], 0);
  assert.deepEqual(melds('CA SA HA DA', 'H'), [100, 'vier:A']); assert.equal(melds('CK SK HK DK', 'H')[0], 80); assert.equal(melds('CQ SQ HQ DQ', 'H')[0], 60); assert.equal(melds('CJ SJ HJ DJ', 'H')[0], 40); assert.equal(melds('CT ST HT DT', 'H')[0], 0, 'vier Zehnen zählen nichts');
  assert.deepEqual(melds('CK SK HK DK CQ SQ HQ DQ', 'H'), [240, 'rundgang']); assert.equal(melds('CK SK HK DK CQ SQ HQ DQ DJ', 'H')[0], 280);
  assert.deepEqual(melds('CK SK HK DK CQ SQ HQ DQ HA HT HJ', 'H'), [350, 'familie:H vier:K vier:Q paar:C paar:S paar:D'], 'steckt ein Paar in der Familie, zählen die Teile einzeln');
  assert.deepEqual(melds('CA SA HA DA CA SA HA DA', 'H'), [1000, 'acht:A']); assert.deepEqual(melds('HA HT HK HQ HJ HA HT HK HQ HJ', 'H'), [300, 'familie:H familie:H']);
});

test('Hausregeln beim Melden: Familie nur in Trumpf, Paar extra, doppelter Binokel, acht Gleiche', () => {
  assert.deepEqual(melds('HA HT HK HQ HJ', 'C', { familie: 'trumpf' }), [20, 'paar:H']); assert.equal(melds('HA HT HK HQ HJ', 'H', { familie: 'trumpf' })[0], 150); assert.equal(melds('HA HT HK HQ HJ', 'H', { familienpaar: true })[0], 190); assert.equal(melds('HA HT HK HQ HJ', 'C', { familienpaar: true })[0], 120);
  for (const v of [80, 300, 500]) assert.equal(melds('SQ SQ DJ DJ', 'H', { doppelbinokel: v })[0], v);
  for (const [r, v] of [['A', 1000], ['K', 800], ['Q', 600], ['J', 400]]) assert.equal(melds([...'CSHDCSHD'].map((x) => x + r).join(' '), 'H', { acht: 'staffel' })[0], v);
});

test('Melden: Jeder bestätigt, dann liegen alle Meldungen offen. Wer nichts hat, wird nicht gefragt', () => {
  const t = setup(['HK HQ CA', 'SK SQ DJ', 'CT ST HT'], { phase: 'ansage' }); t.act(0, 'trumpf:H'); assert.deepEqual(t.turns(), [0, 1]); assert.equal(t.legal(0)[0].label.de, '40 melden'); assert.ok(!t.view(2).zones.some((z) => z.id.startsWith('meld'))); assert.ok(t.view(0).zones[0].cards.some((c) => c.set));
  t.act(0, 'melden'); assert.equal(t.view(2).zones.filter((z) => z.id.startsWith('meld')).length, 1); t.act(1, 'melden'); assert.equal(t.state.phase, 'zeigen'); const shown = t.view(2).zones.filter((z) => z.id.startsWith('meld1')); assert.deepEqual(shown.map((z) => z.label.de), ['Binokel 40', 'Paar 20']);
  assert.deepEqual(t.turns(), [0, 1, 2]); assert.deepEqual(t.legal(0).map((a) => a.id), ['spielen', 'ab']); for (const x of [1, 2]) t.act(x, 'weiter'); t.act(0, 'spielen'); assert.equal(t.state.phase, 'play'); assert.deepEqual(t.turns(), [0]);
  const x = setup(['HA CA', 'SK CQ', 'CT ST'], { phase: 'ansage' }); x.act(0, 'trumpf:H'); assert.deepEqual(x.turns(), [0], 'niemand meldet: nur der Spieler entscheidet noch'); const y = setup(['HA CA', 'SK CQ', 'CT ST'], { phase: 'ansage', options: { ab: 'nie' } }); y.act(0, 'trumpf:H'); assert.equal(y.state.phase, 'play');
});

test('Stichzwang: bedienen und überstechen, sonst Trumpf und höher trumpfen, sonst frei', () => {
  const lage = ['CK HA', 'CT CA CQ HJ', 'HT HQ SA']; const t = setup(lage); go(t, 'CK'); assert.equal(cards(t, 1), 'CT CA'); assert.match(say(t.view(1).why['CQ.0']), /überstechen/); assert.match(say(t.view(1).why['HJ.0']), /bedienen/); assert.match(say(t.view(1).prompt), /Kreuz bedienen und überstechen/); go(t, 'CT'); assert.equal(cards(t, 2), 'HT HQ'); assert.match(say(t.view(2).why['SA.0']), /Trumpf spielen/);
  const trumped = setup(['CK SA', 'HQ HA', 'CA CJ HT']); go(trumped, 'CK HQ'); assert.equal(cards(trumped, 2), 'CA CJ', 'liegt schon Trumpf, muss man in der Farbe nicht mehr überstechen'); const over = setup(['CK SA', 'HQ HA', 'HJ HT SA']); go(over, 'CK HQ'); assert.equal(cards(over, 2), 'HT', 'höher trumpfen'); const under = setup(['CK SA', 'HA SK', 'HJ HT SA']); go(under, 'CK HA'); assert.equal(cards(under, 2), 'HJ HT', 'auch wer nicht höher kann, muss trumpfen');
  const free = setup(['CK SA', 'HA SK', 'DJ DT SA']); go(free, 'CK HA'); assert.equal(cards(free, 2), 'DJ DT SA');
});

test('Stichzwang als Hausregel: nur bei Trumpf oder gar nicht', () => {
  for (const [stichzwang, plain, trump, ruff] of [['voll', 'CT', 'HA', 'HT'], ['trumpf', 'CT CJ', 'HA', 'HT'], ['nein', 'CT CJ', 'HA HJ', 'HJ HT']]) {
    const o = { options: { stichzwang } }; let t = setup(['CK SA', 'CT CJ', 'DA DT'], o); go(t, 'CK'); assert.equal(cards(t, 1), plain); t = setup(['HK SA', 'HA HJ', 'DA DT'], o); go(t, 'HK'); assert.equal(cards(t, 1), trump); t = setup(['CK SA', 'HQ SK', 'HJ HT'], o); go(t, 'CK HQ'); assert.equal(cards(t, 2), ruff);
  }
});

test('Stich: höchste Karte, Trumpf schlägt alles, von zwei gleichen gewinnt die erste', () => {
  let t = setup(['CA HA', 'CA HK', 'CT HJ']); go(t, 'CA CA CT'); assert.equal(t.state.turn, 0); assert.equal(t.state.eyes[0], 32 + 17 + 10); assert.equal(t.state.phase, 'end', 'der letzte Stich spielt sich von selbst');
  t = setup(['CT SA DA', 'CK SK DK', 'HJ SQ DQ']); go(t, 'CT CK HJ'); assert.equal(t.state.turn, 2); assert.equal(t.state.eyes[2], 16);
  t = setup(['CT SA DA', 'CK SK DK', 'HJ SQ DQ'], { options: { ausspiel: 'vorhand' }, boss: 1, phase: 'zeigen', ok: [false, false, false] }); for (const x of [0, 2]) t.act(x, 'weiter'); t.act(1, 'spielen'); assert.deepEqual(t.turns(), [0]);
});

test('Abrechnung: geschafft, verfehlt, Gegner behalten ihre Punkte', () => {
  // Spieler: CA CT + HA HT … ; Augen: Stich 1 CA CK CQ = 18, Stich 2 HA HK HQ = 18 und 10 für den letzten, gedrückt 10
  const lage = [['CA HA', 'CK HK', 'CQ HQ'], { weg: 'ST', meld: [100, 40, 0] }]; let t = setup(lage[0], { ...lage[1], bid: 160 }); go(t, 'CA CK CQ'); assert.deepEqual(t.result.points, [160, 0, 0]); assert.deepEqual(t.result.winners, [0]); assert.equal(t.result.title.de, '{s0}: 160 bei Gebot 160'); assert.ok(t.result.notes.some((n) => /Ohne Stich/.test(n.de) && /s1/.test(n.de)));
  t = setup(lage[0], { ...lage[1], bid: 170 }); go(t, 'CA CK CQ'); assert.deepEqual(t.result.points, [-340, 0, 0]); assert.deepEqual(t.result.winners, [1, 2]); assert.equal(t.result.total, '−340');
  t = setup(lage[0], { ...lage[1], bid: 170, options: { doppelt: false } }); go(t, 'CA CK CQ'); assert.deepEqual(t.result.points, [-170, 0, 0]);
  t = setup(lage[0], { ...lage[1], bid: 150, options: { letzter: false } }); go(t, 'CA CK CQ'); assert.equal(t.result.points[0], 100 + 50, '46 Augen werden 50');
  // Gegner mit Stich: Meldung und Augen zählen, auch wenn der Spieler verliert
  t = setup(['CK HA', 'CA HK', 'CQ HQ'], { bid: 300, meld: [0, 60, 20] }); go(t, 'CK CA CQ'); assert.deepEqual(t.result.points, [-600, 60 + 20, 0]);
});

test('Hausregeln beim Zählen: Meldung ohne Stich, Rundung, einfache Werte', () => {
  const lage = ['CA HA', 'CK HK', 'CQ HQ']; let t = setup(lage, { bid: 100, meld: [100, 40, 20], options: { nurstich: false } }); go(t, 'CA CK CQ'); assert.deepEqual(t.result.points, [150, 40, 20]);
  // 18 + 18 + 10 = 46, mit Zehn 56, mit König 50, mit Dame und Bube 51
  for (const [weg, runden, want] of [['', 'fuenf', 50], ['', 'sechs', 50], ['', 'genau', 46], ['SK SK SJ SQ', 'fuenf', 60], ['SK SK SJ', 'sechs', 60], ['SK SK SJ', 'genau', 56], ['ST SA SK SK', 'fuenf', 80], ['ST SA SK SK', 'sechs', 70]]) { const x = setup(lage, { bid: 40, meld: [0, 0, 0], weg, options: { runden } }); go(x, 'CA CK CQ'); assert.equal(x.result.points[0], want, `${weg} ${runden}`); }
  t = setup(lage, { bid: 40, meld: [0, 0, 0], options: { augen: 'einfach', runden: 'genau' } }); go(t, 'CA CK CQ'); assert.equal(t.result.points[0], 10 + 5 + 5 + 10 + 5 + 5 + 10); const deck = kit.buildDeck(manifest.deck); for (const augen of ['deutsch', 'einfach']) { const x = setup([deck.map((c) => c.slice(0, 2)).join(' '), '', ''], { options: { augen, runden: 'genau' } }); x.state.weg = deck; x.state.hands = [[], [], []]; x.state.phase = 'end'; assert.equal(game.account(x.state)[0].weg, 240, augen); }
});

test('Abgehen: einfach verloren, die Gegner bekommen Meldung und Bonus', () => {
  const lage = ['HK HQ CA', 'SK SQ DJ', 'CT ST HT']; const play = (options, hands = lage) => { const t = setup(hands, { phase: 'ansage', bid: 250, options }); t.act(0, 'trumpf:H'); return t; };
  let t = play({}); t.act(0, 'melden'); t.act(1, 'melden'); t.act(0, 'ab'); assert.deepEqual(t.result.points, [-250, 90, 30]); assert.deepEqual(t.result.winners, [1, 2]);
  for (const abgeld of [0, 40, 50]) { t = play({ abgeld }); t.act(0, 'melden'); t.act(1, 'melden'); t.act(0, 'ab'); assert.deepEqual(t.result.points, [-250, 60 + abgeld, abgeld]); }
  t = play({ ab: 'vor' }); assert.equal(t.state.phase, 'frage'); assert.ok(!t.view(1).zones.some((z) => z.id.startsWith('meld'))); assert.deepEqual(t.legal(0).map((a) => a.id), ['spielen', 'ab']); t.act(0, 'ab'); assert.equal(t.state.phase, 'melden'); t.act(0, 'melden'); t.act(1, 'melden'); for (const x of [0, 1, 2]) t.act(x, 'weiter'); assert.deepEqual(t.result.points, [-250, 90, 30]);
  t = play({ ab: 'vor' }); t.act(0, 'spielen'); t.act(0, 'melden'); t.act(1, 'melden'); assert.deepEqual(t.legal(0).map((a) => a.id), ['spielen'], 'danach gibt es kein Zurück'); t = play({ ab: 'nie' }); t.act(0, 'melden'); t.act(1, 'melden'); assert.deepEqual(t.legal(0).map((a) => a.id), ['spielen']);
});

test('Kreuzbinokel: Partner zählen zusammen und bekommen dieselben Punkte', () => {
  let t = setup(['CJ HA', 'CK HK', 'CA HQ', 'CQ HJ'], { bid: 150, meld: [40, 20, 60, 40] }); go(t, 'CJ CK CA CQ'); assert.equal(t.state.wins[0], 2); assert.deepEqual(t.result.points, [150, 0, 150, 0], '100 gemeldet, 40 Augen und 10 für den letzten Stich'); assert.deepEqual(t.result.winners, [0, 2]);
  t = setup(['CJ HA', 'CK HK', 'CA HQ', 'CQ HJ'], { bid: 160, meld: [40, 20, 60, 40] }); go(t, 'CJ CK CA CQ'); assert.deepEqual(t.result.points, [-320, 0, -320, 0]); const m = setup(['CJ HA', 'CK HK', 'CA HQ', 'CQ HJ']).view(1).meters; assert.deepEqual(m.map((x) => x.label.de), ['Gegner', 'Ihr']);
  t = setup(['CK HJ', 'CA HK', 'CJ HQ', 'CQ HA'], { bid: 200, meld: [0, 20, 0, 40] }); go(t, 'CK CA CJ CQ'); assert.deepEqual(t.result.points, [-400, 110, -400, 110]);
  const x = setup(['', 'CA HK', 'CJ HQ', 'CQ HA'], { boss: 1, bid: 100, options: { vier: 'aussetzen' }, dealer: 0, meld: [0, 80, 0, 0] }); x.state.act = x.state.seats = [1, 2, 3]; go(x, 'CA CJ CQ'); assert.deepEqual(x.result.aside, [0]); assert.equal(x.result.points[0], 0); assert.deepEqual(x.result.points, [0, 100, 0, 30], '16 Augen werden 20, 28 werden 30');
});

test('Durch: jeder Stich, allein, Meldungen zählen nicht', () => {
  const lage = ['HA HT CA', 'HK CT SA', 'HQ CK SK']; let t = setup(lage, { phase: 'ansage', bid: 300 }); t.act(0, 'durch'); assert.deepEqual(t.legal(0).map((a) => a.id), ['trumpf:C', 'trumpf:S', 'trumpf:H', 'trumpf:D', 'durch']); t.act(0, 'trumpf:H'); assert.equal(t.state.phase, 'play'); go(t, 'HA HK HQ HT'); go(t, `${cards(t, 1).slice(0, 2)} ${cards(t, 2).slice(0, 2)}`); assert.deepEqual(t.result.points, [1000, 0, 0]); assert.deepEqual(t.result.feats[0], ['durch']);
  t = setup(['CK HA', 'CA HT', 'CJ HJ'], { phase: 'ansage', options: { durch: 500 } }); t.act(0, 'durch'); t.act(0, 'trumpf:H'); go(t, 'CK CA CJ'); assert.ok(t.roundOver, 'mit dem ersten verlorenen Stich ist es vorbei'); assert.deepEqual(t.result.points, [-500, 0, 0]);
  t = setup(['CK HA', 'CA HT', 'CJ HJ'], { phase: 'ansage', options: { durchtrumpf: 'ohne' } }); t.act(0, 'durch'); assert.deepEqual(t.legal(0).map((a) => a.id), ['spielen', 'durch']); t.act(0, 'spielen'); assert.equal(t.state.trumpf, null); t.act(0, t.legal(0).find((a) => a.card === 'HA.0').id); assert.deepEqual(t.legal(1).map((a) => a.card), ['HT.0']);
  t = setup(lage, { phase: 'ansage', bid: 600, options: { durch: 500, untendurch: 0 } }); assert.ok(!t.legal(0).some((a) => a.id === 'durch' || a.id === 'unten'), 'nur, wenn das Gebot nicht höher ist'); assert.ok(setup(lage, { phase: 'ansage', bid: 600 }).legal(0).some((a) => a.id === 'durch'));
  const k = setup(['HA HT', 'HK CT', 'HQ CK', 'HJ SA'], { phase: 'ansage' }); k.act(0, 'durch'); k.act(0, 'trumpf:H'); assert.deepEqual(k.state.act, [0, 1, 3].sort((a, b) => k.state.act.indexOf(a) - k.state.act.indexOf(b))); assert.equal(k.view(2).idle, true); go(k, 'HA HK HJ'); assert.deepEqual(k.result.points, [1000, 0, 1000, 0], 'der Partner setzt aus und bekommt dasselbe');
});

test('Untendurch: kein Trumpf und kein Stich', () => {
  const lage = ['CJ SQ', 'CK SA', 'CQ SK']; let t = setup(lage, { phase: 'ansage' }); t.act(0, 'unten'); assert.deepEqual(t.legal(0).map((a) => a.id), ['spielen', 'unten']); t.act(0, 'spielen'); assert.equal(t.state.trumpf, null); go(t, 'CJ CK CQ'); assert.ok(t.roundOver); assert.deepEqual(t.result.points, [500, 0, 0]); assert.deepEqual(t.result.feats[0], ['durch']);
  t = setup(['CA SQ', 'CK SA', 'CQ SK'], { phase: 'ansage', options: { untendurch: 1000 } }); t.act(0, 'unten'); t.act(0, 'spielen'); go(t, 'CA CK CQ'); assert.deepEqual(t.result.points, [-1000, 0, 0]);
});

test('Zu zweit: Das dritte Blatt zählt für niemanden', () => {
  const t = setup(['CA HA', 'CK HK'], { bid: 40, meld: [20, 0], blind: ['ST.0', 'SA.0'] }); go(t, 'CA CK'); assert.deepEqual(t.result.points, [60, 0]); assert.match(t.result.notes.map(say).join(), /noch 21 Augen/);
});

test('Falsche Karte mit der Spielhilfe „Foul“ verliert das Spiel für die Seite des Fehlers', () => {
  const lage = ['CK HA', 'CT CA HJ', 'HT SA']; const t = setup(lage, { bid: 200, meld: [40, 0, 0] }); t.setHelp(1, 'faul'); go(t, 'CK'); t.attempt(1, '?HJ.0'); assert.deepEqual(t.result.points, [290, 0, 0]); const x = setup(['CK HA CJ', 'CT HJ SA', 'HT SA ST'], { bid: 200, boss: 1, turn: 0, meld: [20, 0, 0] }); x.setHelp(1, 'faul'); go(x, 'CK'); x.attempt(1, '?SA.0'); assert.deepEqual(x.result.points, [20, -400, 0]);
});

test('Besondere Erfolge: Familie in Trumpf, große Meldung', () => {
  const t = setup(['CA HA', 'CK HK', 'CQ HQ'], { bid: 150 }); t.state.melds[0] = game.findMelds(deal(['HA HT HK HQ HJ'])[0], 'H', t.state.opt); t.state.melds[1] = game.findMelds(deal(['SQ SQ DJ DJ'])[0], 'H', t.state.opt); go(t, 'CA CK CQ'); assert.deepEqual(t.result.feats, [['familie'], [], []], 'ohne Stich zählt der doppelte Binokel nicht');
  const x = setup(['CK HA', 'CA HK', 'CQ HQ'], { bid: 150 }); x.state.melds[1] = game.findMelds(deal(['SQ SQ DJ DJ'])[0], 'H', x.state.opt); go(x, 'CK CA CQ'); assert.deepEqual(x.result.feats, [[], ['gebremst', 'gross'], ['gebremst']]);
  const h = (bid) => { const y = setup(['CA HA', 'CK HK', 'CQ HQ'], { bid }); y.state.melds[0] = { sum: 400, list: [] }; go(y, 'CA CK CQ'); return y.result.feats; }; assert.deepEqual(h(300), [['hoch'], [], []]); assert.equal(h(290), undefined);
});

test('Partie: Punktziel im Kreuz für beide Partner, feste Rundenzahl beim Wert 0', () => {
  const t = setup(['CJ HA', 'CK HK', 'CA HQ', 'CQ HJ'], { bid: 150, meld: [40, 20, 60, 40] }); t.totals = [900, 300, 900, 300]; go(t, 'CJ CK CA CQ'); assert.ok(t.over); assert.deepEqual(t.totals, [1050, 300, 1050, 300]); assert.equal(newTable(3, { ziel: 0 }).goal, null); assert.equal(newTable(3, { ziel: 1500 }).goal, 1500);
});

test('Gedachte Verteilungen passen zu allem, was der Sitz weiß', () => {
  const rng = makeRng(5); let kept = 0; let looked = 0; const seen = new Set();
  for (const [n, o] of [[3, {}], [3, { blatt: 48, stichzwang: 'trumpf' }], [4, {}], [4, { vier: 'aussetzen', offen: false }], [2, { stichzwang: 'nein' }], [3, { ab: 'vor', dabb: 'gross' }]]) for (let seed = 1; seed < 5; seed++) {
    const t = newTable(n, { ...o, mindest: 100 }, seed); let steps = 0;
    while (!t.roundOver) {
      if (t.auto()) { t.runAuto(); continue; } const turns = t.turns(); const seat = turns[0]; const s = t.state;
      if (steps++ % 4 === 0) for (let x = 0; x < n; x++) {
        const d = game.determinize(s, x, rng); seen.add(s.phase); assert.deepEqual(game.view(d, x), game.view(s, x)); assert.deepEqual(d.hands.map((h) => h.length), s.hands.map((h) => h.length)); assert.ok(!d.loose);
        const all = (y) => [...y.hands.flat(), ...y.weg, ...y.blind, ...(s.phase === 'reizen' ? y.dabb : [])].sort(); assert.deepEqual(all(d), all(s)); const lim = game.limits(s);
        d.hands.forEach((h, i) => { if (i === x) return; for (const c of h) assert.ok('7JQKTA'.indexOf(c[1]) <= lim[i][c[0]], 'Karte, die er nicht haben kann'); });
        if (s.art === 'trumpf' && s.phase === 'play') for (const i of s.seats) if (i !== x) { looked++; const start = [...d.hands[i], ...s.log.filter((y) => y.seat === i).map((y) => y.card)]; const m = game.findMelds(start, s.trumpf, s.opt); if (m.sum === s.melds[i].sum) kept++; for (const c of s.melds[i].list.flatMap((y) => y.cards)) assert.ok(start.includes(c), 'gemeldete Karte bleibt bei ihm'); }
        if (s.opt.offen && x !== s.boss && ['druecken', 'ansage', 'melden', 'zeigen'].includes(s.phase)) for (const c of s.dabb) assert.ok([...d.hands[s.boss], ...d.weg].includes(c), 'offener Dabb liegt beim Spieler');
      }
      const l = t.legal(seat); const pass = l.find((a) => a.id === 'weg'); t.act(seat, (pass && rng() < 0.6 ? pass : l.find((a) => a.id === 'druecken') || rng.pick(l)).id);
    }
  }
  assert.ok(kept / looked > 0.97, `nicht gemeldete Karten: ${kept} von ${looked}`); for (const p of ['reizen', 'druecken', 'ansage', 'play']) assert.ok(seen.has(p), p);
});

test('Der Rechenkern der KI spielt, meldet und rechnet ab wie game.js', () => {
  const lab = brain._lab; const rng = makeRng(9); const SUITS = 'CSHD';
  for (const [n, o] of [[3, {}], [3, { blatt: 48, stichzwang: 'trumpf', runden: 'sechs', familienpaar: true, acht: 'staffel' }], [4, { augen: 'einfach', familie: 'trumpf' }], [4, { stichzwang: 'nein', letzter: false }], [2, { doppelbinokel: 80, runden: 'genau' }]]) for (let seed = 1; seed < 13; seed++) {
    const t = newTable(n, { ...o, ab: 'nie' }, seed); const s = t.state; s.boss = seed % n; s.bid = 150 + seed * 10; s.phase = 'druecken'; s.hands[s.boss].push(...s.dabb); s.wahl = s.hands[s.boss].slice(0, s.dn); s.turn = s.boss; t.act(s.boss, 'druecken'); t.act(s.boss, `trumpf:${SUITS[seed % 4]}`); while (['melden', 'zeigen'].includes(s.phase)) for (const x of t.turns()) t.act(x, t.legal(x)[0].id);
    lab.table(s); lab.contract(s.boss, SUITS.indexOf(s.trumpf), 0, s.team); s._limits = game.limits(s); lab.setTable(s, s.boss); s.hands.forEach((h) => { const m = lab.maskOf(h); assert.equal(lab.meldOf(...m, SUITS.indexOf(s.trumpf)), game.findMelds(h, s.trumpf, s.opt).sum); });
    const h = new Int32Array(16); s.hands.forEach((x, i) => lab.maskOf(x).forEach((m, j) => { h[i * 4 + j] = m; })); lab.load({ h, weg: kit.sum(s.weg, (c) => (o.augen === 'einfach' ? { A: 10, T: 10, K: 5, Q: 5, J: 0 } : { A: 11, T: 10, K: 4, Q: 3, J: 2, 7: 0 })[c[1]]) });
    const faces = () => { lab.legal(lab.state().who); const out = new Set(); for (let x = 0; x < 4; x++) for (let b = 0; b < 12; b++) if (lab.L[x] >> b & 1) out.add(SUITS[x] + '7JQKTA'[b >> 1]); return [...out].sort(); };
    while (!t.roundOver) { if (t.auto()?.id === 'einsammeln') { t.runAuto(); continue; } const seat = s.turn; assert.equal(lab.state().who, seat); assert.deepEqual(faces(), [...new Set(game.playable(s, seat).map((c) => c.slice(0, 2)))].sort()); const c = rng.pick(game.playable(s, seat)); lab.play(seat, SUITS.indexOf(c[0]), '7JQKTA'.indexOf(c[1]) * 2 + Number(c[3])); if (t.auto()) t.runAuto(); else t.act(seat, `play:${c}`); }
    lab.settle(s.team, s.seats); assert.deepEqual([...lab.pay].slice(0, n).map((x) => x + 0), t.result.points.map((x) => x + 0), `${n} ${JSON.stringify(o)} ${seed}`);
  }
});

test('KI: spielt auf allen Stufen und mit Hausregeln erlaubte Züge bis zum Ende', () => {
  const rng = makeRng(3); const ms = {}; for (const l of [2, 3]) { ms[l] = brain._lab.SKILL[l].ms; brain._lab.SKILL[l].ms = 12; }
  for (const [n, options] of [[2, {}], [3, { blatt: 48, ab: 'vor', passen: 'geber' }], [4, { reizart: 'duell', dabb: 'gross' }], [4, { vier: 'aussetzen', stichzwang: 'nein', durchtrumpf: 'ohne' }], [3, { offen: false, ab: 'nie', augen: 'einfach', schritt: 50 }]]) for (let seed = 1; seed < 4; seed++) {
    const t = newTable(n, { ...options, ziel: 0 }, seed * 7, { rounds: 1 }); let steps = 0; while (!t.roundOver) { assert.ok(steps++ < 900, 'hängt'); if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const legal = t.legal(s); const id = legal.length === 1 ? legal[0].id : brain.choose({ seat: s, level: 1 + (s + seed) % 3, rng, legal, view: t.view(s), game, options: t.options, sample: () => t.sample(s, rng) }); assert.ok(legal.some((a) => a.id === id), `unerlaubt: ${id}`); const why = game.explain(t.state, s, id); assert.ok(why === null || (why.de && why.en)); t.act(s, id); }
  }
  for (const l of [2, 3]) brain._lab.SKILL[l].ms = ms[l];
});

test('KI: klare Lagen', () => {
  const rng = makeRng(1); const ask = (t, s, level = 3) => think(t, s, brain, level, rng);
  // Reizen: ein Riesenblatt bietet, ein leeres Blatt ist bei hohem Gebot weg
  const strong = newTable(3, {}, 4, { dealer: 2 }); const rest = kit.buildDeck(manifest.deck); const hand = deal(['HA HA HT HT HK HQ HJ CA CA SA DA CT'])[0]; const others = rest.filter((c) => !hand.includes(c)); Object.assign(strong.state, { hands: [hand, others.slice(0, 12), others.slice(12, 24)], dabb: others.slice(24) }); for (const l of [2, 3]) assert.match(ask(strong, 0, l), /^bid:/);
  const weak = newTable(3, {}, 4, { dealer: 2 }); const poor = deal(['CJ CT SJ ST HJ HQ DT DQ CQ SK DK SJ'])[0]; const left = rest.filter((c) => !poor.includes(c)); Object.assign(weak.state, { hands: [poor, left.slice(0, 12), left.slice(12, 24)], dabb: left.slice(24), bid: 300, boss: 1, bids: ['weg', 300, null].map((x, i) => (i ? x : null)) }); for (const l of [1, 2, 3]) assert.equal(ask(weak, 0, l), 'weg');
  // Drücken: Die Familie in Trumpf bleibt beisammen, kein Trumpf und kein Ass wird gedrückt
  const d = newTable(3, {}, 4, { dealer: 2 }); const many = deal(['HA HT HK HQ HJ HA HT CA CT CK SQ SJ DJ DK DT SA'])[0]; const back = rest.filter((c) => !many.includes(c)); Object.assign(d.state, { phase: 'druecken', boss: 0, turn: 0, bid: 200, bids: [200, 'weg', 'weg'], hands: [many, back.slice(0, 12), back.slice(12, 24)], dabb: many.slice(12) }); for (const l of [2, 3]) { const x = Table.restore(d.snapshot(), { game, manifest }); while (x.state.phase === 'druecken') x.act(0, ask(x, 0, l)); assert.ok(x.state.weg.every((c) => c[0] !== 'H' && c[1] !== 'A'), x.state.weg.join()); assert.equal(ask(x, 0, l), 'trumpf:H'); }
  // Spielen: dem Partner die Zehn geben, den Gegnern den Buben
  let t = setup(['CA SJ DJ', 'CJ SQ HJ', 'CT CK SA', 'CQ DK DQ']); go(t, 'CA CJ'); for (const l of [2, 3]) assert.equal(ask(t, 2, l), 'play:CT.0'); t = setup(['CA SJ DJ', 'CJ CT HJ', 'CQ CK SA', 'CQ DK DQ']); go(t, 'CA'); for (const l of [2, 3]) assert.equal(ask(t, 1, l), 'play:CJ.0');
  // Abgehen: aussichtslos geht ab, sicher spielt
  const give = (bid, meld) => { const x = setup(['CJ SJ DJ', 'HA CA SA', 'HT CT ST'], { bid, meld, phase: 'zeigen', ok: [false, false, false] }); return ask(x, 0); }; assert.equal(give(400, [100, 0, 0]), 'ab'); const sure = setup(['HA CA SA', 'HT CT ST', 'CJ SJ DJ'], { bid: 150, meld: [100, 0, 0], phase: 'zeigen', ok: [false, false, false] }); assert.equal(ask(sure, 0), 'spielen');
});

test('Lektionen laufen durch', () => { for (const l of read('lektionen.json').lessons) assert.deepEqual(runLesson({ game, manifest, brain }, l), []); });

/* ---------------------------------------------------------------- Profi (Stufe 4) */
/** Feste Zahl von Verteilungen und Runden statt Uhr, damit ein voller Rechner nichts ändert. Fehler im Gehirn fängt think() ab, deshalb werden sie hier gesammelt. */
const profi = makeBrain(kit); Object.assign(profi._lab.PROFI, { rounds: 200, most: 40 }); const failed = [];
const steady = { top: 4, choose(x) { try { const id = profi.choose(x); if (!x.legal.some((a) => a.id === id)) failed.push(`unerlaubt: ${id}`); return id; } catch (e) { failed.push(e.stack); throw e; } } };
const pro = (t, seat = t.turns()[0], seed = 5) => think(t, seat, steady, 4, makeRng(seed), { ms: 60000 });

test('Profi: spielt in jeder Spielart erlaubt zu Ende', () => {
  for (const [players, options] of [[3, {}], [2, {}], [4, {}], [3, { blatt: 48, offen: false }]]) {
    const t = new Table({ game, manifest, players, options, rounds: 1, single: true, seed: 11 }); let steps = 0;
    while (!t.roundOver) { assert.ok(steps++ < 600, 'hängt'); if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; t.act(s, pro(t, s, steps)); } assert.deepEqual(failed, [], JSON.stringify(options));
  }
});

test('Profi: hält die Zeit ein', (ctx) => {
  // Eine erfundene Uhr, die bei jedem Blick weiterläuft: So hängt nichts daran, wie schnell der Rechner ist.
  let clock = 0; ctx.mock.method(performance, 'now', () => (clock += 0.5)); const own = makeBrain(kit); const t = new Table({ game, manifest, players: 3, rounds: 1, single: true, seed: 12 }); const rng = makeRng(3); let steps = 0;
  while (!t.roundOver && steps++ < 70) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const from = clock; const id = think(t, s, own, 4, rng, { ms: 40 }); assert.ok(clock - from <= 44, `${id}: ${clock - from}`); t.act(s, id); }
});

test('Profi: klare Lagen, und das Endspiel rechnet sie genau', () => {
  let t = setup(['CA SJ DJ', 'CJ SQ HJ', 'CT CK SA', 'CQ DK DQ']); go(t, 'CA CJ'); assert.equal(pro(t), 'play:CT.0', 'dem Partner die Zehn'); t = setup(['CA SJ DJ', 'CJ CT HJ', 'CQ CK SA', 'CQ DK DQ']); go(t, 'CA'); assert.equal(pro(t), 'play:CJ.0', 'den Gegnern den Buben');
  const weak = newTable(3, {}, 4, { dealer: 2 }); const poor = deal(['CJ CT SJ ST HJ HQ DT DQ CQ SK DK SJ'])[0]; const left = kit.buildDeck(manifest.deck).filter((c) => !poor.includes(c)); Object.assign(weak.state, { hands: [poor, left.slice(0, 12), left.slice(12, 24)], dabb: left.slice(24), bid: 300, boss: 1, bids: [null, 300, null] }); assert.equal(pro(weak, 0), 'weg');
  // Die letzten Stiche gegen stures Durchprobieren aller Karten
  const lab = profi._lab; const rng = makeRng(5); const deck = []; for (let x = 0; x < 4; x++) for (let b = 2; b < 12; b++) deck.push([x, b]);
  for (let r = 0; r < 40; r++) {
    const n = [3, 3, 4, 2][r % 4]; const per = n === 4 ? 2 : 3; const team = n === 4 ? [0, 1, 0, 1] : null; const boss = r % n; const { state } = newTable(n, { stichzwang: ['voll', 'trumpf', 'nein'][r % 3] }, r); const ours = (s) => s === boss || (team && team[s] === team[boss]); const mix = kit.shuffle(deck, rng); const hands = Array.from({ length: n }, () => mix.splice(0, per)); lab.table(state); lab.contract(boss, r % 4, 0, team);
    const set = (path) => { lab.H.fill(0); hands.forEach((h, p) => h.forEach(([x, b]) => { lab.H[p * 4 + x] |= 1 << b; })); lab.fresh(r % n, per); for (const m of path) lab.play(...m); };
    const brute = (path) => { set(path); const { left: more, who } = lab.state(); if (!more) return state.seats.reduce((a, p) => a + (ours(p) ? lab.pts[p] : 0), 0); lab.legal(who); const list = []; for (let x = 0; x < 4; x++) for (let b = 0; b < 12; b++) if (lab.L[x] >> b & 1) list.push([who, x, b]); const all = list.map((m) => brute([...path, m])); return ours(who) ? Math.max(...all) : Math.min(...all); };
    const want = brute([]); set([]); lab.nextDeal(); assert.equal(lab.solve(0, -1, 9999), want);
  }
});
