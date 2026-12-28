/* Regeln von Pikett: Tauschen, das Gespräch beim Ansagen, Pique und Repique, Stiche, Partie, Hausregeln, KI, Lektionen. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, clone, defaultOptions } from '../core/runtime.js';
import makeGame from '../packs/games/piquet/game.js';
import makeBrain from '../packs/games/piquet/ai.js';
import { runLesson } from '../tools/lektionen.mjs';

const dir = new URL('../packs/games/piquet/', import.meta.url); const manifest = JSON.parse(readFileSync(new URL('paket.json', dir)));
const game = makeGame(kit); const brain = makeBrain(kit); const KARTEN = { punkt: 'karten' }; const DECK = kit.buildDeck(manifest.deck);
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.0`); const faces = (l) => l.map((c) => c.slice(0, 2)).join(' ');
const newTable = (options = {}, seed = 1, more = {}) => new Table({ game, manifest, players: 2, options: { ...defaultOptions(manifest), ...options }, seed, dealer: 1, ...more });
/** Verteilung mit festen Karten: Sitz 0 ist Vorhand. Was fehlt, wird aufgefüllt. */
function deal(E, Y, talon = '', options = {}, more = {}) {
  const [e, y, t] = [E, Y, talon].map(ids); const rest = DECK.filter((c) => ![...e, ...y, ...t].includes(c)); while (e.length < 12) e.push(rest.pop()); while (y.length < 12) y.push(rest.pop()); t.push(...rest);
  const stack = []; for (let i = 0; i < 24; i++) stack.push(((i >> 1) % 2 ? y : e)[Math.floor(i / 4) * 2 + (i % 2)]); return newTable(options, 1, { stack: [...stack, ...t], ...more });
}
/** Direkt nach dem Tausch, mit den fertigen Blättern. sum: Punkte der Partie bisher, nr: Runde. */
function ready(E, Y, options = {}, { sum, nr } = {}) {
  const t = newTable(options); const s = t.state; const [e, y] = [E, Y].map(ids); assert.deepEqual([e.length, y.length, new Set([...e, ...y]).size], [12, 12, 24]); const rest = DECK.filter((c) => !e.includes(c) && !y.includes(c)); const sort = (h) => game.all && h.slice().sort((a, b) => 'CHSD'.indexOf(a[0]) - 'CHSD'.indexOf(b[0]) || game.RANKS.indexOf(a[1]) - game.RANKS.indexOf(b[1]));
  if (sum) { s.sum = sum.slice(); t.totals = sum.slice(); } if (nr) { s.nr = nr; t.round = nr; }
  Object.assign(s, { hands: [sort(e), sort(y)], blatt: [sort(e), sort(y)], weg: [rest.slice(0, 5), rest.slice(5)], talon: [], tausch: [5, 3], phase: options.verschweigen === false ? 'ansagen' : 'melden', turn: options.verschweigen === false ? null : 0, rede: { seat: 0, akt: 0, s: 'sagen' } }); return t;
}
/** Lässt das Gespräch laufen. Wer gefragt wird, sagt alles an, außer was in still steht. */
function talk(t, still = [[], []]) {
  for (let n = 0; n < 60 && !t.roundOver && t.state.phase !== 'spiel'; n++) {
    if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; if (still[s].length) { t.act(s, 'verschweigen'); for (const x of still[s]) if (t.legal(s).some((a) => a.id === `aus:${x}`)) t.act(s, `aus:${x}`); } t.act(s, 'ansagen');
  }
  return t;
}
/** Spielt Karten der Reihe nach: „HA H8“, dazwischen läuft der Tisch. */
const play = (t, text) => { for (const c of text.split(' ')) { while (t.auto()) t.runAuto(); t.act(t.turns()[0], `play:${c}.0`); while (!t.roundOver && t.state.phase === 'stich') t.runAuto(); } return t; };
const said = (t, seat) => t.state.posten.filter((x) => x.seat === seat).map((x) => `${x.art} ${x.p}`).join(', '); const words = (t) => t.state.log.map((x) => `${x.seat}: ${typeof x.text === 'string' ? x.text : x.text.de}`);

