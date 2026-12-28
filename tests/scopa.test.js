/* Regeln von Scopa: Geben, Nehmen, Scopa, letzte Karte, Abrechnung mit Primiera, Spielarten, Hausregeln, Teams, KI, Lektionen. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, defaultOptions, checkLessons } from '../core/runtime.js';
import { runLesson } from '../tools/lektionen.mjs';
import makeGame from '../packs/games/scopa/game.js';
import makeBrain from '../packs/games/scopa/ai.js';

const read = (file) => JSON.parse(readFileSync(new URL(`../packs/games/scopa/${file}`, import.meta.url)));
const manifest = read('paket.json'); const game = makeGame(kit); const brain = makeBrain(kit); const deck = kit.buildDeck(manifest.deck);
const newTable = (players = 2, options = {}, seed = 1, more = {}) => new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, seed, dealer: players - 1, ...more });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.0`);
/** Lage bauen: Hände, Tisch, Haufen je Seite. stock: Karten im Stapel. */
function setup({ hands, table = '', piles, stock = '', options = {}, turn = 0, last = null, scope, sum }) {
  const t = newTable(hands.length, options); const s = t.state; Object.assign(s, { phase: 'spiel', hands: hands.map(ids), table: ids(table), stock: ids(stock), turn, last, pick: null, take: null, extra: s.extra.map(() => 0), open: s.open.map(() => false), mine: s.mine.map(() => 0) });
  s.piles = s.piles.map((_, i) => ids(piles?.[i] || '')); s.scope = scope || s.scope.map(() => 0); if (sum) s.sum = sum; return t;
}
const run = (t) => { while (t.auto()) t.runAuto(); return t; };
const act = (t, ...list) => { for (const id of list) { t.act(t.state.turn, id); run(t); } return t; };
const can = (t, seat = t.state.turn) => t.legal(seat).map((a) => a.id);
const all = (s) => [...s.hands.flat(), ...s.stock, ...s.table, ...s.piles.flat()];
const names = (list) => list.map((x) => x.map((c) => c.slice(0, 2)).join(' ')).sort();
const takes = (table, card, options = {}) => names(game.captures(ids(table), `${card}.0`, newTable(2, options).state.rules));
const line = (t, part) => t.result.lines.find((l) => l.label.de.includes(part));

test('Geben: 40 Karten, vier auf dem Tisch, drei für jeden, bei Scopone alle auf einmal', () => {
  for (const [art, n, each, lying] of [['scopa', 2, 3, 4], ['scopa', 3, 3, 4], ['scopa', 6, 3, 4], ['scopone', 2, 9, 4], ['scopone', 3, 12, 4], ['scopone', 4, 9, 4], ['scopone', 6, 6, 4], ['scientifico', 2, 10, 0], ['scientifico', 3, 13, 1], ['scientifico', 4, 10, 0], ['scientifico', 6, 6, 4]]) for (let seed = 1; seed < 6; seed++) {
    const { state: s } = newTable(n, { spielart: art }, seed); assert.equal(new Set(all(s)).size, 40); assert.deepEqual(s.hands.map((h) => h.length), Array(n).fill(each), `${art} ${n}`); assert.equal(s.table.length, lying); assert.equal(s.stock.length % (n * each), 0, 'der Stapel geht auf');
  }
  const t = newTable(2); for (let i = 0; i < 6; i++) { const s = t.state.turn; t.act(s, can(t).find((id) => id.startsWith('leg') || id.startsWith('wahl'))); while (t.state.pick) t.act(s, can(t).find((id) => id.startsWith('nimm') || id.startsWith('dazu'))); run(t); } assert.deepEqual(t.state.hands.map((h) => h.length), [3, 3]); assert.equal(t.state.stock.length, 24);
});

