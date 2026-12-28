import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, Runner, RuleError, think, makeRng, clone, seatNames, validateManifest, cleanOptions } from '../core/runtime.js';
import { checkGame } from '../tools/pruefen.mjs';
import makeGame from '../packs/games/luegen/game.js';
import makeBrain from '../packs/games/luegen/ai.js';

const manifest = JSON.parse(await readFile(new URL('../packs/games/luegen/paket.json', import.meta.url), 'utf8'));
const game = makeGame(kit);
const brain = makeBrain(kit);

/* ------------------------------------------------------------------ */
/* Hilfen                                                               */
/* ------------------------------------------------------------------ */
const ids = (text) => (text ? text.trim().split(/\s+/).map((c) => `${c}.0`) : []);
const HAND = (seat) => 1 << seat;
const newTable = (options = {}, extra = {}) => new Table({ game, manifest, players: 3, rounds: 1, seed: 1, dealer: 2, options, ...extra });

/** Tisch mit vorgegebenen Blättern. Sitz 0 eröffnet. Übrige Karten sind aus dem Spiel. */
function deal(hands, options = {}) {
  const table = newTable({ karten: '52', ...options }, { players: hands.length, dealer: hands.length - 1 });
  const s = table.state;
  s.hands = hands.map(ids);
  s.cards = s.hands.flat();
  assert.equal(new Set(s.cards).size, s.cards.length, 'Karte doppelt vergeben');
  const everyone = (1 << hands.length) - 1;
  s.know = [...hands.keys(), hands.length].map((v) => s.cards.map((c) => (s.hands[v]?.includes(c) ? HAND(v) : v === hands.length ? everyone : everyone & ~HAND(v))));
  return table;
}
/** Wählt Karten und legt sie mit der Behauptung r (beim Nachlegen ohne r). */
function lay(table, seat, cards, r) {
  for (const c of ids(cards)) table.act(seat, `wahl:${c}`);
  if (r && !table.legal(seat).some((a) => a.id === `leg:${r}`)) table.act(seat, 'mehr');
  return table.act(seat, r ? `leg:${r}` : 'leg');
}
/** Lässt den Tisch alles erledigen, was er von selbst tut. */
function settle(table) { const events = []; while (table.auto()) events.push(...table.runAuto()); return events; }
const actions = (table, seat) => table.legal(seat).map((a) => a.id);
const zone = (view, id) => view.zones.find((z) => z.id === id);
const sizes = (table) => table.state.hands.map((h) => h.length);

/** Spielt eine Partie nur mit KI. watch(table, seat) läuft vor jedem Zug. */
function play({ players, options = {}, levels = [2], seed = 1, rounds = 1, watch }) {
  const table = new Table({ game, manifest, players, options, rounds, seed });
  const rng = makeRng(seed + 77);
  let steps = 0;
  while (!table.over) {
    assert.ok(++steps < 3000 * rounds, `Partie endet nicht (Startwert ${seed})`);
    if (table.roundOver) { table.nextRound(); continue; }
    if (table.auto()) { table.runAuto(); continue; }
    const seat = table.turns()[0];
    watch?.(table, seat);
    const legal = table.legal(seat);
    const id = brain.choose({ legal, seat, level: levels[seat % levels.length], rng, view: table.view(seat), options, game, sample: () => table.sample(seat, rng) });
    assert.ok(legal.some((a) => a.id === id), `KI wählt Unerlaubtes: ${id}`);
    table.act(seat, id);
  }
  return table;
}

/* ------------------------------------------------------------------ */
/* Beschreibung                                                         */
/* ------------------------------------------------------------------ */
const cpu = () => process.cpuUsage().user / 1000;                 // eigene Rechenzeit in ms: Was sonst noch auf dem Rechner läuft, zählt nicht

