/*
 * Schwimmen: alle Hausregeln, einzeln in gebauten Lagen und gemischt in ganzen Partien.
 * Aufruf: node --test tests/schwimmen-hausregeln.test.js
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, makeRng, validateManifest, cleanOptions, defaultOptions, playerCounts, think, clone, seatNames } from '../core/runtime.js';
import makeGame from '../packs/games/schwimmen/game.js';
import makeBrain from '../packs/games/schwimmen/ai.js';

const folder = new URL('../packs/games/schwimmen/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('paket.json', folder), 'utf8'));
const game = makeGame(kit);
const brain = makeBrain(kit);
const { value } = game.tools;

/* ------------------------------------------------------------------ */
/* Hilfen                                                               */
/* ------------------------------------------------------------------ */
/** „HK HK“ wird zu HK.0 und HK.1: Doppelte Blätter bekommen das zweite Exemplar. */
const cards = (text, used = {}) => (text ? text.split(' ') : []).map((f) => { used[f] = (used[f] ?? -1) + 1; return `${f}.${used[f]}`; });
const rules = (options = {}) => ({ ...defaultOptions(manifest), ...options });
const worth = (text, options) => value(cards(text), rules(options));
/** Tisch, an dem Sitz 0 dran ist: Der letzte Sitz gibt, ohne Geberwahl. */
function setup(hands, open, options = {}, { stock = '', more = {} } = {}) {
  const n = hands.length; const table = new Table({ game, manifest, players: n, rounds: 1, seed: 3, dealer: n - 1, options: { geberwahl: false, ...options } });
  const s = table.state; const used = {}; s.hands = hands.map((h) => cards(h, used)); s.table = cards(open, used);
  const next = cards(stock, used); const gone = new Set([...s.hands.flat(), ...s.table, ...next]);
  s.stock = [...next, ...kit.buildDeck(s.deck).filter((c) => !gone.has(c))];
  Object.assign(s, { phase: 'play', turn: 0, knocker: null, last: [], passes: 0, zug: 0, losers: [], reason: null, known: s.hands.map(() => []), pick: null, nach: false, ...more });
  if (!('lives' in more)) s.lives = s.lives.map(() => options.leben || 3);
  if (s.konto) s.konto = s.konto.map(() => 0);
  s.out = []; s.feuer = undefined; delete s.feuer;
  return table;
}
const seat = (table) => table.turns()[0];
const ids = (table) => table.legal(seat(table)).map((a) => a.id);
const buttons = (table) => ids(table).filter((id) => !id.includes(':')).join(' ');
/** Aktionen des Sitzes am Zug; „H7>CA“ tauscht Karte gegen Karte. */
function act(table, ...list) {
  let events = [];
  for (const a of list) for (const id of a.includes('>') ? [`hand:${a.split('>')[0]}.0`, `tisch:${a.split('>')[1]}.0`] : [a]) events = table.act(seat(table), id);
  return events;
}
const next = (table) => { while (table.auto()) table.runAuto(); while (table.state.phase === 'show') table.act(seat(table), 'weiter'); };
const prompt = (table, s = 0) => table.view(s).prompt.de;

/* ------------------------------------------------------------------ */
/* Beschreibung                                                         */
/* ------------------------------------------------------------------ */
test('paket.json ist gültig, die Texte haben keine Gedankenstriche', async () => {
  assert.deepEqual(validateManifest(manifest), []);
  for (const o of manifest.options) { assert.ok(o.help?.de && o.help.en, o.id); assert.ok(!/[–—]/.test(JSON.stringify(o)), o.id); }
  for (const file of Object.values(manifest.rules)) assert.ok(!/[–—]/.test(await readFile(new URL(file, folder), 'utf8')), file);
  assert.deepEqual(defaultOptions(manifest), { spielart: 31, wertung: 'leben', leben: 3, ohneschwimmen: false, gibt: 'reihum', blatt: 32, geberwahl: true, drilling: true, alle: 'frei', mehrere: false, schieben: 'neu', klopfen: 'sofort', nachtausch: false, letzter: 'einer', gleichstand: 'alle', falsch: false, einunddreissig: 'sofort', feuer: 'eins' });
});

