/* Briscola: Geben, Stiche, Nachziehen, alle Hausregeln, zwei bis fünf Spieler, Chiamata, KI, Lektionen. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, clone, defaultOptions } from '../core/runtime.js';
import { runLesson } from '../tools/lektionen.mjs';
import makeGame from '../packs/games/briscola/game.js';
import makeBrain from '../packs/games/briscola/ai.js';

const read = (file) => readFileSync(new URL(`../packs/games/briscola/${file}`, import.meta.url), 'utf8');
const manifest = JSON.parse(read('paket.json')); const game = makeGame(kit); const brain = makeBrain(kit); const { _lab: lab } = brain;
const newTable = (players = 2, options = {}, { seed = 1, dealer = players - 1 } = {}) => new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, seed, dealer });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.0`);
const faces = (list) => list.map((c) => c.slice(0, 2)).sort().join(' ');
const sorted = (text) => text.split(' ').sort().join(' ');
/** Lage mitten im Spiel. talon: zuerst die offene Karte, zuletzt die oberste. Zu fünft gehört Trumpf zum Ruf: caller und called. */
function setup(hands, { talon = '', trump = talon[0] || 'H', options = {}, turn = 0, eyes, tricks, caller = null, called = null, need = 61, winners = [] } = {}) {
  const n = hands.length; const t = newTable(n, options); const zero = () => new Array(n).fill(0); const stock = ids(talon);
  Object.assign(t.state, { phase: 'play', hands: hands.map(ids), talon: stock, up: t.state.opt.blank ? null : stock[0] || null, trump: t.state.opt.blank ? null : trump, turn, trick: [], log: [], winners, eyes: eyes || zero(), tricks: tricks || zero(), known: hands.map(() => []), signs: hands.map(() => []), fresh: hands.map(() => null), caller, called: called && `${called}.0`, wanted: called && called[1], need });
  return t;
}
const can = (t, seat) => t.legal(seat).map((a) => a.id);
const cards = (t, seat) => faces(t.legal(seat).filter((a) => a.card).map((a) => a.card));
const go = (t) => { while (!t.roundOver && t.auto()) t.runAuto(); };
const play = (t, text) => { for (const c of ids(text)) { t.act(t.turns()[0], `karte:${c}`); go(t); } };
const act = (t, ...list) => { for (const id of list) { t.act(t.turns()[0], id); go(t); } };
const erfolge = (t, seat) => (t.result.feats?.[seat] || []).slice().sort();

test('Geben: drei Karten, offener Trumpf, zu dritt ohne eine Zwei, zu fünft alles verteilt', () => {
  for (const [n, size, stock] of [[2, 3, 34], [3, 3, 30], [4, 3, 28], [5, 8, 0]]) {
    const { state } = newTable(n); assert.deepEqual(state.hands.map((h) => h.length), Array(n).fill(size)); assert.equal(state.talon.length, stock); const all = [...state.hands.flat(), ...state.talon]; assert.equal(new Set(all).size, n === 3 ? 39 : 40); assert.equal(all.includes('C2.0'), n !== 3);
    if (n < 5) { assert.equal(state.trump, state.talon[0][0]); assert.equal(state.turn, 0); } else assert.equal(state.trump, null);
  }
  const t = newTable(2); const z = t.view(0).zones.find((x) => x.id === 'talon'); assert.equal(z.cards[0].turned, true); assert.equal(z.cards[1].face, null); assert.equal(z.count, 34);
});

test('Briscolone: fünf Karten, auf Wunsch ohne Trumpf', () => {
  for (const n of [2, 3, 4]) { const { state } = newTable(n, { karten: 5 }); assert.deepEqual(state.hands.map((h) => h.length), Array(n).fill(5)); assert.equal(state.talon.length % n, 0); }
  const t = setup(['C2 H4 S5', 'HA C7 D2'], { talon: 'H7 S6 D4 D5', options: { blank: true } }); assert.equal(t.state.trump, null); assert.ok(t.view(0).zones.find((z) => z.id === 'talon').cards.every((c) => c.face === null)); play(t, 'C2 HA'); assert.equal(t.state.eyes[0], 11, 'ohne Trumpf gewinnt die ausgespielte Farbe');
});