test('Drei Könige auf dem Tisch: Es wird neu gegeben, außer die Hausregel ist aus', () => {
  const kings = (o) => { let most = 0; for (let seed = 0; seed < 4000; seed++) most = Math.max(most, newTable(2, o, seed).state.table.filter((c) => c[1] === 'K').length); return most; }; assert.equal(kings({}), 2); assert.equal(kings({ koenige: false }), 3);
});

test('Nehmen: gleicher Wert geht vor, sonst jede passende Summe', () => {
  assert.deepEqual(takes('D7 S3 H4', 'C7'), ['D7']); assert.deepEqual(takes('D7 S3 H4', 'C7', { gleich: false }), ['D7', 'S3 H4']); assert.deepEqual(takes('S3 H4 C5 D2 HK', 'C7'), ['C5 D2', 'S3 H4']);
  assert.deepEqual(takes('SA H2 C5', 'SJ'), ['SA H2 C5'], 'Bube zählt 8'); assert.deepEqual(takes('H2 C7', 'DQ'), ['H2 C7'], 'Dame zählt 9'); assert.deepEqual(takes('H4 C6', 'DK'), ['H4 C6'], 'König zählt 10'); assert.deepEqual(takes('H4 C6', 'S7'), []);
  assert.deepEqual(takes('H3 C3', 'S3'), ['C3', 'H3']); assert.deepEqual(takes('HA C2 D2 S3 H4', 'S5'), ['C2 S3', 'D2 S3', 'HA C2 D2', 'HA H4']);
});

test('Eine Möglichkeit: Antippen genügt. Mehrere: Knöpfe oder Karten in der Mitte', () => {
  let t = setup({ hands: ['C7 S2', 'HK HQ'], table: 'S3 H4 DK' }); assert.deepEqual(can(t), ['leg:C7.0', 'leg:S2.0']); t.act(0, 'leg:C7.0'); assert.equal(t.state.phase, 'holen'); assert.equal(t.view(0).prompt.de, 'Du nimmst 3 und 4 mit der 7'); run(t); assert.deepEqual(t.state.table, ['DK.0']); assert.deepEqual(t.state.piles[0].sort(), ids('C7 H4 S3')); assert.equal(t.view(1).lastTrick.winner, 0);
  t = setup({ hands: ['C7 S2', 'HK HQ'], table: 'D3 S3 H4 C5 D2' }); t.act(0, 'wahl:C7.0'); assert.ok(['nimm:D3+H4', 'nimm:S3+H4', 'nimm:C5+D2'].every((id) => can(t).includes(id))); assert.deepEqual(t.legal(0).find((a) => a.id === 'nimm:D3+H4').label, { de: 'Karo-3 + 4', en: '3 of diamonds + 4' });
  t.act(0, 'dazu:H4.0'); assert.deepEqual(can(t).filter((id) => /nimm|dazu/.test(id)).sort(), ['dazu:D3.0', 'dazu:H4.0', 'dazu:S3.0', 'nimm:D3+H4', 'nimm:S3+H4']); t.act(0, 'dazu:D3.0'); run(t); assert.deepEqual(t.state.table.sort(), ids('C5 D2 S3'), 'passt nur noch eins, wird gleich genommen');
  t = setup({ hands: ['C7 S2', 'HK HQ'], table: 'S3 H4 C5 D2' }); t.act(0, 'wahl:C7.0'); t.act(0, 'wahl:C7.0'); assert.equal(t.state.pick, null, 'noch einmal antippen wählt ab'); t.act(0, 'wahl:C7.0'); act(t, 'leg:S2.0'); assert.ok(!t.state.table.includes('D2.0'), 'eine andere Karte geht auch dann noch');
});

test('Scopa: ein Punkt für den leeren Tisch, aber nicht mit der letzten Karte', () => {
  let t = act(setup({ hands: ['C7 S2', 'HK HQ'], table: 'S3 H4' }), 'leg:C7.0'); assert.deepEqual(t.state.scope, [1, 0]); assert.deepEqual(t.state.mine, [1, 0]);
  t = act(setup({ hands: ['C7', ''], table: 'S3 H4', turn: 0 }), 'leg:C7.0'); assert.deepEqual(t.state.scope, [0, 0]); assert.ok(t.roundOver);
  t = act(setup({ hands: ['C7', ''], table: 'S3 H4', options: { letzte: true } }), 'leg:C7.0'); assert.deepEqual(t.state.scope, [1, 0]);
});

