/* Hausregeln von Lügen: jede mindestens einmal mit nachgerechnetem Ergebnis, dazu Geheimhaltung und KI. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, clone, cleanOptions, defaultOptions } from '../core/runtime.js';
import { checkGame } from '../tools/pruefen.mjs';
import makeGame from '../packs/games/luegen/game.js';
import makeBrain from '../packs/games/luegen/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/luegen/paket.json', import.meta.url)));
const game = makeGame(kit); const brain = makeBrain(kit);
const ids = (text) => (text ? text.trim().split(/\s+/).map((c) => (c.includes('.') ? c : `${c}.0`)) : []);
const newTable = (players, options = {}, seed = 1) => new Table({ game, manifest, players, options: { ...defaultOptions(manifest), karten: '52', ...options }, seed, rounds: 1, dealer: players - 1 });
/** Tisch mit vorgegebenen Blättern, Sitz 0 eröffnet. */
function deal(hands, options = {}) {
  const t = newTable(hands.length, options); const s = t.state; s.hands = hands.map(ids); s.cards = s.hands.flat(); assert.equal(new Set(s.cards).size, s.cards.length); const all = (1 << hands.length) - 1;
  s.know = [...hands.keys(), hands.length].map((v) => s.cards.map((c) => (s.hands[v]?.includes(c) ? 1 << v : v === hands.length ? all : all & ~(1 << v)))); return t;
}
const pick = (t, seat, cards) => { for (const c of ids(cards)) t.act(seat, `wahl:${c}`); };
const lay = (t, seat, cards, r) => { pick(t, seat, cards); if (r && !t.legal(seat).some((a) => a.id === `leg:${r}`)) t.act(seat, 'mehr'); t.act(seat, r ? `leg:${r}` : 'leg'); };
const settle = (t) => { while (t.auto()) t.runAuto(); };
const has = (t, seat, id) => t.legal(seat).some((a) => a.id === id);
const legs = (t, seat) => t.legal(seat).map((a) => a.id).filter((id) => id.startsWith('leg'));
const sizes = (t) => t.state.hands.map((h) => h.length);

test('Ansagen auf- und abwärts, nach dem Ass kommt die Zwei', () => {
  const next = (ansage, first) => { const t = deal(['C5 C6 C7', 'S8 S9 ST', 'H2 H3 H4'], { ansage }); lay(t, 0, 'C5', first); pick(t, 1, 'S8'); return [legs(t, 1), game.claims(t.state)]; };
  assert.deepEqual(next('gleich', 'Q'), [['leg'], ['Q']]); assert.deepEqual(next('hoch', 'Q'), [['leg'], ['K']]); assert.deepEqual(next('hoch', 'A'), [['leg'], ['2']]); assert.deepEqual(next('runter', '2'), [['leg'], ['A']]); assert.deepEqual(next('nachbar', '8'), [['leg:7', 'leg:9'], ['7', '9']]); assert.deepEqual(next('nah', '8'), [['leg:8', 'leg:7', 'leg:9'], ['7', '8', '9']]);
  const t = deal(['C5 C6 C7', 'S6 S9 ST', 'H2 H3 H4'], { ansage: 'hoch' }); lay(t, 0, 'C5', '5'); assert.equal(t.view(1).facts[0].value.de, 'Sechs'); lay(t, 1, 'S6'); assert.deepEqual([t.state.claim.rank, t.state.claim.n], ['6', 1]); lay(t, 2, 'H2 H3'); assert.equal(t.state.claim.rank, '7'); t.act(0, 'zweifel'); settle(t); assert.deepEqual(sizes(t), [2, 2, 5], 'Sitz 2 nimmt vier Karten'); assert.deepEqual(t.turns(), [0]); });

