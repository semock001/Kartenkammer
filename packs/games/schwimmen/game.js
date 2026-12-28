/*
 * Schwimmen (31) – kommentiertes Beispiel für ein eigenes Spiel. Lizenz: CC0-1.0.
 *
 * So liest du die Datei: Der Zustand (state) ist ein einfaches Objekt. Die
 * nummerierten Funktionen unten beantworten je eine Frage: Wer ist dran? Was
 * ist erlaubt? Was passiert dann? Was sieht wer? Ist die Runde vorbei?
 * Das vollständige Format steht in docs/PAKETFORMAT.md.
 *
 * Eine Runde der App ist hier ein ganzer Durchgang: Das Spiel gibt selbst so
 * lange neu, bis nur noch einer übrig ist (siehe deal und reveal).
 *
 * state.lives[sitz]:  3, 2, 1 = Leben, 0 = schwimmt, -1 = ausgeschieden
 * state.phase:        geber (Geber wählt sein Blatt) → play → auf (aufgedeckt,
 *                     kurze Pause) → show (alle bestätigen) → geber … → end
 * state.regeln:       die Hausregeln dieser Partie (paket.json, options)
 * state.konto:        Striche oder Punkte je Sitz, wenn nicht um Leben gespielt wird
 */
export default (kit) => {
  const { suit, rank, show, hide, cardName } = kit;
  const SUITS = kit.SUITS;
  const ORDER = '23456789TJQKA';

  // So wird ohne Hausregeln gespielt. Ältere Spielstände haben noch kein state.regeln.
  const NORMAL = {
    spielart: 31, wertung: 'leben', ohneschwimmen: false, gibt: 'reihum', drilling: true, alle: 'frei', mehrere: false, schieben: 'neu',
    klopfen: 'sofort', nachtausch: false, letzter: 'einer', gleichstand: 'alle', falsch: false, einunddreissig: 'sofort', feuer: 'eins',
  };
  const rules = (state) => state.regeln || NORMAL;
  const sizeOf = (R) => (R.spielart === 41 ? 4 : 3);             // so viele Karten hat jeder, und so viele liegen auf dem Tisch

  const worth = (card) => { const r = rank(card); return r === 'A' ? 11 : 'TJQK'.includes(r) ? 10 : Number(r); };

  /** Wert eines Blatts: beste Farbe, 30,5 für einen Drilling, 32 für Feuer. Mit vier Karten 40,5 und 42. Mehr als 31 oder 41 gibt keine Farbe (zwei gleiche Asse). */
  function value(hand, R = NORMAL) {
    if (hand.length === sizeOf(R) && hand.every((c) => rank(c) === rank(hand[0]))) {
      if (rank(hand[0]) === 'A' && R.feuer !== 'nie') return R.spielart + 1;
      if (R.drilling) return R.spielart - 0.5;
    }
    return Math.min(R.spielart, Math.max(...SUITS.map((s) => kit.sum(hand.filter((c) => suit(c) === s), worth))));
  }
  const bestSuit = (hand) => SUITS.reduce((best, s) => {
    const n = kit.sum(hand.filter((c) => suit(c) === s), worth);
    return n > best.n ? { s, n } : best;
  }, { s: null, n: -1 }).s;
  /** Zum Vergleichen: der Wert, mit der Hausregel „Farbe entscheidet“ danach Farbe (Kreuz, Pik, Herz, Karo) und höchste Karten. */
  function strength(hand, R) {
    const v = value(hand, R); if (R.gleichstand !== 'farbe') return [v];
    const s = bestSuit(hand); const high = (list) => list.map((c) => ORDER.indexOf(rank(c))).sort((a, b) => b - a);
    return Number.isInteger(v) && v <= R.spielart ? [v, -SUITS.indexOf(s), ...high(hand.filter((c) => suit(c) === s))] : [v, ...high(hand)];
  }
  const compare = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? -1) - (b[i] ?? -1); if (d) return d; } return 0; };
  /** Wer liegt ganz unten? Meist einer, bei Gleichstand mehrere. */
  function lowest(hands, seats, R) {
    const keys = seats.map((s) => strength(hands[s], R)); const low = keys.reduce((a, b) => (compare(b, a) < 0 ? b : a));
    return seats.filter((_, i) => compare(keys[i], low) === 0);
  }

  const half = (v) => (Number.isInteger(v) ? String(v) : `${v < 0 ? '−' : ''}${Math.floor(Math.abs(v))}½`).replace('-', '−');
  const text = (v, R = NORMAL) => (v > R.spielart ? { de: 'Feuer', en: 'Fire' } : { de: half(v), en: half(v) });
  const NUMBER = { 2: { de: 'zwei', en: 'two' }, 3: { de: 'drei', en: 'three' }, 4: { de: 'vier', en: 'four' } };

  const alive = (state) => state.lives.map((_, i) => i).filter((i) => state.lives[i] >= 0);
  function nextSeat(state, from) {
    for (let k = 1; k <= state.lives.length; k++) { const s = (from + k) % state.lives.length; if (state.lives[s] >= 0) return s; }
    return from;
  }

  /** Hausregel „Größeres Blatt“: 52 Karten oder alles doppelt. Reichen 32 für vier Karten je Spieler nicht, sind es von selbst 52. */
  function deckFor(deck, { blatt = 32, spielart }, players) {
    const cards = blatt === 32 && spielart === 41 && players > 6 ? 52 : blatt;
    return cards === 32 ? deck : { ...deck, ranks: cards === 64 ? deck.ranks : [...ORDER], copies: cards > 52 ? 2 : 1 };
  }

  /** Gibt ein neues Blatt. */
  function deal(state, ctx) {
    const size = sizeOf(rules(state)); const deck = kit.shuffle(kit.buildDeck(state.deck || ctx.manifest.deck), ctx.rng);
    state.blatt += 1;
    state.hands = state.lives.map((n) => (n >= 0 ? deck.splice(0, size) : []));
    state.known = state.lives.map(() => []);     // offen genommene Karten, die jeder gesehen hat
    state.table = []; state.extra = []; state.gone = [];
    if (state.wahl) state.extra = deck.splice(0, size); else state.table = deck.splice(0, size);
    state.stock = deck;
    state.pick = null; state.passes = 0; state.knocker = null; state.last = []; state.zug = 0; state.nach = false;
    state.losers = []; state.reason = null; state.wait = [];
    state.phase = state.wahl ? 'geber' : 'play';
    state.turn = state.wahl ? state.dealer : nextSeat(state, state.dealer);
    ctx.emit({ type: 'deal' });
    if (!state.wahl) openCheck(state, ctx, true);
  }

  /** Hat jemand Feuer oder 31, ist das Blatt sofort vorbei. dealt: Die Karten sind frisch gegeben. */
  function openCheck(state, ctx, dealt = false) {
    const R = rules(state); const full = R.spielart; const fire = full + 1;
    for (const goal of R.einunddreissig === 'weiter' ? [fire] : [fire, full]) {
      const seat = alive(state).find((s) => value(state.hands[s], R) === goal);
      if (seat === undefined) continue;
      const word = full === 41 ? { de: 'Einundvierzig!', en: 'Forty-one!' } : { de: 'Einunddreißig!', en: 'Thirty-one!' };
      ctx.emit({ type: 'say', sound: goal === fire ? 'fire' : 'done', seat, text: goal === fire ? { de: 'Feuer!', en: 'Fire!' } : word });
      reveal(state, ctx, goal === fire ? 'feuer' : 'schnauz', seat, dealt);
      return true;
    }
    return false;
  }

  /** Aufdecken und Leben abziehen (oder Striche und Punkte aufschreiben). */
  function reveal(state, ctx, reason, seat = null, dealt = false) {
    const R = rules(state); const seats = alive(state); const mine = (s) => value(state.hands[s], R);
    const low = lowest(state.hands, seats, R);
    state.phase = 'auf'; state.reason = reason; state.hero = seat; state.pick = null; state.nach = false;
    if (reason === 'feuer') { state.feuer ||= []; state.feuer.push(seat); }   // für die besonderen Erfolge
    if (reason === 'schnauz') state.voll = (state.voll || 0) | 1 << seat; for (const s of seats) if (mine(s) === R.spielart - 0.5) state.drilling = (state.drilling || 0) | 1 << s;
    // Wie viel kostet es? Meist ein Leben, mit Hausregeln zwei: falsch geklopft oder Feuer.
    const wrong = R.falsch && reason === 'klopfen' && low.includes(seat);
    const hot = reason === 'feuer' && (R.feuer === 'zwei' || (R.feuer === 'geben' && dealt)) ? 2 : 1;
    const cost = (s) => (wrong && s === seat ? 2 : hot);
    state.preis = hot;

    if (R.wertung === 'punkte') {                                 // jeder schreibt sein Blatt auf, zu verlieren gibt es nichts
      state.losers = wrong ? [seat] : [];
      for (const s of seats) state.konto[s] += wrong && s === seat ? -mine(s) : mine(s);
      ctx.emit({ type: 'flip' });
      for (const s of seats) ctx.emit({ type: 'bonus', seat: s, sound: state.losers.includes(s) ? 'bust' : 'peg', text: `${state.losers.includes(s) ? '−' : '+'}${half(mine(s))}` });
      return;
    }

    let losers = low;
    if (reason === 'feuer') losers = seats.filter((s) => mine(s) !== R.spielart + 1);
    else if (reason === 'schnauz' && R.einunddreissig === 'alle') losers = seats.filter((s) => mine(s) !== R.spielart);
    if (R.wertung === 'striche') { state.losers = losers; for (const s of losers) state.konto[s] += cost(s); } else {
      // Würden alle Übrigen zugleich ausscheiden, zählt das Blatt nicht.
      const left = (s) => { const n = Math.max(-1, state.lives[s] - (losers.includes(s) ? cost(s) : 0)); return R.ohneschwimmen && n === 0 ? -1 : n; };
      if (seats.some((s) => left(s) >= 0)) state.losers = losers; else { state.losers = []; state.reason = 'patt'; }
      for (const s of state.losers) state.lives[s] = left(s);
      const out = state.losers.filter((s) => state.lives[s] < 0);
      if (out.length) state.out.push(out);
    }
    ctx.emit({ type: 'flip' });
    for (const s of state.losers) {
      const n = cost(s); const stroke = { de: n > 1 ? `${n} Striche` : '1 Strich', en: n > 1 ? `${n} strokes` : '1 stroke' };
      ctx.emit({ type: 'bonus', seat: s, sound: 'bust', text: R.wertung === 'striche' ? stroke : state.lives[s] < 0 ? { de: 'Raus!', en: 'Out!' } : state.lives[s] === 0 ? { de: 'Schwimmt!', en: 'Swimming!' } : { de: `−${n} Leben`, en: n > 1 ? `−${n} lives` : '−1 life' } });
    }
  }

  /** Darf gerade jemand klopfen? Mit der Hausregel erst, wenn jeder einmal dran war. */
  const mayKnock = (state) => state.knocker === null && (rules(state).klopfen !== 'runde2' || state.zug >= alive(state).length);
  function knock(state, seat, ctx) {
    ctx.emit({ type: 'say', sound: 'knock', seat, text: { de: 'Ich klopfe!', en: 'I knock!' } });
    state.knocker = seat; state.pick = null; state.nach = false; state.zug += 1;
    state.last = alive(state).filter((s) => s !== seat);
    if (rules(state).letzter === 'keiner') reveal(state, ctx, 'klopfen', seat); else state.turn = nextSeat(state, seat);
  }

  /** Nach jedem Zug: 31 und Feuer prüfen, letzte Runde nach dem Klopfen, neue Tischkarten. */
  function finish(state, ctx, moved) {
    const seat = state.turn; const R = rules(state); const size = sizeOf(R);
    state.pick = null;
    if (moved) {
      if (value(state.hands[seat], R) >= R.spielart && openCheck(state, ctx)) return;
      state.passes = 0;
      if (R.nachtausch && !state.nach && mayKnock(state)) { state.nach = true; return; }   // Hausregel: nach dem Tauschen gleich klopfen
    }
    state.nach = false; state.zug += 1;
    if (state.knocker !== null) {
      state.last = state.last.filter((s) => s !== seat);
      if (!state.last.length) { reveal(state, ctx, 'klopfen', state.knocker); return; }
    } else if (state.passes >= alive(state).length) {
      if (R.schieben === 'auf') { reveal(state, ctx, 'schieben'); return; }
      if (state.stock.length < size) { reveal(state, ctx, 'leer'); return; }
      state.gone.push(...state.table);
      state.table = state.stock.splice(0, size);
      state.passes = 0;
      ctx.emit({ type: 'deal' });
    }
    state.turn = nextSeat(state, seat);
  }

  /** Eigene Karten gegen offene tauschen, Platz für Platz. */
  function swap(state, own, open, ctx) {
    const seat = state.turn; const hand = state.hands[seat];
    own.forEach((c, i) => { hand[hand.indexOf(c)] = open[i]; state.table[state.table.indexOf(open[i])] = c; });
    state.known[seat] = [...state.known[seat].filter((c) => !own.includes(c)), ...open];
    ctx.emit({ type: 'say', sound: 'swap', seat, text: open.length > 1 ? { de: `Ich nehme ${NUMBER[open.length].de}`, en: `I take ${NUMBER[open.length].en}` } : { de: `Ich nehme ${cardName(open[0]).de}`, en: `I take the ${cardName(open[0]).en}` } });
    finish(state, ctx, true);
  }

  /** Alle Auswahlen von k Karten aus einer Liste. */
  const choose = (list, k) => (k === 0 ? [[]] : list.flatMap((c, i) => choose(list.slice(i + 1), k - 1).map((rest) => [c, ...rest])));
  /** Alle Tausche, die gerade erlaubt sind, ohne „alle auf einmal“: { own, open, hand, table }. */
  function swaps(hand, table, R = NORMAL) {
    const out = [];
    for (let k = 1; k <= (R.mehrere ? hand.length - 1 : 1); k++) for (const own of choose(hand, k)) for (const open of choose(table, k)) {
      out.push({ own, open, hand: hand.map((c) => (own.includes(c) ? open[own.indexOf(c)] : c)), table: table.map((c) => (open.includes(c) ? own[open.indexOf(c)] : c)) });
    }
    return out;
  }
  /** Was ist gerade ausgewählt? n Karten je Seite, meist eine. Ältere Spielstände nennen die Karten ohne Liste. */
  const picked = (state) => { const p = state.pick || {}; return { n: p.n || 1, own: [p.own || []].flat(), open: [p.open || []].flat() }; };
  /** Antippen wählt eine Karte oder nimmt sie zurück. Höchstens max Karten, sonst fällt die erste wieder heraus. */
  const toggle = (list, card, max) => (list.includes(card) ? list.filter((c) => c !== card) : [...list, card].slice(-max));
  const MORE = { zwei: 2, drei: 3 };                             // Hausregel „Auch zwei Karten“: Knöpfe, die mehr Karten auf einmal wählen lassen

  return {
    tools: { value, strength, compare, swaps, rules, mayKnock, keepFrom },   // damit rechnet auch die KI (ai.js)

    /* 1. Durchgang beginnen. Zufall kommt immer aus ctx.rng, nie aus Math.random. */
    setup(ctx) {
      const o = ctx.options; const n = ctx.players;
      const regeln = Object.fromEntries(Object.keys(NORMAL).map((id) => [id, o[id] ?? NORMAL[id]]));
      const state = {
        lives: Array.from({ length: n }, () => o.leben), full: o.leben, wahl: o.geberwahl, regeln,
        dealer: ctx.dealer, blatt: 0, out: [], deck: deckFor(ctx.manifest.deck, o, n), hero: null,
        // Ohne Leben scheidet niemand aus. Dann gibt jeder gleich oft, zu zweit und zu dritt zweimal.
        ...(regeln.wertung === 'leben' ? {} : { konto: new Array(n).fill(0), blaetter: n < 4 ? 2 * n : n }),
      };
      deal(state, ctx);
      return state;
    },

    /* 2. Wer ist dran? In „show“ bestätigen alle, jeder in seinem Tempo: eine Liste von Sitzen. */
    turn(state) {
      if (state.phase === 'show') return state.wait;
      return state.phase === 'geber' || state.phase === 'play' ? state.turn : null;
    },

    /* 3. Was macht der Tisch von selbst? Hier: nach dem Aufdecken kurz warten. */
    auto(state) { return state.phase === 'auf' ? { id: 'weiter', delay: 2200 } : null; },

    /*
     * 4. Was darf dieser Sitz? Ein Tausch besteht aus zwei Karten: Jede Karte ist ein
     *    Schalter (selected). Sind eine eigene und eine vom Tisch an, wird getauscht.
     *    Mit der Hausregel „Auch zwei Karten“ stellt ein Knopf um, wie viele es sein sollen.
     */
    legal(state, seat) {
      if (state.phase === 'show') return state.wait.includes(seat) ? [{ id: 'weiter', label: { de: 'Weiter', en: 'Continue' }, tone: 'gold', pace: 0.2 }] : [];
      if (seat !== state.turn) return [];
      if (state.phase === 'geber') {
        return [
          { id: 'behalten', label: { de: 'Mein Blatt behalten', en: 'Keep my hand' }, tone: 'gold' },
          { id: 'nehmen', label: { de: 'Die verdeckten nehmen', en: 'Take the hidden cards' }, tone: 'blue' },
        ];
      }
      if (state.phase !== 'play') return [];
      const R = rules(state); const count = NUMBER[sizeOf(R)]; const free = state.knocker === null;
      const bang = { id: 'klopfen', label: { de: 'Klopfen', en: 'Knock' }, tone: 'red' };
      if (state.nach) return [{ id: 'fertig', label: { de: 'Fertig', en: 'Done' }, tone: 'gold' }, bang];
      const pick = picked(state);
      const actions = [
        ...state.hands[seat].map((card) => ({ id: `hand:${card}`, card, selected: pick.own.includes(card) })),
        ...state.table.map((card) => ({ id: `tisch:${card}`, card, selected: pick.open.includes(card) })),
      ];
      if (R.mehrere) for (const [id, n] of Object.entries(MORE)) if (n < sizeOf(R)) actions.push({ id, label: id === 'zwei' ? { de: 'Zwei Karten', en: 'Two cards' } : { de: 'Drei Karten', en: 'Three cards' }, tone: 'blue', selected: pick.n === n });
      if (R.alle === 'klopft' && free) { if (mayKnock(state)) actions.push({ id: 'alle', label: { de: `Alle ${count.de} nehmen und klopfen`, en: `Take all ${count.en} and knock` }, tone: 'blue' }); } else if (R.alle !== 'verboten') actions.push({ id: 'alle', label: R.mehrere ? { de: `Alle ${count.de}`, en: `All ${count.en}` } : { de: `Alle ${count.de} tauschen`, en: `Swap all ${count.en}` }, tone: 'blue' });
      if (R.schieben !== 'nie' || !free) actions.push({ id: 'schieben', label: { de: 'Schieben', en: 'Pass' }, tone: 'muted' });
      if (mayKnock(state)) actions.push(bang);
      return actions;
    },

    /* 5. Eine Aktion ausführen. state wird direkt geändert. */
    apply(state, seat, actionId, ctx) {
      const [verb, card] = actionId.split(':'); const R = rules(state);
      if (verb === 'weiter' && state.phase === 'auf') { state.phase = 'show'; state.wait = alive(state); return; }
      if (verb === 'weiter') {
        state.wait = state.wait.filter((s) => s !== seat);
        if (state.wait.length) return;
        if (state.konto ? state.blatt >= state.blaetter : alive(state).length < 2) { state.phase = 'end'; return; }
        // Der Nächste gibt, mit der Hausregel der Verlierer, wenn er noch mitspielt.
        const down = R.gibt === 'verlierer' ? state.losers.filter((s) => state.lives[s] >= 0) : [];
        let dealer = nextSeat(state, state.dealer); while (down.length && !down.includes(dealer)) dealer = nextSeat(state, dealer);
        state.dealer = dealer;
        deal(state, ctx);
        return;
      }
      if (verb === 'behalten' || verb === 'nehmen') {
        if (verb === 'nehmen') { state.table = state.hands[seat]; state.hands[seat] = state.extra; } else state.table = state.extra;
        state.extra = [];
        state.phase = 'play';
        state.turn = nextSeat(state, state.dealer);
        ctx.emit({ type: 'flip' });
        openCheck(state, ctx, true);
        return;
      }
      if (verb === 'hand' || verb === 'tisch') {
        const key = verb === 'hand' ? 'own' : 'open';
        const pick = picked(state);
        pick[key] = toggle(pick[key], card, pick.n);
        if (pick.own.length === pick.n && pick.open.length === pick.n) swap(state, pick.own, pick.open, ctx); else state.pick = pick;
        return;
      }
      if (MORE[verb]) state.pick = picked(state).n === MORE[verb] ? null : { n: MORE[verb], own: [], open: [] };
      else if (verb === 'alle') {
        const hand = state.hands[seat]; const bang = R.alle === 'klopft' && state.knocker === null;
        state.hands[seat] = state.table; state.table = hand;
        state.known[seat] = state.hands[seat].slice();
        ctx.emit({ type: 'say', sound: 'take', seat, text: { de: 'Ich nehme alle', en: `I take all ${NUMBER[sizeOf(R)].en}` } });
        if (!bang) finish(state, ctx, true);
        else if (value(state.hands[seat], R) < R.spielart || !openCheck(state, ctx)) knock(state, seat, ctx);
      } else if (verb === 'schieben') {
        state.passes += 1;
        ctx.emit({ type: 'say', sound: 'slide', seat, text: { de: 'Ich schiebe', en: 'Pass' } });
        finish(state, ctx, false);
      } else if (verb === 'fertig') finish(state, ctx, false);
      else if (verb === 'klopfen') knock(state, seat, ctx);
    },

    /* 6. Ist der Durchgang vorbei? Einen Punkt gibt es für jeden, den man überlebt hat (oder der schlechter dasteht). */
    result(state) {
      if (state.phase !== 'end') return null;
      if (state.konto) {                                          // Hausregel: Striche oder Punkte statt Leben
        const stroke = rules(state).wertung === 'striche'; const good = state.konto.map((n) => (stroke ? -n : n)); const top = Math.max(...good);
        const winners = good.map((_, s) => s).filter((s) => good[s] === top); const names = winners.map((s) => `{s${s}}`).join(', ');
        const order = good.map((_, s) => s).sort((a, b) => good[b] - good[a]);
        const feats = state.lives.map((_, s) => [state.feuer?.includes(s) && 'feuer', state.voll >> s & 1 && 'voll', state.drilling >> s & 1 && 'drilling'].filter(Boolean));
        return {
          ...(feats.some((f) => f.length) ? { feats } : {}),
          points: good.map((n) => good.filter((m) => m < n).length), winners,
          title: stroke ? { de: `Am wenigsten Striche: ${names}`, en: `Fewest strokes: ${names}` } : { de: `Am meisten Punkte: ${names}`, en: `Most points: ${names}` },
          lines: [{ label: { de: 'Gespielte Blätter', en: 'Hands played' }, value: String(state.blatt) },
            ...order.map((s) => ({ label: stroke ? { de: `Striche: {s${s}}`, en: `Strokes: {s${s}}` } : { de: `Punkte: {s${s}}`, en: `Points: {s${s}}` }, value: half(state.konto[s]) }))],
          notes: [{ de: 'Für jeden, der schlechter dasteht als du, bekommst du einen Punkt.', en: 'You get one point for everyone who did worse than you.' }],
        };
      }
      const winner = alive(state)[0];
      const before = new Array(state.lives.length).fill(0);   // wie viele man überlebt hat
      let gone = 0;
      for (const group of state.out) { for (const s of group) before[s] = gone; gone += group.length; }
      before[winner] = gone;
      const real = state.full > 1 && gone > 1;   // besondere Erfolge (paket.json, feats)
      const feats = state.lives.map((n, s) => [s === winner && real && !n && 'rettung', state.feuer?.includes(s) && 'feuer', s === winner && real && n === state.full && 'trocken', state.voll >> s & 1 && 'voll', state.drilling >> s & 1 && 'drilling'].filter(Boolean));
      return {
        ...(feats.some((f) => f.length) ? { feats } : {}),
        points: before,
        winners: [winner],
        title: { de: `Als Letzter über Wasser: {s${winner}}`, en: `Last one afloat: {s${winner}}` },
        lines: [
          { label: { de: 'Gespielte Blätter', en: 'Hands played' }, value: String(state.blatt) },
          { label: { de: 'Leben übrig', en: 'Lives left' }, value: state.lives[winner] ? String(state.lives[winner]) : { de: 'keins, schwamm schon', en: 'none, already swimming' } },
          { label: { de: 'Überlebte Gegner', en: 'Opponents outlasted' }, value: String(gone) },
        ],
        total: String(gone),
        totalSeat: winner,
      };
    },

    /* 7. Was sieht dieser Sitz? Fremde Karten nur mit hide(). {s2} wird zum Namen von Sitz 2. */
    view(state, seat) {
      const { phase } = state; const R = rules(state); const size = sizeOf(R);
      const open = phase === 'auf' || phase === 'show' || phase === 'end';
      const mine = phase === 'show' ? state.wait.includes(seat) : (phase === 'geber' || phase === 'play') && seat === state.turn;
      const sorted = (hand) => hand.slice().sort((a, b) => SUITS.indexOf(suit(a)) - SUITS.indexOf(suit(b)) || ORDER.indexOf(rank(a)) - ORDER.indexOf(rank(b)));
      const me = seat >= 0 && state.lives[seat] >= 0;
      return {
        phase, dealer: state.dealer, prompt: promptFor(state, seat, { open, mine }), tip: mine ? tipFor(state, seat) : null, seats: seatsFor(state, seat, open), facts: factsFor(state, seat, { me, open }), idle: seat >= 0 && !me && phase !== 'end',
        zones: [
          ...state.hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat || open ? sorted(h).map((c) => show(c)) : hide(h.length, `h${i}-`) })),
          { id: 'tisch', kind: 'row', label: { de: 'Tisch', en: 'Table' }, cards: phase === 'geber' ? hide(size, 'extra') : state.table.map((c) => show(c)) },
        ],
      };
    },

    /*
     * 8. Für die KI: alles neu verteilen, was seat nicht wissen kann. Karten, die
     *    jemand offen vom Tisch genommen hat (known), kennt jeder. Die bleiben.
     */
    determinize(state, seat, rng) {
      const s = kit.clone(state);
      if (s.phase !== 'geber' && s.phase !== 'play') return s;                // alles offen, bis auf den Stapel
      if (seat !== s.turn) s.pick = null;
      const fixed = (i) => (i === seat ? s.hands[i] : s.known[i]);
      const unknown = [...s.stock, ...s.extra];
      s.hands.forEach((h, i) => { if (i !== seat) unknown.push(...h.filter((c) => !s.known[i].includes(c))); });
      const cards = kit.shuffle(unknown, rng);
      s.hands = s.hands.map((h, i) => { const keep = fixed(i); return i === seat ? h : [...keep, ...cards.splice(0, h.length - keep.length)]; });
      s.extra = cards.splice(0, s.extra.length);
      s.stock = cards;
      return s;
    },

    /* 9. Begründet den Tipp-Knopf in einem halben Satz. */
    explain(state, seat, actionId) {
      const [verb, card] = actionId.split(':'); const R = rules(state);
      const hand = state.hands[seat]; const now = value(hand, R); const say = (v) => text(v, R);
      if (verb === 'klopfen') return { de: `mit ${say(now).de} liegst du selten hinten`, en: `${say(now).en} is rarely the lowest hand` };
      if (verb === 'fertig') return { de: 'zum Klopfen ist es noch zu früh', en: 'it is still too early to knock' };
      if (verb === 'schieben') return { de: 'kein Tausch bringt dir mehr', en: 'no swap improves your hand' };
      if (verb === 'alle') return { de: `damit hast du ${say(value(state.table, R)).de}`, en: `that gives you ${say(value(state.table, R)).en}` };
      if (verb === 'behalten') return { de: 'das ist besser als ein Blatt, das niemand kennt', en: 'that beats a hand nobody knows' };
      if (verb === 'nehmen') return { de: 'schlechter wird es selten', en: 'it rarely gets worse' };
      if (verb !== 'hand' && verb !== 'tisch' && !MORE[verb]) return null;
      const pick = picked(state); const n = MORE[verb] || pick.n;
      const list = swaps(hand, state.table, R).filter((x) => x.own.length === n && (!card || x.own.includes(card) || x.open.includes(card)));
      const best = Math.max(...list.map((x) => value(x.hand, R)));
      return best > now ? { de: `damit kommst du auf ${say(best).de}`, en: `that takes you to ${say(best).en}` } : { de: 'das verbessert deine Aussichten', en: 'that improves your chances' };
    },
  };

  /* ---------------------------------------------------------------- */
  /* Texte und Schilder für view                                        */
  /* ---------------------------------------------------------------- */
  /** Oben am Tisch: Was ist los, was ist zu tun? */
  function promptFor(state, seat, { open, mine }) {
    const { phase } = state; const R = rules(state);
    if (phase === 'end') return { de: 'Durchgang beendet', en: 'Game over' };
    if (open) return outcome(state, seat);
    if (phase === 'geber') return mine ? { de: 'Du gibst: Behältst du dein Blatt?', en: 'You deal: keep your hand?' } : { de: `{s${state.dealer}} gibt und wählt ein Blatt`, en: `{s${state.dealer}} deals and picks a hand` };
    if (!mine) return { de: `{s${state.turn}} ist dran`, en: `{s${state.turn}} is up` };
    if (state.nach) { const v = text(value(state.hands[seat], R), R); return { de: `Du hast jetzt ${v.de}. Klopfst du gleich?`, en: `You have ${v.en} now. Knock right away?` }; }
    const { n, own, open: table } = picked(state);
    if (n > 1) return { de: `Wähl ${NUMBER[n].de} von dir und ${NUMBER[n].de} vom Tisch`, en: `Pick ${NUMBER[n].en} of yours and ${NUMBER[n].en} from the table` };
    if (own.length) return { de: `${cardName(own[0]).de} gegen welche Karte vom Tisch?`, en: `${cardName(own[0]).en} for which table card?` };
    if (table.length) return { de: `${cardName(table[0]).de} gegen welche von dir?`, en: `${cardName(table[0]).en} for which of yours?` };
    if (state.knocker !== null) return { de: 'Es wurde geklopft: dein letzter Zug', en: 'Someone knocked: your last turn' };
    const push = R.schieben !== 'nie'; const bang = mayKnock(state);
    if (push) return bang ? { de: 'Du bist dran: tauschen, schieben oder klopfen', en: 'Your turn: swap, pass or knock' } : { de: 'Du bist dran: tauschen oder schieben', en: 'Your turn: swap or pass' };
    return bang ? { de: 'Du bist dran: tauschen oder klopfen', en: 'Your turn: swap or knock' } : { de: 'Du bist dran: Du musst tauschen', en: 'Your turn: you must swap' };
  }

  /** Aufgedeckt: Wer hat verloren, und was kostet es? */
  function outcome(state, seat) {
    const R = rules(state); const full = R.spielart; const { losers } = state; const names = losers.map((s) => `{s${s}}`).join(', '); const others = losers.filter((s) => s !== seat).map((s) => `{s${s}}`).join(', ');
    const why = { feuer: { de: 'Feuer!', en: 'Fire!' }, schnauz: { de: `${full}!`, en: `${full}!` }, klopfen: { de: 'Aufgedeckt.', en: 'Showdown.' }, schieben: { de: 'Alle haben geschoben.', en: 'Everyone passed.' }, leer: { de: 'Der Stapel ist leer.', en: 'The stock is empty.' }, patt: { de: 'Gleichstand der Letzten.', en: 'All tied.' } }[state.reason];
    const line = (de, en) => ({ de: `${why.de} ${de}`, en: `${why.en} ${en}` });
    if (R.wertung === 'punkte') {
      if (losers.includes(seat)) return line(`Falsch geklopft: ${half(value(state.hands[seat], R))} Punkte weg`, `Wrong knock: you lose ${half(value(state.hands[seat], R))} points`);
      return seat >= 0 ? line(`${half(value(state.hands[seat], R))} Punkte für dich`, `${half(value(state.hands[seat], R))} points for you`) : line('Jeder schreibt sein Blatt auf', 'Everyone scores their hand');
    }
    if (!losers.length) return line('Das Blatt zählt nicht', 'This hand does not count');
    // Was es kostet: bei Feuer und falschem Klopfen mit Hausregel zwei statt einem.
    const twice = R.falsch && state.reason === 'klopfen' && losers.includes(state.hero) ? state.hero : null;
    const hot = state.reason === 'feuer' && state.preis === 2;
    if (R.wertung === 'striche') {
      if (!losers.includes(seat)) return line(`Striche für ${names}`, `Strokes for ${names}`);
      return hot ? line('Zwei Striche für dich', 'Two strokes for you') : twice === seat ? line('Falsch geklopft: zwei Striche für dich', 'Wrong knock: two strokes for you') : line('Ein Strich für dich', 'One stroke for you');
    }
    if (!losers.includes(seat)) return hot ? line(`Zwei Leben weg: ${names}`, `Two lives lost: ${names}`) : line(`Ein Leben weg: ${names}`, `One life lost: ${names}`);
    if (state.lives[seat] < 0) return line('Du bist raus', 'You are out');
    if (state.lives[seat] === 0) return line('Du verlierst und schwimmst jetzt', 'You lose and are swimming now');
    if (twice === seat) return line('Falsch geklopft: Das kostet dich zwei Leben', 'Wrong knock: that costs you two lives');
    if (hot) return line('Du verlierst zwei Leben', 'You lose two lives');
    if (losers.length > 1) return R.einunddreissig === 'alle' && state.reason === 'schnauz' || state.reason === 'feuer' ? line(`Ein Leben weg für dich und ${others}`, `One life lost for you and ${others}`) : line(`Gleichstand: Ein Leben weg für dich und ${others}`, `Tied: one life lost for you and ${others}`);
    return line('Du verlierst ein Leben', 'You lose a life');
  }

  /** Einsteigerhilfe: ein Satz, der erklärt, worauf es gerade ankommt. Abschaltbar. */
  function tipFor(state, seat) {
    const { phase } = state; const R = rules(state); const { n: many, own, open: table } = picked(state);
    if (phase === 'geber') { const n = keepFrom(state); return { de: `Unter ${n} Punkten lohnt sich der blinde Tausch meistens.`, en: `Below ${n} points, the blind swap usually pays off.` }; }
    if (phase !== 'play') return null;
    if (state.nach) return { de: 'Klopf nur, wenn du sicher nicht das kleinste Blatt hast. Die anderen sind danach noch einmal dran.', en: 'Only knock if yours is surely not the lowest hand. The others get one more turn after it.' };
    if (many > 1) return { de: 'Sind alle gewählt, wird getauscht. Noch einmal auf den Knopf tippen: doch nur eine Karte.', en: 'The swap happens once all are picked. Tap the button again to swap just one card.' };
    if (own.length || table.length) return { de: 'Noch einmal antippen nimmt die Karte zurück.', en: 'Tap the card again to put it back.' };
    if (R.wertung === 'punkte') return state.knocker !== null ? { de: 'Danach wird aufgedeckt. Jeder Punkt zählt, also hol das Beste heraus.', en: 'Hands are shown after this. Every point counts, so make the most of it.' } : { de: 'Jeder schreibt am Ende sein Blatt auf. Klopf, wenn du vorn liegst und kaum noch besser wirst.', en: 'Everyone scores their hand in the end. Knock when you are ahead and can hardly improve.' };
    if (state.knocker !== null) return { de: 'Danach wird aufgedeckt. Es zählt nur, dass du nicht das kleinste Blatt hast.', en: 'Hands are shown after this. Just avoid having the lowest one.' };
    if (!mayKnock(state)) return { de: 'Klopfen darfst du erst, wenn jeder einmal dran war. Tauschen: eine Karte von dir und eine vom Tisch antippen.', en: 'You may knock once everyone has had a turn. To swap, tap one of your cards and one on the table.' };
    return { de: 'Tauschen: eine Karte von dir und eine vom Tisch antippen. Es zählt nur deine beste Farbe.', en: 'To swap, tap one of your cards and one on the table. Only your best suit counts.' };
  }
  /** Ab diesem Wert behält der Geber sein Blatt. Kleine Karten und vier statt drei verschieben die Grenze. */
  function keepFrom(state) { const small = (state.deck?.ranks || []).includes('2'); return rules(state).spielart === 41 ? (small ? 21 : 25) : small ? 18 : 21; }

  function seatsFor(state, seat, open) {
    const R = rules(state); const many = (i) => state.lives.length > 4 && i !== seat;            // schmale Schilder: kurz fassen
    return state.lives.map((n, i) => {
      let badge;
      if (state.konto) {
        const v = half(state.konto[i]); const one = state.konto[i] === 1;
        badge = R.wertung === 'striche' ? { text: many(i) ? { de: `${v} Str.`, en: `${v} str.` } : { de: `${v} ${one ? 'Strich' : 'Striche'}`, en: `${v} ${one ? 'stroke' : 'strokes'}` }, tone: 'blue' } : { text: many(i) ? v : { de: `${v} ${one ? 'Punkt' : 'Punkte'}`, en: `${v} ${one ? 'point' : 'points'}` }, tone: 'blue' };
      } else badge = n > 0 ? many(i) ? { text: String(n), icon: 'H', tone: 'green' } : { text: { de: `${n} Leben`, en: n === 1 ? '1 life' : `${n} lives` }, tone: 'green' } : n === 0 ? { text: many(i) ? { de: 'schw.', en: 'swims' } : { de: 'schwimmt', en: 'swimming' }, tone: 'blue' } : { text: { de: 'raus', en: 'out' }, tone: 'muted' };
      const badges = [badge];
      if (open && state.hands[i].length) badges.push({ text: text(value(state.hands[i], R), R), tone: state.losers.includes(i) ? 'red' : 'gold' });
      else if (state.knocker === i) badges.push({ text: { de: 'klopft', en: 'knocked' }, tone: 'red' });
      return { cards: state.hands[i].length, badges };
    });
  }

  function factsFor(state, seat, { me, open }) {
    const R = rules(state); const facts = [{ label: { de: 'Blatt', en: 'Hand' }, value: state.konto ? `${state.blatt}/${state.blaetter}` : String(state.blatt) }];
    if (me && state.hands[seat].length) {
      const v = value(state.hands[seat], R);
      facts.unshift({ label: { de: 'Du hast', en: 'You have' }, value: text(v, R), ...(!Number.isInteger(v) || v > R.spielart ? {} : { icon: bestSuit(state.hands[seat]) }) });
    }
    if (!open) facts.push({ label: { de: 'Stapel', en: 'Stock' }, value: String(state.stock.length) });
    if (state.knocker !== null && !open) facts.push({ label: { de: 'Geklopft', en: 'Knocked' }, seat: state.knocker });
    return facts;
  }
};