test('Am Ende gehört der Rest dem, der zuletzt genommen hat', () => {
  const t = act(setup({ hands: ['C7', 'HK'], table: 'S3 H4 D2' }), 'leg:C7.0', 'leg:HK.0'); assert.ok(t.roundOver); assert.deepEqual(t.state.piles[0].sort(), ids('C7 D2 H4 HK S3')); assert.deepEqual(t.state.piles[1], []); assert.match(t.result.notes[0].de, /2 Karten.*\{s0\}/);
});

test('Abrechnung: Karten, Karo, Karo-Sieben, Primiera und Scope, bei Gleichstand nichts', () => {
  const rest = deck.map((c) => c.slice(0, 2)); const mine = 'D7 D6 DA D2 D3 DK S7 H6 CA C2 C3 S2 S3 H2 H3 SK HK CK HQ SQ'.split(' '); const theirs = rest.filter((c) => !mine.includes(c));
  // je 20 Karten, 6 zu 4 Karo. Primiera 21 + 21 + 18 + 16 = 76 gegen C7 H7 S6 D5: 21 + 21 + 18 + 15 = 75
  let t = act(setup({ hands: ['HQ', ''], table: 'SQ', piles: [mine.slice(0, -2).join(' '), theirs.join(' ')], scope: [1, 2] }), 'leg:HQ.0');
  assert.deepEqual(t.result.points, [1 + 1 + 1 + 1, 2]); assert.deepEqual(t.result.winners, [0]); assert.equal(line(t, 'meisten Karten').value.de, 'niemand'); assert.equal(line(t, 'meisten Karo').label.de, 'Die meisten Karo-Karten: {s0} 6, {s1} 4'); assert.equal(line(t, 'Settebello').value.de, '{s0} +1');
  assert.equal(line(t, 'Primiera {s0}').value, '76'); assert.equal(line(t, 'Primiera {s1}').value, '75'); assert.equal(line(t, 'beste Primiera').value.de, '{s0} +1'); assert.equal(line(t, 'Scope').value.de, '{s0} +1, {s1} +2'); assert.equal(t.result.heads[0].de, '4 Punkte');
  t = act(setup({ hands: ['HQ', ''], table: 'SQ', piles: ['H7 H6 C7 S7', 'DA C2 S3 H4'] }), 'leg:HQ.0'); assert.equal(line(t, 'beste Primiera').value.de, '{s1} +1', 'ohne Karo keine Primiera, auch nicht mit drei Siebenen'); assert.match(line(t, 'Primiera {s0}').label.de, /Eine Farbe fehlt/);
});

test('Hausregeln bei den Punkten: Re bello, Napola, Grande, Siebenen, ohne Primiera', () => {
  const end = (options, mine, theirs = 'C4 S4') => act(setup({ hands: ['HQ', ''], table: 'SQ', piles: [mine, theirs], options }), 'leg:HQ.0');
  assert.equal(line(end({ rebello: true }, 'DK'), 'Re bello').value.de, '{s0} +1'); assert.equal(line(end({}, 'DK'), 'Re bello'), undefined);
  assert.equal(line(end({ napola: true }, 'DA D2 D3 D4 D6'), 'Napola').value.de, '{s0} +4'); assert.equal(line(end({ napola: true }, 'DA D2 D4'), 'Napola'), undefined); assert.match(line(end({ napola: true }, 'DA D2 D3 D4 D5 D6 D7 DJ'), 'Napola').label.de, /bis zum Buben/);
  assert.equal(line(end({ grande: true }, 'DJ DQ DK'), 'Grande').value.de, '{s0} +5');
  assert.equal(line(end({ primiera: 'siebenen' }, 'C7 S7', 'D7 H7 C6'), 'Siebenen').value.de, '{s1} +1', 'gleich viele Siebenen, die Sechs entscheidet'); assert.equal(line(end({ primiera: 'siebenen' }, 'C7 S7', 'D7'), 'Siebenen').value.de, '{s0} +1'); assert.equal(line(end({ primiera: 'aus' }, 'C7'), 'Primiera'), undefined);
});

