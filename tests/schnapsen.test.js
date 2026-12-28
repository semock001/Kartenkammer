/* Schnapsen und Sechsundsechzig: Bedienregeln, Paare, Tauschen, Zudrehen, Abrechnung, Punktziel, KI. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Table, kit, think, makeRng, clone, defaultOptions } from '../core/runtime.js';
import makeGame from '../packs/games/schnapsen/game.js';
import makeBrain from '../packs/games/schnapsen/ai.js';

const read = (id, file) => readFileSync(new URL(`../packs/games/${id}/${file}`, import.meta.url), 'utf8');
const manifests = Object.fromEntries(['schnapsen', 'sechsundsechzig'].map((id) => [id, JSON.parse(read(id, 'paket.json'))]));
const game = makeGame(kit); const brain = makeBrain(kit);
const newTable = (id = 'schnapsen', options = {}, seed = 1) => new Table({ game, manifest: manifests[id], players: 2, options: { ...defaultOptions(manifests[id]), ...options }, seed, dealer: 1 });
const ids = (text) => text.split(' ').filter(Boolean).map((c) => `${c}.0`);
const faces = (list) => list.map((c) => c.slice(0, 2)).join(' ');
/** talon: zuerst die offene Trumpfkarte, zuletzt die oberste. */
function setup({ id = 'schnapsen', options = {}, haende, talon = '', trumpf = talon[0] || 'H', eyes = [0, 0], tricks = [0, 0], turn = 0 }) {
  const table = newTable(id, options); const t = ids(talon);
  Object.assign(table.state, { hands: haende.map(ids), talon: t, up: t[0] || null, trump: trumpf, eyes: [...eyes], bonus: [0, 0], tricks: [...tricks], turn, trick: [], closed: null, known: [[], []] }); return table;
}
const verbs = (table, seat) => table.legal(seat).map((a) => a.id.replace('play:', '').replace('.0', ''));
const go = (table) => { while (!table.roundOver && table.auto()) table.runAuto(); };
const play = (table, seat, card) => { table.act(seat, `play:${card}.0`); go(table); };

test('Beide Pakete enthalten dieselben Regeln und dieselbe KI', () => {
  for (const file of ['game.js', 'ai.js']) assert.equal(read('schnapsen', file), read('sechsundsechzig', file), `${file} ist in beiden Paketen gleich zu halten`);
});

test('Geben: fünf oder sechs Karten, eine offene Trumpfkarte, der andere spielt aus', () => {
  for (const [id, size, deck] of [['schnapsen', 5, 20], ['sechsundsechzig', 6, 24]]) {
    const { state } = newTable(id); assert.deepEqual(state.hands.map((h) => h.length), [size, size]); assert.equal(state.talon.length, deck - 2 * size);
    assert.equal(new Set([...state.hands.flat(), ...state.talon]).size, deck); assert.equal(state.trump, state.up[0]); assert.equal(state.turn, 0);
  }
});

test('Offener Talon: alles erlaubt, Trumpf und höhere Farbe stechen, der Sieger zieht zuerst', () => {
  const t = setup({ haende: ['ST CJ', 'SA HJ'], talon: 'HK DJ DQ CA' });
  play(t, 0, 'CJ'); assert.deepEqual(verbs(t, 1), ['SA', 'HJ'], 'keine Pflicht zu bedienen'); t.act(1, 'play:SA.0');
  assert.equal(t.view(1).prompt.de, 'Stich für {s0}', 'eine fremde Farbe sticht nicht, auch kein Ass'); go(t);
  assert.deepEqual([faces(t.state.hands[0]), faces(t.state.hands[1])], ['ST CA', 'HJ DQ']); assert.equal(t.state.eyes[0], 13); assert.equal(t.state.turn, 0);
  play(t, 0, 'ST'); play(t, 1, 'HJ'); assert.equal(t.state.turn, 1, 'der kleinste Trumpf schlägt die Zehn');
  assert.equal(faces(t.state.hands[1]), 'DQ DJ'); assert.equal(faces(t.state.hands[0]), 'CA HK', 'die offene Trumpfkarte geht an den Verlierer'); assert.deepEqual(t.state.known[0], ['HK.0']);
});

