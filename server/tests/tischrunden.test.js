/* Tischrunden: gründen, beitreten, spielen, Tabelle, Gründerrechte, Privates bleibt privat, Löschen, HTTP. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { NO_BRAKES, TEST_PACKS, join, makeHub, robot } from './hilfen.js';
import { RamStore, SqliteStore } from '../store.js';
import { Circles, MAX_FOUNDED, MAX_JOINED, MAX_MEMBERS } from '../tischrunden.js';
import { startServer } from '../index.js';

const SEC = 1000;
const MIN = 60 * SEC;
const DAY = 86400000;
const RING = { name: 'Freitagsrunde', game: 'hoechste', players: 3, rounds: 2, options: { tausch: false }, help: 'aus', results: 'private', entry: 'invite' };

async function world(cfg = {}) {
  const w = makeHub({ limits: NO_BRAKES, pace: 0, ...cfg });
  w.circles = new Circles({ hub: w.hub });
  w.hub.use(w.circles);
  w.join = async (name, extra) => robot(await join(w.hub, w.clock, name, extra));
  /** Alle setzen sich an den Tisch der Runde, der Erste startet, gespielt wird bis zum Ende. */
  w.play = async (id, people) => {
    for (const c of people) assert.equal((await c.ask('circle.table', { id })).t, 'lobby');
    await people[0].ask('lobby.start');
    for (let i = 0; i < 100 && people[0].lobby.state !== 'done'; i++) await w.clock.advance(SEC);
    assert.equal(people[0].lobby.state, 'done');
    await w.clock.advance(2 * SEC);
    return people[0].last('match');
  };
  return w;
}
const get = async (c, id, more) => (await c.ask('circle.get', { id, ...more })).circle;

