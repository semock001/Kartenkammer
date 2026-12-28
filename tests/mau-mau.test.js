/* Regeln von Mau-Mau: Grundregeln, jede Hausregel mit nachgerechnetem Ergebnis, Dazwischenrufen in Echtzeit, KI. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, Runner, LiveClock, kit, think, makeRng, clone, defaultOptions, cleanOptions } from '../core/runtime.js';
import { checkGame } from '../tools/pruefen.mjs';
import makeGame from '../packs/games/mau-mau/game.js';
import makeBrain from '../packs/games/mau-mau/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/mau-mau/paket.json', import.meta.url)));
const game = makeGame(kit); const brain = makeBrain(kit);
const newTable = (players = 3, options = {}, seed = 1, extra = {}) => new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, seed, rounds: 1, dealer: players - 1, ...extra });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => (c.includes('.') ? c : `${c}.0`));
/** Tisch mit festen Blättern. pile: oberste Karte, stock: die nächste gezogene steht zuerst. */
function lage(hands, pile, options = {}, stock = 'D9 DT DQ DK DA C9 CT CQ CK CA') {
  const t = newTable(hands.length, options); const top = ids(pile);
  Object.assign(t.state, { hands: hands.map(ids), pile: top, suit: top.at(-1)[0], stock: ids(stock).reverse(), turn: 0, phase: 'play', draw: 0, kind: null, skip: 0, vorab: false, dir: 1 }); return t;
}
const has = (t, seat, id) => t.legal(seat).some((a) => a.id === id);
const plays = (t, seat) => t.legal(seat).filter((a) => /^play/.test(a.id)).map((a) => a.id.slice(5));
const sizes = (t) => t.state.hands.map((h) => h.length);
const cards = (t, seat) => t.state.hands[seat].map((c) => c.slice(0, 2)).join(' ');

test('Grundregeln: Farbe oder Wert, Bube auf alles außer Bube, Sieben, Acht, Wunsch', () => {
  const t = lage(['H8 CJ C9 D7', 'S7 HK CA', 'CT SA'], 'H9'); assert.deepEqual(plays(t, 0), ['H8.0', 'CJ.0', 'C9.0']); assert.ok(has(t, 0, 'draw'));
  t.act(0, 'play:H8.0'); assert.deepEqual(t.turns(), [2], 'Sitz 1 setzt aus'); t.act(2, 'draw'); assert.equal(cards(t, 2), 'CT SA D9'); assert.deepEqual(t.turns(), [0], 'die gezogene Karte passt nicht');
  t.act(0, 'play:CJ.0'); assert.equal(t.state.phase, 'wish'); t.act(0, 'wish:S'); assert.deepEqual(plays(t, 1), ['S7.0']); t.act(1, 'play:S7.0'); assert.equal(t.state.draw, 2); assert.deepEqual(plays(t, 2), []); t.act(2, 'take'); assert.deepEqual(sizes(t), [2, 2, 5]);
  const u = lage(['CJ C8', 'S8 S9'], 'HJ'); u.state.suit = 'C'; assert.deepEqual(plays(u, 0), ['C8.0'], 'Bube auf Bube geht nicht, auch nicht mit Wunschfarbe');
  const v = lage(['C8 HA', 'S8 S9'], 'CK'); const e = v.act(0, 'play:C8.0'); assert.equal(e[0].text.de, 'Mau!'); assert.deepEqual(v.turns(), [0], 'zu zweit gleich noch einmal'); });

test('Abrechnung: Der Sieger bekommt die Augen der anderen, Siebenerkette bis acht Karten', () => {
  const t = lage(['H8', 'SJ CA', 'CT S9 HK'], 'H9'); t.act(0, 'play:H8.0'); assert.ok(t.roundOver); assert.deepEqual(t.result.points, [20 + 11 + 10 + 9 + 4, 0, 0]);
  const s = lage(['H7 C9 C8', 'S7 C8.1 D8', 'D7 CA HA'], 'H9'); s.act(0, 'play:H7.0'); s.act(1, 'play:S7.0'); s.act(2, 'play:D7.0'); assert.equal(s.legal(0).at(-1).label.de, '6 Karten ziehen'); s.act(0, 'take'); assert.equal(sizes(s)[0], 8);
  const k = lage(['H7 C9', 'S7 C8', 'CA HA'], 'H9', { siebenerkette: false }); k.act(0, 'play:H7.0'); assert.deepEqual(k.legal(1).map((a) => a.id), ['take']); });

