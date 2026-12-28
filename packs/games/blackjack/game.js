/*
 * Blackjack. Lizenz: AGPL-3.0-only.
 *
 * Alle spielen gegen die Bank, nie gegeneinander. Die Bank ist kein Sitz, sie liegt
 * als eigene Zone in der Mitte. Eine Runde der App besteht aus mehreren Blättern.
 *
 * Ablauf eines Blatts (state.phase):
 *   setzen → (mischen) → geben → (versichern) → (nachsehen) → spiel ⇄ pause → decken → bank → abrechnen
 *   setzen     alle setzen gleichzeitig; das vorige Blatt bleibt so lange mit Ergebnis liegen
 *   mischen    nur, wenn der Schlitten zu drei Vierteln gespielt ist
 *   versichern nur mit dieser Hausregel und wenn die Bank ein Ass zeigt
 *   nachsehen  zeigt die Bank Ass oder Zehnerwert, prüft sie sofort auf Blackjack
 *   spiel      reihum ab Sitz 0; pause hält kurz an, wenn ein Blatt zu Ende ist
 *   decken     die Bank dreht ihre zweite Karte um, danach zieht sie in „bank“
 *   fertig     nach dem letzten Blatt bestätigen alle, dann ist die Runde vorbei: end
 * Mit Hausregeln: Die europäische Bank nimmt ihre zweite Karte erst in „decken“ und sieht nie nach. Liegen
 * beide Bankkarten offen, entfallen Versicherung und Nachsehen. In „versichern“ darf man auch früh aufgeben.
 *
 * state.hands[sitz]:  Liste der Blätter { cards, bet, status, split, won }. Nach dem Teilen sind es mehrere.
 *   status            offen, dran, steht, zuviel, blackjack, auf (aufgegeben), viele und sieben (gewinnen sofort)
 *   won               Gewinn oder Verlust, sobald abgerechnet ist, sonst null
 * state.coins:        freies Guthaben. Einsätze liegen auf dem Tisch und fehlen hier.
 * state.debt:         Nachschub vom Tisch. Gewertet wird coins − debt.
 * state.stock, out:   Schlitten und alle Karten früherer Blätter. Diese kennt jeder, der aufgepasst hat.
 * state.regeln:       Hausregeln dieser Partie. state.side: Nebenwetten je Sitz, { paar: { bet, won }, drei: { … } }.
 */