for (const [name, open] of [['RAM', async () => new RamStore()], ['SQLite', () => SqliteStore.open(':memory:')]]) {
  test(`Eine Runde von der Gründung bis zur Tabelle (${name})`, async () => {
    const w = await world({ store: await open() });
    const [anna, ben, cem] = [await w.join('Anna'), await w.join('Ben'), await w.join('Cem')];
    const { circle } = await anna.ask('circle.create', RING);
    assert.deepEqual([circle.name, circle.results, circle.entry, circle.members, circle.mine, circle.owner, circle.games, circle.table, circle.help], ['Freitagsrunde', 'private', 'invite', 1, true, true, 0, null, 'aus']);
    assert.match(circle.code, /^[A-Z2-9]{8}$/);
    const { id, code } = circle;
    assert.equal((await ben.ask('circle.join', { code: ` ${code.slice(0, 4)} ${code.slice(4).toLowerCase()}` })).circle.members, 2);
    await cem.ask('circle.join', { code });
    await cem.ask('circle.get', { id, watch: true });

    // An den Tisch: Der Erste eröffnet, die anderen kommen dazu
    const { lobby } = await anna.ask('circle.table', { id });
    assert.deepEqual([lobby.circle, lobby.tournament, lobby.hostId, lobby.freeText, lobby.players, lobby.rounds, lobby.help], [{ id, name: 'Freitagsrunde' }, null, anna.id, true, 3, 2, 'aus']);
    assert.equal((await ben.ask('circle.table', { id })).lobby.id, lobby.id);
    assert.equal((await ben.ask('circle.table', { id })).lobby.id, lobby.id, 'noch einmal drücken ändert nichts');
    assert.equal((await ben.ask('chat', { text: 'Hallo zusammen' })).t, 'chat');
    assert.equal((await anna.ask('lobby.config', { rounds: 4 })).code, 'bad-request', 'die Regeln stehen fest');
    await w.clock.advance(2 * SEC);
    assert.deepEqual(cem.last('circle').circle.table, { sitting: 2, players: 3 });

    const m1 = await w.play(id, [anna, ben]);        // auf dem dritten Platz sitzt eine KI
    await anna.ask('rematch'); await ben.ask('rematch');
    const m2 = await w.play(id, [anna, ben, cem]);
    const now = cem.last('circle').circle;
    assert.deepEqual([now.games, now.lastAt <= w.clock.now(), now.more, now.history.length], [2, true, false, 2]);
    assert.deepEqual(now.history.map((g) => g.points), [m2.totals, m1.totals], 'neueste zuerst');
    assert.equal(now.history[1].seats.filter((s) => s.ai).length, 1);
    const points = (totals, seat) => totals.reduce((sum, t, i) => sum + (i === seat ? 0 : totals[seat] > t ? 2 : totals[seat] === t ? 1 : 0), 0);
    const a = now.people.find((p) => p.name === 'Anna');
    assert.deepEqual([a.games, a.points, a.best, a.score], [2, m1.totals[0] + m2.totals[0], Math.max(m1.totals[0], m2.totals[0]), points(m1.totals, 0) + points(m2.totals, 0)]);
    assert.equal(a.avg, a.score / 2);
    assert.deepEqual([a.owner, a.you, a.online], [true, false, true]);
    assert.ok(now.people.every((p, i) => !i || now.people[i - 1].score >= p.score));
    assert.deepEqual(now.month, now.people);

    // Neuer Monat, die Gesamttabelle bleibt
    w.clock.jump(20 * DAY);
    const later = await get(anna, id);
    assert.deepEqual([later.monthName, later.month.map((p) => p.games), later.people.find((p) => p.you).games], ['2026-02', [0, 0, 0], 2]);
    assert.deepEqual((await anna.ask('circles.list', { mine: true })).list.map((c) => [c.id, c.games, c.members, c.owner]), [[id, 2, 3, true]]);
    for (const c of [anna, ben, cem]) assert.ok(!JSON.stringify(later).includes(c.id) && !JSON.stringify(later).includes(c.token));
    await w.store.close();
  });

  test(`Speicher (${name}): Runden, Tabelle, Aufräumen`, async () => {
    const s = await open();
    const at = Date.UTC(2026, 0, 15);
    await s.createPlayer({ id: 'a', tokenHash: 'ta', name: 'Anna', country: 'DE', avatar: null, at });
    const c = { id: 'r1', code: 'AAAA', name: 'Test', game: 'skat', open: true, closed: false, created: at, data: { players: 3 }, people: [{ nr: 1, playerId: 'a', state: 'in', owner: true, joined: at }] };
    await s.saveCircle(c);
    await assert.rejects(s.saveCircle({ ...c, id: 'r2' }), 'derselbe Code');
    const game = (id, when, points) => s.addCircleGame('r1', { id, at: when, period: '2026-01', data: { seats: [{ nr: 1 }], points: [points] } }, [{ nr: 1, win: points > 5, score: 2, points }]);
    assert.equal(await game('g1', at + 1, 7), true);
    assert.equal(await game('g1', at + 1, 7), false, 'eine Partie zählt nur einmal');
    await game('g2', at + 2, -3);
    assert.equal(await s.addCircleGame('gibts-nicht', { id: 'g', at, period: 'x', data: {} }, []), false);
    await s.saveCircle({ ...c, name: 'Neu' });
    const back = await s.circleByCode('AAAA');
    assert.deepEqual([back.name, back.games, back.last, back.people[0].name], ['Neu', 2, at + 2, 'Anna'], 'Umbenennen ändert nichts an den Partien');
    assert.deepEqual(await s.circleScores('r1', '2026-01'), [{ nr: 1, games: 2, wins: 1, score: 4, points: 4, best: 7 }]);
    assert.deepEqual((await s.circleGames('r1')).map((g) => g.id), ['g2', 'g1']);
    assert.deepEqual((await s.circleGames('r1', { before: at + 2, limit: 5 })).map((g) => g.id), ['g1']);
    assert.deepEqual((await s.circles({ game: 'skat' })).map((x) => [x.id, x.members, x.owner]), [['r1', 1, false]]);
    assert.deepEqual((await s.circles({ playerId: 'a' })).map((x) => x.owner), [true]);
    assert.equal((await s.findCircles('ne')).length, 1);
    await s.prune(at + 360 * DAY);
    assert.ok(await s.circle('r1'));
    await s.prune(at + 370 * DAY);
    assert.equal(await s.circle('r1'), null, 'ein Jahr ohne Partie');
    assert.deepEqual(await s.circleGames('r1'), []);
    await s.close();
  });
}

