import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, think, makeRng, validateManifest, playerCounts, clone, cleanOptions } from '../core/runtime.js';
import makeGame from '../packs/games/texas-holdem/game.js';
import makeBrain from '../packs/games/texas-holdem/ai.js';

const folder = new URL('../packs/games/texas-holdem/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('paket.json', folder), 'utf8'));
const game = makeGame(kit); const brain = makeBrain(kit);
const DECK = kit.buildDeck(manifest.deck); const ORDER = '23456789TJQKA';
const { rate, value, BIT } = game.poker;
const cards = (text) => text.split(' ').filter(Boolean).map((f) => `${f}.0`);

/* ------------------------------------------------------------------ */
/* Hilfen                                                               */
/* ------------------------------------------------------------------ */
const newTable = (players = 3, options = {}, extra = {}) => new Table({ game, manifest, players, seed: 3, dealer: 0, options, ...extra });
const ids = (t, seat) => t.legal(seat).map((a) => a.id);
const raises = (t, seat) => ids(t, seat).filter((id) => id.startsWith('rauf:')).map((id) => Number(id.slice(5)));
/** Legt Blätter, Tischkarten und Münzen fest. coins: was jeder vor dem Blatt hatte. */
function rig(t, hands, board = '', coins = null) {
  const s = t.state; const own = hands.map(cards); const mid = cards(board); const used = new Set([...own.flat(), ...mid]); const rest = DECK.filter((c) => !used.has(c));
  assert.equal(used.size, own.flat().length + mid.length, 'Karte doppelt'); s.hands = own.map((h) => (h.length ? h : rest.splice(0, 2))); s.stock = [...mid, ...rest];
  if (coins) coins.forEach((c, i) => { s.coins[i] = c - s.put[i]; s.before[i] = c; });
  return t;
}
/** Spielt eine Folge von Zügen: der Reihe nach, wer gerade dran ist. Zwischendurch deckt der Tisch auf. Beträge zwischen den Stufen des Schiebers gehen auch. */
function run(t, moves) {
  for (const id of moves.split(' ').filter(Boolean)) {
    while (t.auto()) t.runAuto(); const s = t.turns()[0]; const to = Number(id.slice(5)); const list = raises(t, s);
    if (id.startsWith('rauf:') && to > Math.min(...list) && to < Math.max(...list)) { game.apply(t.state, s, id, { rng: t.rng, options: t.options, manifest, emit() {} }); continue; }
    assert.ok(ids(t, s).includes(id), `${id} geht nicht für Sitz ${s}: ${ids(t, s).join(' ')}`); t.act(s, id);
  }
  return t;
}
function flow(t, until) { const events = []; while (t.auto() && t.state.phase !== until) events.push(...t.runAuto()); return events; }
const worth = (t) => kit.sum(t.state.coins) + (['fertig', 'still', 'ende'].includes(t.state.phase) ? 0 : kit.sum(t.state.put) + t.state.dead - kit.sum(t.state.pots.slice(0, t.state.at), (p) => p.n));
const next = (t) => { flow(t); while (['fertig', 'still'].includes(t.state.phase)) t.act(t.turns()[0], ids(t, t.turns()[0])[0]); };
/** Spielt zu Ende. pick(table, sitz) liefert die Aktion, watch läuft nach jedem Schritt. */
function play(t, pick, watch = () => {}) { for (let guard = 0; !t.over; guard++) { assert.ok(guard < 9000, 'die Partie endet nicht'); if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, pick(t, s)); } watch(t); } return t; }

/* Zweiter, bewusst einfacher Handvergleich, unabhängig vom Spiel: sortieren und zählen. */
function slow5(hand) {
  const r = hand.map((c) => ORDER.indexOf(c[1])).sort((a, b) => b - a); const count = {}; for (const x of r) count[x] = (count[x] || 0) + 1;
  const groups = Object.entries(count).map(([x, n]) => [n, Number(x)]).sort((a, b) => b[0] - a[0] || b[1] - a[1]); const shape = groups.map(([n]) => n).join('');
  const flush = hand.every((c) => c[0] === hand[0][0]); let high = groups.length === 5 && r[0] - r[4] === 4 ? r[0] : -1; if (r.join() === '12,3,2,1,0') high = 3;
  const type = high >= 0 && flush ? 8 : shape === '41' ? 7 : shape === '32' ? 6 : flush ? 5 : high >= 0 ? 4 : shape === '311' ? 3 : shape === '221' ? 2 : shape === '2111' ? 1 : 0;
  return [type, ...(high >= 0 ? [high] : groups.map(([, x]) => x))];
}
const compare = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? -1) !== (b[i] ?? -1)) return (a[i] ?? -1) - (b[i] ?? -1); return 0; };
function slow7(hand) { let best = null; for (let i = 0; i < 7; i++) for (let j = 0; j < i; j++) { const v = slow5(hand.filter((_, k) => k !== i && k !== j)); if (!best || compare(v, best) > 0) best = v; } return best; }

