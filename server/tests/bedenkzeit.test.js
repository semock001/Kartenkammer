/* Bedenkzeit aus einer Hausregel: Der Tisch zieht nach Ablauf selbst, so wie das Spiel es sagt. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHub, join } from './hilfen.js';

const act = async (c, action) => { c.link.receive(JSON.stringify({ t: 'act', seq: c.game.seq, action })); await c.clock.settle(); };
async function start(options, humans = 2, players = 2) {
  const { hub, clock } = makeHub(); const people = [await join(hub, clock, 'Anna')]; await people[0].ask('lobby.create', { game: 'texas-holdem', players, rounds: 1, listed: true, options });
  for (let i = 1; i < humans; i++) { const c = await join(hub, clock, `Ben${i}`); await c.ask('lobby.join', { id: people[0].lobby.id }); people.push(c); }
  await people[0].ask('lobby.start'); const { match } = [...hub.lobbies.values()][0]; return { clock, people, match };
}

test('Nach Ablauf steigt aus, wer etwas zahlen müsste, und sonst wird geschoben', async () => {
  const { clock, people, match } = await start({ zeit: 15 }); const s = () => match.table.state; const seat = s().turn; const me = people[seat];
  assert.equal(me.game.span, 15000); assert.equal(me.game.deadline, clock.now() + 15000); assert.equal(people[1 - seat].game.span, 15000, 'der andere sieht dieselbe Uhr'); await act(me, 'mit'); assert.equal(s().turn, 1 - seat); assert.equal(people[1 - seat].game.deadline, clock.now() + 15000, 'neuer Zug, neue Zeit');
  await clock.advance(14000); assert.equal(s().street, 0); await clock.advance(1600); assert.equal(s().folded.some(Boolean), false, 'der Big Blind schiebt'); await clock.advance(1000); assert.equal(s().street, 1); assert.equal(match.seats[1 - seat].away, false);
  await act(people[s().turn], `rauf:${s().big}`); const next = s().turn; await clock.advance(15600); assert.equal(s().folded[next], true, 'vor einem Einsatz heißt es aussteigen');
});

test('Ohne Hausregel bleibt es bei 45 Sekunden, und wer dreimal nichts tut, für den spielt die KI', async () => {
  const { clock, people, match } = await start({}); const seat = match.table.state.turn; assert.equal(people[seat].game.span, undefined); assert.equal(people[seat].game.deadline, clock.now() + 45000);
  const b = await start({ zeit: 15 }); for (let i = 0; i < 40 && !b.match.seats.some((s) => s.away); i++) await b.clock.advance(5000); assert.ok(b.match.seats.some((s) => s.away));
});

test('Auch mit nur einem Menschen am Tisch läuft die Bedenkzeit', async () => {
  const { clock, people, match } = await start({ zeit: 30 }, 1, 3); const [me] = people; for (let i = 0; i < 40 && !(me.game.view.turns.includes(0) && me.game.view.phase === 'setzen'); i++) { if (me.game.legal.length) await act(me, me.game.legal[0].id); await clock.advance(1000); }
  assert.ok(me.game.view.turns.includes(0)); assert.equal(me.game.span, 30000); const n = match.seq; await clock.advance(31000); assert.ok(match.seq > n); assert.ok(match.table.state.folded[0] || match.table.state.acted[0] !== null || match.table.state.street > 0);
});
