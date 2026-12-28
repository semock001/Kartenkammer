/* Jass: Trumpfordnung, Bedienen, Weisen, Stöck, Faktoren, Bedanken, Coiffeur, Differenzler, Sidi Barrani, Hausregeln, KI. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, Tutor, kit, think, makeRng, defaultOptions, teamsOf, goalOf } from '../core/runtime.js';
import makeGame from '../packs/games/jass/game.js';
import makeBrain from '../packs/games/jass/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/jass/paket.json', import.meta.url)));
const lessons = JSON.parse(readFileSync(new URL('../packs/games/jass/lektionen.json', import.meta.url))).lessons;
const game = makeGame(kit); const brain = makeBrain(kit); const SEATS = [0, 1, 2, 3];
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.0`);
const newTable = (options = {}, seed = 1, more = {}) => new Table({ game, manifest, players: 4, options: { ...defaultOptions(manifest), ...options }, seed, ...more });
/** Lage mitten im Spiel: Sitz 0 hat gewählt und spielt aus, danach kommt 3, 2, 1. count: schon gespielte Stiche, pts: Punkte daraus. */
function setup(hands, type = 'H', { options = {}, turn = 0, seat = 0, count = 0, pts = [0, 0, 0, 0], tricks, base, ...rest } = {}) {
  const t = newTable({ erste: 'geber', weisen: 'ohne', ...options }, 1, { dealer: 1 }); const s = t.state;
  if (s.phase === 'ansage') { s.turn = seat; game.apply(s, seat, `trumpf:${type}`, { rng: makeRng(1), emit() {} }); }
  Object.assign(s, { hands: hands.map(ids), phase: 'play', first: turn, turn, winners: Array(count).fill(0), pts: pts.slice(), tricks: tricks || [count, 0, 0, 0], shown: {}, up: null, ...rest });
  if (base) { s.base = base.slice(); t.totals = [base[0], base[1], base[0], base[1]]; }
  return t;
}
const cards = (t, seat = t.state.turn) => t.legal(seat).filter((a) => a.card).map((a) => a.card.slice(0, 2)).sort().join(' ');
const set = (text) => text.split(' ').sort().join(' ');
const buttons = (t, seat = t.turns()[0]) => t.legal(seat).filter((a) => !a.card).map((a) => a.id);
/** Karten der Reihe nach legen, volle Stiche einsammeln. */
const go = (t, text) => { const events = []; for (const c of ids(text)) { events.push(...t.act(t.turns()[0], `karte:${c}`)); while (!t.roundOver && t.auto()) events.push(...t.runAuto()); } return events; };
const lay = (t, text) => { for (const c of ids(text)) t.act(t.turns()[0], `karte:${c}`); };
const opt = (options) => newTable(options).state.opt;
const melds = (text, options = {}) => game.melds(ids(text), opt(options)).map((m) => m.points).join('+');

/* ---------------------------------------------------------------- Geben und Wählen */
test('Geben: 36 Karten, neun für jeden, in der ersten Runde beginnt Schellen-Sieben', () => {
  for (let seed = 1; seed < 30; seed++) {
    const { state } = newTable({}, seed); assert.deepEqual(state.hands.map((h) => h.length), [9, 9, 9, 9]); assert.equal(new Set(state.hands.flat()).size, 36);
    assert.ok(state.hands[state.first].includes('D7.0')); assert.ok(newTable({ erste: 'rosen' }, seed).state.hands.findIndex((h) => h.includes('HT.0')) === newTable({ erste: 'rosen' }, seed).state.first);
    assert.equal(newTable({ erste: 'geber' }, seed, { dealer: 0 }).state.first, 3, 'gegen den Uhrzeigersinn'); assert.equal(newTable({ erste: 'geber', richtung: 'mit' }, seed, { dealer: 0 }).state.first, 1);
  }
});

test('Das Recht zu wählen wandert reihum, auch nach der Runde mit Schellen-Sieben', () => {
  const t = newTable({}, 3); const first = []; const rng = makeRng(2);
  for (let r = 0; r < 5; r++) { first.push(t.state.first); while (!t.roundOver) { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, rng.pick(t.legal(s)).id); } } t.nextRound(); }
  for (let i = 1; i < 5; i++) assert.equal(first[i], (first[i - 1] + 3) % 4);
});

test('Schieben: Der Partner muss wählen, ausgespielt wird trotzdem von der Vorhand', () => {
  const t = newTable({ erste: 'geber' }, 1, { dealer: 1 }); assert.deepEqual(t.turns(), [0]); assert.ok(buttons(t).includes('schieben')); t.act(0, 'schieben');
  assert.deepEqual(t.turns(), [2]); assert.ok(!buttons(t).includes('schieben')); assert.match(t.view(2).prompt.de, /geschoben/); assert.equal(game.tempting(t.state, 2)[0].id, 'schieben');
  t.act(2, 'trumpf:oben'); assert.equal(t.state.game.seat, 2); assert.equal(t.state.turn, 0);
  const u = newTable({ erste: 'geber', ausspiel: 'partner' }, 1, { dealer: 1 }); u.act(0, 'schieben'); u.act(2, 'trumpf:H'); assert.equal(u.state.turn, 2, 'Hausregel: Wer wählt, spielt aus');
});

test('Zur Wahl stehen vier Farben, Obenabe und Undenufe, auf Wunsch auch Slalom, Gusti und Mary', () => {
  assert.deepEqual(buttons(newTable()), ['trumpf:C', 'trumpf:S', 'trumpf:H', 'trumpf:D', 'trumpf:oben', 'trumpf:unten', 'schieben']); assert.deepEqual(buttons(newTable({ obenunten: false })), ['trumpf:C', 'trumpf:S', 'trumpf:H', 'trumpf:D', 'schieben']);
  const t = newTable({ slalom: true, gusti: true, mary: true }); const s = t.turns()[0]; assert.deepEqual(buttons(t).slice(6), ['trumpf:slalom', 'trumpf:gusti', 'trumpf:mary', 'schieben']);
  t.act(s, 'trumpf:slalom'); assert.deepEqual(buttons(t), ['trumpf:slalomo', 'trumpf:slalomu', 'zurueck']); t.act(s, 'zurueck'); assert.ok(buttons(t).includes('schieben')); t.act(s, 'trumpf:slalom'); t.act(s, 'trumpf:slalomu'); assert.equal(t.state.game.type, 'slalomu');
});

