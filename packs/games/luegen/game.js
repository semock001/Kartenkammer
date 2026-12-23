/*
 * Lügen (Mogeln, Cheat): verdeckt legen, einen Wert behaupten, nicht erwischt werden.
 *
 * Ablauf (state.phase):
 *   play   → state.turn legt nach (oder eröffnet, wenn claim leer ist) oder zweifelt
 *   frage  → alle Sitze in state.wait sagen, ob sie die letzte Ansage glauben. Das gibt
 *            es, wenn jemand die letzten Karten legt oder wenn alle zweifeln dürfen.
 *   auf    → jemand hat gezweifelt, die gelegten Karten werden einzeln umgedreht
 *   urteil → Ergebnis steht, kurze Pause, dann wandert der Stapel
 *   sieg   → die letzten Karten wurden geglaubt und werden zum Schluss gezeigt
 *   end    → Abrechnung
 *
 * Wer weiß was? state.know[sitz][karte] ist eine Bitmaske aller Orte, an denen die
 * Karte aus Sicht dieses Sitzes liegen kann: Bit 0–7 = Hand von Sitz 0–7, Bit 8–15 =
 * im Stapel, gelegt von Sitz 0–7, Null = aus dem Spiel. Die letzte Zeile gehört den
 * Zuschauern und enthält nur, was alle wissen. Daraus entstehen die Einsteigerhilfe
 * (nur eigenes Wissen) und determinize().
 */
