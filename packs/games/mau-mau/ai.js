/*
 * KI für Mau-Mau. Vier Stufen:
 *   1  legt irgendetwas, das passt, und verschläft öfter mal ein „Mau“
 *   2  spielt nach Faustregeln: hohe Karten früh weg, Buben sparen, Siebenen für den, der fast fertig ist
 *   3  spielt jede Möglichkeit in vielen denkbaren Verteilungen bis zum Rundenende durch
 *   4  („Profi“) nimmt sich dafür mehr Zeit und gibt sie den Zügen, die noch im Rennen sind
 *
 * Gerechnet wird mit den Regeln aus game.js (moves, copy, apply). Neue Hausregeln versteht die KI dadurch von selbst,
 * nur die Faustregeln unten kennen einzelne Karten.
 */
export default (kit, tune) => {
  const { suit } = kit;
  const quiet = () => {};
  const SUITS = ['C', 'S', 'H', 'D'];

  /** Die Karten zu einem Zug: die genannte und, bei mehreren gleichen, weitere desselben Werts. */
  function cardsOf(game, hand, id) { const [, card, n] = id.split(':'); return n ? [card, ...hand.filter((c) => c !== card && game.kind(c) === game.kind(card))].slice(0, +n) : [card]; }

  /*
   * Gewichte der Faustregeln. OLD spielen die Stufen 2 und 3, PRO hat sich im Selbstspiel gegen OLD durchgesetzt und spielt in Profis gedachten Partien.
   * follow: Anschlusskarten auf der Hand, more: mehrere auf einmal, wish, wishEnd: Wünscher sparen, worth: Teures zuerst, seven, sevenNear, skip,
   * skipNear, duo: Strafkarten und Aussetzen, vor allem wenn der Nächste fast fertig ist (höchstens close Karten), wishLack: eine Farbe wünschen, die dem Nächsten fehlt.
   */
  const OLD = { follow: 1.6, more: 8, wish: 9, wishEnd: 2, worth: 0.3, seven: 0.5, sevenNear: 10, skip: 0.5, skipNear: 8, duo: 3, close: 2, noise: 1.5, wishLack: 0 };
  let PRO = { ...OLD, seven: 0.2, close: 1, wishLack: 0.6, most: 6000, least: 12, cut: 2.6, margin: 0.5, ...tune };
  /** Welche Farbe hat der Nächste wohl nicht? Wer ziehen musste, hatte sie nicht. */
  function missing(game, s, me) { const p = game.next(s, me); const m = s.mies?.[p]; return m && m.n > 0 && m.n >= s.hands[p].length - 1 ? m.s : null; }
  /** Vernünftiger Zug nach Faustregeln. dice streut ein wenig. */
  function habit(game, s, dice, r, W = OLD) {
    const me = s.turn; const hand = s.hands[me]; const list = game.moves(s);
    if (s.phase === 'wish') {
      let best = 0; let top = -1; for (let i = 0; i < 4; i++) { let v = dice() * 0.5; for (const c of hand) if (suit(c) === SUITS[i] && !game.wishes(c)) v += 1; if (W.wishLack && r.art !== 'rueckwaerts' && missing(game, s, me) === SUITS[i]) v += W.wishLack; if (r.art === 'rueckwaerts') v = -v; if (i === 0 || v > top) { top = v; best = i; } }
      return list[best];
    }
    const back = r.art === 'rueckwaerts'; const near = s.hands[game.next(s, me)].length; const two = s.hands.length === 2; let best = null; let top = -1e9;
    for (const id of list) {
      if (!id.startsWith('play')) continue;
      const cards = cardsOf(game, hand, id); const card = cards[0]; const left = hand.length - cards.length; let v = dice() * W.noise;
      if (left === 0) v += back ? -100 : 100;
      let follow = 0; for (const c of hand) if (!cards.includes(c)) { if (suit(c) === suit(card) || game.kind(c) === game.kind(card)) follow += 1; if (r.ende !== 'alles' && !back && game.wishes(c)) v -= left < 4 ? 3 : 0; }
      if (back) v += (game.wishes(card) ? 6 : 0) - follow * 2 - cards.length * 8 - game.penalty(r, card) - (game.skips(r, card) ? 2 : 0);   // was immer passt, zwingt später zum Legen
      else {
        v += follow * W.follow + (cards.length - 1) * W.more;
        if (game.wishes(card)) v -= left > 1 ? W.wish : W.wishEnd; else v += game.worth(card) * W.worth;
        if (game.penalty(r, card)) v += near <= W.close ? W.sevenNear : W.seven;
        if (game.skips(r, card)) v += (near <= W.close ? W.skipNear : W.skip) + (two ? W.duo : 0);
        if (card[1] === 'A' && r.ass === 'nochmal') v += follow ? 4 : 0;
        if (card[1] === 'T' && r.zehn === 'wandern') v += (near - left) * 3;
      }
      if (v > top) { top = v; best = id; }
    }
    return best || list[list.length - 1];
  }

  /** Spielt die Runde nach Faustregeln zu Ende und sagt, was sie für seat wert war. */
  function playOn(game, s, seat, dice, r, ctx, W) {
    for (let k = 0; k < 160 && s.phase !== 'end'; k++) {
      if (r.art === 'letzter' && !s.hands[seat].length) break;
      game.apply(s, s.turn, habit(game, s, dice, r, W), ctx);
    }
    const n = s.hands.length;
    if (r.art === 'letzter') { const at = s.out.indexOf(seat); return at >= 0 ? n - at : -s.hands[seat].length * 0.05; }
    if (s.phase !== 'end') return -kit.sum(s.hands[seat], r.art === 'rueckwaerts' ? () => -0.01 : game.worth) * 0.5;
    const { points } = game.result(s); return points[seat] - (kit.sum(points) - points[seat]) / (n - 1);
  }

  /* ---------------------------------------------------------------- */
  /* Profi: eine eigene schnelle Welt für die üblichen Regeln            */
  /* ---------------------------------------------------------------- */
  /*
   * Ein Blatt aus 32 Karten passt in eine Zahl: Bit Farbe × 8 + Höhe (Sieben 0 … Bube 4 … Ass 7). Was passt, ist dann eine einzige Verknüpfung, und
   * eine Runde dauert nur noch wenige Mikrosekunden. Für ungewohnte Hausregeln (known) spielt weiter apply() aus game.js.
   */
  const LOW = '789TJQKA'; const bitOf = (c) => 1 << (SUITS.indexOf(c[0]) * 8 + LOW.indexOf(c[1])); const PTS = [7, 8, 9, 10, 20, 3, 4, 11]; const SUIT = [0xff, 0xff00, 0xff0000, 0xff000000 | 0]; const RANK = Array.from({ length: 8 }, (_, k) => (0x01010101 << k) | 0); const J = RANK[4];
  const ones = (x) => { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };
  const known = (r, state) => r.art === 'klassisch' && !r.mehrere && !r.reinwerfen && r.joker === 'ohne' && r.ass === 'normal' && !r.neunpasst && r.richtung === 'nie' && r.zehn === 'normal' && r.strafkoenig === 'keiner' && r.abwehr === 'nein' && !r.achterkette && !r.strafelegen && !r.ziehschluss && r.ziehen === '1' && !r.bubedoppelt && !r.mischendoppelt && !state.vorab && !state.skip && kit.sum(state.hands, (h) => h.length) + state.stock.length + state.pile.length === 32;
  function makeWorld(n, r, Ws) {
    const hand = new Int32Array(n); const size = new Uint8Array(n); const stock = new Int32Array(32); let deep = 0; let under = 0; let suitOn = 0; let top = 0; let last = 0; let draw = 0; let turn = 0; let over = false; let winner = -1; let seed = 1; let steps = 0; let W = Ws[0];
    const rand = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
    function pull() { if (!deep) { for (let m = under; m; m &= m - 1) stock[deep++] = m & -m; under = 0; for (let i = deep - 1; i > 0; i--) { const j = (rand() * (i + 1)) | 0; const t = stock[i]; stock[i] = stock[j]; stock[j] = t; } } return deep ? stock[--deep] : 0; }
    /** Alles, was gerade passt. */
    function fits() { if (draw) return r.siebenerkette ? RANK[0] : 0; const m = SUIT[suitOn] | RANK[top]; return r.bube === 'immer' ? m | J : r.bube === 'nichtbube' ? (top === 4 ? m & ~J : m | J) : m; }
    const take = (p, k) => { for (let i = 0; i < k; i++) { const c = pull(); if (!c) return; hand[p] |= c; size[p] += 1; } };
    const next = (p, k = 1) => { turn = (p + k) % n; };
    function wish(p) { let best = 0; let high = -1; for (let s = 0; s < 4; s++) { const v = ones(hand[p] & SUIT[s] & ~J) + rand() * 0.5 - ones(SUIT[s] & ~(hand[p] | under | last)) * W.rareWish; if (v > high) { high = v; best = s; } } suitOn = best; }
    /** p legt die Karte c (ein Bit). keep: Die Farbe wünscht sich jemand anders. */
    function put(p, c, keep) {
      const at = 31 - Math.clz32(c); hand[p] &= ~c; size[p] -= 1; under |= last; last = c; suitOn = at >> 3; top = at & 7; if (!size[p]) { over = true; winner = p; return; } if (top === 0) draw += 2; if (top === 4 && !keep) wish(p); next(p, top === 1 ? 2 : 1);
    }
    /** Die beste passende Karte nach Faustregel. rare: Am besten liegt danach etwas, worauf von den ungesehenen Karten wenige passen. */
    function best(p, m) {
      const h = hand[p]; const left = size[p] - 1; const near = size[(p + 1) % n]; const rest = ~(h | under | last); let pick = 0; let high = -1e9;
      for (; m; m &= m - 1) {
        const c = m & -m; const at = 31 - Math.clz32(c); const k = at & 7; let v = rand() * W.noise + ones((SUIT[at >> 3] | RANK[k]) & h & ~c) * W.follow;
        if (k === 4) v -= left > 1 ? W.wish : W.wishEnd; else v += PTS[k] * W.worth - ones((SUIT[at >> 3] | RANK[k]) & rest) * W.rare; if (k === 0) v += near <= W.close ? W.sevenNear : W.seven; if (k === 1) v += (near <= W.close ? W.skipNear : W.skip) + (n === 2 ? W.duo : 0);
        if (v > high) { high = v; pick = c; }
      } return pick;
    }
    const plays = (p) => { const m = hand[p] & fits(); return size[p] === 1 && r.ende !== 'alles' ? m & ~(r.ende === 'bube' ? J : J | RANK[0] | RANK[1]) : m; };
    /** Zieht oder nimmt die Strafe. Passt die gezogene Karte, wird sie gleich gelegt. */
    function fetch(p) { if (draw) { take(p, draw); draw = 0; next(p); return; } const c = pull(); if (c) { hand[p] |= c; size[p] += 1; if (c & fits()) { put(p, best(p, plays(p))); return; } } next(p); }
    function step() { const p = turn; W = Ws[p] || Ws[0]; const m = plays(p); if (m) put(p, best(p, m)); else fetch(p); if (++steps > 200) over = true; }
    const worth = (h) => { let v = 0; for (let m = h; m; m &= m - 1) v += PTS[(31 - Math.clz32(m & -m)) & 7]; return v; };
    /** Punkte von p minus der Schnitt der anderen. */
    function value(p) { if (winner < 0) return -worth(hand[p]) * 0.5; let all = 0; for (let i = 0; i < n; i++) all += worth(hand[i]); if (r.wertung === 'sieg') all = 1; if (r.wertung === 'strafe') { const own = worth(hand[p]); return (all - own) / (n - 1) - own; } return p === winner ? all : -all / (n - 1); }
    return { hand, size, stock, put, fetch, next, value, plays, step, get over() { return over; }, get turn() { return turn; }, set suit(s) { suitOn = s; }, set(o) { deep = o.deep; under = o.under; suitOn = o.suit; top = o.top; last = o.last; draw = o.draw; turn = o.turn; seed = o.seed | 0 || 1; steps = 0; over = false; winner = -1; }, run() { while (!over) step(); } };
  }
  const FAST = { follow: 0.45, wish: 9, wishEnd: 0.6, worth: 0.15, seven: -2.2, sevenNear: 9, skip: 0.5, skipNear: 8, duo: 3, close: 1, noise: 1.5, rare: 0.78, rareWish: 0.15 };      // Gewichte aus dem Selbstspiel. Eine Sieben hebt man auf, bis der Nächste fast fertig ist
  /**
   * Profi: wie Stufe 3, nur mit viel mehr Verteilungen und so lange, wie die Zeit reicht. Wer deutlich zurückliegt, scheidet aus. Bei den üblichen
   * Regeln rechnet die schnelle Welt, und jede gedachte Verteilung wird mit mehreren Reihenfolgen des Stapels gespielt.
   * Gemischt wird er immer noch einmal: sample() verteilt zuerst, was jemand nicht haben kann, und das läge sonst obenauf.
   */
  function profi({ ids, seat, rng, game, base, r, sample, ms }) {
    const until = performance.now() + ms; const first = habit(game, game.copy(base), rng, r, PRO); let arms = ids.map((id) => ({ id, got: [] })); let n = 0; let check = 40; const own = arms.find((a) => a.id === first) || arms[0]; const quick = known(r, base) && quickly(base, seat, r, rng);
    const gap = (a, b) => { let m = 0; let q = 0; for (let k = 0; k < n; k++) { const d = a.got[k] - b.got[k]; m += d; q += d * d; } m /= n; return { m, se: Math.sqrt(Math.max(1e-9, q / n - m * m) / n) }; }; const best = () => arms.reduce((a, b) => (gap(b, a).m > 0 ? b : a));
    while (n < PRO.most * (quick ? 6 : 1) && arms.length > 1 && (n < PRO.least || performance.now() < until)) {
      const world = n ? sample() : game.copy(base); world.stock = kit.shuffle(world.stock, rng); if (quick) n += quick(world, arms); else { const seed = Math.floor(rng() * 2 ** 31); for (const a of arms) { const s = game.copy(world); const dice = kit.makeRng(seed); const ctx = { rng: dice, emit: quiet, options: {} }; game.apply(s, seat, a.id, ctx); a.got.push(playOn(game, s, seat, dice, r, ctx, PRO)); } n += 1; }
      if (n >= check) { check = n * 1.3; const top = best(); arms = arms.filter((a) => { if (a === top) return true; const g = gap(top, a); return g.m < PRO.cut * g.se; }); }
    }
    const top = arms.length > 1 ? best() : arms[0]; if (top === own || !arms.includes(own)) return top.id; const g = gap(top, own); return g.m > PRO.margin * g.se ? top.id : own.id;
  }
  /** Spielt eine gedachte Verteilung in der schnellen Welt: jeden Zug mit denselben Karten, sechsmal mit anderem Stapel. */
  function quickly(base, seat, r, rng) {
    const n = base.hands.length; const w = makeWorld(n, r, [FAST]); const at = SUITS.indexOf(base.suit); const last = bitOf(base.pile.at(-1)); const top = LOW.indexOf(base.pile.at(-1)[1]); let under = 0; for (const c of base.pile.slice(0, -1)) under |= bitOf(c);
    return (world, arms) => {
      const hands = world.hands.map((h) => h.reduce((m, c) => m | bitOf(c), 0)); const deck = world.stock.map(bitOf);
      for (let k = 0; k < 6; k++) {
        const seed = 1 + Math.floor(rng() * 2 ** 31); for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = deck[i]; deck[i] = deck[j]; deck[j] = t; }
        for (const a of arms) {
          for (let p = 0; p < n; p++) { w.hand[p] = hands[p]; w.size[p] = world.hands[p].length; } w.stock.set(deck); w.set({ deep: deck.length, under, suit: at, top, last, draw: world.draw, turn: seat, seed });
          const [verb, arg] = a.id.split(':'); if (verb === 'play') w.put(seat, bitOf(arg)); else if (verb === 'wish') { w.suit = SUITS.indexOf(arg); w.next(seat); } else if (verb === 'pass') w.next(seat); else w.fetch(seat); w.run(); a.got.push(w.value(seat));
        }
      } return 6;
    };
  }

  const BASIS = PRO; const PROBE = (o, level) => { const p = o?.probe; PRO = p ? { ...BASIS, ...(level > 4 ? p.b : p.a) } : BASIS; };
  return {
    top: 4, lab: { habit, OLD },
    choose({ legal, seat, level, rng, game, view, sample, ms = 400, options }) {
      PROBE(options, level);
      const has = (id) => legal.some((a) => a.id === id); const awake = view.merk?.impuls ?? 1; const hand = view.zones.find((z) => z.id === `hand${seat}`).cards.map((c) => c.id);
      if (has('mau') && hand.length === 1 && awake >= game.VERGISST[level - 1]) return 'mau';
      if (has('erwischt') && awake >= game.SCHLAEFT[level - 1]) return 'erwischt';
      const thrown = legal.filter((a) => a.id.startsWith('rein')); const own = legal.filter((a) => !['mau', 'erwischt'].includes(a.id) && !a.id.startsWith('rein'));
      if (!own.length) return (thrown[0] || legal[0]).id;                            // nicht am Zug: dieselbe Karte ist immer ein Geschenk
      if (own.length === 1 && !thrown.length) return own[0].id;

      if (level === 1) {
        const cards = own.filter((a) => a.card && a.id.startsWith('play')); if (!cards.length || rng() < 0.08) return rng.pick(own).id;
        const single = cards.filter((a) => a.id.split(':').length < 3); return rng.pick(rng() < 0.7 && single.length ? single : cards).id;
      }
      const start = performance.now(); const base = sample(); const r = game.rules(base);
      if (level === 2) return habit(game, base, rng, r);

      const ids = [...own, ...(r.art === 'rueckwaerts' ? [] : thrown)].map((a) => a.id); if (level > 3) return profi({ ids, seat, rng, game, base, r, sample, ms }); const score = ids.map(() => 0); let rounds = 0;
      while (rounds < 260 && (rounds < 6 || performance.now() - start < 115)) {
        const world = rounds ? sample() : base; const seed = Math.floor(rng() * 2 ** 31);
        ids.forEach((id, k) => { const s = game.copy(world); const dice = kit.makeRng(seed); const ctx = { rng: dice, emit: quiet, options: {} }; game.apply(s, seat, id, ctx); score[k] += playOn(game, s, seat, dice, r, ctx); });
        rounds += 1;
      }
      let best = 0; for (let k = 1; k < ids.length; k++) if (score[k] > score[best] + 1e-9) best = k; return ids[best];
    },
  };
};