test('Privates bleibt privat: für Fremde, für Entfernte, in Listen, am Tisch und über HTTP', async () => {
  const w = await world();
  const [anna, ben, eve] = [await w.join('Anna'), await w.join('Ben'), await w.join('Eve')];
  const { circle: { id, code } } = await anna.ask('circle.create', RING);
  await ben.ask('circle.join', { code });
  const none = await eve.ask('circle.get', { id: 'r-gibt-es-nicht' });
  for (const [t, data] of [['circle.get', { id }], ['circle.get', { id, watch: true }], ['circle.join', { id }], ['circle.table', { id }], ['circle.leave', { id }], ['circle.config', { id, name: 'Meins' }], ['circle.remove', { id, nr: 1 }], ['circle.close', { id }], ['circle.delete', { id }]]) {
    const answer = await eve.ask(t, data);
    assert.deepEqual([answer.code, answer.text], [none.code, none.text], `${t} verrät nicht, dass es die Runde gibt`);
  }
  assert.deepEqual((await eve.ask('circles.list')).list, []);
  const { lobby } = await anna.ask('circle.table', { id });
  assert.equal((await eve.ask('lobby.join', { id: lobby.id })).code, 'not-found');
  assert.equal((await eve.ask('lobby.join', { code: lobby.code })).code, 'not-found');
  assert.deepEqual((await eve.ask('lobbies.watch')).list, []);
  assert.deepEqual([await w.circles.publicList(null), await w.circles.publicView(id)], [[], null]);

  // Ben sieht zu und wird entfernt
  await ben.ask('circle.get', { id, watch: true });
  await ben.ask('circle.table', { id });
  const { circle } = await anna.ask('circle.remove', { id, nr: 2 });
  assert.equal(ben.last('circle.left').reason, 'removed');
  assert.equal(ben.last('lobby.left').reason, 'kicked');
  assert.notEqual(circle.code, code, 'der alte Code gilt nicht mehr');
  assert.deepEqual(circle.people.map((p) => p.name), ['Anna']);
  const seen = ben.raw.length;
  await anna.ask('circle.config', { id, name: 'Unter uns' });
  await w.clock.advance(5 * SEC);
  assert.equal(ben.raw.length, seen, 'er bekommt nichts mehr');
  assert.equal((await ben.ask('circle.get', { id })).code, 'not-found');
  assert.equal((await ben.ask('circle.join', { code })).code, 'not-found');
  assert.equal((await ben.ask('lobby.join', { id: lobby.id })).code, 'not-found');
  assert.equal((await ben.ask('circle.join', { code: circle.code })).circle.members, 2, 'mit einer neuen Einladung schon');
  assert.equal((await anna.ask('circle.config', { id, results: 'public' })).code, 'bad-request', 'privat bleibt privat');
  assert.equal((await anna.ask('circle.config', { id, entry: 'open' })).code, 'bad-request');
  assert.ok(!eve.raw.join('').includes(code));
});

