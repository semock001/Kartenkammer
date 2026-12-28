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
const worth = (t) => kit.sum(t.state.coins) + kit.sum(t.state.heads || []) + (['fertig', 'still', 'ende'].includes(t.state.phase) ? 0 : kit.sum(t.state.put) + t.state.dead - kit.sum(t.state.pots.slice(0, t.state.at), (p) => p.n));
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
    assert.ok(words >= 350 && words <= 1000, `${file}: ${words} Wörter`); assert.match(text, lang === 'de' ? /Spielmünzen, die keinen Wert haben/ : /toy coins that have no value/); assert.match(text, lang === 'de' ? /## Hausregeln/ : /## House rules/);
    assert.ok(!/[–—]| - |\||\]\(/.test(text), `${file}: nur Absätze, Überschriften, Listen und Fettdruck`);
  }
  for (const o of manifest.options) { assert.ok(o.label.de.length <= 40, o.id); assert.ok(o.help.de && o.help.en && (o.group || o.main), o.id); }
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
  const t = newTable(2, { steigen: 5 }); for (let n = 1; n < 5; n++) { run(t, 'raus'); next(t); } run(t, 'raus'); flow(t); const said = t.act(t.turns()[0], 'weiter').find((e) => /Blinds jetzt/.test(e.text?.de)); assert.equal(said.type, 'bonus', 'eine Sprechblase am eigenen Platz zeigt der Tisch nicht');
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
  for (let k = 0; k < 42; k++) {
    const options = { guthaben: rng.pick([100, 200, 500]), limit: rng.pick(['ohne', 'topf']), blaetter: 0 }; const t = newTable(2 + k % 7, options, { seed: k });
    play(t, (x, s) => rng.pick(x.legal(s).filter((a) => !a.scale || rng() < 0.05).concat(x.legal(s)[0])).id, (x) => {
      const s = x.turns()[0]; if (x.auto() || s === undefined) return; const all = x.legal(s).filter((a) => a.id.startsWith('rauf:')); if (!all.length) return; seen += 1; most = Math.max(most, all.length);
      if (all.length === 1) { assert.equal(all[0].scale, undefined); return; }
      assert.ok(all.every((a, i) => a.scale && Number.isInteger(a.value) && (!i || a.value > all[i - 1].value))); assert.equal(all.filter((a) => a.start).length, 1); assert.ok(all.at(-1).mark); assert.ok(all.filter((a) => a.mark).length <= 3);
    });
  }
  assert.ok(seen > 2000 && most <= 40, `${most} Stufen`);
});

test('Schieber: runde Beträge sind dabei, und mit wenigen Münzen fängt er unten an', () => {
  const t = newTable(3); const list = raises(t, 0); for (const n of [20, 25, 50, 100, 150]) assert.ok(list.includes(n), String(n)); assert.ok(!list.includes(24) && !list.includes(26));
  const u = rig(newTable(2), ['SA SK', 'C7 D2'], 'H3 H8 D9', [30, 200]); run(u, 'rauf:14 mit'); flow(u); run(u, 'schieben'); const steps = u.legal(0).filter((a) => a.scale); assert.equal(steps.at(-1).value, 16); assert.equal(steps.find((a) => a.start).value, Math.min(...steps.map((a) => a.value)));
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
  const t = rig(newTable(3), ['C7 D2', 'S9 S8', 'HA DK']); const said = []; run(t, 'rauf:20 raus'); said.push(...t.act(2, 'raus')); assert.equal(said.find((e) => e.type === 'bonus').text.de, '+5, 18 zurück');
  assert.equal(t.state.phase, 'ruhe'); assert.equal(t.view(0).prompt.de, 'Alle anderen sind raus. Du gewinnst 5, 18 kommen zurück.'); assert.equal(t.view(1).idle, false, 'das Ergebnis steht im normalen Tempo da'); flow(t); assert.equal(t.state.phase, 'still'); assert.deepEqual(t.turns(), [0]); assert.deepEqual(t.state.coins, [203, 199, 198]); assert.ok(t.view(1).zones.find((z) => z.id === 'hand0').cards.every((c) => c.face === null));
  assert.deepEqual(ids(t, 0), ['weiter', 'zeigen']); t.act(0, 'zeigen'); assert.ok(t.view(1).zones.find((z) => z.id === 'hand0').cards.every((c) => c.face)); assert.deepEqual(ids(t, 0), ['weiter']); t.act(0, 'weiter'); assert.equal(t.state.blatt, 2);
});