/* ---------------------------------------------------------------- Stiche */
const winner = (trick, type, count = 0, options = {}) => { const t = setup(trick.split(' '), type, { count, options }); const [a, b, c, d] = trick.split(' '); lay(t, [a, d, c, b].join(' ')); t.runAuto(); return t.state.winners.at(-1); };
test('Trumpf von oben: Bube, Neun, Ass, König, Dame, Zehn, 8, 7, 6', () => {
  const order = ['HJ', 'H9', 'HA', 'HK', 'HQ', 'HT', 'H8', 'H7', 'H6'];
  for (let i = 1; i < 9; i++) { assert.equal(winner(`${order[i]} ${order[i - 1]} C6 D6`, 'H'), 1); assert.equal(winner(`${order[i - 1]} ${order[i]} C6 D6`, 'H'), 0); }
  assert.equal(winner('CA H6 C6 D6', 'H'), 1, 'Trumpf sticht'); assert.equal(winner('C6 DA SA C7', 'H'), 3, 'fremde Farbe sticht nicht');
});

test('Obenabe, Undenufe, Slalom, Gusti und Mary: Mal gewinnt hoch, mal tief', () => {
  const trick = 'C9 CA C6 CQ'; const all = { options: { slalom: true, gusti: true, mary: true } };
  const tops = (type, options) => SEATS.concat(4, 5, 6, 7).map((n) => (winner(trick, type, n, { ...all.options, ...options }) === 1 ? 'h' : 't')).join('');
  assert.equal(tops('oben'), 'hhhhhhhh'); assert.equal(tops('unten'), 'tttttttt'); assert.equal(tops('slalomo'), 'hthththt'); assert.equal(tops('slalomu'), 'thththth');
  assert.equal(tops('gusti'), 'hhhhtttt'); assert.equal(tops('mary'), 'tttthhhh'); assert.equal(tops('gusti', { wechsel: 5 }), 'hhhhhttt');
});

test('Kartenwerte: In jedem Spiel sind es 152 Punkte, dazu 5 für den letzten Stich', () => {
  const all = kit.buildDeck(manifest.deck); const v = (type, card, options) => game.eyes(`${card}.0`, { type, turn: 4 }, opt(options));
  for (const undenwert of ['sechs', 'ass']) for (const type of ['C', 'S', 'H', 'D', 'oben', 'unten', 'slalomo', 'slalomu', 'gusti', 'mary']) assert.equal(kit.sum(all, (c) => game.eyes(c, { type, turn: 4 }, opt({ undenwert }))), 152, type);
  assert.deepEqual(['HJ', 'H9', 'HT', 'H8'].map((c) => v('H', c)), [20, 14, 10, 0]); assert.deepEqual(['HJ', 'H9', 'H8'].map((c) => v('C', c)), [2, 0, 0]); assert.deepEqual(['H8', 'HA', 'H6'].map((c) => v('oben', c)), [8, 11, 0]);
  assert.deepEqual(['H8', 'HA', 'H6'].map((c) => v('unten', c)), [8, 0, 11]); assert.deepEqual(['HA', 'H6'].map((c) => v('unten', c, { undenwert: 'ass' })), [11, 0]); assert.deepEqual(['HA', 'H6'].map((c) => v('mary', c)), [0, 11]); assert.deepEqual(['HA', 'H6'].map((c) => v('gusti', c)), [11, 0]);
});

test('Bedienen oder stechen: Trumpf darf man immer legen', () => {
  const t = setup(['CA', 'C6 D8', 'D7 S8', 'C7 CK H6 DA'], 'H'); go(t, ''); lay(t, 'CA'); assert.equal(cards(t), set('C7 CK H6')); assert.match(t.view(3).why['DA.0'].de, /Kreuz bedienen oder stechen/); assert.match(t.view(3).prompt.de, /bedienen oder stechen/);
  lay(t, 'H6'); assert.equal(cards(t), set('D7 S8'), 'ohne Kreuz und ohne Trumpf: freie Wahl');
  const o = setup(['CA', 'C6', 'D7 S8', 'C7 H6'], 'oben'); lay(o, 'CA'); assert.equal(cards(o), 'C7', 'ohne Trumpf muss man bedienen');
});

test('Der Buur ist frei: Als einziger Trumpf muss er nicht zugegeben werden', () => {
  const t = setup(['HA', 'H6', 'HJ H7 C8', 'HJ C7 DA'], 'H'); t.state.hands[2] = ids('H8 H7 C8'); lay(t, 'HA'); assert.equal(cards(t), set('HJ C7 DA')); assert.match(t.view(3).prompt.de, /nur den Buur/);
  lay(t, 'C7'); assert.equal(cards(t), set('H8 H7'), 'mit anderem Trumpf gilt die Pflicht'); assert.match(t.view(2).why['C8.0'].de, /Trumpf bedienen/);
  const u = setup(['HA', 'H6', 'C6', 'HJ H7 C8'], 'H'); lay(u, 'HA'); assert.equal(cards(u), set('HJ H7'));
});

test('Untertrumpfen: nur mit lauter Trümpfen, streng nur im Notfall, oder immer', () => {
  const at = (hand, untertrumpf) => { const t = setup(['C6', hand, 'C9', 'HT'], 'H', { options: { untertrumpf } }); lay(t, 'C6 HT C9'); return [cards(t), t.view(1).why]; };
  const [list, why] = at('CK H7 HQ DA', 'nurtrumpf'); assert.equal(list, set('CK HQ')); assert.match(why['H7.0'].de, /Untertrumpfen/); assert.equal(at('H7 HQ DA', 'nurtrumpf')[0], set('HQ DA')); assert.equal(at('H7 DA', 'nurtrumpf')[0], 'DA');
  assert.equal(at('H7 HQ', 'nurtrumpf')[0], set('H7 HQ')); assert.equal(at('H7 HQ', 'not')[0], 'HQ'); assert.equal(at('H7 H6', 'not')[0], set('H7 H6')); assert.equal(at('CK H7 DA', 'frei')[0], set('CK H7'));
  const t = setup(['HT', 'H6 H9 C8', 'H8', 'HA'], 'H'); lay(t, 'HT HA H8'); assert.equal(cards(t), set('H6 H9'), 'auf Trumpf darf man drunter bleiben');
});

