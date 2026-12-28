/* Regeln von Schlafmütze: Weitergeben, Zeichen, Fehlalarm, Ziehstapel, Buchstaben, Echtzeit, KI. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, Runner, LiveClock, kit, think, makeRng, clone, defaultOptions } from '../core/runtime.js';
import { runLesson } from '../tools/lektionen.mjs';
import makeGame from '../packs/games/schlafmuetze/game.js';
import makeBrain from '../packs/games/schlafmuetze/ai.js';

const read = (f) => JSON.parse(readFileSync(new URL(`../packs/games/schlafmuetze/${f}`, import.meta.url)));
const manifest = read('paket.json'); const game = makeGame(kit); const brain = makeBrain(kit);
const newTable = (players = 4, options = {}, seed = 1, rounds = 3) => new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, seed, rounds });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.0`);
const faces = (list) => list.map((c) => c.split('.')[0]).join(' ');
function setup(hands, options = {}) { const t = newTable(hands.length, options); t.state.hands = hands.map(ids); return t; }
const LAGE = ['CK SK HQ DA', 'CQ HK CA SA', 'SQ DQ HA DK'];
const VOLL = ['CK SK HK DK', 'CQ HA CA SA', 'SQ DQ HQ DA'];

test('Geben: je Person ein Vierling, alle bekommen vier Karten', () => {
  for (let n = 3; n <= 8; n++) {
    const { state } = newTable(n, {}, n); assert.deepEqual(state.hands.map((h) => h.length), Array(n).fill(4)); const all = state.hands.flat(); assert.equal(new Set(all).size, 4 * n);
    for (const r of new Set(all.map((c) => c[1]))) assert.equal(all.filter((c) => c[1] === r).length, 4);
  }
});

test('Alle geben gleichzeitig: Erst wenn die letzte Karte liegt, wandern alle eins nach links', () => {
  const t = setup(LAGE); assert.deepEqual(t.turns(), [0, 1, 2]);
  t.act(2, 'gib:DK.0'); assert.deepEqual(t.turns(), [0, 1]); assert.deepEqual(t.legal(2).map((a) => a.id), ['zeichen'], 'der Knopf bleibt');
  t.act(0, 'gib:HQ.0'); assert.equal(faces(t.state.hands[0]), 'CK SK DA'); t.act(1, 'gib:HK.0');
  assert.equal(faces(t.state.hands[0]), 'CK SK DK DA', 'die neue Karte steckt, wo die alte war'); assert.equal(faces(t.state.hands[1]), 'CQ HQ CA SA'); assert.equal(faces(t.state.hands[2]), 'SQ DQ HA HK'); assert.deepEqual(t.turns(), [0, 1, 2]);
  const r = setup(LAGE, { richtung: 'rechts' }); r.act(0, 'gib:HQ.0'); r.act(1, 'gib:HK.0'); r.act(2, 'gib:DK.0'); assert.equal(faces(r.state.hands[0]), 'CK SK HK DA');
});

test('Richtung im Wechsel: jede zweite Runde andersherum', () => {
  const t = newTable(4, { richtung: 'wechsel' }); assert.equal(t.state.richtung, 1); t.act(0, 'zeichen'); t.nextRound(); assert.equal(t.state.richtung, -1);
});

test('Zeichen: Wer es als Letzter macht, bekommt den Strafpunkt', () => {
  const t = setup(VOLL); t.act(0, 'zeichen', { now: 1000 }); assert.deepEqual(t.legal(0), []); assert.deepEqual(t.turns(), [1, 2]);
  assert.equal(t.view(1).prompt.de, 'Schnell: Finger an die Nase!'); assert.equal(t.legal(1).find((a) => a.id === 'zeichen').tone, 'gold');
  t.act(2, 'zeichen', { now: 1450 }); const r = t.result;
  assert.deepEqual(r.points, [0, -1, 0]); assert.deepEqual(r.winners, [0, 2]); assert.equal(r.title.de, 'Schlafmütze: {s1}'); assert.equal(r.lines[1].value.de, 'nach 0,5 s'); assert.deepEqual(r.feats, [['vierling'], [], ['flink']]);
});

test('Verzögerung der Leitung zählt nicht zur Reaktionszeit', () => {
  const t = setup(VOLL); t.act(0, 'zeichen', { now: 1000, lag: 200 }); t.act(2, 'zeichen', { now: 2200, lag: 200 }); assert.equal(t.result.lines[1].value.de, 'nach 1,0 s');
});

test('Zwei Verlierer: Die letzten beiden zahlen', () => {
  const t = setup(['CK SK HK DK', 'CQ HA CA SA', 'SQ DQ HQ CJ', 'DA SJ HJ DJ'], { verlierer: 2 }); t.act(0, 'zeichen'); t.act(3, 'zeichen'); assert.deepEqual(t.result.points, [0, -1, -1, 0]);
});

test('Fehlalarm: Runde verloren, Strafpunkt oder nur peinlich', () => {
  const a = setup(LAGE); a.act(1, 'zeichen'); assert.deepEqual(a.result.points, [0, -1, 0]); assert.equal(a.result.title.de, 'Fehlalarm von {s1}');
  const b = setup(LAGE, { fehlgriff: 'punkt' }); b.act(1, 'zeichen'); assert.equal(b.roundOver, false); b.state.hands = VOLL.map(ids); b.act(0, 'zeichen'); b.act(1, 'zeichen'); assert.deepEqual(b.result.points, [0, -1, -1]);
  const c = setup(LAGE, { fehlgriff: 'nichts' }); c.act(1, 'zeichen'); c.state.hands = VOLL.map(ids); c.act(0, 'zeichen'); c.act(1, 'zeichen'); assert.deepEqual(c.result.points, [0, 0, -1]);
});

test('Antäuschen: Schild „Ohr“, wer darauf drückt, hat einen Fehlalarm', () => {
  const t = setup(LAGE, { taeuschen: true, fehlgriff: 'punkt' }); t.act(2, 'finte'); assert.equal(t.view(0).seats[2].badges[0].text.de, 'Ohr'); assert.ok(!t.legal(1).some((a) => a.id === 'finte'), 'immer nur einer');
  t.act(0, 'zeichen'); assert.equal(t.state.fehler[0], 1); assert.equal(t.state.gefoppt[2], 1); assert.equal(t.view(0).seats[2].badges.length, 0);
  t.act(2, 'finte'); t.act(2, 'gib:DK.0'); assert.equal(t.state.finte, null, 'mit der nächsten Karte ist die Finte vorbei');
  assert.ok(!newTable().legal(0).some((a) => a.id === 'finte'));
  const r = setup(LAGE, { taeuschen: true }); r.act(2, 'finte'); r.act(0, 'zeichen'); assert.deepEqual(r.result.points, [-1, 0, 0]); assert.deepEqual(r.result.feats, [[], [], ['finte']], 'Erfolg „Reingelegt“');
});

test('Mit Ziehstapel: Karten fließen, ohne dass jemand auf alle wartet', () => {
  const t = newTable(3, { ziehen: true }, 5); const s = t.state; const first = s.erster; const last = s.letzter; const mid = 3 - first - last;
  assert.equal(first, t.dealer); assert.equal(s.hands[first].length, 5); assert.deepEqual(t.turns(), [first]);
  const card = s.hands[first][0]; t.act(first, `gib:${card}`); assert.ok(s.hands[mid].includes(card)); assert.equal(s.hands[first].length, 5, 'der Erste zieht gleich nach'); assert.deepEqual(t.turns().sort(), [first, mid].sort());
  const next = s.hands[first][1]; t.act(first, `gib:${next}`); assert.deepEqual(s.eingang[mid], [next], 'wartet im Eingang'); assert.equal(t.view(mid).zones.find((z) => z.id === 'eingang').count, 1);
  t.act(mid, `gib:${card}`); assert.ok(s.hands[mid].includes(next)); assert.ok(s.hands[last].includes(card)); t.act(last, `gib:${card}`); assert.deepEqual(s.ablage, [card]);
  const count = () => [...s.hands.flat(), ...s.eingang.flat(), ...s.stapel, ...s.ablage]; assert.equal(new Set(count()).size, 52);
  for (let i = 0; i < 8; i++) if (t.turns().includes(first)) t.act(first, `gib:${s.hands[first][0]}`); assert.ok(!t.turns().includes(first)); assert.equal(t.view(first).prompt.de, 'Dein Nachbar kommt nicht nach');
  s.stapel = []; s.ablage.push(...s.eingang[mid].splice(0)); s.eingang[mid] = []; t.act(first, `gib:${s.hands[first][0]}`); assert.equal(s.hands[first].length, 5, 'der Ablagestapel wird gemischt und kommt zurück');
});

test('Drei Karten, Folge und Joker', () => {
  assert.deepEqual(newTable(3, { karten: 3 }).state.hands.map((h) => h.length), [3, 3, 3]);
  const full = (cards, need, folge) => game.best(ids(cards), need, folge).length >= need;
  assert.ok(full('CK SK HK', 3, false)); assert.ok(!full('CK SK HK DA', 4, false)); assert.ok(full('CK SK HK X1', 4, false)); assert.ok(full('C9 ST HJ DQ', 4, true)); assert.ok(full('CA S2 H3 D4', 4, true)); assert.ok(!full('CQ SK HA D2', 4, true)); assert.ok(full('C9 X1 HJ DQ', 4, true)); assert.ok(!full('C9 S9 HJ DQ', 4, true));
  for (const n of [3, 5, 8]) for (const karten of [3, 4]) { const s = newTable(n, { sammeln: 'folge', karten, joker: 2 }, n).state; assert.equal(s.hands.flat().length, n * karten); assert.equal(s.hands.flat().filter((c) => c[0] === 'X').length, 2); }
  assert.equal([...newTable(4, { ziehen: true, joker: 1 }).state.hands.flat(), ...newTable(4, { ziehen: true, joker: 1 }).state.stapel].length, 53);
});

/** Lässt in jeder Runde diesen Sitz verlieren (durch Fehlalarm). */
const lose = (t, s) => { t.act(s, 'zeichen'); const r = t.result; if (!t.over) t.nextRound(); return r; };