test('Alte Spielstände ohne die neuen Felder laufen weiter', () => {
  const alt = newTable(3, {}, 5); const { hands, stock, pile, suit, turn } = alt.state; const snap = alt.snapshot(); snap.state = { phase: 'play', hands, stock, pile, suit, turn, draw: 0, drawn: false, chain: true, winner: null, steps: 3, took: [0, 0, 0] }; snap.options = { siebenerkette: true, handkarten: 5 };
  for (const how of ['zufall', 'ki']) { const t = Table.restore(clone(snap), { game, manifest }); const rng = makeRng(2); let k = 0; while (!t.over && k++ < 900) { const s = t.turns()[0]; for (let i = -1; i < 3; i++) t.view(i); game.determinize(t.state, s, rng); t.act(s, how === 'ki' ? think(t, s, brain, 2, rng) : rng.pick(t.legal(s)).id); } assert.ok(t.over); assert.ok(t.result.points.some((p) => p > 0)); } });

test('Kartenspiele: 32, ab sechs Leuten 64, reicht es nicht, kommt eins dazu', () => {
  const count = (n, o) => { const s = newTable(n, o, 3).state; const all = [...s.hands.flat(), ...s.stock, ...s.pile]; assert.equal(new Set(all).size, all.length); return all.length; };
  assert.equal(count(5), 32); assert.equal(count(5, { handkarten: 6 }), 32); assert.equal(count(5, { handkarten: 7 }), 64); assert.equal(count(6), 64); assert.equal(count(8, { handkarten: 8 }), 96); assert.equal(count(3, { karten: '52' }), 52); assert.equal(count(3, { karten: '104', joker: 'vier' }), 108); assert.equal(count(2, { joker: 'wunsch' }), 34); assert.equal(count(3, { reinwerfen: true }), 64); });

test('Joker: passt auf alles, Farbe wünschen, in der scharfen Fassung vier ziehen, zählt 50', () => {
  const t = lage(['X1 C9', 'S9 X2', 'CT SA'], 'HK', { joker: 'vier' }); t.act(0, 'play:X1.0'); assert.match(t.view(0).prompt.de, /Joker/); t.act(0, 'wish:C'); assert.equal(t.state.draw, 4); assert.deepEqual(plays(t, 1), ['X2.0'], 'ein Joker gibt weiter'); t.act(1, 'play:X2.0'); t.act(1, 'wish:S'); t.act(2, 'take'); assert.equal(sizes(t)[2], 10);
  const w = lage(['H7 C9', 'X1 S8'], 'HK', { joker: 'wunsch' }); w.act(0, 'play:H7.0'); assert.deepEqual(plays(w, 1), [], 'gegen eine offene Sieben hilft der harmlose Joker nicht');
  const e = lage(['HA', 'X1 S8'], 'HK', { joker: 'wunsch' }); e.act(0, 'play:HA.0'); assert.deepEqual(e.result.points, [58, 0]); });

test('Die erste Karte wirkt', () => {
  const found = {}; for (let seed = 1; seed < 90; seed++) { const t = newTable(3, { erstekarte: true, richtung: '9' }, seed); const s = t.state; found[s.pile[0][1]] = s; }
  assert.deepEqual([found[7].draw, found[7].turn], [2, 0]); assert.equal(found[8].turn, 1); assert.equal(found.J.phase, 'wish'); assert.deepEqual([found[9].dir, found[9].turn], [-1, 1]); assert.equal(found.K.turn, 0);
  let seed = 1; while (newTable(3, { erstekarte: true }, seed).state.phase !== 'wish') seed += 1; const t = newTable(3, { erstekarte: true }, seed); t.act(0, 'wish:H'); assert.deepEqual([t.state.suit, t.state.phase, t.turns()[0]], ['H', 'play', 0], 'nach dem Wunsch legt derselbe Spieler'); });

