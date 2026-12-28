/* Tagesaufgabe: für alle dieselben Karten, Serie, Stempel, Nachholen. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { FIRST, PLAN, KINDS, AIMS, task, extrasOf, reached, crewOf, dateOf, dayKey, shiftDay, dayNumber, isDay, begin, finish, finishExtra, entry, streak, bestStreak, stamp, tally } from '../app/tag.js';
import { VARIANTS } from '../app/tage.js';
import { write } from '../app/store.js';
import { Table, cleanOptions, playerCounts } from '../core/runtime.js';
import { loadPack } from '../tools/pruefen.mjs';

const pack = (id) => loadPack(fileURLToPath(new URL(`../packs/games/${id}`, import.meta.url)));
const deal = async (t) => { const p = await pack(t.game); return new Table({ game: p.game, manifest: p.manifest, players: t.players, options: t.options, rounds: t.rounds, seed: t.seed, single: true }); };

test('Tage: Schlüssel, Rechnen über Monate und die Zeitumstellung', () => {
  assert.equal(dayKey(new Date(2026, 11, 23, 0, 5)), '2026-12-23'); assert.equal(dayKey(new Date(2026, 11, 23, 23, 55)), '2026-12-23');
  assert.equal(shiftDay('2026-12-31', 1), '2027-01-01'); assert.equal(shiftDay('2027-03-28', 1), '2027-03-29'); assert.equal(shiftDay('2027-10-31', -1), '2027-10-30'); assert.equal(dayNumber('2027-01-01') - dayNumber('2026-12-31'), 1);
  assert.ok(isDay('2028-02-29')); for (const bad of ['2027-02-29', '2027-13-01', 'gestern', '', undefined]) assert.ok(!isDay(bad), String(bad));
});

test('Bis Ende 2026 bleibt jeder Tag, wie er war: Spiel, Regeln, Karten', () => {
  const old = []; for (let key = FIRST; key < PLAN; key = shiftDay(key, 1)) for (const kind of KINDS) { const { aim, extra, ...t } = task(key, kind); assert.equal(aim, null); assert.equal(extra, null); old.push(JSON.stringify(t)); }
  assert.equal(old.length, 62); assert.equal(createHash('sha256').update(old.join('')).digest('hex').slice(0, 16), 'c578a4623cff1253', 'Angefangene und geschaffte Tage auf den Geräten hängen daran');
});

test('Seit 2027 kommen alle 50 Spiele dran, gut gemischt und auch lange nach dem letzten geprüften Tag', () => {
  const shelf = readdirSync(new URL('../packs/games/', import.meta.url)); const cat = Object.fromEntries(JSON.parse(readFileSync(new URL('../catalog/games.json', import.meta.url))).map((g) => [g.id, g.category])); assert.equal(shelf.length, 50);
  const bids = new Set(['skat', 'doppelkopf', 'schafkopf', 'bridge', 'binokel', 'belote', 'tarock', 'tarot', 'jass', 'spades', 'oh-hell', 'euchre', 'dou-dizhu']); const days = []; for (let i = 0; i < 3 * 365; i++) { const key = shiftDay(PLAN, i); days.push({ key, day: dateOf(key).getDay(), solo: task(key, 'solo'), tisch: task(key, 'tisch') }); }
  assert.deepEqual([...new Set(days.slice(0, 56).flatMap((d) => [d.solo.game, d.tisch.game]))].sort(), shelf, 'in acht Wochen einmal durch');
  days.forEach((d, i) => {
    if (!i) { const eve = shiftDay(PLAN, -1); for (const kind of KINDS) assert.notEqual(task(eve, kind).game, d[kind].game); return; } const last = days[i - 1];
    for (const kind of KINDS) assert.notEqual(d[kind].game, last[kind].game, `${d.key}: zweimal nacheinander ${d[kind].game}`); if (i < 2) return; const three = [days[i - 2], last, d].map((x) => x.tisch.game);
    assert.ok(!three.every((g) => bids.has(g)), `${d.key}: dreimal Reizen, ${three}`); assert.ok(!three.every((g) => cat[g] === 'familie'), `${d.key}: drei Kinderspiele, ${three}`);
  });
  const far = days.at(-1); assert.equal(far.tisch.extra, null, 'ohne Prüfung keine Zusatzaufgabe'); assert.equal(far.tisch.seed, `tag ${far.key} ${far.tisch.game}`); const variants = new Set(days.slice(0, 28).map((d) => JSON.stringify([d.solo.game, d.solo.options]))); assert.ok(variants.size >= 24, `nur ${variants.size} verschiedene Patiencen in vier Wochen`);
});

test('Zusatzaufgaben: nur Erfolge, die das Spiel kennt, und nur an geprüften Tagen', async () => {
  let n = 0; for (let i = 0; i < 365; i++) {
    const key = shiftDay(PLAN, i); const t = task(key, 'tisch'); const { manifest } = await pack(t.game); const ids = manifest.feats.map((f) => f.id); for (const x of extrasOf(key)) assert.ok(ids.includes(x), `${t.game}: ${x}`);
    assert.equal(task(key, 'solo').extra, null); if (t.aim) assert.ok(AIMS[t.aim].de && AIMS[t.aim].en); if (t.extra) { n += 1; assert.ok(extrasOf(key).includes(t.extra)); }
  }
  assert.equal(VARIANTS.zusatz.slice(0, 31), '0'.repeat(31)); assert.ok(n > 90 && n < 260, `${n} Zusatzaufgaben im Jahr`);
});

test('Wann ist eine Aufgabe geschafft? Sieg, allein vorn, mehr als zu Beginn, niemand besser', () => {
  const t = { players: 3, rounds: 2, aim: null }; const r = (o, more) => reached({ ...t, ...o }, more);
  assert.ok(r({}, { totals: [5, 3, 1] })); assert.ok(!r({}, { totals: [5, 5, 1] }), 'geteilt genügt nicht'); assert.ok(!r({}, { totals: [3, 5, 1] })); assert.ok(r({ players: 4 }, { totals: [5, 3, 5, 3], teams: [0, 1, 0, 1] }), 'der eigene Partner zählt nicht als Gegner'); assert.ok(!r({ players: 4 }, { totals: [5, 5, 5, 5], teams: [0, 1, 0, 1] }));
  assert.ok(r({ rounds: 1 }, { totals: [0, 0, -1], winners: [0, 1] })); assert.ok(!r({ rounds: 1 }, { totals: [9, 0, 0], winners: [1] })); assert.ok(r({ players: 1, rounds: 1 }, { totals: [0], winners: [0] }));
  assert.ok(r({ aim: 'plus' }, { totals: [1, 50, 60] })); assert.ok(!r({ aim: 'plus' }, { totals: [0, -5, -9] })); assert.ok(r({ aim: 'vorn' }, { totals: [-1, -1, -3] })); assert.ok(!r({ aim: 'vorn' }, { totals: [-2, -1, -3] }));
});

test('Jede Aufgabe passt zu ihrem Spiel, und in 18 Tagen kommt jede Partie dran', async () => {
  const seen = new Set();
  for (let i = 0; i < 200; i++) for (const kind of KINDS) {
    const t = task(shiftDay(FIRST, i), kind); const { manifest: m } = await pack(t.game);
    assert.ok(playerCounts(m).includes(t.players), `${t.game}: ${t.players} Spieler`); const clean = cleanOptions(m, t.options); for (const [k, v] of Object.entries(t.options)) assert.equal(clean[k], v, `${t.game}: Option ${k}`);
    if (kind === 'tisch' && i < 18) seen.add(`${t.game}${t.options.art || ''}`);
  }
  assert.equal(seen.size, 18);
});

test('Dieselben Karten für alle, jeden Tag andere, ohne Punktziel', async () => {
  for (const [key, kind] of [['2026-12-23', 'tisch'], ['2026-12-23', 'solo'], ['2026-12-10', 'tisch'], ['2027-02-02', 'solo']]) {
    const a = await deal(task(key, kind)); const b = await deal(task(key, kind)); assert.deepEqual(a.snapshot(), b.snapshot(), `${key} ${kind}`); assert.equal(a.goal, null); assert.equal(a.rounds, task(key, kind).rounds);
  }
  const x = await deal(task('2026-12-07', 'solo')); const y = await deal(task('2026-12-14', 'solo')); assert.notDeepEqual(x.snapshot().state, y.snapshot().state);
  const crew = crewOf('2026-12-23', 4, ['a', 'b', 'c']); assert.deepEqual(crew, crewOf('2026-12-23', 4, ['a', 'b', 'c'])); assert.equal(new Set(crew).size, 3);
});

test('Die Patiencen der nächsten Monate sind lösbar, und die Liste der geprüften Tage reicht weit genug', async () => {
  for (const kind of KINDS) { assert.match(VARIANTS[kind], /^[0-9a-z]+$/); assert.ok(VARIANTS[kind].length >= 365, `${kind}: nur ${VARIANTS[kind].length} Tage geprüft`); }
  for (let i = 0; i < 31 + 28; i++) { const t = task(shiftDay(FIRST, i), 'solo'); if (t.game === 'spider' && t.options.art) assert.ok((await deal(t)).state.sure, `${t.key} ${t.game}`); if (t.game !== 'spider') assert.ok((await deal(t)).state.sure, `${t.key} ${t.game}`); }   // Spider spielt tools/tage.mjs mit der KI durch
});

test('Versuche, Serie, Stempel und Nachholen', () => {
  write('tag', {}); const today = '2027-01-10';
  const a = begin('2027-01-08', 'solo', '2027-01-08'); assert.deepEqual(a, { key: '2027-01-08', kind: 'solo', late: false, nr: 1 });
  assert.equal(finish(a, { won: false, points: 10, text: null }).done, false); assert.equal(streak('2027-01-08'), 0);
  const b = begin('2027-01-08', 'solo', '2027-01-08'); assert.equal(b.nr, 2); const e = finish(b, { won: true, points: 500, text: 'gut' }); assert.ok(e.first && e.done); assert.equal(e.tries, 2);
  begin('2027-01-08', 'solo', '2027-01-08'); assert.equal(entry('2027-01-08', 'solo').tries, 2, 'nach dem Erfolg zählen Versuche nicht mehr');
  assert.equal(finish(b, { won: true, points: 600, text: 'besser' }).text, 'besser'); assert.equal(finish(b, { won: true, points: 100, text: 'schlechter' }).text, 'besser');
  finish(begin('2027-01-09', 'tisch', '2027-01-09'), { won: true, points: 1 }); assert.equal(streak('2027-01-09'), 2); assert.equal(streak(today), 2, 'heute darf noch offen sein'); assert.equal(streak('2027-01-11'), 0);
  assert.equal(stamp('2027-01-09'), 'rot'); finish(begin('2027-01-09', 'solo', '2027-01-09'), { won: true, points: 1 }); assert.equal(stamp('2027-01-09'), 'stern');
  finish(begin('2027-01-07', 'solo', today), { won: true, points: 1 }); assert.equal(stamp('2027-01-07'), 'blau'); assert.equal(streak(today), 2, 'nachgeholt zählt nicht für die Serie'); assert.equal(stamp('2027-01-06'), null);
  const over = begin('2027-01-10', 'solo', '2027-01-10'); finish(over, { won: true, points: 1 }); assert.equal(streak('2027-01-11'), 3, 'vor Mitternacht begonnen zählt für den Tag'); assert.equal(bestStreak(), 3);
  assert.deepEqual(tally(), { done: 5, first: 4, both: 1, extra: 0, best: 3 }); write('tag', {});
});

test('Zusatzaufgabe: zählt einmal, auch vor dem Sieg, und ändert nichts an Stempel und Serie', () => {
  write('tag', {}); let key = PLAN; while (!task(key, 'tisch').extra) key = shiftDay(key, 1); const { extra } = task(key, 'tisch'); const run = begin(key, 'tisch', key);
  assert.equal(finishExtra(run, ['etwas-anderes']), false); assert.equal(finishExtra(run, undefined), false); assert.equal(finishExtra(run, [extra]), true); assert.equal(finishExtra(run, [extra]), false, 'nur beim ersten Mal'); assert.equal(stamp(key), null); assert.equal(streak(key), 0); assert.equal(tally().extra, 1);
  finish(run, { won: false, points: 1 }); assert.equal(entry(key, 'tisch').extra, true); finish(begin(key, 'tisch', key), { won: true, points: 5 }); assert.equal(stamp(key), 'rot'); assert.equal(entry(key, 'tisch').extra, true, 'bleibt nach dem Sieg stehen');
  const plain = FIRST; assert.equal(finishExtra(begin(plain, 'tisch', plain), ['gin']), false, 'Tage ohne Zusatzaufgabe'); write('tag', {});
});

