/* Spielhilfe in drei Stufen: aktiv (nichts Unerlaubtes möglich), aus (geblockt und gezählt), faul (Foul mit Folgen). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { Table, RuleError, kit, makeRng, deviations, cleanOptions, playerCounts } from '../core/runtime.js';

const root = new URL('../packs/games/', import.meta.url);
const packs = {}; for (const id of readdirSync(root)) packs[id] = { manifest: JSON.parse(readFileSync(new URL(`${id}/paket.json`, root))), game: (await import(new URL(`${id}/game.js`, root).href)).default(kit) };
const table = (id, help, { players, seed = 1, options } = {}) => { const { manifest, game } = packs[id]; const n = players || playerCounts(manifest).at(-1); return new Table({ game, manifest, players: n, seed, options, help: Array(n).fill(help) }); };
/** Spielt zufällig, bis Sitz am Zug etwas Unerlaubtes versuchen könnte. */
function untilTry(t, rng, kind = '?') {
  for (let i = 0; i < 4000 && !t.over; i++) {
    if (t.roundOver) { t.nextRound(); continue; } if (t.auto()) { t.runAuto(); continue; }
    for (const s of t.turns()) { const x = t.tries(s).find((a) => a.id[0] === kind); if (x) return { seat: s, id: x.id, why: x.why }; }
    const s = t.turns()[0]; const l = t.legal(s); const named = l.filter((a) => a.label && !a.quiet && !a.confirm); t.act(s, (named.length && rng() < 0.5 ? rng.pick(named) : rng.pick(l.filter((a) => !a.confirm))).id);
  }
  return null;
}

test('Aktiv: keine Versuche, aus: geblockt und gezählt, der Tisch bleibt, wie er ist', () => {
  const rng = makeRng(3); const t = table('hearts', 'aus'); const x = untilTry(t, rng); assert.ok(x); const before = JSON.stringify(t.state);
  assert.deepEqual(t.view(x.seat).tries.map((a) => a.id).includes(x.id), true); const events = t.attempt(x.seat, x.id); assert.equal(events[0].type, 'fail'); assert.equal(events[0].seat, x.seat); assert.ok(events[0].text.de);
  assert.equal(JSON.stringify(t.state), before); assert.equal(t.fails[x.seat], 1); assert.equal(t.view(x.seat).table.help.fails[x.seat], 1); assert.equal(t.view((x.seat + 1) % t.players).table.help.fails[x.seat], null, 'die anderen sehen es nicht');
  t.setHelp(x.seat, 'aktiv'); assert.deepEqual(t.tries(x.seat), []); assert.throws(() => t.attempt(x.seat, x.id), RuleError); assert.equal(t.view(x.seat).tries, undefined);
});

test('Nur echte Fehlgriffe zählen: nicht am Zug, erlaubte oder fremde Karten werden abgewiesen', () => {
  const t = table('hearts', 'aus'); const x = untilTry(t, makeRng(4)); const other = (x.seat + 1) % t.players; const ok = t.legal(x.seat).find((a) => a.card);
  for (const [seat, id] of [[other, `?${t.state.hands[other][0]}`], [x.seat, `?${ok.card}`], [x.seat, `?${t.state.hands[other][0]}`], [x.seat, '!quatsch'], [x.seat, ok.id]]) assert.throws(() => t.attempt(seat, id), RuleError, id);
  assert.equal(t.fails.reduce((a, b) => a + b), 0);
});

const STRICT = { watten: { zugeben: 'farbe' } };   // hier ist sonst kaum eine Karte verboten
const MILD = ['bridge'];   // hier kostet ein Foul einen Stich, nicht die ganze Runde
const STRICT = { briscola: { bedienen: 'immer' } };   // sonst darf man dort jede Karte legen, und es gibt kein Foul
test('Foul: Bei Stichspielen ist die Runde für den Fehler verloren', () => {
  for (const id of Object.keys(packs).filter((k) => packs[k].manifest.category === 'stich' && !MILD.includes(k))) {
    for (let seed = 1; seed < 6; seed++) {
      const t = table(id, 'faul', { seed, options: STRICT[id] }); const x = untilTry(t, makeRng(seed)); assert.ok(x, id); const events = t.attempt(x.seat, x.id); assert.equal(events[0].type, 'foul');
      assert.ok(t.roundOver, `${id}: Runde vorbei`); const p = t.result.points; assert.ok(!t.result.winners.includes(x.seat), `${id}: ${x.seat} gewinnt nicht`); assert.ok(p[x.seat] <= Math.min(...p) || p[x.seat] < Math.max(...p), `${id}: ${p}`); assert.equal(t.view(0).table.help.fails[x.seat], 1);
    }
  }
});

