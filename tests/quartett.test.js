import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, Runner, RuleError, think, makeRng, clone, face, missingFaces, validateManifest } from '../core/runtime.js';
import { checkGame } from '../tools/pruefen.mjs';
import makeGame from '../packs/games/quartett/game.js';
import makeBrain from '../packs/games/quartett/ai.js';

const load = async (path) => JSON.parse(await readFile(new URL(`../${path}`, import.meta.url), 'utf8'));
const manifest = await load('packs/games/quartett/paket.json'); const deck = await load('packs/cards/quartett-monster/paket.json');
const game = makeGame(kit); const brain = makeBrain(kit);
const T = { art: 'trumpf' };

/* ------------------------------------------------------------------ */
/* Hilfen: Karten heißen hier wie auf dem Bild, „B3“ ist H8.0           */
/* ------------------------------------------------------------------ */
const c = (name) => `${'CSHD'[name[1] - 1]}${'789TJQKA'['ABCDEFGH'.indexOf(name[0])]}.0`;
const cs = (text) => (text ? text.trim().split(/\s+/).map(c) : []);
const g = (letter) => 'ABCDEFGH'.indexOf(letter);
/** Tisch mit vorgegebenen Karten, Sitz 0 beginnt. Der Rest der Blätter wird zufällig aufgefüllt. */
function deal(hands, options = {}) {
  const players = hands.length; const t = new Table({ game, manifest, players, dealer: players - 1, rounds: 1, options, seed: 1 }); const st = t.state;
  const want = hands.map(cs); const spare = kit.shuffle(st.cards.filter((x) => !want.flat().includes(x)), makeRng(5)); st.hands = want.map((h, i) => [...h, ...spare.splice(0, st.hands[i].length - h.length)]); st.phase = 'frage';
  assert.equal(new Set(st.hands.flat()).size, st.cards.length); return t;
}
/** Genau diese Blätter, sonst ist nichts im Spiel. */
function exact(hands, options = {}, gone = []) {
  const players = hands.length; const t = new Table({ game, manifest, players, dealer: players - 1, rounds: 1, seed: 1, options }); const s = t.state; s.hands = hands.map(cs); s.stock = cs(options.rest); s.phase = options.art === 'trumpf' ? 'wahl' : 'frage'; s.haufen = [];
  if (options.art === 'trumpf') { s.alt = s.hands.map((h) => h.length); s.blind = 0; return t; }
  const all = (1 << (players + (s.stock.length ? 1 : 0))) - 1; s.laid[players - 1] = gone.map(g); s.wer = s.cards.map((x) => (gone.includes('ABCDEFGH'['789TJQKA'.indexOf(x[1])]) ? 0 : all)); return t;
}
function settle(t, until) { const events = []; while (t.auto() && t.auto().id !== until) events.push(...t.runAuto()); return events; }
/** Sitz fragt to nach einer Karte und wartet alles ab, oder bis zum Schritt until. */
function ask(t, seat, card, to, until) {
  const own = t.state.hands[seat].find((x) => x[1] === c(card)[1]); const events = []; if (t.state.wahl !== g(card[0])) events.push(...t.act(seat, `wahl:${own}`));
  if (t.state.karte !== c(card)) events.push(...t.act(seat, `karte:${c(card)}`)); if (t.state.phase === 'frage') events.push(...t.act(seat, `frag:${to}`)); events.push(...settle(t, until)); return events;
}
const ids = (t, seat) => t.legal(seat).map((a) => a.id);
const zone = (v, id) => v.zones.find((z) => z.id === id);
const note = (t, seat) => t.view(seat).facts.find((f) => f.label.de === 'Merkzettel').value.de;
const says = (events, text) => events.some((e) => e.type === 'say' && e.text.de === text);

/** Partie nur mit KI. */
function play({ players, options = {}, levels = [2], seed = 1, rounds = 1, watch }) {
  const t = new Table({ game, manifest, players, options, rounds, seed }); const rng = makeRng(seed + 77); let steps = 0;
  while (!t.over) {
    assert.ok(++steps < 2500 * rounds, `Partie endet nicht (Startwert ${seed}, ${JSON.stringify(options)})`); if (t.roundOver) { t.nextRound(); continue; } if (t.auto()) { t.runAuto(); continue; }
    const seat = t.turns()[0]; watch?.(t, seat); const legal = t.legal(seat);
    const id = brain.choose({ legal, seat, level: levels[seat % levels.length], rng, view: t.view(seat), options: t.options, game, sample: () => t.sample(seat, rng) }); assert.ok(legal.some((a) => a.id === id), `KI wählt Unerlaubtes: ${id}`); t.act(seat, id);
  }
  return t;
}
const anyOptions = (rng) => Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value]));

