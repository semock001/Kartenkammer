/*
 * Mau-Mau – ausführlich kommentiert, als Vorlage für dein eigenes Spiel.
 *
 * So liest du die Datei: Der Zustand (state) ist ein einfaches Objekt. Jede
 * Funktion beantwortet genau eine Frage: Wer ist dran? Was ist erlaubt? Was
 * passiert dann? Was sieht wer? Ist die Runde vorbei?
 * Das vollständige Format steht in docs/PAKETFORMAT.md.
 */
export default (kit) => {
  const { suit, rank, show, hide, SUIT_NAMES } = kit;

  // Was eine übrig gebliebene Karte den Gewinner an Punkten einbringt.
  const worth = (card) => (rank(card) === 'J' ? 20 : kit.eyes(card) || Number(rank(card)));

  // Passt eine Karte auf den Ablagestapel?
  function fits(state, card) {
    const top = state.pile.at(-1);
    if (state.draw > 0) return state.chain && rank(card) === '7';   // Eine Sieben ist offen: nur eine Sieben hilft
    if (rank(card) === 'J') return rank(top) !== 'J';               // Bube auf alles, nur nicht auf Bube
    return suit(card) === state.suit || rank(card) === rank(top);
  }

  const next = (state, steps = 1) => (state.turn + steps) % state.hands.length;

  // Zieht eine Karte. Ist der Stapel leer, wird die Ablage gemischt.
  function drawCard(state, ctx) {
    if (!state.stock.length) {
      const top = state.pile.pop();
      state.stock = kit.shuffle(state.pile, ctx.rng);
      state.pile = [top];
    }
    return state.stock.pop() || null;
  }

  return {
    /* 1. Karten geben. ctx.rng ist der Zufall – nie Math.random benutzen. */
    setup(ctx) {
      const deck = kit.shuffle(kit.buildDeck(ctx.manifest.deck), ctx.rng);
      const hands = Array.from({ length: ctx.players }, () => deck.splice(0, ctx.options.handkarten));
      const first = deck.pop();
      ctx.emit({ type: 'deal' });
      return {
        phase: 'play', hands, stock: deck, pile: [first], suit: suit(first),
        turn: (ctx.dealer + 1) % ctx.players,
        draw: 0,                                  // wie viele Karten wegen Siebenen zu ziehen sind
        drawn: false,                             // hat der Spieler in diesem Zug schon gezogen?
        chain: ctx.options.siebenerkette, winner: null, steps: 0,
        took: hands.map(() => 0),                 // wie viele Karten jeder gezogen hat
      };
    },

    /* 2. Wer ist dran? */
    turn: (state) => (state.phase === 'end' ? null : state.turn),

    /* 3. Was darf dieser Sitz? Alles, was hier nicht steht, ist verboten. */
    legal(state, seat) {
      if (state.phase === 'end' || seat !== state.turn) return [];
      if (state.phase === 'wish') {
        const group = { de: 'Welche Farbe wünschst du dir?', en: 'Which suit do you want?' };
        return ['C', 'S', 'H', 'D'].map((s) => ({ id: `wish:${s}`, label: SUIT_NAMES[s], icon: s, group }));
      }
      const actions = state.hands[seat].filter((c) => fits(state, c)).map((card) => ({ id: `play:${card}`, card }));
      if (state.draw > 0) actions.push({ id: 'take', card: '?stock0', label: { de: `${state.draw} Karten ziehen`, en: `Draw ${state.draw} cards` }, tone: 'red' });
      else if (!state.drawn) actions.push({ id: 'draw', card: '?stock0', label: { de: 'Karte ziehen', en: 'Draw a card' }, tone: 'blue' });
      else actions.push({ id: 'pass', label: { de: 'Weiter', en: 'Pass' }, tone: 'muted' });
      return actions;
    },

    /* 4. Eine Aktion ausführen. state wird direkt geändert. */
    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(':');
      const hand = state.hands[seat];
      state.steps += 1;

      if (verb === 'play') {
        hand.splice(hand.indexOf(arg), 1);
        state.pile.push(arg);
        state.suit = suit(arg);
        state.drawn = false;
        if (hand.length === 1) ctx.emit({ type: 'say', sound: 'last', seat, text: { de: 'Mau!', en: 'Mau!' } });
        if (hand.length === 0) {
          ctx.emit({ type: 'say', sound: 'done', seat, text: { de: 'Mau-Mau!', en: 'Mau-Mau!' } });
          state.phase = 'end';
          state.winner = seat;
          return;
        }
        if (rank(arg) === 'J') { state.phase = 'wish'; return; }          // Bube: erst Farbe wünschen
        if (rank(arg) === '7') state.draw += 2;                           // Sieben: Nächster zieht zwei
        state.turn = next(state, rank(arg) === '8' ? 2 : 1);              // Acht: Nächster setzt aus
        return;
      }
      if (verb === 'wish') {
        state.suit = arg;
        state.phase = 'play';
        ctx.emit({ type: 'say', sound: 'announce', seat, text: { de: `Ich wünsche mir ${SUIT_NAMES[arg].de}`, en: `I want ${SUIT_NAMES[arg].en.toLowerCase()}` } });
      } else if (verb === 'take') {
        for (let i = 0; i < state.draw; i++) { const c = drawCard(state, ctx); if (c) hand.push(c); }
        if (state.took) state.took[seat] += state.draw;
        state.draw = 0;
      } else if (verb === 'draw') {
        const c = drawCard(state, ctx);
        if (c) hand.push(c);
        if (state.took) state.took[seat] += 1;
        if (c && fits(state, c)) { state.drawn = true; return; }          // passt sie, darf man sie noch legen
      }
      state.drawn = false;
      state.turn = next(state);
      // Notbremse, falls sich alle im Kreis drehen: Dann gewinnt die kleinste Hand.
      if (state.steps > 400) { state.phase = 'end'; state.winner = state.hands.reduce((best, h, i) => (h.length < state.hands[best].length ? i : best), 0); }
    },

    /* Spielhilfe „Foul“: Eine falsche Karte kostet eine Strafkarte. */
    foul(state, seat, ctx) { const c = drawCard(state, ctx); if (c) { state.hands[seat].push(c); ctx.emit({ type: 'bonus', seat, sound: 'draw', text: { de: 'Strafkarte!', en: 'Penalty card!' } }); } },

    /* 5. Ist die Runde vorbei? Der Gewinner bekommt, was die anderen noch auf der Hand haben. */
    result(state) {
      if (state.phase !== 'end') return null;
      const lines = [];
      let total = 0;
      state.hands.forEach((h, i) => {
        if (i === state.winner || !h.length) return;
        const value = kit.sum(h, worth);
        total += value;
        lines.push({ label: { de: `{s${i}}: ${h.length} ${h.length === 1 ? 'Karte' : 'Karten'}`, en: `{s${i}}: ${h.length} ${h.length === 1 ? 'card' : 'cards'}` }, value: `+${value}` });
      });
      // Besondere Erfolge: Name und Text stehen im paket.json unter „feats“, hier je Sitz die geschafften IDs.
      const feats = state.hands.map((h, i) => {
        if (i !== state.winner || h.length) return [];
        return [state.took?.[i] === 0 && 'ohne', state.hands.some((x) => x.length >= 10) && 'berg'].filter(Boolean);
      });
      return {
        ...(feats.some((f) => f.length) ? { feats } : {}),
        points: state.hands.map((_, i) => (i === state.winner ? total : 0)),
        winners: [state.winner],
        title: { de: `{s${state.winner}}: alle Karten los`, en: `{s${state.winner}}: all cards gone` },
        lines,
        total: String(total),
        totalSeat: state.winner,
      };
    },

    /* 6. Was sieht dieser Sitz? Fremde Karten nur mit hide() – nie die echten IDs verraten. */
    view(state, seat) {
      const mine = seat === state.turn;
      const order = (c) => 'CSHD'.indexOf(suit(c)) * 10 + '789TJQKA'.indexOf(rank(c));
      let prompt = { de: `{s${state.turn}} ist dran`, en: `{s${state.turn}} to play` };
      if (state.phase === 'end') prompt = { de: 'Runde beendet', en: 'Round over' };
      else if (mine && state.phase === 'wish') prompt = { de: 'Du hast einen Buben gelegt', en: 'You played a jack' };
      else if (mine && state.draw > 0) prompt = { de: `Eine Sieben! ${state.chain ? 'Leg eine Sieben oder zieh' : 'Zieh'} ${state.draw} Karten`, en: `A seven! ${state.chain ? 'Play a seven or draw' : 'Draw'} ${state.draw} cards` };
      else if (mine && state.drawn) prompt = { de: 'Die gezogene Karte passt. Leg sie oder geh weiter', en: 'The card you drew fits. Play it or pass' };
      else if (mine) prompt = { de: `Du bist dran: ${SUIT_NAMES[state.suit].de} oder gleicher Wert`, en: `Your turn: ${SUIT_NAMES[state.suit].en.toLowerCase()} or the same rank` };
      // Einsteigerhilfe: ein kurzer Satz zur Lage. Wer sie nicht braucht, schaltet sie in der App aus.
      let tip = null;
      if (mine && state.phase === 'wish') tip = { de: 'Wünsch dir die Farbe, von der du die meisten Karten hast.', en: 'Ask for the suit you hold most cards of.' };
      else if (mine && state.phase === 'play') {
        tip = state.draw > 0 ? { de: 'Sieben heißt: Der Nächste zieht zwei Karten, wenn er nicht selbst eine Sieben legt.', en: 'A seven makes the next player draw two, unless they play a seven too.' }
          : { de: 'Bube passt fast immer, Acht lässt den Nächsten aussetzen, Sieben lässt ihn zwei ziehen.', en: 'A jack nearly always fits, an eight skips the next player, a seven makes them draw two.' };
      }
      return {
        phase: state.phase,
        prompt, ...(mine && state.drawn ? { plain: { de: 'Du hast gezogen. Leg eine Karte oder geh weiter', en: 'You have drawn. Play a card or pass' } } : null),
        tip,
        seats: state.hands.map((h, i) => ({ cards: h.length, badges: i === seat ? [] : h.length === 1 ? [{ text: { de: 'Mau', en: 'Mau' }, tone: 'red' }] : [{ text: { de: `${h.length} Karten`, en: `${h.length} cards` }, tone: 'muted' }] })),
        zones: [
          ...state.hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat ? h.slice().sort((a, b) => order(a) - order(b)).map((c) => show(c)) : hide(h.length, `h${i}-`) })),
          { id: 'stock', kind: 'stack', label: { de: 'Ziehstapel', en: 'Draw pile' }, cards: state.stock.length ? hide(1, 'stock') : [], count: state.stock.length },
          { id: 'pile', kind: 'stack', label: { de: 'Ablage', en: 'Discard pile' }, cards: state.pile.slice(-3).map((c) => show(c)) },
        ],
        facts: [{ label: { de: 'Farbe', en: 'Suit' }, value: SUIT_NAMES[state.suit], icon: state.suit }],
      };
    },

    /* 7. Für die KI: Alles, was seat nicht kennt, neu verteilen. Damit spielt die eingebaute KI sofort mit. */
    determinize(state, seat, rng) {
      const s = kit.clone(state);
      const unknown = s.stock.concat(...s.hands.filter((_, i) => i !== seat));
      const cards = kit.shuffle(unknown, rng);
      s.hands = s.hands.map((h, i) => (i === seat ? h : cards.splice(0, h.length)));
      s.stock = cards;
      return s;
    },
  };
};