test('Ziehen: bis zu drei, bis es passt, danach Schluss, Legezwang', () => {
  const o = ['CK', 'S9 S8', 'CA HA']; const draw = (ziehen, extra = {}) => { const t = lage(o, 'H9', { ziehen, ...extra }, 'D8 SA DT HQ DK CT'); t.act(0, 'draw'); return [sizes(t)[0], t.turns()[0], has(t, 0, 'pass')]; };
  assert.deepEqual(draw('1'), [2, 1, false]); assert.deepEqual(draw('3'), [4, 1, false]); assert.deepEqual(draw('passt'), [5, 0, true], 'die vierte passt'); assert.deepEqual(draw('passt', { ziehschluss: true }), [5, 1, false]);
  const z = lage(['CK HK', 'S9 S8'], 'H9', { legezwang: true }); assert.ok(!has(z, 0, 'draw')); assert.equal(game.tempting(z.state, 0)[0].id, 'draw'); z.act(0, 'play:HK.0'); assert.ok(has(z, 1, 'draw')); assert.deepEqual(game.tempting(z.state, 1), []);
  const y = lage(['CK', 'S9 S8'], 'H9', { legezwang: true }, 'HT D8'); y.act(0, 'draw'); assert.deepEqual(y.legal(0).map((a) => a.id), ['play:HT.0'], 'passt die gezogene, muss sie fallen'); });

test('Mehrere gleiche auf einmal: eine muss passen, die angetippte liegt oben, Wirkungen zählen mehrfach', () => {
  const t = lage(['H7 S7 C7 D9', 'SA S9 CK', 'CT SQ HK', 'DA D8 DT'], 'HK', { mehrere: true });
  const a = t.legal(0).filter((x) => x.card === 'S7.0'); assert.deepEqual(a.map((x) => x.id), ['play:S7.0:3', 'play:S7.0:2'], 'allein passt die Pik-Sieben nicht'); assert.equal(a[1].cards[0], 'H7.0'); assert.equal(a[0].label.de, 'Drei Siebenen, Pik oben'); assert.ok(a.every((x) => x.hidden));
  assert.ok(has(t, 0, 'play:H7.0')); t.act(0, 'play:S7.0:2'); assert.deepEqual([t.state.draw, t.state.suit, cards(t, 0)], [4, 'S', 'C7 D9']);
  const s = lage(['H8 S8 D9', 'SA S9', 'CT SQ', 'DA D8'], 'HK', { mehrere: true }); s.act(0, 'play:S8.0:2'); assert.deepEqual(s.turns(), [3], 'zwei Achten: zwei setzen aus');
  const e = lage(['HA SA', 'S9 CK'], 'HK', { mehrere: true }); e.act(0, 'play:SA.0:2'); assert.ok(e.roundOver); });

test('Mau selbst rufen: erst rufen, sonst darf man bis zum nächsten Zug erwischt werden', () => {
  const o = { mau: true, maustrafe: 3 }; const t = lage(['H8 CK', 'S9 C8 D7', 'CT H9 HK'], 'HK.1', o); assert.ok(t.live()); assert.ok(has(t, 0, 'mau'), 'rufen geht schon vorher');
  t.act(0, 'play:H8.0'); assert.equal(t.state.offen, 0); assert.match(t.view(0).prompt.de, /Ruf schnell/); assert.match(t.view(1).prompt.de, /nicht „Mau“/); assert.equal(t.view(1).seats[0].badges[0].text.de, '1 Karte'); assert.deepEqual(t.asides().sort(), [0, 1]);
  t.act(1, 'erwischt'); assert.deepEqual(sizes(t), [4, 3, 3]); assert.deepEqual(t.turns(), [2], 'der Zug geht normal weiter'); assert.ok(!has(t, 1, 'erwischt'));
  const g = lage(['H9 CK', 'S9 C8 D7'], 'HK', o); g.act(0, 'play:H9.0'); g.act(0, 'mau'); assert.deepEqual(g.legal(0), []); assert.ok(!has(g, 1, 'erwischt')); assert.equal(g.view(1).seats[0].badges[0].text.de, 'Mau');
  const z = lage(['H9 CK', 'S9 C8 D7'], 'HK', o); z.act(0, 'play:H9.0'); z.act(1, 'play:S9.0'); assert.equal(z.state.offen, null, 'zu spät'); assert.ok(!has(z, 1, 'erwischt')); assert.equal(sizes(z)[0], 1);
  const f = lage(['H9 CK', 'S9 C8 D7'], 'HK', o); f.act(0, 'mau'); f.act(0, 'draw'); f.act(1, 'draw'); assert.equal(f.state.gesagt[0], false, 'zu früh gerufen und doch gezogen: Es zählt nicht mehr'); });

