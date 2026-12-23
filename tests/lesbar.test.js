/* Schriftgröße und die gut lesbaren Kartensets. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
globalThis.fetch = async (u) => ({ ok: true, json: async () => JSON.parse(readFileSync(new URL(u, root), 'utf8')) });
const packs = await import('../app/packs.js'); await packs.loadPacks();
const { settings, setSetting, TEXT_SIZES, textScale } = await import('../app/store.js');
const png = (file) => { const b = readFileSync(new URL(file, root)); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; };

test('Jede Schriftgröße in den Stilen wächst mit, nur große Zierschrift bleibt fest', () => {
  for (const f of readdirSync(new URL('app/styles', root))) {
    const css = readFileSync(new URL(`app/styles/${f}`, root), 'utf8');
    for (const [rule, px] of css.matchAll(/(?:font-size: |font: (?:\d+ )?)([\d.]+)px/g)) assert.ok(Number(px) >= 40, `${f}: „${rule}“ wächst nicht mit, nimm calc(${px}px * var(--z))`);
  }
  assert.deepEqual(TEXT_SIZES, [1, 1.15, 1.3]); const before = settings.text; setSetting('text', 2); assert.equal(textScale(), 1.3); setSetting('text', 99); assert.equal(textScale(), 1); setSetting('text', before);
});

test('Glatt und Großdruck: vollständig, in beiden Buchstabensätzen, Bild und Maße passen', () => {
  const std = packs.pack('kammerblatt').manifest.sheet.order.slice().sort();
  for (const id of ['glatt', 'glatt-int', 'grossdruck', 'grossdruck-int']) {
    const m = packs.pack(id).manifest; assert.deepEqual(m.sheet.order.slice().sort(), std, id); assert.equal(m.letters.J, id.endsWith('-int') ? 'J' : 'B'); assert.equal(m.letters.Q, id.endsWith('-int') ? 'Q' : 'D');
    const { w, h } = png(`packs/cards/${id}/${m.sheet.image}`); assert.equal(w, m.size.w * m.sheet.columns); assert.equal(h, m.size.h * Math.ceil(m.sheet.order.length / m.sheet.columns)); assert.ok(Math.abs(m.size.h / m.size.w - 1.4) < 0.001);
  }
  const c = packs.pack('glatt').manifest; assert.ok(!c.pixelated); for (const box of Object.values(c.corner)) { assert.equal(box.length, 4); assert.ok(box[0] + box[2] < 26 && box[1] + box[3] < 45); }
});

test('Die Sprache bestimmt die Buchstaben, fremde Sets bleiben, wie sie sind', () => {
  const { lang } = settings; settings.lang = 'de'; assert.equal(packs.inLanguage('glatt-int'), 'glatt'); assert.equal(packs.inLanguage('grossdruck'), 'grossdruck'); assert.equal(packs.inLanguage('deutsches-blatt'), 'deutsches-blatt');
  settings.lang = 'en'; assert.equal(packs.inLanguage('glatt'), 'glatt-int'); assert.equal(packs.inLanguage('grossdruck'), 'grossdruck-int'); assert.equal(packs.inLanguage('deutsches-blatt'), 'deutsches-blatt'); assert.equal(packs.familyOf('glatt-int'), 'glatt'); assert.equal(packs.familyOf(''), ''); settings.lang = lang;
});
