/*
 * Gin Rommé für zwei. Alles spielt sich in der Hand ab: ziehen, abwerfen, im richtigen Moment klopfen.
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
  const pos = (c) => RANKS.indexOf(rank(c)); const worth = (c) => Math.min(10, pos(c) + 1);
  const GIN = 25; const BIG = 31; const UNDER = 25;

  /* ------------------------------------------------------------ Beste Aufteilung */
  /* Eine Hand ist je Farbe ein Muster aus 13 Bits. RUN[muster] ist der größte Wert, den Reihen darin abdecken. */
  const RUN = new Uint8Array(8192); const VALUE = new Uint8Array(8192);
  for (let m = 1; m < 8192; m++) {
    const low = 31 - Math.clz32(m & -m); VALUE[m] = VALUE[m & (m - 1)] + Math.min(10, low + 1);
    let best = RUN[m & (m - 1)]; let run = 1 << low; let value = Math.min(10, low + 1);
    for (let k = low + 1; k < 13 && m & (1 << k); k++) { run |= 1 << k; value += Math.min(10, k + 1); if (k - low >= 2) best = Math.max(best, value + RUN[m & ~run]); }
    RUN[m] = best;
  }
  const masks = (cards) => { const m = [0, 0, 0, 0]; for (const c of cards) m[SUITS.indexOf(suit(c))] |= 1 << pos(c); return m; };
  /** Größter Wert, den Sätze und Reihen zusammen abdecken. Sätze ab Wert r werden durchprobiert. */
  function cover(a, b, c, d, r = 0) {
    let best = RUN[a] + RUN[b] + RUN[c] + RUN[d];
    for (; r < 13; r++) {
      const x = 1 << r; const n = (a >> r & 1) + (b >> r & 1) + (c >> r & 1) + (d >> r & 1); if (n < 3) continue; const v = Math.min(10, r + 1);
      best = Math.max(best, v * n + cover(a & ~x, b & ~x, c & ~x, d & ~x, r + 1));
      if (n === 4) best = Math.max(best, 3 * v + Math.max(cover(a, b & ~x, c & ~x, d & ~x, r + 1), cover(a & ~x, b, c & ~x, d & ~x, r + 1), cover(a & ~x, b & ~x, c, d & ~x, r + 1), cover(a & ~x, b & ~x, c & ~x, d, r + 1)));
    }
    return best;
  }
  /** Übrige Punkte einer Hand (je Farbe ein Muster). */
  const left = (a, b, c, d) => VALUE[a] + VALUE[b] + VALUE[c] + VALUE[d] - cover(a, b, c, d);
  const leftOf = (cards) => left(...masks(cards));

  const sum = (cards) => kit.sum(cards, worth);
  const isRun = (m) => suit(m[0]) === suit(m[1]);
  /** Alle möglichen Kombinationen in einer Hand. */
  function combos(cards) {
    const out = []; const have = new Set(cards.map((c) => c.slice(0, 2)));
    for (const r of RANKS) { const s = [...SUITS].filter((x) => have.has(x + r)).map((x) => `${x}${r}.0`); if (s.length > 2) out.push(s); if (s.length === 4) for (const c of s) out.push(s.filter((x) => x !== c)); }
    for (const x of SUITS) for (let i = 0; i < 13; i++) for (let k = i; k < 13 && have.has(x + RANKS[k]); k++) if (k - i > 1) out.push([...RANKS.slice(i, k + 1)].map((r) => `${x}${r}.0`));
    return out;
  }
  /** Aufteilung mit den wenigsten übrigen Punkten. Bei Gleichstand die, an die man am wenigsten anlegen kann. */
  function arrange(cards) {
    const all = combos(cards); let best = null; const goal = leftOf(cards);
    const slots = (melds) => kit.sum(melds, (m) => (isRun(m) ? (pos(m[0]) > 0) + (pos(m.at(-1)) < 12) : 4 - m.length));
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
      if (!isRun(m)) { const c = [...SUITS].map((s) => `${s}${rank(m[0])}.0`).find((x) => !m.includes(x)); return c && has.has(c) ? [{ i, chain: [c] }] : []; }
      const chain = (from, by) => { const out = []; for (let p = from + by; p >= 0 && p < 13 && has.has(`${suit(m[0])}${RANKS[p]}.0`); p += by) out.push(`${suit(m[0])}${RANKS[p]}.0`); return out; };
      return [{ i, chain: chain(pos(m[0]), -1) }, { i, chain: chain(pos(m.at(-1)), 1) }].filter((x) => x.chain.length);
    });
    const walk = (k, laid) => {
      if (k === spots.length) { const used = laid.map((x) => x.card); const n = leftOf(cards.filter((c) => !used.includes(c))); if (n < best.left) best = { laid: laid.slice(), left: n }; return; }
      const { i, chain } = spots[k]; for (let n = 0; n <= chain.length; n++) { if (n && laid.some((x) => x.card === chain[n - 1])) break; walk(k + 1, [...laid, ...chain.slice(0, n).map((card) => ({ i, card }))]); }
    };
    walk(0, []); return best;
  }

  /* ------------------------------------------------------------ Ablauf */
  const top = (state) => state.pile.at(-1);
  const name = (id) => kit.cardName(id);
  /** Beste Ablage zum Klopfen: die mit den wenigsten übrigen Punkten. null, wenn zu viel übrig bleibt. */
  function knockWith(state, seat) {
    const hand = state.hands[seat]; let best = null;
    for (const c of hand) { if (c === state.taken) continue; const n = leftOf(hand.filter((x) => x !== c)); if (n <= state.limit && (!best || n < best.left || (n === best.left && worth(c) > worth(best.card)))) best = { card: c, left: n }; }
    return best;
  }
  function drop(state, seat, card) { state.hands[seat] = state.hands[seat].filter((c) => c !== card); state.known[seat] = state.known[seat].filter((c) => c !== card); state.pile.push(card); state.taken = null; state.fresh = null; }
  function takeTop(state, seat) { const card = state.pile.pop(); state.hands[seat].push(card); state.known[seat].push(card); state.taken = card; state.fresh = card; state.phase = 'abwerfen'; state.turn = seat; }

  function openHand(state, seat, big) {
    const a = arrange(state.hands[seat]); state.knock = { seat, gin: a.left === 0, big, melds: a.melds, rest: a.rest, laid: [], left: [0, 0] }; state.knock.left[seat] = a.left;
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
    const { phase } = state; const hand = state.hands[seat];
    if (phase === 'angebot' || phase === 'ziehen') {
      if (state.first) return null;
      const c = top(state); if (leftOf([...hand, c]) < leftOf(hand)) return { de: `${name(c).de} ergänzt eine Kombination. Dein Gegner sieht aber, was du nimmst.`, en: `The ${name(c).en} completes a combination. But your opponent sees what you take.` };
      return { de: 'Satz: drei oder vier gleiche Werte. Reihe: mindestens drei in Folge, eine Farbe.', en: 'Set: three or four of one rank. Run: at least three in a row of one suit.' };
    }
    if (phase !== 'abwerfen') return null;
    const k = knockWith(state, seat);
    if (leftOf(hand) === 0) return { de: 'Sogar alle elf Karten passen: Big Gin bringt 31 Punkte extra.', en: 'All eleven cards fit: big gin is worth 31 extra points.' };
    if (k?.left === 0) return { de: 'Alles passt zusammen. Gin bringt 25 Punkte extra, und dein Gegner darf nichts anlegen.', en: 'Everything fits. Gin is worth 25 extra points, and your opponent may not add any cards.' };
    if (k) return { de: 'Du darfst klopfen. Hat dein Gegner aber gleich viel oder weniger übrig, bekommt er die Punkte.', en: 'You may knock. But if your opponent has the same or less left over, they get the points.' };
    if (!state.limit) return { de: 'Diesmal darf nur klopfen, wer Gin hat, also gar nichts übrig behält.', en: 'This time you may only knock with gin, that is with nothing left over.' };
    return state.limit < 10 ? { de: `Klopfen darfst du diesmal erst mit höchstens ${state.limit} übrigen Punkten.`, en: `This time you may only knock with ${state.limit} points or less left over.` } : { de: 'Klopfen darfst du mit höchstens 10 übrigen Punkten. Bilder zählen 10, wirf sie früh ab.', en: 'You may knock with 10 points or less left over. Court cards count 10, so discard them early.' };
  }

  /** Hand zeigen: Kombinationen zuerst, danach das Übrige nach Farbe. */
  function row(state, seat) {
    const { melds, rest } = arrange(state.hands[seat]); const bySuit = (a, b) => SUITS.indexOf(suit(a)) - SUITS.indexOf(suit(b)) || pos(a) - pos(b);
    return [...melds.flatMap((m, i) => m.map((c) => ({ c, set: i + 1 }))), ...rest.slice().sort((a, b) => (a === state.fresh) - (b === state.fresh) || bySuit(a, b)).map((c) => ({ c }))];
  }

  return {
    /* Für ai.js */
    left, leftOf, layOff, arrange, knockWith, combos, GIN, UNDER,

    setup(ctx) {
      const cards = kit.shuffle(kit.buildDeck(ctx.manifest.deck), ctx.rng); const first = 1 - ctx.dealer; const hands = [[], []];
      for (let i = 0; i < 20; i++) hands[(first + i) % 2].push(cards.pop());
      const up = cards.pop(); const okla = ctx.options.oklahoma; ctx.emit({ type: 'deal' });
      return {
        phase: 'angebot', hands, stock: cards, pile: [up], turn: first, passed: 0, first: false, dealer: ctx.dealer, known: [[], []], taken: null, fresh: null, refused: [[], []],
        sum: ctx.totals, goal: ctx.goal, limit: !okla ? 10 : rank(up) === 'A' ? 0 : worth(up), double: okla && suit(up) === 'S', okla, up, knock: null, draws: 0,
      };
    },

    turn: (state) => state.turn,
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
      if (leftOf(hand) === 0) { list.push({ id: 'gross', label: { de: 'Big Gin!', en: 'Big gin!' }, tone: 'gold' }); return list; }
      const k = knockWith(state, seat); if (k) list.push(k.left ? { id: 'klopfen', label: { de: `Klopfen mit ${k.left}`, en: `Knock with ${k.left}` }, tone: 'gold' } : { id: 'klopfen', label: { de: 'Gin!', en: 'Gin!' }, tone: 'gold' });
      return list;
    },

    /** Ohne Spielhilfe steht „Klopfen“ immer da, auch wenn zu viel übrig ist. */
    tempting(state, seat) {
      if (seat !== state.turn || state.phase !== 'abwerfen' || knockWith(state, seat) || leftOf(state.hands[seat]) === 0) return [];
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
      const k = state.knock; const other = 1 - k.seat;
      if (verb === 'anlegen') {
        const best = layOff(state.hands[other], k.melds); k.laid = best.laid; k.left[other] = best.left; state.phase = 'anlegen'; state.fresh = null;
        for (const { i, card: c } of best.laid) { k.melds[i].push(c); if (suit(k.melds[i][0]) === suit(k.melds[i][1])) k.melds[i].sort((a, b) => pos(a) - pos(b)); }
        state.hands[other] = state.hands[other].filter((c) => !best.laid.some((x) => x.card === c)); return;
      }
      if (k.gin) k.left[other] = leftOf(state.hands[other]);
      state.phase = 'ende';
    },

    explain(state, seat, actionId) {
      const [verb, card] = actionId.split(':'); const hand = state.hands[seat];
      if (verb === 'gross') return { de: 'alle elf Karten passen, das bringt 31 Punkte extra', en: 'all eleven cards fit, which is worth 31 extra points' };
      if (verb === 'klopfen') { const k = knockWith(state, seat); return k.left ? { de: 'dein Gegner hat wahrscheinlich mehr übrig', en: 'your opponent probably has more left over' } : { de: 'alles passt zusammen', en: 'everything fits' }; }
      if (verb === 'nehmen' || verb === 'ablage') return arrange([...hand, top(state)]).melds.some((m) => m.includes(top(state))) ? { de: 'sie ergänzt eine Kombination', en: 'it completes a combination' } : { de: 'sie senkt deine übrigen Punkte', en: 'it lowers your leftover points' };
      if (verb === 'passen' || verb === 'stapel') return state.first ? { de: 'die offene Karte wollte niemand', en: 'nobody wanted the open card' } : { de: 'die offene Karte hilft dir nicht', en: 'the open card does not help you' };
      if (knockWith(state, seat)) return { de: 'warte mit dem Klopfen, die Chance auf Gin oder weniger Rest ist mehr wert', en: 'wait with knocking, the chance of gin or a smaller rest is worth more' };
      const near = hand.some((c) => c !== card && (rank(c) === rank(card) || (suit(c) === suit(card) && Math.abs(pos(c) - pos(card)) < 3)));
      return !near ? { de: 'die passt zu keiner anderen Karte', en: 'it goes with none of your other cards' } : worth(card) >= 8 ? { de: 'hohe Karten kosten am meisten, wenn etwas übrig bleibt', en: 'high cards cost most if they are left over' } : { de: 'die anderen Karten haben bessere Aussichten', en: 'the other cards have better prospects' };
    },

    view(state, seat) {
      const { phase, knock } = state; const shown = !!knock; const over = phase === 'ende'; const mine = seat === state.turn; const me = seat >= 0 ? state.hands[seat] : null;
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
      if (me && !shown && !over) facts.push({ label: { de: 'Übrig', en: 'Left over' }, value: String(me.length > 10 ? Math.min(...me.filter((c) => c !== state.taken).map((c) => leftOf(me.filter((x) => x !== c)))) : leftOf(me)) });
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

    result(state) {
      if (state.phase !== 'ende') return null;
      const k = state.knock;
      if (!k) return { points: [0, 0], winners: [], aside: [0, 1], title: { de: 'Niemand hat geklopft', en: 'Nobody knocked' }, lines: [], notes: [{ de: 'Liegen nur noch zwei Karten im Stapel, ist die Runde vorbei. Es wird neu gegeben, und niemand bekommt Punkte.', en: 'Once only two cards are left in the stock, the round is over. The cards are dealt again, and nobody scores.' }], nextDealer: state.dealer };
      const { seat } = k; const other = 1 - seat; const diff = k.left[other] - k.left[seat]; const under = !k.gin && diff <= 0; const winner = under ? other : seat;
      const bonus = k.big ? BIG : k.gin ? GIN : under ? UNDER : 0; const total = (Math.abs(diff) + bonus) * (state.double ? 2 : 1); const points = [0, 0]; points[winner] = total;
      const lines = [seat, other].map((s) => ({ label: `{s${s}}`, value: { de: `${k.left[s]} übrig`, en: `${k.left[s]} left over` } }));
      lines.push({ label: { de: 'Unterschied', en: 'Difference' }, value: String(Math.abs(diff)) });
      if (bonus) lines.push({ label: k.big ? { de: 'Big Gin', en: 'Big gin' } : k.gin ? { de: 'Gin', en: 'Gin' } : { de: 'Unterboten', en: 'Undercut' }, value: `+${bonus}` });
      const feats = [under && 'unter', k.gin && 'gin', state.goal >= 100 && !!state.sum && state.sum[winner] + total >= state.goal && state.sum[1 - winner] === 0 && 'zunull'].filter(Boolean);   // besondere Erfolge (paket.json, feats)
      if (state.double) lines.push({ label: { de: 'Pik lag offen', en: 'A spade was turned up' }, value: '× 2' });
      return {
        points, winners: [winner], lines, total: String(total), totalSeat: winner, ...(feats.length ? { feats: [0, 1].map((s) => (s === winner ? feats : [])) } : {}),
        title: k.gin ? { de: `${k.big ? 'Big Gin' : 'Gin'}: {s${seat}}`, en: `${k.big ? 'Big gin' : 'Gin'}: {s${seat}}` } : under ? { de: `Unterboten: {s${1 - seat}}`, en: `Undercut by {s${1 - seat}}` } : { de: `Geklopft: {s${seat}}`, en: `Knocked: {s${seat}}` },
        notes: under ? [{ de: 'Hat der andere gleich viel oder weniger übrig als der Klopfer, bekommt er den Unterschied und 25 Punkte dazu.', en: 'If the other player has the same or less left over than the knocker, they score the difference plus 25 points.' }] : [],
      };
    },

    /** Fremde Hand und Stapel neu mischen. Aufgenommene Karten kennt jeder. */
    determinize(state, seat, rng) {
      const s = clone(state); if (s.knock || s.phase === 'ende' || seat < 0) return s;
      const o = 1 - seat; const keep = s.hands[o].filter((c) => s.known[o].includes(c)); const cards = kit.shuffle([...s.hands[o].filter((c) => !keep.includes(c)), ...s.stock], rng);
      const fresh = s.fresh && s.turn === o; s.hands[o] = [...keep, ...cards.splice(0, s.hands[o].length - keep.length)]; s.stock = cards; if (fresh && !s.taken) s.fresh = s.hands[o].at(-1);
      return s;
    },
  };
};
