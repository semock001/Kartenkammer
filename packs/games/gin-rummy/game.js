/*
 * Gin Rommé. Alles spielt sich in der Hand ab: ziehen, abwerfen, im richtigen Moment klopfen.
 *
 * Eine Runde ist immer ein Duell. Die Funktionen in „duell“ kennen nur zwei Plätze, 0 und 1. Zu zweit ist ihr Zustand der
 * ganze Zustand. Zu dritt setzt einer aus, zu viert spielen zwei Paare an zwei Tischen: Dann liegen die Duelle in
 * state.tische, state.sitze nennt die Plätze dazu, und alles wird übersetzt (Texte {s0}, Zonen, Karten). Am zweiten Tisch
 * liegt ein eigenes Kartenspiel, seine Karten heißen draußen C2.1 statt C2.0.
 *
 * state.phase:  angebot  → die erste offene Karte: erst der andere, dann der Geber darf sie nehmen
 *               ziehen   → state.turn nimmt vom Stapel oder von der Ablage
 *               abwerfen → state.turn legt eine Karte ab oder klopft
 *               zeigen   → geklopft: Der Klopfer legt aus (automatisch, mit Pause)
 *               anlegen  → der andere hat angelegt (automatisch, mit Pause)
 *               ende
 * known[sitz] sind Karten, die der Gegner in dessen Hand kennt, weil sie von der Ablage kommen.
 * knock = { seat, gin, big, melds, rest, theirs, laid, left } beschreibt das Ende.
 */
