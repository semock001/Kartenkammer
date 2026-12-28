/* Turniere: Termine, Paarungen, ganze Turniere mit simulierten Spielern, Neustart, Datenschutz, Kommandozeile, HTTP. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { NO_BRAKES, ROOT, TEST_PACKS, join, makeHub, packs, robot } from './hilfen.js';
import { makeRng } from '../../core/runtime.js';
import { ABSENT, DRIFTED, allLegs, allPairs, knockout, knockoutLegs, past, ranking, seatTables, shuffled, tableResult, tableSizes, winners } from '../paarung.js';
import { checkPlans, edition, nextDates, placeTime } from '../turnierplan.js';
import { SqliteStore, RamStore } from '../store.js';
import { Tournaments } from '../turniere.js';
import { startServer } from '../index.js';

const SEC = 1000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const START = Date.UTC(2026, 0, 20, 18);   // 20.1.2026, 19:00 in Berlin. Die Testuhr beginnt am 15.1. um 12:00 UTC

const PLAN = {
  id: 'probe', name: { de: 'Probe', en: 'Trial' }, spiel: 'hoechste', tisch: 3, blaetter: 2, art: 'schweizer', durchgaenge: 3,
  plaetze: { min: 2, max: 60 }, zeit: { zone: 'Europe/Berlin', einmal: ['2026-01-20 19:00'] }, anmeldung: { auf: '14 Tage', zu: '48 Stunden' },
};
const text = (...plans) => JSON.stringify({ zeitplaene: plans });
const check = (more, base = PLAN) => checkPlans(text({ ...base, ...more }), packs.games);

/** Hub mit Turnieren. file.text lässt sich im Test ändern. */
async function world({ plans = [PLAN], store, clock, ...cfg } = {}) {
  const w = makeHub({ limits: NO_BRAKES, pace: 0, ...(store ? { store } : {}), ...(clock ? { clock } : {}), ...cfg });
  if (clock) w.clock = clock;
  w.file = { text: text(...plans) };
  w.tours = new Tournaments({ hub: w.hub, read: async () => (w.file.text === null ? null : { text: w.file.text }), rng: makeRng(7) });
  w.hub.use(w.tours);
  await w.tours.start();
  w.id = [...w.tours.all.keys()][0];
  w.t = () => w.tours.all.get(w.id);
  w.people = async (n, name = 'Spieler') => { const out = []; for (let i = 0; i < n; i++) out.push(robot(await join(w.hub, w.clock, `${name} ${i + 1}`))); return out; };
  w.until = async (ms) => {
    if (ms - w.clock.now() > 2 * HOUR) w.clock.jump(ms - w.clock.now() - 2 * MIN);
    await w.clock.advance(Math.max(0, ms - w.clock.now()));
  };
  /** Meldet alle an, geht bis zum Einlass und checkt sie ein. */
  w.enter = async (people, checkin = people) => {
    for (const c of people) assert.equal((await c.ask('tournament.join', { id: w.id })).t, 'tournament');
    await w.until(START - 10 * MIN);
    for (const c of checkin) assert.equal((await c.ask('tournament.checkin', { id: w.id })).tournament.me.state, 'here');
  };
  w.finish = async (limit = 600) => { for (let i = 0; i < limit && !['done', 'cancelled'].includes(w.t().state); i++) await w.clock.advance(30 * SEC); return w.t(); };
  return w;
}

/* ------------------------------------------------------------ Termine */

test('Termine: Ortszeit bleibt Ortszeit, auch über die Zeitumstellung', () => {
  const [plan] = check({ zeit: { zone: 'Europe/Berlin', tage: ['so'], uhr: '19:00' } }).plans;
  const spring = nextDates(plan, Date.UTC(2027, 2, 20), 3);
  assert.deepEqual(spring.map((ms) => new Date(ms).toISOString()), ['2027-03-21T18:00:00.000Z', '2027-03-28T17:00:00.000Z', '2027-04-04T17:00:00.000Z']);
  const autumn = nextDates(plan, Date.UTC(2027, 9, 24), 2);
  assert.deepEqual(autumn.map((ms) => new Date(ms).toISOString()), ['2027-10-24T17:00:00.000Z', '2027-10-31T18:00:00.000Z']);
  assert.ok(spring.every((ms) => placeTime(ms, 'Europe/Berlin').includes('19:00')));
  assert.equal(edition(plan, spring[1]).id, 'probe-20270328-1900');

  const one = (when, zone = 'Europe/Berlin') => new Date(nextDates(check({ zeit: { zone, einmal: [when] } }).plans[0], 0)[0]).toISOString();
  assert.equal(one('2027-03-28 02:30'), '2027-03-28T01:30:00.000Z', 'diese Stunde gibt es nicht, es wird 3:30');
  assert.equal(one('2027-10-31 02:30'), '2027-10-31T00:30:00.000Z', 'diese Stunde gibt es zweimal, die erste gilt');
  assert.equal(one('2027-07-01 12:00', 'Asia/Kolkata'), '2027-07-01T06:30:00.000Z');
});

test('Termine: alle paar Wochen, der erste oder letzte im Monat, von und bis, feste Tage', () => {
  const days = (zeit, from, count) => nextDates(check({ zeit: { uhr: '20:00', ...zeit } }).plans[0], from, count).map((ms) => new Date(ms).toISOString().slice(0, 10));
  assert.deepEqual(days({ tage: ['do'], wochen: 2, ab: '2027-01-07' }, Date.UTC(2027, 0, 8), 3), ['2027-01-21', '2027-02-04', '2027-02-18']);
  assert.deepEqual(days({ tage: ['fr'], imMonat: 1 }, Date.UTC(2027, 0, 1), 3), ['2027-01-01', '2027-02-05', '2027-03-05']);
  assert.deepEqual(days({ tage: ['mo'], imMonat: -1 }, Date.UTC(2027, 0, 1), 3), ['2027-01-25', '2027-02-22', '2027-03-29']);
  assert.deepEqual(days({ tage: ['sa', 'so'], ab: '2027-01-03', bis: '2027-01-09' }, Date.UTC(2026, 11, 1), 9), ['2027-01-03', '2027-01-09']);
  assert.deepEqual(nextDates(check({ zeit: { einmal: ['2027-05-01 10:00', '2027-02-01 10:00', '2027-02-01 10:00'] } }).plans[0], 0, 5).length, 2);
});

