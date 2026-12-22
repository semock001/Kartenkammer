/* Hub-Logik mit Speicher im RAM und vorspulbarer Uhr. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Client, join, makeHub, playOut, packs } from './hilfen.js';

const SEC = 1000;
const table = (hub, client) => hub.lobbies.get(client.lobby.id);

test('Anmelden, Token, falsche Eingaben', async () => {
  const { hub, clock } = makeHub();
  const c = new Client(hub, clock);
  assert.equal((await c.ask('lobby.quick', { game: 'skat' })).code, 'bad-request', 'erst hello');
  assert.equal((await c.ask('hello', { proto: 2, name: 'Anna' })).code, 'bad-request');
  assert.equal((await c.hello('Admin')).code, 'name-invalid');
  assert.equal((await c.hello('Anna', { country: 'XX' })).code, 'bad-request');
  const w = await c.hello('Anna');
  assert.equal(w.you.name, 'Anna');
  assert.equal(w.resume, null);
  assert.ok(w.token.length >= 40);
  assert.ok(w.games.some((g) => g.id === 'offiziersskat' && g.base === '/packs/games/offiziersskat/'));
  assert.ok(w.games.some((g) => g.id === 'hoechste' && g.base === '/packs/extra/hoechste/'));
  assert.ok(w.characters.length >= 3);
  assert.ok(!JSON.stringify(w).includes(process.cwd()), 'keine Ordnernamen des Servers');

  const again = await join(hub, clock, 'Anna B', { token: c.token });
  assert.equal(again.id, c.id);
  assert.equal(again.token, c.token);
  const stranger = await join(hub, clock, 'Eve', { token: 'x'.repeat(43) });
  assert.notEqual(stranger.id, c.id);
  assert.notEqual(stranger.token, 'x'.repeat(43));

  for (const bad of ['', '{', '[]', 'null', '7', '"x"', '{"t":5}', '{"t":"constructor"}', '{"t":"__proto__"}', '{"t":"hello","rid":"x"}', '{"t":"act"}', '{"t":"lobby.create","game":"skat","players":99}',
    '{"t":"lobby.create","game":"skat","options":[]}', '{"t":"lobby.create","game":"skat","rounds":7}', '{"t":"lobby.create","game":{}}', '{"t":"lobby.join"}', '{"t":"lobby.solo","game":"skat","bots":[1]}',
    '{"t":"lobby.solo","game":"skat","bots":[{"character":"gibts-nicht"}]}', '{"t":"board","game":"skat"}', '{"t":"report","chatId":[]}', '{"t":"lobby.create","game":"skat","password":{"a":1}}', `{"t":"x","y":"${'z'.repeat(17000)}"}`]) {
    const before = c.raw.length;
    c.link.receive(bad);
    await clock.advance(200);
    assert.equal(c.raw.length, before + 1, bad.slice(0, 60));
    const answer = c.all.at(-1);
    assert.equal(answer.t, 'error', bad.slice(0, 60));
    assert.ok(answer.text.de && answer.text.en);
    assert.notEqual(answer.code, 'server', bad.slice(0, 60));
  }
  assert.equal(hub.lobbies.size, 0);
});

test('Passwort-Lobby: falsches Passwort, Code ersetzt Passwort, nichts Geheimes für Außenstehende', async () => {
  const { hub, clock } = makeHub();
  const host = await join(hub, clock, 'Anna');
  const guest = await join(hub, clock, 'Ben', {}, 'ip2');
  const third = await join(hub, clock, 'Cem', {}, 'ip3');
  await third.ask('lobbies.watch');
  const { lobby } = await host.ask('lobby.create', { game: 'hoechste', players: 3, options: {}, rounds: 1, password: 'geheim-123', listed: true, name: 'Kaffeerunde' });
  assert.deepEqual([lobby.private, lobby.locked, lobby.freeText, lobby.hostId, lobby.name], [true, true, true, host.id, 'Kaffeerunde']);
  assert.match(lobby.code, /^[A-Z2-9]{6}$/);
  await clock.advance(600);
  const [info] = third.last('lobbies').list;
  assert.deepEqual([info.id, info.locked, info.humans, info.players, info.host.name], [lobby.id, true, 1, 3, 'Anna']);
  assert.ok(!('code' in info));

  assert.equal((await guest.ask('lobby.join', { id: lobby.id })).code, 'wrong-password');
  assert.equal((await guest.ask('lobby.join', { id: lobby.id, password: 'falsch' })).code, 'wrong-password');
  assert.equal((await guest.ask('lobby.join', { code: 'AAAAAA' })).code, 'not-found');
  assert.equal((await guest.ask('lobby.join', { id: lobby.id, password: 'geheim-123' })).lobby.seats[1].name, 'Ben');
  assert.equal((await third.ask('lobby.join', { code: ` ${lobby.code.slice(0, 3)}-${lobby.code.slice(3).toLowerCase()}` })).lobby.seats[2].name, 'Cem');
  const late = await join(hub, clock, 'Dora', {}, 'ip4');
  assert.equal((await late.ask('lobby.join', { code: lobby.code })).code, 'full');

  for (const c of [host, guest, third, late]) assert.ok(!c.raw.join('').includes('geheim-123'), 'Passwort taucht nirgends auf');
  assert.ok(!late.raw.join('').includes(lobby.code));
  for (const c of [guest, third, late]) assert.ok(!c.raw.join('').includes(host.token));

  // Passwort raten wird gebremst
  const codes = [];
  for (let i = 0; i < 8; i++) codes.push((await late.ask('lobby.join', { id: lobby.id, password: `rate${i}` })).code);
  assert.ok(codes.includes('rate'));
});

test('Nicht gelistete Lobby: nur mit Code; ID allein genügt nicht', async () => {
  const { hub, clock } = makeHub();
  const host = await join(hub, clock, 'Anna');
  const guest = await join(hub, clock, 'Ben');
  await guest.ask('lobbies.watch');
  const { lobby } = await host.ask('lobby.create', { game: 'hoechste', players: 2, listed: false });
  await clock.advance(1000);
  assert.deepEqual(guest.last('lobbies').list, []);
  assert.equal((await guest.ask('lobby.join', { id: lobby.id })).code, 'not-found');
  assert.equal((await guest.ask('lobby.join', { code: lobby.code })).t, 'lobby');
});

test('Gastgeber-Rechte, Rauswurf, Plätze, Gastgeber geht', async () => {
  const { hub, clock } = makeHub();
  const host = await join(hub, clock, 'Anna');
  const ben = await join(hub, clock, 'Ben');
  const cem = await join(hub, clock, 'Cem');
  const { lobby } = await host.ask('lobby.create', { game: 'hoechste', players: 4, listed: true });
  await ben.ask('lobby.join', { id: lobby.id });
  await cem.ask('lobby.join', { id: lobby.id });
  assert.equal((await ben.ask('lobby.start')).code, 'not-host');
  assert.equal((await host.ask('lobby.seat', { seat: 1, to: 'open' })).code, 'bad-request', 'da sitzt ein Mensch');
  const figure = packs.characters.values().next().value;
  const seated = await host.ask('lobby.seat', { seat: 3, to: 'ai', character: `${figure.pack}/${figure.id}`, level: 3 });
  assert.deepEqual(seated.lobby.seats[3], { kind: 'ai', character: figure.id, name: figure.name, level: 3 });
  assert.equal((await host.ask('lobby.seat', { seat: 9, to: 'open' })).code, 'bad-request');
  assert.equal((await host.ask('lobby.config', { players: 2 })).code, 'bad-request', 'zu viele Menschen');
  assert.equal((await host.ask('lobby.config', { password: 'neu' })).code, 'bad-request', 'öffentlich mit Gästen');
  const changed = await host.ask('lobby.config', { players: 5, rounds: 4, options: { tausch: true, quatsch: 1 } });
  assert.deepEqual([changed.lobby.players, changed.lobby.rounds, changed.lobby.options], [5, 4, { kaputt: false, tausch: true }]);

  await host.ask('lobby.kick', { playerId: cem.id });
  assert.equal(cem.last('lobby.left').reason, 'kicked');
  assert.equal((await cem.ask('lobby.join', { id: lobby.id })).code, 'not-found');
  assert.equal((await host.ask('lobby.leave')).reason, 'left');
  assert.equal(ben.lobby.hostId, ben.id, 'Ben ist jetzt Gastgeber');
  await ben.ask('lobby.leave');
  assert.equal(hub.lobbies.size, 0);
  assert.equal((await ben.ask('chat', { phrase: 'hallo' })).code, 'not-seated');
});

test('Chat: Freitext nur privat, fertige Sätze überall, Grenze und Meldung', async () => {
  const { hub, clock, store } = makeHub();
  const a = await join(hub, clock, 'Anna');
  const b = await join(hub, clock, 'Ben');
  await a.ask('lobby.create', { game: 'hoechste', players: 2, listed: true });
  await b.ask('lobby.join', { id: a.lobby.id });
  assert.equal(a.lobby.freeText, false);
  assert.equal((await a.ask('chat', { text: 'Hallo' })).code, 'phrases-only');
  assert.equal((await a.ask('chat', { phrase: 'gibts-nicht' })).code, 'not-found');
  await a.ask('chat', { phrase: 'hallo' });
  await a.ask('chat', { phrase: 'hoch' }); // Satz des Spiels
  assert.deepEqual([b.last('chat').phrase, b.last('chat').from], ['hoch', { id: a.id, name: 'Anna', seat: 0 }]);
  assert.ok(!b.raw.some((r) => r.includes('Hallo"')));

  await a.ask('lobby.leave');
  await a.ask('lobby.create', { game: 'hoechste', players: 2, listed: false });
  await b.ask('lobby.join', { code: a.lobby.code });
  await clock.advance(11 * SEC);
  assert.equal((await a.ask('chat', { text: 'x'.repeat(201) })).code, 'bad-request');
  await a.ask('chat', { text: ' böse\u202E Worte ' });
  assert.equal(b.last('chat').text, 'böse Worte');
  for (let i = 0; i < 4; i++) assert.equal((await a.ask('chat', { text: `Nr. ${i}` })).t, 'chat');
  assert.equal((await a.ask('chat', { text: 'zu viel' })).code, 'rate');
  await clock.advance(10 * SEC);
  assert.equal((await a.ask('chat', { text: 'geht wieder' })).t, 'chat');

  const { id } = b.all.find((m) => m.text === 'böse Worte');
  assert.equal((await a.ask('report', { chatId: id })).code, 'not-found', 'eigene Nachricht');
  assert.equal((await b.ask('report', { chatId: id, reason: 'Beleidigung' })).t, 'ok');
  const [report] = await store.reports();
  assert.deepEqual([report.text, report.offenderName, report.reason], ['böse Worte', 'Anna', 'Beleidigung']);
});

/** Karten, die ein Sitz im Testspiel nicht sehen darf: fremde Hände. */
const secrets = (match, seat) => match.table.state.hands.flatMap((h, i) => (i === seat ? [] : h));