test('Alle Karo in einer Runde gewinnen sofort die Partie', () => {
  const t = act(setup({ hands: ['H3 C2', 'S5 S6'], table: 'D3 HK', stock: 'C4 C5', piles: ['DA D2 D4 D5 D6 D7 DJ DQ DK'], options: { kappe: true }, sum: [0, 9] }), 'leg:H3.0'); assert.ok(t.roundOver && t.over); assert.equal(t.result.title.de, 'Alle zehn Karo-Karten in einer Runde'); assert.ok(t.result.points[0] >= 11 && t.totals[0] > t.totals[1]);
  assert.ok(!act(setup({ hands: ['H3 C2', 'S5 S6'], table: 'D3 HK', stock: 'C4 C5', piles: ['DA D2 D4 D5 D6 D7 DJ DQ DK'] }), 'leg:H3.0').roundOver);
});

test('Sofort Schluss: Die Partie endet, sobald sichere Punkte das Ziel erreichen', () => {
  const lage = (options) => { const t = setup({ hands: ['H7 C2', 'S5 S6'], table: 'D7 HK', stock: 'C4 C5', options, sum: [10, 3] }); t.totals = [10, 3]; return act(t, 'leg:H7.0'); };
  let t = lage({ sofort: true }); assert.ok(t.over); assert.deepEqual(t.result.points, [1, 0]); assert.deepEqual(t.totals, [11, 3]); assert.ok(!lage({}).roundOver); assert.ok(!lage({ sofort: true, ziel: 16 }).roundOver);
  t = setup({ hands: ['H4 C2', 'S5 S6'], table: 'C4 HK', stock: 'D4 C5', options: { sofort: true }, sum: [10, 3], piles: [deck.filter((c) => !/^(H4|C2|S5|S6|C4|HK|D4|C5|D7)/.test(c)).slice(0, 19).map((c) => c.slice(0, 2)).join(' '), 'D7'] }); act(t, 'leg:H4.0'); assert.ok(t.over, 'mehr als die Hälfte der Karten ist sicher');
});

test('Nehmen ist Pflicht: Wer kann, muss eine Karte spielen, die nimmt', () => {
  const t = setup({ hands: ['C7 S2 HJ', 'HK HQ C3'], table: 'S3 H4', options: { pflicht: true } }); assert.deepEqual(can(t), ['leg:C7.0']); assert.match(t.view(0).why['S2.0'].de, /muss nehmen/); t.setHelp(0, 'faul'); assert.deepEqual(t.tries(0).map((a) => a.card).sort(), ids('HJ S2')); t.attempt(0, '?S2.0'); assert.deepEqual(t.fouls, [1, 0]); assert.equal(can(setup({ hands: ['C7 S2 HJ', 'HK HQ C3'], table: 'S3 H4' })).length, 3); assert.equal(can(setup({ hands: ['S2 HJ', 'HK HQ'], table: 'SK', options: { pflicht: true } })).length, 2);
});

