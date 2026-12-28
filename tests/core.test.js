import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { kit, makeRng, Table, Runner, RuleError, validateManifest, cleanOptions, goalOf, teamsOf, playerCounts, usualPlayers, buildDeck, trickWinner, fallbackBrain } from '../core/runtime.js';
import { loadPack, checkGame } from '../tools/pruefen.mjs';
import { zip, unzip } from '../app/zip.js';
import { SANDBOX_SCRIPT } from '../app/session/sandbox.js';

const bauern = await loadPack('packs/games/offiziersskat');

test('Zufall ist wiederholbar und speicherbar', () => {
  const a = makeRng(5); const b = makeRng(5); a(); b();
  assert.equal(a(), b());
  const c = makeRng(0); c.state = a.state; assert.equal(a(), c());
});
test('Kartenstapel hat die richtige Größe', () => {
  assert.equal(buildDeck({ suits: ['C', 'S', 'H', 'D'], ranks: ['9', 'T', 'J', 'Q', 'K', 'A'], copies: 2 }).length, 48);
  assert.equal(new Set(buildDeck({ copies: 2, jokers: 2 })).size, 108);
});
test('Stichgewinner: Gleichstand gewinnt die erste Karte, außer laterWins greift', () => {
  const s = (c) => (c[1] === 'A' ? 2 : 1);
  assert.equal(trickWinner(['CK.0', 'CA.0', 'CA.1'], s), 1);
  assert.equal(trickWinner(['CK.0', 'CA.0', 'CA.1'], s, () => true), 2);
});
test('Tisch: Speichern und Fortsetzen ergibt denselben Verlauf', () => {
  const t = new Table({ ...bauern, players: 2, seed: 11 });
  const step = (x) => { if (x.auto()) x.runAuto(); else { const s = x.turns()[0]; x.act(s, x.legal(s)[0].id); } };
  for (let i = 0; i < 20; i++) step(t);
  const u = Table.restore(JSON.parse(JSON.stringify(t.snapshot())), bauern);
  while (!t.roundOver) step(t); while (!u.roundOver) step(u);
  assert.deepEqual(t.result, u.result);
});
test('Tisch lehnt unerlaubte Züge ab', () => {
  const t = new Table({ ...bauern, players: 2, seed: 3 });
  assert.throws(() => t.act(t.turns()[0], 'play:XX'), RuleError);
  assert.throws(() => t.act(1 - t.turns()[0], 'trump:C'), RuleError);
});
test('Runner spielt eine Partie nur mit KI zu Ende', async () => {
  const table = new Table({ ...bauern, players: 2, rounds: 1, seed: 9 });
  await new Promise((resolve) => { const r = new Runner({ table, pace: 0, seats: [0, 1].map(() => ({ kind: 'ai', level: 1, brain: bauern.brain, delay: 0 })), onUpdate: () => { if (table.roundOver) { r.stop(); resolve(); } } }); r.start(); });
  assert.equal(table.over, true);
});
test('Ansicht verrät die Stufen des Ansagers nicht vorab', () => {
  for (let seed = 0; seed < 40; seed++) {
    const t = new Table({ ...bauern, players: 2, seed });
    t.act(t.turns()[0], 'trump:G');
    const known = t.view(0).zones.flatMap((z) => z.cards).filter((c) => c.face?.[1] === 'J').length;
    assert.ok(t.view(0).score.right <= known + 2);
  }
});
test('Optionen werden bereinigt', () => {
  const clean = cleanOptions(bauern.manifest, { kontra: 0, wertung: 'quatsch', fremd: 1 }); assert.deepEqual([clean.kontra, clean.wertung, 'fremd' in clean], [false, 'skat', false]);
});
test('Manifest-Prüfung nennt Fehler und erkennt gute Pakete', async () => {
  assert.ok(validateManifest({}).length > 3);
  assert.ok(validateManifest({ ...bauern.manifest, entry: '../../x.js' }).length === 1);
  for (const { path, manifest } of JSON.parse(await readFile('packs/index.json', 'utf8'))) assert.deepEqual(validateManifest(manifest), [], path);
});
test('Mau-Mau besteht die Prüfung und die allgemeine KI spielt mit', async () => {
  const mau = await loadPack('packs/games/mau-mau');
  assert.deepEqual(checkGame(mau, { rounds: 30 }).errors, []);
  const t = new Table({ ...mau, players: 3, rounds: 1, seed: 2 }); const rng = makeRng(1);
  while (!t.over) { const s = t.turns()[0]; t.act(s, fallbackBrain.choose({ seat: s, legal: t.legal(s), rng, level: 1, game: mau.game, sample: () => t.sample(s, rng) })); }
  assert.ok(t.totals.some((x) => x > 0));
});
test('ZIP schreiben und lesen', async () => {
  const files = await unzip(await zip({ 'a/paket.json': '{}', 'a/ä.txt': 'Größe' }).arrayBuffer());
  assert.equal(new TextDecoder().decode(files['a/ä.txt']), 'Größe');
  await assert.rejects(unzip(new ArrayBuffer(40)));
});
test('Prüfwert des Sandbox-Skripts steht in index.html', async () => {
  assert.ok((await readFile('index.html', 'utf8')).includes(createHash('sha256').update(SANDBOX_SCRIPT).digest('base64')));
});
test('kit ist gegen Veränderung geschützt', () => { assert.ok(Object.isFrozen(kit)); });

