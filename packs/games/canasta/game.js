/*
 * Canasta, klassische Fassung mit 108 Karten: zu viert in zwei Teams, zu zweit und zu dritt jeder für sich.
 *
 * state.phase:  ziehen → vom Stapel ziehen oder das Paket (den ganzen Ablagestapel) nehmen
 *               spielen → auslegen, anlegen, abwerfen
 *               ende
 * state.melds[team][wert] = Karten dieser Auslage. Je Team und Wert gibt es genau eine, W sind lauter Joker und Zweien.
 * state.reds[team]: rote Dreien. state.known[sitz]: Karten, die alle kennen, weil sie im Paket lagen.
 *
 * lay() ist das Herzstück: Es sagt, ob eine Auswahl ausliegen darf und welche Karte wohin gehört.
 */
export default (kit) => {
  const { show, hide } = kit;
  const RANKS = 'AKQJT987654';                                      // so liegen die Auslagen nebeneinander
  const BRAKE = 1500;                                              // Notbremse: so viele Schritte hat keine echte Runde
  const HAND = '3456789TJQKA2X';                                   // so liegt die Hand
  const isJoker = (c) => c[0] === 'X'; const isWild = (c) => c[0] === 'X' || c[1] === '2'; const isRed = (c) => c[1] === '3' && (c[0] === 'H' || c[0] === 'D'); const isBlack = (c) => c[1] === '3' && !isRed(c);
  const rankOf = (c) => (isWild(c) ? 'W' : c[1]);
  const VALUE = { X: 50, 2: 20, A: 20, K: 10, Q: 10, J: 10, T: 10, 9: 10, 8: 10, 7: 5, 6: 5, 5: 5, 4: 5, 3: 5 };
  const value = (c) => VALUE[isJoker(c) ? 'X' : c[1]]; const worth = (cards) => kit.sum(cards, value);
  const NAME = {
    4: ['Vieren', 'fours'], 5: ['Fünfen', 'fives'], 6: ['Sechsen', 'sixes'], 7: ['Siebenen', 'sevens'], 8: ['Achten', 'eights'], 9: ['Neunen', 'nines'], T: ['Zehnen', 'tens'],
    J: ['Buben', 'jacks'], Q: ['Damen', 'queens'], K: ['Könige', 'kings'], A: ['Asse', 'aces'], 3: ['schwarze Dreien', 'black threes'], W: ['Joker', 'wild cards'],
  };
  const dative = (name) => (name.endsWith('n') ? name : `${name}n`);          // „zu den Assen“, „zu den Buben“
  const s = (i) => `{s${i}}`;
  const order = (c) => HAND.indexOf(isJoker(c) ? 'X' : c[1]) * 8 + 'CSHD'.indexOf(c[0]);
  const sorted = (hand) => hand.slice().sort((a, b) => order(a) - order(b) || (a < b ? -1 : 1));
  const drop = (list, cards) => list.filter((c) => !cards.includes(c));
  const wilds = (cards) => cards.filter(isWild).length;
  const top = (state) => state.pile.at(-1);

  const done = (melds) => Object.keys(melds).filter((r) => melds[r].length >= 7);
  const opened = (state, t) => Object.keys(state.melds[t]).length > 0;
  /** Punkte, die die erste Auslage eines Teams braucht. */
  const need = (state, t) => (opened(state, t) ? 0 : state.sum[t] < 0 ? 15 : state.sum[t] < 1500 ? 50 : state.sum[t] < 3000 ? 90 : 120);
  const mates = (state, t) => state.team.map((x, i) => (x === t ? i : -1)).filter((i) => i >= 0);

  /* ------------------------------------------------------------ Auslegen */
  /**
   * Darf seat diese Handkarten zusammen auslegen? Gleiche Werte kommen zusammen, Joker und Zweien füllen auf.
   * to: Auslage, zu der Joker sollen (sonst dahin, wo sie gebraucht werden). extra: Karten, die nicht aus der Hand kommen (Paket).
   * Liefert { ok, melds, points, rest, out } oder { why }.
   */
  function lay(state, seat, cards, { to = null, extra = [], more = 0 } = {}) {
    const t = state.team[seat]; const own = state.melds[t]; const all = [...extra, ...cards]; const groups = {}; const wild = [];
    for (const c of all) if (isWild(c)) wild.push(c); else (groups[c[1]] ||= []).push(c);
    const next = { ...own }; const real = Object.keys(groups);
    const rest = state.hands[seat].length - cards.length + more;
    for (const r of real) next[r] = [...(own[r] || []), ...groups[r]];
    const full = (r) => wilds(next[r]) >= 3; const free = wild.slice().sort((a, b) => value(a) - value(b));
    const give = (r) => { next[r] = [free.shift(), ...next[r]]; };
    if (to && to !== 'W') { if (!next[to] || to === '3') return no('Dahin passen keine Joker', 'No wild cards there'); while (free.length) { if (full(to)) return no('Höchstens drei Joker oder Zweien je Reihe', 'At most three wild cards in a meld'); give(to); } }
    for (const r of real) if (r !== '3' && next[r].length < 3) { if (next[r].length === 2 && free.length) give(r); else return no('Für eine neue Reihe brauchst du drei Karten', 'A new meld needs three cards'); }
    if (free.length && !real.length && !to) {
      if (state.rules.joker && (own.W || free.length >= 3) && (own.W || []).length + free.length <= 7) next.W = [...(own.W || []), ...free.splice(0)];
      else { const fits = Object.keys(own).filter((r) => r !== 'W' && r !== '3' && wilds(own[r]) + free.length <= 3); if (fits.length !== 1) return no(fits.length ? 'Tipp die Reihe an, zu der sie sollen' : 'Dafür ist nirgends Platz', fits.length ? 'Tap the meld they should join' : 'There is no room for them'); while (free.length) give(fits[0]); }
    }
    if (free.length && to === 'W') { if (!state.rules.joker || (own.W || []).length + free.length > 7) return no('Das geht nicht', 'Not possible'); next.W = [...(own.W || []), ...free.splice(0)]; }
    while (free.length) { const r = real.filter((x) => x !== '3' && !full(x)).sort((a, b) => (next[b].length === 6) - (next[a].length === 6) || (next[b].length < 7) - (next[a].length < 7) || next[b].length - next[a].length)[0]; if (!r) return no('Höchstens drei Joker oder Zweien je Reihe', 'At most three wild cards in a meld'); give(r); }
    const points = worth(all); const may = done(next).length >= state.rules.goals; const ends = may && rest <= 1;
    if (groups[3] && (!ends || next[3].length < 3)) return no('Schwarze Dreien nur beim Schlussmachen, mindestens drei', 'Black threes only when going out, three at least');
    const min = need(state, t); const hidden = ends && rest === 0 && !state.laid[seat];
    if (points < min && !hidden) return no(`Erst ${min} Punkte, das sind ${points}`, `You need ${min} points, this is ${points}`);
    if (rest < 2 && !may) return state.rules.goals > done(next).length ? no('Zum Schlussmachen fehlt noch ein Canasta, behalte zwei Karten', 'You need a canasta to go out, so keep two cards') : no('Behalte zwei Karten', 'Keep two cards');
    return { ok: true, melds: next, points, rest, touched: [...new Set([...real, ...Object.keys(next).filter((r) => next[r] !== own[r])])] };
  }
  const no = (de, en) => ({ ok: false, why: { de, en } });

  /**
   * Sucht eine Auslage, die mindestens min Punkte bringt, möglichst ohne Joker und mit wenig Karten.
   * base: Karten, die in jedem Fall dabei sind (beim Griff zum Paket). Liefert die Handkarten oder null.
   */
  function opening(hand, min, base = []) {
    const sets = {}; for (const c of hand) if (!isWild(c) && !isBlack(c)) (sets[c[1]] ||= []).push(c);
    const spare = hand.filter(isWild).sort((a, b) => value(a) - value(b)); const fixed = worth(base); const key = base[0]?.[1];
    for (let w = 0; w <= Math.min(spare.length, 4); w++) for (const big of w ? [false, true] : [false]) {
      const use = (big ? spare.slice().reverse() : spare).slice(0, w); let points = fixed + worth(use); const take = []; let open = 0; let room = key ? 3 : 0;
      const groups = Object.keys(sets).filter((r) => r !== key).map((r) => ({ r, n: sets[r].length, v: worth(sets[r]) })); const whole = groups.filter((g) => g.n >= 3).sort((a, b) => b.v - a.v); const pairs = groups.filter((g) => g.n === 2).sort((a, b) => b.v - a.v);
      if (key && sets[key]) { take.push(...sets[key]); points += worth(sets[key]); }
      for (const g of whole) if (points < min || w > room) { take.push(...sets[g.r]); points += g.v; room += 3; }
      for (const g of pairs) if (open < w && (points < min || w - open > room)) { take.push(...sets[g.r]); points += g.v; open += 1; room += 2; }
      if (points < min || w - open > room || (!take.length && !base.length)) continue;
      for (const g of [...pairs, ...whole].reverse()) if (sets[g.r][0] && take.includes(sets[g.r][0]) && points - g.v >= min && w - open + (g.n > 2 ? 0 : 1) <= room - (g.n > 2 ? 3 : 2) && (base.length || take.length > g.n)) { points -= g.v; room -= g.n > 2 ? 3 : 2; if (g.n < 3) open -= 1; for (const c of sets[g.r]) take.splice(take.indexOf(c), 1); }
      return [...take, ...use];
    }
    return null;
  }

  /** Was passiert, wenn seat das Paket nimmt? { cards, plan } oder null, wenn es nicht geht. */
  function pickup(state, seat) {
    const card = top(state); if (!card || isWild(card) || isBlack(card) || isRed(card)) return null;
    const t = state.team[seat]; const own = state.melds[t]; const r = card[1]; const hand = state.hands[seat]; const same = hand.filter((c) => rankOf(c) === r); const more = state.pile.length - 1;
    const ice = frozen(state, seat); const attempt = (cards) => { const plan = lay(state, seat, cards, { extra: [card], more }); return plan.ok ? { cards, plan } : null; };
    if (own[r] && !ice && !(state.rules.fertig && own[r].length >= 7)) { const x = attempt([]); if (x) return x; }
    if (state.rules.fertig && own[r]?.length >= 7) return null;
    if (same.length >= 2) {
      const pair = same.slice(0, 2); const min = need(state, t); if (!min) return attempt(pair);
      if (worth([card, ...pair]) >= min) return attempt(pair);
      const others = opening(drop(hand, same), min, [card, ...same]); const x = others && attempt([...same, ...others]); if (x) return x;
      return null;
    }
    if (!ice && same.length === 1 && !own[r]) { const w = hand.filter(isWild).sort((a, b) => value(a) - value(b))[0]; if (w) return attempt([same[0], w]); }
    return null;
  }
  /** Gefroren heißt: nur mit zwei passenden Karten aus der Hand. Vor der ersten Auslage gilt das immer. */
  const frozen = (state, seat) => state.rules.gefroren || state.pile.some((c) => isWild(c) || isRed(c)) || (seat >= 0 && !opened(state, state.team[seat]));

  /** Was könnte man jetzt ohne Joker auslegen? Vor der ersten Auslage: das Nötigste, notfalls mit Jokern. */
  function ready(state, seat) {
    const hand = state.hands[seat]; const t = state.team[seat]; const min = need(state, t); const own = state.melds[t];
    if (min) { const cards = opening(hand, min); return cards && lay(state, seat, cards).ok ? cards : whole(state, seat); }
    const sets = {}; for (const c of hand) if (!isWild(c) && !isBlack(c)) (sets[c[1]] ||= []).push(c);
    let cards = Object.keys(sets).filter((r) => own[r] || sets[r].length >= 3).flatMap((r) => sets[r]); const all = whole(state, seat); if (all) return all;
    while (cards.length && !lay(state, seat, cards).ok) { const r = cards.at(-1)[1]; const last = cards.filter((c) => c[1] === r); cards = own[r] ? cards.slice(0, -1) : drop(cards, last); }
    return cards.length ? cards : null;
  }
  /** Lässt sich die ganze Hand (bis auf höchstens eine Karte) auslegen und damit Schluss machen? */
  function whole(state, seat) {
    const hand = state.hands[seat]; if (hand.length > 14) return null;
    for (const left of [null, ...sorted(hand)]) { const cards = left ? drop(hand, [left]) : hand; if (!cards.length) continue; const x = lay(state, seat, cards); if (x.ok && x.rest <= 1 && done(x.melds).length >= state.rules.goals) return cards; }
    return null;
  }

  /** Karte antippen. Passt eine andere Karte nicht zu den bisher gewählten, beginnt eine neue Auswahl. Was schon ausliegen könnte und Joker bleiben gewählt. */
  function tap(state, seat, card, keep) {
    const { pick } = state; if (pick.includes(card)) { state.pick = drop(pick, [card]); return; } if (keep || isWild(card)) { state.pick = [...pick, card]; return; }
    const own = state.melds[state.team[seat]]; const wild = pick.some(isWild); const size = {}; for (const c of pick) if (!isWild(c)) size[c[1]] = (size[c[1]] || 0) + 1;
    state.pick = [...pick.filter((c) => isWild(c) || c[1] === card[1] || own[c[1]] || size[c[1]] >= 3 || (wild && size[c[1]] === 2)), card];
  }

  /* ------------------------------------------------------------ Ablauf */
  function finish(state, seat, ctx) {
    state.phase = 'ende'; state.pick = []; state.winner = seat; if (seat === null) return;
    state.hidden = !state.laid[seat]; ctx.emit({ type: 'say', sound: 'done', seat, text: state.hidden ? { de: 'Verdeckt fertig!', en: 'Out in one go!' } : { de: 'Fertig!', en: 'Out!' } });
  }
  function follow(state, ctx) {
    state.laid = state.laid.map((x, i) => x || (i === state.turn && state.busy)); state.busy = false; state.turn = (state.turn + 1) % state.hands.length; state.phase = 'ziehen'; state.pick = []; state.neu = []; state.turns += 1;
    if (!state.stock.length && !pickup(state, state.turn)) { state.dry = true; finish(state, null, ctx); }
  }
  /** Zieht Karten. Rote Dreien liegen sofort aus und werden ersetzt. */
  function draw(state, seat, n, ctx) {
    while (n > 0 && state.stock.length) {
      const c = state.stock.pop(); if (isRed(c)) { state.reds[state.team[seat]].push(c); ctx.emit({ type: 'bonus', seat, sound: 'coin', text: { de: 'Rote Drei', en: 'Red three' } }); continue; }
      state.hands[seat].push(c); state.neu.push(c); n -= 1;
    }
    return n;
  }
  function spread(state, seat, plan, cards, ctx) {
    const t = state.team[seat]; const before = done(state.melds[t]); const first = !opened(state, t); state.melds[t] = plan.melds; state.hands[seat] = drop(state.hands[seat], cards); state.known[seat] = drop(state.known[seat], cards); state.pick = []; state.busy = true;
    if (first) ctx.emit({ type: 'say', seat, sound: 'meld', text: { de: `Wir legen aus: ${plan.points}`, en: `Down with ${plan.points}` } });
    for (const r of done(plan.melds)) if (!before.includes(r)) ctx.emit({ type: 'bonus', seat, sound: 'big', text: { de: `Canasta! +${bonus(state, r, plan.melds[r])}`, en: `Canasta! +${bonus(state, r, plan.melds[r])}` } });
  }
  const bonus = (state, r, cards) => (r === 'W' ? state.rules.joker : wilds(cards) ? 300 : 500);

  /** Abrechnung eines Teams: Liste aus { label, value } und die Summe. */
  function account(state, t) {
    const out = []; const own = state.melds[t]; const add = (de, en, v) => { if (v) out.push({ de, en, v }); }; const list = done(own); const pure = list.filter((r) => r !== 'W' && !wilds(own[r])).length; const mixed = list.filter((r) => r !== 'W' && wilds(own[r])).length;
    add('ausgelegte Karten', 'cards laid out', worth(Object.values(own).flat()));
    add(pure === 1 ? 'ein echtes Canasta' : `${pure} echte Canastas`, pure === 1 ? 'one natural canasta' : `${pure} natural canastas`, pure * 500);
    add(mixed === 1 ? 'ein gemischtes Canasta' : `${mixed} gemischte Canastas`, mixed === 1 ? 'one mixed canasta' : `${mixed} mixed canastas`, mixed * 300);
    if (list.includes('W')) add('Joker-Canasta', 'wild canasta', state.rules.joker);
    const n = state.reds[t].length; const good = state.rules.dreien ? list.length > 0 : Object.keys(own).length > 0; add(n === 1 ? 'eine rote Drei' : n === 4 ? 'alle vier roten Dreien' : `${n} rote Dreien`, n === 1 ? 'one red three' : n === 4 ? 'all four red threes' : `${n} red threes`, (n === 4 ? 800 : n * 100) * (good ? 1 : -1));
    if (state.winner !== null && state.team[state.winner] === t) add(state.hidden ? 'verdeckt Schluss gemacht' : 'Schluss gemacht', state.hidden ? 'going out in one go' : 'going out', state.hidden ? 200 : 100);
    add('Karten auf der Hand', 'cards left in hand', -kit.sum(mates(state, t), (i) => worth(state.hands[i])));
    return { lines: out, sum: kit.sum(out, (x) => x.v) };
  }

  /* ------------------------------------------------------------- Ansicht */
  const names = (state, t) => mates(state, t).map(s);
  function prompt(state, seat) {
    const { phase, turn } = state; if (phase === 'ende') return { de: 'Runde beendet', en: 'Round over' };
    if (turn !== seat) return { de: `${s(turn)} ist dran`, en: `${s(turn)} to play` };
    if (phase === 'ziehen') { const x = pickup(state, seat); const n = state.rules.draw; if (!state.stock.length) return { de: 'Der Stapel ist leer: Paket nehmen oder Schluss', en: 'The stock is empty: take the pile or stop' }; return x ? { de: state.pile.length === 1 ? 'Zieh, oder nimm die offene Karte' : `Zieh, oder nimm das Paket mit ${state.pile.length} Karten`, en: `Draw, or take the pile of ${state.pile.length}` } : n > 1 ? { de: 'Zieh zwei Karten vom Stapel', en: 'Draw two cards from the stock' } : { de: 'Zieh eine Karte vom Stapel', en: 'Draw a card from the stock' }; }
    if (!state.pick.length) return { de: 'Leg aus oder wirf eine Karte ab', en: 'Lay cards down or discard one' };
    const x = lay(state, seat, state.pick); if (x.ok) return { de: `Auslegen bringt ${x.points} Punkte`, en: `Laying these down is worth ${x.points} points` };
    if (state.pick.length === 1 && isWild(state.pick[0]) && Object.keys(state.melds[state.team[seat]]).some((r) => lay(state, seat, state.pick, { to: r }).ok)) return { de: 'Tipp eine Reihe an, oder wirf ab und friere das Paket ein', en: 'Tap a meld, or discard to freeze the pile' };
    return state.pick.length === 1 && !(state.melds[state.team[seat]][rankOf(state.pick[0])]) ? { de: 'Diese Karte abwerfen?', en: 'Discard this card?' } : x.why;
  }
  function tip(state, seat) {
    const { phase, turn } = state; if (turn !== seat || phase === 'ende') return null; const t = state.team[seat]; const min = need(state, t);
    if (phase === 'ziehen') {
      const card = top(state); if (pickup(state, seat)) return state.pile.length > 3 ? { de: 'Das ganze Paket zu nehmen ist fast immer gut: Mehr Karten heißt mehr Canastas.', en: 'Taking the whole pile is almost always good: more cards mean more canastas.' } : { de: `Mit der offenen Karte legst du gleich aus. Vom Stapel bekommst du dafür ${state.rules.draw > 1 ? 'zwei neue Karten' : 'eine neue Karte'}.`, en: `The open card lets you lay down right away. The stock gives you ${state.rules.draw > 1 ? 'two new cards' : 'one new card'} instead.` };
      if (card && isBlack(card)) return { de: 'Eine schwarze Drei sperrt das Paket für dich.', en: 'A black three blocks the pile for you.' };
      if (card && isWild(card)) return { de: 'Auf Joker und Zweien darf niemand das Paket nehmen.', en: 'Nobody may take the pile when a wild card is on top.' };
      return frozen(state, seat) ? { de: min ? `Vor ${state.hands.length === 4 ? 'eurer' : 'deiner'} ersten Auslage brauchst du für das Paket zwei passende Karten auf der Hand.` : 'Das Paket ist gefroren: Du brauchst zwei passende Karten auf der Hand.', en: min ? 'Before your first meld you need two matching cards in hand to take the pile.' : 'The pile is frozen: you need two matching cards in hand.' } : { de: 'Für das Paket muss die oberste Karte zu euren Reihen oder zu deiner Hand passen.', en: 'To take the pile, its top card must fit your melds or your hand.' };
    }
    if (min) return { de: `Drei gleiche Karten sind eine Reihe. ${state.hands.length === 4 ? 'Eure' : 'Deine'} erste Auslage braucht zusammen ${min} Punkte.`, en: `Three of a kind make a meld. Your first one needs ${min} points in total.` };
    if (!done(state.melds[t]).length) return { de: 'Sieben gleiche sind ein Canasta. Joker und Zweien helfen, höchstens drei je Reihe.', en: 'Seven of a kind are a canasta. Wild cards help, at most three in each.' };
    return { de: 'Wirf ab, was die anderen nicht brauchen können. Eine schwarze Drei ist immer sicher.', en: 'Discard what the others cannot use. A black three is always safe.' };
  }

  return {
    /* Für ai.js */
    lay, opening, pickup, ready, whole, frozen, need, done, value, isWild, isRed, isBlack, isJoker, account,

    setup(ctx) {
      const n = ctx.players; const { schluss, ziehen, gefroren, fertig, joker, dreien } = ctx.options; const team = ctx.teams || Array.from({ length: n }, (_, i) => i); const teams = Math.max(...team) + 1;
      const stock = kit.shuffle(kit.buildDeck(ctx.manifest.deck), ctx.rng); const reds = Array.from({ length: teams }, () => []);
      const hands = Array.from({ length: n }, (_, i) => { const h = []; while (h.length < { 2: 15, 3: 13, 4: 11 }[n]) { const c = stock.pop(); if (isRed(c)) reds[team[i]].push(c); else h.push(c); } return sorted(h); });
      const pile = [stock.pop()]; while (isWild(pile.at(-1)) || isRed(pile.at(-1))) pile.push(stock.pop());
      ctx.emit({ type: 'deal' });
      return {
        phase: 'ziehen', turn: (ctx.dealer + 1) % n, hands, stock, pile, team, reds, melds: Array.from({ length: teams }, () => ({})), sum: Array.from({ length: teams }, (_, t) => ctx.totals?.[team.indexOf(t)] || 0),
        rules: { goals: schluss || (n === 2 ? 2 : 1), draw: ziehen || (n === 4 ? 1 : 2), gefroren, fertig, joker, dreien },
        pick: [], neu: [], known: hands.map(() => []), laid: hands.map(() => false), busy: false, winner: null, hidden: false, dry: false, turns: 0, steps: 0,
      };
    },

    turn: (state) => (state.phase === 'ende' ? null : state.turn),

    legal(state, seat) {
      if (state.phase === 'ende' || seat !== state.turn) return [];
      const t = state.team[seat]; const { pick } = state; const hand = state.hands[seat];
      const list = hand.map((card) => ({ id: `wahl:${card}`, card, selected: pick.includes(card) }));
      if (state.phase === 'ziehen') {
        if (state.stock.length) list.push({ id: 'stapel', card: '?stock0', label: state.rules.draw > 1 ? { de: 'Zwei Karten ziehen', en: 'Draw two cards' } : { de: 'Karte ziehen', en: 'Draw a card' }, tone: 'gold' }); else list.push({ id: 'schluss', label: { de: 'Runde beenden', en: 'End the round' }, tone: 'muted' });
        if (pickup(state, seat)) list.push({ id: 'paket', card: top(state), label: { de: `Paket nehmen (${state.pile.length})`, en: `Take the pile (${state.pile.length})` }, tone: 'blue' });
        return list;
      }
      const x = pick.length ? lay(state, seat, pick) : null;
      if (x?.ok) list.push({ id: 'auslegen', label: x.rest === 0 ? { de: 'Auslegen und Schluss', en: 'Lay down and go out' } : pick.every((c) => state.melds[t][rankOf(c)]) ? { de: 'Anlegen', en: 'Add to melds' } : { de: 'Auslegen', en: 'Lay down' }, tone: 'gold' });
      if (pick.length && pick.every(isWild)) for (const r of Object.keys(state.melds[t])) if (lay(state, seat, pick, { to: r }).ok) list.push({ id: `an:${r}`, zone: `m${t}${r}`, title: { de: `Zu den ${dative(NAME[r][0])}`, en: `Add to the ${NAME[r][1]}` } });
      if (pick.length === 1 && mayDrop(state, seat)) list.push({ id: 'abwerfen', label: hand.length === 1 ? { de: 'Abwerfen und Schluss', en: 'Discard and go out' } : { de: 'Abwerfen', en: 'Discard' }, tone: 'red', zone: 'pile' });
      if (!x?.ok) { const cards = ready(state, seat); if (cards && !(pick.length === cards.length && pick.every((c) => cards.includes(c)))) list.push({ id: 'fertige', label: need(state, t) ? { de: 'Erste Auslage wählen', en: 'Pick first meld' } : { de: 'Passende wählen', en: 'Pick what fits' }, tone: 'green', quiet: true, assist: true }); }
      if (pick.length > 1 && !x?.ok) list.push({ id: 'leeren', label: { de: 'Auswahl weg', en: 'Clear' }, tone: 'muted', quiet: true });
      return list;
    },

    /** Ohne Spielhilfe stehen „Auslegen“ und das Paket immer bereit, auch wenn es nicht geht. */
    tempting(state, seat) {
      if (state.phase === 'ende' || seat !== state.turn) return [];
      if (state.phase === 'ziehen') return pickup(state, seat) || !state.pile.length ? [] : [{ id: 'paket', label: { de: `Paket nehmen (${state.pile.length})`, en: `Take the pile (${state.pile.length})` }, tone: 'blue', why: isBlack(top(state)) || isWild(top(state)) ? { de: 'Diese Karte sperrt das Paket', en: 'That card blocks the pile' } : frozen(state, seat) ? { de: 'Gefroren: Dafür brauchst du zwei passende Karten und genug Punkte', en: 'Frozen: you need two matching cards and enough points' } : { de: 'Die oberste Karte passt nirgends', en: 'The top card does not fit anywhere' } }];
      const x = state.pick.length > 1 ? lay(state, seat, state.pick) : null; return x && !x.ok ? [{ id: 'auslegen', label: { de: 'Auslegen', en: 'Lay down' }, tone: 'gold', why: x.why }] : [];
    },

    apply(state, seat, id, ctx) {
      const [verb, arg] = id.split(':'); state.steps += 1; if (state.steps > BRAKE) { state.dry = true; finish(state, null, ctx); return; }
      if (verb === 'wahl') { tap(state, seat, arg, ctx.guided); return; }
      if (verb === 'leeren') { state.pick = []; return; }
      if (verb === 'fertige') { state.pick = ready(state, seat).slice(); return; }
      if (verb === 'schluss') { state.dry = true; finish(state, null, ctx); return; }
      if (verb === 'stapel') { const left = draw(state, seat, state.rules.draw, ctx); state.hands[seat] = sorted(state.hands[seat]); if (left === state.rules.draw) { state.dry = true; finish(state, null, ctx); return; } state.phase = 'spielen'; return; }
      if (verb === 'paket') {
        const { cards, plan } = pickup(state, seat); const rest = state.pile.slice(0, -1); state.pile = []; const red = rest.filter(isRed); if (red.length) state.reds[state.team[seat]].push(...red);
        const mine = drop(rest, red); ctx.emit({ type: 'say', seat, sound: 'take', text: mine.length > 5 ? { de: 'Das ganze Paket!', en: 'The whole pile!' } : { de: 'Das Paket nehme ich', en: 'I take the pile' } });
        spread(state, seat, plan, cards, ctx); state.hands[seat] = sorted([...state.hands[seat], ...mine]); state.known[seat].push(...mine); state.neu = mine; state.phase = 'spielen';
        if (!state.hands[seat].length) finish(state, seat, ctx); return;
      }
      if (verb === 'auslegen' || verb === 'an') { const cards = state.pick; spread(state, seat, lay(state, seat, cards, verb === 'an' ? { to: arg } : {}), cards, ctx); if (!state.hands[seat].length) finish(state, seat, ctx); return; }
      const card = state.pick[0]; state.hands[seat] = drop(state.hands[seat], [card]); state.known[seat] = drop(state.known[seat], [card]); const ice = frozen(state, -1); state.pile.push(card);
      if (!state.hands[seat].length) { finish(state, seat, ctx); return; }
      if (isWild(card) && !ice) ctx.emit({ type: 'say', seat, sound: 'close', text: { de: 'Eingefroren!', en: 'Frozen!' } }); else if (isBlack(card)) ctx.emit({ type: 'say', seat, sound: 'pass', text: { de: 'Gesperrt!', en: 'Blocked!' } });
      else if (state.hands[seat].length === 1) ctx.emit({ type: 'say', seat, sound: 'last', text: { de: 'Letzte Karte!', en: 'Last card!' } });
      follow(state, ctx);
    },

    /** goal: was die KI insgesamt vorhat, { cards, act } aus goal() in ai.js. So sagt der Tipp zu jeder Karte, wofür sie gut ist. */
    explain(state, seat, id, goal) {
      const [verb, arg] = id.split(':'); const card = state.pick[0];
      if (verb === 'leeren') return { de: 'diese Karten passen nicht zusammen', en: 'these cards do not go together' };
      if (verb === 'wahl') {
        if (state.pick.includes(arg)) return { de: 'wieder abwählen, die brauchst du gerade nicht', en: 'deselect it, you do not need it right now' };
        const act = goal?.act || ''; const rest = (goal?.cards || []).filter((c) => c !== arg);
        if (act === 'abwerfen') return isWild(arg) ? { de: 'abwerfen, das friert das Paket ein', en: 'discard it, that freezes the pile' } : isBlack(arg) ? { de: 'abwerfen, das sperrt das Paket für den Nächsten', en: 'discard it, that blocks the pile for the next player' } : { de: 'abwerfen, damit kann der Nächste wohl wenig anfangen', en: 'discard it, the next player can probably do little with it' };
        if (act.startsWith('an:')) { const r = NAME[act.slice(3)]; return { de: `an die ${r[0]} anlegen`, en: `add it to the ${r[1]}` }; }
        if (act === 'auslegen') return !isWild(arg) && state.melds[state.team[seat]][rankOf(arg)] ? { de: `passt an ${state.hands.length === 4 ? 'eure' : 'deine'} Reihe`, en: 'it fits your meld' } : rest.length ? { de: `zusammen mit ${rest.length === 1 ? 'einer weiteren Karte' : `${rest.length} weiteren Karten`} auslegen`, en: `lay it down with ${rest.length} more ${rest.length === 1 ? 'card' : 'cards'}` } : { de: 'auslegen', en: 'lay it down' };
        return { de: 'damit geht es weiter', en: 'that is the next step' };
      }
      if (verb === 'paket') return state.pile.length > 4 ? { de: `das sind ${state.pile.length} Karten auf einmal`, en: `that is ${state.pile.length} cards at once` } : { de: 'damit legst du gleich etwas aus', en: 'you lay something down right away' };
      if (verb === 'stapel') return { de: 'das Paket lohnt sich gerade nicht oder ist gesperrt', en: 'the pile is blocked or not worth it' };
      if (verb === 'auslegen' || verb === 'fertige' || verb === 'an') return { de: `was liegt, zählt für ${state.hands.length === 4 ? 'euch' : 'dich'}`, en: 'cards on the table count for you' };
      if (verb === 'abwerfen') return isBlack(card) ? { de: 'die sperrt das Paket für den Nächsten', en: 'it blocks the pile for the next player' } : isWild(card) ? { de: 'das friert das Paket ein', en: 'that freezes the pile' } : { de: 'damit kann der Nächste wohl wenig anfangen', en: 'the next player can probably do little with it' };
      return null;
    },

    view(state, seat) {
      const { phase, team, rules } = state; const over = phase === 'ende'; const n = team.length; const mineTeam = seat >= 0 ? team[seat] : 0; const duo = n === 4;
      const zones = state.hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat ? sorted(h).map((c) => show(c, state.neu.length < 4 && state.neu.includes(c) && state.turn === seat ? { mark: { de: 'neu', en: 'new' } } : {})) : over ? sorted(h).map((c) => show(c)) : hide(h.length, `h${i}-`) }));
      const ice = state.pile.filter((c) => isWild(c) || isRed(c)).at(-1); const card = top(state);
      zones.push({ id: 'stock', kind: 'stack', keep: true, count: state.stock.length, cards: hide(Math.min(1, state.stock.length), 'stock'), label: { de: 'Stapel', en: 'Stock' } });
      zones.push({ id: 'pile', kind: 'stack', keep: true, count: state.pile.length, cards: [...(ice && ice !== card ? [show(ice, { turned: true })] : []), ...(card ? [show(card)] : [])], label: state.pile.length && (rules.gefroren || ice) ? { de: 'gefroren', en: 'frozen' } : { de: 'Paket', en: 'Pile' } });
      state.melds.forEach((own, t) => {
        const band = { id: `t${t}`, mine: t === mineTeam && seat >= 0, label: t === mineTeam && seat >= 0 ? (duo ? { de: 'Wir', en: 'Us' } : { de: 'Du', en: 'You' }) : { de: names(state, t).join(' und '), en: names(state, t).join(' and ') } };
        if (state.reds[t].length) zones.push({ id: `r${t}`, kind: 'row', band, cards: state.reds[t].map((c) => show(c)) });
        for (const r of [...RANKS, '3', 'W']) {
          const cards = own[r]; if (!cards) continue; const full = cards.length >= 7; const pure = !wilds(cards) || r === 'W';
          // Ein fertiges Canasta liegt als Päckchen: oben Rot heißt echt, oben Schwarz heißt gemischt
          const lid = full && (cards.find((c) => !isWild(c) && 'HD'.includes(c[0]) === pure) || cards.find((c) => !isWild(c)) || cards[0]);
          zones.push({ id: `m${t}${r}`, kind: full ? 'stack' : 'row', band, count: cards.length, cards: full ? [show(lid, { mark: pure ? { de: 'echt', en: 'pure' } : undefined })] : cards.map((c) => show(c)) });
        }
      });
      const seats = state.hands.map((h, i) => {
        const badges = []; if (duo && seat >= 0 && i !== seat && team[i] === mineTeam) badges.push({ text: { de: 'Partner', en: 'partner' }, tone: 'gold' });
        if (over) badges.push(i === state.winner ? { text: { de: 'Schluss', en: 'out' }, tone: 'green' } : { text: `−${worth(h)}`, tone: 'red' }); else if (h.length === 1 && i !== seat) badges.push({ text: { de: 'letzte Karte', en: 'last card' }, tone: 'red' });
        return { cards: h.length, badges };
      });
      const facts = []; const min = seat >= 0 && !over ? need(state, mineTeam) : 0;
      if (min) { const x = state.pick.length && state.turn === seat ? worth(state.pick) : 0; facts.push({ label: { de: 'Erste Auslage', en: 'First meld' }, value: x ? { de: `${x} von ${min}`, en: `${x} of ${min}` } : { de: `ab ${min} Punkten`, en: `${min} points` } }); }
      if (seat >= 0 && !over) state.melds.forEach((_, t) => { const sum = state.sum[t] + 0; if (state.sum.some((x) => x)) facts.push(t === mineTeam ? { label: duo ? { de: 'Wir', en: 'Us' } : { de: 'Du', en: 'You' }, value: String(sum).replace('-', '−') } : { label: duo ? { de: 'Gegner', en: 'Them' } : { de: s(mates(state, t)[0]), en: s(mates(state, t)[0]) }, value: String(sum).replace('-', '−') }); });
      return { phase: over ? 'ende' : 'auslegen', prompt: prompt(state, seat), ...(state.turn === seat && phase === 'spielen' ? { plain: state.pick.length ? { de: `Du hast ${state.pick.length} ${state.pick.length === 1 ? 'Karte' : 'Karten'} gewählt`, en: `You have selected ${state.pick.length} ${state.pick.length === 1 ? 'card' : 'cards'}` } : { de: 'Leg aus oder wirf eine Karte ab', en: 'Lay cards down or discard one' } } : null), tip: tip(state, seat), seats, zones, facts, counts: true, dealer: null };
    },

    result(state) {
      if (state.phase !== 'ende') return null; const all = state.melds.map((_, t) => account(state, t)); const best = Math.max(...all.map((x) => x.sum)); const duo = state.team.length === 4;
      const lines = all.flatMap((x, t) => x.lines.map((l) => ({ label: { de: `${names(state, t).join(', ')}: ${l.de}`, en: `${names(state, t).join(', ')}: ${l.en}` }, value: String(l.v).replace('-', '−') })));
      const winners = state.team.map((_, i) => i).filter((i) => all[state.team[i]].sum === best); const w = state.winner;
      const plus = (v) => (v < 0 ? `−${-v}` : `+${v}`);
      const feats = state.team.map((t, i) => { const own = done(state.melds[t]).map((r) => state.melds[t][r]); return [own.filter((x) => !x.some(isWild)).length > 1 && 'rein', state.hidden && w === i && 'verdeckt', own.length > 5 && 'sechs'].filter(Boolean); });   // besondere Erfolge (paket.json, feats)
      return {
        points: state.team.map((t) => all[t].sum), winners, lines, ...(feats.some((f) => f.length) ? { feats } : {}),
        title: w === null ? { de: 'Der Stapel ist leer', en: 'The stock ran out' } : state.hidden ? { de: `Verdeckt Schluss: ${s(w)}`, en: `Out in one go: ${s(w)}` } : { de: `Schluss: ${s(w)}`, en: `Went out: ${s(w)}` },
        heads: state.team.map((t) => { const v = plus(all[t].sum); return duo ? { de: `${v} für euch`, en: `${v} for you two` } : { de: `${v} Punkte`, en: `${v} points` }; }),
      };
    },

    /** Mischt fremde Hände und den Stapel neu. Was im Paket lag und noch auf einer Hand ist, wissen alle. */
    determinize(state, seat, rng) {
      const x = kit.clone(state); const others = state.hands.map((_, i) => i).filter((i) => i !== seat); const pool = [...state.stock, ...others.flatMap((i) => drop(state.hands[i], state.known[i]))];
      const cards = kit.shuffle(pool.filter((c) => !isRed(c)), rng);
      for (const i of others) x.hands[i] = sorted([...state.known[i], ...cards.splice(0, state.hands[i].length - state.known[i].length)]);
      x.stock = kit.shuffle([...cards, ...pool.filter(isRed)], rng); if (seat !== state.turn) { x.pick = []; x.neu = []; } return x;
    },
  };

  /** Abwerfen darf man die letzte Karte nur, wenn das Team genug Canastas hat. */
  function mayDrop(state, seat) { return state.hands[seat].length > 1 || done(state.melds[state.team[seat]]).length >= state.rules.goals; }
};