export default (kit) => {
  const { suit, rank, show, hide, clone } = kit;
  const RANKS = 'A23456789TJQK'; const SUITS = 'CHSD';
  const pos = (c) => RANKS.indexOf(rank(c)); const GIN = 25; const BIG = 31; const UNDER = 25;

  /* ------------------------------------------------------------ Beste Aufteilung */
  const isRun = (m) => suit(m[0]) === suit(m[1]);
  /**
   * Das Rechenwerk für eine Hausregel zum Ass: unten (A 2 3), oben (auch D K A) oder rund (auch K A 2), dazu der Wert eines
   * übrigen Asses.
   * Eine Hand ist je Farbe ein Muster aus 13 Bits. RUN[muster] ist der größte Wert, den Reihen darin abdecken.
   */
  const made = new Map();
  function engine(mode = 'unten', ace = 1) {
    const key = `${mode}${ace}`; if (made.has(key)) return made.get(key);
    const W = Array.from({ length: 13 }, (_, i) => (i ? Math.min(10, i + 1) : ace)); const worth = (c) => W[pos(c)]; const sum = (cards) => kit.sum(cards, worth);
    /** Alle Reihen als Folgen von Höhen. Nach dem König (12) kommt je nach Regel das Ass (0) und danach vielleicht die Zwei. */
    const follow = (i) => (i < 12 ? (i || mode !== 'oben' ? i + 1 : null) : mode === 'unten' ? null : 0);
    const runs = []; for (let i = 0; i < 13; i++) { const run = [i]; for (let k = i === 0 ? 1 : follow(i); k !== null && !run.includes(k); k = follow(k)) { run.push(k); if (run.length > 2) runs.push(run.slice()); } }
    const byLow = Array.from({ length: 13 }, () => []); for (const run of runs) { let bits = 0; let value = 0; for (const k of run) { bits |= 1 << k; value += W[k]; } byLow[Math.min(...run)].push([bits, value]); }
    const RUN = new Uint8Array(8192); const VALUE = new Uint8Array(8192);
    for (let m = 1; m < 8192; m++) {
      const low = 31 - Math.clz32(m & -m); VALUE[m] = VALUE[m & (m - 1)] + W[low]; let best = RUN[m & (m - 1)];
      for (const [bits, value] of byLow[low]) if ((m & bits) === bits) best = Math.max(best, value + RUN[m & ~bits]);
      RUN[m] = best;
    }
    const masks = (cards) => { const m = [0, 0, 0, 0]; for (const c of cards) m[SUITS.indexOf(suit(c))] |= 1 << pos(c); return m; };
    /** Größter Wert, den Sätze und Reihen zusammen abdecken. Sätze ab Wert r werden durchprobiert. */
    function cover(a, b, c, d, r = 0) {
      let best = RUN[a] + RUN[b] + RUN[c] + RUN[d];
      for (; r < 13; r++) {
        const x = 1 << r; const n = (a >> r & 1) + (b >> r & 1) + (c >> r & 1) + (d >> r & 1); if (n < 3) continue; const v = W[r];
        best = Math.max(best, v * n + cover(a & ~x, b & ~x, c & ~x, d & ~x, r + 1));
        if (n === 4) best = Math.max(best, 3 * v + Math.max(cover(a, b & ~x, c & ~x, d & ~x, r + 1), cover(a & ~x, b, c & ~x, d & ~x, r + 1), cover(a & ~x, b & ~x, c, d & ~x, r + 1), cover(a & ~x, b & ~x, c & ~x, d, r + 1)));
      }
      return best;
    }
    /** Übrige Punkte einer Hand (je Farbe ein Muster). */
    const left = (a, b, c, d) => VALUE[a] + VALUE[b] + VALUE[c] + VALUE[d] - cover(a, b, c, d);
    const leftOf = (cards) => left(...masks(cards));

    /** Alle möglichen Kombinationen in einer Hand. */
    function combos(cards) {
      const out = []; const have = new Set(cards.map((c) => c.slice(0, 2)));
      for (const r of RANKS) { const s = [...SUITS].filter((x) => have.has(x + r)).map((x) => `${x}${r}.0`); if (s.length > 2) out.push(s); if (s.length === 4) for (const c of s) out.push(s.filter((x) => x !== c)); }
      for (const x of SUITS) for (const run of runs) if (run.every((k) => have.has(x + RANKS[k]))) out.push(run.map((k) => `${x}${RANKS[k]}.0`));
      return out;
    }
    /** Karten, die an ein Ende einer Reihe passen: erst nach unten, dann nach oben, so weit die Regel reicht. */
    function ends(m, may = () => true) {
      const x = suit(m[0]); const own = m.map(pos); const go = (from, next) => { const out = []; for (let k = next(from); k !== null && !own.includes(k) && !out.includes(k) && may(`${x}${RANKS[k]}.0`); k = next(k)) out.push(k); return out.map((k) => `${x}${RANKS[k]}.0`); };
      const back = (i) => (i ? i - 1 : mode === 'rund' ? 12 : null);
      return [go(own[0], back), own.at(-1) === 0 && mode === 'oben' ? [] : go(own.at(-1), follow)];
    }
    /** Aufteilung mit den wenigsten übrigen Punkten. Bei Gleichstand die, an die man am wenigsten anlegen kann. */
    function arrange(cards) {
      const all = combos(cards); let best = null; const goal = leftOf(cards);
      const slots = (melds) => kit.sum(melds, (m) => (isRun(m) ? kit.sum(ends(m), (e) => (e.length > 0 ? 1 : 0)) : 4 - m.length));
      const walk = (i, rest, melds) => {
        if (sum(rest) === goal) { const n = slots(melds); if (!best || n < best.n) best = { melds: melds.slice(), rest, n }; }
        for (let k = i; k < all.length; k++) if (all[k].every((c) => rest.includes(c))) { melds.push(all[k]); walk(k + 1, rest.filter((c) => !all[k].includes(c)), melds); melds.pop(); }
      };
      walk(0, cards, []);
      return { melds: best.melds.sort((a, b) => b.length - a.length), rest: best.rest, left: goal };
    }
    /** Bestes Anlegen: Welche Karten legt der Gegner an melds an, damit am wenigsten übrig bleibt? */
    function layOff(cards, melds) {
      const has = new Set(cards); let best = { laid: [], left: leftOf(cards) };
      const spots = melds.flatMap((m, i) => {
        if (!isRun(m)) { const c = [...SUITS].map((x) => `${x}${rank(m[0])}.0`).find((x) => !m.includes(x)); return c && has.has(c) ? [{ i, chain: [c] }] : []; }
        return ends(m, (c) => has.has(c)).map((chain) => ({ i, chain })).filter((x) => x.chain.length);
      });
      const walk = (k, laid) => {
        if (k === spots.length) { const used = laid.map((x) => x.card); const n = leftOf(cards.filter((c) => !used.includes(c))); if (n < best.left) best = { laid: laid.slice(), left: n }; return; }
        const { i, chain } = spots[k]; for (let n = 0; n <= chain.length; n++) { if (n && laid.some((x) => x.card === chain[n - 1])) break; walk(k + 1, [...laid, ...chain.slice(0, n).map((card) => ({ i, card }))]); }
      };
      walk(0, []); return best;
    }
    /** Eine Reihe in ihrer Folge: Sie beginnt bei der Karte, vor der keine andere liegt. */
    function order(m) {
      const own = m.map(pos).sort((a, b) => a - b); if (mode === 'unten' || !own.includes(0) || !own.includes(12) || own.length === 13) return m.slice().sort((a, b) => pos(a) - pos(b));
      const first = own.find((k) => k && !own.includes(k - 1)); return m.slice().sort((a, b) => (pos(a) - first + 13) % 13 - (pos(b) - first + 13) % 13);
    }
    const out = { left, leftOf, combos, arrange, layOff, order, worth, mode }; made.set(key, out); return out;
  }
  const { left, leftOf, combos, arrange, layOff } = engine();

  /* ------------------------------------------------------------ Hausregeln */
  /** Ältere Spielstände haben kein state.opt, dort gilt die Vorgabe. */
  const OPT = { ass: 'unten', asswert: 1, gin: GIN, unter: UNDER, gross: BIG, start: 'angebot' };
  const opt = (state) => ({ ...OPT, ...state.opt });
  const calc = (state) => { const o = opt(state); return engine(o.ass, o.ass === 'unten' ? 1 : o.asswert); };
  const worthOf = (state, c) => calc(state).worth(c);

  /* ------------------------------------------------------------ Ablauf */
  const top = (state) => state.pile.at(-1);
  const name = (id) => kit.cardName(id);
  /** Beste Ablage zum Klopfen: die mit den wenigsten übrigen Punkten. null, wenn zu viel übrig bleibt. */
  function knockWith(state, seat) {
    const hand = state.hands[seat]; let best = null; const { leftOf: rest, worth } = calc(state);
    for (const c of hand) { if (c === state.taken) continue; const n = rest(hand.filter((x) => x !== c)); if (n <= state.limit && (!best || n < best.left || (n === best.left && worth(c) > worth(best.card)))) best = { card: c, left: n }; }
    return best;
  }
  function drop(state, seat, card) { state.hands[seat] = state.hands[seat].filter((c) => c !== card); state.known[seat] = state.known[seat].filter((c) => c !== card); state.pile.push(card); state.taken = null; state.fresh = null; }
  function takeTop(state, seat) { const card = state.pile.pop(); state.hands[seat].push(card); state.known[seat].push(card); state.taken = card; state.fresh = card; state.phase = 'abwerfen'; state.turn = seat; }

  function openHand(state, seat, big) {
    const a = calc(state).arrange(state.hands[seat]); state.knock = { seat, gin: a.left === 0, big, melds: a.melds, rest: a.rest, laid: [], left: [0, 0] }; state.knock.left[seat] = a.left;
    state.phase = 'zeigen'; state.turn = null;
  }

  function prompt(state, seat) {
    const { phase, turn, knock } = state; const mine = turn === seat;
    if (phase === 'ende') return state.knock ? { de: 'Runde beendet', en: 'Round over' } : { de: 'Der Stapel ist fast leer: Niemand gewinnt', en: 'The stock is almost empty: nobody wins' };
    if (phase === 'zeigen') return knock.seat === seat ? { de: knock.gin ? 'Gin! Alles passt' : `Du klopfst mit ${knock.left[seat]}`, en: knock.gin ? 'Gin! Everything fits' : `You knock with ${knock.left[seat]}` } : { de: knock.gin ? `{s${knock.seat}} hat Gin` : `{s${knock.seat}} klopft mit ${knock.left[knock.seat]}`, en: knock.gin ? `{s${knock.seat}} has gin` : `{s${knock.seat}} knocks with ${knock.left[knock.seat]}` };
    if (phase === 'anlegen') { const n = knock.laid.length; const who = 1 - knock.seat; return !n ? (who === seat ? { de: 'Du hast nichts zum Anlegen', en: 'You have nothing to add' } : { de: `{s${who}} legt nichts an`, en: `{s${who}} adds nothing` }) : who === seat ? { de: n === 1 ? 'Eine Karte von dir passt dazu' : `${n} Karten von dir passen dazu`, en: n === 1 ? 'One of your cards fits' : `${n} of your cards fit` } : { de: n === 1 ? `{s${who}} legt eine Karte an` : `{s${who}} legt ${n} Karten an`, en: n === 1 ? `{s${who}} adds one card` : `{s${who}} adds ${n} cards` }; }
    if (!mine) return { de: `{s${turn}} ist dran`, en: `{s${turn}} to play` };
    if (phase === 'angebot') return { de: `Willst du die erste Karte, ${name(top(state)).de}?`, en: `Do you want the first card, the ${name(top(state)).en}?` };
    if (phase === 'ziehen') return state.first ? { de: 'Niemand wollte die Karte: Zieh vom Stapel', en: 'Nobody wanted that card: draw from the stock' } : { de: 'Zieh: Stapel oder offene Karte?', en: 'Draw: stock or open card?' };
    const k = knockWith(state, seat); if (!k) return { de: 'Wirf eine Karte ab', en: 'Discard a card' };
    if (!k.left) return { de: `Alles passt: Mit Gin geht ${name(k.card).de} weg`, en: `Everything fits: going gin discards the ${name(k.card).en}` };
    return { de: `Wirf eine Karte ab, oder klopf und leg ${name(k.card).de} weg`, en: `Discard a card, or knock and discard the ${name(k.card).en}` };
  }

  function tip(state, seat) {
    const { phase } = state; const hand = state.hands[seat]; const { leftOf: rest } = calc(state); const o = opt(state);
    if (phase === 'angebot' || phase === 'ziehen') {
      if (state.first) return null;
      const c = top(state); if (rest([...hand, c]) < rest(hand)) return { de: `${name(c).de} ergänzt eine Kombination. Dein Gegner sieht aber, was du nimmst.`, en: `The ${name(c).en} completes a combination. But your opponent sees what you take.` };
      return { de: 'Satz: drei oder vier gleiche Werte. Reihe: mindestens drei in Folge, eine Farbe.', en: 'Set: three or four of one rank. Run: at least three in a row of one suit.' };
    }
    if (phase !== 'abwerfen') return null;
    const k = knockWith(state, seat);
    if (o.gross && rest(hand) === 0) return { de: `Sogar alle elf Karten passen: Big Gin bringt ${o.gross} Punkte extra.`, en: `All eleven cards fit: big gin is worth ${o.gross} extra points.` };
    if (k?.left === 0) return { de: `Alles passt zusammen. Gin bringt ${o.gin} Punkte extra, und dein Gegner darf nichts anlegen.`, en: `Everything fits. Gin is worth ${o.gin} extra points, and your opponent may not add any cards.` };
    if (k) return { de: 'Du darfst klopfen. Hat dein Gegner aber gleich viel oder weniger übrig, bekommt er die Punkte.', en: 'You may knock. But if your opponent has the same or less left over, they get the points.' };
    if (!state.limit && o.klopfen === 0) return { de: 'Geklopft wird hier nicht: Schluss macht nur, wer Gin hat, also gar nichts übrig behält.', en: 'There is no knocking here: only gin ends the round, that is with nothing left over.' };
    if (!state.limit) return { de: 'Diesmal darf nur klopfen, wer Gin hat, also gar nichts übrig behält.', en: 'This time you may only knock with gin, that is with nothing left over.' };
    return state.limit < 10 && !state.okla ? { de: `Klopfen darfst du mit höchstens ${state.limit} übrigen Punkten. Bilder zählen 10, wirf sie früh ab.`, en: `You may knock with ${state.limit} points or less left over. Court cards count 10, so discard them early.` } : state.limit < 10 ? { de: `Klopfen darfst du diesmal erst mit höchstens ${state.limit} übrigen Punkten.`, en: `This time you may only knock with ${state.limit} points or less left over.` } : { de: 'Klopfen darfst du mit höchstens 10 übrigen Punkten. Bilder zählen 10, wirf sie früh ab.', en: 'You may knock with 10 points or less left over. Court cards count 10, so discard them early.' };
  }

  /** Hand zeigen: Kombinationen zuerst, danach das Übrige nach Farbe. */
  function row(state, seat) {
    const { melds, rest } = calc(state).arrange(state.hands[seat]); const bySuit = (a, b) => SUITS.indexOf(suit(a)) - SUITS.indexOf(suit(b)) || pos(a) - pos(b);
    return [...melds.flatMap((m, i) => m.map((c) => ({ c, set: i + 1 }))), ...rest.slice().sort((a, b) => (a === state.fresh) - (b === state.fresh) || bySuit(a, b)).map((c) => ({ c }))];
  }

  /* ------------------------------------------------------------ Das Duell: zwei Plätze, 0 und 1 */
  const duell = {
    /** o sind die Hausregeln, dealer ist 0 oder 1. */
    deal(ctx, o, dealer) {
      const cards = kit.shuffle(kit.buildDeck(ctx.manifest.deck), ctx.rng); const first = 1 - dealer; const hands = [[], []];
      for (let i = 0; i < 20; i++) hands[(first + i) % 2].push(cards.pop());
      const okla = !!ctx.options.oklahoma; const elf = o.start === 'elf'; if (elf) hands[first].push(cards.pop());
      const up = !elf || okla ? cards.pop() : null;                       // bei elf Karten liegt nur für Oklahoma eine offene Karte da
      return {
        phase: elf ? 'abwerfen' : o.start === 'frei' ? 'ziehen' : 'angebot', hands, stock: cards, pile: up ? [up] : [], turn: first, passed: 0, first: false, dealer, known: [[], []], taken: null, fresh: null, refused: [[], []],
        limit: !okla ? o.klopfen : rank(up) === 'A' ? (o.oklaass === 'eins' ? 1 : 0) : Math.min(10, pos(up) + 1), double: okla && o.oklapik && suit(up) === 'S', okla, up, knock: null, draws: 0, opt: o,
      };
    },

    auto(state) {
      if (state.phase === 'zeigen') return { id: state.knock.gin ? 'schluss' : 'anlegen', delay: state.knock.gin ? 3400 : 2400 };
      if (state.phase === 'anlegen') return { id: 'schluss', delay: state.knock.laid.length ? 2200 : 1300 };
      return null;
    },

    legal(state, seat) {
      if (seat !== state.turn) return [];
      const hand = state.hands[seat];
      if (state.phase === 'angebot') return [{ id: 'nehmen', card: top(state), label: { de: 'Karte nehmen', en: 'Take the card' }, tone: 'gold' }, { id: 'passen', label: { de: 'Nein danke', en: 'No thanks' }, tone: 'muted' }];
      if (state.phase === 'ziehen') return [{ id: 'stapel', card: '?stock0', label: { de: 'Vom Stapel', en: 'From stock' }, tone: 'gold' }, ...(state.first ? [] : [{ id: 'ablage', card: top(state), label: { de: 'Offene Karte', en: 'Open card' }, tone: 'blue' }])];
      if (state.phase !== 'abwerfen') return [];
      const list = hand.filter((c) => c !== state.taken).map((card) => ({ id: `ab:${card}`, card, title: { de: `${name(card).de} abwerfen`, en: `Discard the ${name(card).en}` } }));
      if (opt(state).gross && calc(state).leftOf(hand) === 0) { list.push({ id: 'gross', label: { de: 'Big Gin!', en: 'Big gin!' }, tone: 'gold' }); return list; }
      const k = knockWith(state, seat); if (k) list.push(k.left ? { id: 'klopfen', label: { de: `Klopfen mit ${k.left}`, en: `Knock with ${k.left}` }, tone: 'gold' } : { id: 'klopfen', label: { de: 'Gin!', en: 'Gin!' }, tone: 'gold' });
      return list;
    },

    /** Ohne Spielhilfe steht „Klopfen“ immer da, auch wenn zu viel übrig ist. */
    tempting(state, seat) {
      if (seat !== state.turn || state.phase !== 'abwerfen' || knockWith(state, seat) || calc(state).leftOf(state.hands[seat]) === 0) return [];
      return [{ id: 'klopfen', label: { de: 'Klopfen', en: 'Knock' }, tone: 'gold', why: { de: 'Dafür bleibt noch zu viel übrig', en: 'You still have too much left over for that' } }];
    },

    apply(state, seat, actionId, ctx) {
      const [verb, card] = actionId.split(':');
      if (verb === 'nehmen') { takeTop(state, seat); return; }
      if (verb === 'passen') { ctx.emit({ type: 'say', seat, sound: 'pass', text: { de: 'Nein danke', en: 'No thanks' } }); state.refused[seat].push(top(state)); state.passed += 1; if (state.passed === 2) { state.phase = 'ziehen'; state.first = true; } state.turn = 1 - seat; return; }
      if (verb === 'ablage') { takeTop(state, seat); return; }
      if (verb === 'stapel') { if (!state.first) state.refused[seat].push(top(state)); const c = state.stock.pop(); state.hands[seat].push(c); state.fresh = c; state.first = false; state.draws += 1; state.phase = 'abwerfen'; return; }
      if (verb === 'ab') {
        drop(state, seat, card);
        if (state.stock.length <= 2) { state.phase = 'ende'; state.turn = null; ctx.emit({ type: 'say', seat, text: { de: 'Kein Stapel mehr', en: 'No stock left' } }); return; }
        state.phase = 'ziehen'; state.turn = 1 - seat; return;
      }
      if (verb === 'klopfen') {
        const k = knockWith(state, seat); drop(state, seat, k.card); openHand(state, seat, false);
        ctx.emit({ type: 'say', sound: k.left ? 'knock' : 'done', seat, text: k.left ? { de: 'Klopf, klopf!', en: 'Knock, knock!' } : { de: 'Gin!', en: 'Gin!' } }); ctx.emit({ type: 'flip' }); return;
      }
      if (verb === 'gross') { openHand(state, seat, true); ctx.emit({ type: 'say', sound: 'done', seat, text: { de: 'Big Gin!', en: 'Big gin!' } }); ctx.emit({ type: 'flip' }); return; }
      const k = state.knock; const other = 1 - k.seat; const e = calc(state);
      if (verb === 'anlegen') {
        const best = e.layOff(state.hands[other], k.melds); k.laid = best.laid; k.left[other] = best.left; state.phase = 'anlegen'; state.fresh = null;
        for (const { i, card: c } of best.laid) k.melds[i].push(c);
        k.melds = k.melds.map((m) => (isRun(m) ? e.order(m) : m));
        state.hands[other] = state.hands[other].filter((c) => !best.laid.some((x) => x.card === c)); return;
      }
      if (k.gin) k.left[other] = e.leftOf(state.hands[other]);
      state.phase = 'ende';
    },

    explain(state, seat, actionId) {
      const [verb, card] = actionId.split(':'); const hand = state.hands[seat]; const o = opt(state);
      if (verb === 'gross') return { de: `alle elf Karten passen, das bringt ${o.gross} Punkte extra`, en: `all eleven cards fit, which is worth ${o.gross} extra points` };
      if (verb === 'klopfen') { const k = knockWith(state, seat); return k.left ? { de: 'dein Gegner hat wahrscheinlich mehr übrig', en: 'your opponent probably has more left over' } : { de: 'alles passt zusammen', en: 'everything fits' }; }
      if (verb === 'nehmen' || verb === 'ablage') return calc(state).arrange([...hand, top(state)]).melds.some((m) => m.includes(top(state))) ? { de: 'sie ergänzt eine Kombination', en: 'it completes a combination' } : { de: 'sie senkt deine übrigen Punkte', en: 'it lowers your leftover points' };
      if (verb === 'passen' || verb === 'stapel') return state.first ? { de: 'die offene Karte wollte niemand', en: 'nobody wanted the open card' } : { de: 'die offene Karte hilft dir nicht', en: 'the open card does not help you' };
      if (knockWith(state, seat)) return { de: 'warte mit dem Klopfen, die Chance auf Gin oder weniger Rest ist mehr wert', en: 'wait with knocking, the chance of gin or a smaller rest is worth more' };
      const gap = (c) => { const d = Math.abs(pos(c) - pos(card)); return o.ass === 'unten' ? d : Math.min(d, 13 - d); };
      const near = hand.some((c) => c !== card && (rank(c) === rank(card) || (suit(c) === suit(card) && gap(c) < 3)));
      return !near ? { de: 'die passt zu keiner anderen Karte', en: 'it goes with none of your other cards' } : worthOf(state, card) >= 8 ? { de: 'hohe Karten kosten am meisten, wenn etwas übrig bleibt', en: 'high cards cost most if they are left over' } : { de: 'die anderen Karten haben bessere Aussichten', en: 'the other cards have better prospects' };
    },

    view(state, seat) {
      const { phase, knock } = state; const shown = !!knock; const over = phase === 'ende'; const mine = seat === state.turn; const me = seat >= 0 ? state.hands[seat] : null; const { leftOf: rest } = calc(state);
      const zones = state.hands.map((h, s) => {
        const back = () => hide(h.length, `h${s}-`).map((c, i) => (s === state.turn && phase === 'abwerfen' && i === h.length - 1 && !state.taken ? { ...c, from: 'stock' } : c));
        if (shown && s === knock.seat) return { id: `hand${s}`, kind: 'hand', owner: s, cards: knock.rest.map((c) => show(c)) };
        if (s !== seat && !shown && !over) return { id: `hand${s}`, kind: 'hand', owner: s, cards: back() };
        return { id: `hand${s}`, kind: 'hand', owner: s, cards: row(state, s).map(({ c, set }) => show(c, { ...(set ? { set } : {}), ...(c === state.fresh && s === seat ? { from: state.taken ? 'pile' : 'stock' } : {}) })) };
      });
      if (shown) knock.melds.forEach((m, i) => zones.push({ id: `m${i}`, kind: 'row', cards: m.map((c, k) => show(c, knock.laid.some((x) => x.card === c) && !knock.laid.some((x) => x.card === m[k - 1]) ? { mark: { de: 'angelegt', en: 'added' } } : undefined)) }));
      else {
        zones.push({ id: 'stock', kind: 'stack', label: { de: 'Stapel', en: 'Stock' }, cards: hide(1, 'stock'), count: state.stock.length });
        zones.push({ id: 'pile', kind: 'stack', label: { de: 'Ablage', en: 'Discards' }, keep: true, cards: state.pile.slice(-2).map((c) => show(c)) });
      }
      const facts = [];
      if (me && !shown && !over) facts.push({ label: { de: 'Übrig', en: 'Left over' }, value: String(me.length > 10 ? Math.min(...me.filter((c) => c !== state.taken).map((c) => rest(me.filter((x) => x !== c)))) : rest(me)) });
      if (!shown && !over) facts.push({ label: { de: 'Klopfen', en: 'Knock limit' }, value: state.limit ? { de: `bis ${state.limit}`, en: String(state.limit) } : { de: 'nur mit Gin', en: 'gin only' } });
      if (state.double) facts.push({ label: { de: 'Runde zählt', en: 'Round counts' }, value: { de: 'doppelt', en: 'double' } });
      const left_ = (s) => (knock && (s === knock.seat || phase !== 'zeigen') && (!knock.gin || s === knock.seat || over) ? knock.left[s] : null);
      const badges = (s) => { const n = left_(s); return [...(knock?.seat === s ? [{ text: knock.gin ? { de: 'Gin', en: 'Gin' } : { de: 'klopft', en: 'knocks' }, tone: 'gold' }] : []), ...(n !== null && !(knock.gin && s === knock.seat) ? [{ text: { de: `${n} übrig`, en: `${n} left` }, tone: 'blue' }] : [])]; };
      return {
        phase, prompt: prompt(state, seat), tip: mine ? tip(state, seat) : null, dealer: state.dealer,
        seats: [0, 1].map((s) => ({ cards: state.hands[s].length, badges: badges(s) })), zones, facts,
        why: mine && state.taken ? { [state.taken]: { de: 'Gerade genommen: Diese Karte darfst du erst später abwerfen', en: 'You just took this card, so you may only discard it later' } } : undefined,
      };
    },

    /** Was hat das Duell gebracht? null, solange es läuft, ohne winner, wenn niemand geklopft hat. kasten: so viele Kästen zählt der Gewinn. */
    tally(state) {
      if (state.phase !== 'ende') return null; const k = state.knock; const o = opt(state); if (!k) return { winner: null, total: 0, title: { de: 'Niemand hat geklopft', en: 'Nobody knocked' }, lines: [], notes: [] };
      const { seat } = k; const other = 1 - seat; const diff = k.left[other] - k.left[seat]; const under = !k.gin && diff <= 0; const winner = under ? other : seat;
      const bonus = k.big ? o.gross : k.gin ? o.gin : under ? o.unter : 0; const total = (Math.abs(diff) + bonus) * (state.double ? 2 : 1);
      const lines = [seat, other].map((s) => ({ label: `{s${s}}`, value: { de: `${k.left[s]} übrig`, en: `${k.left[s]} left over` } }));
      lines.push({ label: { de: 'Unterschied', en: 'Difference' }, value: String(Math.abs(diff)) });
      if (bonus) lines.push({ label: k.big ? { de: 'Big Gin', en: 'Big gin' } : k.gin ? { de: 'Gin', en: 'Gin' } : { de: 'Unterboten', en: 'Undercut' }, value: `+${bonus}` });
      if (state.double) lines.push({ label: { de: 'Pik lag offen', en: 'A spade was turned up' }, value: '× 2' });
      return {
        winner, total, lines, under, gin: k.gin, kasten: 1 + (o.kaesten ? (k.big ? 3 : k.gin ? 2 : under ? 1 : 0) : 0),
        title: k.gin ? { de: `${k.big ? 'Big Gin' : 'Gin'}: {s${seat}}`, en: `${k.big ? 'Big gin' : 'Gin'}: {s${seat}}` } : under ? { de: `Unterboten: {s${1 - seat}}`, en: `Undercut by {s${1 - seat}}` } : { de: `Geklopft: {s${seat}}`, en: `Knocked: {s${seat}}` },
        notes: under ? [{ de: `Hat der andere gleich viel oder weniger übrig als der Klopfer, bekommt er den Unterschied und ${o.unter} Punkte dazu.`, en: `If the other player has the same or less left over than the knocker, they score the difference plus ${o.unter} points.` }] : [],
      };
    },

    /** Fremde Hand und Stapel neu mischen. Aufgenommene Karten kennt jeder. Ein Zuschauer (−1) kennt nur diese. */
    determinize(state, seat, rng) {
      const s = clone(state); if (s.knock || s.phase === 'ende') return s; const others = [0, 1].filter((o) => o !== seat);
      const keep = others.map((o) => s.hands[o].filter((c) => s.known[o].includes(c))); const cards = kit.shuffle([...others.flatMap((o, i) => s.hands[o].filter((c) => !keep[i].includes(c))), ...s.stock], rng);
      others.forEach((o, i) => { const fresh = s.fresh && s.turn === o; s.hands[o] = [...keep[i], ...cards.splice(0, s.hands[o].length - keep[i].length)]; if (fresh && !s.taken) s.fresh = s.hands[o].at(-1); });
      s.stock = cards; return s;
    },
  };

  /* ------------------------------------------------------------ Punkte über mehrere Runden */
  /** Seiten, die Punkte sammeln: zu zweit und zu dritt jeder für sich, zu viert die beiden Paare. */
  const count = (state) => (state.spieler || 2); const sides = (state) => (count(state) === 3 ? 3 : 2); const sideOf = (state, seat) => (count(state) === 4 ? seat % 2 : seat);
  const seatsOf = (state, side) => Array.from({ length: count(state) }, (_, i) => i).filter((i) => sideOf(state, i) === side);
  const both = (state, side, lang) => seatsOf(state, side).map((s) => `{s${s}}`).join(lang === 'de' ? ' und ' : ' and ');
  const label = (state, side) => ({ de: both(state, side, 'de'), en: both(state, side, 'en') });
  const fresh = (state) => ({ kasten: Array(sides(state)).fill(0), siege: Array(sides(state)).fill(0), partien: [0, 1, 2].map(() => ({ p: Array(sides(state)).fill(0), k: Array(sides(state)).fill(0), zu: false })) });
  const ledger = (state) => (state.buch ? clone(state.buch) : fresh(state));
  /**
   * In welche laufenden Partien würde ein Sieg dieser Seite jetzt eingetragen? Ohne Hollywood gibt es nur eine. Der erste Sieg zählt
   * in Partie 1, der zweite in 1 und 2, dann in allen. Ist die erste schon vorbei, fängt man in der nächsten an.
   */
  function columns(state, side) { if (!opt(state).hollywood) return [0]; const b = ledger(state); const open = [0, 1, 2].filter((c) => !b.partien[c].zu); const mine = open.filter((c) => c <= b.siege[side]); return mine.length ? mine : open.slice(0, 1); }

  /**
   * Trägt einen Rundengewinn ein. Endet damit eine Partie, kommen die Zuschläge dazu: für jede gewonnene Runde (Kasten), 100 für
   * die Partie, und zu null zählt sie doppelt. Liefert die Punkte je Seite, die neuen Zeilen und ob alles vorbei ist.
   */
  function book(state, side, total, boxes) {
    const o = opt(state); const { goal } = state; const b = ledger(state); const n = sides(state); const gain = Array(n).fill(0); const lines = []; const holly = o.hollywood; let ended = false;
    const finish = (p, k, title) => {
      if (title) lines.push({ label: title, value: label(state, side) }); const nul = o.zunull && p.every((x, i) => i === side || x <= 0); const prize = (o.boxen ? 100 : 0); const extra = Array(n).fill(0);
      if (prize) { extra[side] += prize; lines.push({ label: { de: 'Für die Partie', en: 'For the game' }, value: `+${prize}` }); }
      if (nul) { extra[side] += p[side] + prize; lines.push({ label: { de: 'Zu null zählt doppelt', en: 'A shutout counts double' }, value: `+${p[side] + prize}` }); }
      if (o.boxen) k.forEach((x, i) => { if (x) { extra[i] += x * o.boxen; lines.push({ label: { de: `${x} ${x === 1 ? 'Kasten' : 'Kästen'}: ${both(state, i, 'de')}`, en: `${x} ${x === 1 ? 'box' : 'boxes'}: ${both(state, i, 'en')}` }, value: `+${x * o.boxen}` }); } });
      extra.forEach((x, i) => { gain[i] += x; p[i] += x; });
    };
    if (holly) {
      const cols = columns(state, side); if (cols.length > 1) lines.push({ label: { de: `Zählt in ${cols.length} Partien`, en: `Counts in ${cols.length} games` }, value: `× ${cols.length}` });
      for (const c of cols) { const x = b.partien[c]; x.p[side] += total; x.k[side] += boxes; gain[side] += total; }
      for (const c of cols) { const x = b.partien[c]; if (goal && x.p[side] >= goal) { x.zu = true; finish(x.p, x.k, { de: `Partie ${c + 1} gewonnen`, en: `Game ${c + 1} won` }); } }
      b.siege[side] = Math.max(b.siege[side], cols[0]) + 1; ended = b.partien.every((x) => x.zu);
    } else {
      gain[side] += total; b.kasten[side] += boxes; const sum = (state.sum || Array(count(state)).fill(0)); const p = Array.from({ length: n }, (_, i) => sum[seatsOf(state, i)[0]] + gain[i]);
      if (goal && p[side] >= goal && (o.boxen || o.zunull)) { finish(p, b.kasten); ended = true; }
    }
    return { gain, lines, ended, book: b };
  }
  /** Hollywood: Stand der drei Partien, eine Zeile je Partie. */
  const standing = (state, b, order) => b.partien.map((x, c) => ({ c, zu: x.zu, text: order.map((i) => x.p[i]).join(' : ') }));

  /* ------------------------------------------------------------ Übersetzen: Plätze am Duell und am Tisch */
  const wide = (state) => !!state.tische;
  const locate = (state, seat) => { for (let k = 0; k < state.tische.length; k++) { const me = state.sitze[k].indexOf(seat); if (me >= 0) return { k, sub: state.tische[k], me }; } return null; };
  /** Alle Texte und Kennungen in x übersetzen: {s0} und {s1} werden zu den Plätzen am Tisch, Karten am zweiten Tisch heißen C2.1. */
  function swap(x, sitze, k) {
    if (typeof x === 'string') { let t = x; if (t.includes('{s')) t = t.replace(/\{s([01])\}/g, (_, n) => `{s${sitze[n]}}`); return k && t.includes('.0') ? t.replace(/([CSHD][2-9TJQKA])\.0/g, `$1.${k}`) : t; }
    if (!x || typeof x !== 'object') return x; if (Array.isArray(x)) return x.map((y) => swap(y, sitze, k));
    const y = {}; for (const key in x) if (x[key] !== undefined) y[k ? swap(key, sitze, k) : key] = swap(x[key], sitze, k); return y;
  }
  const into = (id) => id.replace(/([CSHD][2-9TJQKA])\.\d/, '$1.0'); const translate = (x, state, k) => swap(x, state.sitze[k], k);

  function read(o) {
    return {
      klopfen: o.klopfen ?? 10, gin: o.gin ?? GIN, unter: o.unter ?? UNDER, gross: o.gross ?? BIG, start: o.start || 'angebot', ass: o.ass || 'unten', asswert: o.asswert || 1, oklaass: o.oklaass || 'gin', oklapik: o.oklapik !== false,
      boxen: o.boxen || 0, kaesten: !!o.kaesten && !!o.boxen, zunull: !!o.zunull, geber: o.geber || 'abwechselnd', hollywood: o.art === 'hollywood',
    };
  }

  /** Zu dritt und zu viert: das eigene Duell, dazu die anderen Plätze. Wer nichts mehr zu tun hat, sieht am anderen Tisch zu. */
  function viewWide(state, seat) {
    const n = state.spieler; const here = seat >= 0 ? locate(state, seat) : null; const running = state.tische.findIndex((x) => x.phase !== 'ende'); const own = here && here.sub.phase !== 'ende'; const k = own || running < 0 ? here?.k ?? 0 : running; const sub = state.tische[k];
    const inner = translate(duell.view(sub, here?.k === k ? here.me : -1), state, k); const sitze = state.sitze[k]; const zones = inner.zones.map((z) => (z.owner === undefined ? z : { ...z, id: `hand${sitze[z.owner]}`, owner: sitze[z.owner], cards: z.cards.map((c) => (c.face === null ? { ...c, id: `?h${sitze[z.owner]}${c.id.slice(c.id.indexOf('-'))}` } : c)) }));
    const seats = Array.from({ length: n }, () => ({ cards: 0, badges: [] })); sitze.forEach((s, i) => { seats[s] = inner.seats[i]; }); let { prompt: line } = inner; const facts = inner.facts.slice();
    if (n === 3) { seats[state.pause].badges.push({ text: { de: 'setzt aus', en: 'sits out' }, tone: 'muted' }); if (seat === state.pause && sub.phase !== 'ende') line = { de: `Du setzt aus. ${line.de}`, en: `You sit out. ${line.en}` }; } else {
      const o = 1 - k; const that = state.tische[o]; const pair = state.sitze[o]; const t = duell.tally(that);
      pair.forEach((s, i) => { const h = that.phase === 'ende' ? 0 : that.hands[i].length; seats[s] = { cards: h, badges: [...(t?.winner === i ? [{ text: `+${t.total}`, tone: 'gold' }] : []), ...(that.knock?.seat === i && !t ? [{ text: that.knock.gin ? { de: 'Gin', en: 'Gin' } : { de: 'klopft', en: 'knocks' }, tone: 'gold' }] : [])] }; zones.push({ id: `hand${s}`, kind: 'hand', owner: s, cards: hide(h, `h${s}-`) }); });
      if (own && that.knock && that.phase !== 'ende') line = { de: `Am anderen Tisch: ${translate(prompt(that, -1), state, o).de}`, en: `At the other table: ${translate(prompt(that, -1), state, o).en}` };
      facts.push({ label: { de: 'Anderer Tisch', en: 'Other table' }, value: !t ? { de: 'läuft noch', en: 'still playing' } : t.winner === null ? { de: 'kein Sieger', en: 'no winner' } : { de: `{s${pair[t.winner]}} +${t.total}`, en: `{s${pair[t.winner]}} +${t.total}` } });
      if (here && !own && running >= 0) line = { de: `Dein Duell ist vorbei. ${line.de}`, en: `Your game is done. ${line.en}` };
    }
    const idle = seat >= 0 && !own && running >= 0;
    return { ...inner, seats, zones, facts, prompt: line, dealer: state.geber, ...(idle ? { idle: true } : {}) };
  }

  /** Was es über mehrere Runden zu sehen gibt: Kästen und bei Hollywood der Stand der drei Partien. */
  function addScore(state, v, seat) {
    const o = opt(state); if (!o.hollywood && !o.boxen) return v; const b = ledger(state); const n = sides(state); const mine = seat >= 0 ? sideOf(state, seat) : 0; const order = Array.from({ length: n }, (_, i) => (mine + i) % n); const facts = v.facts.slice();
    if (o.boxen && !o.hollywood) facts.push({ label: { de: 'Kästen', en: 'Boxes' }, value: order.map((i) => b.kasten[i]).join(' : ') });
    if (!o.hollywood) return { ...v, facts };
    for (const { c, zu, text } of standing(state, b, order)) facts.push({ label: { de: `Partie ${c + 1}`, en: `Game ${c + 1}` }, value: zu ? { de: `${text} fertig`, en: `${text} done` } : text, log: true });
    const cells = [0, 1, 2].flatMap((c) => order.map((i) => { const x = b.partien[c]; const p = x.p[i]; return { seat: seatsOf(state, i)[0], text: String(p), name: { de: `Partie ${c + 1}: ${p}`, en: `Game ${c + 1}: ${p}` }, tone: x.zu && p === Math.max(...x.p) ? 'gold' : 'muted', info: { de: `${x.zu ? 'Diese Partie ist fertig. ' : state.goal ? `Es fehlen ${Math.max(0, state.goal - p)} Punkte. ` : ''}${o.kaesten ? `${x.k[i]} ${x.k[i] === 1 ? 'Kasten' : 'Kästen'}` : x.k[i] === 1 ? 'Eine Runde' : `${x.k[i]} Runden`} gewonnen.`, en: `${x.zu ? 'This game is over. ' : state.goal ? `${Math.max(0, state.goal - p)} points to go. ` : ''}${o.kaesten ? `${x.k[i]} ${x.k[i] === 1 ? 'box' : 'boxes'}` : x.k[i] === 1 ? 'One round' : `${x.k[i]} rounds`} won.` } }; }));
    return { ...v, facts, log: { title: { de: 'Hollywood: drei Partien', en: 'Hollywood: three games' }, first: cells[0].seat, cells }, ...(state.goal ? { round: { de: `Runde ${state.runde}, je bis ${state.goal}`, en: `Round ${state.runde}, each to ${state.goal}` } } : {}) };
  }

  return {
    /* Für ai.js und Tests */
    left, leftOf, layOff, arrange, knockWith, combos, engine, calc, opt, GIN, UNDER,
    /** Das Duell, an dem seat sitzt, sein Platz darin und wie viel ein Sieg für ihn und für den anderen zählt. */
    part(state, seat) {
      const o = opt(state); const here = wide(state) ? locate(state, seat) : { k: 0, sub: state, me: seat }; const other = wide(state) ? state.sitze[here.k][1 - here.me] : 1 - seat;
      const goal = (side) => Math.max(1, columns(state, sideOf(state, side)).length); return { ...here, mine: goal(seat), his: goal(other), box: o.boxen };
    },

    setup(ctx) {
      const o = read(ctx.options); const n = ctx.players; const d = ctx.dealer; const more = { sum: ctx.totals, goal: ctx.goal, runde: ctx.round, buch: ctx.carry || null }; ctx.emit({ type: 'deal' });
      if (n === 2) return { ...duell.deal(ctx, o, d), ...more };
      // Zu dritt gibt, wer aussetzt, und links davon beginnt. Zu viert wechseln die Gegner jede Runde, und das Paar des Gebers gibt an beiden Tischen.
      const sitze = n === 3 ? [[(d + 2) % 3, (d + 1) % 3]] : ctx.round % 2 ? [[0, 1], [2, 3]] : [[0, 3], [2, 1]];
      const tische = sitze.map((p) => duell.deal(ctx, o, n === 3 ? 0 : p.findIndex((s) => s % 2 === d % 2))); return { spieler: n, geber: d, pause: n === 3 ? d : null, sitze, tische, opt: o, ...more };
    },

    /** Zu viert darf an beiden Tischen jemand. Wo bisher weniger gezogen wurde, geht es zuerst weiter. */
    turn: (state) => (wide(state) ? state.tische.map((x, k) => [x, k]).filter(([x]) => x.turn !== null).sort((a, b) => a[0].draws - b[0].draws || a[1] - b[1]).map(([x, k]) => state.sitze[k][x.turn]) : state.turn),
    auto(state) {
      if (!wide(state)) return duell.auto(state);
      for (let k = 0; k < state.tische.length; k++) { const a = duell.auto(state.tische[k]); if (a) return { id: `${k}/${a.id}`, delay: a.delay }; } return null;
    },
    legal(state, seat) { if (!wide(state)) return duell.legal(state, seat); const x = locate(state, seat); return x ? translate(duell.legal(x.sub, x.me), state, x.k) : []; },
    tempting(state, seat) { if (!wide(state)) return duell.tempting(state, seat); const x = locate(state, seat); return x ? duell.tempting(x.sub, x.me) : []; },
    apply(state, seat, actionId, ctx) {
      if (!wide(state)) { duell.apply(state, seat, actionId, ctx); return; }
      const [k, id] = seat === null ? [Number(actionId[0]), actionId.slice(2)] : [locate(state, seat).k, into(actionId)]; const sitze = state.sitze[k];
      duell.apply(state.tische[k], seat === null ? null : sitze.indexOf(seat), id, { ...ctx, emit: (e) => ctx.emit({ ...swap(e, sitze, 0), ...(e.seat === undefined ? {} : { seat: sitze[e.seat] }) }) });
    },
    explain(state, seat, actionId) { if (!wide(state)) return duell.explain(state, seat, actionId); const x = locate(state, seat); return duell.explain(x.sub, x.me, into(actionId)); },
    view(state, seat) { return addScore(state, wide(state) ? viewWide(state, seat) : duell.view(state, seat), seat); },

    result(state) {
      const o = opt(state); const n = count(state); const list = (state.tische || [state]).map((x) => duell.tally(x)); if (list.some((t) => !t)) return null;
      const at = (k, x) => (wide(state) ? translate(x, state, k) : x); const holly = o.hollywood; const keep = holly || !!o.boxen;
      const empty = { points: Array(n).fill(0), winners: [], aside: Array.from({ length: n }, (_, i) => i), lines: [], nextDealer: wide(state) ? state.geber : state.dealer, ...(holly && state.goal ? { matchOver: false } : {}) };
      const noone = { de: 'Liegen nur noch zwei Karten im Stapel, ist die Runde vorbei. Es wird neu gegeben, und niemand bekommt Punkte.', en: 'Once only two cards are left in the stock, the round is over. The cards are dealt again, and nobody scores.' };
      if (list.every((t) => t.winner === null)) return { ...empty, title: list[0].title, notes: [noone] };

      let win; let total; let boxes; let lines; let title; let notes = [];
      if (n === 4) {
        const net = [0, 0]; list.forEach((t, k) => { if (t.winner !== null) net[state.sitze[k][t.winner] % 2] += t.total; }); win = net[0] >= net[1] ? 0 : 1; total = Math.abs(net[0] - net[1]); boxes = 1;
        lines = list.map((t, k) => ({ label: at(k, t.winner === null ? { de: '{s0} und {s1}: kein Sieger', en: '{s0} and {s1}: no winner' } : t.title), value: t.winner === null ? '0' : at(k, { de: `+${t.total} {s${t.winner}}`, en: `+${t.total} {s${t.winner}}` }) }));
        if (!total) return { ...empty, title: { de: 'Beide Paare haben gleich viel geholt', en: 'Both pairs scored the same' }, lines, notes: [], nextDealer: undefined };
        lines.push({ label: { de: 'Unterschied der Paare', en: 'Difference between the pairs' }, value: String(total) }); title = { de: `Die Runde geht an ${both(state, win, 'de')}`, en: `The round goes to ${both(state, win, 'en')}` };
      } else { const [t] = list; win = wide(state) ? state.sitze[0][t.winner] : t.winner; ({ total } = t); boxes = t.kasten; lines = at(0, t.lines); title = at(0, t.title); notes = at(0, t.notes); }

      const { gain, lines: more, ended, book: next } = book(state, win, total, boxes); const points = Array.from({ length: n }, (_, i) => gain[sideOf(state, i)]); const winners = seatsOf(state, win);
      const duel = n === 2 ? list[0] : null; const old = state.sum && n === 2 && !holly ? state.sum : null; const close = (state.tische?.[0] || state).knock;
      const feats = n < 4 ? [list[0].under && 'unter', list[0].gin && 'gin', duel && state.goal >= 100 && !!old && old[win] + total >= state.goal && old[1 - win] === 0 && 'zunull', list[0].total >= 40 && 'vierzig', close && close.seat === list[0].winner && !close.gin && close.left[close.seat] < 3 && 'fast'].filter(Boolean) : [];   // besondere Erfolge (paket.json, feats)
      if (more.length && (holly || ended)) lines.push({ label: { de: 'Diese Runde', en: 'This round' }, value: String(total) }); lines.push(...more);
      if (holly) { const all = Array.from({ length: sides(state) }, (_, i) => i); for (const { c, zu, text } of standing(state, next, all)) lines.push({ label: { de: `Partie ${c + 1}${zu ? ' (fertig)' : ''}`, en: `Game ${c + 1}${zu ? ' (over)' : ''}` }, value: text }); notes = [...notes, { de: `Reihenfolge der Zahlen: ${all.map((i) => both(state, i, 'de')).join(', ')}.`, en: `Order of the numbers: ${all.map((i) => both(state, i, 'en')).join(', ')}.` }, { de: 'Der erste Sieg zählt nur in Partie 1, der zweite in 1 und 2, jeder weitere in allen.', en: 'Your first win only counts in game 1, the second in 1 and 2, all others in every game.' }]; }
      // Zu zweit wird abwechselnd gegeben, zu dritt setzt aus, wer verloren hat
      const loser = n === 4 ? seatsOf(state, 1 - win)[0] : wide(state) ? state.sitze[0].find((s) => s !== win) : 1 - win; const nextDealer = o.geber === 'gewinner' ? winners[0] : o.geber === 'verlierer' || n === 3 ? loser : undefined;
      return {
        points, winners, ...(n === 3 ? { aside: [state.pause] } : {}), lines, total: String(gain[win]), totalSeat: winners[0], ...(feats.length ? { feats: Array.from({ length: n }, (_, s) => (s === win ? feats : [])) } : {}), title, notes,
        ...(nextDealer === undefined ? {} : { nextDealer }), ...(keep ? { carry: next } : {}), ...(ended ? { matchOver: true } : holly && state.goal ? { matchOver: false } : {}),
      };
    },

    determinize(state, seat, rng) {
      if (!wide(state)) return duell.determinize(state, seat, rng);
      const s = clone(state); s.tische = s.tische.map((x, k) => duell.determinize(x, s.sitze[k].indexOf(seat), rng)); return s;
    },
  };
};
