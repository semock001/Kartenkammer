/*
 * Tippgeber für Solitär. Ist das Spiel als lösbar gegeben, führt er sicher zum Ziel:
 * Dann kennt sample() die echten Karten (siehe determinize in game.js), und er geht den
 * gefundenen Weg, solange du ihm folgst. Sonst rät er wie ein Mensch: In vielen zufälligen
 * Verteilungen sucht er einen Weg und schlägt den Zug vor, mit dem die meisten dieser Wege
 * beginnen. Geht gar nichts mehr, legt er noch ab, was geht: Bei Vegas ist das bares Spielgeld.
 */
export default () => {
  let plan = null;            // { key: Stellung, steps: die restlichen Schritte ab dort }
  const lost = new Set();     // Stellungen, aus denen kein Weg herausführte
  const keyOf = (s) => JSON.stringify([s.cols, s.talon, s.pos, s.passes, s.found]);
  /** Der Rest des Wegs nach diesem Zug. Beim Aufdecken bleibt der Schritt stehen, bis die Karte oben liegt. */
  function next(after, id, now) {
    const [m, ...rest] = plan.steps; const steps = id !== 'geben' ? rest : after.passes > now.passes ? [{ ...m, more: (m.more || 1) - 1 }, ...rest] : plan.steps;
    return steps.length ? { key: keyOf(after), steps } : null;
  }
  return {
    choose({ legal, sample, game, level = 3 }) {
      const has = (id) => legal.some((a) => a.id === id);
      if (has('fertig')) return 'fertig';
      const idFor = (state, m) => (m.at === undefined ? game.idOf(m) : m.at === state.pos - 1 && !m.more ? game.idOf({ ...m, i: 0 }) : 'geben');
      const now = sample(); const key = keyOf(now);
      if (now.sure) {
        if (plan?.key !== key) { const steps = game.solve(now, 20000); plan = steps?.length ? { key, steps } : null; }
        const id = plan ? idFor(now, plan.steps[0]) : 'zurueck';
        if (has(id)) { if (plan) plan = next(game.after(now, id), id, now); return id; }
      }

      const votes = new Map(); const end = performance.now() + (level > 2 ? 260 : 60);
      for (let n = 0; n < 40 && (n < 4 || performance.now() < end); n++) {
        const state = sample(); const path = game.solve(state, 500); if (!path?.length) continue;
        const id = idFor(state, path[0]); if (has(id)) votes.set(id, (votes.get(id) || 0) + 1);
      }
      // Einmal ganz durch den Stapel gegangen, ohne etwas zu legen? Dann bringt weiteres Aufdecken nichts.
      let idle = 0; while (idle < now.log.length && now.log.at(-1 - idle)[0] === 'd') idle += 1;
      const tired = idle > Math.ceil(now.talon.length / now.draw) + 2 || (game.knowsStock(now) && !game.plans(now).length); const open = (id) => has(id) && !(tired && id === 'geben') && !lost.has(keyOf(game.after(now, id)));
      // Liegen mehrere Züge fast gleichauf, geht der vor, der eine verdeckte Karte befreit, am liebsten in der längsten Reihe
      const frees = new Map(game.plans(now).filter((m) => typeof m.from === 'number' && m.i === 0).map((m) => [idFor(now, m), now.cols[m.from].down.length]));
      const list = [...votes].filter(([id]) => open(id)).sort((a, b) => b[1] - a[1]); const close = list.filter(([, n]) => n >= list[0][1] * 0.6).sort((a, b) => (frees.get(b[0]) || 0) - (frees.get(a[0]) || 0) || b[1] - a[1]);
      const good = close[0]?.[0] || game.plans(now).map((m) => idFor(now, m)).find(open) || ['geben'].find(open); if (good) return good;
      // Hier geht es nicht weiter. Ein paarmal zurück, dann alles ablegen, was noch geht, und Schluss
      if (lost.size > 4000) lost.clear(); lost.add(key); if (now.back < 12 && has('zurueck') && !game.vegas(now)) return 'zurueck';
      return legal.find((a) => a.card && a.zone?.[0] === 'f')?.id || 'aufgeben';
    },
  };
};
