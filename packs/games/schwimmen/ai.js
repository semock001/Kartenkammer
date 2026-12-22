/* KI für Schwimmen: rechnet jeden Tausch durch und schätzt an zufälligen Verteilungen, ob sich Klopfen lohnt. CC0-1.0 */
export default (kit) => {
  const { suit, rank } = kit;
  const CARE = 0.3;   // Gewicht dafür, dem Nächsten nichts Gutes hinzulegen
  const worth = (c) => (rank(c) === 'A' ? 11 : 'TJQK'.includes(rank(c)) ? 10 : Number(rank(c)));
  const value = (h) => (h.every((c) => rank(c) === rank(h[0])) ? (rank(h[0]) === 'A' ? 32 : 30.5) : Math.max(...kit.SUITS.map((s) => kit.sum(h.filter((c) => suit(c) === s), worth))));

  /** Aussicht: ein Paar in einer Farbe oder zwei Gleiche sind mehr wert als ihr Augenblickswert. */
  function hope(h) {
    let extra = 0;
    for (const s of kit.SUITS) { const same = h.filter((c) => suit(c) === s); if (same.length === 2) extra = Math.max(extra, kit.sum(same, worth) * 0.32); }
    const pairs = h.some((c, i) => h.some((d, j) => j > i && rank(d) === rank(c)));
    return value(h) + extra + (pairs ? 1.5 : 0);
  }
  const swaps = (hand, table) => hand.flatMap((own) => table.map((open) => ({ own, open, hand: hand.map((c) => (c === own ? open : c)) })));
  const greedy = (hand, table) => Math.max(value(hand), value(table), ...swaps(hand, table).map((x) => value(x.hand)));

  return {
    choose({ legal, seat, level, rng, sample }) {
      const id = (x) => legal.find((a) => a.id === x)?.id;
      const state = sample();                                   // Offenes stimmt, Verdecktes ist gewürfelt
      const hand = state.hands[seat];
      if (id('behalten')) return value(hand) >= (level === 1 ? 18 : 21) ? 'behalten' : 'nehmen';

      const { table } = state;
      const judge = level === 1 || state.knocker !== null ? value : hope;
      const noise = () => (level === 1 ? rng() * 9 : 0);
      const picked = legal.find((a) => a.selected);
      const options = swaps(hand, table).filter((x) => !picked || picked.card === x.own || picked.card === x.open);
      // Stufe 3 achtet darauf, was sie dem Nächsten hinlegt (geschätzt aus zufälligen Verteilungen seiner Hand).
      const seats = state.lives.length; let after = seat; do after = (after + 1) % seats; while (state.lives[after] < 0);
      const guesses = level === 3 ? Array.from({ length: 10 }, (_, k) => (k ? sample() : state).hands[after]) : [];
      const gift = (t) => (guesses.length ? CARE * kit.sum(guesses, (h) => greedy(h, t)) / guesses.length : 0);
      const best = options.map((x) => ({ ...x, n: judge(x.hand) + noise() - gift(table.map((c) => (c === x.open ? x.own : c))) })).reduce((a, b) => (b.n > a.n ? b : a));
      if (picked) return id(picked.card === best.own ? `tisch:${best.open}` : `hand:${best.own}`);

      const now = value(hand);
      const stay = judge(hand) + noise() - gift(table);
      const all = judge(table) + noise() - gift(hand);

      // Klopfen: Wie oft hätte ich das kleinste Blatt, wenn alle noch einmal gut tauschen?
      if (id('klopfen') && now >= 20) {
        const others = state.lives.map((_, i) => i).filter((i) => i !== seat && state.lives[i] >= 0);
        if (level === 1) { if (now >= 23 && rng() < 0.5) return 'klopfen'; } else {
          const n = level === 3 ? 70 : 25; let lost = 0;
          for (let k = 0; k < n; k++) {
            const s = k ? sample() : state; let open = s.table; let low = Infinity;
            for (const o of others) { const v = greedy(s.hands[o], open); low = Math.min(low, v); if (level === 3) open = replace(s.hands[o], open); }
            if (now < low) lost += 1; else if (now === low) lost += 0.7;
          }
          const brave = level === 2 ? 0.75 : others.length === 1 ? 0.42 : 0.3;   // ausprobiert: wer vorsichtiger klopft, überlebt länger
          if (lost / n < brave / (others.length + 1)) return 'klopfen';
        }
      }
      if (Math.max(best.n, all) <= stay + (level === 3 ? 0.4 : 0)) return id('schieben');
      return all > best.n ? id('alle') : id(`hand:${best.own}`);
    },
  };

  /** Tischkarten, nachdem jemand seinen besten Tausch gemacht hat. */
  function replace(hand, table) {
    let best = { v: value(hand), table };
    if (value(table) > best.v) best = { v: value(table), table: hand };
    for (const x of swaps(hand, table)) { const v = value(x.hand); if (v > best.v) best = { v, table: table.map((c) => (c === x.open ? x.own : c)) }; }
    return best.table;
  }
};