test('Stiche: Drei über König, Trumpf schlägt alles, niemand muss bedienen', () => {
  const t = setup(['SK H2 C4', 'S3 D2 S7'], { talon: 'HA C5 C6 D4 D5 D6' }); t.act(0, 'karte:SK.0'); assert.equal(cards(t, 1), sorted('S3 D2 S7')); t.act(1, 'karte:S3.0'); assert.equal(t.view(1).prompt.de, 'Dein Stich mit 14 Augen'); go(t); assert.equal(t.state.eyes[1], 14);
  assert.deepEqual([faces(t.state.hands[1]), faces(t.state.hands[0])], [sorted('D2 S7 D6'), sorted('H2 C4 D5')], 'der Gewinner zieht zuerst'); assert.equal(t.state.turn, 1); play(t, 'S7 H2'); assert.equal(t.state.turn, 0, 'der kleinste Trumpf genügt'); play(t, 'C4 D2'); assert.equal(t.state.turn, 0, 'fremde Farbe verliert');
});

test('Leerer Stapel: die offene Karte zuletzt, dann ohne Nachziehen zu Ende', () => {
  const t = setup(['SA H2', 'S2 D2'], { talon: 'HK C5', eyes: [50, 50] }); play(t, 'SA S2'); assert.equal(faces(t.state.hands[0]), 'C5 H2'); assert.equal(faces(t.state.hands[1]), 'D2 HK'); assert.deepEqual(t.state.known[1], ['HK.0'], 'diese Karte haben alle gesehen'); assert.equal(t.state.up, null);
  play(t, 'C5 D2'); assert.ok(!t.roundOver); play(t, 'H2 HK'); assert.ok(t.roundOver); assert.deepEqual(t.state.eyes, [61, 54]); assert.deepEqual(t.result.points, [1, 0]); assert.deepEqual(t.result.winners, [0]);
});

test('Ergebnis: Gleichstand bringt niemandem etwas, zu dritt gewinnt die meisten Augen, zu viert die Paare', () => {
  const d = setup(['C2', 'C4'], { eyes: [60, 60] }); play(d, 'C2 C4'); assert.deepEqual(d.result.points, [0, 0]); assert.deepEqual(d.result.winners, []); assert.deepEqual(d.result.aside, [0, 1]);
  const t = setup(['C5', 'C4', 'C6'], { eyes: [30, 50, 40] }); play(t, 'C5 C4 C6'); assert.deepEqual(t.result.points, [0, 1, 0]); const e = setup(['C5', 'C4', 'C6'], { eyes: [50, 50, 20] }); play(e, 'C5 C4 C6'); assert.deepEqual(e.result.points, [0, 0, 0]);
  const v = setup(['C5', 'C4', 'C6', 'D2'], { eyes: [20, 50, 41, 9] }); assert.equal(v.view(0).meters[0].value, 61); play(v, 'C5 C4 C6 D2'); assert.deepEqual(v.result.points, [1, 0, 1, 0]); assert.match(v.result.title.de, /61 Augen/);
  for (const cappotto of [false, true]) { const c = setup(['C5', 'C4'], { eyes: [120, 0], options: { cappotto } }); play(c, 'C5 C4'); assert.deepEqual(c.result.points, [cappotto ? 2 : 1, 0]); }
});

test('Partie: der Dritte Punkt gewinnt, mit fester Rundenzahl zählt das nicht', () => {
  const t = setup(['C5', 'C4'], { eyes: [70, 50] }); t.totals = [2, 1]; play(t, 'C5 C4'); assert.ok(t.over); const u = setup(['C5', 'C4'], { eyes: [70, 50], options: { ziel: 5 } }); u.totals = [2, 1]; play(u, 'C5 C4'); assert.ok(!u.over); assert.equal(newTable(2, { ziel: 0 }).goal, null);
});