test('Partie zu zweit bis zum Ende: keine fremden Karten, Wertung, Bestenlisten', async () => {
  const { hub, clock } = makeHub();
  const a = await join(hub, clock, 'Anna', { country: 'DE' });
  const b = await join(hub, clock, 'Ben', { country: 'AT' });
  await a.ask('lobby.create', { game: 'hoechste', players: 3, rounds: 2, listed: true });
  await b.ask('lobby.join', { id: a.lobby.id });
  const live = table(hub, a);
  let checked = 0;
  for (const [seat, c] of [a, b].entries()) {
    c.onSend = (raw) => {
      if (!live.match?.table?.state.hands || !raw.startsWith('{"t":"game"')) return;
      for (const card of secrets(live.match, seat)) assert.ok(!raw.includes(card), `Sitz ${seat} sieht ${card}`);
      checked += 1;
    };
  }
  await a.ask('lobby.start');
  assert.equal(a.lobby.state, 'playing');
  assert.equal(a.lobby.seats[2].kind, 'ai');
  assert.equal(a.game.events[0].type, 'deal', 'auch die erste Runde meldet das Geben');
  assert.equal((await b.ask('lobby.join', { id: a.lobby.id })).t, 'lobby', 'schon am Tisch');
  assert.equal((await b.ask('lobby.create', { game: 'hoechste' })).code, 'already-playing');
  assert.equal((await a.ask('act', { seq: a.game.seq, action: 'play:XX.0' })).code, 'illegal');
  assert.equal((await a.ask('act', { seq: 0, action: 'play:XX.0' })).code, 'stale');

  await playOut(clock, [a, b]);
  assert.ok(checked > 20);
  const m = a.last('match');
  assert.equal(m.totals.reduce((x, y) => x + y), 6);
  assert.equal(m.placement.length, 3);
  assert.equal(m.unrated, null);
  assert.deepEqual(m.rating.map((r) => [r.seat, r.before]), [[0, 1000], [1, 1000]]);
  assert.deepEqual(b.last('match'), { ...m });
  assert.equal(a.lobby.state, 'done');

  const world = await a.ask('board', { game: 'hoechste', mode: 'online', scope: 'world', period: 'all' });
  assert.equal(world.total, 2);
  assert.equal(world.you.name, 'Anna');
  assert.equal(world.you.rating, m.rating[0].after);
  assert.equal((await a.ask('board', { game: 'hoechste', mode: 'online', scope: 'country', period: 'month' })).rows.map((r) => r.name).join(), 'Anna');
  assert.equal((await a.ask('board', { game: 'hoechste', mode: 'online', scope: 'country', country: 'AT', period: 'all' })).rows.map((r) => r.name).join(), 'Ben');
  assert.equal((await a.ask('board', { game: 'hoechste', mode: 'solo', scope: 'world', period: 'all' })).total, 0);
  await clock.advance(17 * 86400 * SEC); // 1. Februar
  const c = await join(hub, clock, 'Cem', { country: 'DE' });
  assert.equal((await c.ask('board', { game: 'hoechste', mode: 'online', scope: 'world', period: 'month' })).total, 0, 'neuer Monat');
  assert.equal((await c.ask('board', { game: 'hoechste', mode: 'online', scope: 'world', period: 'all' })).total, 2);
});

