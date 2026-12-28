/*
 * Fan Tan: Anlegen, Startregeln, Passen, Reihenfolgen, Joker, Abrechnung, KI.
 * Aufruf: node --test tests/fan-tan.test.js
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { kit, Table, makeRng, validateManifest, defaultOptions, think } from '../core/runtime.js';

const folder = new URL('../packs/games/fan-tan/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('paket.json', folder), 'utf8'));
const game = (await import(new URL('game.js', folder).href)).default(kit);
const makeBrain = (await import(new URL('ai.js', folder).href)).default; const brain = makeBrain(kit);

/* ------------------------------------------------------------------ */
/* Helfer                                                               */
/* ------------------------------------------------------------------ */
const said = []; const ctx = () => ({ rng: makeRng(5), emit: (e) => said.push(e) });
const setup = (options = {}, { players = 4, dealer = players - 1, seed = 1 } = {}) => game.setup({ players, dealer, round: 1, rounds: 3, goal: null, totals: new Array(players).fill(0), carry: null, rng: makeRng(seed), manifest, options: { ...defaultOptions(manifest), ...options }, emit: (e) => said.push(e) });
const cards = (text) => text.split(' ').filter(Boolean).map((f) => (f[0] === 'X' ? `${f}.0` : `${f}.0`));
/** Tisch mit vorgegebenen Reihen ("H 6 7 8") und Händen. Sitz 0 ist dran. */
function at(rows, hands, options = {}) {
  const s = setup(options, { players: hands.length }); s.laid = { C: [], S: [], H: [], D: [] }; for (const r of rows) { const [f, ...list] = r.split(' '); s.laid[f] = list; } s.hands = hands.map(cards); s.turn = 0; s.must = null; s.passes.fill(0); s.none = hands.map(() => []); said.length = 0; return s;
}
const ids = (s, seat = s.turn) => game.legal(s, seat).map((a) => a.id);
const fits = (s) => game.fits(s).map((c) => kit.face(c)).sort().join(' ');
const act = (s, id, seat = s.turn) => { assert.ok(ids(s, seat).includes(id), `${id} erlaubt? ${ids(s, seat)}`); game.apply(s, seat, id, ctx()); return s; };
const auto = (s) => { const a = game.auto(s); assert.ok(a, 'Der Tisch passt von selbst'); game.apply(s, null, a.id, ctx()); return s; };

test('Manifest stimmt, jede Hausregel ist erklärt', () => {
  assert.deepEqual(validateManifest(manifest), []); assert.equal(manifest.foul.points, 3); assert.ok(manifest.foul.text.de);
  for (const o of manifest.options) { for (const l of ['de', 'en']) assert.ok(o.help[l].length > 20, o.id); assert.ok(!/[–—…]/.test(JSON.stringify(o)), o.id); }
});