test('Ass nimmt alles: mit und ohne Punkt, Ass auf Ass, leerer Tisch', () => {
  const spiel = (options, table, card = 'HA') => act(setup({ hands: [`${card} S2`, 'HK HQ'], table, options }), `leg:${card}.0`).state;
  let s = spiel({ ass: 'nimmt' }, 'S3 H4 DK'); assert.deepEqual(s.table, []); assert.deepEqual(s.scope, [0, 0]); assert.equal(s.piles[0].length, 4); assert.deepEqual(spiel({ ass: 'scopa' }, 'S3 H4 DK').scope, [1, 0]); assert.deepEqual(spiel({}, 'S3 H4 DK').piles[0], []);
  s = spiel({ ass: 'nimmt' }, 'S3 CA DK'); assert.deepEqual(s.table, ids('S3 DK')); assert.deepEqual(spiel({ ass: 'nimmt', assass: false }, 'S3 CA DK').table, []); assert.deepEqual(spiel({ ass: 'nimmt' }, 'CA').scope, [1, 0], 'Ass nimmt Ass ist ein gewöhnlicher Zug'); assert.deepEqual(spiel({ ass: 'scopa' }, '').table, ['HA.0'], 'auf dem leeren Tisch bleibt es liegen');
});

test('Scopa bis 15: Die Summe muss mit der eigenen Karte 15 ergeben, der Geber nimmt 15 und 30', () => {
  const o = { spielart: 'quindici' }; assert.deepEqual(takes('S7 D3 H5 C8 HK'.replace('C8', 'SJ'), 'C7', o), ['D3 H5', 'SJ']); assert.deepEqual(takes('S7 D3', 'H7', o), []); assert.deepEqual(takes('H5 D2', 'SK', o), ['H5']);
  let k = 0; for (let seed = 0; seed < 300; seed++) { const { state: s } = newTable(2, { ...o, geber: true }, seed); const p = s.scope[1]; if (!p) { assert.ok(![15, 30].includes(kit.sum(s.table, game.val))); continue; } k += 1; assert.equal(kit.sum(s.piles[1], game.val), p * 15); assert.deepEqual(s.table, []); assert.equal(s.last, 1); } assert.ok(k > 5);
  assert.ok([...Array(300).keys()].every((seed) => !newTable(2, o, seed).state.scope[1]));
});

test('Cirulla: gleicher Wert, Summe oder 15, Ass fegt, Napola und Grande zählen immer', () => {
  const o = { spielart: 'cirulla' }; assert.deepEqual(takes('S7 D3 C4 SJ', 'H7', o), ['D3 C4', 'S7', 'SJ']); assert.deepEqual(takes('S7 D3', 'HA', o), ['S7 D3']); assert.deepEqual(takes('SA D3', 'HA', o), ['SA']); assert.deepEqual(takes('SA DQ C5', 'HA', o), ['DQ C5', 'SA']);
  const t = act(setup({ hands: ['HQ', ''], table: 'SQ', piles: ['DA D2 D3 DJ DQ DK', 'C4'], options: o }), 'leg:HQ.0'); assert.equal(line(t, 'Napola').value.de, '{s0} +3'); assert.equal(line(t, 'Grande').value.de, '{s0} +5');
});

test('Gute Blätter: unter 10 drei Punkte, drei gleiche zehn, die Hand liegt offen', () => {
  const seen = new Set(); for (let seed = 0; seed < 900; seed++) {
    const { state: s } = newTable(2, { spielart: 'cirulla' }, seed); s.hands.forEach((h, i) => { const wild = h.includes('H7.0'); const rest = wild ? h.filter((c) => c !== 'H7.0') : h; const v = rest.map(game.val); const same = v.every((x) => x === v[0]); const low = kit.sum(v) + (wild ? 1 : 0) < 10; assert.equal(s.open[i], same || low); assert.equal(s.extra[i], same ? 10 : low ? 3 : 0); if (same) seen.add(wild ? 'joker' : 'gleich'); if (low) seen.add('buona'); });
    if (s.open[1]) { const t = newTable(2, { spielart: 'cirulla' }, seed); assert.ok(t.view(0).zones[1].cards.every((c) => c.face)); assert.deepEqual(game.determinize(t.state, 0, makeRng(1)).hands[1], t.state.hands[1]); }
  } assert.equal(seen.size, 3);
  const { state: s } = newTable(2, { buona: true }, 3); assert.equal(s.rules.matta, false); assert.ok(newTable(4, { spielart: 'scopone', buona: true }).state.extra.every((x) => !x));
});