test('Zwei Kartenspiele und Joker: acht Karten je Wert, Joker sind immer wahr', () => {
  const cards = (o, n = 4) => { const s = newTable(n, o).state; return [s.cards.length, new Set(s.cards).size, game.exist(s)]; }; assert.deepEqual(cards({ karten: '104' }), [104, 104, 8]); assert.deepEqual(cards({ karten: '64', joker: 2 }), [66, 66, 10]); assert.deepEqual(cards({ karten: '52', joker: 4 }), [56, 56, 8]);
  const t = deal(['CK X1 C3', 'S8 S9', 'H2 H3'], { joker: 2 }); lay(t, 0, 'CK X1', 'K'); t.act(1, 'zweifel'); settle(t); assert.equal(t.state.record[0].truths, 1); assert.deepEqual(sizes(t), [1, 4, 2]); assert.match(newTable(4, { karten: '104' }).view(0).facts[0].value.de, /offen/);
  const v = deal(['C5 S5 H5 D5 C5.1 C9', 'S5.1 S9', 'H2 H3'], { karten: '104' }); v.act(0, 'vier:5'); assert.deepEqual(sizes(v)[0], 2); assert.deepEqual(v.state.gone, [], 'vier Fünfen sind noch im Spiel'); v.act(0, 'wahl:C9.0'); v.act(0, 'mehr'); assert.ok(has(v, 0, 'leg:5')); });

test('Nur eine Karte prüfen: Der Zweifler sucht aus, nur die zählt', () => {
  for (const wrong of [true, false]) {
    const t = deal(['CK C2 C3 C4', 'S8 S9', 'H2 H3'], { pruefen: 'eine' }); lay(t, 0, 'CK C2', 'K'); t.act(1, 'zweifel'); assert.equal(t.state.phase, 'zeig'); assert.deepEqual(t.turns(), [1]); assert.equal(t.legal(1).length, 2); assert.deepEqual(t.legal(0), []); assert.ok(t.view(1).zones.find((z) => z.id === 'gelegt').cards.some((c) => c.id === t.legal(1)[0].card), 'die verdeckte Karte ist antippbar');
    const at = t.state.pile[0].cards.findIndex((c) => (c === 'C2.0') === wrong); t.act(1, `zeig:${at}`); t.runAuto(); assert.equal(t.state.phase, 'urteil'); assert.equal(t.view(2).zones.find((z) => z.id === 'gelegt').cards.filter((c) => c.face).length, 1); assert.ok(!JSON.stringify(t.view(2)).includes(wrong ? 'CK' : 'C2'), 'die andere bleibt geheim'); settle(t); assert.deepEqual(sizes(t), wrong ? [4, 2, 2] : [2, 4, 2]);
  }
  const one = deal(['CK C2 C3', 'S8 S9', 'H2 H3'], { pruefen: 'eine' }); lay(one, 0, 'C2', 'K'); one.act(1, 'zweifel'); assert.equal(one.state.phase, 'auf', 'bei einer Karte gibt es nichts auszusuchen'); });

test('Heimlich eine mehr: Der Tisch zeigt die Ansage, ein Zweifel deckt es auf', () => {
  const t = deal(['CK SK C2 C3', 'S8 S9', 'H2 H3', 'H8 H9'], { mehrlegen: true }); pick(t, 0, 'CK SK C2'); t.act(0, 'heimlich'); assert.equal(t.legal(0).find((a) => a.id === 'leg:K').label.de, '2 × König'); t.act(0, 'leg:K');
  assert.deepEqual([t.state.claim.n, t.state.pile[0].cards.length], [2, 3]); const v = t.view(1); assert.equal(v.seats[0].cards, 2, 'die anderen glauben an zwei Karten auf der Hand'); assert.equal(v.zones.find((z) => z.id === 'gelegt').cards.length, 2); assert.equal(t.view(0).zones.find((z) => z.id === 'gelegt').cards.length, 3);
  const d = game.determinize(t.state, 1, makeRng(3)); assert.deepEqual(d.hands.map((h) => h.length), [2, 2, 2, 2], 'auch die KI erfährt nichts'); assert.deepEqual(game.view(d, 1), game.view(t.state, 1));
  t.act(1, 'zweifel'); while (t.state.phase === 'auf') t.runAuto(); assert.equal(t.state.lie, true); assert.match(t.view(1).prompt.de, /zu viel/); settle(t); assert.deepEqual(sizes(t), [4, 2, 2, 2]);
  const e = deal(['CK SK', 'S8 S9', 'H2 H3'], { mehrlegen: true }); pick(e, 0, 'CK SK'); assert.ok(!has(e, 0, 'heimlich'), 'nicht mit den letzten Karten'); const f = deal(['CK SK HK DK C2 C3', 'S8 S9', 'H2 H3'], { mehrlegen: true }); pick(f, 0, 'CK SK HK DK'); f.act(0, 'heimlich'); pick(f, 0, 'C2'); f.act(0, 'leg:K'); assert.deepEqual([f.state.claim.n, sizes(f)[0]], [4, 1]); });