test('Reinwerfen: dieselbe Karte sofort dazu, Strafen wachsen, danach geht es dort weiter', () => {
  const o = { reinwerfen: true }; const t = lage(['H7 CK C9', 'S9 C8 D8', 'CT H8 HK', 'H7.1 DA'], 'H9', o); t.act(0, 'play:H7.0'); assert.deepEqual(t.turns(), [1]); assert.deepEqual(t.asides(), [3]); assert.ok(!JSON.stringify(t.view(2)).includes('H7.1')); assert.equal(t.view(3).prompt.de, 'Du hast genau dieselbe Karte. Wirf sie rein!');
  t.act(3, 'rein:H7.1'); assert.equal(t.state.draw, 4); assert.deepEqual(t.turns(), [0]); t.act(0, 'take'); assert.equal(sizes(t)[0], 6);
  const j = lage(['HJ CK C9', 'HJ.1 C8 D8', 'CT H8 HK'], 'H9', o); j.act(0, 'play:HJ.0'); assert.deepEqual(j.legal(1), [], 'erst wird gewünscht'); j.act(0, 'wish:C'); assert.ok(has(j, 1, 'rein:HJ.1'), 'Bube auf denselben Buben geht nur so'); j.act(1, 'rein:HJ.1'); j.act(1, 'wish:D'); assert.deepEqual([j.state.suit, j.turns()[0]], ['D', 2]);
  const e = lage(['H9 CK', 'C8 D8', 'H9.1'], 'HK', o); e.act(0, 'play:H9.0'); e.act(2, 'rein:H9.1'); assert.deepEqual(e.result.winners, [2]); });

test('Strafen: weiterschieben mit Bube oder Acht, Strafkönig, nach der Strafe legen', () => {
  const hands = ['H7 CK C9', 'SJ H8 D9 S8', 'CT D7 HK']; const ab = (abwehr) => { const t = lage(hands, 'H9', { abwehr }); t.act(0, 'play:H7.0'); return plays(t, 1); };
  assert.deepEqual([ab('nein'), ab('bube'), ab('acht'), ab('beide')], [[], ['SJ.0'], ['H8.0'], ['SJ.0', 'H8.0']]);
  const t = lage(hands, 'H9', { abwehr: 'beide' }); t.act(0, 'play:H7.0'); t.act(1, 'play:H8.0'); assert.deepEqual([t.turns()[0], t.state.draw], [2, 2], 'die Acht lässt dann nicht aussetzen'); t.act(2, 'play:D7.0'); assert.equal(t.state.draw, 4); t.act(0, 'take'); assert.equal(sizes(t)[0], 6);
  const k = lage(['HK CK C9', 'SK H8', 'HK.1 S8 S9'], 'H9', { strafkoenig: 'H', koenigkarten: 5 }); k.act(0, 'play:HK.0'); assert.deepEqual(k.legal(1).map((a) => a.label.de), ['5 Karten ziehen'], 'der Pik-König hilft nicht'); assert.equal(k.view(1).prompt.de, 'Strafe! Zieh 5 Karten');
  const j = lage(['HK CK C9', 'SK H8', 'CA S8 S9'], 'H9', { strafkoenig: 'jeder', koenigkarten: 3 }); j.act(0, 'play:HK.0'); j.act(1, 'play:SK.0'); j.act(2, 'take'); assert.equal(sizes(j)[2], 9);
  const s = lage(['H7 CK C9', 'H8 S8', 'CA S9'], 'H9', { strafelegen: true }); s.act(0, 'play:H7.0'); s.act(1, 'take'); assert.deepEqual([sizes(s)[1], s.turns()[0]], [4, 1]); assert.deepEqual(s.legal(1).map((a) => a.id), ['play:H8.0', 'pass']); });