test('Offene Runde: jeder kann beitreten, alle können zusehen, nur Mitglieder spielen', async () => {
  const w = await world();
  const [anna, ben, eve] = [await w.join('Anna'), await w.join('Ben'), await w.join('Eve')];
  assert.equal((await anna.ask('circle.create', { ...RING, entry: 'open' })).code, 'bad-request', 'privat und offen passt nicht zusammen');
  const { circle: { id, code } } = await anna.ask('circle.create', { ...RING, results: 'public', entry: 'open' });
  const seen = (await eve.ask('circle.get', { id, watch: true })).circle;
  assert.deepEqual([seen.mine, seen.owner, 'code' in seen, 'online' in seen.people[0]], [false, false, false, false]);
  assert.deepEqual((await eve.ask('circles.list', { game: 'hoechste' })).list.map((c) => [c.id, c.mine]), [[id, false]]);
  assert.deepEqual((await eve.ask('circles.list', { game: 'skat' })).list, []);
  assert.equal((await eve.ask('circle.table', { id })).code, 'not-open');
  assert.equal((await ben.ask('circle.join', { id })).circle.mine, true);
  await w.play(id, [anna, ben]);
  assert.equal(eve.last('circle').circle.games, 1);
  const open = JSON.stringify([await w.circles.publicView(id), await w.circles.publicList('hoechste')]);
  assert.ok(open.includes('Anna') && !open.includes(code) && !/"(you|mine|online|code|playerId)"/.test(open));
  for (const c of [anna, ben]) assert.ok(!open.includes(c.id));

  // Entfernt: über den Knopf kommt er nicht wieder herein, seine Partien bleiben stehen
  const { circle } = await anna.ask('circle.remove', { id, nr: 2 });
  assert.deepEqual([circle.members, circle.people.find((p) => p.nr === 2).gone], [1, true]);
  assert.equal((await ben.ask('circle.join', { id })).code, 'not-open');
  assert.equal((await ben.ask('circle.get', { id })).circle.mine, false, 'zusehen darf er wie alle');
  const back = (await ben.ask('circle.join', { code: circle.code })).circle;
  assert.deepEqual([back.people.find((p) => p.you).nr, back.people.find((p) => p.you).games], [2, 1], 'alte Nummer, alte Punkte');

  // Von öffentlich auf privat geht, und dann ist sie auch für Zuschauer weg
  assert.deepEqual([(await anna.ask('circle.config', { id, results: 'private' })).circle.entry], ['invite']);
  await w.clock.advance(3 * SEC);
  assert.equal((await eve.ask('circle.get', { id })).code, 'not-found');
  assert.equal(await w.circles.publicView(id), null);
});

test('Nur der Gründer bestimmt; geht er, übernimmt das älteste Mitglied', async () => {
  const w = await world();
  const [anna, ben, cem] = [await w.join('Anna'), await w.join('Ben'), await w.join('Cem')];
  const { circle: { id, code } } = await anna.ask('circle.create', { ...RING, results: 'public' });
  await w.clock.advance(MIN); await ben.ask('circle.join', { code });
  await w.clock.advance(MIN); await cem.ask('circle.join', { code });
  for (const [t, data] of [['circle.config', { name: 'X1' }], ['circle.remove', { nr: 1 }], ['circle.close', {}], ['circle.delete', {}]]) assert.equal((await ben.ask(t, { id, ...data })).code, 'not-host', t);
  assert.equal((await anna.ask('circle.remove', { id, nr: 1 })).code, 'bad-request', 'nicht sich selbst');
  assert.equal((await anna.ask('circle.remove', { id, nr: 9 })).code, 'not-found');
  assert.equal((await anna.ask('circle.config', { id, name: 'Fuck' })).code, 'name-invalid');
  const changed = (await anna.ask('circle.config', { id, name: 'Neue Runde', newCode: true })).circle;
  assert.equal(changed.name, 'Neue Runde');
  assert.notEqual(changed.code, code);
  assert.equal((await anna.ask('circle.leave', { id })).reason, 'left');
  assert.deepEqual((await get(ben, id)).people.map((p) => [p.name, p.owner]), [['Ben', true], ['Cem', false]], 'ohne Partien bleibt von Anna keine Spur');

  await w.play(id, [ben, cem]);
  // Abschließen: lesbar, aber nichts Neues mehr
  assert.equal((await ben.ask('circle.close', { id })).circle.closed, true);
  assert.equal(ben.last('lobby.left').reason, 'closed');
  assert.equal((await cem.ask('circle.table', { id })).code, 'closed');
  assert.equal((await anna.ask('circle.join', { code: changed.code })).code, 'closed');
  assert.equal((await get(cem, id)).games, 1);
  assert.deepEqual((await anna.ask('circles.list')).list, []);
  await ben.ask('circle.delete', { id });
  assert.deepEqual([ben.last('circle.left').reason, cem.last('circle.left').reason], ['deleted', 'deleted']);
  assert.equal((await cem.ask('circle.get', { id })).code, 'not-found');
});

