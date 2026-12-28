/*
 * Belote: klassisch, moderne, coinchée, contrée, bulgarisch und nach Art der kroatischen Bela.
 *
 * state.phase:  nehmen  → erster Durchgang: die offene Karte und ihre Farbe annehmen oder passen
 *               farbe   → zweiter Durchgang: eine andere Farbe nennen (ohne offene Karte der einzige)
 *               bieten  → Punkte bieten (coinche, contree) oder die Trumpfart überbieten (bulgarisch)
 *               kontra  → nach dem Kontra: Überkontra oder weiter
 *               neu     → alle haben gepasst, der Nächste gibt
 *               geben   → Restkarten verteilen
 *               play → ende
 *
 * state.trump: 'C' 'S' 'H' 'D', 'N' (sans atout: nichts ist Trumpf) oder 'A' (tout atout: jede Farbe ist Trumpf).
 * Zu viert spielen Sitz 0 und 2 gegen 1 und 3. Zu dritt spielt der Ansager allein gegen beide, ohne Siebener und Achter.
 * Zu zweit liegt alles auf dem Tisch: state.slots[sitz] hat acht Plätze mit einer offenen und einer verdeckten Karte.
 * state.hands[sitz] sind immer die Karten, die der Sitz jetzt spielen könnte.
 *
 * Partei 0 ist überall die des Ansagers, Partei 1 sind die Gegner. settle() rechnet allein aus Zahlen ab,
 * damit die KI genau dieselbe Abrechnung benutzt.
 */
