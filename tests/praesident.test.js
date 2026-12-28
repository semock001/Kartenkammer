/* Regeln von Präsident: Kombinationen, Passen, Abräumen, Vierlinge, Ränge, Tausch, KI. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, clone, defaultOptions } from '../core/runtime.js';
import makeGame from '../packs/games/praesident/game.js';
import makeBrain from '../packs/games/praesident/ai.js';

const manifest = JSON.parse(readFileSync(new URL('../packs/games/praesident/paket.json', import.meta.url)));
const game = makeGame(kit); const brain = makeBrain(kit);
const newTable = (players = 4, options = {}, seed = 1, rounds = 3) => new Table({ game, manifest, players, options: { ...defaultOptions(manifest), ...options }, seed, rounds });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.0`);
const faces = (list) => list.map((c) => c.slice(0, 2)).join(' ');
function setup(hands, options = {}, turn = 0) {
  const table = newTable(hands.length, options); const s = table.state;
  Object.assign(s, { hands: hands.map(ids), phase: 'spiel', turn, top: null, pile: [], passed: hands.map(() => false), order: [], tausch: [], umgedreht: false, rang: null }); return table;
}
const plays = (table, seat) => table.legal(seat).filter((a) => a.card).map((a) => a.id);
const settle = (table) => { while (!table.roundOver && table.auto()) table.runAuto(); };

const cpu = () => process.cpuUsage().user / 1000;                 // eigene Rechenzeit in ms: Was sonst noch auf dem Rechner läuft, zählt nicht

test('Geben: alle 52 Karten, die Kreuz-Drei beginnt', () => {
  for (const n of [3, 4, 5, 6, 7]) {
    const { state } = newTable(n, {}, n); assert.equal(state.hands.flat().length, 52); assert.equal(new Set(state.hands.flat()).size, 52);
    const sizes = state.hands.map((h) => h.length); assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1);
    assert.ok(state.hands[state.turn].includes('C3.0'));
  }
});

test('Anfangen: eine Karte oder mehrere gleiche, alle zusammen zuerst', () => {
  const t = setup(['C5 S5 H5 DK', 'C6 S6', 'C7 S7']);
  const five = t.legal(0).filter((a) => a.card === 'S5.0');
  assert.deepEqual(five.map((a) => a.id), ['leg:S5.0:3', 'leg:S5.0:2', 'leg:S5.0:1']);
  assert.deepEqual(five[0].cards.map((c) => c.slice(0, 2)).sort(), ['C5', 'H5', 'S5']); assert.ok(five.every((a) => a.hidden));
  assert.ok(!t.legal(0).some((a) => a.id === 'passen'), 'wer beginnt, muss legen');
  t.act(0, 'leg:H5.0:1'); assert.equal(faces(t.state.hands[0]), 'C5 S5 DK', 'die angetippte Karte geht');
});

test('Überbieten: gleiche Anzahl, höherer Wert, die Zwei ist am höchsten', () => {
  const t = setup(['C8 S8 C3', 'C7 S7 CK SK HK D2 C9', 'S2 H2 CA C4', 'C5 S5']);
  t.act(0, 'leg:C8.0:2');
  assert.deepEqual([...new Set(plays(t, 1).map((id) => id[5] + id.slice(-1)))], ['K2'], 'nur das Königspaar, auch aus dreien');
  t.act(1, 'leg:HK.0:2'); assert.equal(faces(t.state.hands[1]), 'C7 S7 SK D2 C9');
  assert.deepEqual(plays(t, 2), ['leg:S2.0:2', 'leg:H2.0:2']); t.act(2, 'leg:S2.0:2');
  assert.deepEqual(t.auto(), { id: 'passen', delay: 1000 }, 'wer nicht kann, passt von selbst');
  settle(t); assert.equal(t.state.turn, 2); assert.equal(t.state.top, null);
});

test('Passen: raus bis zum Abräumen, mit Hausregel darf man wieder mitlegen', () => {
  const lage = ['C4 CA C9', 'C5 CQ C9', 'C6 CK C7', 'C3 CJ C8'];
  for (const passen of ['raus', 'wieder']) {
    const t = setup(lage, { passen }); t.act(0, 'leg:C4.0:1'); t.act(1, 'passen'); t.act(2, 'leg:C6.0:1'); t.act(3, 'leg:C8.0:1'); t.act(0, 'leg:C9.0:1');
    assert.equal(t.state.turn, passen === 'raus' ? 2 : 1); if (passen === 'wieder') { t.act(1, 'leg:CQ.0:1'); assert.equal(t.state.top.seat, 1); }
  }
});

test('Ist der Letzte am Stapel schon fertig, beginnt der Nächste nach ihm', () => {
  const t = setup(['C4 C5', 'H2', 'C6 C7', 'C3 CJ']);
  t.act(0, 'leg:C4.0:1'); t.act(1, 'leg:H2.0:1'); assert.deepEqual(t.state.order, [1]);
  settle(t); assert.equal(t.state.turn, 2); assert.equal(t.view(1).idle, true);
  assert.equal(t.view(0).seats[1].badges[0].text.de, '1. Präsident');
});

test('Vier gleiche: räumen ab, drehen um oder zählen normal', () => {
  const lage = ['C4 C5 C6', 'C7 S7 H7 D7 CK', 'C8 S8 C9'];
  const a = setup(lage); a.act(0, 'leg:C4.0:1'); assert.ok(plays(a, 1).includes('leg:C7.0:4') && plays(a, 1).includes('leg:C7.0:1'));
  a.act(1, 'leg:C7.0:4'); assert.equal(a.state.phase, 'raeumen'); a.runAuto(); assert.deepEqual([a.state.turn, a.state.top], [1, null]);
  assert.deepEqual(setup(lage, {}, 1).legal(1).filter((x) => x.card === 'C7.0').map((x) => x.id.slice(-1)), ['4', '3', '2', '1']);
  const o = setup(lage); o.act(0, 'leg:C4.0:1'); assert.equal(o.legal(1)[0].id, 'leg:C7.0:4', 'der Vierling steht vorn');
  const n = setup(lage, { vier: 'normal' }); n.act(0, 'leg:C4.0:1'); assert.ok(!plays(n, 1).includes('leg:C7.0:4'));
  const r = setup(['C3 S3 C2 CK C5', 'C7 S7 H7 D7 CJ', 'C8 C2 C9'], { vier: 'revolution' }, 1);
  assert.match(r.legal(1)[0].label.de, /Revolution/); r.act(1, 'leg:C7.0:4'); assert.equal(r.state.umgedreht, true); assert.equal(faces(r.view(0).zones[0].cards.map((c) => c.face)), 'C5 CK C2 S3 C3', 'die Hand wird umgedreht und steht wieder von niedrig nach hoch'); settle(r); r.act(1, 'leg:CJ.0:1');
  assert.deepEqual(r.state.order, [1]); assert.deepEqual(plays(r, 2), ['leg:C8.0:1', 'leg:C9.0:1'], 'jetzt schlägt niedrig hoch'); assert.match(r.view(2).prompt.de, /iedriger als Bube/);
});

test('Ränge und Punkte: Der Letzte wird Bettler', () => {
  const t = setup(['C2', 'C4 CK', 'C5 CA', 'C6 C7 C8']); t.act(0, 'leg:C2.0:1'); settle(t);
  t.act(1, 'leg:CK.0:1'); t.act(2, 'leg:CA.0:1'); settle(t); t.act(2, 'leg:C5.0:1'); t.act(3, 'leg:C8.0:1'); settle(t); t.act(3, 'leg:C6.0:1'); settle(t); t.act(3, 'leg:C7.0:1');
  assert.ok(t.roundOver); assert.deepEqual(t.state.order, [0, 2, 3, 1]); assert.deepEqual(t.result.points, [3, 0, 2, 1]); assert.deepEqual(t.result.winners, [0]);
  assert.deepEqual(t.result.lines.map((l) => l.value.de), ['Präsident', 'Vize', 'Knecht', 'Bettler']);
  assert.deepEqual(t.result.heads.map((h) => h.de), ['Du bist Präsident', 'Du bist Bettler', 'Du bist Vize', 'Du bist Knecht']); assert.deepEqual(t.result.aside, [2, 3]);
});

test('Tausch: die zwei Besten nach oben, zwei beliebige zurück, dann beginnt der Bettler', () => {
  for (const anfang of ['bettler', 'praesident']) {
    const t = newTable(4, { anfang }, 5); const rng = makeRng(3);
    while (!t.roundOver) { if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, think(t, s, brain, 2, rng)); } }
    const { order } = t.state; t.nextRound(); const s = t.state; const [first, vice, peasant, last] = order;
    assert.equal(s.phase, 'abgabe'); assert.equal(!!t.view(last).tip, anfang === 'bettler'); assert.ok(!t.view(peasant).tip); const best = s.hands[last].slice(-2); const one = s.hands[peasant].slice(-1);
    assert.ok(t.view(last).zones.find((z) => z.owner === last).cards.slice(-2).every((c) => c.mark?.de === 'weg'));
    t.runAuto(); assert.deepEqual(t.turns().sort(), [first, vice].sort()); assert.ok(best.every((c) => s.hands[first].includes(c)) && s.hands[vice].includes(one[0]));
    const back = s.hands[first].slice(0, 2); t.act(first, `wahl:${back[0]}`); assert.ok(!t.legal(first).some((a) => a.id === 'geben')); t.act(first, `wahl:${back[1]}`); t.act(first, 'geben');
    assert.ok(back.every((c) => s.hands[last].includes(c))); assert.equal(s.phase, 'geben', 'der Vize sucht noch');
    t.act(vice, `wahl:${s.hands[vice][0]}`); t.act(vice, 'geben');
    assert.equal(s.phase, 'spiel'); assert.equal(s.turn, anfang === 'bettler' ? last : first); assert.deepEqual(s.hands.map((h) => h.length), [13, 13, 13, 13]);
  }
  const ohne = newTable(3, { tausch: false }, 5); const rng = makeRng(3);
  while (!ohne.roundOver) { if (ohne.auto()) ohne.runAuto(); else { const s = ohne.turns()[0]; ohne.act(s, think(ohne, s, brain, 2, rng)); } }
  ohne.nextRound(); assert.equal(ohne.state.phase, 'spiel');
});

test('Geheim bleibt geheim, und wer getauscht hat, weiß, wohin seine Karten gingen', () => {
  const t = newTable(5, {}, 8, 4); const rng = makeRng(2);
  for (let n = 0; n < 3000 && !t.over; n++) {
    if (t.roundOver) { t.nextRound(); continue; }
    const seen = new Set([...t.state.pile, ...(t.state.top?.cards || [])]);
    for (let s = 0; s < 5; s++) {
      const json = JSON.stringify(t.view(s)); for (let o = 0; o < 5; o++) if (o !== s) for (const c of t.state.hands[o]) assert.ok(!json.includes(c), `Sitz ${s} sieht ${c}`);
      const d = game.determinize(t.state, s, rng); assert.deepEqual(game.view(clone(d), s), game.view(t.state, s)); assert.equal(new Set([...d.hands.flat(), ...seen]).size, t.state.hands.flat().length + seen.size);
      for (const [c, who] of Object.entries(t.state.known[s])) if (t.state.hands[who].includes(c)) assert.ok(d.hands[who].includes(c));
    }
    if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; t.act(s, think(t, s, brain, 1 + (n % 2), rng));
  }
  assert.ok(t.over);
});

test('Ganze Partien mit allen Hausregeln und Spielerzahlen, Zufall und KI', () => {
  let k = 0;
  for (const players of [3, 4, 5, 6, 7]) for (const vier of ['raeumen', 'revolution', 'normal']) for (const passen of ['raus', 'wieder']) {
    const t = newTable(players, { vier, passen, anfang: k % 2 ? 'bettler' : 'praesident' }, 40 + k); const rng = makeRng(k); k += 1; let steps = 0;
    while (!t.over && steps++ < 3000) { if (t.roundOver) { t.nextRound(); continue; } if (t.auto()) { t.runAuto(); continue; } const s = rng.pick(t.turns()); const id = k % 2 ? rng.pick(t.legal(s)).id : think(t, s, brain, 1 + (s % 2), rng); const why = game.explain(t.state, s, id); assert.ok(why.de && why.en); t.act(s, id); }
    assert.ok(t.over, `${players} Spieler, ${vier}, ${passen}`); assert.equal(t.totals.reduce((a, b) => a + b), 3 * (players * (players - 1)) / 2);
  }
});

/** Wird me vor dem anderen fertig, wenn beide fehlerlos spielen? Mit den echten Regeln durchgerechnet. */
function ahead(s, me, memo) {
  const at = s.order.indexOf(me); const o = s.hands.findIndex((h, i) => h.length && i !== me); if (s.phase === 'ende' || at >= 0) return at >= 0 && at === (s.order.length === s.hands.length ? s.hands.length - 2 : s.order.length - 1); if (o < 0) return true; if (!s.hands[me].length) return true;
  const next = (seat, id) => { const c = clone(s); game.apply(c, seat, id, { rng: makeRng(1), emit() {} }); return ahead(c, me, memo); }; const auto = game.auto(s); if (auto) return next(null, auto.id); const key = JSON.stringify([s.phase, s.hands, s.top?.cards, s.top?.seat, s.passed, s.turn]); if (memo.has(key)) return memo.get(key);
  const mine = s.turn === me; let v = !mine; for (const a of game.legal(s, s.turn)) if (next(s.turn, a.id) === mine) { v = mine; break; } memo.set(key, v); return v;
}
test('Profi: zu zweit am Ende rechnet er genau und gibt keinen sicheren Sieg her', () => {
  const pro = makeBrain(kit, { fix: 300 }); const rng = makeRng(8); let won = 0;
  for (let g = 0; g < 40; g++) {
    const deck = kit.shuffle(kit.buildDeck(manifest.deck), rng); const cut = (n) => deck.splice(0, n).map((c) => c.slice(0, 2)).join(' '); const t = setup([cut(4), cut(4), '']); t.state.order = [2]; const memo = new Map();
    while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } const [s] = t.turns(); if (s || t.legal(s).length < 2) { t.act(s, rng.pick(t.legal(s)).id); continue; } const before = ahead(clone(t.state), 0, memo); t.act(0, think(t, 0, pro, 4, rng, { ms: 400 })); if (before) { won += 1; assert.ok(ahead(clone(t.state), 0, memo), `Lage ${g}`); } }
  }
  assert.ok(won > 20, `${won}`); const t = setup(['C9 S9', 'CK C4', 'CA C5']); assert.match(think(t, 0, pro, 4, rng), /:2$/, 'beide auf einmal und fertig');
});
test('Profi: mit gewürfelten Hausregeln immer erlaubt und in der Zeit', () => {
  const rng = makeRng(19); const { warn } = console; const bad = []; console.warn = (...a) => bad.push(a.join(' ')); let slow = 0;
  try {
    for (let k = 0; k < 10; k++) {
      const options = k < 3 ? {} : Object.fromEntries(manifest.options.map((o) => [o.id, o.type === 'toggle' ? rng() < 0.5 : rng.pick(o.choices).value])); const t = newTable(3 + (k % 5), options, 240 + k, 2); let steps = 0;
      while (!t.over && steps++ < 2500) { if (t.roundOver) { t.nextRound(); continue; } if (t.auto()) { t.runAuto(); continue; } const s = rng.pick(t.turns()); const at = cpu(); const id = think(t, s, brain, 4, rng, { ms: 6 }); slow = Math.max(slow, cpu() - at); t.act(s, id); } assert.ok(t.over, `Partie ${k}`);
    }
  } finally { console.warn = warn; } assert.deepEqual(bad, []); assert.ok(slow < 600, `${slow.toFixed(0)} ms`);
});

test('KI: spielt fertig, wenn es geht, hält Paare zusammen und gibt Niedriges zurück', () => {
  const rng = makeRng(1); const t = setup(['C9 S9', 'CK C4', 'CA C5']); assert.match(think(t, 0, brain, 3, rng), /:2$/);
  const q = setup(['C4 C5 C6 C7', 'C8 S8 C9 H3 HQ', 'CA C5 C6']); q.act(0, 'leg:C4.0:1'); assert.equal(think(q, 1, brain, 2, rng), 'leg:C9.0:1');
});
