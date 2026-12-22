/*
 * Tippgeber für Pyramide. Kennt er alle Karten (lösbare Spiele oder zweiter Durchgang), sucht er
 * einen ganzen Weg und bleibt dabei, solange du ihm folgst. Sonst rät er wie ein Mensch: Er
 * mischt den unbekannten Stapel oft neu und nimmt den Zug, mit dem die meisten Wege beginnen.
 */
export default () => {
  let plan = null;   // { key: Stellung, steps: die restlichen Schritte ab dort }
  const keyOf = (s) => JSON.stringify([s.pyr, s.talon, s.pos, s.pass]);
  const idFor = (game, step) => (step === 'geben' ? 'geben' : game.idOf(step));
  return {
    choose({ legal, sample, game, level = 3 }) {
      const has = (id) => legal.some((a) => a.id === id);
      const now = sample(); const key = keyOf(now); const giveUp = has('zurueck') ? 'zurueck' : 'aufgeben';
      if (game.hopeless(now)) return giveUp;
      if (now.sure || game.knowsStock(now)) {
        if (plan?.key !== key) { const steps = game.solve(now, [0, 500, 4000, 60000][level]); plan = steps ? { key, steps } : null; }
        if (!plan?.steps.length) return giveUp;
        const [step] = plan.steps; plan = { key: keyOf(game.after(now, step)), steps: plan.steps.slice(1) };
        const id = idFor(game, step); return has(id) ? id : giveUp;
      }
      const votes = new Map(); const end = performance.now() + (level > 2 ? 250 : 60);
      for (let n = 0; n < 60 && (n < 4 || performance.now() < end); n++) { const steps = game.solve(sample(), 2500); if (steps?.length) { const id = idFor(game, steps[0]); votes.set(id, (votes.get(id) || 0) + 1); } }
      const best = [...votes].filter(([id]) => has(id)).sort((a, b) => b[1] - a[1])[0];
      return best?.[0] || legal.find((a) => a.card)?.id || (has('geben') ? 'geben' : giveUp);
    },
  };
};
