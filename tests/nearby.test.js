/* Am selben Ort: Der Spielserver läuft beim Gastgeber, die Gäste hängen an einer beliebigen Leitung. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

globalThis.document ??= Object.assign(new EventTarget(), { hidden: false });
globalThis.addEventListener ??= () => {};
const { Host } = await import('../app/nearby/host.js');
const { gameMark } = await import('../app/nearby/bridge.js');
const { SelfhostBackend } = await import('../app/net/selfhost.js');
const { setSetting } = await import('../app/store.js');
const { Table, kit, think, fallbackBrain } = await import('../core/runtime.js');

const root = new URL('../packs/games/', import.meta.url);
const read = (url) => JSON.parse(readFileSync(url, 'utf8'));

async function openHost(id, extra = {}) {
  const manifest = read(new URL(`${id}/paket.json`, root)); const url = new URL(`${id}/game.js`, root).href;
  const game = (await import(url)).default(kit);
  const host = new Host({
    pack: { id, manifest, game, gameFile: url, brainFile: null }, version: '1.0.0', phrases: ['gut'],
    characters: [1, 2, 3].map((level) => ({ id: `ki${level}`, pack: 'x', name: { de: `KI ${level}`, en: `AI ${level}` }, level, games: ['*'], brainFile: null })),
    think: async ({ snapshot, seat, level, manifest: m }) => think(Table.restore(snapshot, { game, manifest: m }), seat, fallbackBrain, level),
    pace: 0, times: { aiDelay: 0, offline: 60 }, limits: { message: { size: 1e6, perMinute: 1e6 } }, log: (text) => assert.fail(text), ...extra,
  });
  let c = 0; const lines = [];
  /** Leitung im Speicher. cut() ist ein Funkloch: Beide Seiten merken es, keine sagt etwas. */
  const dial = () => {
    const nr = ++c; const line = { readyState: 0, bytes: 0, send: (d) => setImmediate(() => host.receive(nr, d)), close: () => line.cut() };
    line.cut = () => { if (line.readyState === 3) return; line.readyState = 3; host.closed(nr); line.onclose?.({ code: 1006 }); };
    host.open(nr, (d) => setImmediate(() => { if (line.readyState === 1) { line.bytes = Math.max(line.bytes, d.length); line.onmessage?.({ data: d }); } }), () => line.cut());
    setImmediate(() => { line.readyState = 1; line.onopen?.(); }); lines.push(line); return line;
  };
  return { host, dial, lines };
}
const sit = async (dial, name) => { setSetting('name', name); const b = new SelfhostBackend(async () => 'nearby:x', { nearby: true, dial }); await b.connect(); return b; };
const until = async (fn, what) => { for (let i = 0; i < 15000; i++) { if (fn()) return; await new Promise((r) => { setTimeout(r, 2); }); } assert.fail(`kommt nicht: ${what}`); };
/** Spielt für alle Menschen irgendetwas Erlaubtes. */
const robot = (b) => {
  b.on('game', (m) => {
    if (m.view.table.over) return;
    if (m.view.result) { b.ready(); return; }
    if (m.legal.length && m.view.turns.includes(m.seat)) b.act(m.seq, m.legal[Math.floor(Math.random() * m.legal.length)].id);
  });
};

test('Was auf dem Handy des Gastgebers läuft, braucht kein Node', () => {
  const seen = new Set(); const walk = (url) => {
    if (seen.has(url.href)) return; seen.add(url.href);
    const text = readFileSync(url, 'utf8'); for (const [, from] of text.matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)) { assert.ok(from.startsWith('.'), `${url.pathname} lädt ${from}`); walk(new URL(from, url)); }
    assert.doesNotMatch(text, /\b(process|Buffer|require)\b[.(]/, url.pathname);
  };
  for (const f of ['host-worker.js', 'think-worker.js']) walk(new URL(`../app/nearby/${f}`, import.meta.url));
  const gradle = readFileSync(new URL('../android/app/build.gradle', import.meta.url), 'utf8');
  for (const href of seen) { const [, name] = /\/(server\/[\w-]+\.js)$/.exec(href) || []; if (name) assert.ok(gradle.includes(`'${name}'`), `${name} fehlt in der App`); }
});

test('Jedes Spiel hat ein eigenes Funkzeichen', () => {
  const marks = readdirSync(root).map(gameMark); assert.equal(new Set(marks).size, marks.length);
  for (const m of marks) assert.ok(Number.isInteger(m) && m >= 0 && m < 65536);
});

