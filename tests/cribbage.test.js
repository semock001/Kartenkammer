/* Regeln von Cribbage: Zählen, Anlegen, Krippe, Ziel mitten im Zählen, Hausregeln, KI, Punktebrett. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, clone, defaultOptions } from '../core/runtime.js';
import makeGame from '../packs/games/cribbage/game.js';
import makeBrain from '../packs/games/cribbage/ai.js';
import { runLesson } from '../tools/lektionen.mjs';

const dir = new URL('../packs/games/cribbage/', import.meta.url); const manifest = JSON.parse(readFileSync(new URL('paket.json', dir)));
const game = makeGame(kit); const brain = makeBrain(kit); const RULES = { farbe: 'normal', nob: true };
const newTable = (options = {}, players = 2, seed = 1, more = {}) => new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, seed, dealer: 1 % players, ...more });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.0`); const id = (c) => `${c}.0`; const faces = (l) => l.map((c) => c.slice(0, 2)).join(' ');
const value = (cards, start, crib = false, rules = RULES) => kit.sum(game.count(ids(cards), id(start), crib, rules), (x) => x.p);
/** Runde ab dem Anlegen mit festen Karten. hands: was jeder behalten hat. */
function rig(hands, { options = {}, players = 2, krippe = 'C2 S3 H8 DT', starter = 'CK', turn = 0, stand, dealer = 1, ...more } = {}) {
  const t = newTable(options, players); const s = t.state; const h = hands.map(ids); const n = s.stand.length; const crib = ids(krippe);
  Object.assign(s, { phase: 'anlegen', dealer, krippe: dealer, hands: h, blatt: clone(h), gelegt: s.side.map((_, i) => crib.slice(i * (4 / players), (i + 1) * (4 / players))), extra: [], crib, starter: id(starter), turn, fertig: s.side.map(() => true), stand: stand || Array(n).fill(0), start: stand ? stand.slice() : Array(n).fill(0), zurueck: stand ? stand.slice() : Array(n).fill(0), ...more });
  if (stand) t.totals = s.side.map((x) => stand[x] * (options.lowball ? -1 : 1)); const used = new Set([...h.flat(), ...crib, s.starter]); s.stock = kit.buildDeck(manifest.deck).filter((c) => c[0] !== 'X' && !used.has(c)); return t;
}
const run = (t, until = () => false) => { for (let n = 0; n < 400 && !t.roundOver && t.auto() && !until(t.state); n++) t.runAuto(); return t; };
/** Legt Karten der Reihe nach. „C4“ legt, wer dran ist. Dazwischen läuft der Tisch. */
const lay = (t, text) => { for (const c of text.split(' ')) { run(t); t.act(t.turns()[0], `play:${c.includes('=') ? c.replace('=', '.0=') : id(c)}`); } return t; };
const book = (t) => t.state.konto.map((k) => k.anlegen);

/* ---------------------------------------------------------------- Zählen */
const cpu = () => process.cpuUsage().user / 1000;                 // eigene Rechenzeit in ms: Was sonst noch auf dem Rechner läuft, zählt nicht

