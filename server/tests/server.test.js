/* Der ganze Server über echtes HTTP und WebSocket, mit SQLite und KI-Threads. */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { startServer } from '../index.js';
import { Match } from '../match.js';
import { ThinkPool } from '../think-pool.js';
import { packs, ROOT, TEST_PACKS } from './hilfen.js';

const dataDir = mkdtempSync(path.join(tmpdir(), 'kk-test-'));
const logs = [];
const app = await startServer({ port: 0, host: '127.0.0.1', dataDir, packsDir: TEST_PACKS, pace: 0, log: (t) => logs.push(t), limits: { message: { size: 200, perMinute: 60000 } } });
const base = `http://127.0.0.1:${app.port}`;

/** Rohe Anfrage: fetch() würde „..“ schon selbst auflösen. */
const get = (target, { method = 'GET', headers = {} } = {}) => new Promise((resolve, reject) => {
  http.request({ host: '127.0.0.1', port: app.port, path: target, method, headers }, (res) => {
    const parts = [];
    res.on('data', (d) => parts.push(d));
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts).toString() }));
  }).on('error', reject).end();
});

class Socket {
  constructor(token) { this.token = token; this.raw = []; this.waiting = []; this.rid = 0; }

  async open(name) {
    this.ws = new WebSocket(`ws://127.0.0.1:${app.port}/ws`);
    this.ws.on('message', (d) => {
      const raw = d.toString();
      this.raw.push(raw);
      const m = JSON.parse(raw);
      this.on?.(m, raw);
      this.waiting = this.waiting.filter((w) => !(w.test(m) && (w.resolve(m), true)));
    });
    this.closed = new Promise((r) => { this.ws.on('close', (c) => r(c)); });
    await new Promise((resolve, reject) => { this.ws.on('open', resolve); this.ws.on('error', reject); });
    const w = await this.ask('hello', { proto: 1, name, country: 'DE', avatar: 'eule', token: this.token });
    this.token = w.token; this.id = w.you?.id; this.welcome = w;
    return this;
  }