/* ---------------------------------------------------------------- Weisen */
test('Weise finden: Folgen, vier Gleiche, jede Karte zählt einmal', () => {
  assert.equal(melds('C6 C7 C8 D9 DT HJ HK SA S6'), '20'); assert.equal(melds('C9 CT CJ CQ D6 D7 D8 SA S6'), '50+20'); assert.equal(melds('C6 C7 C8 C9 CT D7 D9 SA S6'), '100'); assert.equal(melds('C6 C7 C8 C9 CT CJ CQ CK CA'), '300'); assert.equal(melds('C6 C7 C8 C9 CT CJ CQ CK CA', { langefolge: 'hundert' }), '100');
  assert.equal(melds('CJ SJ HJ DJ C6 C8 D6 S8 H8'), '200'); assert.equal(melds('C9 S9 H9 D9 C6 D7 HK SK SA'), '150'); assert.equal(melds('CT ST HT DT C6 D7 HK SK SA'), '100'); assert.equal(melds('C8 S8 H8 D8 C6 DT HK SK SA'), ''); assert.equal(melds('C8 S8 H8 D8 C6 DT HK SK SA', { vierkleine: true }), '100');
  const both = 'CJ SJ HJ DJ CQ CK CA D6 S8'; assert.equal(melds(both), '200+20', 'Dame, König, Ass bleiben als Dreiblatt'); assert.equal(melds(both, { doppelweis: true }), '200+50'); assert.equal(melds('CK SK HK DK CA CQ D6 S8 S7'), '100'); assert.equal(melds('CK SK HK DK CA CQ D6 S8 S7', { doppelweis: true }), '100+20');
});

test('Vergleich: Punkte, Länge, Höhe, Trumpf, bei Undenufe die tiefere Karte', () => {
  const o = opt(); const m = (text) => game.melds(ids(text), o)[0]; const cmp = (a, b, type = 'H', p = o) => Math.sign(game.compare(m(a), m(b), { type, turn: 4 }, p));
  assert.equal(cmp('C6 C7 C8 C9', 'SQ SK SA'), 1); assert.equal(cmp('C6 C7 C8 C9 CT', 'CA SA HA DA'), 1, 'gleiche Punkte: mehr Karten'); assert.equal(cmp('CK SK HK DK', 'CQ SQ HQ DQ'), 1); assert.equal(cmp('C9 S9 H9 D9', 'CA SA HA DA'), 1);
  assert.equal(cmp('CQ CK CA', 'SJ SQ SK'), 1); assert.equal(cmp('CJ CQ CK', 'HJ HQ HK'), -1, 'Trumpf geht vor'); assert.equal(cmp('CJ CQ CK', 'SJ SQ SK'), 0);
  assert.equal(cmp('C6 C7 C8', 'SQ SK SA', 'unten'), 1); assert.equal(cmp('C6 C7 C8', 'SQ SK SA', 'unten', opt({ weisunten: false })), -1); assert.equal(cmp('C6 C7 C8', 'SQ SK SA', 'oben'), -1);
});

/** Erster Stich mit Weisen: Sitz 0 hat ein Vierblatt, Sitz 3 ein Dreiblatt bis zum Ass, Sitz 2 ein kleines Dreiblatt. */
const WEIS = ['C6 C7 C8 C9 DA', 'SA SJ D8 D9 HQ', 'D6 D7 D8 S7 HK', 'SQ SK SA H6 DT'].map((h, i) => (i === 1 ? 'ST SJ DJ D9 HQ' : h));
const weisen = (options = {}, say = [0, 3, 2]) => {
  const t = setup(WEIS, 'H', { options: { weisen: 'hoechster', ...options } }); const events = [];
  for (const [seat, card] of [[0, 'DA'], [3, 'DT'], [2, 'D8'], [1, 'D9']]) { if (buttons(t, seat).includes('weisen')) events.push(...t.act(seat, say.includes(seat) ? 'weisen' : 'still')); events.push(...t.act(seat, `karte:${card}.0`)); }
  events.push(...t.runAuto()); return { t, events };
};
test('Weisen: vor der ersten Karte gefragt, nur das Team mit dem höchsten Weis zählt', () => {
  const s = setup(WEIS, 'H', { options: { weisen: 'hoechster' } }); assert.deepEqual(buttons(s, 0), ['weisen', 'still']); assert.equal(cards(s, 0), '', 'erst die Antwort, dann die Karte'); assert.match(s.legal(0)[0].label.de, /Vierblatt \(50\)/); assert.equal(s.view(0).zones.find((z) => z.id === 'hand0').cards.filter((c) => c.set).length, 4);
  const { t, events } = weisen(); assert.deepEqual(events.filter((e) => e.type === 'say').map((e) => e.text.de), ['Vierblatt!', 'Dreiblatt!', 'Dreiblatt!']);
  assert.equal(t.state.phase, 'zeigen'); assert.deepEqual(t.state.weisen, [70, 0], 'beide Partner zählen'); const v = t.view(1); assert.deepEqual(v.zones.filter((z) => z.kind === 'row').map((z) => z.cards.length), [4, 3]); assert.match(v.prompt.de, /Gegner haben den höchsten Weis: 70/);
  assert.equal(v.zones.flatMap((z) => z.cards).filter((c) => c.face?.startsWith('S')).length, 2, 'das unterlegene Dreiblatt bleibt geheim, zu sehen sind nur die eigenen Karten'); t.runAuto(); assert.equal(t.state.phase, 'play'); assert.deepEqual(buttons(t, t.state.turn), [], 'gefragt wird nur im ersten Stich');
});

test('Weisen als Hausregel: alle zählen, gar nicht, nur mit Stich; Schweigen bringt nichts', () => {
  assert.deepEqual(weisen({ weisen: 'alle' }).t.state.weisen, [70, 20]); assert.deepEqual(weisen({}, [3]).t.state.weisen, [0, 20]); assert.equal(weisen({}, []).t.state.weisen, null);
  const none = setup(WEIS, 'H'); assert.deepEqual(buttons(none, 0), []);
  // Sitz 3 hat den höchsten Weis, aber noch keinen Stich
  const t = weisen({ weisstich: true }, [3]).t; assert.equal(game.worth(t.state, 1), 0); t.state.tricks[3] = 1; assert.equal(game.worth(t.state, 1), 20); assert.equal(game.worth(weisen({}, [3]).t.state, 1), 20);
});