/* ------------------------------------------------------------------ */
/* Paket und Blatt                                                      */
/* ------------------------------------------------------------------ */
test('Beschreibungen sind gültig, Regeltexte kurz genug und ohne Gedankenstriche', async () => {
  assert.deepEqual(validateManifest(manifest), []); assert.deepEqual(validateManifest(deck), []);
  for (const file of Object.values(manifest.rules)) { const text = await readFile(new URL(`../packs/games/quartett/${file}`, import.meta.url), 'utf8'); const words = text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length; assert.ok(words >= 200 && words <= 800, `${file}: ${words} Wörter`); assert.doesNotMatch(text, /[–—]/); assert.match(text, /## (Hausregeln|House rules)/); }
  for (const o of manifest.options) { assert.ok(o.label.de.length <= 40 && o.label.en.length <= 40, o.id); assert.ok(o.help.de && o.help.en && o.group.de, o.id); }
});

test('Eigenes Blatt: gehört nur zu Quartett, hat alle 32 Karten, und jeder Titel passt zum Monster', async () => {
  assert.equal(manifest.cards.only, deck.id); assert.equal(deck.for, manifest.id); assert.deepEqual(missingFaces(deck, manifest.deck), []);
  const names = Object.values(deck.titles).map((t) => t.de); assert.equal(new Set(names).size, 32);
  for (const card of kit.buildDeck(manifest.deck)) { assert.equal(deck.titles[face(card)].de, game.full(card)); assert.equal(deck.titles[face(card)].en, game.full(card)); }
  const png = await readFile(new URL(`../packs/cards/quartett-monster/${deck.sheet.image}`, import.meta.url)); assert.equal(png.readUInt32BE(16), deck.sheet.columns * deck.size.w); assert.equal(png.readUInt32BE(20), deck.sheet.order.length / deck.sheet.columns * deck.size.h);
});

test('Werte: Jedes Monster hat fünf und ist in mindestens einem besser als sieben von zehn', () => {
  const cards = kit.buildDeck(manifest.deck); const state = { regeln: { mief: true } };
  for (const x of cards) { const share = game.VALUES.map((_, k) => cards.filter((y) => y !== x && game.better(state, k, game.value(x, k), game.value(y, k))).length / 31); assert.ok(Math.max(...share) >= 0.7, `${game.full(x)}: ${share.map((n) => n.toFixed(2))}`); }
});

test('Verteilung: alle Karten im Spiel, zu zweit und mit Hausregel ein Stapel, 24 Karten ohne G und H', () => {
  const make = (players, options) => { const t = new Table({ game, manifest, players, options, seed: 3, dealer: 0 }); return t.state; };
  for (const n of [3, 4, 5]) { const s = make(n, {}); assert.equal(s.hands.flat().length, 32); assert.equal(s.stock.length, 0); assert.ok(Math.max(...s.hands.map((h) => h.length)) - Math.min(...s.hands.map((h) => h.length)) <= 1); }
  assert.deepEqual([make(2, {}).hands.map((h) => h.length), make(2, {}).stock.length], [[10, 10], 12]); assert.equal(make(4, { stapel: true }).stock.length, 8);
  const small = make(3, { karten: 24 }); assert.equal(small.hands.flat().length, 24); assert.ok(small.hands.flat().every((x) => !'KA'.includes(x[1])));
  const t = make(3, T); assert.deepEqual(t.hands.map((h) => h.length), [10, 10, 10]); assert.equal(t.haufen.length, 2);
});

/* ------------------------------------------------------------------ */
/* Sammeln                                                              */
/* ------------------------------------------------------------------ */
test('Fragen: erst Gruppe, dann Karte, dann Person, und nur nach Gruppen, von denen man etwas hat', () => {
  const t = deal(['A1 B1 B2', 'A2 A3', 'C1']); assert.ok(t.legal(0).every((a) => a.id.startsWith('wahl:') || (a.plain && a.id.startsWith('gruppe:')))); assert.deepEqual(ids(t, 1), []);
  t.act(0, `wahl:${c('A1')}`); assert.deepEqual(zone(t.view(0), 'fehlt').cards.map((x) => game.code(x.id)).filter((x) => x[0] !== 'A'), []); assert.equal(zone(t.view(1), 'fehlt'), undefined, 'die Auswahl sieht sonst niemand'); assert.equal(zone(t.view(-1), 'fehlt'), undefined);
  assert.ok(!ids(t, 0).includes(`karte:${c('A1')}`), 'die eigene Karte nicht'); t.act(0, `karte:${c('A2')}`); assert.deepEqual(ids(t, 0).filter((x) => x.startsWith('frag')), ['frag:1', 'frag:2']);
  assert.throws(() => t.act(0, `wahl:${c('B1')}`), RuleError); assert.ok(t.view(0).why[c('B1')].de); t.act(0, `karte:${c('A2')}`); assert.equal(t.state.karte, null); t.act(0, `wahl:${c('B1')}`); assert.equal(t.state.wahl, 1);
});

test('Treffer: Die Karte wechselt den Besitzer, und man fragt in derselben Gruppe weiter', () => {
  const t = exact(['A1 B1', 'A2 A3 B2 B3', 'A4 B4'], {}, [...'CDEFGH']); const events = ask(t, 0, 'A2', 1);
  assert.ok(t.state.hands[0].includes(c('A2')) && !t.state.hands[1].includes(c('A2'))); assert.deepEqual(t.turns(), [0]); assert.equal(t.state.wahl, 0); assert.ok(events.some((e) => e.type === 'bonus' && e.text === '+A2'));
});

test('Nein: Gefragte Person ist dran, mit Hausregel der Nächste links', () => {
  const t = exact(['A1 B1', 'A2 B2 B3', 'A3 A4 B4'], {}, [...'CDEFGH']); ask(t, 0, 'A2', 2); assert.deepEqual(t.turns(), [2]); assert.equal(t.state.hands[0].length, 2);
  const u = exact(['A1 B1', 'A2 B2 B3', 'A3 A4 B4'], { danach: 'reihum' }, [...'CDEFGH']); ask(u, 0, 'A2', 2); assert.deepEqual(u.turns(), [1]);
});

test('Ohne Weiterfragen ist nach jedem Treffer der Nächste dran', () => { const t = exact(['A1 B1', 'A2 A3 B2 B3', 'A4 B4'], { weiter: false }, [...'CDEFGH']); ask(t, 0, 'A4', 2); assert.ok(t.state.hands[0].includes(c('A4'))); assert.deepEqual(t.turns(), [1]); });

test('Vollständiges Quartett wird abgelegt, zählt einen Punkt, und wer keine Karten hat, wird übersprungen', () => {
  const t = exact(['A1 A2 A3', 'A4 B1 B2', 'B3 B4'], {}, [...'CDEFGH']); const events = ask(t, 0, 'A4', 1); assert.ok(says(events, 'Quartett!')); assert.deepEqual(t.state.laid[0], [0]); assert.deepEqual(t.state.hands[0], []);
  assert.deepEqual(t.turns(), [1], 'Sitz 0 ist leer, also fragt der Nächste'); assert.equal(t.view(0).idle, true); assert.ok(!ids(t, 1).includes('frag:0')); ask(t, 1, 'B3', 2); ask(t, 1, 'B4', 2);
  assert.ok(t.roundOver); assert.deepEqual(t.result.points, [1, 1, 6]); assert.deepEqual(t.result.winners, [2]); assert.equal(t.result.lines[0].value.de, '6 (C D E F G H)');
});

test('Fehlt nur eine Karte, ist sie gleich mitgewählt', () => { const t = exact(['A1 A2 A3 B1', 'A4 B2 B3', 'B4'], {}, [...'CDEFGH']); t.act(0, `wahl:${c('A2')}`); assert.equal(t.state.karte, c('A4')); assert.deepEqual(ids(t, 0).filter((x) => !x.startsWith('wahl')), ['frag:1', 'frag:2']); t.act(0, `wahl:${c('B1')}`); assert.equal(t.state.wahl, 1, 'die Gruppe lässt sich trotzdem direkt wechseln'); });

test('Schon beim Geben vollständig: Das Quartett wandert von selbst auf den Tisch', () => {
  let found = 0; for (let seed = 1; seed < 400 && found < 3; seed++) { const t = new Table({ game, manifest, players: 3, seed, rounds: 1 }); if (t.state.phase !== 'start') continue; found++; const first = t.state.turn; settle(t); assert.equal(t.state.phase, 'frage'); assert.ok(t.state.laid.flat().length >= 1); assert.equal(t.state.turn, first); assert.ok(t.state.hands.every((h) => [...'789TJQKA'].every((r) => h.filter((x) => x[1] === r).length < 4))); } assert.equal(found, 3);
});

test('Nur nach der Gruppe fragen: Man bekommt alles, was die Person davon hat', () => {
  const t = exact(['A1 B1', 'A2 A3 B2 B3', 'A4 B4'], { frage: 'gruppe' }, [...'CDEFGH']); t.act(0, `wahl:${c('A1')}`); assert.deepEqual(ids(t, 0).filter((x) => !x.startsWith('wahl')), ['frag:1', 'frag:2']); t.act(0, 'frag:1'); assert.equal(zone(t.view(2), 'frage').cards.length, 4); settle(t);
  assert.deepEqual(t.state.hands[0].slice().sort(), cs('A1 A2 A3 B1').sort()); assert.match(note(t, 0), /A4 \{s2\}/); t.act(0, 'frag:1'); settle(t); assert.deepEqual(t.turns(), [1]);
});

test('Quartette selbst ansagen: Der Knopf legt ab, Vergessen kostet den Zug, das Quartett zählt trotzdem', () => {
  const make = () => { const t = exact(['A1 A2 A3 B1', 'A4 B2 B3', 'B4 C1 C2 C3 C4'], { ansagen: true }, [...'DEFGH']); ask(t, 0, 'A4', 1); return t; }; const t = make();
  assert.deepEqual(t.state.laid[0], []); assert.ok(ids(t, 0).includes('quartett:0')); assert.match(t.view(0).prompt.de, /Sag es an/); assert.equal(t.view(0).plain.de, 'Du bist dran'); t.act(0, 'quartett:0'); settle(t); assert.deepEqual(t.state.laid[0], [0]); assert.deepEqual(t.turns(), [0]);
  const u = make(); const events = ask(u, 0, 'B2', 1); assert.ok(says(events, 'Ach, mein Quartett!')); assert.deepEqual(u.state.laid[0], [0]); assert.ok(u.state.hands[1].includes(c('B2')), 'die Frage zählt nicht mehr'); assert.deepEqual(u.turns(), [1]);
});

test('Nachziehstapel: Nach einem Nein ziehen, mit leerer Hand sofort nachziehen, zu zweit immer', () => {
  const t = exact(['A1 B1', 'A2 B2', 'A3 B3'], { stapel: true, rest: 'B4 A4' }, [...'CDEFGH']); ask(t, 0, 'A2', 2, 'gezogen'); assert.equal(t.view(0).prompt.de, 'Du ziehst A4 Knollbert'); assert.equal(t.view(0).seats[0].badges.at(-1).text, '+A4'); assert.equal(t.view(1).prompt.de, '{s0} zieht eine Karte'); assert.equal(JSON.stringify(game.view(t.state, 1)).includes('A4'), false); settle(t); assert.deepEqual(t.state.hands[0], cs('A1 B1 A4')); assert.equal(t.state.stock.length, 1); assert.deepEqual(t.turns(), [2]); assert.equal(zone(t.view(0), 'stapel').count, 1);
  assert.equal(JSON.stringify(t.view(1)).includes(c('A4')), false, 'was gezogen wurde, sieht sonst niemand');
  const u = exact(['A1 A2 A3', 'A4 B1'], { rest: 'B2 B3 B4' }, [...'CDEFGH']); ask(u, 0, 'A4', 1); assert.deepEqual(u.state.laid[0], [0]); assert.equal(u.state.hands[0].length, 1, 'leere Hand zieht nach'); assert.deepEqual(u.turns(), [0]);
  const w = exact(['A1 B1', 'A2 B2', 'A3 B3'], { stapel: true, rest: 'B4 A4 A2' }, [...'CDEFGH']); w.state.hands[1] = cs('B2'); ask(w, 0, 'A2', 2, 'gezogen'); assert.match(w.view(0).prompt.de, /^Glück gehabt: Du ziehst A2/); assert.doesNotMatch(w.view(1).prompt.de, /Glück/);
});

test('Zu zweit fragt schon der Tipp auf die Karte', () => { const t = exact(['A1 B1', 'A2 B2 B3'], { rest: 'A3 A4 B4' }, [...'CDEFGH']); t.act(0, `wahl:${c('A1')}`); assert.ok(!ids(t, 0).some((x) => x.startsWith('frag'))); t.act(0, `karte:${c('A2')}`); assert.equal(t.state.phase, 'gefragt'); assert.equal(t.state.frage.to, 1); });

test('Zu viele Fragen: Schluss, offene Gruppen bekommt die Mehrheit, bei Gleichstand niemand', () => {
  const t = exact(['A1 A2 A3 B1 B2', 'A4 B3', 'B4 C1 C2 C3 C4'], {}, [...'DEFGH']); t.state.fragen = t.state.grenze - 1; assert.equal(t.view(1).facts.at(-1).value, '1'); ask(t, 0, 'B4', 1);
  assert.ok(t.roundOver); assert.deepEqual(t.state.laid[0], [0, 1]); assert.match(t.result.notes[1].de, /Nach 60 Fragen/); const u = exact(['A1 A2', 'A3 A4', 'B1 B2 B3 B4'], { ansagen: true }, [...'CDEFGH']); u.state.fragen = u.state.grenze - 1; u.act(0, `wahl:${c('A1')}`); u.act(0, `karte:${c('A3')}`); u.act(0, 'frag:2'); settle(u); assert.deepEqual(u.state.laid[0], []); assert.deepEqual(u.state.laid[1], []); assert.equal(u.state.laid[2].length, 7);
});

/* ------------------------------------------------------------------ */
/* Wissen                                                               */
/* ------------------------------------------------------------------ */
test('Merkzettel: schließt aus Fragen, Antworten und dem eigenen Blatt, was sicher ist', () => {
  // Sitz 1 fragt nach B1, hat also ein anderes B. B2 und B3 habe ich, bleibt B4.
  const t = deal(['B2 B3 E1 E4', 'B4 E3', 'B1', 'E2'], { karten: 24 }); t.state.turn = 1; ask(t, 1, 'B1', 2); assert.match(note(t, 0), /B1 \{s1\}/); assert.match(note(t, 0), /B4 \{s1\}/); assert.doesNotMatch(note(t, 3), /B4/);
  assert.equal(t.view(0).facts.find((f) => f.label.de === 'Merkzettel').assist, true); assert.ok(!t.view(-1).facts.some((f) => f.label.de === 'Merkzettel'));
});

test('Merkzettel: zu dritt bleibt nach einem Nein nur einer übrig', () => { const t = exact(['A1 A2 B1', 'A3 B2 B3', 'A4 B4 C1 C2 C3 C4'], { ansagen: true }, [...'DEFGH']); assert.equal(note(t, 0), 'noch nichts sicher'); ask(t, 0, 'A3', 2); assert.match(note(t, 0), /A3 \{s1\}/); });

test('Was denken() für sicher hält, stimmt immer, und die eigene Sicht enthält kein fremdes Wissen', () => {
  const rng = makeRng(5);
  for (let seed = 1; seed <= 40; seed++) { const options = { ...anyOptions(rng), art: 'sammeln' }; play({ players: 2 + (seed % 4), seed, options, levels: [1, 2], watch: (t) => {
    const s = t.state; const n = s.hands.length; for (let v = -1; v < n; v++) { const m = game.denken(s, v); s.cards.forEach((x, i) => { const at = s.hands.findIndex((h) => h.includes(x)); const place = at >= 0 ? at : s.stock.includes(x) ? n : -1; if (place < 0) assert.equal(m[i], 0); else assert.ok(m[i] & (1 << place), `Startwert ${seed}: ${x} liegt bei ${place}, Maske ${m[i]}`); }); }
  } }); }
});

test('determinize: gleiche Sicht, gleiche Züge, nichts Bekanntes verletzt, aber wirklich gemischt', () => {
  const rng = makeRng(9); let moved = 0; let looks = 0;
  for (let seed = 1; seed <= 24; seed++) play({ players: 2 + (seed % 4), seed, options: anyOptions(rng), levels: [1, 2], watch: (t, seat) => {
    if (rng() > 0.2) return; for (let v = 0; v < t.players; v++) { const x = game.determinize(clone(t.state), v, rng); assert.deepEqual(game.view(x, v), game.view(t.state, v)); assert.deepEqual(game.legal(x, v), game.legal(t.state, v)); assert.deepEqual([...x.hands.flat(), ...x.stock, ...x.haufen].sort(), [...t.state.hands.flat(), ...t.state.stock, ...t.state.haufen].sort()); if (v !== seat) { looks++; if (JSON.stringify(x.hands) !== JSON.stringify(t.state.hands)) moved++; } }
  } }); assert.ok(moved > looks * 0.6, `${moved} von ${looks}`);
});

test('Die Mitte zeigt anderen die gefragte Karte, ohne zu verraten, ob es sie dort gibt', () => {
  const t = exact(['A1 B1', 'A2 B2 B3', 'A3 A4 B4'], {}, [...'CDEFGH']); t.act(0, `wahl:${c('A1')}`); t.act(0, `karte:${c('A2')}`); t.act(0, 'frag:1');
  for (const v of [-1, 1, 2]) { const [x] = zone(t.view(v), 'frage').cards; assert.equal(x.face, 'S7'); assert.notEqual(x.id, c('A2')); } assert.equal(zone(t.view(0), 'frage').cards[0].id, c('A2')); assert.match(t.view(1).prompt.de, /fragt dich nach A2 Gurkuline/); assert.match(t.view(2).prompt.de, /\{s0\} fragt \{s1\}/); assert.ok(t.view(2).tip.de.startsWith('Gurkuline:'));
});

test('Was ein Sitz sicher weiß, vergisst der Merkzettel auch nicht, wenn jemand zieht', () => {
  let draws = 0; const rng = makeRng(3);
  for (let seed = 1; seed <= 40; seed++) {
    const t = new Table({ game, manifest, players: 2 + (seed % 3), options: { stapel: true, frage: seed % 4 ? 'karte' : 'gruppe' }, rounds: 1, seed });
    while (!t.over) {
      const before = t.state.stock.length; const known = t.state.hands.map((_, v) => game.denken(t.state, v)); if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, think(t, s, brain, 2, rng)); }
      if (t.state.stock.length === before) continue; draws++;      // jemand hat gezogen
      known.forEach((m, v) => { const now = game.denken(t.state, v); m.forEach((x, i) => { if (x && !(x & (x - 1)) && x < 1 << t.players) assert.equal(now[i], x, `Startwert ${seed}: Sitz ${v} vergisst ${t.state.cards[i]}`); }); });
    }
  } assert.ok(draws > 200, String(draws));
  const u = exact(['E1 E3 A1 B1', 'E2 A2 B2'], { rest: 'E4 A3 A4 B3 B4' }, [...'CDFGH']); u.state.turn = 1; ask(u, 1, 'E4', 0); assert.match(note(u, 0), /E2 \{s1\}/, 'wer nach E fragt und E4 nicht hat, hält E2'); assert.equal(u.state.stock.length, 4);
});