test('Buchstaben: Volles Wort scheidet aus, der Letzte gewinnt', () => {
  const t = newTable(3, { ende: 3 }); lose(t, 1); assert.equal(t.view(0).seats[1].badges[0].text.de, 'S'); lose(t, 1); assert.equal(t.view(0).seats[1].badges[0].text.de, 'S A');
  const r = lose(t, 1); assert.ok(r.notes.some((n) => n.de === 'Ausgeschieden: {s1}')); assert.equal(t.over, false, 'die anderen spielen weiter');
  assert.deepEqual(t.state.hands.map((h) => h.length), [4, 0, 4]); assert.deepEqual(t.view(1).idle, 'over'); assert.deepEqual(t.legal(1), []);
  lose(t, 2); lose(t, 2); lose(t, 2); assert.equal(t.over, true); assert.deepEqual(t.totals, [0, -3, -3]);
  const s = newTable(3, { ende: 3, ausscheiden: false }); lose(s, 1); lose(s, 1); lose(s, 1); assert.equal(s.over, true, 'ohne Ausscheiden ist beim ersten vollen Wort Schluss');
});

test('K.o.: Jeder Verlierer ist sofort raus', () => {
  const t = newTable(4, { ende: 1 }); lose(t, 2); assert.equal(t.over, false); lose(t, 0); assert.equal(t.over, false); lose(t, 3); assert.equal(t.over, true); assert.deepEqual(t.totals, [-1, 0, -1, -1]);
});