/* ------------------------------------------------------------------ */
/* Kartenwerte                                                          */
/* ------------------------------------------------------------------ */
test('Kartenwerte bis 31: Farbe, Drilling, Feuer', () => {
  assert.equal(worth('HA H8 DK'), 19); assert.equal(worth('CQ SQ HQ'), 30.5); assert.equal(worth('HA HK HT'), 31); assert.equal(worth('HA SA DA'), 32);
});
test('Ohne 30½ zählen nur Farben, drei Asse bleiben Feuer', () => {
  assert.equal(worth('CQ SQ HQ', { drilling: false }), 10); assert.equal(worth('HA SA DA', { drilling: false }), 32);
  const table = setup(['CQ SQ HQ', 'D7 D8 C9'], 'S7 S8 H9', { drilling: false });
  act(table, 'klopfen', 'schieben');
  assert.deepEqual(table.state.losers, [0], '10 Punkte sind weniger als 15');
});
test('Ohne Feuer sind drei Asse nur drei Gleiche, das Blatt geht weiter', () => {
  assert.equal(worth('HA SA DA', { feuer: 'nie' }), 30.5); assert.equal(worth('HA SA DA', { feuer: 'nie', drilling: false }), 11);
  const table = setup(['HA SA C7', 'D7 D8 C9'], 'DA S8 H9', { feuer: 'nie' });
  act(table, 'C7>DA'); assert.equal(table.state.phase, 'play');
});
test('Zwei Kartenspiele: Eine Farbe zählt höchstens 31, zwei gleiche Asse sind kein Feuer', () => {
  assert.equal(worth('HA HA HT', { blatt: 64 }), 31); assert.equal(worth('HA HA H7', { blatt: 64 }), 29); assert.equal(worth('HA HA SA', { blatt: 64 }), 32); assert.equal(worth('H7 H7 H7', { blatt: 104 }), 30.5);
});
test('Größeres Blatt: 32, 52, 64 oder 104 Karten, kleine zählen ihre Zahl', () => {
  for (const [blatt, n] of [[32, 32], [52, 52], [64, 64], [104, 104]]) {
    const { state } = new Table({ game, manifest, players: 8, seed: 5, options: { blatt } }); const all = [...state.hands.flat(), ...state.table, ...state.extra, ...state.stock];
    assert.deepEqual([all.length, new Set(all).size], [n, n]);
  }
  assert.equal(worth('H2 H3 H6', { blatt: 52 }), 11);
});

/* ------------------------------------------------------------------ */
/* Bis 41                                                               */
/* ------------------------------------------------------------------ */
test('Bis 41: vier Karten, 41, 40½ für vier Gleiche, Feuer mit vier Assen', () => {
  const o = { spielart: 41 };
  assert.equal(worth('HA HK HQ HT', o), 41); assert.equal(worth('C7 S7 H7 D7', o), 40.5); assert.equal(worth('CA SA HA DA', o), 42); assert.equal(worth('CQ SQ HQ D7', o), 10, 'drei Gleiche zählen hier nichts');
  const table = setup(['HA HK HQ C7', 'D7 D8 D9 S7', 'C8 C9 S8 S9'], 'HT CT ST DT', o);
  assert.ok(table.state.hands.every((h) => h.length === 4)); assert.match(table.legal(0).find((a) => a.id === 'alle').label.de, /Alle vier/);
  const events = act(table, 'C7>HT');
  assert.ok(events.some((e) => e.text?.de === 'Einundvierzig!')); assert.equal(table.state.reason, 'schnauz'); assert.deepEqual(table.state.losers, [2], '17 ist weniger als 24');
  assert.match(prompt(table), /^41! Ein Leben weg/);
});
test('Bis 41 reichen 32 Karten nur für sechs, danach sind es von selbst 52', () => {
  const size = (players) => { const { state: s } = new Table({ game, manifest, players, seed: 2, options: { spielart: 41 } }); return s.hands.flat().length + s.table.length + s.extra.length + s.stock.length; };
  assert.deepEqual([2, 6, 7, 8].map(size), [32, 32, 52, 52]);
});

