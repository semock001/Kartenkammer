/* Hausregeln von Präsident: jede mindestens einmal mit nachgerechnetem Ergebnis, dazu Geheimhaltung und KI. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, clone, cleanOptions, defaultOptions } from '../core/runtime.js';
import { checkGame } from '../tools/pruefen.mjs';
import makeGame from '../packs/games/praesident/game.js';
import makeBrain from '../packs/games/praesident/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/praesident/paket.json', import.meta.url)));
const game = makeGame(kit); const brain = makeBrain(kit);
const newTable = (players = 4, options = {}, seed = 1, rounds = 3) => new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, seed, rounds });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => (c.includes('.') ? c : `${c}.0`));
const short = (list) => list.map((c) => (c.endsWith('.0') ? c.slice(0, -2) : c)).join(' ');
function lage(hands, options = {}, extra = {}) {
  const t = newTable(hands.length, options); Object.assign(t.state, { hands: hands.map(ids), phase: 'spiel', turn: 0, top: null, pile: [], passed: hands.map(() => false), order: [], unten: [], weg: null, tausch: [], umgedreht: false, kurz: false, sperre: null, rang: null, muss: null, known: hands.map(() => ({})), ...extra }); return t;
}
const plays = (t, seat) => t.legal(seat).filter((a) => a.card && !a.id.startsWith('wahl')).map((a) => a.id.replaceAll('.0', '').replace(/^leg:/, ''));
const of = (t, seat, card) => t.legal(seat).filter((a) => a.card === `${card}.0`).map((a) => a.id.replaceAll('.0', '').replace(/^leg:/, ''));
const settle = (t) => { while (!t.roundOver && t.auto()) t.runAuto(); };
const label = (t, seat, id) => t.legal(seat).find((a) => a.id === id).label.de;

test('Kartenspiele: 32, 52 und zwei ab fünf Leuten, Joker dazu, bis zu acht Spieler', () => {
  const count = (n, o) => { const { hands } = newTable(n, o).state; const all = hands.flat(); assert.equal(new Set(all).size, all.length); assert.ok(Math.max(...hands.map((h) => h.length)) - Math.min(...hands.map((h) => h.length)) <= 1); return all.length; };
  assert.deepEqual([count(8), count(4, { karten: '32' }), count(4, { karten: '104' }), count(5, { karten: '104' }), count(8, { karten: '104', joker: 'hoch' }), count(3, { joker: 'ersatz' })], [52, 32, 52, 104, 108, 54]);
  const t = newTable(4, { karten: '32' }, 3); assert.ok(t.state.hands[t.state.turn].includes('C7.0'), 'die Kreuz-Sieben beginnt'); assert.match(t.view(t.state.turn).tip.de, /Ass am höchsten/);
  const six = lage(['C5 S5 H5 D5 C5.1 C6', 'C9 S9 H9 D9 C9.1 S9.1', 'C2', 'S2', 'H2'], { karten: '104', vier: 'normal' }); assert.equal(of(six, 0, 'C5')[0], 'C5:5'); six.act(0, 'leg:C5.0:5'); assert.match(six.view(1).prompt.de, /Fünf Gleiche über Fünf/); assert.equal(of(six, 1, 'C9')[0], 'C9:5'); });

test('Joker: höchste Karte, als Ersatz auch in Paaren, Drillingen und Reihen', () => {
  const h = lage(['C2 C4', 'X1 X2 C5', 'C6 C7'], { joker: 'hoch' }); h.act(0, 'leg:C2.0:1'); assert.deepEqual(plays(h, 1), ['X1:1', 'X2:1']); h.act(1, 'leg:X1.0:1'); settle(h); assert.equal(h.state.turn, 1); assert.deepEqual(plays(h, 1), ['X2:1', 'C5:1']);
  const e = lage(['C8 S8 C3', 'CK X1 C9 S4', 'C6 C7'], { joker: 'ersatz' }); assert.deepEqual(of(e, 0, 'C8'), ['C8:2', 'C8:1']); e.act(0, 'leg:C8.0:2'); assert.deepEqual(of(e, 1, 'CK'), ['CK:2']); assert.deepEqual(of(e, 1, 'X1').sort(), ['X1:2:10', 'X1:2:6'], 'der Joker nennt beide Paare'); e.act(1, 'leg:X1.0:2:10'); assert.equal(short(e.state.hands[1]), 'C9 S4'); assert.match(e.view(0).zones.at(-1).label.de, /Zwei Könige/);
  const r = lage(['H5 X1 H7 H8 C3', 'C9 CT', 'C6 C7'], { joker: 'ersatz', reihen: 'farbe' }); assert.ok(of(r, 0, 'H5').includes('reihe:H5:2:4')); assert.equal(label(r, 0, 'reihe:H5.0:2:4'), 'Herz 5 bis 8'); r.act(0, 'reihe:H5.0:2:4'); assert.deepEqual(short(r.state.hands[0]), 'C3'); });

test('Pik-Drei schlägt den einzelnen Joker und räumt ab', () => {
  const t = lage(['X1 C4', 'S3 C5 H3', 'C6 C7'], { joker: 'hoch', dreischlaegt: true }); t.act(0, 'leg:X1.0:1'); assert.deepEqual(plays(t, 1), ['S3:1']); assert.match(t.view(1).prompt.de, /Pik-Drei/); t.act(1, 'leg:S3.0:1'); assert.equal(t.state.phase, 'raeumen'); settle(t); assert.equal(t.state.turn, 1); });

test('Reihen in einer Farbe oder als Straße: gleich lang und höher', () => {
  const hands = ['C4 C5 C6 C7 HK', 'C8 C9 CT S5 S6 S7 S8', 'H5 S6.1 D7 HJ'].map((x) => x.replace('S6.1', 'D6')); const t = lage(hands, { reihen: 'farbe' });
  assert.deepEqual(of(t, 0, 'C4'), ['reihe:C4:1:4', 'reihe:C4:1:3', 'C4:1'], 'die längste steht vorn'); assert.deepEqual(of(t, 0, 'C6'), ['reihe:C6:1:4', 'C6:1'], 'in der Mitte nur die ganze'); t.act(0, 'reihe:C4.0:1:3'); assert.match(t.view(1).prompt.de, /höhere Reihe mit 3/);
  assert.deepEqual(of(t, 1, 'S7'), ['reihe:S7:2:3', 'reihe:S7:3:3'], 'die niedrigste, die reicht, steht vorn'); assert.deepEqual(of(t, 1, 'C8'), ['reihe:C8:5:3']); t.act(1, 'reihe:C8.0:5:3'); assert.match(t.view(1).zones.at(-1).label.de, /Kreuz 8 bis 10/); settle(t); assert.equal(t.state.turn, 1);
  const s = lage(hands, { reihen: 'bunt' }); s.act(0, 'reihe:C4.0:1:3'); s.act(1, 'passen'); assert.deepEqual(of(s, 2, 'H5'), ['reihe:H5:2:3']); assert.equal(label(s, 2, 'reihe:H5.0:2:3'), 'Straße 5 bis 7'); });

test('Gleich hoch: erlaubt, setzt den Nächsten aus, vier aufeinander räumen ab', () => {
  const hands = ['C8 C4 C5', 'S8 SK C6', 'CK H8 C7', 'D8 CA C9']; const no = lage(hands); no.act(0, 'leg:C8.0:1'); assert.deepEqual(plays(no, 1), ['SK:1']);
  const a = lage(hands, { gleich: 'erlaubt' }); a.act(0, 'leg:C8.0:1'); assert.match(a.view(1).prompt.de, /Acht oder höher/); a.act(1, 'leg:S8.0:1'); assert.equal(a.state.turn, 2);
  const s = lage(hands, { gleich: 'aussetzen' }); s.act(0, 'leg:C8.0:1'); s.act(1, 'leg:S8.0:1'); assert.equal(s.state.turn, 3, 'Sitz 2 setzt aus'); assert.equal(s.state.passed[2], false, 'er ist nur einmal nicht dran');
  const v = lage(hands, { gleich: 'erlaubt', viervoll: true }); v.act(0, 'leg:C8.0:1'); v.act(1, 'leg:S8.0:1'); v.act(2, 'leg:H8.0:1'); v.act(3, 'leg:D8.0:1'); assert.equal(v.state.phase, 'raeumen'); assert.match(v.view(0).prompt.de, /räumt ab/); settle(v); assert.equal(v.state.turn, 3); });

test('Zwei und Acht räumen ab, mit 32 Karten das Ass', () => {
  for (const [raeumt, two, eight] of [['keine', false, false], ['zwei', true, false], ['acht', false, true], ['beide', true, true]]) for (const [card, want] of [['C2', two], ['C8', eight]]) { const t = lage([`${card} C4 C5`, 'H2 HA', 'S2 SA'], { raeumt }); t.act(0, `leg:${card}.0:1`); assert.equal(t.state.phase === 'raeumen', want, `${raeumt} ${card}`); }
  const p = lage(['C8 S8 C4', 'H2 S2', 'CA SA'], { raeumt: 'acht' }); p.act(0, 'leg:C8.0:2'); settle(p); assert.deepEqual([p.state.turn, p.state.top], [0, null]); const a = lage(['CA C7 C8', 'SA H9', 'HA D9'], { raeumt: 'zwei', karten: '32' }); a.act(0, 'leg:CA.0:1'); assert.equal(a.state.phase, 'raeumen'); });

test('Bube dreht um, bis der Stapel weg ist, Mehr schlägt weniger, Farbzwang', () => {
  const j = lage(['CJ C4 C5', 'CK C9', 'C6 C2', 'HJ H3'], { bubedreht: true }); j.act(0, 'leg:CJ.0:1'); assert.deepEqual(plays(j, 1), ['C9:1']); assert.equal(j.view(1).facts[0].value.de, 'niedrig schlägt hoch'); j.act(1, 'leg:C9.0:1'); j.act(2, 'leg:C6.0:1'); j.act(3, 'leg:H3.0:1'); settle(j); assert.equal(j.state.kurz, false); assert.equal(j.state.turn, 3);
  const m = lage(['CA C4', 'C5 S5 CK', 'C6 S6 H6', 'C7'], { mehrschlaegt: true }); m.act(0, 'leg:CA.0:1'); assert.deepEqual(plays(m, 1), ['C5:2', 'S5:2']); m.act(1, 'leg:C5.0:2'); assert.deepEqual(of(m, 2, 'C6'), ['C6:3', 'C6:2']);
  const f = lage(['H4 C3', 'H7 CA', 'CK H9 S2', 'SA HK'], { farbsperre: true }); f.act(0, 'leg:H4.0:1'); assert.equal(f.state.sperre, null); f.act(1, 'leg:H7.0:1'); assert.equal(f.state.sperre, 'H'); assert.deepEqual(plays(f, 2), ['H9:1']); assert.equal(f.view(2).facts[0].icon, 'H'); f.act(2, 'leg:H9.0:1'); f.act(3, 'leg:HK.0:1'); settle(f); assert.equal(f.state.sperre, null); });

test('Sieben gibt weiter, Zehn wirft ab', () => {
  const t = lage(['C7 S7 C4 CA HK', 'C9 S9 H3', 'C6 C2'], { sieben: true }); t.act(0, 'leg:C7.0:2'); assert.equal(t.state.phase, 'gabe'); assert.deepEqual(t.turns(), [0]); assert.match(t.view(0).prompt.de, /zwei Karten für \{s1\}/); assert.ok(!t.legal(0).some((a) => a.id === 'geben')); t.act(0, 'wahl:C4.0'); t.act(0, 'wahl:HK.0'); t.act(0, 'geben');
  assert.deepEqual(t.state.hands.map(short), ['CA', 'H3 C4 C9 S9 HK', 'C6 C2']); assert.equal(t.state.turn, 1); assert.ok(game.determinize(t.state, 0, makeRng(4)).hands[1].includes('HK.0'), 'wer gibt, weiß, wo die Karte ist');
  const z = lage(['CT C4', 'CK S9', 'C6 C2'], { zehn: true }); z.act(0, 'leg:CT.0:1'); z.act(0, 'wahl:C4.0'); z.act(0, 'geben'); assert.deepEqual(z.state.order, [0], 'mit dem Abwerfen fertig geworden'); assert.equal(z.state.turn, 1); assert.equal(z.view(1).zones.at(-1).label.de, '{s0}: Eine Zehn'); });

test('Verbotene letzte Karte: Wer damit fertig wird, ist Bettler', () => {
  const t = lage(['C2', 'C4 CK', 'C5 CA', 'C6 C7'], { ende: 'zwei' }); t.act(0, 'leg:C2.0:1'); assert.deepEqual([t.state.order, t.state.unten], [[], [0]]); assert.equal(t.view(1).seats[0].badges[0].text.de, '4. Bettler'); settle(t); t.act(1, 'leg:CK.0:1'); t.act(2, 'leg:CA.0:1'); settle(t); t.act(2, 'leg:C5.0:1'); t.act(3, 'leg:C7.0:1'); settle(t); t.act(3, 'leg:C6.0:1'); assert.ok(t.roundOver);
  assert.deepEqual(t.state.order, [2, 3, 1, 0]); assert.deepEqual(t.result.points, [0, 1, 3, 2]);
  const spoils = (ende, cards, o = {}, x = {}) => game.spoils(lage(['C4', 'C5', 'C6'], { ende, ...o }, x).state, { cards: ids(cards) }); assert.deepEqual([spoils('alles', 'C2'), spoils('zwei', 'X1'), spoils('zwei', 'C8', { raeumt: 'acht' }), spoils('sonder', 'C8', { raeumt: 'acht' }), spoils('sonder', 'C8'), spoils('zwei', 'CA', { karten: '32' }), spoils('zwei', 'C3', {}, { umgedreht: true }), spoils('zwei', 'C2', {}, { umgedreht: true })], [false, true, false, true, false, true, true, false]); });

test('Gestürzter Präsident: Wird ein anderer Erster, ist er sofort Bettler', () => {
  const t = lage(['C9', 'C4 CK S5', 'C5 CA', 'C6 C7 C8'], { sturz: true }, { rang: [2, 0, 1, 3] }); t.act(0, 'leg:C9.0:1'); assert.deepEqual([t.state.order, t.state.unten, t.state.hands[1]], [[0], [1], []]); assert.equal(t.state.weg.cards.length, 3); assert.equal(t.view(1).idle, true); assert.ok(!JSON.stringify(t.view(2)).includes('CK'), 'was er hatte, bleibt geheim'); t.act(2, 'leg:CA.0:1'); settle(t); t.act(2, 'leg:C5.0:1'); assert.ok(t.roundOver); assert.deepEqual(t.state.order, [0, 2, 3, 1]); assert.match(t.result.notes[0].de, /Gestürzt/);
  const again = lage(['C9 C3', 'CK', 'C5 CA', 'C6 C7'], { sturz: true }, { rang: [2, 0, 1, 3], turn: 1 }); again.act(1, 'leg:CK.0:1'); assert.deepEqual([again.state.order, again.state.unten], [[1], []], 'wird er selbst Erster, passiert nichts'); });

test('Tausch: eine, zwei oder drei Karten, zurück nach Wahl oder die niedrigsten, Kreuz-Drei dabei', () => {
  const next = (n, o) => { const t = newTable(n, o, 5); const rng = makeRng(3); while (!t.roundOver) { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, think(t, s, brain, 2, rng)); } } const order = t.state.order.slice(); t.nextRound(); return [t, order]; };
  const many = (n, tauschzahl) => next(n, { tauschzahl })[0].state.tausch.map((x) => x.karten.length); assert.deepEqual([many(4, 'eins'), many(4, 'zwei'), many(4, 'drei'), many(6, 'drei'), many(3, 'drei')], [[1], [2, 1], [3, 2], [3, 2, 1], [3]]);
  const [t, order] = next(4, { rueckgabe: 'niedrigste', tauschzahl: 'drei' }); const s = t.state; const both = [...s.hands[order[0]], ...s.tausch[0].karten]; const low = both.sort((a, b) => game.at(a) - game.at(b)).slice(0, 3).map((c) => game.at(c)); t.runAuto(); assert.equal(s.phase, 'spiel', 'zu wählen gibt es nichts'); assert.deepEqual(s.neu[order[3]].map((c) => game.at(c)), low); assert.deepEqual(s.hands.map((h) => h.length), [13, 13, 13, 13]);
  const k = newTable(4, { kreuzdrei: true }, 7); const seat = k.state.turn; assert.ok(k.legal(seat).every((a) => a.card === 'C3.0' || a.cards?.includes('C3.0'))); assert.match(k.view(seat).prompt.de, /Kreuz-Drei muss/); for (const l of [1, 2, 3]) assert.ok(k.legal(seat).some((a) => a.id === think(k, seat, brain, l, makeRng(l)))); k.act(seat, 'leg:C3.0:1'); assert.equal(k.state.muss, null); });

test('Alte Spielstände ohne die neuen Felder laufen weiter', () => {
  const t = newTable(4, {}, 9); const s0 = t.state.turn; t.act(s0, t.legal(s0)[0].id); const snap = clone(t.snapshot()); for (const k of ['regeln', 'schlicht', 'kurz', 'sperre', 'haufen', 'wisch', 'aus', 'muss', 'gabe', 'unten', 'weg']) delete snap.state[k]; delete snap.state.top.art; delete snap.state.top.i; snap.options = { tausch: true, anfang: 'bettler', vier: 'raeumen', passen: 'raus' };
  for (const level of [1, 2]) { const r = Table.restore(clone(snap), { game, manifest }); const rng = makeRng(level); let k = 0; while (!r.over && k++ < 3000) { if (r.roundOver) { r.nextRound(); continue; } if (r.auto()) { r.runAuto(); continue; } const s = r.turns()[0]; for (let i = -1; i < 4; i++) r.view(i); r.act(s, think(r, s, brain, level, rng)); } assert.ok(r.over); assert.equal(r.totals.reduce((a, b) => a + b), 18); } });

test('Zufallsspiel über alle Hausregeln: kein Leck, nichts bleibt hängen', () => { assert.deepEqual(checkGame({ game, manifest }, { rounds: 40, seed: 91 }).errors, []); });

test('KI: mit jeder Hausregel nur Erlaubtes, vollständige Texte, Punkte gehen auf', () => {
  const rng = makeRng(5); for (let n = 0; n < 40; n++) { const o = {}; for (const x of manifest.options) o[x.id] = x.type === 'toggle' ? rng() < 0.5 : rng.pick(x.choices).value; const players = 3 + (n % 6); const t = newTable(players, cleanOptions(manifest, o), n + 1, 2);
    for (let k = 0; k < 2500 && !t.over; k++) { if (t.roundOver) { t.nextRound(); continue; } if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const legal = t.legal(s); const id = brain.choose({ legal, seat: s, level: 1 + ((s + n) % 2), rng, view: t.view(s), options: t.options, game, sample: () => t.sample(s, rng) }); assert.ok(legal.some((a) => a.id === id), `${id} ist nicht erlaubt`); const v = t.view(s); for (const x of [v.prompt, v.tip, game.explain(t.state, s, id), ...legal.map((a) => a.label), ...v.facts.map((f) => f.value)].filter(Boolean)) for (const lang of ['de', 'en']) { const text = kit.t(x, lang); assert.ok(text && !/undefined|null|NaN|[–—]/.test(text), text); } t.act(s, id); }
    assert.ok(t.over); assert.equal(t.totals.reduce((a, b) => a + b), players * (players - 1)); } });

test('KI: nutzt Reihen, meidet die verbotene letzte Karte, höhere Stufen gewinnen öfter', () => {
  const rng = makeRng(2); const r = lage(['H4 H5 H6 H7 CK', 'C9 CT C2', 'C8 S9 S2'], { reihen: 'farbe' }); assert.match(think(r, 0, brain, 2, rng), /^reihe:.*:1:4$/); const e = lage(['C2 C4', 'C9 CT CA', 'C8 S9 SA'], { ende: 'zwei' }); for (const l of [2, 3]) assert.equal(think(e, 0, brain, l, rng), 'leg:C2.0:1', 'erst die Zwei, dann die Vier');
  for (const options of [{ joker: 'ersatz', reihen: 'farbe' }, { raeumt: 'beide', gleich: 'aussetzen', ende: 'zwei' }, { karten: '32', sieben: true, zehn: true, bubedreht: true }]) { const p = [0, 0]; for (let n = 0; n < 80; n++) { const t = newTable(4, options, 20 + (n >> 1), 1); while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; t.act(s, think(t, s, brain, (s + n) % 2 ? 1 : 2, rng)); } t.totals.forEach((x, s) => { p[(s + n) % 2] += x; }); } assert.ok(p[0] > p[1] * 1.15, `${JSON.stringify(options)}: ${p}`); } });