test('Sieben als zweithöchste Karte', () => {
  const t = setup(['SK C4 C5', 'S7 S3 C6'], { talon: 'H4 D4 D5 D6', options: { leiter: 'sieben' } }); play(t, 'SK S7'); assert.equal(t.state.eyes[1], 14); const u = setup(['S4 C4 C5', 'S7 S3 C6'], { talon: 'H4 D4 D5 D6', options: { leiter: 'sieben' } }); play(u, 'S4 S3'); assert.equal(u.state.eyes[0] + u.state.eyes[1], 0); assert.equal(u.state.turn, 0, 'die Drei ist jetzt niedrig');
});

test('Offenen Trumpf tauschen: mit Sieben, Zwei oder beiden', () => {
  const lage = (hand, up, tausch) => can(setup([hand, 'S7 S3 C6'], { talon: `${up} D4 D5 D6`, options: { tausch } }), 0).includes('tauschen');
  for (const [hand, up, tausch, soll] of [['H7 C4', 'HK', 'sieben', true], ['H7 C4', 'HA', 'sieben', true], ['H7 C4', 'H5', 'sieben', false], ['H2 C4', 'HK', 'sieben', false], ['H2 C4', 'H6', 'beide', true], ['H2 C4', 'HK', 'beide', false], ['H2 C4', 'HK', 'zwei', true], ['H7 C4', 'HK', 'zwei', false], ['H7 C4', 'HK', 'ohne', false], ['S7 C4', 'HK', 'sieben', false]]) assert.equal(lage(hand, up, tausch), soll, `${hand} ${up} ${tausch}`);
  const t = setup(['H7 C4', 'S7 S3'], { talon: 'HK D4 D5 D6', options: { tausch: 'sieben' } }); t.act(0, 'tauschen'); assert.equal(faces(t.state.hands[0]), 'C4 HK'); assert.equal(t.state.up, 'H7.0'); assert.equal(t.state.talon[0], 'H7.0'); assert.deepEqual(t.state.known[0], ['HK.0']); assert.equal(t.turns()[0], 0); assert.ok(!can(t, 0).includes('tauschen'));
  assert.ok(!can(setup(['H7', 'S7'], { trump: 'H', options: { tausch: 'sieben' } }), 0).includes('tauschen'), 'ohne Stapel gibt es nichts zu tauschen');
});

test('Bedienen als Hausregel: nie, am Ende oder immer', () => {
  const lage = (bedienen, talon) => { const t = setup(['S4 C4', 'S7 H3'], { talon, trump: 'H', options: { bedienen } }); play(t, 'S4'); return t; };
  assert.equal(cards(lage('nie', ''), 1), 'H3 S7'); assert.equal(cards(lage('ende', 'HK D4'), 1), 'H3 S7'); assert.equal(cards(lage('ende', ''), 1), 'S7'); const t = lage('immer', 'HK D4'); assert.equal(cards(t, 1), 'S7'); assert.deepEqual(t.view(1).why['H3.0'], { de: 'Du musst Pik bedienen', en: 'You must follow spades' }); assert.match(t.view(1).prompt.de, /Pik bedienen/);
});

test('Foul: nur möglich, wenn bedient werden muss, dann ist die Runde weg', () => {
  const t = setup(['S4 C4', 'S7 H3'], { talon: 'HK D4', options: { bedienen: 'immer' }, eyes: [10, 90] }); t.setHelp(1, 'faul'); play(t, 'S4'); t.attempt(1, '?H3.0'); assert.ok(t.roundOver); assert.deepEqual(t.result.points, [1, 0]); assert.equal(t.result.feats, undefined);
  const c = setup(['S4', 'S7 H3', 'D2', 'D4', 'D5'], { caller: 1, called: 'C2', trump: 'C', options: { bedienen: 'immer' } }); c.state.hands[2] = ids('C2'); c.setHelp(1, 'faul'); play(c, 'S4'); c.attempt(1, '?H3.0'); assert.deepEqual(c.result.points, [1, -2, -1, 1, 1]);
});