/* ------------------------------------------------------------------ */
/* Tauschen und Schieben                                                */
/* ------------------------------------------------------------------ */
test('Alle drei tauschen heißt klopfen: Die anderen sind noch einmal dran', () => {
  const table = setup(['C7 S8 D9', 'H7 S9 D7', 'C8 H8 DT'], 'HA HK C9', { alle: 'klopft' });
  assert.match(table.legal(0).find((a) => a.id === 'alle').label.de, /klopfen/);
  act(table, 'alle');
  assert.equal(table.state.knocker, 0); assert.deepEqual(table.state.last, [1, 2]);
  assert.match(table.legal(1).find((a) => a.id === 'alle').label.de, /Alle drei tauschen/, 'nach dem Klopfen ist es ein gewöhnlicher Tausch');
  act(table, 'schieben', 'schieben');
  assert.equal(table.state.reason, 'klopfen'); assert.deepEqual(table.state.losers, [1, 2].filter((s) => value(table.state.hands[s]) === Math.min(16, 9, 10)));
});
test('Wer mit allen dreien 31 bekommt, beendet das Blatt sofort', () => {
  const table = setup(['C7 S8 D9', 'H7 S9 D7'], 'HA HK HQ', { alle: 'klopft' });
  act(table, 'alle'); assert.equal(table.state.reason, 'schnauz'); assert.deepEqual(table.state.losers, [1]);
});
test('Alle drei tauschen verboten', () => {
  const table = setup(['C7 S8 D9', 'H7 S9 D7'], 'HA HK C9', { alle: 'verboten' });
  assert.equal(buttons(table), 'schieben klopfen'); act(table, 'klopfen'); assert.equal(buttons(table), 'schieben');
});
test('Auch zwei Karten tauschen, bis 41 auch drei', () => {
  const table = setup(['HA C7 S8', 'H7 S9 D7'], 'HK HT C9', { mehrere: true });
  assert.equal(buttons(table), 'zwei alle schieben klopfen');
  act(table, 'zwei', 'hand:C7.0', 'hand:S8.0', 'tisch:HK.0');
  assert.match(prompt(table), /Wähl zwei von dir und zwei vom Tisch/); assert.equal(table.state.turn, 0);
  act(table, 'tisch:HT.0');
  assert.deepEqual(table.state.hands[0].slice().sort(), ['HA.0', 'HK.0', 'HT.0']); assert.deepEqual(table.state.table.slice().sort(), ['C7.0', 'C9.0', 'S8.0']); assert.equal(table.state.reason, 'schnauz');
  const one = setup(['HA C7 S8', 'H7 S9 D7'], 'HK HT C9', { mehrere: true }); act(one, 'C7>HK'); assert.equal(one.state.turn, 1, 'eine Karte geht wie immer sofort');
  const more = setup(['HA HK C7 S8', 'H7 S9 D7 D8'], 'HT H8 H9 C9', { mehrere: true, spielart: 41 });
  assert.equal(buttons(more), 'zwei drei alle schieben klopfen');
  act(more, 'zwei', 'zwei'); assert.equal(more.state.pick, null, 'noch einmal tippen stellt zurück');
  act(more, 'drei', 'hand:HK.0', 'hand:C7.0', 'hand:S8.0', 'tisch:HT.0', 'tisch:H8.0', 'tisch:H9.0');
  assert.equal(value(more.state.hands[0], more.state.regeln), 38); assert.equal(more.state.turn, 1);
});
test('Schieben: neue Karten, aufdecken oder verboten', () => {
  const plain = setup(['C7 S8 D9', 'H7 S9 D7'], 'HA HK C9', {}, { stock: 'DA DK DQ' });
  act(plain, 'schieben', 'schieben'); assert.deepEqual(plain.state.table, cards('DA DK DQ')); assert.equal(plain.state.phase, 'play');
  const show = setup(['C7 S8 D9', 'H7 S9 D7'], 'HA HK C9', { schieben: 'auf' });
  act(show, 'schieben', 'schieben'); assert.equal(show.state.reason, 'schieben'); assert.deepEqual(show.state.losers, [0, 1], '9 gegen 9'); assert.match(prompt(show), /Alle haben geschoben/);
  const never = setup(['C7 S8 D9', 'H7 S9 D7'], 'HA HK C9', { schieben: 'nie' });
  assert.equal(buttons(never), 'alle klopfen'); assert.match(prompt(never), /tauschen oder klopfen/);
  act(never, 'klopfen'); assert.equal(buttons(never), 'alle schieben', 'nach dem Klopfen darf man sein Blatt behalten');
});

