import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, Runner, think, makeRng, validateManifest } from '../core/runtime.js';
import { checkGame } from '../tools/pruefen.mjs';
import makeGame from '../packs/games/krieg/game.js';
import makeBrain from '../packs/games/krieg/ai.js';

const manifest = JSON.parse(await readFile(new URL('../packs/games/krieg/paket.json', import.meta.url), 'utf8'));
const game = makeGame(kit); const brain = makeBrain(kit);
const cs = (text) => (text ? text.trim().split(/\s+/).map((c) => `${c}.0`) : []);
/** Tisch mit genau diesen Stapeln, die oberste Karte zuerst. */
function exact(a, b, options = {}) { const t = new Table({ game, manifest, players: 2, dealer: 1, rounds: 1, seed: 1, options }); const s = t.state; s.hands = [cs(a), cs(b)]; s.zahl = s.hands.flat().length; s.neu = Object.fromEntries(s.hands.flat().map((c) => [c, true])); return t; }
const settle = (t, until) => { const events = []; while (t.auto() && t.auto().id !== until) events.push(...t.runAuto()); return events; };
/** Beide tun dasselbe, dann läuft alles bis zum nächsten Zug. */
const both = (t, x, y = x, until) => { t.act(0, x); const events = t.act(1, y); events.push(...settle(t, until)); return events; };
const counts = (t) => [0, 1].map((i) => game.has(t.state, i));
const ids = (t, seat) => t.legal(seat).map((a) => a.id);