test('Zeitpläne: Fehler werden erklärt, unter 48 Stunden gibt es nicht', () => {
  assert.deepEqual(check({}).problems, []);
  const problem = (more, pattern) => { const r = check(more); assert.equal(r.plans.length, 0); assert.ok(r.problems.some((p) => pattern.test(p)), `${pattern}: ${r.problems.join(' | ')}`); };
  problem({ anmeldung: { zu: '47 Stunden' } }, /mindestens 48 Stunden/);
  problem({ anmeldung: { zu: '1 Tag' } }, /mindestens 48 Stunden/);
  assert.deepEqual(check({ anmeldung: { zu: '2 Tage' } }).problems, []);
  assert.deepEqual(check({ anmeldung: { auf: '3 Wochen', zu: '5 Tage' } }).problems, []);
  problem({ anmeldung: { auf: '40 Stunden' } }, /schließt, bevor sie öffnet/);
  problem({ anmeldung: { zu: 'constructor' } }, /verstehe ich nicht/);
  problem({ anmeldung: { zu: '9 constructor' } }, /verstehe ich nicht/);
  problem({ durchgange: 3 }, /„durchgange“ kenne ich nicht/);
  problem({ spiel: 'schach' }, /„schach“ gibt es auf diesem Server nicht/);
  problem({ spiel: 'solitaer', tisch: undefined }, /spielt man allein/);
  problem({ regeln: { gibtsnicht: true } }, /„gibtsnicht“ gibt es bei hoechste nicht/);
  problem({ spiel: 'schnapsen', tisch: 2, regeln: { ziel: 8 } }, /kann nicht den Wert 8 haben/);
  problem({ tisch: 9 }, /am Tisch sitzen/);
  problem({ art: 'liga' }, /„art“/);
  problem({ art: 'jeder' }, /nur mit „tisch“: 2/);
  problem({ plaetze: { min: 8, max: 4 } }, /kleiner als/);
  problem({ plaetze: { min: 2, max: 500 } }, /2 bis 200/);
  problem({ zeit: { tage: ['sonntag'], uhr: '19:00' } }, /Wochentag „sonntag“/);
  problem({ zeit: { tage: ['so'], uhr: '19' } }, /keine Uhrzeit/);
  problem({ zeit: { tage: ['so'], uhr: '19:00', wochen: 2 } }, /„zeit.ab“/);
  problem({ zeit: { tage: ['so'], uhr: '19:00', zone: 'Mond/Krater' } }, /Zeitzone/);
  problem({ zeit: { einmal: ['31.12.2027'] } }, /verstehe ich nicht/);
  problem({ zeit: { einmal: ['2027-02-30 19:00'] } }, /verstehe ich nicht/);
  problem({ id: 'Sonntags Skat' }, /„id“/);
  assert.match(checkPlans(text(PLAN, PLAN), packs.games).problems[0], /schon vergeben/);
  assert.match(checkPlans('{ "zeitplaene": [\n  { "id": "a" "b": 1 }\n] }', packs.games).problems[0], /Zeile 2/);
  for (const junk of ['', '[]', '5', 'null', '{"zeitplaene":{}}', '{"zeitplaene":[null,1,[],{}]}']) assert.ok(checkPlans(junk, packs.games).problems.length, junk);
});

test('Die mitgelieferten Beispiele stimmen', () => {
  const { plans, problems, hints } = checkPlans(readFileSync(path.join(ROOT, 'server', 'turniere.beispiel.json'), 'utf8'), packs.games);
  assert.deepEqual([problems, hints], [[], []]);
  assert.ok(plans.length >= 6);
  assert.deepEqual(new Set(plans.map((p) => p.kind)), new Set(['swiss', 'ko', 'all']));
  for (const p of plans) assert.ok(nextDates(p, Date.UTC(2027, 0, 1), 1).length, p.id);
});

/* ---------------------------------------------------------- Paarungen */

test('Tische: KI-Figuren verteilen sich, Schweizer System ohne Wiederholungen, auch mit 200 Leuten schnell', () => {
  assert.deepEqual([tableSizes(7, 3), tableSizes(5, 4), tableSizes(9, 4), tableSizes(8, 4), tableSizes(2, 5)], [[3, 2, 2], [3, 2], [3, 3, 3], [4, 4], [2]]);
  for (const [n, size, legs, most] of [[200, 2, 9, 1], [199, 2, 9, 1], [200, 3, 9, 1], [200, 4, 9, 1], [6, 2, 5, 1], [9, 3, 4, 1], [7, 3, 4, 2], [2, 2, 4, 4], [3, 4, 3, 3]]) {
    const rng = makeRng(n * size + 1);
    let order = shuffled(Array.from({ length: n }, (_, i) => i + 1), rng);
    const matches = [];
    const began = performance.now();
    for (let leg = 1; leg <= legs; leg++) {
      const before = past(matches);
      const tables = seatTables(order, size, before, rng);
      assert.deepEqual(tables.flat().sort((a, b) => a - b), Array.from({ length: n }, (_, i) => i + 1), 'jeder genau einmal');
      assert.ok(tables.every((t) => t.length <= size && t.length >= 1));
      for (const t of tables) matches.push({ state: 'done', seats: [...t.map((nr) => ({ nr })), ...new Array(size - t.length).fill({ ai: 'x' })], score: new Array(size).fill(0).map(() => Math.floor(rng() * 4)), diff: new Array(size).fill(0), placement: new Array(size).fill(1) });
      order = ranking(order.map((nr) => ({ nr, lot: nr })), matches).map((r) => r.nr);
    }
    assert.ok(Math.max(...past(matches).met.values()) <= most, `${n} Leute zu ${size}`);
    assert.ok(performance.now() - began < 3000, `${n} Leute zu ${size} dauert zu lange`);
  }
});

test('Jeder gegen jeden: jede Paarung genau einmal', () => {
  for (const n of [2, 3, 4, 7, 12]) {
    const seen = new Map();
    for (let leg = 1; leg <= allLegs(n); leg++) for (const pair of allPairs(Array.from({ length: n }, (_, i) => i + 1), leg)) if (pair.length === 2) { const key = pair.slice().sort((a, b) => a - b).join('|'); seen.set(key, (seen.get(key) || 0) + 1); }
    assert.equal(seen.size, (n * (n - 1)) / 2);
    assert.ok([...seen.values()].every((x) => x === 1));
  }
});

test('K.-o.: endet immer, Freilose verteilen sich, die obere Hälfte kommt weiter', () => {
  assert.deepEqual([knockoutLegs(2, 2), knockoutLegs(5, 2), knockoutLegs(8, 2), knockoutLegs(200, 2), knockoutLegs(4, 3), knockoutLegs(16, 4)], [1, 3, 3, 8, 2, 3]);
  for (let size = 2; size <= 8; size++) for (let n = 2; n <= 200; n++) assert.ok(knockoutLegs(n, size) <= 8);
  const first = knockout([1, 2, 3, 4, 5], 2, past([]), Math.random);
  assert.deepEqual(first, { tables: [[2, 3], [4, 5]], bye: 1 });
  assert.equal(knockout([1, 2, 5], 2, past([{ state: 'bye', seats: [{ nr: 1 }] }]), Math.random).bye, 2, 'nicht zweimal derselbe');
  const lots = new Map([[1, 4], [2, 3], [3, 2], [4, 1]]);
  const seats = [{ nr: 1 }, { nr: 2 }, { nr: 3 }, { nr: 4 }];
  assert.deepEqual(winners({ seats, placement: [1, 3, 3, 2] }, lots), [1, 4]);
  assert.deepEqual(winners({ seats, placement: [1, 2, 2, 4] }, lots), [1, 3], 'Gleichstand: besseres Los');
  assert.deepEqual(winners({ seats: [{ nr: 1 }, { nr: 2 }, { ai: 'x' }], placement: [3, 2, 1] }, lots), [2], 'eine KI kommt nie weiter');
  assert.deepEqual(winners({ seats: [{ nr: 1, gone: 'absent' }, { nr: 2, gone: 'absent' }], placement: [1, 1] }, lots), []);
});