test('Mehr als drei sichere Karten: Der Merkzettel nennt die Zahl der übrigen', () => { const t = exact(['A1 B1', 'A2 A3 B2 B3 B4', 'A4'], { ansagen: true }, [...'CDEFGH']); for (const x of cs('A2 A3 B2 B3 B4')) t.state.wissen[0][t.state.cards.indexOf(x)] = 1 << 1; assert.match(note(t, 0), /A2 \{s1\} · A3 \{s1\} · A4 \{s2\} \+3$/); });

test('Vorspulen ab vier Spielern, solange nur andere fragen und antworten', () => {
  const t = exact(['A1 B1', 'A2 B2', 'A3 B3', 'A4 B4'], {}, [...'CDEFGH']); assert.deepEqual([0, 1, 2, 3].map((v) => t.view(v).idle), [undefined, 'turn', 'turn', 'turn']); t.act(0, `wahl:${c('A1')}`); t.act(0, `karte:${c('A2')}`); t.act(0, 'frag:1'); assert.deepEqual([0, 1, 2, 3].map((v) => t.view(v).idle), [undefined, undefined, 'turn', 'turn']); t.runAuto(); assert.equal(t.view(1).idle, undefined);
  assert.equal(exact(['A1 B1', 'A2 B2', 'A3 A4 B3 B4'], {}, [...'CDEFGH']).view(1).idle, undefined, 'zu dritt nicht');
});

