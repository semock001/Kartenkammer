/*
 * Schwimmen (31) – kommentiertes Beispiel für ein eigenes Spiel. Lizenz: CC0-1.0.
 *
 * So liest du die Datei: Der Zustand (state) ist ein einfaches Objekt. Die
 * nummerierten Funktionen unten beantworten je eine Frage: Wer ist dran? Was
 * ist erlaubt? Was passiert dann? Was sieht wer? Ist die Runde vorbei?
 * Das vollständige Format steht in docs/PAKETFORMAT.md.
 *
 * Eine Runde der App ist hier ein ganzer Durchgang: Das Spiel gibt selbst so
 * lange neu, bis nur noch einer übrig ist (siehe deal und reveal).
 *
 * state.lives[sitz]:  3, 2, 1 = Leben, 0 = schwimmt, -1 = ausgeschieden
 * state.phase:        geber (Geber wählt sein Blatt) → play → auf (aufgedeckt,
 *                     kurze Pause) → show (alle bestätigen) → geber … → end
 */
export default (kit) => {
  const { suit, rank, show, hide, cardName } = kit;
  const SUITS = kit.SUITS;
  const ORDER = '789TJQKA';
  const FIRE = 32;

  const worth = (card) => { const r = rank(card); return r === 'A' ? 11 : 'TJQK'.includes(r) ? 10 : Number(r); };

  /** Wert eines Blatts: beste Farbe, 30,5 für einen Drilling, 32 für Feuer. */
  function value(hand) {
    if (hand.length === 3 && hand.every((c) => rank(c) === rank(hand[0]))) return rank(hand[0]) === 'A' ? FIRE : 30.5;
    return Math.max(...SUITS.map((s) => kit.sum(hand.filter((c) => suit(c) === s), worth)));
  }
  const bestSuit = (hand) => SUITS.reduce((best, s) => {
    const n = kit.sum(hand.filter((c) => suit(c) === s), worth);
    return n > best.n ? { s, n } : best;
  }, { s: null, n: -1 }).s;
  const text = (v) => (v === FIRE ? { de: 'Feuer', en: 'Fire' } : v === 30.5 ? { de: '30½', en: '30½' } : String(v));

  const alive = (state) => state.lives.map((_, i) => i).filter((i) => state.lives[i] >= 0);
  function nextSeat(state, from) {
    for (let k = 1; k <= state.lives.length; k++) { const s = (from + k) % state.lives.length; if (state.lives[s] >= 0) return s; }
    return from;
  }

  /** Gibt ein neues Blatt. */
  function deal(state, ctx) {
    const deck = kit.shuffle(kit.buildDeck(ctx.manifest ? ctx.manifest.deck : state.deck), ctx.rng);
    state.blatt += 1;
    state.hands = state.lives.map((n) => (n >= 0 ? deck.splice(0, 3) : []));
    state.known = state.lives.map(() => []);     // offen genommene Karten, die jeder gesehen hat
    state.table = []; state.extra = []; state.gone = [];
    if (state.wahl) state.extra = deck.splice(0, 3); else state.table = deck.splice(0, 3);
    state.stock = deck;
    state.pick = null; state.passes = 0; state.knocker = null; state.last = [];
    state.losers = []; state.reason = null; state.wait = [];
    state.phase = state.wahl ? 'geber' : 'play';
    state.turn = state.wahl ? state.dealer : nextSeat(state, state.dealer);
    ctx.emit({ type: 'deal' });
    if (!state.wahl) openCheck(state, ctx);
  }

  /** Hat jemand Feuer oder 31, ist das Blatt sofort vorbei. */
  function openCheck(state, ctx) {
    for (const goal of [FIRE, 31]) {
      const seat = alive(state).find((s) => value(state.hands[s]) === goal);
      if (seat === undefined) continue;
      ctx.emit({ type: 'say', sound: goal === FIRE ? 'fire' : 'done', seat, text: goal === FIRE ? { de: 'Feuer!', en: 'Fire!' } : { de: 'Einunddreißig!', en: 'Thirty-one!' } });
      reveal(state, ctx, goal === FIRE ? 'feuer' : 'schnauz', seat);
      return true;
    }
    return false;
  }

  /** Aufdecken und Leben abziehen. */
  function reveal(state, ctx, reason, seat = null) {
    const seats = alive(state);
    const values = seats.map((s) => value(state.hands[s]));
    const low = Math.min(...values);
    const losers = reason === 'feuer' ? seats.filter((s) => value(state.hands[s]) !== FIRE) : seats.filter((_, i) => values[i] === low);
    state.phase = 'auf'; state.reason = reason; state.hero = seat; state.pick = null;
    // Würden alle Übrigen zugleich ausscheiden, zählt das Blatt nicht.
    if (reason === 'feuer') { state.feuer ||= []; state.feuer.push(seat); }   // für die besonderen Erfolge
    const survivors = seats.filter((s) => !losers.includes(s) || state.lives[s] > 0);
    state.losers = survivors.length ? losers : [];
    if (!survivors.length) state.reason = 'patt';
    for (const s of state.losers) state.lives[s] -= 1;
    const out = state.losers.filter((s) => state.lives[s] < 0);
    if (out.length) state.out.push(out);
    ctx.emit({ type: 'flip' });
    for (const s of state.losers) ctx.emit({ type: 'bonus', seat: s, sound: 'bust', text: state.lives[s] < 0 ? { de: 'Raus!', en: 'Out!' } : state.lives[s] === 0 ? { de: 'Schwimmt!', en: 'Swimming!' } : { de: '−1 Leben', en: '−1 life' } });
  }

  /** Nach jedem Zug: 31 und Feuer prüfen, letzte Runde nach dem Klopfen, neue Tischkarten. */
  function finish(state, ctx, moved) {
    const seat = state.turn;
    state.pick = null;
    if (moved) {
      const v = value(state.hands[seat]);
      if (v >= 31) { openCheck(state, ctx); return; }
      state.passes = 0;
    }
    if (state.knocker !== null) {
      state.last = state.last.filter((s) => s !== seat);
      if (!state.last.length) { reveal(state, ctx, 'klopfen', state.knocker); return; }
    } else if (state.passes >= alive(state).length) {
      if (state.stock.length < 3) { reveal(state, ctx, 'leer'); return; }
      state.gone.push(...state.table);
      state.table = state.stock.splice(0, 3);
      state.passes = 0;
      ctx.emit({ type: 'deal' });
    }
    state.turn = nextSeat(state, seat);
  }

  function swap(state, own, open, ctx) {
    const hand = state.hands[state.turn];
    hand[hand.indexOf(own)] = open;
    state.table[state.table.indexOf(open)] = own;
    const known = state.known[state.turn];
    state.known[state.turn] = [...known.filter((c) => c !== own), open];
    ctx.emit({ type: 'say', sound: 'swap', seat: state.turn, text: { de: `Ich nehme ${cardName(open).de}`, en: `I take the ${cardName(open).en}` } });
    finish(state, ctx, true);
  }

  /** Alle Blätter, die man mit einem einzelnen Tausch bekommt. */
  const swaps = (hand, table) => hand.flatMap((own) => table.map((open) => ({ own, open, n: value(hand.map((c) => (c === own ? open : c))) })));

  return {
    /* 1. Durchgang beginnen. Zufall kommt immer aus ctx.rng, nie aus Math.random. */
    setup(ctx) {
      const state = {
        lives: Array.from({ length: ctx.players }, () => ctx.options.leben), full: ctx.options.leben, wahl: ctx.options.geberwahl,
        dealer: ctx.dealer, blatt: 0, out: [], deck: ctx.manifest.deck, hero: null,
      };
      deal(state, ctx);
      return state;
    },

    /* 2. Wer ist dran? In „show“ bestätigen alle, jeder in seinem Tempo: eine Liste von Sitzen. */
    turn(state) {
      if (state.phase === 'show') return state.wait;
      return state.phase === 'geber' || state.phase === 'play' ? state.turn : null;
    },

    /* 3. Was macht der Tisch von selbst? Hier: nach dem Aufdecken kurz warten. */
    auto(state) { return state.phase === 'auf' ? { id: 'weiter', delay: 2200 } : null; },

    /*
     * 4. Was darf dieser Sitz? Ein Tausch besteht aus zwei Karten: Jede Karte ist ein
     *    Schalter (selected). Sind eine eigene und eine vom Tisch an, wird getauscht.
     */
    legal(state, seat) {
      if (state.phase === 'show') return state.wait.includes(seat) ? [{ id: 'weiter', label: { de: 'Weiter', en: 'Continue' }, tone: 'gold', pace: 0.2 }] : [];
      if (seat !== state.turn) return [];
      if (state.phase === 'geber') {
        return [
          { id: 'behalten', label: { de: 'Mein Blatt behalten', en: 'Keep my hand' }, tone: 'gold' },
          { id: 'nehmen', label: { de: 'Die verdeckten nehmen', en: 'Take the hidden cards' }, tone: 'blue' },
        ];
      }
      if (state.phase !== 'play') return [];
      const pick = state.pick || {};
      const actions = [
        ...state.hands[seat].map((card) => ({ id: `hand:${card}`, card, selected: pick.own === card })),
        ...state.table.map((card) => ({ id: `tisch:${card}`, card, selected: pick.open === card })),
        { id: 'alle', label: { de: 'Alle drei tauschen', en: 'Swap all three' }, tone: 'blue' },
        { id: 'schieben', label: { de: 'Schieben', en: 'Pass' }, tone: 'muted' },
      ];
      if (state.knocker === null) actions.push({ id: 'klopfen', label: { de: 'Klopfen', en: 'Knock' }, tone: 'red' });
      return actions;
    },

    /* 5. Eine Aktion ausführen. state wird direkt geändert. */
    apply(state, seat, actionId, ctx) {
      const [verb, card] = actionId.split(':');
      if (verb === 'weiter' && state.phase === 'auf') { state.phase = 'show'; state.wait = alive(state); return; }
      if (verb === 'weiter') {
        state.wait = state.wait.filter((s) => s !== seat);
        if (state.wait.length) return;
        if (alive(state).length < 2) { state.phase = 'end'; return; }
        state.dealer = nextSeat(state, state.dealer);
        deal(state, ctx);
        return;
      }
      if (verb === 'behalten' || verb === 'nehmen') {
        if (verb === 'nehmen') { state.table = state.hands[seat]; state.hands[seat] = state.extra; } else state.table = state.extra;
        state.extra = [];
        state.phase = 'play';
        state.turn = nextSeat(state, state.dealer);
        ctx.emit({ type: 'flip' });
        openCheck(state, ctx);
        return;
      }
      if (verb === 'hand' || verb === 'tisch') {
        const key = verb === 'hand' ? 'own' : 'open';
        const pick = { own: null, open: null, ...state.pick };
        pick[key] = pick[key] === card ? null : card;
        if (pick.own && pick.open) swap(state, pick.own, pick.open, ctx); else state.pick = pick;
        return;
      }
      if (verb === 'alle') {
        const hand = state.hands[seat];
        state.hands[seat] = state.table; state.table = hand;
        state.known[seat] = state.hands[seat].slice();
        ctx.emit({ type: 'say', sound: 'take', seat, text: { de: 'Ich nehme alle', en: 'I take all three' } });
        finish(state, ctx, true);
      } else if (verb === 'schieben') {
        state.passes += 1;
        ctx.emit({ type: 'say', sound: 'slide', seat, text: { de: 'Ich schiebe', en: 'Pass' } });
        finish(state, ctx, false);
      } else if (verb === 'klopfen') {
        state.knocker = seat;
        state.last = alive(state).filter((s) => s !== seat);
        ctx.emit({ type: 'say', sound: 'knock', seat, text: { de: 'Ich klopfe!', en: 'I knock!' } });
        state.pick = null;
        state.turn = nextSeat(state, seat);
      }
    },

    /* 6. Ist der Durchgang vorbei? Einen Punkt gibt es für jeden, den man überlebt hat. */
    result(state) {
      if (state.phase !== 'end') return null;
      const winner = alive(state)[0];
      const before = new Array(state.lives.length).fill(0);   // wie viele man überlebt hat
      let gone = 0;
      for (const group of state.out) { for (const s of group) before[s] = gone; gone += group.length; }
      before[winner] = gone;
      const real = state.full > 1 && gone > 1;   // besondere Erfolge (paket.json, feats)
      const feats = state.lives.map((n, s) => [s === winner && real && !n && 'rettung', state.feuer?.includes(s) && 'feuer', s === winner && real && n === state.full && 'trocken'].filter(Boolean));
      return {
        ...(feats.some((f) => f.length) ? { feats } : {}),
        points: before,
        winners: [winner],
        title: { de: `Als Letzter über Wasser: {s${winner}}`, en: `Last one afloat: {s${winner}}` },
        lines: [
          { label: { de: 'Gespielte Blätter', en: 'Hands played' }, value: String(state.blatt) },
          { label: { de: 'Leben übrig', en: 'Lives left' }, value: state.lives[winner] ? String(state.lives[winner]) : { de: 'keins, schwamm schon', en: 'none, already swimming' } },
          { label: { de: 'Überlebte Gegner', en: 'Opponents outlasted' }, value: String(gone) },
        ],
        total: String(gone),
        totalSeat: winner,
      };
    },

    /* 7. Was sieht dieser Sitz? Fremde Karten nur mit hide(). {s2} wird zum Namen von Sitz 2. */
    view(state, seat) {
      const { phase } = state;
      const open = phase === 'auf' || phase === 'show' || phase === 'end';
      const mine = phase === 'show' ? state.wait.includes(seat) : (phase === 'geber' || phase === 'play') && seat === state.turn;
      const sorted = (hand) => hand.slice().sort((a, b) => SUITS.indexOf(suit(a)) - SUITS.indexOf(suit(b)) || ORDER.indexOf(rank(a)) - ORDER.indexOf(rank(b)));
      const me = seat >= 0 && state.lives[seat] >= 0;

      let prompt = { de: `{s${state.turn}} ist dran`, en: `{s${state.turn}} is up` };
      const names = state.losers.map((s) => `{s${s}}`).join(', ');
      const others = state.losers.filter((s) => s !== seat).map((s) => `{s${s}}`).join(', ');
      const pick = mine && phase === 'play' ? state.pick : null;
      if (phase === 'end') prompt = { de: 'Durchgang beendet', en: 'Game over' };
      else if (open) {
        const why = { feuer: { de: 'Feuer!', en: 'Fire!' }, schnauz: { de: '31!', en: '31!' }, klopfen: { de: 'Aufgedeckt.', en: 'Showdown.' }, leer: { de: 'Der Stapel ist leer.', en: 'The stock is empty.' }, patt: { de: 'Gleichstand der Letzten.', en: 'All tied.' } }[state.reason];
        if (!state.losers.length) prompt = { de: `${why.de} Das Blatt zählt nicht`, en: `${why.en} This hand does not count` };
        else if (!state.losers.includes(seat)) prompt = { de: `${why.de} Ein Leben weg: ${names}`, en: `${why.en} One life lost: ${names}` };
        else if (state.lives[seat] < 0) prompt = { de: `${why.de} Du bist raus`, en: `${why.en} You are out` };
        else if (state.lives[seat] === 0) prompt = { de: `${why.de} Du verlierst und schwimmst jetzt`, en: `${why.en} You lose and are swimming now` };
        else if (state.losers.length > 1) prompt = { de: `${why.de} Gleichstand: Ein Leben weg für dich und ${others}`, en: `${why.en} Tied: one life lost for you and ${others}` };
        else prompt = { de: `${why.de} Du verlierst ein Leben`, en: `${why.en} You lose a life` };
      } else if (phase === 'geber') prompt = mine ? { de: 'Du gibst: Behältst du dein Blatt?', en: 'You deal: keep your hand?' } : { de: `{s${state.dealer}} gibt und wählt ein Blatt`, en: `{s${state.dealer}} deals and picks a hand` };
      else if (mine && pick?.own) prompt = { de: `${cardName(pick.own).de} gegen welche Karte vom Tisch?`, en: `${cardName(pick.own).en} for which table card?` };
      else if (mine && pick?.open) prompt = { de: `${cardName(pick.open).de} gegen welche von dir?`, en: `${cardName(pick.open).en} for which of yours?` };
      else if (mine && state.knocker !== null) prompt = { de: 'Es wurde geklopft: dein letzter Zug', en: 'Someone knocked: your last turn' };
      else if (mine) prompt = { de: 'Du bist dran: tauschen, schieben oder klopfen', en: 'Your turn: swap, pass or knock' };
      // Einsteigerhilfe: ein Satz, der erklärt, worauf es gerade ankommt. Abschaltbar.
      let tip = null;
      if (mine && phase === 'geber') tip = { de: 'Unter 21 Punkten lohnt sich der blinde Tausch meistens.', en: 'Below 21 points, the blind swap usually pays off.' };
      else if (mine && phase === 'play' && (pick?.own || pick?.open)) tip = { de: 'Noch einmal antippen nimmt die Karte zurück.', en: 'Tap the card again to put it back.' };
      else if (mine && phase === 'play') tip = state.knocker !== null ? { de: 'Danach wird aufgedeckt. Es zählt nur, dass du nicht das kleinste Blatt hast.', en: 'Hands are shown after this. Just avoid having the lowest one.' } : { de: 'Tauschen: eine Karte von dir und eine vom Tisch antippen. Es zählt nur deine beste Farbe.', en: 'To swap, tap one of your cards and one on the table. Only your best suit counts.' };

      const seats = state.lives.map((n, i) => {
        const many = state.lives.length > 4 && i !== seat;                                  // schmale Schilder: kurz fassen
        const badges = [n > 0 ? many ? { text: String(n), icon: 'H', tone: 'green' } : { text: { de: `${n} Leben`, en: n === 1 ? '1 life' : `${n} lives` }, tone: 'green' } : n === 0 ? { text: many ? { de: 'schw.', en: 'swims' } : { de: 'schwimmt', en: 'swimming' }, tone: 'blue' } : { text: { de: 'raus', en: 'out' }, tone: 'muted' }];
        if (open && state.hands[i].length) badges.push({ text: text(value(state.hands[i])), tone: state.losers.includes(i) ? 'red' : 'gold' });
        else if (state.knocker === i) badges.push({ text: { de: 'klopft', en: 'knocked' }, tone: 'red' });
        return { cards: state.hands[i].length, badges };
      });

      const facts = [{ label: { de: 'Blatt', en: 'Hand' }, value: String(state.blatt) }];
      if (me && state.hands[seat].length) {
        const v = value(state.hands[seat]);
        facts.unshift({ label: { de: 'Du hast', en: 'You have' }, value: text(v), ...(v === 30.5 || v === FIRE ? {} : { icon: bestSuit(state.hands[seat]) }) });
      }
      if (!open) facts.push({ label: { de: 'Stapel', en: 'Stock' }, value: String(state.stock.length) });
      if (state.knocker !== null && !open) facts.push({ label: { de: 'Geklopft', en: 'Knocked' }, seat: state.knocker });

      return {
        phase, dealer: state.dealer, prompt, tip, seats, facts, idle: seat >= 0 && !me && phase !== 'end',
        zones: [
          ...state.hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat || open ? sorted(h).map((c) => show(c)) : hide(h.length, `h${i}-`) })),
          { id: 'tisch', kind: 'row', label: { de: 'Tisch', en: 'Table' }, cards: phase === 'geber' ? hide(3, 'extra') : state.table.map((c) => show(c)) },
        ],
      };
    },

    /*
     * 8. Für die KI: alles neu verteilen, was seat nicht wissen kann. Karten, die
     *    jemand offen vom Tisch genommen hat (known), kennt jeder. Die bleiben.
     */
    determinize(state, seat, rng) {
      const s = kit.clone(state);
      if (s.phase !== 'geber' && s.phase !== 'play') return s;                // alles offen, bis auf den Stapel
      if (seat !== s.turn) s.pick = null;
      const fixed = (i) => (i === seat ? s.hands[i] : s.known[i]);
      const unknown = [...s.stock, ...s.extra];
      s.hands.forEach((h, i) => { if (i !== seat) unknown.push(...h.filter((c) => !s.known[i].includes(c))); });
      const cards = kit.shuffle(unknown, rng);
      s.hands = s.hands.map((h, i) => { const keep = fixed(i); return i === seat ? h : [...keep, ...cards.splice(0, h.length - keep.length)]; });
      s.extra = cards.splice(0, s.extra.length);
      s.stock = cards;
      return s;
    },

    /* 9. Begründet den Tipp-Knopf in einem halben Satz. */
    explain(state, seat, actionId) {
      const [verb, card] = actionId.split(':');
      const hand = state.hands[seat]; const now = value(hand); const say = (v) => { const x = text(v); return typeof x === 'string' ? { de: x, en: x } : x; };
      if (verb === 'klopfen') return { de: `mit ${say(now).de} liegst du selten hinten`, en: `${say(now).en} is rarely the lowest hand` };
      if (verb === 'schieben') return { de: 'kein Tausch bringt dir mehr', en: 'no swap improves your hand' };
      if (verb === 'alle') return { de: `damit hast du ${say(value(state.table)).de}`, en: `that gives you ${say(value(state.table)).en}` };
      if (verb !== 'hand' && verb !== 'tisch') return null;
      const best = Math.max(...swaps(hand, state.table).filter((x) => x.own === card || x.open === card).map((x) => x.n));
      return best > now ? { de: `damit kommst du auf ${say(best).de}`, en: `that takes you to ${say(best).en}` } : { de: 'das verbessert deine Aussichten', en: 'that improves your chances' };
    },
  };
};