/* ---------------------------------------------------------------- Blatt bewerten */
test('Punkt: längste Farbe, dann Augen. Alte Zählung: Augen durch zehn, 44 bringt 4, 45 bringt 5', () => {
  const p = game.pointOf(ids('HA HK HT H9 H8 CA CK CQ CJ S7 S8 D7'), KARTEN); assert.deepEqual([p.suit, p.n, p.augen, p.wert], ['H', 5, 48, 5]); assert.equal(game.pointOf(ids('H7 H8 H9 HT CA CK CQ CJ'), KARTEN).suit, 'C', 'vier gegen vier: mehr Augen');
  const old = (cards) => game.pointOf(ids(cards), { punkt: 'augen' }).wert; assert.equal(old('H7 H8 H9 HT HJ'), 4); assert.equal(old('H7 H8 H9 HT HA'), 5); assert.equal(old('H7 H8 H9 HT'), 3);
  // Mehr Karten haben immer auch mehr Augen, deshalb ändert die alte Zählung nie, wer den besseren Punkt hat
  for (let n = 1; n < 8; n++) assert.ok(kit.sum([11, 10, 10, 10, 10, 9, 8, 7].slice(0, n)) < kit.sum([7, 8, 9, 10, 10, 10, 10, 11].slice(0, n + 1)));
});
test('Folgen: 3, 4, dann zehn extra. Die längere ist besser, dann die höhere', () => {
  const v = (cards) => game.runsOf(ids(cards)).map((x) => x.wert); assert.deepEqual(['H7 H8 H9', 'H7 H8 H9 HT', 'H7 H8 H9 HT HJ', 'H7 H8 H9 HT HJ HQ', 'H7 H8 H9 HT HJ HQ HK', 'H7 H8 H9 HT HJ HQ HK HA'].map((c) => v(c)[0]), [3, 4, 15, 16, 17, 18]);
  assert.deepEqual(v('H7 H8 HT HJ'), []); assert.deepEqual(game.runsOf(ids('CA CK CQ S7 S8 S9 ST HA HQ')).map((x) => x.id), ['folge:ST', 'folge:CA']); assert.deepEqual(game.runsOf(ids('C7 C8 C9 CJ CQ CK')).map((x) => x.id), ['folge:CK', 'folge:C9'], 'zwei Folgen in einer Farbe');
});
test('Sätze: ab der Zehn, vier schlagen drei, sonst der Rang', () => {
  assert.deepEqual(game.setsOf(ids('CA SA HA CT ST HT DT C9 S9 H9 D9')).map((x) => [x.id, x.wert]), [['satz:T', 14], ['satz:A', 3]]); assert.deepEqual(game.setsOf(ids('C9 S9 H9 D9 CA SA')), []);
});
test('Zahlen in Worten', () => { assert.deepEqual([21, 48, 60, 72, 5, 12].map((n) => game.word(n).de), ['einundzwanzig', 'achtundvierzig', 'sechzig', 'zweiundsiebzig', 'fünf', 'zwölf']); assert.deepEqual([21, 48, 60].map((n) => game.word(n).en), ['twenty-one', 'forty-eight', 'sixty']); });

/* ---------------------------------------------------------------- Geben und Tauschen */
test('Geben: je zwölf Karten, acht im Talon, Vorhand tauscht zuerst', () => {
  const t = newTable(); const s = t.state; assert.deepEqual(s.hands.map((h) => h.length), [12, 12]); assert.equal(s.talon.length, 8); assert.equal(new Set([...s.hands.flat(), ...s.talon]).size, 32); assert.deepEqual(t.turns(), [0]); assert.equal(newTable({}, 1, { dealer: 0 }).turns()[0], 1);
});
test('Tauschen: Vorhand eine bis fünf, der Geber den Rest, mindestens eine', () => {
  const t = deal('HA HK HQ HJ H7 S7 S8 S9 C7 C8 C9 D7', 'SA SK SQ SJ CA CK CQ CJ DA DK DQ DJ', 'HT H9 H8 ST CT D8 D9 DT');
  assert.ok(!t.legal(0).some((a) => a.id === 'tauschen'), 'mindestens eine'); assert.deepEqual(game.tempting(t.state, 0).map((a) => a.id), ['nichts']); for (const c of ['S7', 'S8', 'S9', 'C7', 'C8']) t.act(0, `wahl:${c}.0`);
  assert.equal(t.legal(0).filter((a) => a.card).length, 5, 'nur noch abwählen'); assert.match(t.view(0).why['C9.0'].de, /Mehr als 5/); assert.equal(t.legal(0).at(-1).label.de, '5 Karten tauschen'); t.act(0, 'wahl:C8.0'); t.act(0, 'wahl:C9.0'); t.act(0, 'tauschen');
  assert.equal(faces(t.state.hands[0]), 'C8 CT H7 H8 H9 HT HJ HQ HK HA ST D7'); assert.deepEqual(t.turns(), [1]); assert.equal(t.view(0).zones.filter((z) => z.id === 'gesehen').length, 0);
  for (const c of ['SJ', 'CJ', 'DJ']) t.act(1, `wahl:${c}.0`); assert.equal(t.legal(1).filter((a) => a.card).length, 3, 'mehr als drei liegen nicht da'); t.act(1, 'tauschen'); assert.equal(t.state.talon.length, 0); assert.equal(t.state.phase, 'melden');
});
test('Übrige Karten: Vorhand sieht ihre fünf, der Geber den Rest, danach auch Vorhand. Alles abschaltbar', () => {
  const start = (options) => { const t = deal('HA HK HQ HJ H7 S7 S8 S9 C7 C8 C9 D7', 'SA SK SQ SJ CA CK CQ CJ DA DK DQ DJ', 'HT H9 H8 ST CT D8 D9 DT', options); for (const c of ['S7', 'S8', 'S9']) t.act(0, `wahl:${c}.0`); t.act(0, 'tauschen'); return t; }; const seen = (t, seat) => faces((t.view(seat).zones.find((z) => z.id === 'gesehen')?.cards || []).map((c) => c.id));
  const t = start({}); assert.equal(seen(t, 0), 'ST CT'); assert.equal(seen(t, 1), ''); t.act(1, 'wahl:SJ.0'); assert.equal(t.legal(1).length, 13); t.act(1, 'tauschen'); assert.deepEqual(t.state.bekannt[1], ['ST.0'], 'die hat Vorhand vorher gesehen'); assert.equal(seen(t, 1), 'CT D8 D9 DT'); assert.equal(seen(t, 0), 'CT');
  talk(t); assert.deepEqual(faces(t.state.gesehen[0]), 'ST CT'); t.act(0, 'play:HA.0'); assert.equal(faces(t.state.gesehen[0]), 'ST CT D8 D9 DT', 'nach dem ersten Ausspielen'); assert.ok(!JSON.stringify(t.view(0)).includes('SJ.0'));
  assert.equal(seen(start({ vorhandsieht: false }), 0), ''); const nur = (liegen) => { const x = start({ liegen }); x.act(1, 'wahl:SJ.0'); x.act(1, 'tauschen'); const n = seen(x, 1); talk(x); x.act(0, 'play:HA.0'); return [n, x.state.gesehen[0].length]; }; assert.deepEqual(nur('geber'), ['CT D8 D9 DT', 2]); assert.deepEqual(nur('keiner'), ['', 2]);
});
test('Hausregel: Der Geber muss nicht tauschen', () => {
  for (const geber of [true, false]) { const t = newTable({ geber, blanche: false }); t.act(0, t.legal(0)[0].id); t.act(0, 'tauschen'); assert.equal(t.legal(1).some((a) => a.id === 'tauschen'), !geber); if (!geber) { t.act(1, 'tauschen'); assert.equal(t.state.tausch[1], 0); assert.equal(t.state.talon.length, 7); } }
});
test('Carte blanche: zehn Punkte vor dem Tausch, erst Vorhand, dann der Geber, auch verschweigen geht', () => {
  const low = 'CA C7 C8 C9 SA S7 S8 S9 HA H7 H8 H9'; const t = deal(low, 'CK CQ CJ SK SQ SJ HK HQ HJ DK DQ DJ'); assert.deepEqual(t.legal(0).map((a) => a.id), ['blanche', 'still']); t.act(0, 'blanche'); assert.equal(t.state.stand[0], 10); assert.equal(t.state.phase, 'tauschen');
  const u = deal('CK CQ CJ SK SQ SJ HK HQ HJ DK DQ DJ', low); u.act(0, 'wahl:CK.0'); u.act(0, 'tauschen'); u.act(1, 'still'); assert.equal(u.state.stand[1], 0); assert.equal(u.state.phase, 'tauschen'); assert.ok(!u.state.blanche[1]);
  const v = deal(low, 'CK CQ CJ SK SQ SJ HK HQ HJ DK DQ DJ', '', { verschweigen: false }); assert.equal(v.auto().id, 'blanche'); v.runAuto(); assert.equal(v.state.stand[0], 10); assert.equal(deal(low, 'CK CQ CJ SK SQ SJ HK HQ HJ DK DQ DJ', '', { blanche: false }).state.phase, 'tauschen');
});