test('paket.json ist gültig, Klappentexte haben die richtige Länge', async () => {
  assert.deepEqual(validateManifest(manifest), []);
  for (const file of Object.values(manifest.rules)) {
    const text = await readFile(new URL(`../packs/games/luegen/${file}`, import.meta.url), 'utf8');
    const words = text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
    assert.ok(words >= 180 && words <= 560, `${file}: ${words} Wörter`);
    assert.doesNotMatch(text, /[–—]/, `${file} enthält einen Gedankenstrich`);
  }
});

test('Alle Karten werden verteilt: 32 zu dritt, sonst 52, auf Wunsch anders', () => {
  const total = (players, karten) => kit.sum(newTable(karten ? { karten } : {}, { players }).state.hands, (h) => h.length);
  assert.equal(total(3), 32);
  for (const n of [4, 5, 6, 7, 8]) assert.equal(total(n), 52);
  assert.equal(total(3, '52'), 52);
  assert.equal(total(8, '32'), 32);
  const t = newTable({ karten: '32' }, { players: 5 });
  assert.ok(t.state.hands.flat().every((c) => '789TJQKA'.includes(kit.rank(c))));
  assert.ok(Math.max(...sizes(t)) - Math.min(...sizes(t)) <= 1);
  assert.deepEqual(t.turns(), [(t.dealer + 1) % 5]);
});

/* ------------------------------------------------------------------ */
/* Legen und Zweifeln                                                   */
/* ------------------------------------------------------------------ */
test('Karten sind Schalter, höchstens vier, der wahre Wert ist golden', () => {
  const t = deal(['CK SK C2 C3 C4', 'HK S2', 'DK S3']);
  assert.ok(t.legal(0).every((a) => a.card && a.selected === false));
  t.act(0, 'wahl:CK.0'); t.act(0, 'wahl:SK.0');
  assert.equal(t.legal(0).find((a) => a.id === 'wahl:CK.0').selected, true);
  assert.equal(t.legal(0).find((a) => a.tone === 'gold').id, 'leg:K');
  t.act(0, 'wahl:C2.0'); t.act(0, 'wahl:C3.0');
  assert.throws(() => t.act(0, 'wahl:C4.0'), RuleError);
  t.act(0, 'wahl:C3.0'); t.act(0, 'wahl:C2.0');
  t.act(0, 'leg:K');
  assert.deepEqual(t.state.claim, { seat: 0, rank: 'K', n: 2 });
  assert.deepEqual(t.turns(), [1]);
  assert.deepEqual(sizes(t), [3, 2, 2]);
});

test('Beim Eröffnen gibt es höchstens zehn Knöpfe, „Mehr“ zeigt alle Werte', () => {
  const t = newTable({ karten: '52' });
  t.act(0, `wahl:${t.state.hands[0][0]}`);
  const buttons = () => t.legal(0).filter((a) => !a.card);
  assert.ok(buttons().length <= 10);
  assert.equal(buttons()[0].tone, 'gold');
  t.act(0, 'mehr');
  assert.equal(buttons().filter((a) => a.id.startsWith('leg:')).length, 13);
});

test('Lüge: Der Lügner nimmt den ganzen Stapel, der Zweifler eröffnet', () => {
  const t = deal(['CK SK C2 C3 C4', 'HQ S2 S4', 'DK S3 S5']);
  lay(t, 0, 'CK SK', 'K');
  lay(t, 1, 'HQ');
  assert.equal(t.state.claim.rank, 'K');
  t.act(2, 'zweifel');
  assert.equal(t.state.phase, 'auf');
  assert.deepEqual(t.legal(1), []);
  const events = settle(t);
  assert.ok(events.some((e) => e.type === 'flip'));
  assert.ok(events.some((e) => e.type === 'say' && e.text.de === 'Gelogen!' && e.seat === 2));
  assert.ok(events.some((e) => e.type === 'bonus' && e.seat === 1 && e.text === '+3'));
  assert.deepEqual(sizes(t), [3, 5, 3]);
  assert.ok(['CK.0', 'SK.0', 'HQ.0'].every((c) => t.state.hands[1].includes(c)));
  assert.deepEqual(t.turns(), [2]);
  assert.equal(t.state.claim, null);
});

