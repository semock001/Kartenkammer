/*
 * Tippgeber für Solitär. Ist das Spiel als lösbar gegeben, führt er sicher zum Ziel:
 * Dann kennt sample() die echten Karten (siehe determinize in game.js), und er geht den
 * gefundenen Weg. Sonst rät er wie ein Mensch: In vielen zufälligen Verteilungen sucht er
 * einen Weg und schlägt den Zug vor, mit dem die meisten dieser Wege beginnen.
 */
export default () => ({
  choose({ legal, sample, game, level = 3 }) {
    const has = (id) => legal.some((a) => a.id === id);
    if (has('fertig')) return 'fertig';
    const idFor = (state, m) => (m.at === undefined ? game.idOf(m) : m.at === state.pos - 1 ? game.idOf({ ...m, i: 0 }) : 'geben');
    const now = sample();
    if (now.sure) { const path = game.solve(now, 20000); const id = path?.length ? idFor(now, path[0]) : 'zurueck'; if (has(id)) return id; }

    const votes = new Map(); const end = performance.now() + (level > 2 ? 260 : 60);
    for (let n = 0; n < 40 && (n < 4 || performance.now() < end); n++) {
      const state = sample(); const path = game.solve(state, 500); if (!path?.length) continue;
      const id = idFor(state, path[0]); if (has(id)) votes.set(id, (votes.get(id) || 0) + 1);
    }
    // Einmal ganz durch den Stapel gegangen, ohne etwas zu legen? Dann bringt weiteres Aufdecken nichts.
    let idle = 0; while (idle < now.log.length && now.log.at(-1 - idle)[0] === 'd') idle += 1;
    const tired = idle > Math.ceil(now.talon.length / now.draw) + 2 || (game.knowsStock(now) && !game.plans(now).length); const open = (id) => has(id) && !(tired && id === 'geben');
    // Liegen mehrere Züge fast gleichauf, geht der vor, der eine verdeckte Karte befreit, am liebsten in der längsten Reihe
    const frees = new Map(game.plans(now).filter((m) => typeof m.from === 'number' && m.i === 0).map((m) => [idFor(now, m), now.cols[m.from].down.length]));
    const list = [...votes].filter(([id]) => open(id)).sort((a, b) => b[1] - a[1]); const close = list.filter(([, n]) => n >= list[0][1] * 0.6).sort((a, b) => (frees.get(b[0]) || 0) - (frees.get(a[0]) || 0) || b[1] - a[1]);
    return close[0]?.[0] || game.plans(now).map((m) => idFor(now, m)).find(open) || ['geben', 'zurueck'].find(open) || 'aufgeben';
  },
});
