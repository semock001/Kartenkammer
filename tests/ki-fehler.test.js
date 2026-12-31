/* Kein Gehirn darf stolpern: think() fängt Fehler ab und spielt einen Ersatzzug, das fällt am Tisch kaum auf. Hier schon. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { Table, kit, wake, makeRng, playerCounts, think } from '../core/runtime.js';

const root = new URL('../packs/games/', import.meta.url);
test('Alle Gehirne spielen mit gewürfelten Hausregeln ohne Fehler', { timeout: 600e3 }, async (t) => {
  const failed = new Set(); let id = ''; t.mock.method(console, 'warn', (...a) => { if (String(a[0]).startsWith('KI-Fehler')) failed.add(`${id}: ${a[1]?.stack?.split('\n').slice(0, 2).join(' ')}`); });
  for (id of readdirSync(root).sort()) {
    const manifest = JSON.parse(readFileSync(new URL(`${id}/paket.json`, root))); if (!manifest.ai) continue; const game = wake((await import(new URL(`${id}/${manifest.entry}`, root).href)).default); const brain = wake((await import(new URL(`${id}/${manifest.ai}`, root).href)).default);
    for (let i = 0; i < 6; i++) {
      const rng = makeRng(i + 1); const options = Object.fromEntries((i ? manifest.options || [] : []).map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : o.type === 'number' ? o.min + rng.int(o.max - o.min + 1) : rng.pick(o.choices).value]));
      const counts = playerCounts(manifest, options); const table = new Table({ game, manifest, players: counts[i % counts.length], options, rounds: 1, seed: i + 1 }); const until = performance.now() + 1500;
      for (let k = 0; k < 400 && !table.roundOver && performance.now() < until; k++) { if (table.auto()) { table.runAuto(); continue; } const s = table.turns()[0]; table.act(s, think(table, s, brain, 1 + (i % 3), rng)); }
    }
  }
  assert.deepEqual([...failed], []);
});