test('Heimliches Zeichen verrät nichts außer dem Schild', () => {
  const t = setup(VOLL, { zeichen: 'leise' }); t.act(1, 'gib:CQ.0'); const before = t.view(1); t.act(0, 'zeichen'); const after = t.view(1);
  assert.deepEqual(after.prompt, before.prompt); assert.deepEqual(t.legal(1).find((a) => a.id === 'zeichen').tone, 'muted'); assert.equal(after.seats[0].badges[0].text.de, 'Nase'); assert.ok(before.turns.includes(1) && after.turns.includes(1));
});

test('Echtzeit: Wer nichts zu tun hat, wartet, und die KI reagiert je nach Stärke', () => {
  const t = setup(VOLL); assert.equal(t.live(1, 1).key, 'gib0'); assert.equal(t.live(0, 1).key, 'voll'); t.act(0, 'zeichen'); const wait = [1, 2, 3].map((l) => t.live(1, l).wait); assert.ok(wait[0] > wait[1] && wait[1] > wait[2]); assert.equal(t.view(0).live, true);
  const slow = setup(VOLL, { tempo: 'ruhig' }); slow.act(0, 'zeichen'); assert.ok(slow.live(1, 2).wait > wait[1] * 1.5);
});

test('Der Wecker einer KI läuft weiter, auch wenn andere dazwischen ziehen', () => {
  const t = newTable(3, { ziehen: true }, 5); const clock = new LiveClock(makeRng(1)); const s = t.state.erster; const level = (x) => (x === s ? 2 : null);
  const a = clock.next(t, level, 0); const b = clock.next(t, level, 300); assert.deepEqual(a, b); clock.shift(500); assert.equal(clock.next(t, level, 300).at, a.at + 500);
});