test('Aussetzen weitergeben: Wer keine Acht hat, ist sofort übersprungen', () => {
  const t = lage(['H8 CK C9', 'S8 H9', 'CT HK', 'D9 D8'], 'HQ', { achterkette: true }); t.act(0, 'play:H8.0'); assert.deepEqual(t.legal(1).map((a) => a.id), ['play:S8.0', 'aussetzen']); t.act(1, 'play:S8.0');
  assert.deepEqual([t.turns()[0], t.state.skip], [3, 0], 'Sitz 2 hat keine Acht'); const u = lage(['H8 CK C9', 'S8 H9', 'CT HK'], 'HQ', { achterkette: true }); u.act(0, 'play:H8.0'); u.act(1, 'aussetzen'); assert.deepEqual([u.turns()[0], u.state.skip], [2, 0]); });

test('Ass, Neun, Zehn und Richtungswechsel', () => {
  const ass = (v) => { const t = lage(['HA CK C9', 'H9 S8', 'CT H8'], 'HQ', { ass: v }); t.act(0, 'play:HA.0'); return t.turns()[0]; }; assert.deepEqual(['normal', 'nochmal', 'aussetzen', 'stattacht'].map(ass), [1, 0, 2, 2]);
  const acht = lage(['H8 CK C9', 'H9 S8', 'CT D8'], 'HQ', { ass: 'stattacht' }); acht.act(0, 'play:H8.0'); assert.deepEqual(acht.turns(), [1]);
  const r = lage(['H9 CK C9', 'H7 S8', 'S9 D8 DA', 'D7 HK'], 'HQ', { richtung: '9' }); r.act(0, 'play:H9.0'); assert.deepEqual(r.turns(), [3]); assert.equal(r.view(0).facts[1].value.de, 'rechts herum'); r.act(3, 'play:HK.0'); assert.deepEqual(r.turns(), [2]);
  const n = lage(['D9 CK', 'H7 S8'], 'HQ', { neunpasst: true }); assert.deepEqual(plays(n, 0), ['D9.0']); n.act(0, 'play:D9.0'); assert.equal(n.state.suit, 'D');
  const z = lage(['HT CK C9', 'H7 S8', 'S9 D8 DA'], 'HQ', { zehn: 'alle' }); z.act(0, 'play:HT.0'); assert.deepEqual(sizes(z), [2, 3, 4]);
  const w = lage(['HT CK C9', 'H7 S8', 'S9 D8 DA'], 'HQ', { zehn: 'wandern' }); w.act(0, 'play:HT.0'); assert.deepEqual([0, 1, 2].map((s) => cards(w, s)), ['S9 D8 DA', 'CK C9', 'H7 S8']); const d = game.determinize(w.state, 0, makeRng(3)); assert.deepEqual(d.hands[1].slice().sort(), ['C9.0', 'CK.0'], 'wer weitergibt, weiß, was der Nächste hat'); });

test('Bube: auch auf Buben oder nur passend. Letzte Karte: kein Bube, keine besondere', () => {
  const jj = (bube, top) => { const t = lage(['CJ S9', 'H7 S8'], top, { bube }); return plays(t, 0); }; assert.deepEqual([jj('nichtbube', 'HJ'), jj('immer', 'HJ'), jj('passend', 'HJ'), jj('passend', 'HK'), jj('passend', 'CK')], [[], ['CJ.0'], ['CJ.0'], [], ['CJ.0']]);
  const last = (ende, card) => { const t = lage([card, 'H9 S9'], 'HK', { ende }); return [plays(t, 0).length, !!t.view(0).why]; }; assert.deepEqual([last('alles', 'CJ'), last('bube', 'CJ'), last('bube', 'H7'), last('sonder', 'H7'), last('sonder', 'H9')], [[1, false], [0, true], [1, false], [0, true], [1, false]]); });