/* ---------------------------------------------------------------- Das Gespräch */
const TALK = ['SA SK SQ S9 S8 CA CQ DA DQ DJ DT HT', 'HA HK HQ H8 H7 C7 C8 C9 CT D9 DK SJ'];
test('Fünf. Wie viel? Achtundvierzig. Gut. Der Bessere zählt, der Geber erst nach dem Ausspielen', () => {
  const t = talk(ready(...TALK)); assert.deepEqual(words(t), ['0: Punkt: fünf', '1: Wie viel?', '0: Achtundvierzig', '1: Gut', '0: Folge von drei', '1: Nicht gut', '0: Drei Asse', '1: Gut', '0: Dazu drei Damen']);
  assert.equal(said(t, 0), 'punkt 5, satz 3, satz 3'); assert.deepEqual(t.state.stand, [11, 0]); t.act(0, 'play:SA.0'); assert.equal(t.state.phase, 'ansagen'); assert.deepEqual(t.turns(), []); talk(t);
  assert.deepEqual(words(t).slice(9), ['1: Folge von vier', '1: Folge von drei']); assert.deepEqual(t.state.stand, [12, 7]); assert.deepEqual(t.turns(), [1]); assert.equal(faces(t.state.bekannt[1].slice().sort()), 'C7 C8 C9 CT HA HK HQ');
});
test('Die Übersicht zeigt Eigenes sofort und vom anderen nur, was gesagt ist', () => {
  const t = ready(...TALK); const grid = (seat) => t.view(seat).log.grid.rows.map((r) => r.cells.map((c) => `${typeof c.text === 'string' ? c.text : c.text.de}|${c.tone || ''}`)); assert.deepEqual(grid(0), [['5 (48)|', '?|muted'], ['3 bis Ass +1|', '?|muted'], ['3 Asse +1|', '?|muted']]); assert.deepEqual(grid(1)[0], ['?|muted', '5 (46)|']);
  t.act(0, 'ansagen'); t.runAuto(); assert.deepEqual(grid(1)[0], ['5|', '5 (46)|']); talk(t); assert.deepEqual(grid(0), [['5|gold', 'weniger|muted'], ['3 bis Ass +1|muted', 'besser|gold'], ['3 Asse +1|gold', 'weniger|muted']]); t.act(0, 'play:SA.0'); talk(t); assert.deepEqual(grid(0)[1], ['3 bis Ass +1|muted', '4 bis Zehn +1|gold']);
  assert.ok(t.view(0).facts.some((f) => f.log)); assert.ok(t.view(0).log.cells.some((c) => /Weggelegt/.test(c.info?.de))); assert.ok(!t.view(1).log.cells.filter((c) => c.seat === 0).some((c) => /Weggelegt/.test(c.info?.de)));
});
test('Gleichstand: niemand zählt', () => {
  const t = talk(ready('HA HK HQ H9 CT C8 SA S7 S8 DT DJ D7', 'SK SQ SJ S9 CA CK CQ C9 HT HJ DA D8')); assert.deepEqual(words(t).slice(0, 8), ['0: Punkt: vier', '1: Wie viel?', '0: Vierzig', '1: Gleich', '0: Folge von drei', '1: Wie hoch?', '0: Bis zum Ass', '1: Gleich']);
  assert.equal(words(t)[8], '0: Kein Satz'); assert.deepEqual(t.state.stand, [0, 0]); t.act(0, 'play:HA.0'); talk(t); assert.equal(words(t).at(-1), '1: Ich zähle nichts'); assert.deepEqual(t.state.stand, [1, 0]);
});
test('Verschweigen: zählt nie, wird höchstens einmal gefragt und steht am Ende in der Abrechnung', () => {
  const t = talk(ready(...TALK), [['satz:A', 'satz:Q'], []]); assert.equal(said(t, 0), 'punkt 5'); assert.equal(words(t).at(-1), '0: Kein Satz'); t.act(0, 'play:SA.0'); talk(t); assert.equal(said(t, 1), 'folge 4, folge 3'); assert.ok(!JSON.stringify(t.view(1)).includes('verschwiegen')); assert.match(JSON.stringify(t.view(0).log.grid), /verschwiegen/);
  const rng = makeRng(2); while (!t.roundOver) { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, rng.pick(t.legal(s)).id); } } assert.match(t.result.notes[0].de, /verschwiegen und nicht gezählt: Drei Asse, Drei Damen/); assert.equal(said(t, 0).includes('satz'), false);
  const y = talk(ready(...TALK), [[], ['folge:CT', 'folge:HA']]); assert.equal(said(y, 0), 'punkt 5, folge 3, folge 3, satz 3, satz 3', 'der Geber sagt „Gut“, obwohl er mehr hat'); assert.deepEqual(y.state.gefragt, [true, true]); y.act(0, 'play:SA.0'); assert.notEqual(y.state.phase, 'melden'); assert.equal(said(y, 1), '');
  const lower = talk(ready(...TALK), [['folge:SA'], ['folge:CT']]); assert.equal(words(lower)[4], '0: Folge von drei', 'die kleinere Folge geht auch'); assert.equal(lower.state.wort.folge.antwort, 'nicht');
});
test('Ohne Verschweigen läuft alles von selbst', () => { const t = ready(...TALK, { verschweigen: false }); while (t.auto()) t.runAuto(); assert.equal(t.state.phase, 'spiel'); assert.equal(said(t, 0), 'punkt 5, satz 3, satz 3'); t.act(0, 'play:SA.0'); while (t.auto()) t.runAuto(); assert.deepEqual(t.state.stand, [12, 7]); });
test('Wer nichts Besseres haben kann, wird nicht gefragt', () => {
  const t = ready('HA HK HQ HJ HT H9 SA CA DT D7 D8 C7', 'SK SQ S9 S8 CK CQ C9 C8 DK DQ D9 H7'); t.act(0, 'ansagen'); while (t.auto()) t.runAuto(); assert.equal(t.state.phase, 'spiel'); assert.equal(t.state.gefragt[1], false); assert.equal(said(t, 0), 'punkt 6, folge 16, satz 3'); t.act(0, 'play:HA.0'); assert.deepEqual(t.turns(), [1], 'es geht gleich weiter');
});

