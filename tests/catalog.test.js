import test from 'node:test';
import { LANGS } from '../app/sprache.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildDeck } from '../core/runtime.js';
import { GROESSEN, KATEGORIEN, SPIELBAR, render, spieler } from '../tools/spiele-doku.mjs';

const lesen = (datei) => readFile(new URL(`../${datei}`, import.meta.url), 'utf8');
const games = JSON.parse(await lesen('catalog/games.json'));
const ids = games.map((g) => g.id);

/** Zählt Wörter ohne Markdown-Zeichen und Listennummern. */
const woerter = (text) => text.replace(/^\s*(?:-|\d+\.|#+)\s/gm, ' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

function text(wert, wo) {
  assert.equal(typeof wert, 'string', `${wo} fehlt`);
  assert.ok(wert.trim().length > 0, `${wo} ist leer`);
  assert.equal(wert, wert.trim(), `${wo} hat Leerzeichen am Rand`);
}
function zweisprachig(wert, wo) {
  // Weitere Sprachen stehen nur da, wo das englische Wort noch etwas anderes heißt (Hearts, Spades, Solitaire)
  assert.deepEqual(Object.keys(wert ?? {}).filter((k) => !Object.hasOwn(LANGS, k) || k === 'de' || k === 'en').sort(), ['de', 'en'], `${wo} braucht de und en`);
  text(wert.de, `${wo}.de`);
  text(wert.en, `${wo}.en`);
}

test('genau 50 Spiele mit eindeutigen Kennungen und den Plätzen 1 bis 50', () => {
  assert.equal(games.length, 50);
  assert.equal(new Set(ids).size, 50);
  assert.deepEqual(games.map((g) => g.place), Array.from({ length: 50 }, (_, i) => i + 1));
  for (const id of ids) assert.match(id, /^[a-z0-9][a-z0-9-]{1,39}$/);
  for (const id of ['skat', 'doppelkopf', 'offiziersskat', 'mau-mau']) assert.ok(ids.includes(id), `${id} fehlt`);
  for (const sprache of ['de', 'en']) assert.equal(new Set(games.map((g) => g.name[sprache])).size, 50, `doppelter Name (${sprache})`);
});

test('Pflichtfelder in beiden Sprachen', () => {
  for (const g of games) {
    zweisprachig(g.name, `${g.id}.name`);
    zweisprachig(g.deck, `${g.id}.deck`);
    zweisprachig(g.summary, `${g.id}.summary`);
    zweisprachig(g.blurb, `${g.id}.blurb`);
    if (g.origin !== undefined) zweisprachig(g.origin, `${g.id}.origin`);
    assert.ok(Array.isArray(g.aka), `${g.id}.aka`);
    g.aka.forEach((a, i) => text(a, `${g.id}.aka[${i}]`));
  }
});

test('Längen: Kurztext höchstens 110 Zeichen, Klappentext 90 bis 170 Wörter', () => {
  for (const g of games) for (const sprache of ['de', 'en']) {
    const kurz = g.summary[sprache].length;
    assert.ok(kurz <= 110, `${g.id}.summary.${sprache}: ${kurz} Zeichen`);
    const lang = woerter(g.blurb[sprache]);
    assert.ok(lang >= 90 && lang <= 170, `${g.id}.blurb.${sprache}: ${lang} Wörter`);
    assert.match(g.blurb[sprache], /^## /m, `${g.id}.blurb.${sprache} hat keine Zwischenüberschrift`);
  }
});

test('Kategorien, Spielerzahlen, Karten und Schwierigkeit sind gültig', () => {
  for (const g of games) {
    assert.ok(g.category in KATEGORIEN, `${g.id}: Kategorie ${g.category}`);
    assert.ok(g.players.length > 0, `${g.id}: Spielerzahl fehlt`);
    assert.ok(g.players.every((n) => Number.isInteger(n) && n >= 1 && n <= 8), `${g.id}: Spielerzahl 1 bis 8`);
    assert.deepEqual(g.players, [...new Set(g.players)].sort((a, b) => a - b), `${g.id}: Spielerzahlen aufsteigend und ohne Doppelte`);
    assert.ok(Number.isInteger(g.cards) && g.cards >= 20 && g.cards <= 416, `${g.id}: Kartenzahl`);
    assert.ok(Number.isInteger(g.difficulty) && g.difficulty >= 1 && g.difficulty <= 5, `${g.id}: Schwierigkeit`);
    assert.ok(Number.isInteger(g.minutes) && g.minutes > 0, `${g.id}: Dauer`);
    assert.equal(g.category === 'patience', g.players.length === 1 && g.players[0] === 1, `${g.id}: Patiencen spielt man allein`);
  }
  for (const kategorie of Object.keys(KATEGORIEN)) assert.ok(games.some((g) => g.category === kategorie), `kein Spiel in ${kategorie}`);
});

test('Aufwand ist vollständig, Größe und Tage passen zusammen', () => {
  for (const g of games) {
    const { size, days, rules, ai, ui, needs } = g.effort;
    assert.ok(size in GROESSEN, `${g.id}: Größe ${size}`);
    const [von, bis] = GROESSEN[size];
    assert.ok(days >= von && days <= bis, `${g.id}: ${days} Tage passen nicht zu ${size}`);
    text(rules.de, `${g.id}.effort.rules.de`);
    text(ai.de, `${g.id}.effort.ai.de`);
    text(ui.de, `${g.id}.effort.ui.de`);
    assert.ok(Array.isArray(needs), `${g.id}.effort.needs`);
  }
});

test('Angaben zu den spielbaren Spielen passen zu ihren Paketen', async () => {
  for (const id of SPIELBAR) {
    const g = games.find((x) => x.id === id);
    const paket = JSON.parse(await lesen(`packs/games/${id}/paket.json`));
    assert.equal(g.name.de, paket.name.de);
    const zahlen = Array.isArray(paket.players) ? paket.players : Array.from({ length: paket.players.max - paket.players.min + 1 }, (_, i) => paket.players.min + i);
    assert.deepEqual(g.players, zahlen);
    assert.equal(g.category, paket.category);
    assert.equal(g.difficulty, paket.difficulty);
    const blatt = paket.deck.faces?.length ?? paket.deck.suits.length * paket.deck.ranks.length;
    assert.equal(g.cards, (blatt + paket.deck.jokers + (paket.deck.tarock ? 22 : 0)) * paket.deck.copies);
    const karten = buildDeck(paket.deck);
    assert.equal(karten.length, g.cards, `${id}: buildDeck baut eine andere Zahl von Karten`);
    assert.equal(new Set(karten).size, g.cards, `${id}: Eine Karte kommt doppelt vor`);
  }
});

test('Spielerzahlen werden lesbar geschrieben', () => {
  assert.equal(spieler([4]), '4');
  assert.equal(spieler([3, 4]), '3 oder 4');
  assert.equal(spieler([2, 4]), '2 oder 4');
  assert.equal(spieler([2, 3, 4, 5]), '2–5');
});

test('docs/SPIELE.md ist aktuell (sonst: node tools/spiele-doku.mjs)', async () => {
  assert.ok(await lesen('docs/SPIELE.md') === render(games), 'docs/SPIELE.md passt nicht zu catalog/games.json');
});