test('Tischpunkte: Partner sind keine Gegner, wer geht, wird Letzter', () => {
  assert.deepEqual(tableResult({ totals: [9, 5, 5, 1], rounds: 2 }), { placement: [1, 2, 2, 4], score: [6, 3, 3, 0], diff: [(9 - 11 / 3) / 2, 0, 0, (1 - 19 / 3) / 2] });
  assert.deepEqual(tableResult({ totals: [7, 3, 7, 3], teams: [0, 1, 0, 1] }).score, [4, 0, 4, 0]);
  const left = tableResult({ totals: [1, 50, 60, 70], gone: [null, 1, 0, ABSENT] });
  assert.deepEqual([left.placement, left.score], [[1, 2, 3, 4], [6, 4, 2, 0]]);
  assert.ok(left.diff.slice(1).every((d) => d <= 0), 'was die KI holt, zählt nicht');
  assert.deepEqual(tableResult({ totals: [5, 5], gone: [DRIFTED, DRIFTED] }).score, [0, 0]);
  assert.deepEqual(tableResult({ totals: [0, 0], rounds: 0 }), { placement: [1, 1], score: [1, 1], diff: [0, 0] });
});

test('Rangfolge: Tischpunkte, Spielpunkte, Punkte der Gegner, Los', () => {
  const m = (a, b, score, diff) => ({ state: 'done', seats: [{ nr: a }, { nr: b }], placement: score[0] > score[1] ? [1, 2] : [2, 1], score, diff });
  const people = [1, 2, 3, 4].map((nr) => ({ nr, lot: 5 - nr }));
  assert.deepEqual(ranking(people, [m(1, 2, [2, 0], [1, -1]), m(3, 4, [2, 0], [3, -3])]).map((r) => r.nr), [3, 1, 2, 4]);
  assert.deepEqual(ranking(people, []).map((r) => r.nr), [4, 3, 2, 1], 'nur noch das Los');
  const ko = ranking([{ nr: 1, lot: 1, outLeg: 1 }, { nr: 2, lot: 2 }, { nr: 3, lot: 3 }], [{ ...m(1, 3, [2, 0], [9, -9]) }, { ...m(2, 3, [0, 2], [-1, 1]), final: true }], true);
  assert.deepEqual(ko.map((r) => r.nr), [3, 2, 1], 'weiter gekommen zählt mehr als Punkte');
});

/* ---------------------------------------------------------- Anmeldung */

test('Anmeldung: erst offen, dann zu; Warteliste rückt nach; zwei fast zur selben Zeit geht nicht', async () => {
  const late = { ...PLAN, id: 'spaet', zeit: { zone: 'Europe/Berlin', einmal: ['2026-02-20 19:00'] } };
  const near = { ...PLAN, id: 'nah', zeit: { zone: 'Europe/Berlin', einmal: ['2026-01-20 21:59'] } };
  const w = await world({ plans: [{ ...PLAN, plaetze: { min: 2, max: 3 } }, late, near] });
  const [a, b, c, d, e] = await w.people(5);
  const list = (await a.ask('tournaments.list')).list;
  assert.deepEqual(list.map((t) => [t.plan, t.state, t.me]), [['probe', 'open', null], ['nah', 'open', null], ['spaet', 'planned', null]]);
  assert.equal(w.store.tours.size, 2, 'geplante stehen noch nicht in der Datenbank');
  assert.equal(list[0].closesAt, START - 48 * HOUR);
  assert.equal((await a.ask('tournament.join', { id: list[2].id })).code, 'not-open');
  assert.equal((await a.ask('tournament.join', { id: 'gibt-es-nicht' })).code, 'not-found');
  assert.equal((await a.ask('tournament.leave', { id: w.id })).code, 'not-entered');
  await e.ask('tournaments.watch');
  await e.ask('tournament.get', { id: w.id, watch: true });

  for (const [who, state] of [[a, 'in'], [b, 'in'], [c, 'in'], [d, 'waiting']]) assert.equal((await who.ask('tournament.join', { id: w.id })).tournament.me.state, state);
  assert.equal((await a.ask('tournament.join', { id: w.id })).tournament.entered, 3, 'noch einmal anmelden ändert nichts');
  assert.equal((await a.ask('tournament.join', { id: list[1].id })).code, 'clash');
  assert.equal((await a.ask('tournament.checkin', { id: w.id })).code, 'not-open');
  await w.clock.advance(2 * SEC);
  assert.deepEqual([e.last('tournaments').list[0].entered, e.last('tournaments').list[0].waiting], [3, 1]);
  assert.deepEqual(e.last('tournament').tournament.entries.map((x) => [x.name, x.state]), [['Spieler 1', 'in'], ['Spieler 2', 'in'], ['Spieler 3', 'in'], ['Spieler 4', 'waiting']]);
  assert.deepEqual(d.last('tournaments'), undefined, 'nur wer zusieht, bekommt die Liste');

  assert.equal((await b.ask('tournament.leave', { id: w.id })).tournament.me, null);
  assert.equal(d.last('tournament.note').code, 'moved-up');
  await w.until(START - 48 * HOUR - 1);
  assert.equal(w.t().state, 'open');
  assert.equal((await b.ask('tournament.join', { id: w.id })).tournament.me.state, 'waiting');
  await w.clock.advance(1);
  assert.equal((await e.ask('tournament.join', { id: w.id })).code, 'closed');
  await w.clock.advance(MIN);
  assert.equal(w.t().state, 'closed');
  assert.equal((await a.ask('tournament.leave', { id: w.id })).tournament.entered, 2);
  assert.equal(b.last('tournament').tournament.me.state, 'waiting', 'nach Anmeldeschluss rückt niemand nach');
  const again = await join(w.hub, w.clock, 'Spieler 3', { token: c.token });
  assert.deepEqual(again.last('welcome').tournaments.map((t) => [t.id, t.me.state]), [[w.id, 'in']]);
});

test('Zu wenige am Anmeldeschluss, oder beim Beginn ist nur einer da: abgesagt', async () => {
  const w = await world({ plans: [{ ...PLAN, plaetze: { min: 3, max: 9 } }] });
  const [a, b] = await w.people(2);
  for (const c of [a, b]) await c.ask('tournament.join', { id: w.id });
  await w.until(START - 48 * HOUR + MIN);
  assert.deepEqual([w.t().state, w.t().reason], ['cancelled', 'too-few']);
  assert.deepEqual([a.last('tournament.note').code, a.last('tournament.note').reason], ['cancelled', 'too-few']);
  assert.equal((await a.ask('tournament.leave', { id: w.id })).code, 'closed');

  const v = await world();
  const people = await v.people(3);
  await v.enter(people, people.slice(0, 1));
  assert.equal(people[1].last('tournament.note').code, 'checkin');
  await v.until(START + MIN);
  assert.deepEqual([v.t().state, v.t().reason], ['cancelled', 'too-few']);
  assert.equal((await people[0].ask('tournaments.list', { past: true })).list[0].reason, 'too-few');
});