/* ------------------------------------------------------------------ */
/* Klopfen                                                              */
/* ------------------------------------------------------------------ */
test('Klopfen erst ab dem zweiten Umlauf', () => {
  const table = setup(['C7 S8 D9', 'H7 S9 D7', 'CT SK DQ'], 'HA HK C9', { klopfen: 'runde2' });
  for (let k = 0; k < 3; k++) { assert.ok(!ids(table).includes('klopfen'), `Zug ${k + 1}`); assert.match(prompt(table, k), /tauschen oder schieben/); act(table, k ? 'schieben' : 'D9>C9'); }
  assert.equal(table.state.turn, 0); assert.ok(ids(table).includes('klopfen'));
  const both = setup(['C7 S8 D9', 'H7 S9 D7'], 'HA HK C9', { klopfen: 'runde2', alle: 'klopft', schieben: 'nie' });
  assert.equal(buttons(both), '', 'im ersten Umlauf bleibt nur der Tausch'); assert.match(prompt(both), /Du musst tauschen/);
});
test('Tauschen und im selben Zug klopfen', () => {
  const table = setup(['HA H9 S8', 'H7 S9 D7'], 'HK HT C9', { nachtausch: true });
  act(table, 'S8>HK'); assert.equal(table.state.turn, 0); assert.equal(buttons(table), 'fertig klopfen'); assert.match(prompt(table), /Du hast jetzt 30/);
  act(table, 'klopfen'); assert.equal(table.state.knocker, 0); assert.equal(table.state.turn, 1);
  act(table, 'schieben'); assert.deepEqual(table.state.losers, [1]);
  const calm = setup(['HA H9 S8', 'H7 S9 D7'], 'HK HT C9', { nachtausch: true }); act(calm, 'S8>HK', 'fertig'); assert.deepEqual([calm.state.knocker, calm.state.turn], [null, 1]);
  act(calm, 'klopfen', 'schieben'); assert.equal(calm.state.phase, 'auf', 'nach dem Klopfen fragt niemand mehr');
});
test('Nach dem Klopfen sofort aufdecken', () => {
  const table = setup(['C7 S8 D9', 'HK HQ D7', 'CT SK DQ'], 'HA HT C9', { letzter: 'keiner' });
  act(table, 'klopfen'); assert.equal(table.state.phase, 'auf'); assert.deepEqual(table.state.losers, [0]); assert.deepEqual(table.state.lives, [2, 3, 3]);
});

