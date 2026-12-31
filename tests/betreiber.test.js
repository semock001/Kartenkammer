/* Impressum und Datenschutz: Die eigenen Angaben stehen nur auf den eigenen Seiten, überall sonst die Vorlage. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { betreiber, fillIn, operator } from '../app/betreiber.js';

const doc = (name) => readFileSync(new URL(`../docs/${name}.md`, import.meta.url), 'utf8');

test('Die Angaben gelten nur unter den eigenen Adressen', () => {
  for (const at of betreiber.at) { globalThis.location = { hostname: at }; assert.equal(operator(), betreiber); }
  for (const at of ['localhost', '192.168.1.20', 'karten.example.de', 'jemand.github.io', '']) { globalThis.location = { hostname: at }; assert.equal(operator(), null, at); }
  for (const key of ['server', 'name', 'mail', 'hoster', 'postfach']) assert.ok(betreiber[key]?.length > 3, key); assert.ok(betreiber.anschrift.length >= 2);
});

test('Ausgefüllt bleibt keine Lücke und kein Hinweis für Betreiber', () => {
  for (const name of ['IMPRESSUM', 'DATENSCHUTZ']) {
    const text = fillIn(doc(name), betreiber); assert.doesNotMatch(text, /\*\[|<!--|Vorlage|undefined|betreiber\.js/); assert.ok(text.includes(betreiber.mail)); assert.ok(text.includes(betreiber.anschrift.at(-1)));
  }
  assert.match(fillIn(doc('DATENSCHUTZ'), betreiber), /Kontaktformular/);
});

test('Auf fremden Servern steht die Vorlage, ohne fremden Namen und ohne Kontaktformular', () => {
  for (const name of ['IMPRESSUM', 'DATENSCHUTZ']) {
    const raw = doc(name); const text = fillIn(raw, null); assert.match(text, /Vorlage/); assert.doesNotMatch(text, /\*\[|<!--|undefined/);
    for (const mine of [betreiber.name, betreiber.mail, ...betreiber.anschrift]) assert.ok(!raw.includes(mine), 'gehört in app/betreiber.js, nicht in die Vorlage');
  }
  assert.doesNotMatch(fillIn(doc('DATENSCHUTZ'), null), /## Kontaktformular/);
});