test('Bekannte Blätter: 29, 28, 24, 12 und gar nichts', () => {
  assert.equal(value('C5 S5 H5 DJ', 'D5'), 29); assert.equal(value('C5 S5 H5 D5', 'DK'), 28); assert.equal(value('C7 S7 H8 D8', 'C9'), 24); assert.equal(value('H5 C6 C7 SK', 'D5'), 12);
  assert.equal(value('C2 S4 H6 D8', 'CT'), 0); assert.equal(value('CA S2 H3 D4', 'C5'), 5 + 2, 'Folge von fünf und einmal 15'); assert.equal(value('CQ SK HA D2', 'C3'), 3 + 4, 'das Ass ist niedrig');
});
test('Flush und Bube: in der Hand vier, mit Starter fünf, in der Krippe nur mit Starter', () => {
  assert.equal(value('H2 H4 H6 H8', 'CT'), 4); assert.equal(value('H2 H4 H6 H8', 'HT'), 5); assert.equal(value('H2 H4 H6 H8', 'CT', true), 0); assert.equal(value('H2 H4 H6 H8', 'HT', true), 5);
  assert.equal(value('H2 H4 H6 H8', 'CT', true, { ...RULES, farbe: 'krippe' }), 4); assert.equal(value('H2 H4 H6 H8', 'HT', false, { ...RULES, farbe: 'keine' }), 0);
  assert.equal(value('DJ S2 H4 C8', 'DQ'), 1); assert.equal(value('DJ S2 H4 C8', 'CQ'), 0); assert.equal(value('DJ S2 H4 C8', 'DQ', false, { ...RULES, nob: false }), 0); assert.equal(value('C2 S4 H6 D8', 'CJ'), 0, 'der Starter selbst zählt nicht als Bube');
});
test('Zählen stimmt mit einer einfachen Gegenrechnung überein, 19 kommt nie vor', () => {
  const rng = makeRng(3); const deck = kit.buildDeck(manifest.deck).filter((c) => c[0] !== 'X'); const v = (c) => Math.min(10, 'A23456789TJQK'.indexOf(c[1]) + 1); const h = (c) => 'A23456789TJQK'.indexOf(c[1]); const seen = new Set();
  const slow = (cards, start, crib) => {
    const all = [...cards, start]; let p = 0; const subs = []; for (let m = 1; m < 1 << all.length; m++) subs.push(all.filter((_, i) => m >> i & 1));
    for (const s of subs) { if (kit.sum(s, v) === 15) p += 2; if (s.length === 2 && s[0][1] === s[1][1]) p += 2; } const run_ = (s) => { const r = s.map(h).sort((a, b) => a - b); return s.length > 2 && r.every((x, i) => !i || x === r[i - 1] + 1); }; const runs = subs.filter(run_); const long = Math.max(0, ...runs.map((s) => s.length)); p += kit.sum(runs.filter((s) => s.length === long), (s) => s.length);
    if (cards.every((c) => c[0] === cards[0][0])) p += start[0] === cards[0][0] ? cards.length + 1 : crib ? 0 : cards.length; return p + cards.filter((c) => c[1] === 'J' && c[0] === start[0]).length;
  };
  for (let n = 0; n < 4000; n++) {
    const few = n % 2 ? deck.filter((c) => '45678J'.includes(c[1])) : deck; const k = 3 + (n % 3); const cards = kit.shuffle(few, rng).slice(0, k + 1); const start = cards.pop(); const crib = n % 5 === 0; const steps = game.count(cards, start, crib, RULES); const p = kit.sum(steps, (x) => x.p);
    assert.equal(p, slow(cards, start, crib), `${faces(cards)} + ${start}`); assert.equal(p, game.points(cards.map(game.num), game.num(start), crib, RULES)); assert.ok(p <= game.MOST[k]); if (k === 4) seen.add(p); for (const x of steps) assert.ok(x.text.de && x.text.en && x.cards.every((c) => [...cards, start].includes(c)));
  }
  for (const n of [19, 25, 26, 27]) assert.ok(!seen.has(n)); assert.ok(seen.has(12) && seen.has(16));
});
test('Joker werden zur besten Karte, aber nie zu einer, die schon da ist', () => {
  assert.equal(value('C5 S5 H5 X1', 'D5'), 29, 'er wird zum passenden Buben'); assert.equal(value('C7 S7 X1 X2', 'D8'), 24); assert.equal(kit.sum(game.count(ids('X1 X2 CJ DJ'), 'C5.0', false, RULES), (x) => x.p) <= 29, true);
});

/* ---------------------------------------------------------------- Geben und Ablegen */
test('Geben: Kartenzahl und Krippe zu zweit, zu dritt, zu viert und in jeder Spielart', () => {
  for (const [players, options, each, stay] of [[2, {}, 6, 4], [3, {}, 5, 4], [4, {}, 5, 4], [2, { karten: 5 }, 5, 3], [2, { karten: 7 }, 7, 5], [2, { karten: 10 }, 10, 4], [3, { karten: 7 }, 5, 4]]) {
    const t = newTable(options, players); assert.deepEqual(t.state.hands.map((h) => h.length), Array(players).fill(each)); const rng = makeRng(2);
    while (t.state.phase === 'ablegen') { const s = rng.pick(t.turns()); t.act(s, rng.pick(t.legal(s)).id); } assert.equal(t.state.crib.length, 4, `${players} ${each}`); assert.deepEqual(t.state.blatt.map((h) => h.length), Array(players).fill(stay)); assert.equal(new Set([...t.state.hands.flat(), ...t.state.crib, ...t.state.zweit.flat(), ...t.state.stock]).size, 52);
  }
});
test('Ablegen: erst mit der richtigen Zahl, die anderen sehen nichts davon', () => {
  const t = newTable(); const [a, b, c] = t.state.hands[0]; assert.deepEqual(t.turns(), [0, 1]); t.act(0, `wahl:${a}`); assert.ok(!t.legal(0).some((x) => x.id === 'legen')); t.act(0, `wahl:${b}`); assert.ok(!t.legal(0).some((x) => x.id === `wahl:${c}`)); assert.ok(t.view(0).why[c].de);
  t.act(0, 'legen'); assert.deepEqual(t.turns(), [1]); assert.equal(t.state.hands[0].length, 4); const json = JSON.stringify(t.view(1)); assert.ok(!json.includes(a) && !json.includes(b)); assert.equal(t.view(1).zones.find((z) => z.id === 'krippe').count, 2);
});
test('Ein Bube als Starter bringt dem Geber zwei Punkte, abschaltbar', () => {
  for (const heels of [true, false]) { const t = newTable({ heels }); const s = t.state; for (const i of [0, 1]) { for (const c of s.hands[i].slice(0, 2)) t.act(i, `wahl:${c}`); t.act(i, 'legen'); } s.stock.push('HJ.1'); t.runAuto(); assert.deepEqual(s.stand, [0, heels ? 2 : 0]); assert.deepEqual(t.turns(), [0], 'wer nicht gibt, fängt an'); }
});