/* ---------------------------------------------------------------- Pique und Repique */
const BIG = ['HA HK HQ HJ HT H9 SA CA SK CT S7 D7', 'SQ S9 S8 CQ CJ C9 C8 DK DQ DJ D9 H7'];      // 6 + 16 + 3 = 25
const HUGE = ['HA HK HQ HJ HT H9 SA CA DA SQ CQ D7', 'SK S9 S8 S7 CK CJ C9 C8 DK DJ D9 H7'];     // 6 + 16 + 14 + 3 = 39
test('Repique: 30 mit Ansagen, bevor der andere zählt, bringt 60', () => {
  const t = talk(ready(...HUGE)); assert.equal(said(t, 0), 'punkt 6, folge 16, satz 14, satz 3, repique 60'); assert.equal(t.state.stand[0], 99); assert.equal(t.state.gross[0], 'repique');
  assert.equal(talk(ready(...HUGE, { boni: 'ohne' })).state.stand[0], 39); assert.equal(talk(ready(...HUGE, { boni: 'repique' })).state.stand[0], 99); assert.equal(talk(ready(...HUGE, { punkt: 'augen' })).state.stand[0], 99, 'Herz hat 60 Augen, das sind wieder 6');
});
test('Repique: Eine frühere Sparte des anderen verhindert sie, eine spätere nicht, Gleichstand auch nicht', () => {
  // Der Geber hat den besseren Punkt: Vorhand kommt mit Folge und Sätzen auf 32, aber der Punkt zählt vorher
  const t = talk(ready('HA HK HQ HJ HT SA CA DA SQ CQ DQ S7', 'C7 C8 C9 CT CJ CK D7 D8 D9 SK ST S9')); assert.equal(said(t, 0), 'folge 15, satz 14, satz 14'); assert.equal(t.state.gross[0], null); t.act(0, 'play:HA.0'); talk(t); assert.equal(said(t, 1), 'punkt 6'); assert.equal(t.state.gross[0], null, 'auch die Pique ist weg');
  // Der Geber hat den besseren Satz, aber Vorhand steht schon nach der Folge bei 30 und mehr
  const u = talk(ready('HA HK HQ HJ HT H9 H8 S7 S8 S9 ST SJ', 'CA DA SA CK DK SK CQ DQ SQ C7 C8 D7')); assert.equal(said(u, 0), 'punkt 7, folge 17, folge 15, repique 60'); u.act(0, 'play:HA.0'); talk(u); assert.equal(said(u, 1), 'satz 3, satz 3, satz 3');
});
test('Repique, wenn Vorhand den Punkt verschweigt: Erst nach dem Zählen des Gebers ist es sicher', () => {
  for (const quiet of [false, true]) {
    const t = talk(ready(...HUGE), [['punkt'], []]); assert.equal(said(t, 0), 'folge 16, satz 14, satz 3'); assert.equal(t.state.gross[0], null, 'noch offen, der Geber könnte einen Punkt haben'); t.act(0, 'play:HA.0'); talk(t, [[], quiet ? ['punkt'] : []]);
    assert.equal(said(t, 1), quiet ? '' : 'punkt 4'); assert.equal(said(t, 0), `folge 16, satz 14, satz 3${quiet ? ', repique 60' : ''}`);
  }
});
test('Repique des Gebers: Der Punkt fürs Ausspielen verhindert sie nicht', () => {
  const t = talk(ready(HUGE[1], HUGE[0])); assert.deepEqual(t.state.stand, [0, 0]); t.act(0, 'play:CK.0'); talk(t); assert.equal(said(t, 1), 'punkt 6, folge 16, satz 14, satz 3, repique 60'); assert.deepEqual(t.state.stand, [1, 99]);
});
test('Pique: 30 mit Ansagen und Ausspielen, solange der andere nichts hat', () => {
  const t = talk(ready(...BIG)); assert.equal(said(t, 0), 'punkt 6, folge 16, satz 3'); assert.equal(t.state.stand[0], 25); play(t, 'HA H7 HK S8 HQ S9 HJ C8'); assert.equal(t.state.stand[0], 29); assert.equal(t.state.gross[0], null); t.act(0, 'play:HT.0'); assert.equal(t.state.stand[0], 60); assert.equal(t.state.gross[0], 'pique');
  const u = talk(ready(...BIG, { boni: 'repique' })); play(u, 'HA H7 HK S8 HQ S9 HJ C8 HT C9'); assert.equal(u.state.stand[0], 30); const v = talk(ready(...BIG)); play(v, 'HA H7 S7 SQ'); assert.equal(v.state.stand[1], 1); play(v, 'DK D7 S8 SA HK DJ HQ C9'); assert.equal(v.state.stand[0], 30); assert.equal(v.state.gross[0], null, 'der andere hat schon einen Punkt');
});
test('Carte rouge: Alle zwölf Karten stecken in Ansagen, die zählen', () => {
  const E = 'HA HK HQ HJ HT SA SK SQ SJ ST CA DA'; const Y = 'H9 H8 H7 S9 S8 CK CQ C9 C8 DK DQ D9'; const t = talk(ready(E, Y, { rouge: true })); assert.equal(t.state.posten.find((x) => x.art === 'rouge').p, 20); assert.ok(!talk(ready(E, Y)).state.posten.some((x) => x.art === 'rouge')); assert.ok(!talk(ready(...BIG, { rouge: true })).state.posten.some((x) => x.art === 'rouge'));
});