/* ------------------------------------------------------------------ */
/* Trumpf                                                               */
/* ------------------------------------------------------------------ */
test('Trumpf: Der höchste Wert gewinnt alle Karten, sie kommen unter den Stapel, der Nächste sagt an', () => {
  const t = exact(['F1 A1', 'C1 A2', 'B4 A3'], T); assert.deepEqual(t.legal(0).map((a) => a.label.de), ['Größe 420 cm', 'Schreck 90', 'Tempo 6 km/h', 'Alter 810 Jahre', 'Mief 55']); assert.deepEqual(ids(t, 1), []);
  t.act(0, 'wert:0'); const v = t.view(1); assert.equal(v.phase, 'vergleich'); assert.deepEqual(['liegt0', 'liegt1', 'liegt2'].map((x) => zone(v, x).label), ['{s0} 420', '{s1} 31', '{s2} 480']); assert.match(v.prompt.de, /Lulatsch von \{s2\} gewinnt mit 480/); settle(t);
  assert.deepEqual(t.state.hands, [cs('A1'), cs('A2'), cs('A3 F1 C1 B4')]); assert.deepEqual(t.turns(), [1], 'angesagt wird reihum'); const last = t.view(0).lastTrick; assert.equal(last.winner, 2); assert.equal(last.label.de, 'Größe'); assert.deepEqual(last.cards.map((x) => x.note.de), ['420 cm', '31 cm', '480 cm']);
});