test('Scoperta, selbst zählen, Blick ins Blatt des Partners, Zeichen', () => {
  const o = newTable(2, { offen: true }); assert.ok(o.view(0).zones[1].cards.every((c) => c.face)); assert.equal(o.view(0).zones.find((z) => z.id === 'talon').cards[1].face, o.state.talon.at(-1).slice(0, 2)); assert.ok(newTable(5, { offen: true }).view(0).zones[1].cards.every((c) => !c.face), 'zu fünft nicht');
  const b = setup(['C5 S3', 'C4 S4'], { talon: 'H4 H5', options: { zaehlen: 'selbst' } }); const events = [...b.act(0, 'karte:C5.0'), ...b.act(1, 'karte:C4.0'), ...b.runAuto()]; assert.equal(events.find((e) => e.type === 'trick').value, 0); assert.deepEqual(b.view(0).meters, []);
  const p = (talon, blick = true) => setup(['C5 C6', 'D5 D6', 'S5 S6', 'H5 H6'], { talon, trump: 'H', options: { blick } }).view(0).zones; assert.ok(p('')[2].cards.every((c) => c.face)); assert.ok(p('')[1].cards.every((c) => !c.face)); assert.ok(p('HA C2 C3 C4')[2].cards.every((c) => !c.face)); assert.ok(p('', false)[2].cards.every((c) => !c.face));
  const z = setup(['HA HJ C6', 'D5 D6', 'S5 S6', 'H5 H6'], { talon: 'H4 C2 C3 C4', options: { zeichen: true } }); assert.match(z.legal(0).find((a) => a.id === 'zeichen').label.de, /Ass/); z.act(0, 'zeichen'); assert.equal(z.view(2).seats[0].badges[0].text.de, 'Ass'); assert.ok(!JSON.stringify(z.view(1).seats).includes('Ass'), 'die Gegner sehen nichts'); assert.match(z.legal(0).find((a) => a.id === 'zeichen').label.de, /Bube/); z.act(0, 'zeichen'); assert.ok(!can(z, 0).includes('zeichen'));
  for (let i = 0; i < 20; i++) assert.ok(z.sample(2, makeRng(i)).hands[0].includes('HA.0'), 'der Partner rechnet mit dem gezeigten Ass'); assert.ok(!can(newTable(2, { zeichen: true }), 0).includes('zeichen'));
});

test('Chiamata: immer tiefer rufen, Farbe nennen, der Partner bleibt geheim', () => {
  const t = newTable(5); assert.equal(can(t, 0)[0], 'ruf:0'); assert.equal(t.legal(0).filter((a) => a.scale).length, 22); act(t, 'ruf:0', 'passe', 'ruf:2'); assert.equal(can(t, 3)[0], 'ruf:3'); act(t, 'passe', 'passe', 'passe'); assert.equal(t.state.phase, 'farbe'); assert.equal(t.state.caller, 2); assert.equal(t.state.wanted, 'K');
  act(t, 'farbe:S'); assert.equal(t.state.trump, 'S'); assert.equal(t.state.called, 'SK.0'); assert.equal(t.turns()[0], 0); const holder = t.state.hands.findIndex((h) => h.includes('SK.0'));
  for (let i = 0; i < 5; i++) { const text = JSON.stringify(t.view(i).seats); assert.equal(text.includes('gerufen'), i === holder && holder !== 2); assert.ok(!text.includes('Partner')); }
  const n = newTable(5, { hoch: false }); assert.equal(n.legal(0).filter((a) => a.scale).length, 10); act(n, 'ruf:9'); assert.equal(n.state.phase, 'farbe', 'tiefer als die Zwei geht es nicht'); assert.equal(n.state.caller, 0);
  const h = newTable(5); act(h, 'ruf:9', 'ruf:10', 'passe', 'passe', 'passe', 'passe'); assert.equal(h.state.need, 65); assert.equal(h.state.caller, 1); const p = newTable(5); act(p, 'passe', 'passe', 'passe', 'passe', 'passe'); assert.equal(p.state.phase, 'ruf'); assert.equal(p.state.dealer, 0);
});