/* ------------------------------------------------------------------ */
/* Wer verliert, und wie viel?                                          */
/* ------------------------------------------------------------------ */
test('Falsch geklopft kostet zwei Leben, richtig geklopft nichts', () => {
  const lose = setup(['C7 S8 D9', 'HK HQ D7'], 'S7 HT C9', { falsch: true }); act(lose, 'klopfen', 'schieben');
  assert.deepEqual(lose.state.lives, [1, 3]); assert.match(prompt(lose), /Falsch geklopft: Das kostet dich zwei Leben/);
  const win = setup(['HK HQ D7', 'C7 S8 D9'], 'S7 HT C9', { falsch: true }); act(win, 'klopfen', 'schieben'); assert.deepEqual(win.state.lives, [3, 2]);
  const last = setup(['C7 S8 D9', 'HK HQ D7'], 'S7 HT C9', { falsch: true, leben: 1 }); act(last, 'klopfen', 'schieben'); assert.deepEqual(last.state.lives, [-1, 1], 'mit einem Leben ist man gleich raus');
});
test('Farbe entscheidet Gleichstand: Kreuz vor Pik vor Herz vor Karo, dann die höhere Karte', () => {
  const who = (hands, options = { gleichstand: 'farbe' }) => { const t = setup(hands, 'C8 S9 D7', options); act(t, 'klopfen'); while (t.state.phase === 'play') act(t, 'schieben'); return t.state.losers; };
  assert.deepEqual(who(['CK CQ H7', 'DK DQ H8'], {}), [0, 1], 'im normalen Spiel verlieren beide');
  assert.deepEqual(who(['CK CQ H7', 'DK DQ H8']), [1]); assert.deepEqual(who(['HK HQ C7', 'SK SQ H8', 'CK CQ H9']), [0]);
  assert.deepEqual(who(['CK CQ H7', 'CT CJ H8']), [1], 'gleiche Farbe: König und Dame schlagen Bube und Zehn');
  assert.deepEqual(who(['CQ SQ HQ', 'CT ST HT', 'CK SK HK']), [1], 'bei drei Gleichen zählt der höhere Rang');
});
test('31 trifft alle anderen, nur den Kleinsten oder zählt gar nicht sofort', () => {
  const play = (einunddreissig) => { const t = setup(['HA HK C7', 'S7 S8 D9', 'DK DQ S9'], 'HT C8 C9', { einunddreissig }); act(t, 'C7>HT'); return t; };
  assert.deepEqual(play('sofort').state.losers, [1]); assert.deepEqual(play('alle').state.losers, [1, 2]); assert.match(prompt(play('alle'), 1), /Ein Leben weg für dich und \{s2\}/);
  const on = play('weiter'); assert.deepEqual([on.state.phase, on.state.turn], ['play', 1]); act(on, 'klopfen', 'schieben', 'schieben'); assert.deepEqual(on.state.losers, [1]);
});
test('Feuer kostet ein oder zwei Leben, je nach Regel auch nur gleich beim Geben', () => {
  const later = (feuer) => { const t = setup(['HA SA C7', 'S7 S8 D9', 'DK DQ S9'], 'DA C8 C9', { feuer }); act(t, 'C7>DA'); return t; };
  assert.deepEqual(later('eins').state.lives, [3, 2, 2]); assert.deepEqual(later('zwei').state.lives, [3, 1, 1]); assert.deepEqual(later('geben').state.lives, [3, 2, 2], 'erst getauscht');
  assert.match(prompt(later('zwei'), 1), /Du verlierst zwei Leben/); assert.match(prompt(later('geben'), 1), /Ein Leben weg/);
  const dealt = (feuer) => { const t = new Table({ game, manifest, players: 3, seed: 1, dealer: 2, options: { feuer } }); const s = t.state; s.hands = [cards('HA SA DA'), cards('S7 S8 D9'), cards('DK DQ S9')]; t.act(2, 'behalten'); return t; };
  assert.deepEqual(dealt('geben').state.lives, [3, 1, 1]); assert.match(prompt(dealt('geben')), /Zwei Leben weg/); assert.deepEqual(dealt('eins').state.lives, [3, 2, 2]);
});
test('Ohne Schwimmen ist man mit dem letzten Leben raus', () => {
  const play = (options) => { const t = setup(['C7 S8 D9', 'HK HQ D7', 'SK SQ D8'], 'S7 HT C9', { leben: 1, ...options }); act(t, 'klopfen', 'schieben', 'schieben'); return t.state; };
  assert.deepEqual(play({}).lives, [0, 1, 1]); const s = play({ ohneschwimmen: true }); assert.deepEqual(s.lives, [-1, 1, 1]); assert.deepEqual(s.out, [[0]]);
  const tie = setup(['C7 S8 D9', 'H7 S9 D7'], 'S7 HT C9', { leben: 1, ohneschwimmen: true }); act(tie, 'klopfen', 'schieben'); assert.equal(tie.state.reason, 'patt'); assert.deepEqual(tie.state.lives, [1, 1], 'alle zugleich raus: zählt nicht');
});
test('Der Verlierer gibt das nächste Blatt', () => {
  const play = (gibt) => { const t = setup(['HK HQ D7', 'SK SQ D8', 'C7 S8 D9', 'CT CJ H9'], 'S7 HT C9', { gibt, geberwahl: true }); act(t, 'klopfen', 'schieben', 'schieben', 'schieben'); assert.deepEqual(t.state.losers, [2]); next(t); return t.state.dealer; };
  assert.equal(play('reihum'), 0); assert.equal(play('verlierer'), 2);
});

