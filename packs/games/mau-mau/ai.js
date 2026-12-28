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
  let PRO = { ...OLD, seven: 0.2, close: 1, wishLack: 0.6, most: 6000, least: 8, cut: 2.6, margin: 0.5, ...tune };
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

  /** Profi: wie Stufe 3, nur mit besseren Faustregeln und so lange, wie die Zeit reicht. Wer deutlich zurückliegt, scheidet aus. */
  function profi({ ids, seat, rng, game, base, r, sample, ms }) {
    const until = performance.now() + ms; const first = habit(game, game.copy(base), rng, r, PRO); let arms = ids.map((id) => ({ id, got: [] })); let n = 0; const own = arms.find((a) => a.id === first) || arms[0];
    const gap = (a, b) => { let m = 0; let q = 0; for (let k = 0; k < n; k++) { const d = a.got[k] - b.got[k]; m += d; q += d * d; } m /= n; return { m, se: Math.sqrt(Math.max(1e-9, q / n - m * m) / n) }; }; const best = () => arms.reduce((a, b) => (gap(b, a).m > 0 ? b : a));
    while (n < PRO.most && arms.length > 1 && (n < PRO.least || performance.now() < until)) {
      const world = n ? sample() : base; const seed = Math.floor(rng() * 2 ** 31); for (const a of arms) { const s = game.copy(world); const dice = kit.makeRng(seed); const ctx = { rng: dice, emit: quiet, options: {} }; game.apply(s, seat, a.id, ctx); a.got.push(playOn(game, s, seat, dice, r, ctx, PRO)); } n += 1;
      if (n >= 40 && n % 20 === 0) { const top = best(); arms = arms.filter((a) => { if (a === top) return true; const g = gap(top, a); return g.m < PRO.cut * g.se; }); }
    }
    const top = arms.length > 1 ? best() : arms[0]; if (top === own || !arms.includes(own)) return top.id; const g = gap(top, own); return g.m > PRO.margin * g.se ? top.id : own.id;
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
