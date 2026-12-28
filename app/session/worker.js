/*
 * Spielt eine lokale Partie im Hintergrund. Ohne eigene Importe, damit dieselbe
 * Datei auch in der abgeschotteten Umgebung für fremde Pakete läuft.
 */
let rt; let game; let manifest; let runner; let tutor; let me = 0; let tipped = null;
const brains = {};

const send = (msg) => self.postMessage(msg);
const load = async (url) => rt.wake((await import(url)).default);

function update({ events }) {
  const table = runner.table; const due = runner.deadline(me);
  send({ t: 'game', seat: me, ...(due ? { deadline: due.at, span: due.ms } : {}), view: table.view(me), legal: table.auto() ? [] : table.legal(me), events, snapshot: table.snapshot(), busy: !table.roundOver && (!!table.auto() || !table.turns().includes(me)) });
}
/** Lernpartie: Gespielt wird nach Drehbuch. Antippen kann man alles Erlaubte, weiter geht es nur mit dem gemeinten Zug. */
function teach({ events }) {
  const { table } = tutor; const lesson = tutor.view(); const mine = !table.auto() && !table.roundOver && (lesson.kind === 'do' || lesson.kind === 'free');
  send({ t: 'game', seat: me, view: table.view(me), legal: mine ? table.legal(me) : [], events, lesson, busy: false });
}
let safe = false;   // nach einem Hänger spielt nur noch die allgemeine KI
function brainFor(seat) { return safe ? rt.fallbackBrain : brains[seat.pack] || brains.house || rt.fallbackBrain; }

function begin(table, seats, pace, first) {
  runner?.stop();
  me = seats.findIndex((s) => s.kind === 'human');
  runner = new rt.Runner({ table, pace, seats: seats.map((s) => (s.kind === 'human' ? { kind: 'human' } : { kind: 'ai', level: s.level, brain: brainFor(s), delay: 650 })), onUpdate: update });
  runner.start(first);
}

const handlers = {
  async boot(m) {
    safe = !!m.safe;
    rt = await import(m.runtime);
    manifest = m.manifest;
    game = await load(m.game);
    if (m.ai) brains.house = await load(m.ai);
    for (const [id, url] of Object.entries(m.brains || {})) { try { brains[id] = await load(url); } catch (e) { send({ t: 'warn', text: `KI ${id}: ${e.message}` }); } }
    send({ t: 'ready' });
  },
  new(m) {
    const table = new rt.Table({ game, manifest, players: m.seats.length, options: m.options, rounds: m.rounds, seed: m.seed, single: m.single, help: m.seats.map((s) => (s.kind === 'human' ? m.help : 'aktiv')) });
    begin(table, m.seats, m.pace, table.opening);
  },
  restore(m) { const table = rt.Table.restore(m.snapshot, { game, manifest }); table.setHelp(m.seats.findIndex((s) => s.kind === 'human'), m.help); begin(table, m.seats, m.pace, []); },
  lesson(m) { tutor?.stop(); me = 0; tutor = new rt.Tutor({ game, manifest, lesson: m.lesson, brain: brains.house || rt.fallbackBrain, onUpdate: teach, pace: m.pace }); tutor.start(m.at); },
  step(m) { if (m.go === 'back') tutor.back(); else if (m.go === 'restart') tutor.replay(0); else if (m.answer !== undefined) tutor.answer(m.answer); else tutor.next(); },
  act(m) { try { if (tutor) tutor.act(m.action); else runner.act(me, m.action); } catch (e) { if (e instanceof rt.RuleError) send({ t: 'reject', reason: e.message }); else throw e; } },
  /** Unerlaubter Versuch bei abgeschalteter Spielhilfe. */
  try(m) { try { runner.attempt(me, m.id); } catch (e) { if (e instanceof rt.RuleError) send({ t: 'reject', reason: e.message }); else throw e; } },
  help(m) { if (!runner) return; runner.table.setHelp(me, m.mode); update({ events: [] }); },
  next() { try { runner.nextRound(); } catch { /* schon weiter */ } },
  /** Läuft eine Uhr mit, wird der Stand beim Anhalten mit der Zeit bis hierhin gesichert, falls jemand jetzt geht. */
  halt(m) { runner?.halt(m.on); if (m.on && runner?.table.view(me).facts?.some((f) => f.clock)) update({ events: [] }); },
  pace(m) { (tutor || runner)?.setPace(m.pace); },
  hint() {
    const { table } = tutor || runner; const legal = table.auto() ? [] : table.legal(me);
    if (!legal.length || !table.turns().includes(me)) return send({ t: 'hint', action: null });
    const now = JSON.stringify([table.state, legal.map((a) => a.id)]);   // gleiche Lage, gleicher Tipp
    if (!tipped || tipped.now !== now) tipped = { now, action: rt.think(table, me, brains.house || rt.fallbackBrain, 3) };
    const { action } = tipped;
    let why = null;
    try { why = game.explain?.(rt.clone(table.state), me, action, brains.house?.goal?.() || null) || null; } catch (e) { send({ t: 'warn', text: `explain(): ${e.message}` }); }
    return send({ t: 'hint', action, why });
  },
  /** Probelauf beim Import: geben, ansehen, einen Zug machen. */
  probe() {
    const players = rt.playerCounts(manifest)[0];
    const table = new rt.Table({ game, manifest, players, seed: 1 });
    for (let i = 0; i < 12 && !table.roundOver; i++) {
      for (let s = 0; s < players; s++) table.view(s);
      if (table.auto()) { table.runAuto(); continue; }
      const seat = table.turns()[0]; const legal = table.legal(seat);
      if (!legal.length) throw new Error(`legal(): Sitz ${seat} ist am Zug, hat aber keine Aktion`);
      table.act(seat, legal[0].id);
    }
    send({ t: 'probed' });
  },
  stop() { runner?.stop(); tutor?.stop(); },
};

self.onmessage = async ({ data }) => {
  try { await handlers[data.t]?.(data); } catch (error) { send({ t: 'crash', text: String(error?.message || error) }); }
};