test('Leerer Talon: bedienen, stechen, sonst Trumpf, sonst freie Wahl', () => {
  const can = (haende, lead) => { const t = setup({ haende, trumpf: 'H' }); t.act(0, `play:${lead}.0`); return verbs(t, 1); };
  assert.deepEqual(can(['CK S9', 'CJ CA CT HA'], 'CK'), ['CA', 'CT'], 'höher, wenn möglich'); assert.deepEqual(can(['CA SJ', 'CJ CT HA'], 'CA'), ['CJ', 'CT']);
  assert.deepEqual(can(['CK SJ', 'HJ SA HA'], 'CK'), ['HJ', 'HA'], 'ohne die Farbe muss Trumpf her'); assert.deepEqual(can(['CK SJ', 'SA DJ'], 'CK'), ['SA', 'DJ']);
});

test('Paare: 20 und 40, zählen erst mit einem Stich, die zweite Karte ist bekannt', () => {
  const t = setup({ haende: ['CK CQ SJ', 'CA HJ DT'], talon: 'HT DJ DQ SA SK ST' });
  assert.deepEqual(t.view(0).zones[0].cards.filter((c) => c.mark).map((c) => [c.face, c.mark]), [['CK', '20'], ['CQ', '20']]); assert.ok(!JSON.stringify(t.view(1)).includes('"mark"'));
  t.act(0, 'play:CQ.0'); assert.deepEqual([t.state.bonus[0], game.points(t.state, 0)], [20, 0]); assert.deepEqual(t.state.known[0], ['CK.0']);
  assert.match(t.view(0).facts.at(-1).label.de, /ersten Stich/); t.act(1, 'play:DT.0'); go(t); assert.equal(game.points(t.state, 0), 33);
  const forty = setup({ haende: ['HK HQ', 'CA SJ'], trumpf: 'H', eyes: [26, 0], tricks: [1, 1] }); forty.act(0, 'play:HQ.0');
  assert.ok(forty.roundOver, 'mit dem Paar sind es 66, der Stich wird nicht mehr gespielt'); assert.deepEqual(forty.result.points, [2, 0]); assert.match(forty.result.title.de, /mit 40 in Herz/);
});

test('Sechsundsechzig: Paare nur bei offenem Talon, oder direkt beim Decken', () => {
  const lage = { id: 'sechsundsechzig', haende: ['CK CQ SA', 'CA H9 DT'], trumpf: 'H', tricks: [1, 0] };
  const leer = setup(lage); play(leer, 0, 'CQ'); assert.equal(leer.state.bonus[0], 0);
  const haus = setup({ ...lage, options: { spaet: true } }); play(haus, 0, 'CQ'); assert.equal(haus.state.bonus[0], 20);
  const zu = setup({ ...lage, haende: ['CK CQ DK DQ', 'SJ H9 DT CJ'], talon: 'HT DJ S9 SK' }); zu.act(0, 'zu'); play(zu, 0, 'CQ'); assert.equal(zu.state.bonus[0], 20);
  play(zu, 1, 'CJ'); play(zu, 0, 'DQ'); assert.equal(zu.state.bonus[0], 20, 'das zweite Paar kommt zu spät');
});

test('Trumpf tauschen: beim Ausspielen, bei Sechsundsechzig erst nach einem Stich', () => {
  const t = setup({ haende: ['HJ C9', 'SJ DT'], talon: 'HA DJ DQ CA' }); assert.ok(verbs(t, 0).includes('tauschen')); t.act(0, 'tauschen');
  assert.equal(faces(t.state.hands[0]), 'C9 HA'); assert.equal(t.state.up, 'HJ.0'); assert.equal(t.state.turn, 0); assert.deepEqual(t.state.known[0], ['HA.0']);
  const lage = { id: 'sechsundsechzig', haende: ['H9 CJ', 'SJ DT'], talon: 'HA DJ DQ CA' };
  assert.ok(!verbs(setup(lage), 0).includes('tauschen')); assert.ok(verbs(setup({ ...lage, tricks: [1, 0] }), 0).includes('tauschen'));
  const zu = setup({ haende: ['HJ C9', 'SJ DT'], talon: 'HA DJ DQ CA' }); zu.act(0, 'zu'); assert.ok(!verbs(zu, 0).includes('tauschen'));
});