/* ---------------------------------------------------------------- Stiche */
test('Bedienen ist Pflicht, die höchste Karte der Farbe gewinnt, Trumpf gibt es nicht', () => {
  const t = talk(ready(...TALK)); play(t, 'S8'); talk(t); assert.deepEqual(t.legal(1).map((a) => a.card), ['SJ.0']); assert.equal(t.view(1).why['HA.0'].de, 'Du musst Pik bedienen'); play(t, 'SJ'); assert.equal(t.state.stiche[1], 1); assert.deepEqual(t.turns(), [1]); assert.equal(t.state.spiel[1], 1, 'ein Punkt für den Stich'); play(t, 'HA HT HK CQ'); assert.deepEqual(t.state.spiel, [1, 3]); assert.equal(t.state.stiche[1], 3, 'eine fremde Farbe sticht nicht');
});
test('Ausspielen, letzter Stich, Mehrheit und Kapott', () => {
  const E = 'HA HK HQ HJ HT H9 SA CA DA SK CK DK'; const Y = 'H8 H7 SQ SJ S9 S8 CQ CJ C9 DQ DJ D9'; const all = 'HA H8 HK H7 HQ S8 HJ C9 HT D9 H9 S9 SA SJ SK SQ CA CJ CK CQ DA DJ DK DQ';
  const t = play(talk(ready(E, Y, { boni: 'ohne' })), all); assert.ok(t.roundOver); assert.equal(t.state.spiel[0], 13, 'zwölf Karten ausgespielt und der letzte Stich'); assert.equal(t.state.posten.at(-1).p, 40); assert.equal(t.result.points[0], 6 + 16 + 14 + 14 + 13 + 40); assert.deepEqual(t.result.winners, [0]); assert.match(t.result.lines.at(-1).label.de, /Kapott/);
  assert.equal(play(talk(ready(E, Y, { boni: 'ohne', letzter: false })), all).state.spiel[0], 12); assert.equal(play(talk(ready(E, Y, { boni: 'ohne', ausspiel: 'zehn' })), all).state.spiel[0], 12, 'die Neun bringt nichts');
  const u = ready(E, Y, { boni: 'ohne' }); talk(u); play(u, all.split(' ').slice(0, 20).join(' ')); u.state.stiche = [5, 5]; u.state.hands = [ids('DK C8'), ids('DA D7')]; play(u, 'DK DA'); u.state.hands[0] = ids('D8'); play(u, 'D7 D8'); assert.deepEqual(u.state.stiche, [6, 6]); assert.ok(!u.state.posten.some((x) => x.art === 'stiche'), 'sechs zu sechs: niemand bekommt die 10');
});
test('Alte Zählung ab der Zehn: auch der gewonnene Stich zählt nur mit hoher Karte', () => {
  const t = talk(ready(...TALK, { ausspiel: 'zehn' })); play(t, 'S8'); assert.equal(t.state.spiel[0], 0); talk(t); play(t, 'SJ'); assert.equal(t.state.spiel[1], 1); play(t, 'C7 CQ'); assert.deepEqual(t.state.spiel, [1, 1]); play(t, 'DT D9'); assert.deepEqual(t.state.spiel, [2, 1]);
});
test('Mit Trumpf: Die offene Karte bestimmt ihn, stechen darf nur, wer nicht bedienen kann', () => {
  const t = deal('HA HK HQ HJ H7 S7 S8 S9 C7 C8 C9 D7', 'SA SK SQ SJ CA CK CQ CJ DA DK DQ DJ', 'HT H9 H8 ST CT D8 D9 DT', { trumpf: true }); assert.equal(t.state.trumpf, 'D'); assert.ok(t.view(1).zones.find((z) => z.id === 'talon').cards.some((c) => c.id === 'DT.0' && c.turned)); assert.equal(t.view(0).facts[0].icon, 'D');
  for (const c of ['S7', 'S8', 'S9', 'C7', 'C8']) t.act(0, `wahl:${c}.0`); t.act(0, 'tauschen'); for (const c of ['SA', 'SK', 'SQ']) t.act(1, `wahl:${c}.0`); t.act(1, 'tauschen'); assert.deepEqual(t.state.bekannt[1], ['DT.0']); talk(t); play(t, 'HA'); talk(t); play(t, 'DA'); assert.equal(t.state.stiche[1], 1, 'Karo sticht Herz');
});

