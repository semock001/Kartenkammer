/* Regeln von Durak: Schlagen, Nachlegen, Grenzen, Aufnehmen, Auffüllen, Ende, alle Hausregeln, KI und Endspiel. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, clone, defaultOptions, checkLessons } from '../core/runtime.js';
import { runLesson } from '../tools/lektionen.mjs';
import makeGame from '../packs/games/durak/game.js';
import makeBrain from '../packs/games/durak/ai.js';

const read = (f) => JSON.parse(readFileSync(new URL(`../packs/games/durak/${f}`, import.meta.url)));
const manifest = read('paket.json'); const game = makeGame(kit); const brain = makeBrain(kit);
const newTable = (players = 3, options = {}, seed = 1, rounds = 3) => new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, seed, rounds, dealer: 0 });
const ids = (text) => (text || '').split(' ').filter(Boolean).map((c) => `${c}.0`); const faces = (list) => list.map((c) => c.slice(0, 2)).join(' ');
/** Lage bauen: Sitz ang greift an, Trumpf Herz. stock: der Stapel in Ziehfolge, die letzte Karte liegt offen. */
function lage(hands, { stock = '', ang = 0, trumpf = 'H', weg = 'C2', zug = 5, ...options } = {}) {
  const t = newTable(hands.length, options); const s = t.state; const n = hands.length; const mates = (a, b) => s.teams && s.teams[a] === s.teams[b]; let opfer = (ang + 1) % n; while (!hands[opfer] || mates(ang, opfer)) opfer = (opfer + 1) % n;
  Object.assign(s, { hands: hands.map(ids), stock: ids(stock), trumpf, phase: 'angriff', ang, opfer, paare: [], darf: [], fragt: [], fertig: hands.map(() => null), gesperrt: [], gezeigt: [], nimmt: false, geprueft: false, leer: [], raus: hands.map((h, i) => (h ? -1 : i)).filter((i) => i >= 0), known: {}, weg: ids(weg), zug });
  s.offen = s.stock.at(-1) || null; if (options.trumpf === 'karo') s.offen = null; s.grenze = Math.min(game.cap(s), s.hands[opfer].length); return t;
}
const acts = (t, seat) => t.legal(seat).map((a) => a.id); const settle = (t) => { while (!t.roundOver && t.auto()) t.runAuto(); };
const run = (t, ...moves) => { for (const m of moves) { const [seat, id] = m.split('|'); t.act(+seat, id.replace(/\b([CSHD][2-9TJQKA]|X[12])\b/, '$1.0')); } };

const cpu = () => process.cpuUsage().user / 1000;                 // eigene Rechenzeit in ms: Was sonst noch auf dem Rechner läuft, zählt nicht

test('Geben: sechs Karten, offener Trumpf unten, der kleinste Trumpf beginnt', () => {
  for (const n of [2, 3, 4, 5, 6]) for (const blatt of [24, 32, 36, 52]) {
    const { state: s } = newTable(n, { blatt }, n); const voll = Math.min(6, Math.floor(blatt / n)); assert.ok(s.hands.every((h) => h.length === voll)); assert.equal(s.stock.length, blatt - n * voll); assert.equal(new Set([...s.hands.flat(), ...s.stock]).size, blatt);
    const trumps = s.hands.map((h) => h.filter((c) => c[0] === s.trumpf).map((c) => game.ORDER.indexOf(c[1]))); const low = Math.min(...trumps.flat()); assert.ok(trumps[s.ang].includes(low)); assert.equal(s.opfer, (s.ang + 1) % n);
    if (s.stock.length) assert.equal(s.stock.at(-1)[0], s.trumpf); else { const [[card, seat]] = Object.entries(s.known).filter(([c]) => s.hands[0].includes(c)); assert.equal(seat, 0, `der Geber hat ${card}`); }
  }
  assert.equal(newTable(4, { hand: 8 }).state.hands[0].length, 8);
});

test('Schlagen: höher in derselben Farbe oder Trumpf, Joker und Pik nach Hausregel', () => {
  const o = defaultOptions(manifest); const b = (a, d, x = {}, trumpf = 'H') => game.beats({ ...o, ...x }, trumpf, `${a}.0`, `${d}.0`);
  assert.ok(b('C7', 'C9')); assert.ok(!b('C9', 'C7')); assert.ok(!b('C7', 'D9')); assert.ok(b('CA', 'H6')); assert.ok(b('H6', 'H7')); assert.ok(!b('H7', 'CA'));
  assert.ok(b('S7', 'H6')); assert.ok(!b('S7', 'H6', { pik: true })); assert.ok(b('S7', 'S8', { pik: true })); assert.ok(b('C7', 'H6', { pik: true }));
  assert.ok(b('HA', 'X2', { joker: 'hoch' }) && b('X2', 'X1', { joker: 'hoch' })); assert.ok(!b('X1', 'X2', { joker: 'hoch' }) && !b('X2', 'HA', { joker: 'hoch' }));
  assert.ok(b('HA', 'X1', { joker: 'farbe' }) && b('SA', 'X2', { joker: 'farbe' })); assert.ok(!b('SA', 'X1', { joker: 'farbe' }) && !b('DA', 'X2', { joker: 'farbe' }) && !b('X2', 'X1', { joker: 'farbe' }));
});

