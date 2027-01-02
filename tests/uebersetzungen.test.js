/* Wörterbücher, eigene Übersetzungen und die Frage, ob jeder Text eines Spiels übersetzbar ist. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { LANGS, isSource, problem } from '../app/sprache.js';
import { FORMAT, isCode, pack, unpack } from '../app/eigene.js';
import { deviceLanguage, speaksDevice } from '../app/store.js';
import { collect, games } from '../tools/sprachen/quelle.mjs';
import { dummy, play, real } from '../tools/sprachen/abdeckung.mjs';

const root = new URL('../sprachen/', import.meta.url); const json = (f) => JSON.parse(readFileSync(new URL(f, root)));
const source = collect(); const OTHERS = Object.keys(LANGS).filter((l) => !isSource(l));

test('Jede eingebaute Sprache hat Wörterbücher, und alle Platzhalter stimmen', () => {
  const index = json('index.json'); assert.deepEqual(Object.keys(index).sort(), [...OTHERS].sort());
  for (const lang of OTHERS) {
    assert.ok(index[lang].fertig >= 90, `${lang}: ${index[lang].fertig} %`);
    for (const f of index[lang].dateien) for (const [part, texts] of Object.entries(json(`${lang}/${f}`))) if (part !== 'geschlecht') for (const [en, x] of Object.entries(texts)) assert.equal(problem(en, x, lang), null, `${lang} ${f} ${part}: ${x}`);
  }
});

test('Die Vorlage für die App deckt alle Texte ab', () => {
  for (const id of ['app', ...games()]) assert.ok(existsSync(new URL(`quelle/${id}.json`, root)), id);
  const app = json('quelle/app.json').app; assert.equal(app['New game'], 'Neue Partie'); assert.equal(Object.keys(app).length, source.get('app').size); for (const d of Object.values(json('quelle/skat.json'))) for (const de of Object.values(d)) assert.doesNotMatch(de, /\$\{|=>/);
});

test('Was die Spiele anzeigen, ist übersetzbar', { timeout: 240e3 }, async () => {
  const t = dummy(source); const missing = []; let all = 0;
  for (const id of games()) { const seen = new Map(); await play(id, (en, de) => seen.set(en, de), { rounds: 3 }); t.open(id); for (const [en, de] of seen) { all++; const names = new Set(['and', 'or', ...(de.match(/\p{L}+/gu) || [])]); if ([...t.say(en).replace(/\{s\d\}/g, '').match(/\p{Script=Latin}{2,}/gu) || []].some((w) => !names.has(w))) missing.push(`${id}: ${en}`); } }
  assert.ok(all > 5000); assert.ok(missing.length <= all * 0.002, `${missing.length} von ${all}:\n${missing.slice(0, 20).join('\n')}`);
});

test('Farben und Bilder heißen je Kartenbild anders', () => {
  const t = real('es'); t.open('scopa'); const names = JSON.parse(readFileSync(new URL('../packs/cards/italienisches-blatt/paket.json', import.meta.url))).names;
  assert.equal(t.deck(t.say('King of clubs'), names), 'Rey de bastos'); assert.match(t.deck(t.say('A card takes the same value, or several that add up to it. Jack 8, queen 9, king 10.'), names), /[Ss]ota 8, caballo 9, rey 10/);
});

test('Erste Sprache des Geräts, die es gibt', () => {
  assert.equal(deviceLanguage(['pt-PT', 'en']), 'pt'); assert.equal(deviceLanguage(['is-IS', 'fr-CA', 'en']), 'fr'); assert.equal(deviceLanguage(['it-CH', 'fr']), 'it'); assert.equal(deviceLanguage(['ar-EG']), 'ar'); assert.equal(deviceLanguage(['tr-TR']), 'tr'); assert.equal(deviceLanguage(['is']), 'en'); assert.equal(deviceLanguage(['de-AT']), 'de');
});

test('Der Browser übersetzt nicht dazwischen, außer die Gerätesprache fehlt hier', async () => {
  const page = await readFile(new URL('../index.html', import.meta.url), 'utf8'); assert.match(page, /<html lang="de" translate="no">/); assert.match(page, /<meta name="google" content="notranslate">/);
  for (const l of ['de-DE', 'ar', 'pt-PT', 'zh-TW']) assert.equal(speaksDevice(l), true, l); for (const l of ['is-IS', 'nb']) assert.equal(speaksDevice(l), false, l);
});

test('Datei aus der Übersetzungswerkstatt: hin und zurück, Unbrauchbares bleibt draußen', () => {
  const texte = { app: { 'New game': 'Nuova partita', '{0} points': '{0} punti' }, skat: { 'Give up': 'Rinuncia' } }; const got = unpack(JSON.parse(JSON.stringify(pack('it', 'Italiano', texte, 'Chris')))); assert.deepEqual(got.texte, texte); assert.equal(got.anzahl, 3); assert.equal(got.schlecht, 0); assert.equal(got.von, 'Chris');
  const odd = unpack({ format: FORMAT, sprache: 'it', name: 'x'.repeat(99), texte: { app: { '{0} points': 'punti', a: 5, b: ' ' }, '../x': { a: 'b' } } }); assert.equal(odd.anzahl, 0); assert.equal(odd.schlecht, 4); assert.equal(odd.name.length, 40);
  for (const bad of [null, [], {}, { format: FORMAT, sprache: 'de', texte: {} }, { format: FORMAT, sprache: '../it', texte: {} }, { format: 'anders', sprache: 'it', texte: {} }]) assert.equal(unpack(bad).fehler, 'format');
  for (const c of ['it', 'pt-BR', 'zh-Hans', 'sr-Latn', 'fil']) assert.ok(isCode(c), c); for (const c of ['IT', 'i', 'it_IT', 'italiano', '']) assert.ok(!isCode(c), c);
});