/* ------------------------------------------------------------------ */
/* Beschreibung                                                         */
/* ------------------------------------------------------------------ */
test('paket.json ist gültig, Regeltexte liegen in beiden Sprachen vor', async () => {
  assert.deepEqual(validateManifest(manifest), []); assert.deepEqual(playerCounts(manifest), [2, 3, 4, 5, 6, 7, 8]);
  for (const [lang, file] of Object.entries(manifest.rules)) {
    const text = await readFile(new URL(file, folder), 'utf8'); const words = text.split(/\s+/).filter((w) => /\p{L}|\d/u.test(w)).length;
    assert.ok(words >= 350 && words <= 550, `${file}: ${words} Wörter`); assert.match(text, lang === 'de' ? /Spielmünzen, die keinen Wert haben/ : /toy coins that have no value/); assert.match(text, lang === 'de' ? /## Hausregeln/ : /## House rules/);
    assert.ok(!/[–—]| - |\||\]\(/.test(text), `${file}: nur Absätze, Überschriften, Listen und Fettdruck`);
  }
  for (const o of manifest.options) { assert.ok(o.label.de.length <= 40, o.id); assert.ok(o.help.de && o.help.en && o.group, o.id); }
});

/* ------------------------------------------------------------------ */
/* Handvergleich                                                        */
/* ------------------------------------------------------------------ */
test('Alle 2.598.960 Blätter aus fünf Karten: Jede Kombination kommt genau so oft vor, wie sie muss', () => {
  const lo = DECK.map((c) => BIT[c.slice(0, 2)][0]); const hi = DECK.map((c) => BIT[c.slice(0, 2)][1]); const n = new Array(9).fill(0); const kinds = new Set(); let royal = 0; let all = 0;
  for (let a = 4; a < 52; a++) for (let b = 3; b < a; b++) for (let c = 2; c < b; c++) for (let d = 1; d < c; d++) {
    const l = lo[a] | lo[b] | lo[c] | lo[d]; const h = hi[a] | hi[b] | hi[c] | hi[d];
    for (let e = 0; e < d; e++) { const v = rate(l | lo[e], h | hi[e]); n[v >>> 26] += 1; all += 1; if (v === ((8 << 26) | 4096)) royal += 1; if (d < 8) kinds.add(v); }
  }
  assert.equal(all, 2598960); assert.deepEqual(n, [1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 40]); assert.equal(royal, 4);
  const every = new Set(); const byRank = (list, k, from = 0) => (k ? list.slice(from).flatMap((x, i) => byRank(list, k - 1, from + i + 1).map((r) => [x, ...r])) : [[]]);
  for (const five of byRank([...ORDER], 5)) { every.add(value(five.map((r) => `C${r}`))); every.add(value(five.map((r, i) => `${'CSHDC'[i]}${r}`))); }
  assert.equal(every.size, 2 * 1287, 'je fünf verschiedenen Rängen ein Wert mit und einer ohne gleiche Farbe');
});

test('Sieben Karten: gleiches Ergebnis wie ein zweiter, unabhängiger Vergleich', () => {
  const rng = makeRng(11); let ties = 0;
  for (let n = 0; n < 6000; n++) {
    const d = kit.shuffle(DECK, rng).slice(0, 9); const a = [...d.slice(0, 2), ...d.slice(4)]; const b = d.slice(2); const fast = Math.sign(value(a) - value(b)); const slow = Math.sign(compare(slow7(a), slow7(b)));
    assert.equal(fast, slow, `${a.join(' ')} gegen ${b.join(' ')}`); if (!fast) ties += 1; assert.equal(value(a) >>> 26, slow7(a)[0]);
  }
  assert.ok(ties > 50);
});

test('Namen der Kombinationen und die fünf Karten, die zählen', () => {
  for (const [hand, de, en] of [
    ['SA HK C9 D7 S5 H3 C2', 'Höchste Karte: Ass', 'High card: ace'], ['HQ DQ C9 D7 S5 H3 C2', 'Ein Paar Damen', 'A pair of queens'], ['HQ DQ C8 D8 S5 H3 C3', 'Zwei Paare: Damen und Achten', 'Two pair: queens and eights'],
    ['HK DK CK D8 S5 H3 C2', 'Drilling: Könige', 'Three of a kind: kings'], ['HA D2 C3 D4 S5 HK CK', 'Straße bis zur Fünf', 'Straight up to the five'], ['HA HJ HT H4 H2 SK CK', 'Flush bis zum Ass', 'Flush, ace high'],
    ['HJ DJ CJ D8 S8 H3 C3', 'Full House: Buben und Achten', 'Full house: jacks and eights'], ['H9 D9 C9 S9 S8 H3 C3', 'Vierling: Neunen', 'Four of a kind: nines'], ['HA H2 H3 H4 H5 HK CK', 'Straight Flush bis zur Fünf', 'Straight flush up to the five'], ['SA SK SQ SJ ST S2 S3', 'Royal Flush', 'Royal flush'],
  ]) { assert.deepEqual(game.nameOf(value(cards(hand))), { de, en }); const best = game.five(cards(hand).slice(0, 2), cards(hand).slice(2)); assert.equal(best.length, 5); assert.equal(value(best), value(cards(hand))); }
  assert.deepEqual(game.five(cards('HQ D3'), cards('DQ C8 D8 S5 SK')).map((c) => c.slice(0, 2)).sort(), ['C8', 'D8', 'DQ', 'HQ', 'SK']);
});

/* ------------------------------------------------------------------ */
/* Blinds und Reihenfolge                                               */
/* ------------------------------------------------------------------ */
test('Blinds zahlen die zwei links vom Geber, danach geht es los', () => {
  const t = newTable(4); assert.deepEqual(t.state.bet, [0, 1, 2, 0]); assert.deepEqual(t.turns(), [3]); assert.deepEqual(ids(t, 3).slice(0, 2), ['raus', 'mit']);
  run(t, 'mit mit mit'); assert.deepEqual(t.turns(), [2], 'der Big Blind darf noch etwas sagen'); assert.equal(ids(t, 2)[0], 'schieben'); assert.ok(raises(t, 2).includes(4));
  run(t, 'schieben'); flow(t); assert.equal(t.state.board.length, 3); assert.deepEqual(t.turns(), [1], 'nach dem Flop beginnt, wer links vom Geber sitzt'); assert.equal(t.view(0).pot, 8);
});

test('Zu zweit ist der Geber der Small Blind: vor dem Flop zuerst, danach zuletzt', () => {
  const t = newTable(2); assert.deepEqual(t.state.bet, [1, 2]); assert.deepEqual(t.turns(), [0]); run(t, 'mit schieben'); flow(t); assert.deepEqual(t.turns(), [1]); run(t, 'schieben schieben schieben schieben schieben schieben');
  next(t); assert.equal(t.state.dealer, 1); assert.deepEqual(t.state.bet, [2, 1]); assert.deepEqual(t.turns(), [1]);
});

test('Geber und Blinds rücken weiter, wer pleite ist, wird übersprungen. Niemand zahlt den Big Blind zweimal nacheinander', () => {
  const t = rig(newTable(3), ['SA SK', 'C7 D2', 'HQ HJ'], 'SQ SJ ST D3 D4', [200, 200, 50]);   // Sitz 2 im Big Blind verliert alles
  run(t, 'rauf:50 raus mit'); next(t); assert.equal(t.state.coins[2], 0); assert.equal(t.state.in[2], false); assert.equal(t.state.dealer, 1, 'Sitz 2 war Big Blind und ist weg, also geht der Knopf normal weiter'); assert.equal(t.state.bb, 0);
  const u = rig(newTable(3), ['SA SK', 'C7 D2', 'HQ HJ'], 'SQ SJ ST D3 D4', [200, 200, 200]); u.state.coins[1] = 0; u.state.put[1] = 0; u.state.bet[1] = 0; u.state.folded[1] = true; run(u, 'raus'); next(u); assert.equal(u.state.dealer, 2, 'der letzte Big Blind gibt zu zweit'); assert.equal(u.state.bb, 0);
});

test('Blinds steigen nach Plan, ohne feste Blattzahl spätestens ab Blatt 31', () => {
  const blinds = (options, upto) => { const t = newTable(2, options); const seen = []; for (let n = 1; n <= upto; n++) { seen.push(t.state.big); t.state.coins.fill(300); run(t, 'raus'); next(t); } return seen; };
  const ten = blinds({ steigen: 10 }, 21); assert.deepEqual([ten[0], ten[9], ten[10], ten[19], ten[20]], [2, 2, 4, 4, 6]);
  assert.deepEqual([...new Set(blinds({ steigen: 0 }, 39))], [2]); const forced = blinds({ steigen: 0, blaetter: 0 }, 41); assert.deepEqual([forced[29], forced[30], forced[40]], [2, 4, 6]);
});

/* ------------------------------------------------------------------ */
/* Setzen                                                               */
/* ------------------------------------------------------------------ */
test('Eine Erhöhung ist mindestens so groß wie die letzte', () => {
  const t = newTable(3); assert.equal(Math.min(...raises(t, 0)), 4); run(t, 'rauf:10'); assert.equal(Math.min(...raises(t, 1)), 18, '10 und noch einmal 8 dazu'); run(t, 'rauf:26'); assert.equal(Math.min(...raises(t, 2)), 42);
  run(t, 'raus mit'); flow(t); assert.equal(Math.min(...raises(t, 1)), 2, 'nach dem Flop zählt wieder der Big Blind');
});

test('Ein zu kleines All-in eröffnet das Setzen nicht neu, mehrere zusammen schon', () => {
  const t = rig(newTable(4, { guthaben: 500 }), ['SA SK', 'C7 D2', 'HQ HJ', 'D9 D8'], 'S2 C5 H8 D3 C4', [500, 500, 130, 500]);
  run(t, 'mit mit mit schieben'); flow(t); run(t, 'rauf:100 rauf:128'); assert.equal(t.state.level, 128); assert.equal(Math.min(...raises(t, 3)), 228, 'wer noch nicht dran war, darf erhöhen, und zwar um volle 100');
  run(t, 'mit mit'); assert.deepEqual(t.turns(), [1]); assert.deepEqual(ids(t, 1), ['raus', 'mit'], 'Sitz 1 darf nur noch mitgehen');
  const u = rig(newTable(4, { guthaben: 500 }), ['SA SK', 'C7 D2', 'HQ HJ', 'D9 D8'], 'S2 C5 H8 D3 C4', [500, 500, 162, 222]);
  run(u, 'mit mit mit schieben'); flow(u); run(u, 'rauf:100 rauf:160 rauf:220 mit'); assert.deepEqual(u.turns(), [1]); assert.equal(Math.min(...raises(u, 1)), 320, 'zusammen sind es 120 mehr: Das ist eine volle Erhöhung');
});

test('Mehr, als die anderen haben, kann niemand setzen. Gegen lauter All-ins gibt es nur Mitgehen oder Aussteigen', () => {
  const t = rig(newTable(2), ['SA SK', 'C7 D2'], '', [300, 60]); const list = t.legal(0).filter((a) => a.scale); assert.equal(list.at(-1).value, 60); assert.equal(list.at(-1).mark, 'Max'); run(t, 'rauf:30 rauf:60'); assert.deepEqual(ids(t, 0), ['raus', 'mit']);
  const u = rig(newTable(2), ['SA SK', 'C7 D2'], '', [60, 300]); const top = u.legal(0).at(-1); assert.equal(top.value, 60); assert.equal(top.label.de, 'All-in mit 60'); assert.equal(top.mark.de, 'Alles');
});

test('Schieber: höchstens 40 Stufen, aufsteigend, mit Anfang und Marken', () => {
  const rng = makeRng(2); let most = 0; let seen = 0;
  for (let k = 0; k < 60; k++) {
    const options = { guthaben: rng.pick([100, 200, 500]), limit: rng.pick(['ohne', 'topf']), blaetter: 0 }; const t = newTable(2 + k % 7, options, { seed: k });
    play(t, (x, s) => rng.pick(x.legal(s).filter((a) => !a.scale || rng() < 0.05).concat(x.legal(s)[0])).id, (x) => {
      const s = x.turns()[0]; if (x.auto() || s === undefined) return; const all = x.legal(s).filter((a) => a.id.startsWith('rauf:')); if (!all.length) return; seen += 1; most = Math.max(most, all.length);
      if (all.length === 1) { assert.equal(all[0].scale, undefined); return; }
      assert.ok(all.every((a, i) => a.scale && Number.isInteger(a.value) && (!i || a.value > all[i - 1].value))); assert.equal(all.filter((a) => a.start).length, 1); assert.ok(all.at(-1).mark); assert.ok(all.filter((a) => a.mark).length <= 3);
    });
  }
  assert.ok(seen > 2000 && most <= 40, `${most} Stufen`);
});

/* ------------------------------------------------------------------ */
/* Töpfe                                                                */
/* ------------------------------------------------------------------ */
test('Nebentöpfe: Jeder gewinnt nur, was er selbst bezahlt hat', () => {
  const t = rig(newTable(4), ['SA SK', 'HQ DQ', 'C9 D9', 'H7 D2'], 'SQ SJ ST D4 C3', [40, 90, 150, 200]);   // Royal Flush bei Sitz 0, Drilling Damen bei 1, ein Paar Neunen bei 2
  run(t, 'mit rauf:40 rauf:90 rauf:150 raus'); flow(t, 'fertig'); assert.deepEqual(t.state.pots.map((p) => [p.n, p.winners]), [[122, [0]], [100, [1]]]); assert.deepEqual(t.state.coins, [122, 100, 60, 198], 'die 60, die niemand mitgeht, kommen zurück');
});

test('Wer aussteigt, lässt seinen Einsatz im Topf', () => {
  const t = rig(newTable(3), ['SA SK', 'HQ DQ', 'C9 D8'], 'S2 S3 S4 D4 C3', [200, 60, 200]); run(t, 'rauf:20 mit mit'); flow(t); run(t, 'rauf:40 mit mit'); flow(t); run(t, 'schieben rauf:50 raus'); flow(t, 'fertig');
  assert.deepEqual(t.state.pots.map((p) => [p.n, p.seats, p.winners]), [[180, [0, 1], [0]]]); assert.deepEqual(t.state.coins, [320, 0, 140]);
});

test('Geteilter Topf: Restmünzen gehen einzeln an die Ersten links vom Geber', () => {
  const u = rig(newTable(3), ['SA H2', 'DA C2', 'HA D3'], 'SK DK HQ SJ DT'); u.state.dead = 2;   // drei gleiche Straßen und zwei Münzen Ante
  run(u, 'mit mit schieben'); for (let k = 0; k < 3; k++) { flow(u); run(u, 'schieben schieben schieben'); } flow(u, 'fertig');
  assert.deepEqual(u.state.pots[0].winners, [1, 2, 0]); assert.deepEqual(u.state.delta, [0, 1, 1], '8 Münzen auf drei: 3, 3 und 2');
});

test('Steigen alle aus, gewinnt der Letzte, ohne zu zeigen, und bekommt den Rest seines Einsatzes zurück', () => {
  const t = rig(newTable(3), ['C7 D2', 'S9 S8', 'HA DK']); run(t, 'rauf:20 raus raus'); assert.equal(t.state.phase, 'still'); assert.deepEqual(t.turns(), [0]); assert.deepEqual(t.state.coins, [203, 199, 198]); assert.ok(t.view(1).zones.find((z) => z.id === 'hand0').cards.every((c) => c.face === null));
  assert.deepEqual(ids(t, 0), ['weiter', 'zeigen']); t.act(0, 'zeigen'); assert.ok(t.view(1).zones.find((z) => z.id === 'hand0').cards.every((c) => c.face)); assert.deepEqual(ids(t, 0), ['weiter']); t.act(0, 'weiter'); assert.equal(t.state.blatt, 2);
});

test('Aufdecken: Der letzte Angreifer zeigt zuerst, sonst der Erste links vom Geber', () => {
  const t = rig(newTable(3), ['S9 S8', 'HA DK', 'C7 D2'], 'DA H4 C6 S3 CT'); run(t, 'mit mit schieben'); flow(t); run(t, 'schieben rauf:4 mit mit'); flow(t); run(t, 'schieben schieben schieben'); flow(t); run(t, 'schieben schieben rauf:6 mit mit'); assert.equal(t.state.phase, 'zeigen'); assert.deepEqual(t.state.queue, [0, 1, 2]);
  assert.equal(t.view(1).prompt.de, 'Aufdecken! {s0} zeigt zuerst.'); t.runAuto(); assert.equal(t.view(1).prompt.de, '{s0} deckt auf. Höchste Karte: Ass'); assert.equal(t.view(0).prompt.de, 'Du deckst auf. Höchste Karte: Ass'); flow(t, 'fertig'); assert.deepEqual(t.state.pots[0].winners, [1]);
  const u = rig(newTable(3), ['S9 S8', 'HA DK', 'C7 D2'], 'DA H4 C6 S3 CT'); run(u, 'mit mit schieben'); for (let k = 0; k < 3; k++) { flow(u); run(u, 'schieben schieben schieben'); } assert.deepEqual(u.state.queue, [1, 2, 0]);
});

test('Was beim Aufdecken zählt, ist kräftig, der Rest blass, und an jedem Sitz steht die Kombination', () => {
  const t = rig(newTable(3), ['HQ H8', 'HA DK', 'C7 D2'], 'DQ S8 C5 S3 CT'); run(t, 'mit mit schieben'); for (let k = 0; k < 3; k++) { flow(t); run(t, 'schieben schieben schieben'); } flow(t);
  const v = t.view(1); const bright = (id) => v.zones.find((z) => z.id === id).cards.filter((c) => !c.dim).map((c) => c.face); assert.deepEqual(bright('tisch').sort(), ['CT', 'DQ', 'S8']); assert.deepEqual(bright('hand0').sort(), ['H8', 'HQ']); assert.deepEqual(bright('hand2'), ['C7']);
  assert.match(JSON.stringify(v.seats[0].badges), /2 Paare/); assert.equal(v.prompt.de, '{s0} gewinnt 6 mit zwei Paaren'); assert.equal(t.view(0).prompt.de, 'Du gewinnst 6 mit zwei Paaren!'); assert.equal(v.facts[0].value.de, 'Höchste Karte: Ass');
});

/* ------------------------------------------------------------------ */
/* Hausregeln                                                           */
/* ------------------------------------------------------------------ */
test('Hausregel Topf-Limit: höchstens so viel dazu, wie nach dem Mitgehen im Topf liegt', () => {
  const t = newTable(3, { limit: 'topf' }); assert.equal(Math.max(...raises(t, 0)), 7, '2 mitgehen, dann liegen 5 im Topf'); run(t, 'rauf:7'); assert.equal(Math.max(...raises(t, 1)), 7 + 10 + 6);
  assert.equal(t.legal(1).at(-1).mark.de, 'Topf');
});

test('Hausregel festes Limit: eine Höhe je Setzrunde, doppelt ab dem Turn, höchstens drei Erhöhungen', () => {
  const t = newTable(3, { limit: 'fest' }); assert.deepEqual(raises(t, 0), [4]); run(t, 'rauf:4 rauf:6 rauf:8'); assert.deepEqual(ids(t, 0), ['raus', 'mit']); run(t, 'mit mit'); flow(t);
  assert.deepEqual(raises(t, 1), [2]); run(t, 'rauf:2 rauf:4 rauf:6 rauf:8 mit mit'); flow(t); assert.deepEqual(raises(t, 1), [4]); run(t, 'rauf:4'); assert.deepEqual(raises(t, 2), [8]);
});

test('Hausregel Ante: ein wenig von jedem, oder der Big Blind zahlt für alle', () => {
  const t = newTable(4, { ante: 'alle' }); assert.deepEqual(t.state.put, [1, 2, 3, 1]); assert.deepEqual(t.state.bet, [0, 1, 2, 0]); assert.equal(t.view(0).pot, 7);
  const u = newTable(4, { ante: 'bb' }); assert.deepEqual(u.state.put, [0, 1, 2, 0]); assert.equal(u.state.dead, 2); assert.equal(u.state.coins[2], 196); assert.equal(u.view(0).pot, 5); run(u, 'raus raus raus'); assert.deepEqual(u.state.delta, [0, -1, 1, 0]);
});

test('Hausregel Straddle: der Dritte setzt blind das Doppelte und ist zuletzt dran', () => {
  const t = newTable(4, { straddle: true }); assert.deepEqual(t.state.bet, [0, 1, 2, 4]); assert.deepEqual(t.turns(), [0]); assert.equal(Math.min(...raises(t, 0)), 8); run(t, 'mit mit mit'); assert.deepEqual(t.turns(), [3]); assert.equal(ids(t, 3)[0], 'schieben');
  assert.deepEqual(newTable(2, { straddle: true }).state.bet, [1, 2], 'zu zweit gibt es ihn nicht');
});

test('Hausregel Bomb Pot: alle zahlen, los geht es mit dem Flop', () => {
  const t = newTable(3, { bombe: 5 }); for (let n = 1; n < 5; n++) { assert.equal(t.state.bomb, false); run(t, 'raus raus'); next(t); }
  assert.equal(t.state.blatt, 5); assert.equal(t.state.bomb, true); assert.deepEqual(t.state.put, [4, 4, 4]); assert.deepEqual(t.turns(), []); flow(t); assert.equal(t.state.board.length, 3); assert.deepEqual(t.turns(), [(t.state.dealer + 1) % 3]); assert.equal(Math.min(...raises(t, t.turns()[0])), 2);
});

test('Hausregel Sieben-Zwei: Wer damit gewinnt, zeigt sie und bekommt von jedem einen Big Blind', () => {
  const t = rig(newTable(4, { siebenzwei: true }), ['C7 D2', 'S9 S8', 'HA DK', 'H4 H5'], '', [200, 200, 200, 200]); run(t, 'raus rauf:6 raus raus'); assert.deepEqual(t.state.delta, [3 + 6, -3, -4, -2]); assert.ok(t.state.open[0]); assert.match(t.view(1).tip.de, /Sieben und Zwei/);
  const u = rig(newTable(4), ['C7 D2', 'S9 S8', 'HA DK', 'H4 H5']); run(u, 'raus rauf:6 raus raus'); assert.equal(u.state.delta[0], 3); assert.ok(!u.state.open[0]);
});

test('Hausregel Blätter zeigen: Wer schon geschlagen ist, legt verdeckt weg', () => {
  const scene = (options) => { const t = rig(newTable(3, options), ['S9 S8', 'HA DK', 'C7 D2'], 'DA H4 C6 S3 CT'); run(t, 'mit mit schieben'); for (let k = 0; k < 3; k++) { flow(t); run(t, 'schieben schieben schieben'); } flow(t); return t; };
  const t = scene({ zeigen: 'besser' }); assert.deepEqual(t.state.open, [false, true, false]); assert.deepEqual(t.view(1).zones.find((z) => z.id === 'hand2').cards, []); assert.deepEqual(scene({}).state.open, [true, true, true]);
});

test('Hausregel Rest zeigen: Nach einem frühen Ende liegen die übrigen Karten blass da', () => {
  const t = rig(newTable(3, { rest: true }), ['S9 S8', 'HA DK', 'C7 D2'], 'DA H4 C6 S3 CT'); run(t, 'mit mit schieben'); flow(t); run(t, 'rauf:4 raus raus'); const z = t.view(0).zones.find((x) => x.id === 'tisch').cards; assert.deepEqual(z.map((c) => [c.face, !!c.dim]), [['DA', false], ['H4', false], ['C6', false], ['S3', true], ['CT', true]]);
});

test('Hausregel Nachkaufen: einmal zurück ins Spiel, am Ende zählt es als Minus', () => {
  const t = rig(newTable(3, { nachkauf: 1 }), ['SA SK', 'C7 D2', 'HQ HJ'], 'SQ SJ ST D3 D4', [200, 200, 50]); t.state.start = 200; run(t, 'rauf:50 raus mit'); flow(t); assert.deepEqual(t.turns(), [0, 2], 'wer ausgestiegen war, muss nichts bestätigen');
  assert.deepEqual(ids(t, 2), ['kaufen', 'gehen']); assert.match(t.view(2).prompt.de, /nachkaufen/); t.act(2, 'kaufen'); t.act(0, 'weiter'); assert.equal(t.state.blatt, 2); assert.equal(t.state.in[2], true); assert.equal(t.state.bought[2], 1);
  const u = rig(newTable(2, { nachkauf: 1 }), ['SA SK', 'HQ HJ'], 'SQ SJ ST D3 D4'); run(u, 'rauf:200 mit'); flow(u); u.act(1, 'gehen'); u.act(0, 'weiter'); assert.ok(u.over); assert.deepEqual(u.result.points, [200, -200]); assert.equal(u.result.title.de, '{s0} hat alle Münzen');
});

/* ------------------------------------------------------------------ */
/* Ende, Ansicht, Hilfen                                                */
/* ------------------------------------------------------------------ */
test('Die Partie endet nach der eingestellten Zahl Blätter. Punkte sind Münzen minus Startguthaben', () => {
  const t = newTable(3, { blaetter: 20 }); play(t, (x, s) => (ids(x, s).includes('raus') ? 'raus' : ids(x, s)[0])); assert.equal(t.state.blatt, 20); assert.deepEqual(t.result.points, t.state.coins.map((c) => c - 200)); assert.equal(kit.sum(t.result.points), 0); assert.ok(t.over);
  assert.deepEqual(t.result.winners, t.result.points.map((p, i) => (p > 0 ? i : -1)).filter((i) => i >= 0));
});

test('Wer ausgestiegen oder pleite ist, kann vorspulen', () => {
  const t = newTable(4); assert.equal(t.view(3).idle, false); run(t, 'raus'); assert.equal(t.view(3).idle, true); assert.equal(t.view(0).idle, false); run(t, 'mit mit schieben'); assert.equal(t.view(3).idle, true);
  const u = rig(newTable(3), ['SA SK', 'C7 D2', 'HQ HJ'], 'SQ SJ ST D3 D4', [200, 200, 50]); run(u, 'rauf:50 raus mit'); flow(u); assert.equal(u.view(2).idle, true); next(u); assert.equal(u.view(2).idle, true); assert.deepEqual(u.view(2).seats[2].badges[0].text.de, 'pleite');
});

test('Einsteigerhilfe zählt richtig: Karten, die helfen, Preis und Topf', () => {
  const t = rig(newTable(3), ['S9 S7', 'HK DT', 'H5 D5'], 'SK S4 D2 HJ C3'); run(t, 'mit mit schieben'); flow(t); run(t, 'rauf:2 raus'); assert.equal(t.view(0).tip.de, '9 von 47 Karten helfen dir noch, zum Flush. 2 für einen Topf von 8: Das lohnt sich, wenn du jedes fünfte Mal gewinnst.');
  assert.equal(t.view(0).facts[0].value.de, 'Höchste Karte: König'); assert.match(t.view(0).prompt.de, /\{s1\} setzt\. Mitgehen kostet 2\./); assert.equal(t.view(1).tip, null, 'nur wer dran ist, bekommt einen Tipp');
  const u = rig(newTable(2), ['SQ CJ', 'HK D6'], 'DT C9 H2 S4 C3'); run(u, 'mit schieben'); flow(u); run(u, 'schieben'); assert.match(u.view(0).tip.de, /^14 von 47 Karten helfen dir noch, am besten zur Straße\./, 'acht für die Straße, sechs für ein hohes Paar');
  const w = rig(newTable(2), ['SA CA', 'HK DT'], 'DA C9 H2 S4 C3'); run(w, 'mit schieben'); flow(w); run(w, 'schieben'); assert.match(w.view(0).tip.de, /Kaum ein Blatt schlägt dich gerade/);
  const x = rig(newTable(2), ['S8 C6', 'HK DT'], 'DQ CQ HQ S4 C3'); run(x, 'mit schieben'); flow(x); run(x, 'schieben'); assert.match(x.view(0).tip.de, /liegt offen auf dem Tisch/);
});

test('All-in vor dem River: Die Blätter liegen offen, die Prozente stimmen', () => {
  const t = rig(newTable(2), ['SA CA', 'HK DK'], 'S9 S4 D2 HJ C3'); run(t, 'rauf:200 mit'); assert.equal(t.state.phase, 'auf'); assert.ok(t.view(0).zones[1].cards.every((c) => c.face === null)); t.runAuto(); assert.ok(t.view(0).zones[1].cards.every((c) => c.face));
  assert.ok(Math.abs(t.state.odds[0] - 82) <= 2, `Asse gegen Könige: ${t.state.odds}`); t.runAuto(); t.runAuto(); assert.deepEqual(t.state.odds, [95, 5], 'nach dem Turn helfen nur noch zwei von 44 Karten'); flow(t); assert.deepEqual(t.state.coins, [400, 0]);
});

test('Zufällige Partien mit allen Hausregeln: Münzen bleiben erhalten, nichts wird verraten, alles endet', () => {
  const rng = makeRng(21);
  for (let k = 0; k < 90; k++) {
    const options = {}; for (const o of manifest.options) options[o.id] = o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value; const players = 2 + k % 7; const t = newTable(players, cleanOptions(manifest, options), { seed: k + 1, dealer: k % players }); const bold = k % 3; let step = 0;
    play(t, (x, s) => { const l = x.legal(s).filter((a) => a.id !== 'gehen'); const few = l.filter((a) => !a.scale); return rng.pick(bold === 0 || !few.length || rng() < 0.1 * bold ? l : few).id; }, (x) => {
      assert.equal(worth(x), players * x.state.start + kit.sum(x.state.bought) * x.state.start); assert.ok(x.state.coins.every((c) => Number.isInteger(c) && c >= 0)); step += 1; if (step % 23) return;
      const all = [...x.state.hands.flat(), ...x.state.board, ...x.state.rest, ...x.state.stock]; assert.equal(new Set(all).size, 52);
      for (let s = -1; s < players; s++) {
        const other = game.determinize(clone(x.state), s, rng); assert.deepEqual(game.view(other, s), game.view(x.state, s)); if (s >= 0) assert.deepEqual(game.legal(other, s), game.legal(x.state, s));
        const v = x.view(s); x.state.hands.forEach((h, i) => { if (i !== s && !x.state.open[i]) for (const c of h) assert.ok(!JSON.stringify(v).includes(c), 'fremde Karte sichtbar'); });
      }
    });
    assert.equal(kit.sum(t.result.points), 0);
  }
});

/* ------------------------------------------------------------------ */
/* KI                                                                   */
/* ------------------------------------------------------------------ */
test('KI: alle Stufen spielen jede Hausregel zu Ende, schnell genug und mit gültigen Zügen', () => {
  const rng = makeRng(5); const warn = console.warn; const trouble = []; console.warn = (...a) => trouble.push(a.map(String).join(' ')); let slowest = 0;
  try {
    for (let k = 0; k < 14; k++) {
      const options = { blaetter: 20 }; for (const o of manifest.options) if (o.id !== 'blaetter') options[o.id] = o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value; const players = 2 + k % 7;
      play(newTable(players, cleanOptions(manifest, options), { seed: 40 + k }), (t, s) => { const at = performance.now(); const id = think(t, s, brain, 1 + (s + k) % 3, rng); slowest = Math.max(slowest, performance.now() - at); return id; });
    }
  } finally { console.warn = warn; }
  assert.deepEqual(trouble, []); assert.ok(slowest < 600, `${slowest.toFixed(0)} ms`);
});

test('KI: gleiche Lage, gleicher Zug, und verdeckte Karten spielen keine Rolle', () => {
  const rng = makeRng(8); const fresh = makeBrain(kit); let n = 0;
  for (let k = 0; k < 4; k++) play(newTable(4, { blaetter: 20 }, { seed: 70 + k }), (t, s) => {
    const level = 1 + (s + k) % 3; const id = think(t, s, brain, level, rng);
    if (t.state.phase === 'setzen' && rng() < 0.3) { const other = Object.assign(Object.create(Table.prototype), t, { state: game.determinize(clone(t.state), s, rng) }); assert.equal(think(other, s, fresh, level, makeRng(999)), id); n += 1; }
    return id;
  });
  assert.ok(n > 60);
});

test('KI: starke Blätter werden nie weggeworfen, schwache nicht teuer bezahlt', () => {
  for (const level of [1, 2, 3]) {
    const t = rig(newTable(2), ['SA CA', 'HK DK'], 'DA HA C9 D2 C3'); run(t, 'mit schieben'); flow(t); run(t, 'rauf:198'); assert.equal(think(t, 0, brain, level), 'mit', `Stufe ${level} mit Vierling`);
    const u = rig(newTable(2), ['H7 C2', 'HK DK'], 'DA SK S9 D5 C3'); run(u, 'mit schieben'); flow(u); run(u, 'rauf:198'); assert.equal(think(u, 0, brain, level), 'raus', `Stufe ${level} ohne alles`);
  }
});

test('KI: Stufe 3 gewinnt deutlich gegen Stufe 1', () => {
  let points = 0; const rng = makeRng(4); for (let k = 0; k < 24; k++) { const t = newTable(3, { blaetter: 20, steigen: 0 }, { seed: 300 + (k / 3 | 0) }); const strong = k % 3; play(t, (x, s) => think(x, s, brain, s === strong ? 3 : 1, rng)); points += t.result.points[strong]; } assert.ok(points > 0, `${points}`);
});

test('Tipp-Knopf: Zu jedem Zug der KI gibt es eine Begründung in beiden Sprachen', () => {
  const rng = makeRng(6); let n = 0; for (let k = 0; k < 4; k++) play(newTable(5, { blaetter: 20 }, { seed: 90 + k }), (t, s) => { const id = think(t, s, brain, 3, rng); if (t.state.phase === 'setzen') { const why = game.explain(clone(t.state), s, id); assert.ok(why?.de && why.en, id); assert.ok(!/undefined|NaN/.test(why.de + why.en)); n += 1; } return id; }); assert.ok(n > 200);
});