test('Aufdecken: Der letzte Angreifer zeigt zuerst, sonst der Erste links vom Geber', () => {
  const t = rig(newTable(3), ['S9 S8', 'HA DK', 'C7 D2'], 'DA H4 C6 S3 CT'); run(t, 'mit mit schieben'); flow(t); run(t, 'schieben rauf:4 mit mit'); flow(t); run(t, 'schieben schieben schieben'); flow(t); run(t, 'schieben schieben rauf:6 mit mit'); assert.equal(t.state.phase, 'zeigen'); assert.deepEqual(t.state.queue, [0, 1, 2]);
  assert.equal(t.view(1).prompt.de, 'Aufdecken! {s0} zeigt zuerst.'); t.runAuto(); assert.equal(t.view(1).prompt.de, '{s0} deckt auf. Höchste Karte: Ass'); assert.equal(t.view(0).prompt.de, 'Du deckst auf. Höchste Karte: Ass'); flow(t, 'fertig'); assert.deepEqual(t.state.pots[0].winners, [1]);
  const u = rig(newTable(3), ['S9 S8', 'HA DK', 'C7 D2'], 'DA H4 C6 S3 CT'); run(u, 'mit mit schieben'); for (let k = 0; k < 3; k++) { flow(u); run(u, 'schieben schieben schieben'); } assert.deepEqual(u.state.queue, [1, 2, 0]);
});

test('Mehrere Töpfe: Nebentöpfe sind nummeriert, der Schlusssatz nennt die Summe, und die zählt auch als größter Topf', () => {
  const t = rig(newTable(4), ['HQ DQ', 'C9 D9', 'SA SK', 'H7 D2'], 'SQ SJ ST D4 C3', [90, 150, 40, 200]);   // Sitz 2 hat wenig und das beste Blatt, Sitz 0 bekommt nichts vom Haupttopf
  run(t, 'mit rauf:90 rauf:150 mit mit'); flow(t, 'zahlen'); assert.deepEqual(t.state.pots.map((p) => p.n), [160, 150, 120]); t.runAuto(); assert.equal(t.view(2).prompt.de, 'Haupttopf: Du gewinnst 160 mit einem Royal Flush!');
  t.runAuto(); assert.equal(t.view(2).prompt.de, '1. Nebentopf: {s0} gewinnt 150 mit einem Drilling'); t.runAuto(); assert.equal(t.view(2).prompt.de, '2. Nebentopf: {s1} gewinnt 120 mit einem Paar'); flow(t);
  assert.equal(t.view(2).prompt.de, 'Du bekommst 160, {s0} 150, {s1} 120'); assert.equal(t.view(3).prompt.de, 'Du bist pleite. {s2} bekommt 160, {s0} 150, {s1} 120'.replace('Du bist pleite. ', t.state.coins[3] ? '' : 'Du bist pleite. '));
  assert.deepEqual([t.state.top.n, t.state.top.seats, t.state.top.v], [430, [2, 0, 1], null]);
  const u = rig(newTable(3), ['SA SK', 'HQ DQ', 'C9 D9'], 'SQ SJ ST D4 C3', [200, 40, 90]); run(u, 'rauf:20 rauf:40 rauf:90 mit'); flow(u); assert.equal(u.view(0).prompt.de, 'Du bekommst 220 aus zwei Töpfen'); assert.equal(u.view(1).prompt.en, 'You are broke. {s0} gets 220 from two pots'); assert.equal(u.state.top.n, 220);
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
  assert.equal(newTable(4, { straddle: true }).view(0).seats[3].badges[0].text.de || newTable(4, { straddle: true }).view(0).seats[3].badges[0].text, 'Straddle'); assert.equal(newTable(6, { straddle: true }).view(0).seats[3].badges[0].text, 'STR');
  assert.deepEqual(newTable(2, { straddle: true }).state.bet, [1, 2], 'zu zweit gibt es ihn nicht');
});

