/*
 * KI für Schwarzer Peter. Lizenz: AGPL-3.0-only.
 *
 *   1  ein Kind: greift gern nach der Karte, die herausguckt, vergisst oft das Mischen und lässt den Schwarzen Peter
 *      gern selbst herausgucken
 *   2  mischt meistens und lässt meistens die Finger von einer neuen Karte, die nicht gepasst hat. Greift aber wie die
 *      meisten Menschen gern in die Mitte und ist neugierig, wenn eine Karte herausguckt.
 *   3  schätzt für jede Karte, wie wahrscheinlich sie der Schwarze Peter ist (state.ahnung), und merkt sich, wo der
 *      Nachbar gern zugreift. Dorthin mischt sie ihn.
 *   4  Profi: spielt dazu die Runde in Gedanken zu Ende. Was kostet mich der Schwarze Peter jetzt, was bringt ein Paar, was eine
 *      Karte mehr? Danach wählt sie die Karte. Wer eine Karte herausgucken lässt, hat vielleicht einen Grund, und beim
 *      Hinhalten rechnet sie aus, wo genau dieser Nachbar am ehesten zugreift. Mehr gibt das Spiel nicht her, der Rest ist Glück.
 *
 * Aus sample() liest sie nur, was der eigene Sitz weiß: die eigene Hand, state.ahnung[seat], state.neu und
 * state.griffe (wo jemand bisher zugegriffen hat, das haben alle gesehen).
 */
