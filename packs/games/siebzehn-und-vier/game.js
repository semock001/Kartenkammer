/*
 * Siebzehn und Vier (17+4). Lizenz: AGPL-3.0-only.
 *
 * Alle spielen gegen die Bank, und die Bank wandert. Eine Runde der App besteht
 * aus mehreren Blättern: so vielen, dass jeder gleich oft an der Bank sitzt.
 *
 * Ablauf eines Blatts (state.phase):
 *   setzen → geben → spiel ⇄ pause → decken → bank ⇄ zieht → zeigen → fertig
 *   setzen  alle außer der Bank setzen gleichzeitig (jeder kennt nur seine erste Karte)
 *   spiel   reihum „Karte“ oder „Genug“; pause hält kurz an, wenn etwas aufgedeckt wird
 *   bank    die Bank spielt zuletzt und offen; zieht ist der spannende Moment davor
 *   zeigen  ein Blatt nach dem anderen wird aufgedeckt und abgerechnet
 *   fertig  alle bestätigen, danach gibt das Spiel neu; am Ende der Runde: end
 *
 * state.status[sitz]: wartet, dran, steht, ein (genau 21), zuviel, feuer, bank
 *                     mit Hausregeln auch sieben (drei Siebenen), fuenf (fünf Karten), sofort (21 gewinnt gleich), aus (setzt aus)
 * state.open[sitz]:   Karten liegen offen. Alles andere ist geheim.
 * state.coins, debt:  Guthaben und Nachschub vom Tisch. Gewertet wird coins − debt.
 * state.regeln:       Hausregeln dieser Partie. state.allein: dieser Sitz spielt um die ganze Bank.
 */