test('Ohne Bremse geht es nicht: zu viele An- und Abmeldungen', async () => {
  const w = await world({ limits: {} });
  const a = await join(w.hub, w.clock, 'Anna');
  const codes = [];
  for (let i = 0; i < 14; i++) codes.push((await a.ask(i % 2 ? 'tournament.leave' : 'tournament.join', { id: w.id })).code);
  assert.ok(codes.includes('rate') && codes[0] === undefined);
  for (const bad of [{}, { id: 5 }, { id: 'x'.repeat(200) }, { id: ['a'] }, { id: '__proto__' }]) {
    assert.ok(['bad-request', 'not-found'].includes((await a.ask('tournament.get', bad)).code), JSON.stringify(bad));
  }
  assert.equal((await a.ask('tournaments.list', { game: {} })).code, 'bad-request');
});

/* ------------------------------------------------------ ganze Turniere */

/** Prüft, was in jedem fertigen Turnier gelten muss. */
function sane(v, { people, table, ko = false }) {
  assert.equal(v.state, 'done');
  assert.equal(v.entries.length, people);
  const places = v.entries.map((e) => e.place).filter(Boolean);
  assert.deepEqual(places, places.map((_, i) => i + 1), 'jeder Platz genau einmal, der Reihe nach');
  assert.equal(v.winner.name, v.entries[0].name);
  const points = new Map();
  for (const { matches } of v.schedule) {
    const nrs = matches.flatMap((m) => m.seats.map((s) => s.nr).filter(Boolean));
    assert.equal(new Set(nrs).size, nrs.length, 'niemand sitzt an zwei Tischen');
    for (const m of matches) {
      assert.ok(['done', 'bye'].includes(m.state));
      if (m.state === 'bye') { assert.equal(m.seats.length, 1); continue; }
      assert.equal(m.seats.length, table);
      assert.ok(m.seats.filter((s) => s.nr).length >= 1);
      m.seats.forEach((s, i) => { if (s.nr) points.set(s.nr, (points.get(s.nr) || 0) + m.score[i]); });
      if (ko && table === 2 && m.points[0] === m.points[1] && !m.seats.some((s) => s.gone)) assert.ok(m.decider, 'Gleichstand braucht eine Entscheidungsrunde');
      if (ko && table === 2) assert.deepEqual(m.placement.slice().sort(), [1, 2]);
    }
  }
  for (const e of v.entries) assert.equal(e.points, points.get(e.nr) || 0);
  if (!ko) for (let i = 1; i < v.entries.length; i++) assert.ok(v.entries[i - 1].points >= v.entries[i].points);
}

for (const [title, more, count, legs] of [
  ['Schweizer System zu dritt mit 23 Leuten', { art: 'schweizer', durchgaenge: 4, tisch: 3 }, 23, 4],
  ['Schweizer System zu zweit mit 9 Leuten', { art: 'schweizer', durchgaenge: 5, tisch: 2 }, 9, 5],
  ['K.-o. zu zweit mit 13 Leuten', { art: 'ko', durchgaenge: undefined, tisch: 2 }, 13, 4],
  ['K.-o. zu viert mit 14 Leuten', { art: 'ko', durchgaenge: undefined, tisch: 4 }, 14, 3],
  ['Jeder gegen jeden mit 7 Leuten', { art: 'jeder', durchgaenge: undefined, tisch: 2 }, 7, 7],
  ['Jeder gegen jeden mit 14 Leuten wird Schweizer System', { art: 'jeder', durchgaenge: 5, tisch: 2 }, 14, 5],
]) {
  test(`Ganzes Turnier: ${title}`, async () => {
    const w = await world({ plans: [{ ...PLAN, ...more }], store: await SqliteStore.open(':memory:') });
    const people = await w.people(count);
    const watcher = await join(w.hub, w.clock, 'Zuschauer');
    await w.enter(people);
    await watcher.ask('tournament.get', { id: w.id, watch: true });
    await w.clock.advance(11 * MIN);
    assert.equal(w.t().state, 'running');
    const live = watcher.last('tournament').tournament;
    assert.equal(live.schedule[0].matches.length, Math.ceil(people.length / more.tisch));
    assert.ok(!live.schedule[0].matches.some((m) => m.you || 'lobbyId' in m));
    await w.finish();
    await w.clock.advance(2 * SEC);
    const { tournament: v } = await people[0].ask('tournament.get', { id: w.id });
    sane(v, { people: people.length, table: more.tisch, ko: more.art === 'ko' });
    assert.deepEqual([v.leg, v.legs, v.schedule.length], [legs, legs, legs]);
    assert.equal(watcher.last('tournament').tournament.state, 'done');
    assert.deepEqual(people.map((c) => c.last('tournament.note').place).sort((a, b) => a - b), people.map((_, i) => i + 1));
    assert.equal(w.tours.tables.size, 0);

    // Nichts Geheimes nach außen: weder Kennungen noch Token
    const open = JSON.stringify([await w.tours.publicView(w.id), await w.tours.publicList(null), v, watcher.raw]);
    for (const c of people) assert.ok(!open.includes(c.id) && !open.includes(c.token));
    assert.ok(!/"(you|me|playerId|lobbyId)"/.test(JSON.stringify(await w.tours.publicView(w.id))));

    // Aus der Datenbank kommt später genau dasselbe heraus
    const now = await w.tours.publicView(w.id);
    w.clock.jump(3 * DAY);
    await w.clock.advance(2 * MIN);
    assert.equal(w.t(), undefined, 'nicht mehr im Arbeitsspeicher');
    assert.deepEqual(await w.tours.publicView(w.id), now);
    const [old] = (await people[3].ask('tournaments.list', { past: true })).list;
    assert.deepEqual([old.id, old.winner, old.entered], [w.id, now.winner, people.length]);
    assert.equal(old.me.place, people[3].last('tournament.note').place);
    // Gewertet wird wie an jedem Tisch
    assert.ok((await people[0].ask('board', { game: 'hoechste', mode: 'online', scope: 'world', period: 'all' })).total > 1);
    await w.store.close();
  });
}