test('Stöck: König und Dame in Trumpf bringen 20, sobald die zweite Karte liegt', () => {
  const run = (options, type = 'H') => { const t = setup(['HK HQ CA', 'DA DT D9', 'D6 D7 D8', 'S6 S7 S8'], type, { options }); const a = go(t, 'HK S6 D6 DA'); assert.ok(!a.some((e) => e.type === 'bonus')); const b = go(t, 'HQ'); return [t.state.stoeck, b.some((e) => e.type === 'bonus' && e.value === 20), game.worth(t.state, 0)]; };
  assert.deepEqual(run({}), [0, true, 35]); assert.deepEqual(run({ stoeck: false }), [null, false, 15]); assert.deepEqual(run({}, 'C').slice(0, 2), [null, false], 'nur in Trumpf');
  const t = setup(['HK CA', 'C6 C7', 'HQ D7', 'S6 S7'], 'H'); go(t, 'HK S6 HQ C6'); assert.equal(t.state.stoeck, null, 'nicht, wenn sie verteilt sind');
});

/* ---------------------------------------------------------------- Faktoren und Abrechnung */
test('Faktoren: einfach, klassisch, Treppe', () => {
  const f = (options, list) => { const { state } = newTable({ slalom: true, gusti: true, mary: true, ...options }); return list.map((t) => game.factorOf(state, t)).join(''); }; const all = ['C', 'S', 'D', 'H', 'oben', 'unten', 'slalomo', 'gusti', 'mary'];
  assert.equal(f({}, all), '122133444'); assert.equal(f({ slalomfaktor: 3 }, all), '122133333'); assert.equal(f({ doppelt: 'schwarz' }, all), '221133444'); assert.equal(f({ faktoren: 'einfach' }, all), '111111111'); assert.equal(f({ faktoren: 'treppe' }, all), '123456789');
});

/** Letzter Stich einer Runde: Sitz 0 gewinnt ihn mit Herz-Ass und Kleinkram (11 und 5 Punkte). */
const last = (type, more) => { const t = setup(['HA', 'C6', 'D6', 'D7'], type, { count: 8, ...more }); go(t, 'HA D7 D6 C6'); return t.result; };
test('Abrechnung: Stiche, Weis und Stöck mal Faktor, beide Partner bekommen dasselbe', () => {
  const r = last('S', { pts: [41, 60, 0, 40], tricks: [3, 3, 0, 2], weisen: [0, 50], weis: [[], [], [], []], stoeck: 2, options: { weisen: 'hoechster' } });
  assert.deepEqual(r.points, [(41 + 16 + 20) * 2, 300, 154, 300]); assert.deepEqual(r.winners, [1, 3]); assert.equal(r.title.de, '{s1} und {s3}: 300 zu 154'); assert.deepEqual(r.lines.map((l) => l.value), ['57', '+20', '× 2', '100', '+50', '× 2']);
  assert.deepEqual(last('S', { pts: [41, 60, 0, 40], tricks: [3, 3, 0, 2], weisen: [0, 50], weis: [[], [], [], []], stoeck: 2, options: { weisen: 'hoechster', weiseinfach: true } }).points, [134, 250, 134, 250], 'Weis und Stöck ohne Faktor');
});

test('Match: 100 extra, Kontermatch 200, oder ohne Zuschlag. Erfolg \'match\'', () => {
  const all = { pts: [141, 0, 0, 0] }; const r = last('H', all); assert.deepEqual(r.points, [257, 0, 257, 0]); assert.deepEqual(r.feats, [['match', 'satt'], [], ['match', 'satt'], []]); assert.deepEqual(last('H', { ...all, options: { match: 0 } }).points, [157, 0, 157, 0]);
  assert.deepEqual(last('H', { ...all, seat: 1, options: { kontermatch: true } }).points, [357, 0, 357, 0]); assert.deepEqual(last('H', { ...all, seat: 1 }).points, [257, 0, 257, 0]); assert.deepEqual(last('H', { ...all, options: { kontermatch: true } }).points, [257, 0, 257, 0], 'nur gegen den Ansager');
});

test('Hundert gewiesen gibt den Erfolg \'hundert\', aber nur, wenn der Weis zählt', () => {
  const run = (weisen, points = 100) => last('H', { pts: [60, 41, 0, 40], tricks: [4, 2, 0, 2], weisen, weis: [[{ kind: 'folge', n: 5, points, cards: [] }], [], [], []], options: { weisen: 'hoechster' } }).feats; assert.deepEqual(run([100, 0]), [['hundert'], [], [], []]); assert.equal(run([0, 150]), undefined); assert.equal(run([50, 0], 50), undefined);
});

test('Kontra und Rekontra: erst die Gegner, dann die eigene Seite', () => {
  const t = newTable({ erste: 'geber', kontra: true }, 1, { dealer: 1 }); t.act(0, 'trumpf:oben'); assert.equal(t.state.phase, 'kontra'); assert.deepEqual(t.turns(), [1, 3]); t.act(3, 'weiter'); assert.deepEqual(t.turns(), [1]); t.act(1, 'kontra'); assert.deepEqual(t.turns(), [0, 2]); assert.equal(game.factor(t.state), 6);
  t.act(2, 'kontra'); assert.equal(t.state.phase, 'play'); assert.equal(game.factor(t.state), 12); assert.equal(t.state.turn, 0); const u = newTable({ kontra: true }, 1); const s = u.turns()[0]; u.act(s, 'trumpf:C'); for (const x of u.turns()) u.act(x, 'weiter'); assert.equal(u.state.phase, 'play'); assert.equal(game.factor(u.state), 1);
});

/* ---------------------------------------------------------------- Bedanken */
const near = (options, base, more = {}) => setup(['HA C9', 'C6 C8', 'D6 D7', 'S6 S7'], 'H', { count: 3, base, options: { ziel: 1000, ...options }, pts: [20, 0, 0, 0], ...more });
test('Bedanken: Am Ziel ist sofort Schluss', () => {
  const t = near({}, [970, 980]); const events = go(t, 'HA S6 D6 C6'); assert.ok(t.over); assert.equal(t.state.dank, 0); assert.ok(events.some((e) => e.text?.de === 'Bedankt!')); assert.deepEqual(t.totals, [1001, 980, 1001, 980]); assert.match(t.result.title.de, /Bedankt/); assert.match(t.result.notes[0].de, /nicht mehr gespielt/);
  const u = near({}, [960, 980]); go(u, 'HA S6 D6 C6'); assert.ok(!u.roundOver); const w = near({ bedanken: 'ende' }, [970, 980]); go(w, 'HA S6 D6 C6'); assert.ok(!w.roundOver, 'Hausregel: Die Runde wird zu Ende gespielt');
  assert.match((() => { const x = near({}, [990, 400]); go(x, 'HA S6 D6 C6'); return x.result.notes.at(-1).de; })(), /Schneider/);
});