test('Runner: Partie nur mit KI läuft durch, Menschen dürfen jederzeit', async () => {
  const table = newTable(4, {}, 3, 1);
  await new Promise((done) => { const r = new Runner({ table, pace: 0, seats: Array.from({ length: 4 }, () => ({ kind: 'ai', level: 2, brain })), onUpdate: () => { if (table.roundOver) { r.stop(); done(); } } }); r.start(); });
  assert.equal(table.over, true);
  const mine = newTable(3, {}, 4, 1); const r = new Runner({ table: mine, seats: [{ kind: 'human' }, { kind: 'ai', level: 1, brain }, { kind: 'ai', level: 1, brain }] }); r.start(); r.act(0, mine.legal(0)[0].id); assert.equal(mine.moves, 1); r.halt(true); r.stop();
});

test('Gedachte Verteilungen passen zum Wissen des Sitzes', () => {
  const rng = makeRng(3); const t = setup(LAGE); t.act(0, 'gib:HQ.0'); t.act(1, 'gib:HK.0'); t.act(2, 'gib:DK.0');
  for (let i = 0; i < 20; i++) { const d = t.sample(0, rng); assert.deepEqual(d.hands[0], t.state.hands[0]); assert.ok(d.hands[1].includes('HQ.0'), 'meine Karte liegt sicher noch beim Nachbarn'); assert.equal(new Set(d.hands.flat()).size, 12); assert.deepEqual(game.view(d, 0), game.view(t.state, 0)); }
});

test('KI: nur Erlaubtes, drückt mit vier Gleichen und bei fremdem Zeichen, behält Paare', () => {
  const rng = makeRng(5);
  for (let seed = 1; seed < 60; seed++) {
    const t = newTable(3 + (seed % 6), { ziehen: seed % 2 === 0, sammeln: seed % 5 ? 'gleiche' : 'folge', joker: seed % 3, taeuschen: seed % 4 === 0 }, seed, 1); let n = 0; const clock = new LiveClock(rng);
    while (!t.over && n++ < 6000) { const x = clock.next(t, () => 1 + (seed % 3), n); clock.done(x.seat); const id = think(t, x.seat, brain, 1 + (seed % 3), rng); assert.ok(t.legal(x.seat).some((a) => a.id === id)); t.act(x.seat, id); } assert.ok(t.over, `Partie ${seed}`);
  }
  for (const level of [1, 2, 3]) { const t = setup(VOLL); assert.equal(think(t, 0, brain, level, rng), 'zeichen'); assert.notEqual(think(t, 1, brain, level, rng), 'zeichen'); t.act(0, 'zeichen'); assert.equal(think(t, 1, brain, level, rng), 'zeichen'); }
  for (let i = 0; i < 30; i++) { const t = setup(LAGE); const keep = new Set(['gib:CK.0', 'gib:SK.0']); assert.ok(!keep.has(think(t, 0, brain, 2, rng))); assert.ok(!keep.has(think(t, 0, brain, 3, rng))); }
});