test('Nicht angetreten: Schweizer System bis zum zweiten Durchgang nachkommen, im K.-o. ist man raus', async () => {
  const w = await world();
  const people = await w.people(7);
  await w.enter(people, people.slice(0, 5));
  people[4].drop();                              // eingecheckt, aber beim Beginn nicht mehr da
  await w.clock.advance(12 * MIN);
  const state = (c) => w.t().people.find((p) => p.playerId === c.id).state;
  assert.deepEqual(people.slice(3).map(state), ['here', 'absent', 'absent', 'absent']);
  assert.equal((await people[5].ask('tournament.checkin', { id: w.id })).tournament.me.state, 'here');
  const back = robot(await join(w.hub, w.clock, 'Spieler 5', { token: people[4].token }));
  assert.equal(state(back), 'here', 'wer eingecheckt hatte, ist mit der Verbindung wieder dabei');
  await w.finish();
  const v = await w.tours.publicView(w.id);
  assert.deepEqual(v.entries.map((e) => e.played).sort(), [0, 2, 2, 3, 3, 3, 3]);
  const never = v.entries.at(-1);
  assert.deepEqual([never.name, never.state, never.place], ['Spieler 7', 'absent', null]);
  assert.equal((await people[6].ask('tournament.checkin', { id: w.id })).code, 'closed');

  const k = await world({ plans: [{ ...PLAN, art: 'ko', durchgaenge: undefined, tisch: 2 }] });
  const four = await k.people(4);
  await k.enter(four, four.slice(0, 3));
  await k.clock.advance(11 * MIN);
  assert.equal((await four[3].ask('tournament.checkin', { id: k.id })).code, 'closed');
  await k.finish();
  const byes = (await k.tours.publicView(k.id)).schedule.flatMap((l) => l.matches).filter((m) => m.state === 'bye');
  assert.equal(byes.length, 1, 'zu dritt hat einer ein Freilos');
});

test('Wer fehlt, wird Letzter seines Tischs, nach zwei Begegnungen ist er draußen', async () => {
  const w = await world({ plans: [{ ...PLAN, durchgaenge: 4 }] });
  const people = await w.people(6);
  await w.enter(people);
  await w.until(START + SEC);
  await w.clock.advance(20 * SEC);
  const [gone] = people;
  gone.drop();
  await w.finish();
  const v = await w.tours.publicView(w.id);
  const me = v.entries.find((e) => e.name === 'Spieler 1');
  assert.equal(me.state, 'out');
  const mine = v.schedule.map((l) => l.matches.flatMap((m) => m.seats.map((s, i) => ({ ...s, place: m.placement[i], score: m.score[i], table: m.seats.length }))).find((s) => s.nr === me.nr));
  assert.deepEqual(mine.slice(1).map((s) => s && [s.gone, s.place, s.score]), [['absent', 3, 0], ['absent', 3, 0], undefined]);
  sane(v, { people: 6, table: 3 });
});

test('Aussteigen mitten im Turnier, und alle gehen: Es endet trotzdem', async () => {
  const w = await world({ plans: [{ ...PLAN, tisch: 2, blaetter: 4, durchgaenge: 3 }] });
  const people = await w.people(4);
  for (const c of people) c.idle = true;
  await w.enter(people);
  await w.until(START + 20 * SEC);
  assert.ok(people.every((c) => c.lobby.state === 'playing'));
  const quit = await people[0].ask('tournament.leave', { id: w.id });
  assert.deepEqual([quit.t, people[0].last('lobby.left').reason, w.t().mine.get(people[0].id).state], ['tournament', 'left', 'out']);
  for (const c of people.slice(1)) { await c.ask('lobby.leave'); c.drop(); }
  await w.finish(200);
  const v = await w.tours.publicView(w.id);
  assert.equal(v.state, 'done');
  assert.ok(v.leg <= 3 && w.hub.lobbies.size === 0);
  // Wer zuerst geht, steht hinter dem, der länger blieb
  const table = v.schedule[0].matches.find((m) => m.seats.some((s) => s.nr === 1));
  assert.deepEqual(table.placement[table.seats.findIndex((s) => s.nr === 1)], 2);
});

test('Ein Turniertisch gehört den Zugelosten: keine Fremden, kein Rauswurf, keine Revanche, nur fertige Sätze', async () => {
  const w = await world({ plans: [{ ...PLAN, plaetze: { min: 2, max: 6 }, warten: 3 }] });
  const people = await w.people(5);
  const eve = await join(w.hub, w.clock, 'Eve');
  await eve.ask('lobbies.watch');
  await w.enter(people);
  // Spieler 1 spielt beim Beginn noch woanders
  const busy = people[0]; busy.idle = true;
  await busy.ask('lobby.solo', { game: 'hoechste', players: 2 });
  await w.until(START + 60);
  const lobbies = [...w.hub.lobbies.values()].filter((l) => l.managed);
  assert.equal(lobbies.length, 2);
  assert.equal(busy.lobby.tournament, null);
  const call = busy.last('tournament.call');
  assert.deepEqual([call.leg, call.until > w.clock.now(), call.name.en], [1, true, 'Trial']);
  assert.equal((await busy.ask('tournament.get', { id: w.id })).tournament.schedule[0].matches.find((m) => m.you).lobbyId, call.lobbyId);
  assert.equal((await busy.ask('tournaments.list')).list[0].me.lobbyId, call.lobbyId);

  for (const lobby of lobbies) {
    assert.equal((await eve.ask('lobby.join', { id: lobby.id })).code, 'not-found');
    assert.equal((await eve.ask('lobby.join', { code: lobby.code })).code, 'not-found');
    const others = people.filter((c) => c.lobby?.id !== lobby.id && c !== busy);
    if (others.length) assert.equal((await others[0].ask('lobby.join', { id: lobby.id })).code, 'not-found', 'auch nicht vom Nachbartisch');
  }
  const wait = lobbies.find((l) => l.id === call.lobbyId);
  const mate = people.find((c) => c !== busy && c.lobby?.id === wait.id);
  assert.deepEqual([mate.lobby.hostId, mate.lobby.code, mate.lobby.freeText, mate.lobby.tournament.table, mate.lobby.startsAt], [null, null, false, wait.tournament.table, call.until]);
  for (const [t, data] of [['lobby.start', {}], ['lobby.seat', { seat: 0, to: 'ai' }], ['lobby.config', { rounds: 1 }], ['lobby.kick', { playerId: busy.id }]]) assert.equal((await mate.ask(t, data)).code, 'not-host', t);
  assert.equal((await mate.ask('rematch')).code, 'bad-request');
  assert.equal((await mate.ask('chat', { text: 'Hallo' })).code, 'phrases-only');
  assert.equal((await mate.ask('chat', { phrase: 'hallo' })).t, 'chat');
  assert.deepEqual((await eve.ask('lobbies.watch')).list, []);

  // Er kommt noch rechtzeitig nach, dann geht es gleich los
  assert.equal((await busy.ask('lobby.join', { id: call.lobbyId })).code, 'already-playing');
  await busy.ask('lobby.leave');
  busy.idle = false;
  assert.equal((await busy.ask('lobby.join', { id: call.lobbyId })).lobby.id, call.lobbyId);
  await w.clock.advance(9 * SEC);
  assert.notEqual(busy.lobby.state, 'open');
  await w.finish();
  sane(await w.tours.publicView(w.id), { people: 5, table: 3 });
});