test('Beschreibung ist gültig, Regeltexte kurz genug und ohne Gedankenstriche', async () => {
  assert.deepEqual(validateManifest(manifest), []);
  for (const file of Object.values(manifest.rules)) { const text = await readFile(new URL(`../packs/games/krieg/${file}`, import.meta.url), 'utf8'); const words = text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length; assert.ok(words >= 200 && words <= 550, `${file}: ${words}`); assert.doesNotMatch(text, /[–—]/); assert.match(text, /## (Hausregeln|House rules)/); }
  for (const o of manifest.options) { assert.ok(o.label.de.length <= 40 && o.label.en.length <= 40, o.id); assert.ok(o.help.de && o.help.en && o.group.de, o.id); }
});

test('Geben: 52 oder 32 Karten, auf Wunsch mit Jokern, gleichmäßig verteilt', () => {
  const deal = (options) => new Table({ game, manifest, players: 2, options, seed: 3 }).state; assert.deepEqual(deal({}).hands.map((h) => h.length), [26, 26]); assert.deepEqual(deal({ blatt: 32 }).hands.map((h) => h.length), [16, 16]); const j = deal({ joker: true }); assert.equal(j.zahl, 54); assert.equal(j.hands.flat().filter((c) => c[0] === 'X').length, 2);
});

test('Die höhere Karte gewinnt beide, sie kommen unter den Stapel', () => {
  const t = exact('HQ C2 C3', 'S9 DA C4'); t.act(0, 'auf'); assert.equal(t.state.phase, 'bereit'); assert.deepEqual(ids(t, 0), []); assert.equal(t.view(0).prompt.de, 'Warte auf {s1}'); t.act(1, 'auf'); t.runAuto(); assert.equal(t.view(0).prompt.de, 'Dame schlägt 9: für dich!'); const events = t.runAuto(); assert.ok(events.some((e) => e.type === 'trick' && e.seat === 0 && e.value === 2));
  assert.deepEqual(t.state.hands[0].slice(0, 2), cs('C2 C3')); assert.deepEqual(t.state.hands[0].slice(2).sort(), cs('HQ S9')); both(t, 'auf'); assert.deepEqual(counts(t), [3, 3]);
});

test('Stechen: eine verdeckt, eine obendrauf, der Sieger bekommt alles', () => {
  const t = exact('H8 D3 SK C2', 'C8 HA D7 C3'); both(t, 'auf'); assert.equal(t.state.phase, 'krieg'); assert.deepEqual(ids(t, 0), ['stechen']); both(t, 'stechen'); assert.equal(t.state.phase, 'umdrehen'); assert.ok(!/"(D3|SK|HA|D7)\./.test(JSON.stringify(t.view(0).zones)), 'alles verdeckt'); assert.equal(t.view(0).facts[1].value.de, '6 Karten');
  both(t, 'um', 'um', 'einsammeln'); assert.equal(t.state.phase, 'beute'); assert.ok(JSON.stringify(t.view(0).zones).includes('HA.0')); settle(t); assert.deepEqual(counts(t), [7, 1]); assert.deepEqual(t.state.stechen, [1, 0]); assert.equal(t.state.ass[0], true);
});

test('Zweimal gleich: Es wird noch einmal gestochen', () => {
  const t = exact('H8 D3 SK C4 HA C2', 'C8 H2 DK D4 D7 C3'); both(t, 'auf'); both(t, 'stechen'); both(t, 'um'); assert.equal(t.state.phase, 'krieg'); assert.equal(t.state.tiefe, 2); both(t, 'stechen'); both(t, 'um'); assert.deepEqual(counts(t), [11, 1]); assert.equal(t.state.doppelt[0], true);
});

test('Siegel: ein Ass im Stechen erbeutet, zweimal gestochen, alle Karten geholt', () => {
  const t = exact('H8 D3 SK C4 HA C2', 'C8 H2 DK D4 D7 C3'); t.state.zaehler = 59; both(t, 'auf'); both(t, 'stechen'); both(t, 'um'); both(t, 'stechen'); both(t, 'um'); assert.equal(t.roundOver, true); assert.deepEqual(t.result.feats, [['ass', 'doppelt'], []]);
  const u = exact('HQ HK', 'S9 S5'); both(u, 'auf'); both(u, 'auf'); assert.deepEqual(u.result.feats, [['alles'], []]);
});

test('Gleichstand nach Hausregel: drei verdeckt, jedes Mal eine mehr, nächste Karte, Farbe', () => {
  const three = exact('H8 D3 D4 D5 SK C2 C3', 'C8 H2 H3 H4 D7 C4 C5', { krieg: 3 }); both(three, 'auf'); both(three, 'stechen'); assert.equal(three.state.tisch[0].length, 5); both(three, 'um'); assert.deepEqual(counts(three), [12, 2]);
  const more = exact('H8 D3 SK C4 C5 HA C2', 'C8 H2 DK D4 D5 D7 C3', { krieg: 'mehr' }); both(more, 'auf'); both(more, 'stechen'); assert.equal(more.state.tisch[0].length, 3); both(more, 'um'); both(more, 'stechen'); assert.equal(more.state.tisch[0].length, 6);
  const next = exact('H8 D3 C2', 'C8 H2 C3', { krieg: 0 }); both(next, 'auf'); assert.equal(next.state.phase, 'bereit'); assert.match(next.view(0).prompt.de, /nächste Karte entscheidet/); both(next, 'auf'); assert.deepEqual(counts(next), [5, 1]);
  const suit = exact('H8 D3', 'C8 H2', { krieg: 'farbe' }); both(suit, 'auf'); assert.deepEqual(counts(suit), [1, 3]);
});

test('Im Stechen selbst aussuchen, welche Karte zählt', () => {
  const t = exact('H8 HA D3 D4 C2', 'C8 H2 H3 D7 C3', { krieg: 2, aussuchen: true }); both(t, 'auf'); both(t, 'stechen'); assert.deepEqual(ids(t, 0), ['um:0', 'um:1', 'um:2']); assert.deepEqual(t.legal(0).map((a) => a.card), ['?zu0-1', '?zu0-2', '?zu0-3']); both(t, 'um:0', 'um:2', 'einsammeln'); assert.deepEqual(t.state.offen, cs('HA D7')); assert.equal(t.state.sieger, 0);
});

test('Eine Sechs rettet das verlorene Stechen', () => {
  const t = exact('H8 D6 D3 C2', 'C8 H2 D7 C3', { retter: true }); both(t, 'auf'); both(t, 'stechen'); both(t, 'um', 'um', 'einsammeln'); assert.equal(t.view(0).prompt.de, 'Die Sechs rettet dich!'); settle(t); assert.deepEqual(counts(t), [7, 1]);
});

test('Zu wenig Karten zum Stechen: verloren, oder die letzte Karte entscheidet', () => {
  const t = exact('H8 D3', 'C8 H2 D7 C3'); both(t, 'auf'); assert.equal(t.roundOver, true); assert.deepEqual(t.result.points, [0, 1]); assert.match(t.result.notes[0].de, /nicht genug Karten/);
  const u = exact('H8 SK', 'C8 H2 D7 C3', { rest: 'letzte' }); both(u, 'auf'); both(u, 'stechen'); assert.deepEqual(u.state.tisch.map((x) => x.length), [2, 3]); both(u, 'um'); assert.deepEqual(counts(u), [5, 1]);
  const v = exact('H8', 'C8', { rest: 'letzte' }); both(v, 'auf'); assert.deepEqual(v.result.winners, [0, 1]); assert.equal(v.result.title.de, 'Unentschieden');
});

test('Besondere Karten: Joker, kleinste Karte, Trumpf, niedrige Karte gewinnt', () => {
  const cmp = (a, b, options = {}, trumpf = null) => { const t = exact('H8', 'C8', options); t.state.trumpf = trumpf; const x = game.compare(t.state, `${a}.0`, `${b}.0`); assert.ok(Math.sign(x) + Math.sign(game.compare(t.state, `${b}.0`, `${a}.0`)) === 0); return Math.sign(x); };
  assert.equal(cmp('X1', 'HA', { joker: true }), 1); assert.equal(cmp('X1', 'X2', { joker: true }), 0); assert.equal(cmp('X1', 'H2', { joker: true, frieden: true }), 1);
  assert.equal(cmp('H2', 'CA'), -1); assert.equal(cmp('H2', 'CA', { kleinste: 'ass' }), 1); assert.equal(cmp('H2', 'CK', { kleinste: 'ass' }), -1); assert.equal(cmp('H7', 'CA', { kleinste: 'ass', blatt: 32 }), 1); assert.equal(cmp('H2', 'CK', { kleinste: 'krieg' }), 0);
  assert.equal(cmp('H3', 'CK', {}, 'H'), 1); assert.equal(cmp('H3', 'HK', {}, 'H'), -1); assert.equal(cmp('H3', 'CK', { frieden: true }), 1); assert.equal(cmp('H3', 'D3', { frieden: true }), 0);
  assert.ok(new Table({ game, manifest, players: 2, options: { trumpf: true }, seed: 1 }).view(0).facts.some((f) => f.icon));
});

test('Bis zum Stechen läuft es von allein', () => {
  const t = exact('HQ HK H8 C2 C3', 'S9 S5 C8 C4 C5'); t.act(0, 'lauf'); assert.equal(t.view(0).prompt.de, 'Es geht von allein weiter bis zum Stechen'); t.act(1, 'auf'); settle(t); assert.deepEqual(t.turns(), [1]); t.act(1, 'auf'); settle(t); t.act(1, 'auf'); settle(t); assert.equal(t.state.phase, 'krieg'); assert.deepEqual(t.turns(), [0, 1], 'beim Stechen hält es an');
});

test('Extrahaufen: Gewonnenes kommt erst dran, wenn der Stapel leer ist', () => {
  const t = exact('HQ HK', 'S9 S5 C4 C3', { beute: 'haufen' }); both(t, 'auf'); assert.deepEqual(t.state.hands[0], cs('HK')); assert.equal(t.state.beute[0].length, 2); assert.equal(t.view(0).seats[0].badges[1].text.de, 'davon 2 Beute'); both(t, 'auf'); assert.equal(t.state.hands[0].length, 4); assert.equal(t.state.beute[0].length, 0);
});

test('Ende nach der eingestellten Zahl, bei gleich vielen Karten geht es weiter', () => {
  const t = exact('HQ HK H2 H3', 'S9 S5 C4 C5', { schluss: 30 }); t.state.zaehler = 29; both(t, 'auf'); assert.deepEqual(t.result.points, [1, 0]); assert.equal(t.result.lines[0].value.de, '5 Karten'); const u = exact('HQ H2 H3', 'S9 S5 C4 C5 C6', { schluss: 30 }); u.state.zaehler = 29; both(u, 'auf'); assert.equal(u.roundOver, false); both(u, 'auf'); assert.equal(u.roundOver, true); assert.deepEqual(u.result.winners, [1]);
  const v = exact('HQ HK H9', 'S9', { wertung: 'karten' }); both(v, 'auf'); assert.equal(v.result.title.de, '{s0} hat alle Karten'); assert.deepEqual(v.result.points, [2, 0]); assert.deepEqual(v.result.feats[0], ['alles']);
});

test('Karten auf der Hand: aussuchen, verdeckt halten, nachziehen, im Stechen entscheidet eine gewählte', () => {
  const t = exact('HA C3 H9 D6 SQ S5', 'SK D9 H4 C8 DJ H3', { hand: 3 }); assert.deepEqual(ids(t, 0), ['karte:HA.0', 'karte:C3.0', 'karte:H9.0']); t.act(0, 'karte:H9.0'); assert.ok(!JSON.stringify(t.view(1).zones).includes('H9.0'), 'die Wahl bleibt geheim'); assert.equal(t.view(1).seats[0].badges[0].text.de, 'hat gewählt');
  t.act(1, 'karte:D9.0'); settle(t); assert.equal(t.state.phase, 'krieg'); assert.deepEqual(game.held(t.state, 0), cs('HA C3 D6')); both(t, 'karte:HA.0', 'karte:C8.0', 'einsammeln'); assert.deepEqual(t.state.offen, cs('HA C8')); assert.deepEqual(t.state.verdeckt, [cs('SQ'), cs('DJ')], 'verdeckt kommt vom Stapel, nicht von der Hand'); settle(t); assert.deepEqual(counts(t), [9, 3]);
});

test('Gedachte Verteilungen: Gesehenes bleibt im richtigen Stapel, die eigene Hand stimmt', () => {
  const rng = makeRng(3); for (let seed = 1; seed <= 8; seed++) { const t = new Table({ game, manifest, players: 2, rounds: 1, seed, options: { hand: 1 + (seed % 3), beute: seed % 2 ? 'haufen' : 'unten' } }); while (!t.over) { if (t.auto()) { t.runAuto(); continue; } const seat = t.turns()[0]; const x = game.determinize(t.state, seat, rng); const all = (z) => [0, 1].map((i) => [...z.hands[i], ...z.beute[i], ...z.tisch[i].map((y) => y.card)]); assert.deepEqual(all(x).flat().sort(), all(t.state).flat().sort()); if (seed % 3) assert.deepEqual(game.held(x, seat), game.held(t.state, seat)); for (const i of [0, 1]) for (const c of t.state.hands[i]) if (!t.state.neu[c]) assert.ok(all(x)[i].includes(c)); t.act(seat, think(t, seat, brain, 2, rng)); } }
});

test('Zufallspartien mit allen Hausregeln ohne Auffälligkeit', () => { const { errors, steps } = checkGame({ game, manifest }, { rounds: 45, seed: 700 }); assert.deepEqual(errors, []); assert.ok(steps > 5000); });

/** Vorsprung in Standardfehlern mit drei Karten auf der Hand. */
function match(a, b, games) {
  const diffs = []; const rng = makeRng(4); for (let i = 0; i < games; i++) { const t = new Table({ game, manifest, players: 2, rounds: 1, seed: 40 + (i >> 1), dealer: 0, options: { hand: 3 } }); while (!t.over) { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, think(t, s, brain, (s + i) % 2 ? b : a, rng)); } } diffs.push((counts(t)[0] - counts(t)[1]) * (i % 2 ? -1 : 1)); }
  const mean = kit.sum(diffs) / games; return mean / Math.sqrt(kit.sum(diffs, (x) => (x - mean) ** 2) / (games - 1) / games);
}
test('Mit Karten auf der Hand gewinnen stärkere Stufen öfter', () => { assert.ok(match(2, 1, 100) > 2); assert.ok(match(3, 2, 140) > 1.5); });

test('Läuft im Taktgeber von allein durch', async () => {
  const table = new Table({ game, manifest, players: 2, rounds: 1, seed: 12 }); await new Promise((done, fail) => { const timer = setTimeout(() => fail(new Error('hängt')), 20000); const runner = new Runner({ table, pace: 0, seats: Array.from({ length: 2 }, () => ({ kind: 'ai', level: 2, brain, delay: 0 })), onUpdate: () => { if (table.over) { clearTimeout(timer); runner.stop(); done(); } } }); runner.start(); }); assert.ok(table.over);
});

/* Stufe 4: mit fester Zahl gedachter Partien, damit nichts an der Rechenzeit hängt. */
test('Profi: sticht hoch, wirft Niedriges ab und spielt mit allen Hausregeln zu Ende', () => {
  const profi = makeBrain(kit, { welten: 150, zeit: 1e6 }); const rng = makeRng(3); const t = exact('H8 SA C2 D4 D5 D6 D7 D9', 'C8 S3 S4 S5 S6 S7 S9 ST', { hand: 3 }); t.act(0, 'karte:H8.0'); t.act(1, 'karte:C8.0'); settle(t); assert.equal(t.state.phase, 'krieg'); assert.equal(think(t, 0, profi, 4, rng, { ms: 1e6 }), 'karte:SA.0', 'im Stechen zählt das Ass');
  const quick = makeBrain(kit, { welten: 4, zeit: 1e6 }); [{ hand: 2 }, { hand: 3, joker: true, krieg: 'mehr', retter: true }, { hand: 3, krieg: 0, beute: 'haufen', frieden: true, trumpf: true }, { hand: 2, krieg: 'farbe', wertung: 'karten', kleinste: 'ass', rest: 'letzte', schluss: 0 }, { krieg: 3, aussuchen: true }].forEach((o, i) => { const x = new Table({ game, manifest, players: 2, rounds: 1, seed: 90 + i, options: { schluss: 30, ...o } }); let n = 0; while (!x.over && n++ < 9000) { if (x.auto()) { x.runAuto(); continue; } const s = x.turns()[0]; const id = think(x, s, quick, 4, rng, { ms: 1e6 }); assert.ok(x.legal(s).some((a) => a.id === id)); x.act(s, id); } assert.ok(x.over, JSON.stringify(o)); });
});