export default (kit) => {
  const { rank, suit, show, hide, clone, sum } = kit;
  const ORDER = '23456789TJQKA';
  const SMALL = '789TJQKA';                  // 32 Karten
  const ROW = 13;                            // ab hier braucht das Blatt auf dem Handy zwei Reihen, dann fällt Beiwerk weg
  const FEW = 8;                             // so viele andere Werte passen neben den goldenen Knopf in zwei Reihen
  const MAX = 4;                             // höchstens so viele Karten auf einmal
  const REVEALS = 24;                        // Notbremse: nach so vielen Zweifeln gewinnt die kleinste Hand
  const NEAR = 4;                            // so viele Zweifel vorher steht es auf dem Tisch

  /* ---------------------------------------------------------------- */
  /* Sprache                                                           */
  /* ---------------------------------------------------------------- */
  const WORDS = {
    2: ['Zwei', 'eine Zwei', 'Zweien', 'two', 'twos'], 3: ['Drei', 'eine Drei', 'Dreien', 'three', 'threes'], 4: ['Vier', 'eine Vier', 'Vieren', 'four', 'fours'],
    5: ['Fünf', 'eine Fünf', 'Fünfen', 'five', 'fives'], 6: ['Sechs', 'eine Sechs', 'Sechsen', 'six', 'sixes'], 7: ['Sieben', 'eine Sieben', 'Siebenen', 'seven', 'sevens'],
    8: ['Acht', 'eine Acht', 'Achten', 'eight', 'eights'], 9: ['Neun', 'eine Neun', 'Neunen', 'nine', 'nines'], T: ['Zehn', 'eine Zehn', 'Zehnen', 'ten', 'tens'],
    J: ['Bube', 'ein Bube', 'Buben', 'jack', 'jacks'], Q: ['Dame', 'eine Dame', 'Damen', 'queen', 'queens'], K: ['König', 'ein König', 'Könige', 'king', 'kings'], A: ['Ass', 'ein Ass', 'Asse', 'ace', 'aces'],
  };
  const SIGN = { ...Object.fromEntries([...'23456789'].map((r) => [r, { de: r, en: r }])), T: { de: '10', en: '10' }, J: { de: 'B', en: 'J' }, Q: { de: 'D', en: 'Q' }, K: { de: 'K', en: 'K' }, A: { de: 'A', en: 'A' } };
  const COUNT = { de: ['null', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf'], en: ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'] };
  const word = (n, lang) => COUNT[lang][n] || String(n);
  const up = (text) => text[0].toUpperCase() + text.slice(1);
  /** „König“ */
  const one = (r) => ({ de: WORDS[r][0], en: up(WORDS[r][3]) });
  /** „K“, für enge Schilder und Knöpfe */
  const sign = (r) => SIGN[r];
  /** „zwei Könige“, „ein Ass“ */
  const many = (n, r) => ({ de: n === 1 ? WORDS[r][1] : `${word(n, 'de')} ${WORDS[r][2]}`, en: `${word(n, 'en')} ${WORDS[r][n === 1 ? 3 : 4]}` });
  /** „9 Karten“ */
  const cardsText = (n) => ({ de: n === 1 ? '1 Karte' : `${n} Karten`, en: n === 1 ? '1 card' : `${n} cards` });

  /* ---------------------------------------------------------------- */
  /* Kleine Helfer                                                     */
  /* ---------------------------------------------------------------- */
  const HAND = (seat) => 1 << seat;
  const LAID = (seat) => 256 << seat;
  const PILE = 0xff00;
  const last = (state) => state.pile.at(-1);
  const pileSize = (state) => sum(state.pile, (lay) => lay.cards.length);
  const said = (state) => sum(state.pile, (lay) => lay.cards.length);          // im Stapel liegt immer nur eine Ansage-Reihe
  const nextSeat = (state, from) => (from + 1) % state.hands.length;
  const sorted = (hand) => hand.slice().sort((a, b) => ORDER.indexOf(rank(a)) - ORDER.indexOf(rank(b)) || (suit(a) < suit(b) ? -1 : 1));
  const count = (list, r) => list.filter((c) => rank(c) === r).length;
  const quads = (hand) => [...new Set(hand.map(rank))].filter((r) => count(hand, r) === 4);
  /** Welcher Wert steckt am häufigsten in den gewählten Karten? */
  const mainRank = (cards) => sorted(cards).map(rank).reduce((best, r) => (count(cards, r) >= count(cards, best) ? r : best), rank(cards[0]));

  /* ---------------------------------------------------------------- */
  /* Wissen: wer kann was wo vermuten?                                 */
  /* ---------------------------------------------------------------- */
  function learn(state, change) {
    const viewers = state.know.length;
    for (let v = 0; v < viewers; v++) for (let c = 0; c < state.cards.length; c++) state.know[v][c] = change(v, state.know[v][c], state.cards[c]);
  }
  function knowDeal(state) {
    const n = state.hands.length;
    const everyone = (1 << n) - 1;
    state.know = Array.from({ length: n + 1 }, () => state.cards.map(() => 0));
    learn(state, (v, _, card) => (v === n ? everyone : state.hands[v].includes(card) ? HAND(v) : everyone & ~HAND(v)));
  }
  function knowLay(state, seat, cards) {
    const empty = !state.hands[seat].length;
    learn(state, (v, m, card) => {
      if (v === seat) return cards.includes(card) ? LAID(seat) : m;
      if (!(m & HAND(seat))) return m;
      return empty ? (m & ~HAND(seat)) | LAID(seat) : m | LAID(seat);
    });
  }
  /** Die letzten Karten liegen offen. */
  function knowReveal(state) {
    const lay = last(state);
    const only = state.pile.filter((x) => x.seat === lay.seat).length === 1;
    learn(state, (v, m, card) => (lay.cards.includes(card) ? LAID(lay.seat) : only && v !== lay.seat && m & ~LAID(lay.seat) ? m & ~LAID(lay.seat) : m));
  }
  function knowTake(state, seat) {
    const pile = state.pile.flatMap((lay) => lay.cards);
    learn(state, (v, m, card) => {
      if (v === seat) return pile.includes(card) ? HAND(seat) : m & ~PILE;
      return m & PILE ? (m & ~PILE) | HAND(seat) : m;
    });
  }
  const viewer = (state, seat) => (seat >= 0 ? seat : state.hands.length);
  /** Wie viele Karten des angesagten Werts können aus Sicht von seat in der letzten Ansage stecken? */
  function possible(state, seat) {
    const know = state.know[viewer(state, seat)];
    const { rank: r, seat: who } = state.claim;
    return state.cards.filter((c, i) => rank(c) === r && know[i] & LAID(who)).length;
  }

  /** Wie viele echte Karten des angesagten Werts hat seat selbst in den Stapel gelegt? */
  const laidBy = (state, seat) => sum(state.pile, (x) => (x.seat === seat ? count(x.cards, state.claim.rank) : 0));

  /* ---------------------------------------------------------------- */
  /* Spielschritte                                                     */
  /* ---------------------------------------------------------------- */
  function open(state, seat) {
    state.phase = 'play'; state.turn = seat; state.claim = null; state.pile = []; state.pick = []; state.wait = []; state.out = [];
    state.shown = 0; state.doubter = null; state.lie = null; state.loser = null; state.more = false;
  }

  function lay(state, seat, r, ctx) {
    const cards = state.pick;
    const hand = state.hands[seat] = state.hands[seat].filter((c) => !cards.includes(c));
    state.pick = [];
    state.pile.push({ seat, cards });
    state.claim = { seat, rank: r, n: cards.length };
    state.lays += 1;
    knowLay(state, seat, cards);
    const text = many(cards.length, r);
    const extra = hand.length === 1 ? { de: ' Nur noch eine Karte!', en: ' One card left!' } : hand.length ? { de: '', en: '' } : { de: ' Und fertig!', en: ' And I am done!' };
    ctx.emit({ type: 'say', sound: 'bid', seat, text: { de: `${up(text.de)}!${extra.de}`, en: `${up(text.en)}!${extra.en}` } });
    const after = nextSeat(state, seat);
    state.turn = after;
    // Die letzten Karten müssen geglaubt werden. Sonst fragt der Tisch nur, wenn alle zweifeln dürfen.
    const others = state.hands.map((_, k) => (after + k) % state.hands.length).filter((s) => s !== seat);
    if (!hand.length) state.wait = state.everyone ? others : [after];
    else if (state.everyone) state.wait = others.filter((s) => s !== after && !state.out.includes(s));
    state.phase = state.wait.length ? 'frage' : 'play';
  }

  function doubt(state, seat, ctx) {
    const cards = last(state).cards;
    const { rank: r } = state.claim;
    // Zuerst die echten Karten umdrehen: So bleibt es bis zuletzt spannend.
    last(state).cards = [...cards.filter((c) => rank(c) === r), ...cards.filter((c) => rank(c) !== r)];
    state.phase = 'auf'; state.doubter = seat; state.shown = 0; state.pick = []; state.wait = [];
    state.reveals += 1;
    ctx.emit({ type: 'say', seat, sound: 'double', text: ctx.rng.pick([
      { de: 'Das glaube ich nicht!', en: 'I doubt it!' }, { de: 'Zeig mal her!', en: 'Show me!' }, { de: 'Nie im Leben!', en: 'No way!' },
    ]) });
  }

  /** Dreht die nächste Karte um. Nach der ersten falschen ist alles klar. */
  function turnCard(state, ctx) {
    const { cards, seat } = last(state);
    const wrong = rank(cards[state.shown]) !== state.claim.rank;
    state.shown = wrong ? cards.length : state.shown + 1;
    ctx.emit({ type: 'flip' });
    if (state.shown < cards.length) return;
    knowReveal(state);
    state.phase = 'urteil';
    state.lie = wrong;
    state.loser = wrong ? seat : state.doubter;
    state.record[seat][wrong ? 'lies' : 'truths'] += 1;
    if (wrong) ctx.emit({ type: 'say', sound: 'lie', seat: state.doubter, text: { de: 'Gelogen!', en: 'A lie!' } });
    else ctx.emit({ type: 'say', sound: 'truth', seat, text: { de: 'Stimmt!', en: 'All true!' } });
  }

  function take(state, ctx) {
    const { loser, lie, doubter } = state;
    const liar = state.claim.seat;
    const n = pileSize(state);
    knowTake(state, loser);
    state.hands[loser].push(...state.pile.flatMap((x) => x.cards)); if (state.took) state.took[loser] += 1;
    ctx.emit({ type: 'bonus', seat: loser, sound: 'take', text: `+${n}` });
    const done = !state.hands[liar].length;
    open(state, lie ? doubter : liar);
    if (done) finish(state, 'legen', [liar]);
    else if (state.reveals >= REVEALS) {
      const least = Math.min(...state.hands.map((h) => h.length));
      finish(state, 'bremse', state.hands.map((_, i) => i).filter((i) => state.hands[i].length === least));
    }
  }

  function finish(state, reason, winners) { state.phase = 'end'; state.reason = reason; state.winners = winners; state.turn = null; state.wait = []; }

  /* ---------------------------------------------------------------- */
  /* Texte für die Ansicht                                             */
  /* ---------------------------------------------------------------- */
  function prompt(state, seat) {
    const { phase, claim, turn, doubter, loser } = state;
    const s = (i) => `{s${i}}`;
    if (phase === 'end') return { de: 'Runde beendet', en: 'Round over' };
    if (phase === 'play' && !claim) {
      if (turn !== seat) return { de: `${s(turn)} eröffnet mit einem neuen Wert`, en: `${s(turn)} leads with a new rank` };
      return state.pick.length ? { de: 'Welchen Wert behauptest du?', en: 'Which rank do you claim?' } : { de: 'Du eröffnest: Wähle eine bis vier Karten', en: 'You lead: pick one to four cards' };
    }
    const text = many(claim.n, claim.rank);
    const really = { de: `${claim.n === 1 ? 'Ist' : 'Sind'} das wirklich ${text.de}?`, en: claim.n === 1 ? `Is that really ${text.en}?` : `Are those really ${text.en}?` };
    const mine = phase === 'frage' ? state.wait.includes(seat) : phase === 'play' && turn === seat;
    if (mine) {
      if (!state.hands[claim.seat].length) return { de: `${s(claim.seat)} legt alles: ${text.de}. Glaubst du das?`, en: `${s(claim.seat)} plays it all: ${text.en}. Believe it?` };
      return { de: `${s(claim.seat)} sagt: ${text.de}. Glaubst du das?`, en: `${s(claim.seat)} says ${text.en}. Believe it?` };
    }
    if (phase === 'play') return { de: `${s(turn)} überlegt: ${really.de}`, en: `${s(turn)} wonders: ${really.en}` };
    if (phase === 'frage') {
      if (claim.seat === seat) return { de: 'Kommst du damit durch?', en: 'Will you get away with it?' };
      return { de: `Wer zweifelt an ${s(claim.seat)}? ${really.de}`, en: `Who doubts ${s(claim.seat)}? ${really.en}` };
    }
    if (phase === 'auf') {
      if (doubter === seat) return { de: `Du zweifelst. ${really.de}`, en: `You doubt it. ${really.en}` };
      return claim.seat === seat ? { de: `${s(doubter)} glaubt dir nicht!`, en: `${s(doubter)} does not believe you!` } : { de: `${s(doubter)} glaubt das nicht. ${really.de}`, en: `${s(doubter)} doubts it. ${really.en}` };
    }
    if (phase === 'urteil') {
      const n = cardsText(pileSize(state));
      const why = state.lie ? { de: 'Gelogen!', en: 'A lie!' } : { de: 'Es stimmt!', en: 'It is true!' };
      return loser === seat ? { de: `${why.de} Du nimmst ${n.de}`, en: `${why.en} You take ${n.en}` } : { de: `${why.de} ${s(loser)} nimmt ${n.de}`, en: `${why.en} ${s(loser)} takes ${n.en}` };
    }
    // sieg
    const lied = last(state).cards.some((c) => rank(c) !== claim.rank);
    const coda = lied ? { de: 'Und das war gelogen!', en: 'And that was a lie!' } : { de: 'Alles ehrlich!', en: 'All of it true!' };
    return claim.seat === seat ? { de: `Geschafft! ${coda.de}`, en: `You did it! ${coda.en}` } : { de: `${s(claim.seat)} ist alles los. ${coda.de}`, en: `${s(claim.seat)} is done. ${coda.en}` };
  }

  /** Einsteigerhilfe: ein Satz, nur aus dem, was dieser Sitz selbst wissen kann. */
  function tip(state, seat) {
    const { claim, pick } = state;
    const hand = state.hands[seat];
    if (!claim) {
      if (!pick.length) return { de: 'Du darfst schwindeln: Die Karten liegen verdeckt, nur die Ansage hören alle.', en: 'You may cheat: the cards stay face down, the others only hear your claim.' };
      return pick.every((c) => rank(c) === rank(pick[0])) ? { de: 'Gold ist die Wahrheit, alles andere ist geschwindelt.', en: 'Gold is the truth, anything else is a lie.' }
        : { de: 'Eine falsche Karte zwischen echten fällt am wenigsten auf.', en: 'A false card among true ones is the hardest to spot.' };
    }
    const own = count(hand, claim.rank);
    const { de: kings, en: kingsEn } = many(2, claim.rank);
    const plural = { de: kings.split(' ')[1], en: kingsEn.split(' ')[1] };
    const real = own ? many(own, claim.rank) : null;
    const acc = own === 1 ? { de: real.de.replace(/^ein (Bube|König)$/, (_, x) => `einen ${x === 'Bube' ? 'Buben' : x}`), en: real.en } : real;
    const total = said(state);
    if (pick.length && state.phase === 'play') {
      const wrong = pick.filter((c) => rank(c) !== claim.rank).length;
      if (!wrong) return { de: 'Das ist ehrlich. Wer daran zweifelt, nimmt den Stapel.', en: 'That is honest. Whoever doubts it takes the pile.' };
      return { de: 'Das ist geschwindelt. Fliegt es auf, nimmst du den ganzen Stapel.', en: 'That is a lie. If you are caught, you take the whole pile.' };
    }
    if (possible(state, seat) < claim.n) {
      if (own + claim.n > 4) return { de: `Du hast selbst ${acc.de}, also kann das nicht stimmen.`, en: `You hold ${acc.en} yourself, so this cannot be true.` };
      const had = own + laidBy(state, seat);
      if (had + claim.n > 4) return { de: `${had === 4 ? 'Alle' : up(['', 'eine', 'zwei', 'drei'][had])}${had === 4 ? '' : ' der'} vier ${plural.de} hattest du selbst, also kann das nicht stimmen.`, en: `${had === 4 ? 'All' : up(word(had, 'en'))} of the four ${plural.en} were yours, so this cannot be true.` };
      return { de: `Du weißt, wo die ${plural.de} stecken: Das kann nicht stimmen.`, en: `You know where the ${plural.en} are: this cannot be true.` };
    }
    if (!state.hands[claim.seat].length) return { de: 'Das waren die letzten Karten. Glaubst du es, ist die Runde vorbei.', en: 'Those were the last cards. If you believe it, the round is over.' };
    if (total > 4) return { de: `Es wurden schon ${word(total, 'de')} ${plural.de} angesagt, es gibt aber nur vier.`, en: `${up(word(total, 'en'))} ${plural.en} have been claimed, but there are only four.` };
    if (state.phase === 'frage') return own ? { de: `Du hast selbst ${acc.de}. Zweifelst du falsch, nimmst du den Stapel.`, en: `You hold ${acc.en} yourself. Doubt wrongly and you take the pile.` } : { de: 'Zweifelst du zu Unrecht, nimmst du den ganzen Stapel.', en: 'If you doubt wrongly, you take the whole pile.' };
    if (own) return { de: `Du hast selbst ${acc.de} und kannst ganz ehrlich nachlegen.`, en: `You hold ${acc.en} and can add to the pile honestly.` };
    return { de: `Du hast nichts davon. Leg etwas anderes als ${one(claim.rank).de} dazu oder zweifle.`, en: `You have none. Slip in something else as ${/^[aeiou]/.test(WORDS[claim.rank][3]) ? 'an' : 'a'} ${WORDS[claim.rank][3]}, or doubt.` };
  }

  /** Halber Satz zum Tipp-Knopf, ebenfalls nur aus eigenem Wissen. */
  function explain(state, seat, actionId) {
    const [verb, arg] = actionId.split(':');
    const { claim, pick } = state;
    const hand = state.hands[seat];
    if (verb === 'vier') return { de: 'so wirst du vier Karten ohne Risiko los', en: 'that sheds four cards without any risk' };
    if (verb === 'zweifel') {
      const own = count(hand, claim.rank);
      if (own + claim.n > 4) return { de: `du hast ja selbst ${own === 4 ? 'alle vier' : word(own, 'de')} davon`, en: `you hold ${own === 4 ? 'all four' : word(own, 'en')} of them yourself` };
      const had = own + laidBy(state, seat);
      if (had + claim.n > 4) return { de: `${had === 4 ? 'alle vier' : ['', 'eine', 'zwei', 'drei'][had]} davon hattest du selbst`, en: `${had === 4 ? 'all four' : word(had, 'en')} of them were yours` };
      if (possible(state, seat) < claim.n) return { de: 'du weißt, wo die echten stecken', en: 'you know where the real ones are' };
      if (!state.hands[claim.seat].length) return { de: 'sonst ist die Runde vorbei', en: 'otherwise the round is over' };
      if (said(state) > 4) return { de: 'so viele gibt es davon gar nicht', en: 'there are not that many of them' };
      return { de: 'das klingt zu schön, um wahr zu sein', en: 'it sounds too good to be true' };
    }
    if (verb === 'glaub') return { de: 'ein falscher Zweifel kostet dich den Stapel', en: 'a wrong doubt costs you the pile' };
    if (verb === 'raus') return { de: 'davon weißt du zu wenig', en: 'you know too little about these' };
    if (verb === 'wahl') {
      if (pick.includes(arg)) return { de: 'die behältst du besser', en: 'you had better keep that one' };
      if (claim) return rank(arg) === claim.rank ? { de: 'die ist echt, da kann nichts passieren', en: 'that one is real, nothing can go wrong' } : { de: 'die wirst du so am leichtesten los', en: 'this is the easiest way to get rid of it' };
      return count(hand, rank(arg)) > 1 ? { de: 'davon hast du mehrere', en: 'you have several of these' } : { de: 'die brauchst du am wenigsten', en: 'you need that one least' };
    }
    if (verb === 'mehr') return { de: 'dein bester Schwindel steht noch nicht da', en: 'your best bluff is not on the list yet' };
    const r = arg || claim.rank;
    if (pick.every((c) => rank(c) === r)) return { de: 'das ist die reine Wahrheit', en: 'that is the plain truth' };
    return pick.some((c) => rank(c) === r) ? { de: 'das ist nur halb gelogen', en: 'that is only half a lie' } : { de: 'das merkt hoffentlich keiner', en: 'hopefully nobody notices' };
  }

  return {
    /* 1. Alle Karten verteilen. */
    setup(ctx) {
      const n = ctx.players;
      const small = ctx.options.karten === '32' || (ctx.options.karten === 'auto' && n === 3);
      const cards = kit.buildDeck(ctx.manifest.deck).filter((c) => !small || SMALL.includes(rank(c)));
      const hands = Array.from({ length: n }, () => []);
      kit.shuffle(cards, ctx.rng).forEach((c, i) => hands[(ctx.dealer + 1 + i) % n].push(c));
      ctx.emit({ type: 'deal' });
      const state = {
        cards, ranks: [...ORDER].filter((r) => !small || SMALL.includes(r)), hands,
        everyone: ctx.options.zweifeln === 'alle', quads: !!ctx.options.vierlinge,
        gone: [], reveals: 0, lays: 0, record: hands.map(() => ({ lies: 0, truths: 0 })), reason: null, winners: [], know: [], took: hands.map(() => 0),   // took: wie oft jeder den Stapel genommen hat
      };
      open(state, (ctx.dealer + 1) % n);
      knowDeal(state);
      return state;
    },

    /* 2. Wer ist dran? In „frage“ alle, die sich noch nicht entschieden haben, jeder in seinem Tempo. */
    turn: (state) => (state.phase === 'play' ? state.turn : state.phase === 'frage' ? state.wait : null),

    /* 3. Der Tisch deckt selbst auf, mit Pausen für die Spannung. */
    auto(state) {
      if (state.phase === 'auf') return { id: 'drehen', delay: state.shown ? 800 : 1300 };
      if (state.phase === 'urteil') return { id: 'nehmen', delay: 2000 };
      if (state.phase === 'sieg') return { id: 'ende', delay: 2400 };
      return null;
    },

    /* 4. Was darf dieser Sitz? Karten sind Schalter, gelegt wird mit einem Knopf. */
    legal(state, seat) {
      const { phase, claim, pick } = state;
      const no = { id: 'zweifel', label: { de: 'Das glaube ich nicht!', en: 'I don’t believe it!' }, tone: 'red', pace: phase === 'frage' && state.wait.length > 1 ? 6 : 1.6 };   // im Wettlauf bekommt der Mensch eine Chance
      if (phase === 'frage') {
        if (!state.wait.includes(seat)) return [];
        const out = [no, { id: 'glaub', label: { de: 'Glaub ich', en: 'I believe it' }, tone: 'green', pace: 0.8 }];
        if (state.hands[claim.seat].length) out.push({ id: 'raus', label: { de: 'Halte mich raus', en: 'Stay out of it' }, tone: 'muted', pace: 0.4 });
        return out;
      }
      if (phase !== 'play' || seat !== state.turn) return [];
      const hand = state.hands[seat];
      const actions = sorted(hand).filter((c) => pick.length < MAX || pick.includes(c)).map((card) => ({ id: `wahl:${card}`, card, selected: pick.includes(card) }));
      if (!pick.length && state.quads) {
        const r = quads(sorted(hand)).find((x) => x !== claim?.rank);             // immer nur einen, der nächste folgt danach
        if (r) actions.push({ id: `vier:${r}`, label: { de: `Vier ${WORDS[r][2]} ablegen`, en: `Discard four ${WORDS[r][4]}` }, tone: 'blue' });
      }
      if (claim) {
        const group = hand.length > ROW || actions.some((a) => !a.selected && !a.card) || pick.length ? null : { de: `Karten als ${one(claim.rank).de} dazulegen, oder:`, en: `Add cards as ${WORDS[claim.rank][4]}, or:` };
        if (pick.length) actions.push({ id: 'leg', label: { de: `${pick.length} × ${one(claim.rank).de} legen`, en: `Play ${pick.length} × ${one(claim.rank).en}` }, tone: 'gold', pace: 1.8 });
        actions.push(group ? { ...no, group } : no);
      } else if (pick.length) {
        const main = mainRank(pick);
        const long = state.ranks.length < 9;                                   // 32 Karten: Platz für ganze Wörter
        actions.push({ id: `leg:${main}`, label: { de: `${pick.length} × ${one(main).de}`, en: `${pick.length} × ${one(main).en}` }, tone: 'gold', pace: 1.8 });
        // Geschwindelt wird am besten mit Werten, die man selbst hat. Der Rest steckt hinter „Mehr“, damit es zwei Reihen bleiben.
        const others = state.ranks.filter((r) => r !== main && !state.gone.includes(r));
        const near = (r) => count(pick, r) * 10 + count(hand, r);
        const few = others.length <= FEW || state.more ? others : others.slice().sort((a, b) => near(b) - near(a)).slice(0, FEW - 1);
        for (const r of others) if (few.includes(r)) actions.push({ id: `leg:${r}`, label: long && 'JQKA'.includes(r) ? one(r) : sign(r), tone: 'blue', pace: 1.8 });
        if (few.length < others.length) actions.push({ id: 'mehr', label: { de: 'Mehr', en: 'More' }, tone: 'muted' });
      }
      return actions;
    },

    /* 5. Eine Aktion ausführen. */
    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(':');
      if (verb === 'wahl') state.pick = state.pick.includes(arg) ? state.pick.filter((c) => c !== arg) : [...state.pick, arg];
      else if (verb === 'mehr') state.more = true;
      else if (verb === 'leg') lay(state, seat, arg || state.claim.rank, ctx);
      else if (verb === 'zweifel') doubt(state, seat, ctx);
      else if (verb === 'drehen') turnCard(state, ctx);
      else if (verb === 'nehmen') take(state, ctx);
      else if (verb === 'ende') finish(state, 'legen', [state.claim.seat]);
      else if (verb === 'vier') {
        state.hands[seat] = state.hands[seat].filter((c) => rank(c) !== arg);
        state.gone.push(arg);
        learn(state, (_, m, card) => (rank(card) === arg ? 0 : m));
        ctx.emit({ type: 'say', sound: 'done', seat, text: { de: `Vier ${WORDS[arg][2]} weg!`, en: `Four ${WORDS[arg][4]}, gone!` } });
        ctx.emit({ type: 'bonus', seat, text: '−4' });
        if (!state.hands[seat].length) finish(state, 'vier', [seat]);
      } else if (verb === 'glaub' || verb === 'raus') {
        if (verb === 'raus') state.out.push(seat);
        state.wait = state.wait.filter((s) => s !== seat);
        if (state.wait.length) return;
        if (state.hands[state.claim.seat].length) { state.phase = 'play'; return; }
        state.phase = 'sieg';
        state.shown = last(state).cards.length;
        knowReveal(state);
        ctx.emit({ type: 'flip' });
        ctx.emit({ type: 'bonus', sound: 'last', seat: state.claim.seat, text: { de: 'Alles weg!', en: 'All gone!' } });
      }
    },

    /*
     * 6. Abrechnung: Der Sieger bekommt zwei Punkte je Mitspieler. Alle anderen bekommen
     *    einen Punkt für jeden, der mehr Karten übrig hat. So lohnt sich auch der zweite Platz.
     */
    result(state) {
      if (state.phase !== 'end') return null;
      const { hands, winners, reason } = state;
      const n = hands.length;
      const behind = (i) => hands.filter((h) => h.length > hands[i].length).length;
      const points = hands.map((_, i) => (winners.includes(i) ? 2 * (reason === 'bremse' ? behind(i) : n - 1) : behind(i)));
      const order = hands.map((_, i) => i).sort((a, b) => hands[a].length - hands[b].length || a - b);
      const names = winners.map((i) => `{s${i}}`).join(', ');
      const title = reason === 'bremse' ? { de: `Schluss nach ${REVEALS} Zweifeln. Kleinste Hand: ${names}`, en: `${REVEALS} doubts, that is it. Smallest hand: ${names}` } : { de: `Alle Karten los: ${names}`, en: `All cards gone: ${names}` };
      const notes = [{ de: 'Der Sieg bringt zwei Punkte je Mitspieler. Alle anderen bekommen einen Punkt für jeden, der mehr Karten übrig hat.', en: 'Winning is worth two points per opponent. Everybody else gets one point for each player with more cards left.' }];
      const bluff = reason === 'legen' && state.phase === 'end' && state.pile.length > 0 && last(state).seat === winners[0] && last(state).cards.some((c) => rank(c) !== state.claim.rank);   // besondere Erfolge (paket.json, feats)
      const feats = hands.map((_, i) => { const free = state.took?.[i] === 0; return reason === 'bremse' || !winners.includes(i) ? [] : [bluff && 'frech', free && 'nie', bluff && free && 'meister'].filter(Boolean); });
      return {
        points, winners, title, notes, ...(feats.some((f) => f.length) ? { feats } : {}),
        lines: order.map((i) => ({ label: `{s${i}}`, value: hands[i].length ? cardsText(hands[i].length) : { de: 'fertig', en: 'done' } })),   // die Punkte stehen in der Tabelle darunter
      };
    },

    /* 7. Was sieht dieser Sitz? Gelegte Karten bleiben für alle verdeckt, bis jemand zweifelt. */
    view(state, seat) {
      const { phase, claim, hands } = state;
      const n = hands.length;
      const crowd = n > 4;                                                      // schmale Schilder: kurz fassen
      const mine = phase === 'frage' ? state.wait.includes(seat) : phase === 'play' && seat === state.turn;
      const verdict = phase === 'urteil';

      const seats = hands.map((h, i) => {
        const badges = [];
        if (i !== seat) {
          // Ab sechs Spielern steht die Zahl auf dem Handy schon auf dem Bild
          if (h.length === 1) badges.push({ text: crowd ? { de: 'letzte!', en: 'last!' } : { de: 'Letzte Karte!', en: 'Last card!' }, tone: 'red' });
          else if (n < 6) badges.push({ text: crowd ? String(h.length) : cardsText(h.length), tone: 'muted' });
          if (claim?.seat === i && !verdict) badges.push({ text: crowd ? { de: `${claim.n}×${sign(claim.rank).de}`, en: `${claim.n}×${sign(claim.rank).en}` } : { de: `${claim.n} × ${one(claim.rank).de}`, en: `${claim.n} × ${one(claim.rank).en}` }, tone: 'blue' });
          if (verdict && claim.seat === i) badges.push({ text: state.lie ? { de: 'gelogen', en: 'lied' } : { de: 'ehrlich', en: 'honest' }, tone: state.lie ? 'red' : 'green' });
          if ((phase === 'auf' || verdict) && state.doubter === i) badges.push({ text: { de: 'zweifelt', en: 'doubts' }, tone: 'gold' });
        }
        return { cards: h.length, badges };
      });

      const total = pileSize(state);
      const zones = hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat ? sorted(h).map((c) => show(c)) : hide(h.length, `h${i}-`) }));
      if (claim) {
        const top = last(state);
        const under = total - top.cards.length;
        zones.push({ id: 'stapel', kind: 'stack', ...(under ? { label: { de: 'Stapel', en: 'Pile' } } : {}), cards: hide(Math.min(3, under), 'pile'), count: under });
        zones.push({
          id: 'gelegt', kind: 'row',
          label: { de: `Angeblich ${claim.n} × ${one(claim.rank).de}`, en: `Supposedly ${claim.n} × ${one(claim.rank).en}` },
          cards: top.cards.map((c, i) => (i < state.shown ? show(c, { by: top.seat, ...(state.lie && rank(c) === claim.rank ? { dim: true } : {}) }) : { ...hide(1, `last${state.lays}-${i}-`)[0], by: top.seat })),
        });
      } else zones.push({ id: 'stapel', kind: 'stack', cards: [], count: 0 });

      const facts = [];
      if (claim) {
        facts.push({ label: { de: 'Wert', en: 'Rank' }, value: one(claim.rank) });
        facts.push({ label: { de: 'Angesagt', en: 'Claimed' }, value: { de: `${said(state)}, es gibt 4`, en: `${said(state)}, 4 exist` } });
        facts.push({ label: { de: 'Stapel', en: 'Pile' }, value: String(total) });
      } else {
        // Die Leiste bleibt immer stehen, damit der Tisch nicht springt
        facts.push({ label: { de: 'Wert', en: 'Rank' }, value: { de: 'noch offen', en: 'open' } });
        facts.push({ label: { de: 'Stapel', en: 'Pile' }, value: { de: 'leer', en: 'empty' } });
      }
      if (!claim && state.gone.length) {
        const list = (lang) => [...state.gone].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)).map((r) => sign(r)[lang]).join(' ');
        facts.push({ label: { de: 'Weg', en: 'Gone' }, value: { de: list('de'), en: list('en') } });
      }
      const left = REVEALS - state.reveals;
      if (left <= NEAR && phase !== 'end') facts.push({ label: { de: 'Zweifel übrig', en: 'Doubts left' }, value: String(left) });

      return { phase, prompt: prompt(state, seat), tip: mine ? tip(state, seat) : null, seats, zones, facts };
    },

    /*
     * 8. Für die KI: alles neu verteilen, was seat nicht wissen kann. Ausgangspunkt ist die
     *    echte Verteilung, denn die passt sicher zu allem Bekannten. Dann werden Karten mit
     *    gleichem Wissensstand gemischt und danach beliebige Paare getauscht, solange beide
     *    Karten am neuen Ort möglich sind. Was andere Sitze heimlich wissen, wird gelöscht.
     */
    determinize(state, seat, rng) {
      const s = clone(state);
      const n = s.hands.length;
      const me = viewer(s, seat);
      const know = s.know[me];
      if (seat !== s.turn) { s.pick = []; s.more = false; }
      const index = new Map(s.cards.map((c, i) => [c, i]));
      // Alle Plätze, deren Karte seat nicht sicher kennt: [Liste, Stelle, Bit des Orts]
      const spots = [];
      s.hands.forEach((h, i) => { if (i !== seat) h.forEach((c, k) => { if (know[index.get(c)] !== HAND(i)) spots.push([h, k, HAND(i)]); }); });
      s.pile.forEach((x, j) => {
        if (x.seat === seat) return;
        const open = j === s.pile.length - 1 ? s.shown : 0;
        x.cards.forEach((c, k) => { if (k >= open) spots.push([x.cards, k, LAID(x.seat)]); });
      });
      const get = (p) => p[0][p[1]];
      const mask = (card) => know[index.get(card)];
      const groups = new Map();
      for (const p of spots) { const m = mask(get(p)); if (!groups.has(m)) groups.set(m, []); groups.get(m).push(p); }
      for (const list of groups.values()) {
        const cards = kit.shuffle(list.map(get), rng);
        list.forEach((p, k) => { p[0][p[1]] = cards[k]; });
      }
      if (groups.size > 1) {
        for (let k = spots.length * 10; k > 0; k--) {
          const a = spots[Math.floor(rng() * spots.length)]; const b = spots[Math.floor(rng() * spots.length)];
          const x = get(a); const y = get(b);
          if (mask(x) & b[2] && mask(y) & a[2]) { a[0][a[1]] = y; b[0][b[1]] = x; }
        }
      }
      const open = s.know[n];
      for (let v = 0; v < n; v++) {
        if (v === seat) continue;
        const laid = s.pile.flatMap((x) => (x.seat === v ? x.cards : []));
        s.know[v] = s.cards.map((c, i) => (s.hands[v].includes(c) ? HAND(v) : laid.includes(c) ? LAID(v) : open[i] & ~HAND(v) & ~LAID(v)));
      }
      return s;
    },

    /* 9. Begründet den Tipp-Knopf in einem halben Satz. */
    explain,
  };
};
