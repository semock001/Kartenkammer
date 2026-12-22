import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { kit, makeRng, Table, Runner, RuleError, validateManifest, cleanOptions, buildDeck, trickWinner, fallbackBrain } from '../core/runtime.js';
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
  assert.deepEqual(cleanOptions(bauern.manifest, { kontra: 0, wertung: 'quatsch', fremd: 1 }), { kontra: false, wertung: 'skat' });
});
test('Manifest-Prüfung nennt Fehler und erkennt gute Pakete', async () => {
  assert.ok(validateManifest({}).length > 3);
  assert.ok(validateManifest({ ...bauern.manifest, entry: '../../x.js' }).length === 1);
  for (const { path, manifest } of JSON.parse(await readFile('packs/index.json', 'utf8'))) assert.deepEqual(validateManifest(manifest), [], path);
});
test('Beispielspiel Mau-Mau besteht die Prüfung und die allgemeine KI spielt mit', async () => {
  const mau = await loadPack('examples/mau-mau');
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