test('Hausregel Bomb Pot: alle zahlen, los geht es mit dem Flop', () => {
  const t = newTable(3, { bombe: 5 }); for (let n = 1; n < 5; n++) { assert.equal(t.state.bomb, false); run(t, 'raus raus'); next(t); }
  assert.equal(t.state.blatt, 5); assert.equal(t.state.bomb, true); assert.deepEqual(t.state.put, [4, 4, 4]); assert.deepEqual(t.turns(), []); flow(t); assert.equal(t.state.board.length, 3); assert.deepEqual(t.turns(), [(t.state.dealer + 1) % 3]); assert.equal(Math.min(...raises(t, t.turns()[0])), 2);
});

test('Hausregel Sieben-Zwei: Wer damit gewinnt, zeigt sie und bekommt von jedem einen Big Blind', () => {
  const t = rig(newTable(4, { siebenzwei: true }), ['C7 D2', 'S9 S8', 'HA DK', 'H4 H5'], '', [200, 200, 200, 200]); run(t, 'raus rauf:6 raus raus'); flow(t); assert.deepEqual(t.state.delta, [3 + 6, -3, -4, -2]); assert.ok(t.state.open[0]); assert.match(t.view(1).tip.de, /Sieben und Zwei/);
  const u = rig(newTable(4), ['C7 D2', 'S9 S8', 'HA DK', 'H4 H5']); run(u, 'raus rauf:6 raus raus'); flow(u); assert.equal(u.state.delta[0], 3); assert.ok(!u.state.open[0]);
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
  const u = rig(newTable(2, { nachkauf: 1 }), ['SA SK', 'HQ HJ'], 'SQ SJ ST D3 D4'); run(u, 'rauf:200 mit'); flow(u); u.act(1, 'gehen'); u.act(0, 'weiter'); assert.ok(u.over); assert.deepEqual(u.result.points, [200, -200]); assert.equal(u.result.title.de, 'Alle Münzen: {s0}');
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
  const u = rig(newTable(3), ['SA SK', 'C7 D2', 'HQ HJ'], 'SQ SJ ST D3 D4', [200, 200, 50]); run(u, 'rauf:50 raus mit'); flow(u);
  assert.equal(u.view(2).idle, false, 'erst einmal anhalten'); assert.deepEqual(u.turns(), [0, 2]); assert.deepEqual(u.legal(2).map((a) => a.label.de), ['Zuschauen']); assert.equal(u.view(2).prompt.de, 'Du bist pleite. {s0} bekommt 101'); u.act(0, 'weiter'); assert.equal(u.state.blatt, 1, 'ohne Bestätigung geht es nicht weiter');
  u.act(2, 'weiter'); assert.equal(u.state.blatt, 2); assert.equal(u.view(2).idle, 'over'); assert.deepEqual(u.view(2).seats[2].badges[0].text.de, 'pleite');
  const w = rig(newTable(2), ['SA SK', 'HQ HJ'], 'SQ SJ ST D3 D4'); run(w, 'rauf:200 mit'); flow(w); assert.deepEqual(w.legal(1).map((a) => a.label.de), ['Weiter'], 'nach dem letzten Blatt gibt es nichts mehr zuzuschauen');
});

