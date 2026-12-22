/* Kleines Testspiel: jeder hat drei geheime Karten, die höchste gewinnt den Stich. */
export default (kit) => {
  const value = (c) => '789TJQKA'.indexOf(kit.rank(c)) * 4 + 'DHSC'.indexOf(kit.suit(c));
  return {
    setup(ctx) {
      const cards = kit.shuffle(kit.buildDeck(ctx.manifest.deck), ctx.rng);
      ctx.emit({ type: 'deal' });
      return {
        n: ctx.players, hands: Array.from({ length: ctx.players }, () => cards.splice(0, 3)), trick: [], wins: Array(ctx.players).fill(0),
        turn: (ctx.dealer + 1) % ctx.players, broken: ctx.options.kaputt, waiting: ctx.options.tausch ? Array.from({ length: ctx.players }, (_, i) => i) : [], toggles: 0,
      };
    },
    turn: (s) => (s.waiting.length ? s.waiting : s.turn),
    auto: (s) => (s.trick.length === s.n ? { id: 'collect', delay: 1000 } : null),
    legal(s, seat) {
      if (s.trick.length === s.n) return [];
      if (s.waiting.length) return s.waiting.includes(seat) ? [{ id: 'ok', label: 'OK' }, { id: 'toggle', label: 'Hin und her' }] : [];
      return seat === s.turn ? s.hands[seat].map((card) => ({ id: `play:${card}`, card })) : [];
    },
    apply(s, seat, id, ctx) {
      if (id === 'toggle') { s.toggles += 1; return; }
      if (id === 'ok') { s.waiting = s.waiting.filter((x) => x !== seat); return; }
      if (id === 'collect') {
        if (s.broken) throw new Error('absichtlich kaputt');
        const winner = s.trick[kit.trickWinner(s.trick.map((t) => t.card), value)].seat;
        s.wins[winner] += 1; s.trick = []; s.turn = winner;
        ctx.emit({ type: 'trick', seat: winner, value: 1 });
        return;
      }
      const card = id.slice(5);
      s.hands[seat] = s.hands[seat].filter((c) => c !== card);
      s.trick.push({ seat, card });
      s.turn = (seat + 1) % s.n;
    },
    view: (s, seat) => ({
      phase: s.waiting.length ? 'confirm' : 'play', prompt: 'Spiel', seats: s.hands.map((h, i) => ({ cards: h.length, tricks: s.wins[i] })),
      zones: [...s.hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat ? h.map((c) => kit.show(c)) : kit.hide(h.length, `h${i}-`) })),
        { id: 'trick', kind: 'trick', cards: s.trick.map((t) => kit.show(t.card, { by: t.seat })) }],
    }),
    result: (s) => (s.trick.length === 0 && s.hands.every((h) => !h.length) ? { points: s.wins.slice(), winners: [0], title: 'Fertig' } : null),
    determinize: (s) => kit.clone(s),
  };
};