test('Foul mit Strafpunkten: steht in der Abrechnung und zählt nur für diese Runde', () => {
  const rng = makeRng(9); const t = table('gin-rummy', 'faul'); const x = untilTry(t, rng, '!'); assert.ok(x); t.attempt(x.seat, x.id); t.attempt(x.seat, x.id); assert.ok(!t.roundOver);
  while (!t.roundOver) { if (t.auto()) { t.runAuto(); continue; } const s = t.turns()[0]; const l = t.legal(s); t.act(s, (l.find((a) => a.id === 'klopfen') || rng.pick(l)).id); }
  const line = t.result.lines.at(-1); assert.equal(line.value, '−20'); assert.match(line.label.de, /2 Fouls/); const plain = packs['gin-rummy'].game.result(t.state).points; assert.equal(t.result.points[x.seat], plain[x.seat] - 20);
  assert.equal(t.totals[x.seat], plain[x.seat] - 20); if (!t.over) { t.nextRound(); assert.deepEqual(t.fouls, [0, 0]); assert.equal(t.fails[x.seat], 2, 'der Zähler läuft weiter'); }
});

test('Foul bei Mau-Mau: eine Strafkarte, der Zug bleibt', () => {
  const t = table('mau-mau', 'faul'); const x = untilTry(t, makeRng(5)); const n = t.state.hands[x.seat].length; t.attempt(x.seat, x.id); assert.equal(t.state.hands[x.seat].length, n + 1); assert.deepEqual(t.turns(), [x.seat]);
});

test('Patience: falsche Karte und falsches Ziel zählen, erlaubte Ziele nicht', () => {
  const t = table('solitaer', 'aus', { players: 1 }); const v = t.view(0); assert.ok(v.tries?.length); t.attempt(0, v.tries[0].id); assert.equal(t.fails[0], 1);
  const move = t.legal(0).find((a) => a.card && a.zone); if (move) { assert.throws(() => t.attempt(0, `?${move.card}>${move.zone}`), RuleError); const wrong = v.zones.find((z) => !t.legal(0).some((a) => a.card === move.card && a.zone === z.id) && !z.cards.some((c) => c.id === move.card)); t.attempt(0, `?${move.card}>${wrong.id}`); assert.equal(t.fails[0], 2); }
});

test('Jedes Spiel erklärt, was ein Foul kostet, und übersteht Versuche an jeder Stelle', () => {
  for (const [id, { manifest }] of Object.entries(packs)) {
    assert.ok(manifest.foul?.text.de && manifest.foul.text.en, id);
    for (const help of ['aus', 'faul']) {
      const rng = makeRng(7); const t = table(id, help, { seed: 2 }); let hit = 0;
      for (let i = 0; i < 260 && !t.over; i++) {
        if (t.roundOver) { t.nextRound(); continue; } if (t.auto()) { t.runAuto(); continue; } const s = rng.pick(t.turns()); const x = t.tries(s); JSON.stringify(t.view(s));
        if (x.length && rng() < 0.3) { t.attempt(s, rng.pick(x).id); hit++; continue; } const l = t.legal(s).filter((a) => !a.confirm); t.act(s, rng.pick(l).id);
      }
      assert.equal(t.fails.reduce((a, b) => a + b), hit, id); const again = Table.restore(JSON.parse(JSON.stringify(t.snapshot())), packs[id]); assert.deepEqual(again.fails, t.fails);
    }
  }
});

test('Alte Spielstände ohne Spielhilfe laufen weiter', () => { const t = table('hearts', 'aktiv'); const s = t.snapshot(); delete s.help; delete s.fails; delete s.fouls; const r = Table.restore(s, packs.hearts); assert.deepEqual(r.help, ['aktiv', 'aktiv', 'aktiv', 'aktiv', 'aktiv']); assert.deepEqual(r.tries(0), []); });

test('Abweichende Regeln: nur, was nicht auf der Vorgabe steht', () => {
  const m = packs.hearts.manifest; assert.deepEqual(deviations(m, {}), []); const d = deviations(m, { ziel: 50, karobube: true }); assert.deepEqual(d.map((x) => x.id), ['ziel', 'karobube']); assert.equal(d[0].value.de, '50 Punkten'); assert.equal(d[1].value.de, 'an');
  assert.equal(deviations(packs.doppelkopf.manifest, { neunen: false })[0].off, true);
});

test('Foul bei Doppelkopf: die Partei verliert, vor geklärter Hochzeit zahlt der Fehler allein', () => {
  const seen = { pair: 0, alone: 0, five: 0 };
  for (let seed = 1; seed < 160 && !(seen.pair && seen.alone && seen.five); seed++) for (const players of [4, 5]) {
    const t = table('doppelkopf', 'faul', { players, seed }); const x = untilTry(t, makeRng(seed + 1)); if (!x || t.round > 1) continue; const inner = t.state.inner || t.state; const unclear = inner.game.type === 'hochzeit' && !inner.game.clarified;
    t.attempt(x.seat, x.id); assert.ok(t.roundOver); const { points: p, winners, title } = t.result; assert.equal(p.reduce((a, b) => a + b), 0, `Seed ${seed}: ${p}`); assert.ok(p[x.seat] < 0); assert.ok(!winners.includes(x.seat)); assert.match(title.de, /^Foul/); for (const w of winners) assert.ok(p[w] > 0);
    if (players === 5) seen.five++; if (unclear) { seen.alone++; assert.equal(winners.length, 3); assert.equal(p[x.seat], -6); } else if (winners.length === 2) { seen.pair++; assert.equal(p.filter((n) => n === p[x.seat]).length, 2, 'der Partner verliert mit'); }
  }
  assert.ok(seen.pair && seen.alone && seen.five, JSON.stringify(seen));
});

