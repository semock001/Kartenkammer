/* Quartett: die später dazugekommenen Hausregeln. Hilfen wie in quartett.test.js, Karten heißen wie auf dem Bild („B3“). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { kit, Table, think, makeRng, clone } from '../core/runtime.js';
import { checkGame } from '../tools/pruefen.mjs';
import makeGame from '../packs/games/quartett/game.js';
import makeBrain from '../packs/games/quartett/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/quartett/paket.json', import.meta.url)));
const game = makeGame(kit); const brain = makeBrain(kit);
const c = (name) => `${'CSHD'[name[1] - 1]}${'789TJQKA'['ABCDEFGH'.indexOf(name[0])]}.0`; const cs = (text) => (text ? text.trim().split(/\s+/).map(c) : []); const g = (letter) => 'ABCDEFGH'.indexOf(letter);
/** Genau diese Blätter, der Rest ist schon abgelegt. */
function exact(hands, options = {}, rest = '') {
  const n = hands.length; const t = new Table({ game, manifest, players: n, dealer: n - 1, rounds: 1, seed: 1, options }); const s = t.state; s.hands = hands.map(cs); s.stock = cs(rest); s.haufen = []; s.phase = options.art === 'trumpf' ? 'wahl' : options.art === 'ziehen' ? 'ziehen' : 'frage';
  if (options.art === 'trumpf') { s.alt = s.hands.map((h) => h.length); s.blind = 0; return t; }
  const here = new Set([...s.hands.flat(), ...s.stock].map(game.groupOf)); const all = (1 << (n + (s.stock.length ? 1 : 0))) - 1; s.laid[n - 1] = [...'ABCDEFGH'].map((_, i) => i).filter((i) => !here.has(i)); s.wer = s.cards.map((x) => (here.has(game.groupOf(x)) ? all : 0)); s.wissen = s.hands.map(() => s.wer.slice()); return t;
}
const settle = (t, until) => { while (t.auto() && t.auto().id !== until) t.runAuto(); }; const ids = (t, s) => t.legal(s).map((a) => a.id); const has = (t, s, name) => t.state.hands[s].includes(c(name));
function ask(t, seat, card, to, until) { t.act(seat, t.state.hands[seat].some((x) => x[1] === c(card)[1]) ? `wahl:${t.state.hands[seat].find((x) => x[1] === c(card)[1])}` : `gruppe:${g(card[0])}`); if (t.state.regeln.genau && t.state.karte !== c(card)) t.act(seat, `karte:${c(card)}`); if (t.state.phase === 'frage') t.act(seat, `frag:${to}`); settle(t, until); }
const place = (t, name) => { const s = t.state; const at = s.hands.findIndex((h) => h.includes(c(name))); return at >= 0 ? at : s.hands.length; };

test('Nach jeder Gruppe fragen: auch ohne eigene Karte, und die Frage verrät dann nichts', () => {
  const plain = exact(['A1', 'A2 B2', 'A3 A4 B1 B3 B4']); assert.ok(!ids(plain, 0).includes('gruppe:1')); assert.equal(game.tempting(plain.state, 0)[0].id, 'gruppe:1');
  const t = exact(['A1', 'A2 B2', 'A3 A4 B1 B3 B4'], { jede: true }); assert.ok(ids(t, 0).includes('gruppe:1')); assert.deepEqual(game.tempting(t.state, 0), []); ask(t, 0, 'B2', 1); assert.ok(has(t, 0, 'B2')); assert.deepEqual(t.turns(), [0]);
  const u = exact(['A1', 'A2 B2', 'A3 A4 B1 B3 B4'], { jede: true }); ask(u, 0, 'B1', 1); assert.equal(u.state.min[0][1], 0, 'eine Frage beweist keinen Besitz mehr');
});

test('Bluffen: Die Frage nach einer eigenen Karte führt zu einem Nein, und niemand schließt sie beim Fragenden aus', () => {
  const t = exact(['A1 A2', 'A3 B1 B2', 'A4 B3 B4'], { bluff: true }); t.act(0, `wahl:${c('A1')}`); const own = t.legal(0).find((a) => a.id === `karte:${c('A1')}`); assert.equal(own.label.de, 'A1 (deine)'); ask2(t, 'A1', 1); assert.deepEqual(t.turns(), [1]); assert.ok(has(t, 0, 'A1')); assert.ok(t.state.wer[t.state.cards.indexOf(c('A1'))] & 1);
  const u = exact(['A1 A2', 'A3 B1 B2', 'A4 B3 B4']); u.act(0, `wahl:${c('A1')}`); assert.ok(!ids(u, 0).includes(`karte:${c('A1')}`));
  function ask2(x, card, to) { x.act(0, `karte:${c(card)}`); x.act(0, `frag:${to}`); settle(x); }
});