/* ---------------------------------------------------------------- Partie */
const finish = (t, stand) => { Object.assign(t.state, { phase: 'ende', turn: null, stand }); return game.result(t.state); }; const at = (options, nr, sum, stand) => finish(ready(...TALK, options, { nr, sum }), stand);
test('Rubikon: Abstand plus 100, unter 100 beide Summen plus 100', () => {
  assert.equal(at({}, 5, [100, 90], [20, 10]).matchOver, undefined); assert.deepEqual(at({}, 6, [120, 90], [20, 15]).pay, [135, -135]); assert.deepEqual(at({}, 6, [60, 130], [20, 30]).pay, [-340, 340]); assert.deepEqual(at({}, 6, [60, 130], [39, 30]).pay, [-359, 359], '99 reicht nicht'); assert.deepEqual(at({}, 6, [60, 130], [40, 30]).pay, [-160, 160]);
  assert.deepEqual(at({ grenze: 50 }, 6, [60, 130], [20, 30]).pay, [-180, 180]); assert.deepEqual(at({ grenze: 0 }, 6, [10, 130], [20, 30]).pay, [-230, 230]); assert.deepEqual(at({}, 6, [60, 130], [20, 30]).feats[1], ['rubikon']); assert.match(at({}, 6, [60, 130], [20, 30]).notes.at(-1).de, /Rubikon/);
});
test('Gleichstand nach sechs Runden: zwei weitere, danach unentschieden', () => {
  const r = at({}, 6, [100, 90], [10, 20]); assert.equal(r.matchOver, undefined); assert.match(r.notes.at(-1).de, /zwei weitere/); assert.equal(at({}, 7, [100, 90], [30, 20]).matchOver, undefined, 'jeder gibt noch einmal'); assert.equal(at({}, 8, [100, 90], [30, 20]).matchOver, true); assert.deepEqual(at({}, 8, [100, 90], [10, 20]).pay, [0, 0]); assert.equal(at({ gleichstand: 'teilen' }, 6, [100, 90], [10, 20]).matchOver, true);
  assert.equal(ready(...TALK, {}, { nr: 7 }).view(0).round.de, 'Zusatzrunde 1 von 2');
});
test('Club-Pikett: vier Runden, die erste und die letzte doppelt', () => {
  assert.deepEqual(at({ partie: 'club' }, 1, [0, 0], [20, 15]).points, [40, 30]); assert.deepEqual(at({ partie: 'club' }, 2, [0, 0], [20, 15]).points, [20, 15]); const r = at({ partie: 'club' }, 4, [80, 70], [20, 15]); assert.deepEqual([r.points, r.matchOver, r.pay], [[40, 30], true, [120, -120]]);
  const t = newTable({ partie: 'club' }); const rng = makeRng(4); let n = 0; while (!t.over && n++ < 6000) { if (t.roundOver) t.nextRound(); else if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, rng.pick(t.legal(s)).id); } } assert.ok(t.over && [4, 6].includes(t.round));
});
test('Piquet au cent: Schluss mitten in der Runde, bei den Ansagen in fester Reihenfolge', () => {
  const t = talk(ready(...BIG, { partie: 'cent' }, { sum: [76, 98] })); assert.ok(!t.roundOver, 'erst nach dem Ausspielen ist alles gezählt'); t.act(0, 'play:HA.0'); assert.ok(t.roundOver); assert.equal(t.state.am, 0); assert.equal(t.result.matchOver, true); assert.deepEqual(t.result.pay, [4, -4]);
  // Beide kämen hin: Die Folge des Gebers zählt vor den Sätzen von Vorhand
  const u = talk(ready(...TALK, { partie: 'cent' }, { sum: [90, 96] })); assert.equal(u.state.stand[0], 11); u.act(0, 'play:SA.0'); talk(u); assert.equal(u.state.am, 1); const v = talk(ready(...TALK, { partie: 'cent' }, { sum: [95, 96] })); v.act(0, 'play:SA.0'); talk(v); assert.equal(v.state.am, 0, 'der Punkt kommt vor der Folge');
  const w = talk(ready(...BIG, { partie: 'cent' }, { sum: [74, 20] })); play(w, 'HA'); assert.equal(w.state.am, 0); assert.deepEqual(w.result.pay, [160, -160], 'unter 50 doppelt'); assert.ok(!play(talk(ready(...BIG, { partie: 'cent', ziel: 150 }, { sum: [74, 20] })), 'HA H7').roundOver); assert.equal(w.view(0).track.goal, 100); const x = play(talk(ready(...BIG, { partie: 'cent', doppelt: false }, { sum: [74, 20] })), 'HA'); assert.deepEqual(x.result.pay, [80, -80]);
});
test('Foul: Die eigenen Punkte verfallen, der andere bekommt 40 dazu', () => {
  const t = ready(...TALK); talk(t); t.act(0, 'play:SA.0'); talk(t); t.setHelp(1, 'faul'); t.attempt(1, '?HA.0'); assert.ok(t.roundOver); assert.deepEqual(t.result.points, [52, 0]); assert.deepEqual(t.result.winners, [0]);
});
test('Erfolge: dreimal gut und Repique', () => {
  const t = talk(ready(...BIG)); const rng = makeRng(1); while (!t.roundOver) { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, rng.pick(t.legal(s)).id); } } assert.deepEqual(t.result.feats[0].includes('dreifach'), true);
  const u = talk(ready(...HUGE)); while (!u.roundOver) { if (u.auto()) u.runAuto(); else { const s = u.turns()[0]; u.act(s, rng.pick(u.legal(s)).id); } } assert.deepEqual(u.result.feats[0], ['dreifach', 'repique', 'quinte']); assert.deepEqual(u.result.feats[1], []);
  u.state.stiche = [12, 0]; u.state.posten = [{ seat: 1, art: 'folge', p: 4 }]; u.state.gross = [null, null]; assert.deepEqual(game.result(u.state).feats, [['kapott'], []]); u.state.stiche = [11, 1]; assert.equal(game.result(u.state).feats, undefined);
});