test('Geben: alle Karten, der Rest reihum, die Karo-Sieben muss zuerst fallen', () => {
  for (const players of [3, 4, 5, 6, 7, 8]) { const s = setup({}, { players }); assert.equal(s.hands.flat().length, 52); const l = s.hands.map((h) => h.length); assert.ok(Math.max(...l) - Math.min(...l) <= 1); assert.ok(s.hands[s.turn].includes('D7.0')); assert.deepEqual(ids(s), ['leg:D7.0']); }
});
test('Anlegen: Sieben eröffnet, danach passt oben und unten die nächste Karte derselben Farbe', () => {
  const s = at(['D 7'], ['D8 H7 S2', 'D6 D9 S3', 'C2 C3 C4', 'S4 S5 S6']); assert.equal(fits(s), 'C7 D6 D8 H7 S7'); assert.deepEqual(ids(s).sort(), ['leg:D8.0', 'leg:H7.0']);
  act(s, 'leg:D8.0'); assert.equal(s.turn, 1); assert.deepEqual(ids(s).sort(), ['leg:D6.0', 'leg:D9.0']); act(s, 'leg:D9.0'); auto(s); assert.equal(s.passes[2], 1); assert.equal(s.turn, 3); assert.ok(s.none[2].includes('DT.0') && s.none[2].includes('D6.0'));
  const v = game.view(at(['D 7'], ['D8 DT S2', 'D6', 'C2', 'S4']), 0); assert.ok(v.why['DT.0'].de.includes('Karo-8')); assert.ok(v.why['S2.0'].de.includes('Pik-7'));
});
test('Wer legen kann, muss legen; ohne den Zwang darf man passen, aber nicht alle nacheinander', () => {
  let s = at(['D 7'], ['D8 S2', 'D6 S3', 'H7 S4', 'S7 S5']); assert.ok(!ids(s).includes('passen')); assert.equal(game.tempting(s, 0)[0].id, 'passen');
  s = at(['D 7'], ['D8 S2', 'D6 S3', 'H7 S4', 'S7 S5'], { muss: false }); act(s, 'passen'); act(s, 'passen'); act(s, 'passen'); assert.ok(!ids(s, 3).includes('passen'), 'der Vierte muss'); assert.deepEqual(s.none, [[], [], [], []], 'freiwilliges Passen verrät nichts');
});
test('Ende: Wer fertig ist, gewinnt, jede übrige Karte kostet einen Punkt', () => {
  const s = at(['D 6 7'], ['D8', 'D6 S3', 'H7 S4 S5', 'S7']); act(s, 'leg:D8.0'); const r = game.result(s); assert.deepEqual(r.points, [0, -2, -3, -1]); assert.deepEqual(r.winners, [0]); assert.ok(r.feats[0].includes('glatt')); assert.ok(!r.feats[0].includes('weit')); assert.ok(said.some((e) => e.text?.de === 'Fertig!'));
});
test('Erfolge: volle Farbe, ohne Passen, weit voraus', () => {
  const s = at(['D A 2 3 4 5 6 7 8 9 T J Q'], ['DK', 'S3 S4 S5 S6', 'H7 H8 H9 HT', 'S7 S8 S9 ST']); act(s, 'leg:DK.0'); const { feats } = game.result(s); assert.deepEqual(feats[0], ['voll', 'glatt', 'weit']); assert.deepEqual(feats[1], []); s.shut = [2, 0, 0, 0]; s.passes = [2, 0, 0, 0]; assert.deepEqual(game.result(s).feats[0], ['voll', 'zwei', 'geduld', 'weit']); s.passes = [1, 5, 5, 5]; assert.ok(!game.result(s).feats.flat().includes('geduld'), 'nur wer als Erster fertig ist');
});

/* ------------------------------------------------------------------ */
/* Anfang                                                               */
/* ------------------------------------------------------------------ */
test('Startregeln: Vorhand, alle Siebenen, andere Farbe, anderer Wert, 32 Karten', () => {
  let s = setup({ anfang: 'vorhand' }); assert.equal(s.turn, 0); assert.equal(s.must, null); assert.equal(fits(s), 'C7 D7 H7 S7');
  s = setup({ anfang: 'alle' }); assert.deepEqual(Object.values(s.laid), [['7'], ['7'], ['7'], ['7']]); assert.equal(s.hands.flat().length, 48);
  s = setup({ startfarbe: 'H' }); assert.deepEqual(ids(s), ['leg:H7.0']); s = setup({ startwert: 'acht' }); assert.deepEqual(ids(s), ['leg:D8.0']);
  s = setup({ blatt: 32 }); assert.equal(s.hands.flat().length, 32); assert.deepEqual(ids(s), ['leg:DJ.0']); s = at(['D J'], ['D7', 'D8', 'D9'], { blatt: 32 }); assert.ok(fits(s).includes('DQ') && fits(s).includes('DT'));
});
test('Freier Anfang: Die erste Karte bestimmt den Wert aller Reihen, bei Fünf oder Neun nur diese', () => {
  let s = setup({ startwert: 'frei' }); assert.equal(ids(s).length, 13); act(s, `leg:${s.hands[0][0]}`); const r = s.start; assert.ok(game.fits(s).filter((c) => c[1] === r).length >= 3);
  s = setup({ startwert: 'fuenfneun' }); s.hands[0] = cards('C5 S9 H2'); assert.deepEqual(ids(s).sort(), ['leg:C5.0', 'leg:S9.0']); s.hands[0] = cards('C6 H2'); auto(s); assert.equal(s.turn, 1); assert.equal(s.strikes[0], 0);
});