/* ------------------------------------------------------------------ */
/* Striche und Punkte statt Leben                                       */
/* ------------------------------------------------------------------ */
test('Um Striche: Niemand scheidet aus, jeder gibt gleich oft, wenige Striche gewinnen', () => {
  const table = setup(['C7 S8 D9', 'HK HQ D7'], 'S7 HT C9', { wertung: 'striche', falsch: true });
  act(table, 'klopfen', 'schieben'); assert.deepEqual(table.state.konto, [2, 0]); assert.match(prompt(table), /zwei Striche für dich/); assert.match(prompt(table, 1), /Striche für \{s0\}/);
  assert.match(table.view(0).seats[0].badges[0].text.de, /2 Striche/);
  assert.equal(table.state.blaetter, 4, 'zu zweit gibt jeder zweimal'); table.state.blatt = 4; next(table);
  assert.ok(table.roundOver); assert.deepEqual(table.result.points, [0, 1]); assert.deepEqual(table.result.winners, [1]);
});
test('Um Punkte: Jeder schreibt sein Blatt auf, 30½ bleibt 30½, falsch geklopft wird abgezogen', () => {
  const table = setup(['CQ SQ HQ', 'HK H8 D7', 'C7 S8 D9', 'CT CJ H9'], 'S7 HT C9', { wertung: 'punkte', falsch: true });
  act(table, 'klopfen', 'schieben', 'schieben', 'schieben'); assert.deepEqual(table.state.konto, [30.5, 18, 9, 20]); assert.deepEqual(table.state.losers, []); assert.match(prompt(table), /30½ Punkte für dich/);
  assert.equal(table.state.blaetter, 4); table.state.blatt = 4; next(table);
  assert.deepEqual(table.result.points, [3, 1, 0, 2]); assert.deepEqual(table.result.winners, [0]); assert.deepEqual(table.result.lines.slice(1).map((l) => l.value), ['30½', '20', '18', '9']);
  const wrong = setup(['C7 S8 D9', 'HK H8 D7'], 'S7 HT C9', { wertung: 'punkte', falsch: true }); act(wrong, 'klopfen', 'schieben'); assert.deepEqual(wrong.state.konto, [-9, 18]); assert.match(prompt(wrong), /Falsch geklopft: 9 Punkte weg/);
});

/* ------------------------------------------------------------------ */
/* Alte Spielstände, Geheimes, Texte, KI                                */
/* ------------------------------------------------------------------ */
test('Ein Spielstand aus der Zeit vor den Hausregeln läuft weiter', () => {
  const table = new Table({ game, manifest, players: 3, seed: 11, options: { geberwahl: false } }); const old = JSON.parse(JSON.stringify(table.snapshot()));
  for (const key of ['regeln', 'zug', 'nach', 'preis']) delete old.state[key];
  old.state.pick = { own: old.state.hands[old.state.turn][0], open: null };
  const back = Table.restore(old, { game, manifest }); const rng = makeRng(4);
  assert.ok(back.legal(seat(back))[0].selected, 'die gewählte Karte ist noch gewählt');
  for (let guard = 0; !back.over && guard < 4000; guard++) { if (back.auto()) back.runAuto(); else { const s = seat(back); back.act(s, think(back, s, brain, 2, rng)); } }
  assert.ok(back.over);
});