test('Wahrheit: Der Zweifler nimmt den Stapel, der Ehrliche eröffnet', () => {
  const t = deal(['CK SK C2 C3 C4', 'HK S2 S4', 'DK S3 S5']);
  lay(t, 0, 'CK C2', 'K');                                    // hier wurde gelogen, das zählt aber nicht mehr
  lay(t, 1, 'HK');
  t.act(2, 'zweifel');
  const events = settle(t);
  assert.ok(events.some((e) => e.type === 'say' && e.text.de === 'Stimmt!' && e.seat === 1));
  assert.deepEqual(sizes(t), [3, 2, 6]);
  assert.deepEqual(t.turns(), [1]);
});

test('Eine falsche Karte reicht, und sie kommt zuletzt ans Licht', () => {
  const t = deal(['C2 CK SK C3', 'HK S2 S4', 'DK S3 S5']);
  lay(t, 0, 'C2 CK SK', 'K');
  t.act(1, 'zweifel');
  const faces = () => zone(t.view(2), 'gelegt').cards.map((c) => c.face);
  assert.deepEqual(faces(), [null, null, null]);
  t.runAuto(); assert.deepEqual(faces().map((f) => f?.[1] ?? null), ['K', null, null]);
  t.runAuto(); assert.deepEqual(faces().map((f) => f?.[1] ?? null), ['K', 'K', null]);
  assert.equal(t.state.lie, null);                            // noch ist nichts verraten
  t.runAuto(); assert.deepEqual(faces().map((f) => f[1]), ['K', 'K', '2']);
  assert.equal(t.state.phase, 'urteil');
  assert.equal(t.state.loser, 0);
});

/* ------------------------------------------------------------------ */
/* Schluss                                                              */
/* ------------------------------------------------------------------ */
test('Letzte Karten: Der Nächste darf noch zweifeln, geglaubt ist gewonnen', () => {
  const t = deal(['CK', 'HK S2 S4', 'DK S3']);
  lay(t, 0, 'CK', 'A');                                       // glatt gelogen
  assert.equal(t.roundOver, false);
  assert.deepEqual(t.turns(), [1]);
  assert.deepEqual(actions(t, 1), ['zweifel', 'glaub']);
  t.act(1, 'glaub');
  assert.equal(zone(t.view(1), 'gelegt').cards[0].face, 'CK');  // zum Schluss sieht man es
  assert.match(t.view(1).prompt.de, /gelogen/);
  settle(t);
  assert.ok(t.roundOver);
  assert.deepEqual(t.result.winners, [0]);
  assert.deepEqual(t.result.points, [4, 0, 1]);
});

test('Letzte Karten gelogen und erwischt: Es geht weiter', () => {
  const t = deal(['CK', 'HK S2 S4', 'DK S3']);
  lay(t, 0, 'CK', 'A');
  t.act(1, 'zweifel');
  settle(t);
  assert.equal(t.roundOver, false);
  assert.deepEqual(sizes(t), [1, 3, 2]);
  assert.deepEqual(t.turns(), [1]);
});

test('Letzte Karten ehrlich, trotzdem gezweifelt: gewonnen, der Zweifler nimmt den Stapel', () => {
  const t = deal(['CK SK', 'HK S2', 'DK S3 S4']);
  lay(t, 0, 'CK SK', 'K');
  t.act(1, 'zweifel');
  settle(t);
  assert.deepEqual(t.result.winners, [0]);
  assert.deepEqual(sizes(t), [0, 4, 3]);
  assert.deepEqual(t.result.points, [4, 0, 1]);
});

test('Notbremse: Nach 24 Zweifeln gewinnt die kleinste Hand', () => {
  const t = deal(['CK C2 C3', 'HK S2', 'DK S3 S4 S5']);
  t.state.reveals = 23;
  assert.equal(t.view(0).facts.find((f) => f.label.de === 'Zweifel übrig').value, '1');
  lay(t, 0, 'CK', 'K');
  t.act(1, 'zweifel');
  settle(t);
  assert.ok(t.roundOver);
  assert.deepEqual(sizes(t), [2, 3, 4]);
  assert.deepEqual(t.result.winners, [0]);
  assert.deepEqual(t.result.points, [4, 1, 0]);
});