test('Nur eine Karte je Gruppe: Die gefragte Person sucht sie aus, eine einzige geht von selbst', () => {
  const t = exact(['A1 B1', 'A2 A3 B2', 'A4 B3 B4'], { frage: 'eine' }); ask(t, 0, 'A2', 1); assert.equal(t.state.phase, 'geben'); assert.deepEqual(t.turns(), [1]); assert.deepEqual(ids(t, 1), [`gib:${c('A2')}`, `gib:${c('A3')}`]); assert.match(t.view(1).prompt.de, /Welche Karte aus A gibst du \{s0\}/); assert.ok(t.view(1).why[c('B2')].de);
  t.act(1, `gib:${c('A3')}`); settle(t); assert.ok(has(t, 0, 'A3') && has(t, 1, 'A2')); assert.equal(t.state.min[1][0], 1, 'dort ist noch eine'); assert.deepEqual(t.turns(), [0]); t.act(0, 'frag:1'); settle(t); assert.ok(has(t, 0, 'A2'), 'nur noch eine: keine Auswahl nötig'); assert.equal(t.state.min[1][0], 0);
});

test('Bitte: Ohne das Zauberwort gibt es nichts, auch wenn die Person die Karte hat', () => {
  const t = exact(['A1 B1', 'A2 A3 B2 B3', 'A4 B4'], { zauber: 'bitte' }); t.act(0, `wahl:${c('A1')}`); t.act(0, `karte:${c('A2')}`); t.act(0, 'frag:1'); t.runAuto(); assert.match(t.view(0).prompt.de, /Das Bitte hat gefehlt/); settle(t); assert.ok(!has(t, 0, 'A2')); assert.deepEqual(t.turns(), [1]); assert.equal(t.state.wer[t.state.cards.indexOf(c('A2'))], 0b110, 'die Antwort verrät nichts');
  const u = exact(['A1 B1', 'A2 A3 B2 B3', 'A4 B4'], { zauber: 'bitte' }); u.act(0, 'bitte'); const events = (u.act(0, `wahl:${c('A1')}`), u.act(0, `karte:${c('A2')}`), u.act(0, 'frag:1')); assert.equal(events[0].text.de, '{s1}, hast du Gurkuline, bitte?'); settle(u); assert.ok(has(u, 0, 'A2')); assert.equal(u.state.bitte, false, 'für jede Frage neu'); assert.ok(!ids(u, 0).includes('danke'));
});

test('Danke: Vergessen heißt, die Karte geht zurück und der Zug ist weg', () => {
  const start = () => { const t = exact(['A1 B1', 'A2 A3 B2 B3', 'A4 B4'], { zauber: 'beides' }); t.act(0, 'bitte'); ask(t, 0, 'A2', 1); assert.ok(ids(t, 0).includes('danke')); return t; };
  const t = start(); t.act(0, 'bitte'); t.act(0, `karte:${c('A3')}`); t.act(0, 'frag:1'); assert.equal(t.state.phase, 'vergessen'); assert.match(t.view(0).prompt.de, /^Danke vergessen! A2 Gurkuline geht zurück/); settle(t); assert.ok(has(t, 1, 'A2') && has(t, 1, 'A3')); assert.deepEqual(t.turns(), [1]);
  const u = start(); u.act(0, 'danke'); u.act(0, 'bitte'); u.act(0, `karte:${c('A3')}`); u.act(0, 'frag:1'); settle(u); assert.ok(has(u, 0, 'A2') && has(u, 0, 'A3'));
  const q = exact(['A1 A2 A3 B1', 'A4 B2', 'B3 B4'], { zauber: 'beides', ansagen: true }); q.act(0, 'bitte'); ask(q, 0, 'A4', 1); assert.ok(ids(q, 0).includes('danke')); q.act(0, 'quartett:0'); settle(q); assert.ok(!ids(q, 0).includes('danke'), 'was schon abgelegt ist, geht nicht zurück'); q.act(0, 'bitte'); ask(q, 0, 'B2', 1); assert.ok(has(q, 0, 'B2')); assert.deepEqual(q.state.laid[0], [0]);
});