/* ------------------------------------------------------------------ */
/* Reihen                                                               */
/* ------------------------------------------------------------------ */
const row = (r, options) => { const s = at([r], ['S2', 'S3', 'S4'], options); return game.fits(s).filter((c) => c[0] === r[0]).map((c) => c[1]).join(''); };
test('Ass tief, hoch, an beiden Enden und Tunnel', () => {
  assert.equal(row('H 2 3 4 5 6 7'), 'A8'); assert.equal(row('H 2 3 4 5 6 7 8 9 T J Q K', { ass: 'hoch' }), 'A'); assert.equal(row('H 2 3 4 5 6 7', { ass: 'hoch' }), '8');
  assert.equal(row('H 2 3 4 5 6 7', { ass: 'beide' }), '8A'); assert.equal(row('H 7 8 9 T J Q K', { ass: 'beide' }), '6A'); assert.equal(row('H 7 8 9 T J Q K A', { ass: 'beide' }), '6');
  assert.equal(row('H A 2 3 4 5 6 7 8', { ass: 'tunnel' }), 'K', 'nach dem Ass geht es beim König weiter'); assert.equal(row('H A 2 3 4 5 6 7 8 K', { ass: 'tunnel' }), 'Q'); assert.equal(row('H 6 7 8 9 T J Q K', { ass: 'tunnel' }), 'A');
});
test('Im Kreis, erst die Sechs, eine Farbe nach der anderen', () => {
  assert.equal(row('H 7 8 9 T J Q K', { aufbau: 'rund' }), 'A'); assert.equal(row('H 7 8 9 T J Q K A', { aufbau: 'rund' }), '2');
  assert.equal(row('H 7', { untenzuerst: true }), '6'); assert.equal(row('H 6 7', { untenzuerst: true }), '58');
  assert.equal(fits(at(['H 6 7'], ['S2', 'S3', 'S4'], { nacheinander: true })), 'H5 H8'); assert.equal(fits(at(['H A 2 3 4 5 6 7 8 9 T J Q K'], ['S2', 'S3', 'S4'], { nacheinander: true })), 'C7 D7 S7');
});
test('Plätze: Jede Karte liegt in ihrer Reihe an ihrem festen Platz', () => {
  const slots = (r, o) => game.view(at([r], ['S2', 'S3', 'S4'], o), 0).zones.find((z) => z.id === `reihe${r[0]}`).cards.map((c) => `${c.face[1]}${c.slot}`).join(' ');
  assert.equal(slots('H 7 8 6'), '65 76 87'); assert.equal(slots('H 7 8 9 T J Q K A', { ass: 'beide' }), '76 87 98 T9 J10 Q11 K12 A13'); assert.equal(slots('H 7 6 5 4 3 2 A', { ass: 'beide' }), 'A0 21 32 43 54 65 76'); assert.equal(slots('H 7 8', { aufbau: 'rund' }), '70 81');
});