test('Nachlegen: nur Werte vom Tisch, erst der Angreifer, dann die anderen, wer nichts hat, wird übergangen', () => {
  const t = lage(['C7 D9 SK', 'C8 S9 C6 H8 DQ', 'S7 DT', 'S8 D7'], { stock: 'S6 D6 H9' });
  run(t, '0|an:C7'); assert.equal(t.state.phase, 'abwehr'); assert.deepEqual(acts(t, 1), ['ab:C8.0:0', 'ab:H8.0:0', 'nimm']); assert.match(t.view(1).why['S9.0'].de, /Farbe/); assert.match(t.view(1).why['C6.0'].de, /niedrig/); assert.deepEqual(acts(t, 2), []);
  run(t, '1|ab:C8:0'); assert.equal(t.state.phase, 'nachlegen'); assert.deepEqual(t.turns(), [2, 3], 'Sitz 0 hat weder Sieben noch Acht'); assert.deepEqual(acts(t, 3), ['dazu:S8.0', 'dazu:D7.0', 'fertig']);
  run(t, '3|dazu:S8', '1|ab:S9:1'); assert.deepEqual(t.turns(), [0], 'jetzt liegt eine Neun, und der Angreifer kommt zuerst'); run(t, '0|dazu:D9', '1|ab:DQ:2'); assert.deepEqual(t.turns(), [2, 3]);
  run(t, '2|fertig'); assert.deepEqual(t.turns(), [3]); run(t, '3|fertig'); assert.equal(t.state.phase, 'bito'); assert.equal(t.view(0).prompt.de, '{s1} hat alles geschlagen');
  const frei = lage(['C7 D9 S8', 'C8 S9 C6 H8 DQ', 'S7 DT'], { stock: 'S6 D6 H9', vorrang: false }); run(frei, '0|an:C7', '1|ab:C8:0'); assert.deepEqual(frei.turns(), [0, 2], 'ohne Vorrang alle zugleich');
});

test('Wer Fertig gesagt hat, wird nur bei einem neuen Wert wieder gefragt', () => {
  const t = lage(['C7 D7 SK', 'C8 SK S9 H9 DQ', 'S8 DT'], { stock: 'S6 D6 H9' }); run(t, '0|an:C7', '1|ab:C8:0', '0|fertig', '2|dazu:S8', '1|ab:SK:1');
  assert.deepEqual(t.turns(), [0], 'ein König liegt neu'); assert.ok(acts(t, 0).includes('dazu:D7.0'), 'auch die Sieben geht wieder');
});

test('Grenzen: nie mehr als der Verteidiger hat, höchstens sechs, am Anfang auf Wunsch fünf', () => {
  const klein = lage(['C7 D7 S7', 'C8 D8', 'SQ']); run(klein, '0|an:C7', '1|ab:C8:0', '0|dazu:D7', '1|ab:D8:1'); assert.equal(klein.state.phase, 'bito', 'der Verteidiger ist leer'); settle(klein); assert.ok(klein.state.raus.includes(1));
  const hand = 'C6 S6 D6 H6 C7 S7 D7 H7'; const eins = 'C8 S8 D8 C9 S9 D9 HA HK'; const stock = 'CT ST DT H9';
  for (const [option, most] of [[{}, 6], [{ grenze: 'hand' }, 8], [{ erste5: true, weg: '' }, 5], [{ erste5: true }, 6]]) assert.equal(lage([hand, eins], { stock, ...option }).state.grenze, most);
  const t = lage(['C6 S6 D6 H6', 'C7 S7 D7 H7', 'C8'], { stock, ...{ erste5: true, weg: '' }, nachlegen: 'alle' }); assert.equal(t.state.grenze, 4);
});