test('Glück beim Ziehen: Genau die gefragte Karte vom Stapel, alle sehen sie, und es geht weiter', () => {
  const t = exact(['A1 B1', 'A2 B2', 'A3 B3'], { glueck: true, stapel: true }, 'B4 A4'); ask(t, 0, 'A4', 1, 'gezogen'); assert.match(t.view(0).prompt.de, /und fragst weiter/); assert.match(t.view(2).prompt.de, /zieht A4 Knollbert und fragt weiter/); settle(t); assert.deepEqual(t.turns(), [0]); assert.equal(t.state.wer[t.state.cards.indexOf(c('A4'))], 1);
  const u = exact(['A1 B1', 'A2 B2', 'A3 B3'], { glueck: true, stapel: true }, 'A4 B4'); ask(u, 0, 'A4', 1); assert.deepEqual(u.turns(), [1], 'eine andere Karte hilft nicht'); const v = exact(['A1 B1', 'A2 B2', 'A3 B3'], { glueck: true, stapel: true, frage: 'gruppe', danach: 'reihum' }, 'B4 A4'); v.state.hands[1] = cs('B2'); v.state.hands[2] = cs('A3 B3 A2'); ask(v, 0, 'A4', 1); assert.deepEqual(v.turns(), [0], 'bei Gruppenfragen zählt die Gruppe');
});

test('Schluss, wenn jemand keine Karten mehr hat: Offene Gruppen zählen für niemanden', () => {
  const t = exact(['A1 A2 A3', 'A4 B1 B2', 'B3 B4'], { ende: 'leer' }); ask(t, 0, 'A4', 1); assert.ok(t.roundOver); assert.deepEqual(t.result.points, [1, 0, 6]); assert.match(t.result.notes[1].de, /keine Karten mehr/);
});

test('Quartette ziehen: niemand fragt, die Karte sehen nur die beiden, Quartette liegen sofort', () => {
  const t = exact(['A1 A2 A3', 'A4 B1', 'B2 B3 B4'], { art: 'ziehen' }); assert.deepEqual(ids(t, 0), ['bei:1', 'bei:2']); t.act(0, 'bei:1'); assert.deepEqual(ids(t, 0), ['zieh:0', 'zieh:1']); const grid = t.view(0).zones.find((z) => z.kind === 'grid'); assert.equal(grid.cards.length, 2); assert.ok(grid.cards.every((x) => x.face === null));
  t.act(0, 'zieh:0'); const [card] = t.state.neu.cards; assert.ok(t.view(0).prompt.de.startsWith('Du ziehst')); assert.match(t.view(1).prompt.de, /zieht dir .+ weg/); assert.ok(!t.view(2).prompt.de.includes(game.full(card))); assert.ok(!JSON.stringify(t.view(2).zones).includes(card.slice(0, 2)) || t.state.hands[2].some((x) => x.slice(0, 2) === card.slice(0, 2))); settle(t);
  if (card === c('A4')) assert.deepEqual(t.state.laid[0], [0]); assert.deepEqual(t.turns(), [1]);
  for (const n of [2, 3, 5]) { const u = new Table({ game, manifest, players: n, options: { art: 'ziehen', stapel: true }, seed: n, rounds: 1 }); assert.equal(u.state.stock.length, 0); const rng = makeRng(n); while (!u.over) { if (u.auto()) u.runAuto(); else { const s = u.turns()[0]; u.act(s, think(u, s, brain, 3, rng)); const m = game.denken(u.state, s); u.state.cards.forEach((x, i) => { if (m[i]) assert.ok(m[i] & (1 << u.state.hands.findIndex((h) => h.includes(x))), 'das Wissen stimmt'); }); } } assert.ok(u.state.fragen <= 60); }
});

const T = { art: 'trumpf' };
test('Ein Monster schlägt alle, nur nicht die Karten mit der Nummer 1', () => {
  const t = exact(['C3 A2', 'B4 A3', 'F3 A4'], { ...T, monster: true }); t.act(0, 'wert:0'); assert.deepEqual(t.state.sieger, [0]); assert.match(t.view(1).prompt.de, /^Leselotte schlägt alles! Der Stich gehört \{s0\}/); const u = exact(['C3 A2', 'B4 A3', 'A1 A4'], { ...T, monster: true }); u.act(0, 'wert:0'); assert.deepEqual(u.state.sieger, [2], 'Größe 168 reicht, obwohl B4 größer ist'); assert.match(u.view(2).prompt.de, /Stich für dich/);
  const v = exact(['C3 A2', 'B4 A3'], T); v.act(0, 'wert:0'); assert.deepEqual(v.state.sieger, [1]); assert.equal(game.explain(t.state, 1, 'wert:0') !== null, true); assert.equal(game.beatenBy({ cards: kit.buildDeck(manifest.deck), regeln: { monster: true, mief: true } }, c('C3'), 0), 8);
});