/* ------------------------------------------------------------------ */
/* Züge und Passen                                                      */
/* ------------------------------------------------------------------ */
test('Mehrere Karten im Zug, am Ende der Reihe und bei voller Farbe noch einmal', () => {
  let s = at(['D 7'], ['D8 D9 S2 S3', 'D6 S4', 'H7'], { zug: 'folge' }); act(s, 'leg:D8.0'); assert.equal(s.turn, 0); assert.deepEqual(ids(s), ['leg:D9.0', 'fertig']); act(s, 'fertig'); assert.equal(s.turn, 1);
  s = at(['D 7'], ['D8 S2 S3', 'D6 S4', 'H7'], { zug: 'folge' }); act(s, 'leg:D8.0'); assert.equal(s.turn, 1, 'passt nichts mehr, ist der Nächste dran');
  s = at(['D 7 8 9 T J Q'], ['DK H7 S3', 'D6 S4', 'S7'], { zug: 'ende' }); act(s, 'leg:DK.0'); assert.equal(s.turn, 0); assert.deepEqual(ids(s), ['leg:H7.0']); act(s, 'leg:H7.0'); assert.equal(s.turn, 1);
  s = at(['D A 2 3 4 5 6 7 8 9 T J Q'], ['DK H7 S3', 'H6 S4', 'S7'], { farbe: 'nochmal' }); act(s, 'leg:DK.0'); assert.equal(s.turn, 0);
  s = at(['D A 2 3 4 5 6 7 8 9 T J Q'], ['DK', 'H6 S4', 'S7'], { farbe: 'bonus' }); act(s, 'leg:DK.0'); assert.deepEqual(game.result(s).points, [1, -2, -1]);
});
test('Passen kostet einen Punkt oder bringt eine Karte des Vorgängers', () => {
  let s = at(['D 7'], ['S2 S3', 'D8', 'H8'], { passen: 'zahlt' }); auto(s); act(s, 'leg:D8.0'); assert.deepEqual(game.result(s).points, [-3, 0, -1]);
  s = at(['D 7'], ['S2 S3', 'D8 S4', 'H8 H9'], { passen: 'karte' }); auto(s); assert.equal(s.hands[0].length, 3); assert.equal(s.hands[2].length, 1); const got = s.hands[0].at(-1); assert.ok(['H8.0', 'H9.0'].includes(got));
  for (let i = 0; i < 20; i++) assert.ok(game.determinize(s, 2, makeRng(i)).hands[0].includes(got), 'der Vorgänger weiß, was er hergegeben hat');
  s = at(['D 7'], ['S2 S3', 'D8 S4', 'H8'], { passen: 'karte' }); auto(s); assert.equal(s.hands[0].length, 2, 'die letzte Karte muss niemand hergeben');
});
test('Zu oft gepasst: raus, die Karten liegen mit Lücken auf dem Tisch', () => {
  const s = at(['D 7'], ['D9 S2', 'D8 S4', 'H7 H8'], { limit: 3 }); s.strikes[0] = 3; auto(s); assert.deepEqual(s.thrown, [0]); assert.deepEqual(s.laid.D, ['7', '9']); assert.equal(s.turn, 1); act(s, 'leg:D8.0'); assert.ok(game.fits(s).includes('DT.0'), 'über die Lücke geht es weiter'); act(s, 'leg:H7.0'); assert.equal(s.turn, 1, 'wer raus ist, wird übersprungen'); assert.equal(game.view(s, 0).idle, true);
  const t = at(['D 7'], ['S2', 'S4 S5', 'H8'], { limit: 3 }); t.strikes.fill(3); auto(t); auto(t); const r = game.result(t); assert.deepEqual(r.winners, [2]); assert.deepEqual(r.points, [-1, -2, 0]); assert.ok(r.title.de.includes('Letzter'));
});
test('Joker: vertritt eine passende Karte, wer die echte hat, tauscht', () => {
  const s = at(['D 7'], ['X1 S2 D8', 'D6 S4', 'H7 H8'], { joker: 1 }); assert.ok(ids(s).includes('joker:D6.0')); assert.ok(!ids(s).includes('joker:D8.0'), 'nicht für eigene Karten'); act(s, 'joker:D6.0'); assert.deepEqual(s.laid.D, ['7', '6']); assert.deepEqual(s.hands[0], cards('S2 D8')); assert.deepEqual(s.hands[1], cards('S4 X1'));
  for (let i = 0; i < 10; i++) assert.ok(game.determinize(s, 2, makeRng(i)).hands[1].includes('X1.0'), 'alle haben den Tausch gesehen'); assert.equal(setup({ joker: 2 }).hands.flat().length, 54);
});

