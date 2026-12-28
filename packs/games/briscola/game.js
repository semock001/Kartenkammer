/*
 * Briscola für zwei bis fünf Spieler.
 *
 * Zu zweit und zu dritt spielt jeder für sich, zu viert Sitz 0 und 2 gegen 1 und 3. Zu fünft ist es Briscola chiamata:
 * Alle 40 Karten sind verteilt, wer am tiefsten bietet, ruft eine Karte. Wer sie hat, ist der geheime Partner.
 *
 * state.phase:  ruf    → zu fünft: reihum eine immer niedrigere Karte rufen oder passen
 *               farbe  → zu fünft: der Rufer nennt die Trumpffarbe
 *               neu    → zu fünft: alle haben gepasst, der Nächste gibt
 *               play   → state.turn legt eine Karte, vorher darf er tauschen oder ein Zeichen geben
 *               ziehen → alle ziehen nach (automatisch)
 *               ende
 *
 * state.talon[0] ist die offene Trumpfkarte, gezogen wird mit pop() vom Ende.
 * state.known[sitz] sind Karten auf der Hand, die der ganze Tisch kennt, state.signs[sitz] Zeichen für den Partner.
 * Wer der gerufene Partner ist, steht nirgends: Es ergibt sich daraus, wer die gerufene Karte hat oder hatte.
 */