test('Zudrehen: strenge Regeln, kein Nachziehen, wer es verfehlt, zahlt', () => {
  const lage = { haende: ['SA ST CJ', 'SJ SQ CA'], talon: 'HA DJ DQ DK' };
  const t = setup({ ...lage, eyes: [40, 12], tricks: [2, 1] }); assert.ok(t.legal(0).find((a) => a.id === 'zu').confirm); t.act(0, 'zu');
  assert.ok(t.view(1).zones.find((z) => z.id === 'talon').cards.every((c) => c.face === null)); play(t, 0, 'SA'); assert.deepEqual(verbs(t, 1), ['SJ', 'SQ']); play(t, 1, 'SQ');
  assert.equal(t.state.hands[0].length, 2, 'niemand zieht'); play(t, 0, 'ST'); play(t, 1, 'SJ'); assert.ok(t.roundOver); assert.deepEqual(t.result.points, [2, 0], '40 + 14 + 12, der Gegner blieb unter 33');
  for (const [tricks, pay] of [[[1, 1], 2], [[2, 0], 3]]) {
    const f = setup({ haende: ['CJ', 'CA'], talon: 'HA DJ DQ DK', eyes: [40, 12], tricks }); f.act(0, 'zu'); play(f, 0, 'CJ'); play(f, 1, 'CA'); assert.deepEqual(f.result.points, [0, pay]); assert.match(f.result.title.de, /Zugedreht und die 66 verfehlt/);
  }
  // Schnapsen rechnet mit dem Stand beim Zudrehen, Sechsundsechzig mit dem am Ende
  for (const [id, pay] of [['schnapsen', 3], ['sechsundsechzig', 2]]) {
    const f = setup({ id, haende: ['CJ SA', 'CQ SJ'], talon: 'HA DJ DQ DK', eyes: [56, 0], tricks: [3, 0] }); f.act(0, 'zu'); play(f, 0, 'CJ'); play(f, 1, 'CQ'); play(f, 1, 'SJ'); play(f, 0, 'SA'); assert.deepEqual(f.result.points, [pay, 0], id);
  }
});

test('Niemand erreicht 66: letzter Stich, zehn Augen extra, Gleichstand', () => {
  const s = setup({ haende: ['CJ', 'CA'], trumpf: 'H', eyes: [50, 45], tricks: [4, 4] }); play(s, 0, 'CJ'); play(s, 1, 'CA'); assert.deepEqual(s.result.points, [0, 1]); assert.match(s.result.title.de, /Letzter Stich/);
  const lage = { id: 'sechsundsechzig', haende: ['CJ', 'CA'], trumpf: 'H', tricks: [5, 5] };
  const g = setup({ ...lage, eyes: [65, 42] }); play(g, 0, 'CJ'); play(g, 1, 'CA'); assert.deepEqual(g.result.points, [0, 0]); assert.equal(g.result.nextDealer, g.state.dealer); assert.deepEqual(g.result.winners, []);
  const h = setup({ ...lage, eyes: [60, 43] }); play(h, 0, 'CJ'); play(h, 1, 'CA'); assert.deepEqual(h.result.points, [0, 1], '43 + 13 + 10 = 66'); assert.equal(h.result.nextDealer, 1);
});

test('Selbst zählen: keine Augen sichtbar, melden, verzählen, Paar abwarten', () => {
  const lage = { options: { zaehlen: 'selbst' }, haende: ['CK CQ SJ', 'CA HJ DT'], talon: 'HT DJ DQ SA', tricks: [1, 1] };
  const t = setup({ ...lage, eyes: [46, 20] }); assert.equal(t.view(0).meters, null); assert.ok(!JSON.stringify(t.view(0)).includes('46'));
  t.act(0, 'play:CQ.0'); assert.equal(t.state.phase, 'paar'); assert.deepEqual(t.turns(), [0]); t.act(0, 'melden'); assert.deepEqual(t.result.points, [2, 0]);
  const w = setup({ ...lage, eyes: [45, 40] }); w.act(0, 'play:CQ.0'); w.act(0, 'weiter'); assert.deepEqual(w.turns(), [1]);
  const f = setup({ ...lage, eyes: [45, 40] }); f.act(0, 'melden'); assert.deepEqual(f.result.points, [0, 2]); assert.match(f.result.title.de, /Zu früh/);
  const no = setup({ ...lage, tricks: [0, 0] }); assert.ok(!verbs(no, 0).includes('melden')); no.act(0, 'play:CQ.0'); assert.deepEqual(no.turns(), [1], 'ohne Stich gibt es nichts zu melden');
  // Falsch melden darf nie billiger sein als scheitern
  const z = setup({ options: { zaehlen: 'selbst' }, haende: ['CA SJ', 'CJ SQ'], talon: 'HA DJ DQ DK', eyes: [20, 0], tricks: [1, 0] }); z.act(0, 'zu'); play(z, 0, 'CA'); play(z, 1, 'CJ'); play(z, 0, 'SJ'); play(z, 1, 'SQ'); assert.deepEqual(z.result.points, [0, 3]);
  const v = setup({ options: { zaehlen: 'selbst' }, haende: ['SJ CA CK', 'SQ CJ CT'], talon: 'HA DJ DQ DK', eyes: [20, 0], tricks: [1, 0] }); v.act(0, 'zu'); play(v, 0, 'SJ'); play(v, 1, 'SQ'); play(v, 1, 'CJ'); play(v, 0, 'CA'); v.act(0, 'melden'); assert.deepEqual(v.result.points, [0, 3]);
  const x = setup({ options: { zaehlen: 'selbst' }, haende: ['CA SJ', 'CT SA'], talon: 'HA DJ DQ DK', eyes: [50, 0], tricks: [2, 1] }); x.act(0, 'zu'); play(x, 0, 'CA'); play(x, 1, 'CT'); play(x, 0, 'SJ'); play(x, 1, 'SA'); assert.match(x.result.title.de, /66 nicht gemeldet/);
});