test('Tempo: allein gegen KI frei wählbar, zu mehreren gilt für alle dasselbe', async () => {
  const { hub, clock } = makeHub(); const a = await join(hub, clock, 'Anna'); const b = await join(hub, clock, 'Ben');
  assert.equal((await a.ask('pace', { value: 0 })).code, 'bad-request'); assert.equal((await a.ask('pace', { value: 'x' })).code, 'bad-request'); assert.equal((await a.ask('pace', { value: 0.25 })).t, 'ok');
  await a.ask('lobby.solo', { game: 'schnapsen', players: 2 }); const solo = [...hub.lobbies.values()][0]; const base = hub.pace; assert.equal(solo.match.pace, base * 0.25); await a.ask('pace', { value: 4 }); assert.equal(solo.match.pace, base * 4); await a.ask('lobby.leave');
  await a.ask('lobby.create', { game: 'schnapsen', players: 2 }); const lobby = [...hub.lobbies.values()].at(-1); await b.ask('lobby.join', { id: lobby.id }); await a.ask('lobby.start'); assert.equal(lobby.match.pace, base); await a.ask('pace', { value: 2 }); assert.equal(lobby.match.pace, base);
});

test('Spielhilfe: jeder selbst oder eine Stufe für alle, Fehlgriffe zählen, ein Foul sehen alle', async () => {
  const { hub, clock } = makeHub(); const a = await join(hub, clock, 'Anna'); const b = await join(hub, clock, 'Ben');
  assert.equal((await a.ask('help', { value: 'quatsch' })).code, 'bad-request'); assert.equal((await a.ask('help', { value: 'aus' })).t, 'ok');
  assert.equal((await a.ask('lobby.create', { game: 'schnapsen', players: 2, help: 'x' })).code, 'bad-request');
  const { lobby: open } = await a.ask('lobby.create', { game: 'schnapsen', players: 2, options: { ziel: 3 } }); assert.equal(open.help, 'frei');
  const seen = await b.ask('lobbies.watch', {}); const list = (seen.list || b.last?.list || hub._list()); assert.deepEqual(list[0].options, { ziel: 3 }, 'die Liste nennt nur, was abweicht'); assert.equal(list[0].help, 'frei');
  // weiter mit Offiziersskat: Dort muss man vom ersten Stich an bedienen, der Test hängt also nicht am Kartenglück
  await a.ask('lobby.leave'); const { lobby: next } = await a.ask('lobby.create', { game: 'offiziersskat', players: 2 }); await b.ask('lobby.join', { id: next.id }); await a.ask('lobby.start'); const lobby = [...hub.lobbies.values()].at(-1); const { match } = lobby; assert.deepEqual(match.table.help, ['aus', 'aktiv'], 'jeder hat seine eigene');
  // bis Anna etwas Unerlaubtes versuchen kann
  const people = [a, b]; for (let i = 0; i < 160 && !match.table.tries(0).some((x) => x.id[0] === '?'); i++) { await clock.advance(3000); if (match.table.roundOver) { await a.ask('ready'); await b.ask('ready'); continue; } const s = match.table.turns()[0]; const g = s === undefined || match.table.auto() ? null : people[s].game; if (!g?.legal.length) continue; await people[s].ask('act', { seq: g.seq, action: (g.legal.find((x) => x.card) || g.legal[0]).id }); }
  const wrong = match.table.tries(0).find((x) => x.id[0] === '?');
  assert.ok(wrong, 'irgendwann muss Anna bedienen'); {
    const { seq } = a.game; const r = await a.ask('try', { seq, id: wrong.id }); assert.equal(r.t, 'game'); assert.equal(r.events[0].type, 'fail'); assert.equal(r.view.table.help.fails[0], 1); assert.equal(r.seq, seq, 'der Stand bleibt derselbe');
    assert.equal(match.table.view(1).table.help.fails[0], null); assert.equal((await b.ask('try', { seq, id: wrong.id })).code, 'illegal');
    await a.ask('help', { value: 'faul' }); const f = await a.ask('try', { seq: a.game.seq, id: wrong.id }); assert.equal(f.events[0].type, 'foul'); assert.ok(f.view.result, 'die Runde ist verloren'); assert.equal(b.game.events[0].type, 'foul'); assert.equal(b.game.view.table.help.fails[0], 2);
  }
});