export default (kit) => {
  const { suit, rank, show, hide, sum, clone, SUIT_NAMES } = kit;

  const SUITS = ['C', 'S', 'H', 'D'];
  const LADDER = { drei: '24567JQK3A', sieben: '23456JQK7A' };                                // aufsteigend. In Portugal steht die Sieben, wo sonst die Drei steht
  const EYES = [0, 0, 0, 0, 0, 2, 3, 4, 10, 11];
  const WIN = 61;
  const s = (i) => `{s${i}}`;
  const RANK = {
    A: { de: 'Ass', en: 'ace' }, K: { de: 'König', en: 'king' }, Q: { de: 'Dame', en: 'queen' }, J: { de: 'Bube', en: 'jack' }, 7: { de: 'Sieben', en: 'seven' }, 6: { de: 'Sechs', en: 'six' }, 5: { de: 'Fünf', en: 'five' }, 4: { de: 'Vier', en: 'four' }, 3: { de: 'Drei', en: 'three' }, 2: { de: 'Zwei', en: 'two' },
  };
  const low = (x) => x.en.toLowerCase();

  /* ------------------------------------------------------------ Karten */
  const step = (o, card) => LADDER[o.leiter].indexOf(rank(card));
  const eyes = (o, card) => EYES[step(o, card)];
  const beats = (state, a, b) => (suit(a) === suit(b) ? step(state.opt, a) > step(state.opt, b) : suit(a) === state.trump);
  function leading(state, trick) { let b = 0; for (let i = 1; i < trick.length; i++) if (beats(state, trick[i].card, trick[b].card)) b = i; return b; }
  const seats = (state) => Array.from({ length: state.n }, (_, i) => i);
  /** Muss gerade bedient werden? */
  const strict = (state) => state.opt.bedienen === 'immer' || (state.opt.bedienen === 'ende' && state.n < 5 && !state.talon.length);
  function playable(state, seat) {
    const hand = state.hands[seat]; if (!state.trick.length || !strict(state)) return hand;
    const same = hand.filter((c) => suit(c) === suit(state.trick[0].card)); return same.length ? same : hand;
  }
  const cardName = (c) => ({ de: `${SUIT_NAMES[suit(c)].de}-${RANK[rank(c)].de}`, en: `${RANK[rank(c)].en} of ${low(SUIT_NAMES[suit(c)])}` });

  /* ------------------------------------------------------------ Parteien */
  /** Zu fünft: Wer hat oder hatte die gerufene Karte? */
  function calledSeat(state) {
    if (!state.called) return null; const x = state.log.find((e) => e.card === state.called);
    return x ? x.seat : seats(state).find((i) => state.hands[i].includes(state.called));
  }
  /** Partei eines Sitzes (Wahrheit). Zu fünft: 0 Rufer und Partner, 1 die anderen. */
  const camp = (state, seat) => (state.n === 4 ? seat % 2 : state.n === 5 ? (state.caller === null ? seat : seat === state.caller || seat === calledSeat(state) ? 0 : 1) : seat);
  /** Weiß der ganze Tisch, wer der Partner ist? */
  const open = (state) => state.n === 5 && state.called && (state.log.some((x) => x.card === state.called) || state.phase === 'ende');
  const partnerOf = (state, seat) => (state.n === 4 ? (seat + 2) % 4 : null);
  /** Dürfen die Partner vor den letzten Karten ihre Blätter vergleichen? */
  const peeks = (state) => state.n === 4 && state.opt.blick && !state.talon.length && state.phase !== 'ende';

  /* ------------------------------------------------------------ Ablauf */
  function deal(state, ctx) {
    const { n, opt } = state; let deck = kit.buildDeck(ctx.manifest.deck); if (n === 3) deck = deck.filter((c) => c !== 'C2.0');
    const cards = kit.shuffle(deck, ctx.rng); const size = n === 5 ? 8 : opt.karten; state.first = (state.dealer + 1) % n; state.turn = state.first;
    state.hands = seats(state).map((i) => cards.slice(i * size, (i + 1) * size)); const rest = cards.slice(n * size);
    state.up = n < 5 && !opt.blank ? rest[0] : null; state.talon = rest; state.trump = state.up ? suit(state.up) : null;
    Object.assign(state, { phase: n === 5 ? 'ruf' : 'play', bid: null, calls: seats(state).map(() => null), out: seats(state).map(() => false), caller: null, called: null, need: WIN });
    ctx.emit({ type: 'deal' });
  }

  function collect(state, ctx) {
    const { trick, opt } = state; const winner = trick[leading(state, trick)].seat; const gain = sum(trick, (x) => eyes(opt, x.card));
    state.eyes[winner] += gain; state.tricks[winner] += 1; state.winners.push(winner); state.trick = []; state.turn = winner; state.fresh = seats(state).map(() => null);
    ctx.emit({ type: 'trick', seat: winner, value: opt.blind ? 0 : gain });
    if (state.wait && !state.trump) { state.phase = 'farbe'; state.turn = state.caller; return; }                              // die Farbe wird erst nach dem ersten Stich genannt
    if (!state.hands.some((h) => h.length)) { state.phase = 'ende'; return; }
    if (state.talon.length) state.phase = 'ziehen';
  }
  function draw(state, ctx) {
    for (let k = 0; k < state.n; k++) {
      const seat = (state.turn + k) % state.n; const card = state.talon.pop(); state.hands[seat].push(card); state.fresh[seat] = card;
      if (!state.talon.length && state.up) { state.known[seat].push(card); state.up = null; }
    }
    state.phase = 'play'; if (!state.talon.length) ctx.emit({ type: 'say', seat: state.turn, text: { de: 'Der Stapel ist leer', en: 'The stock is empty' } });
  }

  /** Karte, mit der seat die offene Trumpfkarte tauschen darf, oder null. */
  function swapCard(state, seat) {
    if (state.phase !== 'play' || state.turn !== seat || !state.up || !state.talon.length || state.opt.tausch === 'ohne') return null;
    const height = step(state.opt, state.up);
    for (const [r, from, to] of [['7', 5, 9], ['2', 1, 4]]) {
      if (r === '7' && state.opt.tausch === 'zwei') continue; if (r === '2' && state.opt.tausch === 'sieben') continue;
      const card = `${state.trump}${r}.0`; const top = r === '2' && state.opt.tausch === 'zwei' ? 9 : to;                      // gilt nur die Zwei, holt sie jede Karte
      if (state.hands[seat].includes(card) && height > step(state.opt, card) && height >= from && height <= top) return card;
    }
    return null;
  }
  /** Höchster eigener Trumpf ab dem Buben, den der Partner noch nicht kennt. */
  function signCard(state, seat) {
    if (state.n !== 4 || !state.opt.zeichen || state.phase !== 'play' || state.turn !== seat || !state.trump || peeks(state)) return null;
    return state.hands[seat].filter((c) => suit(c) === state.trump && step(state.opt, c) > 4 && !state.signs[seat].includes(c) && !state.known[seat].includes(c)).sort((a, b) => step(state.opt, b) - step(state.opt, a))[0] || null;
  }

  /* ------------------------------------------------------------ Rufen (zu fünft) */
  /** Alle Gebote von oben nach unten: erst jeder Rang, danach die Zwei mit immer mehr Augen. */
  function ladderOf(state) {
    const ranks = [...LADDER[state.opt.leiter]].reverse().map((r) => ({ rank: r, need: WIN })); const more = [];
    if (state.opt.hoch) for (let v = 65; v <= 120; v += 5) more.push({ rank: '2', need: v });
    return [...ranks, ...more];
  }
  const bids = (state) => ladderOf(state).slice(state.bid === null ? 0 : state.bid + 1);
  const bidName = (b) => ({ de: `${RANK[b.rank].de}${b.need > WIN ? ` mit ${b.need}` : ''}`, en: `${RANK[b.rank].en}${b.need > WIN ? ` with ${b.need}` : ''}` });
  function nextCaller(state) {
    const left = seats(state).filter((i) => !state.out[i]);
    if (!left.length) { state.phase = 'neu'; return; }
    if (left.length === 1 && state.bid !== null) { [state.caller] = left; settleCall(state); return; }
    if (state.bid !== null && !bids(state).length) { state.caller = state.best; settleCall(state); return; }
    do state.turn = (state.turn + 1) % state.n; while (state.out[state.turn]);
  }
  function settleCall(state) {
    const b = ladderOf(state)[state.bid]; state.need = b.need; state.wanted = b.rank; state.wait = state.opt.dunkel; state.turn = state.wait ? state.first : state.caller; state.phase = state.wait ? 'play' : 'farbe';
  }

  /**
   * Was weiß seat? sure: Karten, die er bei jedem kennt · room: wie viele je Hand unbekannt sind · pool: die unbekannten Karten ·
   * gone: Farben, die jemand nicht mehr hat, weil er nicht bedienen konnte · fixed, top: bekannte Karten unten und oben im Stapel.
   */
  function hidden(state, seat) {
    const all = seats(state); const { opt, talon, n } = state; const mate = seat >= 0 ? partnerOf(state, seat) : null;
    const sure = all.map((i) => (i === seat || opt.offen || (mate === i && peeks(state)) ? state.hands[i].slice() : state.hands[i].filter((c) => state.known[i].includes(c) || (mate === i && state.signs[i].includes(c)))));
    const fixed = state.up ? 1 : 0; const top = opt.offen && talon.length > fixed ? [talon.at(-1)] : []; const gone = all.map(() => ({}));
    const dry = { 2: 20, 3: 13, 4: 10, 5: 8 }[n] - opt.karten;                                                                    // ab diesem Stich zieht niemand mehr nach
    if (strict(state)) for (let i = dry * n; i < state.log.length; i += n) { const t = state.log.slice(i, i + n); for (const e of t.slice(1)) if (suit(e.card) !== suit(t[0].card)) gone[e.seat][suit(t[0].card)] = true; }
    return { sure, gone, fixed, top, room: all.map((i) => state.hands[i].length - sure[i].length), pool: [...all.flatMap((i) => state.hands[i].filter((c) => !sure[i].includes(c))), ...talon.slice(fixed, talon.length - top.length)] };
  }

  /* ------------------------------------------------------------ Texte */
  const trumpWord = (state) => SUIT_NAMES[state.trump];
  function prompt(state, seat) {
    const { phase, turn, trick, n } = state; const me = turn === seat;
    if (phase === 'ende') return { de: 'Runde beendet', en: 'Round over' };
    if (phase === 'neu') return { de: 'Alle passen. Der Nächste gibt neu', en: 'Everyone passed. The next player deals again' };
    if (phase === 'ziehen') return { de: n === 2 ? 'Beide ziehen eine Karte' : 'Alle ziehen eine Karte', en: n === 2 ? 'Both draw a card' : 'Everyone draws a card' };
    if (trick.length === n) { const w = trick[leading(state, trick)].seat; const g = sum(trick, (x) => eyes(state.opt, x.card)); return w === seat ? { de: `Dein Stich mit ${g} Augen`, en: `Your trick, ${g} points` } : { de: `Stich für ${s(w)}: ${g} Augen`, en: `${s(w)} takes the trick, ${g} points` }; }
    if (phase === 'ruf') {
      const b = state.bid === null ? null : bidName(ladderOf(state)[state.bid]);
      const end = state.bid !== null && state.bid >= 9;                                                                              // tiefer als die Zwei geht es nicht mehr
      if (me && end) return { de: `${s(state.best)} ruft: ${b.de}. Versprichst du mehr Augen?`, en: `${s(state.best)} calls the ${b.en}. Do you promise more points?` };
      if (me) return b ? { de: `${s(state.best)} ruft: ${b.de}. Rufst du tiefer?`, en: `${s(state.best)} calls the ${b.en}. Do you go lower?` } : { de: 'Welche Karte rufst du, oder passt du?', en: 'Which card do you call, or do you pass?' };
      return b ? { de: `Gerufen: ${b.de}. ${s(turn)} überlegt`, en: `Called: ${b.en}. ${s(turn)} is thinking` } : { de: `${s(turn)} überlegt`, en: `${s(turn)} is thinking` };
    }
    if (phase === 'farbe') return me ? { de: `In welcher Farbe suchst du die Karte „${RANK[state.wanted].de}“?`, en: `Which suit should your ${RANK[state.wanted].en} have?` } : { de: `${s(turn)} bestimmt Trumpf`, en: `${s(turn)} chooses trumps` };
    if (!me) return { de: `${s(turn)} ist dran`, en: `${s(turn)} to play` };
    if (!trick.length) return { de: 'Du spielst aus', en: 'You lead' };
    if (strict(state)) { const lead = SUIT_NAMES[suit(trick[0].card)]; return state.hands[seat].some((c) => suit(c) === suit(trick[0].card)) ? { de: `Du bist dran: ${lead.de} bedienen`, en: `Your turn: follow ${low(lead)}` } : { de: 'Bedienen kannst du nicht: Leg eine beliebige Karte', en: 'You cannot follow: play any card' }; }
    return { de: 'Leg eine beliebige Karte', en: 'Play any card' };
  }

  /** Einsteigerhilfe: ein Satz zur Lage. */
  function tip(state, seat) {
    const { phase, trick, n, opt } = state; const hand = state.hands[seat]; const load = RANK[LADDER[opt.leiter][8]];
    if (phase === 'ruf' && state.bid >= 9 && state.bid !== null) return { de: 'Tiefer als die Zwei geht es nicht. Wer jetzt übernehmen will, muss mit seinem Partner mehr Augen schaffen.', en: 'There is nothing below the two. To take over now, you and your partner have to make more points.' };
    if (phase === 'ruf') return state.bid === null ? { de: 'Wer die gerufene Karte hat, spielt heimlich mit dir gegen drei. Je tiefer du rufst, desto schwächer ist dein Partner.', en: 'Whoever holds the card you call is your secret partner against three. The lower you call, the weaker your partner.' } : { de: 'Das tiefste Gebot gewinnt. Der Rufer und sein Partner brauchen 61 der 120 Augen.', en: 'The lowest bid wins. The caller and their partner need 61 of the 120 points.' };
    if (phase === 'farbe') return { de: 'Nimm die Farbe, in der du die meisten hohen Karten hast. Sie wird Trumpf.', en: 'Choose the suit in which you hold the most high cards. It becomes trumps.' };
    if (phase !== 'play') return null;
    if (swapCard(state, seat)) return { de: 'Du darfst deinen kleinen Trumpf gegen die offene Karte tauschen. Das lohnt sich immer.', en: 'You may swap your small trump for the open card. That is always worth it.' };
    if (!trick.length) {
      if (!state.winners.length) return { de: `Wichtig sind Ass (11 Augen) und ${load.de} (10). Danach kommen König 4, Dame 3 und Bube 2, der Rest zählt nichts.`, en: `The ace (11) and the ${load.en} (10) matter most. Then come king 4, queen 3 and jack 2. The rest is worth nothing.` };
      if (state.winners.length < 3) return { de: 'Spiel eine Karte ohne Wert aus. Wer nach dir kommt, darf sonst mit jedem Trumpf zugreifen.', en: 'Lead a card worth nothing. Otherwise anyone after you can grab it with any trump.' };
      return null;
    }
    const b = trick[leading(state, trick)]; const pot = sum(trick, (x) => eyes(opt, x.card)); const mate = n === 4 && b.seat === partnerOf(state, seat);
    if (mate) return { de: 'Der Stich gehört deinem Partner. Leg Augen dazu, wenn niemand mehr kommt.', en: 'Your partner is winning this trick. Add points if nobody plays after you.' };
    if (pot >= 10 && hand.some((c) => beats(state, c, b.card))) return { de: `In dem Stich liegen ${pot} Augen. Dafür darf auch ein Trumpf weg.`, en: `There are ${pot} points in this trick. That is worth a trump.` };
    if (state.winners.length < 4) return strict(state) ? null : { de: 'Bedienen musst du nicht. Eine höhere Karte derselben Farbe oder ein Trumpf gewinnt, alles andere verliert.', en: 'You need not follow suit. A higher card of the same suit or a trump wins, anything else loses.' };
    return null;
  }

  function explain(state, seat, id) {
    const [verb, arg] = id.split(/:(.*)/); const { opt, trick } = state;
    if (verb === 'tauschen') return { de: 'so bekommst du den höheren Trumpf', en: 'that gets you the higher trump' };
    if (verb === 'zeichen') return { de: 'so weiß dein Partner, welchen Trumpf du hast', en: 'this tells your partner which trump you hold' };
    if (verb === 'passe') return { de: 'dafür ist dein Blatt nicht stark genug', en: 'your hand is not strong enough for more' };
    if (verb === 'ruf') return { de: 'mit diesem Partner solltest du 61 schaffen', en: 'with that partner you should reach 61' };
    if (verb === 'farbe') return { de: 'davon hast du die stärksten Karten', en: 'you hold the strongest cards there' };
    if (verb !== 'karte') return null;
    const v = eyes(opt, arg);
    if (!trick.length) return suit(arg) === state.trump ? (v ? { de: 'der Trumpf kommt hier wohl durch', en: 'the trump will probably win here' } : { de: 'ein kleiner Trumpf, der wenig kostet', en: 'a small trump that costs little' }) : v >= 10 ? { de: 'so kommt sie am ehesten durch', en: 'this is its best chance to win' } : { de: 'damit gibst du wenig preis', en: 'this gives little away' };
    const all = trick.concat({ seat, card: arg }); const w = all[leading(state, all)].seat; const pot = sum(all, (x) => eyes(opt, x.card));
    if (w === seat) return all.length === state.n ? { de: `damit holst du ${pot} Augen`, en: `this wins ${pot} points` } : { de: 'damit liegst du vorn', en: 'this puts you ahead' };
    if (state.n === 4 && w === partnerOf(state, seat)) return v ? { de: 'dein Partner liegt vorn, gib ihm Augen', en: 'your partner is winning, add points' } : { de: 'dein Partner liegt schon vorn', en: 'your partner is already winning' };
    return v ? { de: 'mehr als diese Augen verlierst du dabei nicht', en: 'you lose no more than these points' } : { de: 'den Stich lohnt es nicht zu nehmen', en: 'this trick is not worth taking' };
  }

  const sortHand = (state, hand) => { const o = [...(state.trump ? [state.trump] : []), ...'CHSD'].filter((x, i, l) => l.indexOf(x) === i); return hand.slice().sort((a, b) => o.indexOf(suit(a)) - o.indexOf(suit(b)) || step(state.opt, b) - step(state.opt, a)); };

  return {
    /* Für ai.js: dieselben Regeln. */
    LADDER, EYES, camp, calledSeat, ladderOf, playable, hidden, explain,

    setup(ctx) {
      const n = ctx.players; const o = ctx.options; const zero = () => new Array(n).fill(0);
      const state = {
        phase: 'play', n, dealer: ctx.dealer, first: 0, turn: 0,
        opt: { karten: n === 5 ? 8 : o.karten, blank: o.blank, bedienen: o.bedienen, tausch: o.blank ? 'ohne' : o.tausch, leiter: o.leiter, blick: o.blick, zeichen: o.zeichen, offen: o.offen && n < 5, blind: o.zaehlen === 'selbst', cappotto: o.cappotto, hoch: o.hoch, dunkel: o.dunkel },
        hands: [], talon: [], up: null, trump: null, trick: [], log: [], winners: [], eyes: zero(), tricks: zero(), known: seats({ n }).map(() => []), signs: seats({ n }).map(() => []), fresh: seats({ n }).map(() => null),
        bid: null, best: null, calls: [], out: [], caller: null, wanted: null, called: null, need: WIN, wait: false, foul: null,
      };
      deal(state, ctx); return state;
    },

    turn: (state) => (['play', 'ruf', 'farbe'].includes(state.phase) && state.trick.length < state.n ? state.turn : null),

    auto(state) {
      if (state.phase === 'neu') return { id: 'neu', delay: 2000 };
      if (state.phase === 'ziehen') return { id: 'ziehen', delay: 260 };
      return state.trick.length === state.n ? { id: 'einsammeln', delay: 1200 } : null;
    },

    legal(state, seat) {
      if (seat !== state.turn || this.auto(state) || state.phase === 'ende') return [];
      if (state.phase === 'ruf') {
        const list = bids(state); const at = state.bid === null ? 0 : state.bid + 1;
        return [...list.map((b, i) => { const name = bidName(b); return { id: `ruf:${at + i}`, label: { de: `${name.de} rufen`, en: `Call the ${name.en}` }, tone: 'gold', ...(list.length > 1 ? { scale: 'ruf', value: i + 1 } : {}) }; }), { id: 'passe', label: { de: 'Passen', en: 'Pass' }, tone: 'muted', pace: 0.7 }];
      }
      if (state.phase === 'farbe') return SUITS.map((x) => ({ id: `farbe:${x}`, label: SUIT_NAMES[x], icon: x, group: { de: 'Trumpf', en: 'Trumps' } }));
      const out = playable(state, seat).map((card) => ({ id: `karte:${card}`, card }));
      const swap = swapCard(state, seat); if (swap) out.push({ id: 'tauschen', drop: { card: swap, zone: 'talon' }, label: { de: `${cardName(swap).de} tauschen`, en: `Swap the ${cardName(swap).en}` }, tone: 'gold' });
      const sign = signCard(state, seat); if (sign) out.push({ id: 'zeichen', label: { de: `Zeichen: ${RANK[rank(sign)].de}`, en: `Signal: ${RANK[rank(sign)].en}` }, tone: 'blue', quiet: true, pace: 0.4 });
      return out;
    },

    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(/:(.*)/);
      if (verb === 'einsammeln') { collect(state, ctx); return; }
      if (verb === 'ziehen') { draw(state, ctx); return; }
      if (verb === 'neu') { state.dealer = (state.dealer + 1) % state.n; deal(state, ctx); return; }
      if (state.phase === 'ruf') {
        if (verb === 'passe') { state.out[seat] = true; state.calls[seat] = 'passe'; ctx.emit({ type: 'say', seat, sound: 'pass', text: { de: 'Ich passe', en: 'Pass' } }); } else {
          state.bid = Number(arg); state.best = seat; state.calls = state.calls.map((c) => (c === 'passe' ? c : null)); state.calls[seat] = state.bid; ctx.emit({ type: 'say', seat, sound: 'bid', text: bidName(ladderOf(state)[state.bid]) });
        }
        nextCaller(state); return;
      }
      if (verb === 'farbe') {
        state.trump = arg; state.called = `${arg}${state.wanted}.0`; state.phase = 'play'; state.turn = state.wait ? state.winners.at(-1) : state.first;
        ctx.emit({ type: 'say', seat, sound: 'announce', text: cardName(state.called) }); return;
      }
      if (verb === 'tauschen') {
        const mine = swapCard(state, seat); const { up } = state; state.hands[seat] = state.hands[seat].filter((c) => c !== mine).concat(up); state.known[seat] = state.known[seat].filter((c) => c !== mine).concat(up); state.signs[seat] = state.signs[seat].filter((c) => c !== mine); state.talon[0] = mine; state.up = mine; state.fresh[seat] = up;
        ctx.emit({ type: 'say', seat, sound: 'swap', text: { de: 'Ich tausche', en: 'I swap' } }); ctx.emit({ type: 'flip' }); return;
      }
      if (verb === 'zeichen') { state.signs[seat].push(signCard(state, seat)); return; }
      const before = open(state); state.hands[seat] = state.hands[seat].filter((c) => c !== arg); state.known[seat] = state.known[seat].filter((c) => c !== arg); state.signs[seat] = state.signs[seat].filter((c) => c !== arg); state.fresh[seat] = null;
      state.trick.push({ seat, card: arg }); state.log.push({ seat, card: arg }); state.turn = (seat + 1) % state.n;
      if (!before && open(state)) ctx.emit({ type: 'bonus', seat, sound: 'pair', text: seat === state.caller ? { de: 'Allein gegen vier!', en: 'Alone against four!' } : { de: 'Der Partner!', en: 'The partner!' } });
    },

    /** Falsche Karte bei der Spielhilfe „Foul“ (nur möglich, wenn bedient werden muss): Die Partei verliert die Runde. */
    foul(state, seat) { if (state.phase === 'play') { state.foul = seat; state.phase = 'ende'; } },

    result(state) {
      if (state.phase !== 'ende') return null; const { n, opt, foul } = state; const all = seats(state); const nextDealer = (state.dealer + 1) % n; const group = (list) => list.map(s).join(', ');
      const value = (i) => state.eyes[i] + (n === 4 ? state.eyes[(i + 2) % 4] : 0); const feats = all.map(() => []); const aces = (list) => state.log.filter((x, k) => rank(x.card) === 'A' && list.includes(state.winners[Math.floor(k / n)])).length;
      if (n === 5) {
        const own = all.filter((i) => camp(state, i) === 0); const rest = all.filter((i) => camp(state, i) === 1); const got = sum(own, (i) => state.eyes[i]); const won = foul !== null ? !own.includes(foul) : got >= state.need; const alone = own.length === 1; const cap = opt.cappotto && foul === null && (got === 120 || got === 0) ? 2 : 1; const sign = won ? 1 : -1; const points = all.map((i) => (own.includes(i) ? (i === state.caller ? (alone ? 4 : 2) : 1) : -1) * sign * cap);
        const name = cardName(state.called); const lines = [{ label: `${group(own)} : ${group(rest)}`, value: { de: `${got} : ${120 - got} Augen`, en: `${got} : ${120 - got} points` } }, { label: { de: 'Gebraucht', en: 'Needed' }, value: String(state.need) }, { label: alone ? { de: 'Der Rufer spielte allein gegen vier', en: 'The caller played alone against four' } : { de: 'Der Rufer zählt doppelt', en: 'The caller counts twice' }, value: alone ? '× 4' : '× 2' }];
        if (cap > 1) lines.push({ label: { de: 'Alle 120 Augen', en: 'All 120 points' }, value: '× 2' }); if (won) { feats[state.caller].push('gerufen'); for (const i of own) if (got >= 100) feats[i].push('hundert'); }
        if (foul === null) for (const list of [own, rest]) { const mine = list === own ? got : 120 - got; for (const i of list) { if (mine >= 80 && (list === own) === won) feats[i].push('klar'); if (aces(list) === 4) feats[i].push('asse'); } }
        return { points, winners: won ? own : rest, nextDealer, lines, ...(feats.some((f) => f.length) ? { feats } : {}), totalSeat: state.caller, total: String(points[state.caller]).replace('-', '−'), title: foul !== null ? { de: `Foul: ${s(foul)}`, en: `Foul: ${s(foul)}` } : won ? { de: `${s(state.caller)} gewinnt mit ${name.de}`, en: `${s(state.caller)} wins with the ${name.en}` } : { de: `${s(state.caller)} verliert mit ${name.de}`, en: `${s(state.caller)} loses with the ${name.en}` } };
      }
      const teams = n === 4 ? [[0, 2], [1, 3]] : all.map((i) => [i]); const score = teams.map((t) => sum(t, (i) => state.eyes[i])); const most = Math.max(...score);
      const best = foul !== null ? teams.filter((t) => !t.includes(foul)) : teams.filter((_, i) => score[i] === most); const winners = best.length === 1 || foul !== null ? best.flat() : []; const cap = opt.cappotto && most === 120 && foul === null ? 2 : 1;
      const lines = teams.map((t, i) => ({ label: group(t), value: { de: `${score[i]} Augen`, en: `${score[i]} points` } })); if (cap > 1) lines.push({ label: { de: 'Alle 120 Augen zählen doppelt', en: 'All 120 points count twice' }, value: '× 2' });
      if (winners.length) lines.push({ label: { de: `Gewonnene Runde: ${group(winners)}`, en: `Round won: ${group(winners)}` }, value: `+${cap}` });
      for (const i of winners) if (foul === null) { if (value(i) >= 100) feats[i].push('hundert'); if (value(i) === 61) feats[i].push('knapp'); if (value(i) >= 80) feats[i].push('klar'); }
      if (foul === null) for (const t of teams) if (aces(t) === 4) for (const i of t) feats[i].push('asse');
      return {
        points: all.map((i) => (winners.includes(i) ? cap : 0)), winners, nextDealer, lines, ...(feats.some((f) => f.length) ? { feats } : {}), ...(winners.length ? {} : { aside: all }),
        title: foul !== null ? { de: `Foul: ${s(foul)}`, en: `Foul: ${s(foul)}` } : winners.length ? { de: `Gewonnen mit ${most} Augen: ${group(winners)}`, en: `Won with ${most} points: ${group(winners)}` } : { de: `Unentschieden mit ${most} Augen`, en: `A draw with ${most} points` },
      };
    },

    view(state, seat) {
      const { phase, trick, n, opt, trump, talon } = state; const over = phase === 'ende'; const me = seat >= 0 && seat === state.turn && !this.auto(state) && !over; const all = seats(state); const mate = seat >= 0 ? partnerOf(state, seat) : null;
      const sees = (i) => i === seat || over || opt.offen || (mate === i && peeks(state));
      const face = (i) => (c) => show(c, c === state.fresh[i] && talon.length ? { from: 'talon' } : {});
      const zones = state.hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: sees(i) ? sortHand(state, h).map(face(i)) : hide(h.length, `h${i}-`).map((c, k) => (state.fresh[i] && k === h.length - 1 ? { ...c, from: 'talon' } : c)) }));
      if (n < 5) zones.push({ id: 'talon', kind: 'stack', count: talon.length, ...(talon.length ? { label: { de: 'Stapel', en: 'Stock' } } : {}), cards: !talon.length ? [] : [...(state.up ? [show(state.up, { turned: true })] : []), ...(talon.length > (state.up ? 1 : 0) ? (opt.offen ? [show(talon.at(-1))] : hide(1, 'talon')) : [])] });
      zones.push({ id: 'stich', kind: 'trick', cards: trick.map((x) => show(x.card, { by: x.seat })) });

      const holder = calledSeat(state); const shown = open(state);
      const badges = (i) => {
        const out = [];
        if (phase === 'ruf' || phase === 'neu') { const c = state.calls[i]; if (c === 'passe') out.push({ text: { de: 'Passt', en: 'Passed' }, tone: 'muted' }); else if (c !== null) out.push({ text: bidName(ladderOf(state)[c]), tone: 'gold' }); return out; }
        if (i === state.caller) out.push({ text: { de: 'Rufer', en: 'Caller' }, tone: 'gold' }); else if (state.called && i === holder && shown) out.push({ text: { de: 'Partner', en: 'Partner' }, tone: 'gold' }); else if (state.called && i === holder && i === seat) out.push({ text: { de: 'Du bist gerufen', en: 'You are called' }, tone: 'gold' });
        if (mate === i) { for (const c of state.signs[i]) out.push({ text: RANK[rank(c)], icon: suit(c), tone: 'green' }); if (!out.length) out.push({ text: { de: 'Partner', en: 'Partner' }, tone: 'blue' }); }
        if (i === seat) for (const c of state.signs[i]) out.push({ text: { de: `gezeigt: ${RANK[rank(c)].de}`, en: `shown: ${RANK[rank(c)].en}` }, icon: suit(c), tone: 'green' });
        return out;
      };
      const facts = []; if (trump) facts.push({ label: { de: 'Trumpf', en: 'Trumps' }, value: trumpWord(state), icon: trump }); else if (n < 5) facts.push({ label: { de: 'Trumpf', en: 'Trumps' }, value: { de: 'keiner', en: 'none' } });
      if (state.wanted && n === 5) facts.push({ label: { de: 'Gerufen', en: 'Called' }, value: { de: `${RANK[state.wanted].de}${state.need > WIN ? `, braucht ${state.need}` : ''}`, en: `${RANK[state.wanted].en}${state.need > WIN ? `, needs ${state.need}` : ''}` } });
      let meters = [];
      if (!opt.blind || over) {
        if (n === 4) { const us = seat >= 0 ? seat % 2 : 0; meters = [us, 1 - us].map((k) => ({ label: k === us ? { de: 'Wir', en: 'Us' } : { de: 'Gegner', en: 'Them' }, value: state.eyes[k] + state.eyes[k + 2], max: 120, goal: 61, mine: seat >= 0 && k === us })); } else if (n === 5 && shown && phase !== 'ruf') { const sum0 = sum(all, (i) => (camp(state, i) === 0 ? state.eyes[i] : 0)); const sum1 = sum(state.eyes, (x) => x) - sum0; meters = [{ label: { de: 'Rufer', en: 'Callers' }, value: sum0, max: 120, goal: state.need, mine: seat >= 0 && camp(state, seat) === 0 }, { label: { de: 'Die anderen', en: 'The others' }, value: sum1, max: 120, goal: 121 - state.need, mine: seat >= 0 && camp(state, seat) === 1 }]; } else if (n < 4) meters = all.map((i) => ({ label: { de: 'Augen', en: 'Points' }, seat: i, value: state.eyes[i], max: 120, ...(n === 2 ? { goal: 61 } : {}) }));
      }
      const why = {}; if (me && phase === 'play' && strict(state) && trick.length) { const may = playable(state, seat); const lead = SUIT_NAMES[suit(trick[0].card)]; for (const c of state.hands[seat]) if (!may.includes(c)) why[c] = { de: `Du musst ${lead.de} bedienen`, en: `You must follow ${low(lead)}` }; }
      const k = state.winners.length;
      return {
        phase, prompt: prompt(state, seat), tip: me ? tip(state, seat) : null, dealer: state.dealer, zones, facts, meters, ...(Object.keys(why).length ? { why } : {}),
        seats: all.map((i) => ({ cards: state.hands[i].length, tricks: state.tricks[i], ...(n === 5 && !opt.blind && phase !== 'ruf' ? { points: state.eyes[i] } : {}), badges: badges(i) })),
        lastTrick: k ? { winner: state.winners[k - 1], cards: state.log.slice((k - 1) * n, k * n).map((x) => show(x.card, { by: x.seat })) } : null,
      };
    },

    /** Mischt alles neu, was seat nicht sehen kann. */
    determinize(state, seat, rng) {
      const x = clone(state); if (x.phase === 'ende') return x; const mate = seat >= 0 ? partnerOf(x, seat) : null; const all = seats(x);
      for (const i of all) if (i !== seat && i !== mate) x.signs[i] = [];                                                       // Zeichen der Gegner sieht man nicht
      const { sure, room, gone, pool, fixed, top } = hidden(x, seat); const order = kit.shuffle(pool, rng); let got; let spare = null;
      const place = () => {
        const free = room.slice(); let extra = order.length - sum(room, (v) => v); const out = []; got = all.map(() => []);
        const fits = (c) => all.filter((i) => room[i] && !gone[i][suit(c)]).length;
        for (const c of order.slice().sort((a, b) => fits(a) - fits(b))) {
          const may = all.filter((i) => free[i] && !gone[i][suit(c)]); const total = sum(may, (i) => free[i]) + extra; if (!total) return null;
          let y = rng() * total; const i = may.find((k) => { y -= free[k]; return y < 0; }); if (i === undefined) { extra--; out.push(c); } else { free[i]--; got[i].push(c); }
        }
        return out;
      };
      for (let i = 0; i < 40 && !spare; i++) spare = place();
      if (!spare) { spare = order.slice(); got = all.map((i) => spare.splice(0, room[i])); x.loose = true; }                         // kommt nicht vor, siehe Tests
      for (const i of all) if (room[i]) { x.hands[i] = [...sure[i], ...got[i]]; if (x.fresh[i] && !x.hands[i].includes(x.fresh[i])) x.fresh[i] = x.hands[i].at(-1); }
      x.talon = [...x.talon.slice(0, fixed), ...kit.shuffle(spare, rng), ...top]; return x;
    },
  };
};
