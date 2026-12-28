/* Die Netzklasse der App (app/net/selfhost.js) gegen einen Hub mit Turnieren und Tischrunden: Methoden, Ereignisse, Funkloch. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { NO_BRAKES, TEST_PACKS, packs } from './hilfen.js';
import { Hub } from '../hub.js';
import { RamStore } from '../store.js';
import { Circles } from '../tischrunden.js';
import { Tournaments } from '../turniere.js';

globalThis.document ??= Object.assign(new EventTarget(), { hidden: false });
globalThis.addEventListener ??= () => {};
const { SelfhostBackend } = await import('../../app/net/selfhost.js');
const { setSetting } = await import('../../app/store.js');

const HOUR = 3600000;
const local = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
const until = async (fn, what) => { for (let i = 0; i < 1000; i++) { if (fn()) return; await new Promise((r) => { setTimeout(r, 5); }); } assert.fail(`kommt nicht: ${what}`); };

function world() {
  const hub = new Hub({ store: new RamStore(), packs, phrases: [], think: async () => null, limits: NO_BRAKES, pace: 0, log: () => {} });
  const plan = { id: 'netz', name: 'Netz', spiel: 'hoechste', tisch: 2, blaetter: 1, art: 'ko', plaetze: { min: 2, max: 8 }, zeit: { zone: 'UTC', einmal: [local(Date.now() + 72 * HOUR)] } };
  const tours = new Tournaments({ hub, read: async () => ({ text: JSON.stringify({ zeitplaene: [plan] }) }) });
  hub.use(tours); hub.use(new Circles({ hub }));
  const lines = [];
  const sit = async (name) => {
    setSetting('name', name);
    const dial = () => {
      const line = { readyState: 0, send: (d) => setImmediate(() => link.receive(d)), close: () => line.cut() };
      const link = hub.connect({ send: (m) => setImmediate(() => { if (line.readyState === 1) line.onmessage?.({ data: JSON.stringify(m) }); }), close: () => line.cut() }, { ipKey: name });
      line.cut = () => { if (line.readyState === 3) return; line.readyState = 3; link.closed(); line.onclose?.({ code: 1006 }); };
      setImmediate(() => { line.readyState = 1; line.onopen?.(); });
      lines.push(line);
      return line;
    };
    const b = new SelfhostBackend(async () => `test:${name}`, { dial });   // jede Person mit eigener Adresse, sonst teilten sie sich das Token
    await b.connect();
    return b;
  };
  return { hub, tours, sit, lines };
}

test('Turniere über die Netzklasse der App, auch nach einem Funkloch', async () => {
  assert.ok(TEST_PACKS);
  const { hub, tours, sit, lines } = world();
  await tours.start();
  const anna = await sit('Anna'); const ben = await sit('Ben');
  const { list: [info] } = await anna.tournaments({ game: 'hoechste' });
  assert.deepEqual([info.state, info.kind, anna.myTournaments], ['open', 'ko', []]);
  assert.deepEqual((await anna.tournaments({ past: true })).list, []);
  const seen = { list: null, one: null, notes: [] };
  ben.on('tournaments', (m) => { seen.list = m.list; }); ben.on('tournament', (m) => { seen.one = m.tournament; });
  anna.on('tournamentNote', (m) => seen.notes.push(m.code));
  ben.watchTournaments();
  await ben.watchTournament(info.id);
  assert.equal((await anna.joinTournament(info.id)).tournament.me.state, 'in');
  assert.deepEqual(anna.myTournaments.map((t) => t.id), [info.id]);
  await until(() => seen.list?.[0].entered === 1 && seen.one?.entries.length === 1, 'neuer Stand');
  await assert.rejects(ben.checkinTournament(info.id), (e) => e.code === 'not-entered' && !!e.text.de);

  // Funkloch: Beobachtet wird danach von selbst weiter
  lines[1].cut();
  await until(() => ben.state === 'online', 'neue Verbindung');
  seen.list = null; seen.one = null;
  await ben.joinTournament(info.id);
  await until(() => seen.list?.[0].entered === 2 && seen.one?.entries.length === 2, 'neuer Stand nach dem Funkloch');
  ben.unwatchTournament(); ben.unwatchTournaments();
  await until(() => !tours.watchers.size && !tours.viewers.size, 'abbestellt');
  await ben.leaveTournament(info.id);
  assert.deepEqual(ben.myTournaments, []);
  await assert.rejects(ben.watchTournament('gibt-es-nicht'), (e) => e.code === 'not-found');

  await hub.store.addOrder({ at: 1, tournament: info.id, action: 'cancel', detail: 'Test' });
  await tours.look();
  await until(() => seen.notes.includes('cancelled'), 'Absage');
  anna.dispose(); ben.dispose(); hub.shutdown();
});

test('Tischrunden über die Netzklasse der App', async () => {
  const { hub, sit } = world();
  const anna = await sit('Anna'); const ben = await sit('Ben');
  const { circle } = await anna.createCircle({ name: 'Netzrunde', game: 'hoechste', players: 2, options: {}, rounds: 1, help: 'frei', results: 'public', entry: 'open' });
  let live = null; anna.on('circle', (m) => { live = m.circle; });
  await anna.watchCircle(circle.id);
  assert.deepEqual((await ben.circles({ game: 'hoechste' })).list.map((c) => c.id), [circle.id]);
  assert.equal((await ben.joinCircle({ id: circle.id })).circle.members, 2);
  await until(() => live?.members === 2, 'neues Mitglied');
  assert.deepEqual((await ben.circles({ mine: true })).list.map((c) => c.owner), [false]);
  const { lobby } = await ben.circleTable(circle.id);
  assert.deepEqual([lobby.circle.id, ben.lobby.id], [circle.id, lobby.id]);
  assert.equal((await anna.configCircle(circle.id, { name: 'Neuer Name' })).circle.name, 'Neuer Name');
  let left = null; ben.on('circleLeft', (m) => { left = m; });
  assert.equal((await anna.removeFromCircle(circle.id, 2)).circle.members, 1);
  await until(() => left, 'Abschied');
  assert.equal(left.reason, 'removed');
  assert.equal((await ben.circle(circle.id, { before: 5 })).circle.history.length, 0);
  assert.equal((await anna.closeCircle(circle.id)).circle.closed, true);
  await assert.rejects(ben.leaveCircle(circle.id), (e) => e.code === 'not-found');
  assert.equal((await anna.deleteCircle(circle.id)).reason, 'deleted');
  anna.dispose(); ben.dispose(); hub.shutdown();
});
