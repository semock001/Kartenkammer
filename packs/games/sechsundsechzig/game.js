/*
 * Schnapsen und Sechsundsechzig. Beide Pakete enthalten dieselbe Datei: Sind Neunen im Blatt,
 * gelten die Regeln von Sechsundsechzig (siehe RULES). Ein Test achtet darauf, dass sie gleich bleiben.
 *
 * Es sind zwei Spiele in einem: duo ist das Spiel mit Talon zum Nachziehen (zu zweit, zu dritt setzt der Geber aus),
 * tisch sind Bauernschnapsen, Talonschnapsen und Kreuz-Sechsundsechzig. state.art sagt, welches läuft. Fehlt es, ist
 * der Spielstand älter und gehört zu duo.
 *
 * duo rechnet immer mit den Plätzen 0 und 1. Zu dritt nennt state.who, wer am Tisch wirklich dahinter sitzt.
 * state.phase:  play   → state.turn legt eine Karte, wer ausspielt, darf vorher tauschen und zudrehen
 *               paar   → nur wenn jeder selbst mitzählt: gleich nach dem Ansagen 66 melden oder weiter
 *               vorher → Hausregel: Der Sieger des Stichs darf noch vor dem Nachziehen zudrehen
 *               ziehen → beide ziehen nach (automatisch)
 *               nachtausch → Hausregel: Der andere darf nach dem Zudrehen noch schnell tauschen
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
      words: { shut: { de: 'Zudrehen', en: 'Close stock' }, shutSay: { de: 'Ich drehe zu!', en: 'I close!' }, isShut: { de: 'zugedreht', en: 'closed' }, set: { de: 'Bummerl', en: 'Bummerl' }, swapSay: { de: 'Ich tausche den Trumpf', en: 'I swap the trump' } } },
    sechsundsechzig: { size: 6, low: '9', last: 10, late: false, needTrick: true, fixed: false, winnerDeals: true,
      words: { shut: { de: 'Decken', en: 'Close stock' }, shutSay: { de: 'Ich decke!', en: 'I close!' }, isShut: { de: 'gedeckt', en: 'closed' }, set: { de: 'Sätze', en: 'Sets' }, swapSay: { de: 'Den Trumpf raube ich', en: 'I take that trump' } } },
  };
  const low = { de: (s) => ({ J: 'Trumpf-Buben', 9: 'Trumpf-Neun' }[s]), en: (s) => ({ J: 'jack of trumps', 9: 'nine of trumps' }[s]) };   // im Akkusativ: „den Trumpf-Buben tauschen“

  /* ------------------------------------------------------------ Regeln */
  const strict = (state) => !!state.closed || !state.talon.length;               // Bedienen und Stechen ist Pflicht
  const beats = (state, card, lead) => (suit(card) === suit(lead) ? ORDER[rank(card)] > ORDER[rank(lead)] : suit(card) === state.trump);
  const points = (state, seat) => (state.tricks[seat] ? state.eyes[seat] + state.bonus[seat] : 0);
  /* Zu dritt setzt der Geber aus: at() macht aus Platz 0 und 1 den Sitz am Tisch, ix() rechnet zurück (-1: spielt nicht mit). */
  const at = (state, i) => (state.who ? state.who[i] : i);
  const ix = (state, seat) => (state.who ? state.who.indexOf(seat) : seat);
  const nm = (state, i) => `{s${at(state, i)}}`;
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
    if (state.rules.scharf && (rank(card) !== 'K' || !state.tricks[seat])) return 0;
    return suit(card) === state.trump ? 40 : 20;
  }
  const leading = (state, seat) => state.phase === 'play' && state.turn === seat && !state.trick.length;
  const canSwap = (state, seat) => leading(state, seat) && !strict(state) && state.hands[seat].includes(`${state.trump}${state.rules.low}.0`) && (!state.rules.needTrick || state.tricks[seat] > 0);
  const canShut = (state, seat) => (leading(state, seat) || (state.phase === 'vorher' && state.turn === seat)) && !strict(state) && (!state.rules.scharf || (state.tricks[seat] > 0 && state.talon.length > 2));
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
    if (why === 'foul') pay = 2; else if (why === 'falsch') pay = state.closed?.seat === 1 - winner ? failed(state) : state.rules.falsch === 'stand' ? worth(state, winner) : state.tricks[winner] ? 2 : 3;
    else if (winner !== null) pay = state.closed && winner !== state.closed.seat ? failed(state) : why === 'letzter' ? 1 : worth(state, winner);
    state.end = { winner, why, pay }; state.phase = 'ende'; state.turn = null;
  }
  /** Alle Karten sind gespielt, und niemand hat 66 gemeldet. */
  function playedOut(state, winner) {
    if (state.closed) { finish(state, 1 - state.closed.seat, points(state, state.closed.seat) >= GOAL ? 'vergessen' : 'gescheitert'); return; }
    if (!(state.rules.mehr ?? state.rules.last)) { finish(state, winner, 'letzter'); return; }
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
    if (strict(state)) return;
    state.phase = 'vorher'; if (!state.rules.vorher || !canShut(state, winner)) state.phase = 'ziehen';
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
    if (trick.length === 2) { const w = beats(state, trick[1].card, trick[0].card) ? trick[1].seat : trick[0].seat; return w === seat ? { de: 'Dein Stich!', en: 'Your trick!' } : { de: `Stich für ${nm(state, w)}`, en: `${nm(state, w)} takes the trick` }; }
    if (phase === 'ziehen') return { de: 'Beide ziehen eine Karte', en: 'Both draw a card' };
    if (turn !== seat) return { de: `${nm(state, turn)} ist dran`, en: `${nm(state, turn)} to play` };
    if (phase === 'vorher') return state.rules.low === 'J' ? { de: 'Nachziehen oder gleich zudrehen?', en: 'Draw, or close right away?' } : { de: 'Nachziehen oder gleich decken?', en: 'Draw, or close right away?' };
    if (phase === 'nachtausch') return { de: `${state.rules.low === 'J' ? 'Zugedreht!' : 'Gedeckt!'} Tauschst du noch schnell?`, en: 'Closed! Do you still want to swap?' };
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
    if (state.phase === 'vorher') return { de: `${rules.low === 'J' ? 'Drehst du jetzt zu' : 'Deckst du jetzt'}, spielt ihr mit den Karten, die ihr noch habt. Dein Gegner bekommt keine neue mehr.`, en: 'If you close now, you both play on with the cards you still hold. Your opponent gets no new one.' };
    if (state.phase === 'nachtausch') return { de: 'Das ist deine letzte Gelegenheit, dir die Trumpfkarte unter dem Talon zu holen.', en: 'This is your last chance to get the trump card under the stock.' };
    if (!state.trick.length) {
      if (canSwap(state, seat)) return { de: `${rules.low === 'J' ? 'Den' : 'Die'} ${low.de(rules.low)} darfst du gegen die offene Karte tauschen. Das lohnt sich fast immer.`, en: `You may swap your ${low.en(rules.low)} for the open card. That is almost always worth it.` };
      if (rules.scharf && hand.some((c) => pairValue(state, seat, c))) return { de: 'König und Dame einer Farbe: Spiel den König aus und du bekommst 20 Augen, in Trumpf 40.', en: 'King and queen of a suit: lead the king for 20 points, or 40 in trumps.' };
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

  /* ------------------------------------------------------------ Partie */
  const isSchnapsen = (manifest) => !manifest.deck.ranks.includes('9');
  /** Welches Spiel wird gespielt? Passt die Spielart nicht zur Zahl der Leute, gilt die übliche für diese Zahl. */
  function artOf(ctx) {
    const { art } = ctx.options; const schnapsen = isSchnapsen(ctx.manifest);
    if (ctx.players === 4) return schnapsen ? 'bauern' : 'kreuz';
    return ctx.players === 3 && schnapsen && art !== 'klassisch' && art !== undefined ? 'talon' : 'klassisch';
  }
  /** Was für die ganze Partie gilt: Stand, Ziel und wie viele Bummerl (Sätze) schon gewonnen sind. */
  const match = (ctx) => ({ sum: ctx.totals, goal: ctx.goal, runter: !!ctx.options.runter, bummerl: ctx.options.bummerl || 1, doppelt: !!ctx.options.schneider, saetze: ctx.carry?.saetze?.length === ctx.players ? ctx.carry.saetze : new Array(ctx.players).fill(0) });
  /** Hausregel: Eine Partie geht über mehrere Bummerl. Wer das Punktziel erreicht, hat einen gewonnen, danach beginnen alle wieder bei null. */
  function setEnd(state, points, side, word) {
    if (!(state.bummerl > 1) || !state.goal) return null;
    const sum = state.sum.map((x, i) => x + points[i]); const best = Math.max(...sum); const ahead = sum.map((_, i) => i).filter((i) => sum[i] === best);
    if (best < state.goal || ahead.some((i) => side(i) !== side(ahead[0]))) return null;
    const rest = sum.map((_, i) => i).filter((i) => !ahead.includes(i)); const zero = rest.every((i) => sum[i] === 0); const twice = state.doppelt && zero;
    const saetze = state.saetze.map((x, i) => (ahead.includes(i) ? x + (twice ? 2 : 1) : x)); const done = saetze[ahead[0]] >= state.bummerl; const names = (list, and) => list.map((i) => `{s${i}}`).join(and);
    const note = word === 'Bummerl' ? { de: `${twice ? 'Schneiderbummerl, das zählt als zwei Bummerl' : 'Ein Bummerl'}: ${names(rest, ' und ')}.`, en: `${twice ? 'Schneiderbummerl, which counts as two Bummerl' : 'A Bummerl'}: ${names(rest, ' and ')}.` } : { de: `${twice ? 'Zu null, das zählt als zwei Sätze' : 'Satz gewonnen'}: ${names(ahead, ' und ')}.`, en: `${twice ? 'Won to nil, which counts as two sets' : 'Set won'}: ${names(ahead, ' and ')}.` };
    if (!done) { note.de += ' Weiter geht es bei null.'; note.en += ' The next one starts from zero.'; }
    return { note, more: { carry: { saetze }, ...(done ? {} : { reset: true, matchOver: false }) } };
  }
  /** Angaben zur Partie für die Ansicht: gewonnene Bummerl, und bei der Hausregel „herunter zählen“ der Rest bis null. */
  function matchFacts(state, side, seat, word) {
    const facts = []; const first = []; for (let i = 0; i < state.sum.length; i++) if (!first.some((x) => side(x) === side(i))) first.push(i);
    if (seat >= 0) first.sort((a, b) => (side(b) === side(seat)) - (side(a) === side(seat)));
    if (state.runter && state.goal) facts.push({ label: { de: 'Noch bis null', en: 'Left to zero' }, value: first.map((i) => Math.max(0, state.goal - state.sum[i])).join(' : ') });
    if (state.bummerl > 1) facts.push({ label: word === 'Bummerl' && first.length === 2 ? { de: 'Bummerl', en: 'Bummerl' } : { de: 'Gewonnene Sätze', en: 'Sets won' }, value: (word === 'Bummerl' && first.length === 2 ? first.slice().reverse() : first).map((i) => state.saetze[i]).join(' : ') });
    return facts;
  }
  const matchView = (state) => (state.runter && state.goal ? { down: state.goal } : {});

  const duo = {
    setup(ctx) {
      const three = ctx.players === 3; const cards = kit.shuffle(kit.buildDeck(ctx.manifest.deck), ctx.rng); const first = three ? 0 : 1 - ctx.dealer;
      const { options } = ctx; const base = RULES[isSchnapsen(ctx.manifest) ? 'schnapsen' : 'sechsundsechzig']; const hands = [[], []];
      const rules = {
        ...base, late: base.late || !!options.spaet, vorher: !!options.vorziehen, nachtausch: !!options.nachtausch, falsch: options.falsch || 'zwei',
        scharf: base.low === 'J' && !!options.scharf, needTrick: base.low === 'J' ? !!options.scharf : options.tausch !== 'gleich',
        fixed: options.wertung ? options.wertung === 'moment' : base.fixed, last: options.schluss ? (options.schluss === 'zehn' ? 10 : 0) : base.last, mehr: options.schluss ? options.schluss !== 'stich' : base.last > 0,
        winnerDeals: base.winnerDeals && !three,
      };
      for (const [who, n] of [[first, 3], [1 - first, 3]]) hands[who].push(...cards.splice(0, n));
      const up = cards.shift();
      for (const who of [first, 1 - first]) hands[who].push(...cards.splice(0, rules.size - 3));
      const free = () => ({ C: 9, S: 9, H: 9, D: 9 });
      ctx.emit({ type: 'deal' });
      return {
        phase: 'play', art: 'klassisch', who: three ? [(ctx.dealer + 1) % 3, (ctx.dealer + 2) % 3] : null, rules, self: options.zaehlen === 'selbst', hands, talon: [up, ...cards], up, trump: suit(up), turn: first, trick: [], said: [],
        eyes: [0, 0], bonus: [0, 0], tricks: [0, 0], closed: null, known: [[], []], limit: [free(), free()], fresh: [null, null], last: null, end: null,
        dealer: ctx.dealer, ...match(ctx),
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
      const swap = { id: 'tauschen', drop: { card: `${state.trump}${state.rules.low}.0`, zone: 'talon' }, label: { de: `${low.de(state.rules.low)} tauschen`, en: state.rules.low === 'J' ? 'Swap trump jack' : 'Swap trump nine' }, tone: 'gold' };
      if (state.phase === 'nachtausch') return [swap, { id: 'weiter', label: { de: 'Nicht tauschen', en: 'Do not swap' }, tone: 'muted' }];
      const list = state.phase === 'vorher' ? [{ id: 'nachziehen', label: { de: 'Nachziehen', en: 'Draw' }, tone: 'gold', pace: 0.5 }] : playable(state, seat).map((card) => ({ id: `play:${card}`, card }));
      if (canSwap(state, seat)) list.push(swap);
      if (canCall(state, seat)) list.push(call);
      if (canShut(state, seat)) list.push({ id: 'zu', label: state.rules.words.shut, tone: 'muted', quiet: true, confirm: { de: 'Niemand zieht mehr nach, und ab jetzt muss jeder bedienen und stechen. Schaffst du die 66 nicht, bekommt dein Gegner ' + (state.tricks[1 - seat] ? '2 Punkte.' : '3 Punkte, weil er noch keinen Stich hat.'), en: 'Nobody draws any more, and from now on everyone must follow suit and win if they can. If you do not reach 66, your opponent scores ' + (state.tricks[1 - seat] ? '2 game points.' : '3 game points, because they have no trick yet.') } });
      return list;
    },

    apply(state, seat, actionId, ctx) {
      const [verb, card] = actionId.split(':');
      if (verb === 'einziehen') { collect(state, ctx); return; }
      if (verb === 'ziehen' || verb === 'nachziehen') { draw(state, ctx); return; }
      if (verb === 'tauschen') {
        const mine = `${state.trump}${state.rules.low}.0`; take(state, seat, mine); state.hands[seat].push(state.up); state.known[seat].push(state.up); state.talon[0] = mine; state.fresh[seat] = state.up; state.up = mine;
        ctx.emit({ type: 'say', sound: 'swap', seat, text: state.rules.words.swapSay }); ctx.emit({ type: 'flip' });
        if (state.phase === 'nachtausch') { state.phase = 'play'; state.turn = 1 - seat; }
        return;
      }
      if (verb === 'zu') {
        state.closed = { seat, tricks: state.tricks.slice(), points: [points(state, 0), points(state, 1)], now: true };
        ctx.emit({ type: 'say', sound: 'close', seat, text: state.rules.words.shutSay }); ctx.emit({ type: 'flip' }); state.phase = 'play';
        const last = `${state.trump}${state.rules.low}.0`; const other = 1 - seat;
        if (state.rules.nachtausch && state.hands[other].includes(last) && (!state.rules.needTrick || state.tricks[other])) { state.phase = 'nachtausch'; state.turn = other; if (!state.known[other].includes(last)) state.known[other].push(last); }   // gefragt wird nur, wer die Karte hat
        return;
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
      if (verb === 'nachziehen') return { de: 'eine neue Karte hilft dir mehr als der geschlossene Talon', en: 'a new card helps you more than closing' };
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

    view(state, seat, real = seat) {
      const { phase, trump, closed, rules } = state; const over = phase === 'ende'; const mine = seat === state.turn && !duo.auto(state) && !over; const n3 = state.who ? 3 : 2;
      const face = (c) => { const v = mine && leading(state, seat) ? pairValue(state, seat, c) : 0; return show(c, { ...(v ? { mark: String(v) } : {}), ...(c === state.fresh[seat] ? { from: 'talon' } : {}) }); };
      const back = (h, s) => hide(h.length, `h${s}-`).map((c, i) => (state.fresh[s] && i === h.length - 1 ? { ...c, from: 'talon' } : c));
      const zones = state.hands.map((h, s) => ({ id: `hand${at(state, s)}`, kind: 'hand', owner: at(state, s), cards: s === seat ? hand(state, s).map(face) : over ? hand(state, s).map((c) => show(c)) : back(h, s) }));
      const n = state.talon.length;
      const shut = closed && { de: rules.words.isShut.de[0].toUpperCase() + rules.words.isShut.de.slice(1), en: 'Closed' };
      zones.push({ id: 'talon', kind: 'stack', count: n, label: shut || (n ? { de: 'Talon', en: 'Stock' } : undefined), cards: !n ? [] : closed ? hide(1, 'talon') : [show(state.up, { turned: true }), ...(n > 1 ? hide(1, 'talon') : [])] });
      zones.push({ id: 'trick', kind: 'trick', cards: state.trick.map((x) => show(x.card, { by: at(state, x.seat) })) });
      const open = !state.self || over;
      const badges = (s) => [
        ...(closed?.seat === s ? [{ text: rules.words.isShut, tone: 'red' }] : []),
        ...state.said.filter((x) => x.seat === s).map((x) => ({ text: String(x.value), icon: x.suit, tone: 'gold' })),
      ];
      const facts = [{ label: { de: 'Trumpf', en: 'Trumps' }, value: suitWord(trump), icon: trump }];
      if (seat >= 0 && !over) facts.push({ label: { de: 'Stiche', en: 'Tricks' }, value: `${state.tricks[seat]} : ${state.tricks[1 - seat]}` });      // ohne Stich kostet es drei Punkte
      if (open && seat >= 0 && !over && !state.tricks[seat] && state.bonus[seat]) facts.push({ label: { de: 'Zählt ab dem ersten Stich', en: 'Counts after your first trick' }, value: String(state.bonus[seat]) });
      if (!over && state.sum) facts.push(...matchFacts(state, (x) => x, real, rules.words.set?.de));
      const out = { cards: 0, badges: [{ text: { de: 'setzt aus', en: 'sits out' }, tone: 'muted' }] };
      return {
        phase, prompt: prompt(state, seat), tip: mine ? tip(state, seat) : null, dealer: state.dealer, ...(state.goal ? matchView(state) : {}), ...(state.who && real >= 0 && seat < 0 && !over ? { idle: true } : {}),
        seats: Array.from({ length: n3 }, (_, x) => ix(state, x)).map((s) => (s < 0 ? out : { cards: state.hands[s].length, tricks: state.tricks[s], badges: badges(s) })),
        zones, facts,
        meters: open ? [0, 1].map((s) => ({ label: { de: 'Augen', en: 'Points' }, value: points(state, s), max: GOAL, goal: 33, seat: at(state, s) })) : null,
        lastTrick: state.last && { winner: at(state, state.last.winner), cards: state.last.cards.map((x) => show(x.card, { by: at(state, x.seat) })) },
      };
    },

    /** Falsche Karte bei der Spielhilfe „Foul“: Der andere bekommt zwei Punkte. */
    foul(state, seat) { if (state.phase !== 'ende') finish(state, 1 - seat, 'foul'); },

    result(state) {
      if (state.phase !== 'ende') return null;
      const { winner, why, pay } = state.end; const { closed, rules } = state; const n = state.who ? 3 : 2; const p = new Array(n).fill(0); const loser = winner === null ? null : 1 - winner; const W = winner === null ? null : at(state, winner); const out = state.who ? state.dealer : null;
      if (winner !== null) p[W] = pay;
      if (out !== null) p[out] = Math.min(pay, state.goal ? Math.max(0, state.goal - 1 - state.sum[out]) : pay);   // zu dritt: Wer aussetzt, bekommt dasselbe, gewinnt so aber nie die Partie
      const w = nm(state, winner); const l = nm(state, loser);
      const title = {
        genug: state.end.pair ? { de: `66 geschafft mit ${state.end.pair.value} in ${suitWord(state.end.pair.suit).de}: ${w}`, en: `Reached 66 with ${state.end.pair.value} in ${suitWord(state.end.pair.suit).en.toLowerCase()}: ${w}` } : { de: `66 geschafft: ${w}`, en: `Reached 66: ${w}` }, letzter: { de: `Letzter Stich: ${w}`, en: `Last trick: ${w}` }, mehr: { de: `Mehr Augen: ${w}`, en: `More points: ${w}` },
        gescheitert: { de: `${rules.words.isShut.de[0].toUpperCase()}${rules.words.isShut.de.slice(1)} und die 66 verfehlt: ${l}`, en: `Closed and missed 66: ${l}` }, vergessen: { de: `66 nicht gemeldet: ${l}`, en: `Did not call 66: ${l}` }, falsch: { de: `Zu früh gemeldet: ${l}`, en: `Called too early: ${l}` }, gleich: { de: 'Gleichstand', en: 'A draw' },
        foul: { de: `Foul: ${l}`, en: `Foul: ${l}` },
      }[why];
      const lines = [0, 1].map((s) => ({ label: nm(state, s), value: { de: `${points(state, s)} Augen`, en: `${points(state, s)} card points` } }));
      if (winner !== null) {
        const lost = closed && winner !== closed.seat; const at = closed && rules.fixed && !lost ? { de: ' beim Zudrehen', en: ' when the stock was closed' } : { de: '', en: '' };
        const reason = why === 'foul' ? { de: 'Falsche Karte gespielt', en: 'Played a wrong card' } : why === 'falsch' ? { de: 'Falsch gemeldet', en: 'Wrong call' } : lost ? { de: `${l} hatte ${rules.words.isShut.de}${pay === 3 ? ', bevor der andere einen Stich hatte' : ''}`, en: `${l} had closed${pay === 3 ? ' before the other side had a trick' : ''}` }
          : pay === 3 ? { de: `Ohne Stich${at.de}: ${l}`, en: `Without a trick${at.en}: ${l}` } : pay === 2 ? { de: `Unter 33${at.de}: ${l}`, en: `Below 33${at.en}: ${l}` } : { de: 'Einfacher Sieg', en: 'Plain win' };
        if (why === 'falsch' && pay !== 2 && state.rules.falsch === 'stand' && !(closed && lost)) { reason.de += pay === 1 ? ', mit 33 oder mehr Augen' : ', ohne eigenen Stich'; reason.en += pay === 1 ? ', with 33 or more points' : ', without a trick'; }
        lines.push({ label: reason, value: { de: `+${pay} ${pay === 1 ? 'Punkt' : 'Punkte'}`, en: `+${pay} game ${pay === 1 ? 'point' : 'points'}` } });
      }
      if (out !== null && pay) lines.push({ label: { de: `Hat ausgesetzt: {s${out}}`, en: `Sat out: {s${out}}` }, value: p[out] < pay ? { de: `+${p[out]}, denn den letzten Punkt zum Sieg muss man selbst holen`, en: `+${p[out]}, as the final point has to be won in play` } : { de: `+${p[out]} ${p[out] === 1 ? 'Punkt' : 'Punkte'}`, en: `+${p[out]} game ${p[out] === 1 ? 'point' : 'points'}` } });
      const sum = state.sum.map((x, i) => x + p[i]); const notes = []; const nil = winner !== null && sum[W] >= state.goal && sum[at(state, loser)] === 0 && state.goal >= 7 && out === null; const set = winner === null ? null : setEnd(state, p, (x) => x, rules.words.set?.de);
      if (why === 'gleich') notes.push({ de: 'Beide haben gleich viele Augen. Niemand bekommt einen Punkt, und es wird noch einmal gegeben.', en: 'Both have the same number of points. Nobody scores, and the cards are dealt again.' });
      if (set) notes.push(set.note); else if (nil) notes.push(rules.low === 'J' ? { de: `Schneiderbummerl, kein einziger Punkt: ${l}. Unter Schnapsern zählt das doppelt.`, en: `Schneiderbummerl, not a single point: ${l}. Among Schnapsen players that counts twice.` } : { de: 'Zu null gewonnen!', en: 'Won to nil!' });
      const own = state.said.filter((x) => x.seat === winner);   // besondere Erfolge (paket.json, feats)
      const feats = winner === null || why === 'foul' ? [] : [closed?.seat === winner && pay === 3 && 'zu', own.length > 1 && own.some((x) => x.value === 40) && 'paare', nil && 'zunull', own.some((x) => x.value === 40) && 'vierzig', why !== 'falsch' && !state.tricks[loser] && 'stichlos'].filter(Boolean);
      return {
        ...(feats.length ? { feats: p.map((_, s) => (s === W ? feats : [])) } : {}),
        points: p, winners: winner === null ? [] : [W], ...(winner === null ? { aside: p.map((_, i) => i) } : out !== null ? { aside: [out] } : {}), title, lines, notes, ...(set ? set.more : {}),
        ...(rules.winnerDeals ? { nextDealer: winner ?? state.dealer } : {}),
      };
    },

    /** Fremde Hand und Talon neu mischen. Gezeigte Karten bleiben, und was der andere nicht mehr haben kann, bekommt er nicht. */
    determinize(state, seat, rng) {
      const s = clone(state); if (seat < 0) return s; const other = 1 - seat;
      const keep = s.hands[other].filter((c) => s.known[other].includes(c)); const rest = kit.shuffle([...s.hands[other].filter((c) => !keep.includes(c)), ...s.talon.slice(1)], rng);
      const lim = s.limit[other]; const need = s.hands[other].length - keep.length; const got = [];
      for (const c of rest) if (got.length < need && ORDER[rank(c)] <= lim[suit(c)]) got.push(c);
      s.hands[other] = [...keep, ...got]; s.talon = s.talon.length ? [s.talon[0], ...rest.filter((c) => !got.includes(c))] : []; if (s.fresh[other]) s.fresh[other] = s.hands[other].at(-1);
      if (s.phase !== 'ende') s.known[seat] = state.known[seat].slice();
      return s;
    },
  };

  /* ================================================================ */
  /* Ohne Nachziehen: Bauernschnapsen, Talonschnapsen, Kreuz-66         */
  /* ================================================================ */
  /*
   * state.phase:  rufen    → der Rufer (nach dem Geber) bestimmt aus drei Karten Trumpf oder lässt die nächste aufschlagen
   *               geben    → Rest austeilen (automatisch)
   *               ablegen  → nur zu dritt: Der Rufer hat den Talon aufgenommen und legt zwei Karten weg
   *               ansage   → reihum Spiele ansagen, überbieten, Kontra und Re
   *               play → (paar) → ende
   * state.spiel = { id, seat }: das Spiel, das gerade gilt. 'normal' gehört dem Rufer, in Kreuz-66 niemandem (seat null).
   * Zu viert spielen Sitz 0 und 2 gegen 1 und 3. Zu dritt steht gegen den, dem das Spiel gehört, immer das andere Paar.
   * state.rest sind noch nicht ausgeteilte Karten, state.weg die zwei abgelegten. known und limit wie oben, limit[sitz][farbe] ist
   * die höchste Stärke (Stelle in POWER), die der Sitz noch haben kann, -1 heißt: keine mehr.
   */
  const POWER = '789JQKTA'; const pow = (c) => POWER.indexOf(rank(c));
  /** who: ruf (nur der Rufer), gegen (nur seine Gegner), alle. need: drei (66 in den ersten drei Stichen), stiche (alle), nichts (keinen), blatt (nur zeigen). */
  const SPIELE = [
    { id: 'normal', value: 0, name: { de: 'Normales Spiel', en: 'Plain game' } },
    { id: 'bettler', value: 4, who: 'alle', need: 'nichts', name: { de: 'Bettler', en: 'Bettler' }, info: { de: 'Kein Trumpf. Du darfst keinen einzigen Stich machen.', en: 'No trumps. You must not win a single trick.' } },
    { id: 'schnapser', value: 6, who: 'ruf', need: 'drei', trump: true, name: { de: 'Schnapser', en: 'Schnapser' }, info: { de: 'Du machst die ersten drei Stiche allein und hast damit 66 Augen.', en: 'You win the first three tricks alone and reach 66 with them.' } },
    { id: 'land', value: 9, who: 'alle', need: 'stiche', name: { de: 'Land', en: 'Land' }, info: { de: 'Kein Trumpf. Du machst alle Stiche allein.', en: 'No trumps. You win every trick alone.' } },
    { id: 'kontraschnapser', value: 12, who: 'gegen', need: 'drei', trump: true, name: { de: 'Kontraschnapser', en: 'Kontraschnapser' }, info: { de: 'Ein Schnapser gegen den Rufer: die ersten drei Stiche allein und damit 66 Augen.', en: 'A Schnapser against the caller: the first three tricks alone and 66 with them.' } },
    { id: 'bauernschnapser', value: 12, who: 'ruf', need: 'stiche', trump: true, name: { de: 'Bauernschnapser', en: 'Bauernschnapser' }, info: { de: 'Du machst alle Stiche allein, und Trumpf gilt.', en: 'You win every trick alone, with trumps.' } },
    { id: 'farbenringerl', value: 18, who: 'alle', need: 'blatt', name: { de: 'Farbenringerl', en: 'Farbenringerl' }, info: { de: 'Du hast alle fünf Karten einer Farbe, die nicht Trumpf ist. Das gewinnt sofort.', en: 'You hold all five cards of a side suit. That wins at once.' } },
    { id: 'kontrabauer', value: 24, who: 'gegen', need: 'stiche', trump: true, name: { de: 'Kontrabauernschnapser', en: 'Kontrabauernschnapser' }, short: { de: 'Kontrabauer', en: 'Kontrabauer' }, info: { de: 'Alle Stiche allein gegen den Rufer, und Trumpf gilt.', en: 'Every trick alone against the caller, with trumps.' } },
    { id: 'herrenschnapser', value: 24, who: 'alle', need: 'blatt', name: { de: 'Herrenschnapser', en: 'Herrenschnapser' }, info: { de: 'Du hast alle fünf Trümpfe. Das gewinnt sofort.', en: 'You hold all five trumps. That wins at once.' } },
  ];
  const spielOf = (id) => SPIELE.find((x) => x.id === id);
  const cap = (t) => ({ de: t.de[0].toUpperCase() + t.de.slice(1), en: t.en[0].toUpperCase() + t.en.slice(1) });

  const tisch = (() => {
    const seats = (state) => state.hands.map((_, i) => i);
    const sn = (i) => `{s${i}}`;
    const value = (state, id) => (id === 'bettler' ? state.opt.bettler : spielOf(id).value);
    /** Trumpffarbe, die gerade gilt. null: Es gibt keinen Trumpf (Land, Bettler). */
    const trumpOf = (state) => (state.spiel.id === 'normal' || spielOf(state.spiel.id).trump ? state.trump : null);
    /** Partei 0 oder 1. Zu dritt ist 0, wem das Spiel gehört. */
    const sideOf = (state, seat) => (state.art === 'talon' ? (seat === (state.spiel.seat ?? state.caller) ? 0 : 1) : seat % 2);
    const mates = (state, a, b) => sideOf(state, a) === sideOf(state, b);
    const membersOf = (state, side) => seats(state).filter((x) => sideOf(state, x) === side);
    const total = (state, list, side) => membersOf(state, side).reduce((a, x) => a + list[x], 0);
    const isNormal = (state) => state.spiel.id === 'normal';
    const alone = (state) => !isNormal(state);

    const stronger = (m, a, b) => (suit(a) === suit(b) ? pow(a) > pow(b) : suit(a) === m);
    const best = (state, trick = state.trick) => { const m = trumpOf(state); return trick.reduce((b, x) => (b && !stronger(m, x.card, b.card) ? b : x), null); };

    /** Was darf seat legen, und warum nicht mehr? kind: bedienen, stechen (höher in derselben Farbe), trumpfen, hoeher (übertrumpfen), unter. */
    function duty(state, seat) {
      const hand = state.hands[seat]; if (!state.trick.length) return { list: hand };
      const m = trumpOf(state); const lead = suit(state.trick[0].card); const top = best(state).card; const same = hand.filter((c) => suit(c) === lead);
      if (same.length) { const over = suit(top) === lead ? same.filter((c) => pow(c) > pow(top)) : []; return over.length ? { list: over, kind: 'stechen', lead, top } : { list: same, kind: 'bedienen', lead, top }; }
      const trumps = m ? hand.filter((c) => suit(c) === m) : []; if (!trumps.length) return { list: hand, lead, top };
      if (suit(top) !== m) return { list: trumps, kind: 'trumpfen', lead, top };
      const over = trumps.filter((c) => pow(c) > pow(top)); return over.length ? { list: over, kind: 'hoeher', lead, top } : { list: trumps, kind: 'unter', lead, top };
    }
    const mayPair = (state) => state.opt.paare && (isNormal(state) || spielOf(state.spiel.id).need === 'drei');
    function pairOf(state, seat, card) {
      if (state.trick.length || !mayPair(state) || !state.hands[seat].includes(partner(card))) return 0;
      return suit(card) === state.trump ? 40 : 20;
    }
    const laidEyes = (state) => (state.opt.abgelegt === 'rufer' ? state.weg.reduce((a, c) => a + eyes(c), 0) : 0);   // üblich zählen sie für niemanden
    /** Augen, die für seat zählen: im normalen Spiel die der ganzen Partei, sonst nur die eigenen. Paare und abgelegte Karten zählen erst mit einem Stich. */
    function pointsOf(state, seat) {
      if (alone(state)) return state.tricks[seat] ? state.eyes[seat] + state.bonus[seat] : 0;
      const side = sideOf(state, seat); if (!total(state, state.tricks, side)) return 0;
      const laid = state.art === 'talon' && side === 0 ? laidEyes(state) : 0;
      return total(state, state.eyes, side) + total(state, state.bonus, side) + laid;
    }
    const sidePoints = (state, side) => pointsOf(state, membersOf(state, side)[0]);

    /* ---------------------------------------------------------- Abrechnung */
    /** Was ist der Sieg im normalen Spiel wert? 3 ohne Stich der anderen, 2 unter 33 Augen, sonst 1. Wird bis zum letzten Stich gespielt: 2 ab 100 Augen. */
    function worthOf(state, side) {
      if (!total(state, state.tricks, 1 - side)) return 3;
      if (state.opt.ganz) return sidePoints(state, side) >= 100 ? 2 : 1;
      return sidePoints(state, 1 - side) < 33 ? 2 : 1;
    }
    function close(state, side, why) {
      const plain = isNormal(state); let pay = 0;
      if (side !== null) {
        if (!plain) pay = value(state, state.spiel.id);
        else if (why === 'foul') pay = 2; else if (why === 'letzter') pay = 1;
        else if (why === 'falsch' && state.opt.falsch !== 'stand') pay = total(state, state.tricks, side) ? 2 : 3;
        else pay = worthOf(state, side);
      }
      state.end = { side, why, pay: pay * state.kontra, base: pay }; state.phase = 'ende'; state.turn = null;
    }
    /** Steht nach diesem Stich schon fest, wer gewinnt? */
    function judge(state, winner, ctx) {
      const out = !state.hands.some((h) => h.length); const { spiel } = state; const need = spielOf(spiel.id).need; const own = sideOf(state, spiel.seat ?? 0);
      const enough = () => ctx.emit({ type: 'say', seat: winner, sound: 'done', text: { de: 'Danke, genug!', en: 'That is enough!' } });
      if (need) {
        const mine = winner === spiel.seat;
        if (mine ? need === 'nichts' : need !== 'nichts') { close(state, 1 - own, 'verloren'); return; }
        if (need === 'drei') { if (pointsOf(state, winner) >= GOAL) { enough(); close(state, own, 'geschafft'); } else if (state.tricks[winner] === 3) close(state, 1 - own, 'verloren'); return; }
        if (out) close(state, own, 'geschafft');
        return;
      }
      if (out && state.opt.last) { state.eyes[winner] += state.opt.last; ctx.emit({ type: 'bonus', seat: winner, text: { de: `Letzter Stich +${state.opt.last}`, en: `Last trick +${state.opt.last}` } }); }
      const side = sideOf(state, winner); const have = pointsOf(state, winner) >= GOAL;
      if (have && !state.opt.ganz && (!state.self || out)) { if (!state.self) enough(); close(state, side, 'genug'); return; }
      if (!out) return;
      if (!state.opt.mehr) { close(state, side, 'letzter'); return; }
      const [a, b] = [sidePoints(state, 0), sidePoints(state, 1)]; close(state, a === b ? null : a > b ? 0 : 1, a === b ? 'gleich' : Math.max(a, b) >= GOAL ? 'genug' : 'mehr');
    }

    /* ---------------------------------------------------------- Ansagen */
    const full = (state, seat, s) => 'TJQKA'.split('').every((r) => state.hands[seat].includes(`${s}${r}.0`));
    /** Spiele, die seat jetzt ansagen darf: höher als das, was gilt, und für seine Seite erlaubt. */
    function offers(state, seat) {
      const now = SPIELE.findIndex((x) => x.id === state.spiel.id); const rufer = seat === state.caller; const foe = state.art === 'talon' ? !rufer : seat % 2 !== state.caller % 2;
      return SPIELE.filter((x, i) => {
        if (i <= now || (x.id === 'bettler' && !state.opt.bettler) || (x.who === 'ruf' && !rufer) || (x.who === 'gegen' && !foe)) return false;
        if (x.id === 'herrenschnapser') return full(state, seat, state.trump);
        return x.id !== 'farbenringerl' || 'CSHD'.split('').some((s) => s !== state.trump && full(state, seat, s));
      });
    }
    /** 2: darf Kontra sagen, 4: darf Re sagen, 0: nichts davon. */
    function doubles(state, seat) {
      if (state.opt.flecken === 'ohne') return 0; const foe = !mates(state, seat, state.spiel.seat);
      if (state.kontra === 1) return foe ? 2 : 0;
      return state.kontra === 2 && !foe && state.opt.flecken === 'voll' ? 4 : 0;
    }
    function begin(state) {
      state.phase = 'play'; state.turn = state.spiel.seat ?? (state.dealer + 1) % state.n; state.wahl = [];
    }
    /** Der Nächste, der noch etwas sagen kann. Haben alle geschwiegen, geht es los. */
    function onward(state) {
      for (let k = 0; k < state.n; k++) {
        if (state.passes >= (state.spoken ? state.n - 1 : state.n)) break;
        state.turn = (state.turn + 1) % state.n; if (offers(state, state.turn).length || doubles(state, state.turn)) return;
        state.passes += 1;
      }
      begin(state);
    }
    function startTalk(state) {
      state.spiel = { id: 'normal', seat: state.caller }; state.phase = 'ansage'; state.passes = 0; state.spoken = false; state.turn = state.caller;
    }
    function setTrump(state, m, ctx, flip) {
      state.trump = m; const s = SUIT_NAMES[m];
      ctx.emit({ type: 'say', seat: state.caller, sound: 'announce', text: flip ? { de: `${s.de}, aufgeschlagen`, en: `${s.en}, turned up` } : { de: `${s.de} ist Trumpf`, en: `${s.en} are trumps` } });
      if (state.rest.length) state.phase = 'geben'; else afterDeal(state);
    }
    function afterDeal(state) {
      if (state.art !== 'talon') { startTalk(state); return; }
      const c = state.caller; state.fresh = state.talon.slice(); state.hands[c].push(...state.talon); state.talon = []; state.phase = 'ablegen'; state.turn = c; state.wahl = [];
    }

    /* ---------------------------------------------------------- Texte */
    const word = (s) => SUIT_NAMES[s]; const lower = (s) => s.toLowerCase();
    const cardWord = (c) => { const n = kit.cardName(c); return { de: n.de, en: n.en[0].toLowerCase() + n.en.slice(1).replace(/of (.)/, (_, x) => `of ${x.toLowerCase()}`) }; };
    const nameOf = (state) => { const x = spielOf(state.spiel.id); return x.name; };
    const holds = (state) => (state.spiel.seat === null ? null : sn(state.spiel.seat));

    function prompt(state, seat) {
      const { phase, turn, trick } = state; const who = sn(turn);
      if (phase === 'ende') return { de: 'Runde beendet', en: 'Round over' };
      if (phase === 'geben') return { de: `${word(state.trump).de} ist Trumpf. Der Rest wird ausgeteilt`, en: `${word(state.trump).en} are trumps. The rest is dealt` };
      if (phase === 'rufen') return turn === seat ? { de: 'Was soll Trumpf sein?', en: 'What shall be trumps?' } : { de: `${who} bestimmt Trumpf`, en: `${who} chooses trumps` };
      if (phase === 'ablegen') return turn === seat ? (state.wahl.length === 2 ? { de: 'Diese zwei Karten weglegen?', en: 'Lay these two cards away?' } : { de: `Wähl ${state.wahl.length ? 'noch eine Karte' : 'zwei Karten'} zum Weglegen`, en: `Choose ${state.wahl.length ? 'one more card' : 'two cards'} to lay away` }) : { de: `${who} hat den Talon und legt zwei Karten weg`, en: `${who} has the talon and lays two cards away` };
      if (phase === 'ansage') {
        const now = state.spiel; const what = nameOf(state);
        if (turn !== seat) return now.id === 'normal' ? { de: `${who} überlegt sich eine Ansage`, en: `${who} considers an announcement` } : { de: `${holds(state)} sagt ${what.de} an. ${who} überlegt`, en: `${holds(state)} announces ${what.en}. ${who} is thinking` };
        if (state.kontra === 2) return doubles(state, seat) ? { de: 'Kontra! Hältst du mit Re dagegen?', en: 'Kontra! Do you redouble?' } : { de: 'Es gilt Kontra. Sagst du noch etwas an?', en: 'It is doubled. Do you announce anything?' };
        if (now.id === 'normal') return seat === state.caller ? { de: 'Du beginnst. Sagst du etwas an?', en: 'You start. Do you announce anything?' } : { de: `${word(state.trump).de} ist Trumpf. Sagst du etwas an?`, en: `${word(state.trump).en} are trumps. Do you announce anything?` };
        return { de: `${holds(state)} sagt ${what.de} an. Und du?`, en: `${holds(state)} announces ${what.en}. And you?` };
      }
      if (trick.length === state.n) { const w = best(state).seat; const gain = trick.reduce((a, x) => a + eyes(x.card), 0); return w === seat ? (state.self ? { de: 'Dein Stich!', en: 'Your trick!' } : { de: `Dein Stich mit ${gain} Augen`, en: `Your trick, ${gain} points` }) : { de: `Stich für ${sn(w)}`, en: `${sn(w)} takes the trick` }; }
      if (turn !== seat) return { de: `${who} ist dran`, en: `${who} to play` };
      if (phase === 'paar') return { de: state.art === 'talon' ? 'Hast du damit 66?' : 'Habt ihr damit 66?', en: 'Does that give you 66?' };
      if (!trick.length) return { de: 'Du spielst aus', en: 'You lead' };
      const d = duty(state, seat); const lead = word(d.lead); const no = { de: `Kein ${lead.de}`, en: `No ${lower(lead.en)}` };
      return {
        stechen: { de: `${lead.de} bedienen und stechen`, en: `Follow ${lower(lead.en)} and beat the trick` }, bedienen: { de: `${lead.de} bedienen`, en: `Follow ${lower(lead.en)}` },
        trumpfen: { de: `${no.de}: Du musst Trumpf spielen`, en: `${no.en}: you must play a trump` }, hoeher: { de: `${no.de}: Du musst höher trumpfen`, en: `${no.en}: you must overtrump` },
        unter: { de: `${no.de}: Du musst Trumpf spielen, auch wenn er nicht reicht`, en: `${no.en}: you must play a trump, even a losing one` },
      }[d.kind] || (trumpOf(state) ? { de: `${no.de}, kein Trumpf: freie Wahl`, en: `${no.en}, no trump: play anything` } : { de: `${no.de}: freie Wahl`, en: `${no.en}: play anything` });
    }
    /** Warum geht diese Karte gerade nicht? */
    function reasons(state, seat) {
      const d = duty(state, seat); if (!d.kind) return null; const out = {}; const lead = word(d.lead); const top = cardWord(d.top);
      for (const c of state.hands[seat]) if (!d.list.includes(c)) {
        out[c] = d.kind === 'trumpfen' ? { de: `Kein ${lead.de}: Du musst Trumpf spielen`, en: `No ${lower(lead.en)}: you must play a trump` } : d.kind === 'hoeher' || d.kind === 'unter' ? (suit(c) === trumpOf(state) ? { de: `Du musst ${top.de} übertrumpfen, denn du kannst es`, en: `You must overtrump the ${top.en}, because you can` } : { de: `Kein ${lead.de}: Du musst Trumpf spielen`, en: `No ${lower(lead.en)}: you must play a trump` })
          : suit(c) !== d.lead ? { de: `Du musst ${lead.de} bedienen`, en: `You must follow ${lower(lead.en)}` } : { de: `Du musst ${top.de} stechen, denn du kannst es. Das gilt auch beim Partner`, en: `You must beat the ${top.en}, because you can. That includes your partner` };
      }
      return out;
    }
    function tip(state, seat) {
      const { phase, opt } = state; const three = state.art === 'talon';
      if (phase === 'rufen') return opt.alle ? { de: 'Nimm die Farbe, in der du die meisten und höchsten Karten hast.', en: 'Take the suit in which you hold the most and the highest cards.' } : { de: 'Du siehst erst drei Karten. Zwei Karten einer Farbe oder ein Ass sind ein guter Trumpf. Sonst lass aufschlagen.', en: 'You see only three cards so far. Two cards of a suit or an ace make good trumps. Otherwise have the next card turned.' };
      if (phase === 'ablegen') return { de: 'Leg weg, was allein keinen Stich macht, und keine vollen Karten, wenn es geht.', en: 'Lay away what will not win a trick, and no high-scoring cards if you can help it.' };
      if (phase === 'ansage') {
        if (doubles(state, seat) === 2 && state.spiel.id !== 'normal') return { de: 'Kontra verdoppelt den Wert. Sag es, wenn du die Ansage sicher stoppen kannst.', en: 'Kontra doubles the value. Say it when you are sure to stop the announcement.' };
        if (seat === state.caller) return { de: 'Schnapser: drei Stiche und 66 Augen. Land: alle Stiche ohne Trumpf. Ohne Ansage gewinnt, wer zuerst 66 Augen hat.', en: 'Schnapser: three tricks and 66 points. Land: every trick, no trumps. Without an announcement the first to 66 points wins.' };
        return { de: 'Ansagen lohnen sich nur mit einem sehr starken Blatt. Scheitert deine, bekommen die anderen die Punkte.', en: 'Announcements are only for very strong hands. If yours fails, the others get the points.' };
      }
      if (phase === 'paar') return { de: 'Das Paar zählt nur, wenn ihr schon einen Stich habt. Meldest du zu früh, bekommen die Gegner Punkte.', en: 'The pair only counts once you have a trick. If you call too early, the opponents score.' };
      if (phase !== 'play') return null;
      if (!state.trick.length) {
        if (state.spiel.seat === seat && alone(state)) return spielOf(state.spiel.id).need === 'nichts' ? { de: 'Spiel aus, was die anderen überbieten müssen: Sie müssen stechen, wenn sie können.', en: 'Lead what the others have to beat: they must win if they can.' } : { de: 'Ein verlorener Stich, und das Spiel ist weg. Beginn mit dem, was sicher sticht.', en: 'Lose one trick and the game is gone. Start with what is sure to win.' };
        if (state.hands[seat].some((c) => pairOf(state, seat, c))) return { de: 'König und Dame einer Farbe: Spiel eine davon aus und es gibt 20 Augen, in Trumpf 40.', en: 'King and queen of a suit: lead one of them for 20 points, or 40 in trumps.' };
        if (opt.ganz) return { de: 'Gespielt wird bis zum letzten Stich. 66 Augen gewinnen, der letzte Stich zählt zehn.', en: 'All tricks are played. 66 points win, and the last trick counts ten.' };
        return { de: 'Wer zuerst 66 Augen hat, gewinnt. Ass 11, Zehn 10, König 4, Dame 3, Bube 2.', en: 'The first side to 66 points wins. Ace 11, ten 10, king 4, queen 3, jack 2.' };
      }
      const b = best(state); if (!three && isNormal(state) && b.seat !== seat && mates(state, b.seat, seat) && duty(state, seat).list.length > 1) return { de: 'Der Stich gehört gerade deinem Partner. Leg viele Augen dazu.', en: 'Your partner is winning this trick. Add plenty of points.' };
      return duty(state, seat).kind === 'stechen' ? { de: 'Du musst höher legen, wenn du kannst, sogar über deinen Partner.', en: 'You must play higher if you can, even over your partner.' } : null;
    }

    const sortHand = (state, h) => { const m = state.trump; return h.slice().sort((a, b) => (suit(b) === m) - (suit(a) === m) || 'CHSD'.indexOf(suit(a)) - 'CHSD'.indexOf(suit(b)) || pow(b) - pow(a)); };

    /** Was verrät die gelegte Karte? */
    function learnFrom(state, seat, card) {
      const d = duty(state, seat); const l = state.limit[seat]; const m = trumpOf(state); const s = suit(card);
      if (s === d.lead) { if (suit(d.top) === d.lead && pow(card) < pow(d.top)) l[s] = Math.min(l[s], pow(d.top) - 1); return; }
      l[d.lead] = -1; if (!m) return;
      if (s !== m) l[m] = -1; else if (suit(d.top) === m && pow(card) < pow(d.top)) l[m] = Math.min(l[m], pow(d.top) - 1);
    }

    return {
      SPIELE, duty, points: pointsOf, pairOf, trumpOf, sideOf, offers, doubles, value, best, POWER,

      setup(ctx, art) {
        const n = ctx.players; const { options } = ctx; const { deck } = ctx.manifest; const small = art === 'kreuz' && options.kreuzblatt === 24;
        const cards = kit.shuffle(kit.buildDeck(art === 'kreuz' && !small ? { ...deck, ranks: ['7', '8', ...deck.ranks] } : deck), ctx.rng);
        const zero = () => new Array(n).fill(0); const first = (ctx.dealer + 1) % n; const order = Array.from({ length: n }, (_, i) => (first + i) % n); const hands = order.map(() => []);
        const alle = art === 'kreuz' || options.rufen === 'alle'; const size = art === 'kreuz' ? cards.length / n : art === 'talon' ? 6 : 5;
        for (const x of order) hands[x].push(...cards.splice(0, alle ? size : 3));
        const talon = art === 'talon' ? cards.splice(0, 2) : [];
        const stopp = options.kreuzart === 'stopp'; const ende = options.schluss;
        ctx.emit({ type: 'deal' });
        const up = art === 'kreuz' ? hands[ctx.dealer].at(-1) : null; const free = () => ({ C: 9, S: 9, H: 9, D: 9 });
        return {
          phase: art === 'kreuz' ? 'play' : 'rufen', art, n, dealer: ctx.dealer, caller: art === 'kreuz' ? null : first, turn: first, hands, rest: cards, talon, weg: [], up, wahl: [], fresh: [],
          trump: up ? suit(up) : null, spiel: { id: 'normal', seat: art === 'kreuz' ? null : first }, kontra: 1, passes: 0, spoken: false, said: [], talk: [], trick: [], log: [], last: null, end: null,
          self: options.zaehlen === 'selbst' && (art !== 'kreuz' || stopp),
          opt: {
            alle, bettler: options.bettler ?? 4, abgelegt: options.abgelegt || 'keinem', flecken: options.flecken || 'voll', falsch: options.falsch || 'zwei', ganz: art === 'kreuz' && !stopp, klein: small, paare: art !== 'kreuz' || stopp,
            last: art === 'kreuz' && !stopp ? 10 : ende ? (ende === 'zehn' ? 10 : 0) : art === 'kreuz' ? 10 : 0, mehr: art === 'kreuz' && !stopp ? true : ende ? ende !== 'stich' : art === 'kreuz',
          },
          eyes: zero(), bonus: zero(), tricks: zero(), known: order.map((_, i) => (up && i === ctx.dealer ? [up] : [])), limit: order.map(free),
          ...match(ctx),
        };
      },

      turn: (state) => (state.phase === 'geben' ? null : state.turn),

      auto(state) {
        if (state.phase === 'geben') return { id: 'geben', delay: 900 };
        return state.phase === 'play' && state.trick.length === state.n ? { id: 'einziehen', delay: 1300 } : null;
      },

      legal(state, seat) {
        const { phase } = state; if (seat !== state.turn || phase === 'geben' || phase === 'ende' || state.trick.length === state.n) return [];
        if (phase === 'rufen') {
          const group = { de: 'Trumpf', en: 'Trumps' }; const out = 'CSHD'.split('').map((x) => ({ id: `ruf:${x}`, label: word(x), icon: x, group }));
          return state.opt.alle ? out : [...out, { id: 'auf', label: { de: 'Karte aufschlagen', en: 'Turn a card' }, tone: 'muted' }];
        }
        if (phase === 'ablegen') {
          const list = state.hands[seat].map((card) => ({ id: `wahl:${card}`, card, selected: state.wahl.includes(card) })).filter((a) => a.selected || state.wahl.length < 2);
          return state.wahl.length === 2 ? [...list, { id: 'weglegen', label: { de: 'Weglegen', en: 'Lay away' }, tone: 'gold' }] : list;
        }
        const call = { id: 'melden', label: { de: '66 melden', en: 'Call 66' }, tone: 'gold' }; const canCall = state.self && isNormal(state) && total(state, state.tricks, sideOf(state, seat)) > 0;
        if (phase === 'paar') return [{ id: 'weiter', label: { de: 'Weiterspielen', en: 'Play on' }, tone: 'blue' }, ...(canCall ? [call] : [])];
        if (phase === 'ansage') {
          const plain = state.spiel.id === 'normal' && !state.spoken; const twice = doubles(state, seat); const group = { de: 'Ansagen', en: 'Announce' };
          return [
            { id: 'passe', label: plain && seat === state.caller ? { de: 'Normal spielen', en: 'Plain game' } : { de: 'Weiter', en: 'Go on' }, tone: 'blue', pace: 0.6 },
            ...(twice ? [{ id: 'kontra', label: twice === 4 ? { de: 'Re', en: 'Redouble' } : { de: 'Kontra', en: 'Kontra' }, tone: 'red', info: twice === 4 ? { de: 'Das Spiel zählt vierfach.', en: 'The game counts four times.' } : { de: 'Das Spiel zählt doppelt.', en: 'The game counts twice.' } }] : []),
            ...offers(state, seat).map((x) => ({ id: `ansage:${x.id}`, label: { de: `${(x.short || x.name).de} ${value(state, x.id)}`, en: `${(x.short || x.name).en} ${value(state, x.id)}` }, info: x.info, group, tone: x.need === 'blatt' ? 'gold' : 'paper' })),
          ];
        }
        const list = duty(state, seat).list.map((card) => ({ id: `play:${card}`, card }));
        return canCall && !state.trick.length ? [...list, call] : list;
      },

      apply(state, seat, actionId, ctx) {
        const [verb, arg] = actionId.split(/:(.*)/); const n = state.n;
        const say = (text, sound) => ctx.emit({ type: 'say', seat, text, ...(sound ? { sound } : {}) });
        if (verb === 'ruf') { setTrump(state, arg, ctx, false); return; }
        if (verb === 'auf') { const card = state.rest.shift(); state.hands[seat].push(card); state.known[seat].push(card); state.up = card; ctx.emit({ type: 'flip' }); setTrump(state, suit(card), ctx, true); return; }
        if (verb === 'geben') {
          const size = state.art === 'talon' ? 6 : 5; for (let k = 0; k < n; k++) { const x = (state.caller + k) % n; state.hands[x].push(...state.rest.splice(0, size - state.hands[x].length)); }
          ctx.emit({ type: 'deal' }); afterDeal(state); return;
        }
        if (verb === 'wahl') { state.wahl = state.wahl.includes(arg) ? state.wahl.filter((c) => c !== arg) : [...state.wahl, arg]; return; }
        if (verb === 'weglegen') {
          state.weg = state.wahl; state.hands[seat] = state.hands[seat].filter((c) => !state.weg.includes(c)); state.known[seat] = []; state.wahl = [];   // auch die aufgeschlagene Karte kann jetzt weg sein
          state.fresh = [];
          ctx.emit({ type: 'sound', name: 'draw' }); startTalk(state); return;
        }
        if (verb === 'passe') {
          if (!state.spoken && seat === state.caller) say({ de: 'Ein normales Spiel', en: 'A plain game' }); else say({ de: 'Weiter', en: 'Pass' }, 'pass');
          state.passes += 1; onward(state); return;
        }
        if (verb === 'kontra') {
          state.kontra = doubles(state, seat); state.talk.push({ seat, id: state.kontra === 4 ? 're' : 'kontra' }); state.passes = 0; state.spoken = true;
          say(state.kontra === 4 ? { de: 'Re!', en: 'Redouble!' } : { de: 'Kontra!', en: 'Kontra!' }, state.kontra === 4 ? 'redouble' : 'double'); onward(state); return;
        }
        if (verb === 'ansage') {
          state.spiel = { id: arg, seat }; state.kontra = 1; state.talk = state.talk.filter((x) => x.id !== 'kontra' && x.id !== 're'); state.talk.push({ seat, id: arg }); state.passes = 0; state.spoken = true; const x = spielOf(arg);
          say({ de: `${x.name.de}!`, en: `${x.name.en}!` }, 'announce');
          if (x.need === 'blatt') { close(state, sideOf(state, seat), 'gezeigt'); return; }
          onward(state); return;
        }
        if (verb === 'weiter') { state.phase = 'play'; state.turn = (seat + 1) % n; return; }
        if (verb === 'melden') {
          const side = sideOf(state, seat);
          if (pointsOf(state, seat) >= GOAL) { say({ de: 'Danke, genug!', en: 'That is enough!' }, 'done'); close(state, side, 'genug'); } else { say({ de: 'Oh, verzählt …', en: 'Oh, I miscounted …' }, 'bust'); close(state, 1 - side, 'falsch'); }
          return;
        }
        if (verb === 'einziehen') {
          const w = best(state).seat; const gain = state.trick.reduce((a, x) => a + eyes(x.card), 0); state.eyes[w] += gain; state.tricks[w] += 1; state.last = { winner: w, cards: state.trick }; state.trick = []; state.turn = w;
          ctx.emit({ type: 'trick', seat: w, value: state.self ? 0 : gain }); judge(state, w, ctx); return;
        }
        const pair = pairOf(state, seat, arg); const other = partner(arg);
        if (state.trick.length) learnFrom(state, seat, arg);
        state.hands[seat] = state.hands[seat].filter((c) => c !== arg); state.known[seat] = state.known[seat].filter((c) => c !== arg); state.trick.push({ seat, card: arg }); state.log.push({ seat, card: arg });
        if (pair) {
          state.bonus[seat] += pair; state.said.push({ seat, suit: suit(arg), value: pair }); if (!state.known[seat].includes(other)) state.known[seat].push(other);
          say({ de: `${pair} in ${word(suit(arg)).de}!`, en: `${pair} in ${lower(word(suit(arg)).en)}!` }, 'pair');
          if (pointsOf(state, seat) >= GOAL && !state.self) { close(state, sideOf(state, seat), alone(state) ? 'geschafft' : 'genug'); state.end.pair = { value: pair, suit: suit(arg) }; return; }
          if (state.self && isNormal(state) && total(state, state.tricks, sideOf(state, seat)) > 0) { state.phase = 'paar'; return; }
          if (state.self && alone(state) && pointsOf(state, seat) >= GOAL) { close(state, sideOf(state, seat), 'geschafft'); return; }
        }
        state.turn = (seat + 1) % n;
      },

      explain(state, seat, actionId) {
        const [verb, arg] = actionId.split(/:(.*)/);
        if (verb === 'ruf') { const k = state.hands[seat].filter((c) => suit(c) === arg).length; return k > 1 ? { de: 'in dieser Farbe hast du am meisten', en: 'this is your best suit' } : { de: 'damit hast du einen hohen Trumpf', en: 'that gives you a high trump' }; }
        if (verb === 'auf') return { de: 'keine deiner drei Karten taugt als Trumpf', en: 'none of your three cards makes a good trump' };
        if (verb === 'wahl') return state.wahl.includes(arg) ? { de: 'diese Karte behältst du besser', en: 'you had better keep this card' } : { de: 'diese Karte brauchst du am wenigsten', en: 'you need this card least' };
        if (verb === 'weglegen') return { de: 'mehr geben diese zwei Karten nicht her', en: 'these two cards are worth more laid away' };
        if (verb === 'passe') return { de: 'für mehr reicht dein Blatt nicht', en: 'your hand is not strong enough for more' };
        if (verb === 'kontra') return state.kontra === 2 ? { de: 'das schafft ihr trotzdem', en: 'you will make it anyway' } : { de: 'das geht für die anderen wohl schief', en: 'this will probably fail for the others' };
        if (verb === 'ansage') return { de: 'das ist mit diesem Blatt gut zu schaffen', en: 'this hand should make it' };
        if (verb === 'melden') return { de: 'es sind genug Augen', en: 'there are enough points' };
        if (verb === 'weiter') return { de: 'es fehlen noch Augen', en: 'you still need more points' };
        const pair = pairOf(state, seat, arg); if (pair) return { de: `das Paar bringt ${pair} Augen`, en: `the pair is worth ${pair} points` };
        const d = duty(state, seat); if (d.list.length === 1) return { de: 'etwas anderes darfst du nicht legen', en: 'nothing else is allowed' };
        const bettler = state.spiel.id === 'bettler';
        if (!state.trick.length) {
          if (bettler) return state.spiel.seat === seat ? { de: 'darüber müssen die anderen stechen', en: 'the others will have to beat this' } : { de: 'das soll der Bettler nehmen müssen', en: 'the Bettler player may have to take this' };
          if (suit(arg) === trumpOf(state)) return { de: 'so ziehst du den anderen Trumpf', en: 'this draws trumps' };
          return rank(arg) === 'A' ? { de: 'das Ass ist die höchste Karte der Farbe', en: 'the ace is the highest card of its suit' } : { de: 'damit gibst du wenig preis', en: 'this gives little away' };
        }
        const w = best(state, [...state.trick, { seat, card: arg }]).seat; const sum = eyes(arg) + state.trick.reduce((a, x) => a + eyes(x.card), 0);
        if (w === seat) return state.trick.length === state.n - 1 ? { de: `damit holst du ${sum} Augen`, en: `this wins ${sum} points` } : { de: 'damit liegst du vorn', en: 'this puts you ahead' };
        if (mates(state, w, seat) && isNormal(state)) return eyes(arg) >= 4 ? { de: 'dein Partner liegt vorn, gib ihm Augen', en: 'your partner is winning, add points' } : { de: 'dein Partner liegt schon vorn', en: 'your partner is already winning' };
        return { de: 'den Stich bekommst du nicht, wirf wenig weg', en: 'you cannot win this trick, throw little away' };
      },

      view(state, seat) {
        const { phase, art, n } = state; const over = phase === 'ende'; const mine = seat === state.turn && !tisch.auto(state) && !over; const normal = isNormal(state); const m = trumpOf(state);
        const mark = (c) => { const v = mine && phase === 'play' ? pairOf(state, seat, c) : 0; return show(c, { ...(v ? { mark: String(v) } : {}), ...(phase === 'ablegen' && state.wahl.includes(c) ? { up: true } : {}), ...(phase === 'ablegen' && state.fresh.includes(c) ? { set: 1, from: 'talon' } : {}) }); };
        const shown = (h, s) => (over ? sortHand(state, h).map((c) => show(c)) : (() => { const open = art !== 'kreuz' && (phase === 'geben' || (phase === 'ansage' && art === 'bauern')) && state.up && h.includes(state.up) ? [state.up] : []; return [...hide(h.length - open.length, `h${s}-`), ...open.map((c) => show(c))]; })());
        const zones = state.hands.map((h, s) => ({ id: `hand${s}`, kind: 'hand', owner: s, cards: s === seat ? sortHand(state, h).map(mark) : shown(h, s) }));
        if (art === 'talon' && (state.talon.length || state.weg.length)) { const k = state.talon.length || state.weg.length; zones.push({ id: 'talon', kind: 'stack', count: k, label: state.talon.length ? { de: 'Talon', en: 'Talon' } : seat === state.caller && !state.self && normal && state.opt.abgelegt === 'rufer' ? { de: `Abgelegt: ${laidEyes(state)}`, en: `Laid away: ${laidEyes(state)}` } : { de: 'Abgelegt', en: 'Laid away' }, cards: hide(1, 'talon') }); }
        zones.push({ id: 'trick', kind: 'trick', cards: state.trick.map((x) => show(x.card, { by: x.seat })) });
        const open = !state.self || over; const holder = (s) => !normal && state.spiel.seat === s; const tags = (s) => [
          ...(s === state.caller && state.trump && !holder(s) ? [{ text: { de: 'Rufer', en: 'Caller' }, icon: state.trump, tone: 'blue' }] : []),
          ...(holder(s) ? [{ text: spielOf(state.spiel.id).name.de.length > 9 ? { de: 'Ansage', en: 'Solo' } : spielOf(state.spiel.id).name, ...(m && !over ? { icon: m } : {}), tone: 'gold' }] : []),
          ...state.talk.filter((x) => x.seat === s && (x.id === 'kontra' || x.id === 're')).map((x) => ({ text: x.id === 're' ? { de: 'Re', en: 'Redoubled' } : { de: 'Kontra', en: 'Kontra' }, tone: 'red' })),
          ...state.said.filter((x) => x.seat === s).map((x) => ({ text: String(x.value), icon: x.suit, tone: 'gold' })),
        ];
        const badges = (s) => { const list = tags(s); return !list.length && n === 4 && seat >= 0 && s === (seat + 2) % 4 ? [{ text: { de: 'Partner', en: 'Partner' }, tone: 'green' }] : list; };
        const facts = [];
        if (state.trump) facts.push(m ? { label: { de: 'Trumpf', en: 'Trumps' }, value: word(m), icon: m } : { label: { de: 'Trumpf', en: 'Trumps' }, value: { de: 'keiner', en: 'none' } });
        if (art === 'kreuz' && state.up && state.hands[state.dealer].includes(state.up) && !over) facts.push({ label: { de: `Aufgedeckt bei ${sn(state.dealer)}`, en: `Shown by ${sn(state.dealer)}` }, value: cap(cardWord(state.up)) });
        if (!normal && !over) facts.push({ label: { de: 'Angesagt', en: 'Announced' }, value: { de: `${nameOf(state).de}, ${value(state, state.spiel.id) * state.kontra} Punkte`, en: `${nameOf(state).en}, ${value(state, state.spiel.id) * state.kontra} points` } });
        else if (state.kontra > 1 && !over) facts.push({ label: { de: 'Das Spiel zählt', en: 'The game counts' }, value: state.kontra === 4 ? { de: 'vierfach', en: 'four times' } : { de: 'doppelt', en: 'twice' } });
        const us = seat >= 0 ? sideOf(state, seat) : 0; const team = art !== 'talon'; const live = phase === 'play' || phase === 'paar' || over;
        if (live && normal && !over) facts.push({ label: { de: 'Stiche', en: 'Tricks' }, value: [us, 1 - us].map((x) => total(state, state.tricks, x)).join(' : ') });
        if (!over) facts.push(...matchFacts(state, (x) => (team ? x % 2 : x), seat, art === 'kreuz' ? 'Sätze' : 'Bummerl'));
        const names = (x) => { const list = membersOf(state, x); if (list.length === 1) return { seat: list[0], label: sn(list[0]) }; return { mine: seat >= 0 && x === us, label: seat < 0 ? list.map(sn).join(' + ') : x === us ? (team ? { de: 'Ihr', en: 'Your side' } : { de: 'Ihr beide', en: 'You two' }) : { de: 'Gegner', en: 'Opponents' } }; };
        const solo = !normal && state.spiel.seat !== null; const need = spielOf(state.spiel.id).need;
        const meters = !live ? null : solo ? [need === 'drei' && open ? { label: sn(state.spiel.seat), seat: state.spiel.seat, value: pointsOf(state, state.spiel.seat), max: GOAL, goal: GOAL } : { label: seat === state.spiel.seat ? { de: 'Deine Stiche', en: 'Your tricks' } : { de: `Stiche: ${sn(state.spiel.seat)}`, en: `Tricks: ${sn(state.spiel.seat)}` }, value: state.tricks[state.spiel.seat], max: need === 'drei' ? 3 : art === 'talon' ? 6 : 5, mine: seat === state.spiel.seat }]
          : open ? [us, 1 - us].map((x) => ({ ...names(x), value: sidePoints(state, x) - (x === 0 && !over && seat !== state.caller && total(state, state.tricks, 0) ? laidEyes(state) : 0), max: state.opt.ganz ? 130 : GOAL, goal: state.opt.ganz ? GOAL : 33 })) : null;
        const why = mine && phase === 'play' ? reasons(state, seat) : null;
        return {
          phase, prompt: prompt(state, seat), tip: mine ? tip(state, seat) : null, dealer: state.dealer, ...matchView(state), ...(why ? { why } : {}),
          seats: seats(state).map((s) => ({ cards: state.hands[s].length, tricks: state.tricks[s], badges: badges(s) })), zones, facts, meters,
          lastTrick: state.last && { winner: state.last.winner, cards: state.last.cards.map((x) => show(x.card, { by: x.seat })) }, ...(n === 3 ? { counts: false } : {}),
        };
      },

      /** Falsche Karte bei der Spielhilfe „Foul“: Die Runde gehört den anderen. */
      foul(state, seat) { if (state.phase === 'play' || state.phase === 'paar') close(state, 1 - sideOf(state, seat), 'foul'); },

      result(state) {
        if (state.phase !== 'ende') return null;
        const { side, why, pay, base } = state.end; const all = seats(state); const team = state.art !== 'talon'; const winners = side === null ? [] : membersOf(state, side); const losers = side === null ? [] : membersOf(state, 1 - side); const p = all.map((s) => (winners.includes(s) ? pay : 0));
        const names = (list, l = 'de') => list.map(sn).join(l === 'de' ? ' und ' : ' and '); const plain = isNormal(state); const x = spielOf(state.spiel.id); const W = { de: names(winners), en: names(winners, 'en') }; const L = { de: names(losers), en: names(losers, 'en') }; const pr = state.end.pair;
        const title = why === 'foul' ? { de: `Foul: ${L.de}`, en: `Foul: ${L.en}` } : !plain ? (why === 'verloren' ? { de: `${x.name.de} verloren: ${sn(state.spiel.seat)}`, en: `${x.name.en} failed: ${sn(state.spiel.seat)}` } : { de: `${x.name.de} gewonnen: ${sn(state.spiel.seat)}`, en: `${x.name.en} won: ${sn(state.spiel.seat)}` })
          : { genug: pr ? { de: `66 geschafft mit ${pr.value} in ${word(pr.suit).de}: ${W.de}`, en: `Reached 66 with ${pr.value} in ${lower(word(pr.suit).en)}: ${W.en}` } : { de: `66 geschafft: ${W.de}`, en: `Reached 66: ${W.en}` }, letzter: { de: `Letzter Stich: ${W.de}`, en: `Last trick: ${W.en}` }, mehr: { de: `Mehr Augen: ${W.de}`, en: `More points: ${W.en}` }, falsch: { de: `Zu früh gemeldet: ${L.de}`, en: `Called too early: ${L.en}` }, gleich: { de: 'Gleichstand', en: 'A draw' } }[why];
        const lines = []; const num = (v) => ({ de: `${v} ${v === 1 ? 'Punkt' : 'Punkte'}`, en: `${v} game ${v === 1 ? 'point' : 'points'}` });
        if (plain) {
          for (const k of [0, 1]) lines.push({ label: { de: names(membersOf(state, k)), en: names(membersOf(state, k), 'en') }, value: { de: `${sidePoints(state, k)} Augen`, en: `${sidePoints(state, k)} card points` } });
          if (state.art === 'talon' && state.weg.length && state.opt.abgelegt === 'rufer') lines.push({ label: { de: 'Darin: die abgelegten Karten', en: 'Including the cards laid away' }, value: { de: `${total(state, state.tricks, 0) ? laidEyes(state) : 0} Augen`, en: `${total(state, state.tricks, 0) ? laidEyes(state) : 0} card points` } });
          if (side !== null) lines.push({ label: why === 'foul' ? { de: 'Falsche Karte gespielt', en: 'Played a wrong card' } : why === 'falsch' ? { de: 'Falsch gemeldet', en: 'Wrong call' } : why === 'letzter' ? { de: 'Einfacher Sieg', en: 'Plain win' } : base === 3 ? { de: 'Die anderen haben keinen Stich', en: 'The others have no trick' } : base === 2 ? (state.opt.ganz ? { de: '100 Augen oder mehr', en: '100 points or more' } : { de: 'Die anderen haben unter 33', en: 'The others have fewer than 33' }) : { de: 'Einfacher Sieg', en: 'Plain win' }, value: num(base) });
        } else {
          const got = x.need === 'drei' ? { de: `${pointsOf(state, state.spiel.seat)} Augen in ${state.tricks[state.spiel.seat]} Stichen`, en: `${pointsOf(state, state.spiel.seat)} points in ${state.tricks[state.spiel.seat]} tricks` } : { de: `${state.tricks[state.spiel.seat]} ${state.tricks[state.spiel.seat] === 1 ? 'Stich' : 'Stiche'}`, en: `${state.tricks[state.spiel.seat]} ${state.tricks[state.spiel.seat] === 1 ? 'trick' : 'tricks'}` };
          if (x.need !== 'blatt') lines.push({ label: sn(state.spiel.seat), value: got }); lines.push({ label: x.name, value: num(base) });
        }
        if (side !== null && state.kontra > 1) lines.push({ label: state.kontra === 4 ? { de: 'Kontra und Re', en: 'Kontra and redouble' } : { de: 'Kontra', en: 'Kontra' }, value: `× ${state.kontra}` });
        const notes = []; if (side === null) notes.push({ de: 'Beide Seiten haben gleich viele Augen. Niemand bekommt einen Punkt.', en: 'Both sides have the same number of points. Nobody scores.' });
        const sideFix = (i) => (team ? i % 2 : i); const set = side === null ? null : setEnd(state, p, sideFix, state.art === 'kreuz' ? 'Sätze' : 'Bummerl'); if (set) notes.push(set.note);
        const sum = state.sum.map((v, i) => v + p[i]); const feats = all.map((s) => (!winners.includes(s) || why === 'foul' ? [] : [
          state.said.filter((y) => y.seat === s).length > 1 && state.said.some((y) => y.seat === s && y.value === 40) && 'paare', state.goal >= 7 && sum[s] >= state.goal && losers.every((l) => sum[l] === 0) && 'zunull',
          state.said.some((y) => y.seat === s && y.value === 40) && 'vierzig', plain && why !== 'falsch' && losers.every((l) => !state.tricks[l]) && 'stichlos',
        ].filter(Boolean)));
        return { ...(feats.some((f) => f.length) ? { feats } : {}), points: p, winners, ...(side === null ? { aside: all } : {}), title, lines, ...(side === null ? {} : { total: `+${pay}`, ...(winners.length === 1 ? { totalSeat: winners[0] } : {}) }), notes, ...(set ? set.more : {}) };
      },

      determinize(state, seat, rng) {
        const s = clone(state); if (seat < 0 || s.phase === 'ende') return s;
        if (s.phase === 'ablegen' && seat !== s.caller) s.wahl = [];
        const others = seats(s).filter((x) => x !== seat); const keep = {}; const room = {}; const pool = []; const laid = seat === s.caller ? [] : s.weg;
        for (const o of others) { keep[o] = s.hands[o].filter((c) => s.known[o].includes(c)); room[o] = s.hands[o].length - keep[o].length; pool.push(...s.hands[o].filter((c) => !keep[o].includes(c))); }
        pool.push(...s.rest, ...s.talon, ...laid); room.x = s.rest.length + s.talon.length + laid.length;
        const holders = room.x ? [...others, 'x'] : others; const may = new Map(pool.map((c) => [c, holders.filter((o) => o === 'x' || pow(c) <= s.limit[o][suit(c)])])); const got = {}; for (const o of holders) got[o] = [];
        /** Legt eine Karte ab und schafft notfalls entlang einer Tauschkette Platz. */
        const place = (card, seen) => {
          const list = may.get(card); let free = 0; for (const o of list) free += room[o] - got[o].length;
          if (free > 0) { let y = rng() * free; for (const o of list) { y -= room[o] - got[o].length; if (y < 0) { got[o].push(card); return true; } } }
          for (const o of list) { if (seen.includes(o)) continue; for (let i = 0; i < got[o].length; i++) { const c = got[o][i]; got[o][i] = card; if (place(c, [...seen, o])) return true; got[o][i] = c; } }
          return false;
        };
        const mixed = kit.shuffle(pool, rng).sort((a, b) => may.get(a).length - may.get(b).length); if (!mixed.every((c) => place(c, []))) { s.loose = true; const list = kit.shuffle(pool, rng); for (const o of holders) got[o] = list.splice(0, room[o]); }   // kommt nicht vor, solange limit stimmt (siehe Tests)
        for (const o of others) s.hands[o] = [...keep[o], ...got[o]];
        if (room.x) { const x = kit.shuffle(got.x, rng); if (s.rest.length) s.rest = x.splice(0, s.rest.length); if (s.talon.length) s.talon = x.splice(0, s.talon.length); if (laid.length) s.weg = x; }
        return s;
      },
    };
  })();

  /* ================================================================ */
  /* Verteiler                                                          */
  /* ================================================================ */
  const big = (state) => !!state.art && state.art !== 'klassisch';
  /** Meldungen von Platz 0 und 1 auf die Sitze am Tisch umschreiben. */
  const wrap = (state, ctx) => (state.who ? { ...ctx, emit: (e) => ctx.emit('seat' in e ? { ...e, seat: at(state, e.seat) } : e) } : ctx);

  return {
    /* Für ai.js und die Tests: die KI rechnet mit denselben Werten. */
    GOAL, tisch,
    points: (state, seat) => (big(state) ? tisch.points(state, seat) : points(state, ix(state, seat))),
    pairValue: (state, seat, card) => (big(state) ? tisch.pairOf(state, seat, card) : pairValue(state, ix(state, seat), card)),
    canSwap: (state, seat) => !big(state) && canSwap(state, ix(state, seat)),

    setup(ctx) { const art = artOf(ctx); return art === 'klassisch' ? duo.setup(ctx) : tisch.setup(ctx, art); },
    turn: (state) => (big(state) ? tisch.turn(state) : state.turn === null ? null : at(state, state.turn)),
    auto: (state) => (big(state) ? tisch : duo).auto(state),
    legal: (state, seat) => (big(state) ? tisch.legal(state, seat) : duo.legal(state, ix(state, seat))),
    apply(state, seat, actionId, ctx) { if (big(state)) tisch.apply(state, seat, actionId, ctx); else duo.apply(state, seat === null ? null : ix(state, seat), actionId, wrap(state, ctx)); },
    explain: (state, seat, actionId) => (big(state) ? tisch.explain(state, seat, actionId) : duo.explain(state, ix(state, seat), actionId)),
    view: (state, seat) => (big(state) ? tisch.view(state, seat) : duo.view(state, ix(state, seat), seat)),
    foul(state, seat) { if (big(state)) tisch.foul(state, seat); else duo.foul(state, ix(state, seat)); },
    result: (state) => (big(state) ? tisch : duo).result(state),
    determinize: (state, seat, rng) => (big(state) ? tisch.determinize(state, seat, rng) : duo.determinize(state, ix(state, seat), rng)),
  };
};