test('Mehrere Tische zugleich, Revanche, Verlassen mitten in der Partie, Löschen während gespielt wird', async () => {
  const w = await world();
  const people = [];
  for (const n of ['Anna', 'Ben', 'Cem', 'Dora']) people.push(await w.join(n));
  const [anna, ben, cem, dora] = people;
  const { circle: { id, code } } = await anna.ask('circle.create', { ...RING, players: 2, results: 'public', rounds: 1 });
  for (const c of [ben, cem, dora]) await c.ask('circle.join', { code });
  for (const c of people) { c.idle = true; await c.ask('circle.table', { id }); }
  assert.equal(new Set(people.map((c) => c.lobby.id)).size, 2);
  await anna.ask('lobby.start'); await cem.ask('lobby.start');
  await ben.ask('lobby.leave');                         // Ben gibt auf und wird Letzter
  anna.idle = false;
  anna.link.receive({ t: 'ready' });
  const g = anna.latest; if (g.legal.length) anna.link.receive({ t: 'act', seq: g.seq, action: g.legal[0].id });
  for (let i = 0; i < 60 && anna.lobby.state !== 'done'; i++) await w.clock.advance(SEC);
  await w.clock.advance(2 * SEC);
  const view = await get(anna, id);
  assert.equal(view.games, 1);
  const seat = view.history[0].seats.findIndex((s) => s.nr === 2);
  assert.deepEqual([view.history[0].placement[seat], view.history[0].score[seat]], [2, 0]);
  assert.ok(view.people.find((p) => p.nr === 2).points <= 0);

  // Dora verlässt die Runde mitten in der Partie: Ihr Platz geht an die KI, die Partie zählt trotzdem unter ihrer Nummer
  await dora.ask('circle.leave', { id });
  assert.equal(dora.last('lobby.left').reason, 'left');
  // Und dann wird die Runde gelöscht: Cem spielt an einem gewöhnlichen Tisch zu Ende
  await anna.ask('circle.delete', { id });
  assert.equal(cem.lobby.state, 'playing');
  assert.equal(cem.lobby.circle, null);
  cem.idle = false;
  const h = cem.latest; if (h.legal.length) cem.link.receive({ t: 'act', seq: h.seq, action: h.legal[0].id });
  for (let i = 0; i < 60 && cem.lobby.state !== 'done'; i++) await w.clock.advance(SEC);
  assert.equal(cem.lobby.state, 'done');
  assert.ok(!w.logs.some((l) => l.startsWith('Fehler')), w.logs.join('\n'));
});

test('Allein gegen KI zählt in der Runde nicht', async () => {
  const w = await world();
  const anna = await w.join('Anna');
  const { circle: { id } } = await anna.ask('circle.create', RING);
  await w.play(id, [anna]);
  assert.equal((await get(anna, id)).games, 0);
});

test('Löschen: Der Name verschwindet, die Partien bleiben, die Runde geht weiter', async () => {
  const w = await world({ store: await SqliteStore.open(':memory:') });
  const [anna, ben, cem] = [await w.join('Anna'), await w.join('Ben'), await w.join('Cem')];
  const { circle: { id, code } } = await anna.ask('circle.create', RING);
  await ben.ask('circle.join', { code }); await cem.ask('circle.join', { code });
  await w.play(id, [anna, ben, cem]);
  const { circle: alone } = await anna.ask('circle.create', { ...RING, name: 'Nur ich' });
  await anna.ask('forget');
  const view = await get(ben, id);
  const old = view.people.find((p) => p.nr === 1);
  assert.deepEqual([old.name, old.tag, old.country, old.avatar, old.deleted, old.gone, old.games], ['Gelöscht', null, null, null, true, true, 1]);
  assert.deepEqual([view.members, view.owner], [2, true]);
  assert.equal(await w.store.circle(alone.id), null, 'eine leere private Runde verschwindet');
  // Der Betreiber löscht Ben an der Datenbank: Cem übernimmt beim nächsten Blick
  await w.store.deletePlayer(ben.id);
  assert.deepEqual([(await get(cem, id)).owner, (await get(cem, id)).members], [true, 1]);
  const raw = JSON.stringify(w.store.db.prepare('SELECT * FROM circle_people').all());
  assert.ok(!raw.includes(anna.id) && !raw.includes(ben.id));
  await w.store.close();
});

