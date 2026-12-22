/*
 * Beispiel für eine eigene KI. Sie passt zu jedem Spiel, das determinize() anbietet.
 *
 * Idee: Verteile alles, was du nicht siehst, zufällig neu (sample). Probiere
 * jeden erlaubten Zug, spiele die Runde mit Zufallszügen zu Ende und nimm den
 * Zug mit dem besten Durchschnitt. Zoe mag Risiko: Gute Ausgänge zählen mehr.
 */
export default (kit) => {
  /** Spielt eine Runde zufällig zu Ende und liefert das Ergebnis. */
  function finish(game, state, rng) {
    const ctx = { rng, emit() {} };
    for (let i = 0; i < 500; i++) {
      const result = game.result(state);
      if (result) return result;
      const auto = game.auto && game.auto(state);
      if (auto) { game.apply(state, null, auto.id, ctx); continue; }
      const turn = game.turn(state);
      const seat = Array.isArray(turn) ? turn[0] : turn;
      const legal = seat == null ? [] : game.legal(state, seat);
      if (!legal.length) return null;
      game.apply(state, seat, rng.pick(legal).id, ctx);
    }
    return null;
  }

  return {
    choose({ legal, seat, rng, game, sample }) {
      const start = Date.now();
      const score = legal.map(() => 0);
      while (Date.now() - start < 200) {                 // höchstens 200 Millisekunden nachdenken
        const world = sample();                          // eine mögliche Kartenverteilung
        if (!world) return rng.pick(legal).id;           // Spiel bietet das nicht an: zufällig ziehen
        legal.forEach((action, i) => {
          const state = kit.clone(world);
          game.apply(state, seat, action.id, { rng, emit() {} });
          const result = finish(game, state, rng);
          if (!result) return;
          const gain = result.points[seat] - Math.max(...result.points.filter((_, s) => s !== seat));
          score[i] += gain > 0 ? gain * 1.3 : gain;      // Zoes Schwäche: Gewinne locken stärker
        });
      }
      return legal[score.indexOf(Math.max(...score))].id;
    },
  };
};