test('Aufnehmen: vorher darf mitgegeben werden, dann greift der Nächste an, aufgefüllt wird zuletzt beim Verteidiger', () => {
  const t = lage(['C7 D7 SK', 'S9 DQ', 'S7 DT', 'CK CA'], { stock: 'S6 D6 C6 D8 S8 C8 D9 C9 CT ST H9', hand: 6 });
  run(t, '0|an:C7'); assert.deepEqual(t.auto(), { id: 'nimm', delay: 1500 }, 'wer nicht schlagen kann, nimmt von selbst auf'); t.runAuto(); assert.equal(t.state.phase, 'zugabe'); run(t, '0|dazu:D7'); assert.equal(t.state.phase, 'nehmen', 'zwei Karten sind die Grenze'); settle(t);
  const { state: s } = t; assert.equal(faces(s.hands[1]), 'C7 D7 S9 DQ', 'für den Verteidiger ist nichts mehr da'); assert.ok(['C7.0', 'D7.0'].every((c) => s.hands[1].includes(c) && s.known[c] === 1)); assert.equal(s.ang, 2, 'der Verteidiger setzt aus'); assert.deepEqual(s.nahm, [0, 1, 0, 0]);
  assert.equal(faces(s.hands[0]), 'C6 D6 S6 D8 S8 SK', 'der Angreifer zieht zuerst'); assert.ok(s.hands[2].includes('C8.0') && s.hands[2].includes('D9.0')); assert.equal(s.stock.length, 0); assert.equal(s.hands[3].length, 4, 'für den Letzten in der Reihe reicht es nicht mehr'); assert.equal(s.known['H9.0'], 3);
  const ohne = lage(['C7 D7 SK', 'S9 DQ C8', 'S7 DT'], { zugabe: false, stock: 'S6 H9' }); run(ohne, '0|an:C7', '1|nimm'); assert.equal(ohne.state.phase, 'nehmen');
});

test('Auffüllen in der Folge des Nachlegens', () => {
  const start = (auffuellen) => { const t = lage(['C7 SK DQ', 'C8 S9 H8 DA', 'CK CA', 'S8 D7'], { stock: 'C6 D6 S6 CT H9', hand: 5, auffuellen }); t.state.voll = 3; run(t, '0|an:C7', '1|ab:C8:0', '3|dazu:S8', '1|ab:S9:1', '3|fertig'); settle(t); return t.state; };
  assert.equal(faces(start('reihum').hands[2]), 'D6 CK CA'); assert.equal(start('folge').hands[3].includes('D6.0'), true);
});

test('Wer nachlegen darf: Nachbarn, nur der Angreifer, niemand', () => {
  const hands = ['C7 SK', 'C8 S9 DQ CA', 'S7 DT', 'D7 S8', 'H7 D8']; const who = (nachlegen, ang = 0) => { const h = hands.slice(); const t = lage(h, { ang, nachlegen, stock: 'S6 H9' }); run(t, '0|an:C7', '1|ab:C8:0'); return t.turns(); };
  assert.deepEqual(who('alle'), [2, 3, 4]); assert.deepEqual(who('nachbarn'), [2]); assert.deepEqual(who('angreifer'), []); assert.deepEqual(who('keiner'), []);
});

test('Weiterschieben: mit einer Karte, durch Zeigen, nicht nach dem Schlagen, nicht an Leere, nicht im ersten Angriff', () => {
  const hands = ['C7 SK CK', 'D7 H7 C8 S9', 'S7 CA D9', 'D8 D6']; const stock = 'S6 C6 H9'; const on = (schieben, more = {}) => { const t = lage(more.hands || hands, { schieben, stock, ...more }); run(t, '0|an:C7'); return t; };
  assert.ok(!acts(on('aus'), 1).some((x) => /schieb|zeig/.test(x)));
  const t = on('karte'); assert.deepEqual(acts(t, 1).filter((x) => /schieb|zeig/.test(x)), ['schieb:D7.0', 'schieb:H7.0']); run(t, '1|schieb:D7'); assert.deepEqual([t.state.ang, t.state.opfer, t.state.grenze], [1, 2, 3]); assert.match(t.view(2).prompt.de, /beide Karten/);
  assert.ok(!acts(t, 2).includes('schieb:S7.0'), 'Sitz 3 hat nur zwei Karten und müsste drei schlagen'); run(t, '2|nimm'); settle(t); assert.equal(t.state.phase, 'zugabe'); run(t, '1|fertig'); settle(t); assert.equal(t.state.ang, 3); assert.equal(t.state.nahm[2], 1);
  const z = on('zeigen'); assert.ok(acts(z, 1).includes('zeig:H7.0')); run(z, '1|zeig:H7'); assert.equal(z.state.known['H7.0'], 1); assert.equal(z.state.opfer, 2); assert.ok(z.state.hands[1].includes('H7.0')); assert.equal(z.state.paare.length, 1);
  assert.deepEqual(z.state.gezeigt, ['H7.0']); run(z, '2|nimm'); assert.deepEqual(z.state.gezeigt, ['H7.0'], 'gilt für die ganze Runde');
  assert.ok(!acts(on('karte', { erstnicht: true, zug: 1 }), 1).some((x) => /schieb/.test(x))); assert.ok(acts(on('karte', { erstnicht: true, zug: 2 }), 1).includes('schieb:D7.0'));
  const zwei = lage(['C7 D7 SK', 'S7 C8 C9 S8'], { schieben: 'karte', stock }); run(zwei, '0|an:C7', '1|ab:C8:0', '0|dazu:D7'); assert.ok(!acts(zwei, 1).some((x) => /schieb/.test(x)), 'eine Karte ist schon geschlagen');
});