test('Chiamata: Abrechnung mit Partner, allein, cappotto, und der Partner zeigt sich beim Ausspielen', () => {
  const lage = (eyes, options = {}, hands = ['H4', 'HK', 'C2', 'D2', 'S2'], need = 61) => { const t = setup(hands, { caller: 0, called: 'HK', eyes, options, need }); play(t, hands.join(' ')); return t; };
  const a = lage([50, 7, 20, 20, 19]); assert.deepEqual(a.state.eyes, [50, 11, 20, 20, 19]); assert.deepEqual(a.result.points, [2, 1, -1, -1, -1]); assert.deepEqual(a.result.winners, [0, 1]); assert.deepEqual(lage([50, 6, 20, 20, 20]).result.points, [-2, -1, 1, 1, 1]); assert.deepEqual(lage([50, 7, 20, 20, 19], {}, undefined, 65).result.points, [-2, -1, 1, 1, 1]);
  assert.deepEqual(lage([70, 0, 20, 20, 6], {}, ['HK', 'H4', 'C2', 'D2', 'S2']).result.points, [4, -1, -1, -1, -1], 'eigene Karte gerufen'); assert.deepEqual(lage([100, 16, 0, 0, 0], { cappotto: true }).result.points, [4, 2, -2, -2, -2]);
  const t = setup(['H4 C4', 'HK C5', 'C2 C6', 'D2 C7', 'S2 S4'], { caller: 0, called: 'HK' }); play(t, 'H4'); assert.ok(!JSON.stringify(t.view(2).seats).includes('Partner')); assert.equal(t.view(1).seats[1].badges[0].text.de, 'Du bist gerufen'); const e = t.act(1, 'karte:HK.0'); assert.ok(e.some((x) => /Partner/.test(x.text?.de))); assert.equal(t.view(2).seats[1].badges[0].text.de, 'Partner'); assert.equal(t.view(2).meters.length, 2);
});

test('Chiamata mit spätem Trumpf: der erste Stich läuft ohne', () => {
  const t = newTable(5, { dunkel: true }); act(t, 'ruf:1', 'passe', 'passe', 'passe', 'passe'); assert.equal(t.state.phase, 'play'); assert.equal(t.state.trump, null); assert.equal(t.turns()[0], 0); for (let i = 0; i < 5; i++) { t.act(t.turns()[0], can(t, t.turns()[0])[0]); } t.runAuto(); assert.equal(t.state.phase, 'farbe'); assert.equal(t.turns()[0], 0); const w = t.state.winners[0]; act(t, 'farbe:D'); assert.equal(t.state.called, 'D3.0'); assert.equal(t.turns()[0], w);
});

test('Erfolge: hundert Augen, ein Auge Vorsprung, gut gerufen', () => {
  const ende = (eyes, options) => { const t = setup(['C5', 'C4'], { eyes, options }); play(t, 'C5 C4'); return t; }; assert.deepEqual(erfolge(ende([61, 59]), 0), ['knapp']); assert.deepEqual(erfolge(ende([100, 20]), 0), ['hundert', 'klar']); assert.deepEqual(erfolge(ende([80, 40]), 0), ['klar']); assert.deepEqual(erfolge(ende([79, 41]), 0), []); assert.equal(ende([70, 50]).result.feats, undefined, 'leere Listen fehlen');
  const asse = (last) => { const t = setup(['C5', 'C4'], { eyes: [70, 50] }); Object.assign(t.state, { winners: [0, 0, 0], log: ['CA', 'SA', 'HA', 'H4', last, 'D4'].map((c, i) => ({ seat: i % 2, card: `${c}.0` })) }); play(t, 'C5 C4'); return erfolge(t, 0); }; assert.deepEqual(asse('DA'), ['asse']); assert.deepEqual(asse('D3'), []);
  const c = setup(['H4', 'HK', 'C2', 'D2', 'S2'], { caller: 0, called: 'HK', eyes: [50, 7, 20, 20, 19] }); play(c, 'H4 HK C2 D2 S2'); assert.deepEqual(erfolge(c, 0), ['gerufen']); assert.deepEqual(erfolge(c, 1), []);
});