/* ------------------------------------------------------------------ */
/* Vierlinge                                                            */
/* ------------------------------------------------------------------ */
test('Vierlinge: offen ablegen, weiter am Zug, der Wert ist aus dem Spiel', () => {
  const t = deal(['C5 S5 H5 D5 C2', 'HK S2', 'DK S3']);
  assert.ok(actions(t, 0).includes('vier:5'));
  t.act(0, 'vier:5');
  assert.deepEqual(sizes(t), [1, 2, 2]);
  assert.deepEqual(t.turns(), [0]);
  t.act(0, 'wahl:C2.0'); if (actions(t, 0).includes('mehr')) t.act(0, 'mehr');
  assert.ok(!actions(t, 0).includes('leg:5'));
});

test('Vierlinge: nicht der angesagte Wert, abschaltbar, und als letzte Karten der Sieg', () => {
  const four = ['CK C2 C3', 'C5 S5 H5 D5 S2', 'DK S3'];
  const t = deal(four);
  lay(t, 0, 'C2', '5');
  assert.ok(!actions(t, 1).includes('vier:5'));
  assert.ok(!actions(deal([four[1], four[0], four[2]], { vierlinge: false }), 0).some((id) => id.startsWith('vier')));
  const u = deal(['C5 S5 H5 D5', 'HK S2', 'DK S3 S4']);
  u.act(0, 'vier:5');
  assert.deepEqual(u.result.winners, [0]);
});

/* ------------------------------------------------------------------ */
/* Wer darf zweifeln?                                                   */
/* ------------------------------------------------------------------ */
test('Nur der Nächste: Kein anderer Sitz hat etwas zu sagen', () => {
  const t = deal(['CK C2 C3', 'HK S2', 'DK S3', 'D2 D3']);
  lay(t, 0, 'CK', 'K');
  assert.deepEqual(t.turns(), [1]);
  assert.ok(actions(t, 1).includes('zweifel'));
  assert.deepEqual([actions(t, 0), actions(t, 2), actions(t, 3)], [[], [], []]);
});

test('Alle dürfen zweifeln: jeder in seinem Tempo, der erste Zweifel zählt', () => {
  const t = deal(['CK C2 C3', 'HK S2 S4', 'DK S3', 'D2 D3', 'D4 D5'], { zweifeln: 'alle' });
  lay(t, 0, 'C2', 'K');
  assert.deepEqual(t.turns(), [2, 3, 4]);                     // der Nächste entscheidet danach in seinem Zug
  t.act(4, 'glaub');
  assert.deepEqual(t.turns(), [2, 3]);
  t.act(2, 'raus');
  t.act(3, 'zweifel');
  settle(t);
  assert.deepEqual(sizes(t), [3, 3, 2, 2, 2]);
  assert.deepEqual(t.turns(), [3]);
});

test('Alle dürfen zweifeln: Wer sich raushält, wird erst bei den letzten Karten wieder gefragt', () => {
  const t = deal(['CK C2 C3', 'HK', 'DK S3', 'D2 D3'], { zweifeln: 'alle' });
  lay(t, 0, 'CK', 'K');
  t.act(2, 'raus'); t.act(3, 'raus');
  assert.deepEqual(t.turns(), [1]);
  lay(t, 1, 'HK');
  assert.deepEqual(t.turns(), [2, 3, 0]);
  assert.ok(!actions(t, 3).includes('raus'));
  t.act(0, 'glaub'); t.act(3, 'glaub'); t.act(2, 'glaub');
  settle(t);
  assert.deepEqual(t.result.winners, [1]);
});