test('Wertung: Minuspunkte, ein Punkt je Sieg, doppelt mit Bube und nach dem Mischen, Punktziel', () => {
  const end = (o, card = 'H8') => { const t = lage([card, 'SJ CA', 'CT S9 HK'], 'H9', o); t.act(0, `play:${card}.0`); return t; };
  assert.deepEqual(end({ wertung: 'strafe' }).result.points, [0, -31, -23]); assert.deepEqual(end({ wertung: 'sieg' }).result.points, [1, 0, 0]); assert.deepEqual(end({ bubedoppelt: true }, 'DJ').result.points, [108, 0, 0]); assert.deepEqual(end({ bubedoppelt: true }).result.points, [54, 0, 0]); assert.deepEqual(end({ bubedoppelt: true, wertung: 'strafe' }, 'DJ').result.points, [0, -62, -46]);
  const m = lage(['CK HQ', 'SJ CA'], 'C8 C9 H9', { mischendoppelt: true }, ''); m.act(0, 'draw'); assert.equal(m.state.faktor, 2); assert.equal(m.state.stock.length, 1); m.act(...(m.turns()[0] ? [1, 'play:SJ.0'] : [0, 'pass'])); if (m.state.phase === 'play') m.act(1, 'play:SJ.0'); m.act(1, 'wish:C'); m.act(0, 'play:CK.0'); m.act(1, 'play:CA.0'); const left = kit.sum(m.state.hands[0], game.worth); assert.equal(m.result.points[1], left * 2);
  const t = newTable(3, { ziel: 100 }); assert.equal(t.goal, 100); assert.equal(cleanOptions(manifest, { art: 'letzter', ziel: 100 }).ziel, 0); });

test('Bis zum Letzten: Punkte nach Platz, Fertige sehen zu', () => {
  const t = lage(['H8', 'SJ', 'CT S9', 'HK H9'], 'H7', { art: 'letzter' }); t.act(0, 'play:H8.0'); assert.ok(!t.roundOver); assert.equal(t.view(0).idle, true); assert.equal(t.view(1).seats[0].badges[0].text.de, '1. Platz'); assert.deepEqual(t.turns(), [2], 'die Acht wirkt noch'); t.act(2, 'draw'); t.act(3, 'play:H9.0'); assert.deepEqual(t.turns(), [1], 'Sitz 0 ist fertig');
  t.act(1, 'play:SJ.0'); assert.equal(t.state.phase, 'play', 'als letzte Karte wünscht der Bube nichts'); t.act(2, 'play:S9.0'); t.act(3, 'draw'); if (t.turns()[0] === 3) t.act(3, 'pass'); while (!t.roundOver) { const s = t.turns()[0]; t.act(s, think(t, s, brain, 2, makeRng(1))); }
  assert.deepEqual(t.state.out.slice(0, 2), [0, 1]); assert.equal(t.result.points[0], 3); assert.equal(t.result.points[1], 2); assert.equal(t.result.points[2] + t.result.points[3], 1); });

test('Rückwärts: Wer zuerst fertig ist, verliert, und wer legen kann, muss', () => {
  const t = lage(['H8 D9', 'SJ', 'CT S9 HK'], 'H7', { art: 'rueckwaerts' }); assert.ok(!has(t, 0, 'draw')); t.act(0, 'play:H8.0'); t.act(2, 'play:HK.0'); t.act(0, 'draw'); t.act(1, 'play:SJ.0'); assert.ok(t.roundOver); assert.deepEqual(sizes(t), [2, 0, 2]); assert.deepEqual(t.result.points, [1, 0, 1]); assert.deepEqual(t.result.winners, [0, 2]); });