test('Trumpf: Beim Mief gewinnt der kleinste Wert, abgeschaltet der größte', () => {
  const t = exact(['D3 A1', 'C1 A2'], T); t.act(0, 'wert:4'); assert.deepEqual(t.state.sieger, [0]); const u = exact(['D3 A1', 'C1 A2'], { ...T, mief: false }); u.act(0, 'wert:4'); assert.deepEqual(u.state.sieger, [1]);
});

test('Trumpf: Gleichstand lässt einen Haufen liegen, um den alle spielen', () => {
  const t = exact(['F2 A1 B1', 'E4 A2 B2', 'A3 F1 B3'], T); t.act(0, 'wert:4'); assert.deepEqual(t.state.sieger, [0, 1]); assert.match(t.view(0).prompt.de, /Gleichstand bei 5/); settle(t); assert.equal(zone(t.view(0), 'haufen').count, 3); assert.deepEqual(t.turns(), [1]);
  t.act(1, 'wert:0'); assert.equal(t.state.tisch.length, 3); settle(t); assert.equal(t.state.hands[2].length, 1 + 6); assert.equal(t.state.haufen.length, 0);
});

test('Trumpf: Stechen nur unter den Gleichen, oder wer angesagt hat, gewinnt', () => {
  const t = exact(['F2 A1 B1', 'E4 A2 B2', 'A3 F1 B3'], { ...T, gleich: 'stechen' }); t.act(0, 'wert:4'); settle(t); assert.deepEqual(t.state.duell, [0, 1]); t.act(0, 'wert:0'); assert.deepEqual(t.state.tisch.map((x) => x.seat), [0, 1]); settle(t); assert.equal(t.state.hands[0].length, 1 + 5); assert.equal(t.state.duell, null);
  const u = exact(['F2 A1 B1', 'E4 A2 B2', 'A3 F1 B3'], { ...T, gleich: 'ansager' }); u.act(0, 'wert:4'); assert.deepEqual(u.state.sieger, [0]);
});