test('Runner: Während ein Mensch überlegt, entscheiden die anderen schon', async () => {
  const table = new Table({ game, manifest, players: 5, rounds: 1, seed: 5, options: { zweifeln: 'alle' } });
  const rng = makeRng(3);
  await new Promise((resolve, reject) => {
    const guard = setTimeout(() => reject(new Error('Partie bleibt stehen')), 20000);
    const human = () => {
      if (table.roundOver) { runner.stop(); clearTimeout(guard); resolve(); return; }
      if (table.auto()) return;
      const mine = [0, 3].find((s) => table.turns().includes(s));
      if (mine === undefined) return;
      setTimeout(() => { if (!table.roundOver && !table.auto() && table.turns().includes(mine)) runner.act(mine, think(table, mine, brain, 2, rng)); }, 0);
    };
    const runner = new Runner({ table, pace: 0, seats: [0, 1, 2, 3, 4].map((s) => (s === 0 || s === 3 ? { kind: 'human' } : { kind: 'ai', level: 3, brain, delay: 0 })), onUpdate: human });
    runner.start();
  });
  assert.ok(table.over);
});

/* ------------------------------------------------------------------ */
/* Geheimnisse                                                          */
/* ------------------------------------------------------------------ */
test('Die Ansicht verrät keine fremde Karte und keine Auswahl', () => {
  for (const [players, zweifeln] of [[3, 'next'], [5, 'alle'], [8, 'next']]) {
    play({
      players, options: { zweifeln }, seed: players, levels: [3, 1, 2],
      watch(t) {
        const open = t.state.phase === 'auf' ? t.state.pile.at(-1).cards.slice(0, t.state.shown) : [];
        for (let s = -1; s < players; s++) {
          const v = t.view(s);
          const own = s >= 0 ? t.state.hands[s] : [];
          const text = JSON.stringify(v);
          for (const c of t.state.cards) if (!own.includes(c) && !open.includes(c)) assert.ok(!text.includes(c), `Sitz ${s} sieht ${c}`);
          if (s !== t.state.turn) assert.ok(!t.legal(s).some((a) => a.selected));
        }
      },
    });
  }
});

test('determinize: alles Bekannte bleibt, alles andere wird wirklich neu verteilt', () => {
  const rng = makeRng(8);
  let moved = 0; let checks = 0;
  for (const [players, zweifeln, karten] of [[3, 'next', '32'], [4, 'alle', '52'], [6, 'next', '52']]) {
    play({
      players, options: { zweifeln, karten }, seed: 20 + players, levels: [2, 3, 1],
      watch(t) {
        const before = JSON.stringify(t.state);
        for (let s = -1; s < players; s++) {
          const o = game.determinize(clone(t.state), s, rng);
          assert.deepEqual(game.view(o, s), game.view(t.state, s));
          if (s >= 0) { assert.deepEqual(game.legal(o, s), game.legal(t.state, s)); assert.deepEqual(o.know[s], t.state.know[s]); }
          assert.deepEqual(o.hands.map((h) => h.length), sizes(t));
          assert.deepEqual(o.hands.concat(o.pile.map((x) => x.cards)).flat().sort(), t.state.hands.concat(t.state.pile.map((x) => x.cards)).flat().sort());
          // Jede Karte liegt dort, wo sie aus Sicht dieses Sitzes liegen darf, und die eigenen gelegten bleiben liegen
          const know = t.state.know[s < 0 ? players : s];
          o.cards.forEach((c, i) => {
            const hand = o.hands.findIndex((h) => h.includes(c)); const pile = o.pile.find((x) => x.cards.includes(c));
            const place = hand >= 0 ? 1 << hand : pile ? 256 << pile.seat : 0;
            assert.ok(place === know[i] || place & know[i], `Sitz ${s}: ${c} liegt unmöglich`);
          });
          t.state.pile.forEach((x, j) => { if (x.seat === s) assert.deepEqual(o.pile[j].cards, x.cards); });
          if (s !== t.state.turn) assert.deepEqual(o.pick, []);
          checks += 1; if (JSON.stringify(o.hands) !== JSON.stringify(t.state.hands)) moved += 1;
        }
        assert.equal(JSON.stringify(t.state), before);
      },
    });
  }
  assert.ok(moved > checks * 0.9, `nur ${moved} von ${checks} Stichproben gemischt`);
});

