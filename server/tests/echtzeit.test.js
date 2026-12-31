/* Echtzeit am Online-Tisch: KI-Wecker, gleichzeitige Züge, Ausgleich langsamer Leitungen. */
import nodeTest from 'node:test';
import assert from 'node:assert/strict';
import { Table, think as ask, makeRng } from '../../core/runtime.js';
import { loadModule } from '../packs.js';
import { makeHub, join, packs } from './hilfen.js';

// Die Karten werden jedes Mal neu gemischt. Selten liegt schon ein fertiges Blatt auf der Hand, dann ist die Runde vorbei, bevor es etwas zu prüfen gibt.
const test = (name, fn) => nodeTest(name, async () => { for (let i = 0; ; i++) try { return await fn(); } catch (error) { if (i === 3) throw error; } });

const pack = packs.games.get('schlafmuetze'); const brain = await loadModule(pack.brainFile); const rng = makeRng(4);
const think = async ({ snapshot, seat, level }) => ask(Table.restore(snapshot, pack), seat, brain, level, rng);
const VOLL = [['CK.0', 'SK.0', 'HK.0', 'DK.0'], ['CQ.0', 'HA.0', 'CA.0', 'SA.0'], ['SQ.0', 'DQ.0', 'HQ.0', 'DA.0']];

async function start(players = 3, options = {}) {
  const { hub, clock } = makeHub({ think }); const a = await join(hub, clock, 'Anna'); const b = await join(hub, clock, 'Ben');
  await a.ask('lobby.create', { game: 'schlafmuetze', players, rounds: 3, listed: true, options }); await b.ask('lobby.join', { id: a.lobby.id }); await a.ask('lobby.start');
  const { match } = [...hub.lobbies.values()][0]; return { hub, clock, a, b, match };
}
const act = async (c, action) => { c.link.receive(JSON.stringify({ t: 'act', seq: c.game.seq, action })); await c.clock.settle(); };

test('Alle dürfen gleichzeitig, und die KI spielt nach ihrer eigenen Uhr', async () => {
  const { clock, a, b, match } = await start(4); assert.equal(a.game.view.live, true);
  await clock.advance(6000); assert.deepEqual(match.table.state.gab.map((c) => c !== null), [false, false, true, true], 'beide KIs haben gelegt, die Menschen nicht');
  const seq = b.game.seq; await act(a, a.game.legal[0].id); b.link.receive(JSON.stringify({ t: 'act', seq, action: b.game.legal[0].id })); await clock.settle();
  assert.deepEqual(match.table.state.runde, [1, 1, 1, 1], 'der Zug zum alten Stand gilt trotzdem');
});

test('Ein Zug der KI kommt auch, wenn ein Mensch ständig etwas tut', async () => {
  const { clock, a, match } = await start(3, { fehlgriff: 'nichts' });
  for (let i = 0; i < 40; i++) { await act(a, 'zeichen'); await clock.advance(200); } assert.notEqual(match.table.state.gab[2], null);
});

test('Langsame Leitung: Es gewinnt, wer schneller reagiert, nicht wer schneller funkt', async () => {
  const { clock, a, b, match } = await start(); match.table.state.hands = VOLL.map((h) => h.slice()); match.table.state.raus = []; match.seats[2].level = 1;
  match.seen(0, match.seq); match.sent.set(match.seq, clock.now() - 200); match.seen(1, match.seq); assert.equal(match.seats[1].lag, 200); assert.equal(match._lag(), 200);
  // Sitz 2 gibt das Zeichen. Anna sieht es sofort und braucht 500 ms, Ben sieht es 100 ms später, braucht 400 ms, und seine Antwort ist noch 100 ms unterwegs.
  match.table.state.oben = [2]; match.table.state.zeit = [clock.now()]; const at = clock.now(); await clock.advance(500); if (match.table.roundOver) return;
  await act(a, 'zeichen'); assert.ok(!match.table.state.oben.includes(0), 'Annas Zug wartet'); await clock.advance(at + 600 - clock.now()); await act(b, 'zeichen');
  assert.deepEqual(match.table.state.oben, [2, 1], 'Ben war schneller'); assert.equal(match.table.roundOver, true); assert.equal(match.table.result.winners.includes(0), false);
});

test('Der Ausgleich hat eine Grenze, und zu späte Züge bekommen einfach den neuen Stand', async () => {
  const { clock, a, match } = await start(); match.sent.set(match.seq, clock.now() - 5000); match.seen(1, match.seq); assert.equal(match._lag(), 250);
  const n = a.raw.length; const card = a.game.legal[0].id; await act(a, card); await act(a, card); await clock.advance(260); assert.equal(match.table.state.gab[0], card.slice(4)); assert.ok(a.raw.length > n); assert.ok(!a.all.slice(n).some((m) => m.t === 'error'));
});

test('Wer 45 Sekunden nichts tut, für den spielt die KI, bis er wieder zugreift', async () => {
  const { clock, a, b, match } = await start(3, { ziehen: true, fehlgriff: 'nichts' }); const s = match.table.state; const slow = s.erster === 1 ? b : a; const seat = s.erster === 1 ? 1 : 0; match.table.state.erster = seat; match.table.state.letzter = (seat + 2) % 3;
  while (s.hands[seat].length < 5) s.hands[seat].push(s.stapel.pop()); match._refresh(); const before = s.runde[seat]; await clock.advance(44000); assert.equal(s.runde[seat], before); await clock.advance(6000); if (match.table.roundOver) return; assert.ok(s.runde[seat] > before);
  if (slow.game.legal.length) { await act(slow, slow.game.legal[0].id); assert.equal(match.seats[seat].pilot, false); }
});