test('Der Verlierer sagt an', () => { const t = exact(['F1 A1', 'C1 A2', 'E3 A3'], { ...T, ansage: 'verlierer' }); t.act(0, 'wert:0'); settle(t); assert.deepEqual(t.turns(), [2], '17 cm sind am kleinsten'); const m = exact(['C3 A1', 'B1 A2', 'E3 A3'], { ...T, ansage: 'verlierer' }); m.act(0, 'wert:4'); settle(m); assert.deepEqual(m.turns(), [1], 'beim Mief ist der größte Wert der schlechteste'); });

test('Zwei Werte auf einmal: Nur wer in beiden vorn liegt, gewinnt, sonst bleibt alles liegen', () => {
  const t = exact(['F3 A1', 'C1 A2', 'B4 A3'], { ...T, zwei: true }); t.act(0, 'wert:1'); assert.equal(t.legal(0).find((a) => a.id === 'wert:1').selected, true); assert.equal(t.state.phase, 'wahl'); t.act(0, 'wert:3'); assert.deepEqual(t.state.sieger, [0]); assert.match(t.view(0).prompt.de, /Lavinia liegt bei Schreck und Alter vorn/); settle(t); assert.equal(t.state.hands[0].length, 4); assert.equal(t.view(0).lastTrick.label.de, 'Schreck und Alter');
  const u = exact(['F3 A1', 'C1 A2', 'B4 A3'], { ...T, zwei: true }); u.act(0, 'wert:0'); u.act(0, 'wert:1'); assert.deepEqual(u.state.sieger, [0, 2]); assert.match(u.view(1).prompt.de, /Niemand liegt in beiden vorn/); settle(u); assert.equal(u.state.haufen.length, 3);
  const w = exact(['F3 A1', 'C1 A2', 'B4 A3'], { ...T, zwei: true, wechsel: true }); w.act(0, 'wert:1'); w.act(0, 'wert:3'); settle(w); assert.deepEqual(ids(w, 1), ['wert:0', 'wert:2', 'wert:4']); assert.equal(game.tempting(w.state, 1).length, 2);
});

test('Drei Karten zur Auswahl: erst Karte und Wert, dann legen die anderen verdeckt dagegen', () => {
  const t = exact(['A1 F1 C1 D1', 'A2 B4 C2 D2', 'A3 E3 D4'], { ...T, auswahl: 3 }); assert.equal(t.view(0).zones.find((z) => z.id === 'hand0').cards.length, 3); t.act(0, `nimm:${c('F1')}`); assert.equal(t.legal(0).find((a) => a.id === 'wert:0').label.de, 'Größe 420 cm'); t.act(0, 'wert:0'); assert.equal(t.state.phase, 'legen'); assert.deepEqual(t.turns(), [1, 2]); assert.match(t.view(1).prompt.de, /^Größe 420: Welche Karte/);
  t.act(1, `leg:${c('B4')}`); assert.deepEqual(t.turns(), [2]); assert.ok(!JSON.stringify(t.view(2)).includes('B9'), 'noch verdeckt'); assert.throws(() => t.act(2, `leg:${c('F1')}`)); t.act(2, `leg:${c('E3')}`); assert.deepEqual(t.state.sieger, [1]); settle(t); assert.deepEqual(t.state.hands, [cs('A1 C1 D1'), cs('A2 C2 D2 F1 B4 E3'), cs('A3 D4')]); assert.deepEqual(t.state.alt, [3, 3, 2]);
  const one = exact(['A1 F1', 'A2'], { ...T, auswahl: 3 }); one.act(0, 'wert:0'); assert.equal(one.state.phase, 'vergleich', 'mit einer Karte gibt es nichts auszusuchen');
});

test('Gewonnene Karten zur Seite: Jede spielt einmal mit, gezählt wird alles', () => {
  const t = exact(['F1 A1', 'C1 A2'], { ...T, gewinn: 'beiseite' }); t.act(0, 'wert:0'); settle(t); assert.deepEqual(t.state.beute[0], cs('F1 C1')); assert.deepEqual(t.state.hands[0], cs('A1')); assert.equal(t.view(0).seats[0].badges[1].text.de, '2 gewonnen'); t.act(1, 'wert:0'); settle(t); assert.ok(t.roundOver); assert.equal(t.state.beute[0].length, 4); assert.deepEqual(t.result.points, [2, 0]);
});