/* ---------------------------------------------------------------- Anlegen */
test('Anlegen: 15, Folge in beliebiger Reihenfolge, 31, Paar und letzte Karte', () => {
  const t = rig(['S7 HT S9 D5', 'C8 D6 H9 CK'], { turn: 1, dealer: 0 }); lay(t, 'C8 S7'); assert.deepEqual(book(t), [2, 0]); lay(t, 'D6'); assert.deepEqual(book(t), [2, 3]); lay(t, 'HT'); assert.deepEqual(book(t), [4, 3]); assert.equal(t.state.phase, 'raeumen');
  run(t); assert.equal(t.state.count, 0); assert.deepEqual(t.turns(), [1], 'links von dem, der zuletzt gelegt hat'); lay(t, 'H9 S9'); assert.deepEqual(book(t), [6, 3]); lay(t, 'CK'); const { events } = { events: t.runAuto() }; assert.ok(events.some((e) => e.type === 'say' && e.text.de === 'Go!')); assert.deepEqual(book(t), [6, 4], 'der andere hat keine Karte mehr und bekommt den Punkt'); lay(t, 'D5'); assert.deepEqual(book(t), [7, 4]);
});
test('Drilling, Vierling, lange Folgen und was keine Folge ist', () => {
  assert.deepEqual([game.pegging([3, 3], 8).pair, game.pegging([3, 3, 3], 12).pair, game.pegging([3, 3, 3, 3], 16).pair], [2, 6, 12]); assert.equal(game.pegging([3, 5, 4], 15).run, 3); assert.equal(game.pegging([3, 5, 4], 15).fifteen, 2);
  assert.equal(game.pegging([1, 3, 5, 4, 2], 20).run, 5); assert.equal(game.pegging([3, 4, 4, 5], 20).run, 0, 'das Paar unterbricht'); assert.equal(game.pegging([0, 12, 11], 21).run, 0, 'nicht über Eck'); assert.equal(game.pegging([5, 6, 7, 7], 28).run, 0); assert.equal(game.pegging([7, 6, 5, 7], 28).run, 3, 'die letzten drei zählen');
});
test('Go: Die anderen legen weiter, danach fängt der Nächste neu an', () => {
  const t = rig(['CT DK HQ S9', 'ST HT CA D2'], { stand: [0, 0] }); lay(t, 'CT ST'); assert.deepEqual(t.turns(), [0]); lay(t, 'DK'); assert.equal(t.state.count, 30); assert.deepEqual(t.legal(1).map((a) => a.id), ['play:CA.0']); assert.match(t.view(1).why['HT.0'].de, /40/); lay(t, 'CA'); assert.deepEqual(book(t), [0, 4], 'ein Paar Zehnen und die 31'); run(t); assert.deepEqual(t.turns(), [0]);
  const g = rig(['C9 D9 CQ CJ', 'H8 S2 D2 H2']); lay(g, 'C9 H8 D9'); lay(g, 'S2'); assert.equal(g.state.count, 28); g.runAuto(); assert.equal(g.state.go[0], true); assert.deepEqual(g.turns(), [1]); lay(g, 'D2'); assert.equal(g.state.count, 30); assert.deepEqual(book(g), [0, 3], 'ein Paar, und weil nichts mehr passt, der Punkt für die letzte Karte'); run(g); assert.deepEqual(g.turns(), [0]);
});
test('Zu dritt: Go geht reihum, der Punkt gehört dem, der zuletzt gelegt hat', () => {
  const t = rig(['CT C9 C8 C7', 'DT D9 D8 D7', 'H8 SA HQ HK'], { players: 3, dealer: 2, krippe: 'C2 S3 H4' }); t.state.extra = ['S6.0']; t.state.crib = ids('C2 S3 H4 S6'); lay(t, 'CT D9 H8'); assert.equal(t.state.count, 27); t.runAuto(); t.runAuto(); assert.deepEqual(t.state.go, [true, true, false]); assert.deepEqual(t.turns(), [2]); lay(t, 'SA'); run(t, (s) => s.phase === 'anlegen' && s.count === 0); assert.deepEqual(book(t), [0, 0, 4], 'Folge 10, 9, 8 und die letzte Karte'); assert.deepEqual(t.turns(), [0]);
});