test('Passen: Will niemand mehr, kommt der Stapel weg, und wer gelegt hat, eröffnet', () => {
  const t = deal(['CK C2 C3', 'S8 S9', 'H2 H3', 'H8 H9'], { passen: true }); assert.ok(!has(t, 0, 'passe'), 'wer eröffnet, muss legen'); lay(t, 0, 'C2', 'K'); t.act(1, 'passe'); assert.deepEqual(t.turns(), [2]); assert.ok(has(t, 2, 'zweifel'), 'jetzt darf der Nächste zweifeln'); t.act(2, 'passe'); t.act(3, 'passe'); assert.deepEqual([t.turns()[0], t.state.claim, t.state.weg.length], [0, null, 1]); assert.deepEqual(sizes(t), [2, 2, 2, 2]);
  assert.ok(!JSON.stringify(t.view(1)).includes('C2')); const other = new Set(); for (let i = 0; i < 40; i++) other.add(game.determinize(t.state, 1, makeRng(i)).weg[0]); assert.ok(other.size > 2, 'was da liegt, weiß nur, wer es gelegt hat'); assert.deepEqual(game.determinize(t.state, 0, makeRng(1)).weg, ['C2.0']); });

test('Asse sind tabu, letzte Karten müssen stimmen, höchstens eine oder drei auf einmal', () => {
  const a = deal(['CA SA HA DA C5', 'S8 S9', 'H2 H3'], { asse: true }); assert.ok(!has(a, 0, 'vier:A')); a.act(0, 'wahl:CA.0'); a.act(0, 'mehr'); assert.ok(!has(a, 0, 'leg:A') && has(a, 0, 'leg:K')); assert.match(deal(['CA C5', 'S8', 'H2'], { asse: true }).view(0).tip.de, /Schmuggle/); const w = deal(['CA C5 C6', 'S8 S9', 'H2 H3'], { asse: true, ansage: 'hoch' }); lay(w, 0, 'CA', 'K'); assert.deepEqual(game.claims(w.state), ['2'], 'nach dem König kommt die Zwei');
  const e = deal(['CK C2 C3', 'S8 S9', 'H2 H3'], { ehrlich: true }); lay(e, 0, 'C2', 'K'); pick(e, 1, 'S8 S9'); assert.ok(!has(e, 1, 'leg') && has(e, 1, 'zweifel')); assert.equal(game.tempting(e.state, 1)[0].id, 'leg'); e.act(1, 'wahl:S9.0'); assert.ok(has(e, 1, 'leg'), 'eine Karte darf gelogen sein, solange noch eine bleibt');
  const s = deal(['CA', 'S8 S9', 'H2 H3'], { ehrlich: true, asse: true }); assert.deepEqual(s.legal(0).map((x) => x.id), ['passe'], 'ein einzelnes Ass kann nicht eröffnen'); s.act(0, 'passe'); assert.deepEqual(s.turns(), [1]);
  for (const [anzahl, n] of [[1, 1], [3, 3]]) { const t = deal(['C2 C3 C4 C5 C6', 'S8 S9', 'H2 H3'], { anzahl }); for (let i = 0; i < n; i++) t.act(0, t.legal(0).find((x) => x.selected === false).id); assert.ok(!t.legal(0).some((x) => x.selected === false)); } });

