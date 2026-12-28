/*
 * KI für Mau-Mau. Drei Stufen:
 *   1  legt irgendetwas, das passt, und verschläft öfter mal ein „Mau“
 *   2  spielt nach Faustregeln: hohe Karten früh weg, Buben sparen, Siebenen für den, der fast fertig ist
 *   3  spielt jede Möglichkeit in vielen denkbaren Verteilungen bis zum Rundenende durch
 *
 * Gerechnet wird mit den Regeln aus game.js (moves, copy, apply). Neue Hausregeln versteht die KI dadurch von selbst,
 * nur die Faustregeln unten kennen einzelne Karten.
 */
export default (kit) => {
  const { suit } = kit;
  const quiet = () => {};
  const SUITS = ['C', 'S', 'H', 'D'];

  /** Die Karten zu einem Zug: die genannte und, bei mehreren gleichen, weitere desselben Werts. */
  function cardsOf(game, hand, id) { const [, card, n] = id.split(':'); return n ? [card, ...hand.filter((c) => c !== card && game.kind(c) === game.kind(card))].slice(0, +n) : [card]; }

  /** Vernünftiger Zug nach Faustregeln. dice streut ein wenig. */
  function habit(game, s, dice, r) {
    const me = s.turn; const hand = s.hands[me]; const list = game.moves(s);
    if (s.phase === 'wish') {
      let best = 0; let top = -1; for (let i = 0; i < 4; i++) { let v = dice() * 0.5; for (const c of hand) if (suit(c) === SUITS[i] && !game.wishes(c)) v += 1; if (r.art === 'rueckwaerts') v = -v; if (i === 0 || v > top) { top = v; best = i; } }
      return list[best];
    }
    const back = r.art === 'rueckwaerts'; const near = s.hands[game.next(s, me)].length; const two = s.hands.length === 2; let best = null; let top = -1e9;
    for (const id of list) {
      if (!id.startsWith('play')) continue;
      const cards = cardsOf(game, hand, id); const card = cards[0]; const left = hand.length - cards.length; let v = dice() * 1.5;
      if (left === 0) v += back ? -100 : 100;
      let follow = 0; for (const c of hand) if (!cards.includes(c)) { if (suit(c) === suit(card) || game.kind(c) === game.kind(card)) follow += 1; if (r.ende !== 'alles' && !back && game.wishes(c)) v -= left < 4 ? 3 : 0; }
      if (back) v += (game.wishes(card) ? 6 : 0) - follow * 2 - cards.length * 8 - game.penalty(r, card) - (game.skips(r, card) ? 2 : 0);   // was immer passt, zwingt später zum Legen
      else {
        v += follow * 1.6 + (cards.length - 1) * 8;
        if (game.wishes(card)) v -= left > 1 ? 9 : 2; else v += game.worth(card) * 0.3;
        if (game.penalty(r, card)) v += near <= 2 ? 10 : 0.5;
        if (game.skips(r, card)) v += (near <= 2 ? 8 : 0.5) + (two ? 3 : 0);
        if (card[1] === 'A' && r.ass === 'nochmal') v += follow ? 4 : 0;
        if (card[1] === 'T' && r.zehn === 'wandern') v += (near - left) * 3;
      }
      if (v > top) { top = v; best = id; }
    }
    return best || list[list.length - 1];
  }

  /** Spielt die Runde nach Faustregeln zu Ende und sagt, was sie für seat wert war. */
  function playOn(game, s, seat, dice, r, ctx) {
    for (let k = 0; k < 160 && s.phase !== 'end'; k++) {
      if (r.art === 'letzter' && !s.hands[seat].length) break;
      game.apply(s, s.turn, habit(game, s, dice, r), ctx);
    }
    const n = s.hands.length;
    if (r.art === 'letzter') { const at = s.out.indexOf(seat); return at >= 0 ? n - at : -s.hands[seat].length * 0.05; }
    if (s.phase !== 'end') return -kit.sum(s.hands[seat], r.art === 'rueckwaerts' ? () => -0.01 : game.worth) * 0.5;
    const { points } = game.result(s); return points[seat] - (kit.sum(points) - points[seat]) / (n - 1);
  }

  return {
    choose({ legal, seat, level, rng, game, view, sample }) {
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

      const ids = [...own, ...(r.art === 'rueckwaerts' ? [] : thrown)].map((a) => a.id); const score = ids.map(() => 0); let rounds = 0;
      while (rounds < 260 && (rounds < 6 || performance.now() - start < 115)) {
        const world = rounds ? sample() : base; const seed = Math.floor(rng() * 2 ** 31);
        ids.forEach((id, k) => { const s = game.copy(world); const dice = kit.makeRng(seed); const ctx = { rng: dice, emit: quiet, options: {} }; game.apply(s, seat, id, ctx); score[k] += playOn(game, s, seat, dice, r, ctx); });
        rounds += 1;
      }
      let best = 0; for (let k = 1; k < ids.length; k++) if (score[k] > score[best] + 1e-9) best = k; return ids[best];
    },
  };
};
