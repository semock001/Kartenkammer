/*
 * Lügen (Mogeln, Cheat): verdeckt legen, einen Wert behaupten, nicht erwischt werden.
 *
 * Ablauf (state.phase):
 *   play   → state.turn legt nach (oder eröffnet, wenn claim leer ist) oder zweifelt
 *   frage  → alle Sitze in state.wait sagen, ob sie die letzte Ansage glauben. Das gibt
 *            es, wenn jemand die letzten Karten legt oder wenn alle zweifeln dürfen.
 *   zeig   → (Hausregel) der Zweifler sucht sich eine der gelegten Karten aus, nur die zählt
 *   auf    → jemand hat gezweifelt, die gelegten Karten werden einzeln umgedreht
 *   urteil → Ergebnis steht, kurze Pause, dann wandert der Stapel
 *   sieg   → die letzten Karten wurden geglaubt und werden zum Schluss gezeigt
 *   end    → Abrechnung
 *
 * Wer weiß was? state.know[sitz][karte] ist eine Bitmaske aller Orte, an denen die
 * Karte aus Sicht dieses Sitzes liegen kann: Bit 0–7 = Hand von Sitz 0–7, Bit 8–15 =
 * im Stapel, gelegt von Sitz 0–7, Bit 16 = verdeckt weggelegt (state.weg), Null = offen
 * aus dem Spiel. Die letzte Zeile gehört den
 * Zuschauern und enthält nur, was alle wissen. Daraus entstehen die Einsteigerhilfe
 * (nur eigenes Wissen) und determinize().
 *
 * Eine Ansage im Stapel ist { seat, cards, rank, n }. Mit der Hausregel „Heimlich eine mehr“
 * kann cards länger sein als n. Dann zeigt die Ansicht allen anderen nur, was angesagt war.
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
  /** So wird ohne Hausregeln gespielt. Ältere Spielstände haben noch kein state.regeln. */
  const GRUND = { ansage: 'gleich', anzahl: 4, mehrlegen: false, passen: false, asse: false, ehrlich: false, pruefen: 'alle', eroeffnen: 'recht', bisletzter: false, joker: 0 };
  const rules = (state) => state.regeln || GRUND;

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
  /** „Drei, Vier oder Fünf“ */
  const either = (list, lang) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} ${lang === 'de' ? 'oder' : 'or'} ${list.at(-1)}`);
  /** „9 Karten“ */
  const cardsText = (n) => ({ de: n === 1 ? '1 Karte' : `${n} Karten`, en: n === 1 ? '1 card' : `${n} cards` });

  /* ---------------------------------------------------------------- */
  /* Kleine Helfer                                                     */
  /* ---------------------------------------------------------------- */
  const HAND = (seat) => 1 << seat;
  const LAID = (seat) => 256 << seat;
  const PILE = 0xff00;
  const last = (state) => state.pile.at(-1);
  const WEG = 1 << 16;
  const pileSize = (state) => sum(state.pile, (lay) => lay.cards.length);
  const laidN = (lay) => lay.n ?? lay.cards.length;
  const laidRank = (state, lay) => lay.rank ?? state.claim.rank;
  /** Wie oft wurde der angesagte Wert in diesem Stapel schon behauptet? */
  const said = (state) => sum(state.pile, (lay) => (laidRank(state, lay) === state.claim.rank ? laidN(lay) : 0));
  const nextSeat = (state, from) => { const n = state.hands.length; let s = from; let guard = 0; do s = (s + 1) % n; while (!state.hands[s].length && guard++ < n); return s; };
  const isJoker = (c) => c[0] === 'X';
  const at = (c) => (isJoker(c) ? 99 : ORDER.indexOf(rank(c)));
  const sorted = (hand) => hand.slice().sort((a, b) => at(a) - at(b) || (suit(a) < suit(b) ? -1 : 1));
  const count = (list, r) => list.filter((c) => rank(c) === r).length;
  /** Zählt diese Karte als r? Joker sind immer wahr. */
  const real = (c, r) => rank(c) === r || isJoker(c);
  /** So viele Karten können von einem Wert höchstens echt sein, Joker mitgezählt. */
  const exist = (state) => (state.je || 4) + rules(state).joker;
  const quads = (hand) => [...new Set(hand.map(rank))].filter((r) => count(hand, r) >= 4 && WORDS[r]);
  /** Welcher Wert steckt am häufigsten in den gewählten Karten? Nur Werte, die man ansagen darf. */
  const mainRank = (cards, may) => { const own = sorted(cards).map(rank).filter((r) => may.includes(r)); return own.reduce((best, r) => (count(cards, r) >= count(cards, best) ? r : best), own[0] || may[0]); };

  /** Welche Werte darf der Nächste ansagen? */
  function claims(state) {
    const r = rules(state); if (state.claim && r.ansage === 'gleich') return [state.claim.rank];
    const left = state.ranks.filter((x) => !state.gone.includes(x)); let open = r.asse ? left.filter((x) => x !== 'A') : left; if (!open.length) open = left.length ? left : state.ranks;
    if (!state.claim) return open;
    const k = open.indexOf(state.claim.rank); const go = (d) => open[(k + d + open.length) % open.length];
    if (k < 0) return open;
    return [...new Set(r.ansage === 'hoch' ? [go(1)] : r.ansage === 'runter' ? [go(-1)] : r.ansage === 'nah' ? [go(-1), go(0), go(1)] : [go(-1), go(1)])];
  }
  const most = (state) => Math.min(MAX, rules(state).anzahl);
  /** Darf seat mit seiner Auswahl den Wert r ansagen? Die letzten Karten müssen mit der Hausregel stimmen. */
  const mayLay = (state, seat, r) => !rules(state).ehrlich || state.pick.length < state.hands[seat].length || state.pick.every((c) => real(c, r));
  /** Eine einzige Karte, die zu keiner erlaubten Ansage passt: Dann kann man nicht eröffnen. */
  const stuck = (state, seat) => !state.claim && rules(state).ehrlich && state.hands[seat].length === 1 && !claims(state).some((r) => real(state.hands[seat][0], r));

  /** Karten, die seat in diesem Stapel heimlich zu viel gelegt hat, ohne dass es schon aufgeflogen ist. */
  const shownAll = (state) => ['auf', 'urteil', 'sieg', 'end'].includes(state.phase);
  const secret = (state, seat) => (rules(state).mehrlegen ? state.pile.reduce((n, lay, i) => n + (lay.seat === seat && !(shownAll(state) && i === state.pile.length - 1) ? lay.cards.length - laidN(lay) : 0), 0) : 0);
  /** So viele Karten hat seat, soweit es der Tisch weiß. */
  const handSize = (state, seat) => (state.hands[seat].length ? state.hands[seat].length + secret(state, seat) : 0);
  /** So viele Karten liegen im Stapel, soweit es viewer weiß. */
  const pileSeen = (state, viewer) => state.pile.reduce((n, lay, i) => n + (lay.seat === viewer || (shownAll(state) && i === state.pile.length - 1) ? lay.cards.length : laidN(lay)), 0);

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
  /** Die letzten Karten liegen offen, oder nur die eine, die der Zweifler ausgesucht hat. */
  function knowReveal(state) {
    const lay = last(state); const seen = lay.cards.slice(0, state.shown);
    const only = seen.length === lay.cards.length && state.pile.filter((x) => x.seat === lay.seat).length === 1;
    learn(state, (v, m, card) => (seen.includes(card) ? LAID(lay.seat) : only && v !== lay.seat && m & ~LAID(lay.seat) ? m & ~LAID(lay.seat) : m));
  }
  /** Der Stapel kommt verdeckt aus dem Spiel. */
  function putAway(state, ctx) {
    const pile = state.pile.flatMap((lay) => lay.cards); state.weg.push(...pile);
    learn(state, (v, m) => (m & PILE ? (m & ~PILE) | WEG : m));
    state.pile = []; ctx.emit({ type: 'sound', name: 'sweep' });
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
    return state.cards.filter((c, i) => real(c, r) && know[i] & LAID(who)).length;
  }

  /** Wie viele echte Karten des angesagten Werts hat seat selbst in den Stapel gelegt? */
  const laidBy = (state, seat) => sum(state.pile, (x) => (x.seat === seat ? x.cards.filter((c) => real(c, state.claim.rank)).length : 0));

  /* ---------------------------------------------------------------- */
  /* Spielschritte                                                     */
  /* ---------------------------------------------------------------- */
  function open(state, seat) {
    state.phase = 'play'; state.turn = seat; state.claim = null; state.pile = []; state.pick = []; state.wait = []; state.out = [];
    state.shown = 0; state.doubter = null; state.lie = null; state.loser = null; state.more = false;
    state.passt = 0; state.heimlich = false; state.eine = false;
  }

  function lay(state, seat, r, ctx) {
    const rule = rules(state); const n = state.pick.length - (sneaks(state, seat) ? 1 : 0);
    const cards = rule.pruefen === 'eine' || n < state.pick.length ? kit.shuffle(state.pick, ctx.rng) : state.pick;   // sonst verriete die Reihenfolge, welche Karte falsch ist
    const hand = state.hands[seat] = state.hands[seat].filter((c) => !cards.includes(c));
    state.pick = []; state.heimlich = false; state.passt = 0;
    state.pile.push({ seat, cards, rank: r, n });
    state.claim = { seat, rank: r, n };
    state.lays += 1; if (state.gelogen && (cards.length > n || cards.some((c) => !real(c, r)))) state.gelogen[seat] += 1;
    knowLay(state, seat, cards);
    const text = many(n, r);
    const extra = handSize(state, seat) === 1 ? { de: ' Nur noch eine Karte!', en: ' One card left!' } : hand.length ? { de: '', en: '' } : { de: ' Und fertig!', en: ' And I am done!' };
    ctx.emit({ type: 'say', sound: 'bid', seat, text: { de: `${up(text.de)}!${extra.de}`, en: `${up(text.en)}!${extra.en}` } });
    const after = nextSeat(state, seat);
    state.turn = after;
    // Die letzten Karten müssen geglaubt werden. Sonst fragt der Tisch nur, wenn alle zweifeln dürfen.
    const others = state.hands.map((_, k) => (after + k) % state.hands.length).filter((s) => s !== seat && state.hands[s].length);
    if (!hand.length) state.wait = state.everyone ? others : [after];
    else if (state.everyone) state.wait = others.filter((s) => s !== after && !state.out.includes(s));
    state.phase = state.wait.length ? 'frage' : 'play';
  }

  /** Legt seat gerade heimlich eine Karte mehr, als er ansagt? */
  const sneaks = (state, seat) => !!state.heimlich && state.pick.length > 1 && state.pick.length < state.hands[seat].length;

  function doubt(state, seat, ctx) {
    const { cards } = last(state);
    const { rank: r } = state.claim; const tooMany = cards.length > laidN(last(state));
    // Zuerst die echten Karten umdrehen: So bleibt es bis zuletzt spannend.
    if (rules(state).pruefen !== 'eine' || tooMany) last(state).cards = [...cards.filter((c) => real(c, r)), ...cards.filter((c) => !real(c, r))];
    state.eine = rules(state).pruefen === 'eine' && !tooMany;
    state.phase = state.eine && cards.length > 1 ? 'zeig' : 'auf'; state.doubter = seat; state.shown = 0; state.pick = []; state.wait = [];
    state.reveals += 1;
    ctx.emit({ type: 'say', seat, sound: 'double', text: ctx.rng.pick([
      { de: 'Das glaube ich nicht!', en: 'I doubt it!' }, { de: 'Zeig mal her!', en: 'Show me!' }, { de: 'Nie im Leben!', en: 'No way!' },
    ]) });
  }

  /** Dreht die nächste Karte um. Nach der ersten falschen ist alles klar. */
  function turnCard(state, ctx) {
    const { cards, seat } = last(state);
    const bad = !real(cards[state.shown], state.claim.rank);
    state.shown = state.eine ? 1 : bad ? cards.length : state.shown + 1;
    ctx.emit({ type: 'flip' });
    if (state.shown < cards.length && !state.eine) return;
    const wrong = bad || cards.length > laidN(last(state));                     // auch eine Karte zu viel ist gelogen
    knowReveal(state);
    state.phase = 'urteil';
    state.lie = wrong;
    state.loser = wrong ? seat : state.doubter;
    state.record[seat][wrong ? 'lies' : 'truths'] += 1; if (wrong && state.ertappt) state.ertappt[state.doubter] += 1;
    if (wrong && !bad) ctx.emit({ type: 'say', sound: 'lie', seat: state.doubter, text: { de: 'Eine zu viel!', en: 'One too many!' } });
    else if (wrong) ctx.emit({ type: 'say', sound: 'lie', seat: state.doubter, text: { de: 'Gelogen!', en: 'A lie!' } });
    else ctx.emit({ type: 'say', sound: 'truth', seat, text: { de: 'Stimmt!', en: 'All true!' } });
  }

  function take(state, ctx) {
    const { loser, lie, doubter } = state;
    const liar = state.claim.seat;
    const n = pileSize(state);
    knowTake(state, loser);
    state.hands[loser].push(...state.pile.flatMap((x) => x.cards)); if (state.took) state.took[loser] += 1;
    ctx.emit({ type: 'bonus', seat: loser, sound: 'take', text: `+${n}` });
    const out = !state.hands[liar].length;
    open(state, rules(state).eroeffnen === 'verlierer' ? loser : lie ? doubter : liar);
    if (out) done(state, liar, ctx); else if (state.reveals >= (state.limit || REVEALS)) stop(state);
  }
  /** Notbremse: Die kleinste Hand gewinnt. */
  function stop(state) {
    const least = Math.min(...state.hands.filter((h) => h.length).map((h) => h.length));
    finish(state, 'bremse', state.hands.map((_, i) => i).filter((i) => state.hands[i].length === least));
  }
  /** seat ist seine Karten los. Die Runde ist vorbei, oder die anderen spielen den Letzten aus. */
  function done(state, seat, ctx, reason = 'legen') {
    if (!rules(state).bisletzter) { finish(state, reason, [seat]); return; }
    state.platz.push(seat);
    if (state.hands.filter((h) => h.length).length < 2) finish(state, 'letzter', [state.platz[0]]); else if (state.turn === null || !state.hands[state.turn].length) moveOn(state, seat, ctx);
  }
  /** Der Nächste ist dran. Kommt die Reihe wieder zu dem, der angesagt hat, will niemand mehr: Der Stapel kommt weg, und er eröffnet neu. */
  function moveOn(state, seat, ctx) {
    const s = nextSeat(state, seat); if (state.claim && s === state.claim.seat) { putAway(state, ctx); open(state, s); } else state.turn = s;
  }
  /** Passen, oder die Eröffnung weitergeben, wenn man nichts ansagen darf. Kann niemand mehr, ist Schluss. */
  function pass(state, seat, ctx) {
    state.pick = []; state.heimlich = false; state.passt += 1; ctx.emit({ type: 'say', seat, sound: 'pass', text: { de: 'Ich passe', en: 'Pass' } });
    if (!state.claim && state.passt >= state.hands.filter((h) => h.length).length) stop(state); else moveOn(state, seat, ctx);
  }

  function finish(state, reason, winners) { state.phase = 'end'; state.reason = reason; state.winners = winners; state.turn = null; state.wait = []; }

  /* ---------------------------------------------------------------- */
  /* Texte für die Ansicht                                             */
  /* ---------------------------------------------------------------- */
  function prompt(state, seat) {
    const { phase, claim, turn, doubter, loser } = state;
    const s = (i) => `{s${i}}`;
    if (phase === 'end') return { de: 'Runde beendet', en: 'Round over' };
    if (seat >= 0 && !state.hands[seat].length && !['sieg', 'auf', 'urteil'].includes(phase) && claim?.seat !== seat) return { de: 'Du bist alles los. Die anderen spielen weiter', en: 'You are out of cards. The others play on' };
    if (phase === 'play' && !claim) {
      if (turn !== seat) return { de: `${s(turn)} eröffnet mit einem neuen Wert`, en: `${s(turn)} leads with a new rank` };
      if (stuck(state, seat)) return { de: 'Deine letzte Karte darf niemand ansagen', en: 'Your last card may not be claimed' };
      if (state.pick.length) return claims(state).some((r) => mayLay(state, seat, r)) ? { de: 'Welchen Wert behauptest du?', en: 'Which rank do you claim?' } : { de: 'Die letzten Karten müssen stimmen', en: 'Your last cards have to be true' };
      const k = most(state); return k === 4 ? { de: 'Du eröffnest: Wähle eine bis vier Karten', en: 'You lead: pick one to four cards' } : k === 1 ? { de: 'Du eröffnest: Wähle eine Karte', en: 'You lead: pick one card' } : { de: 'Du eröffnest: Wähle eine bis drei Karten', en: 'You lead: pick one to three cards' };
    }
    const text = many(claim.n, claim.rank);
    const really = { de: `${claim.n === 1 ? 'Ist' : 'Sind'} das wirklich ${text.de}?`, en: claim.n === 1 ? `Is that really ${text.en}?` : `Are those really ${text.en}?` };
    const mine = phase === 'frage' ? state.wait.includes(seat) : phase === 'play' && turn === seat;
    if (mine) {
      if (!state.hands[claim.seat].length) return { de: `${s(claim.seat)} legt alles: ${text.de}. Glaubst du das?`, en: `${s(claim.seat)} plays it all: ${text.en}. Believe it?` };
      return { de: `${s(claim.seat)} sagt: ${text.de}. Glaubst du das?`, en: `${s(claim.seat)} says ${text.en}. Believe it?` };
    }
    if (phase === 'play') return { de: `${s(turn)} überlegt: ${really.de}`, en: `${s(turn)} wonders: ${really.en}` };
    if (phase === 'zeig') return doubter === seat ? { de: `Deck eine Karte auf. ${really.de}`, en: `Turn up one card. ${really.en}` } : { de: `${s(doubter)} sucht sich eine Karte zum Aufdecken aus`, en: `${s(doubter)} picks a card to turn up` };
    if (phase === 'frage') {
      if (claim.seat === seat) return { de: 'Kommst du damit durch?', en: 'Will you get away with it?' };
      return { de: `Wer zweifelt an ${s(claim.seat)}? ${really.de}`, en: `Who doubts ${s(claim.seat)}? ${really.en}` };
    }
    if (phase === 'auf') {
      if (doubter === seat) return { de: `Du zweifelst. ${really.de}`, en: `You doubt it. ${really.en}` };
      return claim.seat === seat ? { de: `${s(doubter)} glaubt dir nicht!`, en: `${s(doubter)} does not believe you!` } : { de: `${s(doubter)} glaubt das nicht. ${really.de}`, en: `${s(doubter)} doubts it. ${really.en}` };
    }
    if (phase === 'urteil') {
      const n = cardsText(pileSeen(state, seat)); const over = last(state).cards.length > laidN(last(state));
      const why = state.lie ? over ? { de: 'Eine Karte zu viel!', en: 'One card too many!' } : { de: 'Gelogen!', en: 'A lie!' } : { de: 'Es stimmt!', en: 'It is true!' };
      const then = loser === seat ? { de: `Du nimmst ${n.de}`, en: `You take ${n.en}` } : { de: `${s(loser)} nimmt ${n.de}`, en: `${s(loser)} takes ${n.en}` }; return { de: `${why.de} ${then.de}`, en: `${why.en} ${then.en}` };
    }
    // sieg
    const lied = last(state).cards.some((c) => !real(c, claim.rank));
    const coda = lied ? { de: 'Und das war gelogen!', en: 'And that was a lie!' } : { de: 'Alles ehrlich!', en: 'All of it true!' };
    return claim.seat === seat ? { de: `Geschafft! ${coda.de}`, en: `You did it! ${coda.en}` } : { de: `${s(claim.seat)} ist alles los. ${coda.de}`, en: `${s(claim.seat)} is done. ${coda.en}` };
  }

  /** Einsteigerhilfe: ein Satz, nur aus dem, was dieser Sitz selbst wissen kann. */
  function tip(state, seat) {
    const { claim, pick } = state;
    const hand = state.hands[seat];
    if (state.phase === 'zeig') return { de: 'Ist deine Karte falsch, nimmt der andere den Stapel. Ist sie echt, nimmst du ihn.', en: 'If your card is false, the other player takes the pile. If it is real, you do.' };
    if (state.heimlich && pick.length > 1) return { de: 'Eine Karte mehr, als du sagst. Zweifelt jemand, fliegt es auf.', en: 'One card more than you say. If someone doubts, you are caught.' };
    if (!claim) {
      if (stuck(state, seat)) return { de: 'Du kommst erst wieder dran, wenn du einen Stapel nimmst oder jemand anders eröffnet.', en: 'You have to wait until you take a pile or somebody else leads.' };
      if (rules(state).asse && !pick.length && hand.some((c) => rank(c) === 'A')) return { de: 'Asse darf niemand ansagen. Schmuggle sie als etwas anderes hinein.', en: 'Aces may not be claimed. Smuggle them in as something else.' };
      if (!pick.length) return { de: 'Du darfst schwindeln: Die Karten liegen verdeckt, nur die Ansage hören alle.', en: 'You may cheat: the cards stay face down, the others only hear your claim.' };
      return pick.every((c) => rank(c) === rank(pick[0])) ? { de: 'Gold ist die Wahrheit, alles andere ist geschwindelt.', en: 'Gold is the truth, anything else is a lie.' }
        : { de: 'Eine falsche Karte zwischen echten fällt am wenigsten auf.', en: 'A false card among true ones is the hardest to spot.' };
    }
    const all = exist(state); const plain = all === 4; const next = claims(state);
    const own = plain ? count(hand, claim.rank) : hand.filter((c) => real(c, claim.rank)).length;
    const { de: kings, en: kingsEn } = many(2, claim.rank);
    const plural = { de: kings.split(' ')[1], en: kingsEn.split(' ')[1] };
    const held = own ? many(own, claim.rank) : null;
    const acc = own === 1 ? { de: held.de.replace(/^ein (Bube|König)$/, (_, x) => `einen ${x === 'Bube' ? 'Buben' : x}`), en: held.en } : held;
    const total = said(state);
    if (pick.length && state.phase === 'play') {
      if (!next.some((r) => mayLay(state, seat, r))) return { de: 'Deine letzten Karten müssen wahr sein. Behalt eine übrig oder zweifle.', en: 'Your last cards have to be true. Keep one back, or doubt.' };
      if (next.length > 1) return { de: 'Such aus, welcher Wert am besten zu deinen Karten passt.', en: 'Choose the rank that suits your cards best.' };
      const wrong = pick.filter((c) => !real(c, next[0])).length;
      if (!wrong) return { de: 'Das ist ehrlich. Wer daran zweifelt, nimmt den Stapel.', en: 'That is honest. Whoever doubts it takes the pile.' };
      return { de: 'Das ist geschwindelt. Fliegt es auf, nimmst du den ganzen Stapel.', en: 'That is a lie. If you are caught, you take the whole pile.' };
    }
    if (possible(state, seat) < claim.n) {
      if (!plain) return { de: `Du weißt, wo die ${plural.de} stecken: Das kann nicht stimmen.`, en: `You know where the ${plural.en} are: this cannot be true.` };
      if (own + claim.n > 4) return { de: `Du hast selbst ${acc.de}, also kann das nicht stimmen.`, en: `You hold ${acc.en} yourself, so this cannot be true.` };
      const had = own + laidBy(state, seat);
      if (had + claim.n > 4) return { de: `${had === 4 ? 'Alle' : up(['', 'eine', 'zwei', 'drei'][had])}${had === 4 ? '' : ' der'} vier ${plural.de} hattest du selbst, also kann das nicht stimmen.`, en: `${had === 4 ? 'All' : up(word(had, 'en'))} of the four ${plural.en} were yours, so this cannot be true.` };
      return { de: `Du weißt, wo die ${plural.de} stecken: Das kann nicht stimmen.`, en: `You know where the ${plural.en} are: this cannot be true.` };
    }
    if (!state.hands[claim.seat].length) return { de: 'Das waren die letzten Karten. Glaubst du es, ist die Runde vorbei.', en: 'Those were the last cards. If you believe it, the round is over.' };
    if (total > all) return { de: `Es wurden schon ${word(total, 'de')} ${plural.de} angesagt, es gibt aber nur ${word(all, 'de')}.`, en: `${up(word(total, 'en'))} ${plural.en} have been claimed, but there are only ${word(all, 'en')}.` };
    if (state.phase === 'frage' && (rules(state).ansage !== 'gleich' || !plain)) return { de: 'Zweifelst du zu Unrecht, nimmst du den ganzen Stapel.', en: 'If you doubt wrongly, you take the whole pile.' };
    if (rules(state).ansage !== 'gleich' || !plain) return follow(hand, next);
    if (state.phase === 'frage') return own ? { de: `Du hast selbst ${acc.de}. Zweifelst du falsch, nimmst du den Stapel.`, en: `You hold ${acc.en} yourself. Doubt wrongly and you take the pile.` } : { de: 'Zweifelst du zu Unrecht, nimmst du den ganzen Stapel.', en: 'If you doubt wrongly, you take the whole pile.' };
    if (own) return { de: `Du hast selbst ${acc.de} und kannst ganz ehrlich nachlegen.`, en: `You hold ${acc.en} and can add to the pile honestly.` };
    return { de: `Du hast nichts davon. Leg etwas anderes als ${one(claim.rank).de} dazu oder zweifle.`, en: `You have none. Slip in something else as ${/^[aeiou]/.test(WORDS[claim.rank][3]) ? 'an' : 'a'} ${WORDS[claim.rank][3]}, or doubt.` };
  }

  /** Was kann ich zu den Werten nachlegen, die jetzt an der Reihe sind? */
  function follow(hand, next) {
    const have = next.filter((r) => hand.some((c) => real(c, r))); const names = (lang) => either(next.map((r) => one(r)[lang]), lang);
    return have.length ? { de: `Jetzt heißt es ${names('de')}, und das kannst du ehrlich legen.`, en: `Next is ${names('en')}, and you can play that honestly.` } : { de: `Jetzt heißt es ${names('de')}. Du hast nichts davon: Schwindle oder zweifle.`, en: `Next is ${names('en')}. You have none of it: bluff or doubt.` };
  }

  /** Halber Satz zum Tipp-Knopf, ebenfalls nur aus eigenem Wissen. */
  function explain(state, seat, actionId) {
    const [verb, arg] = actionId.split(':');
    const { claim, pick } = state;
    const hand = state.hands[seat];
    if (verb === 'passe') return claim ? { de: 'so gehst du kein Risiko ein', en: 'that way you take no risk' } : { de: 'anders geht es gerade nicht', en: 'there is no other way right now' };
    if (verb === 'zeig') return { de: 'von hinten sehen alle gleich aus', en: 'they all look the same from behind' };
    if (verb === 'heimlich') return { de: 'eine Karte mehr fällt selten auf', en: 'one extra card is rarely noticed' };
    if (verb === 'vier') return { de: 'so wirst du vier Karten ohne Risiko los', en: 'that sheds four cards without any risk' };
    if (verb === 'zweifel') {
      const own = count(hand, claim.rank); const plain = exist(state) === 4;
      if (plain && own + claim.n > 4) return { de: `du hast ja selbst ${own === 4 ? 'alle vier' : word(own, 'de')} davon`, en: `you hold ${own === 4 ? 'all four' : word(own, 'en')} of them yourself` };
      const had = own + laidBy(state, seat);
      if (plain && had + claim.n > 4) return { de: `${had === 4 ? 'alle vier' : ['', 'eine', 'zwei', 'drei'][had]} davon hattest du selbst`, en: `${had === 4 ? 'all four' : word(had, 'en')} of them were yours` };
      if (possible(state, seat) < claim.n) return { de: 'du weißt, wo die echten stecken', en: 'you know where the real ones are' };
      if (!state.hands[claim.seat].length) return { de: 'sonst ist die Runde vorbei', en: 'otherwise the round is over' };
      if (said(state) > exist(state)) return { de: 'so viele gibt es davon gar nicht', en: 'there are not that many of them' };
      return { de: 'das klingt zu schön, um wahr zu sein', en: 'it sounds too good to be true' };
    }
    if (verb === 'glaub') return { de: 'ein falscher Zweifel kostet dich den Stapel', en: 'a wrong doubt costs you the pile' };
    if (verb === 'raus') return { de: 'davon weißt du zu wenig', en: 'you know too little about these' };
    if (verb === 'wahl') {
      if (pick.includes(arg)) return { de: 'die behältst du besser', en: 'you had better keep that one' };
      if (claim) return claims(state).some((r) => real(arg, r)) ? { de: 'die ist echt, da kann nichts passieren', en: 'that one is real, nothing can go wrong' } : { de: 'die wirst du so am leichtesten los', en: 'this is the easiest way to get rid of it' };
      return count(hand, rank(arg)) > 1 ? { de: 'davon hast du mehrere', en: 'you have several of these' } : { de: 'die brauchst du am wenigsten', en: 'you need that one least' };
    }
    if (verb === 'mehr') return { de: 'dein bester Schwindel steht noch nicht da', en: 'your best bluff is not on the list yet' };
    const r = arg || claims(state)[0];
    if (state.heimlich) return { de: 'so wirst du eine Karte mehr los, als du sagst', en: 'that sheds one card more than you say' };
    if (pick.every((c) => real(c, r))) return { de: 'das ist die reine Wahrheit', en: 'that is the plain truth' };
    return pick.some((c) => real(c, r)) ? { de: 'das ist nur halb gelogen', en: 'that is only half a lie' } : { de: 'das merkt hoffentlich keiner', en: 'hopefully nobody notices' };
  }

  return {
    /* 1. Alle Karten verteilen. */
    setup(ctx) {
      const n = ctx.players;
      const o = ctx.options; const r = {}; for (const id in GRUND) r[id] = o[id] ?? GRUND[id];
      const small = o.karten === '32' || o.karten === '64' || (o.karten === 'auto' && n === 3); const copies = o.karten === '64' || o.karten === '104' ? 2 : 1;
      const cards = kit.buildDeck({ ...ctx.manifest.deck, copies }).filter((c) => !small || SMALL.includes(rank(c))); for (let j = 0; j < r.joker; j++) cards.push(`X${(j % 2) + 1}.${j >> 1}`);
      const hands = Array.from({ length: n }, () => []);
      kit.shuffle(cards, ctx.rng).forEach((c, i) => hands[(ctx.dealer + 1 + i) % n].push(c));
      ctx.emit({ type: 'deal' });
      const state = {
        cards, ranks: [...ORDER].filter((x) => !small || SMALL.includes(x)), hands,
        regeln: r, je: 4 * copies, limit: r.anzahl === 1 ? 40 : cards.length > 60 || r.bisletzter ? 36 : REVEALS, weg: [], platz: [], frech: false,
        everyone: ctx.options.zweifeln === 'alle', quads: !!ctx.options.vierlinge,
        gone: [], reveals: 0, lays: 0, record: hands.map(() => ({ lies: 0, truths: 0 })), reason: null, winners: [], know: [], took: hands.map(() => 0),   // took: wie oft jeder den Stapel genommen hat
        gelogen: hands.map(() => 0), ertappt: hands.map(() => 0),   // wie oft jeder gelogen und andere dabei erwischt hat
      };
      open(state, (ctx.dealer + 1) % n);
      knowDeal(state);
      return state;
    },

    /* 2. Wer ist dran? In „frage“ alle, die sich noch nicht entschieden haben, jeder in seinem Tempo. */
    turn: (state) => (state.phase === 'play' ? state.turn : state.phase === 'frage' ? state.wait : state.phase === 'zeig' ? state.doubter : null),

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
      if (phase === 'zeig') return seat === state.doubter ? last(state).cards.map((_, i) => ({ id: `zeig:${i}`, card: `?last${state.lays}-${i}-0`, tap: 'one', title: { de: `Karte ${i + 1} aufdecken`, en: `Turn up card ${i + 1}` } })) : [];
      if (phase !== 'play' || seat !== state.turn) return [];
      if (stuck(state, seat)) return [{ id: 'passe', label: { de: 'Weitergeben', en: 'Pass the lead on' }, tone: 'muted' }];
      const hand = state.hands[seat]; const next = claims(state); const rule = rules(state); const top = most(state) + (state.heimlich ? 1 : 0); const n = pick.length - (sneaks(state, seat) ? 1 : 0);
      const actions = sorted(hand).filter((c) => pick.length < top || pick.includes(c)).map((card) => ({ id: `wahl:${card}`, card, selected: pick.includes(card) }));
      if (!pick.length && state.quads) {
        const r = quads(sorted(hand)).find((x) => x !== claim?.rank && !(rule.asse && x === 'A'));   // immer nur einen, der nächste folgt danach
        if (r) actions.push({ id: `vier:${r}`, label: { de: `Vier ${WORDS[r][2]} ablegen`, en: `Discard four ${WORDS[r][4]}` }, tone: 'blue' });
      }
      if (claim) {
        const names = { de: either(next.map((r) => one(r).de), 'de'), en: either(next.map((r) => WORDS[r][4]), 'en') };
        const group = hand.length > ROW || actions.some((a) => !a.selected && !a.card) || pick.length ? null : { de: `Karten als ${names.de} dazulegen, oder:`, en: `Add cards as ${names.en}, or:` };
        const first = next.length > 1 ? mainRank(pick, next) : next[0];
        if (pick.length) for (const r of [first, ...next.filter((x) => x !== first)]) if (mayLay(state, seat, r)) actions.push({ id: next.length > 1 ? `leg:${r}` : 'leg', label: next.length > 1 ? { de: `${n} × ${one(r).de}`, en: `${n} × ${one(r).en}` } : { de: `${n} × ${one(r).de} legen`, en: `Play ${n} × ${one(r).en}` }, tone: r === first ? 'gold' : 'blue', pace: 1.8 });
        actions.push(group ? { ...no, group } : no);
        if (rule.passen) actions.push({ id: 'passe', label: { de: 'Passen', en: 'Pass' }, tone: 'muted' });
      } else if (pick.length) {
        const may = next.filter((r) => mayLay(state, seat, r)); const main = mainRank(pick, may.length ? may : next);
        const long = state.ranks.length < 9;                                   // 32 Karten: Platz für ganze Wörter
        if (may.length) actions.push({ id: `leg:${main}`, label: { de: `${n} × ${one(main).de}`, en: `${n} × ${one(main).en}` }, tone: 'gold', pace: 1.8 });
        // Geschwindelt wird am besten mit Werten, die man selbst hat. Der Rest steckt hinter „Mehr“, damit es zwei Reihen bleiben.
        const others = may.filter((r) => r !== main);
        const near = (r) => count(pick, r) * 10 + count(hand, r);
        const few = others.length <= FEW || state.more ? others : others.slice().sort((a, b) => near(b) - near(a)).slice(0, FEW - 1);
        for (const r of others) if (few.includes(r)) actions.push({ id: `leg:${r}`, label: long && 'JQKA'.includes(r) ? one(r) : sign(r), tone: 'blue', pace: 1.8 });
        if (few.length < others.length) actions.push({ id: 'mehr', label: { de: 'Mehr', en: 'More' }, tone: 'muted' });
      }
      if (rule.mehrlegen && pick.length && hand.length > 2 && pick.length < hand.length) actions.push({ id: 'heimlich', label: { de: 'Heimlich eine mehr', en: 'Sneak one extra' }, tone: 'muted', quiet: true, selected: !!state.heimlich });
      return actions;
    },

    /** Ohne Spielhilfe: Die letzten Karten müssen stimmen, auch wenn der Knopf dafür nicht da ist. */
    tempting(state, seat) {
      if (state.phase !== 'play' || seat !== state.turn || !state.pick.length || stuck(state, seat)) return [];
      return claims(state).filter((r) => !mayLay(state, seat, r)).slice(0, 1).map((r) => ({ id: state.claim && claims(state).length < 2 ? 'leg' : `leg:${r}`, label: { de: `${state.pick.length} × ${one(r).de}`, en: `${state.pick.length} × ${one(r).en}` }, tone: 'gold', why: { de: 'Die letzten Karten müssen stimmen', en: 'Your last cards have to be true' } }));
    },

    /* 5. Eine Aktion ausführen. */
    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(':');
      if (verb === 'wahl') { state.pick = state.pick.includes(arg) ? state.pick.filter((c) => c !== arg) : [...state.pick, arg]; if (!state.pick.length || state.pick.length >= state.hands[seat].length) state.heimlich = false; } else if (verb === 'heimlich') { state.heimlich = !state.heimlich; if (!state.heimlich) state.pick = state.pick.slice(0, most(state)); } else if (verb === 'mehr') state.more = true;
      else if (verb === 'passe') pass(state, seat, ctx);
      else if (verb === 'zeig') { const lying = last(state); lying.cards = [lying.cards[+arg], ...lying.cards.filter((_, i) => i !== +arg)]; state.phase = 'auf'; } else if (verb === 'leg') lay(state, seat, arg || claims(state)[0], ctx);
      else if (verb === 'zweifel') doubt(state, seat, ctx);
      else if (verb === 'drehen') turnCard(state, ctx);
      else if (verb === 'nehmen') take(state, ctx);
      else if (verb === 'ende') {
        const who = state.claim.seat;
        if (rules(state).bisletzter) { if (!state.platz.length) state.frech = last(state).cards.some((c) => !real(c, state.claim.rank)); putAway(state, ctx); open(state, nextSeat(state, who)); }
        done(state, who, ctx);
      } else if (verb === 'vier') {
        const four = state.hands[seat].filter((c) => rank(c) === arg).slice(0, 4); state.hands[seat] = state.hands[seat].filter((c) => !four.includes(c));
        state.off = (state.off || []).concat(four); if (!state.je || state.off.filter((c) => rank(c) === arg).length >= state.je) state.gone.push(arg);
        learn(state, (_, m, card) => (four.includes(card) ? 0 : m));
        ctx.emit({ type: 'say', sound: 'done', seat, text: { de: `Vier ${WORDS[arg][2]} weg!`, en: `Four ${WORDS[arg][4]}, gone!` } });
        ctx.emit({ type: 'bonus', seat, text: '−4' });
        if (!state.hands[seat].length) done(state, seat, ctx, 'vier');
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
      const { hands, winners, reason } = state; if (rules(state).bisletzter) return byPlace(state);
      const n = hands.length;
      const behind = (i) => hands.filter((h) => h.length > hands[i].length).length;
      const points = hands.map((_, i) => (winners.includes(i) ? 2 * (reason === 'bremse' ? behind(i) : n - 1) : behind(i)));
      const order = hands.map((_, i) => i).sort((a, b) => hands[a].length - hands[b].length || a - b);
      const names = winners.map((i) => `{s${i}}`).join(', ');
      const title = reason === 'bremse' ? { de: `${state.reveals >= REVEALS ? `Schluss nach ${state.reveals} Zweifeln` : 'Niemand kann mehr'}. Kleinste Hand: ${names}`, en: `${state.reveals >= REVEALS ? `${state.reveals} doubts, that is it` : 'Nobody can go on'}. Smallest hand: ${names}` } : { de: `Alle Karten los: ${names}`, en: `All cards gone: ${names}` };
      const notes = [{ de: 'Der Sieg bringt zwei Punkte je Mitspieler. Alle anderen bekommen einen Punkt für jeden, der mehr Karten übrig hat.', en: 'Winning is worth two points per opponent. Everybody else gets one point for each player with more cards left.' }];
      const bluff = reason === 'legen' && state.phase === 'end' && state.pile.length > 0 && last(state).seat === winners[0] && last(state).cards.some((c) => !real(c, state.claim.rank));   // besondere Erfolge (paket.json, feats)
      const feats = hands.map((_, i) => { const free = state.took?.[i] === 0; const nose = state.ertappt?.[i] > 2 && 'spuernase'; return (reason === 'bremse' || !winners.includes(i) ? [nose] : [bluff && 'frech', free && 'nie', bluff && free && 'meister', state.gelogen?.[i] === 0 && 'ehrlich', nose]).filter(Boolean); });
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
      const mine = phase === 'frage' ? state.wait.includes(seat) : phase === 'zeig' ? seat === state.doubter : phase === 'play' && seat === state.turn;
      const verdict = phase === 'urteil'; const rule = rules(state); const size = (i) => (i === seat ? hands[i].length : handSize(state, i));

      const seats = hands.map((h, i) => {
        const badges = []; const held = size(i); const place = rule.bisletzter ? state.platz.indexOf(i) : -1;
        if (place >= 0) badges.push({ text: { de: `${place + 1}. Platz`, en: `Place ${place + 1}` }, tone: place ? 'green' : 'gold' });
        else if (i !== seat) {
          // Ab sechs Spielern steht die Zahl auf dem Handy schon auf dem Bild
          if (held === 1) badges.push({ text: crowd ? { de: 'letzte!', en: 'last!' } : { de: 'Letzte Karte!', en: 'Last card!' }, tone: 'red' });
          else if (n < 6) badges.push({ text: crowd ? String(held) : cardsText(held), tone: 'muted' });
          if (claim?.seat === i && !verdict) badges.push({ text: crowd ? { de: `${claim.n}×${sign(claim.rank).de}`, en: `${claim.n}×${sign(claim.rank).en}` } : { de: `${claim.n} × ${one(claim.rank).de}`, en: `${claim.n} × ${one(claim.rank).en}` }, tone: 'blue' });
          if (verdict && claim.seat === i) badges.push({ text: state.lie ? { de: 'gelogen', en: 'lied' } : { de: 'ehrlich', en: 'honest' }, tone: state.lie ? 'red' : 'green' });
          if ((phase === 'auf' || phase === 'zeig' || verdict) && state.doubter === i) badges.push({ text: { de: 'zweifelt', en: 'doubts' }, tone: 'gold' });
        }
        return { cards: held, badges };
      });

      const total = pileSeen(state, seat);
      const zones = hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat ? sorted(h).map((c) => show(c)) : hide(size(i), `h${i}-`) }));
      if (claim) {
        const top = last(state); const cards = shownAll(state) || top.seat === seat ? top.cards : top.cards.slice(0, claim.n);
        const under = total - cards.length;
        zones.push({ id: 'stapel', kind: 'stack', ...(under ? { label: { de: 'Stapel', en: 'Pile' } } : {}), cards: hide(Math.min(3, under), 'pile'), count: under });
        zones.push({
          id: 'gelegt', kind: 'row',
          label: { de: `Angeblich ${claim.n} × ${one(claim.rank).de}`, en: `Supposedly ${claim.n} × ${one(claim.rank).en}` },
          cards: cards.map((c, i) => (i < state.shown ? show(c, { by: top.seat, ...(state.lie && real(c, claim.rank) ? { dim: true } : {}) }) : { ...hide(1, `last${state.lays}-${i}-`)[0], by: top.seat })),
        });
      } else zones.push({ id: 'stapel', kind: 'stack', cards: [], count: 0 });

      const facts = [];
      if (claim) {
        if (rule.ansage === 'gleich') facts.push({ label: { de: 'Wert', en: 'Rank' }, value: one(claim.rank) }); else { const next = claims(state); const list = (lang) => (next.length > 1 ? either(next.map((r) => sign(r)[lang]), lang) : one(next[0])[lang]); facts.push({ label: { de: 'Jetzt', en: 'Next' }, value: { de: list('de'), en: list('en') } }); }
        facts.push({ label: { de: 'Angesagt', en: 'Claimed' }, value: { de: `${said(state)}, es gibt ${exist(state)}`, en: `${said(state)}, ${exist(state)} exist` } });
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
      const left = (state.limit || REVEALS) - state.reveals;
      if (left <= NEAR && phase !== 'end') facts.push({ label: { de: 'Zweifel übrig', en: 'Doubts left' }, value: String(left) });

      const idle = rule.bisletzter && seat >= 0 && phase !== 'end' && state.platz.includes(seat);
      return { phase, prompt: prompt(state, seat), tip: mine ? tip(state, seat) : null, seats, zones, facts, ...(idle ? { idle: true } : {}) };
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
      if (seat !== s.turn) { s.pick = []; s.more = false; s.heimlich = false; }
      const index = new Map(s.cards.map((c, i) => [c, i]));
      // Heimlich zu viel gelegte Karten kennt niemand: Sie gelten für die anderen als noch auf der Hand
      if (rules(s).mehrlegen) s.pile.forEach((x, j) => { if (x.seat !== seat && s.hands[x.seat].length && !(shownAll(s) && j === s.pile.length - 1)) while (x.cards.length > laidN(x)) s.hands[x.seat].push(x.cards.pop()); });
      // Alle Plätze, deren Karte seat nicht sicher kennt: [Liste, Stelle, Bit des Orts]
      const spots = [];
      s.hands.forEach((h, i) => { if (i !== seat) h.forEach((c, k) => { if (know[index.get(c)] !== HAND(i)) spots.push([h, k, HAND(i)]); }); });
      s.pile.forEach((x, j) => {
        if (x.seat === seat) return;
        const open = j === s.pile.length - 1 ? s.shown : 0;
        x.cards.forEach((c, k) => { if (k >= open) spots.push([x.cards, k, LAID(x.seat)]); });
      });
      (s.weg || []).forEach((c, k) => { if (know[index.get(c)] !== WEG) spots.push([s.weg, k, WEG]); });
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

    /* Für ai.js: Die KI rechnet mit denselben Regeln. */
    rules, claims, exist, real, most, laidN, laidRank,
  };

  /** Bis zum Letzten gespielt: Punkte nach Platz. */
  function byPlace(state) {
    const { hands, platz } = state; const n = hands.length; const rest = hands.map((_, i) => i).filter((i) => !platz.includes(i)).sort((a, b) => hands[a].length - hands[b].length || a - b); const order = [...platz, ...rest];
    const points = Array(n).fill(0); order.forEach((s, i) => { points[s] = n - 1 - i; }); const first = order[0];
    const free = state.took?.[first] === 0; const good = platz.length ? [state.frech && 'frech', free && 'nie', state.frech && free && 'meister', state.gelogen?.[first] === 0 && 'ehrlich'].filter(Boolean) : []; const feats = hands.map((_, i) => [...(i === first ? good : []), ...(state.ertappt?.[i] > 2 ? ['spuernase'] : [])]);
    return {
      points, winners: [first], aside: order.slice(1, -1), title: { de: `Letzter Platz: {s${order.at(-1)}}`, en: `Last place: {s${order.at(-1)}}` },
      ...(feats.some((f) => f.length) ? { feats } : {}),
      lines: order.map((s, i) => ({ label: { de: `${i + 1}. {s${s}}`, en: `${i + 1}. {s${s}}` }, value: hands[s].length ? cardsText(hands[s].length) : { de: 'fertig', en: 'done' } })),
      heads: points.map((p) => (p === n - 1 ? { de: 'Du bist Erster', en: 'You come first' } : p ? { de: `Du bist auf Platz ${n - p}`, en: `You finish in place ${n - p}` } : { de: 'Du bist Letzter', en: 'You come last' })),
    };
  }
};