/* ---------------------------------------------------------------- Verdecktes */
test('Gedachte Verteilungen passen zu allem, was der Sitz weiß', () => {
  const rng = makeRng(8); let checked = 0; let clean = 0;
  for (let seed = 1; seed < 26; seed++) {
    const t = newTable({ trumpf: seed % 3 === 0 }, seed); while (!t.roundOver) {
      if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0];
      if (rng() < 0.4) {
        const o = 1 - s; const x = game.determinize(clone(t.state), s, rng); const y = t.state; assert.deepEqual(x.hands[s], y.hands[s]); assert.equal(x.hands[o].length, y.hands[o].length); assert.equal(new Set([...x.hands.flat(), ...x.weg.flat(), ...x.talon, ...x.gespielt.flat()]).size, 32); assert.deepEqual(game.view(x, s), game.view(y, s));
        for (const c of y.bekannt[o]) if (y.hands[o].includes(c)) assert.ok(x.hands[o].includes(c), 'gezeigte Karten bleiben'); for (const c of x.hands[o]) assert.ok(!y.voids[o][c[0]], 'fehlende Farbe'); for (const c of y.gesehen[s]) assert.equal(x.talon.includes(c), y.talon.includes(c)); if (y.karte) assert.equal(x.talon.includes(y.karte), y.talon.includes(y.karte));
        if (y.wort.punkt.antwort && y.blatt[o].length) { checked += 1; if (!game.clash(x, o, x.blatt[o], x.weg[o])) clean += 1; }
      }
      const l = t.legal(s); t.act(s, (l.find((a) => a.id === 'ansagen') || rng.pick(l)).id);
    }
  }
  assert.ok(checked > 60); assert.ok(clean / checked > 0.6, `${clean} von ${checked} passen zum Gesagten`);
});