/* ---------------------------------------------------------------- Runde und Partie */
test('Ganze Runde: erst wer nicht gibt, dann der Geber, dann die Krippe. Die Abrechnung geht auf', () => {
  const t = rig(['H5 C6 C7 SK', 'D2 D6 D9 DJ'], { krippe: 'H2 HQ C8 ST', starter: 'D5' }); lay(t, 'SK DJ C7'); lay(t, 'D2'); lay(t, 'C6 D9 H5 D6'); const peg = book(t); const order = []; let last = -1; while (!t.roundOver) { if (t.state.z && t.state.z.i !== last) { last = t.state.z.i; const x = t.state.z.list[last]; order.push(`${x.seat}${x.art}`); } t.runAuto(); }
  assert.deepEqual(order, ['0hand', '1hand', '1krippe']); assert.deepEqual(t.state.konto.map((k) => [k.hand, k.krippe]), [[12, 0], [10, 6]]); assert.deepEqual(t.result.points, [12 + peg[0], 16 + peg[1]]); assert.deepEqual(t.totals, t.result.points); assert.equal(t.over, false); assert.deepEqual(t.result.feats, [['zwoelf'], []]); t.nextRound(); assert.equal(t.dealer, 0); assert.deepEqual(t.state.stand, t.totals);
});
test('Die Partie endet sofort, auch mitten im Zählen: Wer zuerst zählt, gewinnt', () => {
  const t = rig(['S5 DT CJ HQ', 'D9 S6 H4 HA'], { krippe: 'D3 C8 HK DK', starter: 'C2', stand: [114, 118], phase: 'raeumen', letzter: 0 }); t.state.hands = [[], []]; t.state.reihe = []; run(t); assert.ok(t.over); assert.deepEqual(t.totals, [121, 118]); assert.deepEqual(t.result.winners, [0]); assert.equal(t.result.points[0], 7); assert.equal(t.result.lines.length, 2);
  const p = rig(['S5 CK', 'DT H4'], { stand: [100, 119] }); lay(p, 'S5 DT'); assert.ok(p.over, '15 beim Anlegen genügt'); assert.deepEqual(p.totals, [100, 121]);
});
test('Siegel: 12 und 20 Punkte in einem Blatt', () => {
  const feats = (hand, starter) => { const t = rig([hand, 'D2 D6 D9 HJ'], { krippe: 'H2 HQ C8 ST', starter, phase: 'raeumen', letzter: 0 }); t.state.hands = [[], []]; return run(t).result.feats; };
  assert.deepEqual(feats('H5 C6 C7 SK', 'D5'), [['zwoelf'], []]); assert.deepEqual(feats('C7 S7 H8 D8', 'C9'), [['zwoelf', 'zwanzig'], []]); assert.equal(feats('CA C3 S7 HK', 'D9'), undefined);
});
test('Skunk: Linien, Taler und die Hausregeln dazu', () => {
  const end = (low, skunk, ziel = 121) => { const t = rig(['S5 CK', 'DT H4'], { options: { skunk, ziel }, stand: [low, ziel - 2] }); t.goal = ziel; t.state.goal = ziel; lay(t, 'S5 DT'); assert.ok(t.over); return t.result; };
  assert.equal(end(91, 'dreifach').notes.length, 0); assert.equal(end(91, 'dreifach').pay[1], 30); assert.equal(end(90, 'dreifach').pay[1], 62); assert.deepEqual(end(90, 'dreifach').feats, [[], ['skunk']]); assert.equal(end(60, 'dreifach').pay[1], 183); assert.equal(end(60, 'vierfach').pay[1], 244); assert.equal(end(60, 'einfach').pay[1], 122); assert.equal(end(60, 'aus').pay[1], 61); assert.equal(end(30, 'dreifach', 61).pay[1], 62);
});
test('Mehrere Siege: Das Brett beginnt neu, der Verlierer gibt, ein Skunk zählt als zwei', () => {
  const win = (options, low) => { const t = rig(['S5 CK', 'DT H4'], { options: { satz: 2, ...options }, stand: [low, 119], dealer: 1 }); t.dealer = 1; return lay(t, 'S5 DT'); };
  const t = win({}, 100); assert.ok(t.roundOver && !t.over); assert.deepEqual(t.result.carry.siege, [0, 1]); t.nextRound(); assert.deepEqual(t.totals, [0, 0]); assert.deepEqual(t.state.stand, [0, 0]); assert.equal(t.dealer, 0, 'der Verlierer gibt'); assert.equal(t.view(0).facts[0].value.de, '{s0} 0, {s1} 1');
  const again = win({}, 100); again.dealer = 0; again.result = { ...again.result }; const other = win({ verlierer: false }, 100); assert.equal(other.result.nextDealer, undefined); assert.ok(win({}, 80).over, 'Skunk: zwei Siege auf einmal'); assert.ok(!win({ satz: 3 }, 80).over); assert.ok(win({ satz: 3 }, 40).over);
});
test('Zu viert: Partner teilen sich den Stand, gezählt wird reihum oder paarweise', () => {
  const order = (reihenfolge) => { const t = rig(['C2', 'C4', 'C6', 'C8'], { players: 4, dealer: 3, options: { reihenfolge } }); t.state.blatt = ['C2 D2 H4 S6', 'C4 D4 H6 S8', 'C6 D6 H8 ST', 'C8 D8 HT SQ'].map(ids); t.state.stand = [0, 0]; lay(t, 'C2 C4 C6 C8'); run(t, (s) => s.z); return { t, list: t.state.z.list.map((x) => x.seat) }; };
  assert.deepEqual(order('reihum').list, [0, 1, 2, 3, 3]); assert.deepEqual(order('paare').list, [0, 2, 1, 3, 3]); const { t } = order('reihum'); run(t); assert.equal(t.result.points[0], t.result.points[2]); assert.equal(t.result.points[1], t.result.points[3]); assert.equal(t.view(0).track.pegs.length, 2); assert.equal(t.view(1).track.pegs[1].label.de, 'Ihr');
});