test('Spielhilfe für alle: Der Tisch gibt die Stufe vor, der Gastgeber ändert sie vor dem Start', async () => {
  const { hub, clock } = makeHub(); const a = await join(hub, clock, 'Anna'); const b = await join(hub, clock, 'Ben'); await a.ask('help', { value: 'aktiv' });
  const { lobby } = await a.ask('lobby.create', { game: 'schnapsen', players: 2, help: 'aus' }); assert.equal(lobby.help, 'aus'); await b.ask('lobby.join', { id: lobby.id });
  assert.equal((await b.ask('lobby.config', { help: 'aktiv' })).t, 'error'); assert.equal((await a.ask('lobby.config', { help: 'faul' })).lobby.help, 'faul'); await a.ask('lobby.start'); const { match } = [...hub.lobbies.values()].at(-1);
  assert.deepEqual(match.table.help, ['faul', 'faul']); await a.ask('help', { value: 'aktiv' }); assert.deepEqual(match.table.help, ['faul', 'faul'], 'eigene Wünsche zählen hier nicht');
});

test('Eine selbst gewählte Spielnummer gilt nicht für gewertete Partien', async () => {
  const { hub, clock } = makeHub(); const c = await join(hub, clock, 'Anna');
  const { lobby } = await c.ask('lobby.solo', { game: 'freecell', players: 1, options: { zellen: 3, nummer: 617 } });
  assert.deepEqual([lobby.options.zellen, lobby.options.nummer], [3, 0]); assert.ok(!c.game.view.facts.some((f) => f.value === '617'));
});

