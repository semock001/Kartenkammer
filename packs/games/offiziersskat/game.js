/*
 * Bauernskat (Offiziersskat) – Skat für zwei.
 *
 * Dieses Paket ist zugleich die kommentierte Vorlage für eigene Stichspiele.
 * Ablauf: Vorhand sieht 4 offene Karten und wählt Trumpf → der Geber darf
 * Kontra sagen → Rest wird gegeben → 16 Stiche mit Bedienpflicht → Abrechnung.
 */
export default (kit) => {
  const { suit, rank, eyes, show, clone, SUIT_NAMES } = kit;

  const BASE = { C: 12, S: 11, H: 10, D: 9, G: 24 };
  const ORDER = { 7: 0, 8: 1, 9: 2, Q: 3, K: 4, T: 5, A: 6 };
  const JACKS = { D: 0, H: 1, S: 2, C: 3 };
  const TRUMP_NAME = { ...SUIT_NAMES, G: { de: 'Grand', en: 'Grand' } };

  const isTrump = (card, trump) => rank(card) === 'J' || suit(card) === trump;

  /** Stärke einer Karte im Stich. -1: kann nicht stechen. */
  const power = (trump) => (card, lead) => {
    if (rank(card) === 'J') return 200 + JACKS[suit(card)];
    if (suit(card) === trump) return 100 + ORDER[rank(card)];
    if (!isTrump(lead, trump) && suit(card) === suit(lead)) return ORDER[rank(card)];
    return -1;
  };

  /** Muss auf lead bedient werden – passt card dazu? */
  const follows = (card, lead, trump) =>
    isTrump(lead, trump) ? isTrump(card, trump) : !isTrump(card, trump) && suit(card) === suit(lead);

  /** Offen liegende, spielbare Karten eines Sitzes. */
  const openCards = (state, seat) => state.slots[seat].filter((s) => s.top && s.open).map((s) => s.top);

  function playable(state, seat) {
    const cards = openCards(state, seat);
    if (!state.trick.length) return cards;
    const must = cards.filter((c) => follows(c, state.trick[0].card, state.trump));
    return must.length ? must : cards;
  }

  /** Alle Karten, die ein Sitz bisher gezeigt hat (offen oder gespielt). */
  const seen = (state, seat) => state.played[seat].concat(openCards(state, seat));

  /**
   * Spitzen des Ansagers: Buben ohne Lücke ab Kreuz, „mit“ oder „ohne“.
   * Solange Buben verdeckt liegen, zählt nur, was schon feststeht. Der Wert
   * steigt also während des Spiels – und verrät nichts über verdeckte Karten.
   */
  function matadors(state) {
    const mine = seen(state, state.declarer);
    const yours = seen(state, 1 - state.declarer);
    const has = ['C', 'S', 'H', 'D'].map((s) => (mine.includes(`${s}J.0`) ? true : yours.includes(`${s}J.0`) ? false : null));
    let n = 1;
    while (n < 4 && has[0] !== null && has[n] === has[0]) n++;
    return { with: has[0], n };
  }

  function value(state) {
    const factor = (matadors(state).n + 1) * state.kontra;
    return { base: BASE[state.trump], factor, total: BASE[state.trump] * factor };
  }

  /** Einsteigerhilfe: ein Satz, der das Fachwort oder die Idee erklärt. */
  function tip(state, seat) {
    const { phase, trump, trick } = state;
    if (phase === 'trump') return { de: 'Trumpf schlägt alle anderen Karten. Die vier Buben sind immer Trumpf, egal was du wählst.', en: 'Trumps beat all other cards. The four jacks are always trumps, whatever you choose.' };
    if (phase === 'kontra' || phase === 're') return { de: 'Das verdoppelt den Wert der Runde. Gut, wenn deine offenen Karten stärker sind.', en: 'This doubles the value of the round. Good if your open cards are stronger.' };
    if (phase !== 'play') return null;
    if (!trick.length) {
      return state.tricks[0] + state.tricks[1] < 4
        ? { de: 'Ausspielen heißt: Du legst die erste Karte. Wer die höhere legt, bekommt beide.', en: 'To lead means you play the first card. The higher card takes both.' }
        : { de: seat === state.declarer ? 'Du brauchst 61 der 120 Augen. Ass zählt 11, Zehn 10.' : 'Dir reichen 60 der 120 Augen. Ass zählt 11, Zehn 10.', en: seat === state.declarer ? 'You need 61 of the 120 card points. An ace is worth 11, a ten 10.' : '60 of the 120 card points are enough for you. An ace is worth 11, a ten 10.' };
    }
    const lead = trick[0].card;
    const mine = openCards(state, seat);
    if (mine.some((c) => follows(c, lead, trump))) {
      if (isTrump(lead, trump)) return trump === 'G' ? { de: 'Beim Grand sind nur die vier Buben Trumpf.', en: 'In grand only the four jacks are trumps.' } : { de: `Trumpf sind alle ${SUIT_NAMES[trump].de}-Karten und die vier Buben.`, en: `Trumps are all ${SUIT_NAMES[trump].en.toLowerCase()} and the four jacks.` };
      return { de: 'Bedienen heißt: dieselbe Farbe legen. Die Zehn schlägt König und Dame.', en: 'You must follow suit. The ten beats king and queen.' };
    }
    if (!isTrump(lead, trump) && mine.includes(`${suit(lead)}J.0`)) return { de: `Der ${SUIT_NAMES[suit(lead)].de}-Bube zählt als Trumpf, nicht als ${SUIT_NAMES[suit(lead)].de}.`, en: `The jack of ${SUIT_NAMES[suit(lead)].en.toLowerCase()} counts as a trump, not as ${SUIT_NAMES[suit(lead)].en.toLowerCase()}.` };
    return isTrump(lead, trump) ? { de: 'Ohne Trumpf bekommst du diesen Stich nicht. Wirf etwas Wertloses ab.', en: 'Without a trump you cannot win this trick. Throw away something worthless.' } : { de: 'Mit Trumpf gewinnst du den Stich, mit allem anderen verlierst du ihn.', en: 'A trump wins the trick, anything else loses it.' };
  }

  return {
    /** Begründet einen Tipp in einem halben Satz. */
    explain(state, seat, actionId) {
      const [verb, card] = actionId.split(/:(.*)/);
      if (verb === 'trump') return { de: 'davon hast du die stärksten Karten', en: 'you hold the strongest cards there' };
      if (verb === 'weiter') return { de: 'dein Blatt ist nicht stark genug', en: 'your cards are not strong enough' };
      if (verb === 'kontra' || verb === 're') return { de: 'deine offenen Karten sind stärker', en: 'your open cards are stronger' };
      if (verb !== 'play') return null;
      if (!state.trick.length) {
        if (isTrump(card, state.trump)) return { de: 'so verliert dein Gegner Trumpf', en: 'your opponent loses trumps this way' };
        return rank(card) === 'A' ? { de: 'das Ass ist die höchste Karte der Farbe', en: 'the ace is the highest card of its suit' } : { de: 'damit gibst du wenig preis', en: 'this gives little away' };
      }
      const cards = [state.trick[0].card, card];
      return kit.trickWinner(cards, power(state.trump)) === 1 ? { de: `damit holst du ${kit.sum(cards, eyes)} Augen`, en: `this wins ${kit.sum(cards, eyes)} card points` } : { de: 'den Stich bekommst du nicht, wirf wenig weg', en: 'you cannot win this trick, throw little away' };
    },

    setup(ctx) {
      const cards = kit.shuffle(kit.buildDeck(ctx.manifest.deck), ctx.rng);
      const dealer = ctx.dealer;
      const declarer = 1 - dealer;
      // Je Sitz 8 Plätze: unten verdeckt, oben offen. Die zweite Reihe (Platz 4–7)
      // und die obere Reihe des Gebers werden erst nach der Ansage sichtbar.
      const slots = [[], []];
      for (let seat = 0; seat < 2; seat++) {
        for (let i = 0; i < 8; i++) slots[seat].push({ under: cards.pop(), top: cards.pop(), open: false });
      }
      for (let i = 0; i < 4; i++) slots[declarer][i].open = true;
      ctx.emit({ type: 'deal' });
      return {
        phase: 'trump', dealer, declarer, simple: ctx.options.wertung === 'einfach', allowKontra: ctx.options.kontra,
        slots, trump: null, kontra: 1, turn: declarer, trick: [], eyes: [0, 0], tricks: [0, 0],
        played: [[], []], last: null, flip: [],
      };
    },

    turn: (state) => (state.phase === 'end' ? null : state.turn),

    auto(state) {
      if (state.phase === 'dealing') return { id: 'deal', delay: 700 };
      if (state.trick.length === 2) return { id: 'collect', delay: 1100 };
      if (state.flip.length && !state.trick.length) return { id: 'flip', delay: 350 };   // erst wenn der Stich vorbei ist
      return null;
    },

    legal(state, seat) {
      if (seat !== state.turn || state.trick.length === 2 || (state.flip.length && !state.trick.length)) return [];
      if (state.phase === 'trump') {
        const group = { de: 'Was soll Trumpf sein?', en: 'What should be trumps?' };
        return ['C', 'S', 'H', 'D', 'G'].map((s) => ({ id: `trump:${s}`, label: TRUMP_NAME[s], icon: s, group }));
      }
      if (state.phase === 'kontra') {
        return [
          { id: 'kontra', label: { de: 'Kontra', en: 'Double' }, tone: 'red' },
          { id: 'weiter', label: { de: 'Weiter ohne Kontra', en: 'Go on without doubling' }, tone: 'muted' },
        ];
      }
      if (state.phase === 're') {
        return [
          { id: 're', label: { de: 'Re', en: 'Redouble' }, tone: 'red' },
          { id: 'weiter', label: { de: 'Weiter ohne Re', en: 'Go on without redoubling' }, tone: 'muted' },
        ];
      }
      if (state.phase === 'play') return playable(state, seat).map((card) => ({ id: `play:${card}`, card }));
      return [];
    },

    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(':');
      const dealer = state.dealer;

      if (verb === 'trump') {
        state.trump = arg;
        for (let i = 0; i < 4; i++) state.slots[dealer][i].open = true;
        ctx.emit({ type: 'say', sound: 'announce', seat, text: TRUMP_NAME[arg] });
        ctx.emit({ type: 'flip' });
        if (state.allowKontra) { state.phase = 'kontra'; state.turn = dealer; } else state.phase = 'dealing';
        return;
      }
      if (verb === 'kontra' || verb === 're') {
        state.kontra *= 2;
        ctx.emit({ type: 'say', sound: verb === 'kontra' ? 'double' : 'redouble', seat, text: verb === 'kontra' ? { de: 'Kontra!', en: 'Double!' } : { de: 'Re!', en: 'Redouble!' } });
        state.phase = 'dealing';
        return;
      }
      if (verb === 'weiter') { state.phase = 'dealing'; return; }

      if (verb === 'deal') {
        const first = !state.slots[state.declarer][4].open;
        for (const s of [0, 1]) for (let i = 4; i < 8; i++) state.slots[s][i].open = true;
        ctx.emit({ type: 'flip' });
        // „Re“ erst, nachdem der Ansager alle seine offenen Karten gesehen hat.
        state.phase = first && state.kontra === 2 ? 're' : 'play';
        state.turn = state.declarer;
        return;
      }

      if (verb === 'play') {
        const slot = state.slots[seat].findIndex((s) => s.top === arg);
        state.slots[seat][slot].top = null;
        if (state.slots[seat][slot].under) state.flip.push([seat, slot]);
        state.trick.push({ seat, card: arg });
        state.played[seat].push(arg);
        state.turn = 1 - seat;
        return;
      }

      if (verb === 'collect') {
        const cards = state.trick.map((x) => x.card);
        const winner = state.trick[kit.trickWinner(cards, power(state.trump))].seat;
        const gain = kit.sum(cards, eyes);
        state.eyes[winner] += gain;
        state.tricks[winner] += 1;
        state.last = { winner, cards: state.trick };
        state.trick = [];
        state.turn = winner;
        ctx.emit({ type: 'trick', seat: winner, value: gain });
        if (state.tricks[0] + state.tricks[1] === 16) state.phase = 'end';
        return;
      }

      if (verb === 'flip') {
        for (const [s, i] of state.flip) {
          const slot = state.slots[s][i];
          slot.top = slot.under;
          slot.under = null;
        }
        state.flip = [];
        ctx.emit({ type: 'flip' });
      }
    },

    /** Falsche Karte bei der Spielhilfe „Foul“. */
    foul(state, seat) { if (state.phase === 'play' && state.trump) { state.foul = seat; state.phase = 'end'; } },

    result(state) {
      if (state.phase !== 'end') return null;
      const { declarer } = state;
      const other = 1 - declarer;
      const foul = state.foul ?? null;                                  // Spielhilfe „Foul“: Wer falsch bedient, verliert
      const won = foul !== null ? foul !== declarer : state.eyes[declarer] >= 61;
      const loser = won ? other : declarer;
      const schwarz = foul === null && state.tricks[loser] === 0;
      const schneider = foul === null && state.eyes[loser] <= 30;
      const v = value(state);
      const lines = [];
      let points;
      if (state.simple) {
        const base = schwarz ? 3 : schneider ? 2 : 1;
        const total = base * state.kontra;
        points = won ? [0, 0].map((_, i) => (i === declarer ? total : 0)) : [0, 0].map((_, i) => (i === other ? total : 0));
        lines.push({ label: schwarz ? { de: 'Schwarz gespielt', en: 'All tricks won' } : schneider ? { de: 'Schneider', en: 'Schneider' } : { de: 'Spiel gewonnen', en: 'Game won' }, value: String(base) });
        if (state.kontra > 1) lines.push({ label: state.kontra === 4 ? { de: 'Kontra und Re', en: 'Doubled and redoubled' } : { de: 'Kontra', en: 'Doubled' }, value: `× ${state.kontra}` });
      } else {
        const m = matadors(state);
        const extra = schwarz ? 4 : schneider ? 2 : 1;
        const total = v.total * extra * (won ? 1 : 2);
        points = [0, 0];
        points[declarer] = won ? total : -total;
        lines.push({ label: { de: `Grundwert ${TRUMP_NAME[state.trump].de}`, en: `Base value ${TRUMP_NAME[state.trump].en}` }, value: String(v.base) });
        lines.push({ label: { de: `${m.with ? 'mit' : 'ohne'} ${m.n}, Spiel ${m.n + 1}`, en: `${m.with ? 'with' : 'without'} ${m.n}, game ${m.n + 1}` }, value: `× ${m.n + 1}` });
        if (state.kontra > 1) lines.push({ label: state.kontra === 4 ? { de: 'Kontra und Re', en: 'Doubled and redoubled' } : { de: 'Kontra', en: 'Doubled' }, value: `× ${state.kontra}` });
        if (extra > 1) lines.push({ label: schwarz ? { de: 'Schwarz', en: 'Schwarz' } : { de: 'Schneider', en: 'Schneider' }, value: `× ${extra}` });
        if (!won) lines.push({ label: { de: 'Verloren zählt doppelt', en: 'Lost games count double' }, value: '× −2' });
      }
      const best = won ? declarer : other; const feats = foul !== null ? [] : [schneider && 'schneider', best === other && state.kontra === 2 && 'kontra', state.eyes[best] >= 100 && 'hundert'].filter(Boolean);   // besondere Erfolge (paket.json, feats)
      return {
        points, ...(feats.length ? { feats: [0, 1].map((s) => (s === best ? feats : [])) } : {}),
        winners: [won ? declarer : other],
        title: foul !== null ? { de: `Foul: {s${foul}}`, en: `Foul: {s${foul}}` } : {
          de: `{s${declarer}}: ${TRUMP_NAME[state.trump].de} ${won ? 'gewonnen' : 'verloren'}, ${state.eyes[declarer]} zu ${state.eyes[other]} Augen`,
          en: `{s${declarer}}: ${TRUMP_NAME[state.trump].en} ${won ? 'won' : 'lost'}, ${state.eyes[declarer]} to ${state.eyes[other]}`,
        },
        lines,
        total: String(points[declarer] || points[other]),
        totalSeat: points[declarer] ? declarer : other,
      };
    },

    view(state, seat) {
      const { declarer, dealer, trump, phase } = state;
      const me = seat === state.turn && !this.auto(state);
      const zones = [];
      for (const s of [0, 1]) {
        const cards = [];
        state.slots[s].forEach((slot, i) => {
          if (slot.under) cards.push({ id: `?u${s}-${i}`, face: null, slot: i, under: true });
          if (slot.top) cards.push(slot.open ? show(slot.top, { slot: i }) : { id: `?t${s}-${i}`, face: null, slot: i });
        });
        zones.push({ id: `grid${s}`, kind: 'grid', owner: s, cols: 4, cards });
      }
      zones.push({ id: 'trick', kind: 'trick', cards: state.trick.map((x) => show(x.card, { by: x.seat })) });

      let prompt;
      if (phase === 'trump') prompt = me ? { de: 'Wähle Trumpf nach deinen vier offenen Karten', en: 'Choose trumps from your four open cards' } : { de: `{s${state.turn}} wählt Trumpf`, en: `{s${state.turn}} chooses trumps` };
      else if (phase === 'kontra') prompt = me ? { de: `${TRUMP_NAME[trump].de} ist Trumpf. Hältst du dagegen?`, en: `${TRUMP_NAME[trump].en} are trumps. Do you double?` } : { de: `{s${dealer}} überlegt, ob Kontra lohnt`, en: `{s${dealer}} considers doubling` };
      else if (phase === 're') prompt = me ? { de: 'Kontra! Bleibst du dabei und sagst Re?', en: 'Doubled! Do you redouble?' } : { de: `{s${declarer}} überlegt, ob Re kommt`, en: `{s${declarer}} considers redoubling` };
      else if (phase === 'dealing') prompt = { de: 'Die übrigen Karten werden aufgedeckt', en: 'The remaining cards are turned up' };
      else if (phase === 'end') prompt = { de: 'Runde beendet', en: 'Round over' };
      else if (state.trick.length === 2) {
        const w = state.trick[kit.trickWinner(state.trick.map((x) => x.card), power(trump))].seat;
        prompt = w === seat ? { de: 'Dein Stich!', en: 'Your trick!' } : { de: `Stich für {s${w}}`, en: `{s${w}} takes the trick` };
      } else if (state.flip.length && !state.trick.length) prompt = { de: 'Neue Karten werden aufgedeckt', en: 'New cards are turned up' };
      else if (me && state.trick.length) {
        const lead = state.trick[0].card;
        const must = openCards(state, seat).some((c) => follows(c, lead, trump));
        const what = isTrump(lead, trump) ? { de: 'Trumpf', en: 'trumps' } : SUIT_NAMES[suit(lead)];
        prompt = must ? { de: `Du bist dran: ${what.de} bedienen`, en: `Your turn: follow ${what.en.toLowerCase()}` } : { de: `Kein ${what.de} offen: freie Wahl`, en: `No ${what.en.toLowerCase()} open: play anything` };
      } else if (me) prompt = { de: 'Du spielst aus', en: 'You lead' };
      else prompt = { de: `{s${state.turn}} ist dran`, en: `{s${state.turn}} to play` };

      const badge = (s) => {
        const out = [];
        if (s === declarer) out.push({ text: { de: 'Ansager', en: 'Declarer' }, tone: 'gold' });
        if (s === dealer && state.kontra >= 2) out.push({ text: { de: 'Kontra', en: 'Double' }, tone: 'red' });
        if (s === declarer && state.kontra === 4) out.push({ text: { de: 'Re', en: 'Redouble' }, tone: 'red' });
        return out;
      };
      const v = trump ? value(state) : null;
      return {
        phase,
        prompt,
        tip: me ? tip(state, seat) : null,
        seats: [0, 1].map((s) => ({
          cards: kit.sum(state.slots[s], (x) => (x.top ? 1 : 0) + (x.under ? 1 : 0)),
          tricks: state.tricks[s], points: state.eyes[s], badges: badge(s),
        })),
        zones,
        facts: trump ? [{ label: { de: 'Trumpf', en: 'Trumps' }, value: TRUMP_NAME[trump], icon: trump }] : [],
        score: v && !state.simple ? {
          left: v.base, right: v.factor, op: '×', total: v.total,
          leftLabel: { de: 'Grundwert', en: 'Base' }, rightLabel: { de: 'Stufen', en: 'Multiplier' },
        } : null,
        meters: [0, 1].map((s) => ({ label: { de: 'Augen', en: 'Card points' }, value: state.eyes[s], max: 120, goal: s === declarer ? 61 : 60, seat: s })),
        lastTrick: state.last && { winner: state.last.winner, cards: state.last.cards.map((x) => show(x.card, { by: x.seat })) },
      };
    },

    /** Unbekannt sind für beide Spieler dieselben Karten: alles, was verdeckt liegt. */
    determinize(state, seat, rng) {
      const s = clone(state);
      const holes = [];
      for (const side of s.slots) {
        for (const slot of side) {
          if (slot.under) holes.push([slot, 'under']);
          if (slot.top && !slot.open) holes.push([slot, 'top']);
        }
      }
      const cards = kit.shuffle(holes.map(([slot, key]) => slot[key]), rng);
      holes.forEach(([slot, key], i) => { slot[key] = cards[i]; });
      return s;
    },
  };
};