test('Gedachte Verteilungen passen zu allem, was der Sitz weiß', () => {
  const rng = makeRng(6); let seen = 0;
  for (let k = 0; k < 90; k++) {
    const options = {}; for (const o of manifest.options) options[o.id] = o.type === 'toggle' ? rng() < 0.4 : rng.pick(o.choices).value; const t = newTable(2 + k % 4, options, { seed: k });
    while (!t.roundOver) {
      if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const x = game.determinize(clone(t.state), s, rng); const h = game.hidden(t.state, s); assert.ok(!x.loose); seen++;
      const all = (y) => faces([...y.hands.flat(), ...y.talon]); assert.equal(all(x), all(t.state)); assert.deepEqual(x.hands[s], t.state.hands[s]); x.hands.forEach((hand, i) => { assert.equal(hand.length, t.state.hands[i].length); for (const c of h.sure[i]) assert.ok(hand.includes(c)); for (const c of [...hand, ...t.state.hands[i]]) if (i !== s) assert.ok(!h.gone[i][c[0]], 'keine Farbe, die er nicht mehr hat'); });
      if (t.state.up) assert.equal(x.talon[0], t.state.up); t.act(s, rng.pick(can(t, s)));
    }
  }
  assert.ok(seen > 1000);
});

test('Rechenkern der KI spielt wie das Spiel', () => {
  const rng = makeRng(3);
  for (let k = 0; k < 160; k++) {
    const options = {}; for (const o of manifest.options) options[o.id] = o.type === 'toggle' ? rng() < 0.4 : rng.pick(o.choices).value; Object.assign(options, { dunkel: false, tausch: 'ohne' }); const n = 2 + k % 4; const t = newTable(n, options, { seed: k }); while (t.state.phase !== 'play') act(t, rng.pick(can(t, t.turns()[0])));
    const ladder = game.LADDER[t.state.opt.leiter]; lab.world(t.state, ladder); while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; assert.equal(lab.state().next, s); const { card, id } = rng.pick(t.legal(s).filter((a) => a.card)); lab.play(s, 'CSHD'.indexOf(card[0]) * 10 + ladder.indexOf(card[1])); t.act(s, id); }
    assert.ok(lab.over()); assert.deepEqual(lab.state().eyes.slice(0, n), t.state.eyes);
  }
});

test('Zu zweit rechnet sie das Ende genau, auch gegen stures Durchprobieren', () => {
  const rng = makeRng(12); const ladder = game.LADDER.drei; const deck = kit.buildDeck(manifest.deck);
  /** Augen, die Sitz 0 noch holt, wenn beide alles sehen. */
  const brute = (state) => { if (game.auto(state)) { game.apply(state, null, game.auto(state).id, { emit() {}, rng }); return brute(state); } if (state.phase === 'ende') return state.eyes[0]; const s = state.turn; let best = null; for (const c of state.hands[s]) { const x = clone(state); game.apply(x, s, `karte:${c}`, { emit() {}, rng }); const v = brute(x); if (best === null || (s ? v < best : v > best)) best = v; } return best; };
  for (let k = 0; k < 25; k++) { const d = kit.shuffle(deck, rng).map((c) => c.slice(0, 2)); const t = setup([d.slice(0, 3).join(' '), d.slice(3, 6).join(' ')], { talon: k % 2 ? d.slice(6, 8).join(' ') : '', trump: d[6][0], turn: k % 3 ? 0 : 1 }); lab.world(t.state, ladder); assert.equal(lab.solve(-1, 999), brute(clone(t.state))); }
  const last = setup(['H7 C3 D4', 'HK CA D2'], { trump: 'H', eyes: [48, 45] }); last.state.winners = Array(17).fill(0); const id = think(last, 0, brain, 3, makeRng(1)); const worth = (first) => { const x = clone(last.state); game.apply(x, 0, first, { emit() {}, rng }); return brute(x); }; assert.equal(worth(id), Math.max(...can(last, 0).map(worth)));
});

