import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { LANGS } from '../app/sprache.js';

const dir = new URL('../assets/flags/', import.meta.url);

test('Jede Sprache hat eine Fahne in der richtigen Größe, und keine Fahne ist übrig', () => {
  assert.deepEqual(readdirSync(dir).sort(), Object.keys(LANGS).map((l) => `${l}.png`).sort(), 'tools/grafik/fahnen.py ergänzen und laufen lassen');
  for (const l of Object.keys(LANGS)) { const b = readFileSync(new URL(`${l}.png`, dir)); assert.equal(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`, '24x16', l); }
});

test('Die Sprache steht am Fahnenknopf im Regal und in der Begrüßung, nicht in den Einstellungen', () => {
  const ui = (n) => readFileSync(new URL(`../app/ui/${n}.js`, import.meta.url), 'utf8');
  for (const n of ['shelf', 'willkommen']) assert.match(ui(n), /languageButton\(app/, n); assert.doesNotMatch(ui('settings'), /changeLanguage|languageButton/);
  const bar = ui('shelf'); assert.ok(bar.indexOf('openSettings(app)') < bar.indexOf('languageButton(app)') && bar.indexOf('languageButton(app)') < bar.indexOf(', search)'));
});
