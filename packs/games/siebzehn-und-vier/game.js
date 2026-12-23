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
 * state.open[sitz]:   Karten liegen offen. Alles andere ist geheim.
 * state.coins, debt:  Guthaben und Nachschub vom Tisch. Gewertet wird coins − debt.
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

  const worth = (card) => kit.eyes(card) || Number(rank(card));
  const total = (hand) => kit.sum(hand, worth);
  const isFire = (hand) => hand.length === 2 && hand.every((c) => rank(c) === 'A');

  const punters = (state) => state.coins.map((_, k) => (state.bank + k) % state.coins.length).slice(1);   // ab dem Nachbarn der Bank
  const inPlay = (state) => punters(state).filter((s) => ['steht', 'ein'].includes(state.status[s]));
  /** So viel darf jeder höchstens setzen, damit die Bank alle auszahlen kann. */
  const cover = (state) => Math.floor(state.coins[state.bank] / (state.coins.length - 1));
  const stakesFor = (state, seat) => PURSE[state.start].steps.filter((n) => n <= Math.min(state.coins[seat], cover(state)));

  /** Karten, die seat nicht kennt: alles, was weder offen liegt noch in der eigenen Hand steckt. */
  const unseen = (state, seat) => state.stock.concat(...state.hands.filter((_, i) => i !== seat && !state.open[i]));
  /** Wie viele davon würden seat überkaufen? */
  function risk(state, seat) {
    const cards = unseen(state, seat); const room = GOAL - total(state.hands[seat]);
    const bad = cards.filter((c) => worth(c) > room).length;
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
    state.turn = null;
    state.wait = punters(state);
    state.phase = 'setzen';
    if (!state.blind) giveAll(state);
  }
  function giveAll(state) { for (const s of [...punters(state), state.bank]) state.hands[s].push(state.stock.pop()); }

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
    if (isFire(hand)) {
      lay(state, seat, 'feuer', ctx);
      ctx.emit({ type: 'bonus', sound: 'fire', seat, text: { de: 'Feuer!', en: 'Fire!' }, value: state.stakes[seat] * state.feuer });
      pay(state, state.bank, seat, state.stakes[seat] * state.feuer);
      state.fires += 1;
    } else if (total(hand) === GOAL) exact(state, seat, ctx);
  }

  /** Deckt ein Blatt auf und hält kurz an, damit es alle sehen. */
  function lay(state, seat, status, ctx) {
    state.open[seat] = true; state.status[seat] = status; state.phase = 'pause';
    ctx.emit({ type: 'flip' });
  }
  function exact(state, seat, ctx) {
    lay(state, seat, 'ein', ctx);
    state.exact += 1;
    ctx.emit({ type: 'bonus', seat, text: '21!' });
  }

  /** Prüft das Blatt der Bank, nachdem eine Karte dazugekommen ist. */
  function bankCheck(state, ctx) {
    const seat = state.bank; const sum = total(state.hands[seat]);
    state.phase = 'bank';
    if (isFire(state.hands[seat])) { ctx.emit({ type: 'bonus', seat, sound: 'fire', text: { de: 'Feuer!', en: 'Fire!' } }); state.phase = 'zeigen'; } else if (sum === GOAL) { ctx.emit({ type: 'bonus', seat, sound: 'done', text: '21!' }); state.phase = 'zeigen'; } else if (sum > GOAL) { ctx.emit({ type: 'say', sound: 'bust', seat, text: { de: 'Überkauft!', en: 'Bust!' } }); state.phase = 'zeigen'; }
  }

  const bankFire = (state) => isFire(state.hands[state.bank]);
  const bankBust = (state) => !bankFire(state) && total(state.hands[state.bank]) > GOAL;
  /** Schlägt das Blatt von seat die Bank? Gleichstand gehört der Bank. */
  const beats = (state, seat) => !bankFire(state) && (bankBust(state) || total(state.hands[seat]) > total(state.hands[state.bank]));

  /** Deckt das nächste Blatt auf und rechnet es ab. */
  function settle(state, ctx) {
    const seat = inPlay(state).find((s) => !state.delta[s]);
    if (seat === undefined) { finish(state, ctx); return; }
    const won = beats(state, seat); const n = state.stakes[seat];
    if (!state.open[seat]) ctx.emit({ type: 'flip' });
    state.open[seat] = true;
    pay(state, won ? state.bank : seat, won ? seat : state.bank, n);
    ctx.emit({ type: 'bonus', seat, sound: won ? 'bonus' : 'bust', text: won ? `+${n}` : `−${n}` });
  }

  /** Besondere Erfolge (paket.json, feats) aus dem Blatt, das gerade zu Ende ist. */
  function honour(state, s) {
    const h = state.hands[s]; state.feats ||= state.hands.map(() => []); if (state.delta[s] <= 0) return; const five = s !== state.bank && h.length >= 5;
    for (const [id, ok] of [['feuer', isFire(h)], ['fuenf', five], ['genau', five && total(h) === GOAL]]) if (ok && !state.feats[s].includes(id)) state.feats[s].push(id);
  }
  function finish(state) {
    const { bank, delta } = state; const n = delta.length;
    delta.forEach((_, s) => honour(state, s));
    state.open = state.open.map(() => true);
    state.phase = 'fertig'; state.turn = null; state.wait = delta.map((_, i) => i);
    delta.forEach((d, s) => { if (d > state.best.n) state.best = { seat: s, n: d }; });
    if (state.wandern === 'reihum') state.next = (bank + 1) % n;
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
    const { phase, bank, turn } = state; const hand = state.hands[seat] || []; const mine = total(hand);
    const banker = seat === bank; const other = seat >= 0 && !banker;
    const ask = { de: `Du hast ${mine}. Noch eine Karte oder genug?`, en: `You have ${mine}. Another card or enough?` };
    const house = total(state.hands[bank]);

    if (phase === 'setzen') {
      if (banker) return { de: 'Du hältst die Bank. Die anderen setzen.', en: 'You hold the bank. The others are staking.' };
      if (state.wait.includes(seat)) return state.blind ? { de: 'Wie viel setzt du blind?', en: 'How much do you stake blind?' } : { de: `Dein Start: ${cardName(hand[0]).de}. Wie viel setzt du?`, en: `You start with the ${cardName(hand[0]).en}. Your stake?` };
      return other ? { de: 'Dein Einsatz steht. Die anderen überlegen noch.', en: 'Your stake is in. The others are still thinking.' } : { de: 'Die Einsätze werden gemacht', en: 'Stakes are being placed' };
    }
    if (phase === 'geben') return state.blind ? { de: 'Die ersten zwei Karten kommen', en: 'Here come the first two cards' } : { de: 'Die zweite Karte kommt', en: 'Here comes the second card' };
    if (phase === 'spiel') {
      if (seat === turn) return ask;
      return banker ? { de: `{s${turn}} ist dran. Du spielst zuletzt.`, en: `{s${turn}} is up. You play last.` } : { de: `{s${turn}} ist dran`, en: `{s${turn}} is up` };
    }
    if (phase === 'pause') {
      const sum = total(state.hands[turn]); const me = seat === turn;
      if (state.status[turn] === 'feuer') { const n = coins(state.delta[turn]); return me ? { de: `Feuer! Deine zwei Asse bringen sofort ${n.de}.`, en: `Fire! Your two aces pay ${n.en} at once.` } : { de: `Feuer! Zwei Asse für {s${turn}}`, en: `Fire! Two aces for {s${turn}}` }; }
      if (state.status[turn] === 'ein') return me ? { de: 'Genau 21! Mehr geht nicht.', en: 'Exactly 21! You cannot do better.' } : { de: `Genau 21 für {s${turn}}`, en: `Exactly 21 for {s${turn}}` };
      return me ? { de: `${sum}: überkauft. Dein Einsatz geht an die Bank.`, en: `${sum}: bust. Your stake goes to the bank.` } : { de: `{s${turn}} ist mit ${sum} überkauft`, en: `{s${turn}} went bust with ${sum}` };
    }
    if (phase === 'decken') return banker ? { de: 'Alle sind fertig. Jetzt spielst du offen.', en: 'Everyone is done. Now you play in the open.' } : { de: `Alle sind fertig. {s${bank}} deckt auf.`, en: `Everyone is done. {s${bank}} turns the cards up.` };
    if (phase === 'bank') return banker ? ask : { de: `Die Bank hat ${house}. Reicht das {s${bank}}?`, en: `The bank has ${house}. Is that enough for {s${bank}}?` };
    if (phase === 'zieht') return banker ? { de: `Du hast ${house} und nimmst noch eine …`, en: `You have ${house} and take another …` } : { de: `Die Bank hat ${house} und nimmt noch eine …`, en: `The bank has ${house} and takes another …` };
    if (phase === 'zeigen') {
      const who = banker ? { de: 'Deine Bank', en: 'Your bank' } : { de: 'Die Bank', en: 'The bank' };
      if (bankFire(state)) return { de: `Feuer! ${who.de} hat zwei Asse und kassiert.`, en: `Fire! ${who.en} has two aces and collects.` };
      if (bankBust(state)) return { de: `${who.de} ist mit ${house} überkauft und zahlt aus.`, en: `${who.en} is bust with ${house} and pays up.` };
      if (house === GOAL) return { de: `${who.de} hat genau 21. Das schlägt alle.`, en: `${who.en} has exactly 21. That beats everyone.` };
      return { de: `${who.de} bleibt bei ${house}. Wer hat mehr?`, en: `${who.en} stays on ${house}. Who has more?` };
    }

    /* Blatt vorbei: das Ergebnis aus Sicht des Sitzes */
    if (seat < 0) return { de: `Blatt ${state.blatt} ist vorbei`, en: `Hand ${state.blatt} is over` };
    const d = state.delta[seat]; const n = coins(Math.abs(d));
    if (banker) return d > 0 ? { de: `Deine Bank gewinnt ${n.de}.`, en: `Your bank wins ${n.en}.` } : d < 0 ? { de: `Deine Bank verliert ${n.de}.`, en: `Your bank loses ${n.en}.` } : { de: 'Deine Bank kommt genau auf null raus.', en: 'Your bank breaks even.' };
    if (state.status[seat] === 'feuer') return { de: `Feuer! Du gewinnst ${n.de}.`, en: `Fire! You win ${n.en}.` };
    if (state.status[seat] === 'zuviel') return { de: `Überkauft mit ${mine}. Das kostet dich ${n.de}.`, en: `Bust with ${mine}. That costs you ${n.en}.` };
    if (bankFire(state)) return { de: `Zwei Asse bei der Bank. Du verlierst ${n.de}.`, en: `Two aces for the bank. You lose ${n.en}.` };
    if (bankBust(state)) return { de: `Die Bank ist überkauft. Du gewinnst ${n.de}!`, en: `The bank is bust. You win ${n.en}!` };
    if (d > 0) return { de: `${mine} schlägt ${house}. Du gewinnst ${n.de}!`, en: `${mine} beats ${house}. You win ${n.en}!` };
    if (mine === house) return { de: `${mine} gegen ${house}: Gleichstand gehört der Bank. Du verlierst ${n.de}.`, en: `${mine} against ${house}: the bank wins ties. You lose ${n.en}.` };
    return { de: `${mine} gegen ${house} reicht nicht. Du verlierst ${n.de}.`, en: `${mine} against ${house} is not enough. You lose ${n.en}.` };
  }

  /** Einsteigerhilfe: ein Satz zur Lage. Wer sie nicht braucht, schaltet sie in der App aus. */
  function tipFor(state, seat) {
    const { phase, bank } = state;
    if (phase === 'setzen') {
      if (seat === bank) return { de: 'Bei Gleichstand gewinnt die Bank. Dafür zahlt sie jeden aus, der näher an 21 kommt.', en: 'The bank wins ties. In return it pays everyone who gets closer to 21.' };
      if (!state.wait.includes(seat)) return null;
      if (state.blind) return { de: 'Du siehst deine Karten erst danach. Im Schnitt ist die Bank leicht im Vorteil.', en: 'You only see your cards afterwards. On average the bank has a slight edge.' };
      const v = worth(state.hands[seat][0]);
      if (v === 11) return { de: 'Ein Ass ist der beste Anfang. Hier lohnt sich ein hoher Einsatz.', en: 'An ace is the best start. A high stake is worth it here.' };
      if (v === 10) return { de: 'Die Zehn ist ein guter Anfang. Ein Ass dazu wären genau 21.', en: 'A ten is a good start. An ace with it would make exactly 21.' };
      if (v >= 8) return { de: 'Ein mittlerer Anfang. Die Bank ist leicht im Vorteil, also lieber vorsichtig setzen.', en: 'A middling start. The bank has a slight edge, so stake with care.' };
      return { de: 'Mit so einer Karte am Anfang gewinnt öfter die Bank. Setz lieber wenig.', en: 'The bank wins more often when you start with a card like this. Better stake little.' };
    }
    if ((phase === 'spiel' && seat === state.turn) || (phase === 'bank' && seat === bank)) {
      const r = risk(state, seat); const sum = total(state.hands[seat]);
      if (!r.bad) return { de: `Mit ${sum} kann dir keine Karte schaden. Zieh ruhig noch eine.`, en: `With ${sum} no card can hurt you. Go ahead and draw.` };
      const odds = { de: `Von ${r.all} unbekannten Karten ${r.bad === 1 ? 'wäre eine' : `wären ${r.bad}`} zu viel.`, en: `Of ${r.all} unseen cards, ${r.bad} would be too much.` };
      return seat === bank ? { de: `Gleichstand gewinnst du. ${odds.de}`, en: `You win ties. ${odds.en}` } : odds;
    }
    if (phase === 'fertig' && state.blatt < state.blaetter && state.next === seat && seat !== bank) return { de: 'Im nächsten Blatt hältst du die Bank. Dann spielen alle gegen dich.', en: 'You hold the bank in the next hand. Then everyone plays against you.' };
    return null;
  }

  function badgesFor(state, i, seat) {
    const { phase, status } = state; const n = state.coins.length; const other = i !== seat;   // schmale Schilder fremder Sitze: kurz fassen
    const badges = []; const sum = String(total(state.hands[i])); const over = phase === 'fertig' || phase === 'end';
    if (i === state.bank) badges.push({ text: { de: 'Bank', en: 'Bank' }, tone: 'gold' });
    if (status[i] === 'feuer') badges.push({ text: { de: 'Feuer!', en: 'Fire!' }, tone: 'gold' });
    else if (status[i] === 'ein') badges.push({ text: '21!', tone: 'gold' });
    else if (status[i] === 'zuviel') badges.push({ text: other && n > 3 ? sum : { de: `${sum}, überkauft`, en: `${sum}, bust` }, tone: 'red' });
    else if (state.open[i] && other && (i !== state.bank || over)) badges.push({ text: sum, tone: 'muted' });
    else if (status[i] === 'steht' && !state.delta[i] && (n < 5 || !other)) badges.push({ text: { de: 'steht', en: 'stands' }, tone: 'muted' });
    if (state.delta[i] && (i !== state.bank || over)) badges.push({ text: state.delta[i] > 0 ? `+${state.delta[i]}` : `−${-state.delta[i]}`, tone: state.delta[i] > 0 ? 'green' : 'red' });
    else if (state.stakes[i]) badges.push({ text: other && n > (status[i] === 'steht' ? 3 : 4) ? String(state.stakes[i]) : { de: `setzt ${state.stakes[i]}`, en: `stakes ${state.stakes[i]}` }, tone: 'blue' });
    return badges;
  }

  return {
    /* 1. Runde beginnen. Guthaben und Nachschub wandern über carry von Runde zu Runde mit. */
    setup(ctx) {
      const n = ctx.players; const start = PURSE[ctx.options.guthaben] ? ctx.options.guthaben : 50;
      const old = ctx.carry && ctx.carry.coins.length === n ? ctx.carry : null;
      const purse = old ? old.coins.slice() : new Array(n).fill(start);
      const debt = old ? old.debt.slice() : new Array(n).fill(0);
      const state = {
        phase: 'setzen', start, blind: !!ctx.options.blind, feuer: ctx.options.feuer, wandern: ctx.options.bank, deck: ctx.manifest.deck,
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
      return state.phase === 'spiel' ? state.turn : state.phase === 'bank' ? state.bank : null;
    },

    /* 3. Was macht der Tisch von selbst? Alles, was spannend aufgedeckt werden soll. */
    auto(state) {
      switch (state.phase) {
        case 'geben': return { id: 'geben', delay: 500 };
        case 'pause': return { id: 'pause', delay: state.coins.length > 4 ? 950 : 1200 };
        case 'decken': return { id: 'decken', delay: 900 };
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
        return stakesFor(state, seat).map((n) => ({ id: `setze:${n}`, label: String(n), tone: 'gold', group }));
      }
      if (seat !== (phase === 'spiel' ? state.turn : phase === 'bank' ? state.bank : null)) return [];
      return [
        ...(state.stock.length ? [{ id: 'karte', label: { de: 'Karte', en: 'Card' }, tone: 'blue', pace: 1.4 }] : []),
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
        if (!state.wait.length) state.phase = 'geben';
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
      } else if (verb === 'ziehen') {
        state.hands[state.bank].push(state.stock.pop());
        ctx.emit({ type: 'flip' });
        bankCheck(state, ctx);
      } else if (verb === 'zeigen') settle(state, ctx);
      else if (verb === 'weiter') {
        state.wait = state.wait.filter((s) => s !== seat);
        if (state.wait.length) return;
        if (state.blatt >= state.blaetter) state.phase = 'end'; else deal(state, ctx);
      } else if (verb === 'genug') {
        ctx.emit({ type: 'say', sound: 'pass', seat, text: { de: 'Genug', en: 'Enough' } });
        if (state.phase === 'bank') state.phase = 'zeigen'; else { state.status[seat] = 'steht'; advance(state, ctx); }
      } else if (verb === 'karte') {
        ctx.emit({ type: 'say', seat, text: { de: 'Karte!', en: 'Card!' } });
        if (state.phase === 'bank') { state.phase = 'zieht'; return; }
        const hand = state.hands[seat]; hand.push(state.stock.pop());
        ctx.emit({ type: 'deal' });
        if (total(hand) === GOAL) exact(state, seat, ctx);
        else if (total(hand) > GOAL) {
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
      else if (!over) facts.push({ label: { de: 'Auf dem Spiel', en: 'At stake' }, value: String(kit.sum(punters(state).filter((s) => !state.delta[s]), (s) => state.stakes[s])) });
      if (seat >= 0 && state.debt[seat] && (phase === 'setzen' || over)) facts.push({ label: { de: 'Nachschub', en: 'Top-up' }, value: `−${state.debt[seat]}` });

      let score = null;
      const house = total(state.hands[bank]);
      if (centre) score = seat >= 0 ? { left: total(state.hands[seat]), op: ':', right: house, leftLabel: { de: 'Du', en: 'You' }, rightLabel: { de: 'Bank', en: 'Bank' } } : { left: house, op: '/', right: GOAL, leftLabel: { de: 'Bank', en: 'Bank' }, rightLabel: { de: 'Ziel', en: 'Goal' } };
      else if (seat >= 0 && state.hands[seat].length) score = { left: total(state.hands[seat]), op: '/', right: GOAL, leftLabel: { de: 'Du hast', en: 'You have' }, rightLabel: { de: 'Ziel', en: 'Goal' } };

      return {
        phase, dealer: null, prompt: promptFor(state, seat), tip: tipFor(state, seat), zones, facts, score,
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
      const fits = (h) => total(h) < GOAL && !isFire(h);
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
      const [verb] = actionId.split(':'); const hand = state.hands[seat];
      if (verb === 'setze') {
        if (state.blind) return { de: 'ohne Karte ist die Bank leicht im Vorteil', en: 'without a card the bank has a slight edge' };
        const name = cardName(hand[0]); const v = worth(hand[0]);
        return v >= 10 ? { de: `mit ${name.de} fängst du gut an`, en: `the ${name.en} is a good start` } : v >= 8 ? { de: `${name.de} ist nur ein mittlerer Anfang`, en: `the ${name.en} is only a middling start` } : { de: `mit ${name.de} am Anfang ist die Bank im Vorteil`, en: `starting with the ${name.en} favours the bank` };
      }
      if (verb !== 'karte' && verb !== 'genug') return null;
      const sum = total(hand); const r = risk(state, seat); const o = often(r.p);
      if (!r.bad) return { de: `mit ${sum} kann dir nichts passieren`, en: `nothing can go wrong with ${sum}` };
      if (verb === 'karte' && r.p > 0.48) return { de: `mit ${sum} gewinnst du selten, da lohnt sich das Risiko`, en: `${sum} rarely wins, so the risk is worth it` };
      return verb === 'karte'
        ? { de: `mit ${sum} gewinnst du selten, und ${r.p < 0.17 ? '' : 'nur '}${o.de} ist zu viel`, en: `${sum} rarely wins, and ${r.p < 0.17 ? '' : 'only '}${o.en} is too much` }
        : { de: `bei ${sum} ${o.many ? 'sind' : 'ist'} ${o.de} zu viel`, en: `with ${sum}, ${o.en} would be too much` };
    },
  };
};