test('Tipps begründen richtig: sicherer Stich, verlorener Stich, Trumpf ziehen', () => {
  const why = (haende, card, more = {}) => { const t = setup({ haende, trumpf: 'H', tricks: [2, 2], ...more }); return game.explain(t.state, 0, `play:${card}.0`).de; };
  assert.match(why(['CA SJ', 'CT SA'], 'CA'), /sicherer Stich/); assert.match(why(['CT SJ', 'CA SK'], 'CT'), /ohnehin/); assert.match(why(['CJ SA', 'CA SK'], 'CJ'), /kleine Karte/); assert.match(why(['HT SA', 'HA SK'], 'HT'), /ohnehin/);
  assert.match(why(['HA SA', 'HT SK'], 'HA'), /sicherer Stich/); assert.match(why(['CA SJ', 'HJ SK'], 'CA'), /ohnehin/); assert.doesNotMatch(why(['CA SJ CQ', 'HJ SK CT'], 'CA', { talon: 'HK DJ DQ DA' }), /sicherer/);
});

test('Punktziel: gespielt wird, bis einer genug hat, danach steht der Sieger fest', () => {
  for (const id of ['schnapsen', 'sechsundsechzig']) for (const ziel of [3, 7]) {
    const t = newTable(id, { ziel }, ziel); const rng = makeRng(ziel); let n = 0;
    while (!t.over && n++ < 3000) { if (t.roundOver) { assert.ok(Math.max(...t.totals) < ziel); t.nextRound(); } else if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; t.act(s, think(t, s, brain, 1, rng)); } }
    assert.ok(t.over); assert.ok(Math.max(...t.totals) >= ziel && Math.min(...t.totals) < ziel); assert.equal(t.view(0).table.goal, ziel); assert.deepEqual(t.state.sum.map((x, i) => x + t.result.points[i]), t.totals);
  }
});

test('Geheim bleibt geheim: gezeigte Karten bleiben, Unmögliches wird nicht verteilt', () => {
  for (const id of ['schnapsen', 'sechsundsechzig']) for (let seed = 1; seed <= 30; seed++) {
    const t = newTable(id, {}, seed); const rng = makeRng(seed);
    while (!t.roundOver) {
      for (const s of [0, 1]) {
        const json = JSON.stringify(t.view(s)); for (const c of [...t.state.hands[1 - s], ...t.state.talon.slice(t.state.closed ? 0 : 1)]) assert.ok(!json.includes(`"${c}"`), `Sitz ${s} sieht ${c}`);
        const d = game.determinize(t.state, s, rng); assert.deepEqual(game.view(clone(d), s), game.view(t.state, s)); assert.deepEqual([...d.hands[1 - s], ...d.talon].sort(), [...t.state.hands[1 - s], ...t.state.talon].sort());
        assert.equal(d.hands[1 - s].length, t.state.hands[1 - s].length); for (const c of t.state.known[1 - s]) assert.ok(d.hands[1 - s].includes(c)); if (!t.state.talon.length) assert.deepEqual([...d.hands[1 - s]].sort(), [...t.state.hands[1 - s]].sort());
      }
      if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const id2 = rng.pick(t.legal(s)).id; assert.ok(game.explain(t.state, s, id2).de); t.act(s, id2);
    }
  }
});