test('Zufallsspiel mit allen Hausregeln, Spielerzahlen und verdeckten Karten', () => { assert.deepEqual(checkGame({ game, manifest }, { rounds: 40, seed: 31 }).errors, []); });

test('Echtzeit: Die KI ruft, erwischt und wirft rein, stärkere passen besser auf', () => {
  const quote = (level) => {
    let calls = 0; let missed = 0; let thrown = 0; const rng = makeRng(3);
    for (let seed = 1; seed < 60; seed++) {
      const t = newTable(4, { mau: true, reinwerfen: true }, seed); const clock = new LiveClock(rng); let now = 0;
      for (let k = 0; k < 900 && !t.over; k++) { const nx = clock.next(t, () => level, now); now = Math.max(now, nx.at); clock.done(nx.seat); const id = think(t, nx.seat, brain, Math.min(level, 2), rng); if (id === 'mau') calls += 1; if (id === 'erwischt') missed += 1; if (id.startsWith('rein')) thrown += 1; t.act(nx.seat, id); }
      assert.ok(t.over);
    }
    return { calls, missed, thrown };
  };
  const one = quote(1); const three = quote(3); assert.ok(one.missed > 5 && one.calls > 20 && one.thrown > 5); assert.ok(three.calls > 60 && three.thrown > one.thrown); assert.ok(three.missed / three.calls < one.missed / one.calls); });

test('Runner: Ein Mensch, der sein Mau vergisst, wird von einer starken KI erwischt, ohne dass etwas stockt', async () => {
  const t = lage(['H9 CK', 'S9 C8 D7', 'CT H7 HA'], 'HK', { mau: true }); t.state.impuls = [1, 1, 1]; t.act(0, 'play:H9.0'); t.state.impuls = [1, 1, 1];
  await new Promise((done) => { const r = new Runner({ table: t, pace: 1, seats: [{ kind: 'human' }, { kind: 'ai', level: 3, brain }, { kind: 'ai', level: 3, brain }], onUpdate() { if (sizes(t)[0] === 3) { r.stop(); done(); } } }); r.clock.scatter = () => 5; const { live } = game; t.game = { ...game, live: (s, seat, l) => { const x = live(s, seat, l); return x && x.key.startsWith('zug') ? { ...x, wait: null } : x; } }; r.start(); }); assert.deepEqual(t.turns(), [1]); });

test('KI: gewinnt, wenn sie kann, bremst den Nachbarn und verteilt nur Erlaubtes', () => {
  const rng = makeRng(4); const w = lage(['H9', 'S9 C8'], 'HK'); assert.equal(think(w, 0, brain, 2, rng), 'play:H9.0');
  const b = lage(['H7 HQ C9 CA', 'S9', 'CT SA DA DK'], 'HK'); for (const l of [2, 3]) assert.equal(think(b, 0, brain, l, rng), 'play:H7.0', `Stufe ${l}`); assert.match(game.explain(b.state, 0, 'play:H7.0').de, /fast fertig/);
  const wish = lage(['CJ S9 S8 HA', 'S7 CA CK'], 'DK'); assert.equal(think(wish, 0, brain, 2, rng), 'play:CJ.0'); wish.act(0, 'play:CJ.0'); assert.equal(think(wish, 0, brain, 2, rng), 'wish:S');
  const d = lage(['CK', 'SQ S8 S7 SA', 'CT DA'], 'H9', {}, 'DT CQ D9 DQ DK DA C9 CT CA HA HT HQ HK HJ CJ DJ'); d.act(0, 'draw'); d.act(1, 'draw'); let red = 0; const dice = makeRng(11); for (let i = 0; i < 60; i++) { const s = game.determinize(d.state, 0, dice);   /* eigener Zufall: die KI davor rechnet nach der Uhr */ red += s.hands[1].filter((c) => c[0] === 'H' || c[1] === 'J').length; } assert.ok(red < 60, `wer ziehen musste, hat selten Herz oder Buben: ${red}`); });

