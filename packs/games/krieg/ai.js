/*
 * KI für Krieg. Lizenz: AGPL-3.0-only.
 *
 * Beim gewöhnlichen Krieg gibt es nichts zu entscheiden, da deckt sie nur auf. Mit zwei oder drei Karten auf der Hand:
 *   1  legt irgendetwas, auch im Stechen
 *   2  spart für das Stechen und legt dort die höchste Karte
 *   3  merkt sich, welche Karten wo gelandet sind, schätzt, was drüben auf der Hand steckt, und legt die Karte, für die
 *      der Augenblick am günstigsten ist: hohe, wenn viel auf dem Tisch liegt, niedrige, wenn drüben Hohes droht.
 * Aus sample() liest sie nur, was dieser Sitz wissen kann: den eigenen Stapel und ausgedachte Karten auf der anderen Seite.
 */
export default (kit, tune) => {
  const W = { deals: 40, keep: 4.5, war: 0.3, ...tune };
  const edge = (game, state, card, list) => (list.length ? kit.sum(list, (c) => Math.sign(game.compare(state, card, c))) / list.length : 0);

  return {
    choose({ legal, seat, level, rng, game, sample }) {
      if (!legal[0].id.startsWith('karte:')) return legal.some((a) => a.id === 'auf') ? 'auf' : legal[rng.int(legal.length)].id;
      if (level === 1) return rng.pick(legal).id;
      const cards = legal.map((a) => a.card); const state = sample(); const foe = 1 - seat; const war = state.phase === 'krieg' || state.tiefe > 0; const all = [...state.hands.flat(), ...state.beute.flat()]; const worth = cards.map((c) => edge(game, state, c, all));
      if (level === 2) { let best = 0; worth.forEach((x, k) => { if (war ? x > worth[best] : x + rng() < worth[best] + rng()) best = k; }); return legal[best].id; }
      const now = cards.map(() => 0); for (let i = 0; i < W.deals; i++) { const x = i ? sample() : state; const theirs = game.held(x, foe); cards.forEach((c, k) => { now[k] += edge(game, state, c, theirs) / W.deals; }); }
      const stake = 1 + kit.sum(state.tisch, (t) => t.length) / 2 + (state.phase === 'krieg' ? 1 : 0);
      // Hohe Karten auf der Hand sind mehr wert als ausgespielte: Das nächste Stechen kommt bestimmt. Kurz vor Schluss gilt das nicht mehr.
      const left = state.regeln.schluss - state.zaehler; const keep = war ? W.war : left < 3 ? 0 : W.keep;
      let best = 0; const value = cards.map((_, k) => stake * now[k] - keep * worth[k] + rng() * 0.02); value.forEach((x, k) => { if (x > value[best]) best = k; }); return legal[best].id;
    },
  };
};