for (const id of ['skat', 'doppelkopf', 'mau-mau', 'hearts', 'schwimmen', 'texas-holdem']) {
  test(`${id}: ganze Partie mit zwei Handys, ohne Uhr und ohne Wertung`, async () => {
    const { dial, lines } = await openHost(id); const anna = await sit(dial, 'Anna'); const ben = await sit(dial, 'Ben');
    assert.deepEqual(Object.keys(ben.games[0]), ['id', 'version']);   // das Spiel selbst hat jeder schon
    await anna.createLobby({ game: id, name: 'Tisch von Anna', listed: true, rounds: undefined });
    const { list } = await ben.request('lobbies.watch'); assert.equal(list.length, 1);
    await ben.joinLobby({ id: list[0].id }); assert.equal(anna.lobby.seats.filter((s) => s.kind === 'human').length, 2);
    let hidden = 0; let end = null;
    for (const [b, other] of [[anna, 'Ben'], [ben, 'Anna']]) { robot(b); b.on('game', (m) => { assert.equal(m.deadline, null); hidden += 1; assert.ok(!JSON.stringify(m).includes('"seed"'), other); }); }
    ben.on('match', (m) => { end = m; }); await anna.startLobby();
    await until(() => end, 'Partieende'); assert.equal(end.rating, null); assert.equal(end.unrated, null); assert.ok(hidden > 10);
    assert.ok(Math.max(...lines.map((l) => l.bytes)) < 64 * 1024, 'eine Nachricht ist zu groß für den Funk');
    // Revanche: zurück in den Warteraum, beide sitzen noch
    ben.rematch(); await until(() => anna.lobby.state === 'open', 'Revanche'); assert.equal(anna.lobby.seats.filter((s) => s.kind === 'human').length, 2);
    anna.dispose(); ben.dispose();
  });
}

test('Funkloch: Die KI übernimmt, danach geht es auf demselben Platz weiter', async () => {
  const { dial, lines } = await openHost('mau-mau'); const anna = await sit(dial, 'Anna'); const ben = await sit(dial, 'Ben');
  await anna.createLobby({ game: 'mau-mau', players: 2, listed: true, rounds: undefined }); await ben.joinLobby({ id: (await ben.request('lobbies.watch')).list[0].id });
  await anna.startLobby(); await until(() => ben.lastGame, 'erste Karten'); const seat = ben.lastGame.seat;
  lines.at(-1).cut(); assert.equal(ben.state, 'lost');
  await until(() => anna.lobby.seats[seat].away || anna.lobby.seats[seat].online, 'KI oder Rückkehr');
  await until(() => ben.state === 'online', 'neue Verbindung'); assert.equal(ben.lobby.id, anna.lobby.id); assert.equal(ben.lastGame.seat, seat);
  await until(() => anna.lobby.seats[seat].online && !anna.lobby.seats[seat].away, 'Platz zurück');
  anna.dispose(); ben.dispose();
});

test('Der Gastgeber schließt: Alle erfahren es, und niemand klopft weiter an', async () => {
  const { host, dial } = await openHost('mau-mau'); const anna = await sit(dial, 'Anna'); const ben = await sit(dial, 'Ben');
  await anna.createLobby({ game: 'mau-mau', players: 3, listed: true }); await ben.joinLobby({ id: (await ben.request('lobbies.watch')).list[0].id });
  let left = null; ben.on('lobbyLeft', (m) => { left = m; }); await anna.startLobby(); await until(() => ben.lastGame, 'Karten');
  host.end(); await until(() => left, 'Abschied'); assert.equal(left.reason, 'closed'); assert.equal(ben.lobby, null);
  anna.dispose(); ben.dispose(); assert.equal(ben.wanted, false);
});

test('Ein Tisch am selben Ort hinterlässt nichts im Gerätespeicher', async () => {
  const { read: get, write } = await import('../app/store.js'); write('tokens', { wss: 'x' }); write('seat', undefined);
  const { dial } = await openHost('mau-mau'); const anna = await sit(dial, 'Anna'); await anna.createLobby({ game: 'mau-mau', players: 2 });
  assert.deepEqual(get('tokens', {}), { wss: 'x' }); assert.equal(get('seat', null), null); anna.dispose();
});