test('Mit mehreren gleichen angreifen: höchstens so viele, wie der Verteidiger hat, geschlagen in beliebiger Folge', () => {
  const t = lage(['C7 D7 S7 SK', 'C8 S9 H8', 'DT DQ'], { mehrfach: true, stock: 'S6 H9' }); assert.deepEqual(acts(t, 0).filter((x) => x.includes('C7')), ['an:C7.0', 'an:C7.0:2', 'an:C7.0:3']); run(t, '0|an:C7:2');
  assert.equal(t.state.paare.length, 2); const choice = t.legal(1).filter((a) => a.card === 'H8.0'); assert.equal(choice.length, 2); assert.ok(choice.every((a) => a.hidden && /^Schlag/.test(a.label.de)) && choice[1].drop.zone === 'paare.1');
  run(t, '1|ab:H8:1', '1|ab:C8:0'); assert.equal(t.state.phase, 'nachlegen'); assert.deepEqual(t.view(0).zones.find((z) => z.id === 'paare').cards.map((c) => c.slot), [0, 0, 1, 1]);
});

test('Trumpf: kleinsten tauschen, kein Ass, Joker nie als Trumpfkarte, immer Karo', () => {
  const t = lage(['H6 C7', 'C8 D9', 'S7 S8'], { tausch: true, stock: 'S6 HK' }); assert.ok(acts(t, 0).includes('tausch')); run(t, '0|tausch'); assert.equal(faces(t.state.hands[0]), 'C7 HK'); assert.deepEqual([t.state.offen, t.state.stock.at(-1), t.state.known['HK.0']], ['H6.0', 'H6.0', 0]); assert.ok(!acts(t, 0).includes('tausch'));
  const wehr = lage(['H7 C7', 'H6 D9', 'S7 S8'], { tausch: true, stock: 'S6 HK' }); run(wehr, '0|an:H7'); assert.equal(wehr.auto(), null, 'tauschen könnte noch helfen'); run(wehr, '1|tausch'); assert.ok(acts(wehr, 1).includes('ab:HK.0:0'));
  assert.ok(!acts(lage(['H6 C7', 'C8 D9'], { stock: 'S6 HK' }), 0).includes('tausch'));
  for (let seed = 1; seed < 60; seed++) { assert.notEqual(newTable(4, { keinass: true }, seed).state.offen[1], 'A'); assert.notEqual(newTable(4, { joker: 'hoch' }, seed).state.offen[0], 'X'); const k = newTable(3, { trumpf: 'karo' }, seed).state; assert.deepEqual([k.trumpf, k.offen], ['D', null]); }
  const j = lage(['X1 C7', 'X2 CA', 'S7'], { joker: 'hoch', stock: 'S6 H9' }); run(j, '0|an:X1'); assert.equal(j.auto().id, 'nimm'); const w = lage(['C7 X1', 'X2 CA SK', 'S7'], { joker: 'hoch', stock: 'S6 H9' }); run(w, '0|an:C7', '1|ab:X2:0'); assert.deepEqual(w.turns(), [2], 'ein Joker lädt niemanden zum Nachlegen ein');
});

test('Ende: der Letzte ist der Durak, zugleich fertig heißt unentschieden oder der Verteidiger verliert', () => {
  const a = lage(['C7', 'S9 DQ', '']); run(a, '0|an:C7'); assert.ok(a.roundOver, 'Sitz 1 behält auf jeden Fall etwas übrig'); assert.deepEqual(a.result.points.map((x) => x + 0), [0, -1, 0]); assert.deepEqual(a.result.winners, [0, 2]); assert.equal(a.result.nextDealer, 1); assert.equal(a.result.heads[1].de, 'Du bist der Durak');
  for (const gleich of ['remis', 'verteidiger']) { const t = lage(['C7', 'C8'], { gleich }); run(t, '0|an:C7'); assert.ok(!t.roundOver); run(t, '1|ab:C8:0'); settle(t); assert.deepEqual(t.result.points.map((x) => x + 0), gleich === 'remis' ? [0, 0] : [0, -1]); assert.equal(t.result.carry.durak, gleich === 'remis' ? null : 1); assert.deepEqual(t.result.winners, gleich === 'remis' ? [] : [0]); }
  const drei = lage(['C7', 'C8', 'S9 SK']); run(drei, '0|an:C7', '1|ab:C8:0'); settle(drei); assert.deepEqual(drei.state.raus, [0, 1]); assert.equal(drei.state.durak, 2); assert.equal(drei.view(0).seats[2].badges[0].text.de, 'Durak');
});

