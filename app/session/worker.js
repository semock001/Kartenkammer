/*
 * Spielt eine lokale Partie im Hintergrund. Ohne eigene Importe, damit dieselbe
 * Datei auch in der abgeschotteten Umgebung für fremde Pakete läuft.
 */
let rt; let game; let manifest; let runner; let me = 0;
const brains = {};

const send = (msg) => self.postMessage(msg);
const load = async (url) => (await import(url)).default(rt.kit);

function update({ events }) {
  const table = runner.table;
  send({ t: 'game', seat: me, view: table.view(me), legal: table.auto() ? [] : table.legal(me), events, snapshot: table.snapshot() });
}
function brainFor(seat) { return brains[seat.pack] || brains.house || rt.fallbackBrain; }

function begin(table, seats, pace, first) {
  runner?.stop();
  me = seats.findIndex((s) => s.kind === 'human');
  runner = new rt.Runner({ table, pace, seats: seats.map((s) => (s.kind === 'human' ? { kind: 'human' } : { kind: 'ai', level: s.level, brain: brainFor(s), delay: 650 })), onUpdate: update });
  runner.start(first);
}

const handlers = {
  async boot(m) {
    rt = await import(m.runtime);
    manifest = m.manifest;
    game = await load(m.game);
    if (m.ai) brains.house = await load(m.ai);
    for (const [id, url] of Object.entries(m.brains || {})) { try { brains[id] = await load(url); } catch (e) { send({ t: 'warn', text: `KI ${id}: ${e.message}` }); } }
    send({ t: 'ready' });
  },
  new(m) {
    const table = new rt.Table({ game, manifest, players: m.seats.length, options: m.options, rounds: m.rounds, seed: m.seed });
    begin(table, m.seats, m.pace, table.opening);
  },
  restore(m) { begin(rt.Table.restore(m.snapshot, { game, manifest }), m.seats, m.pace, []); },
  act(m) { try { runner.act(me, m.action); } catch (e) { if (e instanceof rt.RuleError) send({ t: 'reject', reason: e.message }); else throw e; } },
  next() { try { runner.nextRound(); } catch { /* schon weiter */ } },
  pace(m) { runner?.setPace(m.pace); },
  hint() {
    const table = runner.table; const legal = table.auto() ? [] : table.legal(me);
    if (!legal.length || !table.turns().includes(me)) return send({ t: 'hint', action: null });
    const action = rt.think(table, me, brains.house || rt.fallbackBrain, 3);
    return send({ t: 'hint', action, why: game.explain?.(table.state, me, action) || null });
  },
  stop() { runner?.stop(); },
};

self.onmessage = async ({ data }) => {
  try { await handlers[data.t]?.(data); } catch (error) { send({ t: 'crash', text: String(error?.message || error) }); }
};