export default (kit) => {
  const { rank, show, hide } = kit;
  const GOAL = 21;
  const HANDS = 5;                                                  // Blätter je Runde der App

  // So wird ohne Hausregeln gespielt. Ältere Spielstände haben noch kein state.regeln.
  const NORMAL = {
    spielart: 'klassisch', nurerster: false, decks: 6, mischen: 'spaet', auszahlung: '32', gleichstand: 'zurueck', viele: 0, sieben: false,
    doppeln: 'alle', nachteilen: true, teilen: 3, zehnen: false, asse: 'eine', frueh: false, paare: false, drei: false,
  };
  const rules = (state) => state.regeln || NORMAL;
  /** Ab so vielen Karten im Schlitten wird neu gemischt: ein Viertel, bei wenigen Kartenspielen so viele, wie ein Blatt brauchen kann. */
  const cut = (state) => Math.max(rules(state).decks * 13, (state.coins.length + 1) * 5);
  const NATURAL = { 32: 1.5, 65: 1.2, 11: 1, 21: 2 };               // was ein Blackjack zum Einsatz dazu bringt

  // Einsatzstufen (immer gerade, damit 3 zu 2 und halbe Einsätze aufgehen), Nachschub und Grenze dafür, je Startguthaben.
  const PURSE = {
    50: { steps: [2, 4, 6, 10], more: 20, low: 8 },
    100: { steps: [2, 4, 10, 20], more: 40, low: 10 },
    200: { steps: [4, 10, 20, 50], more: 80, low: 20 },
  };

  /* ---------------------------------------------------------------- */
  /* Karten zählen                                                      */
  /* ---------------------------------------------------------------- */
  const worth = (card) => { const r = rank(card); return r === 'A' ? 11 : 'TJQK'.includes(r) ? 10 : Number(r); };
  /** Beste Summe. soft: Ein Ass zählt gerade 11, die nächste Karte kann also nicht überkaufen. */
  function count(cards) {
    let sum = 0; let aces = 0;
    for (const c of cards) { const w = worth(c); sum += w; if (w === 11) aces += 1; }
    while (sum > GOAL && aces) { sum -= 10; aces -= 1; }
    return { sum, soft: aces > 0 };
  }
  const total = (cards) => count(cards).sum;
  const natural = (cards) => cards.length === 2 && total(cards) === GOAL;
  /** „16“ oder mit Ass „7 oder 17“. */
  function spoken(cards) { const { sum, soft } = count(cards); return soft && sum < GOAL ? { de: `${sum - 10} oder ${sum}`, en: `${sum - 10} or ${sum}` } : { de: String(sum), en: String(sum) }; }

  /** Hausregeln: genug Karten bis 21 oder drei Siebenen gewinnen sofort. */
  const instant = (state, h) => { const R = rules(state); return total(h.cards) > GOAL ? null : R.sieben && !h.split && h.cards.length === 3 && h.cards.every((c) => rank(c) === '7') ? 'sieben' : R.viele && h.cards.length >= R.viele ? 'viele' : null; };
  /** Gewinn eines Blackjacks. 6 zu 5 geht nicht immer auf, dann wird auf ganze Münzen gerundet. */
  const bonus = (state, bet) => Math.round(bet * (NATURAL[rules(state).auszahlung] || 1.5));

  const shown = (state) => (state.open ? state.house : state.house.slice(0, 1));   // was von der Bank offen liegt
  const live = (state) => state.hands.flat().filter((h) => h.status === 'steht');  // wartet auf die Bank
  const bankMust = (state) => { const { sum, soft } = count(state.house); return sum < 17 || (state.weich17 && soft && sum === 17); };
  const stakesFor = (state, seat) => PURSE[state.start].steps.filter((n) => n <= state.coins[seat] - sideSum(state, seat));

  /* Nebenwetten: ein fester kleiner Einsatz, abgerechnet gleich nach dem Geben. */
  const SIDES = { paar: { rule: 'paare', de: 'Paar-Wette', en: 'Pair bet' }, drei: { rule: 'drei', de: '21+3-Wette', en: '21+3 bet' } };
  const PAYS = { paar: { gleich: 25, farbe: 12, gemischt: 6 }, drei: { drillingfarbe: 100, reihefarbe: 40, drilling: 30, reihe: 10, farbe: 5 } };
  const sideBet = (state) => PURSE[state.start].steps[0];
  const sideSum = (state, seat) => kit.sum(Object.values(state.side?.[seat] || {}), (x) => x.bet);
  /** Was bringt die Wette mit diesen Karten? 0 heißt verloren. up ist die offene Bankkarte. */
  function sidePays(id, [a, b], up) {
    const suit = kit.suit; const red = (c) => 'HD'.includes(suit(c));
    if (id === 'paar') return rank(a) !== rank(b) ? 0 : suit(a) === suit(b) ? PAYS.paar.gleich : red(a) === red(b) ? PAYS.paar.farbe : PAYS.paar.gemischt;
    const v = [a, b, up].map((c) => '23456789TJQKA'.indexOf(rank(c))).sort((x, y) => x - y); const flush = suit(a) === suit(b) && suit(b) === suit(up);
    const same = v[0] === v[2]; const run = (v[1] === v[0] + 1 && v[2] === v[1] + 1) || (v[0] === 0 && v[1] === 1 && v[2] === 12); const P = PAYS.drei;
    return flush && same ? P.drillingfarbe : flush && run ? P.reihefarbe : same ? P.drilling : run ? P.reihe : flush ? P.farbe : 0;
  }
  /** So viel kommt im Schnitt von 100 gesetzten Münzen zurück, durchgezählt für d frisch gemischte Kartenspiele. */
  function sideReturn(id, d) {
    if (id === 'paar') return (100 * ((d - 1) * (PAYS.paar.gleich + 1) + d * (PAYS.paar.farbe + 1) + 2 * d * (PAYS.paar.gemischt + 1))) / (52 * d - 1);
    const three = (n) => (n * (n - 1) * (n - 2)) / 6; const P = PAYS.drei;
    const both = 52 * three(d); const runs = 48 * d ** 3; const same = 13 * three(4 * d) - both; const run = 12 * (4 * d) ** 3 - runs; const flush = 4 * three(13 * d) - both - runs;
    return (100 * (both * (P.drillingfarbe + 1) + runs * (P.reihefarbe + 1) + same * (P.drilling + 1) + run * (P.reihe + 1) + flush * (P.farbe + 1))) / three(52 * d);
  }
  /** Der letzte Einsatz, wenn er noch geht, sonst der nächstkleinere. */
  function usual(state, seat) { const list = stakesFor(state, seat); const want = state.last[seat] || PURSE[state.start].steps[1]; return list.filter((n) => n <= want).at(-1) ?? list[0]; }
  const over = (state) => state.phase === 'setzen' || state.phase === 'mischen' || state.phase === 'fertig' || state.phase === 'end';   // das Blatt auf dem Tisch ist abgerechnet
  const finished = (state, seat) => state.hands[seat].length > 0 && state.hands[seat].every((h) => h.status !== 'offen' && h.status !== 'dran');

  /** Alle Karten, deren Platz niemand kennt: Schlitten und verdeckte Bankkarte. */
  const unseen = (state) => (state.open ? state.stock : state.stock.concat(state.house.slice(1)));
  /** Wie wahrscheinlich überkauft die nächste Karte dieses Blatt? */
  function risk(state, cards) {
    const { sum, soft } = count(cards); if (soft || sum <= 11) return 0;
    const pool = unseen(state); return pool.filter((c) => (worth(c) === 11 ? 1 : worth(c)) > GOAL - sum).length / pool.length;
  }

  /* ---------------------------------------------------------------- */
  /* Ablauf                                                             */
  /* ---------------------------------------------------------------- */
  /** Oberste Karte. Sollte der Schlitten mitten im Blatt leer werden, kommen die gespielten Karten neu gemischt hinein. */
  function draw(state, ctx) {
    if (!state.stock.length) { state.stock = kit.shuffle(state.out, ctx.rng); state.out = []; }
    // Nur mit einem Kartenspiel und vielen geteilten Blättern denkbar: Alles liegt auf dem Tisch. Dann hilft ein weiteres Spiel aus.
    if (!state.stock.length) { state.spare = (state.spare || 0) + 1; const { decks } = rules(state); state.stock = kit.shuffle(kit.buildDeck({ suits: kit.SUITS, ranks: [...'23456789TJQKA'], copies: decks + state.spare, jokers: 0 }).filter((c) => Number(c.split('.')[1]) >= decks + state.spare - 1), ctx.rng); }
    return state.stock.pop();
  }
  const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');
  const newHand = (cards, bet, split = false) => ({ cards, bet, status: 'offen', split, won: null });

  /** Alle Karten zurück in den Schlitten. Ausgeholfene Karten (siehe draw) bleiben draußen. */
  function reshuffle(state, ctx) {
    state.stock = kit.shuffle([...state.stock, ...state.out, ...state.house, ...state.hands.flat().flatMap((h) => h.cards)].filter((c) => Number(c.split('.')[1]) < rules(state).decks), ctx.rng);
    state.out = []; state.house = []; state.hands = state.hands.map(() => []); state.spare = 0;
  }

  /** Rechnet ein Blatt ab: back Münzen gehen vom Tisch an den Spieler zurück. */
  function settle(state, seat, hand, back) {
    hand.won = back - hand.bet;
    state.coins[seat] += back; state.delta[seat] += hand.won; state.bank -= hand.won;
    if (hand.won > state.best.n) state.best = { seat, n: hand.won };
  }

  /** Zurück zum Setzen. Wer fast nichts mehr hat, bekommt Nachschub vom Tisch. */
  function openBets(state, ctx) {
    const { more, low } = PURSE[state.start];
    state.blatt += 1; state.phase = 'setzen'; state.turn = null; state.wait = state.coins.map((_, i) => i); state.bets = state.coins.map(() => 0); state.fresh = state.coins.map(() => 0); state.sideLast = state.side; state.side = state.coins.map(() => ({}));
    state.coins.forEach((_, s) => {
      while (state.coins[s] < low) { state.coins[s] += more; state.debt[s] += more; state.fresh[s] += more; }
      if (state.fresh[s]) ctx.emit({ type: 'bonus', sound: 'stake', seat: s, text: { de: 'Nachschub', en: 'Top-up' }, value: state.fresh[s] });
    });
  }

  function deal(state, ctx) {
    const seats = state.coins.map((_, i) => i); const R = rules(state);
    if (R.mischen === 'immer') reshuffle(state, ctx);
    state.out.push(...state.house, ...state.hands.flat().flatMap((h) => h.cards));
    state.hands = seats.map(() => []); state.house = [];
    const cards = seats.map(() => []);
    for (let k = 0; k < 2; k++) { for (const s of seats) cards[s].push(draw(state, ctx)); if (!k || R.spielart !== 'europa') state.house.push(draw(state, ctx)); }
    state.hands = seats.map((s) => [newHand(cards[s], state.bets[s])]);
    state.last = state.bets.slice(); state.safe = seats.map(() => 0); state.delta = seats.map(() => 0); state.fresh = seats.map(() => 0);
    state.open = R.spielart === 'offen'; state.peeked = false; state.at = 0;
    ctx.emit({ type: 'deal' });
    for (const s of seats) sides(state, s, ctx);
    if (state.open && natural(state.house)) { over21(state, ctx); return; }
    state.wait = seats.filter((s) => canInsure(state, s) || canQuit(state, s));
    if (state.wait.length) state.phase = 'versichern'; else afterAsking(state, ctx);
  }
  /** Rechnet die Nebenwetten eines Sitzes ab. Sie haben mit dem Blatt danach nichts zu tun. */
  function sides(state, s, ctx) {
    for (const [id, x] of Object.entries(state.side?.[s] || {})) {
      const times = sidePays(id, state.hands[s][0].cards, state.house[0]); const n = times * x.bet;
      x.won = times ? n : -x.bet; if (times) state.coins[s] += n + x.bet;
      state.delta[s] += x.won; state.bank -= x.won; state.extra = (state.extra || state.coins.map(() => 0)).map((v, i) => (i === s ? v + x.won : v));
      if (times) ctx.emit({ type: 'bonus', seat: s, sound: 'pair', text: { de: `${SIDES[id].de}!`, en: `${SIDES[id].en}!` }, value: n });
    }
  }
  const canInsure = (state, s) => !!state.versicherung && !state.open && worth(state.house[0]) === 11 && state.coins[s] >= state.bets[s] / 2;
  /** Hausregel: aufgeben, bevor die Bank nachsieht. */
  const canQuit = (state, s) => rules(state).frueh && worth(state.house[0]) >= 10 && !natural(state.hands[s][0].cards);
  /** Klassisch sieht die Bank bei Ass oder Zehnerwert nach. Europäisch hat sie noch keine zweite Karte, offen sieht sie jeder. */
  function afterAsking(state, ctx) { if (worth(state.house[0]) >= 10 && rules(state).spielart === 'klassisch') state.phase = 'nachsehen'; else naturals(state, ctx); }

  /** Die Bank prüft ihre verdeckte Karte. Hat sie Blackjack, ist das Blatt sofort vorbei. */
  function peek(state, ctx) {
    const hit = natural(state.house); state.peeked = true;
    insured(state, hit);
    if (!hit) naturals(state, ctx); else over21(state, ctx);
  }
  /** Zahlt die Versicherungen aus oder zieht sie ein. */
  function insured(state, hit) {
    state.safe.forEach((n, s) => {
      if (!n) return;
      if (hit) state.coins[s] += 3 * n;
      state.delta[s] += hit ? 2 * n : -n; state.bank += hit ? -2 * n : n;
    });
  }
  /** Die Bank hat Blackjack, bevor jemand gespielt hat: aufdecken und gleich abrechnen. */
  function over21(state, ctx) {
    state.open = true; state.phase = 'abrechnen';
    for (const h of state.hands.flat()) if (h.won === null) h.status = natural(h.cards) ? 'blackjack' : 'steht';
    ctx.emit({ type: 'flip' });
  }
  /** Blackjack der Spieler wird sofort bezahlt: 3 zu 2. Könnte die europäische Bank noch selbst einen bekommen, erst am Schluss. */
  function naturals(state, ctx) {
    let any = false; const late = rules(state).spielart === 'europa' && worth(state.house[0]) >= 10;
    state.hands.forEach(([h], s) => {
      if (!natural(h.cards) || h.won !== null) return;
      h.status = 'blackjack'; any = true; state.jacks += 1;
      if (!late) settle(state, s, h, h.bet + bonus(state, h.bet));
      ctx.emit({ type: 'bonus', sound: 'done', seat: s, text: 'Blackjack!', ...(late ? {} : { value: h.won }) });
    });
    if (any) state.phase = 'pause'; else advance(state, ctx);
  }

  /** Das nächste Blatt ist dran: erst die geteilten desselben Sitzes, dann der nächste Sitz, zuletzt die Bank. */
  function advance(state) {
    for (let s = 0; s < state.hands.length; s++) {
      const k = state.hands[s].findIndex((h) => h.status === 'offen' || h.status === 'dran');
      if (k < 0) continue;
      const h = state.hands[s][k]; if (h.split && h.cards.length === 2 && worth(h.cards[0]) === 11 && rules(state).asse === 'nochmal' && !maySplit(state, s, h)) { h.status = 'steht'; s -= 1; continue; }   // zwei Asse, aber noch einmal teilen geht nicht mehr
      state.turn = s; state.at = k; state.phase = 'spiel'; state.hands[s][k].status = 'dran';
      return;
    }
    state.turn = null; state.phase = 'decken';
  }

  /** Nach jeder neuen Karte: überkauft, 21 oder weiter? once: Es bleibt bei dieser einen Karte. */
  function check(state, seat, hand, once, ctx) {
    const sum = total(hand.cards); const luck = instant(state, hand);
    if (luck) {
      hand.status = luck; settle(state, seat, hand, luck === 'sieben' ? hand.bet + Math.round(hand.bet * 1.5) : hand.bet * 2);
      ctx.emit({ type: 'bonus', seat, sound: 'done', text: luck === 'sieben' ? { de: 'Drei Siebenen!', en: 'Three sevens!' } : { de: `${COUNT[hand.cards.length]?.de || hand.cards.length} Karten!`, en: `${COUNT[hand.cards.length]?.en || hand.cards.length} cards!` }, value: hand.won });
    } else if (sum > GOAL) {
      hand.status = 'zuviel'; settle(state, seat, hand, 0);
      ctx.emit({ type: 'bonus', seat, sound: hand.won < 0 ? 'bust' : undefined, text: signed(hand.won) });
    } else if (sum === GOAL || once) hand.status = 'steht';
    if (hand.status !== 'dran') state.phase = 'pause';
  }

  /** Besondere Erfolge (paket.json, feats) aus den Blättern eines Sitzes. */
  function honour(state, s) {
    const list = state.hands[s]; const won = list.filter((h) => h.won > 0); state.feats ||= state.hands.map(() => []);
    for (const [id, ok] of [['fuenf', won.some((h) => h.cards.length >= 5)], ['teilen', list.length > 1 && won.length === list.length], ['sechs', won.some((h) => h.cards.length >= 6)], ['doppelt', won.some((h) => h.doubled)]]) if (ok && !state.feats[s].includes(id)) state.feats[s].push(id);
  }
  function finish(state, ctx) {
    const house = total(state.house); const jack = natural(state.house); const R = rules(state); const tie = R.gleichstand === 'bank' ? 0 : 1;
    state.hands.forEach((list, s) => {
      const open = list.filter((h) => h.won === null);
      // Hausregel der europäischen Bank: Ihr Blackjack kostet nur den ersten Einsatz, was nach Verdoppeln und Teilen dazukam, geht zurück.
      let most = jack && R.nurerster ? Math.max(0, state.bets[s] + kit.sum(list, (h) => Math.min(0, h.won ?? 0))) : Infinity;
      for (const h of open) {
        const mine = total(h.cards); const own = h.status === 'blackjack';
        let back = h.bet * (jack ? (own ? 1 : 0) : house > GOAL || mine > house ? 2 : mine === house ? tie : 0);
        if (own && !jack) back = h.bet + bonus(state, h.bet);
        if (jack && !own) { const lose = Math.min(h.bet, most); most -= lose; back = h.bet - lose; }
        settle(state, s, h, back);
      }
      for (const h of list) state.tally[s][h.won > 0 ? 0 : h.won < 0 ? 1 : 2] += 1;
      honour(state, s);
      if (open.length) { const n = kit.sum(open, (h) => h.won) + (state.safe[s] ? (jack ? 2 : -1) * state.safe[s] : 0); ctx.emit({ type: 'bonus', seat: s, text: n ? signed(n) : { de: 'Einsatz zurück', en: 'Stake back' } }); }
    });
    if (state.blatt < state.blaetter) openBets(state, ctx);
    else { state.phase = 'fertig'; state.turn = null; state.wait = state.coins.map((_, i) => i); }
  }

  /* ---------------------------------------------------------------- */
  /* Texte                                                              */
  /* ---------------------------------------------------------------- */
  const coins = (n) => ({ de: `${n} ${n === 1 ? 'Münze' : 'Münzen'}`, en: `${n} ${n === 1 ? 'coin' : 'coins'}` });
  /** Offene Karte der Bank mit Artikel: „eine 10“, „ein Ass“. */
  const upName = (state) => { const v = worth(state.house[0]); return v === 11 ? { de: 'ein Ass', en: 'an ace' } : { de: `eine ${v}`, en: `${v === 8 ? 'an' : 'a'} ${v}` }; };
  /** „einer 10“, „einem Ass“: nach mit und hinter. */
  const dative = (state) => (worth(state.house[0]) === 11 ? 'einem Ass' : `einer ${worth(state.house[0])}`);

  const COUNT = { 1: { de: 'Ein', en: 'One' }, 2: { de: 'Zwei', en: 'Two' }, 4: { de: 'Vier', en: 'Four' }, 5: { de: 'Fünf', en: 'Five' }, 6: { de: 'Sechs', en: 'Six' }, 7: { de: 'Sieben', en: 'Seven' }, 8: { de: 'Acht', en: 'Eight' } };
  /** Wie ging das Blatt für seat aus? Ein kurzer Satz mit Grund und Münzen. */
  function outcome(state, seat) {
    const list = state.hands[seat]; const house = total(state.house); const jack = natural(state.house);
    if (list.length > 1) {
      const sum = kit.sum(list, (h) => h.won); const n = coins(Math.abs(sum));
      return sum > 0 ? { de: `Deine ${list.length} Blätter bringen zusammen ${n.de}.`, en: `Your ${list.length} hands win ${n.en} together.` } : sum < 0 ? { de: `Deine ${list.length} Blätter kosten dich zusammen ${n.de}.`, en: `Your ${list.length} hands cost you ${n.en} together.` } : { de: `Deine ${list.length} Blätter gehen auf null auf.`, en: `Your ${list.length} hands break even.` };
    }
    const [h] = list; const mine = total(h.cards); const n = coins(Math.abs(h.won));
    if (h.status === 'sieben') return { de: `Drei Siebenen! Du gewinnst ${n.de}.`, en: `Three sevens! You win ${n.en}.` };
    if (h.status === 'viele') { const c = COUNT[h.cards.length] || { de: h.cards.length, en: h.cards.length }; return { de: `${c.de} Karten bis 21! Du gewinnst ${n.de}.`, en: `${c.en} cards up to 21! You win ${n.en}.` }; }
    if (h.status === 'blackjack' && h.won === null) return { de: 'Blackjack! Nur ein Blackjack der Bank kann ihn noch ausgleichen.', en: 'Blackjack! Only a dealer blackjack can still match it.' };
    if (h.status === 'blackjack') return h.won ? { de: `Blackjack! Du gewinnst ${n.de}.`, en: `Blackjack! You win ${n.en}.` } : state.safe[seat] ? { de: `Blackjack gegen Blackjack, und die Versicherung bringt ${coins(h.bet).de}.`, en: `Blackjack against blackjack, and your insurance pays ${coins(h.bet).en}.` } : { de: 'Blackjack gegen Blackjack: Dein Einsatz kommt zurück.', en: 'Blackjack against blackjack: you get your stake back.' };
    if (h.status === 'zuviel') return { de: `Überkauft mit ${mine}. Du verlierst ${n.de}.`, en: `Bust with ${mine}. You lose ${n.en}.` };
    if (h.status === 'auf') return { de: `Aufgegeben. Das kostet dich ${n.de}.`, en: `You gave up. That costs you ${n.en}.` };
    if (jack && h.doubled && h.won > -h.bet) return { de: `Blackjack der Bank: Du verlierst nur den ersten Einsatz, ${n.de}.`, en: `Dealer blackjack: you lose only your first stake, ${n.en}.` };
    if (jack) return state.safe[seat] ? { de: 'Blackjack der Bank. Die Versicherung gleicht deinen Verlust aus.', en: 'Dealer blackjack. Your insurance makes up for the loss.' } : { de: `Die Bank hat Blackjack. Du verlierst ${n.de}.`, en: `The dealer has blackjack. You lose ${n.en}.` };
    if (house > GOAL) return { de: `Die Bank überkauft sich mit ${house}. Du gewinnst ${n.de}!`, en: `The dealer busts with ${house}. You win ${n.en}!` };
    if (h.won > 0) return { de: `${mine} schlägt ${house}. Du gewinnst ${n.de}!`, en: `${mine} beats ${house}. You win ${n.en}!` };
    if (!h.won) return { de: `${mine} gegen ${house}: Gleichstand, dein Einsatz kommt zurück.`, en: `${mine} against ${house}: a tie, you get your stake back.` };
    if (mine === house) return { de: `${mine} gegen ${house}: Gleichstand gehört der Bank. Du verlierst ${n.de}.`, en: `${mine} against ${house}: the dealer wins ties. You lose ${n.en}.` };
    return { de: `${mine} gegen ${house} reicht nicht. Du verlierst ${n.de}.`, en: `${mine} against ${house} is not enough. You lose ${n.en}.` };
  }

  function promptFor(state, seat) {
    const { phase, turn, blatt, blaetter } = state; const me = seat >= 0; const alone = state.coins.length === 1; const R = rules(state);
    const played = state.hands.some((l) => l.length);

    if (phase === 'setzen') {
      if (!me) return { de: `Einsätze für Blatt ${blatt} von ${blaetter}`, en: `Stakes for hand ${blatt} of ${blaetter}` };
      if (!state.wait.includes(seat)) return { de: 'Dein Einsatz liegt. Die anderen überlegen noch.', en: 'Your stake is in. The others are still thinking.' };
      if (!played) return { de: `Blatt ${blatt} von ${blaetter}: Wie viel setzt du?`, en: `Hand ${blatt} of ${blaetter}: how much do you stake?` };
      const o = outcome(state, seat);
      return { de: `${o.de} Was setzt du jetzt?`, en: `${o.en} What is your next stake?` };
    }
    if (phase === 'mischen' && R.decks !== 6) return R.decks === 1 ? { de: 'Das Kartenspiel wird neu gemischt.', en: 'The deck is being shuffled.' } : R.decks === 2 ? { de: 'Beide Kartenspiele werden neu gemischt.', en: 'Both decks are being shuffled.' } : { de: `Alle ${COUNT[R.decks].de.toLowerCase()} Kartenspiele werden neu gemischt.`, en: `All ${COUNT[R.decks].en.toLowerCase()} decks are being shuffled.` };
    if (phase === 'mischen') return { de: 'Drei Viertel sind gespielt. Alle sechs Kartenspiele werden neu gemischt.', en: 'Three quarters are played. All six decks are being shuffled.' };
    if (phase === 'geben') return { de: 'Die Einsätze liegen, gleich kommen die Karten', en: 'All stakes are in, here come the cards' };
    if (phase === 'fertig' || phase === 'end') return me ? outcome(state, seat) : { de: `Blatt ${blatt} ist vorbei`, en: `Hand ${blatt} is over` };

    const both = spoken(state.house); const up = upName(state); const v = worth(state.house[0]); const face = R.spielart === 'offen' ? both : v === 11 ? up : { de: `zeigt ${v}`, en: `shows ${v}` };
    if (phase === 'versichern' && v < 11) return state.wait.includes(seat) ? { de: `Du hast ${total(state.hands[seat][0].cards)}, die Bank zeigt ${v}. Aufgeben, bevor sie nachsieht?`, en: `You have ${total(state.hands[seat][0].cards)}, the dealer shows ${v}. Give up before they check?` } : { de: `Die Bank zeigt ${v}. Die anderen überlegen noch.`, en: `The dealer shows ${v}. The others are still thinking.` };
    if (phase === 'versichern') {
      if (state.wait.includes(seat) && !canInsure(state, seat)) return { de: `Du hast ${total(state.hands[seat][0].cards)}, die Bank zeigt ein Ass. Aufgeben, bevor sie nachsieht?`, en: `You have ${total(state.hands[seat][0].cards)}, the dealer shows an ace. Give up before they check?` };
      if (state.wait.includes(seat)) { const n = coins(state.hands[seat][0].bet / 2); return { de: `Du hast ${total(state.hands[seat][0].cards)}, die Bank zeigt ein Ass. Für ${n.de} versichern?`, en: `You have ${total(state.hands[seat][0].cards)}, the dealer shows an ace. Insure for ${n.en}?` }; }
      return { de: 'Die Bank zeigt ein Ass. Die anderen überlegen noch.', en: 'The dealer shows an ace. The others are still thinking.' };
    }
    if (phase === 'nachsehen') return { de: `Die Bank zeigt ${up.de} und sieht nach, ob sie Blackjack hat …`, en: `The dealer shows ${up.en} and checks for blackjack …` };
    if (phase === 'spiel') {
      const hand = state.hands[turn][state.at]; const has = spoken(hand.cards); const many = state.hands[turn].length;
      if (seat !== turn) return { de: `{s${turn}} ist dran und hat ${has.de}`, en: `{s${turn}} is up with ${has.en}` };
      return many > 1
        ? { de: `Dein Blatt ${state.at + 1} hat ${has.de}, die Bank ${face.de}.`, en: `Your hand ${state.at + 1} has ${has.en}, the dealer ${face.en}.` }
        : { de: `Du hast ${has.de}, die Bank ${face.de}. Was nun?`, en: `You have ${has.en}, the dealer ${face.en}. What now?` };
    }
    if (phase === 'pause') {
      if (turn === null) {
        const who = state.hands.map((_, i) => i).filter((i) => state.hands[i][0].status === 'blackjack');
        if (who.includes(seat)) return outcome(state, seat);
        return { de: `Blackjack für ${who.map((i) => `{s${i}}`).join(' und ')}!`, en: `Blackjack for ${who.map((i) => `{s${i}}`).join(' and ')}!` };
      }
      const mine = seat === turn; const list = state.hands[turn]; const h = list[state.at]; const sum = total(h.cards); const many = list.length > 1 ? { de: `Dein Blatt ${state.at + 1}: `, en: `Your hand ${state.at + 1}: ` } : { de: '', en: '' };
      if (h.status === 'zuviel') { const n = coins(h.bet); return mine ? { de: `${many.de}${sum} ist zu viel. Du verlierst ${n.de}.`, en: `${many.en}${sum} is too much. You lose ${n.en}.` } : { de: `{s${turn}} ist mit ${sum} überkauft`, en: `{s${turn}} went bust with ${sum}` }; }
      if (h.status === 'auf') return mine ? { de: 'Du gibst auf und bekommst den halben Einsatz zurück.', en: 'You give up and get half your stake back.' } : { de: `{s${turn}} gibt auf`, en: `{s${turn}} gives up` };
      if (h.status === 'sieben' || h.status === 'viele') { const n = coins(h.won); const what = h.status === 'sieben' ? { de: 'Drei Siebenen', en: 'Three sevens' } : { de: `${COUNT[h.cards.length]?.de || h.cards.length} Karten bis 21`, en: `${COUNT[h.cards.length]?.en || h.cards.length} cards up to 21` }; return mine ? { de: `${what.de}! Du gewinnst sofort ${n.de}.`, en: `${what.en}! You win ${n.en} at once.` } : { de: `${what.de} für {s${turn}}`, en: `${what.en} for {s${turn}}` }; }
      if (h.split && R.asse !== 'frei' && list.every((x) => worth(x.cards[0]) === 11 && x.status === 'steht')) return mine ? { de: 'Geteilte Asse bekommen nur je eine Karte. Jetzt wartest du auf die Bank.', en: 'Split aces get only one card each. Now you wait for the dealer.' } : { de: `{s${turn}} hat zwei Asse geteilt`, en: `{s${turn}} split two aces` };
      if (sum === GOAL) return mine ? { de: `${many.de}Genau 21! Mehr geht nicht.`, en: `${many.en}Exactly 21! You cannot do better.` } : { de: `Genau 21 für {s${turn}}`, en: `Exactly 21 for {s${turn}}` };
      if (!h.doubled) return mine ? { de: `${many.de}Du bleibst bei ${sum}.`, en: `${many.en}You stay on ${sum}.` } : { de: `{s${turn}} bleibt bei ${sum}`, en: `{s${turn}} stays on ${sum}` };
      return mine ? { de: `${many.de}Verdoppelt. Du bleibst bei ${sum}.`, en: `${many.en}Doubled. You stay on ${sum}.` } : { de: `{s${turn}} hat verdoppelt und bleibt bei ${sum}`, en: `{s${turn}} doubled and stays on ${sum}` };
    }
    if (phase === 'decken' && R.spielart !== 'klassisch') return R.spielart === 'offen' ? { de: 'Jetzt spielt die Bank', en: 'Now the dealer plays' } : { de: 'Jetzt nimmt die Bank ihre zweite Karte', en: 'Now the dealer takes the second card' };
    if (phase === 'decken') return alone ? { de: 'Jetzt deckt die Bank ihre zweite Karte auf', en: 'Now the dealer turns the second card' } : { de: 'Alle sind fertig. Jetzt deckt die Bank auf.', en: 'Everyone is done. Now the dealer turns the second card.' };
    const has = spoken(state.house); const sum = total(state.house);
    if (phase === 'bank') return { de: `Die Bank hat ${has.de} und muss noch ziehen`, en: `The dealer has ${has.en} and must draw` };
    if (natural(state.house)) return { de: 'Die Bank hat Blackjack!', en: 'The dealer has blackjack!' };
    if (sum > GOAL) return { de: `${sum}! Die Bank ist überkauft.`, en: `${sum}! The dealer is bust.` };
    return live(state).length ? { de: `Die Bank bleibt bei ${sum}`, en: `The dealer stands on ${sum}` } : { de: `Die Bank hatte ${sum}`, en: `The dealer had ${sum}` };
  }

  /** So oft überkauft sich die Bank mit dieser offenen Karte (nachgerechnet für sechs Kartenspiele). */
  function bankBust(up) {
    if (up <= 3) return { de: 'gut jedes dritte Mal', en: 'a good third of the time' };
    if (up <= 6) return { de: 'etwa vier von zehn Mal', en: 'about four times in ten' };
    if (up <= 10) return { de: 'nur etwa jedes vierte Mal', en: 'only about one time in four' };
    return { de: 'nur selten', en: 'only rarely' };
  }
  /** Wahrscheinlichkeit in Alltagssprache. many: braucht das Verb in der Mehrzahl. */
  function often(p) {
    const list = [[0.36, 'knapp jede dritte Karte', 'nearly one card in three'], [0.42, 'gut jede dritte Karte', 'over a third of the cards'], [0.49, 'fast jede zweite Karte', 'nearly every second card'], [0.57, 'gut jede zweite Karte', 'over half of the cards'],
      [0.64, 'etwa sechs von zehn Karten', 'about six cards in ten'], [0.72, 'etwa sieben von zehn Karten', 'about seven cards in ten'], [0.82, 'etwa drei von vier Karten', 'about three cards in four'], [0.99, 'fast jede Karte', 'nearly every card'], [2, 'jede Karte', 'every card']];
    const [, de, en] = list.find(([max]) => p < max);
    return { de, en, many: p >= 0.57 && p < 0.82 };
  }

  /** Einsteigerhilfe: ein Satz zur Lage. Wer sie nicht braucht, schaltet sie in der App aus. */
  function tipFor(state, seat) {
    const { phase } = state; const R = rules(state); if (seat < 0) return null;
    if (phase === 'setzen' && state.wait.includes(seat)) {
      const wager = Object.keys(state.side?.[seat] || {}).at(-1);
      if (wager) { const back = Math.round(sideReturn(wager, R.decks)); return { de: `Ehrlich: Von 100 Münzen in der ${SIDES[wager].de} kommen im Schnitt nur ${back} zurück.`, en: `Honestly: of 100 coins in the ${SIDES[wager].en.toLowerCase()}, only ${back} come back on average.` }; }
      if (state.fresh[seat]) return { de: `Der Tisch hat dir ${state.fresh[seat]} Münzen nachgelegt. Am Ende zählen sie als Minus.`, en: `The table topped you up with ${state.fresh[seat]} coins. They count as a loss in the end.` };
      if (state.stock.length <= cut(state) && R.mischen !== 'immer' && R.decks !== 6) return { de: 'Der Schlitten ist fast leer. Vor dem nächsten Blatt wird neu gemischt.', en: 'The shoe is nearly empty. It will be shuffled before the next hand.' };
      if (state.stock.length <= cut(state) && R.mischen !== 'immer') return { de: 'Der Schlitten ist zu drei Vierteln gespielt. Vor dem nächsten Blatt wird neu gemischt.', en: 'Three quarters of the shoe are played. It will be shuffled before the next hand.' };
      if (R.spielart === 'offen' && !state.hands[seat].length) return { de: 'Du siehst gleich beide Karten der Bank. Das hilft dir mehr als jede andere Regel.', en: 'You will see both of the dealer’s cards. That helps you more than any other rule.' };
      if (state.hands[seat].length && state.safe[seat] && !natural(state.house)) return { de: `Die Bank hatte keinen Blackjack. Die Versicherung hat dich ${coins(state.safe[seat]).de} gekostet.`, en: `The dealer had no blackjack. The insurance cost you ${coins(state.safe[seat]).en}.` };
      if (!state.hands[seat].length) return { de: 'Du spielst nur gegen die Bank. Sie ist leicht im Vorteil, kleine Einsätze halten länger.', en: 'You only play against the dealer. They have a slight edge, so small stakes last longer.' };
      return null;
    }
    if (phase === 'versichern' && state.wait.includes(seat) && !canInsure(state, seat)) return { de: 'Aufgeben kostet den halben Einsatz, auch wenn die Bank Blackjack hat. Das lohnt sich mit 14 bis 16.', en: 'Giving up costs half your stake, even if the dealer has blackjack. It is worth it with 14 to 16.' };
    if (phase === 'versichern' && state.wait.includes(seat)) return { de: 'Hat die Bank Blackjack, zahlt die Versicherung 2 zu 1. Auf Dauer verlierst du damit Münzen.', en: 'If the dealer has blackjack, insurance pays 2 to 1. In the long run it loses you coins.' };
    if (phase === 'nachsehen') return { de: 'Hat die Bank Blackjack, ist das Blatt gleich vorbei. Sonst kannst du beruhigt weiterspielen.', en: 'If the dealer has blackjack, the hand ends here. If not, you can play on without worry.' };
    if (phase === 'bank') return state.weich17 ? { de: 'Die Bank hat keine Wahl: Bis 16 und bei 17 mit Ass muss sie ziehen, sonst steht sie.', en: 'The dealer has no choice: they draw up to 16 and on 17 with an ace, otherwise they stand.' } : { de: 'Die Bank hat keine Wahl: Bis 16 muss sie ziehen, ab 17 bleibt sie stehen.', en: 'The dealer has no choice: they must draw up to 16 and stand from 17.' };
    if (phase !== 'spiel' || seat !== state.turn) return null;

    const hand = state.hands[seat][state.at]; const { sum, soft } = count(hand.cards); const up = worth(state.house[0]); const acts = moves(state, seat);
    if (!acts.includes('karte')) return { de: 'Zwei Asse nach dem Teilen: Du darfst noch einmal teilen, sonst ist dieses Blatt fertig.', en: 'Two aces after a split: you may split again, otherwise this hand is done.' };
    if (R.viele && hand.cards.length === R.viele - 1 && risk(state, hand.cards)) return { de: `Noch eine Karte bis 21, und du gewinnst sofort: ${COUNT[R.viele].de} Karten schlagen alles.`, en: `One more card without going over 21 and you win at once: ${COUNT[R.viele].en.toLowerCase()} cards beat everything.` };
    if (R.spielart === 'offen' && !soft && sum > 11) { const b = count(state.house); const bad = often(risk(state, hand.cards)); return b.sum >= 17 ? { de: `Die Bank bleibt bei ${b.sum} stehen. ${sum > b.sum ? 'Du liegst vorn.' : `Du hast ${sum}, da hilft nur eine Karte.`}`, en: `The dealer stands on ${b.sum}. ${sum > b.sum ? 'You are ahead.' : `You have ${sum}, so only another card helps.`}` } : { de: `Die Bank hat ${b.sum} und muss ziehen. ${bad.de[0].toUpperCase() + bad.de.slice(1)} ${bad.many ? 'wären' : 'wäre'} dir zu viel.`, en: `The dealer has ${b.sum} and must draw. ${bad.en[0].toUpperCase() + bad.en.slice(1)} would be too much for you.` }; }
    if (acts.includes('teilen') && sum === 20) return { de: 'Teilen dürftest du, aber 20 schlägt fast alles. Bleib lieber stehen.', en: 'You could split, but 20 beats almost everything. Better to stand.' };
    if (acts.includes('teilen') && sum === 10) return { de: 'Zwei Fünfen zu teilen lohnt nicht. Mit 10 ziehst oder verdoppelst du besser.', en: 'Splitting fives is a bad idea. With 10 you had better hit or double.' };
    if (acts.includes('teilen') && !(soft && sum !== 12)) return { de: 'Gleicher Wert: Du darfst teilen. Das gibt zwei Blätter, jedes mit eigenem Einsatz.', en: 'Equal value: you may split. That makes two hands, each with its own stake.' };
    if (soft) return { de: 'Dein Ass zählt 1 oder 11. Mit der nächsten Karte kannst du dich nicht überkaufen.', en: 'Your ace counts 1 or 11. The next card cannot bust you.' };
    if (sum <= 11) return sum >= 9 && acts.includes('doppeln') ? { de: 'Verdoppeln heißt: doppelter Einsatz und genau eine Karte. Überkaufen geht hier nicht.', en: 'Doubling means twice the stake and exactly one more card. You cannot go bust here.' } : { de: `Mit ${sum} kann dir keine Karte schaden. Zieh ruhig noch eine.`, en: `With ${sum} no card can hurt you. Go ahead and draw.` };
    const bad = often(risk(state, hand.cards)); const b = bankBust(up); const u = upName(state);
    if (sum >= 17) return { de: `Bei ${sum} ${bad.many ? 'wären' : 'wäre'} ${bad.de} zu viel.`, en: `With ${sum}, ${bad.en} would be too much.` };
    const first = bad.de[0].toUpperCase() + bad.de.slice(1); const firstEn = bad.en[0].toUpperCase() + bad.en.slice(1);
    return { de: `${first} ${bad.many ? 'wären' : 'wäre'} dir zu viel. Mit ${dative(state)} überkauft sich die Bank ${b.de}.`, en: `${firstEn} would be too much. With ${u.en}, the dealer busts ${b.en}.` };
  }

  function badgesFor(state, i, seat) {
    const list = state.hands[i]; const n = state.coins.length; const other = i !== seat; const short = other && n > 4; const badges = [];
    const done = over(state); const bet = state.phase === 'geben' || !list.length ? state.bets[i] : kit.sum(list, (h) => (h.won === null ? h.bet : 0));
    if (!other && state.phase !== 'geben') for (const [id, x] of Object.entries((state.phase === 'setzen' || state.phase === 'mischen' ? state.sideLast : state.side)?.[i] || {})) if (x.won !== undefined) badges.push({ text: { de: `${SIDES[id].de.split('-')[0]} ${signed(x.won)}`, en: `${SIDES[id].en.split(' ')[0]} ${signed(x.won)}` }, tone: x.won > 0 ? 'green' : 'muted' });
    if (state.phase !== 'geben') for (const [k, h] of list.entries()) {
      const sum = String(total(h.cards)); const many = list.length > 1;
      if (h.status === 'sieben' || h.status === 'viele') badges.push({ text: h.status === 'sieben' ? '7 7 7' : { de: `${h.cards.length} Karten`, en: `${h.cards.length} cards` }, tone: 'gold' });
      else if (h.status === 'blackjack') badges.push({ text: short ? 'BJ' : 'Blackjack', tone: 'gold' });
      else if (many && !other) { if (h.won !== null) badges.push({ text: { de: `Blatt ${k + 1}: ${signed(h.won)}`, en: `Hand ${k + 1}: ${signed(h.won)}` }, tone: h.won > 0 ? 'green' : h.won < 0 ? 'red' : 'muted' }); }
      else if (h.status === 'zuviel') badges.push({ text: short || (other && many) ? sum : { de: `${sum}, überkauft`, en: `${sum}, bust` }, tone: 'red' });
      else if (h.status === 'auf') badges.push({ text: short ? sum : { de: 'aufgegeben', en: 'gave up' }, tone: 'muted' });
      else if (other) badges.push({ text: sum, tone: h.status === 'dran' && many ? 'gold' : 'muted' });
    }
    if (done && list.length && (other || list.length === 1)) badges.push({ text: signed(state.delta[i]), tone: state.delta[i] > 0 ? 'green' : state.delta[i] < 0 ? 'red' : 'muted' });
    else if (!done && bet && other && !(short && badges.length)) badges.push({ text: short ? String(bet) : { de: `setzt ${bet}`, en: `stakes ${bet}` }, tone: 'blue' });
    else if (!done && !other && list.length === 1 && list[0].doubled) badges.push({ text: { de: 'verdoppelt', en: 'doubled' }, tone: 'blue' });
    return badges;
  }

  /** Darf dieses Blatt geteilt werden? */
  function maySplit(state, seat, h) {
    const R = rules(state); const [a, b] = h.cards; const list = state.hands[seat];
    return h.cards.length === 2 && state.coins[seat] >= h.bet && list.length < R.teilen && worth(a) === worth(b) && (!R.zehnen || worth(a) !== 10 || rank(a) === rank(b));
  }
  /** Darf dieses Blatt verdoppelt werden? Mit einer Hausregel nur bei festen 9 bis 11 oder 10 und 11. */
  function mayDouble(state, seat, h) {
    const R = rules(state); const { sum, soft } = count(h.cards); const least = { neun: 9, zehn: 10 }[R.doppeln];
    return state.coins[seat] >= h.bet && (h.cards.length === 2 || R.doppeln === 'immer') && (!h.split || R.nachteilen) && (!least || (!soft && sum >= least && sum <= 11));
  }
  /** Was darf der Sitz am Zug mit seinem Blatt tun? */
  function moves(state, seat) {
    const list = state.hands[seat]; const h = list[state.at]; const two = h.cards.length === 2;
    if (h.split && two && worth(h.cards[0]) === 11 && rules(state).asse === 'nochmal') return ['stehen', ...(maySplit(state, seat, h) ? ['teilen'] : [])];
    return ['karte', 'stehen',
      ...(mayDouble(state, seat, h) ? ['doppeln'] : []),
      ...(maySplit(state, seat, h) ? ['teilen'] : []),
      ...(two && state.aufgeben && list.length === 1 ? ['aufgeben'] : [])];
  }
  const LABEL = {
    karte: { label: { de: 'Karte', en: 'Hit' }, tone: 'green', pace: 1.3 },
    stehen: { label: { de: 'Stehen', en: 'Stand' }, tone: 'red', pace: 1.2 },
    doppeln: { label: { de: 'Verdoppeln', en: 'Double' }, tone: 'blue', pace: 1.6 },
    teilen: { label: { de: 'Teilen', en: 'Split' }, tone: 'blue', pace: 1.6 },
    aufgeben: { label: { de: 'Aufgeben', en: 'Surrender' }, tone: 'muted', quiet: true, pace: 1.4 },
  };

  return {
    tools: { rules, worth, count, cut, NATURAL, sidePays, sideReturn },   // damit rechnen KI und Tests

    /* 1. Runde beginnen. Guthaben, Nachschub und Schlitten wandern über carry von Runde zu Runde mit. */
    setup(ctx) {
      const n = ctx.players; const start = PURSE[ctx.options.guthaben] ? ctx.options.guthaben : 100;
      const old = ctx.carry && ctx.carry.coins.length === n ? ctx.carry : null; const each = (x) => Array.from({ length: n }, () => (typeof x === 'object' ? x.slice() : x));
      const purse = old ? old.coins.slice() : each(start); const debt = old ? old.debt.slice() : each(0);
      // carry nennt nur die schon gespielten Karten: Das Ergebnis sehen alle, die Reihenfolge im Schlitten geht niemanden etwas an.
      const out = old ? old.out.slice() : []; const gone = new Set(out);
      const o = ctx.options; const regeln = Object.fromEntries(Object.keys(NORMAL).map((id) => [id, o[id] ?? NORMAL[id]]));
      // Was ohne eine andere Regel keinen Sinn ergibt, gilt dann nicht (wie „needs“ im Manifest).
      regeln.nurerster &&= regeln.spielart === 'europa'; regeln.frueh &&= !!o.aufgeben && regeln.spielart === 'klassisch';
      const state = {
        phase: 'setzen', start, weich17: !!o.weich17, versicherung: !!o.versicherung && regeln.spielart !== 'offen', aufgeben: !!o.aufgeben, regeln,
        blatt: 0, blaetter: HANDS, coins: purse, debt, base: purse.map((c, i) => c - debt[i]), lent: debt.slice(),
        stock: kit.shuffle(kit.buildDeck({ ...ctx.manifest.deck, copies: regeln.decks }).filter((c) => !gone.has(c)), ctx.rng), out,
        hands: each([]), house: [], open: true, peeked: false, bets: each(0), last: old ? old.last.slice() : each(0), safe: each(0), delta: each(0), fresh: each(0),
        turn: null, at: 0, wait: [], bank: 0, best: { seat: null, n: 0 }, jacks: 0, tally: each([0, 0, 0]),
      };
      openBets(state, ctx);
      return state;
    },

    /* 2. Wer ist dran? Gesetzt, versichert und bestätigt wird gleichzeitig: Dann ist es eine Liste. */
    turn(state) {
      if (state.phase === 'setzen' || state.phase === 'versichern' || state.phase === 'fertig') return state.wait;
      return state.phase === 'spiel' ? state.turn : null;
    },

    /* 3. Was macht der Tisch von selbst? Alles, was spannend aufgedeckt werden soll. */
    auto(state) {
      const full = state.coins.length > 4;
      switch (state.phase) {
        case 'mischen': return { id: 'mischen', delay: 1700 };
        case 'geben': return { id: 'geben', delay: 450 };
        case 'nachsehen': return { id: 'nachsehen', delay: 1700 };
        case 'pause': return { id: 'pause', delay: full && state.turn !== null ? 900 : 1300 };
        case 'decken': return { id: 'decken', delay: 900 };
        case 'bank': return { id: 'ziehen', delay: 1000 };
        case 'abrechnen': return { id: 'abrechnen', delay: 1200 };
        default: return null;
      }
    },

    /* 4. Was darf dieser Sitz? */
    legal(state, seat) {
      const { phase } = state;
      if (phase === 'spiel') return seat === state.turn ? moves(state, seat).map((id) => ({ id, ...LABEL[id], pace: LABEL[id].pace * (state.coins.length > 4 ? 0.8 : 1) })) : [];
      if (!state.wait.includes(seat)) return [];
      if (phase === 'fertig') return [{ id: 'weiter', label: { de: 'Weiter', en: 'Continue' }, tone: 'gold', pace: 0.2 }];
      if (phase === 'versichern') {
        const n = state.hands[seat][0].bet / 2; const safe = canInsure(state, seat);
        return [{ id: 'ohne', label: safe ? { de: 'Ohne Versicherung', en: 'No insurance' } : { de: 'Weiterspielen', en: 'Play on' }, tone: 'gold', pace: 0.5 },
          ...(safe ? [{ id: 'versichern', label: { de: `Versichern: ${n}`, en: `Insure: ${n}` }, tone: 'muted', pace: 0.7 }] : []),
          ...(canQuit(state, seat) ? [{ id: 'aufgeben', label: LABEL.aufgeben.label, tone: 'muted', pace: 0.7 }] : [])];
      }
      if (phase !== 'setzen') return [];
      const best = usual(state, seat); const again = state.last[seat] === best;
      const small = sideBet(state); const has = state.side?.[seat] || {};
      const extra = Object.entries(SIDES).filter(([id, x]) => rules(state)[x.rule] && (has[id] || state.coins[seat] - sideSum(state, seat) >= small + PURSE[state.start].steps[0]))
        .map(([id, x]) => ({ id: `wette:${id}`, label: { de: `${x.de}: ${small}`, en: `${x.en}: ${small}` }, tone: 'muted', selected: !!has[id], quiet: true, pace: 0.3 }));
      return [...stakesFor(state, seat).map((n) => ({ id: `setze:${n}`, label: again && n === best ? { de: `Wieder ${n}`, en: `${n} again` } : String(n), tone: n === best ? 'gold' : 'blue', group: { de: `Einsatz für Blatt ${state.blatt} von ${state.blaetter}`, en: `Stake for hand ${state.blatt} of ${state.blaetter}` }, pace: 0.7 })), ...extra];
    },

    /* 5. Eine Aktion ausführen. state wird direkt geändert. */
    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(':'); const few = state.coins.length < 5;
      const say = (de, en, sound) => ctx.emit({ type: 'say', seat, sound, text: { de, en } });
      const ready = () => { state.wait = state.wait.filter((s) => s !== seat); return !state.wait.length; };

      switch (verb) {
        case 'setze': {
          const n = Number(arg);
          state.bets[seat] = n; state.coins[seat] -= n + sideSum(state, seat);
          say(few ? `Ich setze ${n}` : String(n), few ? `I stake ${n}` : String(n), 'stake');
          if (ready()) state.phase = state.stock.length <= cut(state) && rules(state).mischen !== 'immer' ? 'mischen' : 'geben';
          break;
        }
        case 'wette': { const mine = state.side[seat]; if (mine[arg]) delete mine[arg]; else mine[arg] = { bet: sideBet(state) }; break; }
        case 'mischen':
          reshuffle(state, ctx); state.phase = 'geben';
          ctx.emit({ type: 'deal' });
          break;
        case 'geben': deal(state, ctx); break;
        case 'versichern': case 'ohne':
          if (verb === 'versichern') { const n = state.hands[seat][0].bet / 2; state.safe[seat] = n; state.coins[seat] -= n; say('Versichert', 'Insured', 'stake'); }
          if (ready()) afterAsking(state, ctx);
          break;
        case 'nachsehen': peek(state, ctx); break;
        case 'pause': advance(state); break;
        case 'decken': {
          const waiting = live(state).length || state.hands.flat().some((h) => h.won === null) || kit.sum(state.safe) > 0;
          if (state.house.length === 1 && waiting) { state.house.push(draw(state, ctx)); insured(state, natural(state.house)); }   // europäische Bank
          state.open = true; ctx.emit({ type: 'flip' }); state.phase = live(state).length && bankMust(state) ? 'bank' : 'abrechnen'; break;
        }
        case 'ziehen': state.house.push(draw(state, ctx)); ctx.emit({ type: 'flip' }); if (!bankMust(state)) state.phase = 'abrechnen'; break;
        case 'abrechnen': finish(state, ctx); break;
        case 'weiter': if (ready()) state.phase = 'end'; break;
        default: {
          if (state.phase === 'versichern') {                         // früh aufgegeben, bevor die Bank nachsieht
            const [h] = state.hands[seat]; say('Ich gebe auf', 'I give up', 'lose'); h.status = 'auf'; settle(state, seat, h, h.bet / 2);
            if (ready()) afterAsking(state, ctx);
            break;
          }
          const list = state.hands[seat]; const h = list[state.at];
          if (verb === 'karte') { say('Karte!', 'Hit!'); h.cards.push(draw(state, ctx)); ctx.emit({ type: 'flip' }); check(state, seat, h, false, ctx); }
          if (verb === 'stehen') { say('Ich bleibe', 'I stand', 'pass'); h.status = 'steht'; advance(state); }
          if (verb === 'doppeln') { say('Verdoppelt!', 'Double!', 'double'); state.coins[seat] -= h.bet; h.bet *= 2; h.doubled = true; h.cards.push(draw(state, ctx)); ctx.emit({ type: 'flip' }); check(state, seat, h, true, ctx); }
          if (verb === 'aufgeben') { say('Ich gebe auf', 'I give up', 'lose'); h.status = 'auf'; settle(state, seat, h, h.bet / 2); state.phase = 'pause'; }
          if (verb === 'teilen') {
            say('Geteilt!', 'Split!', 'swap');
            const { asse } = rules(state); const aces = worth(h.cards[0]) === 11 && asse !== 'frei'; const second = newHand([h.cards.pop()], h.bet, true);
            state.coins[seat] -= h.bet; h.split = true; list.splice(state.at + 1, 0, second);
            for (const x of [h, second]) x.cards.push(draw(state, ctx));
            for (const x of [h, second]) if ((aces && !(asse === 'nochmal' && maySplit(state, seat, x))) || total(x.cards) === GOAL) x.status = 'steht';
            ctx.emit({ type: 'flip' });
            if (h.status === 'steht') state.phase = 'pause';
          }
        }
      }
    },

    /* 6. Ist die Runde vorbei? Punkte sind gewonnene und verlorene Münzen. */
    result(state) {
      if (state.phase !== 'end') return null;
      const points = state.coins.map((c, i) => c - state.debt[i] - state.base[i]); const n = points.length;
      const top = Math.max(...points); const best = top > 0 ? points.map((_, i) => i).filter((i) => points[i] === top) : [];
      const winners = points.map((_, i) => i).filter((i) => points[i] > 0);   // jeder spielt nur gegen die Bank: Wer im Plus ist, hat gewonnen
      const feats = points.map((_, i) => { const [w, l] = state.tally[i]; return [...(state.feats?.[i] || []), ...(w >= 3 && !l ? ['ungeschlagen'] : [])]; });
      const names = best.map((s) => `{s${s}}`).join(', '); const lost = coins(-top);
      const title = n === 1
        ? top > 0 ? { de: `${coins(top).de} mehr als vorher`, en: `${coins(top).en} more than before` } : top < 0 ? { de: `Diesmal ${lost.de} weniger`, en: `${lost.en} down this time` } : { de: 'Genau auf null', en: 'Exactly even' }
        : winners.length ? { de: `${names} vorn mit +${top}`, en: `${names} ahead with +${top}` } : top < 0 ? { de: 'Die Bank gewinnt gegen alle', en: 'The dealer beats everyone' } : { de: 'Niemand hat etwas gewonnen', en: 'Nobody won anything' };
      const lines = [{ label: { de: 'Gespielte Blätter', en: 'Hands played' }, value: String(state.blaetter) }];
      if (n === 1) { const [w, l, t] = state.tally[0]; lines.push({ label: { de: 'Gewonnen, verloren, Gleichstand', en: 'Won, lost, tied' }, value: `${w} / ${l} / ${t}` }); }
      if (state.best.seat !== null) lines.push({ label: n === 1 ? { de: 'Bestes Blatt', en: 'Best hand' } : { de: `Bestes Blatt: {s${state.best.seat}}`, en: `Best hand: {s${state.best.seat}}` }, value: `+${state.best.n}` });
      if (state.jacks) lines.push({ label: { de: 'Blackjack bekommen', en: 'Blackjacks dealt' }, value: `${state.jacks}×` });
      if (n === 1 && state.extra) lines.push({ label: { de: 'Nebenwetten', en: 'Side bets' }, value: signed(state.extra[0]) });
      if (n > 1) lines.push({ label: { de: 'Ergebnis der Bank', en: 'Dealer’s result' }, value: signed(state.bank) });
      state.debt.forEach((d, i) => { if (d > state.lent[i]) lines.push({ label: n === 1 ? { de: 'Nachschub, zählt als Minus', en: 'Top-up, counts as a loss' } : { de: `{s${i}}: Nachschub, zählt als Minus`, en: `{s${i}}: top-up, counts as a loss` }, value: `−${d - state.lent[i]}` }); });
      return {
        points, winners, aside: points.map((_, i) => i).filter((i) => points[i] === 0), title, lines, ...(feats.some((f) => f.length) ? { feats } : {}),
        ...(n === 1 ? { total: signed(top), totalSeat: 0 } : best.length === 1 ? { total: `+${top}`, totalSeat: best[0] } : {}),
        carry: { coins: state.coins.slice(), debt: state.debt.slice(), last: state.last.slice(), out: [...state.out, ...state.house, ...state.hands.flat().flatMap((h) => h.cards)].sort() },
      };
    },

    /* 7. Was sieht dieser Sitz? Alles liegt offen, nur die zweite Karte der Bank und der Schlitten nicht. */
    view(state, seat) {
      const { phase, turn } = state; const done = over(state); const n = state.coins.length;
      const focus = (i) => (i === turn ? state.at : Math.max(0, state.hands[i].findLastIndex((h) => h.status !== 'offen')));   // dieses Blatt liegt am Platz
      const cards = (h) => h.cards.map((c) => show(c, h.status === 'zuviel' || h.status === 'auf' ? { dim: true } : undefined));
      const zones = state.hands.map((list, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: list.length ? cards(list[focus(i)]) : [] }));
      const mine = seat >= 0 ? state.hands[seat] : [];

      // Die Bank liegt in der Mitte. Geteilte eigene Blätter kommen beschriftet daneben, solange sie nicht an der Reihe sind.
      if (state.house.length) {
        const up = shown(state); const has = spoken(up); const last = done || phase === 'abrechnen'; const sum = total(up);
        zones.push({ id: 'bank', kind: 'row', label: last ? { de: natural(up) ? 'Bank: Blackjack' : `Bank: ${sum}`, en: natural(up) ? 'Dealer: blackjack' : `Dealer: ${sum}` } : { de: `Bank: ${has.de}`, en: `Dealer: ${has.en}` }, cards: [...up.map((c) => show(c)), ...hide(state.house.length - up.length, 'bank')] });
      }
      if (mine.length > 1) mine.forEach((h, k) => {
        if (k === focus(seat)) return; const sum = total(h.cards);
        zones.push({ id: `blatt${k + 1}`, kind: 'row', label: { de: `Dein Blatt ${k + 1}: ${sum}`, en: `Your hand ${k + 1}: ${sum}` }, cards: cards(h) });
      });
      else if (state.stock.length) zones.push({ id: 'schlitten', kind: 'stack', label: { de: 'Schlitten', en: 'Shoe' }, cards: hide(1, 'schlitten'), count: state.stock.length });

      // Neben der Summe ist auf dem Handy Platz für zwei kurze Angaben.
      const facts = [{ label: { de: 'Blatt', en: 'Hand' }, value: { de: `${state.blatt} von ${state.blaetter}`, en: `${state.blatt} of ${state.blaetter}` } }];
      const stake = seat < 0 ? 0 : phase === 'setzen' || phase === 'mischen' || phase === 'geben' ? state.bets[seat] : kit.sum(mine, (h) => h.bet);   // ohne Nebenwetten, die sind schon abgerechnet
      if (stake) facts.push({ label: { de: 'Einsatz', en: 'Stake' }, value: String(stake) });
      else if (seat >= 0 && state.debt[seat]) facts.push({ label: { de: 'Nachschub', en: 'Top-up' }, value: `−${state.debt[seat]}` });

      let score = null;
      if (state.house.length) score = seat >= 0 ? { left: total(mine[focus(seat)].cards), op: ':', right: total(shown(state)), leftLabel: { de: 'Du', en: 'You' }, rightLabel: { de: 'Bank', en: 'Dealer' } } : { left: total(shown(state)), op: '/', right: GOAL, leftLabel: { de: 'Bank', en: 'Dealer' }, rightLabel: { de: 'Ziel', en: 'Goal' } };

      return {
        phase, dealer: null, prompt: promptFor(state, seat), tip: tipFor(state, seat), zones, facts, score,
        // Wer fertig ist, darf die Züge der anderen und der Bank vorspulen.
        ...(n > 2 && seat >= 0 && ['spiel', 'pause', 'decken', 'bank'].includes(phase) && turn !== seat && finished(state, seat) ? { idle: true } : {}),
        seats: state.hands.map((list, i) => ({ cards: kit.sum(list, (h) => h.cards.length), coins: state.coins[i], badges: badgesFor(state, i, seat) })),
      };
    },

    /*
     * 8. Für die KI: verdeckte Bankkarte und Schlitten neu mischen. Hat die Bank schon
     *    nachgesehen und spielt weiter, dann hat sie sicher keinen Blackjack.
     */
    determinize(state, seat, rng) {
      const s = kit.clone(state);
      const pool = kit.shuffle(unseen(s), rng);
      if (!s.open && s.house.length > 1) {
        const at = pool.findIndex((c) => !s.peeked || !natural([s.house[0], c]));
        s.house[1] = pool.splice(at, 1)[0];
      }
      s.stock = pool;
      return s;
    },

    /* 9. Begründet den Tipp-Knopf in einem halben Satz. */
    explain(state, seat, actionId) {
      const [verb, arg] = actionId.split(':');
      if (verb === 'setze') {
        const pool = state.stock.length <= cut(state) || rules(state).mischen === 'immer' ? [] : state.stock; const extra = kit.sum(pool, (c) => { const w = worth(c); return w >= 10 ? 1 : w <= 6 ? -1 : 0; }) / Math.max(1, pool.length / 52);
        if (extra >= 1 && Number(arg) > stakesFor(state, seat)[0]) return { de: 'im Schlitten sind noch auffällig viele Zehnen und Asse', en: 'the shoe still holds a lot of tens and aces' };
        if (extra <= -1) return { de: 'im Schlitten sind nur noch wenige hohe Karten', en: 'few high cards are left in the shoe' };
        return Number(arg) <= PURSE[state.start].steps[1] ? { de: 'die Bank ist leicht im Vorteil, kleine Einsätze halten länger', en: 'the dealer has a slight edge, and small stakes last longer' } : { de: 'im Schnitt ist die Bank leicht im Vorteil', en: 'on average the dealer has a slight edge' };
      }
      if (verb === 'wette') { const lost = 100 - Math.round(sideReturn(arg, rules(state).decks)); return { de: `auf Dauer verlierst du damit ${lost} von 100 Münzen`, en: `in the long run it loses you ${lost} of 100 coins` }; }
      if (state.phase === 'versichern' && verb === 'aufgeben') { const sum = total(state.hands[seat][0].cards); return { de: `${sum} gegen ${upName(state).de} verliert meistens, so rettest du die Hälfte`, en: `${sum} against ${upName(state).en} mostly loses, this way you save half` }; }
      if (verb === 'ohne' && !canInsure(state, seat)) return { de: 'dein Blatt ist zu gut zum Aufgeben', en: 'your hand is too good to give up' };
      if (verb === 'ohne') return { de: 'auf Dauer kostet die Versicherung mehr, als sie bringt', en: 'in the long run insurance costs more than it returns' };
      if (verb === 'versichern') { const pool = unseen(state); return pool.filter((c) => worth(c) === 10).length * 3 > pool.length ? { de: 'gerade sind ungewöhnlich viele Zehnen übrig', en: 'unusually many tens are left right now' } : { de: 'das hilft nur, wenn die Bank Blackjack hat', en: 'this only helps if the dealer has blackjack' }; }
      if (!LABEL[verb]) return null;

      const { cards } = state.hands[seat][state.at]; const { sum, soft } = count(cards); const up = worth(state.house[0]); const weak = up <= 6; const u = upName(state);
      const bad = { de: u.de.replace(' ', ' schwache '), en: u.en.replace(/^an? /, 'a weak ') }; const R = rules(state);
      if (R.viele && verb === 'karte' && cards.length === R.viele - 1 && risk(state, cards)) return { de: 'eine Karte noch, dann gewinnst du sofort', en: 'one more card and you win at once' };
      if (R.spielart === 'offen' && verb !== 'teilen' && verb !== 'aufgeben' && !(verb === 'karte' && (soft || sum <= 11))) {   // beide Bankkarten liegen offen: Dann zählt ihre Summe
        const b = total(state.house); if (verb === 'doppeln') return b >= 12 && b <= 16 ? { de: `die Bank hat ${b} und überkauft sich leicht`, en: `the dealer has ${b} and may well go bust` } : { de: 'du bekommst dann nur noch eine Karte', en: 'you will get only one more card' };
        if (b >= 17) return sum > b ? { de: `${sum} schlägt die ${b} der Bank schon`, en: `${sum} already beats the dealer’s ${b}` } : verb === 'karte' ? { de: `gegen ${b} brauchst du mehr`, en: `you need more against ${b}` } : { de: `mehr als ${sum} ist kaum drin`, en: `more than ${sum} is hardly possible` };
        return verb === 'karte' ? { de: `die Bank hat ${b}, da reicht ${sum} selten`, en: `the dealer has ${b}, so ${sum} rarely wins` } : { de: `die Bank hat ${b} und muss noch ziehen`, en: `the dealer has ${b} and must still draw` };
      }
      if (verb === 'karte') {
        if (soft) return sum >= 18 ? { de: `${sum} ist gegen ${u.de} oft zu wenig, und überkaufen geht nicht`, en: `${sum} is often too little against ${u.en}, and you cannot bust` } : { de: 'mit dem Ass kannst du dich nicht überkaufen', en: 'with the ace you cannot go bust' };
        if (sum <= 11) return { de: `mit ${sum} kann dir keine Karte schaden`, en: `no card can hurt you with ${sum}` };
        if (sum === 12 && up <= 3) return { de: 'bei 12 ist nur knapp jede dritte Karte zu viel', en: 'with 12, only about one card in three is too much' };
        if (sum <= 16 && !weak) return { de: `hinter ${dative(state)} steckt oft ein starkes Blatt, da reicht ${sum} selten`, en: `${u.en} often hides a strong hand, so ${sum} rarely wins` };
        return { de: `mit ${sum} ist das gewagt`, en: `that is daring with ${sum}` };
      }
      if (verb === 'stehen') {
        if (soft && sum >= 18) return { de: sum === 18 ? `18 genügt gegen ${u.de} meistens` : `${sum} ist ein starkes Blatt`, en: sum === 18 ? `18 is usually enough against ${u.en}` : `${sum} is a strong hand` };
        if (sum >= 17) return { de: `bei ${sum} wären die meisten Karten zu viel`, en: `with ${sum}, most cards would be too much` };
        if (sum >= 12 && weak) return { de: `mit ${dative(state)} überkauft sich die Bank oft, da wartest du besser`, en: `with ${u.en} the dealer often busts, so better wait` };
        return { de: 'dann gewinnst du nur, wenn sich die Bank überkauft', en: 'then you only win if the dealer goes bust' };
      }
      if (verb === 'doppeln') {
        if (soft) return weak ? { de: `überkaufen geht nicht, und die Bank zeigt ${bad.de}`, en: `you cannot bust, and the dealer shows ${bad.en}` } : { de: 'du bekommst dann nur noch eine Karte', en: 'you will get only one more card' };
        if (sum >= 9 && sum <= 11) return weak ? { de: `${sum} ist ein guter Anfang, und die Bank zeigt ${bad.de}`, en: `${sum} is a good start, and the dealer shows ${bad.en}` } : { de: `mit ${sum} macht dich jede Zehn und jedes Bild stark`, en: `with ${sum}, any ten or picture card makes you strong` };
        return { de: 'das kostet doppelt und bringt nur eine Karte', en: 'it costs double and brings only one card' };
      }
      if (verb === 'teilen') {
        const v = worth(cards[0]);
        if (v === 11) return { de: 'zu jedem Ass passt eine Zehn, das sind zwei gute Anfänge', en: 'every ace wants a ten, so these are two good starts' };
        if (v === 8) return { de: '16 ist ein schwaches Blatt, zwei einzelne Achten sind besser', en: '16 is a weak hand, two separate eights are better' };
        if (v === 9 && up <= 9) return { de: `zwei Neunen einzeln bringen gegen ${u.de} mehr als eine 18`, en: `two separate nines earn more against ${u.en} than one 18` };
        if (weak && v !== 10 && v !== 5) return { de: `die Bank zeigt ${bad.de}, da lohnt sich ein zweites Blatt`, en: `the dealer shows ${bad.en}, so a second hand is worth it` };
        if (up === 7 && v <= 7 && v !== 5) return { de: `zwei neue Anfänge sind gegen ${u.de} besser als ${sum}`, en: `two fresh starts are better than ${sum} against ${u.en}` };
        return { de: 'zwei Blätter kosten auch zwei Einsätze', en: 'two hands also cost two stakes' };
      }
      return { de: `${sum} gegen ${u.de} verliert meistens, so rettest du die Hälfte`, en: `${sum} against ${u.en} mostly loses, this way you save half` };
    },
  };
};
