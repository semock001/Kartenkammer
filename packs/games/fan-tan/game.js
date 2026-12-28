/*
 * Fan Tan (Sieben legen): Vier Reihen wachsen in der Mitte von einer Startkarte aus, wer zuerst keine Karten mehr hat, gewinnt.
 *
 * state.laid[farbe] sind die gelegten Werte einer Reihe, state.start ist der Wert, mit dem jede Reihe beginnt (null, solange
 * der Erste ihn noch bestimmen darf). fits(state) nennt alle Karten, die gerade passen, egal wer sie hat.
 * state.none[sitz] sind Karten, die ein Sitz nicht haben kann, weil er damit nicht gelegt, sondern gepasst hat.
 * state.known sind Karten, von denen andere wissen, wo sie stecken: { card, seat, by } (by null: alle wissen es).
 */
export default (kit) => {
  const { suit, rank, show, SUIT_NAMES, cardName } = kit;
  const SUITS = ['S', 'H', 'C', 'D'];                       // Reihenfolge am Tisch, abwechselnd schwarz und rot
  const BIG = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K']; const SMALL = ['7', '8', '9', 'T', 'J', 'Q', 'K'];
  const STARTS = { acht: '8', zehn: 'T', bube: 'J', sechs: '6' };
  const VALUE = { A: 1, T: 10, J: 10, Q: 10, K: 10, X: 20 };
  const isJoker = (card) => card[0] === 'X';
  const lower = (text) => text.toLowerCase();
  const id = (s, r) => `${s}${r}.0`;

  /* ------------------------------------------------------------ Regeln */
  function rulesOf(o) {
    const small = Number(o.blatt) === 32; const ace = o.aufbau === 'rund' ? 'tief' : o.ass || 'tief'; const base = small ? SMALL : BIG;
    const start = o.startwert === 'frei' || o.startwert === 'fuenfneun' ? null : STARTS[o.startwert] && (!small || STARTS[o.startwert] !== '6') ? STARTS[o.startwert] : small ? 'J' : '7';
    return {
      small, ace, line: ace === 'hoch' ? [...base, 'A'] : ace === 'beide' ? base : ['A', ...base], size: base.length + 1, round: o.aufbau === 'rund', single: !!o.nacheinander, lowFirst: !!o.untenzuerst && o.aufbau !== 'rund',
      start, pick: start ? null : o.startwert, first: start ? o.anfang || 'karte' : 'vorhand', startSuit: o.startfarbe || 'D', must: o.muss !== false, more: o.zug || 'eine', closed: o.farbe || 'nichts',
      joker: Number(o.joker) || 0, pass: o.passen && o.passen !== 'ueblich' ? o.passen : o.wertung === 'topf' ? 'zahlt' : 'nichts', limit: Number(o.limit) || 0, score: o.wertung || 'karten', uneven: !!o.ungleich && o.wertung === 'topf',
    };
  }
  const deckOf = (opt) => kit.buildDeck({ suits: ['C', 'S', 'H', 'D'], ranks: opt.small ? [...SMALL, 'A'] : [...BIG, 'A'], jokers: opt.joker });
  const full = (state, s) => state.laid[s].length === state.opt.size;
  const opened = (state, s) => state.laid[s].length > 0;

  /** Welche Werte passen gerade an eine Reihe? */
  function ends(state, s) {
    const { opt, start } = state; const { line } = opt; const laid = state.laid[s]; if (laid.length === opt.size) return [];
    const has = (r) => laid.includes(r); const at = line.indexOf(start);
    if (!has(start)) return opt.single && SUITS.some((x) => x !== s && opened(state, x) && !full(state, x)) ? [] : [start];
    if (opt.round) { for (let i = 1; i < line.length; i++) { const r = line[(at + i) % line.length]; if (!has(r)) return [r]; } return []; }
    let lo = at - 1; while (lo >= 0 && has(line[lo])) lo--; let hi = at + 1; while (hi < line.length && has(line[hi])) hi++;
    const lowDone = lo < 0; const highDone = hi >= line.length;
    // Tunnel: Ist eine Seite am Ende, geht es auf der anderen von außen weiter, also nach dem Ass mit dem König.
    if (opt.ace === 'tunnel') { if (lowDone && !highDone) { hi = line.length - 1; while (has(line[hi])) hi--; } else if (highDone && !lowDone) { lo = 0; while (has(line[lo])) lo++; } }
    const out = []; if (!lowDone) out.push(line[lo]); if (!highDone && !(opt.lowFirst && at > 0 && !has(line[at - 1]))) out.push(line[hi]);
    if (opt.ace === 'beide' && !has('A') && (lowDone || highDone)) out.push('A');
    return out;
  }
  function fits(state) {
    const { opt } = state;
    if (!state.start) return SUITS.flatMap((s) => (opt.pick === 'frei' ? [...(opt.small ? SMALL : BIG), 'A'] : opt.small ? ['9'] : ['5', '9']).map((r) => id(s, r)));
    if (state.must) return [state.must];
    return SUITS.flatMap((s) => ends(state, s).map((r) => id(s, r)));
  }
  const mine = (state, seat, open = fits(state)) => open.filter((c) => state.hands[seat].includes(c));
  /** Karten, die ein Joker von diesem Sitz gerade vertreten darf: alles, was passt und er nicht selbst hat. */
  const jokerFor = (state, seat, open = fits(state)) => (state.start && !state.must && state.hands[seat].some(isJoker) ? open.filter((c) => !state.hands[seat].includes(c)) : []);
  const canPlay = (state, seat) => { const open = fits(state); return mine(state, seat, open).length > 0 || jokerFor(state, seat, open).length > 0; };
  /** Haben alle der Reihe nach gepasst, muss legen, wer kann. Sonst könnte es ewig so weitergehen. */
  const mayPass = (state, seat) => !state.must && (!canPlay(state, seat) || (!state.opt.must && state.idle < active(state).length - 1));
  const active = (state) => state.hands.map((_, s) => s).filter((s) => !state.out.includes(s) && !state.thrown.includes(s));
  const before = (state, seat) => { const l = active(state); return l[(l.indexOf(seat) + l.length - 1) % l.length]; };

  /* ------------------------------------------------------------ Ablauf */
  function advance(state) {
    state.more = null; const l = active(state); if (!l.length) return; let next = state.turn;
    do next = (next + 1) % state.n; while (!l.includes(next)); state.turn = next;
  }
  function lay(state, card) { const s = suit(card); state.laid[s].push(rank(card)); if (!state.start) state.start = rank(card); state.must = null; state.known = state.known.filter((x) => x.card !== card); }
  /** Ist die Runde vorbei? Sonst kommt der Nächste dran. */
  function settle(state, ctx) {
    const l = active(state); const done = l.length < 2 || SUITS.every((s) => full(state, s)) || (state.opt.score !== 'platz' && state.out.length > 0); if (!done) return false;   // liegt alles, sind höchstens noch Joker übrig
    if (!state.out.length && l.length === 1) ctx.emit({ type: 'say', seat: l[0], sound: 'done', text: { de: 'Alle anderen sind raus!', en: 'Everyone else is out!' } });
    state.phase = 'ende'; state.turn = null; return true;
  }
  /** Eine Karte liegt. seat hat sie gelegt (oder ein Joker an ihrer Stelle). */
  function after(state, seat, card, ctx) {
    const { opt } = state; const s = suit(card); state.idle = 0; state.last = { seat, card }; let again = false;
    if (full(state, s)) { state.shut[seat] += 1; ctx.emit({ type: 'bonus', seat, sound: 'home', text: { de: `${SUIT_NAMES[s].de} ist voll!`, en: `${SUIT_NAMES[s].en} complete!` } }); if (opt.closed === 'nochmal') again = true; }
    const left = state.hands[seat].length; if (left && settle(state, ctx)) return;
    if (!left) { state.out.push(seat); ctx.emit({ type: 'say', seat, sound: 'done', text: { de: 'Fertig!', en: 'Done!' } }); if (!settle(state, ctx)) advance(state); return; }
    if (left === 1) ctx.emit({ type: 'say', seat, sound: 'last', text: { de: 'Letzte Karte!', en: 'Last card!' } });
    if (opt.more === 'ende' && !again) { const line = opt.ace === 'beide' ? ['A'] : [opt.line[0], opt.line.at(-1)]; again = !opt.round && line.includes(rank(card)); }
    if (opt.more === 'folge') again = true;
    if (again && canPlay(state, seat)) { state.more = opt.more === 'folge' ? 'darf' : 'muss'; if (state.more === 'muss' && !opt.must) state.more = 'darf'; return; }
    advance(state);
  }
  function pass(state, seat, forced, ctx) {
    const { opt } = state; state.passes[seat] += 1; state.idle += 1;
    if (forced && opt.must) { for (const c of [...fits(state), ...(state.start ? ['X1.0', 'X2.0'] : [])]) if (!state.none[seat].includes(c)) state.none[seat].push(c); }
    ctx.emit({ type: 'say', seat, sound: 'pass', text: { de: 'Passe', en: 'Pass' } });
    if (opt.limit && state.start) { state.strikes[seat] += 1; if (state.strikes[seat] > opt.limit) { throwOut(state, seat, ctx); return; } }
    if (opt.pass === 'karte') {
      const giver = before(state, seat); const hand = state.hands[giver];
      if (giver !== seat && hand.length > 1) {
        const card = ctx.rng.pick(hand); state.hands[giver] = hand.filter((c) => c !== card); state.hands[seat].push(card); state.none[seat] = []; const was = state.known.find((x) => x.card === card); state.known = state.known.filter((x) => x !== was);
        state.known.push({ card, seat, by: was && was.by === null ? null : giver }); state.got = { seat, card }; ctx.emit({ type: 'sound', name: 'draw' });
      }
    }
    advance(state);
  }
  /** Zu oft gepasst: Alle seine Karten kommen auf den Tisch, auch wenn dabei Lücken entstehen. */
  function throwOut(state, seat, ctx) {
    ctx.emit({ type: 'say', seat, sound: 'bust', text: { de: 'Ich bin raus!', en: 'I am out!' } }); const hand = state.hands[seat]; state.lost[seat] = hand.slice(); state.hands[seat] = [];
    for (const c of hand) if (!isJoker(c)) lay(state, c); state.known = state.known.filter((x) => x.seat !== seat); state.idle = 0;
    const order = active(state); state.thrown.push(seat); if (order.length > 1) advance(state); settle(state, ctx);
  }

  /* ------------------------------------------------------------ Texte */
  const sorted = (hand, opt) => { const all = opt.ace === 'beide' ? ['A', ...opt.line] : opt.line; return hand.slice().sort((a, b) => isJoker(b) - isJoker(a) || SUITS.indexOf(suit(a)) - SUITS.indexOf(suit(b)) || all.indexOf(rank(a)) - all.indexOf(rank(b))); };
  const startWord = (state) => (state.start ? cardName(id('H', state.start)) : null);
  function prompt(state, seat) {
    const { phase, turn, opt } = state;
    if (phase === 'ende') return { de: 'Runde beendet', en: 'Round over' };
    if (turn !== seat) return { de: `{s${turn}} ist dran`, en: `{s${turn}} to play` };
    if (state.must) { const n = cardName(state.must); return { de: `Du beginnst mit ${n.de}`, en: `You start with the ${n.en}` }; }
    if (!state.start) return opt.pick === 'frei' ? { de: 'Leg eine Karte: Ihr Wert beginnt jede Reihe', en: 'Play a card: its rank starts every row' } : { de: 'Leg eine 5 oder 9: Damit beginnt jede Reihe', en: 'Play a 5 or a 9: it starts every row' };
    if (!canPlay(state, seat)) return { de: 'Du kannst nicht legen und passt', en: 'You cannot play and pass' };
    if (state.more) return state.more === 'darf' ? { de: 'Noch eine Karte, oder fertig?', en: 'Another card, or done?' } : { de: 'Du darfst noch einmal legen', en: 'You get to play again' };
    return { de: 'Du bist dran: Leg eine Karte', en: 'Your turn: play a card' };
  }
  function tip(state, seat) {
    const { opt } = state; const w = startWord(state); if (!canPlay(state, seat)) return null;
    if (state.must) return { de: 'Diese Karte eröffnet das Spiel. Danach wächst die Reihe nach beiden Seiten.', en: 'This card opens the game. After that the row grows in both directions.' };
    if (!state.start) return { de: 'Nimm einen Wert, um den herum du viele Karten hast.', en: 'Choose a rank with many of your cards close to it.' };
    const open = mine(state, seat); const beyond = open.filter((c) => reach(state, seat, c) > 0);
    if (jokerFor(state, seat).length && !open.length) return { de: 'Der Joker vertritt eine Karte, die gerade passt. Wer die echte hat, muss sie legen und bekommt dafür den Joker.', en: 'The joker stands in for a card that fits right now. Whoever holds the real one must play it and takes the joker.' };
    if (open.length > 1 && beyond.length && beyond.length < open.length) return { de: 'Öffne zuerst die Reihe, in der du selbst noch weiter außen Karten hast.', en: 'First open the row in which you hold cards further out.' };
    if (open.length > 1) return { de: 'Überleg, wem die nächste Karte hilft. Was nur den anderen nützt, hältst du zurück.', en: 'Think about who gains from the next card. Hold back what only helps the others.' };
    return opt.round ? { de: `Jede Reihe geht von der ${w.de} an aufwärts und nach dem König mit dem Ass weiter.`, en: `Every row goes up from its start card, and after the king it continues with the ace.` } : { de: 'Es passt immer die nächste Karte derselben Farbe, nach oben oder nach unten.', en: 'The next card of the same suit always fits, upwards or downwards.' };
  }
  /** Wie viele eigene Karten liegen in dieser Richtung noch weiter außen? */
  function reach(state, seat, card) {
    const { line } = state.opt; const s = suit(card); const at = line.indexOf(rank(card)); const zero = line.indexOf(state.start); if (at < 0 || !state.start) return 0;
    return state.hands[seat].filter((c) => suit(c) === s && c !== card).filter((c) => { const i = line.indexOf(rank(c)); return state.opt.round ? (i - zero + line.length) % line.length > (at - zero + line.length) % line.length : at === zero || (at > zero ? i > at : i >= 0 && i < at); }).length;
  }
  /** Warum passt eine Karte noch nicht? Nennt die, auf die sie wartet. */
  function why(state, seat) {
    if (!state.start || !canPlay(state, seat)) return undefined; const open = fits(state); const out = {}; const { line } = state.opt;
    for (const c of state.hands[seat]) {
      if (open.includes(c) || isJoker(c)) continue; const s = suit(c); const next = open.filter((x) => suit(x) === s);
      if (state.must) { const n = cardName(state.must); out[c] = { de: `Die Runde beginnt mit ${n.de}`, en: `The round starts with the ${n.en}` }; continue; }
      if (!opened(state, s) && !next.length) { out[c] = { de: 'Erst muss die angefangene Farbe voll sein', en: 'The suit in progress has to be finished first' }; continue; }
      const at = line.indexOf(rank(c)); const zero = line.indexOf(state.start); const side = next.filter((x) => { const i = line.indexOf(rank(x)); return i === zero || state.opt.round || at < 0 || (i > zero) === (at > zero); }); const wait = side[0] || next[0];
      if (wait) { const n = cardName(wait); out[c] = { de: `Davor muss erst ${n.de} liegen`, en: `The ${n.en} has to come first` }; }
    }
    return out;
  }
  const copy = (state) => ({
    ...state, hands: state.hands.map((h) => h.slice()), laid: { C: state.laid.C.slice(), S: state.laid.S.slice(), H: state.laid.H.slice(), D: state.laid.D.slice() }, passes: state.passes.slice(), strikes: state.strikes.slice(), shut: state.shut.slice(), lost: state.lost.slice(),
    out: state.out.slice(), thrown: state.thrown.slice(), none: state.none.map((x) => x.slice()), known: state.known.slice(),
  });

  /* ------------------------------------------------------------ Abrechnung */
  const left = (state, s) => state.lost[s] || state.hands[s];
  const worth = (cards) => kit.sum(cards, (c) => VALUE[isJoker(c) ? 'X' : rank(c)] ?? Number(rank(c)));
  /** Reihenfolge im Ziel: erst die Fertigen, dann wer noch spielt, zuletzt die Hinausgeworfenen, der Erste davon ganz hinten. */
  const places = (state) => [...state.out, ...active(state), ...state.thrown.slice().reverse()];
  function points(state) {
    const { opt, n } = state; const order = places(state); const w = order[0]; const seats = state.hands.map((_, s) => s); const cost = seats.map((s) => (opt.pass === 'zahlt' ? state.passes[s] : 0)); let p;
    if (opt.score === 'topf') { const paid = seats.map((s) => 1 + state.extra[s] + cost[s] + (s === w ? 0 : left(state, s).length)); const pot = kit.sum(paid, (x) => x); p = seats.map((s) => (s === w ? pot : 0) - paid[s]); } else {
      p = seats.map((s) => (opt.score === 'platz' ? n - 1 - order.indexOf(s) : opt.score === 'sieg' ? (s === w ? 1 : 0) : s === w ? 0 : opt.score === 'augen' ? -worth(left(state, s)) : opt.score === 'plus' ? 0 : -left(state, s).length) - cost[s]);
      if (opt.score === 'plus') p[w] += kit.sum(seats, (s) => (s === w ? 0 : left(state, s).length));
    }
    if (opt.closed === 'bonus') p = p.map((x, s) => x + state.shut[s]); return p.map((x) => x || 0);
  }

  return {
    /* Für ai.js und Tests */
    fits, mine, jokerFor, canPlay, mayPass, active, points, places, copy, reach, rulesOf, isJoker,

    setup(ctx) {
      const opt = rulesOf(ctx.options); const n = ctx.players; const cards = kit.shuffle(deckOf(opt), ctx.rng); const hands = Array.from({ length: n }, () => []); const first = (ctx.dealer + 1) % n;
      cards.forEach((c, i) => hands[(first + i) % n].push(c)); const most = Math.max(...hands.map((h) => h.length)); const zero = () => new Array(n).fill(0);
      const state = {
        phase: 'play', n, opt, dealer: ctx.dealer, hands, laid: { C: [], S: [], H: [], D: [] }, start: opt.start, must: null, turn: first, more: null, idle: 0, last: null, got: null,
        passes: zero(), strikes: zero(), shut: zero(), extra: hands.map((h) => (opt.uneven && h.length < most ? 1 : 0)), lost: new Array(n).fill(null), out: [], thrown: [], none: hands.map(() => []), known: [],
      };
      ctx.emit({ type: 'deal' }); const card = opt.start ? id(opt.startSuit, opt.start) : null; const holder = card ? hands.findIndex((h) => h.includes(card)) : -1;
      if (opt.first === 'karte') { state.turn = holder; state.must = card; }
      if (opt.first === 'alle') { for (const s of opt.single ? [opt.startSuit] : SUITS) { const c = id(s, opt.start); const o = hands.findIndex((h) => h.includes(c)); hands[o].splice(hands[o].indexOf(c), 1); lay(state, c); } state.turn = holder; }
      return state;
    },

    turn: (state) => state.turn,
    /** Wer nichts legen kann, passt von selbst. */
    auto: (state) => (state.phase === 'play' && !canPlay(state, state.turn) ? { id: 'passt', delay: 750 } : null),

    legal(state, seat) {
      if (state.phase === 'ende' || seat !== state.turn) return []; const open = fits(state); const out = mine(state, seat, open).map((card) => ({ id: `leg:${card}`, card }));
      const joker = state.hands[seat].find(isJoker); for (const c of jokerFor(state, seat, open)) out.push({ id: `joker:${c}`, card: joker, label: cardName(c), icon: suit(c), group: { de: 'Der Joker vertritt', en: 'The joker stands in for' }, hidden: true });
      if (!out.length) return out;
      if (state.more === 'darf') out.push({ id: 'fertig', label: { de: 'Fertig', en: 'Done' }, tone: 'blue' }); else if (!state.more && mayPass(state, seat)) out.push({ id: 'passen', label: { de: 'Passen', en: 'Pass' }, tone: 'muted' });
      return out;
    },
    /** Ohne Spielhilfe steht der Knopf zum Passen immer da, auch wenn man legen könnte. */
    tempting(state, seat) {
      if (state.phase === 'ende' || seat !== state.turn || state.more || state.must || !canPlay(state, seat) || mayPass(state, seat)) return [];
      return [{ id: 'passen', label: { de: 'Passen', en: 'Pass' }, tone: 'muted', why: { de: 'Wer legen kann, muss auch legen', en: 'If you can play, you must' } }];
    },

    apply(state, seat, actionId, ctx) {
      const [verb, card] = actionId.split(':'); state.got = null;
      if (verb === 'passt') { pass(state, state.turn, true, ctx); return; }
      if (verb === 'passen') { pass(state, seat, false, ctx); return; }
      if (verb === 'fertig') { advance(state); return; }
      if (verb === 'joker') {
        const joker = state.hands[seat].find(isJoker); const owner = state.hands.findIndex((h) => h.includes(card)); state.hands[seat] = state.hands[seat].filter((c) => c !== joker); state.hands[owner] = [...state.hands[owner].filter((c) => c !== card), joker];
        state.none[owner] = state.none[owner].filter((c) => c !== joker); state.known = [...state.known.filter((x) => x.card !== joker), { card: joker, seat: owner, by: null }]; const n = cardName(card);
        ctx.emit({ type: 'say', seat, sound: 'swap', text: { de: `Joker für ${n.de}!`, en: `Joker for the ${n.en}!` } }); lay(state, card); after(state, seat, card, ctx); return;
      }
      state.hands[seat] = state.hands[seat].filter((c) => c !== card); lay(state, card); after(state, seat, card, ctx);
    },

    explain(state, seat, actionId) {
      const [verb, card] = actionId.split(':');
      if (verb === 'passen') return { de: 'so hältst du eine Karte zurück, auf die andere warten', en: 'this holds back a card others are waiting for' };
      if (verb === 'fertig') return { de: 'was du jetzt nicht öffnest, blockiert die anderen', en: 'what you leave closed blocks the others' };
      if (verb === 'joker') return { de: 'damit wirst du den Joker los und öffnest die Reihe', en: 'this gets rid of the joker and opens the row' };
      if (mine(state, seat).length === 1) return { de: 'es ist deine einzige Karte, die passt', en: 'it is your only card that fits' };
      if (!state.start) { const near = state.hands[seat].filter((c) => suit(c) === suit(card)).length; return { de: `von dieser Farbe hast du ${near} Karten`, en: `you hold ${near} cards of this suit` }; }
      const n = reach(state, seat, card); if (n) return n === 1 ? { de: 'dahinter wartet noch eine eigene Karte', en: 'one more card of yours is waiting behind it' } : { de: `dahinter warten noch ${n} eigene Karten`, en: `${n} more cards of yours are waiting behind it` };
      const { line } = state.opt; return line[0] === rank(card) || line.at(-1) === rank(card) || rank(card) === 'A' ? { de: 'das ist das Ende der Reihe und hilft niemandem weiter', en: 'this ends the row and helps nobody else' } : { de: 'sie hilft den anderen am wenigsten', en: 'it helps the others the least' };
    },

    view(state, seat) {
      const { phase, opt, n } = state; const over = phase === 'ende'; const me = seat >= 0 && state.turn === seat && !over; const pays = opt.pass === 'zahlt' || opt.score === 'topf';
      const zones = state.hands.map((h, s) => ({ id: `hand${s}`, kind: 'hand', owner: s, cards: s === seat || over ? sorted(h, opt).map((c) => show(c, state.got && s === seat && state.got.seat === seat && state.got.card === c ? { mark: { de: 'neu', en: 'new' }, tone: 'green' } : {})) : kit.hide(h.length, `h${s}-`) }));
      // Jede Farbe hat ihre Reihe mit festen Plätzen. In der Runde steht die Startkarte links, sonst liegt das Ass unten oder oben.
      const zero = Math.max(0, opt.line.indexOf(state.start)); const slot = (s, r, i) => {
        if (opt.round) return state.start ? (opt.line.indexOf(r) - zero + opt.size) % opt.size : 0;
        if (opt.ace !== 'beide') return opt.line.indexOf(r); if (r !== 'A') return opt.line.indexOf(r) + 1; const low = state.laid[s].slice(0, i); return opt.line.slice(0, zero).every((x) => low.includes(x)) ? 0 : opt.line.length + 1;
      };
      SUITS.forEach((s, i) => zones.push({ id: `reihe${s}`, kind: 'row', line: i, step: 0.56, room: opt.size + (opt.ace === 'beide' ? 1 : 0), label: SUIT_NAMES[s], cards: state.laid[s].map((r, k) => show(id(s, r), { slot: slot(s, r, k), ...(state.last && state.last.card === id(s, r) ? { by: state.last.seat } : {}) })).sort((a, b) => a.slot - b.slot) }));
      const seats = state.hands.map((h, s) => {
        const badges = []; const place = state.out.indexOf(s);
        if (place >= 0) badges.push({ text: opt.score === 'platz' ? { de: `${place + 1}. Platz`, en: `Place ${place + 1}` } : { de: 'Fertig', en: 'Done' }, tone: 'gold' }); if (state.thrown.includes(s)) badges.push({ text: { de: 'Raus', en: 'Out' }, tone: 'red' });
        else if (opt.limit && state.strikes[s] && !over) badges.push({ text: { de: `${state.strikes[s]} von ${opt.limit} gepasst`, en: `Passed ${state.strikes[s]} of ${opt.limit}` }, tone: state.strikes[s] >= opt.limit ? 'red' : 'muted' }); else if (pays && state.passes[s] && !over) badges.push({ text: { de: `${state.passes[s]}× gepasst`, en: `Passed ${state.passes[s]}×` }, tone: 'muted' });
        return { cards: h.length, badges };
      });
      const facts = []; if (state.start && (state.start !== (opt.small ? 'J' : '7') || opt.small)) facts.push({ label: { de: 'Jede Reihe beginnt mit', en: 'Every row starts with' }, value: startWord(state).de === '10' ? '10' : kit.RANK_NAMES[state.start] });
      const reasons = me && !this.auto(state) ? why(state, seat) : undefined;
      return {
        phase, prompt: prompt(state, seat), tip: me && !this.auto(state) ? tip(state, seat) : null, seats, zones, facts, counts: true,
        ...(opt.score === 'topf' && !over ? { pot: n + kit.sum(state.extra, (x) => x) + (opt.pass === 'zahlt' ? kit.sum(state.passes, (x) => x) : 0) } : {}), ...(reasons && Object.keys(reasons).length ? { why: reasons } : {}),
        ...(seat >= 0 && !over && !active(state).includes(seat) ? { idle: true } : {}),
      };
    },

    result(state) {
      if (state.phase !== 'ende') return null; const { opt, n } = state; const order = places(state); const w = order[0]; const p = points(state); const lines = []; const cards = (k) => ({ de: `${k} ${k === 1 ? 'Karte' : 'Karten'}`, en: `${k} ${k === 1 ? 'card' : 'cards'}` });
      order.forEach((s, i) => {
        const k = left(state, s).length; const extra = opt.pass === 'zahlt' && state.passes[s] ? { de: `, ${state.passes[s]}× gepasst`, en: `, passed ${state.passes[s]}×` } : { de: '', en: '' }; const more = opt.closed === 'bonus' && state.shut[s] ? { de: `, ${state.shut[s]} volle ${state.shut[s] === 1 ? 'Farbe' : 'Farben'}`, en: `, ${state.shut[s]} full ${state.shut[s] === 1 ? 'suit' : 'suits'}` } : { de: '', en: '' };
        const what = opt.score === 'platz' ? { de: `${i + 1}. Platz`, en: `place ${i + 1}` } : k ? (state.thrown.includes(s) ? { de: `hinausgeworfen mit ${k}`, en: `thrown out with ${k}` } : opt.score === 'augen' ? { de: `${cards(k).de}, ${worth(left(state, s))} Augen`, en: `${cards(k).en} worth ${worth(left(state, s))}` } : cards(k)) : { de: 'fertig', en: 'done' };
        lines.push({ label: { de: `{s${s}}: ${what.de}${extra.de}${more.de}`, en: `{s${s}}: ${what.en}${extra.en}${more.en}` }, value: p[s] > 0 ? `+${p[s]}` : String(p[s]).replace('-', '−') });
      });
      const notes = []; if (opt.score === 'topf') notes.push({ de: `Im Topf waren die Einsätze, jedes Passen und eine Münze für jede übrige Karte. Alles geht an den Sieger.`, en: 'The pot held the antes, every pass and one coin for each card left over. The winner takes it all.' });
      const rest = state.hands.map((_, s) => s).filter((s) => s !== w); const feats = state.hands.map((_, s) => [state.shut[s] > 0 && 'voll', state.shut[s] > 1 && 'zwei', s === w && state.out[0] === w && state.passes[s] > 1 && 'geduld', s === w && state.out[0] === w && !state.passes[s] && 'glatt', s === w && state.out[0] === w && opt.score !== 'platz' && rest.every((x) => left(state, x).length >= 4) && 'weit'].filter(Boolean));
      return { points: p, winners: [w], title: state.out.length ? { de: `Zuerst fertig: {s${w}}`, en: `Finished first: {s${w}}` } : { de: `Als Letzter übrig: {s${w}}`, en: `Last one standing: {s${w}}` }, lines, notes, ...(feats.some((f) => f.length) ? { feats } : {}) };
    },

    /** Fremde Karten neu verteilen. Wer passen musste, hatte nichts Passendes, und getauschte Joker bleiben, wo sie sind. */
    determinize(state, seat, rng) {
      const s = copy(state); if (seat < 0 || s.phase === 'ende') return s; const others = s.hands.map((_, i) => i).filter((i) => i !== seat); const size = s.hands.map((h) => h.length);
      const fixed = new Map(); for (const x of s.known) if (x.seat !== seat && (x.by === null || x.by === seat) && s.hands[x.seat].includes(x.card)) fixed.set(x.card, x.seat);
      const pool = kit.shuffle(others.flatMap((o) => s.hands[o]).filter((c) => !fixed.has(c)), rng); const hands = s.hands.map((h, i) => (i === seat ? h : [])); for (const [c, o] of fixed) hands[o].push(c);
      for (const o of others) while (hands[o].length < size[o]) hands[o].push(pool.pop());
      // Erst irgendwie verteilen, dann tauschen, bis niemand mehr hat, was er nicht haben kann.
      const bad = (o, c) => s.none[o].includes(c) && !fixed.has(c);
      for (let round = 0; round < 60; round++) {
        let wrong = 0;
        for (const o of others) for (let k = 0; k < hands[o].length; k++) {
          const c = hands[o][k]; if (!bad(o, c)) continue; wrong++;
          const spots = []; for (const q of others) if (q !== o && !bad(q, c)) hands[q].forEach((d, j) => { if (!fixed.has(d) && !bad(o, d)) spots.push([q, j]); }); if (!spots.length) continue;
          const [q, j] = spots[Math.floor(rng() * spots.length)]; hands[o][k] = hands[q][j]; hands[q][j] = c;
        }
        if (!wrong) break;
      }
      s.hands = hands; return s;
    },
  };
};