for (const game of ['solitaer', 'freecell', 'pyramide']) test(`Patiencen (${game}): allein gewertet, geordnet nach der besten Partie, ohne Lobby`, async () => {
  const { hub, clock } = makeHub();
  const best = {};
  for (const [name, tries] of [['Anna', 2], ['Ben', 1]]) {
    const c = await join(hub, clock, name, {}, name);
    assert.equal((await c.ask('lobby.create', { game })).code, 'bad-request');
    assert.equal((await c.ask('lobby.quick', { game })).code, 'bad-request');
    for (let k = 0; k < tries; k++) {
      assert.equal((await c.ask('lobby.solo', { game, players: 1, options: game === 'freecell' ? {} : { loesbar: false } })).lobby?.state, 'playing', name);
      for (let i = 0; i < 40; i++) {   // Züge, die Punkte bringen können, zuerst
        const g = c.game;
        const move = g.legal.find((a) => a.card && a.zone) || g.legal.find((a) => a.id === 'geben');
        if (!move) break;
        await c.ask('act', { seq: g.seq, action: move.id });
        await clock.advance(game === 'freecell' ? 1500 : 50);   // FreeCell legt sichere Karten von selbst nach
      }
      await c.ask('act', { seq: c.game.seq, action: 'aufgeben' });
      await clock.advance(5000);
      const { totals, unrated } = c.last('match');
      assert.equal(unrated, null);
      best[name] = Math.max(best[name] ?? -1, totals[0]);
      if (k + 1 < tries) await c.ask('lobby.leave');
    }
  }
  const c = await join(hub, clock, 'Cem');
  const { rows } = await c.ask('board', { game, mode: 'solo', scope: 'world', period: 'all' });
  const want = Object.entries(best).sort((a, b) => b[1] - a[1]);
  assert.deepEqual(rows.map((r) => [r.best, r.wins]), want.map(([, points]) => [points, 0]));
  assert.equal(rows.find((r) => r.name === 'Anna').games, 2);
  const alone = await c.ask('lobby.solo', { game: 'blackjack', players: 1 });
  assert.equal(alone.code, 'bad-request', 'ohne Mitspieler gibt es bei Blackjack nichts zu werten');
});