test('Sechsen als Schulterklappen, Zählen nach Plätzen und die Partie bis zu drei Strichen', () => {
  const t = lage(['C6 D6', 'S9 DQ CK SA', ''], { klappen: true, mehrfach: true }); run(t, '0|an:C6:2'); assert.ok(t.roundOver); assert.deepEqual(t.result.points.map((x) => x + 0), [0, -3, 0]); assert.match(t.result.lines.at(-1).label.de, /zwei Sechsen/);
  const eins = lage(['C6', 'S9 DQ', ''], { klappen: true, blatt: 36 }); run(eins, '0|an:C6'); assert.match(eins.result.lines.at(-1).label.de, /einer Sechs/); assert.equal(eins.result.points[1], -2); const ohne = lage(['C6', 'S9 DQ', '']); run(ohne, '0|an:C6'); assert.equal(ohne.result.points[1], -1);
  const p = lage(['C7', 'C8 SQ', '', 'DK DA'], { wertung: 'platz' }); run(p, '0|an:C7', '1|ab:C8:0'); settle(p); run(p, '1|an:SQ'); assert.ok(p.roundOver); assert.deepEqual(p.result.points.map((x) => x + 0), [-1, -2, 0, -3]);
  const z = newTable(2, { ziel: 3 }, 4); assert.equal(z.goal, 3); const rng = makeRng(2); let n = 0; while (!z.over && n++ < 9000) { if (z.roundOver) z.nextRound(); else if (z.auto()) z.runAuto(); else { const s = z.turns()[0]; z.act(s, think(z, s, brain, 2, rng)); } } assert.ok(z.over); assert.equal(Math.min(...z.totals), -3);
});

test('Erfolge: drei Karten abschlagen, sechs Karten abschlagen, fertig ohne aufzunehmen', () => {
  const wehr = (n) => { const ranks = ['6', '7', '8', '9', 'T', 'J', 'Q']; const eins = ranks.slice(0, n).map((r) => `C${r}`); const zwei = ranks.slice(1, n + 1).map((r) => `H${r}`); const t = lage([`${eins.join(' ')} SA SK`, `${zwei.join(' ')}`, 'SQ']); for (let i = 0; i < n; i++) run(t, `0|${i ? 'dazu' : 'an'}:${eins[i]}`, `1|ab:${zwei[i]}:${i}`); settle(t); return t; };
  const zuEnde = (t) => { const rng = makeRng(1); for (let k = 0; k < 200 && !t.roundOver; k++) { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, think(t, s, brain, 2, rng)); } } return t.result.feats || [[], [], []]; };
  const drei = wehr(3); assert.equal(drei.state.wehrte[1], 3); assert.deepEqual(zuEnde(drei)[1], ['sauber', 'mauer', 'erster']); assert.equal(wehr(2).state.wehrte[1], 2); assert.ok(!zuEnde(wehr(2))[1].includes('mauer'));
  const sechs = wehr(6); assert.equal(sechs.state.wehrte[1], 6); assert.deepEqual(zuEnde(sechs)[1], ['sauber', 'mauer', 'festung', 'erster']);
  const nahm = wehr(3); nahm.state.nahm[1] = 1; assert.deepEqual(zuEnde(nahm)[1], ['mauer', 'erster'], 'wer aufgenommen hat, hat keine sauberen Hände'); const verlierer = lage(['C7', 'S9 DQ', '']); run(verlierer, '0|an:C7'); assert.deepEqual(verlierer.result.feats, [['sauber'], [], ['sauber', 'erster']]);
  const voll = (n) => { const t = lage(['C7', '', '']); Object.assign(t.state, { phase: 'ende', durak: 0, raus: [2, 1], nahm: [3, 1, 1] }); t.state.hands[0] = Array.from({ length: n }, (_, i) => `C${'6789TJQKA'[i % 9]}.${i}`); return game.result(t.state).feats; }; assert.deepEqual(voll(12), [[], ['haufen'], ['erster', 'haufen']]); assert.deepEqual(voll(11), [[], [], ['erster']]);
});

test('Nächste Runde: der Durak gibt, und je nach Hausregel wird er angegriffen oder sein Nachbar beginnt', () => {
  for (const [anfang, ang, opfer] of [['auf', 1, 2], ['nach', 3, 0]]) { const t = lage(['', 'C7', 'S9 DQ', ''], { ang: 1, anfang }); run(t, '1|an:C7'); assert.equal(t.state.durak, 2); t.nextRound(); assert.deepEqual([t.dealer, t.state.ang, t.state.opfer], [2, ang, opfer]); }
});

