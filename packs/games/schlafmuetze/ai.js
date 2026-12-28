/*
 * KI für Schlafmütze. Die Kunst liegt im Reagieren, und wie schnell jemand ist, steht in game.live().
 * Hier geht es nur darum, welche Karte man weitergibt:
 *   1  sammelt, was am häufigsten da ist, und gibt manchmal aus Versehen die falsche her
 *   2  sammelt das Häufigste und gibt immer etwas anderes weiter
 *   3  merkt sich dazu, was vom Nachbarn kommt und was sie selbst weggegeben hat, und bleibt bei einer Sorte
 */
export default (kit) => {
  const { rank } = kit;
  const count = (list, r) => list.filter((x) => x === r).length;

  return {
    choose({ view, legal, seat, level, rng, game, options }) {
      const sign = legal.find((a) => a.id === 'zeichen'); const give = legal.filter((a) => a.card); const { merk } = view; const z = game.ZEICHEN[options.art];
      const hand = view.zones.find((x) => x.owner === seat && x.kind === 'hand').cards.map((c) => c.id); const folge = options.sammeln === 'folge';
      const up = view.seats.some((s, i) => i !== seat && s.badges.some((b) => b.text.de === z.kurz.de));
      if (up || game.best(hand, options.karten, folge).length >= options.karten || !give.length) return sign.id;
      if (merk.impuls < game.LEICHTGLAEUBIG[level - 1]) return sign.id;                         // fällt auf die Finte herein
      const bluff = legal.find((a) => a.id === 'finte'); if (bluff && rng() < 0.05) return bluff.id;

      if (level === 1 && rng() < 0.2) return rng.pick(give).id;
      const keep = game.best(hand, options.karten, folge); const loose = give.filter((a) => !keep.includes(a.card));
      if (!loose.length) return rng.pick(give).id;
      if (keep.length < 3 && merk.gab.length > 5 && rng() < 0.2) return rng.pick(give).id;         // sammeln zwei dasselbe Paar, kommt sonst nie jemand weiter
      if (folge || level < 3) {
        if (level === 1 || folge) return rng.pick(loose).id;
        const single = Math.min(...loose.map((a) => count(hand.map(rank), rank(a.card)))); return rng.pick(loose.filter((a) => count(hand.map(rank), rank(a.card)) === single)).id;
      }
      // Stufe 3: Was der Nachbar loswerden will, kommt eher noch einmal. Was ich weggegeben habe, sammelt vielleicht schon jemand.
      const ranks = hand.filter((c) => c[0] !== 'X').map(rank); const flow = merk.bekam.slice(-6); const sent = merk.gab.slice(-8);
      const worth = (r) => count(ranks, r) * 10 + count(flow, r) * 1.5 - count(sent, r) * 2;
      const list = give.filter((a) => a.card[0] !== 'X').map((a) => ({ a, v: worth(rank(a.card)) + rng() * 0.5 })).sort((x, y) => x.v - y.v);
      return list[0].a.id;
    },
  };
};