  until(check, ms = 20000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Keine passende Nachricht. Zuletzt: ${this.raw.at(-1)?.slice(0, 300)}`)), ms);
      this.waiting.push({ test: check, resolve: (m) => { clearTimeout(timer); resolve(m); } });
    });
  }

  send(t, data = {}) { this.ws.send(JSON.stringify({ t, ...data })); }
  ask(t, data = {}) { const rid = ++this.rid; const p = this.until((m) => m.rid === rid); this.send(t, { ...data, rid }); return p; }
}

test.after(async () => { await app.close(); rmSync(dataDir, { recursive: true, force: true }); });

test('HTTP: App-Dateien, Positivliste, Pfadausbruch, Cache', async () => {
  const health = await (await fetch(`${base}/health`)).json();
  assert.equal(health.ok, true);
  assert.equal(typeof health.lobbies, 'number');
  assert.match(health.version, /^\d+\.\d+\.\d+$/); assert.match(health.datum, /^\d{4}-\d\d-\d\d$/); assert.match(health.stand, /^[\da-f]{7}$/);

  const js = await get('/core/runtime.js');
  assert.equal(js.status, 200);
  assert.equal(js.headers['content-type'], 'text/javascript; charset=utf-8');
  assert.equal(js.headers['access-control-allow-origin'], '*');
  assert.equal(js.body, readFileSync(path.join(ROOT, 'core', 'runtime.js'), 'utf8'));
  assert.equal((await get('/core/runtime.js', { headers: { 'if-none-match': js.headers.etag } })).status, 304);
  for (const file of JSON.parse(readFileSync(path.join(ROOT, 'precache.json'), 'utf8'))) assert.equal((await get(`/${file}`)).status, 200, `${file} fehlt in der Positivliste`);
  const part = await get('/core/runtime.js', { headers: { range: 'bytes=0-9' } });
  assert.deepEqual([part.status, part.body.length], [206, 10]);
  assert.equal((await get('/core/runtime.js', { method: 'POST' })).status, 405);
  assert.equal((await get('/packs/games/offiziersskat/regeln.de.md')).headers['content-type'], 'text/markdown; charset=utf-8');

  // Eigene Pakete des Betreibers liegen unter /packs/extra/ und stehen in der Paketliste
  assert.equal((await get('/packs/extra/hoechste/paket.json')).status, 200);
  assert.ok(JSON.parse((await get('/packs/index.json')).body).some((e) => e.path === 'packs/extra/hoechste/'));

  const link = path.join(dataDir, 'raus');
  symlinkSync('/etc', link);
  writeFileSync(path.join(dataDir, 'geheim.txt'), 'x');
  for (const bad of ['/server/index.js', '/server/data/kartenkammer.db', '/node_modules/ws/package.json', '/package.json', '/.git/config', '/.gitignore', '/../../etc/passwd', '/app/../server/index.js',
    '/app/%2e%2e/server/index.js', '/app/..%2fserver%2findex.js', '//etc/passwd', '/app/..\\server\\index.js', '/packs/extra/hoechste/../../../hilfen.js', '/packs/extra/hoechste/%2e%2e/%2e%2e/hilfen.js', '/tools/pruefen.mjs', '/core', '/core/', '/%00', '/docs/%', '/Dockerfile', '/docker-compose.yml']) {
    const r = await get(bad);
    assert.equal(r.status, 404, bad);
    assert.equal(r.body, 'Nicht gefunden.\n', bad);
  }
});

test('Zwei Clients spielen eine ganze Partie Bauernskat; verdeckte Karten bleiben geheim', async () => {
  // Zu jedem verschickten Stand merken, welche Karten in diesem Moment verdeckt lagen
  const hidden = new Map();
  const original = Match.prototype.message;
  Match.prototype.message = function message(seat, events) {
    const { slots } = this.table.state;
    hidden.set(this.seq, slots.flat().flatMap((s) => [s.under, s.open ? null : s.top]).filter(Boolean));
    return original.call(this, seat, events);
  };
  try {
    const [a, b] = await Promise.all([new Socket().open('Anna'), new Socket().open('Ben')]);
    const { lobby } = await a.ask('lobby.create', { game: 'offiziersskat', players: 2, rounds: 2, listed: true, options: {} });
    await b.ask('lobby.join', { id: lobby.id });
    let checked = 0;
    const done = [a, b].map((c) => {
      c.on = (m, raw) => {
        if (m.t !== 'game') return;
        for (const card of hidden.get(m.seq)) assert.ok(!raw.includes(card), `verdeckte Karte ${card} in Stand ${m.seq}`);
        checked += hidden.get(m.seq).length;
        if (m.view.result && !m.view.table.over) c.send('ready');
        else if (m.legal.length) c.send('act', { seq: m.seq, action: m.legal[Math.floor(Math.random() * m.legal.length)].id });
      };
      return c.until((m) => m.t === 'match');
    });
    await a.ask('lobby.start');
    const [ma, mb] = await Promise.all(done);
    assert.ok(checked > 500);
    assert.deepEqual(ma, mb);
    assert.equal(ma.rating.length, 2);
    assert.ok(!a.raw.concat(b.raw).some((r) => JSON.parse(r).code === 'server'));
    const board = await a.ask('board', { game: 'offiziersskat', mode: 'online', scope: 'world', period: 'month' });
    assert.equal(board.total, 2);
    assert.equal(board.you.games, 1);
    a.ws.close(); b.ws.close();
  } finally { Match.prototype.message = original; }
});

test('Mit KI-Threads: allein gegen die KI, Verbindung reißt ab, Wiederkommen', async () => {
  const c = await new Socket().open('Cem');
  const play = (client) => (m) => {
    if (m.t !== 'game') return;
    if (m.view.result && !m.view.table.over) client.send('ready');
    else if (m.legal.length && m.view.turns.includes(m.seat)) client.send('act', { seq: m.seq, action: m.legal[0].id });
  };
  const start = c.until((m) => m.t === 'game');
  await c.ask('lobby.solo', { game: 'offiziersskat', players: 2, rounds: 1, bots: [{ level: 1 }] });
  await start;
  c.ws.terminate();
  await c.closed;
  const d = new Socket(c.token);
  const over = d.until((m) => m.t === 'match');
  d.on = play(d);
  await d.open('Cem');
  assert.ok(d.welcome.resume);
  const m = await over;
  assert.equal(m.totals.length, 2);
  assert.equal(m.rating.length, 1);
  assert.ok(app.pool.stats.moves > 5);
  assert.equal(app.pool.stats.timeouts, 0);
  d.ws.close();
});

test('Kaputte Nachrichten: Fehler für den Absender, der Server läuft weiter', async () => {
  const c = await new Socket().open('Dora');
  for (const junk of ['', 'x', '{"t":', '[[[[', '{"t":"act","seq":1e99}', '\u0000']) c.ws.send(junk);
  c.ws.send(Buffer.from([1, 2, 3]));
  await c.until((m) => m.t === 'error');
  c.ws.send('x'.repeat(20000));
  assert.equal(await c.closed, 1009, 'zu große Nachricht');
  assert.equal((await get('/ws')).status, 404);
  assert.equal((await (await fetch(`${base}/health`)).json()).ok, true);
  assert.ok(!logs.some((l) => l.includes('Schwerer Fehler')));
});

test('KI-Vorrat: Endlosschleife wird abgebrochen, der nächste Zug klappt wieder', async () => {
  const pool = new ThinkPool({ size: 1, timeLimit: 300 });
  const { gameFile, brainFile, manifest, game } = packs.games.get('offiziersskat');
  const { Table } = await import('../../core/runtime.js');
  const table = new Table({ game, manifest, players: 2, seed: 5, dealer: 0 });
  const job = { gameFile, brainFile, manifest, snapshot: table.snapshot(), seat: 1, level: 1 };
  const loop = path.join(dataDir, 'endlos.mjs');
  writeFileSync(loop, 'export default () => ({ choose() { for (;;); } });');
  assert.equal(await pool.think({ ...job, brainFile: loop }), null);
  assert.match(await pool.think(job), /^trump:/);
  assert.equal(await pool.think({ ...job, brainFile: '/gibt/es/nicht.js' }), null);
  assert.equal(pool.stats.timeouts, 1);
  await pool.close();
});

test('Hinter einem Proxy zählt die Adresse, die der Proxy anhängt, nicht die vom Besucher erfundene', async () => {
  const other = await startServer({ port: 0, host: '127.0.0.1', dataDir: path.join(dataDir, 'drei'), trustProxy: 1, limits: { connectionsPerIp: 1 }, log: () => {} });
  const connect = (ip) => new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${other.port}/ws`, { headers: { 'x-forwarded-for': ip } });
    ws.on('open', () => resolve('offen')); ws.on('error', () => resolve('abgelehnt'));
  });
  assert.equal(await connect('1.1.1.1, 203.0.113.7'), 'offen');
  assert.equal(await connect('2.2.2.2, 203.0.113.7'), 'abgelehnt');
  assert.equal(await connect('203.0.113.8'), 'offen');
  assert.equal(await connect('2001:db8:1:2::1'), 'offen');
  assert.equal(await connect('2001:db8:1:2:ffff::9'), 'abgelehnt', 'gleiches IPv6-Netz');
  assert.equal(await connect('2001:db8:1:3::1'), 'offen');
  await other.close();
});

test('Herkunft der Seite einschränken, sauberes Herunterfahren', async () => {
  const other = await startServer({ port: 0, host: '127.0.0.1', dataDir: path.join(dataDir, 'zwei'), origins: ['https://karten.example'], log: () => {} });
  const connect = (origin) => new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${other.port}/ws`, { origin });
    ws.on('open', () => resolve(ws)); ws.on('error', (e) => resolve(e.message));
  });
  assert.match(await connect('https://boese.example'), /403/);
  const ws = await connect('https://karten.example');
  const bye = new Promise((r) => { ws.on('close', (code) => r(code)); });
  await other.close();
  assert.equal(await bye, 1012);
});