test('Danach eröffnet, wer den Stapel nimmt. Bis zum Letzten: Punkte nach Platz', () => {
  const v = deal(['CK C2 C3', 'S8 S9', 'H2 H3'], { eroeffnen: 'verlierer' }); lay(v, 0, 'CK', 'K'); v.act(1, 'zweifel'); settle(v); assert.deepEqual(v.turns(), [1]);
  const t = deal(['CK', 'S8 S9', 'H2 H3', 'H8'], { bisletzter: true }); lay(t, 0, 'CK', 'A'); t.act(1, 'glaub'); settle(t); assert.ok(!t.roundOver); assert.deepEqual([t.turns()[0], t.state.weg.length], [1, 1]); assert.equal(t.view(0).idle, true); assert.equal(t.view(1).seats[0].badges[0].text.de, '1. Platz');
  lay(t, 1, 'S8', '8'); lay(t, 2, 'H2'); lay(t, 3, 'H8'); assert.deepEqual(t.turns(), [1], 'Sitz 0 wird übersprungen'); t.act(1, 'zweifel'); settle(t); assert.deepEqual(t.state.platz, [0, 3], 'wahr gelegt und fertig'); assert.deepEqual(sizes(t), [0, 4, 1, 0]); assert.deepEqual(t.turns(), [1], 'wer wahr gelegt hat, ist fertig, also eröffnet der Nächste'); lay(t, 1, 'S9', '9'); lay(t, 2, 'H3'); t.act(1, 'glaub'); settle(t); assert.ok(t.roundOver); assert.deepEqual(t.result.points, [3, 0, 1, 2]); assert.deepEqual(t.result.feats[0], ['frech', 'nie', 'meister']); });

test('Alte Spielstände ohne die neuen Felder laufen weiter', () => {
  const t = newTable(4, {}, 9); lay(t, 0, t.state.hands[0][0].slice(0, 2), '7'); const snap = clone(t.snapshot()); for (const k of ['regeln', 'je', 'limit', 'weg', 'platz', 'frech', 'passt', 'heimlich', 'eine', 'off']) delete snap.state[k]; for (const x of snap.state.pile) { delete x.rank; delete x.n; } snap.options = { karten: '52', zweifeln: 'next', vierlinge: true };
  for (const level of [1, 2, 3]) { const r = Table.restore(clone(snap), { game, manifest }); const rng = makeRng(level); let k = 0; while (!r.over && k++ < 3000) { if (r.auto()) { r.runAuto(); continue; } const s = r.turns()[0]; r.view(s); r.act(s, think(r, s, brain, level, rng)); } assert.ok(r.over, `Stufe ${level}`); } });

test('Zufallsspiel über alle Hausregeln: kein Leck, nichts bleibt hängen', () => { assert.deepEqual(checkGame({ game, manifest }, { rounds: 12, seed: 71 }).errors, []); });

test('KI: wählt mit jeder Hausregel nur Erlaubtes, Texte sind vollständig', () => {
  const rng = makeRng(5); for (let n = 0; n < 16; n++) { const o = {}; for (const x of manifest.options) o[x.id] = x.type === 'toggle' ? rng() < 0.5 : rng.pick(x.choices).value; const t = newTable(3 + (n % 6), cleanOptions(manifest, o), n + 1);
    for (let k = 0; k < 2500 && !t.roundOver; k++) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const legal = t.legal(s); const id = brain.choose({ legal, seat: s, level: 1 + ((s + n) % 3), rng, view: t.view(s), options: t.options, game, sample: () => t.sample(s, rng) }); assert.ok(legal.some((a) => a.id === id), `${id} ist nicht erlaubt`); if (k % 7 === 0) { const v = t.view(s); for (const x of [v.prompt, v.tip, game.explain(t.state, s, id), ...v.facts.map((f) => f.value)]) for (const lang of ['de', 'en']) { const text = kit.t(x, lang); assert.ok(text && !/undefined|null|NaN|[–—]/.test(text), text); } } t.act(s, id); } assert.ok(t.roundOver); } });

test('KI: höhere Stufen gewinnen auch mit den großen Spielweisen klar öfter', () => {
  for (const options of [{ ansage: 'hoch' }, { karten: '104', joker: 4, passen: true }, { asse: true, ehrlich: true, bisletzter: true }]) for (const [a, b] of [[2, 1], [3, 2]]) {
    const p = [0, 0]; const rng = makeRng(3); for (let n = 0; n < 24; n++) { const t = newTable(4, options, 50 + (n >> 1)); while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; t.act(s, think(t, s, brain, (s + n) % 2 ? b : a, rng)); } t.totals.forEach((x, s) => { p[(s + n) % 2] += x; }); } assert.ok(p[0] > p[1], `${JSON.stringify(options)} ${a} gegen ${b}: ${p}`); } });
