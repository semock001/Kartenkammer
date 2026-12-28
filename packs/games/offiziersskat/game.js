/*
 * Bauernskat (Offiziersskat) – Skat für zwei.
 *
 * Dieses Paket ist zugleich die kommentierte Vorlage für eigene Stichspiele.
 * Ablauf: Vorhand sieht 4 offene Karten und wählt Trumpf → der Geber darf
 * Kontra sagen → Rest wird gegeben → 16 Stiche mit Bedienpflicht → Abrechnung.
 *
 * Mit Hausregeln beginnt es anders: Trumpf nach allen offenen Karten, eine umgedrehte Karte (Phase karte) oder
 * Reizen (Phase reizen, danach trump). Mit Handkarten liegen nur vier Plätze je Sitz auf dem Tisch, dazu kommen acht
 * Karten in state.hand. state.sicht[sitz] sagt, wie viele davon der Besitzer schon sehen darf.
 * state.trump ist C S H D, G (Grand) oder N (Null: kein Trumpf, der Ansager darf keinen Stich machen).
 */
export default (kit) => {
  const { suit, rank, eyes, show, clone, SUIT_NAMES } = kit;

  const BASE = { C: 12, S: 11, H: 10, D: 9, G: 24, N: 23 };
  const ORDER = { 7: 0, 8: 1, 9: 2, Q: 3, K: 4, T: 5, A: 6 };
  const PLAIN = { 7: 0, 8: 1, 9: 2, J: 3, Q: 4, K: 5, T: 6, A: 7 };           // Buben gehören zu ihrer Farbe
  const NULLS = { 7: 0, 8: 1, 9: 2, T: 3, J: 4, Q: 5, K: 6, A: 7 };           // Null: Die Zehn steht unter dem Buben
  const JACKS = { D: 0, H: 1, S: 2, C: 3 };
  const TRUMP_NAME = { ...SUIT_NAMES, G: { de: 'Grand', en: 'Grand' }, N: { de: 'Null', en: 'Null' } };
  const BIDS = [18, 20, 22, 23, 24, 27, 30, 33, 36, 40, 44, 45, 48, 50, 54, 55, 60, 72, 96, 120];

  /** Hausregeln. Ältere Spielstände haben kein state.opt, dort gilt die Vorgabe. */
  const OPT = { trumpf: 'vier', grand: true, nul: false, jacks: true, augen: false, verloren: 'doppelt', sofort: false, geber: 'abwechselnd', remis: false };
  const opt = (state) => ({ ...OPT, ...state.opt });
  /** Stehen die Buben über der Trumpffarbe? */
  const jacksUp = (state) => opt(state).jacks && state.trump !== 'N';

  const isTrump = (card, state) => (jacksUp(state) && rank(card) === 'J') || suit(card) === state.trump;
  const height = (card, state) => (state.trump === 'N' ? NULLS : jacksUp(state) ? ORDER : PLAIN)[rank(card)];

  /** Stärke einer Karte im Stich. -1: kann nicht stechen. */
  const power = (state) => (card, lead) => {
    if (jacksUp(state) && rank(card) === 'J') return 200 + JACKS[suit(card)];
    if (suit(card) === state.trump) return 100 + height(card, state);
    if (!isTrump(lead, state) && suit(card) === suit(lead)) return height(card, state);
    return -1;
  };

  /** Muss auf lead bedient werden – passt card dazu? */
  const follows = (card, lead, state) =>
    isTrump(lead, state) ? isTrump(card, state) : !isTrump(card, state) && suit(card) === suit(lead);

  /** Offen liegende Karten eines Sitzes. */
  const openCards = (state, seat) => state.slots[seat].filter((s) => s.top && s.open).map((s) => s.top);
  /** Dazu die Handkarten, soweit der Besitzer sie schon sehen darf. */
  const handCards = (state, seat) => (state.hand ? state.hand[seat].slice(0, state.sicht[seat]) : []);
  const ownCards = (state, seat) => openCards(state, seat).concat(handCards(state, seat));

  function playable(state, seat) {
    const cards = ownCards(state, seat);
    if (!state.trick.length) return cards;
    const must = cards.filter((c) => follows(c, state.trick[0].card, state));
    return must.length ? must : cards;
  }

  /** Alle Karten, die ein Sitz bisher allen gezeigt hat (offen oder gespielt). */
  const seen = (state, seat) => state.played[seat].concat(openCards(state, seat));
  /** Die Trümpfe von oben, nach denen „mit“ und „ohne“ gezählt wird. */
  const tops = (state) => (opt(state).jacks ? ['C', 'S', 'H', 'D'].map((s) => `${s}J.0`) : state.trump === 'G' ? [] : ['A', 'T', 'K', 'Q', 'J', '9', '8', '7'].map((r) => `${state.trump}${r}.0`));

  /**
   * Spitzen des Ansagers: Buben ohne Lücke ab Kreuz, „mit“ oder „ohne“.
   * Solange Buben verdeckt liegen, zählt nur, was schon feststeht. Der Wert
   * steigt also während des Spiels – und verrät nichts über verdeckte Karten.
   */
  function matadors(state) {
    const mine = seen(state, state.declarer);
    const yours = seen(state, 1 - state.declarer);
    const has = tops(state).map((c) => (mine.includes(c) ? true : yours.includes(c) ? false : null));
    let n = 1;
    while (n < has.length && has[0] !== null && has[n] === has[0]) n++;
    return { with: has[0] ?? null, n };
  }

  /** Der Wert, soweit er schon feststeht. Bei Null gibt es keine Stufen. */
  function value(state) {
    const factor = (state.trump === 'N' ? 1 : matadors(state).n + 1) * state.kontra;
    return { base: BASE[state.trump], factor, total: BASE[state.trump] * factor };
  }

  /** Einsteigerhilfe: ein Satz, der das Fachwort oder die Idee erklärt. */
  function tip(state, seat) {
    const { phase, trump, trick } = state; const jacks = opt(state).jacks;
    if (phase === 'reizen') return state.turn === state.dealer ? { de: 'Reizen heißt: Wer den höheren Spielwert verspricht, wählt Trumpf. Erreicht er ihn nicht, hat er verloren.', en: 'Bidding means: whoever promises the higher game value chooses trumps, and loses if the game is worth less.' } : { de: 'Hältst du den Wert, muss der andere mehr bieten. Sonst darf er Trumpf wählen.', en: 'If you hold the value, the other player has to bid more. Otherwise they choose trumps.' };
    if (phase === 'trump' && !jacks) return { de: 'Trumpf schlägt alle anderen Karten. Die Buben gehören hier ganz normal zu ihrer Farbe.', en: 'Trumps beat all other cards. The jacks simply belong to their own suits here.' };
    if (phase === 'trump') return { de: 'Trumpf schlägt alle anderen Karten. Die vier Buben sind immer Trumpf, egal was du wählst.', en: 'Trumps beat all other cards. The four jacks are always trumps, whatever you choose.' };
    if (phase === 'kontra' || phase === 're') return { de: 'Das verdoppelt den Wert der Runde. Gut, wenn deine offenen Karten stärker sind.', en: 'This doubles the value of the round. Good if your open cards are stronger.' };
    if (phase !== 'play') return null;
    if (trump === 'N') return seat === state.declarer ? { de: 'Bei Null verlierst du mit dem ersten Stich. Bleib immer unter der Karte, die liegt.', en: 'In null your first trick loses the game. Always stay below the card on the table.' } : { de: 'Spiel niedrige Karten aus, damit der andere einen Stich nehmen muss.', en: 'Lead low cards, so that the other player is forced to win a trick.' };
    if (!trick.length) {
      return state.tricks[0] + state.tricks[1] < 4
        ? { de: 'Ausspielen heißt: Du legst die erste Karte. Wer die höhere legt, bekommt beide.', en: 'To lead means you play the first card. The higher card takes both.' }
        : { de: seat === state.declarer ? 'Du brauchst 61 der 120 Augen. Ass zählt 11, Zehn 10.' : 'Dir reichen 60 der 120 Augen. Ass zählt 11, Zehn 10.', en: seat === state.declarer ? 'You need 61 of the 120 card points. An ace is worth 11, a ten 10.' : '60 of the 120 card points are enough for you. An ace is worth 11, a ten 10.' };
    }
    const lead = trick[0].card;
    const mine = ownCards(state, seat);
    if (mine.some((c) => follows(c, lead, state))) {
      if (isTrump(lead, state)) return !jacks ? { de: `Trumpf sind alle ${SUIT_NAMES[trump].de}-Karten.`, en: `Trumps are all ${SUIT_NAMES[trump].en.toLowerCase()}.` } : trump === 'G' ? { de: 'Beim Grand sind nur die vier Buben Trumpf.', en: 'In grand only the four jacks are trumps.' } : { de: `Trumpf sind alle ${SUIT_NAMES[trump].de}-Karten und die vier Buben.`, en: `Trumps are all ${SUIT_NAMES[trump].en.toLowerCase()} and the four jacks.` };
      return { de: 'Bedienen heißt: dieselbe Farbe legen. Die Zehn schlägt König und Dame.', en: 'You must follow suit. The ten beats king and queen.' };
    }
    if (jacks && !isTrump(lead, state) && mine.includes(`${suit(lead)}J.0`)) return { de: `Der ${SUIT_NAMES[suit(lead)].de}-Bube zählt als Trumpf, nicht als ${SUIT_NAMES[suit(lead)].de}.`, en: `The jack of ${SUIT_NAMES[suit(lead)].en.toLowerCase()} counts as a trump, not as ${SUIT_NAMES[suit(lead)].en.toLowerCase()}.` };
    if (!jacks && trump === 'G') return { de: 'Hier gibt es keinen Trumpf. Den Stich bekommst du nicht, wirf etwas Wertloses ab.', en: 'There are no trumps here. You cannot win this trick, so throw away something worthless.' };
    return isTrump(lead, state) ? { de: 'Ohne Trumpf bekommst du diesen Stich nicht. Wirf etwas Wertloses ab.', en: 'Without a trump you cannot win this trick. Throw away something worthless.' } : { de: 'Mit Trumpf gewinnst du den Stich, mit allem anderen verlierst du ihn.', en: 'A trump wins the trick, anything else loses it.' };
  }

  /* ---------------------------------------------------------------- Ansage */
  const openFour = (state, seat) => { if (state.hand) state.sicht[seat] = 4; else for (let i = 0; i < 4; i++) state.slots[seat][i].open = true; };
  const allOpen = (state) => state.slots.flat().every((x) => x.open) && (!state.hand || state.sicht.every((n) => n === 8));
  const openAll = (state) => { state.slots.flat().forEach((x) => { x.open = true; }); if (state.hand) state.sicht = [8, 8]; };
  /** Das nächste Gebot. 23 gibt es nur, wenn Null erlaubt ist. */
  const nextBid = (state) => BIDS.find((n) => n > state.bid.value && (n !== 23 || opt(state).nul)) ?? null;
  /** Welche Spiele stehen zur Wahl? Null ist 23 wert und geht nicht mehr, wenn höher gereizt ist. */
  const games = (state) => ['C', 'S', 'H', 'D', ...(opt(state).grand ? ['G'] : []), ...(opt(state).nul && !(state.bid?.value > BASE.N) ? ['N'] : [])];
  /** Hausregel „umgedrehte Karte“: ihre Farbe ist Trumpf, bei einem Buben ist es Grand. */
  const turnedCard = (state) => state.slots[state.declarer][0].top;
  const turned = (state) => { const c = turnedCard(state); const o = opt(state); return rank(c) === 'J' && o.jacks && o.grand ? 'G' : suit(c); };
  /** Das Reizen ist vorbei: seat ist Ansager. */
  function highest(state, seat) { state.declarer = seat; state.turn = seat; state.phase = 'trump'; }
  function choose(state, seat, trump, ctx) {
    state.trump = trump; const other = 1 - seat;
    if (!allOpen(state)) { openFour(state, other); openFour(state, seat); }
    ctx.emit({ type: 'say', sound: 'announce', seat, text: TRUMP_NAME[trump] });
    ctx.emit({ type: 'flip' });
    if (state.allowKontra) { state.phase = 'kontra'; state.turn = other; } else if (allOpen(state)) ready(state, false); else state.phase = 'dealing';
  }
  /** Alles liegt offen: Der Ansager darf noch Re sagen, sonst geht es los. Vorhand spielt aus. */
  function ready(state, re) { state.phase = re ? 're' : 'play'; state.turn = re ? state.declarer : 1 - state.dealer; }
  /** Handkarten geordnet: Trumpf zuerst, dann die Farben. */
  const sorted = (state, cards) => { const t = { ...state, trump: state.trump || 'G' }; const key = (c) => (isTrump(c, t) ? 0 : 1 + 'CSHD'.indexOf(suit(c))); return cards.slice().sort((a, b) => key(a) - key(b) || power(t)(b, b) - power(t)(a, a)); };

  return {
    /* Für ai.js */
    opt, jacksUp, games, nextBid, BASE,

    /** Begründet einen Tipp in einem halben Satz. */
    explain(state, seat, actionId) {
      const [verb, card] = actionId.split(/:(.*)/);
      if (verb === 'trump') return { de: 'davon hast du die stärksten Karten', en: 'you hold the strongest cards there' };
      if (verb === 'bid' || verb === 'halten') return { de: 'so viel ist dein bestes Spiel wahrscheinlich wert', en: 'your best game is probably worth that much' };
      if (verb === 'passen' || verb === 'weg') return { de: 'mehr geben deine Karten nicht her', en: 'your cards are not worth more' };
      if (verb === 'weiter') return { de: 'dein Blatt ist nicht stark genug', en: 'your cards are not strong enough' };
      if (verb === 'kontra' || verb === 're') return { de: 'deine offenen Karten sind stärker', en: 'your open cards are stronger' };
      if (verb !== 'play') return null;
      if (state.trump === 'N') {
        const mine = seat === state.declarer; if (!state.trick.length) return mine ? { de: 'die nimmt dein Gegner am ehesten', en: 'your opponent is most likely to take it' } : { de: 'darunter kommt der andere schwer', en: 'it is hard to stay below this one' };
        const takes = kit.trickWinner([state.trick[0].card, card], power(state)) === 1;
        return mine ? (takes ? { de: 'eine andere Karte hast du nicht', en: 'you have no other card' } : { de: 'so bleibst du unter dem Stich', en: 'that keeps you out of the trick' }) : takes ? { de: 'du darfst Stiche machen, der andere nicht', en: 'you may win tricks, the other player may not' } : { de: 'so bleibt der Stich drüben', en: 'that leaves the trick over there' };
      }
      if (!state.trick.length) {
        if (isTrump(card, state)) return { de: 'so verliert dein Gegner Trumpf', en: 'your opponent loses trumps this way' };
        return rank(card) === 'A' ? { de: 'das Ass ist die höchste Karte der Farbe', en: 'the ace is the highest card of its suit' } : { de: 'damit gibst du wenig preis', en: 'this gives little away' };
      }
      const cards = [state.trick[0].card, card];
      return kit.trickWinner(cards, power(state)) === 1 ? { de: `damit holst du ${kit.sum(cards, eyes)} Augen`, en: `this wins ${kit.sum(cards, eyes)} card points` } : { de: 'den Stich bekommst du nicht, wirf wenig weg', en: 'you cannot win this trick, throw little away' };
    },

    setup(ctx) {
      const o = ctx.options; const cards = kit.shuffle(kit.buildDeck(ctx.manifest.deck), ctx.rng);
      const dealer = ctx.dealer; const first = 1 - dealer; const mode = o.trumpf || 'vier'; const inHand = o.karten === 'hand';
      // Je Sitz 8 Plätze: unten verdeckt, oben offen. Die zweite Reihe (Platz 4–7)
      // und die obere Reihe des Gebers werden erst nach der Ansage sichtbar.
      const slots = [[], []];
      for (let seat = 0; seat < 2; seat++) {
        for (let i = 0; i < (inHand ? 4 : 8); i++) slots[seat].push({ under: cards.pop(), top: cards.pop(), open: false });
      }
      const state = {
        phase: 'trump', dealer, declarer: first, simple: o.wertung === 'einfach', allowKontra: o.kontra,
        slots, trump: null, kontra: 1, turn: first, trick: [], eyes: [0, 0], tricks: [0, 0],
        played: [[], []], last: null, flip: [],
        opt: { trumpf: mode, grand: o.grand !== false, nul: !!o.nullspiel, jacks: o.buben !== 'farbe', augen: o.wertung === 'augen', verloren: o.verloren || 'doppelt', sofort: o.aufdecken === 'sofort', geber: o.geber || 'abwechselnd', remis: !!o.remis },
        ...(inHand ? { hand: [cards.splice(-8), cards.splice(-8)], sicht: [0, 0] } : {}),
      };
      if (mode === 'acht' || mode === 'reizen') openAll(state); else if (mode === 'karte') slots[first][0].open = true; else openFour(state, first);
      if (mode === 'karte') { state.phase = 'karte'; state.turn = null; } else if (mode === 'reizen') { state.phase = 'reizen'; state.turn = dealer; state.bid = { value: 0 }; }
      ctx.emit({ type: 'deal' });
      return state;
    },

    turn: (state) => (state.phase === 'end' ? null : state.turn),

    auto(state) {
      if (state.phase === 'karte') return { id: 'karte', delay: 1800 };
      if (state.phase === 'dealing') return { id: 'deal', delay: 700 };
      if (state.trick.length === 2) return { id: 'collect', delay: 1100 };
      if (state.flip.length && !state.trick.length) return { id: 'flip', delay: 350 };   // erst wenn der Stich vorbei ist
      return null;
    },

    legal(state, seat) {
      if (seat !== state.turn || state.trick.length === 2 || (state.flip.length && !state.trick.length)) return [];
      if (state.phase === 'reizen') {
        const { value: now } = state.bid;
        if (seat !== state.dealer) return [{ id: 'halten', label: { de: `Ja, ${now} halten`, en: `Yes, hold ${now}` }, tone: 'gold', pace: 0.6 }, { id: 'weg', label: { de: 'Weg', en: 'Pass' }, tone: 'muted' }];
        const next = nextBid(state); return [{ id: `bid:${next}`, label: { de: `${next} sagen`, en: `Bid ${next}` }, tone: 'gold', pace: 0.6 }, { id: 'passen', label: { de: 'Passe', en: 'Pass' }, tone: 'muted' }];
      }
      if (state.phase === 'trump') {
        const group = { de: 'Was soll Trumpf sein?', en: 'What should be trumps?' };
        return games(state).map((s) => ({ id: `trump:${s}`, label: TRUMP_NAME[s], icon: s, group }));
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
      const { dealer } = state;

      if (verb === 'bid' || verb === 'halten') {
        if (verb === 'bid') state.bid.value = Number(arg);
        ctx.emit({ type: 'say', sound: 'bid', seat, text: verb === 'bid' ? arg : { de: 'Ja!', en: 'Yes!' } });
        if (verb === 'halten' && !nextBid(state)) highest(state, seat); else state.turn = 1 - seat;
        return;
      }
      if (verb === 'passen' || verb === 'weg') {
        ctx.emit({ type: 'say', sound: 'pass', seat, text: verb === 'weg' ? { de: 'Weg', en: 'Pass' } : { de: 'Passe', en: 'Pass' } });
        state.bid.value ||= BIDS[0];                                       // passt der Geber sofort, spielt der andere für 18
        highest(state, 1 - seat);
        return;
      }
      if (verb === 'karte') { choose(state, state.declarer, turned(state), ctx); return; }
      if (verb === 'trump') { choose(state, seat, arg, ctx); return; }
      if (verb === 'kontra' || verb === 're') {
        state.kontra *= 2;
        ctx.emit({ type: 'say', sound: verb === 'kontra' ? 'double' : 'redouble', seat, text: verb === 'kontra' ? { de: 'Kontra!', en: 'Double!' } : { de: 'Re!', en: 'Redouble!' } });
      }
      if (verb === 'kontra' || verb === 're' || verb === 'weiter') {
        if (state.phase === 'kontra' && !allOpen(state)) { state.phase = 'dealing'; return; }
        ready(state, verb === 'kontra');
        return;
      }

      if (verb === 'deal') {
        const first = !allOpen(state);
        openAll(state);
        ctx.emit({ type: 'flip' });
        // „Re“ erst, nachdem der Ansager alle seine offenen Karten gesehen hat.
        ready(state, first && state.kontra === 2);
        return;
      }

      if (verb === 'play') {
        const slot = state.slots[seat].findIndex((s) => s.top === arg);
        if (slot < 0) state.hand[seat] = state.hand[seat].filter((c) => c !== arg); else {
          const place = state.slots[seat][slot]; place.top = null;
          if (place.under && opt(state).sofort) { place.top = place.under; place.under = null; ctx.emit({ type: 'flip' }); } else if (place.under) state.flip.push([seat, slot]);
        }
        state.trick.push({ seat, card: arg });
        state.played[seat].push(arg);
        state.turn = 1 - seat;
        return;
      }

      if (verb === 'collect') {
        const cards = state.trick.map((x) => x.card);
        const winner = state.trick[kit.trickWinner(cards, power(state))].seat;
        const gain = kit.sum(cards, eyes);
        state.eyes[winner] += gain;
        state.tricks[winner] += 1;
        state.last = { winner, cards: state.trick };
        state.trick = [];
        state.turn = winner;
        ctx.emit({ type: 'trick', seat: winner, value: gain });
        if (state.tricks[0] + state.tricks[1] === 16 || (state.trump === 'N' && winner === state.declarer)) state.phase = 'end';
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
      const { declarer, kontra, trump } = state; const o = opt(state);
      const other = 1 - declarer; const nul = trump === 'N'; const own = state.eyes[declarer];
      const foul = state.foul ?? null;                                  // Spielhilfe „Foul“: Wer falsch bedient, verliert
      const draw = foul === null && !nul && o.remis && own === 60;
      const made = foul !== null ? foul !== declarer : nul ? state.tricks[declarer] === 0 : own >= 61;
      const short = made ? other : declarer;                            // wer zu wenig Augen hat
      const schwarz = foul === null && !nul && !draw && state.tricks[short] === 0;
      const schneider = foul === null && !nul && !draw && state.eyes[short] <= 30;
      const extra = schwarz ? 4 : schneider ? 2 : 1;
      const m = matadors(state); const base = BASE[trump]; const steps = nul ? 1 : m.n + 1; const bid = state.bid?.value || 0;
      const over = !draw && foul === null && made && base * steps * extra < bid;       // überreizt: Das Spiel ist weniger wert als geboten
      const won = made && !over; const best = won ? declarer : other;
      const lines = []; const points = [0, 0]; let total; let totalSeat = null;
      const times = () => { if (kontra > 1) lines.push({ label: kontra === 4 ? { de: 'Kontra und Re', en: 'Doubled and redoubled' } : { de: 'Kontra', en: 'Doubled' }, value: `× ${kontra}` }); };
      const what = nul ? { de: 'Null', en: 'Null' } : schwarz ? { de: 'Schwarz gespielt', en: 'All tricks won' } : schneider ? { de: 'Schneider', en: 'Schneider' } : { de: 'Spiel gewonnen', en: 'Game won' };
      if (o.augen) {
        // Nur bei Null, überreizt oder Foul gehen alle Augen an eine Seite
        const all = nul || over || foul !== null; for (const s of [0, 1]) points[s] = (all ? (s === best ? 120 : 0) : state.eyes[s]) * kontra;
        for (const s of [declarer, other]) lines.push({ label: `{s${s}}`, value: { de: `${points[s] / kontra} Augen`, en: `${points[s] / kontra} card points` } });
        times(); total = Math.max(...points); totalSeat = points[best] ? best : other;
      } else if (draw) total = 0; else if (state.simple) {
        const n = nul ? 3 : over ? 1 : schwarz ? 3 : schneider ? 2 : 1;
        total = n * kontra; points[best] = total;
        lines.push({ label: over ? { de: 'Überreizt', en: 'Overbid' } : what, value: String(n) });
        times();
      } else {
        const worth = won ? base * steps * extra : Math.max(base * steps * extra, Math.ceil(bid / base) * base);
        const lost = o.verloren === 'doppelt' ? 2 : 1; total = worth * kontra * (won ? 1 : lost);
        if (won) points[declarer] = total; else if (o.verloren === 'gegner') points[other] = total; else points[declarer] = -total;
        lines.push({ label: { de: `Grundwert ${TRUMP_NAME[trump].de}`, en: `Base value ${TRUMP_NAME[trump].en}` }, value: String(base) });
        if (!nul && m.with === null && !tops(state).length) lines.push({ label: { de: 'Ohne Trumpf, Spiel 2', en: 'No trumps, game 2' }, value: '× 2' });
        else if (!nul) lines.push({ label: { de: `${m.with ? 'mit' : 'ohne'} ${m.n}, Spiel ${m.n + 1}`, en: `${m.with ? 'with' : 'without'} ${m.n}, game ${m.n + 1}` }, value: `× ${m.n + 1}` });
        if (extra > 1) lines.push({ label: schwarz ? { de: 'Schwarz', en: 'Schwarz' } : { de: 'Schneider', en: 'Schneider' }, value: `× ${extra}` });
        if (worth !== base * steps * extra) lines.push({ label: { de: `Gereizt waren ${bid}, also`, en: `The bid was ${bid}, so` }, value: `= ${worth}` });
        times();
        if (!won) lines.push(o.verloren === 'gegner' ? { label: { de: 'Verloren: Der andere bekommt die Punkte', en: 'Lost: the other player scores' }, value: '' } : lost === 2 ? { label: { de: 'Verloren zählt doppelt', en: 'Lost games count double' }, value: '× −2' } : { label: { de: 'Verloren', en: 'Lost' }, value: '× −1' });
      }
      const name = TRUMP_NAME[trump]; const score = nul ? { de: '', en: '' } : { de: `, ${own} zu ${state.eyes[other]} Augen`, en: `, ${own} to ${state.eyes[other]}` };
      const feats = foul !== null || draw ? [] : [schneider && !over && 'schneider', best === other && kontra === 2 && 'kontra', !nul && state.eyes[best] >= 100 && 'hundert', trump === 'G' && won && 'grand', !nul && !over && state.eyes[best] === 61 && 'knapp'].filter(Boolean);   // besondere Erfolge (paket.json, feats)
      const next = draw ? null : { verlierer: 1 - best, gewinner: best }[o.geber] ?? null;
      return {
        points, ...(feats.length ? { feats: [0, 1].map((s) => (s === best ? feats : [])) } : {}),
        winners: draw ? [] : [best], ...(draw ? { aside: [0, 1] } : {}), ...(next !== null ? { nextDealer: next } : {}),
        title: foul !== null ? { de: `Foul: {s${foul}}`, en: `Foul: {s${foul}}` } : draw ? { de: 'Unentschieden, 60 zu 60 Augen', en: 'A draw, 60 card points each' } : {
          de: `{s${declarer}}: ${name.de} ${over ? 'überreizt' : won ? 'gewonnen' : 'verloren'}${score.de}`,
          en: `{s${declarer}}: ${name.en} ${over ? 'overbid' : won ? 'won' : 'lost'}${score.en}`,
        },
        lines,
        total: String(total === 0 ? 0 : points[totalSeat ?? declarer] || points[other]),
        totalSeat: totalSeat ?? (points[declarer] ? declarer : other),
        ...(draw ? { notes: [{ de: 'Bei 60 zu 60 gewinnt niemand.', en: 'Nobody wins at 60 each.' }] } : over ? { notes: [{ de: `Das Spiel war ${base * steps * extra} wert, gereizt waren ${bid}. Damit ist es verloren.`, en: `The game was worth ${base * steps * extra}, but the bid was ${bid}. That makes it a loss.` }] } : {}),
      };
    },

    view(state, seat) {
      const { declarer, dealer, trump, phase } = state; const o = opt(state); const nul = trump === 'N';
      const me = seat === state.turn && !this.auto(state);
      const zones = [];
      for (const s of [0, 1]) {
        const cards = [];
        state.slots[s].forEach((slot, i) => {
          if (slot.under) cards.push({ id: `?u${s}-${i}`, face: null, slot: i, under: true });
          if (slot.top) cards.push(slot.open ? show(slot.top, { slot: i, ...(phase === 'karte' ? { mark: { de: 'Trumpf', en: 'trumps' }, tone: 'gold' } : {}) }) : { id: `?t${s}-${i}`, face: null, slot: i });
        });
        if (state.hand) {
          const mine = s === seat || phase === 'end'; const known = mine ? sorted(state, handCards(state, s)) : [];
          zones.push({ id: `hand${s}`, kind: 'hand', owner: s, cards: [...known.map((c) => show(c)), ...kit.hide(state.hand[s].length - known.length, `h${s}-`)] });
          zones.push({ id: `grid${s}`, kind: 'tray', owner: s, slots: 4, cards });
        } else zones.push({ id: `grid${s}`, kind: 'grid', owner: s, cols: 4, cards });
      }
      zones.push({ id: 'trick', kind: 'trick', cards: state.trick.map((x) => show(x.card, { by: x.seat })) });

      const bid = state.bid?.value || 0; const count = state.hand ? 'Hand' : 'offenen';
      let prompt;
      if (phase === 'karte') { const card = turnedCard(state); const t = TRUMP_NAME[turned(state)]; prompt = { de: `${kit.cardName(card).de} liegt oben: ${t.de}${turned(state) === 'G' ? '' : ' ist Trumpf'}`, en: `The ${kit.cardName(card).en} is turned up: ${turned(state) === 'G' ? 'grand' : `${t.en.toLowerCase()} are trumps`}` }; } else if (phase === 'reizen') {
        const n = nextBid(state);
        if (!me) prompt = { de: `{s${state.turn}} überlegt beim Reizen`, en: `{s${state.turn}} considers the bidding` }; else if (seat !== dealer) prompt = { de: `{s${dealer}} bietet ${bid}. Hältst du das?`, en: `{s${dealer}} bids ${bid}. Do you hold it?` }; else prompt = bid ? { de: `{s${1 - dealer}} hält ${bid}. Sagst du ${n}?`, en: `{s${1 - dealer}} holds ${bid}. Do you bid ${n}?` } : { de: `Reizen: Willst du für ${n} spielen?`, en: `Bidding: do you want to play for ${n}?` };
      } else if (phase === 'trump' && bid) prompt = me ? { de: `Was spielst du? Gereizt sind ${bid}`, en: `What do you play? The bid is ${bid}` } : { de: `{s${state.turn}} wählt Trumpf`, en: `{s${state.turn}} chooses trumps` };
      else if (phase === 'trump' && o.trumpf === 'acht') prompt = me ? { de: 'Schau dir alle Karten an und wähle Trumpf', en: 'Look at all the cards and choose trumps' } : { de: `{s${state.turn}} wählt Trumpf`, en: `{s${state.turn}} chooses trumps` };
      else if (phase === 'trump') prompt = me ? { de: `Wähle Trumpf nach deinen vier ${count === 'Hand' ? 'Handkarten' : 'offenen Karten'}`, en: `Choose trumps from your four ${count === 'Hand' ? 'hand' : 'open'} cards` } : { de: `{s${state.turn}} wählt Trumpf`, en: `{s${state.turn}} chooses trumps` };
      else if (phase === 'kontra') prompt = me ? (nul || trump === 'G' ? { de: `{s${declarer}} spielt ${TRUMP_NAME[trump].de}. Hältst du dagegen?`, en: `{s${declarer}} plays ${TRUMP_NAME[trump].en.toLowerCase()}. Do you double?` } : { de: `${TRUMP_NAME[trump].de} ist Trumpf. Hältst du dagegen?`, en: `${TRUMP_NAME[trump].en} are trumps. Do you double?` }) : { de: `{s${state.turn}} überlegt, ob Kontra lohnt`, en: `{s${state.turn}} considers doubling` };
      else if (phase === 're') prompt = me ? { de: 'Kontra! Bleibst du dabei und sagst Re?', en: 'Doubled! Do you redouble?' } : { de: `{s${declarer}} überlegt, ob Re kommt`, en: `{s${declarer}} considers redoubling` };
      else if (phase === 'dealing') prompt = { de: 'Die übrigen Karten werden aufgedeckt', en: 'The remaining cards are turned up' };
      else if (phase === 'end') prompt = { de: 'Runde beendet', en: 'Round over' };
      else if (state.trick.length === 2) {
        const w = state.trick[kit.trickWinner(state.trick.map((x) => x.card), power(state))].seat;
        prompt = w === seat ? { de: 'Dein Stich!', en: 'Your trick!' } : { de: `Stich für {s${w}}`, en: `{s${w}} takes the trick` };
      } else if (state.flip.length && !state.trick.length) prompt = { de: 'Neue Karten werden aufgedeckt', en: 'New cards are turned up' };
      else if (me && state.trick.length) {
        const lead = state.trick[0].card;
        const must = ownCards(state, seat).some((c) => follows(c, lead, state));
        const what = isTrump(lead, state) ? { de: 'Trumpf', en: 'trumps' } : SUIT_NAMES[suit(lead)];
        prompt = must ? { de: `Du bist dran: ${what.de} bedienen`, en: `Your turn: follow ${what.en.toLowerCase()}` } : { de: state.hand ? `Kein ${what.de}: freie Wahl` : `Kein ${what.de} offen: freie Wahl`, en: state.hand ? `No ${what.en.toLowerCase()}: play anything` : `No ${what.en.toLowerCase()} open: play anything` };
      } else if (me) prompt = { de: 'Du spielst aus', en: 'You lead' };
      else prompt = { de: `{s${state.turn}} ist dran`, en: `{s${state.turn}} to play` };

      const early = phase === 'reizen'; const doubler = 1 - declarer;
      const badge = (s) => {
        const out = [];
        if (s === declarer && !early) out.push({ text: { de: 'Ansager', en: 'Declarer' }, tone: 'gold' });
        if (s === doubler && state.kontra >= 2) out.push({ text: { de: 'Kontra', en: 'Double' }, tone: 'red' });
        if (s === declarer && state.kontra === 4) out.push({ text: { de: 'Re', en: 'Redouble' }, tone: 'red' });
        return out;
      };
      const v = trump ? value(state) : null; const facts = [];
      if (trump) facts.push(nul ? { label: { de: 'Spiel', en: 'Game' }, value: TRUMP_NAME.N, icon: 'N' } : !o.jacks && trump === 'G' ? { label: { de: 'Trumpf', en: 'Trumps' }, value: { de: 'keiner (Grand)', en: 'none (grand)' }, icon: 'G' } : { label: { de: 'Trumpf', en: 'Trumps' }, value: TRUMP_NAME[trump], icon: trump });
      if (bid) facts.push({ label: early ? { de: 'Gereizt bis', en: 'Bidding at' } : { de: 'Reizwert', en: 'Bid' }, value: String(bid) });
      return {
        phase,
        prompt,
        tip: me ? tip(state, seat) : null,
        seats: [0, 1].map((s) => ({
          cards: kit.sum(state.slots[s], (x) => (x.top ? 1 : 0) + (x.under ? 1 : 0)) + (state.hand?.[s].length || 0),
          tricks: state.tricks[s], points: state.eyes[s], badges: badge(s),
        })),
        zones,
        facts,
        score: v && !state.simple && !o.augen ? {
          left: v.base, right: v.factor, op: '×', total: v.total,
          leftLabel: { de: 'Grundwert', en: 'Base' }, rightLabel: { de: 'Stufen', en: 'Multiplier' },
        } : null,
        meters: nul ? [] : [0, 1].map((s) => ({ label: { de: 'Augen', en: 'Card points' }, value: state.eyes[s], max: 120, goal: s === declarer ? 61 : 60, seat: s })),
        lastTrick: state.last && { winner: state.last.winner, cards: state.last.cards.map((x) => show(x.card, { by: x.seat })) },
      };
    },

    /** Unbekannt sind für beide Spieler dieselben Karten: alles, was verdeckt liegt. Dazu kommt die Hand des anderen. */
    determinize(state, seat, rng) {
      const s = clone(state);
      const holes = [];
      for (const side of s.slots) {
        for (const slot of side) {
          if (slot.under) holes.push([slot, 'under']);
          if (slot.top && !slot.open) holes.push([slot, 'top']);
        }
      }
      if (s.hand) s.hand.forEach((h, i) => { for (let k = i === seat ? s.sicht[i] : 0; k < h.length; k++) holes.push([h, k]); });
      const cards = kit.shuffle(holes.map(([slot, key]) => slot[key]), rng);
      holes.forEach(([slot, key], i) => { slot[key] = cards[i]; });
      return s;
    },
  };
};
