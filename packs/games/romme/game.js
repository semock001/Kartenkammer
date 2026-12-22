/*
 * Rommé mit 110 Karten.
 *
 * state.phase:  draw (ziehen) → play (auslegen, anlegen, abwerfen) → draw … → end
 *               Mit der Hausregel „Klopfen“ kommt nach dem Griff zum Stapel klopfen dazwischen: Die
 *               Sitze in state.ask dürfen die offene Karte haben, gegen eine Strafkarte.
 * state.melds:  Auslagen. Reihe: { id, kind: 'run', suit, from, cards }, der Platz einer Karte
 *               ergibt sich aus from + Index (Ass ist 1 oder 14). Satz: { id, kind: 'set', rank, cards }.
 * state.known:  offen aufgenommene Karten, die noch auf der Hand sind. Die kennt jeder.
 *
 * Das Herzstück ist solve(): Es zerlegt Karten in Sätze und Reihen, mit Jokern. Daraus
 * folgt alles andere: was auslegbar ist, wie die Hand sortiert wird und was die KI denkt.
 */
export default (kit) => {
  const { show, hide, SUITS, cardName } = kit;
  const JOKER = 20;       // Joker auf der Hand
  const MIXES = 2;        // so oft wird die Ablage neu gemischt, danach endet die Runde
  const BRAKE = 1200;     // Notbremse: so viele Schritte hat keine echte Runde
  // Hinweis auf ausgelegten Jokern. Bube, Dame und König heißen je nach Kartenset anders, dort steht nichts.
  const SHOWN = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', { rank: 'J' }, { rank: 'Q' }, { rank: 'K' }, 'A'];

  const isJoker = (card) => card[0] === 'X';
  const pos = (card) => kit.RANKS.indexOf(card[1]) + 2;                             // 2 bis 14, Ass ist 14
  const value = (p) => (p === 1 ? 1 : p === 14 ? 11 : p > 10 ? 10 : p);
  const cost = (card) => (isJoker(card) ? JOKER : value(pos(card)));                // was eine Karte auf der Hand kostet
  const costs = (hand) => kit.sum(hand, cost);
  const natural = (cards) => cards.filter((c) => !isJoker(c));

  /* ---------------------------------------------------------------- */
  /* Karten zerlegen                                                    */
  /* ---------------------------------------------------------------- */
  /*
   * Sucht die beste Aufteilung in Sätze und Reihen. goal gewichtet, was zählt:
   *   points Punkte der Auslage, natural Wert der echten Karten, joker je Joker, card je Karte
   *   all    keine Karte darf übrig bleiben
   *   must   diese Karte muss dabei sein
   * Regel für Joker: In jeder Kombination liegen mehr echte Karten als Joker.
   * Liefert { melds, points, cards } oder null. Karten werden der Reihe nach verplant (Farbe,
   * dann Wert); schon gelöste Reste merkt sich memo, deshalb geht das in Bruchteilen einer Millisekunde.
   */
  function solve(cards, goal) {
    const have = new Uint8Array(64); const pool = {}; const jokers = [];
    const list = cards.slice().sort();
    if (goal.must) { list.splice(list.indexOf(goal.must), 1); list.unshift(goal.must); }
    for (const c of list) {
      if (isJoker(c)) { jokers.push(c); continue; }
      const t = SUITS.indexOf(c[0]) * 16 + pos(c);
      have[t] += 1; (pool[t] ||= []).push(c);
    }
    const types = Object.keys(pool).map(Number); const place = {};
    types.forEach((t, k) => { place[t] = 3 ** k; });
    const must = !goal.must ? -1 : isJoker(goal.must) ? 0 : SUITS.indexOf(goal.must[0]) * 16 + pos(goal.must);
    const wp = goal.points || 0; const wn = goal.natural || 0; const wj = goal.joker || 0; const wc = goal.card || 0;
    const memo = new Map(); const NONE = { v: 0 };

    // at: ab dieser Kartenart ist noch nichts verplant, free: Joker übrig, code: was noch da ist, done: must erledigt
    function best(at, free, code, done) {
      while (at < types.length && !have[types[at]]) at += 1;
      if (at === types.length) return (goal.all && free) || !done ? null : NONE;
      const key = (code * 8 + free) * 2 + done;
      const old = memo.get(key);
      if (old !== undefined) return old;
      const t = types[at]; const p = t & 15; const base = t - p;
      let top = null; const taken = [];
      const attempt = (kind, from, n, j, pts, sum) => {
        let c = code; let d = done;
        for (const x of taken) { if (x) c -= place[x]; if (x === must) d = 1; }
        const rest = best(at, free - j, c, d);
        if (!rest) return;
        const v = rest.v + wp * pts + wn * sum + wj * j + wc * (n + j) - 1;          // −1: lieber wenige lange Auslagen
        if (!top || v > top.v) top = { v, kind, suit: base >> 4, from, pts, taken: taken.slice(), rest };
      };
      have[t] -= 1;

      // Reihen, in denen t die niedrigste echte Karte ist (davor höchstens Joker und ein Ass als Eins)
      let same = 1; for (let q = 2; q <= 14; q++) same += have[base + q];
      const most = Math.min(free, same - 1);
      const up = (from, q, n, j, pts, sum) => {
        if (n + j >= 3 && n > j) attempt('run', from, n, j, pts, sum);
        if (q > 14) return;
        if (have[base + q]) {
          have[base + q] -= 1; taken.push(base + q);
          up(from, q + 1, n + 1, j, pts + value(q), sum + value(q));
          taken.pop(); have[base + q] += 1;
        }
        if (j < most) { taken.push(0); up(from, q + 1, n, j + 1, pts + value(q), sum); taken.pop(); }
      };
      let front = 0;
      for (let k = 0; k <= most && p - k >= 1; k++) {
        if (k) { taken.push(0); front += value(p - k); }
        taken.push(t); up(p - k, p + 1, 1, k, front + value(p), value(p)); taken.pop();
        if (p - k === 2 && have[base + 14]) {
          have[base + 14] -= 1; taken.unshift(base + 14); taken.push(t);
          up(1, p + 1, 2, k, front + value(p) + 1, value(p) + value(14));
          taken.shift(); taken.pop(); have[base + 14] += 1;
        }
      }
      taken.length = 0;

      // Sätze: t und gleiche Werte aus späteren Farben, dazu höchstens ein Joker
      const others = []; for (let x = t + 16; x < 64; x += 16) if (have[x]) others.push(x);
      for (let m = 1; m < 1 << others.length; m++) {
        taken.push(t);
        for (let i = 0; i < others.length; i++) if (m >> i & 1) { have[others[i]] -= 1; taken.push(others[i]); }
        const n = taken.length;
        if (n > 2) attempt('set', p, n, 0, n * value(p), n * value(p));
        if (n < 4 && free) { taken.push(0); attempt('set', p, n, 1, (n + 1) * value(p), n * value(p)); }
        for (const x of taken) if (x && x !== t) have[x] += 1;
        taken.length = 0;
      }

      // Karte bleibt übrig
      if (!goal.all) { const rest = best(at, free, code - place[t], done); if (rest && (!top || rest.v > top.v)) top = rest; }
      have[t] += 1;
      memo.set(key, top);
      return top;
    }

    let step = best(0, jokers.length, types.reduce((n, t) => n + place[t] * have[t], 0), must < 0 ? 1 : 0);
    if (!step) return null;
    const out = { melds: [], points: 0, cards: [] };
    for (; step.taken; step = step.rest) {
      const ids = step.taken.map((x) => (x ? pool[x] : jokers).shift());
      out.melds.push(step.kind === 'run' ? { kind: 'run', suit: SUITS[step.suit], from: step.from, cards: ids } : { kind: 'set', rank: step.from, cards: ids });
      out.points += step.pts; out.cards.push(...ids);
    }
    return out;
  }

  // Ziele für solve()
  const EXACT = { name: 'exact', all: true, points: 2 };                             // alles muss aufgehen, möglichst viele Punkte
  const BEST = { name: 'best', natural: 200, points: 2, joker: -60 };                // möglichst wenig auf der Hand, Joker sparen
  const MOST = { name: 'most', points: 200, natural: 2 };                            // möglichst viele Punkte (Erstauslage)
  const FULL = { name: 'full', card: 200, points: 2 };                               // möglichst viele Karten (Schluss machen)

  // Dieselbe Hand wird in legal() und view() oft hintereinander gefragt: Ergebnisse kurz merken.
  const cache = new Map();
  function plan(cards, goal, must = null) {
    const key = `${goal.name}${must || ''}|${cards.slice().sort().join()}`;
    let found = cache.get(key);
    if (found === undefined) {
      if (cache.size > 600) cache.clear();
      found = cards.length < 3 ? null : solve(cards, must ? { ...goal, must } : goal);
      if (found && !found.melds.length) found = null;
      cache.set(key, found);
    }
    return found;
  }

  /* ---------------------------------------------------------------- */
  /* Anlegen und Joker tauschen                                         */
  /* ---------------------------------------------------------------- */
  /** Auslage mit den angelegten Karten oder null, wenn sie nicht passen. */
  function extend(meld, cards) {
    const real = natural(cards); const spare = cards.filter(isJoker);
    const size = meld.cards.length + cards.length;
    const wild = meld.cards.filter(isJoker).length + spare.length;
    if (!cards.length || wild * 2 >= size) return null;
    if (meld.kind === 'set') {
      const suits = natural(meld.cards).concat(real).map((c) => c[0]);
      if (size > 4 || real.some((c) => pos(c) !== meld.rank) || new Set(suits).size !== suits.length) return null;
      return { ...meld, cards: [...meld.cards, ...cards] };
    }
    if (real.some((c) => c[0] !== meld.suit)) return null;
    const to = meld.from + meld.cards.length - 1;
    const aces = real.filter((c) => pos(c) === 14); const rest = real.filter((c) => pos(c) !== 14);
    for (const seat of aces.length === 0 ? [[]] : aces.length === 1 ? [[14], [1]] : aces.length === 2 ? [[14, 1]] : []) {
      const at = new Map(); let ok = true;
      const put = (p, c) => { if (at.has(p) || (p >= meld.from && p <= to)) ok = false; at.set(p, c); };
      rest.forEach((c) => put(pos(c), c)); aces.forEach((c, i) => put(seat[i], c));
      if (!ok) continue;
      const stock = spare.slice(); let from = Math.min(meld.from, ...at.keys()); let end = Math.max(to, ...at.keys());
      for (let p = from; p <= end; p++) if (!at.has(p) && (p < meld.from || p > to)) { if (!stock.length) { ok = false; break; } at.set(p, stock.shift()); }
      while (ok && stock.length) { if (end < 14) at.set(end += 1, stock.shift()); else if (from > 1) at.set(from -= 1, stock.shift()); else ok = false; }
      if (!ok) continue;
      const out = []; for (let p = from; p <= end; p++) out.push(at.get(p) || meld.cards[p - meld.from]);
      return { ...meld, from, cards: out };
    }
    return null;
  }

  /** Karte gegen einen Joker der Auslage: { meld, joker } oder null. */
  function swap(meld, card) {
    if (isJoker(card)) return null;
    let i = -1;
    if (meld.kind === 'set') {
      if (pos(card) === meld.rank && !meld.cards.some((c) => c[0] === card[0])) i = meld.cards.findIndex(isJoker);
    } else if (card[0] === meld.suit) {
      i = [pos(card), pos(card) === 14 ? 1 : 0].map((p) => (p ? p - meld.from : -1)).find((k) => meld.cards[k] && isJoker(meld.cards[k])) ?? -1;
    }
    if (i < 0) return null;
    const cards = meld.cards.slice(); const [joker] = cards.splice(i, 1, card);
    return { meld: { ...meld, cards }, joker };
  }

  /* ---------------------------------------------------------------- */
  /* Regeln                                                             */
  /* ---------------------------------------------------------------- */
  const need = (state, seat) => (state.out[seat] ? 0 : state.rules.first);
  const top = (state) => state.pile.at(-1);
  const drop = (list, cards) => list.filter((c) => !cards.includes(c));

  /** Darf der Sitz die offene Karte nehmen? */
  function open(state, seat) {
    if (!state.pile.length) return false;
    if (state.out[seat] || state.rules.free) return true;
    const p = plan([...state.hands[seat], top(state)], MOST, top(state));
    return !!p && p.points >= state.rules.first;
  }

  /** Die Auswahl als Auslage, wenn sie restlos aufgeht und reicht. */
  function chosen(state, seat) {
    const p = plan(state.pick, EXACT);
    return p && p.points >= need(state, seat) && (!state.must || state.pick.includes(state.must)) ? p : null;
  }

  /** Fertige Kombinationen, die der Sitz jetzt auslegen darf. */
  function ready(state, seat) {
    const hand = state.hands[seat]; const min = need(state, seat);
    const must = seat === state.turn ? state.must : null;
    const full = plan(hand, FULL, must);
    if (full && full.cards.length >= hand.length - 1 && full.points >= min) return full;
    return [BEST, MOST].map((goal) => plan(hand, goal, must)).find((p) => p && p.points >= min) || null;
  }

  /*
   * Karte antippen. Schon fertige Kombinationen bleiben gewählt. Gehört die neue Karte nicht zu
   * den übrigen gewählten, beginnt eine neue Auswahl: So wechselt man mit einem Tipp die Karte.
   */
  function tap(state, card) {
    const { pick } = state;
    if (pick.includes(card)) { state.pick = drop(pick, [card]); return; }
    let k = pick.length;
    while (k > 0 && !plan(pick.slice(0, k), EXACT)) k -= 1;
    const loose = natural([...pick.slice(k), card]);
    const together = loose.every((c) => c[0] === loose[0][0]) || loose.every((c) => c[1] === loose[0][1]);
    const twins = new Set(loose.map(kit.face)).size < loose.length;
    state.pick = (together && !twins) || plan([...pick, card], EXACT) ? [...pick, card] : [...pick.slice(0, k), card];
  }

  function finish(state, seat, ctx) {
    state.phase = 'end'; state.winner = seat; state.pick = [];
    state.grand = state.fresher && seat !== null;                                     // alles auf einmal ausgelegt: Hand-Rommé
    if (seat === null) return;
    ctx.emit({ type: 'say', sound: 'done', seat, text: state.grand ? { de: 'Hand-Rommé!', en: 'Hand rummy!' } : { de: 'Rommé!', en: 'Rummy!' } });
  }

  /** Nächster Sitz. Ist der Stapel leer, wird die Ablage bis auf die oberste Karte gemischt. */
  function pass(state, ctx) {
    state.turn = (state.turn + 1) % state.hands.length;
    state.phase = 'draw'; state.turns += 1;
    state.pick = []; state.must = null; state.taken = null; state.fresh = null;
    state.fresher = !state.out[state.turn];
    if (!state.stock.length) {
      if (state.mixes >= MIXES || state.pile.length < 2) { state.dry = true; finish(state, null, ctx); return; }
      const card = state.pile.pop();
      state.stock = kit.shuffle(state.pile, ctx.rng);
      state.pile = [card]; state.mixes += 1;
      ctx.emit({ type: 'deal' });
    }
    if (state.steps > BRAKE) finish(state, null, ctx);
  }

  /** Für wen macht die Karte einen Satz oder eine Reihe fertig? Nur der wird gefragt, ob er klopfen will. */
  function useful(state, seat, card) {
    if (isJoker(card)) return true;
    if (state.out[seat] && state.melds.some((m) => extend(m, [card]) || (state.rules.swap && swap(m, card)))) return true;
    return !!plan([...state.hands[seat], card], BEST)?.cards.includes(card);
  }
  /** Alle außer dem, der dran ist, und dem, der die Karte abgelegt hat, in Spielrichtung. */
  function knockers(state) {
    const card = state.pile.at(-1); const n = state.hands.length;
    if (!state.rules.knock || !card || state.stock.length < 2) return [];
    return state.hands.map((_, i) => (state.turn + i) % n).slice(1).filter((i) => i !== state.from && useful(state, i, card));
  }
  function drawCard(state) { state.fresh = state.stock.pop(); state.hands[state.turn].push(state.fresh); state.phase = 'play'; }
  /** Alle haben geantwortet: Der Erste in Spielrichtung bekommt die Karte und eine Strafkarte, dann zieht, wer dran ist. */
  function settleKnock(state, ctx) {
    const n = state.hands.length; const seat = state.heard.slice().sort((a, b) => ((a - state.turn + n) % n) - ((b - state.turn + n) % n))[0];
    if (seat !== undefined) {
      const card = state.pile.pop(); state.hands[seat].push(card, state.stock.pop()); state.known[seat].push(card);
      state.prize = { seat, card, fine: state.hands[seat].at(-1) };
      ctx.emit({ type: 'say', sound: 'knock', seat, text: state.heard.length > 1 ? { de: 'Ich sitze näher dran, die Karte ist meine', en: 'I sit closer, so that card is mine' } : { de: 'Klopf, klopf! Die nehme ich', en: 'Knock, knock! That one is mine' } });
    }
    state.heard = []; drawCard(state);
  }

  const suitOrder = (c) => 'CHSD'.indexOf(c[0]);
  const bySuit = (a, b) => isJoker(a) - isJoker(b) || suitOrder(a) - suitOrder(b) || pos(a) - pos(b) || (a < b ? -1 : 1);
  const byRank = (a, b) => isJoker(a) - isJoker(b) || pos(a) - pos(b) || suitOrder(a) - suitOrder(b) || (a < b ? -1 : 1);
  /** Hand in der gewünschten Ordnung: Fertiges, Farbe oder Wert. Eine neue Karte, die noch nichts ergänzt, steckt ganz rechts. */
  function sorted(state, seat, mode, fresh) {
    const hand = state.hands[seat];
    if (mode === 1) return hand.slice().sort(bySuit);
    if (mode === 2) return hand.slice().sort(byRank);
    const done = (ready(state, seat) || plan(hand, BEST))?.cards || [];                // dieselben Karten wie „Fertige wählen“
    const rest = drop(hand, done).sort((a, b) => (a === fresh) - (b === fresh) || bySuit(a, b));
    return [...done, ...rest];
  }

  /** „Pik 5 bis 8“ oder „Satz Dame“ */
  function called(meld) {
    if (meld.kind === 'set') { const r = kit.RANK_NAMES[kit.RANKS[meld.rank - 2]]; return { de: `Satz ${r.de}`, en: `set of ${r.en.toLowerCase()}s` }; }
    const at = (p) => kit.RANK_NAMES[kit.RANKS[p === 1 ? 12 : p - 2]]; const a = at(meld.from); const b = at(meld.from + meld.cards.length - 1);
    return { de: `${kit.SUIT_NAMES[meld.suit].de} ${a.de} bis ${b.de}`, en: `${kit.SUIT_NAMES[meld.suit].en.toLowerCase()} ${a.en} to ${b.en}` };
  }

  return {
    setup(ctx) {
      const deck = kit.shuffle(kit.buildDeck(ctx.manifest.deck), ctx.rng);
      const hands = Array.from({ length: ctx.players }, () => deck.splice(0, 13));
      const { erst, ablage, tausch, klopfen, hand } = ctx.options;
      const sort = ctx.carry?.sort?.length === ctx.players ? ctx.carry.sort : hands.map(() => 0);
      ctx.emit({ type: 'deal' });
      return {
        phase: 'draw', turn: (ctx.dealer + 1) % ctx.players, hands, stock: deck, pile: [deck.pop()], melds: [],
        rules: { first: erst, free: ablage, swap: tausch, knock: klopfen, grand: hand },
        from: null,                               // wer die offene Karte abgelegt hat
        ask: [], heard: [], prize: null,          // wer noch gefragt wird, ob er klopft, wer es getan hat und was der Schnellste bekam
        out: hands.map(() => false),              // wer schon ausgelegt hat
        known: hands.map(() => []), sort: sort.slice(),
        pick: [],                                 // gewählte Handkarten des Sitzes am Zug, in Tippreihenfolge
        must: null,                               // aufgenommene Karte, die in die Erstauslage muss
        taken: null,                              // aufgenommene Karte, die nicht gleich wieder abgeworfen wird
        fresh: null,                              // die Karte, die gerade dazukam
        fresher: true,                            // Hand-Rommé noch möglich: vorher nichts ausgelegt, nirgends angelegt
        count: 0, mixes: 0, turns: 0, steps: 0, winner: null, grand: false, dry: false,
      };
    },

    turn: (state) => (state.phase === 'end' ? null : state.phase === 'klopfen' ? state.ask : state.turn),

    legal(state, seat) {
      if (state.phase === 'end') return [];
      const sorting = { id: 'sortieren', label: { de: 'Sortieren', en: 'Sort' }, tone: 'muted', quiet: true };   // Kombis, Farbe, Wert
      if (state.phase === 'klopfen') {
        return state.ask.includes(seat) ? [
          { id: 'klopfen', card: state.pile.at(-1), label: { de: 'Klopfen', en: 'Knock' }, tone: 'gold', pace: 0.8 },
          { id: 'lassen', label: { de: 'Liegen lassen', en: 'Leave it' }, tone: 'muted', pace: 0.4 }, sorting,
        ] : [sorting];
      }
      if (seat !== state.turn) return [sorting];
      const hand = state.hands[seat]; const { pick } = state;
      const actions = hand.map((card) => ({ id: `wahl:${card}`, card, selected: pick.includes(card) }));
      if (state.phase === 'draw') {
        const both = open(state, seat);
        actions.push({ id: 'stapel', card: '?stock0', label: both ? { de: 'Vom Stapel', en: 'From stock' } : { de: 'Karte ziehen', en: 'Draw a card' }, tone: 'gold' });
        if (both) actions.push({ id: 'ablage', card: top(state), label: { de: 'Offene Karte', en: 'Open card' }, tone: 'blue' });
        actions.push(sorting);
        return actions;
      }
      const good = chosen(state, seat);
      if (good) actions.push({ id: 'auslegen', label: { de: 'Auslegen', en: 'Lay down' }, tone: 'gold' });
      else if (ready(state, seat)) actions.push({ id: 'fertige', label: { de: 'Fertige wählen', en: 'Pick melds' }, tone: 'green', quiet: true });
      if (state.out[seat] && pick.length) {
        const fits = [];
        for (const m of state.melds) {
          const trade = state.rules.swap && pick.length === 1 && !!swap(m, pick[0]);
          if (trade || extend(m, pick)) fits.push({ m, trade });
        }
        // Knöpfe kurz halten: bei einem Ziel ohne Namen, ab dem dritten gar nicht (ein Joker passt fast überall).
        fits.forEach(({ m, trade }, i) => {
          const a = { id: `${trade ? 'tausch' : 'an'}:${m.id}`, zone: m.id, tone: trade ? 'gold' : 'green' };
          const name = called(m);
          if (fits.length === 1) a.label = trade ? { de: 'Joker holen', en: 'Take joker' } : { de: 'Anlegen', en: 'Add here' };
          else if (i < 2) a.label = trade ? { de: `Joker: ${name.de}`, en: `Joker: ${name.en}` } : { de: `An ${name.de}`, en: `Add to ${name.en}` };
          actions.push(a);
        });
      }
      if (state.must) actions.push({ id: 'zurueck', label: { de: 'Zurücklegen', en: 'Put back' }, tone: 'muted' });
      else if (pick.length === 1 && (pick[0] !== state.taken || hand.length === 1)) actions.push({ id: 'abwerfen', label: { de: 'Abwerfen', en: 'Discard' }, tone: 'red', zone: 'pile' });
      if (!good && pick.length > 1) actions.push({ id: 'leeren', label: { de: 'Auswahl weg', en: 'Clear' }, tone: 'muted', quiet: true });
      actions.push(sorting);
      return actions;
    },

    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(':');
      if (verb === 'sortieren') { state.sort[seat] = (state.sort[seat] + 1) % 3; return; }
      state.steps += 1; if (state.prize?.seat === seat) state.prize = null;
      const hand = state.hands[seat];
      if (verb === 'wahl') { tap(state, arg); return; }
      if (verb === 'leeren') { state.pick = []; return; }
      if (verb === 'fertige') { state.pick = ready(state, seat).cards.slice(); return; }
      if (verb === 'stapel') {
        state.ask = knockers(state); state.heard = [];
        if (state.ask.length) state.phase = 'klopfen'; else drawCard(state);
        return;
      }
      if (verb === 'klopfen' || verb === 'lassen') {
        const n = state.hands.length; const far = (s) => (s - state.turn + n) % n;
        state.ask = state.ask.filter((s) => s !== seat && (verb === 'lassen' || far(s) < far(seat))); if (verb === 'klopfen') state.heard.push(seat);   // wer weiter weg sitzt, geht ohnehin leer aus
        if (!state.ask.length) settleKnock(state, ctx);
        return;
      }
      if (verb === 'ablage') {
        const card = state.pile.pop();
        hand.push(card); state.known[seat].push(card);
        state.fresh = card; state.taken = card; state.phase = 'play';
        if (!state.out[seat] && !state.rules.free) state.must = card;
        return;
      }
      if (verb === 'zurueck') {
        state.hands[seat] = drop(hand, [state.must]); state.known[seat] = drop(state.known[seat], [state.must]);
        state.pick = drop(state.pick, [state.must]); state.pile.push(state.must);
        state.must = null; state.taken = null; state.fresh = null; state.phase = 'draw';
        return;
      }

      const gone = state.pick;                    // ab hier verlassen Karten die Hand
      const meld = arg && state.melds.find((m) => m.id === arg);
      if (verb === 'auslegen') {
        const p = chosen(state, seat);
        for (const m of p.melds) { state.count += 1; state.melds.push({ id: `m${state.count}`, ...m, cards: m.cards.slice() }); }
        if (!state.out[seat]) ctx.emit({ type: 'say', sound: 'meld', seat, text: { de: `Ich lege aus: ${p.points} Punkte`, en: `Laying down ${p.points} points` } });
        ctx.emit({ type: 'flip' });
        state.out[seat] = true; state.must = null;
      } else if (verb === 'an') {
        Object.assign(meld, extend(meld, gone));
        ctx.emit({ type: 'say', seat, text: { de: 'Ich lege an', en: 'Adding on' } });
      } else if (verb === 'tausch') {
        const trade = swap(meld, gone[0]);
        Object.assign(meld, trade.meld);
        hand.push(trade.joker); state.known[seat].push(trade.joker); state.fresh = trade.joker;
        ctx.emit({ type: 'say', sound: 'swap', seat, text: { de: 'Den Joker nehme ich!', en: 'I will take that joker!' } });
      } else if (verb === 'abwerfen') { state.pile.push(gone[0]); state.from = seat; }
      if (verb === 'an' || verb === 'tausch') state.fresher = false;
      state.hands[seat] = drop(hand, gone);
      state.known[seat] = drop(state.known[seat], gone);
      state.pick = [];
      const left = state.hands[seat].length;
      if (!left) finish(state, seat, ctx);
      else if (verb === 'abwerfen') {
        if (left === 1) ctx.emit({ type: 'say', sound: 'last', seat, text: { de: 'Letzte Karte!', en: 'Last card!' } });
        pass(state, ctx);
      }
    },

    /** Wer Schluss macht, bekommt von jedem, was der noch auf der Hand hat. */
    result(state) {
      if (state.phase !== 'end') return null;
      const owe = state.hands.map(costs); const { winner } = state;
      const f = state.grand && state.rules.grand ? 2 : 1;
      const line = (h, i) => ({ label: { de: `{s${i}}: ${h.length} ${h.length === 1 ? 'Karte' : 'Karten'}`, en: `{s${i}}: ${h.length} ${h.length === 1 ? 'card' : 'cards'}` }, value: `${winner === null ? '−' : ''}${owe[i]}` });
      const lines = state.hands.map((h, i) => (i === winner ? null : line(h, i))).filter(Boolean);
      const carry = { sort: state.sort };
      if (winner === null) {
        return {
          points: owe.map((n) => -n), winners: [], lines, carry,
          title: { de: 'Stapel leer, niemand macht Schluss', en: 'Stock used up, nobody went out' },
          notes: [{ de: 'Jeder bekommt seine Handkarten als Minuspunkte.', en: 'Everyone loses the points still in their hand.' }],
        };
      }
      const sum = kit.sum(owe) * f;
      if (f > 1) lines.push({ label: { de: 'Hand-Rommé, alles in einem Zug', en: 'Hand rummy, all in one turn' }, value: '× 2' });
      return {
        points: owe.map((n, i) => (i === winner ? sum : -n * f)), winners: [winner], lines, carry,
        title: state.grand ? { de: `Hand-Rommé: {s${winner}}`, en: `Hand rummy: {s${winner}}` } : { de: `Alle Karten los: {s${winner}}`, en: `All cards gone: {s${winner}}` },
        total: String(sum), totalSeat: winner,
        notes: [{ de: 'Wer Schluss macht, bekommt die Handkarten aller anderen als Punkte.', en: 'Whoever goes out scores what everyone else still holds.' }],
      };
    },

    view(state, seat) {
      const { phase } = state; const over = phase === 'end';
      const asked = phase === 'klopfen' && state.ask.includes(seat);
      const mine = !over && (phase === 'klopfen' ? asked : seat === state.turn);
      const me = seat >= 0 ? state.hands[seat] : null; const prize = state.prize?.seat === seat && state.prize;   // gerade erklopfte Karten
      const many = state.hands.length > 3;                                          // schmale Schilder: kurz fassen
      const facts = [];
      if (me && !over) {
        if (!state.out[seat] && state.rules.first) {
          const n = (ready(state, seat) || plan(me, MOST))?.points || 0; const { first } = state.rules;
          facts.push({ label: { de: 'Zum Auslegen', en: 'To lay down' }, value: { de: `${n} von ${first}`, en: `${n} of ${first}` } });
        }
        facts.push({ label: { de: 'Handpunkte', en: 'Hand points' }, value: String(costs(me)) });
      }
      facts.push({ label: { de: 'Stapel', en: 'Stock' }, value: String(state.stock.length) });

      const seats = state.hands.map((h, i) => {
        const badges = [];
        if (over) badges.push(i === state.winner ? { text: { de: 'Schluss', en: 'Out' }, tone: 'gold' } : { text: `−${costs(h)}`, tone: 'red' });
        else if (i !== seat) {
          if (phase === 'klopfen' && state.heard.includes(i)) badges.push({ text: { de: 'klopft', en: 'knocks' }, tone: 'gold' });
          else if (h.length === 1) badges.push({ text: { de: 'letzte Karte', en: 'last card' }, tone: 'red' });
          else if (state.out[i]) badges.push({ text: many ? { de: 'liegt', en: 'down' } : { de: 'ausgelegt', en: 'on the table' }, tone: 'green' });
        }
        return { cards: h.length, badges };
      });

      const inMeld = (m) => m.cards.map((c, i) => { const mark = isJoker(c) && m.kind === 'run' && SHOWN[m.from + i]; return show(c, mark ? { mark } : undefined); });
      return {
        phase, prompt: prompt(state, seat), tip: mine ? tip(state, seat) : null, seats, facts,
        zones: [
          ...state.hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat || over ? sorted(state, i, i === seat ? state.sort[i] : 0, mine && !asked ? state.fresh : null).map((c) => show(c, prize && c === prize.card ? { mark: { de: 'neu', en: 'new' } } : prize && c === prize.fine ? { mark: { de: 'Strafe', en: 'fine' } } : undefined)) : hide(h.length, `h${i}-`) })),
          { id: 'stock', kind: 'stack', label: { de: 'Stapel', en: 'Stock' }, cards: state.stock.length ? hide(1, 'stock') : [], count: state.stock.length },
          { id: 'pile', kind: 'stack', label: { de: 'Ablage', en: 'Discards' }, cards: state.pile.slice(-2).map((c) => show(c)) },
          ...state.melds.map((m) => ({ id: m.id, kind: 'row', cards: inMeld(m) })),
        ],
      };
    },

    /** Alles neu verteilen, was seat nicht wissen kann. Offen aufgenommene Karten kennt jeder, die bleiben. */
    determinize(state, seat, rng) {
      const s = kit.clone(state);
      if (s.phase === 'end') return s;
      if (s.prize?.seat !== seat) s.prize = null;
      if (seat !== s.turn) {
        s.pick = [];
        if (s.fresh && !s.known[s.turn].includes(s.fresh)) s.fresh = null;
      }
      s.sort = s.sort.map((m, i) => (i === seat ? m : 0));
      const secret = s.stock.concat(...s.hands.map((h, i) => (i === seat ? [] : drop(h, s.known[i]))));
      const cards = kit.shuffle(secret, rng);
      s.hands = s.hands.map((h, i) => (i === seat ? h : [...s.known[i], ...cards.splice(0, h.length - s.known[i].length)]));
      s.stock = cards;
      return s;
    },

    explain,

    /** Rechenhilfen für die KI, damit sie dieselben Regeln benutzt. */
    tools: { solve, extend, swap, ready, open, cost, costs, isJoker, pos, value, EXACT, BEST, MOST, FULL, MIXES },
  };

  /* ---------------------------------------------------------------- */
  /* Texte                                                              */
  /* ---------------------------------------------------------------- */
  function prompt(state, seat) {
    const { phase, turn, pick, must } = state;
    if (phase === 'end') return { de: 'Runde beendet', en: 'Round over' };
    if (phase === 'klopfen') {
      const name = cardName(state.pile.at(-1));
      return state.ask.includes(seat) ? { de: `${name.de}: Willst du klopfen?`, en: `${name.en}: do you want to knock?` } : { de: 'Klopft noch jemand?', en: 'Will anyone knock?' };
    }
    if (seat !== turn) return { de: `{s${turn}} ist dran`, en: `{s${turn}} is up` };
    if (phase === 'draw') return open(state, seat) ? { de: 'Zieh: Stapel oder offene Karte?', en: 'Draw: stock or open card?' } : { de: 'Du bist dran: Zieh eine Karte', en: 'Your turn: draw a card' };
    const min = need(state, seat);
    const p = plan(pick, EXACT);
    if (must && !pick.includes(must)) return { de: `Leg jetzt aus, mit ${cardName(must).de}`, en: `Lay down with the ${cardName(must).en}` };
    if (p && p.points < min) return { de: `${p.points} von ${min} Punkten: noch zu wenig`, en: `${p.points} of ${min} points: not enough yet` };
    if (p) return min ? { de: `${p.points} Punkte: Das reicht zum Auslegen`, en: `${p.points} points: enough to lay down` } : { de: 'Passt! Du kannst auslegen', en: 'That works! You can lay down' };
    const fits = state.out[seat] && pick.length && state.melds.some((m) => extend(m, pick) || (state.rules.swap && pick.length === 1 && swap(m, pick[0])));
    if (fits) return pick.length === 1 && state.rules.swap && state.melds.some((m) => swap(m, pick[0])) ? { de: 'Damit holst du dir einen Joker', en: 'This wins you a joker' } : { de: 'Passt! Tipp auf die Auslage', en: 'It fits! Tap the meld' };
    if (pick.length === 1) {
      if (pick[0] === state.taken && state.hands[seat].length > 1) return { de: 'Gerade genommen, darf nicht zurück', en: 'Just taken, cannot go back yet' };
      return { de: `${cardName(pick[0]).de}: abwerfen oder ergänzen`, en: `${cardName(pick[0]).en}: discard or add` };
    }
    if (pick.length) return { de: 'Da fehlt noch etwas dazu', en: 'Not a complete meld yet' };
    return { de: 'Tipp Karten an: auslegen oder abwerfen', en: 'Tap cards: lay down or discard' };
  }

  /** Einsteigerhilfe: ein Satz zur Lage. Kurz genug für zwei Zeilen auf kleinen Handys. */
  function tip(state, seat) {
    const { pick } = state; const out = state.out[seat]; const min = state.rules.first;
    if (state.phase === 'klopfen') return { de: 'Die Karte passt zu deinen. Klopfst du, bekommst du sie und dazu eine Strafkarte vom Stapel.', en: 'This card fits yours. Knock and you get it, plus one penalty card from the stock.' };
    if (state.phase === 'draw') {
      if (!out && !state.rules.free && open(state, seat)) return { de: 'Die offene Karte darfst du jetzt nehmen, weil du damit gleich auslegen kannst.', en: 'You may take the open card now because it lets you lay down at once.' };
      if (out) return { de: 'Nimm die offene Karte, wenn sie gleich auf den Tisch kann oder eine Lücke schließt.', en: 'Take the open card if it can go down at once or closes a gap.' };
      return { de: 'Satz: gleicher Wert, verschiedene Farben. Reihe: mindestens drei in Folge, eine Farbe.', en: 'Set: same rank, different suits. Run: at least three in a row of one suit.' };
    }
    if (state.must) return { de: 'Die genommene Karte muss mit auf den Tisch. Sonst leg sie einfach zurück.', en: 'The card you took has to go down too. If not, just put it back.' };
    if (chosen(state, seat)) return { de: 'Was auf dem Tisch liegt, kostet dich nichts mehr. Andere dürfen aber daran anlegen.', en: 'Cards on the table cost you nothing. But others may add to them.' };
    if (out && pick.length === 1 && state.rules.swap && state.melds.some((m) => swap(m, pick[0]))) return { de: 'Die echte Karte geht auf den Tisch, der Joker kommt auf deine Hand.', en: 'The real card goes to the table and the joker into your hand.' };
    if (pick.length === 1 && isJoker(pick[0])) return { de: 'Ein Joker ersetzt jede Karte. Am Ende auf der Hand kostet er 20 Punkte.', en: 'A joker stands for any card. Left in your hand, it costs 20 points.' };
    if (ready(state, seat)) return { de: '„Fertige wählen“ sucht deine Sätze und Reihen heraus. Dann „Auslegen“ antippen.', en: '“Pick melds” finds your sets and runs. Then tap “Lay down”.' };
    if (out && pick.length < 2) return { de: 'Einzelne Karten darfst du auch an fremde Reihen und Sätze anlegen.', en: 'You may add single cards to anyone’s sets and runs.' };
    if (!out && min && pick.length !== 1) return { de: `Die erste Auslage braucht ${min} Punkte: Bilder 10, Ass 11, Zahlen nach Wert.`, en: `Your first melds need ${min} points: court cards 10, aces 11, numbers at face value.` };
    return { de: 'Wirf ab, was zu nichts passt. Hohe Karten zuerst, die kosten am meisten.', en: 'Discard what fits nothing. High cards first, they cost the most.' };
  }

  /** Begründet den Tipp-Knopf in einem halben Satz. */
  function explain(state, seat, actionId) {
    const [verb, card] = actionId.split(':');
    const hand = state.hands[seat];
    if (verb === 'klopfen') return { de: 'sie ist mehr wert, als die Strafkarte kostet', en: 'it is worth more than the penalty card costs' };
    if (verb === 'lassen') return { de: 'die Strafkarte wiegt schwerer', en: 'the penalty card weighs more' };
    if (verb === 'stapel') return open(state, seat) ? { de: 'die offene Karte hilft dir gerade nicht', en: 'the open card does not help you now' } : { de: 'die offene Karte ist noch tabu', en: 'the open card is off limits for now' };
    if (verb === 'ablage') return state.out[seat] || state.rules.free ? { de: 'sie passt zu deinen Karten', en: 'it fits your cards' } : { de: 'damit kannst du sofort auslegen', en: 'it lets you lay down at once' };
    if (verb === 'fertige') { const p = ready(state, seat); return p.cards.length >= hand.length - 1 ? { de: 'damit machst du Schluss', en: 'that lets you go out' } : { de: `damit gehen ${p.cards.length} Karten auf den Tisch`, en: `that puts ${p.cards.length} cards on the table` }; }
    if (verb === 'auslegen') return { de: `${chosen(state, seat).points} Punkte kosten dich dann nichts mehr`, en: `those ${chosen(state, seat).points} points cannot hurt you any more` };
    if (verb === 'an') return { de: 'so wird deine Hand leerer', en: 'that empties your hand' };
    if (verb === 'tausch') return { de: 'ein Joker hilft dir überall weiter', en: 'a joker helps you anywhere' };
    if (verb === 'abwerfen') return { de: 'diese Karte bringt dir am wenigsten', en: 'this card is worth the least to you' };
    if (verb === 'leeren') return { de: 'mit anderen Karten geht mehr', en: 'other cards will do more' };
    if (verb === 'zurueck') return { de: 'ziehen lohnt sich mehr', en: 'drawing is better' };
    if (verb !== 'wahl') return null;
    if (state.pick.includes(card)) return { de: 'lieber wieder abwählen', en: 'better to deselect it' };
    if (state.out[seat] && state.melds.some((m) => swap(m, card) && state.rules.swap)) return { de: 'holt dir einen Joker', en: 'wins you a joker' };
    if (state.out[seat] && state.melds.some((m) => extend(m, [card]))) return { de: 'passt an eine Auslage', en: 'fits onto the table' };
    return plan(hand, FULL)?.cards.includes(card) ? { de: 'gehört in eine Kombination', en: 'belongs in a meld' } : { de: 'passt zu nichts', en: 'fits nothing' };
  }
};