test('Revanche, und höchstens zwölf gewertete Partien am Tag mit denselben Leuten', async () => {
  const { hub, clock } = makeHub();
  const a = await join(hub, clock, 'Anna');
  const b = await join(hub, clock, 'Ben');
  await a.ask('lobby.create', { game: 'hoechste', players: 2, rounds: 1, listed: false });
  await b.ask('lobby.join', { code: a.lobby.code });
  const rated = [];
  for (let i = 0; i < 13; i++) {
    await a.ask('lobby.start');
    await playOut(clock, [a, b]);
    rated.push(a.last('match').unrated?.code ?? 'zählt');
    await b.ask('rematch');
    assert.equal(a.lobby.state, 'open');
    assert.deepEqual(a.lobby.seats.map((s) => s.ready), [false, true]);
    await a.ask('rematch');
  }
  assert.deepEqual(rated, [...new Array(12).fill('zählt'), 'daily-limit']);
});

test('Zeitlimit: KI zieht nach 45 s, übernimmt nach zwei verpassten Zügen, bis der Mensch zurück ist', async () => {
  const { hub, clock } = makeHub();
  const a = await join(hub, clock, 'Anna');
  const b = await join(hub, clock, 'Ben');
  await a.ask('lobby.create', { game: 'hoechste', players: 2, rounds: 4, listed: true });
  await b.ask('lobby.join', { id: a.lobby.id });
  await a.ask('lobby.start');
  const { match } = table(hub, a);
  const byTurn = () => [a, b][match.table.turns()[0]];
  const sleeper = byTurn();
  const other = sleeper === a ? b : a;
  const seat = sleeper.game.seat;
  assert.equal(sleeper.game.deadline, clock.now() + 45 * SEC);
  assert.equal(other.game.deadline, sleeper.game.deadline);
  await clock.advance(44 * SEC);
  assert.equal(match.table.moves, 0);
  await clock.advance(3 * SEC);
  assert.equal(match.table.moves, 1, 'die KI hat gezogen');
  assert.equal(a.lobby.seats[seat].away, false);
  while (!match.seats[seat].away) {
    if (other.game.legal.length) await other.ask('act', { seq: other.game.seq, action: other.game.legal[0].id });
    await clock.advance(2 * SEC);
    if (match.table.turns()[0] === seat) await clock.advance(46 * SEC);
  }
  assert.equal(a.lobby.seats[seat].away, true);
  await sleeper.ask('ready');
  assert.equal(a.lobby.seats[seat].away, false);

  // Ständiges „bereit“ verschafft keine neue Bedenkzeit
  for (let i = 0; i < 60 && match.table.turns()[0] !== seat; i++) {
    if (other.game.legal.length) await other.ask('act', { seq: other.game.seq, action: other.game.legal[0].id });
    if (match.table.roundOver) { await a.ask('ready'); await b.ask('ready'); }
    await clock.advance(1200);
  }
  match.seats[seat].away = true;
  await sleeper.ask('ready');
  assert.equal(match.seats[seat].pilot, true);
});

test('Hin und her: ein Sitz kann den Tisch nicht endlos aufhalten; mehrere Sitze gleichzeitig am Zug', async () => {
  const { hub, clock } = makeHub({ think: async () => 'ok' });
  const a = await join(hub, clock, 'Anna');
  const b = await join(hub, clock, 'Ben');
  await a.ask('lobby.create', { game: 'hoechste', players: 3, rounds: 1, listed: true, options: { tausch: true } });
  await b.ask('lobby.join', { id: a.lobby.id });
  await a.ask('lobby.start');
  const { match } = table(hub, a);
  await clock.advance(1 * SEC);
  assert.deepEqual(match.table.turns(), [0, 1], 'die KI hat schon bestätigt');
  await b.ask('act', { seq: b.game.seq, action: 'ok' });
  const start = clock.now();
  for (let i = 0; i < 40 && match.table.state.waiting.length; i++) {
    if (!match.seats[0].pilot) await a.ask('act', { seq: a.game.seq, action: 'toggle' });
    await clock.advance(10 * SEC);
  }
  assert.ok(clock.now() - start <= 200 * SEC, 'nach drei Minuten ist Schluss');
});