/* ------------------------------------------------------------------ */
/* Abrechnung                                                           */
/* ------------------------------------------------------------------ */
test('Abrechnungen: Kartenwerte, alles für den Sieger, Sieg, Topf', () => {
  const end = (o) => { const s = at(['D 7'], ['D8', 'DK S3', 'HA H9 X1'], { ...o }); s.passes = [0, 2, 1]; act(s, 'leg:D8.0'); return game.result(s).points; };
  assert.deepEqual(end({ wertung: 'augen', joker: 1 }), [0, -13, -30]); assert.deepEqual(end({ wertung: 'plus', joker: 1 }), [5, 0, 0]); assert.deepEqual(end({ wertung: 'sieg', joker: 1 }), [1, 0, 0]);
  assert.deepEqual(end({ wertung: 'topf', joker: 1 }), [10, -5, -5], 'Einsatz, zweimal gepasst, zwei Karten und Einsatz, einmal gepasst, drei Karten'); assert.deepEqual(end({ wertung: 'topf', passen: 'nichts', joker: 1 }), [7, -3, -4]);
  const s = setup({ wertung: 'topf', ungleich: true }, { players: 5 }); const most = Math.max(...s.hands.map((h) => h.length)); assert.deepEqual(s.extra, s.hands.map((h) => (h.length < most ? 1 : 0))); assert.equal(game.view(s, 0).pot, 5 + 3);
});
test('Alle Plätze: Es geht weiter bis zum Vorletzten', () => {
  const s = at(['D 7'], ['D8', 'D9', 'S3 S4'], { wertung: 'platz' }); act(s, 'leg:D8.0'); assert.equal(game.result(s), null); act(s, 'leg:D9.0'); assert.deepEqual(game.result(s).points, [2, 1, 0]);
});
test('Partie: feste Runden oder bis zum Punktziel im Minus', () => {
  const t = new Table({ game, manifest, players: 3, seed: 2, options: { ziel: 25 } }); const rng = makeRng(1); let guard = 0; while (!t.over && guard++ < 20000) { if (t.roundOver) { t.nextRound(); continue; } if (t.auto()) { t.runAuto(); continue; } t.act(t.turns()[0], rng.pick(t.legal(t.turns()[0])).id); } assert.ok(Math.min(...t.totals) <= -25);
});
test('Foul: falsche Karte oder unerlaubtes Passen kostet drei Punkte', () => {
  const t = new Table({ game, manifest, players: 4, seed: 3, dealer: 3, help: new Array(4).fill('faul') }); t.state = at(['D 7'], ['D8 DT', 'D6 S3', 'H7 S4', 'S7 S5']); assert.deepEqual(t.tries(0).map((x) => x.id).sort(), ['!passen', '?DT.0']); t.attempt(0, '!passen'); t.attempt(0, '?DT.0'); assert.equal(t.fouls[0], 2);
  t.act(0, 'leg:D8.0'); t.act(1, 'leg:D6.0'); t.act(2, 'leg:H7.0'); t.act(3, 'leg:S7.0'); t.runAuto(); assert.equal(t.state.passes[0], 1);
});

test('Gedachte Verteilungen: Wer passen musste, hat nichts Passendes', () => {
  for (let i = 0; i < 40; i++) {
    const s = setup({}, { seed: i }); const rng = makeRng(i); for (let k = 0; k < 30 && s.phase === 'play'; k++) { if (game.auto(s)) game.apply(s, null, 'passt', ctx()); else game.apply(s, s.turn, rng.pick(game.legal(s, s.turn)).id, ctx()); } if (s.phase !== 'play') continue;
    const x = game.determinize(s, 0, rng); assert.deepEqual(x.hands[0], s.hands[0]); assert.deepEqual(x.hands.flat().sort(), s.hands.flat().sort()); x.hands.forEach((h, o) => { if (o) assert.ok(!h.some((c) => s.none[o].includes(c)), `Sitz ${o}`); assert.equal(h.length, s.hands[o].length); });
  }
});

