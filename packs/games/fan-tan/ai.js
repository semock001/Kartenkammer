/*
 * KI für Fan Tan.
 *
 *  - rate() ist die Faustregel: Gut ist, was den Weg für eigene Karten weiter außen frei macht oder eine Reihe beendet.
 *    Schlecht ist, was nur den anderen eine Tür öffnet.
 *  - Stufe 3 spielt jede Möglichkeit in vielen denkbaren Verteilungen (sample) zu Ende. Alle legen dabei nach der Faustregel.
 *    So merkt sie auch, wann sich Passen, ein Joker oder eine zurückgehaltene Karte lohnt.
 */
export default (kit) => {
  const { suit, rank } = kit;
  const LIMIT = 90;                                    // Rechenzeit je Zug in ms
  const quiet = (rng) => ({ rng, emit() {} });

  /** own, far: eine eigene Karte dahinter, je weiter außen desto mehr · next: gleich die nächste · gift: die nächste nützt anderen · foe: weitere fremde · end: Ende der Reihe */
  const W = { own: 1.1, far: 0.12, next: 0.5, gift: 0.75, foe: 0.22, end: 0.4 };
  /** Faustregel für eine Karte: eigene Karten dahinter gegen fremde. */
  function rate(state, seat, card) {
    const { line, round, size, ace } = state.opt; const s = suit(card); const r = rank(card); const laid = state.laid[s]; if (!state.start) return start(state, seat, card);
    const own = new Set(); for (const c of state.hands[seat]) if (c !== card && suit(c) === s) own.add(rank(c));
    const zero = line.indexOf(state.start); const at = line.indexOf(r); let v = 0;
    const walk = (list) => { let open = 0; let far = 0; list.forEach((x, i) => { if (laid.includes(x)) return; far++; if (own.has(x)) { v += W.own + W.far * far; if (!open) v += W.next; } else { open++; v -= open === 1 ? W.gift : W.foe; } }); return far; };
    if (round) { const rest = []; for (let i = 1; i < size; i++) rest.push(line[(at + i) % line.length]); if (!walk(rest.slice(0, size - 1 - ((at - zero + line.length) % line.length)))) v += W.end; return v; }
    if (at < 0) return 0.4;                            // Ass an beliebigem Ende
    const up = line.slice(at + 1); const down = line.slice(0, at).reverse(); if (at === zero) { walk(up); walk(down); } else if (!walk(at > zero ? up : down)) v += ace === 'tunnel' ? -0.3 : W.end;
    return v;
  }
  /** Anfang mit freier Wahl: ein Wert, um den herum die eigenen Karten dicht liegen. */
  function start(state, seat, card) {
    const { line, round } = state.opt; const at = line.indexOf(rank(card)); if (at < 0) return -5; let v = 0;
    for (const c of state.hands[seat]) { const i = line.indexOf(rank(c)); v -= i < 0 ? line.length / 2 : round ? (i - at + line.length) % line.length : Math.abs(i - at); if (i === at) v += 1.5; }
    return v;
  }

  /** Was ein Spieler nach der Faustregel tut. loose macht ihn etwas unberechenbar. */
  function quick(state, seat, rng, loose) {
    const open = game.fits(state); const own = open.filter((c) => state.hands[seat].includes(c)); let best = null; let top = -1e9;
    for (const c of own) { const v = rate(state, seat, c) + rng() * loose; if (v > top) { top = v; best = `leg:${c}`; } }
    if (!own.length || top < -1.5) for (const c of game.jokerFor(state, seat, open)) { const v = rate(state, seat, c) + 0.6 + rng() * loose; if (v > top) { top = v; best = `joker:${c}`; } }
    if (!best) return null;
    if (state.more === 'darf') return top > -0.4 ? best : 'fertig';
    return !state.opt.must && !state.more && top < -1.6 && state.opt.pass !== 'zahlt' && !state.opt.limit && game.mayPass(state, seat) ? 'passen' : best;
  }
  function finish(state, rng) {
    const ctx = quiet(rng); let guard = 0;
    while (state.phase === 'play' && guard++ < 400) { const seat = state.turn; const id = quick(state, seat, rng, 0.5); if (id) game.apply(state, seat, id, ctx); else game.apply(state, null, 'passt', ctx); }
    return state;
  }
  let game = null;

  return {
    W,
    choose({ legal, seat, level, rng, game: g, sample }) {
      if (legal.length === 1) return legal[0].id;
      const began = performance.now(); game = g; const state = sample(); const value = (a) => { const [verb, c] = a.id.split(':'); return c ? rate(state, seat, c) + (verb === 'joker' ? 0.4 : 0) : a.id === 'fertig' ? -0.4 : -1.4; };
      const list = legal.map((a) => ({ id: a.id, v: value(a) })).sort((a, b) => b.v - a.v);
      // Stufe 1 legt einfach irgendetwas, das passt.
      if (level === 1) { const cards = list.filter((x) => x.id !== 'passen'); return cards[rng.int(cards.length)].id; }
      // Stufe 2 sieht zuerst auf die eigenen Karten und denkt selten daran, was sie den anderen öffnet.
      if (level === 2) { const plain = legal.map((a) => { const c = a.id.split(':')[1]; return { id: a.id, v: (c ? (state.start ? g.reach(state, seat, c) : value(a) * 0.3) : a.id === 'fertig' ? -0.5 : -1) + rng() * 0.7 }; }); return plain.reduce((x, y) => (y.v > x.v ? y : x)).id; }
      const few = list.slice(0, 7).map((x) => ({ ...x, sum: 0 })); let n = 0;
      while (n < 250 && (n < 3 || performance.now() - began < LIMIT)) {
        const world = n ? sample() : state; const seed = rng.int(1e9);
        for (const x of few) { const s = g.copy(world); const r = kit.makeRng(seed); g.apply(s, seat, x.id, quiet(r)); finish(s, r); const p = g.points(s); x.sum += p[seat] - (kit.sum(p, (y) => y) - p[seat]) / (p.length - 1) + (g.places(s)[0] === seat ? 1 : 0); }
        n++;
      }
      let best = few[0]; for (const x of few) if (x.sum / n + x.v * 0.1 > best.sum / n + best.v * 0.1) best = x; return best.id;
    },
  };
};