/* ---------------------------------------------------------------- Hausregeln */
test('Selbst zählen: Es gibt nur, was angesagt wurde. Muggins nimmt den Rest', () => {
  const start = (zaehlen, more = {}) => { const t = rig(['H5 C6 C7 SK', 'D2 D6 D9 DJ'], { krippe: 'H2 HQ C8 ST', starter: 'D5', options: { zaehlen, ...more }, phase: 'raeumen', letzter: 1 }); t.state.hands = [[], []]; return run(t); };
  const a = start('selbst'); assert.equal(a.state.phase, 'ansagen'); assert.deepEqual(a.turns(), [0]); assert.deepEqual(a.view(0).zones.find((z) => z.id === 'hand0').cards.length, 4); assert.ok(!JSON.stringify(a.view(1).prompt).includes('12')); a.act(0, 'zahl:8'); assert.equal(a.state.stand[0], 8); assert.deepEqual(a.state.konto[1].extra, 0); run(a); a.act(1, 'zahl:10'); run(a); a.act(1, 'zahl:29'); run(a); assert.deepEqual(a.result.points, [8, 16], 'zu viel angesagt: nur das Richtige zählt');
  const m = start('muggins'); m.act(0, 'zahl:8'); assert.deepEqual(m.turns(), [1]); assert.equal(m.state.stand[0], 0, 'erst wird nachgerechnet'); m.act(1, 'mehr:12'); assert.deepEqual(m.state.stand, [8, 4]); run(m); m.act(1, 'zahl:10'); m.act(0, 'mehr:11'); assert.deepEqual(m.state.stand, [8, 14], 'ein falsches Muggins bringt nichts'); run(m); m.act(1, 'zahl:2'); m.act(0, 'stimmt'); run(m); assert.deepEqual(m.result.points, [8, 16]);
  const s = start('selbst', { zuviel: 'strafe' }); s.act(0, 'zahl:15'); assert.deepEqual(s.state.stand, [12, 3]); const part = start('muggins'); part.act(0, 'zahl:8'); part.act(1, 'mehr:10'); assert.deepEqual(part.state.stand, [8, 2], 'auch der Gegner kann etwas übersehen');
});
test('Fünf Karten: drei Punkte Ausgleich, nur einmal bis 31, Flush mit drei Karten', () => {
  const t = newTable({ karten: 5, ziel: 61 }); assert.deepEqual(t.state.stand, [3, 0]); assert.equal(t.view(0).track.goal, 61); assert.deepEqual(newTable({ karten: 5, drei: false }).state.stand, [0, 0]);
  const e = rig(['CT DK C2', 'ST HT C3'], { options: { karten: 5 }, krippe: 'C4 S4 H8 D9', starter: 'S6' }); e.state.rules.einmal = true; lay(e, 'CT ST DK'); run(e); assert.ok(e.roundOver, 'nach dem Go wird gezählt'); assert.deepEqual(book(e), [1, 2]); const w = rig(['CT DK C2', 'ST HT C3'], { options: { karten: 5, einmal: false } }); lay(w, 'CT ST DK'); run(w); assert.equal(w.state.phase, 'anlegen'); assert.equal(value('H2 H4 H9', 'CK'), 3 + 2);
});
test('Zehn Karten: zwei Blätter, ausgespielt wird eines, gezählt werden beide', () => {
  const t = newTable({ karten: 10 }); for (const s of [0, 1]) { for (const c of t.state.hands[s].slice(0, 2)) t.act(s, `wahl:${c}`); t.act(s, 'legen'); assert.equal(t.state.fertig[s], false); for (const c of t.state.hands[s].slice(0, 4)) t.act(s, `wahl:${c}`); t.act(s, 'legen'); }
  assert.ok(!JSON.stringify(t.view(1)).includes(t.state.zweit[0][0])); assert.ok(t.view(0).zones.find((z) => z.id === 'zweit').cards.length === 4); const rng = makeRng(1); while (!t.state.z) { if (t.auto()) t.runAuto(); else t.act(t.turns()[0], rng.pick(t.legal(t.turns()[0])).id); } assert.deepEqual(t.state.z.list.map((x) => x.art), ['hand', 'zweit', 'hand', 'zweit', 'krippe']);
});
test('Der letzte Punkt: nur beim Anlegen oder nur genau', () => {
  const end = (linie) => { const t = rig(['S5 DT CJ HQ', 'D9 S6 H4 HA'], { krippe: 'D3 C8 HK DK', starter: 'C2', stand: [114, 100], phase: 'raeumen', letzter: 0, options: { linie } }); t.state.hands = [[], []]; return run(t); };
  assert.equal(end('normal').state.stand[0], 121); const a = end('anlegen'); assert.equal(a.state.stand[0], 120, 'ein Loch davor ist Schluss'); assert.ok(!a.over); assert.equal(end('genau').state.stand[0], 114, 'neun wären zu viel'); const p = rig(['S5 CK', 'DT H4'], { stand: [100, 120], options: { linie: 'genau' } }); lay(p, 'S5 DT'); assert.equal(p.state.stand[1], 120); const q = rig(['S5 CK', 'DT H4'], { stand: [100, 119], options: { linie: 'anlegen' } }); lay(q, 'S5 DT'); assert.ok(q.over);
});
test('Umgekehrt: Wer das Ziel erreicht, verliert', () => {
  const t = rig(['S5 CK', 'DT H4'], { stand: [100, 119], options: { lowball: true } }); lay(t, 'S5 DT'); assert.ok(t.over); assert.deepEqual(t.totals, [-100, -121]); assert.deepEqual(t.result.winners, [0]); assert.ok(t.result.pay[0] > 0); assert.equal(newTable({ lowball: true, zaehlen: 'muggins', auktion: true }).state.rules.selbst, false);
});
test('Nur das Anlegen zählt, und der Punkt für die letzte Karte lässt sich abschalten', () => {
  const t = rig(['S5', 'H9'], { options: { nurAnlegen: true } }); lay(t, 'S5 H9'); run(t); assert.ok(t.roundOver); assert.deepEqual(t.result.points, [0, 1]); const o = rig(['S5', 'H9'], { options: { nurAnlegen: true, letzte: false } }); lay(o, 'S5 H9'); run(o); assert.deepEqual(o.result.points, [0, 0]);
});
test('Krippe ersteigern: Der Höchste bekommt sie, die Gegner bekommen das Gebot', () => {
  const t = newTable({ auktion: true }); assert.equal(t.state.phase, 'bieten'); assert.deepEqual(t.turns(), [0]); t.act(0, 'biet:2'); t.act(1, 'biet:4'); t.act(0, 'passen'); assert.equal(t.state.phase, 'ablegen'); assert.equal(t.state.krippe, 1); assert.deepEqual(t.state.stand, [4, 0]); const p = newTable({ auktion: true }, 4); for (const s of [2, 3, 0, 1]) p.act(s, 'passen'); assert.equal(p.state.krippe, 1); assert.deepEqual(p.state.stand, [0, 0]); const o = newTable({ auktion: true }); o.act(0, 'biet:1'); o.act(1, 'passen'); assert.equal(o.state.krippe, 0); assert.equal(o.state.dealer, 1);
});
test('Joker beim Anlegen: Er wird angesagt, passt immer unter 31 und wird nie Starter', () => {
  const t = rig(['X1 CK', 'S7 H4'], { options: { joker: 1 } }); assert.equal(t.legal(0).filter((a) => a.card === 'X1.0').length, 13); lay(t, 'X1=8 S7'); assert.deepEqual(book(t), [0, 2]); assert.equal(t.view(1).zones.find((z) => z.id === 'reihe').cards[0].mark.de, '8: 8'); const g = rig(['X1 D2', 'S7 H4'], { options: { joker: 1 }, count: 29, reihe: [{ seat: 1, card: 'CK.0', r: 12, sum: 29 }], letzter: 1 }); assert.deepEqual(g.legal(0).map((a) => a.id), ['play:X1.0=A', 'play:X1.0=2', 'play:D2.0']);
  for (let seed = 1; seed < 40; seed++) { const n = newTable({ joker: 2 }, 2, seed); assert.equal(new Set([...n.state.hands.flat(), ...n.state.stock]).size, 54); const s = n.state; for (const i of [0, 1]) { for (const c of s.hands[i].slice(0, 2)) n.act(i, `wahl:${c}`); n.act(i, 'legen'); } s.stock.push('X2.1'); n.runAuto(); assert.notEqual(s.starter[0], 'X'); }
});
test('Foul: Eine Karte über 31 oder ein falsches Go bringt dem Gegner zwei Punkte', () => {
  const t = rig(['CK DK', 'HQ C2'], { count: 25, reihe: [{ seat: 1, card: 'HT.0', r: 9, sum: 25 }], letzter: 1 }); t.state.hands[0] = ids('CK D3'); t.setHelp(0, 'faul'); const bad = t.view(0).tries.find((a) => a.card === 'CK.0'); assert.match(bad.why.de, /35/); t.attempt(0, bad.id); assert.deepEqual(t.state.stand, [0, 2]); assert.deepEqual(t.turns(), [0]); t.attempt(0, '!go'); assert.deepEqual(t.state.stand, [0, 4]);
});

