/* Fassung: überall dieselbe Nummer, und die App erkennt ältere Server. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { APP_DATE, APP_VERSION, isOlder } from '../app/config.js';
import { STAND } from '../app/stand.js';

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), 'utf8');

test('App, package.json, package-lock.json und CHANGELOG.md nennen dieselbe Fassung', async () => {
  const lock = JSON.parse(await read('package-lock.json'));
  assert.equal(JSON.parse(await read('package.json')).version, APP_VERSION); assert.equal(lock.version, APP_VERSION); assert.equal(lock.packages[''].version, APP_VERSION);
  const [, version, day] = /^## (\d+\.\d+\.\d+) \((.+)\)$/m.exec(await read('CHANGELOG.md')); assert.equal(version, APP_VERSION);
  assert.equal(day, new Date(`${APP_DATE}T12:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }));
});

test('Die Kennung gehört zum Stand der Offline-Dateien', async () => { assert.match(STAND, /^[\da-f]{7}$/); assert.ok((await read('sw.js')).includes(`kartenkammer-${STAND}`)); });

test('Android nimmt die Nummer aus package.json', async () => {
  assert.match(await read('android/app/build.gradle'), /versionName new groovy\.json\.JsonSlurper\(\)\.parse\(file\('\.\.\/\.\.\/package\.json'\)\)\.version/); assert.doesNotMatch(await read('.github/workflows/android.yml'), /Fassung \d/);
});

test('Älter oder nicht', () => {
  for (const [a, b] of [['1.0.0', '1.1.0'], ['1.9.0', '1.10.0'], ['1.1.0', '1.1.1'], ['1.9.9', '2.0.0'], ['1.0.0-test.41', '1.1.0']]) { assert.equal(isOlder(a, b), true, `${a} < ${b}`); assert.equal(isOlder(b, a), false, `${b} > ${a}`); }
  for (const [a, b] of [['1.1.0', '1.1.0'], ['1.1.0-test.42', '1.1.0'], ['1.1', '1.1.0']]) assert.equal(isOlder(a, b), false);
});