test('Verbindung weg und wieder da, mitten in der Partie', async () => {
  const { hub, clock } = makeHub();
  const a = await join(hub, clock, 'Anna');
  const b = await join(hub, clock, 'Ben');
  await a.ask('lobby.create', { game: 'hoechste', players: 2, rounds: 4, listed: true });
  await b.ask('lobby.join', { id: a.lobby.id });
  await a.ask('lobby.start');
  const { match } = table(hub, a);
  b.drop();
  await clock.settle();
  assert.equal(a.lobby.seats[1].online, false);
  await clock.advance(61 * SEC);
  assert.equal(a.lobby.seats[1].away, true);
  const back = await join(hub, clock, 'Ben', { token: b.token });
  assert.equal(back.last('welcome').resume, a.lobby.id);
  assert.deepEqual(back.all.map((m) => m.t).slice(0, 3), ['welcome', 'lobby', 'game']);
  assert.equal(back.game.seat, 1);
  assert.equal(back.game.seq, match.seq);
  assert.equal(a.lobby.seats[1].online, true);
  assert.equal(a.lobby.seats[1].away, false);

  // Beide weg: Der Tisch ruht, statt ohne sie weiterzuspielen
  a.drop(); back.drop();
  await clock.settle();
  const { moves } = match.table;
  await clock.advance(10 * 60 * SEC);
  assert.equal(match.table.moves, moves);
  const a2 = await join(hub, clock, 'Anna', { token: a.token });
  assert.equal(a2.game.seq >= 1, true);
  assert.equal(match.paused, false);
  a2.drop();
  await clock.advance(16 * 60 * SEC);
  assert.equal(hub.lobbies.size, 0, 'nach 15 Minuten aufgeräumt');
  assert.equal(hub.players.size, 0);
  const a3 = await join(hub, clock, 'Anna', { token: a.token });
  assert.equal(a3.last('welcome').resume, null);
  assert.equal((await a3.ask('board', { game: 'hoechste', mode: 'online', scope: 'world', period: 'all' })).total, 0, 'von allen verlassen zählt nicht');
});

test('Wer geht, wird Letzter; die anderen spielen gegen eine KI zu Ende', async () => {
  const { hub, clock } = makeHub();
  const a = await join(hub, clock, 'Anna');
  const b = await join(hub, clock, 'Ben');
  await a.ask('lobby.create', { game: 'hoechste', players: 2, rounds: 2, listed: true });
  await b.ask('lobby.join', { id: a.lobby.id });
  await a.ask('lobby.start');
  await b.ask('lobby.leave');
  assert.equal(b.last('lobby.left').reason, 'left');
  assert.equal(a.lobby.seats[1].kind, 'ai');
  assert.equal(a.game.deadline, null, 'niemand wartet mehr auf Anna');
  await playOut(clock, [a]);
  const m = a.last('match');
  assert.deepEqual(m.placement, [1, 2]);
  assert.deepEqual(m.rating.map((r) => r.after), [1012, 988]);
  const again = await a.ask('rematch');
  assert.equal(again.lobby.seats[1].kind, 'open', 'der übernommene Platz ist wieder frei');
});

test('Überwiegend von der KI gespielt gilt als verlassen', async () => {
  const { hub, clock } = makeHub();
  const a = await join(hub, clock, 'Anna');
  const b = await join(hub, clock, 'Ben');
  await a.ask('lobby.create', { game: 'hoechste', players: 2, rounds: 2, listed: true });
  await b.ask('lobby.join', { id: a.lobby.id });
  await a.ask('lobby.start');
  b.drop();
  await clock.advance(61 * SEC);
  await playOut(clock, [a]);
  assert.deepEqual(a.last('match').placement, [1, 2]);
  assert.equal(a.last('match').rating.length, 2);
});

test('Solo: Modus solo, keine Zeitgrenze, Abbruch nach dem ersten Zug zählt als verloren', async () => {
  const { hub, clock } = makeHub();
  const a = await join(hub, clock, 'Anna');
  const start = await a.ask('lobby.solo', { game: 'hoechste', players: 3, rounds: 1, bots: [{ level: 1 }, { level: 3 }] });
  assert.equal(start.lobby.state, 'playing');
  assert.deepEqual(start.lobby.seats.map((s) => s.level), [undefined, 1, 3]);
  assert.equal(start.lobby.private, true);
  await clock.advance(20 * 60 * SEC);
  assert.equal(a.lobby.state, 'playing');
  assert.equal(a.game.deadline, null);
  assert.equal(hub.lobbies.size, 1);
  await playOut(clock, [a]);
  const board = () => a.ask('board', { game: 'hoechste', mode: 'solo', scope: 'world', period: 'all' });
  assert.equal((await board()).rows[0].games, 1);

  await a.ask('lobby.solo', { game: 'hoechste', players: 2, rounds: 1 });
  await a.ask('lobby.leave');
  assert.equal((await board()).rows[0].games, 1, 'ohne eigenen Zug zählt nichts');
  const before = (await board()).rows[0].rating;
  await a.ask('lobby.solo', { game: 'hoechste', players: 2, rounds: 1 });
  while (!a.game.legal.length) await clock.advance(1 * SEC);
  await a.ask('act', { seq: a.game.seq, action: a.game.legal[0].id });
  await a.ask('lobby.leave');
  const after = (await board()).rows[0];
  assert.equal(after.games, 2);
  assert.ok(after.rating < before);

  // Allein in einer normalen Lobby ist ebenfalls solo
  await a.ask('lobby.create', { game: 'hoechste', players: 2, rounds: 1, listed: true });
  await a.ask('lobby.start');
  await playOut(clock, [a]);
  assert.equal((await board()).rows[0].games, 3);
  assert.equal((await a.ask('board', { game: 'hoechste', mode: 'online', scope: 'world', period: 'all' })).total, 0);
});