test('Bis einer alle Karten hat: keine Obergrenze, nur eine Notbremse', () => { const t = exact(['F1 A1', 'C1 A2 B1', 'E3'], { ...T, schluss: 0 }); assert.equal(t.view(0).facts[0].value, '1'); t.state.stiche = 200; t.act(0, 'wert:0'); settle(t); assert.ok(!t.roundOver); t.state.stiche = 299; t.act(1, 'wert:0'); settle(t); assert.ok(t.roundOver); assert.match(t.result.notes[1].de, /Nach 300 Stichen/); });

test('Ältere Spielstände ohne die neuen Felder laufen weiter', () => {
  for (const options of [{}, T]) { const t = new Table({ game, manifest, players: 3, options, seed: 5, rounds: 1 }); for (const k of ['blind', 'eine', 'jede', 'bluff', 'glueck', 'zauber', 'ende', 'monster', 'zwei', 'auswahl', 'beiseite']) delete t.state.regeln[k]; for (const k of ['bitte', 'danke', 'opfer', 'vor', 'wert2', 'beute', 'gewaehlt', 'gelegt', 'sonder']) delete t.state[k]; const rng = makeRng(2); while (!t.over) { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.view(s); t.act(s, think(t, s, brain, 2, rng)); } } assert.ok(kit.sum(t.result.points) >= 6); }
});

test('Zufallspartien mit allen Regeln, gedachte Verteilungen passen, die KI macht nur Erlaubtes', () => {
  assert.deepEqual(checkGame({ game, manifest }, { rounds: 60, seed: 2000 }).errors, []); const rng = makeRng(17); const any = () => Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value]));
  for (let seed = 1; seed <= 40; seed++) { const options = { ...any(), art: ['sammeln', 'trumpf', 'sammeln', 'ziehen'][seed % 4] }; if (options.schluss === 0 || options.schluss > 25) options.schluss = 25; const t = new Table({ game, manifest, players: 2 + (seed % 4), options, seed, rounds: 1 }); while (!t.over) { if (t.auto()) { t.runAuto(); continue; } const s = rng.pick(t.turns()); if (rng() < 0.05) for (let v = 0; v < t.players; v++) { const x = game.determinize(clone(t.state), v, rng); assert.deepEqual(game.view(x, v), game.view(t.state, v)); assert.deepEqual(game.legal(x, v), game.legal(t.state, v)); } const id = think(t, s, brain, 1 + (seed % 2), rng); const why = game.explain(t.state, s, id); assert.ok(why.de && why.en, id); t.act(s, id); } }
});

test('KI: legt bei drei Karten die passende dagegen, sagt Bitte und Danke und spart beim Hergeben', () => {
  const t = exact(['D1 C1 E1', 'B4 F3 A2'], { ...T, auswahl: 3 }); t.act(0, 'wert:0'); assert.ok([`leg:${c('B4')}`, `leg:${c('F3')}`].includes(think(t, 1, brain, 3, makeRng(1)))); const u = exact(['F1 C1 E1', 'A1 C3 B3'], { ...T, auswahl: 3 }); u.act(0, 'wert:0'); assert.notEqual(think(u, 1, brain, 3, makeRng(1)), `leg:${c('C3')}`, 'Leselotte hat den besten Mief und bleibt');
  const b = exact(['A1 A2 A3 B1', 'A4 B2 B3', 'B4'], { zauber: 'beides' }); const seen = []; for (let i = 0; i < 6 && b.state.phase === 'frage'; i++) { const id = think(b, 0, brain, 3, makeRng(1)); seen.push(id); b.act(0, id); } assert.ok(seen.includes('bitte'));
  const e = exact(['A1 B1', 'A2 A3 B2', 'A4 B3 B4'], { frage: 'eine' }); for (const w of [e.state.wer, ...e.state.wissen]) w[e.state.cards.indexOf(c('A3'))] = 2; ask(e, 0, 'A2', 1); assert.equal(think(e, 1, brain, 3, makeRng(1)), `gib:${c('A3')}`);
});

test('KI: Sind nur noch fertige Quartette auf der Hand, sagt sie an und spielt nicht mit dem Knopf „Bitte“ herum', () => {
  for (let k = 0; k < 40; k++) { const t = exact(['A1 A2 A3 A4', 'B1 B2', 'B3 B4'], { ansagen: true, zauber: k % 2 ? 'bitte' : 'beides' }); t.state.fragen = k; assert.equal(think(t, 0, brain, 1 + (k % 3), makeRng(k)), 'quartett:0'); }
});