test('Zeitgrenze: Nach der laufenden Runde ist Schluss, spätestens fünf Minuten später', async () => {
  const w = await world({ plans: [{ ...PLAN, tisch: 2, blaetter: 99, durchgaenge: 1, hoechstens: 5 }], pace: 1 });
  const people = await w.people(2);
  await w.enter(people);
  await w.until(START + 10 * SEC);
  const began = w.clock.now();
  await w.finish();
  const v = await w.tours.publicView(w.id);
  const [m] = v.schedule[0].matches;
  assert.equal((m.points[0] + m.points[1]) % 3, 0, 'nur ganze Runden (drei Stiche)');
  assert.ok(m.points[0] + m.points[1] > 3 && w.clock.now() - began < 8 * MIN);

  // Niemand zieht, und die Frist je Zug ist länger als die Begegnung
  const s = await world({ plans: [{ ...PLAN, tisch: 2, blaetter: 4, durchgaenge: 1, hoechstens: 5 }], times: { turn: 30 * MIN, turnTotal: 60 * MIN } });
  const sleepy = await s.people(2);
  for (const c of sleepy) c.idle = true;
  await s.enter(sleepy);
  await s.until(START + 8 * SEC + 9 * MIN);
  assert.equal(s.t().state, 'running');
  await s.clock.advance(2 * MIN);
  assert.equal(s.t().state, 'done');
  assert.deepEqual((await s.tours.publicView(s.id)).schedule[0].matches[0].points, [0, 0]);
});

test('Punktziel und feste Blattzahl: Hearts über zwei Blätter endet nach zweien', async () => {
  const w = await world({ plans: [{ ...PLAN, spiel: 'hearts', tisch: 4, blaetter: 2, durchgaenge: 1 }] });
  const people = await w.people(2);
  await w.enter(people);
  await w.finish();
  const v = await w.tours.publicView(w.id);
  assert.deepEqual([v.state, v.rounds, v.goal], ['done', 2, null]);
  assert.equal(Math.abs(v.schedule[0].matches[0].points.reduce((a, b) => a + b, 0)) % 26, 0);
  assert.equal(check({ spiel: 'hearts', tisch: 4, blaetter: undefined }).plans[0].goal, 100);
});

test('Ein Fehler im Spiel: einmal von vorn, dann unentschieden, das Turnier geht weiter', async () => {
  const w = await world({ plans: [{ ...PLAN, art: 'ko', durchgaenge: undefined, tisch: 2, regeln: { kaputt: true } }] });
  const people = await w.people(4);
  await w.enter(people);
  await w.finish();
  const v = await w.tours.publicView(w.id);
  assert.equal(v.state, 'done');
  assert.equal(v.leg, 2);
  assert.ok(w.logs.some((l) => l.includes('absichtlich kaputt')));
});

/* ------------------------------------------- Neustart und Datenbank */

test('Neustart mittendrin: fertige Begegnungen zählen, angefangene beginnen von vorn', async () => {
  const w = await world({ store: await SqliteStore.open(':memory:'), plans: [{ ...PLAN, durchgaenge: 3 }] });
  const people = await w.people(6);
  await w.enter(people);
  await w.until(START + 5 * SEC);
  const [first] = people;
  // Ein Tisch wird fertig, am anderen sitzt jemand, der nichts tut
  const slow = w.t().live.get(2).lobby.seats[0].player.id;
  people.find((c) => c.id === slow).idle = true;
  for (let i = 0; i < 60 && w.t().schedule[0].matches[0].state !== 'done'; i++) await w.clock.advance(SEC);
  const before = await w.tours.publicView(w.id);
  assert.deepEqual(before.schedule[0].matches.map((m) => m.state), ['done', 'playing']);
  w.hub.shutdown();
  await w.clock.advance(10 * MIN);

  const n = await world({ store: w.store, clock: w.clock, plans: [{ ...PLAN, durchgaenge: 3 }] });
  assert.equal(n.t().state, 'running');
  assert.deepEqual((await n.tours.publicView(n.id)).schedule[0].matches[0], before.schedule[0].matches[0]);
  const again = [];
  for (const c of people) again.push(robot(await join(n.hub, n.clock, 'egal', { token: c.token, name: `Spieler ${people.indexOf(c) + 1}` })));
  const seated = again.filter((c) => c.last('welcome').resume);
  assert.equal(seated.length, 3, 'wer an einem offenen Tisch fehlt, landet gleich dort');
  assert.equal(seated[0].lobby.tournament.id, n.id);
  await n.finish();
  const v = await n.tours.publicView(n.id);
  sane(v, { people: 6, table: 3 });
  assert.deepEqual(v.schedule[0].matches[0], before.schedule[0].matches[0]);
  assert.equal(v.entries.every((e) => e.played === 3), true);
  assert.equal((await again[0].ask('tournament.get', { id: n.id })).tournament.me.state, 'here');
  assert.ok(first.id);
  await n.store.close();
});

test('Länger als zwei Stunden weg: abgesagt. Kurz vor dem Beginn neu gestartet: fünf Minuten Aufschub', async () => {
  const w = await world();
  const people = await w.people(3);
  await w.enter(people);
  await w.until(START + 20 * SEC);
  w.hub.shutdown();
  await w.clock.advance(2 * HOUR + MIN);
  const n = await world({ store: w.store, clock: w.clock });
  assert.deepEqual([n.t().state, n.t().reason], ['cancelled', 'server']);
  assert.equal((await n.tours.publicView(n.id)).winner, null);

  const s = await world();
  const three = await s.people(3);
  await s.enter(three);
  s.hub.shutdown();
  await s.until(START + 30 * SEC);
  const r = await world({ store: s.store, clock: s.clock });
  assert.equal(r.t().state, 'checkin');
  for (const c of three) robot(await join(r.hub, r.clock, 'egal', { token: c.token }));
  await r.clock.advance(6 * MIN);
  assert.equal(r.t().state, 'running');
  assert.equal(r.tours._active(r.t()).length, 3, 'eingecheckt bleibt eingecheckt');
});

test('Eine beschädigte Zeile hält weder den Start noch die anderen Turniere auf', async () => {
  const store = await SqliteStore.open(':memory:');
  const w = await world({ store, plans: [PLAN, { ...PLAN, id: 'zweites' }, { ...PLAN, id: 'drittes' }] });
  w.hub.shutdown();
  store.db.exec("UPDATE tournaments SET data = '{\"name\":' WHERE plan = 'probe'; UPDATE tournaments SET data = '{\"name\":{\"de\":\"x\"},\"schedule\":5}' WHERE plan = 'zweites'");
  const n = await world({ store, clock: w.clock, plans: [PLAN, { ...PLAN, id: 'zweites' }, { ...PLAN, id: 'drittes' }] });
  assert.deepEqual([...n.tours.all.values()].map((t) => t.plan), ['drittes'], 'und die beschädigten werden nicht überschrieben');
  assert.equal(n.logs.filter((l) => l.includes('beschädigt')).length, 2);
  const a = await join(n.hub, n.clock, 'Anna');
  assert.equal((await a.ask('tournament.get', { id: 'probe-20260120-1900' })).code, 'not-found');
  store.db.exec("INSERT INTO tournaments VALUES ('alt1', 'p', 'hoechste', 'done', 5, '{\"name\":{\"de\":\"x\"},\"options\":5}'), ('alt2', 'p', 'hoechste', 'done', 4, '{\"name\":{\"de\":\"y\"},\"options\":{}}'), ('alt3', 'p', 'hoechste', 'done', 3, 'null')");
  assert.deepEqual((await a.ask('tournaments.list', { past: true })).list.map((t) => t.id), ['alt2']);
  await store.close();
});