export default (kit) => {
  const { suit, rank, show, hide, sum, clone, SUIT_NAMES } = kit;

  const SUITS = ['C', 'D', 'H', 'S'];                                   // aufsteigend, so wird bulgarisch geboten
  const NATURAL = '789TJQKA';                                           // für Folgen
  const T_ORDER = { 7: 0, 8: 1, Q: 2, K: 3, T: 4, A: 5, 9: 6, J: 7 };
  const P_ORDER = { 7: 0, 8: 1, 9: 2, J: 3, Q: 4, K: 5, T: 6, A: 7 };
  const T_VALUE = { J: 20, 9: 14, A: 11, T: 10, K: 4, Q: 3 };
  const P_VALUE = { A: 11, T: 10, K: 4, Q: 3, J: 2 };
  const N_VALUE = { A: 19, T: 10, K: 4, Q: 3, J: 2 };                   // sans atout, auf 162 gerechnet
  const A_VALUE = { J: 14, 9: 9, A: 6, T: 5, K: 3, Q: 1 };              // tout atout, auf 162 gerechnet
  const CAPOT = 90;
  const NAME = { ...SUIT_NAMES, N: { de: 'Sans atout', en: 'No trumps' }, A: { de: 'Tout atout', en: 'All trumps' } };
  const SHORT = { N: { de: 'Sans', en: 'None' }, A: { de: 'Tout', en: 'All' } };                                        // auf Knöpfen, damit alle in eine Reihe passen
  const ICON = { C: 'C', S: 'S', H: 'H', D: 'D', N: 'N', A: 'G' };
  const low = (x) => ({ de: x.de, en: x.en.toLowerCase() });
  const s = (i) => `{s${i}}`;

  /* ---------------------------------------------------------------- */
  /* Karten                                                            */
  /* ---------------------------------------------------------------- */
  const isTrump = (m, card) => m === 'A' || suit(card) === m;
  const power = (m, card) => (isTrump(m, card) ? T_ORDER : P_ORDER)[rank(card)];
  /** Punkte einer Karte. full: volle Werte bei sans und tout atout, wie in Bulgarien (260 und 258 im Spiel). */
  function worth(m, card, full) {
    const r = rank(card);
    if (m === 'N') return (full ? 2 * (P_VALUE[r] || 0) : N_VALUE[r]) || 0;
    if (m === 'A') return (full ? T_VALUE : A_VALUE)[r] || 0;
    return (suit(card) === m ? T_VALUE : P_VALUE)[r] || 0;
  }
  const lastTrick = (m, full) => (m === 'N' && full ? 20 : 10);
  /** Alles, was es mit dem letzten Stich zu holen gibt. */
  const allPoints = (m, full) => (full && m === 'N' ? 260 : full && m === 'A' ? 258 : 162);

  /** Stelle der Karte, die den Stich gerade gewinnt. */
  function leading(m, trick) {
    const lead = suit(trick[0].card);
    return kit.trickWinner(trick.map((x) => x.card), (c) => (suit(c) === m ? 100 + T_ORDER[rank(c)] : suit(c) === lead ? power(m, c) : -1));
  }
  /** Partei eines Sitzes, solange es noch keinen Ansager gibt: zu viert die Paare, sonst jeder für sich. */
  const camp = (state, seat) => (state.n === 4 ? seat % 2 : state.n === 3 && state.taker !== null && state.phase !== 'bieten' ? (seat === state.taker ? 0 : 1) : seat);
  const mates = (state, a, b) => camp(state, a) === camp(state, b);
  /** 0 Partei des Ansagers, 1 Gegner. */
  const sideOf = (state, seat) => (mates(state, seat, state.taker) ? 0 : 1);
  const seats = (state) => Array.from({ length: state.n }, (_, i) => i);
  const from = (state, first) => seats(state).map((i) => (first + i) % state.n);

  /**
   * Was darf seat legen, und warum nicht mehr? kind: bedienen, steigen (höher in derselben Farbe),
   * trumpfen, hoeher (höher trumpfen), unter (Trumpf, obwohl er nicht reicht). Ohne kind ist alles erlaubt.
   */
  function duty(state, seat) {
    const hand = state.hands[seat]; const { trick, trump: m, opt } = state;
    if (!trick.length) return { list: hand };
    const lead = suit(trick[0].card); const top = trick[leading(m, trick)]; const mate = mates(state, top.seat, seat); const lenient = mate && opt.steigen;
    const beating = (list) => (lenient ? [] : list.filter((c) => power(m, c) > power(m, top.card)));
    const same = hand.filter((c) => suit(c) === lead);
    if (same.length) {
      const over = (isTrump(m, trick[0].card) || opt.hoeher) && suit(top.card) === lead ? beating(same) : [];
      return over.length ? { list: over, kind: 'steigen', top, lead } : { list: same, kind: 'bedienen', top, lead };
    }
    const trumps = hand.filter((c) => suit(c) === m);
    if (!trumps.length || (mate && !opt.stechen)) return { list: hand, top, lead, free: mate && trumps.length ? 'partner' : 'blank' };
    if (suit(top.card) !== m) return { list: trumps, kind: 'trumpfen', top, lead, mate };
    const over = beating(trumps);
    if (over.length) return { list: over, kind: 'hoeher', top, lead, mate };
    return opt.unterfrei ? { list: hand, top, lead, free: 'unter' } : { list: trumps, kind: 'unter', top, lead, mate };
  }

  /* ---------------------------------------------------------------- */
  /* Folgen und Vierlinge                                              */
  /* ---------------------------------------------------------------- */
  const FOUR = { J: 200, 9: 150, A: 100, T: 100, K: 100, Q: 100 };
  const FOUR_RANK = 'QKTA9J';
  const WORD = { 3: { de: 'Tierce', en: 'Tierce' }, 4: { de: 'Cinquante', en: 'Cinquante' }, 5: { de: 'Cent', en: 'Cent' }, four: { de: 'Carré', en: 'Carré' } };
  const PLURAL = { J: { de: 'Buben', en: 'jacks' }, 9: { de: 'Neunen', en: 'nines' }, A: { de: 'Asse', en: 'aces' }, T: { de: 'Zehnen', en: 'tens' }, K: { de: 'Könige', en: 'kings' }, Q: { de: 'Damen', en: 'queens' } };

  function runsIn(cards) {
    const out = [];
    for (const q of SUITS) {
      let run = [];
      for (const r of [...NATURAL, null]) {
        const card = r && `${q}${r}.0`;
        if (card && cards.includes(card)) { run.push(card); continue; }
        if (run.length >= 3) out.push({ kind: 'folge', cards: run, value: run.length === 3 ? 20 : run.length === 4 ? 50 : 100 });
        run = [];
      }
    }
    return out;
  }
  /** Beste Ansagen eines Blatts. Jede Karte zählt nur einmal: Vierling oder Folge, was mehr bringt. */
  function combos(cards) {
    const fours = Object.keys(FOUR).filter((r) => SUITS.every((q) => cards.includes(`${q}${r}.0`))).map((r) => ({ kind: 'carre', cards: SUITS.map((q) => `${q}${r}.0`), value: FOUR[r] }));
    let best = runsIn(cards); let most = sum(best, (x) => x.value);
    for (let k = 1; k < 1 << fours.length; k++) {
      const take = fours.filter((_, i) => k >> i & 1); const used = take.flatMap((x) => x.cards); const list = [...take, ...runsIn(cards.filter((c) => !used.includes(c)))]; const v = sum(list, (x) => x.value);
      if (v > most) { best = list; most = v; }
    }
    return best;
  }
  /** Rang einer Ansage zum Vergleichen: Vierling vor Folge, dann Länge, dann höchste Karte. */
  const height = (x) => (x.kind === 'carre' ? 10000 + x.value * 10 + FOUR_RANK.indexOf(rank(x.cards[0])) : x.cards.length * 100 + NATURAL.indexOf(rank(x.cards.at(-1))));
  const wordOf = (x) => WORD[x.kind === 'carre' ? 'four' : Math.min(5, x.cards.length)];
  const comboName = (x) => {
    if (x.kind === 'carre') return { de: `Carré ${PLURAL[rank(x.cards[0])].de}`, en: `Carré of ${PLURAL[rank(x.cards[0])].en}` };
    const w = wordOf(x); const r = kit.RANK_NAMES[rank(x.cards.at(-1))];
    return { de: `${w.de} bis ${r.de}`, en: `${w.en} to ${r.en.toLowerCase()}` };
  };
  /** Das Blatt, das jemand zu Beginn hatte. */
  const dealt = (state, seat) => state.hands[seat].concat(state.log.filter((x) => x.seat === seat).map((x) => x.card));

  /* ---------------------------------------------------------------- */
  /* Abrechnung                                                        */
  /* ---------------------------------------------------------------- */
  /**
   * o: Regeln (state.opt), c: { trump, value (gebotene Punkte oder null), kontra },
   * r: { eyes: [Ansager, Gegner], capot: 1 Ansager, -1 Gegner, 0 niemand holt alle Stiche, solo: der Ansager allein holt alle,
   *      bel: [,], decl: [,], pot, parts: zu dritt [Gegner 1, Gegner 2] }
   * Ergebnis: ok (true geschafft, false dedans, null Gleichstand), pts je Partei, hold (bleibt offen), have, need, dazu die Teile für die Anzeige.
   */
  function settle(o, c, r) {
    const all = allPoints(c.trump, o.full); const extra = [r.capot > 0 ? CAPOT : 0, r.capot < 0 ? CAPOT : 0];
    const bel = o.belote === 'extra' ? [0, 0] : r.bel; const have = r.eyes[0] + bel[0] + r.decl[0];
    const vs = r.parts && o.dritt ? Math.max(...r.parts) : r.eyes[1] + bel[1] + r.decl[1];
    let ok;
    if (r.foul != null) ok = r.foul === 1;
    else if (c.value >= 500) ok = !!r.solo; else if (c.value >= 250) ok = r.capot > 0;
    else if (c.value) ok = have >= Math.max(c.value, all / 2 + 1);
    else ok = have > vs ? true : have < vs ? false : { offen: null, verloren: false, teilen: true }[o.gleichstand];
    const need = c.value >= 250 ? null : c.value ? Math.max(c.value, all / 2 + 1) : null;
    const fak = o.faktor === 'pik' ? (c.trump === 'S' ? 2 : 1) : o.faktor === 'stufen' ? ({ N: 2, A: 3 }[c.trump] || 1) : 1;
    const doubled = c.kontra > 1 || r.foul != null; const bid = c.value && o.wertung !== 'gemacht' ? c.value : 0; const eyes = c.value && o.wertung === 'vertrag' ? 0 : 1;
    const whole = eyes * (all + (r.foul != null ? 0 : extra[0] + extra[1])); let a = 0; let b = 0; let hold = 0;
    if (ok === true) {
      if (doubled) a = (whole + bid + r.decl[0] + r.decl[1]) * c.kontra;
      else { a = eyes * (r.eyes[0] + extra[0]) + bid + r.decl[0]; b = eyes * (r.eyes[1] + extra[1]) + r.decl[1]; }
    } else if (ok === false) {
      b = whole + bid + r.decl[1] + (o.dedans === 'gegner' ? r.decl[0] : 0); if (o.dedans === 'behalten') a = r.decl[0];
      b *= c.kontra;
    } else if (doubled) hold = (whole + bid + r.decl[0] + r.decl[1]) * c.kontra;
    else { hold = r.eyes[0] + r.decl[0]; b = r.eyes[1] + r.decl[1]; }
    a *= fak; b *= fak; hold *= fak;
    if (o.zehner) {                                                      // die Partei des Ansagers wird gerundet (5 nach unten), die anderen bekommen den Rest
      const tens = (x) => Math.max(0, Math.ceil(x / 10 - 0.5) * 10); const both = Math.round((a + b + hold) / 10) * 10;
      if (hold) { hold = tens(hold); b = both - hold; } else { a = tens(a); b = both - a; }
    }
    const mine = r.bel.slice(); if (ok === false && o.belote === 'mit') { mine[1] += mine[0]; mine[0] = 0; }
    a += mine[0] * fak; b += mine[1] * fak;
    if (ok === true) a += r.pot; else if (ok === false) b += r.pot; else hold += r.pot;
    return { ok, pts: [a, b], hold, have, vs, need, fak, bid, extra, whole, eyes, bel: mine };
  }

  /* ---------------------------------------------------------------- */
  /* Geben                                                             */
  /* ---------------------------------------------------------------- */
  const USUAL = {
    klassisch: { size: 5, up: true }, modern: { size: 5, up: true }, bela: { size: 6 }, bulgarisch: { size: 5 }, coinche: { size: 8 }, contree: { size: 8 },
  };
  function rulesOf(o, n) {
    const { art } = o; const points = art === 'coinche' || art === 'contree';
    return {
      art, points, up: !!USUAL[art].up && n > 2, size: n === 2 ? 8 : USUAL[art].size,
      wide: art === 'modern' || art === 'coinche' || art === 'bulgarisch',                                          // mit sans und tout atout
      full: art === 'bulgarisch' ? o.werte !== 'gleich' : art === 'modern' && o.werte === 'voll',
      zehner: o.runden === 'zehner' || (o.runden === 'ueblich' && art === 'bulgarisch'),
      ansagen: n > 2 && (o.ansagen === 'mit' || (o.ansagen === 'ueblich' && (art === 'bulgarisch' || art === 'bela'))),
      muss: !points && art !== 'bulgarisch' && (o.passen === 'muss' || (o.passen === 'ueblich' && art === 'bela')),
      dreher: points ? o.kontra : art === 'bulgarisch' ? o.kontra : 'ohne', start: o.start,
      wertung: points ? o.wertung : 'gemacht', generale: points && o.generale && n > 2, volee: points && o.volee, vor: points && o.capotvor,
      bube: o.bube, frueh: art === 'modern' && o.frueh, gleichauf: o.gleichauf, belot8: o.belot8, dedans: o.dedans, belote: o.belote,
      unterfrei: o.unterfrei, stechen: o.stechen, steigen: o.steigen, hoeher: o.hoeher, gleichstand: o.gleichstand, faktor: o.faktor, dritt: n === 3 && o.dritt,
    };
  }

  function deal(state, ctx) {
    const { n, opt } = state; const deck = ctx.manifest.deck;
    const cards = kit.shuffle(kit.buildDeck({ ...deck, ranks: n === 3 ? deck.ranks.filter((r) => r > '8') : deck.ranks }), ctx.rng);
    state.first = (state.dealer + 1) % n;
    state.hands = seats(state).map((i) => cards.slice(i * opt.size, (i + 1) * opt.size)); state.stock = cards.slice(n * opt.size); state.slots = null;
    if (n === 2) { state.slots = state.hands.map((h, i) => h.map((top, k) => ({ top, under: state.stock[i * 8 + k] }))); state.stock = []; }
    state.up = opt.up ? state.stock.shift() : null;
    Object.assign(state, { phase: opt.points || opt.art === 'bulgarisch' ? 'bieten' : opt.up ? 'nehmen' : 'farbe', turn: state.first, calls: seats(state).map(() => null), passes: 0, bid: null, pick: null, kontra: 1, kby: null, wait: [], taker: null, trump: null, value: null, forced: false });
    ctx.emit({ type: 'deal' });
    if (opt.up && opt.bube && rank(state.up) === 'J') { state.forced = true; choose(state, state.first, suit(state.up), ctx); }
  }

  /** Trumpf steht fest. */
  function choose(state, seat, m, ctx) {
    state.taker = seat; state.trump = m; state.phase = state.stock.length ? 'geben' : 'play'; state.calls[seat] = { v: 'nimmt', suit: m };
    const say = state.up && m === suit(state.up) ? { de: 'Ich nehme!', en: 'I take it!' } : { de: `${NAME[m].de}!`, en: `${NAME[m].en}!` };
    ctx.emit({ type: 'say', seat, sound: 'announce', text: say });
    if (state.phase === 'play') begin(state);
  }
  function handOut(state) {
    const need = (x) => 8 - state.hands[x].length;
    if (state.up) { state.hands[state.taker].push(state.up); }
    for (const x of from(state, state.first)) state.hands[x].push(...state.stock.splice(0, need(x)));
    begin(state);
  }
  function begin(state) {
    state.phase = 'play'; state.pick = null; state.turn = state.opt.vor && state.value >= 250 ? state.taker : state.first;
  }
  function nextDeal(state, ctx) { state.dealer = (state.dealer + 1) % state.n; deal(state, ctx); }

  /* ---------------------------------------------------------------- */
  /* Bieten                                                            */
  /* ---------------------------------------------------------------- */
  const RUNGS = ['C', 'D', 'H', 'S', 'N', 'A'];
  const trumpsOf = (state) => (state.opt.wide ? RUNGS : SUITS);
  const levels = (state) => { const out = []; for (let v = state.opt.start; v <= 160; v += 10) out.push(v); out.push(250); if (state.opt.generale) out.push(500); return out; };
  /** Gebote, die über dem letzten liegen. */
  const higher = (state) => (state.opt.points ? levels(state).filter((v) => !state.bid || v > state.bid.value) : RUNGS.filter((m) => !state.bid || RUNGS.indexOf(m) > RUNGS.indexOf(state.bid.suit)));
  /** Darf seat das letzte Gebot verdoppeln? 2 Kontra, 4 Überkontra, 0 nein. */
  function doubles(state, seat) {
    if (!state.bid || state.opt.dreher === 'ohne') return 0;
    const own = mates(state, seat, state.bid.seat);
    if (state.kontra === 1) return own ? 0 : 2;
    return state.kontra === 2 && own && state.opt.dreher === 'voll' && !state.opt.points ? 4 : 0;                     // coinche: dafür gibt es die Phase kontra
  }
  function proceed(state, ctx) {
    for (let k = 0; k < state.n; k++) {
      if (state.bid ? state.passes >= state.n - 1 : state.passes >= state.n) {
        if (!state.bid) state.phase = 'neu'; else settleBid(state, ctx);
        return;
      }
      state.turn = (state.turn + 1) % state.n;
      if (higher(state).length || doubles(state, state.turn)) return;
      state.passes += 1; state.calls[state.turn] ||= { v: 'passe' };                                                   // nichts mehr zu entscheiden
    }
  }
  function settleBid(state, ctx) {
    state.taker = state.bid.seat; state.trump = state.bid.suit; state.value = state.bid.value; state.phase = state.stock.length ? 'geben' : 'play';
    if (state.phase === 'play') begin(state);
    ctx.emit({ type: 'sound', name: 'done' });
  }
  const bidText = (b) => {
    if (!b.value) return NAME[b.suit];
    const v = b.value === 250 ? 'Capot' : b.value === 500 ? 'Générale' : b.value;
    return { de: `${v} ${NAME[b.suit].de}`, en: `${v} ${NAME[b.suit].en}` };
  };

  /* ---------------------------------------------------------------- */
  /* Spielen                                                           */
  /* ---------------------------------------------------------------- */
  const pairMate = (m, card) => (isTrump(m, card) && m !== 'N' ? { K: `${suit(card)}Q.0`, Q: `${suit(card)}K.0` }[rank(card)] : null);

  function playCard(state, seat, card, ctx) {
    const { trump: m } = state;
    const mate = pairMate(m, card);
    if (mate) {
      const second = state.log.some((x) => x.seat === seat && x.card === mate);
      if (second || (state.n > 2 && state.hands[seat].includes(mate))) {                                               // zu zweit weiß man erst beim zweiten Bild, dass es ein Paar war
        if (second) { state.bel[seat] += 20; ctx.emit({ type: 'bonus', seat, sound: 'pair', text: state.n > 2 ? { de: 'Rebelote +20', en: 'Rebelote +20' } : { de: 'Belote, Rebelote +20', en: 'Belote, rebelote +20' } }); } else { state.half.push(card); ctx.emit({ type: 'say', seat, sound: 'pair', text: { de: 'Belote!', en: 'Belote!' } }); }
      }
    }
    if (state.opt.ansagen && state.log.length < state.n && !(m === 'N' && state.opt.art === 'bulgarisch')) announce(state, seat, ctx);
    state.hands[seat] = state.hands[seat].filter((c) => c !== card);
    if (state.slots) { const slot = state.slots[seat].find((x) => x.top === card); slot.top = null; }
    state.trick.push({ seat, card }); state.log.push({ seat, card }); state.turn = (seat + 1) % state.n;
  }
  function announce(state, seat, ctx) {
    const best = combos(dealt(state, seat)).sort((a, b) => height(b) - height(a))[0]; if (!best) return;
    state.said[seat] = best.kind === 'carre' ? 'four' : Math.min(5, best.cards.length);
    ctx.emit({ type: 'say', seat, sound: 'announce', text: { de: `${WORD[state.said[seat]].de}!`, en: `${WORD[state.said[seat]].en}!` } });
  }
  /** Nach dem ersten Stich: Nur die Partei mit der höchsten Ansage zeigt ihre und bekommt die Punkte. */
  function compare(state, ctx) {
    const list = from(state, state.log[0].seat).flatMap((x, order) => combos(dealt(state, x)).map((c) => ({ ...c, seat: x, order })));
    if (state.opt.belot8) { const x = list.find((c) => c.cards.length === 8); if (x) { state.eight = x.seat; state.shown = [x]; state.phase = 'ende'; ctx.emit({ type: 'bonus', seat: x.seat, sound: 'big', text: { de: 'Belot! Acht in einer Reihe', en: 'Belot! Eight in a row' } }); return; } }
    const inTrump = (x) => (x.kind === 'folge' && suit(x.cards[0]) === state.trump ? 1 : 0);
    const order = list.slice().sort((a, b) => height(b) - height(a) || inTrump(b) - inTrump(a) || a.order - b.order); const best = order[0]; if (!best) return;
    if (state.opt.gleichauf && order.some((x) => height(x) === height(best) && !mates(state, x.seat, best.seat))) { ctx.emit({ type: 'say', seat: best.seat, sound: 'pass', text: { de: 'Gleich hoch, nichts zählt', en: 'Equal, nothing counts' } }); return; }
    state.shown = list.filter((x) => mates(state, x.seat, best.seat)).map(({ kind, cards, value, seat }) => ({ kind, cards, value, seat }));
    for (const x of seats(state)) { const v = sum(state.shown.filter((c) => c.seat === x), (c) => c.value); if (v) { state.decl[x] = v; ctx.emit({ type: 'bonus', seat: x, sound: 'announce', text: { de: `Ansage +${v}`, en: `Declared +${v}` } }); } }
  }

  function collect(state, ctx) {
    const { trick, trump: m, opt } = state; const winner = trick[leading(m, trick)].seat; const gain = sum(trick, (x) => worth(m, x.card, opt.full));
    state.eyes[winner] += gain; state.tricks[winner] += 1; state.winners.push(winner); state.trick = []; state.turn = winner;
    ctx.emit({ type: 'trick', seat: winner, value: gain });
    if (state.slots) for (const slot of state.slots.flat()) if (!slot.top && slot.under) { slot.top = slot.under; slot.under = null; state.hands[state.slots[0].includes(slot) ? 0 : 1].push(slot.top); }
    if (opt.ansagen && state.winners.length === 1 && !(m === 'N' && opt.art === 'bulgarisch')) { compare(state, ctx); if (state.phase === 'ende') return; }
    if (!state.hands.some((h) => h.length)) {
      const d = lastTrick(m, opt.full); state.eyes[winner] += d; ctx.emit({ type: 'bonus', seat: winner, text: { de: `Letzter Stich +${d}`, en: `Last trick +${d}` } });
      if (state.tricks[winner] + (state.n === 4 ? state.tricks[(winner + 2) % 4] : 0) === state.winners.length) ctx.emit({ type: 'say', seat: winner, sound: 'big', text: { de: 'Capot!', en: 'Capot!' } });
      state.phase = 'ende';
    }
  }

  /** Zahlen für settle(), aus Sicht der Partei des Ansagers. */
  function account(state) {
    const both = (list) => [0, 1].map((k) => sum(seats(state), (x) => (sideOf(state, x) === k ? list[x] : 0)));
    const tricks = both(state.tricks); const foes = seats(state).filter((x) => sideOf(state, x) === 1);
    return {
      eyes: both(state.eyes), bel: both(state.bel), decl: both(state.decl), pot: state.pot,
      capot: tricks[1] === 0 && tricks[0] ? 1 : tricks[0] === 0 && tricks[1] ? -1 : 0, solo: state.tricks[state.taker] === state.winners.length,
      parts: state.n === 3 ? foes.map((x) => state.eyes[x] + (state.opt.belote === 'extra' ? 0 : state.bel[x]) + state.decl[x]) : null,
      foul: state.foul == null ? null : sideOf(state, state.foul),
    };
  }

  /* ---------------------------------------------------------------- */
  /* Verdecktes neu verteilen                                          */
  /* ---------------------------------------------------------------- */
  /**
   * Was der Tisch über die Karten eines Sitzes weiß: limit[sitz][farbe] = höchste Stärke, die noch möglich ist (-1: keine),
   * not[sitz] = Karten, die er sicher nicht hat, has[sitz] = Karten, die er sicher hat.
   */
  function known(state) {
    const { trump: m, opt, n } = state; const free = () => ({ C: 9, S: 9, H: 9, D: 9 });
    const out = { limit: seats(state).map(free), not: seats(state).map(() => []), has: seats(state).map(() => []) };
    if (!m || n === 2) return out;
    const played = new Set(state.log.map((x) => x.card));
    if (state.up && state.phase !== 'geben' && !played.has(state.up)) out.has[state.taker].push(state.up);
    for (const x of state.shown) for (const c of x.cards) if (!played.has(c)) out.has[x.seat].push(c);
    for (let i = 0; i < state.log.length; i += n) {
      const trick = state.log.slice(i, i + n); const lead = suit(trick[0].card);
      for (let k = 1; k < trick.length; k++) {
        const { seat, card } = trick[k]; const l = out.limit[seat]; const top = trick[leading(m, trick.slice(0, k))]; const mate = mates(state, top.seat, seat); const p = power(m, top.card); const lenient = mate && opt.steigen;
        if (suit(card) === lead) { if ((isTrump(m, trick[0].card) || opt.hoeher) && suit(top.card) === lead && !lenient && power(m, card) < p) l[lead] = Math.min(l[lead], p); continue; }
        l[lead] = -1; if (m === 'A' || m === 'N' || (mate && !opt.stechen)) continue;
        if (suit(top.card) !== m) { if (suit(card) !== m) l[m] = -1; continue; }
        if (suit(card) === m) { if (!lenient && power(m, card) < p) l[m] = Math.min(l[m], p); continue; }
        l[m] = opt.unterfrei ? (lenient ? l[m] : Math.min(l[m], p)) : -1;
      }
    }
    for (const x of state.log) {                                                                                          // „Belote!“ verrät die zweite Karte, Schweigen auch
      const mate = pairMate(m, x.card); if (!mate || played.has(mate)) continue;
      if (state.half.includes(x.card)) out.has[x.seat].push(mate); else out.not[x.seat].push(mate);
    }
    return out;
  }

  function determinize(state, seat, rng) {
    const s2 = clone(state); if (s2.phase === 'ende') return s2;
    if (s2.turn !== seat) s2.pick = null;
    if (s2.slots) {
      const holes = s2.slots.flat().filter((x) => x.under); const cards = kit.shuffle(holes.map((x) => x.under), rng); holes.forEach((x, i) => { x.under = cards[i]; });
      return s2;
    }
    const k = known(s2); const others = seats(s2).filter((x) => x !== seat); const room = {}; const pool = []; const base = {};
    for (const o of others) { const sure = [...new Set(k.has[o])].filter((c) => s2.hands[o].includes(c)); base[o] = sure; room[o] = s2.hands[o].length - sure.length; pool.push(...s2.hands[o].filter((c) => !sure.includes(c))); }
    const stock = s2.stock.length; pool.push(...s2.stock); const m = s2.trump;
    const may = (c, o) => o === 'stock' || (!k.not[o].includes(c) && (!m || power(m, c) <= k.limit[o][suit(c)]));
    const holders = stock ? [...others, 'stock'] : others; room.stock = stock;
    const options = new Map(pool.map((c) => [c, holders.filter((o) => may(c, o))]));
    const attempt = () => {
      const got = {}; for (const o of holders) got[o] = [];
      const place = (card, seen) => {
        let free = 0; const list = options.get(card); for (const o of list) free += room[o] - got[o].length;
        if (free > 0) { let y = rng() * free; for (const o of list) { y -= room[o] - got[o].length; if (y < 0) { got[o].push(card); return true; } } }
        for (const o of list) {                                                                                           // alles voll: entlang einer Tauschkette Platz schaffen
          if (seen.includes(o)) continue;
          for (let i = 0; i < got[o].length; i++) {
            const c = got[o][i]; if (!options.get(c).some((q) => q !== o)) continue;
            got[o][i] = card; if (place(c, [...seen, o])) return true; got[o][i] = c;
          }
        }
        return false;
      };
      return kit.shuffle(pool, rng).sort((a, b) => options.get(a).length - options.get(b).length).every((c) => place(c, [])) ? got : null;
    };
    /** Passt die Verteilung zu dem, was im ersten Stich angesagt wurde? */
    const fits = (got) => !s2.opt.ansagen || !s2.log.length || others.every((o) => {
      if (!s2.log.some((x) => x.seat === o) || (s2.trump === 'N' && s2.opt.art === 'bulgarisch')) return true;
      const list = combos([...base[o], ...got[o], ...s2.log.filter((x) => x.seat === o).map((x) => x.card)]).sort((a, b) => height(b) - height(a)); const best = list[0];
      return (best ? (best.kind === 'carre' ? 'four' : Math.min(5, best.cards.length)) : null) === s2.said[o];
    });
    let found = null; for (let i = 0; i < 16; i++) { const got = attempt(); if (!got) continue; found = got; if (fits(got)) break; }
    if (!found) { const mixed = kit.shuffle(pool, rng); found = {}; for (const o of holders) found[o] = mixed.splice(0, room[o]); s2.loose = true; }       // kommt nicht vor, solange known() stimmt (siehe Tests)
    for (const o of others) s2.hands[o] = [...base[o], ...found[o]];
    if (stock) s2.stock = found.stock;
    return s2;
  }

  /* ---------------------------------------------------------------- */
  /* Texte                                                             */
  /* ---------------------------------------------------------------- */
  const cardName = (c) => { const n = kit.cardName(c); return { de: n.de, en: n.en[0].toLowerCase() + n.en.slice(1).replace(/of (.)/, (_, x) => `of ${x.toLowerCase()}`) }; };
  /** Warum geht diese Karte gerade nicht? */
  function reason(state, d, card) {
    const { trump: m } = state; const lead = low(NAME[d.lead]); const top = cardName(d.top.card); const tr = low(NAME[m]);
    if (suit(card) !== d.lead && (d.kind === 'bedienen' || d.kind === 'steigen')) return { de: `Du musst ${lead.de} bedienen`, en: `You must follow ${lead.en}` };
    if (d.kind === 'steigen') return { de: `Du musst ${top.de} überbieten, denn du kannst es`, en: `You must beat the ${top.en}, because you can` };
    const who = d.mate ? { de: `Kein ${lead.de}: Trumpfen ist hier auch beim Partner Pflicht`, en: `No ${lead.en}: at this table you must trump even your partner` } : { de: `Kein ${lead.de}, ein Gegner führt: Du musst trumpfen`, en: `No ${lead.en} and an opponent is winning: you must trump` };
    if (d.kind === 'trumpfen') return who;
    if (d.kind === 'hoeher') return suit(card) === m ? { de: `Zu niedrig: Du musst ${top.de} übertrumpfen`, en: `Too low: you must overtrump the ${top.en}` } : who;
    return { de: `Höher kannst du nicht, aber ${tr.de} musst du trotzdem legen`, en: `You cannot go higher, but you must still play ${tr.en}` };
  }
  function playPrompt(state, seat) {
    const { trump: m } = state; const d = duty(state, seat); if (!state.trick.length) return { de: 'Du spielst aus', en: 'You lead' };
    const lead = low(NAME[d.lead]);
    if (d.kind === 'bedienen') return { de: `Du bist dran: ${lead.de} bedienen`, en: `Your turn: follow ${lead.en}` };
    if (d.kind === 'steigen') return { de: `${NAME[d.lead].de} bedienen und höher legen`, en: `Follow ${lead.en} and play higher` };
    if (d.kind === 'trumpfen') return { de: `Kein ${lead.de}: Du musst trumpfen`, en: `No ${lead.en}: you must trump` };
    if (d.kind === 'hoeher') return { de: `Kein ${lead.de}: Du musst höher trumpfen`, en: `No ${lead.en}: you must overtrump` };
    if (d.kind === 'unter') return { de: `Kein ${lead.de}: Du musst Trumpf legen, auch wenn er nicht reicht`, en: `No ${lead.en}: you must play a trump, even a losing one` };
    if (d.free === 'partner') return { de: 'Dein Partner führt: Leg, was du willst', en: 'Your partner is winning: play anything' };
    return m === 'A' || m === 'N' ? { de: `Kein ${lead.de}: Leg, was du willst`, en: `No ${lead.en}: play anything` } : { de: `Kein ${lead.de}${d.free === 'unter' ? ', kein höherer Trumpf' : ', kein Trumpf'}: freie Wahl`, en: `No ${lead.en}, no ${d.free === 'unter' ? 'higher ' : ''}trump: play anything` };
  }
  function prompt(state, seat, turn) {
    const { phase, trump: m, taker, opt } = state; const me = Array.isArray(turn) ? turn.includes(seat) : turn === seat; const who = Array.isArray(turn) ? turn[0] : turn;
    if (phase === 'ende') return { de: 'Blatt beendet', en: 'Deal over' };
    if (phase === 'neu') return { de: 'Alle passen. Der Nächste gibt neu', en: 'Everyone passed. The next player deals again' };
    if (phase === 'geben') return state.forced ? { de: `Ein Bube liegt offen: ${s(taker)} muss ihn nehmen`, en: `A jack is face up: ${s(taker)} has to take it` } : { de: 'Die übrigen Karten werden verteilt', en: 'The remaining cards are dealt' };
    if (phase === 'nehmen') return me ? { de: `Nimmst du ${NAME[suit(state.up)].de} als Trumpf?`, en: `Do you take ${low(NAME[suit(state.up)]).en} as trumps?` } : { de: `${s(who)} überlegt, ob die Karte passt`, en: `${s(who)} considers the open card` };
    if (phase === 'farbe') {
      if (!me) return { de: `${s(who)} überlegt sich eine Trumpffarbe`, en: `${s(who)} considers a trump suit` };
      if (!mayPass(state, seat)) return { de: 'Alle haben gepasst. Du musst Trumpf bestimmen', en: 'Everyone passed. You have to choose trumps' };
      return state.up ? { de: 'Zweiter Durchgang: eine andere Farbe nennen oder passen', en: 'Second round: name another suit or pass' } : { de: 'Bestimmst du Trumpf, oder passt du?', en: 'Do you choose trumps, or pass?' };
    }
    if (phase === 'kontra') return me ? { de: `Kontra auf ${bidText(state.bid).de}! Verdoppelt ihr noch einmal?`, en: `${bidText(state.bid).en} is doubled! Do you redouble?` } : { de: `Kontra! ${s(who)} überlegt`, en: `Doubled! ${s(who)} is thinking` };
    if (phase === 'bieten') {
      if (!me) return state.bid ? { de: `${s(state.bid.seat)} bietet ${bidText(state.bid).de}. ${s(who)} überlegt`, en: `${s(state.bid.seat)} bids ${bidText(state.bid).en}. ${s(who)} is thinking` } : { de: `${s(who)} überlegt`, en: `${s(who)} is thinking` };
      if (state.pick) return { de: `Wie viele Punkte ${state.n === 4 ? 'schafft ihr' : 'schaffst du'} mit ${NAME[state.pick].de}?`, en: `How many points can you make with ${low(NAME[state.pick]).en}?` };
      if (!state.bid) return opt.points ? { de: 'Biete mit einer Trumpfart oder passe', en: 'Pick trumps to bid, or pass' } : { de: 'Nenn eine Trumpfart oder passe', en: 'Name trumps or pass' };
      return { de: `${s(state.bid.seat)} bietet ${bidText(state.bid).de}. Gehst du höher?`, en: `${s(state.bid.seat)} bids ${bidText(state.bid).en}. Do you go higher?` };
    }
    if (state.trick.length === state.n) { const w = state.trick[leading(m, state.trick)].seat; const gain = sum(state.trick, (x) => worth(m, x.card, opt.full)); return w === seat ? { de: `Dein Stich mit ${gain} Punkten`, en: `Your trick, ${gain} points` } : { de: `Stich für ${s(w)}: ${gain} Punkte`, en: `${s(w)} takes the trick, ${gain} points` }; }
    return me ? playPrompt(state, seat) : { de: `${s(who)} ist dran`, en: `${s(who)} to play` };
  }

  /** Einsteigerhilfe: ein Satz, der das Fachwort oder die Idee erklärt. */
  function tip(state, seat) {
    const { phase, trump: m, opt, n } = state; const we = n === 4;
    if (phase === 'nehmen' || (phase === 'farbe' && !opt.wide)) {
      if (phase === 'farbe' && !mayPass(state, seat)) return { de: 'Nimm die Farbe, in der du Bube, Neun oder die meisten Karten hast.', en: 'Choose the suit where you hold the jack, the nine or the most cards.' };
      return { de: `Im Trumpf sind Bube (20) und Neun (14) die besten Karten. Wer nimmt, muss mehr als die Hälfte der 162 Punkte holen.`, en: 'In trumps the jack (20) and the nine (14) are the best cards. Whoever takes needs more than half of the 162 points.' };
    }
    if (phase === 'farbe') return { de: 'Sans atout: Nichts ist Trumpf, das Ass ist oben. Tout atout: In jeder Farbe ist der Bube oben.', en: 'No trumps: nothing is trump and aces are high. All trumps: the jack is high in every suit.' };
    if (phase === 'kontra') return { de: 'Dann zählt das Blatt vierfach, und der Gewinner bekommt alles.', en: 'The deal then counts four times, and the winners take everything.' };
    if (phase === 'bieten') {
      if (state.pick) return { de: '80 heißt: gut die Hälfte. Mit Belote und Rebelote kommen 20 Punkte dazu. Capot heißt: alle Stiche.', en: '80 means just over half. King and queen of trumps add 20 points. Capot means every trick.' };
      if (opt.points) return state.bid && mates(state, seat, state.bid.seat) ? { de: 'Das ist das Gebot deines Partners. Erhöh nur, wenn dein Blatt wirklich etwas dazugibt.', en: 'That is your partner’s bid. Only raise if your hand really adds something.' } : { de: 'Bube und Neun einer Farbe und ein Ass nebenbei sind schon ein Gebot wert.', en: 'The jack and nine of a suit plus an ace on the side are worth a bid.' };
      return { de: 'Rangfolge: Kreuz, Karo, Herz, Pik, sans atout, tout atout. Wer höher geht, löst das letzte Gebot ab.', en: 'The order is clubs, diamonds, hearts, spades, no trumps, all trumps. A higher bid replaces the last one.' };
    }
    if (phase !== 'play') return null;
    const d = duty(state, seat); const own = sideOf(state, seat) === 0; const hand = state.hands[seat];
    if (!state.trick.length) {
      if (own && m !== 'N' && m !== 'A' && hand.includes(`${m}J.0`)) return { de: 'Der Trumpf-Bube schlägt alles. Spiel ihn aus, und die anderen müssen Trumpf hergeben.', en: 'The jack of trumps beats everything. Lead it and the others have to give up trumps.' };
      if (state.winners.length < 2) return own ? { de: `${we ? 'Ihr braucht' : 'Du brauchst'} mehr als die Hälfte der Punkte, sonst bekommen die Gegner alles.`, en: 'You need more than half of the points, or the opponents get everything.' } : { de: 'Spiel sichere Asse früh aus, solange noch alle bedienen können.', en: 'Lead safe aces early, while everyone can still follow suit.' };
      return null;
    }
    if (d.free === 'partner') return { de: 'Der Stich gehört euch. Leg eine Karte mit vielen Punkten dazu.', en: 'The trick is yours. Add a card with plenty of points.' };
    if (d.kind === 'steigen' && isTrump(m, state.trick[0].card)) return { de: 'Bei Trumpf musst du immer höher legen, wenn du kannst. Reihenfolge: Bube, Neun, Ass, Zehn, König, Dame.', en: 'In trumps you must always play higher if you can. The order is jack, nine, ace, ten, king, queen.' };
    if (d.kind === 'unter') return { de: 'Wer nicht bedienen kann, muss Trumpf legen, solange ein Gegner führt. Auch wenn der Trumpf zu klein ist.', en: 'If you cannot follow suit while an opponent is winning, you must play a trump, even one that is too low.' };
    return null;
  }

  function explain(state, seat, id) {
    const [verb, arg] = id.split(/:(.*)/);
    if (verb === 'passe' || verb === 'weiter') return { de: 'dafür ist dein Blatt nicht stark genug', en: 'your hand is not strong enough for more' };
    if (verb === 'nehmen') return { de: 'in dieser Farbe bist du stark', en: 'you are strong in this suit' };
    if (verb === 'trumpf' || verb === 'farbe') return { de: 'damit holst du am ehesten genug Punkte', en: 'this is your best chance of enough points' };
    if (verb === 'biete') return { de: 'so viel sollte zu schaffen sein', en: 'that much should be possible' };
    if (verb === 'kontra') return { de: 'das werden sie kaum schaffen', en: 'they will hardly make that' };
    if (verb === 'sur') return { de: 'das schafft ihr trotzdem', en: 'you will make it anyway' };
    if (verb !== 'karte') return null;
    const { trump: m, trick, opt } = state; const d = duty(state, seat);
    if (d.list.length === 1) return { de: 'etwas anderes darfst du nicht legen', en: 'nothing else is allowed' };
    if (!trick.length) {
      if (m !== 'N' && isTrump(m, arg)) return m === 'A' ? { de: 'das ist hier eine starke Karte', en: 'this is a strong card here' } : sideOf(state, seat) === 0 ? { de: 'so ziehst du den Gegnern Trumpf', en: 'this draws the opponents’ trumps' } : { de: 'damit gibst du wenig preis', en: 'this gives little away' };
      return rank(arg) === 'A' ? { de: 'das Ass ist die höchste Karte der Farbe', en: 'the ace is the highest card of its suit' } : { de: 'damit gibst du wenig preis', en: 'this gives little away' };
    }
    const all = trick.concat({ seat, card: arg }); const w = all[leading(m, all)].seat; const pts = sum(all, (x) => worth(m, x.card, opt.full));
    if (w === seat) return all.length === state.n ? { de: `damit holst du ${pts} Punkte`, en: `this wins ${pts} points` } : { de: 'damit liegst du vorn', en: 'this puts you ahead' };
    if (mates(state, w, seat)) return worth(m, arg, opt.full) >= 4 ? { de: 'dein Partner liegt vorn, gib ihm Punkte', en: 'your partner is winning, add points' } : { de: 'dein Partner liegt schon vorn', en: 'your partner is already winning' };
    return { de: 'den Stich bekommst du nicht, wirf wenig weg', en: 'you cannot win this trick, throw little away' };
  }

  /* ---------------------------------------------------------------- */
  const mayPass = (state, seat) => !(state.phase === 'farbe' && state.opt.muss && state.passes === state.n - 1 && seat === state.turn);
  const sortHand = (hand, m) => {
    const order = m && 'CSHD'.includes(m) ? [m, ...{ C: 'HSD', S: 'HCD', H: 'SDC', D: 'SHC' }[m]] : [...'SHCD'];
    return hand.slice().sort((a, b) => order.indexOf(suit(a)) - order.indexOf(suit(b)) || power(m, b) - power(m, a));
  };

  return {
    /* Für ai.js und Tests: dieselben Regeln, dieselbe Abrechnung. */
    settle, account, combos, known, duty, worth, allPoints, lastTrick, camp, levels, rulesOf, explain,

    setup(ctx) {
      const n = ctx.players; const zero = () => new Array(n).fill(0);
      const state = {
        phase: 'nehmen', n, dealer: ctx.dealer, first: 0, opt: rulesOf(ctx.options, n), turn: 0, hands: [], stock: [], slots: null, up: null,
        calls: [], passes: 0, bid: null, pick: null, kontra: 1, kby: null, wait: [], taker: null, trump: null, value: null, forced: false,
        trick: [], log: [], winners: [], eyes: zero(), tricks: zero(), bel: zero(), half: [], said: new Array(n).fill(null), shown: [], decl: zero(),
        pot: ctx.carry?.pot || 0, sum: ctx.totals?.slice() || zero(), goal: ctx.goal || 0, eight: null, foul: null,
      };
      deal(state, ctx); return state;
    },

    turn(state) {
      if (state.phase === 'kontra') return state.wait;
      if (['nehmen', 'farbe', 'bieten'].includes(state.phase)) return state.turn;
      return state.phase === 'play' && state.trick.length < state.n ? state.turn : null;
    },

    auto(state) {
      if (state.phase === 'neu') return { id: 'neu', delay: 2000 };
      if (state.phase === 'geben') return { id: 'geben', delay: state.forced ? 2000 : 900 };
      return state.phase === 'play' && state.trick.length === state.n ? { id: 'einsammeln', delay: 1300 } : null;
    },

    legal(state, seat) {
      const { phase, opt } = state;
      if (phase === 'play') return seat === state.turn && state.trick.length < state.n ? duty(state, seat).list.map((card) => ({ id: `karte:${card}`, card })) : [];
      const pass = { id: 'passe', label: { de: 'Passen', en: 'Pass' }, tone: 'muted', pace: 0.7 };
      const early = phase === 'nehmen' && opt.frueh;
      if (phase === 'nehmen' || phase === 'farbe') {
        if (seat !== state.turn) return [];
        const out = phase === 'nehmen' ? [{ id: 'nehmen', label: { de: `${NAME[suit(state.up)].de} nehmen`, en: `Take ${low(NAME[suit(state.up)]).en}` }, icon: suit(state.up), tone: 'gold' }] : [];
        const list = (phase === 'farbe' ? trumpsOf(state) : early ? ['N', 'A'] : []).filter((m) => !state.up || m !== suit(state.up));
        for (const m of list) out.push({ id: `trumpf:${m}`, label: SHORT[m] || NAME[m], icon: ICON[m], group: { de: 'Trumpf', en: 'Trumps' } });
        return mayPass(state, seat) ? [...out, pass] : out;
      }
      if (phase === 'kontra') return state.wait.includes(seat) ? [{ id: 'sur', label: { de: 'Überkontra', en: 'Redouble' }, tone: 'red' }, { id: 'weiter', label: { de: 'Weiter', en: 'Go on' }, tone: 'muted', pace: 0.7 }] : [];
      if (phase !== 'bieten') return [];
      const twice = doubles(state, seat); const double = { id: 'kontra', label: twice === 4 ? { de: 'Überkontra', en: 'Redouble' } : { de: 'Kontra', en: 'Double' }, tone: 'red' };
      if (seat !== state.turn) return opt.volee && twice ? [{ ...double, quiet: true }] : [];
      const list = higher(state); const out = [];
      if (opt.points) {
        if (list.length) for (const m of trumpsOf(state)) out.push({ id: `farbe:${m}`, label: SHORT[m] || NAME[m], icon: ICON[m], selected: state.pick === m, group: { de: 'Trumpf', en: 'Trumps' } });
        if (state.pick) {
          const steps = list.filter((v) => v < 250); const name = NAME[state.pick];
          for (const v of list) {
            const label = v === 250 ? 'Capot' : v === 500 ? 'Générale' : { de: `${v} ${name.de} bieten`, en: `Bid ${v} ${low(name).en}` };
            out.push({ id: `biete:${v}`, label, tone: v < 250 ? 'gold' : 'blue', ...(v < 250 && steps.length > 1 ? { scale: 'gebot', value: v } : {}) });
          }
        }
      } else for (const m of list) out.push({ id: `trumpf:${m}`, label: SHORT[m] || NAME[m], icon: ICON[m], group: { de: 'Trumpf', en: 'Trumps' } });
      if (twice) out.push(double);
      return [...out, pass];
    },

    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(/:(.*)/); const { opt } = state;
      const passed = () => ctx.emit({ type: 'say', seat, sound: 'pass', text: { de: 'Ich passe', en: 'Pass' } });
      if (verb === 'neu') { nextDeal(state, ctx); return; }
      if (verb === 'geben') { handOut(state); ctx.emit({ type: 'deal' }); return; }
      if (verb === 'einsammeln') { collect(state, ctx); return; }
      if (verb === 'karte') { playCard(state, seat, arg, ctx); return; }
      if (state.phase === 'bieten') {
        if (verb === 'farbe') { state.pick = state.pick === arg ? null : arg; return; }
        if (verb === 'kontra') {
          state.kontra = doubles(state, seat); state.kby ??= seat; state.pick = null; state.passes = 0; state.turn = seat; state.calls[seat] = { v: state.kontra === 4 ? 'sur' : 'kontra' };
          ctx.emit({ type: 'say', seat, sound: state.kontra === 4 ? 'redouble' : 'double', text: state.kontra === 4 ? { de: 'Überkontra!', en: 'Redouble!' } : { de: 'Kontra!', en: 'Double!' } });
          if (!opt.points) { proceed(state, ctx); return; }
          if (opt.dreher === 'voll') { state.phase = 'kontra'; state.wait = seats(state).filter((x) => mates(state, x, state.bid.seat)); } else settleBid(state, ctx);
          return;
        }
        state.calls[seat] = verb === 'passe' ? { v: 'passe' } : { v: 'gebot' };
        if (verb === 'passe') { state.passes += 1; passed(); } else {
          state.bid = verb === 'biete' ? { seat, suit: state.pick, value: Number(arg) } : { seat, suit: arg, value: null }; state.passes = 0; state.kontra = 1; state.kby = null;
          state.calls = state.calls.map((c) => (c?.v === 'kontra' || c?.v === 'sur' ? null : c)); state.calls[seat] = { v: 'gebot', suit: state.bid.suit, value: state.bid.value };
          ctx.emit({ type: 'say', seat, sound: 'bid', text: bidText(state.bid) });
        }
        state.pick = null; proceed(state, ctx); return;
      }
      if (state.phase === 'kontra') {
        if (verb === 'sur') { state.kontra = 4; state.calls[seat] = { v: 'sur' }; ctx.emit({ type: 'say', seat, sound: 'redouble', text: { de: 'Überkontra!', en: 'Redouble!' } }); state.wait = []; } else state.wait = state.wait.filter((x) => x !== seat);
        if (!state.wait.length) settleBid(state, ctx);
        return;
      }
      if (verb === 'nehmen' || verb === 'trumpf') { choose(state, seat, verb === 'nehmen' ? suit(state.up) : arg, ctx); return; }
      state.calls[seat] = { v: 'passe' }; state.passes += 1; state.turn = (seat + 1) % state.n; passed();
      if (state.passes < state.n) return;
      if (state.phase === 'nehmen') { state.phase = 'farbe'; state.passes = 0; state.calls = state.calls.map(() => null); } else state.phase = 'neu';
    },

    /** Falsche Karte bei der Spielhilfe „Foul“: Die Partei verliert das Blatt. */
    foul(state, seat) { if (state.phase === 'play') { state.foul = seat; state.phase = 'ende'; } },

    result(state) {
      if (state.phase !== 'ende') return null;
      const { taker, trump: m, opt, n, eight } = state; const all = seats(state); const carry = { pot: 0 }; const nextDealer = (state.dealer + 1) % n;
      if (eight !== null) {
        const gain = Math.max(1000, state.goal, ...state.sum) - state.sum[eight] + 10; const own = all.filter((x) => mates(state, x, eight));
        return { points: all.map((x) => (own.includes(x) ? gain : 0)), winners: own, matchOver: true, nextDealer, carry, title: { de: `Belot! ${s(eight)} hat acht Karten in einer Reihe`, en: `Belot! ${s(eight)} holds eight cards in a row` }, lines: [{ label: { de: 'Damit ist die Partie gewonnen', en: 'That wins the whole game' }, value: `+${gain}` }] };
      }
      const r = account(state); const x = settle(opt, { trump: m, value: state.value, kontra: state.kontra }, r); const { ok } = x; const foes = all.filter((i) => sideOf(state, i) === 1);
      let points = all.map((i) => x.pts[sideOf(state, i)]);
      if (n === 3) {                                                                                                     // zu dritt zählt jeder für sich
        const own = foes.map((i) => (opt.wertung === 'vertrag' && state.value ? 0 : state.eyes[i]) * x.fak + (state.decl[i] + state.bel[i]) * x.fak); const total = own[0] + own[1];
        const part = (k) => (ok !== false && x.pts[1] && total ? (k ? x.pts[1] - Math.round(x.pts[1] * own[0] / total) : Math.round(x.pts[1] * own[0] / total)) : k ? Math.floor(x.pts[1] / 2) : Math.ceil(x.pts[1] / 2));
        points = all.map((i) => (i === taker ? x.pts[0] : part(foes.indexOf(i))));
      }
      const name = NAME[m]; const what = { de: state.value ? bidText({ suit: m, value: state.value }).de : name.de, en: state.value ? bidText({ suit: m, value: state.value }).en : name.en };
      const lines = []; const duo = (a, b) => `${a} : ${b}`; const plus = (v) => (v ? `+${v}` : '0');
      const names = (list) => list.map(s).join(', '); const ours = all.filter((i) => sideOf(state, i) === 0);
      lines.push({ label: `${names(ours)} : ${names(foes)}`, value: r.foul !== null ? 'Foul' : { de: `${duo(r.eyes[0], r.eyes[1])} in Stichen`, en: `${duo(r.eyes[0], r.eyes[1])} in tricks` } });
      if (r.bel[0] + r.bel[1]) lines.push({ label: { de: 'Belote und Rebelote', en: 'Belote and rebelote' }, value: duo(plus(r.bel[0]), plus(r.bel[1])) });
      for (const c of state.shown) lines.push({ label: { de: `${s(c.seat)}: ${comboName(c).de}`, en: `${s(c.seat)}: ${comboName(c).en}` }, value: `+${c.value}` });
      if (r.foul === null) {
        if (x.need) lines.push({ label: { de: `Gebraucht: ${x.need}`, en: `Needed: ${x.need}` }, value: { de: `erreicht: ${x.have}`, en: `reached: ${x.have}` } });
        if (r.capot) lines.push({ label: { de: 'Capot: alle Stiche', en: 'Capot: every trick' }, value: `+${CAPOT}` });
        if (ok === false) lines.push({ label: { de: 'Dedans: verfehlt, die Gegner bekommen alles', en: 'Dedans: failed, the opponents take it all' }, value: String(x.whole) });
        if (ok === null) lines.push({ label: { de: 'Litige: Diese Punkte bekommt, wer das nächste Blatt gewinnt', en: 'Litige: these points go to the winners of the next deal' }, value: String(x.hold) });
      }
      if (x.bid && ok !== null) lines.push({ label: { de: 'Gebotene Punkte', en: 'Points bid' }, value: `+${x.bid}` });
      if (state.kontra > 1) lines.push({ label: state.kontra === 4 ? { de: 'Überkontra, der Gewinner bekommt alles', en: 'Redoubled, winners take all' } : { de: 'Kontra, der Gewinner bekommt alles', en: 'Doubled, winners take all' }, value: `× ${state.kontra}` });
      if (x.fak > 1) lines.push({ label: { de: `${name.de} zählt mehr`, en: `${name.en} count more` }, value: `× ${x.fak}` });
      if (state.pot && ok !== null) lines.push({ label: { de: 'Offen aus dem letzten Blatt', en: 'Left over from the last deal' }, value: `+${state.pot}` });
      if (opt.zehner) lines.push({ label: { de: 'Auf Zehner gerundet', en: 'Rounded to tens' }, value: duo(x.pts[0], x.pts[1]) });
      carry.pot = x.hold;
      const winners = ok === null ? [] : ok ? ours : foes; const tricks = all.map((i) => state.tricks[i] + (n === 4 ? state.tricks[(i + 2) % 4] : 0));
      const feats = all.map((i) => (state.foul !== null || !winners.includes(i) ? [] : [state.bel[i] > 0 && 'belote', tricks[i] === state.winners.length && 'capot', !ok && state.kontra > 1 && 'kontra', !ok && 'dedans', r.eyes[sideOf(state, i)] >= 140 && 'klar'].filter(Boolean)));   // besondere Erfolge (paket.json, feats)
      return {
        points, winners, ...(ok === null ? { aside: all } : {}), nextDealer, carry, lines, total: n === 3 ? all.map((i) => `${points[i]}`).join(' : ') : duo(x.pts[0], x.pts[1]), ...(feats.some((f) => f.length) ? { feats } : {}),
        title: state.foul !== null ? { de: `Foul: ${s(state.foul)}`, en: `Foul: ${s(state.foul)}` } : ok === null ? { de: `Litige: ${x.have} zu ${x.vs}`, en: `Litige: ${x.have} each` }
          : ok ? { de: `${s(taker)} schafft ${what.de}${r.capot > 0 ? ' mit allen Stichen' : ''}`, en: `${s(taker)} makes ${what.en}${r.capot > 0 ? ' with every trick' : ''}` } : { de: `Dedans: ${s(taker)} verfehlt ${what.de}`, en: `Dedans: ${s(taker)} fails with ${what.en}` },
      };
    },

    view(state, seat) {
      const { phase, trump: m, taker, opt, n, trick } = state; const turn = this.turn(state); const me = seat >= 0 && !this.auto(state) && (Array.isArray(turn) ? turn.includes(seat) : seat === turn); const over = phase === 'ende'; const playing = phase === 'play' || over;
      const all = seats(state); const zones = [];
      const full = (h) => m && m !== 'N' && phase === 'play' && h.some((c) => 'KQ'.includes(rank(c)) && h.includes(pairMate(m, c)));
      const pairs = seat >= 0 && n > 2 && full(state.hands[seat]) ? state.hands[seat].filter((c) => pairMate(m, c) && state.hands[seat].includes(pairMate(m, c))) : [];
      const sets = {}; if (seat >= 0 && opt.ansagen && phase === 'play' && state.winners.length === 0 && !(m === 'N' && opt.art === 'bulgarisch')) combos(dealt(state, seat)).forEach((x, i) => x.cards.forEach((c) => { sets[c] = i % 4 + 1; }));
      const face = (c) => show(c, { ...(pairs.includes(c) ? { mark: '20' } : {}), ...(sets[c] ? { set: sets[c] } : {}) });
      if (state.slots) {
        state.slots.forEach((list, i) => { const cards = []; list.forEach((x, k) => { if (x.under) cards.push({ id: `?u${i}-${k}`, face: null, slot: k, under: true }); if (x.top) cards.push(show(x.top, { slot: k })); }); zones.push({ id: `hand${i}`, kind: 'grid', owner: i, cols: 4, cards }); });
      } else state.hands.forEach((h, i) => zones.push({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat ? sortHand(h, m).map(face) : over ? sortHand(h, m).map((c) => show(c)) : hide(h.length, `h${i}-`) }));
      if (state.up && !playing) zones.push({ id: 'offen', kind: 'row', label: { de: 'Offene Karte', en: 'Open card' }, cards: [show(state.up)] });
      if (state.winners.length === 1 && phase === 'play') for (const x of state.shown) {                                  // im zweiten Stich zeigt der Gewinner seine Ansage
        const cards = x.cards.filter((c) => x.seat !== seat && !state.log.some((y) => y.card === c)); if (cards.length) zones.push({ id: `zeig${x.seat}${x.cards[0].slice(0, 2)}`, kind: 'row', owner: x.seat, cards: x.cards.map((c) => ({ id: `zeig-${c}`, face: kit.face(c), ...(cards.includes(c) ? {} : { dim: true }) })) });
      }
      zones.push({ id: 'stich', kind: 'trick', cards: trick.map((x) => show(x.card, { by: x.seat })) });

      const call = (c) => ({ passe: { text: { de: 'Passt', en: 'Passed' }, tone: 'muted' }, kontra: { text: { de: 'Kontra', en: 'Double' }, tone: 'red' }, sur: { text: { de: 'Überkontra', en: 'Redouble' }, tone: 'red' }, gebot: c.suit && { text: c.value ? String(c.value === 250 ? 'Capot' : c.value === 500 ? 'Générale' : c.value) : NAME[c.suit], icon: ICON[c.suit], tone: 'gold' }, nimmt: c.suit && { text: { de: 'Ansager', en: 'Declarer' }, icon: ICON[c.suit], tone: 'gold' } }[c.v]);
      const badges = (i) => {
        const out = [];
        if (m) {
          if (i === taker) out.push({ text: state.value ? String(state.value === 250 ? 'Capot' : state.value === 500 ? 'Générale' : state.value) : { de: 'Ansager', en: 'Declarer' }, icon: ICON[m], tone: 'gold' });
        } else if (state.calls[i]) { const b = call(state.calls[i]); if (b) out.push(b); }
        const mine = state.shown.filter((x) => x.seat === i); const roomy = i === seat; for (const x of mine) out.push({ text: roomy ? comboName(x) : wordOf(x), ...(x.kind === 'folge' ? { icon: suit(x.cards[0]) } : {}), tone: 'green' });
        if (!mine.length && state.said[i] && state.winners.length === 0) out.push({ text: WORD[state.said[i]], tone: 'green' });
        if (state.bel[i] && (roomy || out.length < 2)) out.push({ text: 'Belote', tone: 'green' });
        if (!out.length && n === 4 && seat >= 0 && i === (seat + 2) % 4) out.push({ text: { de: 'Partner', en: 'Partner' }, tone: 'blue' });
        return out;
      };
      const facts = [];
      if (m) facts.push({ label: { de: 'Trumpf', en: 'Trumps' }, value: NAME[m], icon: ICON[m] });
      if (m && state.value) facts.push({ label: { de: 'Gebot', en: 'Bid' }, value: `${state.value >= 500 ? 'Générale' : state.value === 250 ? 'Capot' : state.value}${state.kontra > 1 ? ` × ${state.kontra}` : ''}` }); else if (m && state.kontra > 1) facts.push({ label: { de: 'Zählt', en: 'Counts' }, value: `× ${state.kontra}` });
      if (!m && state.bid) facts.push({ label: { de: 'Höchstes Gebot', en: 'Highest bid' }, value: bidText(state.bid), icon: ICON[state.bid.suit] });
      if (state.pot) facts.push({ label: { de: 'Offen vom letzten Blatt', en: 'Left over' }, value: String(state.pot) });

      let meters = [];
      if (playing && m && state.eight === null) {
        const max = allPoints(m, opt.full); const r = account(state); const cnt = opt.belote === 'extra' ? [0, 0] : r.bel; const have = [0, 1].map((k) => r.eyes[k] + cnt[k] + r.decl[k]); const whole = max + cnt[0] + cnt[1] + r.decl[0] + r.decl[1];
        const need = state.value >= 250 ? max : state.value ? Math.max(state.value, max / 2 + 1) : opt.dritt ? null : Math.floor(whole / 2) + 1;
        if (opt.dritt) meters = all.map((i) => ({ label: { de: 'Punkte', en: 'Points' }, seat: i, value: state.eyes[i] + state.decl[i] + (opt.belote === 'extra' ? 0 : state.bel[i]), max }));
        else {
          const us = seat >= 0 ? sideOf(state, seat) : 0; const title = (k) => (seat < 0 ? (k ? { de: 'Gegner', en: 'Opponents' } : { de: 'Ansager', en: 'Declarer' }) : k !== us ? { de: 'Gegner', en: 'Them' } : n === 4 || k === 1 ? { de: 'Wir', en: 'Us' } : { de: 'Du', en: 'You' });
          meters = [us, 1 - us].map((k) => ({ label: title(k), value: have[k], max: whole, goal: Math.min(whole, k ? whole + 1 - need : need), ...(n === 2 ? { seat: k ? 1 - taker : taker } : { mine: seat >= 0 && k === us }) }));
        }
      }
      const d = me && phase === 'play' ? duty(state, seat) : null; const why = {};
      if (d?.kind) for (const c of state.hands[seat]) if (!d.list.includes(c)) why[c] = reason(state, d, c);
      const k = state.winners.length;
      return {
        phase, prompt: prompt(state, seat, turn), tip: me ? tip(state, seat) : null, dealer: state.dealer, zones, facts, meters, ...(Object.keys(why).length ? { why } : {}),
        seats: all.map((i) => ({ cards: state.slots ? sum(state.slots[i], (x) => (x.top ? 1 : 0) + (x.under ? 1 : 0)) : state.hands[i].length, tricks: state.tricks[i], points: state.eyes[i], badges: badges(i) })),
        lastTrick: k ? { winner: state.winners[k - 1], cards: state.log.slice((k - 1) * n, k * n).map((x) => show(x.card, { by: x.seat })) } : null,
      };
    },

    determinize,
  };
};
