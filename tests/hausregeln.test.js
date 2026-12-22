import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { AUFWAND, ZIEL, laden, render } from '../tools/hausregeln-doku.mjs';
import { ERSTE_VERSION } from '../tools/spiele-doku.mjs';

const alles = await laden(); const { daten, manifeste } = alles;

test('Jede Hausregel ist vollständig, und ihr Name kommt je Spiel nur einmal vor', () => {
  for (const [id, regeln] of Object.entries(daten.games)) {
    assert.equal(new Set(regeln.map((r) => r.name)).size, regeln.length, `${id}: doppelter Name`);
    for (const r of regeln) {
      assert.ok(r.name && r.text.endsWith('.'), `${id}: ${r.name}`); assert.ok([1, 2, 3].includes(r.spread), `${id}: ${r.name}`);
      assert.equal([r.option, r.size, r.builtin].filter(Boolean).length, 1, `${id}: ${r.name} braucht entweder option, builtin oder size`); if (r.size) assert.ok(AUFWAND[r.size], `${id}: ${r.name}`);
    }
  }
});
test('Die Tabelle nennt genau die Einstellungen, die es in den Paketen gibt', () => {
  for (const id of ERSTE_VERSION) assert.ok(daten.games[id], `${id} fehlt in catalog/hausregeln.json`);
  for (const [id, regeln] of Object.entries(daten.games)) assert.deepEqual(regeln.map((r) => r.option).filter(Boolean).sort(), (manifeste[id]?.options || []).map((o) => o.id).sort(), id);
});
test('Empfehlungen zeigen auf vorhandene Regeln', () => { for (const n of daten.next) assert.ok(daten.games[n.game].some((r) => r.name === n.name), n.name); });
test('docs/HAUSREGELN.md ist aktuell (sonst: node tools/hausregeln-doku.mjs)', async () => assert.equal(await readFile(ZIEL, 'utf8'), render(alles)));