for (const [name, open] of [['RAM', async () => new RamStore()], ['SQLite', () => SqliteStore.open(':memory:')]]) {
  test(`Löschen (${name}): vor dem Beginn spurlos, danach „Gelöscht“, die Punkte bleiben`, async () => {
    const w = await world({ store: await open(), plans: [{ ...PLAN, plaetze: { min: 2, max: 6 } }] });
    const people = await w.people(7, 'Mensch');
    for (const c of people) await c.ask('tournament.join', { id: w.id });
    await people[0].ask('forget');
    assert.deepEqual(w.t().people.map((p) => p.state), new Array(6).fill('in'), 'die Warteliste rückt nach');
    assert.ok(!JSON.stringify(await w.store.tournament(w.id)).includes(people[0].id));

    await w.until(START - 10 * MIN);
    for (const c of people.slice(1)) await c.ask('tournament.checkin', { id: w.id });
    await w.until(START + 20 * SEC);
    const quitter = people[1];
    await quitter.ask('forget');
    await w.finish();
    // Der Betreiber löscht jemanden an der Datenbank vorbei am Server
    await w.store.deletePlayer(people[2].id);
    await w.clock.advance(2 * MIN);
    const v = await w.tours.publicView(w.id);
    sane(v, { people: 6, table: 3 });
    const deleted = v.entries.filter((e) => e.deleted);
    assert.deepEqual(deleted.map((e) => [e.name, e.tag, e.country, e.avatar]), [['Gelöscht', null, null, null], ['Gelöscht', null, null, null]]);
    assert.ok(deleted.some((e) => e.points > 0), 'Punkte bleiben stehen');
    for (const c of people.slice(0, 3)) assert.ok(!JSON.stringify(await w.store.tournament(w.id)).includes(c.id));
    await w.store.close();
  });

  test(`Speicher (${name}): Turniere, Aufträge, Merkzettel, Aufräumen`, async () => {
    const s = await open();
    const at = Date.UTC(2026, 0, 15);
    await s.createPlayer({ id: 'a', tokenHash: 'ta', name: 'Anna', country: 'DE', avatar: null, at });
    const t = { id: 't1', plan: 'p', game: 'skat', state: 'open', starts: at + DAY, data: { x: [1] }, people: [{ nr: 1, playerId: 'a', place: null, data: { state: 'in' } }, { nr: 2, playerId: 'weg', place: null, data: { state: 'in' } }] };
    await s.saveTournament(t);
    const [row] = await s.tournaments(at + 5 * DAY);
    assert.deepEqual([row.data, row.people.map((p) => [p.nr, p.playerId, p.name, p.data.state])], [{ x: [1] }, [[1, 'a', 'Anna', 'in'], [2, null, null, 'in']]]);
    await s.saveTournament({ ...t, state: 'done', people: [{ ...t.people[0], place: 1 }] });
    assert.deepEqual([(await s.tournaments(at + 5 * DAY)).length, (await s.tournaments(at)).length], [0, 1]);
    const [old] = await s.pastTournaments({ game: 'skat', playerId: 'a' });
    assert.deepEqual([old.winner, old.mine.place, old.people], [{ id: 'a', name: 'Anna' }, 1, undefined]);
    assert.equal((await s.pastTournaments({ game: 'hearts' })).length, 0);
    await s.addOrder({ at, tournament: 't1', action: 'cancel', detail: 'x' });
    assert.deepEqual((await s.takeOrders()).map((o) => [o.action, o.detail]), [['cancel', 'x']]);
    assert.deepEqual(await s.takeOrders(), []);
    await s.setNote('alive', 5); await s.setNote('alive', 6);
    assert.deepEqual([await s.note('alive'), await s.note('nie')], ['6', null]);
    await s.prune(at + 700 * DAY);
    assert.notEqual(await s.tournament('t1'), null);
    await s.prune(at + 740 * DAY);
    assert.equal(await s.tournament('t1'), null);
    await s.close();
  });
}

test('Eine ältere Datenbank bekommt die neuen Tabellen dazu und behält alles', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'kk-alt-'));
  const file = path.join(dir, 'kartenkammer.db');
  try {
    const old = await SqliteStore.open(file);
    await old.createPlayer({ id: 'a', tokenHash: 'ta', name: 'Anna', country: 'DE', avatar: null, at: 1 });
    old.db.exec('DROP TABLE tournament_people; DROP TABLE tournaments; DROP TABLE tournament_orders; DROP TABLE notes; DROP TABLE circle_games; DROP TABLE circle_scores; DROP TABLE circle_people; DROP TABLE circles; PRAGMA user_version = 1');
    await old.close();
    const now = await SqliteStore.open(file);
    assert.equal((await now.playerByToken('ta')).name, 'Anna');
    assert.deepEqual([await now.tournaments(0), await now.circles({})], [[], []]);
    now.db.exec('PRAGMA user_version = 99');
    await now.close();
    await assert.rejects(SqliteStore.open(file), /neueren Version/);
  } finally { rmSync(dir, { recursive: true }); }
});

/* ------------------------------------------- Betreiber und HTTP */

test('Die Datei ändert sich im Betrieb: Fehler lassen den alten Stand, Ausgeschriebenes bleibt', async () => {
  const weekly = { ...PLAN, zeit: { zone: 'Europe/Berlin', tage: ['di'], uhr: '19:00' }, anmeldung: { auf: '7 Tage' } };
  const w = await world({ plans: [weekly] });
  assert.deepEqual([...w.tours.all.values()].map((t) => [t.id, t.state]), [['probe-20260120-1900', 'open'], ['probe-20260127-1900', 'planned']]);
  w.file.text = '{ kaputt';
  await w.clock.advance(MIN);
  assert.ok(w.logs.some((l) => l.includes('Es gilt der alte Stand')));
  assert.equal(w.tours.all.size, 2);
  w.file.text = text({ ...weekly, name: 'Neu', plaetze: { min: 4, max: 8 } });
  await w.clock.advance(MIN);
  assert.deepEqual([...w.tours.all.values()].map((t) => [t.name.de, t.max]), [['Probe', 60], ['Neu', 8]]);
  w.file.text = null;
  await w.clock.advance(MIN);
  assert.deepEqual([...w.tours.all.values()].map((t) => t.name.de), ['Probe']);
  assert.equal(w.logs.filter((l) => l.includes('kein gültiges JSON')).length, 1, 'derselbe Fehler steht nur einmal im Log');
});

