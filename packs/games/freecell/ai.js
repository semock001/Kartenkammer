/*
 * Tippgeber für FreeCell. Alles liegt offen, also sucht er einen ganzen Weg zum Gewinn und
 * geht ihn Schritt für Schritt. Solange du dem Tipp folgst, bleibt er bei seinem Plan.
 */
export default () => {
  let plan = null;   // { key: Stellung, steps: die restlichen Schritte ab dort }
  const keyOf = (s) => JSON.stringify([s.cols, s.cells]);
  return {
    choose({ legal, sample, game, level = 3 }) {
      const has = (id) => legal.some((a) => a.id === id);
      if (has('fertig')) return 'fertig';
      const now = sample(); const key = keyOf(now);
      if (plan?.key !== key) { const steps = game.solve(now, [0, 500, 3000, 40000][level]); plan = steps ? { key, steps } : null; }
      if (!plan?.steps.length) return has('zurueck') ? 'zurueck' : legal.find((a) => a.card)?.id || 'aufgeben';
      const [from, to, n] = plan.steps[0];
      const m = game.moves(now).find((x) => x.from === from && x.to === to && x.n === n);
      if (!m) { plan = null; return has('zurueck') ? 'zurueck' : 'aufgeben'; }
      // Stellung nach diesem Schritt vormerken, damit der nächste Tipp denselben Weg weitergeht
      plan = { key: keyOf(game.after(now, m)), steps: plan.steps.slice(1) };
      return game.idOf(m);
    },
  };
};