test('Grenzen: Mitglieder, eigene Runden, Bremsen, falsche Eingaben', async () => {
  const w = await world();
  const anna = await w.join('Anna');
  const codes = [];
  for (let i = 0; i < MAX_FOUNDED; i++) codes.push((await anna.ask('circle.create', { ...RING, name: `Runde ${i + 1}` })).circle.code);
  assert.equal((await anna.ask('circle.create', RING)).code, 'full');
  const ben = await w.join('Ben');
  const real = await w.store.circleByCode(codes[0]);
  const crowd = Array.from({ length: MAX_MEMBERS - 1 }, (_, i) => ({ nr: i + 2, playerId: `x${i}`, state: 'in', owner: false, joined: 1 }));
  for (const p of crowd) await w.store.createPlayer({ id: p.playerId, tokenHash: p.playerId, name: 'Statist', country: null, avatar: null, at: w.clock.now() });
  await w.store.saveCircle({ ...real, people: [...real.people, ...crowd] });
  assert.equal((await ben.ask('circle.join', { code: codes[0] })).code, 'full');
  for (let i = 0; i < MAX_JOINED; i++) await w.store.saveCircle({ ...real, id: `voll${i}`, code: `VOLL${i}`, people: [{ nr: 1, playerId: ben.id, state: 'in', owner: false, joined: 1 }, { nr: 2, playerId: anna.id, state: 'in', owner: true, joined: 1 }] });
  assert.equal((await ben.ask('circle.join', { code: codes[1] })).code, 'full');

  for (const bad of [{ ...RING, name: 'Admin' }, { ...RING, name: 7 }, { ...RING, game: 'schach' }, { ...RING, game: 'solitaer' }, { ...RING, players: 1 }, { ...RING, players: 77 }, { ...RING, rounds: 5 }, { ...RING, options: [] }, { ...RING, results: 'x' }, { ...RING, entry: 5 }, { ...RING, help: 'x' }]) {
    const { code } = await ben.ask('circle.create', bad);
    assert.ok(['bad-request', 'name-invalid', 'not-found'].includes(code), JSON.stringify(bad));
  }
  for (const [t, data] of [['circle.get', {}], ['circle.get', { id: 'x', before: 'gestern' }], ['circle.join', {}], ['circle.join', { code: {} }], ['circle.remove', { id: real.id, nr: 'x' }], ['circle.config', { id: 'x'.repeat(99) }], ['circles.list', { game: [] }]]) assert.equal((await anna.ask(t, data)).code, 'bad-request', t);

  const tight = await world({ limits: {} });
  const eve = await tight.join('Eve');
  const guesses = [];
  for (let i = 0; i < 9; i++) guesses.push((await eve.ask('circle.join', { code: `AAAAAAA${i}` })).code);
  assert.ok(guesses.includes('not-found') && guesses.includes('rate'), 'Codes raten wird gebremst');
  const made = [];
  for (let i = 0; i < 4; i++) made.push((await eve.ask('circle.create', { ...RING, name: `Runde ${i + 1}` })).code ?? 'ok');
  assert.deepEqual(made, ['ok', 'ok', 'ok', 'rate']);
});