export default (kit, tune) => {
  const P = { welten: 260, zeit: 160, lust: 0.38, trick: 0.75, ehrlich: 0.32, ...tune };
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

  /* ---------------------------------------------------------------- */
  /* Profi                                                              */
  /* ---------------------------------------------------------------- */
  /** Eine gedachte Runde: hands sind Listen von Kartennummern, mate[c] ist der Partner (−1 beim Schwarzen Peter). Alle ziehen blind. Liefert, was sie mir bringt. */
  function finish(R, hands, stock, mate, turn, seat, pairs, safe, rng) {
    const n = hands.length; const step = (from, d) => { for (let k = 1; k <= n; k++) { const i = (from + d * k + n * k) % n; if (hands[i].length) return i; } return from; };
    const add = (i, c) => { const h = hands[i]; const j = h.indexOf(mate[c]); if (mate[c] >= 0 && j >= 0) { h[j] = h[h.length - 1]; h.pop(); pairs[i] += 1; return true; } h.push(c); return false; };
    const refill = (i) => { while (stock.length && hands[i].length < 4) add(i, stock.pop()); if (!hands[i].length && !stock.length && !safe.includes(i)) safe.push(i); };
    for (let t = 0; t < 150; t++) {
      let live = 0; for (const h of hands) if (h.length) live += 1; if (live < 2 || (R.ende === 'erster' && safe.length)) break; if (!hands[turn].length) turn = step(turn, 1);
      let from = R.richtung === 'links' ? step(turn, 1) : step(turn, -1); if (R.richtung === 'frei' && live > 2) do from = Math.floor(rng() * n); while (from === turn || !hands[from].length);
      const h = hands[from]; const k = Math.floor(rng() * h.length); const c = h[k]; h[k] = h[h.length - 1]; h.pop(); const hit = add(turn, c); refill(turn); refill(from); if (!(hit && R.nochmal && hands[turn].length)) turn = (turn + 1) % n;
    }
    const has = hands.map((h) => h.filter((c) => mate[c] < 0).length); if (R.wertung === 'paare') return pairs[seat] + (R.umgekehrt ? 5 : -5) * has[seat]; const early = R.ende === 'erster' && safe.length;
    if (R.wertung === 'platz') { const worth = hands.map((h, i) => (has[i] ? (R.umgekehrt ? -1 : 1000) : safe.includes(i) ? safe.indexOf(i) : 100 + h.length)); return worth.filter((y) => y > worth[seat]).length; }
    return R.umgekehrt ? (has[seat] ? 1 : 0) : has[seat] ? 0 : early && safe[0] === seat ? 2 : 1;
  }
  /**
   * Was bringt es mir, jetzt den Schwarzen Peter, ein Paar oder eine unpassende Karte zu ziehen? Dazu je Platz die Aussicht auf ein Paar.
   * from: bei wem gezogen wird. Gerechnet über gedachte Verteilungen, in denen alles stimmt, was ich gesehen habe.
   */
  function outlook({ seat, rng, state, game, sample, ms }, from) {
    const until = performance.now() + Math.min(P.zeit, ms * 0.6); const R = state.regeln; const n = state.hands[from].length; const sums = [[0, 0], [0, 0], [0, 0]]; const fits = new Array(n).fill(0); let worlds = 0;
    for (let w = 0; w < P.welten && (w < 6 || performance.now() < until); w++) {
      const x = w ? sample() : state; const cards = [...x.hands.flat(), ...x.stock]; const num = new Map(cards.map((c, i) => [c, i])); const mate = cards.map((c) => (game.isPeter(x, c) ? -1 : num.get(cards.find((d) => game.match(x, c, d))) ?? -1)); const row = x.hands[from].map((c) => num.get(c)); worlds += 1;
      const mine = new Set(x.hands[seat].map((c) => num.get(c))); const kind = row.map((c) => (mate[c] < 0 ? 0 : mine.has(mate[c]) ? 1 : 2)); kind.forEach((k, i) => { if (k === 1) fits[i] += 1; });
      for (const t of [0, 1, 2]) for (let r = 0; r < 2; r++) {                      // je ein Beispiel für Peter, Paar und Fehlgriff
        const spots = kind.map((k, i) => (k === t ? i : -1)).filter((i) => i >= 0); if (!spots.length) break; const at = spots[Math.floor(rng() * spots.length)]; const hands = x.hands.map((h) => h.map((c) => num.get(c))); const [c] = hands[from].splice(at, 1); const pairs = x.paare.slice(); const safe = x.fertig.slice();
        if (t === 1) { hands[seat].splice(hands[seat].indexOf(mate[c]), 1); pairs[seat] += 1; } else hands[seat].push(c); for (const i of [seat, from]) if (!hands[i].length && !x.stock.length) safe.push(i);
        sums[t][0] += finish(R, hands, x.stock.map((d) => num.get(d)), mate, t === 1 && R.nochmal && hands[seat].length ? seat : (seat + 1) % hands.length, seat, pairs, safe, rng); sums[t][1] += 1;
      }
    }
    const mean = sums.map(([a, k]) => (k ? a / k : null)); const usual = mean.find((x) => x !== null) ?? 0; return { peter: mean[0] ?? usual, pair: mean[1] ?? mean[2] ?? usual, miss: mean[2] ?? mean[1] ?? usual, fits: fits.map((x) => x / worlds) };
  }
  /** Wert jeder Karte von from. Guckt eine heraus, kann das ein Köder sein: Wer mich gern zugreifen sieht, zeigt mir den Schwarzen Peter. */
  function rate(job, from) {
    const { state, seat } = job; const hand = state.hands[from]; const row = state.ahnung[seat].hand[from].slice(); const up = state.hoch && state.opfer === from ? hand.indexOf(state.hoch) : -1; const all = kit.sum(row);
    if (up >= 0 && row.length > 1 && all > 0.001 && all < 1.001 && row[up] < 0.999 && !row.some((p, k) => k !== up && p > 0.999)) { const habit = state.griffe[seat]; const eager = (habit.hoch + 0.5) / (habit.angebot + 1.5) > 1.25 / row.length; const bait = eager === !state.regeln.umgekehrt ? P.trick : P.ehrlich;   // soll er bleiben, ist es umgekehrt
      const base = row[up] / all; const share = (bait * base * row.length) / (bait * base * row.length + (1 - bait) * (1 - base) * row.length / (row.length - 1)); const rest = all - row[up]; row.forEach((p, k) => { row[k] = k === up ? all * share : rest ? (p / rest) * all * (1 - share) : 0; }); }
    const o = outlook(job, from); return row.map((p, k) => { const m = p > 0.999 ? 0 : Math.min(1, o.fits[k] / Math.max(0.05, 1 - p)); return p * o.peter + (1 - p) * (m * o.pair + (1 - m) * o.miss); });
  }
  /** So wahrscheinlich greift der Nachbar nach jeder Karte. up: Platz der Karte, die herausguckt, sonst −1. */
  function reach(habit, n, up) { const w = Array.from({ length: n }, (_, k) => 0.6 + 0.4 * liking(habit, k / Math.max(1, n - 1))); const t = up < 0 ? 0 : (habit.hoch + P.lust * 3) / (habit.angebot + 3); const rest = kit.sum(w, (x) => x) - (up < 0 ? 0 : w[up]); return w.map((x, k) => (k === up ? t : (1 - t) * x / rest)); }

  function master(job) {
    const { legal, seat, rng, state, game } = job;
    if (state.phase === 'wen') return legal.map((a) => ({ id: a.id, v: Math.max(...rate(job, Number(a.id.split(':')[1]))) })).reduce((a, b) => (b.v > a.v + 1e-9 ? b : a)).id;
    if (state.phase === 'zieht') { const v = rate(job, state.opfer).map((x) => x + rng() * 0.002); return legal[v.indexOf(Math.max(...v))].id; }
    const hand = state.hands[seat]; const n = hand.length; const mine = hand.findIndex((c) => game.isPeter(state, c)); const can = (id) => legal.some((a) => a.id === id); const habit = state.griffe[state.turn];
    if (state.hoch) return 'hinhalten'; if (!state.gemischt && can('mischen')) return 'mischen'; if (mine < 0) return rng() < 0.3 && can(`hoch:${hand[0]}`) ? `hoch:${rng.pick(hand)}` : 'hinhalten';
    const sign = state.regeln.umgekehrt ? -1 : 1; const flat = reach(habit, n, -1); const quiet = flat[mine]; const best = Math.max(...flat.map((x) => sign * x)) * sign; const show = reach(habit, n, mine)[mine]; const others = hand.map((c, k) => ({ c, v: k === mine ? null : reach(habit, n, k)[mine] })).filter((x) => x.v !== null).reduce((a, b) => (sign * b.v > sign * a.v ? b : a), { c: null, v: -sign });
    const shade = () => (rng() - 0.5) * 0.06; const list = [['hinhalten', sign * quiet + shade()], [`hoch:${hand[mine]}`, sign * show + shade()], ...(others.c ? [[`hoch:${others.c}`, sign * others.v + shade()]] : [])].filter(([id]) => can(id)); const [id, v] = list.reduce((a, b) => (b[1] > a[1] ? b : a));   // ein wenig Zufall, sonst wird sie durchschaut
    return sign * best > v + 0.02 && can('mischen') ? 'mischen' : id;
  }

  return {
    top: 4,
    choose({ legal, seat, level, rng, game, sample, ms = 1200 }) {
      const job = { legal, seat, level, rng, game, state: sample(), sample, ms }; if (level === 4) return master(job);
      return job.state.phase === 'zieht' ? draw(job) : job.state.phase === 'halten' ? hold(job) : choose(job);
    },
  };
};