test('Teams: zu viert zwei Paare, zu sechst zwei oder drei Teams, auf Wunsch jeder für sich', () => {
  assert.deepEqual(newTable(4).state.team, [0, 1, 0, 1]); assert.deepEqual(newTable(6).state.team, [0, 1, 0, 1, 0, 1]); assert.deepEqual(newTable(6, { partner: 'drei' }).state.team, [0, 1, 2, 0, 1, 2]); assert.deepEqual(newTable(4, { partner: 'drei' }).state.team, [0, 1, 0, 1]); assert.deepEqual(newTable(4, { partner: 'einzeln' }).state.team, [0, 1, 2, 3]);
  const t = act(setup({ hands: ['', '', 'C7', ''], table: 'D7', turn: 2, piles: ['S7 H7', 'C2'] }), 'leg:C7.0'); assert.equal(t.result.points[0], t.result.points[2]); assert.equal(t.state.piles[0].length, 4); assert.match(line(t, 'meisten Karten').label.de, /\{s0\} 4/);
});

test('Siegel: alle vier Punkte, Scopa mit der Karo-Sieben, fünf Scope', () => {
  const feats = (t) => t.result.feats || [[], []]; const rest = deck.map((c) => c.slice(0, 2));
  // Sitz 0 hat 23 Karten, 7 davon Karo, die Karo-Sieben und die beste Primiera
  const mine = 'D7 D6 DA D2 D3 D4 DK S7 H7 C7 S6 H6 C6 SA HA CA S2 H2 C2 S3 H3'.split(' '); const theirs = rest.filter((c) => !mine.includes(c) && c !== 'HQ' && c !== 'SQ').join(' ');
  assert.deepEqual(feats(act(setup({ hands: ['HQ', ''], table: 'SQ', piles: [mine.join(' '), theirs] }), 'leg:HQ.0')), [['vier'], []]);
  assert.deepEqual(feats(act(setup({ hands: ['HQ', ''], table: 'SQ', piles: [mine.filter((c) => c !== 'D7').join(' '), `${theirs} D7`] }), 'leg:HQ.0')), [[], []], 'ohne die Karo-Sieben nicht'); assert.deepEqual(feats(act(setup({ hands: ['HQ', ''], table: 'SQ', piles: [`${mine.join(' ')} DJ`, theirs.replace('DJ', '')] }), 'leg:HQ.0'))[0], ['vier', 'karo']);
  let t = act(setup({ hands: ['S7 C2', 'HK'], table: 'D7' }), 'leg:S7.0', 'leg:HK.0', 'leg:C2.0'); assert.ok(feats(t)[0].includes('gold')); t = act(setup({ hands: ['D7 C2', 'HK'], table: 'S3 H4' }), 'leg:D7.0', 'leg:HK.0', 'leg:C2.0'); assert.ok(feats(t)[0].includes('gold'), 'auch wenn sie selbst fegt'); t = act(setup({ hands: ['S7 C2', 'HK'], table: 'D7 SK' }), 'leg:S7.0', 'leg:HK.0', 'leg:C2.0'); assert.ok(!feats(t)[0].includes('gold'), 'nur mit einer Scopa');
  t = setup({ hands: ['H3 H4 H5 H6 HJ C2', 'C4 C5 C6 CJ HK'], table: 'C3' }); act(t, 'leg:H3.0', 'leg:C4.0', 'leg:H4.0', 'leg:C5.0', 'leg:H5.0', 'leg:C6.0', 'leg:H6.0', 'leg:CJ.0', 'leg:HJ.0', 'leg:HK.0', 'leg:C2.0'); assert.deepEqual(t.state.scope, [5, 0]); assert.deepEqual(feats(t)[0], ['fuenf', 'drei']);
});