test('KI im Wettstreit: Starke schlafen seltener', () => {
  const lost = [0, 0, 0]; const rng = makeRng(11);
  for (let seed = 1; seed <= 80; seed++) { const t = newTable(3, {}, seed, 1); const clock = new LiveClock(rng); let now = 0; while (!t.over) { const x = clock.next(t, (s) => s + 1, now); now = x.at; clock.done(x.seat); t.act(x.seat, think(t, x.seat, brain, x.seat + 1, rng), { now }); } t.totals.forEach((p, i) => { lost[i] -= p; }); }
  assert.ok(lost[0] > lost[1] && lost[1] > lost[2], lost.join(' '));
});

/* Stufe 4 mit fester Zahl gedachter Verteilungen, damit nichts an der Rechenzeit hängt. */
const profi = makeBrain(kit, { welten: 200, zeit: 1e6 });
test('Profi: spielt mit allen Hausregeln zu Ende, reagiert flink, aber wie ein Mensch', async () => {
  const rng = makeRng(6); const quick = makeBrain(kit, { welten: 30, zeit: 1e6, finte: 0.12 });
  for (let seed = 1; seed < 40; seed++) { const t = newTable(3 + (seed % 6), { ziehen: seed % 2 === 0, sammeln: seed % 5 ? 'gleiche' : 'folge', joker: seed % 3, karten: seed % 7 ? 4 : 3, richtung: seed % 4 ? 'links' : 'rechts', taeuschen: seed % 4 === 0 }, seed, 1); let n = 0; const clock = new LiveClock(rng); while (!t.over && n++ < 6000) { const x = clock.next(t, () => 4, n); clock.done(x.seat); const id = think(t, x.seat, quick, 4, rng, { ms: 1e6 }); assert.ok(t.legal(x.seat).some((a) => a.id === id)); t.act(x.seat, id); } assert.ok(t.over, `Partie ${seed}`); }
  const t = setup(VOLL); t.act(0, 'zeichen'); assert.ok(t.live(1, 4).wait < t.live(1, 3).wait && t.live(1, 4).wait >= 600); assert.equal(think(t, 1, profi, 4, rng), 'zeichen');
  const r = newTable(4, {}, 5, 1); await new Promise((done) => { const run = new Runner({ table: r, pace: 0, seats: Array.from({ length: 4 }, () => ({ kind: 'ai', level: 4, brain: quick })), onUpdate: () => { if (r.roundOver) { run.stop(); done(); } } }); run.start(); }); assert.ok(r.over);
});
test('Profi: hält fest, was sie sammelt, und jagt keinen Karten nach, die schon weg sind', () => {
  const rng = makeRng(7); for (let i = 0; i < 10; i++) { const t = setup(LAGE); assert.ok(!['gib:CK.0', 'gib:SK.0'].includes(think(t, 0, profi, 4, rng, { ms: 1e6 }))); }
  const t = newTable(3, { ziehen: true }, 5); const s = t.state.erster; t.state.hands[s] = ['C5.0', 'D5.0', 'H9.0', 'S9.0', 'CK.0']; t.state.gave[s] = ['5', '2', '3']; t.state.bekam[s] = []; const id = think(t, s, profi, 4, rng, { ms: 1e6 }); assert.ok(id.startsWith('gib:C5') || id.startsWith('gib:D5'), 'eine Fünf ist schon weitergegeben, der Vierling geht nicht mehr auf');
});

test('Lektionen laufen durch', () => { for (const l of read('lektionen.json').lessons) assert.deepEqual(runLesson({ game, manifest, brain }, l), []); });

test('Zustand bleibt unberührt, wenn die KI überlegt', () => { const t = setup(LAGE); const before = clone(t.state); think(t, 0, brain, 3, makeRng(1)); assert.deepEqual(t.state, before); });