/* ---------------------------------------------------------------- Geheimes, KI, Lektionen */
test('Geheim bleibt geheim, und wer Go gesagt hat, hält in Gedanken nichts Kleines', () => {
  const sets = [[2, {}], [3, { zaehlen: 'muggins' }], [4, { joker: 2 }], [2, { karten: 10 }], [2, { karten: 7, auktion: true }]];
  for (let seed = 1; seed <= 15; seed++) {
    const [players, options] = sets[seed % sets.length]; const t = newTable(options, players, seed); const rng = makeRng(seed);
    for (let n = 0; n < 300 && !t.roundOver; n++) {
      const { state: s } = t; const open = !!s.z;
      for (let i = 0; i < players; i++) {
        const json = JSON.stringify(t.view(i)); const secret = [...s.stock, ...(open ? [] : s.hands.flatMap((h, k) => (k === i ? [] : h)))]; for (const c of secret) assert.ok(!json.includes(`"${c}"`), `Sitz ${i} sieht ${c} (${s.phase})`);
        const d = game.determinize(s, i, rng); assert.deepEqual(game.view(clone(d), i), game.view(s, i)); assert.deepEqual(d.hands[i], s.hands[i]); assert.equal(new Set([...d.hands.flat(), ...d.stock, ...(open ? [] : [...d.gelegt.flat(), ...d.extra, ...d.zweit.flat()])]).size, new Set([...s.hands.flat(), ...s.stock, ...(open ? [] : [...s.gelegt.flat(), ...s.extra, ...s.zweit.flat()])]).size); if (!open) d.hands.forEach((h, k) => { if (k !== i && s.min[k]) for (const c of h) assert.ok(c[0] !== 'X' && game.worth('A23456789TJQK'.indexOf(c[1])) >= s.min[k]); });
      }
      if (t.auto()) { t.runAuto(); continue; } const i = t.turns()[0]; const a = n % 2 ? think(t, i, brain, 1 + (n % 3), rng) : rng.pick(t.legal(i)).id; const why = game.explain(s, i, a); assert.ok(why.de && why.en, a); t.act(i, a);
    }
  }
});
test('KI: legt klug ab, holt offensichtliche Punkte und verschenkt keine Fünf', () => {
  const drop = (hand, dealer, stand) => { const t = newTable(); t.state.hands[0] = ids(hand); t.state.krippe = t.state.dealer = dealer; if (stand) { t.state.stand = stand; t.state.start = stand.slice(); } const used = new Set(t.state.hands[0]); t.state.stock = kit.buildDeck(manifest.deck).filter((c) => c[0] !== 'X' && !used.has(c)); t.state.hands[1] = t.state.stock.splice(0, 6); const rng = makeRng(4); while (t.state.fertig[0] === false) t.act(0, think(t, 0, brain, 3, rng)); return faces(t.state.gelegt[0]).split(' ').sort().join(' '); };
  assert.equal(drop('S5 DT CJ HQ D3 C8', 1), 'C8 D3'); assert.equal(drop('H4 C5 D6 SQ HK C9', 1).includes('5'), false); assert.equal(drop('C7 D7 S8 H8 HK D2', 1), 'D2 HK'); assert.equal(drop('S5 DT CJ HQ D3 C8', 1, [113, 116]), 'C8 D3');
  const move = (hands, more) => { const t = rig(hands, more); return think(t, t.turns()[0], brain, 3, makeRng(2)); }; const at = (cards) => { let sum = 0; return { reihe: cards.map((c, i) => { const r = 'A23456789TJQK'.indexOf(c[1]); sum += Math.min(10, r + 1); return { seat: (cards.length - i) % 2, card: `${c}.0`, r, sum }; }), count: sum, letzter: 1 }; };
  assert.equal(move(['C7 DK H2 S9', 'C3 D4 H6'], at(['H8'])), 'play:C7.0', 'fünfzehn'); assert.equal(move(['CT D2 H3', 'C3 D4 H6'], at(['H8', 'D7', 'C6'])), 'play:CT.0', 'einunddreißig'); assert.notEqual(move(['C5 DK H4 S9', 'C3 D7 H6 S8'], {}), 'play:C5.0', 'nie mit der Fünf anfangen');
  const low = move(['C7 DK H2 S9', 'C3 D4 H6'], { ...at(['H8']), options: { lowball: true } }); assert.notEqual(low, 'play:C7.0', 'umgekehrt will man das nicht');
});
test('KI im Endspiel: nimmt den Punkt, der jetzt gewinnt, und zählt auf hoher Stufe richtig', () => {
  const t = rig(['C2 C9', 'H3 S8 D8'], { stand: [119, 118], count: 13, reihe: [{ seat: 0, card: 'CT.0', r: 9, sum: 10 }, { seat: 1, card: 'D3.0', r: 2, sum: 13 }], letzter: 1 }); assert.equal(think(t, 0, brain, 3, makeRng(1)), 'play:C2.0'); const m = rig(['H5 C6 C7 SK', 'D2 D6 D9 DJ'], { krippe: 'H2 HQ C8 ST', starter: 'D5', options: { zaehlen: 'muggins' }, phase: 'raeumen', letzter: 1 }); m.state.hands = [[], []]; run(m); assert.equal(think(m, 0, brain, 3), 'zahl:12'); m.act(0, 'zahl:10'); assert.equal(think(m, 1, brain, 3), 'mehr:12');
});
test('KI: ganze Partien auf jeder Stufe und mit allen Hausregeln, immer erlaubt', () => {
  const rng = makeRng(11); const said = { warn: console.warn }; const bad = []; console.warn = (...a) => bad.push(a.join(' '));
  try {
    for (let n = 0; n < 14; n++) {
      const options = n < 2 ? {} : Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value])); if (n >= 2) options.ziel = 61; const players = 2 + (n % 3); const t = newTable(options, players, 50 + n); const levels = Array.from({ length: players }, (_, i) => 1 + ((i + n) % 3)); let guard = 0;
      while (!t.over && guard++ < 1500) { if (t.roundOver) { t.nextRound(); continue; } if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; t.act(s, think(t, s, brain, levels[s], rng)); } if (n < 2) assert.ok(t.over && Math.max(...t.totals) === 121);
    }
  } finally { console.warn = said.warn; } assert.deepEqual(bad, []);
});
test('Profi: Ablage und Anlegen genau gerechnet, das Ergebnis hängt nicht von der Zeit ab', () => {
  const drop = (hand, dealer) => { const t = newTable(); t.state.hands[0] = ids(hand); t.state.krippe = t.state.dealer = dealer; const used = new Set(t.state.hands[0]); t.state.stock = kit.buildDeck(manifest.deck).filter((c) => c[0] !== 'X' && !used.has(c)); t.state.hands[1] = t.state.stock.splice(0, 6); const rng = makeRng(4); while (t.state.fertig[0] === false) t.act(0, think(t, 0, makeBrain(kit), 4, rng, { ms: 1 })); return faces(t.state.gelegt[0]).split(' ').sort().join(' '); };
  assert.equal(drop('S5 DT CJ HQ D3 C8', 1), 'C8 D3'); assert.equal(drop('C7 D7 S8 H8 HK D2', 1), 'D2 HK', 'Doppelte Folge behalten'); assert.equal(drop('C4 D5 S6 H6 DK CQ', 1), 'CQ DK', 'zwei Folgen, das Paar und die Fünfzehnen bleiben zusammen');
  const move = (hands, more) => { const t = rig(hands, more); return think(t, t.turns()[0], brain, 4, makeRng(2), { ms: 1 }); }; assert.equal(move(['C4 D9 HJ SQ', 'C3 D7 H6 S8'])[6], '4', 'mit der Vier anfangen: Niemand macht 15'); assert.notEqual(move(['C5 DK H4 S9', 'C3 D7 H6 S8'])[6], '5', 'nie mit der Fünf'); assert.equal(move(['C3 D3 HT SK', 'C4 D7 H6 S8'])[6], '3', 'vom Paar ausspielen');
});
test('Profi: ganze Partien mit allen Hausregeln, immer erlaubt und in der Zeit', () => {
  const rng = makeRng(23); const { warn } = console; const bad = []; console.warn = (...a) => bad.push(a.join(' ')); let slow = 0;
  try {
    for (let n = 0; n < 7; n++) {
      const options = n < 1 ? { ziel: 61 } : Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value])); options.ziel = 61; const t = newTable(options, 2 + (n % 3), 150 + n); let guard = 0;
      while (!t.over && guard++ < 500) { if (t.roundOver) { t.nextRound(); continue; } if (t.auto()) { t.runAuto(); continue; } const [s] = t.turns(); const at = cpu(); const move = think(t, s, brain, 4, rng, { ms: 25 }); slow = Math.max(slow, cpu() - at); t.act(s, move); }
    }
  } finally { console.warn = warn; } assert.deepEqual(bad, []); assert.ok(slow < 900, `${slow.toFixed(0)} ms`);
});
test('Lektionen lassen sich durchspielen', () => { const { lessons } = JSON.parse(readFileSync(new URL('lektionen.json', dir))); assert.equal(lessons.length, 3); for (const l of lessons) assert.deepEqual(runLesson({ game, manifest, brain }, l), []); });