test('Selbst bedanken: Punkte bleiben verdeckt, eine falsche Meldung kostet die Runde', () => {
  const t = near({ bedanken: 'selbst' }, [970, 980]); assert.equal(t.view(0).score, null); assert.equal(t.view(0).meters[0].value, 970); go(t, 'HA S6 D6 C6'); assert.ok(!t.roundOver); assert.ok(!/Punkte/.test(t.view(0).prompt.de)); assert.ok(buttons(t, 2).includes('bedanken'), 'auch der Partner darf');
  t.act(2, 'bedanken'); assert.ok(t.over); assert.deepEqual(t.result.winners, [0, 2]); const u = near({ bedanken: 'selbst' }, [900, 980]); go(u, 'HA S6 D6 C6'); u.act(0, 'bedanken'); assert.deepEqual(u.result.points, [0, 157, 0, 157]); assert.match(u.result.lines[0].label.de, /Zu früh bedankt/); assert.deepEqual(buttons(near({ bedanken: 'selbst' }, [500, 980]), 0), [], 'der Knopf kommt erst, wenn das Ziel in Reichweite ist');
});

test('Reihenfolge: Stöck, Weis, Stich oder Stöck, Stich, Weis', () => {
  const run = (reihenfolge) => { const t = setup(['DA C9 CT', 'D9 SJ S7', 'D8 S6 S8', 'DT SQ SK'], 'H', { options: { weisen: 'hoechster', ziel: 1000, reihenfolge }, base: [980, 985] }); t.state.hands[3].push('SA.0'); go(t, 'DA'); t.act(3, 'weisen'); lay(t, 'DT D8 D9'); t.runAuto(); assert.ok(t.roundOver); return t.state.dank; };
  assert.equal(run('weis'), 1, 'Der Weis bringt das andere Team zuerst ans Ziel'); assert.equal(run('stich'), 0);
});

test('Ohne Punktziel (Tagesaufgabe) läuft eine Runde ganz normal', () => { const t = newTable({}, 4, { single: true, rounds: 1 }); const rng = makeRng(3); assert.equal(t.state.goal, null); while (!t.roundOver) { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, rng.pick(t.legal(s)).id); } } assert.equal(t.state.winners.length, 9); assert.ok(t.over); });

/* ---------------------------------------------------------------- Coiffeur */
test('Coiffeur: Jedes Team spielt jedes Feld einmal, Punkte nur für das wählende Team', () => {
  assert.equal(goalOf(manifest, { art: 'coiffeur' }), null); const t = newTable({ art: 'coiffeur', felder: 'kurz' }, 5); const rng = makeRng(5); const seen = [new Set(), new Set()]; let sums = [0, 0];
  while (!t.over) {
    if (t.roundOver) t.nextRound(); const s = t.state; const sheet = kit.clone(s.sheet);
    while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } const x = t.turns()[0]; const list = t.legal(x); if (s.phase === 'ansage') for (const a of list) if (a.id !== 'schieben') assert.ok(!(a.id.slice(7) in sheet[x % 2])); t.act(x, rng.pick(list).id); }
    const team = s.game.seat % 2; seen[team].add(s.game.type); assert.equal(s.game.factor, ['C', 'S', 'D', 'H', 'oben', 'unten'].indexOf(s.game.type) + 1); const own = s.pts[team] + s.pts[team + 2] + (s.tricks[team] + s.tricks[team + 2] === 9 ? 100 : 0); assert.equal(t.result.points[team], own * s.game.factor); assert.equal(t.result.points[1 - team], 0); sums[team] += own * s.game.factor;
  }
  assert.equal(t.round, 12); assert.deepEqual(seen.map((x) => x.size), [6, 6]); assert.deepEqual(t.totals.slice(0, 2), sums); assert.equal(newTable({ art: 'coiffeur', felder: 'kurz' }).view(0).round.de, 'Runde 1 von 12');
});

test('Coiffeur: sieben Felder mit Slalom, neun mit Gusti und Mary, Weisen nur auf Wunsch', () => {
  const list = (felder) => buttons(newTable({ art: 'coiffeur', felder })).slice(6, -1); assert.deepEqual(list('kurz'), []); assert.deepEqual(list('mittel'), ['trumpf:slalom']); assert.deepEqual(list('lang'), ['trumpf:slalom', 'trumpf:gusti', 'trumpf:mary']); assert.match(newTable({ art: 'coiffeur' }).legal(newTable({ art: 'coiffeur' }).turns()[0])[0].label.de, /×1/);
  const o = (coiffeurweis) => { const x = opt({ art: 'coiffeur', coiffeurweis }); return [x.weisen, x.stoeck]; }; assert.deepEqual(o(false), ['ohne', false]); assert.deepEqual(o(true), ['hoechster', true]);
  const t = newTable({ art: 'coiffeur' }, 1, { carry: { sheet: [{ slalom: 500 }, {}] }, dealer: 1 }); t.state.turn = 0; assert.ok(!buttons(t, 0).includes('trumpf:slalom'), 'beide Slaloms sind ein Feld');
});

/* ---------------------------------------------------------------- Differenzler */
test('Differenzler: jeder für sich, geheime Ansage, der Abstand ist die Strafe. Erfolg \'genau\'', () => {
  assert.equal(teamsOf(manifest, 4, { art: 'differenzler' }), null); assert.deepEqual(teamsOf(manifest, 4, {}), [0, 1, 0, 1]); const t = newTable({ art: 'differenzler' }, 6); assert.equal(t.teams, null); assert.equal(t.goal, null); assert.deepEqual(t.turns(), SEATS); assert.equal(t.state.game.type, t.state.hands[t.state.dealer][8][0], 'die letzte Karte des Gebers ist Trumpf');
  assert.equal(t.legal(0).length, 158); t.act(2, 'ansage:40'); assert.deepEqual(t.turns(), [0, 1, 3]); assert.ok(!JSON.stringify(t.view(0).seats).includes('40')); assert.ok(JSON.stringify(t.view(2).seats).includes('Ansage 40')); for (const s of [0, 1, 3]) t.act(s, 'ansage:20'); assert.equal(t.state.phase, 'play');
  Object.assign(t.state, { hands: ['HA', 'C6', 'D6', 'S6'].map(ids), game: { type: 'H', seat: null, factor: 1, turn: 4 }, winners: Array(8).fill(1), turn: 0, pts: [20, 50, 41, 30], tricks: [2, 3, 2, 1], guess: [36, 60, 40, 30] }); go(t, 'HA S6 D6 C6');
  assert.deepEqual(t.result.points, [0, -10, -1, 0]); assert.deepEqual(t.result.winners, [0, 3]); assert.deepEqual(t.result.feats, [['genau'], [], [], ['genau']]); assert.ok(!t.over);
});