test('Partie: bis 11 Punkte oder feste Runden, bei Gleichstand geht es weiter', () => {
  const t = newTable(2); assert.equal(t.goal, 11); t.totals = [11, 11]; t.result = { points: [1, 1] }; assert.ok(!t.over); t.totals = [12, 11]; assert.ok(t.over); assert.equal(newTable(2, { ziel: 0 }).goal, null);
});

test('Zufallspartien mit allen Hausregeln: 40 Karten bleiben 40, nichts wird verraten, Haken für die KI stimmen', () => {
  const { engine } = brain; const rng = makeRng(5);
  for (let k = 0; k < 60; k++) {
    const options = Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value])); const t = newTable([2, 3, 4, 6][k % 4], options, k); let steps = 0;
    while (!t.roundOver) {
      if (t.auto()) { t.runAuto(); continue; } assert.ok(steps++ < 800, 'hängt'); const s = t.state; const seat = s.turn; assert.equal(new Set(all(s)).size, 40);
      if (steps % 5 === 0) { const x = game.determinize(s, seat, rng); assert.deepEqual(game.view(x, seat), game.view(s, seat)); assert.equal(new Set(all(x)).size, 40); for (const c of s.hands[seat]) assert.deepEqual(engine.caps(s.table.map(engine.num), s.table.length, game.val(c), s.rules).map((m) => s.table.filter((_, i) => m & (1 << i)).join()).sort(), game.captures(s.table, c, s.rules).map((x2) => x2.join()).sort(), 'die KI kennt dieselben Möglichkeiten'); }
      t.act(seat, rng.pick(t.legal(seat)).id);
    }
    if (!t.state.why) { const w = engine.world(t.state, 0); const out = []; engine.settle(w.base, w.S, w.R, out); assert.deepEqual(out, game.score(t.state).by, 'die KI rechnet genauso ab'); }
  }
});

test('KI: spielt auf allen Stufen erlaubt zu Ende und nimmt, was auf der Hand liegt', () => {
  for (const [n, options] of [[2, {}], [3, { ass: 'scopa', pflicht: true }], [4, { spielart: 'scopone', napola: true }], [6, { partner: 'drei', spielart: 'cirulla' }]]) { const t = newTable(n, options, 4); const rng = makeRng(2); let steps = 0; while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } assert.ok(steps++ < 300, 'hängt'); const s = t.state.turn; t.act(s, think(t, s, brain, s === 0 && n < 4 ? 3 : (s % 2) + 1, rng)); } assert.equal(t.result.points.length, n); }
  const play = (t, level) => { const seat = t.state.turn; for (let i = 0; i < 5 && t.state.phase === 'spiel' && t.state.turn === seat; i++) t.act(seat, think(t, seat, brain, level, makeRng(3))); return t.state; };
  const rest = (used) => deck.map((c) => c.slice(0, 2)).filter((c) => !used.split(' ').includes(c)).join(' ');
  for (const level of [2, 3]) {
    let s = play(setup({ hands: ['C7 HK S2', 'S5 C6 HQ'], table: 'D3 S4 C5', stock: rest('C7 HK S2 S5 C6 HQ D3 S4 C5') }), level); assert.equal(s.take?.card, 'C7.0', 'nimmt, statt hinzulegen');
    s = play(setup({ hands: ['C7 H2', 'S5 C6'], table: 'D7 S7', stock: rest('C7 H2 S5 C6 D7 S7') }), level); assert.deepEqual(s.take.cards, ['D7.0'], 'von zwei Siebenen die in Karo');
  }
  const s = play(setup({ hands: ['H3 C9'.replace('C9', 'HK'), 'SJ C6'], table: 'D5', stock: '', piles: [rest('H3 HK SJ C6 D5'), ''] }), 3); assert.equal(s.table.at(-1), 'HK.0', 'im Endspiel legt sie nicht die 3 zur 5, denn der Bube steht drüben');
});