test('Abrechnung: vier Karten sind so viel wert wie ein Quartett, die Mehrheit bringt einen Punkt extra', () => {
  const end = (hands, options = T) => { const t = exact(hands, options); t.state.phase = 'end'; t.state.grund = 'grenze'; return game.result(t.state); };
  const a = end(['A1 A2 A3 A4 B1', 'B2 B3 B4 C1', 'C2']); assert.deepEqual(a.points, [3, 1, 1]); assert.deepEqual(a.winners, [0]); assert.equal(a.lines[0].value.de, '5 Karten'); assert.deepEqual(end(['A1 A2', 'A3 A4', 'B1']).points, [2, 2, 1]);
  const q = exact(['', '', ''], {}); q.state.laid = [[0, 1], [2, 3], [4]]; q.state.phase = 'end'; assert.equal(game.result(q.state).title.de, 'Gleichstand mit 2 Quartetten: {s0} und {s1}');
});

test('Trumpf: Einheiten stimmen auch in der Einzahl, der erste Haufen sagt, wem er gehört', () => {
  const t = exact(['E3 A1', 'C1 A2'], T); assert.equal(t.legal(0)[3].label.de, 'Alter 1 Jahr'); assert.equal(t.legal(0)[3].label.en, 'Age 1 year'); assert.equal(t.legal(0)[2].label.de, 'Tempo 16 km/h');
  const u = new Table({ game, manifest, players: 3, options: T, seed: 4, dealer: 2, rounds: 1 }); assert.equal(zone(u.view(0), 'haufen').label.de, 'Extra für den ersten Stich');
});

test('Trumpf: Gleichstand mit den letzten Karten geht an den, der angesagt hat', () => { const t = exact(['F2', 'E4'], T); t.act(0, 'wert:4'); settle(t); assert.ok(t.roundOver); assert.deepEqual(t.state.hands.map((h) => h.length), [2, 0]); assert.deepEqual(t.result.points, [2, 0]); });

test('Trumpf: Mit Hausregel sagt immer der Sieger an, bei Gleichstand noch einmal derselbe', () => { const t = exact(['F1 A1', 'C1 A2', 'B4 A3'], { ...T, ansage: 'gewinner' }); t.act(0, 'wert:0'); settle(t); assert.deepEqual(t.turns(), [2]); const u = exact(['F2 A1', 'E4 A2', 'A3 F1'], { ...T, ansage: 'gewinner' }); u.act(0, 'wert:4'); settle(u); assert.deepEqual(u.turns(), [0]); });

test('Trumpf: Ansagen reihum, gesperrter Wert und Obergrenze', () => {
  const t = exact(['F1 A1', 'C1 A2', 'C3 A3'], { ...T, wechsel: true, schluss: 15 }); t.act(0, 'wert:0'); settle(t); assert.deepEqual(t.turns(), [1]); assert.ok(!ids(t, 1).includes('wert:0')); assert.throws(() => t.act(1, 'wert:0'), RuleError); assert.deepEqual(game.tempting(t.state, 1).map((a) => [a.id, a.order]), [['wert:0', 0]]); assert.deepEqual(t.legal(1).map((a) => a.order), [1, 2, 3, 4]); assert.match(t.view(1).prompt.de, /Größe ist gesperrt/); assert.doesNotMatch(t.view(1).plain.de, /Größe/); assert.match(t.view(1).tip.de, /^Schreck geht/);
  t.state.stiche = 14; t.act(1, 'wert:3'); settle(t); assert.ok(t.roundOver); assert.equal(t.state.grund, 'grenze'); assert.match(t.result.notes[1].de, /Nach 15 Stichen/);
});

test('Trumpf: Die übrigen Karten vom Geben bekommt der erste Sieger, und niemand kennt sie', () => {
  const t = new Table({ game, manifest, players: 3, options: T, seed: 4, dealer: 2, rounds: 1 }); const blind = t.state.haufen.slice(); assert.equal(blind.length, 2); t.act(0, 'wert:1'); const events = settle(t); if (t.state.haufen.length) return; assert.ok(events.some((e) => e.type === 'bonus' && e.text.de === '2 Karten extra!')); const w = t.state.hands.findIndex((h) => h.includes(blind[0])); assert.equal(t.state.alt[w], 9 + 2); assert.ok(blind.every((x) => t.state.hands[w].slice(0, 11).includes(x)));
});