test('Foul bei Skat: die Seite des Fehlers verliert, im Ramsch er allein, der Vierte bleibt außen vor', () => {
  const seen = { declarer: 0, defender: 0, ramsch: 0, four: 0 };
  for (let seed = 1; seed < 400 && Object.values(seen).some((n) => !n); seed++) for (const players of [3, 4]) {
    const t = table('skat', 'faul', { players, seed, options: { ramsch: true, wertung: 'isko' } }); const x = untilTry(t, makeRng(seed + 7)); if (!x || t.round > 1) continue; const s = t.state.inner || t.state; const seat = t.state.sits ? t.state.sits.indexOf(x.seat) : x.seat; const { declarer, game } = s;
    t.attempt(x.seat, x.id); assert.ok(t.roundOver); const { points: p, winners } = t.result; assert.ok(!winners.includes(x.seat)); if (players === 4) { seen.four++; assert.equal(p[t.state.out], 0); }
    if (game === 'R') { seen.ramsch++; assert.equal(p[x.seat], -120); assert.equal(winners.length, 2); } else if (seat === declarer) { seen.declarer++; assert.ok(p[x.seat] < 0); assert.equal(winners.length, 2); } else { seen.defender++; assert.equal(winners.length, 1); assert.ok(p[winners[0]] > 0); }
  }
  assert.ok(Object.values(seen).every(Boolean), JSON.stringify(seen));
});

test('Foul bei Rommé: Ungültiges Auslegen kostet Strafpunkte, die Hand bleibt', () => {
  const t = table('romme', 'faul', { players: 2, seed: 3 }); const s = t.turns()[0]; t.act(s, 'stapel'); for (const c of t.state.hands[s].slice(0, 2)) t.act(s, `wahl:${c}`); assert.equal(t.tries(s).filter((a) => a.id === '!auslegen').length, 0, 'erst ab drei Karten');
  const rng = makeRng(2); let x = null; for (let i = 0; i < 40 && !x; i++) { const l = t.legal(s).filter((a) => a.selected === false); t.act(s, rng.pick(l).id); x = t.tries(s).find((a) => a.id === '!auslegen'); if (t.legal(s).some((a) => a.id === 'auslegen')) x = null; }
  assert.ok(x); assert.ok(x.why.de); const n = t.state.hands[s].length; assert.equal(t.attempt(s, '!auslegen')[0].type, 'foul'); assert.equal(t.state.hands[s].length, n); assert.equal(t.fouls[s], 1); assert.equal(t.manifest.foul.points, 20);
});

test('Voraussetzungen: eine Liste heißt eine davon genügt, und eine Kette löst sich ganz auf', () => {
  const { manifest } = packs.skat; const open = (given) => cleanOptions(manifest, given);
  assert.equal(open({ schieben: true }).schieben, false); assert.equal(open({ schieben: true, ramsch: true }).schieben, true); assert.equal(open({ schieben: true, bock: true, ramschrunde: true }).schieben, true); assert.equal(open({ schieben: true, ramschrunde: true }).schieben, false, 'Ramschrunden gibt es nur mit Bock');
});

test('Fehlversuche nennen einen Grund, und ein Foul am Rundenende sagt, welche Karte es war', () => {
  for (const id of ['skat', 'schafkopf', 'offiziersskat', 'doppelkopf', 'mau-mau']) {
    let told = 0; for (let seed = 1; seed < 30 && told < 2; seed++) { const t = table(id, 'aus', { seed }); const x = untilTry(t, makeRng(seed)); if (!x) continue; const [e] = t.attempt(x.seat, x.id); assert.equal(e.type, 'fail'); if (e.text) { told++; assert.ok(!/dran|turn/.test(e.text.de + e.text.en), e.text.de); } } assert.ok(told, `${id}: nie ein Grund`);
  }
  const t = table('skat', 'faul', { seed: 3 }); const x = untilTry(t, makeRng(3)); t.attempt(x.seat, x.id); assert.match(t.result.notes[0].de, /^Falsche Karte: .+\. .+bedienen\.$/);
});

test('Ohne Spielhilfe verraten Rommé und Canasta nicht, was noch fehlt', () => {
  for (const id of ['romme', 'canasta']) { const t = table(id, 'aus', { players: 2, seed: 4 }); const s = t.turns()[0]; t.act(s, 'stapel'); for (const c of t.state.hands[s].slice(0, 2)) t.act(s, `wahl:${c}`); const v = t.view(s); assert.match(v.plain.de, /^Du hast \d Karten? gewählt$/); }
  const v = table('romme', 'aus', { players: 2 }).view(1); assert.ok(v.facts.find((f) => f.label.de === 'Zum Auslegen').assist);
});