test('Differenzler: Rundenzahl, offene Ansage, Trumpf der Reihe nach', () => {
  const play = (t, rng = makeRng(1)) => { while (!t.over) { if (t.roundOver) t.nextRound(); else if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, rng.pick(t.legal(s)).id); } } return t; };
  assert.equal(play(newTable({ art: 'differenzler', runden: 4 }, 2)).round, 4); const t = newTable({ art: 'differenzler', offen: true }, 2); assert.equal(t.turns().length, 1); const s = t.turns()[0]; t.act(s, 'ansage:33'); assert.ok(JSON.stringify(t.view((s + 1) % 4).seats).includes('33')); assert.deepEqual(t.turns(), [(s + 3) % 4]);
  const kinds = (trumpfwahl) => { const x = newTable({ art: 'differenzler', trumpfwahl, runden: 8 }, 2); const out = []; const rng = makeRng(1); while (!x.over) { out.push(x.state.game.type); while (!x.roundOver) { if (x.auto()) x.runAuto(); else { const q = x.turns()[0]; x.act(q, rng.pick(x.legal(q)).id); } } if (!x.over) x.nextRound(); } return out.join(' '); };
  assert.equal(kinds('reihe4'), 'C S H D C S H D'); assert.equal(kinds('reihe6'), 'C S H D oben unten C S');
});

/* ---------------------------------------------------------------- Sidi Barrani */
test('Sidi Barrani: höher bieten, drei „Weiter“ beenden es, viermal heißt neu geben', () => {
  const t = newTable({ art: 'sidi', erste: 'geber' }, 1, { dealer: 1 }); const bid = (type, n) => { const s = t.turns()[0]; t.act(s, `farbe:${type}`); t.act(s, `bieten:${n}`); }; assert.ok(!buttons(t).some((x) => x.startsWith('bieten'))); bid('H', 80); assert.deepEqual(t.turns(), [3]); t.act(3, 'farbe:C'); assert.ok(!buttons(t).includes('bieten:80') && buttons(t).includes('bieten:90') && buttons(t).includes('bieten:257')); t.act(3, 'zurueck');
  assert.equal(JSON.stringify(t.view(2)).includes('Kreuz'), false); bid('oben', 100); for (const s of [2, 1, 0]) t.act(s, 'weiter'); assert.equal(t.state.phase, 'kontra'); assert.deepEqual(t.state.bid, { seat: 3, points: 100, type: 'oben' }); assert.deepEqual(t.turns(), [0, 2]); assert.equal(t.state.game.factor, 1); assert.equal(opt({ art: 'sidi', doppeln: false }).kontra, false);
  const n = newTable({ art: 'sidi' }, 1); const before = n.state.hands.flat().join(); for (let i = 0; i < 4; i++) n.act(n.turns()[0], 'weiter'); assert.equal(n.state.phase, 'neu'); n.runAuto(); assert.equal(n.state.phase, 'steigern'); assert.notEqual(n.state.hands.flat().join(), before); const m = newTable({ art: 'sidi', doppeln: false }, 1); const s = m.turns()[0]; m.act(s, 'farbe:D'); m.act(s, 'bieten:257'); assert.equal(m.state.phase, 'play', 'höher als Match geht nicht');
});

test('Sidi Barrani: Das Gebot geht an die, die es geschafft oder verhindert haben', () => {
  const end = (points, pts, kontra = []) => { const t = setup(['HA', 'C6', 'D6', 'S6'], 'H', { options: { art: 'sidi' }, count: 8, pts, tricks: [4, 2, 0, 2], game: { type: 'H', seat: 0, factor: 1, turn: 4 }, bid: { seat: 0, points, type: 'H' }, kontra }); go(t, 'HA S6 D6 C6'); return t.result.points; };
  assert.deepEqual(end(100, [84, 57, 0, 0]), [200, 57, 200, 57]); assert.deepEqual(end(110, [84, 57, 0, 0]), [100, 167, 100, 167]); assert.deepEqual(end(100, [84, 57, 0, 0], [1]), [300, 57, 300, 57]); assert.deepEqual(end(100, [80, 61, 0, 0], [1, 0]), [96, 461, 96, 461]);
});

/* ---------------------------------------------------------------- Foul, Ansicht, gedachte Verteilungen */
test('Foul: Die Runde ist verloren, im Differenzler kostet es 157', () => {
  const run = (options) => { const t = newTable(options, 5); t.setHelp(0, 'faul'); const rng = makeRng(3); for (let i = 0; i < 400 && !t.roundOver; i++) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const x = t.state.phase === 'play' && s === 0 && t.tries(0).find((a) => a.id[0] === '?'); if (x) { assert.ok(x.why?.de || t.view(0).prompt.de); t.attempt(0, x.id); break; } t.act(s, rng.pick(t.legal(s)).id); } assert.equal(t.state.foul, 0); return t.result; };
  const r = run({}); assert.equal(r.points[0], 0); assert.ok(r.points[1] >= 157); assert.deepEqual(run({ art: 'differenzler' }).points, [-157, 0, 0, 0]); assert.ok(run({ art: 'sidi' }).points[1] >= 0); assert.ok(run({ art: 'coiffeur' }).points.every((p) => p % 157 === 0));
});