/* ------------------------------------------------------------------ */
/* Spielhilfe, Tipps                                                    */
/* ------------------------------------------------------------------ */
test('Foul: Wer nach einer fremden Gruppe fragt, ist den Zug los', () => {
  const t = exact(['A1 B1', 'A2 B2 B3 C1', 'A3 A4 B4 C2 C3 C4'], {}, [...'DEFGH']); t.setHelp(0, 'faul'); const tries = t.tries(0); assert.deepEqual(tries.map((x) => x.id), ['!gruppe:2']); assert.match(tries[0].why.de, /keine Karte aus C/); assert.equal(t.legal(0).filter((a) => a.plain).map((a) => a.label).join(' '), 'A B', 'die erlaubten Gruppen stehen daneben'); t.attempt(0, '!gruppe:2'); assert.deepEqual(t.turns(), []); assert.match(t.view(1).prompt.de, /Der Zug von \{s0\} ist vorbei/); assert.equal(t.view(0).seats[0].badges.at(-1).text.de, 'Zug vorbei'); assert.ok(t.auto().delay >= 2000); settle(t); assert.deepEqual(t.turns(), [1]); assert.equal(t.fails[0], 1);
  const u = exact(['A1 B1', 'A2 B2 B3 C1', 'A3 A4 B4 C2 C3 C4'], { ansagen: true }, [...'DEFGH']); u.setHelp(0, 'aus'); assert.ok(u.tries(0).some((x) => x.id === '!quartett')); u.attempt(0, '!quartett'); assert.deepEqual(u.turns(), [0]);
});

test('Tipps und Begründungen nennen nur, was stimmt', () => {
  const t = exact(['A1 A2 B1', 'A3 B2 B3', 'A4 B4 C1 C2 C3 C4'], { ansagen: true }, [...'DEFGH']); ask(t, 0, 'A3', 2); t.state.turn = 0; assert.match(t.view(0).tip.de, /\{s1\} hat A3/); assert.match(game.explain(t.state, 0, `wahl:${c('A1')}`).de, /sicher/); t.act(0, `wahl:${c('A1')}`); assert.equal(game.explain(t.state, 0, `karte:${c('A3')}`).de, 'die hat sicher {s1}'); t.act(0, `karte:${c('A3')}`); assert.equal(t.view(0).tip.de, '{s1} hat A3 ganz sicher.'); assert.equal(game.explain(t.state, 0, 'frag:1').de, 'da steckt sie sicher');
  const u = exact(['B4 A1', 'C1 A2'], T); assert.equal(game.explain(u.state, 0, 'wert:0').de, 'kein anderes Monster ist besser'); assert.equal(u.view(0).tip.de, 'Größe geht hier von 17 bis 480 cm, etwa die Hälfte liegt unter 104 cm.', 'der Tipp verrät nicht, was am besten ist'); u.state.stiche = 3; assert.match(u.view(0).tip.de, /von 1 bis 980 Jahren/);
});

/* ------------------------------------------------------------------ */
/* Viele Partien, KI                                                    */
/* ------------------------------------------------------------------ */
test('Zufallspartien mit allen Hausregeln ohne Auffälligkeit', () => { const { errors, steps } = checkGame({ game, manifest }, { rounds: 80, seed: 500 }); assert.deepEqual(errors, []); assert.ok(steps > 5000); });

test('KI spielt mit zufälligen Hausregeln jede Partie zu Ende, Punkte passen', () => {
  const rng = makeRng(31); for (let seed = 1; seed <= 60; seed++) { const options = anyOptions(rng); const players = 2 + (seed % 4); const t = play({ players, options, seed, levels: seed % 5 ? [1, 2] : [3, 1, 2] }); const total = kit.sum(t.result.points); if (options.art === 'trumpf') { assert.equal(kit.sum([...t.state.hands, ...t.state.beute], (h) => h.length) + t.state.haufen.length, options.karten); for (const w of t.result.winners) t.result.points.forEach((p, i) => { if (!t.result.winners.includes(i)) assert.ok(p < t.result.points[w]); }); } else if (t.state.grund === 'alle') assert.equal(total, options.karten / 4); else assert.ok(total <= options.karten / 4); }
});

test('KI sieht keine fremden Blätter: gleiche Sicht, gleiche Frage, und alle drei Schritte gehören zusammen', () => {
  let seen = 0;
  for (const level of [1, 2, 3]) for (let seed = 1; seed <= 6; seed++) {
    let snap = null; play({ players: 3, seed, levels: [2], watch: (u) => { if (u.state.fragen === 7) snap ||= u.snapshot(); } }); if (!snap) continue; seen++; const a = Table.restore(snap, { game, manifest }); const seat = a.turns()[0]; const want = [];
    for (const other of [1, 2, 3]) { const u = Table.restore(snap, { game, manifest }); u.state = game.determinize(clone(u.state), seat, makeRng(other)); const mind = makeBrain(kit); const did = []; while (u.state.phase === 'frage' && did.length < 5) { const id = mind.choose({ legal: u.legal(seat), seat, level, rng: makeRng(other), view: u.view(seat), options: u.options, game, sample: () => u.sample(seat, makeRng(other + 7)) }); did.push(id); u.act(seat, id); } want.push(did.join(' ')); }
    assert.equal(new Set(want).size, 1, `Stufe ${level}: ${want.join(' | ')}`); assert.ok(want[0].split(' ').length <= 3, want[0]);
  }
  assert.ok(seen >= 12);
});