test('Aufträge des Betreibers mitten im Turnier: streichen, absagen, auch einen Termin weit in der Zukunft', async () => {
  const weekly = { ...PLAN, id: 'woche', zeit: { zone: 'Europe/Berlin', tage: ['mi'], uhr: '19:00' }, anmeldung: { auf: '7 Tage' } };
  const w = await world({ plans: [PLAN, weekly] });
  const people = await w.people(4);
  for (const c of people) c.idle = true;
  await w.enter(people);
  await w.until(START + 15 * SEC);
  const { nr } = w.t().mine.get(people[0].id);
  await w.store.addOrder({ at: w.clock.now(), tournament: w.id, action: 'strike', detail: String(nr) });
  await w.store.addOrder({ at: w.clock.now(), tournament: 'woche-20260311-1900', action: 'cancel' });
  await w.store.addOrder({ at: w.clock.now(), tournament: 'woche-20260312-1900', action: 'cancel' });
  await w.clock.advance(MIN);
  assert.equal(w.t().byNr.get(nr).state, 'out');
  assert.equal(people[0].last('lobby.left').reason, 'left');
  assert.equal((await w.store.tournament('woche-20260311-1900')).state, 'cancelled');
  assert.equal(w.logs.filter((l) => l.includes('Auftrag nicht ausgeführt')).length, 1, 'der 12. März ist kein Mittwoch');

  await w.store.addOrder({ at: w.clock.now(), tournament: w.id, action: 'cancel', detail: 'Stromausfall' });
  await w.clock.advance(MIN);
  assert.deepEqual([w.t().state, w.t().reasonText, w.tours.tables.size], ['cancelled', 'Stromausfall', 0]);
  assert.ok(![...w.hub.lobbies.values()].some((l) => l.managed));
  assert.deepEqual([people[1].last('lobby.left').reason, people[1].last('tournament.note').reasonText], ['closed', 'Stromausfall']);
  const v = await w.tours.publicView(w.id);
  assert.ok(v.winner === null && v.entries.every((e) => e.place === null));
});

test('Werkzeug: prüfen, auflisten, absagen und streichen, während der Server läuft', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'kk-tur-'));
  const run = async (...args) => {
    const env = { ...process.env, KK_DATA: dir, KK_PACKS: TEST_PACKS, KK_TURNIERE: '' };
    try { return { code: 0, ...await promisify(execFile)(process.execPath, [path.join(ROOT, 'server', 'turniere.mjs'), ...args], { env }) }; } catch (e) { return { code: e.code, stdout: e.stdout, stderr: e.stderr }; }
  };
  try {
    const file = path.join(dir, 'turniere.json');
    assert.equal((await run('pruefen')).code, 1, 'noch keine Datei');
    writeFileSync(file, text({ ...PLAN, anmeldung: { zu: '3 Stunden' } }));
    const bad = await run('pruefen');
    assert.equal(bad.code, 1);
    assert.match(bad.stdout, /mindestens 48 Stunden/);

    const start = Date.now() + 5 * DAY;
    const day = (ms) => new Date(ms).toISOString().slice(0, 10);
    writeFileSync(file, text({ ...PLAN, id: 'jetzt', zeit: { zone: 'UTC', einmal: [`${day(start)} 19:00`] } }, { ...PLAN, id: 'spaeter', zeit: { zone: 'UTC', einmal: [`${day(start + 60 * DAY)} 19:00`] } }));
    const good = await run('pruefen');
    assert.equal(good.code, 0, good.stdout + good.stderr);
    assert.match(good.stdout, /Alles in Ordnung, 2 Zeitpläne/);
    const app = await startServer({ port: 0, host: '127.0.0.1', dataDir: dir, packsDir: TEST_PACKS, log: () => {}, limits: { api: { size: 12, perMinute: 1 } } });
    try {
      const get = (target, init) => fetch(`http://127.0.0.1:${app.port}${target}`, init);
      const [soon, later] = [...app.tournaments.all.values()];
      const c = robot(await join(app.hub, { settle: () => new Promise((r) => { setTimeout(r, 5); }) }, 'Hans Beispiel'));
      await c.ask('tournament.join', { id: soon.id });
      assert.match((await run('liste')).stdout, new RegExp(`${soon.id} .* Anmeldung offen  1 von 60`));
      assert.match((await run('liste', soon.id)).stdout, /1 {2}Hans Beispiel/);

      const list = await get('/api/turniere?spiel=hoechste');
      assert.deepEqual([list.status, list.headers.get('cache-control'), list.headers.get('access-control-allow-origin')], [200, 'max-age=15', '*']);
      assert.deepEqual((await list.json()).list.map((t) => [t.id, t.entered, 'me' in t]), [[soon.id, 1, false], [later.id, 0, false]]);
      const one = await (await get(`/api/turniere/${soon.id}`)).text();
      assert.ok(one.includes('Hans Beispiel') && !one.includes(c.id) && !one.includes('"you"'));
      assert.deepEqual((await (await get('/api/turniere?vergangen=1')).json()).list, []);
      for (const wrong of ['/api/turniere/gibts-nicht', '/api/turniere/%2e%2e%2fx', '/api/', '/api/x', `/api/turniere/${soon.id}/x`]) assert.equal((await get(wrong)).status, 404, wrong);
      assert.equal((await get('/api/turniere', { method: 'POST' })).status, 405);

      assert.equal((await run('streichen', soon.id, 'niemand')).code, 1);
      assert.equal((await run('streichen', soon.id, 'hans', 'beispiel')).code, 0);
      assert.equal((await run('absagen', 'gibt-es-nicht')).code, 1);
      assert.equal((await run('absagen', later.id, 'Der', 'Raum', 'ist', 'belegt')).code, 0);
      await app.tournaments.look();
      assert.equal(app.tournaments.all.get(soon.id).entered, 0);
      assert.deepEqual([later.id].map((id) => app.tournaments.all.get(id)).map((t) => [t.state, t.reason, t.reasonText]), [['cancelled', 'operator', 'Der Raum ist belegt']]);
      const codes = [];
      for (let i = 0; i < 14; i++) codes.push((await get('/api/turniere')).status);
      assert.ok(codes.includes(429), 'Bremse je Adresse');
    } finally { await app.close(); }
    utimesSync(file, new Date(), new Date());
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('Ohne die Module ist der Hub der alte', async () => {
  const { hub, clock } = makeHub();
  const a = await join(hub, clock, 'Anna');
  assert.ok(!('tournaments' in a.last('welcome')));
  assert.equal((await a.ask('tournaments.list')).code, 'bad-request');
  const { lobby } = await a.ask('lobby.create', { game: 'hoechste', players: 2 });
  assert.ok(!('tournament' in lobby) && !('circle' in lobby));
});