const mixed = (rng) => cleanOptions(manifest, Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value])));
test('Gemischte Hausregeln: Die KI spielt nur Erlaubtes und kommt zu Ende, nichts Geheimes dringt durch, Texte stimmen', () => {
  const rng = makeRng(21); const warn = console.warn; console.warn = (...x) => { throw new Error(x.map((y) => y?.stack || y).join(' ')); };
  const texts = (v, out = []) => { if (v && typeof v === 'object') { if ('de' in v) { assert.ok(v.de && v.en, JSON.stringify(v)); out.push(v); } else Object.values(v).forEach((x) => texts(x, out)); } return out; };
  try {
    for (let n = 0; n < 16; n++) {
      const players = playerCounts(manifest)[n % 7]; const options = { ...mixed(rng), leben: 1 + (n % 2) }; const table = new Table({ game, manifest, players, rounds: 1, seed: 300 + n, options }); let guard = 0;
      while (!table.over) {
        assert.ok(++guard < 4000, `endet nicht: ${JSON.stringify(options)}`);
        if (table.auto()) { table.runAuto(); continue; }
        const s = seat(table); const legal = table.legal(s);
        if (guard % 7 === 0) {
          for (let k = -1; k < players; k++) { const d = game.determinize(clone(table.state), k, rng); assert.deepEqual(game.view(d, k), game.view(table.state, k)); assert.deepEqual(game.legal(d, k), game.legal(table.state, k)); }
          const v = table.view(s); assert.ok(!v.tip || (v.tip.de.length <= 112 && v.tip.en.length <= 112), v.tip?.de);
          for (const x of texts([v.prompt, v.tip, v.seats, v.facts, legal, legal.map((a) => game.explain(table.state, s, a.id))])) { const all = seatNames(x.de + x.en, () => 'Erna'); assert.ok(!/undefined|NaN|Infinity|\{s|null/.test(all), all); }
        }
        table.act(s, think(table, s, brain, 1 + ((n + s) % 3), rng));
      }
      assert.ok(table.result.points.every(Number.isInteger));
    }
  } finally { console.warn = warn; }
});
test('Die KI versteht die Regeln: zwei Karten, alle drei mit Klopfen, ohne Schieben, vier Karten', () => {
  const rng = makeRng(5); const ask = (t, level = 3) => think(t, seat(t), brain, level, rng);
  const go = (t, level = 3) => { const s = seat(t); const list = []; while (t.state.phase === 'play' && t.state.turn === s && list.length < 9) { const id = ask(t, level); list.push(id); t.act(s, id); } return list; };
  const two = setup(['HA C7 S8', 'H7 S9 D7'], 'HK HT C9', { mehrere: true }); assert.equal(go(two)[0], 'zwei'); assert.equal(two.state.reason, 'schnauz', 'zwei Karten machen 31');
  const four = setup(['HA HK HQ C7', 'D7 D8 S9 S7'], 'HT CT ST DT', { spielart: 41 }); go(four); assert.equal(four.state.reason, 'schnauz');
  const keep = setup(['HA HK HQ HJ', 'D7 D8 S9 S7'].map((h) => h.replace('HJ', 'H9')), 'H7 CT ST DT', { spielart: 41 }); assert.ok(['schieben', 'klopfen'].includes(ask(keep)), '40 Punkte gibt niemand her');
  const bad = setup(['C7 S8 D9', 'H7 S9 D7', 'CT SK DQ'], 'H8 C8 S7', { alle: 'klopft' }); assert.notEqual(ask(bad), 'alle', 'mit 8 Punkten klopft man nicht');
  const good = setup(['C7 S8 D9', 'H7 S9 D7', 'CT SK DQ'], 'HK HQ H9', { alle: 'klopft' }); assert.equal(ask(good), 'alle', '29 Punkte auf einen Schlag');
  const forced = setup(['HA HK H9', 'H7 S9 D7', 'CT SK DQ'], 'C8 S7 D8', { schieben: 'nie' }); assert.equal(ask(forced), 'klopfen', 'statt 30 Punkte zu zerreißen');
  const now = setup(['HK HQ C7', 'H7 S9 D7'], 'C8 S7 D8', { letzter: 'keiner' }); assert.notEqual(ask(now), 'klopfen', '20 schlagen eine zufällige Hand nur in zwei von drei Fällen'); now.state.hands[0] = cards('HK HQ H8'); assert.equal(ask(now), 'klopfen', '28 fast immer');
});

/* ------------------------------------------------------------ Profi (Stufe 4) */
/** Fragt Profi direkt, mit fester Zahl gedachter Verteilungen statt Uhr. Fehler im Gehirn fallen so auf. */
const fixed = (most) => makeBrain(kit, { most, least: most });
const ask4 = (t, mind, seed = 1, ms = 20, s = t.turns()[0]) => { const legal = t.legal(s); const rng = makeRng(seed); const id = legal.length < 2 ? legal[0].id : mind.choose({ legal, seat: s, level: 4, rng, ms, view: t.view(s), game, options: t.options, sample: () => t.sample(s, rng) }); assert.ok(legal.some((a) => a.id === id), `${id} ist nicht erlaubt`); return id; };
/** Der ganze Zug von Profi, Tipp für Tipp. */
const move4 = (t, seed = 1, most = 300) => { const mind = fixed(most); const s = seat(t); const list = []; while (t.state.phase === 'play' && t.state.turn === s && list.length < 9) { const id = ask4(t, mind, seed); list.push(id); t.act(s, id); } return list.join(' '); };
test('Profi: spielt mit allen Hausregeln nur Erlaubtes und kommt zu Ende', () => {
  const mind = fixed(3); const rng = makeRng(33); for (let n = 0; n < 8; n++) { const options = { ...mixed(rng), leben: 1 }; const t = new Table({ game, manifest, players: 2 + n % 6, rounds: 1, seed: 500 + n, options }); for (let k = 0; !t.over && k < 3000; k++) if (t.auto()) t.runAuto(); else t.act(seat(t), ask4(t, mind, k)); assert.ok(t.over, JSON.stringify(options)); }
});
test('Profi: macht 31, klopft mit einem starken Blatt sofort und gibt es nicht wieder her', () => {
  for (const seed of [1, 2, 3]) {
    assert.equal(move4(setup(['HA HK C7', 'S7 D8 S9', 'C8 D7 SQ'], 'HQ S8 D9'), seed), 'hand:C7.0 tisch:HQ.0');
    assert.equal(move4(setup(['HA HK H9', 'S7 D8 S9', 'C8 D7 SQ'], 'C9 S8 D9'), seed), 'klopfen', '30 im ersten Zug');
    assert.equal(move4(setup(['H9 C9 D9', 'S7 D8 S9', 'C8 D7 SQ'], 'CQ C7 HA'), seed), 'klopfen', 'drei Neunen zählen 30½');
    const last = setup(['HA H7 C8', 'S7 D8 S9', 'C9 D7 SQ'], 'HT S8 D9', {}, { more: { knocker: 2, last: [0, 1], zug: 3 } }); assert.equal(move4(last, seed), 'hand:C8.0 tisch:HT.0', 'nach dem Klopfen zählt nur noch das Blatt selbst');
  }
});
test('Profi: tauscht nicht endlos hin und her, nur um nicht zu schieben', () => {
  for (const seed of [1, 2, 3]) assert.match(move4(setup(['H9 DJ D9', 'DQ HQ HT'], 'SA C7 H8', {}, { more: { zug: 12 } }), seed), /^(schieben|klopfen)$/);
});
test('Profi: hält sich an die Uhr', () => { const t = setup(['HA C7 S8', 'S7 D8 S9', 'C8 D7 SQ'], 'HQ C9 D9'); const start = performance.now(); ask4(t, makeBrain(kit), 1, 40); assert.ok(performance.now() - start < 1500); });