/* ------------------------------------------------------------------ */
/* KI                                                                   */
/* ------------------------------------------------------------------ */
const pick = (s, level) => { const rng = makeRng(2); const legal = game.legal(s, s.turn); const id = brain.choose({ legal, seat: s.turn, level, rng, game, sample: () => game.determinize(s, s.turn, rng) }); assert.ok(legal.some((a) => a.id === id)); return id; };
test('KI: öffnet den eigenen Weg und hält zurück, was nur den anderen hilft', () => {
  const s = at(['D 7', 'H 7'], ['D8 D9 DT DJ H8 C2', 'H9 HT HJ HQ HK DQ', 'S2 S3 S4 S5 S6 DK', 'C3 C4 C5 C6 D6 D5']); for (const level of [2, 3]) assert.equal(pick(s, level), 'leg:D8.0');
  const end = at(['D 7 8 9 T J Q', 'H 7'], ['DK H8 C2 C3', 'H9 HT HJ HQ', 'S2 S3 S4 S5', 'HK C5 C6 D6']); assert.equal(pick(end, 3), 'leg:DK.0', 'der König verrät und öffnet nichts');
});
test('KI: spielt jede Stufe, jede Spielerzahl und bunte Hausregeln zu Ende', () => {
  const rng = makeRng(4); let n = 0;
  for (const players of [3, 5, 8]) for (const level of [1, 2]) for (const o of [{}, { startwert: 'frei', aufbau: 'rund', zug: 'folge' }, { joker: 2, muss: false, wertung: 'platz' }, { passen: 'karte', limit: 3, ass: 'tunnel', wertung: 'topf' }]) {
    const t = new Table({ game, manifest, players, seed: ++n, options: o }); let guard = 0; while (!t.roundOver && ++guard < 900) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; t.act(s, think(t, s, brain, level, rng)); } assert.ok(t.roundOver, JSON.stringify(o));
  }
});

/* Stufe 4: mit fester Zahl gedachter Verteilungen, damit nichts an der Rechenzeit hängt. */
test('Profi: öffnet den eigenen Weg, sperrt und spielt mit allen Hausregeln zu Ende', () => {
  const profi = makeBrain(kit, { welten: 800, zeit: 1e6 }); const ask = (s) => { const rng = makeRng(2); const legal = game.legal(s, s.turn); const id = profi.choose({ legal, seat: s.turn, level: 4, rng, game, ms: 1e6, sample: () => game.determinize(s, s.turn, rng) }); assert.ok(legal.some((a) => a.id === id)); return id; };
  const full = ['C A 2 3 4 5 6 7 8 9 T J Q K', 'S A 2 3 4 5 6 7 8 9 T J Q K'];
  assert.equal(ask(at([...full, 'D 7', 'H 7'], ['D8 D9 DT DJ H8', 'H9 HT HJ HQ D6', 'HK DK DQ H6 H5 H4', 'HA H2 H3 D5 D4 D3 D2 DA'])), 'leg:D8.0', 'auf die Herz Acht wartet der Nachbar');
  assert.equal(ask(at([...full, 'D 7 8 9 T J Q', 'H 7 6 5'], ['DK H4 H9', 'H8 HT HJ D6', 'H3 H2 HA HQ', 'HK D5 D4 D3 D2 DA'])), 'leg:DK.0', 'der König verrät und öffnet nichts');
  const quick = makeBrain(kit, { welten: 8, zeit: 1e6 }); const rng = makeRng(4); let n = 0;
  for (const players of [3, 5, 8]) for (const o of [{}, { startwert: 'frei', aufbau: 'rund', zug: 'folge' }, { joker: 2, muss: false, wertung: 'platz', ass: 'beide' }, { passen: 'karte', limit: 3, ass: 'tunnel', wertung: 'topf', ungleich: true }, { blatt: 32, nacheinander: true, untenzuerst: true, farbe: 'nochmal', passen: 'zahlt' }, { zug: 'ende', farbe: 'bonus', wertung: 'augen', anfang: 'alle', startwert: 'acht' }]) {
    const t = new Table({ game, manifest, players, seed: 100 + ++n, options: o }); let guard = 0; while (!t.roundOver && ++guard < 900) { if (t.auto()) { t.runAuto(); continue; } const x = t.turns()[0]; const id = think(t, x, quick, 4, rng, { ms: 1e6 }); assert.ok(t.legal(x).some((a) => a.id === id)); t.act(x, id); } assert.ok(t.roundOver, JSON.stringify(o));
  }
});