test('Schnellpartie: beitreten statt neu eröffnen, startet von selbst', async () => {
  const { hub, clock } = makeHub();
  const a = await join(hub, clock, 'Anna');
  const b = await join(hub, clock, 'Ben');
  await a.ask('lobby.quick', { game: 'offiziersskat' });
  assert.equal(a.lobby.players, 2);
  await b.ask('lobby.quick', { game: 'offiziersskat' });
  assert.equal(b.lobby.id, a.lobby.id);
  assert.equal(a.lobby.startsAt, clock.now() + 8 * SEC);
  await b.ask('lobby.leave');
  assert.equal(a.lobby.startsAt, null);
  await b.ask('lobby.quick', { game: 'offiziersskat' });
  await clock.advance(9 * SEC);
  assert.equal(a.lobby.state, 'playing');
});

test('Ein Fehler im Spielpaket beendet nur diese Partie', async () => {
  const { hub, clock, logs } = makeHub();
  const a = await join(hub, clock, 'Anna');
  await a.ask('lobby.create', { game: 'hoechste', players: 2, options: { kaputt: true }, listed: true });
  await a.ask('lobby.start');
  for (let i = 0; i < 12 && a.lobby.state === 'playing'; i++) {
    if (a.game.legal.length) await a.ask('act', { seq: a.game.seq, action: a.game.legal[0].id });
    await clock.advance(1 * SEC);
  }
  assert.equal(a.last('error').code, 'server');
  assert.equal(a.lobby.state, 'open');
  assert.ok(logs.some((l) => l.includes('absichtlich kaputt')));
  assert.equal((await a.ask('lobby.config', { options: { kaputt: false } })).lobby.options.kaputt, false);
});

test('Vergessen löscht alles, Lobbys räumen sich auf, Raten werden begrenzt', async () => {
  const { hub, clock, store } = makeHub();
  const a = await join(hub, clock, 'Anna');
  await a.ask('lobby.solo', { game: 'hoechste', players: 2, rounds: 1 });
  await playOut(clock, [a]);
  assert.equal((await a.ask('forget')).t, 'forgotten');
  assert.equal(store.players.size, 0);
  assert.equal(hub.lobbies.size, 0);
  assert.equal((await a.ask('lobby.quick', { game: 'skat' })).code, 'bad-request');
  await a.hello('Anna neu');

  await a.ask('lobby.create', { game: 'skat', listed: true });
  await clock.advance(31 * 60 * SEC);
  assert.equal(a.last('lobby.left').reason, 'closed');

  const codes = [];
  for (let i = 0; i < 10; i++) codes.push((await a.ask('lobby.create', { game: 'skat', listed: true }))?.code ?? 'ok');
  assert.ok(codes.includes('rate') && codes[0] === 'ok');
  assert.equal(hub.lobbies.size, 1, 'je Spieler nur ein Tisch');
  a.drop();
  await clock.advance(61 * SEC);
  assert.equal(hub.lobbies.size, 0, 'Gastgeber offline');

  const flood = await join(hub, clock, 'Flut', {}, 'ip9');
  for (let i = 0; i < 500; i++) flood.link.receive('{"t":"lobbies.unwatch"}');
  await clock.settle();
  assert.equal(flood.last('error').code, 'rate');
  assert.equal(flood.closed, 1008, 'wer gar nicht aufhört, fliegt raus');
});

test('Vier Verbindungen je Spieler, alle bekommen den Stand', async () => {
  const { hub, clock } = makeHub();
  const one = await join(hub, clock, 'Anna');
  const more = [];
  for (let i = 0; i < 4; i++) more.push(await join(hub, clock, 'Anna', { token: one.token }));
  assert.equal(one.closed, 4000);
  assert.equal(hub.info().online, 1);
  await more[0].ask('lobby.create', { game: 'hoechste', players: 2 });
  assert.equal(more[3].lobby.id, more[0].lobby.id);
  more[0].drop();
  await clock.advance(120 * SEC);
  assert.equal(hub.lobbies.size, 1, 'eine Verbindung genügt');
});