test('Hausregeln, die von einer anderen abhängen, gelten nur mit ihr. Punktziel 0 heißt feste Runden', () => {
  const m = { goal: 'ziel', options: [{ id: 'a', type: 'toggle', default: false }, { id: 'b', type: 'toggle', default: false, needs: { a: true } }, { id: 'ziel', type: 'choice', default: 0, choices: [{ value: 0 }, { value: 50 }] }] };
  assert.deepEqual(cleanOptions(m, { b: true }), { a: false, b: false, ziel: 0 }); assert.deepEqual(cleanOptions(m, { a: true, b: true }).b, true);
  assert.equal(goalOf(m, { ziel: 0 }), null); assert.equal(goalOf(m, { ziel: 50 }), 50);
  const zwei = { goal: ['kurz', 'lang'], options: [{ id: 'art', type: 'choice', default: 'x', choices: [{ value: 'x' }, { value: 'y' }] }, { id: 'kurz', type: 'choice', default: 50, choices: [{ value: 50 }], needs: { art: 'x' } }, { id: 'lang', type: 'choice', default: 500, choices: [{ value: 500 }], needs: { art: 'y' } }] }; assert.equal(goalOf(zwei, {}), 50); assert.equal(goalOf(zwei, { art: 'y' }), 500);
});

test('Spielerzahl: Eine Spielart kann festlegen, wie viele mitspielen', () => {
  const m = { players: { min: 2, max: 5, usual: 4 }, options: [{ id: 'art', type: 'choice', default: 'viele', choices: [{ value: 'viele' }, { value: 'duell', players: [2] }] }, { id: 'extra', type: 'choice', default: 'nein', needs: { art: 'viele' }, choices: [{ value: 'nein' }, { value: 'ja', players: [4, 5] }] }] };
  assert.deepEqual(playerCounts(m), [2, 3, 4, 5]); assert.deepEqual(playerCounts(m, {}), [2, 3, 4, 5]); assert.deepEqual(playerCounts(m, { art: 'duell' }), [2]); assert.equal(usualPlayers(m, { art: 'duell' }), 2); assert.equal(usualPlayers(m, {}), 4);
  assert.deepEqual(playerCounts(m, { extra: 'ja' }), [4, 5]); assert.deepEqual(playerCounts(m, { art: 'duell', extra: 'ja' }), [2], 'eine verdeckte Option zählt nicht');
});

test('Teams: Partner sitzen sich gegenüber, gemeinsam vorn ist kein Gleichstand', () => {
  assert.deepEqual(teamsOf({ teams: { 4: 2 } }, 4), [0, 1, 0, 1]); assert.equal(teamsOf({ teams: { 4: 2 } }, 3), null);
  const wahl = { options: [{ id: 'partner', type: 'choice', default: 'paare', choices: [{ value: 'paare' }, { value: 'einzeln' }] }, { id: 'ziel', type: 'choice', default: 500, choices: [{ value: 500 }], needs: { partner: 'paare' } }], goal: 'ziel', teams: [{ needs: { partner: 'einzeln' } }, { 4: 2 }] };
  assert.deepEqual(teamsOf(wahl, 4, {}), [0, 1, 0, 1]); assert.equal(teamsOf(wahl, 4, { partner: 'einzeln' }), null); assert.equal(goalOf(wahl, {}), 500); assert.equal(goalOf(wahl, { partner: 'einzeln' }), null);
  const punkte = [[60, 40, 60, 40], [40, 60, 40, 60]]; let n = 0; const game = { setup: () => ({ n: n++ }), turn: () => null, legal: () => [], apply() {}, view: () => ({ zones: [], seats: [] }), result: (s) => ({ points: punkte[s.n % 2], winners: [] }) };
  const t = new Table({ game, manifest: { goal: 'z', teams: { 4: 2 }, options: [{ id: 'z', type: 'choice', default: 100, choices: [{ value: 100 }] }] }, players: 4, seed: 1 });
  assert.ok(!t.over); t.nextRound(); assert.deepEqual(t.totals, [100, 100, 100, 100]); assert.ok(!t.over, 'beide Teams gleichauf: weiter'); t.nextRound(); assert.ok(t.over, 'ein Team vorn');
});