test('Gedachte Verteilungen passen zu allem, was der Sitz weiß', () => {
  const rng = makeRng(8); let loose = 0; let n = 0; let melds2 = 0;
  for (let r = 0; r < 90; r++) {
    const t = newTable({ ...(r % 3 === 1 ? { weisen: 'alle' } : {}), art: ['schieber', 'schieber', 'differenzler', 'sidi'][r % 4], untertrumpf: rng.pick(['nurtrumpf', 'not', 'frei']) }, 100 + r);
    for (let i = 0; i < 70 && !t.roundOver; i++) {
      if (!t.auto() && i % 3 === 0) for (const s of SEATS) {
        const d = t.sample(s, rng); n++; if (d.loose) loose++; assert.deepEqual(game.view(d, s), game.view(t.state, s)); assert.deepEqual(d.hands.map((h) => h.length), t.state.hands.map((h) => h.length)); assert.deepEqual(d.hands.flat().sort(), t.state.hands.flat().sort());
        // Wer nicht bedient hat, bekommt die Farbe nicht (außer dem Buur); gezeigte Karten bleiben
        const { log } = d; const T = game.trumpOf(d.game); log.forEach((x, k) => { const lead = log[k - k % 4].card[0]; if (x.card[0] !== lead && (x.card[0] !== T || lead === T)) assert.ok(d.hands[x.seat].every((c) => c[0] !== lead || (lead === T && c[1] === 'J'))); }); for (const c in d.shown) for (const p of SEATS) if (p !== d.shown[c]) assert.ok(!d.hands[p].includes(c));
        for (const p of SEATS) for (const w of d.weis[p] || []) { melds2++; for (const c of w.cards) assert.ok(d.hands[p].includes(c) || log.some((x) => x.seat === p && x.card === c), 'der gemeldete Weis liegt wirklich dort'); }
      }
      if (t.auto()) t.runAuto(); else { const s = rng.pick(t.turns()); const list = t.legal(s); t.act(s, (list.find((a) => a.id === 'weisen') || rng.pick(list)).id); }
    }
  }
  assert.ok(melds2 > 200); assert.equal(loose, 0, `${loose} von ${n} Verteilungen passen nicht`);
});

test('Zufällige Runden: 157 Punkte, und das Ergebnis lässt sich nachrechnen', () => {
  const rng = makeRng(12);
  for (let r = 0; r < 150; r++) {
    const t = newTable({ slalom: true, gusti: true, mary: true, match: rng.pick([0, 100]), weisen: rng.pick(['hoechster', 'alle', 'ohne']) }, 300 + r, { single: true, rounds: 1 }); while (!t.roundOver) { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, rng.pick(t.legal(s)).id); } }
    const s = t.state; assert.equal(kit.sum(s.pts), 157); assert.equal(kit.sum(s.tricks), 9);
    const side = (x) => { const won = s.winners.map((w, i) => (w % 2 === x ? s.log.slice(i * 4, i * 4 + 4) : [])).flat(); const eyes = kit.sum(won, (e) => game.eyes(e.card, s.game, s.opt)) + (s.winners[8] % 2 === x ? 5 : 0); const T = game.trumpOf(s.game); const stoeck = [x, x + 2].some((p) => ['K', 'Q'].every((k) => s.log.some((e) => e.seat === p && e.card === `${T}${k}.0`))) ? 20 : 0; return (eyes + (won.length === 36 ? s.opt.match : 0) + (s.weisen?.[x] || 0) + stoeck) * s.game.factor; };
    assert.deepEqual(t.result.points, [side(0), side(1), side(0), side(1)]);
  }
});

/* ---------------------------------------------------------------- KI */
const best = (t, level = 3, seat = t.turns()[0]) => think(t, seat, brain, level, makeRng(5));
test('KI: spielt nur Erlaubtes und schafft ganze Runden in jeder Spielart', () => {
  for (const [i, art] of ['schieber', 'coiffeur', 'differenzler', 'sidi'].entries()) for (const level of [1, 2]) {
    const t = newTable({ art, slalom: true, gusti: true, mary: true, kontra: true, bedanken: 'selbst' }, 20 + i + level); const rng = makeRng(i); while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; let bad = null; const own = { choose: (ask) => { const id = brain.choose(ask); if (!ask.legal.some((a) => a.id === id)) bad = id; return id; } }; const id = think(t, s, own, level, rng); assert.equal(bad, null, `${art}: ${bad}`); t.act(s, id); }
  }
});

test('KI: wählt ein starkes Blatt selbst und schiebt mit einem schwachen', () => {
  const pick = (hand, level) => { const t = newTable({ erste: 'geber' }, 1, { dealer: 1 }); const own = ids(hand); const rest = kit.buildDeck(manifest.deck).filter((c) => !own.includes(c)); t.state.hands = [own, ...[0, 1, 2].map((i) => rest.filter((_, k) => k % 3 === i))]; return best(t, level); };
  for (const level of [2, 3]) { assert.equal(pick('SJ S9 SQ S8 S6 HA D7 C7 C9', level), 'trumpf:S'); assert.equal(pick('CA CK CQ HA HK HQ DA SA SK', level), 'trumpf:oben'); assert.equal(pick('C6 C7 C8 H6 H7 D6 D7 S6 S8', level), 'trumpf:unten'); assert.equal(pick('CK C9 C8 HQ HT H8 DJ D9 SQ', level), 'schieben'); }
});

test('KI: weist, schmiert dem Partner, sticht den Gegner, verschwendet nichts', () => {
  const w = setup(WEIS, 'H', { options: { weisen: 'hoechster' } }); assert.equal(best(w), 'weisen');
  for (const level of [2, 3]) {
    const b = setup(['DT D7', 'C6 C9', 'CA C7', 'CK D9'], 'H', { count: 7, turn: 2 }); lay(b, 'CA C6'); assert.equal(best(b, level), 'karte:DT.0', 'die Zehn zum Partner');
    const c = setup(['H6 D7', 'CA C9', 'C7 S6', 'CK D9'], 'H', { count: 7, turn: 2 }); lay(c, 'C7 CA'); assert.equal(best(c, level), 'karte:H6.0', 'das Ass der Gegner stechen');
    const d = setup(['D6 DT', 'C6 C9', 'CK S6', 'CA D9'], 'oben', { count: 7, turn: 3 }); lay(d, 'CA CK C6'); assert.equal(best(d, level), 'karte:D6.0', 'den Gegnern nichts schenken');
  }
});

test('KI: bedankt sich, sobald es reicht, und trifft im Differenzler besser mit mehr Können', () => {
  const t = near({ bedanken: 'selbst' }, [970, 980]); go(t, 'HA S6 D6 C6'); assert.equal(best(t, 2), 'bedanken'); const u = near({ bedanken: 'selbst' }, [900, 980]); assert.notEqual(best(u, 2), 'bedanken');
  const miss = (level) => { let sum = 0; const rng = makeRng(level); for (let r = 0; r < 24; r++) { const x = newTable({ art: 'differenzler' }, 40 + r); while (!x.roundOver) { if (x.auto()) x.runAuto(); else { const s = x.turns()[0]; x.act(s, think(x, s, brain, level, rng)); } } sum -= kit.sum(x.result.points); } return sum / 96; };
  const [a, b] = [miss(1), miss(2)]; assert.ok(b < a && b < 13, `Stufe 1 liegt ${a.toFixed(1)} daneben, Stufe 2 ${b.toFixed(1)}`);
});