test('Teams: Partner greifen sich nicht an, legen dem Partner nichts nach und verlieren gemeinsam', () => {
  const t = lage(['C7 SK', 'C8 S9 DQ', 'S7 DT', 'D7 S8'], { teams: 'paare', stock: 'S6 H9' }); run(t, '0|an:C7', '1|ab:C8:0'); assert.deepEqual(t.turns(), [2], 'Sitz 3 ist Partner des Verteidigers'); assert.equal(t.view(0).seats[2].badges.at(-1).text.de, 'Partner');
  assert.deepEqual(newTable(6, { teams: 'paare' }).state.teams, [0, 1, 2, 0, 1, 2]); assert.deepEqual(newTable(6, { teams: 'dreier' }).state.teams, [0, 1, 0, 1, 0, 1]); assert.equal(newTable(5, { teams: 'paare' }).state.teams, null);
  const e = lage(['C7', 'S9 DQ', '', 'D7 S8'], { teams: 'paare' }); run(e, '0|an:C7'); assert.ok(e.roundOver); assert.deepEqual(e.result.points.map((x) => x + 0), [0, -1, 0, -1]);
  const s = lage(['C7 SK', '', 'S7 DT', 'D9 S8'], { teams: 'paare' }); assert.equal(s.state.opfer, 3, 'der Partner wird übersprungen');
});

test('Schummeln: falsche Karten gelten, bis jemand ruft', () => {
  const start = () => { const t = lage(['C7 SK DK', 'D9 S9 DQ', 'S7 DT'], { schummeln: true, stock: 'S6 D6 S8 H9' }); run(t, '0|an:C7'); return t; };
  const t = start(); assert.equal(t.auto(), null, 'wer schummeln darf, wird gefragt'); assert.deepEqual(acts(t, 1), ['nimm', 'mogel']); run(t, '1|mogel'); assert.ok(!JSON.stringify(t.view(0)).includes('mogel')); run(t, '1|ab:D9:0');
  assert.deepEqual(t.turns(), [0]); run(t, '0|fertig', '2|fertig'); assert.equal(t.state.phase, 'pruefen'); assert.deepEqual(t.turns(), [0, 2]); run(t, '0|gut', '2|ruf'); assert.equal(t.state.phase, 'nehmen'); settle(t); assert.ok(t.state.hands[1].includes('C7.0') && t.state.hands[1].includes('D9.0')); assert.equal(t.state.ang, 2);
  const glatt = start(); run(glatt, '1|mogel', '1|ab:D9:0', '0|fertig', '2|fertig', '0|gut', '2|gut'); assert.equal(glatt.state.phase, 'bito', 'niemand hat es gemerkt');
  const alarm = lage(['C7 SK DK', 'C9 S9 DQ', 'S7 DT'], { schummeln: true, stock: 'S6 D6 S8 H9' }); run(alarm, '0|an:C7', '1|ab:C9:0', '0|fertig', '2|fertig', '0|ruf'); assert.ok(alarm.state.hands[0].includes('C7.0'), 'falscher Alarm kostet die niedrigste Karte'); assert.equal(alarm.state.phase, 'bito'); settle(alarm); assert.deepEqual(alarm.state.weg.slice(-1), ['C9.0']);
  const leger = () => { const x = lage(['C7 SK DK', 'C9 S9 DQ HA', 'S7 DT'], { schummeln: true, stock: 'S6 D6 S8 H9' }); run(x, '0|an:C7', '1|ab:C9:0', '0|mogel', '0|dazu:SK'); return x; };
  const x = leger(); assert.ok(acts(x, 1).includes('ruf')); run(x, '1|ruf'); assert.ok(x.state.hands[0].includes('SK.0')); assert.deepEqual(x.state.gesperrt, [0]); assert.deepEqual(x.turns(), [2]);
  const y = lage(['C7 D7 DK', 'C9 S9 DQ HA', 'S8 DT'], { schummeln: true, stock: 'S6 D6 S8 H9' }); run(y, '0|an:C7', '1|ab:C9:0', '0|dazu:D7', '1|ruf'); assert.equal(y.state.nimmt, true, 'zu Unrecht gerufen: aufnehmen');
});