test('Tipp-Begründungen und Einsteigerhilfen sind überall vollständig', () => {
  const rng = makeRng(8); for (let seed = 1; seed < 16; seed++) { const o = {}; for (const x of manifest.options) o[x.id] = x.type === 'toggle' ? rng() < 0.5 : rng.pick(x.choices).value; const t = newTable(2 + (seed % 5), cleanOptions(manifest, o), seed);
    for (let k = 0; k < 150 && !t.roundOver; k++) { const s = t.turns()[0]; const id = rng.pick(t.legal(s)).id; const w = game.explain(t.state, s, id); const v = t.view(s); for (const x of [w, v.prompt, v.tip, ...t.legal(s).map((a) => a.label)].filter(Boolean)) for (const lang of ['de', 'en']) { const text = kit.t(x, lang); assert.ok(text && !/undefined|null|NaN|[–—]/.test(text), text); } t.act(s, id); } } });

/* ------------------------------------------------------------ Profi (Stufe 4) */
/** Fragt Profi direkt, mit fester Zahl gedachter Verteilungen statt Uhr. Fehler im Gehirn fallen so auf. */
const fixed = (most) => makeBrain(kit, { most, least: most });
const ask4 = (t, mind, seed = 1, ms = 20, s = t.turns()[0]) => { const legal = t.legal(s); const rng = makeRng(seed); const id = legal.length < 2 ? legal[0].id : mind.choose({ legal, seat: s, level: 4, rng, ms, view: t.view(s), game, options: t.options, sample: () => t.sample(s, rng) }); assert.ok(legal.some((a) => a.id === id), `${id} ist nicht erlaubt`); return id; };
test('Profi: spielt in allen Spielarten nur Erlaubtes und kommt zu Ende', () => {
  const mind = fixed(5); let n = 0; for (const more of [{}, { art: 'letzter' }, { art: 'rueckwaerts' }, { mehrere: true, joker: 'vier', achterkette: true }, { abwehr: 'beide', strafkoenig: 'jeder', ass: 'nochmal', zehn: 'wandern' }, { ziehen: 'passt', richtung: '9', ende: 'sonder', karten: '52' }]) {
    const t = newTable(2 + n % 4, more, 60 + n); n += 1; for (let k = 0; !t.roundOver && k < 600; k++) if (t.auto()) t.runAuto(); else t.act(t.turns()[0], ask4(t, mind, k)); assert.ok(t.roundOver, JSON.stringify(more));
  }
});
test('Profi: macht Schluss, bremst den Nachbarn mit einer Karte und spart den Buben', () => {
  const mind = fixed(300); for (const seed of [1, 2, 3]) {
    assert.equal(ask4(lage(['H9', 'S9 C8', 'C7 SA'], 'HK'), mind, seed), 'play:H9.0'); assert.equal(ask4(lage(['H7 HQ C9 CA', 'S9', 'CT SA DA DK'], 'HK'), mind, seed), 'play:H7.0');
    assert.notEqual(ask4(lage(['CJ HQ H9 CA S8', 'S9 DT D7 C8 DQ', 'CT SA DA DK SQ'], 'HK'), mind, seed), 'play:CJ.0', 'Herz geht auch so, der Bube passt später immer noch');
  }
});
test('Profi: ruft Mau in Echtzeit etwa so schnell wie ein geübter Mensch, nicht schneller', () => {
  assert.equal(game.VERGISST.length, 4); assert.equal(game.SCHLAEFT.length, 4); assert.ok(game.VERGISST[3] > 0 && game.SCHLAEFT[3] > 0, 'auch ihm entgeht manchmal etwas');
  const t = lage(['H9', 'S9 C8', 'C7 SA'], 'HK', { mau: true }); t.state.offen = 0; t.state.impuls = [0.9, 0.9, 0.9]; const at = (s, level) => t.live(s, level).wait; for (const s of [0, 1]) { assert.ok(at(s, 4) < at(s, 3)); assert.ok(at(s, 4) >= 500, 'unter einer halben Sekunde schafft es niemand'); }
});
test('Profi: hält sich an die Uhr', () => { const t = newTable(3, {}, 5); const start = performance.now(); ask4(t, makeBrain(kit), 1, 40); assert.ok(performance.now() - start < 1500); });
