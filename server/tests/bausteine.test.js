/* Einzelteile: Namen, Eingaben, Elo, Ratengrenzen, Speicher (RAM und SQLite), Dateipfade. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { cleanName, chatText, country, avatar } from '../checks.js';
import { Buckets } from '../limits.js';
import { rate, placements, expected } from '../rating.js';
import { RamStore, SqliteStore } from '../store.js';
import { safeParts } from '../http.js';
import { loadPacks } from '../packs.js';

const code = (fn) => { try { fn(); return null; } catch (e) { return e.code; } };

test('Namen werden gesäubert und geprüft', () => {
  assert.equal(cleanName('  Jörg \u202E\u200B  Müller\n'), 'Jörg Müller');
  assert.equal(cleanName('김민수'), '김민수');
  assert.equal(cleanName('Ａｎｎａ'), 'Anna');
  for (const good of ['Ignazio', 'Nigeria-Fan', 'Assel', 'Scunthorpe', 'Anna_1', 'Spike', 'Modesta', 'Klass', 'Anna 55', 'S5 Fan']) assert.equal(cleanName(good), good);
  for (const bad of ['', 'x', 'a'.repeat(21), '\u200B\u200B\u200B', '...', '<b>Tom</b>', 42, null, {}, 'Admin', 'аdmin', 'S y s t e m', 'Kartenkammer', 'Hur3nsohn', 'f.u.c.k', 'fuuuuck', 'H1tler', 'N4zi', 'Adm1n']) {
    assert.equal(code(() => cleanName(bad)), 'name-invalid', String(bad));
  }
  assert.ok([...cleanName(`Z${'\u0301'.repeat(12)}algo`)].length <= 9);
});

test('Chat-Text, Land, Avatar', () => {
  assert.equal(chatText(' Hallo\u0000\u202E\nWelt '), 'Hallo Welt');
  assert.equal(chatText('👩‍👩‍👧 ok'), '👩‍👩‍👧 ok');
  assert.equal(code(() => chatText('x'.repeat(201))), 'bad-request');
  assert.equal(code(() => chatText('\u200B')), 'bad-request');
  assert.equal(country('de'), 'DE');
  assert.equal(country(null), null);
  assert.equal(code(() => country('ZZ')), 'bad-request');
  assert.equal(avatar('fuchs'), 'fuchs');
  for (const bad of ['javascript:x', '../../x', '//evil.example', '"><img>', 7, {}]) assert.equal(avatar(bad), null);
});

test('Elo: Gewinn und Verlust gleichen sich aus, Plätze mit Verlassen', () => {
  const two = rate([{ rating: 1000, place: 1 }, { rating: 1000, place: 2 }]);
  assert.deepEqual(two, [1012, 988]);
  const four = rate([1000, 1200, 900, 1100].map((rating, i) => ({ rating, place: i + 1 })));
  assert.ok(Math.abs(four.reduce((a, b) => a + b) - 4200) < 1e-9);
  assert.ok(expected(1200, 1000) > 0.75);
  assert.deepEqual(rate([{ rating: 1234, place: 1 }]), [1234]);
  assert.deepEqual(placements([5, 9, 9, 1]), [3, 1, 1, 4]);
  assert.deepEqual(placements([5, 9, 9, 1], [false, true, false, false]), [2, 4, 1, 3]);
});

test('Ratengrenze füllt sich mit der Zeit wieder', () => {
  let now = 0;
  const b = new Buckets({ size: 2, perMinute: 60 }, () => now);
  assert.deepEqual([b.take('a'), b.take('a'), b.take('a'), b.take('b')], [true, true, false, true]);
  now += 1000;
  assert.deepEqual([b.take('a'), b.take('a')], [true, false]);
  now += 60000;
  b.sweep();
  assert.equal(b.map.size, 0);
});

test('Adressen führen nie aus dem Ordner hinaus', () => {
  assert.deepEqual(safeParts('/'), ['index.html']);
  assert.deepEqual(safeParts('/app/main.js?v=2'), ['app', 'main.js']);
  for (const bad of ['/../x', '/app/../server/index.js', '/app/%2e%2e/x', '/app/..%2fserver', '/app\\..\\x', '/.git/config', '/app/.env', '/app//x', '/%00', '/%E0%A4%A', 'app/x', '/app/%5c..']) assert.equal(safeParts(bad), null, bad);
});

test('Defekte Pakete werden mit Begründung übersprungen', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'kk-'));
  try {
    const { mkdirSync, writeFileSync } = await import('node:fs');
    mkdirSync(path.join(dir, 'kaputt'));
    writeFileSync(path.join(dir, 'kaputt', 'paket.json'), '{ "format": ');
    mkdirSync(path.join(dir, 'leer'));
    writeFileSync(path.join(dir, 'leer', 'paket.json'), '{}');
    const { games, problems, characters } = await loadPacks({ dir });
    assert.equal(games.size, 0);
    assert.equal(problems.length, 2);
    assert.match(problems[0], /Paket kaputt übersprungen: paket.json ist nicht lesbar/);
    assert.equal(characters.size, 3, 'Ersatzfiguren');
  } finally { rmSync(dir, { recursive: true }); }
});

for (const [name, open] of [['RAM', async () => new RamStore()], ['SQLite', () => SqliteStore.open(':memory:')]]) {
  test(`Speicher (${name}): Wertung, Bestenliste, Löschen`, async () => {
    const s = await open();
    const at = Date.UTC(2026, 0, 15);
    const people = [['a', 'Anna', 'DE'], ['b', 'Ben', 'AT'], ['c', 'Cem', 'DE']];
    for (const [id, n, land] of people) await s.createPlayer({ id, tokenHash: `t${id}`, name: n, country: land, avatar: null, at });
    assert.equal((await s.playerByToken('tb')).name, 'Ben');
    assert.equal(await s.playerByToken('x'), null);

    const match = (id, more = {}) => ({
      id, game: 'skat', mode: 'online', at, day: '2026-01-15', month: '2026-01', group: 'abc', dailyLimit: 2,
      seats: [{ playerId: 'a', place: 1, points: 50 }, { playerId: 'b', place: 2, points: 10 }, { playerId: null, fixed: 1050, place: 3, points: -5 }], ...more,
    });
    const first = await s.recordMatch(match('m1'), rate);
    assert.equal(first.rated, true);
    assert.deepEqual(first.changes.map((c) => c.seat), [0, 1]);
    assert.ok(first.changes[0].after > 1000);
    assert.deepEqual(await s.recordMatch(match('m1'), rate), { rated: false, reason: 'duplicate' });
    await s.recordMatch(match('m2', { month: '2026-02' }), rate);
    assert.deepEqual(await s.recordMatch(match('m3'), rate), { rated: false, reason: 'daily-limit' });
    assert.equal((await s.recordMatch(match('m4', { game: 'doppelkopf' }), rate)).rated, true, 'je Spiel getrennt');
    await s.recordMatch(match('m5', { mode: 'solo', group: null, seats: [{ playerId: 'c', place: 1, points: 7 }, { fixed: 1250, playerId: null, place: 2, points: 1 }] }), rate);

    const ask = (more) => s.board({ game: 'skat', mode: 'online', period: 'all', playerId: 'b', ...more });
    const world = await ask();
    assert.deepEqual(world.rows.map((r) => [r.place, r.name, r.games, r.wins, r.best, r.you]), [[1, 'Anna', 2, 2, 50, false], [2, 'Ben', 2, 0, 10, true]]);
    assert.equal(world.total, 2);
    assert.equal(world.you.place, 2);
    assert.ok(!JSON.stringify(world).includes('"id"'));
    assert.deepEqual((await ask({ country: 'AT' })).rows.map((r) => [r.place, r.name]), [[1, 'Ben']]);
    assert.equal((await ask({ country: 'DE' })).you, null);
    assert.equal((await ask({ limit: 1 })).you.place, 2, 'eigene Zeile auch außerhalb der Liste');
    assert.equal((await ask({ period: '2026-01' })).rows[0].games, 1);
    assert.equal((await ask({ mode: 'solo' })).rows[0].name, 'Cem');

    await s.addReport({ at, game: 'skat', reporterId: 'a', offenderId: 'b', offenderName: 'Ben', text: 'böse', reason: null });
    await s.deletePlayer('b');
    assert.equal(await s.playerByToken('tb'), null);
    assert.deepEqual((await ask()).rows.map((r) => r.name), ['Anna']);
    const [report] = await s.reports();
    assert.deepEqual([report.offenderId, report.offenderName, report.text], [null, null, 'böse']);
    assert.equal((await s.recordMatch(match('m6', { day: '2026-01-16' }), rate)).changes.length, 1, 'gelöschte Spieler bekommen keine Zeile');

    await s.createPlayer({ id: 'd', tokenHash: 'td', name: 'Dora', country: null, avatar: null, at });
    await s.prune(at + 100 * 86400000);
    assert.equal(await s.playerByToken('td'), null, 'ohne Wertung nach 90 Tagen weg');
    assert.equal((await s.findPlayers('ann')).length, 1, 'mit Wertung bleibt');
    await s.close();
  });
}