test('Geheim bleibt geheim, und was offen aufgenommen wurde, bleibt im Gedächtnis', () => {
  for (const options of [{}, { schieben: 'zeigen', joker: 'hoch', tausch: true, mehrfach: true }, { schummeln: true, blatt: 24 }]) {
    const t = newTable(4, options, 8, 2); const rng = makeRng(2); let known = 0;
    for (let n = 0; n < 1500 && !t.over; n++) {
      if (t.roundOver) { t.nextRound(); continue; }
      for (let s = 0; s < 4; s++) {
        const json = JSON.stringify(t.view(s)); for (let o = 0; o < 4; o++) if (o !== s) for (const c of t.state.hands[o]) assert.ok(!json.includes(c), `Sitz ${s} sieht ${c}`); for (const c of t.state.stock.slice(0, -1)) assert.ok(!json.includes(c));
        const d = game.determinize(t.state, s, rng); assert.deepEqual(game.view(clone(d), s), game.view(t.state, s)); assert.deepEqual(game.legal(d, s), game.legal(t.state, s)); assert.deepEqual([...d.hands.flat(), ...d.stock].sort(), [...t.state.hands.flat(), ...t.state.stock].sort());
        for (const [c, who] of Object.entries(t.state.known)) { assert.ok(t.state.hands[who].includes(c), `${c} ist nicht mehr bei ${who}`); assert.ok(d.hands[who].includes(c)); known++; }
      }
      if (t.auto()) { t.runAuto(); continue; } const s = rng.pick(t.turns()); const id = rng() < 0.3 ? rng.pick(t.legal(s)).id : think(t, s, brain, 1 + (n % 2), rng); const why = game.explain(t.state, s, id); assert.ok(why.de && why.en); t.act(s, id);
    }
    assert.ok(known > 50);
  }
});

test('KI: spart Trümpfe, schlägt billig, nimmt bei leerem Stapel nicht ohne Not auf', () => {
  const rng = makeRng(1); const t = lage(['C7 HK CA', 'C8 H6 SQ', 'S7 DT'], { stock: 'S6 D6 S8 C6 D8 H9' }); for (const level of [2, 3]) assert.equal(think(t, 0, brain, level, rng), 'an:C7.0'); run(t, '0|an:C7'); for (const level of [2, 3]) assert.equal(think(t, 1, brain, level, rng), 'ab:C8.0:0');
  const push = lage(['C7 SK CK', 'D7 HA H8', 'S9 CA D9'], { schieben: 'karte', stock: 'S6 D6 S8 C6 H9' }); run(push, '0|an:C7'); assert.equal(think(push, 1, brain, 2, rng), 'schieb:D7.0');
  const ende = lage(['C7', 'C8 H6', 'S9 SK DK']); run(ende, '0|an:C7'); for (const level of [2, 3]) assert.equal(think(ende, 1, brain, level, rng), 'ab:C8.0:0', 'der Stapel ist leer');
  const swap = lage(['H6 C7', 'C8 D9'], { tausch: true, stock: 'S6 HA' }); assert.equal(think(swap, 0, brain, 3, rng), 'tausch');
  const cheat = lage(['C7 SK DK', 'D9 S9 DQ', 'S7 DT'], { schummeln: true, stock: 'S6 H9' }); run(cheat, '0|an:C7', '1|mogel', '1|ab:D9:0', '0|fertig', '2|fertig'); let caught = 0; for (let k = 0; k < 60; k++) caught += think(cheat, 0, brain, 3, rng) === 'ruf'; assert.ok(caught > 45); 
});

/** Bestes Ergebnis für me bei fehlerlosem Spiel beider, mit den echten Regeln durchgerechnet. */
function best(s, me, memo) {
  const r = game.result(s); if (r) return Math.sign(r.points[me] - r.points[1 - me]); const ctx = { rng: makeRng(1), emit() {} }; const next = (seat, id) => { const c = clone(s); game.apply(c, seat, id, ctx); return best(c, me, memo); };
  const auto = game.auto(s); if (auto) return next(null, auto.id); const key = JSON.stringify([s.phase, s.hands, s.paare, s.ang, s.fertig, s.nimmt, s.gezeigt]); if (memo.has(key)) return memo.get(key); memo.set(key, 0);
  const who = [game.turn(s)].flat()[0]; let v = who === me ? -2 : 2; for (const a of game.legal(s, who)) { const x = next(who, a.id); v = who === me ? Math.max(v, x) : Math.min(v, x); if (v === (who === me ? 1 : -1)) break; } memo.set(key, v); return v;
}
test('Endspiel zu zweit: Die starke KI verschenkt keinen gewonnenen Stand', () => {
  const rng = makeRng(11); let won = 0;
  for (let g = 0; g < 14; g++) {
    const options = { schieben: rng.pick(['aus', 'aus', 'karte']), zugabe: rng() < 0.8, gleich: rng.pick(['remis', 'verteidiger']) }; const deck = kit.shuffle(kit.buildDeck({ ranks: ['6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'] }), rng); const cut = (n) => deck.splice(0, n).map((c) => c.slice(0, 2)).join(' ');
    const t = lage([cut(4), cut(4)], options); const memo = [new Map(), new Map()];
    while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } const who = t.turns()[0]; if (t.legal(who).length < 2) { t.act(who, t.legal(who)[0].id); continue; } const before = best(clone(t.state), who, memo[who]); t.act(who, think(t, who, brain, 3, rng)); if (before === 1) { won++; const after = t.roundOver ? Math.sign(t.result.points[who] - t.result.points[1 - who]) : best(clone(t.state), who, memo[who]); assert.equal(after, 1, `Lage ${g}, Sitz ${who}`); } }
  }
  assert.ok(won > 20);
});