test('Punktebrett: passt in jede Breite, alle Löcher liegen auf dem Brett', async () => {
  globalThis.fetch ||= async () => ({ ok: false }); const { measure, PegBoard } = await import('../app/ui/track.js');
  for (const goal of [61, 121, 181]) for (const lanes of [2, 3]) for (const [w, h] of [[374, 90], [344, 70], [164, 140], [236, 288]]) {
    const m = measure(goal, lanes, w, h); assert.equal(m.per * m.rows, goal - 1); assert.ok(m.fits || h < 100, `${goal} ${lanes} ${w}`); const long = m.per * m.u + (m.per / 5 - 1) * 0.5 * m.u; const b = Object.create(PegBoard.prototype); b.m = { ...m, goal, lanes, width: w, left: (w - long) / 2 + m.u / 2 };
    const seen = new Set(); for (let k = 0; k < lanes; k++) for (let at = 0; at <= goal; at++) { const p = b.spot(k, at); assert.ok(p.x > 2 && p.x < w - 2 && p.y > 2 && p.y < m.height - 1, `${goal}/${lanes}/${w}: Loch ${at} bei ${p.x}, ${p.y} von ${m.height}`); if (at && at < goal) seen.add(`${p.x.toFixed(1)} ${p.y.toFixed(1)}`); } assert.equal(seen.size, lanes * (goal - 1));
  }
});