/* ---------------------------------------------------------------- KI */
test('KI: nur Erlaubtes, auch mit gewürfelten Hausregeln, und nie zu langsam', () => {
  const rng = makeRng(11); let slow = 0; let moves = 0;
  for (let n = 0; n < 9; n++) {
    const options = {}; if (n) for (const o of manifest.options) options[o.id] = o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value; const t = newTable(options, 50 + n); const level = 1 + (n % 3);
    while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const legal = t.legal(s); const start = performance.now(); const id = brain.choose({ seat: s, level, rng, legal, view: t.view(s), game, options: t.options, sample: () => t.sample(s, rng) }); const ms = performance.now() - start; moves += 1; if (ms > 400) slow += 1; assert.ok(legal.some((a) => a.id === id), `${id} ist erlaubt`); t.act(s, id); }
  }
  assert.ok(slow < moves / 20, `${slow} von ${moves} Zügen dauern lange`);
});
test('KI: Der genaue Rechner stimmt mit einer einfachen Gegenrechnung überein', () => {
  const rng = makeRng(5); const h = (c) => c & 7; const slow = (A, B, lead, won, n, last) => {
    if (!n) return won === 12 ? 40 : won === 0 ? -40 : won > 6 ? 10 : won < 6 ? -10 : 0; const [L, F] = lead ? [B, A] : [A, B]; const sign = lead ? -1 : 1; let best = -Infinity;
    for (const c of L) { const same = F.filter((x) => x >> 3 === c >> 3); let worst = Infinity; for (const d of same.length ? same : F) { const lost = d >> 3 === c >> 3 && h(d) > h(c); const w = lost ? 1 - lead : lead; const L2 = L.filter((x) => x !== c); const F2 = F.filter((x) => x !== d); const v = 1 + (lost ? -1 : 0) + (n === 1 && last ? (lost ? -1 : 1) : 0) + sign * slow(lead ? F2 : L2, lead ? L2 : F2, w, won + (w ? 0 : 1), n - 1, last); worst = Math.min(worst, v); } best = Math.max(best, worst); } return sign * best;
  };
  const pattern = (A, B, s) => { let p = 1; for (let i = 7; i >= 0; i--) { const c = s * 8 + i; if (A.includes(c)) p = p * 2 + 1; else if (B.includes(c)) p *= 2; } return p; };
  for (let k = 0; k < 120; k++) { const cards = kit.shuffle(Array.from({ length: 32 }, (_, i) => i), rng); const n = 2 + (k % 4); const A = cards.slice(0, n); const B = cards.slice(n, 2 * n); const lead = k & 1; const won = (k * 5) % (13 - n); const last = k % 3 ? 1 : 0; Object.assign(brain.WAGE, { a: 1, b: 1, last, pique: 0, elder: 0, trump: false }); brain.fresh(); assert.equal(brain.solve(...[0, 1, 2, 3].map((s) => pattern(A, B, s)), lead, won, n, -1e4, 1e4), slow(A, B, lead, won, n, last)); }
});
test('KI: klare Lagen', () => {
  const rng = makeRng(3); const ask = (t, level = 3) => think(t, t.turns()[0], brain, level, rng);
  const t = talk(ready(...BIG)); for (let i = 0; i < 5; i++) { assert.match(ask(t), /^play:(H|SA|CA|SK)/, 'erst die sicheren Stiche, dann ist die Pique da'); play(t, ask(t).slice(5, 7)); play(t, t.legal(1)[0].card.slice(0, 2)); } assert.equal(t.state.gross[0], 'pique');
  // Der Geber nimmt den Stich so billig wie möglich
  const u = talk(ready('HT H9 H8 SA SK S7 CT C9 C8 DT D9 D8', 'HA HK H7 SQ SJ ST CA CK CQ DA DK DQ')); u.act(0, 'play:HT.0'); talk(u); assert.equal(ask(u), 'play:HK.0');
  // Tauschen: Vier Asse und eine lange Folge bleiben immer in der Hand
  const v = deal('HA HK HQ HJ SA CA DA S7 S8 C7 D7 D8', '', '', {}); for (const level of [2, 3, 4]) { const x = newTable(); x.state = clone(v.state); for (;;) { const id = ask(x, level); if (id === 'tauschen') break; x.act(0, id); } assert.deepEqual(x.state.wahl.slice().sort(), ids('C7 D7 D8 S7 S8'), `Stufe ${level}`); }
});
test('KI: Hoffnungslos unter dem Rubikon hält Stufe 3 die Rechnung klein', () => {
  const t = ready(...TALK, {}, { nr: 6, sum: [5, 200] }); const rng = makeRng(2); const ids_ = []; while (t.state.phase === 'melden' && t.turns()[0] === 0) { const id = think(t, 0, brain, 3, rng); ids_.push(id); t.act(0, id); } assert.equal(ids_[0], 'verschweigen'); assert.equal(t.state.still[0].length, 5); assert.equal(think(ready(...TALK, {}, { nr: 6, sum: [80, 200] }), 0, brain, 3, rng), 'ansagen', 'über den Rubikon geht es noch'); assert.equal(think(ready(...TALK), 0, brain, 3, rng), 'ansagen');
});
test('KI: Stärker heißt mehr Punkte', () => {
  const rng = makeRng(6); const duel = (a, b, n) => { let sum = 0; for (let k = 0; k < n; k++) { const t = newTable({}, 300 + (k >> 1), { dealer: (k >> 1) % 2, rounds: 1, single: true }); while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; t.act(s, think(t, s, brain, (s + k) % 2 ? b : a, rng)); } sum += t.result.points[k % 2] - t.result.points[1 - (k % 2)]; } return sum / n; };
  assert.ok(duel(2, 1, 200) > 6, 'Stufe 2 gegen 1');
});

/* ---------------------------------------------------------------- Lektionen und Texte */
test('Die Lektionen laufen durch', () => { const { lessons } = JSON.parse(readFileSync(new URL('lektionen.json', dir))); assert.equal(lessons.length, 3); for (const l of lessons) assert.deepEqual(runLesson({ game, manifest, brain }, l), []); });
test('Tipps und Begründungen gibt es für jeden eigenen Zug', () => {
  const rng = makeRng(9); for (let seed = 1; seed < 6; seed++) { const t = newTable({}, seed); while (!t.roundOver) { if (t.auto()) { t.runAuto(); assert.ok(t.view(0).prompt.de && t.view(1).prompt.en); continue; } const s = t.turns()[0]; const v = t.view(s); assert.ok(v.prompt.de && v.tip?.de && v.tip.en); const a = rng.pick(t.legal(s)); if (a.card || a.id === 'tauschen') assert.ok(game.explain(t.state, s, a.id).de, a.id); t.act(s, a.id); } }
});
