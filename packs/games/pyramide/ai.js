/*
 * Tippgeber für Pyramide. Kennt er alle Karten (lösbare Spiele oder der ganze Stapel war schon
 * offen), sucht er einen ganzen Weg und bleibt dabei, solange du ihm folgst. Sonst rät er wie ein
 * Mensch: Er mischt den unbekannten Rest oft neu und nimmt den Zug, mit dem die meisten Wege
 * beginnen. Stellungen, die sich als verloren erwiesen haben, merkt er sich, sonst liefe er im Kreis.
 */
export default () => {
  let plan = null;            // { key: Stellung, steps: die restlichen Schritte ab dort }
  const lost = new Set();
  const keyOf = (s) => JSON.stringify([s.pyr, s.talon, s.side, s.cell, s.pos, s.pass]);
  const seenKey = (s) => JSON.stringify([s.pyr, s.talon.slice().sort(), s.side, s.cell, s.pos, s.pass]);
  const idFor = (game, step) => (typeof step === 'string' ? step : game.idOf(step));   // 'geben' und 'p5>z' (parken) sind schon Aktionen
  return {
    choose({ legal, sample, game, level = 3 }) {
      const has = (id) => legal.some((a) => a.id === id);
      const now = sample(); const known = now.sure || game.knowsStock(now); const dead = game.hopeless(now);
      const retreat = () => {
        if (lost.size > 4000) lost.clear(); lost.add(seenKey(now)); if (!has('zurueck')) return 'aufgeben';
        const back = known && level > 2 ? game.wayBack(now) : 1; if (back === null) return 'aufgeben';
        return back > 8 && back > now.log.length * 0.6 ? 'neu' : 'zurueck';
      };
      if (dead) return retreat();
      if (known) {
        const key = keyOf(now); if (plan?.key !== key) { const steps = game.solve(now, [0, 500, 4000, 60000][level]); plan = steps ? { key, steps } : null; }
        if (!plan?.steps.length) return retreat();
        const [step] = plan.steps; plan = { key: keyOf(game.after(now, step)), steps: plan.steps.slice(1) };
        const id = idFor(game, step); return has(id) ? id : retreat();
      }
      const steps = [...game.pairs(now), ...game.parks(now), ...(has('geben') ? ['geben'] : [])].filter((x) => { const s = game.after(now, x); return !lost.has(seenKey(s)) && !game.hopeless(s); });
      const good = new Map(steps.map((x) => [idFor(game, x), 0])); const end = performance.now() + (level > 2 ? 250 : 60);
      for (let n = 0; n < 60 && (n < 4 || performance.now() < end); n++) { const path = game.solve(sample(), 2500); const id = path?.length && idFor(game, path[0]); if (good.has(id)) good.set(id, good.get(id) + 1); }
      const best = [...good].sort((a, b) => b[1] - a[1])[0];
      if (!best) return retreat();
      return best[1] ? best[0] : good.has('geben') ? 'geben' : best[0];
    },
  };
};