test('Einsteigerhilfe zählt richtig: Karten, die helfen, Preis und Topf', () => {
  const t = rig(newTable(3), ['S9 S7', 'HK DT', 'H5 D5'], 'SK S4 D2 HJ C3'); run(t, 'mit mit schieben'); flow(t); run(t, 'rauf:2 raus'); assert.equal(t.view(0).tip.de, '9 von 47 Karten (19 %) bringen dir noch einen Flush. 2 für einen Topf von 8: Das lohnt sich ab 20 % Gewinnchance.');
  assert.equal(t.view(0).facts[0].value.de, 'noch nichts, König hoch'); assert.match(t.view(0).prompt.de, /\{s1\} setzt\. Mitgehen kostet 2\./); assert.equal(t.view(1).tip, null, 'nur wer dran ist, bekommt einen Tipp');
  const u = rig(newTable(2), ['SQ CJ', 'HK D6'], 'DT C9 H2 S4 C3'); run(u, 'mit schieben'); flow(u); run(u, 'schieben'); assert.match(u.view(0).tip.de, /^14 von 47 Karten \(30 %\) helfen dir noch, meist zur Straße\./, 'acht für die Straße, sechs für ein hohes Paar');
  const five = rig(newTable(2), ['S9 H8', 'HK D6'], 'D9 C5 H2 S4 C3'); run(five, 'mit schieben'); flow(five); run(five, 'schieben'); assert.equal(game.view(five.state, 0).tip.de.includes('am besten'), false);
  const dear = rig(newTable(2), ['C6 H6', 'HK DT'], 'DA C9 H2 S4 C3', [200, 200]); run(dear, 'mit schieben'); flow(dear); dear.state.dead = 85; run(dear, 'rauf:103'); assert.match(dear.view(0).tip.de, /103 für einen Topf von 192: Das lohnt sich ab 35 % Gewinnchance\./);
  const w = rig(newTable(2), ['SA CA', 'HK DT'], 'DA C9 H2 S4 C3'); run(w, 'mit schieben'); flow(w); run(w, 'schieben'); assert.match(w.view(0).tip.de, /Kaum ein Blatt schlägt dich gerade/);
  const x = rig(newTable(2), ['S8 C6', 'HK DT'], 'DQ CQ HQ S4 C3'); run(x, 'mit schieben'); flow(x); run(x, 'schieben'); assert.match(x.view(0).tip.de, /liegt offen auf dem Tisch/);
});

test('Einsteigerhilfe vor dem Flop kennt Spielerzahl, Preis und ob man noch erhöhen darf', () => {
  const tip = (players, hands, moves, coins) => { const t = rig(newTable(players), hands, '', coins); run(t, moves); return t.view(t.turns()[0]).tip.de; };
  assert.match(tip(2, ['SA D6', 'C7 D2'], ''), /^Zu zweit ist das ein guter Anfang/); assert.match(tip(5, ['', '', '', 'S8 D3', ''], ''), /schwacher Anfang/); assert.match(tip(5, ['', '', '', 'SA DA', ''], ''), /sehr starker Anfang\. Erhöhe/);
  const shove = tip(2, ['H9 H8', 'SA DA'], 'rauf:200'); assert.match(shove, /Geh mit: Du gewinnst etwa \d\d % der Fälle, und 50 % reichen/); assert.ok(!/rhöhe/.test(shove)); assert.match(tip(3, ['H9 H8', 'S7 D2', 'SK DQ'], 'rauf:200'), /Steig lieber aus/);
});

test('All-in vor dem River: Die Blätter liegen offen, die Prozente stimmen', () => {
  const t = rig(newTable(2), ['SA CA', 'HK DK'], 'S9 S4 D2 HJ C3'); run(t, 'rauf:200 mit'); assert.equal(t.state.phase, 'auf'); assert.ok(t.view(0).zones[1].cards.every((c) => c.face === null)); t.runAuto(); assert.ok(t.view(0).zones[1].cards.every((c) => c.face));
  assert.ok(Math.abs(t.state.odds[0] - 82) <= 2, `Asse gegen Könige: ${t.state.odds}`); t.runAuto(); t.runAuto(); assert.deepEqual(t.state.odds, [95, 5], 'nach dem Turn helfen nur noch zwei von 44 Karten'); flow(t); assert.deepEqual(t.state.coins, [400, 0]);
});