test('Tutorials: Jede Lektion lässt sich mit den vorgesehenen Zügen spielen', () => {
  for (const lesson of lessons) {
    const jobs = []; const tutor = new Tutor({ game, manifest, brain, lesson }); tutor._later = (ms, fn) => jobs.push(fn); tutor.start(); let guard = 0;
    while (tutor.view().kind !== 'end' && guard++ < 400) { if (jobs.length) { jobs.shift()(); continue; } const v = tutor.view(); if (v.kind === 'say') tutor.next(); else if (v.kind === 'ask') { tutor.answer(tutor.step.answers.findIndex((a) => a.right)); tutor.next(); } else if (v.kind === 'do') tutor.act(v.expect[0]); else if (v.kind === 'free') tutor.act(tutor.table.legal(0)[0].id); }
    assert.equal(tutor.view().kind, 'end', lesson.id); assert.ok(tutor.table.roundOver, lesson.id);
  }
});

/* ---------------------------------------------------------------- Profi (Stufe 4) */
/** Feste Zahl von Verteilungen und Runden statt Uhr, damit ein voller Rechner nichts ändert. Fehler im Gehirn fängt think() ab, deshalb werden sie hier gesammelt. */
const profi = makeBrain(kit); Object.assign(profi._lab.PROFI, { rounds: 300, most: 40 }); const failed = [];
const steady = { top: 4, choose(x) { try { const id = profi.choose(x); if (!x.legal.some((a) => a.id === id)) failed.push(`unerlaubt: ${id}`); return id; } catch (e) { failed.push(e.stack); throw e; } } };
const pro = (t, seat = t.turns()[0], seed = 5) => think(t, seat, steady, 4, makeRng(seed), { ms: 60000 });

test('Profi: spielt in jeder Spielart erlaubt zu Ende', () => {
  for (const [players, options] of [[4, {}], [4, { art: 'coiffeur', felder: 'lang' }], [4, { art: 'differenzler' }], [4, { art: 'sidi' }], [4, { kontra: true, slalom: true, gusti: true, mary: true, bedanken: 'selbst', untertrumpf: 'frei' }]]) {
    const t = new Table({ game, manifest, players, options, rounds: 1, single: true, seed: 11 }); let steps = 0;
    while (!t.roundOver) { assert.ok(steps++ < 600, 'hängt'); if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; t.act(s, pro(t, s, steps)); } assert.deepEqual(failed, [], JSON.stringify(options));
  }
});

test('Profi: hält die Zeit ein', (ctx) => {
  // Eine erfundene Uhr, die bei jedem Blick weiterläuft: So hängt nichts daran, wie schnell der Rechner ist.
  let clock = 0; ctx.mock.method(performance, 'now', () => (clock += 0.5)); const own = makeBrain(kit); const t = new Table({ game, manifest, players: 4, rounds: 1, single: true, seed: 12 }); const rng = makeRng(3); let steps = 0;
  while (!t.roundOver && steps++ < 60) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const from = clock; const id = think(t, s, own, 4, rng, { ms: 40 }); assert.ok(clock - from <= 44, `${id}: ${clock - from}`); t.act(s, id); }
});

test('Profi: klare Lagen, und das Endspiel rechnet sie genau', () => {
  const b = setup(['DT D7', 'C6 C9', 'CA C7', 'CK D9'], 'H', { count: 7, turn: 2 }); lay(b, 'CA C6'); assert.equal(pro(b), 'karte:DT.0', 'die Zehn zum Partner');
  const c = setup(['H6 D7', 'CA C9', 'C7 S6', 'CK D9'], 'H', { count: 7, turn: 2 }); lay(c, 'C7 CA'); assert.equal(pro(c), 'karte:H6.0', 'das Ass der Gegner stechen');
  const d = setup(['D6 DT', 'C6 C9', 'CK S6', 'CA D9'], 'oben', { count: 7, turn: 3 }); lay(d, 'CA CK C6'); assert.equal(pro(d), 'karte:D6.0', 'den Gegnern nichts schenken');
  const pick = (hand) => { const t = newTable({ erste: 'geber' }, 1, { dealer: 1 }); const own = ids(hand); const rest = kit.buildDeck(manifest.deck).filter((x) => !own.includes(x)); t.state.hands = [own, ...[0, 1, 2].map((i) => rest.filter((_, k) => k % 3 === i))]; return pro(t); };
  assert.equal(pick('SJ S9 SQ S8 S6 HA D7 C7 C9'), 'trumpf:S'); assert.equal(pick('C6 C7 C8 H6 H7 D6 D7 S6 S8'), 'trumpf:unten'); assert.equal(pick('CK C9 C8 HQ HT H8 DJ D9 SQ'), 'schieben');
  // Drei Stiche vor Schluss: gegen stures Durchprobieren aller Karten
  const lab = profi._lab; const rng = makeRng(5); const brute = (x) => { if (x.count === 9) return 0; lab.moves(x); const list = []; for (let s = 0; s < 4; s++) for (let y = lab.L[s]; y; y &= y - 1) list.push([s, 31 - Math.clz32(y & -y)]); let best = null; for (const [s, k] of list) { const y = lab.fresh(); lab.copy(x, y); lab.play(y, s, k); const v = y.got[0] + y.got[2] - x.got[0] - x.got[2] + brute(y); if (best === null || (x.turn & 1 ? v < best : v > best)) best = v; } return best; };
  for (let r = 0; r < 60; r++) {
    const t = newTable({ slalom: true, gusti: true, untertrumpf: ['nurtrumpf', 'not', 'frei'][r % 3] }, r); lab.contract(t.state, { type: ['C', 'H', 'oben', 'unten', 'slalomo', 'gusti'][r % 6], seat: 0, turn: 4 }, game); const deck = kit.shuffle(kit.buildDeck(manifest.deck), rng); const g = lab.fresh(); g.turn = r % 4; g.count = 6;
    for (let p = 0; p < 4; p++) for (let j = 0; j < 3; j++) { const n = lab.num(deck.pop()); g.hand[p * 4 + ((n / 9) | 0)] |= 1 << n % 9; g.all[(n / 9) | 0] |= 1 << n % 9; } const h = lab.fresh(); lab.copy(g, h); lab.nextDeal(); assert.equal(lab.solve(h, 0, -1, 999), brute(g));
  }
});