test('KI: nimmt sichere Siege mit und rechnet das Ende genau', () => {
  const rng = makeRng(1);
  const t = setup({ haende: ['CK CQ SA', 'CA HJ DT'], talon: 'HT DJ DQ SK', eyes: [46, 40], tricks: [2, 2] }); assert.match(think(t, 0, brain, 3, rng), /play:C[KQ]/);
  const now = setup({ haende: ['HK HQ SJ', 'CA CT ST'], trumpf: 'H', eyes: [40, 33], tricks: [3, 3] }); for (const level of [1, 2, 3]) assert.match(think(now, 0, brain, level, rng), /play:H[KQ]/, 'die 40 gewinnt sofort');
  const sure = setup({ haende: ['HA HT SA ST CA', 'SJ SQ CJ CQ DJ'], talon: 'HK DQ DK DT', eyes: [10, 0], tricks: [1, 0] }); assert.equal(think(sure, 0, brain, 3, rng), 'zu');
  const last = setup({ haende: ['CQ SA', 'CA SJ'], trumpf: 'H', eyes: [53, 53], tricks: [4, 4] }); for (const level of [2, 3]) assert.equal(think(last, 0, brain, level, rng), 'play:SA.0', 'mit der Dame käme der Gegner zuerst auf 66');
  const self = setup({ options: { zaehlen: 'selbst' }, haende: ['CJ SJ', 'CA HJ'], talon: 'HT DJ DQ SA', eyes: [66, 40], tricks: [2, 2] }); for (const level of [1, 2, 3]) assert.equal(think(self, 0, brain, level, rng), 'melden');
});

test('Profi: gültige Züge in allen Spielarten, sichere Siege, Zudrehen zur richtigen Zeit, Bedenkzeit', () => {
  // Mit fix zählen feste Stichproben statt der Uhr: Gleiche Lagen ergeben gleiche Züge, egal wie schnell der Rechner ist.
  const { PROFI } = brain._lab; const usual = { ...PROFI }; Object.assign(PROFI, { fix: 400, worlds: 20 }); const warnings = []; const warn = console.warn; console.warn = (...x) => warnings.push(x.map((a) => a?.stack || a).join(' '));
  try {
    for (const [id, options, players] of [['schnapsen', {}, 2], ['sechsundsechzig', {}, 2], ['schnapsen', { scharf: true, vorziehen: true, nachtausch: true, zaehlen: 'selbst' }, 2], ['schnapsen', { art: 'bauern' }, 4], ['schnapsen', { art: 'talon' }, 3], ['sechsundsechzig', { kreuzart: 'stopp' }, 4], ['sechsundsechzig', { spaet: true }, 3]]) {
      const t = new Table({ game, manifest: manifests[id], players, options: { ...defaultOptions(manifests[id]), ...options }, rounds: 2, seed: 9 }); const rng = makeRng(9); let n = 0;
      while (!t.over && t.round < 3) { assert.ok(++n < 900); if (t.roundOver) t.nextRound(); else if (t.auto()) t.runAuto(); else { const s = t.turns()[0]; const x = think(t, s, brain, 4, rng, { ms: 30 }); assert.ok(t.legal(s).some((a) => a.id === x), x); t.act(s, x); } }
    }
  } finally { console.warn = warn; } assert.deepEqual(warnings, []);
  PROFI.fix = 3000; const ask = (t, i = 1) => think(t, 0, brain, 4, makeRng(i));
  for (let i = 1; i < 4; i++) {
    assert.equal(ask(setup({ haende: ['HA HT SA ST CA', 'SJ SQ CJ CQ DJ'], talon: 'HK DQ DK DT', eyes: [10, 0], tricks: [1, 0] }), i), 'zu', 'das schafft 66 allein');
    assert.notEqual(ask(setup({ haende: ['HJ SJ CJ SQ DQ', 'HA HT CA SA DA'], talon: 'HK CQ CK CT', eyes: [0, 0] }), i), 'zu', 'damit nie');
    assert.equal(ask(setup({ haende: ['CQ SA', 'CA SJ'], trumpf: 'H', eyes: [53, 53], tricks: [4, 4] }), i), 'play:SA.0', 'mit der Dame käme der Gegner zuerst auf 66');
  }
  Object.assign(PROFI, usual, { fix: 0 }); const slow = newTable(); const from = performance.now(); think(slow, 0, brain, 4, makeRng(1), { ms: 60 }); assert.ok(performance.now() - from < 2500, 'die Uhr gilt');
});