export default (kit) => {
  const { rank, show, hide, cardName } = kit;
  const GOAL = 21;

  // Einsatzstufen, Nachschub und die Grenze, unter der es Nachschub gibt, je Startguthaben.
  const PURSE = {
    20: { steps: [1, 2, 5], more: 10, low: 3 },
    50: { steps: [1, 2, 5, 10], more: 20, low: 5 },
    100: { steps: [2, 5, 10, 20], more: 40, low: 10 },
  };

  // So wird ohne Hausregeln gespielt. Ältere Spielstände haben noch kein state.regeln.
  const NORMAL = { karten: '32', ass: 'elf', gleichstand: 'bank', einundzwanzig: 'bank', fuenf: 0, sieben: 0, kaufen: 'aus', ganzebank: false, regelbank: false, feuerbank: false };
  const rules = (state) => state.regeln || NORMAL;
  const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
  const deckFor = (deck, karten) => (karten?.startsWith('52') ? { ...deck, ranks: RANKS } : deck);

  /** Was eine Karte zählt: Bilder 2, 3 und 4, mit der Hausregel 10. Ein Ass erst einmal 11. */
  const worth = (card, R = NORMAL) => (R.karten.endsWith('z') && 'JQK'.includes(rank(card)) ? 10 : kit.eyes(card) || Number(rank(card)));
  /** Beste Summe. soft: Ein Ass zählt gerade 11, könnte aber auch 1 zählen (nur mit Hausregel). */
  function count(hand, R = NORMAL) {
    let sum = kit.sum(hand, (c) => worth(c, R)); let aces = R.ass === 'einself' ? hand.filter((c) => rank(c) === 'A').length : 0;
    while (sum > GOAL && aces) { sum -= 10; aces -= 1; }
    return { sum, soft: aces > 0 };
  }
  const total = (hand, R) => count(hand, R).sum;
  /** „16“ oder mit wandelbarem Ass „7 oder 17“. */
  const spoken = (hand, R) => { const { sum, soft } = count(hand, R); return soft && sum < GOAL ? { de: `${sum - 10} oder ${sum}`, en: `${sum - 10} or ${sum}` } : { de: String(sum), en: String(sum) }; };
  const isFire = (hand) => hand.length === 2 && hand.every((c) => rank(c) === 'A');
  /** Hausregeln: drei Siebenen, fünf Karten bis 21. */
  const isSeven = (hand, R) => R.sieben > 0 && hand.length === 3 && hand.every((c) => rank(c) === '7');
  const isFive = (hand, R) => R.fuenf > 0 && hand.length >= 5 && total(hand, R) <= GOAL;

  const punters = (state) => state.coins.map((_, k) => (state.bank + k) % state.coins.length).slice(1);   // ab dem Nachbarn der Bank
  const inPlay = (state) => punters(state).filter((s) => ['steht', 'ein'].includes(state.status[s]));
  /** So viel darf jeder höchstens setzen, damit die Bank alle auszahlen kann. */
  const cover = (state) => Math.floor(state.coins[state.bank] / (state.coins.length - 1));
  const stakesFor = (state, seat) => PURSE[state.start].steps.filter((n) => n <= Math.min(state.coins[seat], cover(state)));
  /** Hausregel „Karte kaufen“: So viel kommt zum Einsatz dazu, 0 heißt, es geht nicht. Auch danach muss die Bank alle auszahlen können. */
  function price(state, seat) {
    const { kaufen } = rules(state); const n = state.first?.[seat] || 0; const often = state.bought?.[seat] || 0;
    if (kaufen === 'aus' || (kaufen === 'einmal' && often) || onlyOne(state) !== null) return 0;
    const open = kit.sum(punters(state).filter((s) => ['wartet', 'dran', 'steht', 'ein'].includes(state.status[s])), (s) => state.stakes[s]);
    return state.stakes[seat] + n <= state.coins[seat] && open + n <= state.coins[state.bank] ? n : 0;
  }
  /** Wer allein um die ganze Bank spielt, sonst null. */
  const onlyOne = (state) => state.allein ?? null;

  /** Karten, die seat nicht kennt: alles, was weder offen liegt noch in der eigenen Hand steckt. */
  const unseen = (state, seat) => state.stock.concat(...state.hands.filter((_, i) => i !== seat && !state.open[i]));
  /** Wie viele davon würden seat überkaufen? */
  function risk(state, seat) {
    const R = rules(state); const cards = unseen(state, seat); const hand = state.hands[seat];
    const bad = cards.filter((c) => total([...hand, c], R) > GOAL).length;
    return { bad, all: cards.length, p: cards.length ? bad / cards.length : 1 };
  }

  /* ---------------------------------------------------------------- */
  /* Ablauf                                                             */
  /* ---------------------------------------------------------------- */
  function pay(state, from, to, n) {
    state.coins[from] -= n; state.coins[to] += n;
    state.delta[from] -= n; state.delta[to] += n;
  }

  /** Neues Blatt: Nachschub prüfen, mischen, erste Karte geben. */
  function deal(state, ctx) {
    const n = state.coins.length; const { steps, more, low } = PURSE[state.start];
    state.blatt += 1;
    state.bank = state.next;
    ctx.emit({ type: 'deal' });
    for (let s = 0; s < n; s++) {
      const need = s === state.bank ? Math.max(low, steps[0] * (n - 1)) : low;
      let got = 0;
      while (state.coins[s] < need) { state.coins[s] += more; state.debt[s] += more; got += more; }
      if (got) ctx.emit({ type: 'bonus', sound: 'stake', seat: s, text: { de: 'Nachschub', en: 'Top-up' }, value: got });
    }
    state.stock = kit.shuffle(kit.buildDeck(state.deck), ctx.rng);
    state.hands = state.coins.map(() => []);
    state.open = state.coins.map(() => false);
    state.stakes = state.coins.map(() => 0);
    state.delta = state.coins.map(() => 0);
    state.status = state.coins.map((_, s) => (s === state.bank ? 'bank' : 'wartet'));
    state.turn = null; state.settled = []; state.allein = null; state.call = [];
    state.first = state.coins.map(() => 0); state.bought = state.coins.map(() => 0);
    state.wait = punters(state);
    state.phase = 'setzen';
    if (!state.blind) giveAll(state);
  }
  function giveAll(state) { for (const s of [...punters(state), state.bank]) if (state.status[s] !== 'aus') state.hands[s].push(state.stock.pop()); }

  /** Alle haben gesetzt. Hausregel: Wer um die ganze Bank spielt, spielt allein. Rufen es mehrere, gilt der Erste nach der Bank. */
  function stakesIn(state, ctx) {
    const seat = punters(state).find((s) => state.call?.includes(s));
    if (seat !== undefined) {
      state.allein = seat;
      for (const s of punters(state)) { state.stakes[s] = s === seat ? state.coins[state.bank] : 0; if (s !== seat) state.status[s] = 'aus'; }
      ctx.emit({ type: 'bonus', seat, sound: 'announce', text: { de: 'Um die Bank!', en: 'For the bank!' }, value: state.stakes[seat] });
    }
    state.first = state.stakes.slice();
    state.phase = 'geben';
  }

  /** Der Nächste ist dran. Sind alle fertig, kommt die Bank oder gleich die Abrechnung. */
  function advance(state, ctx) {
    const seat = punters(state).find((s) => state.status[s] === 'wartet');
    if (seat === undefined) {
      state.turn = null;
      if (inPlay(state).length) state.phase = 'decken'; else finish(state, ctx);
      return;
    }
    state.turn = seat; state.phase = 'spiel'; state.status[seat] = 'dran';
    const hand = state.hands[seat];
    if (isFire(hand)) { state.fires += 1; atOnce(state, seat, 'feuer', state.feuer, ctx); } else if (total(hand, rules(state)) === GOAL) exact(state, seat, ctx);
  }

  const WORDS = { feuer: { de: 'Feuer!', en: 'Fire!' }, sieben: { de: 'Drei Siebenen!', en: 'Three sevens!' }, fuenf: { de: 'Fünf Karten!', en: 'Five cards!' }, sofort: '21!' };
  /** Dieses Blatt gewinnt sofort: Die Bank zahlt den Einsatz mal so viel. Wer um die ganze Bank spielt, bekommt nie mehr als die Bank. */
  function atOnce(state, seat, status, times, ctx) {
    const n = state.stakes[seat] * (onlyOne(state) === null ? times : 1);
    lay(state, seat, status, ctx);
    ctx.emit({ type: 'bonus', sound: status === 'feuer' ? 'fire' : 'done', seat, text: WORDS[status], value: n });
    pay(state, state.bank, seat, n);
  }

  /** Deckt ein Blatt auf und hält kurz an, damit es alle sehen. */
  function lay(state, seat, status, ctx) {
    state.open[seat] = true; state.status[seat] = status; state.phase = 'pause';
    ctx.emit({ type: 'flip' });
  }
  function exact(state, seat, ctx) {
    const { einundzwanzig } = rules(state);
    state.exact += 1;
    if (einundzwanzig !== 'bank') { atOnce(state, seat, 'sofort', einundzwanzig === 'doppelt' ? 2 : 1, ctx); return; }
    lay(state, seat, 'ein', ctx);
    ctx.emit({ type: 'bonus', seat, text: '21!' });
  }

  /** Hausregel „Bank nach festen Regeln“: Bis 16 zieht sie, ab 17 bleibt sie stehen. */
  const bankMust = (state) => state.stock.length > 0 && total(state.hands[state.bank], rules(state)) < 17;

  /** Prüft das Blatt der Bank, nachdem eine Karte dazugekommen ist. */
  function bankCheck(state, ctx) {
    const seat = state.bank; const R = rules(state); const sum = total(state.hands[seat], R); const special = bankTop(state);
    state.phase = 'bank';
    if (special) { ctx.emit({ type: 'bonus', seat, sound: 'done', text: WORDS[special] }); state.phase = 'zeigen'; } else if (isFire(state.hands[seat])) { ctx.emit({ type: 'bonus', seat, sound: 'fire', text: { de: 'Feuer!', en: 'Fire!' } }); state.phase = 'zeigen'; } else if (sum === GOAL) { ctx.emit({ type: 'bonus', seat, sound: 'done', text: '21!' }); state.phase = 'zeigen'; } else if (sum > GOAL) { ctx.emit({ type: 'say', sound: 'bust', seat, text: { de: 'Überkauft!', en: 'Bust!' } }); state.phase = 'zeigen'; }
  }

  const bankFire = (state) => isFire(state.hands[state.bank]);
  const bankBust = (state) => !bankFire(state) && total(state.hands[state.bank], rules(state)) > GOAL;
  /** Hausregeln gelten auch für die Bank: Drei Siebenen und fünf Karten schlagen alles, was noch im Spiel ist. */
  const bankTop = (state) => { const h = state.hands[state.bank]; const R = rules(state); return isSeven(h, R) ? 'sieben' : isFive(h, R) ? 'fuenf' : null; };
  /** Schlägt das Blatt von seat die Bank? 1 ja, -1 nein, 0 Einsatz zurück. Gleichstand gehört der Bank, außer die Hausregel sagt etwas anderes. */
  function duel(state, seat) {
    const R = rules(state); if (bankFire(state) || bankTop(state)) return -1;
    const mine = total(state.hands[seat], R); const house = total(state.hands[state.bank], R);
    return bankBust(state) || mine > house ? 1 : mine === house && R.gleichstand === 'zurueck' ? 0 : -1;
  }

  /** Deckt das nächste Blatt auf und rechnet es ab. */
  function settle(state, ctx) {
    const seat = inPlay(state).find((s) => !state.delta[s] && !state.settled?.includes(s));
    if (seat === undefined) { finish(state, ctx); return; }
    const won = duel(state, seat); let n = state.stakes[seat];
    // Hausregel: Feuer der Bank kostet so viel, wie es sonst bringt, aber nie mehr, als man hat.
    if (won < 0 && bankFire(state) && rules(state).feuerbank && onlyOne(state) === null) n = Math.max(n, Math.min(n * state.feuer, state.coins[seat]));
    if (!state.open[seat]) ctx.emit({ type: 'flip' });
    state.open[seat] = true; state.settled = [...(state.settled || []), seat];
    if (won) pay(state, won > 0 ? state.bank : seat, won > 0 ? seat : state.bank, n);
    ctx.emit({ type: 'bonus', seat, sound: won > 0 ? 'bonus' : won ? 'bust' : undefined, text: won > 0 ? `+${n}` : won ? `−${n}` : { de: 'Einsatz zurück', en: 'Stake back' } });
  }

  /** Besondere Erfolge (paket.json, feats) aus dem Blatt, das gerade zu Ende ist. */
  function honour(state, s) {
    const h = state.hands[s]; state.feats ||= state.hands.map(() => []); if (state.delta[s] <= 0) return; const five = s !== state.bank && h.length >= 5;
    for (const [id, ok] of [['feuer', isFire(h)], ['fuenf', five], ['genau', five && total(h, rules(state)) === GOAL], ['treffer', s !== state.bank && total(h, rules(state)) === GOAL], ['bank', s === state.bank && total(h, rules(state)) === GOAL && state.delta.length > 2 && state.delta.every((d, i) => i === s || d < 0)]]) if (ok && !state.feats[s].includes(id)) state.feats[s].push(id);
  }
  function finish(state) {
    const { bank, delta } = state; const n = delta.length;
    delta.forEach((_, s) => honour(state, s));
    state.open = state.open.map(() => true);
    state.phase = 'fertig'; state.turn = null; state.wait = delta.map((_, i) => i);
    delta.forEach((d, s) => { if (d > state.best.n) state.best = { seat: s, n: d }; });
    const lucky = state.wandern === 'feuer' ? punters(state).find((s) => delta[s] > 0 && ['feuer', 'sieben', 'ein', 'sofort'].includes(state.status[s])) : undefined;
    if (state.wandern === 'reihum' || (state.wandern === 'fest' && state.blatt >= state.blaetter)) state.next = (bank + 1) % n;
    else if (state.wandern === 'fest') state.next = bank;
    else if (state.wandern === 'feuer') state.next = lucky ?? bank;
    else if (delta[bank] < 0) state.next = punters(state).reduce((a, b) => (delta[b] > delta[a] ? b : a));
    else state.next = bank;
  }

  /* ---------------------------------------------------------------- */
  /* Texte                                                              */
  /* ---------------------------------------------------------------- */
  const coins = (n) => ({ de: `${n} ${n === 1 ? 'Münze' : 'Münzen'}`, en: `${n} ${n === 1 ? 'coin' : 'coins'}` });
  /** Wahrscheinlichkeit in Alltagssprache: „etwa jede zweite Karte“. many: braucht das Verb in der Mehrzahl. */
  function often(p) {
    const list = [[0.17, 'fast keine Karte', 'hardly any card'], [0.29, 'etwa jede vierte Karte', 'about one card in four'], [0.42, 'etwa jede dritte Karte', 'about one card in three'],
      [0.48, 'fast jede zweite Karte', 'nearly every second card'], [0.56, 'etwa jede zweite Karte', 'about every second card'], [0.71, 'etwa zwei von drei Karten', 'about two cards in three'], [0.78, 'etwa drei von vier Karten', 'about three cards in four'],
      [0.88, 'etwa vier von fünf Karten', 'about four cards in five'], [0.999, 'fast jede Karte', 'nearly every card'], [2, 'jede Karte', 'every card']];
    const [, de, en] = list.find(([max]) => p < max);
    return { de, en, many: p >= 0.56 && p < 0.88 };
  }

  function promptFor(state, seat) {
    const { phase, bank, turn } = state; const R = rules(state); const hand = state.hands[seat] || []; const mine = total(hand, R); const has = spoken(hand, R);
    const banker = seat === bank; const other = seat >= 0 && !banker; const only = onlyOne(state); const out = seat >= 0 && state.status[seat] === 'aus';
    const ask = { de: `Du hast ${has.de}. Noch eine Karte oder genug?`, en: `You have ${has.en}. Another card or enough?` };
    const house = total(state.hands[bank], R);

    if (phase === 'setzen') {
      if (banker) return { de: 'Du hältst die Bank. Die anderen setzen.', en: 'You hold the bank. The others are staking.' };
      if (state.wait.includes(seat)) return state.blind ? { de: 'Wie viel setzt du blind?', en: 'How much do you stake blind?' } : { de: `Dein Start: ${cardName(hand[0]).de}. Wie viel setzt du?`, en: `You start with the ${cardName(hand[0]).en}. Your stake?` };
      return other ? { de: 'Dein Einsatz steht. Die anderen überlegen noch.', en: 'Your stake is in. The others are still thinking.' } : { de: 'Die Einsätze werden gemacht', en: 'Stakes are being placed' };
    }
    if (phase === 'geben' && only !== null) return seat === only ? { de: `Du spielst allein um die ganze Bank: ${coins(state.stakes[only]).de}`, en: `You play alone for the whole bank: ${coins(state.stakes[only]).en}` } : { de: `{s${only}} spielt um die ganze Bank${out ? '. Du setzt aus.' : ''}`, en: `{s${only}} plays for the whole bank${out ? '. You sit out.' : ''}` };
    if (phase === 'geben') return state.blind ? { de: 'Die ersten zwei Karten kommen', en: 'Here come the first two cards' } : { de: 'Die zweite Karte kommt', en: 'Here comes the second card' };
    if (phase === 'spiel') {
      if (seat === turn) return ask;
      return banker ? { de: `{s${turn}} ist dran. Du spielst zuletzt.`, en: `{s${turn}} is up. You play last.` } : { de: `{s${turn}} ist dran`, en: `{s${turn}} is up` };
    }
    if (phase === 'pause') {
      const sum = total(state.hands[turn], R); const me = seat === turn; const won = coins(state.delta[turn]);
      if (state.status[turn] === 'sieben') return me ? { de: `Drei Siebenen! Das bringt sofort ${won.de}.`, en: `Three sevens! That pays ${won.en} at once.` } : { de: `Drei Siebenen für {s${turn}}`, en: `Three sevens for {s${turn}}` };
      if (state.status[turn] === 'fuenf') return me ? { de: `Fünf Karten und nicht über 21! Du gewinnst sofort ${won.de}.`, en: `Five cards and not over 21! You win ${won.en} at once.` } : { de: `Fünf Karten für {s${turn}}, das gewinnt sofort`, en: `Five cards for {s${turn}}, an instant win` };
      if (state.status[turn] === 'sofort') return me ? { de: `Genau 21! Du gewinnst sofort ${won.de}.`, en: `Exactly 21! You win ${won.en} at once.` } : { de: `Genau 21 für {s${turn}}, das gewinnt sofort`, en: `Exactly 21 for {s${turn}}, an instant win` };
      if (state.status[turn] === 'feuer') { const n = coins(state.delta[turn]); return me ? { de: `Feuer! Deine zwei Asse bringen sofort ${n.de}.`, en: `Fire! Your two aces pay ${n.en} at once.` } : { de: `Feuer! Zwei Asse für {s${turn}}`, en: `Fire! Two aces for {s${turn}}` }; }
      if (state.status[turn] === 'ein') return me ? { de: 'Genau 21! Mehr geht nicht.', en: 'Exactly 21! You cannot do better.' } : { de: `Genau 21 für {s${turn}}`, en: `Exactly 21 for {s${turn}}` };
      return me ? { de: `${sum}: überkauft. Dein Einsatz geht an die Bank.`, en: `${sum}: bust. Your stake goes to the bank.` } : { de: `{s${turn}} ist mit ${sum} überkauft`, en: `{s${turn}} went bust with ${sum}` };
    }
    if (phase === 'decken' && banker && R.regelbank) return { de: 'Alle sind fertig. Deine Bank deckt auf.', en: 'Everyone is done. Your bank turns the cards up.' };
    if (phase === 'decken') return banker ? { de: 'Alle sind fertig. Jetzt spielst du offen.', en: 'Everyone is done. Now you play in the open.' } : { de: `Alle sind fertig. {s${bank}} deckt auf.`, en: `Everyone is done. {s${bank}} turns the cards up.` };
    if (phase === 'bank' && R.regelbank) { const more = bankMust(state); const h = spoken(state.hands[bank], R); return more ? { de: `Die Bank hat ${h.de} und muss ziehen`, en: `The bank has ${h.en} and must draw` } : { de: `Die Bank hat ${h.de} und bleibt stehen`, en: `The bank has ${h.en} and stands` }; }
    if (phase === 'bank') return banker ? ask : { de: `Die Bank hat ${house}. Reicht das {s${bank}}?`, en: `The bank has ${house}. Is that enough for {s${bank}}?` };
    if (phase === 'zieht') return banker ? { de: `Du hast ${house} und nimmst noch eine …`, en: `You have ${house} and take another …` } : { de: `Die Bank hat ${house} und nimmt noch eine …`, en: `The bank has ${house} and takes another …` };
    if (phase === 'zeigen') {
      const who = banker ? { de: 'Deine Bank', en: 'Your bank' } : { de: 'Die Bank', en: 'The bank' };
      if (bankFire(state)) return { de: `Feuer! ${who.de} hat zwei Asse und kassiert.`, en: `Fire! ${who.en} has two aces and collects.` };
      if (bankBust(state)) return { de: `${who.de} ist mit ${house} überkauft und zahlt aus.`, en: `${who.en} is bust with ${house} and pays up.` };
      const top = bankTop(state);
      if (top) return top === 'sieben' ? { de: `${who.de} hat drei Siebenen und kassiert.`, en: `${who.en} has three sevens and collects.` } : { de: `${who.de} hat fünf Karten bis 21 und kassiert.`, en: `${who.en} has five cards up to 21 and collects.` };
      if (house === GOAL && R.gleichstand !== 'bank') return { de: `${who.de} hat genau 21. Nur wer auch 21 hat, bekommt den Einsatz zurück.`, en: `${who.en} has exactly 21. Only another 21 gets its stake back.` };
      if (house === GOAL) return { de: `${who.de} hat genau 21. Das schlägt alle.`, en: `${who.en} has exactly 21. That beats everyone.` };
      return { de: `${who.de} bleibt bei ${house}. Wer hat mehr?`, en: `${who.en} stays on ${house}. Who has more?` };
    }

    /* Blatt vorbei: das Ergebnis aus Sicht des Sitzes */
    if (seat < 0) return { de: `Blatt ${state.blatt} ist vorbei`, en: `Hand ${state.blatt} is over` };
    const d = state.delta[seat]; const n = coins(Math.abs(d));
    if (banker) return d > 0 ? { de: `Deine Bank gewinnt ${n.de}.`, en: `Your bank wins ${n.en}.` } : d < 0 ? { de: `Deine Bank verliert ${n.de}.`, en: `Your bank loses ${n.en}.` } : { de: 'Deine Bank kommt genau auf null raus.', en: 'Your bank breaks even.' };
    if (out) return { de: `Du hast ausgesetzt. {s${only}} hat allein um die Bank gespielt.`, en: `You sat out. {s${only}} played alone for the bank.` };
    if (state.status[seat] === 'feuer') return { de: `Feuer! Du gewinnst ${n.de}.`, en: `Fire! You win ${n.en}.` };
    if (state.status[seat] === 'sieben') return { de: `Drei Siebenen! Du gewinnst ${n.de}.`, en: `Three sevens! You win ${n.en}.` };
    if (state.status[seat] === 'fuenf') return { de: `Fünf Karten! Du gewinnst ${n.de}.`, en: `Five cards! You win ${n.en}.` };
    if (state.status[seat] === 'sofort') return { de: `Genau 21! Du gewinnst ${n.de}.`, en: `Exactly 21! You win ${n.en}.` };
    if (state.status[seat] === 'zuviel') return { de: `Überkauft mit ${mine}. Das kostet dich ${n.de}.`, en: `Bust with ${mine}. That costs you ${n.en}.` };
    if (bankFire(state)) return { de: `Zwei Asse bei der Bank. Du verlierst ${n.de}.`, en: `Two aces for the bank. You lose ${n.en}.` };
    if (bankTop(state) === 'sieben') return { de: `Drei Siebenen bei der Bank. Du verlierst ${n.de}.`, en: `Three sevens for the bank. You lose ${n.en}.` };
    if (bankTop(state)) return { de: `Fünf Karten bei der Bank. Du verlierst ${n.de}.`, en: `Five cards for the bank. You lose ${n.en}.` };
    if (bankBust(state)) return { de: `Die Bank ist überkauft. Du gewinnst ${n.de}!`, en: `The bank is bust. You win ${n.en}!` };
    if (d > 0) return { de: `${mine} schlägt ${house}. Du gewinnst ${n.de}!`, en: `${mine} beats ${house}. You win ${n.en}!` };
    if (!d) return { de: `${mine} gegen ${house}: Gleichstand, dein Einsatz kommt zurück.`, en: `${mine} against ${house}: a tie, you get your stake back.` };
    if (mine === house) return { de: `${mine} gegen ${house}: Gleichstand gehört der Bank. Du verlierst ${n.de}.`, en: `${mine} against ${house}: the bank wins ties. You lose ${n.en}.` };
    return { de: `${mine} gegen ${house} reicht nicht. Du verlierst ${n.de}.`, en: `${mine} against ${house} is not enough. You lose ${n.en}.` };
  }

  /** Einsteigerhilfe: ein Satz zur Lage. Wer sie nicht braucht, schaltet sie in der App aus. */
  function tipFor(state, seat) {
    const { phase, bank } = state; const R = rules(state); const ties = R.gleichstand === 'bank';
    if (phase === 'setzen') {
      if (seat === bank && R.regelbank) return { de: 'Deine Bank spielt von selbst: Bis 16 zieht sie, ab 17 bleibt sie stehen.', en: 'Your bank plays by itself: it draws up to 16 and stands from 17.' };
      if (seat === bank && !ties) return { de: 'Bei Gleichstand gibt die Bank den Einsatz zurück. Wer näher an 21 kommt, gewinnt.', en: 'In a tie the bank returns the stake. Whoever gets closer to 21 wins.' };
      if (seat === bank) return { de: 'Bei Gleichstand gewinnt die Bank. Dafür zahlt sie jeden aus, der näher an 21 kommt.', en: 'The bank wins ties. In return it pays everyone who gets closer to 21.' };
      if (!state.wait.includes(seat)) return null;
      if (state.blind) return { de: 'Du siehst deine Karten erst danach. Im Schnitt ist die Bank leicht im Vorteil.', en: 'You only see your cards afterwards. On average the bank has a slight edge.' };
      const v = worth(state.hands[seat][0], R);
      if (R.ganzebank && v === 11 && state.coins[seat] >= state.coins[bank]) return { de: 'Ein Ass ist der beste Anfang. Wenn du dich traust, spiel um die ganze Bank.', en: 'An ace is the best start. If you dare, play for the whole bank.' };
      if (v === 11) return { de: 'Ein Ass ist der beste Anfang. Hier lohnt sich ein hoher Einsatz.', en: 'An ace is the best start. A high stake is worth it here.' };
      if (v === 10 && R.karten.endsWith('z')) return { de: 'Zehn Punkte sind ein guter Anfang. Ein Ass dazu wären genau 21.', en: 'Ten points are a good start. An ace with them would make exactly 21.' };
      if (v === 10) return { de: 'Die Zehn ist ein guter Anfang. Ein Ass dazu wären genau 21.', en: 'A ten is a good start. An ace with it would make exactly 21.' };
      if (v >= 8) return { de: 'Ein mittlerer Anfang. Die Bank ist leicht im Vorteil, also lieber vorsichtig setzen.', en: 'A middling start. The bank has a slight edge, so stake with care.' };
      return { de: 'Mit so einer Karte am Anfang gewinnt öfter die Bank. Setz lieber wenig.', en: 'The bank wins more often when you start with a card like this. Better stake little.' };
    }
    if ((phase === 'spiel' && seat === state.turn) || (phase === 'bank' && seat === bank)) {
      const r = risk(state, seat); const { sum, soft } = count(state.hands[seat], R); const four = R.fuenf && state.hands[seat].length === 4 && r.bad;
      if (phase === 'bank' && R.regelbank) return null;
      if (soft) return { de: 'Dein Ass zählt 1 oder 11. Mit der nächsten Karte kannst du dich nicht überkaufen.', en: 'Your ace counts 1 or 11. The next card cannot bust you.' };
      if (four) return { de: `Eine fünfte Karte bis 21 gewinnt! Von ${r.all} unbekannten Karten wären ${r.bad} zu viel.`, en: `A fifth card up to 21 wins! Of ${r.all} unseen cards, ${r.bad} would be too much.` };
      if (!r.bad && price(state, seat)) return { de: `Mit ${sum} kann dir keine Karte schaden. Jetzt zu kaufen lohnt sich am ehesten.`, en: `With ${sum} no card can hurt you. This is the best time to buy.` };
      if (!r.bad) return { de: `Mit ${sum} kann dir keine Karte schaden. Zieh ruhig noch eine.`, en: `With ${sum} no card can hurt you. Go ahead and draw.` };
      const odds = { de: `Von ${r.all} unbekannten Karten ${r.bad === 1 ? 'wäre eine' : `wären ${r.bad}`} zu viel.`, en: `Of ${r.all} unseen cards, ${r.bad} would be too much.` };
      return seat === bank && ties ? { de: `Gleichstand gewinnst du. ${odds.de}`, en: `You win ties. ${odds.en}` } : odds;
    }
    if (phase === 'fertig' && state.blatt < state.blaetter && state.next === seat && seat !== bank) return { de: 'Im nächsten Blatt hältst du die Bank. Dann spielen alle gegen dich.', en: 'You hold the bank in the next hand. Then everyone plays against you.' };
    return null;
  }

  function badgesFor(state, i, seat) {
    const { phase, status } = state; const n = state.coins.length; const other = i !== seat;   // schmale Schilder fremder Sitze: kurz fassen
    const badges = []; const sum = String(total(state.hands[i], rules(state))); const over = phase === 'fertig' || phase === 'end';
    if (i === state.bank) badges.push({ text: { de: 'Bank', en: 'Bank' }, tone: 'gold' });
    if (status[i] === 'feuer') badges.push({ text: { de: 'Feuer!', en: 'Fire!' }, tone: 'gold' });
    else if (status[i] === 'sieben') badges.push({ text: '7 7 7', tone: 'gold' });
    else if (status[i] === 'fuenf') badges.push({ text: { de: '5 Karten', en: '5 cards' }, tone: 'gold' });
    else if (status[i] === 'aus') { if (!over) badges.push({ text: { de: 'setzt aus', en: 'sits out' }, tone: 'muted' }); } else if (status[i] === 'ein' || status[i] === 'sofort') badges.push({ text: '21!', tone: 'gold' });
    else if (status[i] === 'zuviel') badges.push({ text: other && n > 3 ? sum : { de: `${sum}, überkauft`, en: `${sum}, bust` }, tone: 'red' });
    else if (state.open[i] && other && (i !== state.bank || over)) badges.push({ text: sum, tone: 'muted' });
    else if (status[i] === 'steht' && !state.delta[i] && (n < 5 || !other)) badges.push({ text: { de: 'steht', en: 'stands' }, tone: 'muted' });
    if (state.delta[i] && (i !== state.bank || over)) badges.push({ text: state.delta[i] > 0 ? `+${state.delta[i]}` : `−${-state.delta[i]}`, tone: state.delta[i] > 0 ? 'green' : 'red' });
    else if (state.stakes[i]) badges.push({ text: other && n > (status[i] === 'steht' ? 3 : 4) ? String(state.stakes[i]) : { de: `setzt ${state.stakes[i]}`, en: `stakes ${state.stakes[i]}` }, tone: 'blue' });
    return badges;
  }

  return {
    tools: { rules, worth, count, isFire },                         // damit rechnet auch die KI

    /* 1. Runde beginnen. Guthaben und Nachschub wandern über carry von Runde zu Runde mit. */
    setup(ctx) {
      const n = ctx.players; const start = PURSE[ctx.options.guthaben] ? ctx.options.guthaben : 50;
      const old = ctx.carry && ctx.carry.coins.length === n ? ctx.carry : null;
      const purse = old ? old.coins.slice() : new Array(n).fill(start);
      const debt = old ? old.debt.slice() : new Array(n).fill(0);
      const state = {
        phase: 'setzen', start, blind: !!ctx.options.blind, feuer: ctx.options.feuer, wandern: ctx.options.bank, deck: deckFor(ctx.manifest.deck, ctx.options.karten),
        regeln: Object.fromEntries(Object.keys(NORMAL).map((id) => [id, ctx.options[id] ?? NORMAL[id]])),
        blatt: 0, blaetter: Math.ceil(5 / n) * n,                 // mindestens fünf Blätter, jeder gleich oft Bank
        coins: purse, debt, base: purse.map((c, i) => c - debt[i]), lent: debt.slice(),
        bank: ctx.dealer, next: ctx.dealer, best: { seat: null, n: 0 }, exact: 0, fires: 0,
      };
      deal(state, ctx);
      return state;
    },

    /* 2. Wer ist dran? Gesetzt und bestätigt wird gleichzeitig: Dann ist es eine Liste. */
    turn(state) {
      if (state.phase === 'setzen' || state.phase === 'fertig') return state.wait;
      return state.phase === 'spiel' ? state.turn : state.phase === 'bank' && !rules(state).regelbank ? state.bank : null;
    },

    /* 3. Was macht der Tisch von selbst? Alles, was spannend aufgedeckt werden soll. */
    auto(state) {
      switch (state.phase) {
        case 'geben': return { id: 'geben', delay: 500 };
        case 'pause': return { id: 'pause', delay: state.coins.length > 4 ? 950 : 1200 };
        case 'decken': return { id: 'decken', delay: 900 };
        case 'bank': return rules(state).regelbank ? { id: 'regel', delay: 1000 } : null;
        case 'zieht': return { id: 'ziehen', delay: 1000 };
        case 'zeigen': return { id: 'zeigen', delay: inPlay(state).length > 3 ? 600 : 950 };
        default: return null;
      }
    },

    /* 4. Was darf dieser Sitz? */
    legal(state, seat) {
      const { phase } = state;
      if (phase === 'fertig') return state.wait.includes(seat) ? [{ id: 'weiter', label: { de: 'Weiter', en: 'Continue' }, tone: 'gold', pace: 0.2 }] : [];
      if (phase === 'setzen') {
        if (!state.wait.includes(seat)) return [];
        const most = cover(state); const { steps } = PURSE[state.start];
        const group = most < steps.at(-1) && most < state.coins[seat] ? { de: `Dein Einsatz (die Bank deckt je ${most})`, en: `Your stake (the bank covers ${most} each)` } : { de: 'Dein Einsatz', en: 'Your stake' };
        const all = state.coins[state.bank];
        return [...stakesFor(state, seat).map((n) => ({ id: `setze:${n}`, label: String(n), tone: 'gold', group })),
          ...(rules(state).ganzebank && state.coins[seat] >= all ? [{ id: 'bankspiel', label: { de: `Um die ganze Bank: ${all}`, en: `For the whole bank: ${all}` }, tone: 'red', group }] : [])];
      }
      if (seat !== (phase === 'spiel' ? state.turn : phase === 'bank' && !rules(state).regelbank ? state.bank : null)) return [];
      const extra = phase === 'spiel' && state.stock.length ? price(state, seat) : 0;
      return [
        ...(state.stock.length ? [{ id: 'karte', label: { de: 'Karte', en: 'Card' }, tone: 'blue', pace: 1.4 }] : []),
        ...(extra ? [{ id: 'kaufen', label: { de: `Kaufen: +${extra}`, en: `Buy: +${extra}` }, tone: 'green', pace: 1.4 }] : []),
        { id: 'genug', label: { de: 'Genug', en: 'Enough' }, tone: 'gold', pace: 1.2 },
      ];
    },

    /* 5. Eine Aktion ausführen. state wird direkt geändert. */
    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(':');

      if (verb === 'setze') {
        state.stakes[seat] = Number(arg);
        state.wait = state.wait.filter((s) => s !== seat);
        ctx.emit({ type: 'say', sound: 'stake', seat, text: state.coins.length > 4 ? String(arg) : { de: `Ich setze ${arg}`, en: `I stake ${arg}` } });
        if (!state.wait.length) stakesIn(state, ctx);
      } else if (verb === 'bankspiel') {                            // die Karte nimmt man auf, gespielt wird erst, wenn alle gewählt haben
        state.call = [...(state.call || []), seat]; state.wait = state.wait.filter((s) => s !== seat);
        ctx.emit({ type: 'say', sound: 'stake', seat, text: { de: 'Um alles!', en: 'All of it!' } });
        if (!state.wait.length) stakesIn(state, ctx);
      } else if (verb === 'geben') {
        if (state.blind) giveAll(state);
        giveAll(state);
        ctx.emit({ type: 'deal' });
        advance(state, ctx);
      } else if (verb === 'pause') advance(state, ctx);
      else if (verb === 'decken') {
        state.open[state.bank] = true;
        ctx.emit({ type: 'flip' });
        bankCheck(state, ctx);
      } else if (verb === 'ziehen' || (verb === 'regel' && bankMust(state))) {
        state.hands[state.bank].push(state.stock.pop());
        ctx.emit({ type: 'flip' });
        bankCheck(state, ctx);
      } else if (verb === 'regel' && !bankMust(state)) state.phase = 'zeigen';
      else if (verb === 'zeigen') settle(state, ctx);
      else if (verb === 'weiter') {
        state.wait = state.wait.filter((s) => s !== seat);
        if (state.wait.length) return;
        if (state.blatt >= state.blaetter) state.phase = 'end'; else deal(state, ctx);
      } else if (verb === 'genug') {
        ctx.emit({ type: 'say', sound: 'pass', seat, text: { de: 'Genug', en: 'Enough' } });
        if (state.phase === 'bank') state.phase = 'zeigen'; else { state.status[seat] = 'steht'; advance(state, ctx); }
      } else if (verb === 'karte' || verb === 'kaufen') {
        const R = rules(state);
        if (verb === 'kaufen') { const n = price(state, seat); state.stakes[seat] += n; state.bought[seat] += 1; ctx.emit({ type: 'say', sound: 'stake', seat, text: { de: `Ich kaufe: +${n}`, en: `I buy: +${n}` } }); } else ctx.emit({ type: 'say', seat, text: { de: 'Karte!', en: 'Card!' } });
        if (state.phase === 'bank') { state.phase = 'zieht'; return; }
        const hand = state.hands[seat]; hand.push(state.stock.pop());
        ctx.emit({ type: 'deal' });
        if (isSeven(hand, R)) atOnce(state, seat, 'sieben', R.sieben, ctx);
        else if (isFive(hand, R)) atOnce(state, seat, 'fuenf', R.fuenf, ctx);
        else if (total(hand, R) === GOAL) exact(state, seat, ctx);
        else if (total(hand, R) > GOAL) {
          lay(state, seat, 'zuviel', ctx);
          pay(state, seat, state.bank, state.stakes[seat]);
          ctx.emit({ type: 'bonus', seat, text: `−${state.stakes[seat]}` });
        }
      }
    },

    /* 6. Ist die Runde vorbei? Punkte sind gewonnene und verlorene Münzen, zusammen immer null. */
    result(state) {
      if (state.phase !== 'end') return null;
      const points = state.coins.map((c, i) => c - state.debt[i] - state.base[i]);
      const top = Math.max(...points); const best = top > 0 ? points.map((_, i) => i).filter((i) => points[i] === top) : [];
      const winners = points.map((_, i) => i).filter((i) => points[i] > 0);   // wer im Plus ist, hat gewonnen
      const names = best.map((s) => `{s${s}}`).join(', ');
      const lines = [{ label: { de: 'Gespielte Blätter', en: 'Hands played' }, value: String(state.blaetter) }];
      if (state.best.seat !== null) lines.push({ label: { de: `Bestes Blatt: {s${state.best.seat}}`, en: `Best hand: {s${state.best.seat}}` }, value: `+${state.best.n}` });
      if (state.exact) lines.push({ label: { de: 'Genau 21 getroffen', en: 'Hit exactly 21' }, value: `${state.exact}×` });
      if (state.fires) lines.push({ label: { de: 'Feuer mit zwei Assen', en: 'Fire with two aces' }, value: `${state.fires}×` });
      state.debt.forEach((d, i) => { if (d > state.lent[i]) lines.push({ label: { de: `Nachschub für {s${i}}, zählt als Minus`, en: `Top-up for {s${i}}, counts as a loss` }, value: `−${d - state.lent[i]}` }); });
      return {
        points, winners, aside: points.map((_, i) => i).filter((i) => points[i] === 0),
        title: winners.length ? { de: `${names} vorn mit +${top}`, en: `${names} ahead with +${top}` } : { de: 'Alle gleichauf', en: 'All square' },
        lines, ...(state.feats?.some((f) => f.length) ? { feats: state.feats } : {}),
        ...(best.length === 1 ? { total: `+${top}`, totalSeat: best[0] } : {}),
        carry: { coins: state.coins.slice(), debt: state.debt.slice() },
        nextDealer: state.next,
      };
    },

    /* 7. Was sieht dieser Sitz? Fremde Karten nur, wenn sie offen liegen. */
    view(state, seat) {
      const { phase, bank, blatt, blaetter } = state;
      const bankOpen = state.open[bank]; const over = phase === 'fertig' || phase === 'end';
      const centre = bankOpen && seat !== bank;                    // die offene Bank liegt groß in der Mitte
      const zones = state.hands.map((h, i) => ({
        id: `hand${i}`, kind: 'hand', owner: i,
        cards: i === bank && centre ? [] : i === seat || state.open[i] ? h.map((c) => show(c)) : hide(h.length, `h${i}-`),
      }));
      if (centre) zones.push({ id: 'bank', kind: 'row', label: { de: 'Bank', en: 'Bank' }, cards: state.hands[bank].map((c) => show(c, { by: bank })) });
      else if (state.stock.length) zones.push({ id: 'stapel', kind: 'stack', label: { de: 'Stapel', en: 'Stock' }, cards: hide(1, 'stapel'), count: state.stock.length });

      // Neben der Summe ist auf dem Handy Platz für zwei kurze Angaben.
      const facts = []; const stake = state.stakes[seat]; const last = blatt >= blaetter;
      if (phase === 'setzen' || seat < 0 || seat === bank || last) facts.push({ label: { de: 'Blatt', en: 'Hand' }, value: `${blatt}/${blaetter}` });
      else if (!over && stake) facts.push({ label: { de: 'Einsatz', en: 'Stake' }, value: String(stake) });
      if (over && !last) facts.splice(0, 1, { label: { de: 'Nächste Bank', en: 'Next bank' }, seat: state.next });
      else if (seat !== bank) facts.push({ label: { de: 'Bank', en: 'Bank' }, seat: bank });
      else if (!over) facts.push({ label: { de: 'Auf dem Spiel', en: 'At stake' }, value: String(kit.sum(punters(state).filter((s) => !state.delta[s] && !state.settled?.includes(s)), (s) => state.stakes[s])) });
      if (seat >= 0 && state.debt[seat] && (phase === 'setzen' || over)) facts.push({ label: { de: 'Nachschub', en: 'Top-up' }, value: `−${state.debt[seat]}` });

      let score = null;
      const R = rules(state); const house = total(state.hands[bank], R);
      if (centre) score = seat >= 0 ? { left: total(state.hands[seat], R), op: ':', right: house, leftLabel: { de: 'Du', en: 'You' }, rightLabel: { de: 'Bank', en: 'Bank' } } : { left: house, op: '/', right: GOAL, leftLabel: { de: 'Bank', en: 'Bank' }, rightLabel: { de: 'Ziel', en: 'Goal' } };
      else if (seat >= 0 && state.hands[seat].length) score = { left: total(state.hands[seat], R), op: '/', right: GOAL, leftLabel: { de: 'Du hast', en: 'You have' }, rightLabel: { de: 'Ziel', en: 'Goal' } };

      return {
        phase, dealer: null, prompt: promptFor(state, seat), tip: tipFor(state, seat), zones, facts, score,
        ...(seat >= 0 && state.status[seat] === 'aus' && !over ? { idle: 'turn' } : {}),   // spielt einer um die ganze Bank, darf man vorspulen
        seats: state.hands.map((h, i) => ({ cards: h.length, coins: state.coins[i], badges: badgesFor(state, i, seat) })),
      };
    },

    /*
     * 8. Für die KI: alles neu verteilen, was seat nicht kennt. Wer steht oder gerade
     *    zieht, hat sicher höchstens 20 und keine zwei Asse, sonst lägen die Karten offen.
     *    Deshalb wird nur getauscht, solange das weiter stimmt.
     */
    determinize(state, seat, rng) {
      const s = kit.clone(state);
      const hidden = s.hands.map((_, i) => i).filter((i) => i !== seat && !s.open[i]);
      const bound = hidden.filter((i) => s.status[i] === 'steht' || s.status[i] === 'dran');
      const free = hidden.filter((i) => !bound.includes(i));
      const pool = kit.shuffle([...s.stock, ...free.flatMap((i) => s.hands[i])], rng);
      const R = rules(state); const fits = (h) => total(h, R) < GOAL && !isFire(h);
      for (let pass = 0; pass < 12; pass++) {
        for (const i of bound) for (let k = 0; k < s.hands[i].length; k++) {
          const hand = s.hands[i]; const at = Math.floor(rng() * (pool.length + 6));
          if (at < pool.length) {                                   // Karte aus dem Rest
            [hand[k], pool[at]] = [pool[at], hand[k]];
            if (!fits(hand)) [hand[k], pool[at]] = [pool[at], hand[k]];
          } else {                                                  // oder von einem anderen, der steht
            const other = s.hands[bound[Math.floor(rng() * bound.length)]]; const m = Math.floor(rng() * other.length);
            if (other === hand) continue;
            [hand[k], other[m]] = [other[m], hand[k]];
            if (!fits(hand) || !fits(other)) [hand[k], other[m]] = [other[m], hand[k]];
          }
        }
      }
      for (const i of free) s.hands[i] = pool.splice(0, s.hands[i].length);
      s.stock = kit.shuffle(pool, rng);
      return s;
    },

    /* 9. Begründet den Tipp-Knopf in einem halben Satz. */
    explain(state, seat, actionId) {
      const [verb] = actionId.split(':'); const hand = state.hands[seat]; const R = rules(state);
      if (verb === 'bankspiel') return state.blind || worth(hand[0], R) < 10 ? { de: 'das ist sehr gewagt', en: 'that is very daring' } : { de: `mit ${cardName(hand[0]).de} hast du gute Aussichten, und es geht um alles`, en: `the ${cardName(hand[0]).en} gives you good chances, and everything is at stake` };
      if (verb === 'setze') {
        if (state.blind) return { de: 'ohne Karte ist die Bank leicht im Vorteil', en: 'without a card the bank has a slight edge' };
        const name = cardName(hand[0]); const v = worth(hand[0], R);
        return v >= 10 ? { de: `mit ${name.de} fängst du gut an`, en: `the ${name.en} is a good start` } : v >= 8 ? { de: `${name.de} ist nur ein mittlerer Anfang`, en: `the ${name.en} is only a middling start` } : { de: `mit ${name.de} am Anfang ist die Bank im Vorteil`, en: `starting with the ${name.en} favours the bank` };
      }
      if (verb !== 'karte' && verb !== 'genug' && verb !== 'kaufen') return null;
      const { sum, soft } = count(hand, R); const r = risk(state, seat); const o = often(r.p);
      if (verb === 'kaufen') return r.p < 0.4 ? { de: `mit ${sum} hast du gute Aussichten, da lohnt sich mehr Einsatz`, en: `${sum} gives you good chances, so a higher stake is worth it` } : { de: `mit ${sum} ist das gewagt`, en: `that is daring with ${sum}` };
      if (soft) return verb === 'karte' ? { de: 'mit dem Ass kannst du dich nicht überkaufen', en: 'with the ace you cannot go bust' } : { de: `${sum} ist ein starkes Blatt`, en: `${sum} is a strong hand` };
      if (verb === 'karte' && R.fuenf && hand.length === 4 && r.bad) return { de: 'die fünfte Karte kann sofort gewinnen', en: 'the fifth card may win at once' };
      if (!r.bad) return { de: `mit ${sum} kann dir nichts passieren`, en: `nothing can go wrong with ${sum}` };
      if (verb === 'karte' && r.p > 0.48) return { de: `mit ${sum} gewinnst du selten, da lohnt sich das Risiko`, en: `${sum} rarely wins, so the risk is worth it` };
      return verb === 'karte'
        ? { de: `mit ${sum} gewinnst du selten, und ${r.p < 0.17 ? '' : 'nur '}${o.de} ist zu viel`, en: `${sum} rarely wins, and ${r.p < 0.17 ? '' : 'only '}${o.en} is too much` }
        : { de: `bei ${sum} ${o.many ? 'sind' : 'ist'} ${o.de} zu viel`, en: `with ${sum}, ${o.en} would be too much` };
    },
  };
};
