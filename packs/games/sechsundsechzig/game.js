/*
 * Schnapsen und Sechsundsechzig. Beide Pakete enthalten dieselbe Datei: Sind Neunen im Blatt,
 * gelten die Regeln von Sechsundsechzig (siehe RULES). Ein Test achtet darauf, dass sie gleich bleiben.
 *
 * state.phase:  play   → state.turn legt eine Karte, wer ausspielt, darf vorher tauschen und zudrehen
 *               paar   → nur wenn jeder selbst mitzählt: gleich nach dem Ansagen 66 melden oder weiter
 *               ziehen → beide ziehen nach (automatisch)
 *               ende
 * talon[0] ist die offene Trumpfkarte, oben liegt talon.at(-1). closed merkt sich, wer zugedreht hat
 * und wie es da stand. bonus zählt erst, wenn sein Besitzer einen Stich hat. known[sitz] sind Karten,
 * die der andere in dessen Hand kennt, limit[sitz] die Farben, die er nicht mehr (so hoch) haben kann.
 */
export default (kit) => {
  const { suit, rank, eyes, show, hide, clone, SUIT_NAMES } = kit;
  const ORDER = { 9: 0, J: 1, Q: 2, K: 3, T: 4, A: 5 };
  const GOAL = 66;
  const RULES = {
    schnapsen: { size: 5, low: 'J', last: 0, late: true, needTrick: false, fixed: true, winnerDeals: false,
      words: { shut: { de: 'Zudrehen', en: 'Close stock' }, shutSay: { de: 'Ich drehe zu!', en: 'I close!' }, isShut: { de: 'zugedreht', en: 'closed' }, swapSay: { de: 'Ich tausche den Trumpf', en: 'I swap the trump' } } },
    sechsundsechzig: { size: 6, low: '9', last: 10, late: false, needTrick: true, fixed: false, winnerDeals: true,
      words: { shut: { de: 'Decken', en: 'Close stock' }, shutSay: { de: 'Ich decke!', en: 'I close!' }, isShut: { de: 'gedeckt', en: 'closed' }, swapSay: { de: 'Den Trumpf raube ich', en: 'I take that trump' } } },
  };
  const low = { de: (s) => ({ J: 'Trumpf-Buben', 9: 'Trumpf-Neun' }[s]), en: (s) => ({ J: 'jack of trumps', 9: 'nine of trumps' }[s]) };   // im Akkusativ: „den Trumpf-Buben tauschen“

  /* ------------------------------------------------------------ Regeln */
  const strict = (state) => !!state.closed || !state.talon.length;               // Bedienen und Stechen ist Pflicht
  const beats = (state, card, lead) => (suit(card) === suit(lead) ? ORDER[rank(card)] > ORDER[rank(lead)] : suit(card) === state.trump);
  const points = (state, seat) => (state.tricks[seat] ? state.eyes[seat] + state.bonus[seat] : 0);
  const partner = (card) => ({ K: `${suit(card)}Q.0`, Q: `${suit(card)}K.0` }[rank(card)]);

  /** Karten, die seat jetzt legen darf. */
  function playable(state, seat) {
    const hand = state.hands[seat]; if (!state.trick.length || !strict(state)) return hand;
    const lead = state.trick[0].card; const same = hand.filter((c) => suit(c) === suit(lead));
    if (same.length) { const over = same.filter((c) => beats(state, c, lead)); return over.length ? over : same; }
    const trumps = hand.filter((c) => suit(c) === state.trump); return trumps.length ? trumps : hand;
  }
  const mayPair = (state) => state.rules.late || !strict(state) || state.closed?.now;      // in 66 nur, solange nachgezogen wird, und direkt beim Decken
  /** Wie viel bringt die Karte beim Ausspielen? 40, 20 oder 0. */
  function pairValue(state, seat, card) {
    if (state.trick.length || !mayPair(state) || !state.hands[seat].includes(partner(card))) return 0;
    return suit(card) === state.trump ? 40 : 20;
  }
  const leading = (state, seat) => state.phase === 'play' && state.turn === seat && !state.trick.length;
  const canSwap = (state, seat) => leading(state, seat) && !strict(state) && state.hands[seat].includes(`${state.trump}${state.rules.low}.0`) && (!state.rules.needTrick || state.tricks[seat] > 0);
  const canShut = (state, seat) => leading(state, seat) && !strict(state);
  const canCall = (state, seat) => state.self && state.tricks[seat] > 0 && (state.phase === 'paar' ? state.turn === seat : leading(state, seat));

  /* ------------------------------------------------------------ Abrechnung */
  /** Was ist der Sieg wert? 3 ohne Stich, 2 unter 33 Augen, sonst 1. */
  function worth(state, winner) {
    const other = 1 - winner; const fixed = state.closed && state.rules.fixed ? state.closed : null;
    const tricks = fixed ? fixed.tricks[other] : state.tricks[other]; const sum = fixed ? fixed.points[other] : points(state, other);
    return tricks === 0 ? 3 : sum < 33 ? 2 : 1;
  }
  /** Zugedreht und nicht geschafft: Der andere bekommt zwei, oder drei, wenn er beim Zudrehen noch keinen Stich hatte. */
  const failed = (state) => (state.closed.tricks[1 - state.closed.seat] ? 2 : 3);

  function finish(state, winner, why) {
    let pay = 0;
    if (why === 'foul') pay = 2; else if (why === 'falsch') pay = state.closed?.seat === 1 - winner ? failed(state) : state.tricks[winner] ? 2 : 3;
    else if (winner !== null) pay = state.closed && winner !== state.closed.seat ? failed(state) : why === 'letzter' ? 1 : worth(state, winner);
    state.end = { winner, why, pay }; state.phase = 'ende'; state.turn = null;
  }
  /** Alle Karten sind gespielt, und niemand hat 66 gemeldet. */
  function playedOut(state, winner) {
    if (state.closed) { finish(state, 1 - state.closed.seat, points(state, state.closed.seat) >= GOAL ? 'vergessen' : 'gescheitert'); return; }
    if (!state.rules.last) { finish(state, winner, 'letzter'); return; }
    const [a, b] = [points(state, 0), points(state, 1)]; finish(state, a === b ? null : a > b ? 0 : 1, a === b ? 'gleich' : 'mehr');
  }

  /* ------------------------------------------------------------ Ablauf */
  function take(state, seat, card) { state.hands[seat] = state.hands[seat].filter((c) => c !== card); state.known[seat] = state.known[seat].filter((c) => c !== card); }

  /** Was verrät die gelegte Karte, wenn Bedienen und Stechen Pflicht ist? */
  function learn(state, seat, card) {
    const lead = state.trick[0].card; const l = state.limit[seat]; const s = suit(lead);
    if (suit(card) === s) { if (!beats(state, card, lead)) l[s] = Math.min(l[s], ORDER[rank(lead)]); return; }
    l[s] = -1; if (suit(card) !== state.trump) l[state.trump] = -1;
  }

  function collect(state, ctx) {
    const [a, b] = state.trick; const winner = beats(state, b.card, a.card) ? b.seat : a.seat; const gain = eyes(a.card) + eyes(b.card);
    state.eyes[winner] += gain; state.tricks[winner] += 1; state.last = { winner, cards: state.trick }; state.trick = []; state.turn = winner;
    ctx.emit({ type: 'trick', seat: winner, value: state.self ? 0 : gain });                       // wer selbst zählt, sieht keine Augen
    const out = !state.hands[0].length && !state.hands[1].length;
    if (out && !state.closed && state.rules.last) { state.eyes[winner] += state.rules.last; ctx.emit({ type: 'bonus', seat: winner, text: { de: `Letzter Stich +${state.rules.last}`, en: `Last trick +${state.rules.last}` } }); }
    if (!state.self && points(state, winner) >= GOAL) { finish(state, winner, 'genug'); ctx.emit({ type: 'say', seat: winner, sound: 'done', text: { de: 'Danke, genug!', en: 'That is enough!' } }); return; }
    if (out && state.self && points(state, winner) >= GOAL) { finish(state, winner, 'genug'); return; }   // nach dem letzten Stich wird nachgezählt
    if (out) { playedOut(state, winner); return; }
    if (!strict(state)) state.phase = 'ziehen';
  }

  function draw(state, ctx) {
    for (const seat of [state.turn, 1 - state.turn]) {
      const card = state.talon.pop(); state.hands[seat].push(card);
      if (!state.talon.length) { state.known[seat].push(card); state.up = null; }                 // die offene Trumpfkarte
    }
    state.fresh = [state.hands[0].at(-1), state.hands[1].at(-1)]; state.phase = 'play';
    if (!state.talon.length) ctx.emit({ type: 'say', seat: state.turn, text: { de: 'Der Talon ist leer', en: 'The stock is empty' } });
  }

  /* ------------------------------------------------------------ Texte */
  const suitWord = (s) => SUIT_NAMES[s];
  function prompt(state, seat) {
    const { phase, turn, trick } = state;
    if (phase === 'ende') return { de: 'Runde beendet', en: 'Round over' };
    if (trick.length === 2) { const w = beats(state, trick[1].card, trick[0].card) ? trick[1].seat : trick[0].seat; return w === seat ? { de: 'Dein Stich!', en: 'Your trick!' } : { de: `Stich für {s${w}}`, en: `{s${w}} takes the trick` }; }
    if (phase === 'ziehen') return { de: 'Beide ziehen eine Karte', en: 'Both draw a card' };
    if (turn !== seat) return { de: `{s${turn}} ist dran`, en: `{s${turn}} to play` };
    if (phase === 'paar') return { de: 'Hast du damit 66?', en: 'Does that give you 66?' };
    if (!trick.length) return state.closed ? { de: state.closed.seat === seat ? 'Du spielst aus und brauchst 66' : 'Du spielst aus', en: state.closed.seat === seat ? 'You lead and need 66' : 'You lead' } : { de: 'Du spielst aus', en: 'You lead' };
    if (!strict(state)) return { de: 'Leg eine beliebige Karte', en: 'Play any card' };
    const lead = trick[0].card; const list = playable(state, seat); const s = suitWord(suit(lead));
    if (suit(list[0]) === suit(lead)) return beats(state, list[0], lead) ? { de: `${s.de} bedienen und stechen`, en: `Follow ${s.en.toLowerCase()} and win the trick` } : { de: `${s.de} bedienen`, en: `Follow ${s.en.toLowerCase()}` };
    return suit(list[0]) === state.trump ? { de: `Kein ${s.de}: Du musst Trumpf spielen`, en: `No ${s.en.toLowerCase()}: you must play a trump` } : { de: `Kein ${s.de}, kein Trumpf: freie Wahl`, en: `No ${s.en.toLowerCase()}, no trump: play anything` };
  }

  /** Einsteigerhilfe: ein Satz zur Lage. */
  function tip(state, seat) {
    const hand = state.hands[seat]; const { rules } = state;
    if (state.phase === 'paar') return { de: 'Das Paar zählt nur, wenn du schon einen Stich hast. Meldest du zu früh, bekommt dein Gegner Punkte.', en: 'The pair only counts once you have a trick. If you call too early, your opponent scores.' };
    if (!state.trick.length) {
      if (canSwap(state, seat)) return { de: `${rules.low === 'J' ? 'Den' : 'Die'} ${low.de(rules.low)} darfst du gegen die offene Karte tauschen. Das lohnt sich fast immer.`, en: `You may swap your ${low.en(rules.low)} for the open card. That is almost always worth it.` };
      if (hand.some((c) => pairValue(state, seat, c))) return { de: 'König und Dame einer Farbe: Spiel eine davon aus und du bekommst 20 Augen, in Trumpf 40.', en: 'King and queen of a suit: lead one of them for 20 points, or 40 in trumps.' };
      if (state.closed) return { de: 'Niemand zieht mehr nach. Spiel zuerst, was sicher sticht.', en: 'Nobody draws any more. First play what is sure to win.' };
      if (!state.talon.length) return { de: 'Der Talon ist leer. Ab jetzt muss jeder bedienen und stechen, wenn er kann.', en: 'The stock is empty. From now on everyone must follow suit and win if they can.' };
      if (state.tricks[0] + state.tricks[1] === 0) return { de: 'Wer zuerst 66 Augen hat, gewinnt. Ass 11, Zehn 10, König 4, Dame 3, Bube 2.', en: 'The first to 66 points wins. Ace 11, ten 10, king 4, queen 3, jack 2.' };
      return state.tricks[0] + state.tricks[1] < 3 ? { de: 'Spiel jetzt eher Niedriges aus. Asse und Trümpfe brauchst du später.', en: 'Lead low for now. You will need your aces and trumps later.' } : { de: `Mit starken Karten kannst du ${rules.low === 'J' ? 'zudrehen' : 'decken'}. Dann zieht niemand mehr nach, aber du musst 66 schaffen.`, en: 'With strong cards you can close the stock. Nobody draws any more, but you must reach 66.' };
    }
    if (strict(state)) return null;
    return { de: 'Solange der Talon offen ist, musst du nicht bedienen. Trumpf sticht jede andere Farbe.', en: 'While the stock is open you need not follow suit. A trump beats every other suit.' };
  }

  const hand = (state, seat) => state.hands[seat].slice().sort((a, b) => (suit(b) === state.trump) - (suit(a) === state.trump) || 'CHSD'.indexOf(suit(a)) - 'CHSD'.indexOf(suit(b)) || ORDER[rank(b)] - ORDER[rank(a)]);

  return {
    /* Für ai.js: die KI rechnet mit denselben Werten. */
    GOAL, points, canSwap, pairValue,

    setup(ctx) {
      const cards = kit.shuffle(kit.buildDeck(ctx.manifest.deck), ctx.rng); const first = 1 - ctx.dealer;
      const rules = RULES[ctx.manifest.deck.ranks.includes('9') ? 'sechsundsechzig' : 'schnapsen']; const hands = [[], []];
      for (const [who, n] of [[first, 3], [1 - first, 3]]) hands[who].push(...cards.splice(0, n));
      const up = cards.shift();
      for (const who of [first, 1 - first]) hands[who].push(...cards.splice(0, rules.size - 3));
      const free = () => ({ C: 9, S: 9, H: 9, D: 9 });
      ctx.emit({ type: 'deal' });
      return {
        phase: 'play', rules: { ...rules, late: rules.late || !!ctx.options.spaet }, self: ctx.options.zaehlen === 'selbst', hands, talon: [up, ...cards], up, trump: suit(up), turn: first, trick: [], said: [],
        eyes: [0, 0], bonus: [0, 0], tricks: [0, 0], closed: null, known: [[], []], limit: [free(), free()], fresh: [null, null], last: null, end: null,
        dealer: ctx.dealer, sum: ctx.totals, goal: ctx.goal,
      };
    },

    turn: (state) => state.turn,

    auto(state) {
      if (state.trick.length === 2) return { id: 'einziehen', delay: 1100 };
      if (state.phase === 'ziehen') return { id: 'ziehen', delay: 260 };
      return null;
    },

    legal(state, seat) {
      if (seat !== state.turn || state.trick.length === 2 || state.phase === 'ziehen') return [];
      const call = { id: 'melden', label: { de: '66 melden', en: 'Call 66' }, tone: 'gold' };
      if (state.phase === 'paar') return [{ id: 'weiter', label: { de: 'Weiterspielen', en: 'Play on' }, tone: 'blue' }, ...(canCall(state, seat) ? [call] : [])];
      const list = playable(state, seat).map((card) => ({ id: `play:${card}`, card }));
      if (canSwap(state, seat)) list.push({ id: 'tauschen', drop: { card: `${state.trump}${state.rules.low}.0`, zone: 'talon' }, label: { de: `${low.de(state.rules.low)} tauschen`, en: state.rules.low === 'J' ? 'Swap trump jack' : 'Swap trump nine' }, tone: 'gold' });
      if (canCall(state, seat)) list.push(call);
      if (canShut(state, seat)) list.push({ id: 'zu', label: state.rules.words.shut, tone: 'muted', quiet: true, confirm: { de: 'Niemand zieht mehr nach, und ab jetzt muss jeder bedienen und stechen. Schaffst du die 66 nicht, bekommt dein Gegner ' + (state.tricks[1 - seat] ? '2 Punkte.' : '3 Punkte, weil er noch keinen Stich hat.'), en: 'Nobody draws any more, and from now on everyone must follow suit and win if they can. If you do not reach 66, your opponent scores ' + (state.tricks[1 - seat] ? '2 game points.' : '3 game points, because they have no trick yet.') } });
      return list;
    },

    apply(state, seat, actionId, ctx) {
      const [verb, card] = actionId.split(':');
      if (verb === 'einziehen') { collect(state, ctx); return; }
      if (verb === 'ziehen') { draw(state, ctx); return; }
      if (verb === 'tauschen') {
        const mine = `${state.trump}${state.rules.low}.0`; take(state, seat, mine); state.hands[seat].push(state.up); state.known[seat].push(state.up); state.talon[0] = mine; state.fresh[seat] = state.up; state.up = mine;
        ctx.emit({ type: 'say', sound: 'swap', seat, text: state.rules.words.swapSay }); ctx.emit({ type: 'flip' }); return;
      }
      if (verb === 'zu') {
        state.closed = { seat, tricks: state.tricks.slice(), points: [points(state, 0), points(state, 1)], now: true };
        ctx.emit({ type: 'say', sound: 'close', seat, text: state.rules.words.shutSay }); ctx.emit({ type: 'flip' }); return;
      }
      if (verb === 'weiter') { state.phase = 'play'; state.turn = 1 - seat; return; }
      if (verb === 'melden') {
        if (points(state, seat) >= GOAL) { ctx.emit({ type: 'say', seat, sound: 'done', text: { de: 'Danke, genug!', en: 'That is enough!' } }); finish(state, seat, 'genug'); } else { ctx.emit({ type: 'say', seat, sound: 'bust', text: { de: 'Oh, verzählt …', en: 'Oh, I miscounted …' } }); finish(state, 1 - seat, 'falsch'); }
        return;
      }
      const value = pairValue(state, seat, card); const other = partner(card);
      if (state.trick.length && strict(state)) learn(state, seat, card);
      take(state, seat, card); state.trick.push({ seat, card }); state.fresh[seat] = null; if (state.closed) state.closed.now = false;
      if (value) {
        state.bonus[seat] += value; state.said.push({ seat, suit: suit(card), value }); if (!state.known[seat].includes(other)) state.known[seat].push(other);
        ctx.emit({ type: 'say', sound: 'pair', seat, text: { de: `${value} in ${suitWord(suit(card)).de}!`, en: `${value} in ${suitWord(suit(card)).en.toLowerCase()}!` } });
        if (state.self && state.tricks[seat]) { state.phase = 'paar'; return; }
        if (!state.self && points(state, seat) >= GOAL) { finish(state, seat, 'genug'); state.end.pair = { value, suit: suit(card) }; return; }
      }
      state.turn = 1 - seat;
    },

    /** Begründet einen Tipp in einem halben Satz. */
    explain(state, seat, actionId) {
      const [verb, card] = actionId.split(':');
      if (verb === 'tauschen') return { de: 'so bekommst du den höheren Trumpf', en: 'that gets you the higher trump' };
      if (verb === 'zu') return { de: 'mit diesen Karten solltest du die 66 schaffen', en: 'these cards should get you to 66' };
      if (verb === 'melden') return { de: 'du hast genug Augen', en: 'you have enough points' };
      if (verb === 'weiter') return { de: 'es fehlen noch Augen', en: 'you still need more points' };
      const value = pairValue(state, seat, card);
      if (value) return points(state, seat) + value >= GOAL && state.tricks[seat] ? { de: 'das Paar bringt dich über 66', en: 'the pair takes you past 66' } : { de: `das Paar bringt ${value} Augen`, en: `the pair is worth ${value} points` };
      if (!state.trick.length) {
        // Ungesehen sind Gegnerhand und Talon zusammen, das kann sich jeder ausrechnen. Bei leerem Talon ist es genau die Gegnerhand.
        const out = [...state.hands[1 - seat], ...state.talon.slice(1)]; const over = out.filter((c) => suit(c) === suit(card) && beats(state, c, card)); const trumps = out.filter((c) => suit(c) === state.trump); const same = out.some((c) => suit(c) === suit(card)); const open = !state.talon.length;
        const sure = !over.length && (suit(card) === state.trump || !trumps.length || (open && same)); const lost = open && (over.length || (!same && trumps.length > 0 && suit(card) !== state.trump));
        if (sure) return { de: 'das ist ein sicherer Stich', en: 'that is a sure trick' };
        if (lost) return eyes(card) < 5 ? { de: 'mehr als diese kleine Karte verlierst du dabei nicht', en: 'you lose no more than this small card' } : { de: 'den Stich gibst du ohnehin ab', en: 'you will lose this trick anyway' };
        if (suit(card) === state.trump) return strict(state) ? { de: 'so verliert dein Gegner Trumpf', en: 'your opponent loses trumps this way' } : { de: 'der Trumpf ist hier gut angelegt', en: 'the trump is well spent here' };
        return eyes(card) >= 10 ? { de: 'so kommt sie am ehesten durch', en: 'this is its best chance to win' } : { de: 'damit gibst du wenig preis', en: 'this gives little away' };
      }
      const lead = state.trick[0].card; const sum = eyes(card) + eyes(lead);
      if (beats(state, card, lead)) return { de: `damit holst du ${sum} Augen`, en: `this wins ${sum} points` };
      return playable(state, seat).length === 1 ? { de: 'etwas anderes darfst du nicht legen', en: 'nothing else is allowed' } : { de: 'den Stich darf dein Gegner haben', en: 'your opponent can have this trick' };
    },

    view(state, seat) {
      const { phase, trump, closed, rules } = state; const over = phase === 'ende'; const mine = seat === state.turn && !this.auto(state) && !over;
      const face = (c) => { const v = mine && leading(state, seat) ? pairValue(state, seat, c) : 0; return show(c, { ...(v ? { mark: String(v) } : {}), ...(c === state.fresh[seat] ? { from: 'talon' } : {}) }); };
      const back = (h, s) => hide(h.length, `h${s}-`).map((c, i) => (state.fresh[s] && i === h.length - 1 ? { ...c, from: 'talon' } : c));
      const zones = state.hands.map((h, s) => ({ id: `hand${s}`, kind: 'hand', owner: s, cards: s === seat ? hand(state, s).map(face) : over ? hand(state, s).map((c) => show(c)) : back(h, s) }));
      const n = state.talon.length;
      const shut = closed && { de: rules.words.isShut.de[0].toUpperCase() + rules.words.isShut.de.slice(1), en: 'Closed' };
      zones.push({ id: 'talon', kind: 'stack', count: n, label: shut || (n ? { de: 'Talon', en: 'Stock' } : undefined), cards: !n ? [] : closed ? hide(1, 'talon') : [show(state.up, { turned: true }), ...(n > 1 ? hide(1, 'talon') : [])] });
      zones.push({ id: 'trick', kind: 'trick', cards: state.trick.map((x) => show(x.card, { by: x.seat })) });
      const open = !state.self || over;
      const badges = (s) => [
        ...(closed?.seat === s ? [{ text: rules.words.isShut, tone: 'red' }] : []),
        ...state.said.filter((x) => x.seat === s).map((x) => ({ text: String(x.value), icon: x.suit, tone: 'gold' })),
      ];
      const facts = [{ label: { de: 'Trumpf', en: 'Trumps' }, value: suitWord(trump), icon: trump }];
      if (seat >= 0 && !over) facts.push({ label: { de: 'Stiche', en: 'Tricks' }, value: `${state.tricks[seat]} : ${state.tricks[1 - seat]}` });      // ohne Stich kostet es drei Punkte
      if (open && seat >= 0 && !over && !state.tricks[seat] && state.bonus[seat]) facts.push({ label: { de: 'Zählt ab dem ersten Stich', en: 'Counts after your first trick' }, value: String(state.bonus[seat]) });
      return {
        phase, prompt: prompt(state, seat), tip: mine ? tip(state, seat) : null, dealer: state.dealer,
        seats: [0, 1].map((s) => ({ cards: state.hands[s].length, tricks: state.tricks[s], badges: badges(s) })),
        zones, facts,
        meters: open ? [0, 1].map((s) => ({ label: { de: 'Augen', en: 'Points' }, value: points(state, s), max: GOAL, goal: 33, seat: s })) : null,
        lastTrick: state.last && { winner: state.last.winner, cards: state.last.cards.map((x) => show(x.card, { by: x.seat })) },
      };
    },

    /** Falsche Karte bei der Spielhilfe „Foul“: Der andere bekommt zwei Punkte. */
    foul(state, seat) { if (state.phase !== 'ende') finish(state, 1 - seat, 'foul'); },

    result(state) {
      if (state.phase !== 'ende') return null;
      const { winner, why, pay } = state.end; const { closed, rules } = state; const p = [0, 0]; if (winner !== null) p[winner] = pay;
      const w = `{s${winner}}`; const loser = winner === null ? null : 1 - winner; const l = `{s${loser}}`;
      const title = {
        genug: state.end.pair ? { de: `66 geschafft mit ${state.end.pair.value} in ${suitWord(state.end.pair.suit).de}: ${w}`, en: `Reached 66 with ${state.end.pair.value} in ${suitWord(state.end.pair.suit).en.toLowerCase()}: ${w}` } : { de: `66 geschafft: ${w}`, en: `Reached 66: ${w}` }, letzter: { de: `Letzter Stich: ${w}`, en: `Last trick: ${w}` }, mehr: { de: `Mehr Augen: ${w}`, en: `More points: ${w}` },
        gescheitert: { de: `${rules.words.isShut.de[0].toUpperCase()}${rules.words.isShut.de.slice(1)} und die 66 verfehlt: ${l}`, en: `Closed and missed 66: ${l}` }, vergessen: { de: `66 nicht gemeldet: ${l}`, en: `Did not call 66: ${l}` }, falsch: { de: `Zu früh gemeldet: ${l}`, en: `Called too early: ${l}` }, gleich: { de: 'Gleichstand', en: 'A draw' },
        foul: { de: `Foul: ${l}`, en: `Foul: ${l}` },
      }[why];
      const lines = [0, 1].map((s) => ({ label: `{s${s}}`, value: { de: `${points(state, s)} Augen`, en: `${points(state, s)} card points` } }));
      if (winner !== null) {
        const lost = closed && winner !== closed.seat; const at = closed && rules.fixed && !lost ? { de: ' beim Zudrehen', en: ' when the stock was closed' } : { de: '', en: '' };
        const reason = why === 'foul' ? { de: 'Falsche Karte gespielt', en: 'Played a wrong card' } : why === 'falsch' ? { de: 'Falsch gemeldet', en: 'Wrong call' } : lost ? { de: `${l} hatte ${rules.words.isShut.de}${pay === 3 ? ', bevor der andere einen Stich hatte' : ''}`, en: `${l} had closed${pay === 3 ? ' before the other side had a trick' : ''}` }
          : pay === 3 ? { de: `Ohne Stich${at.de}: ${l}`, en: `Without a trick${at.en}: ${l}` } : pay === 2 ? { de: `Unter 33${at.de}: ${l}`, en: `Below 33${at.en}: ${l}` } : { de: 'Einfacher Sieg', en: 'Plain win' };
        lines.push({ label: reason, value: { de: `+${pay} ${pay === 1 ? 'Punkt' : 'Punkte'}`, en: `+${pay} game ${pay === 1 ? 'point' : 'points'}` } });
      }
      const sum = state.sum.map((x, i) => x + p[i]); const notes = [];
      if (why === 'gleich') notes.push({ de: 'Beide haben gleich viele Augen. Niemand bekommt einen Punkt, und es wird noch einmal gegeben.', en: 'Both have the same number of points. Nobody scores, and the cards are dealt again.' });
      if (winner !== null && sum[winner] >= state.goal && sum[loser] === 0 && state.goal >= 7) notes.push(rules.low === 'J' ? { de: `Schneiderbummerl, kein einziger Punkt: ${l}. Unter Schnapsern zählt das doppelt.`, en: `Schneiderbummerl, not a single point: ${l}. Among Schnapsen players that counts twice.` } : { de: 'Zu null gewonnen!', en: 'Won to nil!' });
      const own = state.said.filter((x) => x.seat === winner);   // besondere Erfolge (paket.json, feats)
      const feats = winner === null || why === 'foul' ? [] : [closed?.seat === winner && pay === 3 && 'zu', own.length > 1 && own.some((x) => x.value === 40) && 'paare', state.goal >= 7 && sum[winner] >= state.goal && sum[loser] === 0 && 'zunull'].filter(Boolean);
      return {
        ...(feats.length ? { feats: [0, 1].map((s) => (s === winner ? feats : [])) } : {}),
        points: p, winners: winner === null ? [] : [winner], ...(winner === null ? { aside: [0, 1] } : {}), title, lines, notes,
        ...(rules.winnerDeals ? { nextDealer: winner ?? state.dealer } : {}),
      };
    },

    /** Fremde Hand und Talon neu mischen. Gezeigte Karten bleiben, und was der andere nicht mehr haben kann, bekommt er nicht. */
    determinize(state, seat, rng) {
      const s = clone(state); const other = 1 - seat; if (seat < 0) return s;
      const keep = s.hands[other].filter((c) => s.known[other].includes(c)); const rest = kit.shuffle([...s.hands[other].filter((c) => !keep.includes(c)), ...s.talon.slice(1)], rng);
      const lim = s.limit[other]; const need = s.hands[other].length - keep.length; const got = [];
      for (const c of rest) if (got.length < need && ORDER[rank(c)] <= lim[suit(c)]) got.push(c);
      s.hands[other] = [...keep, ...got]; s.talon = s.talon.length ? [s.talon[0], ...rest.filter((c) => !got.includes(c))] : []; if (s.fresh[other]) s.fresh[other] = s.hands[other].at(-1);
      if (s.phase !== 'ende') s.known[seat] = state.known[seat].slice();
      return s;
    },
  };
};
