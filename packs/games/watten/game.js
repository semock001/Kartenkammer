/*
 * Watten: bayerisch, ohne Kritische, Tiroler und Südtiroler Art, zu zweit, zu dritt und zu viert.
 *
 * state.phase:  nennen   → Schlag und Trumpffarbe werden genannt (state.names, der Reihe nach)
 *               schoener → der Geber sagt, ob neu gegeben wird
 *               play     → state.turn legt eine Karte, vorher darf erhöht werden
 *               antwort  → state.ask.seat sagt, ob seine Seite mitgeht
 *               ende
 *
 * Seiten: Zu viert spielen 0 und 2 gegen 1 und 3, zu dritt spielt Vorhand (Seite 0) allein gegen beide.
 * state.talk ist alles Gesprochene, state.log alles Gelegte. Beides ist öffentlich, die KI liest daraus.
 * state.none[sitz] sagt, was ein Sitz nachweislich nicht hat, weil er etwas anderes zugegeben hat:
 * 'T' gar keinen Trumpf und keinen Kritischen, 't' höchstens einen, den er zurückhalten durfte, sonst eine Farbe.
 */
export default (kit) => {
  const { suit, rank, show, SUITS, SUIT_NAMES, cardName } = kit;
  const RANKS = ['7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
  const PLAIN = { 6: 0, 7: 1, 8: 2, 9: 3, T: 4, J: 5, Q: 6, K: 7, A: 8 };
  const CRITICAL = { 'HK.0': { name: 'Maxi', power: 63 }, 'D7.0': { name: 'Belli', power: 62 }, 'C7.0': { name: 'Spitz', power: 61 } };
  const WELI = 'D6.0';
  const SIZE = 5;
  const BASE = 2;                    // so viel zählt eine Runde ohne Erhöhen
  const SCHLAG = { 7: { de: 'Siebener', en: 'Sevens' }, 8: { de: 'Achter', en: 'Eights' }, 9: { de: 'Neuner', en: 'Nines' }, T: { de: 'Zehner', en: 'Tens' }, J: { de: 'Bube', en: 'Jacks' }, Q: { de: 'Dame', en: 'Queens' }, K: { de: 'König', en: 'Kings' }, A: { de: 'Ass', en: 'Aces' } };
  const NUMBERS = { de: ['', 'Eins', 'Zwei', 'Drei', 'Vier', 'Fünf', 'Sechs', 'Sieben', 'Acht', 'Neun', 'Zehn', 'Elf', 'Zwölf'], en: ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'] };
  const number = (n) => ({ de: NUMBERS.de[n] || String(n), en: NUMBERS.en[n] || String(n) });
  const points = (n) => ({ de: `${n} ${n === 1 ? 'Punkt' : 'Punkte'}`, en: `${n} ${n === 1 ? 'point' : 'points'}` });
  const lower = (text) => text.toLowerCase();
  const SIGNS = {
    hab: { label: { de: 'Hab was', en: 'Got something' }, say: { de: 'Hab was!', en: 'Got something!' } },
    du: { label: { de: 'Stich du', en: 'You take it' }, say: { de: 'Stich du!', en: 'You take it!' } },
    nix: { label: { de: 'Hab nix', en: 'Got nothing' }, say: { de: 'Hab nix.', en: 'Got nothing.' } },
  };

  /* ---------------------------------------------------------------- */
  /* Regeln der gewählten Spielart                                      */
  /* ---------------------------------------------------------------- */
  function rulesOf(o, n) {
    const art = o.spielart || 'bayern'; const own = (id, usual) => (o[id] && o[id] !== 'ueblich' ? o[id] : usual);
    return {
      art, krit: art === 'bayern', guter: own('guter', art === 'suedtirol' ? 'mit' : 'ohne') === 'mit', weli: own('weli', art === 'tirol' ? 'zweit' : art === 'suedtirol' ? 'trumpf' : 'kein'),
      zugeben: own('zugeben', art === 'suedtirol' ? 'trumpf' : 'hauptschlag'), ansage: o.ansage || 'laut', blind: o.ansage === 'blind' && n === 4, nennt: n === 3 ? 'vorhand' : o.nennt || 'geteilt',
      schoener: !!o.schoener, abheben: !!o.abheben && art === 'bayern', signale: o.signale !== false, erhoehen: o.erhoehen || 'zug', grenze: Number(o.grenze) || 0, antwort: o.antwort || 'gemeinsam', gespannt: o.gespannt || 'sperre',
      aufdecken: !!o.aufdecken, serie: Number(o.serie) || 1,
    };
  }

  /* ---------------------------------------------------------------- */
  /* Karten                                                            */
  /* ---------------------------------------------------------------- */
  const deckOf = (opt) => [...kit.buildDeck({ suits: SUITS, ranks: RANKS }), ...(opt.weli === 'kein' ? [] : [WELI])];
  const isCritical = (state, card) => state.opt.krit && !!CRITICAL[card];
  /** Der Rechte: der Schlag in der Trumpffarbe. */
  const chief = (state) => (state.schlag && state.farbe ? `${state.farbe}${state.schlag}.0` : null);
  /** Der Gute: in der Trumpffarbe eine Stufe über dem Rechten, über dem Ass kommt wieder die Sieben. */
  const guterOf = (state) => (state.opt.guter && state.schlag && state.farbe ? `${state.farbe}${RANKS[(RANKS.indexOf(state.schlag) + 1) % 8]}.0` : null);

  /**
   * Stärke einer Karte. Ab 20 sticht sie jede einfache Farbe, darunter gilt nur die ausgespielte Farbe.
   * 61 bis 63 Kritische · 50 der Gute · 49 der Rechte · 48 Weli als Zweithöchster · 40 die anderen Schläge · 20 bis 28 Trumpffarbe
   */
  function power(state, card) {
    if (isCritical(state, card)) return CRITICAL[card].power;
    if (card === guterOf(state)) return 50;
    const trump = suit(card) === state.farbe; const struck = rank(card) === state.schlag;
    if (trump && struck) return 49;
    if (card === WELI && state.opt.weli !== 'schellen' && state.farbe) return state.opt.weli === 'zweit' ? 48 : 20;
    if (struck) return 40;
    return (trump ? 20 : 0) + PLAIN[rank(card)];
  }
  /** Zählt beim Zugeben als Trumpf: Trumpffarbe, Weli und Kritische. Die anderen Schläge nicht. */
  const isTrump = (state, card) => suit(card) === state.farbe || isCritical(state, card) || (card === WELI && state.opt.weli !== 'schellen');
  const mayKeep = (state, card) => isCritical(state, card) || card === chief(state) || card === guterOf(state);
  function winnerOf(state, trick) {
    const lead = suit(trick[0].card); const strength = (card) => { const p = power(state, card); return p >= 20 ? p : suit(card) === lead ? p : -1; };
    return trick[kit.trickWinner(trick.map((x) => x.card), strength)].seat;
  }

  /**
   * Was muss zugegeben werden? null heißt freie Wahl. need: 'T' Trumpf oder Kritischer, 't' Trumpf, hohe darf man zurückhalten,
   * sonst die Farbe, die zu bedienen ist (Stechen geht immer).
   */
  function demand(state) {
    const { opt, trick } = state; if (!trick.length || opt.blind || opt.zugeben === 'nie') return null;
    const lead = trick[0].card; const first = state.won.length === 0;
    if (opt.zugeben === 'hauptschlag') return lead === chief(state) ? 'T' : null;
    if (opt.zugeben === 'erster') return lead === chief(state) && first ? 'T' : null;
    if (isTrump(state, lead)) return 't';
    if (opt.zugeben !== 'farbe') return null;
    return power(state, lead) >= 20 ? 't' : suit(lead);
  }
  function playable(state, seat) {
    const hand = state.hands[seat]; const need = demand(state); if (!need) return hand;
    if (need === 'T' || need === 't') {
      const own = hand.filter((c) => isTrump(state, c)); if (need === 't' && own.every((c) => mayKeep(state, c))) return hand;
      return own.length ? own : hand;
    }
    return hand.some((c) => suit(c) === need && power(state, c) < 20) ? hand.filter((c) => suit(c) === need || power(state, c) >= 20) : hand;
  }
  /** Was verrät eine Karte, die nicht dem Verlangten entspricht? */
  function learn(state, seat, card) {
    const need = demand(state); if (!need) return;
    const other = need === 'T' || need === 't' ? !isTrump(state, card) : suit(card) !== need && power(state, card) < 20;
    if (other && !state.none[seat].includes(need)) state.none[seat].push(need);
  }
  /** Kann seat nach allem Bekannten diese Karte haben? */
  const possible = (state, seat, card) => state.none[seat].every((x) => (x === 'T' ? !isTrump(state, card) : x === 't' ? !isTrump(state, card) || mayKeep(state, card) : suit(card) !== x || power(state, card) >= 20));

  /* ---------------------------------------------------------------- */
  /* Seiten                                                            */
  /* ---------------------------------------------------------------- */
  const sideOf = (state, seat) => (state.n === 3 ? (seat === state.first ? 0 : 1) : seat % 2);
  const seatsOf = (state, side) => state.hands.map((_, s) => s).filter((s) => sideOf(state, s) === side);
  const partnerOf = (state, seat) => seatsOf(state, sideOf(state, seat)).find((s) => s !== seat) ?? null;
  const list = (seats) => ({ de: seats.map((s) => `{s${s}}`).join(' und '), en: seats.map((s) => `{s${s}}`).join(' and ') });
  /** Die Gegner in der Reihenfolge, in der sie nach seat dran sind. */
  const foesAfter = (state, seat) => Array.from({ length: state.n - 1 }, (_, i) => (seat + 1 + i) % state.n).filter((s) => sideOf(state, s) !== sideOf(state, seat));
  /** Kennt der Sitz Schlag und Trumpf? Beim blinden Watten wissen es nur die zwei, die sie bestimmen. */
  const knows = (state, seat) => !state.opt.blind || state.phase === 'ende' || state.names.some((x) => x.seat === seat);

  /* ---------------------------------------------------------------- */
  /* Erhöhen                                                           */
  /* ---------------------------------------------------------------- */
  /** Gespannt: Ein einfacher Sieg genügt zum Spielgewinn. */
  const tense = (state, seat) => !!state.goal && state.sum[seat] >= state.goal - BASE;
  const fixedAt3 = (state) => (state.opt.gespannt === 'drei' || state.opt.gespannt === 'wahl') && state.hands.some((_, s) => tense(state, s));
  const barred = (state, seat) => state.opt.gespannt === 'sperre' && tense(state, seat);
  function mayRaise(state, seat, value = state.value, last = state.last) {
    const { opt } = state; if (opt.erhoehen === 'nie' || sideOf(state, seat) === last || fixedAt3(state) || barred(state, seat)) return false;
    return (!opt.grenze || value < opt.grenze) && (!state.goal || value < state.goal);
  }
  /** by erhöht: Zuerst antwortet der Gegner, der als Nächster sitzt. */
  function ask(state, by, value) { state.phase = 'antwort'; state.ask = { by, value, seat: foesAfter(state, by)[0], soft: null, forced: false }; }

  function finish(state, side, why, pay = state.value) { state.end = { side, why, pay }; state.phase = 'ende'; state.turn = null; state.ask = null; }

  /* ---------------------------------------------------------------- */
  /* Ablauf                                                            */
  /* ---------------------------------------------------------------- */
  function deal(state, ctx) {
    const cards = kit.shuffle(deckOf(state.opt), ctx.rng); const { n, first } = state; const hands = Array.from({ length: n }, () => []);
    // Beim Abheben liegt die unterste Karte offen. Kritische darf der Abhebende behalten, sie zählen zu seinen fünf.
    const cutter = (state.dealer + n - 1) % n; state.cut = [];
    if (state.opt.abheben) while (isCritical(state, cards.at(-1))) { const card = cards.pop(); state.cut.push(card); hands[cutter].push(card); }
    for (const upTo of [3, SIZE]) for (let i = 0; i < n; i++) { const h = hands[(first + i) % n]; while (h.length < upTo) h.push(cards.shift()); }
    state.hands = hands; state.stock = cards; state.schlag = null; state.farbe = null; state.shown = { schlag: null, farbe: null }; state.phase = 'nennen'; state.turn = state.names[0].seat;
    ctx.emit({ type: 'deal' });
    if (state.cut.length) ctx.emit({ type: 'say', seat: cutter, sound: 'take', text: { de: 'Beim Abheben erwischt!', en: 'Got it at the cut!' } });
  }
  const naming = (state) => (state.phase === 'nennen' ? state.names.find((x) => !state[x.what]) : null);

  function startPlay(state) {
    state.phase = 'play'; state.turn = state.first; if (!fixedAt3(state)) return;
    state.value = 3; const close = [0, 1].filter((side) => seatsOf(state, side).some((s) => tense(state, s)));
    if (state.opt.gespannt !== 'wahl' || close.length !== 1) return;
    const seat = [0, 1, 2, 3].slice(0, state.n).map((i) => (state.first + i) % state.n).find((s) => sideOf(state, s) === close[0]);
    state.value = BASE; state.phase = 'antwort'; state.ask = { by: null, value: 3, seat, soft: null, forced: true };
  }

  function collect(state, ctx) {
    const winner = winnerOf(state, state.trick); const side = sideOf(state, winner);
    state.tricks[winner] += 1; state.won.push(winner); state.trick = []; state.turn = winner; ctx.emit({ type: 'trick', seat: winner, value: 0 });
    const n = seatsOf(state, side).reduce((x, s) => x + state.tricks[s], 0); if (n >= 3) finish(state, side, 'stiche');
  }

  /* ---------------------------------------------------------------- */
  /* Texte                                                             */
  /* ---------------------------------------------------------------- */
  const ours = (state, seat) => (seat >= 0 ? seatsOf(state, sideOf(state, seat)).length : 1);
  function prompt(state, seat) {
    const { phase, turn, trick } = state;
    if (phase === 'ende') return { de: 'Runde beendet', en: 'Round over' };
    if (phase === 'schoener') return seat === state.dealer ? { de: `{s${state.first}} hätte gern neue Karten. Du auch?`, en: `{s${state.first}} would like new cards. Would you?` } : { de: `{s${state.dealer}} überlegt, ob neu gegeben wird`, en: `{s${state.dealer}} decides about a new deal` };
    if (phase === 'nennen') {
      const { what, seat: who } = naming(state); const pick = state.opt.ansage !== 'laut';
      if (who !== seat) return what === 'schlag' ? { de: `{s${who}} bestimmt den Schlag`, en: `{s${who}} picks the trump rank` } : { de: `{s${who}} bestimmt die Trumpffarbe`, en: `{s${who}} picks the trump suit` };
      if (what === 'schlag') return pick ? { de: 'Zeig eine Karte: Ihr Wert wird Schlag', en: 'Show a card: its rank becomes the Schlag' } : { de: 'Welcher Wert wird Schlag?', en: 'Which rank becomes the Schlag?' };
      return pick ? { de: 'Zeig eine Karte: Ihre Farbe wird Trumpf', en: 'Show a card: its suit becomes trumps' } : { de: 'Welche Farbe ist Trumpf?', en: 'Which suit is trumps?' };
    }
    if (phase === 'antwort') {
      const { ask: a } = state; const plural = ours(state, a.seat) > 1;
      if (a.seat !== seat) return a.forced ? { de: `Gespannt: {s${a.seat}} überlegt, ob gespielt wird`, en: `Close to winning: {s${a.seat}} decides whether to play` } : { de: `Es geht um ${a.value}: {s${a.seat}} überlegt`, en: `It is about ${a.value}: {s${a.seat}} is thinking` };
      if (a.forced) return { de: `${plural ? 'Ihr seid' : 'Du bist'} gespannt. Spielen um 3 oder 2 hergeben?`, en: `${plural ? 'Your side is' : 'You are'} close to winning. Play for 3 or give away 2?` };
      if (a.soft !== null) return { de: `{s${a.soft}} würde aufgeben. Gehst du mit auf ${a.value}?`, en: `{s${a.soft}} would give up. Will you go along to ${a.value}?` };
      return { de: `{s${a.by}} sagt ${number(a.value).de}! ${plural ? 'Geht ihr' : 'Gehst du'} mit?`, en: `{s${a.by}} says ${lower(number(a.value).en)}! Do you go along?` };
    }
    if (trick.length === state.n) {
      if (seat >= 0 && !knows(state, seat)) return { de: 'Wer bekommt den Stich?', en: 'Who gets the trick?' };
      const w = winnerOf(state, trick); return w === seat ? { de: 'Dein Stich!', en: 'Your trick!' } : { de: `Stich für {s${w}}`, en: `{s${w}} takes the trick` };
    }
    if (turn !== seat) return { de: `{s${turn}} ist dran`, en: `{s${turn}} to play` };
    if (!trick.length) return { de: 'Du spielst aus', en: 'You lead' };
    const may = playable(state, seat); const need = demand(state);
    if (may.length === state.hands[seat].length) return { de: 'Du bist dran: Leg eine beliebige Karte', en: 'Your turn: play any card' };
    if (need === 'T' || need === 't') return state.opt.krit ? { de: 'Du bist dran: Trumpf oder Kritisch!', en: 'Your turn: a trump or a critical card!' } : { de: 'Du bist dran: Trumpf zugeben!', en: 'Your turn: play a trump!' };
    return { de: `Du bist dran: ${SUIT_NAMES[need].de} bedienen oder stechen`, en: `Your turn: follow ${lower(SUIT_NAMES[need].en)} or trump` };
  }

  /** Alle Karten, die mehr als einfache Farbe sind, von oben nach unten. Gleich starke teilen sich den Platz. */
  function ladder(state) {
    const all = deckOf(state.opt).filter((c) => power(state, c) >= 20).sort((a, b) => power(state, b) - power(state, a)); const place = {}; let at = 0; let before = null;
    for (const c of all) { const p = power(state, c); if (p !== before) at += 1; before = p; place[c] = at; }
    return place;
  }
  /** Wie heißt die Karte in diesem Spiel? */
  function role(state, card) {
    if (isCritical(state, card)) return { de: `der ${CRITICAL[card].name}`, en: `the ${CRITICAL[card].name}` };
    if (card === guterOf(state)) return { de: 'der Gute', en: 'the Guter' };
    if (card === chief(state)) return { de: 'der Rechte', en: 'the Rechter' };
    if (card === WELI) return { de: 'der Weli', en: 'the Weli' };
    return rank(card) === state.schlag ? { de: 'ein Schlag', en: 'a Schlag' } : suit(card) === state.farbe ? { de: 'ein Trumpf', en: 'a trump' } : { de: 'eine einfache Karte', en: 'a plain card' };
  }

  /** Einsteigerhilfe: ein Satz zur Lage. */
  function tip(state, seat) {
    const { phase, trick } = state; const hand = state.hands[seat];
    if (phase === 'schoener') return { de: 'Sagst du ja, werden alle Karten neu gegeben. Mit einem guten Blatt sagst du nein.', en: 'If you say yes, all cards are dealt again. With a good hand you say no.' };
    if (phase === 'nennen') {
      const { what } = naming(state);
      if (what === 'schlag') {
        const twice = RANKS.filter((r) => hand.filter((c) => rank(c) === r).length > 1);
        return twice.length ? { de: `Alle Karten dieses Werts werden Trumpf. ${SCHLAG[twice.at(-1)].de} hast du mehrfach, das ist stark.`, en: `All cards of this rank become trumps. You hold more than one of the ${lower(SCHLAG[twice.at(-1)].en)}, that is strong.` } : { de: 'Alle vier Karten dieses Werts werden Trumpf. Nimm einen, den du selbst hast.', en: 'All four cards of this rank become trumps. Pick one that you hold yourself.' };
      }
      const own = hand.find((c) => rank(c) === state.schlag && !isCritical(state, c));
      return own ? { de: `${SUIT_NAMES[suit(own)].de} macht deinen Schlag zum Rechten. Nur ${state.opt.krit ? 'die drei Kritischen sind' : state.opt.guter ? 'der Gute ist' : 'nichts ist'} höher.`, en: `${SUIT_NAMES[suit(own)].en} turn your Schlag into the Rechter. Only ${state.opt.krit ? 'the three critical cards are' : state.opt.guter ? 'the Guter is' : 'nothing is'} higher.` } : { de: 'Nimm die Farbe, von der du die meisten oder höchsten Karten hast.', en: 'Take the suit in which you hold the most or the highest cards.' };
    }
    if (phase === 'antwort') { const { ask: a } = state; return { de: `Gehst du mit, geht es um ${points(a.value).de}. Gibst du auf, bekommen die anderen ${a.value - 1}. Aufgeben lohnt sich nur ohne echte Hoffnung.`, en: `If you go along, ${points(a.value).en} are at stake. If you give up, the others get ${a.value - 1}. Give up only when there is no real hope.` }; }
    if (!knows(state, seat)) return { de: 'Schlag und Trumpf kennst du nicht. Achte darauf, welche Karten die Stiche gewinnen.', en: 'You do not know rank and suit of trumps. Watch which cards win the tricks.' };
    if (!trick.length) return state.won.length ? { de: 'Wer zuerst drei Stiche hat, gewinnt die Runde. Die kleinen Zahlen zeigen den Rang deiner Trümpfe, 1 ist ganz oben.', en: 'The first side with three tricks wins the round. The small numbers rank your trumps, 1 is the highest.' } : { de: 'Die kleinen Zahlen zeigen den Rang deiner Trümpfe, 1 ist ganz oben. Karten ohne Zahl stechen nur in ihrer eigenen Farbe.', en: 'The small numbers rank your trumps, 1 is the highest. Cards without a number only win in their own suit.' };
    const w = winnerOf(state, trick); const mate = sideOf(state, w) === sideOf(state, seat); const last = trick.length === state.n - 1;
    if (mate) return last ? { de: 'Der Stich gehört schon eurer Seite. Wirf deine schwächste Karte ab.', en: 'Your side already has this trick. Throw away your weakest card.' } : { de: 'Im Moment liegt dein Partner vorn. Stechen musst du dann nicht.', en: 'Your partner is ahead for now. You need not beat that.' };
    const p = Math.max(...playable(state, seat).map((c) => (winnerOf(state, [...trick, { seat, card: c }]) === seat ? power(state, c) : -1)));
    if (p < 0) return { de: 'Diese Karte schlägst du nicht. Leg deine schwächste.', en: 'You cannot beat that card. Play your weakest.' };
    return last ? { de: 'Nimm den Stich mit der kleinsten Karte, die reicht.', en: 'Take the trick with the lowest card that does it.' } : { de: 'Du könntest stechen. Bei gleich starken Schlägen gewinnt der, der zuerst liegt.', en: 'You could take this trick. Between equal Schläge the first one played wins.' };
  }
  function why(state, seat) {
    const need = demand(state); const may = playable(state, seat); if (may.length === state.hands[seat].length) return undefined;
    const text = need === 'T' || need === 't' ? (state.opt.krit ? { de: `${need === 'T' ? 'Der Rechte' : 'Trumpf'} ist ausgespielt: Du musst Trumpf oder einen Kritischen zugeben. Andere Schläge zählen dafür nicht`, en: `${need === 'T' ? 'The Rechter' : 'A trump'} was led: you must play a trump or a critical card. Other Schläge do not count for this` } : { de: `${need === 'T' ? 'Der Rechte' : 'Trumpf'} ist ausgespielt: Du musst Trumpf zugeben. Andere Schläge zählen dafür nicht`, en: `${need === 'T' ? 'The Rechter' : 'A trump'} was led: you must play a trump. Other Schläge do not count for this` })
      : { de: `Du musst ${SUIT_NAMES[need].de} bedienen oder stechen`, en: `You must follow ${lower(SUIT_NAMES[need].en)} or play a trump` };
    return Object.fromEntries(state.hands[seat].filter((c) => !may.includes(c)).map((c) => [c, text]));
  }

  const sorted = (state, hand, open) => hand.slice().sort((a, b) => (open ? power(state, b) - power(state, a) : 0) * (open && Math.max(power(state, a), power(state, b)) >= 20 ? 1 : 0) || SUITS.indexOf(suit(a)) - SUITS.indexOf(suit(b)) || PLAIN[rank(b)] - PLAIN[rank(a)]);
  const copy = (state) => ({
    ...state, sum: state.sum.slice(), hands: state.hands.map((h) => h.slice()), stock: state.stock.slice(), shown: { ...state.shown }, trick: state.trick.slice(), log: state.log.slice(), won: state.won.slice(), tricks: state.tricks.slice(),
    talk: state.talk.slice(), none: state.none.map((x) => x.slice()), ask: state.ask && { ...state.ask }, end: state.end && { ...state.end },
  });
  const raiseLabel = (value) => ({ de: `${number(value).de}!`, en: `${number(value).en}!` });

  /* ---------------------------------------------------------------- */
  return {
    /* Für ai.js und Tests: Die KI rechnet mit denselben Werten. */
    power, isTrump, mayKeep, chief, guterOf, isCritical, sideOf, seatsOf, partnerOf, foesAfter, playable, demand, winnerOf, knows, tense, deckOf, mayRaise, rulesOf,

    setup(ctx) {
      const n = ctx.players; const opt = rulesOf(ctx.options, n); const first = (ctx.dealer + 1) % n; const [a, b] = opt.nennt === 'vorhand' ? [first, first] : [first, ctx.dealer];
      const state = {
        phase: 'nennen', n, opt, dealer: ctx.dealer, first, goal: ctx.goal, sum: ctx.totals.slice(), gute: ctx.carry?.gute || new Array(n).fill(0),
        names: opt.nennt === 'getauscht' ? [{ what: 'farbe', seat: a }, { what: 'schlag', seat: b }] : [{ what: 'schlag', seat: a }, { what: 'farbe', seat: b }],
        hands: [], stock: [], cut: [], schlag: null, farbe: null, shown: { schlag: null, farbe: null }, turn: first, trick: [], log: [], won: [], tricks: new Array(n).fill(0),
        value: BASE, last: null, ask: null, talk: [], none: Array.from({ length: n }, () => []), again: 0, asked: false, end: null,
      };
      deal(state, ctx); return state;
    },

    turn(state) {
      if (state.phase === 'antwort') return state.ask.seat;
      if (state.phase === 'schoener') return state.dealer;
      return state.trick.length === state.n ? null : state.turn;
    },
    auto: (state) => (state.phase === 'play' && state.trick.length === state.n ? { id: 'einsammeln', delay: 1300 } : null),

    legal(state, seat) {
      const { phase, opt } = state; if (phase === 'ende' || state.trick.length === state.n) return [];
      if (phase === 'nennen') {
        if (seat !== state.turn) return []; const { what } = naming(state); let out;
        if (opt.ansage !== 'laut') out = state.hands[seat].filter((c) => c !== WELI || what === 'farbe').map((card) => ({ id: `zeig:${card}`, card }));
        else if (what === 'schlag') out = RANKS.map((r) => ({ id: `schlag:${r}`, label: SCHLAG[r], tone: state.hands[seat].some((c) => rank(c) === r) ? 'gold' : 'muted' }));
        else out = SUITS.map((s) => ({ id: `farbe:${s}`, label: SUIT_NAMES[s], icon: s }));
        if (opt.schoener && seat === state.first && seat !== state.dealer && what === state.names[0].what && !state.asked && state.again < 2) out.push({ id: 'schoener', label: { de: 'Schönere Karten?', en: 'Better cards?' }, quiet: true });
        return out;
      }
      if (phase === 'schoener') return seat !== state.dealer ? [] : [{ id: 'ja', label: { de: 'Ja, neu geben', en: 'Yes, deal again' }, tone: 'gold' }, { id: 'nein', label: { de: 'Nein, die sind gut', en: 'No, these are fine' }, tone: 'muted' }];
      if (phase === 'antwort') {
        const { ask: a } = state; if (seat !== a.seat) return []; const mate = opt.antwort === 'gemeinsam' && a.soft === null && partnerOf(state, seat) !== null;
        const out = [
          { id: 'mit', label: a.forced ? { de: 'Spielen um 3', en: 'Play for 3' } : { de: `Mitgehen, um ${a.value}`, en: `Go along, for ${a.value}` }, tone: 'gold' },
          mate ? { id: 'eher', label: { de: 'Eher nicht', en: 'Rather not' }, tone: 'muted' } : { id: 'auf', label: { de: `Aufgeben, ${a.value - 1} hergeben`, en: `Give up, lose ${a.value - 1}` }, tone: 'muted' },
        ];
        if (!a.forced && mayRaise(state, seat, a.value, sideOf(state, a.by))) out.push({ id: 'mehr', label: raiseLabel(a.value + 1), tone: 'red' });
        return out;
      }
      const mine = seat === state.turn; const out = mine ? playable(state, seat).map((card) => ({ id: `karte:${card}`, card })) : [];
      if ((mine || opt.erhoehen === 'jederzeit') && mayRaise(state, seat)) out.push({ id: 'mehr', label: raiseLabel(state.value + 1), tone: 'red', ...(mine ? {} : { quiet: true }) });
      const mate = partnerOf(state, seat);
      if (mine && opt.signale && mate !== null && state.hands[mate].length && !state.talk.some((x) => x.seat === seat && SIGNS[x.what] && x.trick === state.won.length)) for (const id of Object.keys(SIGNS)) out.push({ id: `sag:${id}`, label: SIGNS[id].label, quiet: true });
      return out;
    },

    /** Mit den Spielhilfen „aus“ und „Foul“: Wer gespannt ist, darf nicht erhöhen, der Knopf steht aber da. */
    tempting(state, seat) {
      if (state.phase !== 'play' || seat !== state.turn || !barred(state, seat) || state.opt.erhoehen === 'nie' || state.last === sideOf(state, seat)) return [];
      return [{ id: 'mehr', label: raiseLabel(state.value + 1), tone: 'red', why: { de: 'Du bist gespannt: Zwei Punkte genügen dir schon, also darfst du nicht erhöhen', en: 'You are within two points of winning, so you may not raise' } }];
    },
    /** Falsche Karte oder gespannt erhöht: Die Runde geht an die anderen. */
    foul(state, seat) { if (state.phase !== 'ende') { finish(state, 1 - sideOf(state, seat), 'foul'); state.end.seat = seat; } },

    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(':'); const say = (text, sound) => ctx.emit({ type: 'say', seat, text, ...(sound ? { sound } : {}) });
      const talk = (what, value = state.value) => state.talk.push({ seat, what, value, trick: state.won.length, laid: state.trick.length });
      if (verb === 'einsammeln') { collect(state, ctx); return; }
      if (verb === 'schoener') { state.phase = 'schoener'; say({ de: 'Schönere?', en: 'Better cards?' }, 'swap'); return; }
      if (verb === 'nein') { state.phase = 'nennen'; state.asked = true; say({ de: 'Nein, wir spielen!', en: 'No, we play!' }, 'pass'); return; }
      if (verb === 'ja') { state.again += 1; say({ de: 'Ja, neue Karten!', en: 'Yes, new cards!' }, 'swap'); deal(state, ctx); return; }
      if (state.phase === 'nennen') {
        const { what } = naming(state); if (verb === 'zeig') { state.shown[what] = arg; state[what] = what === 'schlag' ? rank(arg) : suit(arg); } else state[what] = arg;
        if (state.opt.blind) say({ de: 'Ich zeig dir was', en: 'Look at this' }, 'announce'); else say(what === 'schlag' ? { de: `${SCHLAG[state.schlag].de}!`, en: `${SCHLAG[state.schlag].en}!` } : { de: `${SUIT_NAMES[state.farbe].de}!`, en: `${SUIT_NAMES[state.farbe].en}!` }, 'announce');
        const next = naming(state); if (next) state.turn = next.seat; else startPlay(state);
        return;
      }
      if (verb === 'sag') { talk(arg); say(SIGNS[arg].say); return; }
      if (verb === 'mehr') {
        if (state.phase === 'antwort') { state.value = state.ask.value; state.last = sideOf(state, state.ask.by); }
        talk('mehr', state.value + 1); say(raiseLabel(state.value + 1), state.value >= 3 ? 'redouble' : 'double'); ask(state, seat, state.value + 1); return;
      }
      if (verb === 'mit') {
        talk('mit', state.ask.value); state.value = state.ask.value; if (!state.ask.forced) state.last = sideOf(state, state.ask.by); state.ask = null; state.phase = 'play';
        say({ de: 'Gilt!', en: 'You are on!' }, 'bid'); return;
      }
      if (verb === 'eher') { talk('nein', state.ask.value); state.ask.soft = seat; state.ask.seat = partnerOf(state, seat); say({ de: 'Ich eher nicht', en: 'I would not' }, 'pass'); return; }
      if (verb === 'auf') { talk('nein', state.ask.value); const pay = state.ask.value - 1; say({ de: 'Gut, nehmt sie', en: 'Fine, take it' }, 'pass'); finish(state, 1 - sideOf(state, seat), 'auf', pay); state.end.seat = state.talk.findLast((x) => x.what === 'mehr')?.seat ?? null; return; }
      if (state.trick.length) learn(state, seat, arg);
      state.hands[seat] = state.hands[seat].filter((c) => c !== arg); state.trick.push({ seat, card: arg }); state.log.push({ seat, card: arg });
      if (!state.opt.blind) {
        if (isCritical(state, arg)) say({ de: `Der ${CRITICAL[arg].name}!`, en: `The ${CRITICAL[arg].name}!` }, 'announce');
        else if (arg === guterOf(state)) say({ de: 'Der Gute!', en: 'The Guter!' }, 'announce'); else if (arg === chief(state)) say({ de: 'Der Rechte!', en: 'The Rechter!' }, 'announce');
      }
      state.turn = (seat + 1) % state.n;
    },

    /** Begründet einen Tipp in einem halben Satz. */
    explain(state, seat, actionId) {
      const [verb, arg] = actionId.split(':'); const hand = state.hands[seat];
      if (verb === 'schoener') return { de: 'dieses Blatt hat wenig zu bieten', en: 'this hand has little to offer' };
      if (verb === 'ja') return { de: 'schlechter wird dein Blatt kaum', en: 'your hand can hardly get worse' };
      if (verb === 'nein') return { de: 'mit diesen Karten lässt sich etwas anfangen', en: 'you can work with these cards' };
      if (verb === 'schlag' || (verb === 'zeig' && naming(state).what === 'schlag')) { const r = verb === 'zeig' ? rank(arg) : arg; const n = hand.filter((c) => rank(c) === r).length; return n > 1 ? { de: `davon hast du ${n}, und alle werden Trumpf`, en: `you hold ${n} of them, and all become trumps` } : n ? { de: 'so hast du sicher einen Schlag', en: 'that gives you one Schlag for sure' } : { de: 'der nützt den Gegnern am wenigsten', en: 'that helps the others the least' }; }
      if (verb === 'farbe' || verb === 'zeig') { const s = verb === 'zeig' ? suit(arg) : arg; const n = hand.filter((c) => suit(c) === s).length; return state.schlag && hand.includes(`${s}${state.schlag}.0`) ? { de: 'damit hast du den Rechten', en: 'that gives you the Rechter' } : n ? { de: `davon hast du ${n}`, en: `you hold ${n} of them` } : { de: 'so bleibt den Gegnern wenig', en: 'that leaves little for the others' }; }
      if (verb === 'mit') return { de: 'aufgeben kostet sicher, und noch ist etwas drin', en: 'giving up is a sure loss, and there is still a chance' };
      if (verb === 'eher') return { de: 'allein reicht dein Blatt nicht, dein Partner weiß es vielleicht besser', en: 'your hand alone is not enough, your partner may know better' };
      if (verb === 'auf') return { de: 'mit diesen Karten kommen kaum drei Stiche zusammen', en: 'these cards will hardly make three tricks' };
      if (verb === 'mehr') return hand.some((c) => power(state, c) >= 40) ? { de: 'dein Blatt ist stark genug für mehr', en: 'your hand is strong enough for more' } : { de: 'vielleicht geben die anderen auf', en: 'the others might give up' };
      if (verb === 'sag') return { hab: { de: 'dann weiß dein Partner, dass er auf dich zählen kann', en: 'so your partner knows they can count on you' }, du: { de: 'dein Partner soll den Stich nehmen', en: 'your partner should take this trick' }, nix: { de: 'dann verlässt sich dein Partner nicht auf dich', en: 'so your partner does not rely on you' } }[arg];
      if (!knows(state, seat)) return { de: 'ohne den Trumpf zu kennen, ist das die beste Vermutung', en: 'without knowing trumps this is the best guess' };
      const p = power(state, arg); const gone = new Set([...state.log.map((x) => x.card), ...hand]); const above = deckOf(state.opt).filter((c) => !gone.has(c) && power(state, c) > p).length; const { de, en } = role(state, arg);
      if (!state.trick.length) return p >= 20 && !above ? { de: `${de} ist jetzt die höchste Karte, der Stich ist sicher`, en: `${en} is the highest card now, the trick is safe` } : p >= 40 ? { de: `${de} holt meistens den Stich`, en: `${en} usually takes the trick` } : p >= 20 ? { de: 'so müssen die anderen etwas Höheres opfern', en: 'the others have to spend something higher' } : { de: 'damit verlierst du nichts Wichtiges', en: 'you lose nothing important' };
      const now = winnerOf(state, state.trick); const mine = winnerOf(state, [...state.trick, { seat, card: arg }]) === seat;
      if (mine) return state.trick.length === state.n - 1 ? { de: 'damit gehört der Stich dir', en: 'that wins you the trick' } : { de: `${de} liegt damit vorn`, en: `${en} takes the lead` };
      return sideOf(state, now) === sideOf(state, seat) ? { de: 'dein Partner liegt vorn, spar deine guten Karten', en: 'your partner is ahead, save your good cards' } : { de: 'diesen Stich gibst du ab und behältst die besseren Karten', en: 'you let this trick go and keep the better cards' };
    },

    view(state, seat) {
      const { phase, opt, n } = state; const over = phase === 'ende'; const active = this.turn(state); const me = seat >= 0 && active === seat; const open = seat < 0 ? !opt.blind || over : knows(state, seat);
      const named = open && state.schlag && state.farbe; const place = named ? ladder(state) : {}; const visible = (s) => s === seat || (over && (state.end.why === 'stiche' || opt.aufdecken));
      const face = (c, extra) => show(c, { ...(place[c] ? { mark: String(place[c]) } : {}), ...extra });
      const zones = state.hands.map((h, s) => ({ id: `hand${s}`, kind: 'hand', owner: s, cards: visible(s) ? sorted(state, h, named).map((c) => face(c)) : kit.hide(h.length, `h${s}-`) }));
      zones.push({ id: 'stich', kind: 'trick', cards: state.trick.map((x) => face(x.card, { by: x.seat })) });
      const team = (side) => seatsOf(state, side).reduce((x, s) => x + state.tricks[s], 0); const raiser = state.talk.findLast((x) => x.what === 'mehr');
      const seats = state.hands.map((h, s) => {
        const badges = []; const named1 = state.names.filter((x) => x.seat === s && state[x.what]).map((x) => x.what);
        if (phase === 'nennen' && open && !opt.blind) for (const w of named1) badges.push(w === 'schlag' ? { text: SCHLAG[state.schlag], tone: 'gold' } : { text: SUIT_NAMES[state.farbe], icon: state.farbe, tone: 'gold' });
        if (n === 3 && s === state.first && !over) badges.push({ text: { de: 'Allein', en: 'Alone' }, tone: 'gold' });
        if (state.goal && tense(state, s) && !over) badges.push({ text: { de: 'Gespannt', en: 'Close' }, tone: 'red' });
        if (!over && raiser?.seat === s && raiser.trick === state.won.length) badges.push({ text: raiseLabel(raiser.value), tone: 'red' });
        if (!over) for (const x of state.talk) if (x.seat === s && SIGNS[x.what] && x.trick === state.won.length) badges.push({ text: SIGNS[x.what].label, tone: 'blue' });
        return { cards: h.length, tricks: state.tricks[s], badges };
      });
      const facts = []; const hidden = { de: 'geheim', en: 'secret' };
      if (state.schlag || state.farbe || opt.blind) {
        const know = (what) => open || (state.names.find((x) => x.what === what).seat === seat && !!state[what]);
        if (state.schlag || (opt.blind && !over)) facts.push({ label: { de: 'Schlag', en: 'Schlag' }, value: state.schlag && know('schlag') ? SCHLAG[state.schlag] : hidden });
        if (state.farbe || (opt.blind && !over)) facts.push({ label: { de: 'Trumpf', en: 'Trumps' }, ...(state.farbe && know('farbe') ? { value: SUIT_NAMES[state.farbe], icon: state.farbe } : { value: hidden }) });
      }
      if (named && !isCritical(state, chief(state))) facts.push({ label: { de: 'Der Rechte', en: 'Rechter' }, value: cardName(chief(state)) });
      if (named && opt.guter && !isCritical(state, guterOf(state))) facts.push({ label: { de: 'Der Gute', en: 'Guter' }, value: cardName(guterOf(state)) });
      if (!over) facts.push({ label: { de: 'Es geht um', en: 'At stake' }, value: points(state.ask && !state.ask.forced ? state.ask.value : state.value) });
      if (opt.serie > 1 && seat >= 0) { const other = seatsOf(state, 1 - sideOf(state, seat))[0]; facts.push({ label: { de: 'Gewonnene Spiele', en: 'Games won' }, value: `${state.gute[seat]} : ${state.gute[other]}` }); }
      const last = state.won.length; const mySide = seat >= 0 ? sideOf(state, seat) : 0;
      return {
        phase, prompt: prompt(state, seat), tip: me && !this.auto(state) ? tip(state, seat) : null, seats, zones, facts, counts: false,
        ...(me && phase === 'play' && why(state, seat) ? { why: why(state, seat) } : {}),
        meters: phase === 'nennen' || phase === 'schoener' ? null : [mySide, 1 - mySide].map((side) => ({ label: seat < 0 || n === 2 ? { de: 'Stiche', en: 'Tricks' } : side === mySide ? (seatsOf(state, side).length > 1 ? { de: 'Eure Stiche', en: 'Your tricks' } : { de: 'Deine Stiche', en: 'Your tricks' }) : { de: 'Gegner', en: 'Opponents' }, value: team(side), max: 3, goal: 3, ...(n === 2 || seat < 0 ? { seat: seatsOf(state, side)[0] } : { mine: side === mySide }) })),
        lastTrick: last ? { winner: state.won[last - 1], cards: state.log.slice((last - 1) * n, last * n).map((x) => show(x.card, { by: x.seat })) } : null,
      };
    },

    result(state) {
      if (state.phase !== 'ende') return null;
      const { side, why: how, pay } = state.end; const { n, opt } = state; const winners = seatsOf(state, side); const losers = seatsOf(state, 1 - side); const W = list(winners); const L = list(losers);
      const p = state.hands.map((_, s) => (winners.includes(s) ? pay : 0)); const count = (seats) => seats.reduce((x, s) => x + state.tricks[s], 0); const lines = [];
      lines.push({ label: { de: 'Eine Runde zählt', en: 'One round counts' }, value: String(BASE) });
      if (fixedAt3(state) && pay === 3 && !state.talk.some((x) => x.what === 'mehr')) lines.push({ label: { de: 'Jemand ist gespannt, es geht um 3', en: 'Someone is close to winning, so it is 3' }, value: '+1' });
      const raises = state.talk.filter((x) => x.what === 'mehr' && x.value <= pay); for (const x of raises) lines.push({ label: { de: `Erhöht auf ${x.value}: {s${x.seat}}`, en: `Raised to ${x.value}: {s${x.seat}}` }, value: '+1' });
      if (how === 'auf' && state.end.seat !== null) { const x = state.talk.findLast((y) => y.what === 'mehr'); lines.push({ label: { de: `Bei ${x.value} geht niemand mit: {s${x.seat}}`, en: `Nobody goes along to ${x.value}: {s${x.seat}}` }, value: '0' }); }
      const title = how === 'auf' ? { de: `Aufgegeben: ${L.de}`, en: `Gave up: ${L.en}` } : how === 'foul' ? { de: `Foul: {s${state.end.seat}}`, en: `Foul: {s${state.end.seat}}` } : { de: `${count(winners)} zu ${count(losers)} Stiche: ${W.de}`, en: `${count(winners)} to ${count(losers)} tricks: ${W.en}` };
      const notes = [];
      if (opt.blind && state.schlag && state.farbe) notes.push({ de: `Schlag war ${SCHLAG[state.schlag].de}, Trumpf ${SUIT_NAMES[state.farbe].de}.`, en: `The Schlag was ${lower(SCHLAG[state.schlag].en)}, trumps were ${lower(SUIT_NAMES[state.farbe].en)}.` });
      const sum = state.sum.map((x, i) => x + p[i]); const out = { points: p, winners, title, lines, total: String(pay), notes };
      // Mehrere Spiele um den Bummerl: Wer das Punktziel erreicht, hat ein Spiel gewonnen, danach geht es bei null weiter.
      if (opt.serie > 1 && state.goal) {
        const best = Math.max(...sum); const ahead = sum.map((x, i) => i).filter((i) => sum[i] === best); const alone = ahead.length === 1 || (n === 4 && ahead.length === 2); const gute = state.gute.slice();
        if (best >= state.goal && alone) {
          for (const s of ahead) gute[s] += 1; const done = gute[ahead[0]] >= opt.serie; const A = list(ahead); const rest = state.hands.map((_, s) => s).filter((s) => !ahead.includes(s));
          notes.push(done ? { de: `Der entscheidende Gute: ${A.de}.`, en: `The deciding game: ${A.en}.` } : { de: `Spiel gewonnen, ein Guter: ${A.de}. Den Bummerl bekommt die andere Seite: ${list(rest).de}. Weiter geht es bei null.`, en: `Game won: ${A.en}. The other side gets the Bummerl: ${list(rest).en}. The next game starts from zero.` });
          if (!done) { out.reset = true; out.matchOver = false; }
        }
        out.carry = { gute };
      }
      if (how !== 'foul') {
        const hadAll = (s) => [...state.hands[s], ...state.log.filter((x) => x.seat === s).map((x) => x.card)]; const raised = state.talk.some((x) => x.what === 'mehr' && winners.includes(x.seat)); const x = state.end.seat;
        const feats = state.hands.map((_, s) => (!winners.includes(s) ? [] : [
          how === 'stiche' && raised && state.talk.some((y) => y.what === 'mehr' && y.seat === s) && 'erhoeht',
          how === 'auf' && x === s && !hadAll(s).some((c) => power(state, c) >= 40) && 'bluff',
          how === 'stiche' && !count(losers) && 'nullzu',
          how === 'stiche' && pay > 3 && 'hoch',
          opt.krit && Object.keys(CRITICAL).every((c) => hadAll(s).includes(c)) && 'maschin',
        ].filter(Boolean)));
        if (feats.some((f) => f.length)) out.feats = feats;
      }
      return out;
    },

    /** Fremde Hände und Reststapel neu mischen. Wer etwas nicht zugeben konnte, bekommt es auch hier nicht. Gezeigte Karten bleiben. */
    determinize(state, seat, rng) {
      const s = copy(state); if (seat < 0 || s.phase === 'ende') return s;
      const others = s.hands.map((_, i) => i).filter((i) => i !== seat); const inside = knows(s, seat); const cutter = (s.dealer + s.n - 1) % s.n; const fixed = others.map(() => []); const played = new Set(s.log.map((x) => x.card));
      const keep = (o, card) => { const i = others.indexOf(o); if (card && i >= 0 && !played.has(card) && s.hands[o].includes(card) && !fixed[i].includes(card)) fixed[i].push(card); };
      for (const c of s.cut) keep(cutter, c);
      for (const x of s.names) if (!s.opt.blind || inside) keep(x.seat, s.shown[x.what]);
      const held = new Set(fixed.flat()); const pool = [...others.flatMap((o) => s.hands[o]), ...s.stock].filter((c) => !held.has(c)); const room = others.map((o, i) => s.hands[o].length - fixed[i].length);
      const strict = others.map((o) => s.none[o].length > 0); const order = others.map((_, i) => i).sort((a, b) => strict[b] - strict[a]);
      const spread = () => {
        const cards = kit.shuffle(pool, rng); const hands = fixed.map((f) => f.slice());
        for (const i of order) {
          if (!strict[i]) { hands[i].push(...cards.splice(0, room[i])); continue; }
          for (let k = 0; k < cards.length && hands[i].length < fixed[i].length + room[i];) if (possible(s, others[i], cards[k])) hands[i].push(cards.splice(k, 1)[0]); else k++;
          if (hands[i].length < fixed[i].length + room[i]) return null;
        }
        others.forEach((o, i) => { s.hands[o] = hands[i]; }); s.stock = cards; return true;
      };
      let ok = null; for (let i = 0; i < 40 && !ok; i++) ok = spread();
      if (!s.opt.blind || inside) return s;
      // Blind: Auch Schlag und Trumpf sind unbekannt. Sie müssen zu den Karten der beiden passen, die sie gezeigt haben, und zu jedem gemachten Stich.
      const had = (o, what) => (o === seat ? [] : [...s.hands[o], ...s.log.filter((x) => x.seat === o).map((x) => x.card)]).filter((c) => what === 'farbe' || c !== WELI);
      const need = s.names.filter((x) => state[x.what]); const fits = () => s.won.every((w, i) => winnerOf(s, s.log.slice(i * s.n, (i + 1) * s.n)) === w);
      const both = need.length === 2;
      for (let i = 0; i < 40; i++) {
        const combos = []; const [a, b] = need; if (!a) return s;
        for (const c of had(a.seat, a.what)) for (const d of both ? had(b.seat, b.what) : [null]) combos.push([c, d]);
        for (const [c, d] of kit.shuffle(combos, rng)) {
          for (const [x, card] of [[a, c], [b, d]]) if (x && card) { s.shown[x.what] = card; s[x.what] = x.what === 'schlag' ? rank(card) : suit(card); }
          if (!both || fits()) return s;
        }
        spread();
      }
      return s;
    },
  };
};