test('KI: trumpft fette Stiche, lässt leere liegen, gibt dem Partner Augen, tauscht und gibt Zeichen', () => {
  const ask = (t, seat, level = 3) => think(t, seat, brain, level, makeRng(2)); const talon = 'H4 C5 C6 D4 D5 D6 S4 S5 S6 C7 D7 S7';
  for (const level of [2, 3]) {
    const fat = setup(['SA C2', 'H2 D2 C4'], { talon }); play(fat, 'SA'); assert.equal(ask(fat, 1, level), 'karte:H2.0'); const leer = setup(['S2 C2', 'HA D2 CA'], { talon }); play(leer, 'S2'); assert.equal(ask(leer, 1, level), 'karte:D2.0');
  }
  const p = setup(['C2 D2 D3', 'S5 S6 H5', 'CA H6 S4', 'C4 C5 D7'], { talon: 'H4 C6 C7 D4', turn: 1 }); play(p, 'S5 CA D7'); assert.equal(p.state.trick.length, 3); const last = setup(['D3 D2 C2', 'S5 S6 H5', 'SK H6 S4', 'C4 C5 D7'], { talon: 'H4 C6 C7 D4', turn: 1 }); play(last, 'S5 SK D7'); assert.equal(ask(last, 0), 'karte:D3.0', 'der Partner führt, nach dir kommt niemand mehr');
  assert.equal(ask(setup(['H7 C4', 'S7 S3'], { talon: 'HK D4 D5 D6', options: { tausch: 'sieben' } }), 0), 'tauschen'); assert.equal(ask(setup(['HA HJ C6', 'D5 D6', 'S5 S6', 'H5 H6'], { talon: 'H4 C2 C3 C4', options: { zeichen: true } }), 0), 'zeichen');
  const c = newTable(5); const mine = ids('HA HK HQ H7 H5 SA DA C2'); const rest = c.state.hands.flat().filter((x) => !mine.includes(x)); c.state.hands = [mine, rest.splice(0, 8), rest.splice(0, 8), rest.splice(0, 8), rest]; const bid = ask(c, 0); assert.match(bid, /^ruf:/); const weak = newTable(5); const poor = ids('H2 H4 D5 C6 C7 S4 S5 D6'); const others = weak.state.hands.flat().filter((x) => !poor.includes(x)); weak.state.hands = [poor, others.splice(0, 8), others.splice(0, 8), others.splice(0, 8), others]; assert.equal(ask(weak, 0), 'passe');
});

test('KI macht mit allen Hausregeln nur Erlaubtes', () => {
  const rng = makeRng(8); for (let k = 0; k < 24; k++) { const options = {}; for (const o of manifest.options) options[o.id] = o.type === 'toggle' ? rng() < 0.4 : rng.pick(o.choices).value; const t = newTable(2 + k % 4, options, { seed: k }); let guard = 0; while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; t.act(s, think(t, s, { choose: (x) => { const id = brain.choose(x); assert.ok(x.legal.some((a) => a.id === id), id); return id; } }, k % 8 < 4 ? 2 : 1, rng)); assert.ok(++guard < 400); } }
});

