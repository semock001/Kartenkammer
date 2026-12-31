/* Die Begrüßung kommt genau einmal, und nur bei Leuten, die wirklich neu sind. */
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document ??= Object.assign(new EventTarget(), { hidden: false }); globalThis.addEventListener ??= () => {}; globalThis.location ??= new URL('https://karten.example/');
const { isNew } = await import('../app/ui/willkommen.js');
const { write, setSetting } = await import('../app/store.js');

test('Begrüßt wird nur, wer neu ist', () => {
  assert.equal(isNew(), true);
  setSetting('name', 'Anna'); assert.equal(isNew(), false); setSetting('name', '');
  assert.equal(isNew(), true); write('willkommen', true); assert.equal(isNew(), false);
});
