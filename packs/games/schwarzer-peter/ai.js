/*
 * KI für Schwarzer Peter. Lizenz: AGPL-3.0-only.
 *
 *   1  ein Kind: greift gern nach der Karte, die herausguckt, vergisst oft das Mischen und lässt den Schwarzen Peter
 *      gern selbst herausgucken
 *   2  mischt meistens und lässt meistens die Finger von einer neuen Karte, die nicht gepasst hat. Greift aber wie die
 *      meisten Menschen gern in die Mitte und ist neugierig, wenn eine Karte herausguckt.
 *   3  schätzt für jede Karte, wie wahrscheinlich sie der Schwarze Peter ist (state.ahnung), und merkt sich, wo der
 *      Nachbar gern zugreift. Dorthin mischt sie ihn.
 *
 * Aus sample() liest sie nur, was der eigene Sitz weiß: die eigene Hand, state.ahnung[seat], state.neu und
 * state.griffe (wo jemand bisher zugegriffen hat, das haben alle gesehen).
 */
export default (kit) => {
  /** Menschen greifen selten ganz an den Rand. at: 0 links bis 1 rechts. */
  const liking = (habit, at) => { const base = 1 - Math.abs(at - 0.5) * 0.7; const near = habit.orte.filter((x) => Math.abs(x - at) < 0.2).length; return base + (habit.orte.length >= 2 ? 1.6 * near / habit.orte.length : 0); };

  function draw({ legal, seat, level, rng, state }) {
    const from = state.opfer; const hand = state.hands[from]; const n = hand.length; const up = state.hoch ? hand.indexOf(state.hoch) : -1; const wish = state.regeln.umgekehrt ? -1 : 1; const guess = state.ahnung[seat].hand[from]; const fresh = state.neu[from];
    if (level === 1) { if (up >= 0 && rng() < 0.6) return legal[up].id; const at = Math.min(n - 1, Math.floor((rng() + rng()) / 2 * n)); return legal[at].id; }
    const risk = guess.map((p, k) => {
      if (level === 2) return wish * ((k === fresh && rng() < 0.85 ? 1.5 : 0) + (p > 0.99 && rng() < 0.8 ? 1.5 : 0)) + rng() + 0.5 * Math.abs(k / Math.max(1, n - 1) - 0.5) - (k === up && rng() < 0.2 ? 1 : 0);      // Stufe 2 weiß nur das Auffällige
      return wish * p * 40 + rng() + (k === up ? rng() - 0.5 : 0);
    });
    let best = 0; risk.forEach((x, k) => { if (x < risk[best]) best = k; }); return legal[best].id;
  }

  function hold({ legal, seat, level, rng, state, game }) {
    const hand = state.hands[seat]; const n = hand.length; const { umgekehrt } = state.regeln; const has = (id) => legal.some((a) => a.id === id); const show = 'hinhalten'; const mine = hand.findIndex((c) => game.isPeter(state, c)); const habit = state.griffe[state.turn];
    if (state.hoch) return show;
    if (level === 1) { if (!state.gemischt && rng() < 0.2) return 'mischen'; if (rng() < 0.3) return `hoch:${mine >= 0 && rng() < 0.6 ? hand[mine] : rng.pick(hand)}`; return show; }
    if (level === 2) { if (!state.gemischt && rng() < 0.82) return 'mischen'; if (rng() < 0.3) return `hoch:${rng.pick(hand)}`; return show; }
    if (!state.gemischt) return 'mischen';
    if (mine < 0) return rng() < 0.25 ? `hoch:${rng.pick(hand)}` : show;                 // auch ohne ihn, sonst wäre der Trick ein Geständnis
    // Greift dieser Nachbar gern nach der herausguckenden Karte?
    const takes = (habit.hoch + 0.5) / (habit.angebot + 1.5); const eager = takes > 1.25 / n; const at = mine / Math.max(1, n - 1); const spots = hand.map((_, k) => liking(habit, k / Math.max(1, n - 1))); const good = Math.max(...spots) - 0.05; const other = rng.pick(hand.filter((_, k) => k !== mine));
    if (umgekehrt) return rng() < 0.4 ? `hoch:${eager ? other : hand[mine]}` : show;      // heute soll er bleiben
    if (liking(habit, at) < good && rng() < 0.75 && has('mischen')) return 'mischen';     // so lange mischen, bis er gut liegt
    if (habit.angebot >= 1 ? rng() < 0.7 : rng() < 0.4) return `hoch:${eager ? hand[mine] : other}`;
    return show;
  }

  /** Bei wem ziehen? Dort, wo der Schwarze Peter am wenigsten zu erwarten ist und die eigenen Karten am ehesten passen. */
  function choose({ legal, seat, level, rng, state }) {
    if (level === 1) return rng.pick(legal).id; const wish = state.regeln.umgekehrt ? -1 : 1;
    const danger = legal.map((a) => { const i = Number(a.id.split(':')[1]); const row = state.ahnung[seat].hand[i]; const p = level === 3 ? Math.min(...row.map((x) => wish * x)) : wish * kit.sum(row) / row.length; return p * 10 + rng() * (level === 3 ? 0.3 : 2); });
    let best = 0; danger.forEach((x, k) => { if (x < danger[best]) best = k; }); return legal[best].id;
  }

  return {
    choose({ legal, seat, level, rng, game, sample }) {
      const job = { legal, seat, level, rng, game, state: sample() };
      return job.state.phase === 'zieht' ? draw(job) : job.state.phase === 'halten' ? hold(job) : choose(job);
    },
  };
};