test('Die Lektionen laufen, und die Zahlen darin stimmen', () => {
  const { lessons } = JSON.parse(read('lektionen.json')); for (const l of lessons) assert.deepEqual(runLesson({ game, manifest, brain }, l), []);
  const a = setup(['S3 D5 H2', 'DJ SK C3'], { talon: 'H4 C2 S6 S4 S7 S2 HK C5 D7 D6 C4 DA' }); play(a, 'D5 DJ SK S3 C4 C3 DA H2'); assert.deepEqual(a.state.eyes, [25, 12]);
  const b = setup(lessons[1].hands.map((h) => h.join(' ')), { trump: 'H', caller: 0, called: 'H3', turn: 3 }); play(b, 'D2 DK D4 D3 D5 C4 C5 CK C3 H5 HA H3 S7 S4 D6'); assert.equal(b.state.eyes[0] + b.state.eyes[1], 49);
});

/* ---------------------------------------------------------------- Profi (Stufe 4) */
/** Feste Zahl von Verteilungen und Runden statt Uhr, damit ein voller Rechner nichts ändert. Fehler im Gehirn fängt think() ab, deshalb werden sie hier gesammelt. */
const profi = makeBrain(kit); Object.assign(profi._lab.PROFI, { rounds: 200, most: 60 }); const failed = [];
const steady = { top: 4, choose(x) { try { const id = profi.choose(x); if (!x.legal.some((a) => a.id === id)) failed.push(`unerlaubt: ${id}`); return id; } catch (e) { failed.push(e.stack); throw e; } } };
const pro = (t, seat = t.turns()[0], seed = 5) => think(t, seat, steady, 4, makeRng(seed), { ms: 60000 });

test('Profi: spielt in jeder Spielart erlaubt zu Ende', () => {
  for (const [players, options] of [[2, {}], [3, {}], [4, { bedienen: 'immer' }], [5, {}]]) {
    const t = new Table({ game, manifest, players, options, rounds: 1, single: true, seed: 11 }); let steps = 0;
    while (!t.roundOver) { assert.ok(steps++ < 600, 'hängt'); if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; t.act(s, pro(t, s, steps)); } assert.deepEqual(failed, [], JSON.stringify(options));
  }
});

test('Profi: hält die Zeit ein', (ctx) => {
  // Eine erfundene Uhr, die bei jedem Blick weiterläuft: So hängt nichts daran, wie schnell der Rechner ist.
  let clock = 0; ctx.mock.method(performance, 'now', () => (clock += 0.5)); const own = makeBrain(kit); const t = new Table({ game, manifest, players: 2, rounds: 1, single: true, seed: 12 }); const rng = makeRng(3); let steps = 0;
  while (!t.roundOver && steps++ < 60) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const from = clock; const id = think(t, s, own, 4, rng, { ms: 40 }); assert.ok(clock - from <= 44, `${id}: ${clock - from}`); t.act(s, id); }
});

test('Profi: trumpft fette Stiche, lässt leere liegen, gibt dem Partner Augen und rechnet das Ende genau', () => {
  const talon = 'H4 C5 C6 D4 D5 D6 S4 S5 S6 C7 D7 S7'; const fat = setup(['SA C2', 'H2 D2 C4'], { talon }); play(fat, 'SA'); assert.equal(pro(fat), 'karte:H2.0'); const leer = setup(['S2 C2', 'HA D2 CA'], { talon }); play(leer, 'S2'); assert.equal(pro(leer), 'karte:D2.0');
  const last = setup(['D3 D2 C2', 'S5 S6 H5', 'SK H6 S4', 'C4 C5 D7'], { talon: 'H4 C6 C7 D4', turn: 1 }); play(last, 'S5 SK D7'); assert.equal(pro(last), 'karte:D3.0', 'der Partner führt, nach dir kommt niemand mehr');
  // Ein Trumpfstich ist noch offen: Die hohe Drei wartet, bis der letzte fremde Trumpf gefallen ist
  const end = setup(['H7 C3 D4', 'HK CA D2'], { trump: 'H', eyes: [48, 45] }); end.state.winners = Array(17).fill(0); const id = pro(end); assert.equal(id, think(end, 0, brain, 3, makeRng(1)), 'am Ende gibt es nur eine beste Karte');
});