test('Eine beschädigte Runde fehlt in der Liste, die anderen nicht', async () => {
  const w = await world({ store: await SqliteStore.open(':memory:') });
  const anna = await w.join('Anna');
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push((await anna.ask('circle.create', { ...RING, name: `Runde ${i}`, results: 'public' })).circle.id);
  ['{"pla', 'null', '7'].forEach((data, i) => w.store.db.prepare('UPDATE circles SET data = ? WHERE id = ?').run(data, ids[i]));
  assert.ok((await anna.ask('circles.list')).list.some((c) => c.id === ids[3]));
  assert.ok((await w.circles.publicList(null)).some((c) => c.id === ids[3]));
  for (const id of ids.slice(0, 3)) assert.equal((await anna.ask('circle.get', { id })).code, 'not-found');
  assert.equal((await anna.ask('circle.join', { code: (await get(anna, ids[3])).code })).t, 'circle');
  await w.store.close();
});

test('Lange Geschichte: höchstens hundert Partien auf einmal, ältere auf Nachfrage', async () => {
  const w = await world();
  const anna = await w.join('Anna');
  const { circle: { id } } = await anna.ask('circle.create', RING);
  for (let i = 0; i < 130; i++) await w.store.addCircleGame(id, { id: `g${i}`, at: 1000 + i, period: '2026-01', data: { seats: [{ nr: 1 }, { ai: 'x' }], points: [i, 0], placement: [1, 2], score: [2, 0] } }, [{ nr: 1, win: true, score: 2, points: i }]);
  const first = await get(anna, id);
  assert.deepEqual([first.history.length, first.more, first.history[0].id, first.games], [100, true, 'g129', 130]);
  const rest = await get(anna, id, { before: first.history.at(-1).at });
  assert.deepEqual([rest.history.length, rest.more, rest.history.at(-1).id], [30, false, 'g0']);
});

test('Über HTTP: Öffentliches ja, Privates nie; erlaubte Seiten wie bei /ws', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'kk-runde-'));
  const app = await startServer({ port: 0, host: '127.0.0.1', dataDir: dir, packsDir: TEST_PACKS, origins: ['https://verein.example'], log: () => {} });
  try {
    const clock = { settle: () => new Promise((r) => { setTimeout(r, 5); }) };
    const anna = await join(app.hub, clock, 'Anna');
    const made = [];
    for (const more of [{ results: 'public' }, {}]) made.push((await anna.ask('circle.create', { ...RING, ...more })).circle);
    const fetchJson = async (target, origin) => { const r = await fetch(`http://127.0.0.1:${app.port}${target}`, { headers: origin ? { origin } : {} }); return { status: r.status, cors: r.headers.get('access-control-allow-origin'), body: await r.json() }; };
    const list = await fetchJson('/api/tischrunden', 'https://verein.example');
    assert.deepEqual([list.status, list.cors, list.body.list.map((c) => c.id)], [200, 'https://verein.example', [made[0].id]]);
    assert.equal((await fetchJson('/api/tischrunden', 'https://boese.example')).cors, null);
    const one = await fetchJson(`/api/tischrunden/${made[0].id}`);
    assert.deepEqual([one.body.circle.people[0].name, 'code' in one.body.circle, 'you' in one.body.circle.people[0]], ['Anna', false, false]);
    assert.deepEqual(await fetchJson(`/api/tischrunden/${made[1].id}`), await fetchJson('/api/tischrunden/r-gibt-es-nicht'));
    assert.deepEqual((await fetchJson('/api/turniere')).body, { list: [] });
  } finally { await app.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('Freier Text nur in Runden, in die man eingeladen wird', async () => {
  const w = await world(); const anna = await w.join('Anna');
  for (const [entry, free] of [['open', false], ['invite', true]]) {
    const { circle } = await anna.ask('circle.create', { ...RING, name: `Runde ${entry}`, results: 'public', entry });
    const { lobby } = await anna.ask('circle.table', { id: circle.id });
    assert.equal(lobby.freeText, free); assert.equal((await anna.ask('chat', { text: 'Hallo' })).t, free ? 'chat' : 'error');
    await anna.ask('lobby.leave');
  }
});