test('Zufällige Partien mit allen Hausregeln: Münzen bleiben erhalten, nichts wird verraten, alles endet', () => {
  const rng = makeRng(21);
  for (let k = 0; k < 42; k++) {
    const options = {}; for (const o of manifest.options) options[o.id] = o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value; if (k % 2) options.art = 'holdem'; const players = 2 + k % 7; const t = newTable(players, cleanOptions(manifest, options), { seed: k + 1, dealer: k % players }); const bold = k % 3; let step = 0;
    play(t, (x, s) => { const l = x.legal(s).filter((a) => a.id !== 'gehen'); const few = l.filter((a) => !a.scale); return rng.pick(bold === 0 || !few.length || rng() < 0.1 * bold ? l : few).id; }, (x) => {
      assert.equal(worth(x), players * x.state.start + kit.sum(x.state.bought) * x.state.start); assert.ok(x.state.coins.every((c) => Number.isInteger(c) && c >= 0)); step += 1; if (step % 47) return;
      if (x.state.phase === 'wahl') return; const all = [...x.state.hands.flat(), ...new Set((x.state.boards || [x.state.board]).flat()), ...x.state.rest, ...x.state.stock, ...x.state.thrown.flat()]; assert.equal(all.length, game.poker.deckOf({ ...x.state, in: x.state.hands.map((h, i) => x.state.in[i]) }).length); assert.equal(new Set(all).size, all.length);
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
      const options = { blaetter: 20 }; for (const o of manifest.options) if (o.id !== 'blaetter') options[o.id] = o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value; Object.assign(options, { art: 'holdem', joker: 0, tief: 'nein' }); const players = 2 + k % 7;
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
  for (const level of [1, 2, 3, 4]) {
    const t = rig(newTable(2), ['SA CA', 'HK DK'], 'DA HA C9 D2 C3'); run(t, 'mit schieben'); flow(t); run(t, 'rauf:198'); assert.equal(think(t, 0, brain, level), 'mit', `Stufe ${level} mit Vierling`);
    const u = rig(newTable(2), ['H7 C2', 'HK DK'], 'DA SK S9 D5 C3'); run(u, 'mit schieben'); flow(u); run(u, 'rauf:198'); assert.equal(think(u, 0, brain, level), 'raus', `Stufe ${level} ohne alles`);
  }
});

test('KI: Kein Kopf wirft Spitzenblätter gegen ein All-in weg', () => {
  for (const level of [1, 2, 3, 4]) for (let seed = 1; seed <= 40; seed++) {
    for (const own of ['SA DA', 'SK DK']) { const t = rig(newTable(5, {}, { seed }), ['', '', '', 'H9 H8', own]); run(t, 'rauf:200'); assert.equal(think(t, 4, brain, level), 'mit', `Stufe ${level}: ${own}`); }
    for (const [own, board] of [['S8 D8', 'H8 CK D3'], ['HA H6', 'HK H9 H2']]) { const t = rig(newTable(2, {}, { seed }), [own, 'C7 C5'], board); run(t, 'mit schieben'); flow(t); run(t, 'rauf:198'); assert.equal(think(t, 0, brain, level), 'mit', `Stufe ${level}: ${own} auf ${board}`); }
  }
});

test('KI: Stufe 2 blufft am River manchmal, Stufe 3 setzt nach dem Flop höchstens etwa einen Topf', () => {
  const rng = makeRng(12); let weak = 0; let bets = 0; let most = 0;
  for (let k = 0; k < 14; k++) play(newTable(4, {}, { seed: 500 + k }), (t, s) => {
    const level = 2 + s % 2; const id = think(t, s, brain, level, rng); const z = t.state;
    if (z.phase === 'setzen' && z.street && id.startsWith('rauf:')) { if (level === 3) most = Math.max(most, (Number(id.slice(5)) - z.level) / (kit.sum(z.put) + z.level - z.bet[s])); else if (z.street === 3 && !z.level) { bets += 1; if (value([...z.hands[s], ...z.board]) >>> 26 === 0) weak += 1; } }
    return id;
  });
  assert.ok(most <= 1.2, `${most.toFixed(2)} Töpfe`); assert.ok(weak >= 2 && weak < bets / 2, `${weak} von ${bets} ohne alles`);
});

test('KI: Stufe 3 gewinnt deutlich gegen Stufe 1', () => {
  let points = 0; const rng = makeRng(4); for (let k = 0; k < 24; k++) { const t = newTable(3, { blaetter: 20, steigen: 0 }, { seed: 300 + (k / 3 | 0) }); const strong = k % 3; play(t, (x, s) => think(x, s, brain, s === strong ? 3 : 1, rng)); points += t.result.points[strong]; } assert.ok(points > 0, `${points}`);
});

test('Profi: in jeder Spielweise erlaubt und in der Zeit, nach dem Flop keine Einsätze weit über dem Topf', () => {
  const rng = makeRng(27); const { warn } = console; const bad = []; console.warn = (...a) => bad.push(a.map(String).join(' ')); let slow = 0; let most = 0; const cpu = () => process.cpuUsage().user / 1000;   // eigene Rechenzeit: Was sonst noch läuft, zählt nicht
  try {
    for (const [k, art] of ['holdem', 'holdem', 'omaha', 'pineapple', 'kurz', 'royal', 'ziehen', 'reihum'].entries()) {
      const options = { blaetter: 20, art, ...(k ? { limit: rng.pick(['ohne', 'topf', 'fest']), tief: art === 'omaha' ? 'acht' : 'nein' } : {}) };
      play(newTable(2 + k % 4, cleanOptions(manifest, options), { seed: 640 + k }), (t, s) => { const at = cpu(); const id = think(t, s, brain, 4, rng, { ms: 15 }); slow = Math.max(slow, cpu() - at); const z = t.state; if (z.phase === 'setzen' && z.street && art === 'holdem' && id.startsWith('rauf:')) most = Math.max(most, (Number(id.slice(5)) - z.level) / (kit.sum(z.put) + z.dead + z.level - z.bet[s])); return id; });
    }
  } finally { console.warn = warn; } assert.deepEqual(bad, []); assert.ok(slow < 600, `${slow.toFixed(0)} ms`); assert.ok(most > 0 && most < 2.6, `${most.toFixed(2)} Töpfe`);
});

test('Profi: lockt mit den Nüssen, wirft Hoffnungsloses weg und zahlt am River nicht jeden Einsatz', () => {
  const pro = makeBrain(kit, { fix: 4 }); const rng = makeRng(3); const move = (t) => think(t, t.turns()[0], pro, 4, rng, { ms: 400 });
  const lost = rig(newTable(2), ['C7 S2', 'HK DK'], 'DA SK S9 D5 C3'); run(lost, 'mit schieben'); flow(lost); run(lost, 'rauf:60'); assert.equal(move(lost), 'raus', 'ohne alles gegen einen großen Einsatz');
  const nuts = rig(newTable(2), ['SA SK', 'HK DQ'], 'SQ SJ ST D5 C3'); run(nuts, 'mit schieben'); flow(nuts); run(nuts, 'rauf:30'); assert.notEqual(move(nuts), 'raus', 'Royal Flush');
});

test('Tipp-Knopf: Zu jedem Zug der KI gibt es eine Begründung in beiden Sprachen', () => {
  const rng = makeRng(6); let n = 0; for (let k = 0; k < 4; k++) play(newTable(5, { blaetter: 20 }, { seed: 90 + k }), (t, s) => { const id = think(t, s, brain, 3, rng); if (t.state.phase === 'setzen') { const why = game.explain(clone(t.state), s, id); assert.ok(why?.de && why.en, id); assert.ok(!/undefined|NaN/.test(why.de + why.en)); n += 1; } return id; }); assert.ok(n > 200);
});