test('Lektionen: laufen durch und bleiben kurz', () => {
  const file = read('lektionen.json'); assert.deepEqual(checkLessons(file), []); assert.equal(file.lessons.length, 3); for (const l of file.lessons) assert.deepEqual(runLesson({ game, manifest, brain }, l), []);
  for (const l of file.lessons) for (const s of l.steps) for (const x of [s.say, s.ask, s.free, s.end].filter(Boolean)) for (const lang of ['de', 'en']) assert.ok(x[lang].length <= 175, `${l.id}: ${x[lang].length} ${x[lang]}`);
});

/* ---------------------------------------------------------------- Profi (Stufe 4) */
/** Feste Zahl von Verteilungen und Runden statt Uhr, damit ein voller Rechner nichts ändert. Fehler im Gehirn fängt think() ab, deshalb werden sie hier gesammelt. */
const profi = makeBrain(kit); Object.assign(profi._lab.PROFI, { rounds: 200, most: 60 }); const failed = [];
const steady = { top: 4, choose(x) { try { const id = profi.choose(x); if (!x.legal.some((a) => a.id === id)) failed.push(`unerlaubt: ${id}`); return id; } catch (e) { failed.push(e.stack); throw e; } } };
const pro = (t, seat = t.turns()[0], seed = 5) => think(t, seat, steady, 4, makeRng(seed), { ms: 60000 });

test('Profi: spielt in jeder Spielart erlaubt zu Ende', () => {
  for (const [players, options] of [[4, {}], [2, { ass: 'nimmt' }], [3, { pflicht: true }], [6, {}], [4, { spielart: 'scopone' }], [4, { spielart: 'quindici' }], [2, { spielart: 'cirulla' }]]) {
    const t = new Table({ game, manifest, players, options, rounds: 1, single: true, seed: 11 }); let steps = 0;
    while (!t.roundOver) { assert.ok(steps++ < 600, 'hängt'); if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; t.act(s, pro(t, s, steps)); } assert.deepEqual(failed, [], JSON.stringify(options));
  }
});

test('Profi: hält die Zeit ein', (ctx) => {
  // Eine erfundene Uhr, die bei jedem Blick weiterläuft: So hängt nichts daran, wie schnell der Rechner ist.
  let clock = 0; ctx.mock.method(performance, 'now', () => (clock += 0.5)); const own = makeBrain(kit); const t = new Table({ game, manifest, players: 4, rounds: 1, single: true, seed: 12 }); const rng = makeRng(3); let steps = 0;
  while (!t.roundOver && steps++ < 70) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const from = clock; const id = think(t, s, own, 4, rng, { ms: 40 }); assert.ok(clock - from <= 44, `${id}: ${clock - from}`); t.act(s, id); }
});

test('Profi: nimmt die Scopa, gibt keine her und lässt die Karo-Sieben nicht liegen', () => {
  const play = (t) => { const seat = t.state.turn; for (let i = 0; i < 5 && t.state.phase === 'spiel' && t.state.turn === seat; i++) t.act(seat, pro(t, seat)); return t.state; };
  const rest = (used) => deck.map((c) => c.slice(0, 2)).filter((c) => !used.split(' ').includes(c)).join(' ');
  let s = play(setup({ hands: ['C7 H2', 'S5 C6'], table: 'D7 S7', stock: rest('C7 H2 S5 C6 D7 S7') })); assert.deepEqual(s.take.cards, ['D7.0'], 'von zwei Siebenen die in Karo');
  s = play(setup({ hands: ['C5 HK S2', 'S9 C6 HQ'.replace('S9', 'SJ')], table: 'D3 S2'.replace('S2', 'H2'), stock: rest('C5 HK S2 SJ C6 HQ D3 H2') })); assert.equal(s.take?.sweep, true, '3 und 2 mit der 5: leer gefegt');
  s = play(setup({ hands: ['H3 HK', 'SJ C6'], table: 'D5', stock: '', piles: [rest('H3 HK SJ C6 D5'), ''] })); assert.equal(s.table.at(-1), 'HK.0', 'nicht die 3 zur 5, denn der Bube steht drüben');
});
