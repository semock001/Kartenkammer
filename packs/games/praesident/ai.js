/*
 * KI für Präsident. Stufe 1 legt immer das Niedrigste, was geht, und reißt dabei Paare auseinander.
 * Stufe 2 hält gleiche Karten zusammen und spart hohe Karten. Stufe 3 spielt jede Möglichkeit
 * in vielen denkbaren Verteilungen bis zum Rundenende durch und nimmt die mit dem besten Platz.
 *
 * Zum Durchspielen genügt je Sitz die Anzahl der Karten pro Wert (Farben sind egal). i ist der
 * Platz im Wert 3 bis 2 (0 bis 12), h die Höhe, bei einer Revolution also umgekehrt.
 */
export default (kit) => {
  const { rank } = kit;

  function world(state, game) {
    const c = state.hands.map((h) => { const a = Array(13).fill(0); for (const x of h) a[game.ORDER.indexOf(rank(x))] += 1; return a; });
    const t = state.top;
    return { c, left: state.hands.map((h) => h.length), top: t && { i: game.ORDER.indexOf(rank(t.cards[0])), n: t.cards.length, seat: t.seat }, passed: state.passed.slice(), turn: state.turn, order: state.order.slice(), flip: state.umgedreht, vier: state.vier, wieder: state.wieder };
  }
  const high = (w, i) => (w.flip ? 12 - i : i);

  /** Vernünftiger Zug nach Faustregeln: { i, n } oder null (passen). rng streut ein wenig. */
  function habit(w, s, rng) {
    const c = w.c[s]; const own = []; for (let i = 0; i < 13; i++) if (c[i]) own.push(i); own.sort((a, b) => high(w, a) - high(w, b));
    if (!w.top) {
      if (own.length === 1) return { i: own[0], n: c[own[0]] };
      const quad = own.find((i) => c[i] === 4 && w.vier === 'raeumen'); if (quad !== undefined && own.length === 2) return { i: quad, n: 4 };
      if (own.length === 2 && high(w, own[1]) >= 11) return { i: own[1], n: c[own[1]] };   // erst sichern, dann mit dem Rest fertig werden
      const pick = rng && rng() < 0.15 ? 1 : 0; const i = own[pick]; return { i, n: c[i] };
    }
    const { n } = w.top; const beat = high(w, w.top.i); let best = null; let cost = 99; let near = 99;
    for (let k = 0; k < w.left.length; k++) if (k !== s && w.left[k]) near = Math.min(near, w.left[k]);
    for (const i of own) {
      const quad = w.vier === 'raeumen' && c[i] === 4; if (quad && (w.left[s] <= 8 || near <= 3) && n < 4) { if (6 < cost) { cost = 6; best = { i, n: 4 }; } }
      if (c[i] < n || high(w, i) <= beat || (quad && n < 4)) continue;
      if (c[i] === w.left[s] && c[i] === n) return { i, n };
      const x = high(w, i) * 0.6 + (c[i] > n ? 3.2 : 0) + (high(w, i) >= 11 ? 3 : 0); if (x < cost) { cost = x; best = { i, n }; }
    }
    const limit = 8.2 + (near <= 3 ? 4 : 0) + (own.length <= 3 ? 3 : 0) + (rng ? (rng() - 0.5) * 3 : 0);
    return cost <= limit ? best : null;
  }

  function next(w) {
    const n = w.left.length;
    for (let k = 1; k <= n; k++) {
      const s = (w.turn + k) % n;
      if (s === w.top.seat) { clear(w); return; }
      if (w.left[s] && !w.passed[s]) { w.turn = s; return; }
    }
  }
  function clear(w) { const n = w.left.length; let s = w.top.seat; for (let k = 0; k < n && !w.left[s]; k++) s = (s + 1) % n; w.top = null; w.passed.fill(false); w.turn = s; }
  /** Führt einen Zug aus. true, wenn die Runde vorbei ist. */
  function step(w, m) {
    const s = w.turn; if (!m) { w.passed[s] = true; next(w); return false; }
    w.c[s][m.i] -= m.n; w.left[s] -= m.n; w.top = { i: m.i, n: m.n, seat: s }; if (w.wieder) w.passed.fill(false);
    if (m.n === 4 && w.vier === 'revolution') w.flip = !w.flip;
    if (!w.left[s]) { w.order.push(s); const rest = w.left.map((_, k) => k).filter((k) => w.left[k]); if (rest.length === 1) { w.order.push(rest[0]); return true; } }
    if (m.n === 4 && w.vier === 'raeumen') clear(w); else next(w);
    return false;
  }
  const copy = (w) => ({ ...w, c: w.c.map((a) => a.slice()), left: w.left.slice(), top: w.top && { ...w.top }, passed: w.passed.slice(), order: w.order.slice() });

  /** Welche k Karten gibt man zurück? Niedrige Einzelkarten zuerst, Paare bleiben zusammen. */
  function spare(state, seat, k, game, level) {
    const hand = state.hands[seat].slice(); const out = [];
    for (let n = 0; n < k; n++) {
      const worth = (c) => game.ORDER.indexOf(rank(c)) + (level > 1 ? [0, 0, 4.5, 6, 12][hand.filter((x) => rank(x) === rank(c)).length] : 0);
      const c = hand.reduce((a, x) => (worth(x) < worth(a) ? x : a)); out.push(c); hand.splice(hand.indexOf(c), 1);
    }
    return out;
  }

  return {
    choose({ seat, level = 2, rng, legal, game, sample }) {
      const state = sample();
      if (state.phase === 'geben') {
        const k = state.tausch.find((t) => t.an === seat && !t.fertig).karten.length; const want = spare(state, seat, k, game, level); const have = state.wahl[seat];
        const swap = level > 2 && have.find((c) => !want.includes(c));   // nur der Tippgeber korrigiert, was schon gewählt ist
        const more = have.length < k && want.find((c) => !have.includes(c)); return swap || more ? `wahl:${swap || more}` : 'geben';
      }
      const hand = state.hands[seat]; const idOf = (m) => (m ? `leg:${hand.find((c) => rank(c) === game.ORDER[m.i])}:${m.n}` : 'passen');
      const all = game.plays(state, seat).map(({ r, n }) => ({ i: game.ORDER.indexOf(r), n })); const w = world(state, game);
      if (level === 1) {
        if (state.top && rng() < 0.12) return 'passen';
        const low = all.filter((m) => m.n < 4 || state.top?.cards.length === 4).sort((a, b) => high(w, a.i) - high(w, b.i) || a.n - b.n)[0] || all[0]; return idOf(!state.top && rng() < 0.5 ? { i: low.i, n: w.c[seat][low.i] } : low);
      }
      if (level === 2) return idOf(habit(w, seat, null) || (state.top ? null : all[0]));

      const options = state.top ? [null, ...all] : all; if (options.length === 1) return idOf(options[0]);
      const score = options.map(() => 0); const n = w.left.length; const end = performance.now() + 140; let rounds = 0;
      for (; rounds < 400 && (rounds < 12 || performance.now() < end); rounds++) {
        const base = world(sample(), game); const seed = Math.floor(rng() * 2 ** 31);
        options.forEach((m, k) => {
          const x = copy(base); const dice = kit.makeRng(seed); let over = step(x, m);
          for (let g = 0; g < 400 && !over && x.left[seat]; g++) over = step(x, habit(x, x.turn, dice));
          const place = x.order.indexOf(seat); score[k] += n - 1 - (place < 0 ? n - 1 : place) + (place === 0 ? 0.4 : 0);
        });
      }
      let best = 0; for (let k = 1; k < options.length; k++) if (score[k] > score[best] + 1e-9) best = k;
      return legal.some((a) => a.id === idOf(options[best])) ? idOf(options[best]) : idOf(all[0]);
    },
  };
};