test('Profi: gewinnt gewonnene Endspiele, schlägt bei leerem Stapel billig und wirft nichts Gutes weg', () => {
  const pro = makeBrain(kit, { fix: 500 }); const rng = makeRng(12); const move = (t, seat) => think(t, seat, pro, 4, rng, { ms: 400 });
  const ende = lage(['C7', 'C8 H6', 'S9 SK DK']); run(ende, '0|an:C7'); assert.equal(move(ende, 1), 'ab:C8.0:0', 'der Stapel ist leer');
  const last = lage(['C7 S6', 'H9 D8', 'S9 SK DK D7', 'CA DA C9 HT']); assert.notEqual(move(last, 0).slice(0, 2), 'ni'); const t0 = lage(['C6 HA HK', 'C8 H6 SQ', 'S7 DT D9'], { stock: 'S6 D6 S8 CT D8 H9' }); assert.equal(move(t0, 0), 'an:C6.0', 'Trümpfe bleiben auf der Hand');
  let won = 0; const { warn } = console; const bad = []; console.warn = (...a) => bad.push(a.join(' ')); try {
    for (let g = 0; g < 8; g++) {
      const deck = kit.shuffle(kit.buildDeck({ ranks: ['6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'] }), rng); const cut = (n) => deck.splice(0, n).map((c) => c.slice(0, 2)).join(' '); const t = lage([cut(3), cut(3)]); const memo = [new Map(), new Map()];
      while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } const [who] = t.turns(); if (t.legal(who).length < 2) { t.act(who, t.legal(who)[0].id); continue; } const before = best(clone(t.state), who, memo[who]); t.act(who, move(t, who)); if (before === 1) { won++; const after = t.roundOver ? Math.sign(t.result.points[who] - t.result.points[1 - who]) : best(clone(t.state), who, memo[who]); assert.equal(after, 1, `Lage ${g}, Sitz ${who}`); } }
    }
  } finally { console.warn = warn; } assert.deepEqual(bad, []); assert.ok(won > 8, `${won}`);
});

test('Profi: mit gewürfelten Hausregeln immer erlaubt und in der Zeit', () => {
  const rng = makeRng(15); const { warn } = console; const bad = []; console.warn = (...a) => bad.push(a.join(' ')); let slow = 0;
  try {
    for (let k = 0; k < 10; k++) {
      const options = Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value])); const t = newTable(2 + (k % 5), options, 170 + k, 1); let steps = 0;
      while (!t.roundOver && steps++ < 1500) { if (t.auto()) { t.runAuto(); continue; } const s = rng.pick(t.turns()); const at = cpu(); const id = think(t, s, brain, 4, rng, { ms: 6 }); slow = Math.max(slow, cpu() - at); t.act(s, id); } assert.ok(t.roundOver, `Partie ${k}`);
    }
  } finally { console.warn = warn; } assert.deepEqual(bad, []); assert.ok(slow < 600, `${slow.toFixed(0)} ms`);
});

test('Ganze Partien mit gewürfelten Hausregeln, Zufall und KI', () => {
  const rng = makeRng(5);
  for (let k = 0; k < 40; k++) {
    const options = Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value])); const t = newTable(2 + (k % 5), options, 70 + k, 2); let steps = 0;
    while (!t.over && t.round < 3 && steps++ < 6000) { if (t.roundOver) { t.nextRound(); continue; } if (t.auto()) { t.runAuto(); continue; } const s = rng.pick(t.turns()); t.act(s, k % 2 ? rng.pick(t.legal(s)).id : think(t, s, brain, 1 + (s % 2), rng)); }
    assert.ok(steps < 6000, `Partie ${k} endet nicht: ${JSON.stringify(options)}`);
  }
});

test('Lektionen: Inhalt in Ordnung und von vorn bis hinten spielbar', () => {
  const file = read('lektionen.json'); assert.deepEqual(checkLessons(file), []); for (const lesson of file.lessons) assert.deepEqual(runLesson({ game, manifest, brain }, lesson), []);
});