test('Stufe 3 holt Sicheres und braucht höchstens etwa 300 ms', () => {
  let slow = 0; for (let seed = 1; seed <= 3; seed++) for (const players of [3, 5]) play({ players, seed, levels: [3], watch: (t, seat) => { const start = performance.now(); think(t, seat, makeBrain(kit), 3, makeRng(1)); slow = Math.max(slow, performance.now() - start); } }); assert.ok(slow < 900, `${slow.toFixed(0)} ms`);      // geteilter Rechner: großzügig
  const t = exact(['A1 A2 A3 B1', 'A4 B2 B3', 'B4 C1 C2 C3 C4'], { ansagen: true }, [...'DEFGH']); t.state.wer[t.state.cards.indexOf(c('A4'))] = 1 << 1; assert.equal(think(t, 0, brain, 3, makeRng(1)), `wahl:${c('A1')}`);
});

/** Eine Stufe gegen zwei der anderen, auf jedem Platz mit denselben Karten. Mittlerer Vorsprung in Standardfehlern. */
function match(a, b, games, options = {}) {
  const diffs = []; for (let i = 0; i < games; i++) { const levels = [0, 1, 2].map((x) => (x === i % 3 ? a : b)); const p = play({ players: 3, seed: 900 + Math.floor(i / 3), options, levels }).result.points; diffs.push(p[i % 3] - (kit.sum(p) - p[i % 3]) / 2); }
  const mean = kit.sum(diffs) / games; const se = Math.sqrt(kit.sum(diffs, (x) => (x - mean) ** 2) / (games - 1) / games); return mean / se;
}
test('Stärkere Stufen gewinnen öfter, in beiden Spielarten', () => {
  assert.ok(match(2, 1, 60) > 3); assert.ok(match(3, 2, 120) > 2); assert.ok(match(2, 1, 90, T) > 3); assert.ok(match(3, 2, 900, T) > 3);
});

test('Läuft im Taktgeber von allein durch', async () => {
  const table = new Table({ game, manifest, players: 4, rounds: 1, seed: 12 }); await new Promise((done, fail) => { const timer = setTimeout(() => fail(new Error('hängt')), 20000); const runner = new Runner({ table, pace: 0, seats: Array.from({ length: 4 }, () => ({ kind: 'ai', level: 2, brain, delay: 0 })), onUpdate: () => { if (table.over) { clearTimeout(timer); runner.stop(); done(); } } }); runner.start(); }); assert.ok(table.over);
});

/* ------------------------------------------------------------ Profi (Stufe 4) */
/** Fragt Profi direkt, mit fester Zahl gedachter Verteilungen statt Uhr. Fehler im Gehirn fallen so auf. */
const fixed = (most) => makeBrain(kit, { most, least: most });
const ask4 = (t, mind, seed = 1, ms = 20, s = t.turns()[0]) => { const legal = t.legal(s); const rng = makeRng(seed); const id = legal.length < 2 ? legal[0].id : mind.choose({ legal, seat: s, level: 4, rng, ms, view: t.view(s), game, options: t.options, sample: () => t.sample(s, rng) }); assert.ok(legal.some((a) => a.id === id), `${id} ist nicht erlaubt`); return id; };
/** Die ganze Frage von Profi: { card, to }. */
const question = (t, seed, most = 200) => { const mind = fixed(most); const s = t.turns()[0]; for (let i = 0; i < 8; i++) { const id = ask4(t, mind, seed); if (id.startsWith('frag:')) return { card: t.state.karte, to: Number(id.split(':')[1]) }; t.act(s, id); if (t.state.phase !== 'frage') return { card: t.state.frage.card, to: t.state.frage.to }; } return null; };
test('Profi: spielt in allen Spielarten nur Erlaubtes und kommt zu Ende', () => {
  const mind = fixed(4); const rng = makeRng(12); for (let n = 0; n < 14; n++) { const t = new Table({ game, manifest, players: 2 + n % 4, options: anyOptions(rng), rounds: 1, seed: 70 + n }); for (let k = 0; !t.over; k++) { assert.ok(k < 2500); if (t.auto()) t.runAuto(); else t.act(t.turns()[0], ask4(t, mind, k)); } }
});
test('Profi: holt Sicheres und merkt sich, wer eine sichere Karte liegen ließ', () => {
  for (const seed of [1, 2, 3]) {
    const t = exact(['A1 A2 A3 B1', 'A4 B2 B3', 'B4 C1 C2 C3 C4'], { ansagen: true }, [...'DEFGH']); t.state.wer[t.state.cards.indexOf(c('A4'))] = 1 << 1; t.state.wissen = t.state.wissen.map(() => t.state.wer.slice()); assert.deepEqual(question(t, seed), { card: c('A4'), to: 1 });
    // Sitz 1 hat zuletzt nach C2 gefragt und ein Nein bekommen, obwohl alle wussten, dass B4 bei Sitz 2 liegt: Aus B hat er also nichts
    const u = exact(['B1 D1 D2', 'C1 E1 E2 E3', 'B2 B3 B4 C2 C3 C4 D3 D4 E4'], {}, [...'AFGH']); const s = u.state; const i = (x) => s.cards.indexOf(c(x)); s.fragen = 9; s.wann[i('B4')] = 5; s.wer[i('B4')] = 1 << 2; s.min[2][g('B')] = 1; s.wann[i('C2')] = 9; s.wer[i('C2')] = 1 << 2; s.min[1][g('C')] = 1; s.wissen = s.wissen.map(() => s.wer.slice()); const q = question(u, seed); assert.equal(q.to, 2);
  }
});
test('Profi: hält sich an die Uhr', () => { const t = deal(['', '', '']); const start = performance.now(); ask4(t, makeBrain(kit), 1, 40); assert.ok(performance.now() - start < 1500); });