test('determinize: Aufgedeckte und selbst gelegte Karten bleiben beim Aufnehmenden', () => {
  const t = deal(['CK SK C2 C3 C4', 'HQ S2 S4', 'DK S3 S5']);
  lay(t, 0, 'CK C2', 'K');
  lay(t, 1, 'HQ');
  t.act(2, 'zweifel');
  settle(t);
  const rng = makeRng(4);
  for (let i = 0; i < 40; i++) {
    const zero = game.determinize(clone(t.state), 0, rng);
    for (const c of ['HQ.0', 'CK.0', 'C2.0']) assert.ok(zero.hands[1].includes(c), `Sitz 0 weiß, dass ${c} bei Sitz 1 ist`);
    assert.ok(game.determinize(clone(t.state), 2, rng).hands[1].includes('HQ.0'));
  }
  const seen = new Set(Array.from({ length: 60 }, () => game.determinize(clone(t.state), 2, rng).hands[1].slice().sort().join()));
  assert.ok(seen.size > 5, 'der Rest bleibt offen');
});

/* ------------------------------------------------------------------ */
/* Texte                                                                */
/* ------------------------------------------------------------------ */
test('Einsteigerhilfe: nur eigenes Wissen, höchstens 110 Zeichen, nichts bleibt leer', () => {
  const t = deal(['C2 S2 CK', 'HK SK DK S4', 'S3 H3']);
  lay(t, 0, 'C2 S2', 'K');
  assert.equal(t.view(1).tip.de, 'Du hast selbst drei Könige, also kann das nicht stimmen.');
  assert.match(game.explain(t.state, 1, 'zweifel').de, /drei davon/);
  for (const players of [3, 6]) {
    play({
      players, options: { zweifeln: players === 3 ? 'next' : 'alle' }, seed: 40 + players, levels: [1, 2, 3],
      watch(state) {
        for (let s = 0; s < players; s++) {
          const v = state.view(s);
          for (const lang of ['de', 'en']) {
            const texts = [v.prompt, v.tip, ...v.facts.map((f) => f.value), ...state.legal(s).flatMap((a) => [a.label, a.group, game.explain(state.state, s, a.id)])].filter(Boolean);
            for (const x of texts) {
              const line = seatNames(kit.t(x, lang), (i) => (i === s ? 'Du' : `Sitz ${i}`));
              assert.ok(line && !/undefined|null|\{s|NaN|\[object/.test(line), line);
            }
            if (v.tip) assert.ok(kit.t(v.tip, lang).length <= 110, kit.t(v.tip, lang));
          }
          assert.equal(!!v.tip, v.turns.includes(s));
        }
      },
    });
  }
});

test('Zufallsspiel über alle Spielerzahlen und Optionen ohne Auffälligkeit', () => {
  assert.deepEqual(checkGame({ game, manifest }, { rounds: 30, seed: 11 }).errors, []);
});

/* ------------------------------------------------------------------ */
/* KI                                                                   */
/* ------------------------------------------------------------------ */
test('KI spielt auf allen Stufen, Spielerzahlen und Optionen zu Ende', () => {
  let seed = 100;
  for (const players of [3, 4, 5, 6, 7, 8]) {
    for (const [karten, zweifeln, vierlinge] of [['auto', 'next', true], ['32', 'alle', false], ['52', 'alle', true], ['52', 'next', false]]) {
      const t = play({ players, options: { karten, zweifeln, vierlinge }, levels: [1, 2, 3], seed: seed++, rounds: 2 });
      assert.ok(t.totals.every((x) => x >= 0));
      assert.ok(t.state.reveals <= 24);
    }
  }
});

test('Höhere Stufen gewinnen klar öfter', () => {
  for (const [strong, weak] of [[2, 1], [3, 2]]) {
    const points = [0, 0];
    for (let n = 0; n < 80; n++) {
      const side = (s) => (s + n) % 2;
      const t = play({ players: 4, levels: [0, 1, 2, 3].map((s) => (side(s) ? weak : strong)), seed: 700 + (n >> 1) });
      t.totals.forEach((p, s) => { points[side(s)] += p; });
    }
    assert.ok(points[0] > points[1] * 1.3, `Stufe ${strong} gegen ${weak}: ${points}`);
  }
});

test('Stufe 3 hält sichere Lügen für sicher und schätzt sonst zwischen 0 und 1', () => {
  const t = deal(['C2 S2 CK', 'HK SK DK S4', 'S3 H3']);
  lay(t, 0, 'C2 S2', 'K');
  assert.ok(brain.doubtful(t.state, 1) > 0.99);
  const p = brain.doubtful(t.state, 2);
  assert.ok(p > 0 && p < 1);
});

test('Profi: zweifelt an den letzten Karten, wenn der andere sonst sicher gewinnt', () => {
  const pro = makeBrain(kit, { pro: { fix: 400 } }); const move = (t) => think(t, t.turns()[0], pro, 4, makeRng(5), { ms: 1 });
  const all = deal(['CK', 'C9 S9 H9 CJ SJ C8', 'H8 S7 D7 CQ SQ HQ D8 S8']); lay(all, 0, 'CK', 'Q'); assert.equal(move(all), 'zweifel', 'Glauben hieße, dass er gewinnt');
  const four = deal(['C2 S2', 'HK SK DK S4', 'S3 H3']); lay(four, 0, 'C2 S2', 'K'); assert.equal(move(four), 'zweifel', 'drei Könige auf der eigenen Hand');
});

test('Profi: in allen Spielarten erlaubt und in der Zeit', () => {
  const rng = makeRng(31); const { warn } = console; const bad = []; console.warn = (...a) => bad.push(a.join(' ')); let slow = 0;
  try {
    for (let n = 0; n < 12; n++) {
      const options = n < 3 ? {} : Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.4 : rng.pick(o.choices).value])); const t = new Table({ game, manifest, players: 3 + (n % 4), options: cleanOptions(manifest, options), seed: 900 + n, rounds: 1, single: true });
      for (let k = 0; k < 3000 && !t.over; k++) { if (t.auto()) { t.runAuto(); continue; } const [s] = t.turns(); const at = cpu(); const id = think(t, s, brain, 4, rng, { ms: 8 }); slow = Math.max(slow, cpu() - at); t.act(s, id); } assert.ok(t.over);
    }
  } finally { console.warn = warn; } assert.deepEqual(bad, []); assert.ok(slow < 600, `${slow.toFixed(0)} ms`);
});

test('Stufe 3 spielt gemischt: mal ehrlich, mal gelogen, beim Eröffnen wie beim Nachlegen', () => {
  const seen = { open: [0, 0], follow: [0, 0] };
  for (let seed = 0; seed < 40; seed++) {
    play({
      players: 4, levels: [3], seed: 300 + seed,
      watch(t, seat) {
        const { pick, claim } = t.state;
        if (!pick.length) return;
        const id = brain.choose({ legal: t.legal(seat), seat, level: 3, rng: makeRng(1), game, sample: () => t.sample(seat, makeRng(1)) });
        if (!id.startsWith('leg')) return;
        const r = id.split(':')[1] || claim.rank;
        seen[claim ? 'follow' : 'open'][pick.some((c) => kit.rank(c) !== r) ? 1 : 0] += 1;
      },
    });
  }
  const share = ([honest, lied]) => lied / (honest + lied);
  assert.ok(share(seen.open) > 0.03 && share(seen.open) < 0.5, `eröffnet ${seen.open}`);
  assert.ok(share(seen.follow) > 0.2 && share(seen.follow) < 0.8, `nachgelegt ${seen.follow}`);
});
