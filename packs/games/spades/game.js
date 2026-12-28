/*
 * Spades. Pik ist immer Trumpf. Jeder sagt an, wie viele Stiche er macht, zu viert zählen beide Partner zusammen.
 *
 * state.phase:  blind      → wer weit zurückliegt, darf ansagen, bevor er seine Karten sieht
 *               ziehen     → zu zweit: Karte ansehen, behalten oder weglegen
 *               karten     → Karten aussuchen: zwei übrige ablegen, drei weitergeben oder beim Nil tauschen (state.task)
 *               reizen     → reihum ansagen          nachlegen → zweite Runde, nur noch erhöhen
 *               spiel, stich, ende
 * Wer noch an der Reihe ist, steht in state.queue. state.team nennt die Seite je Sitz, wer allein spielt, ist seine eigene Seite.
 * state.bids[i]: null heißt noch nichts angesagt, 0 ist ein Nil (oder einfach null Stiche, wenn es kein Nil gibt).
 * state.played: die gespielten Karten je Sitz. state.lim: welche Höhen ein Sitz je Farbe noch haben kann, soweit es alle wissen.
 * Zählen Joker oder Zweien als hohe Pik, gehören sie überall zur Farbe S (group, height).
 */
export default (kit) => {
  const { show, hide } = kit;
  const RANKS = '23456789TJQKA'; const BIG = 'X1.0'; const SMALL = 'X2.0'; const ORDER = 'DCHS';
  const SUIT = { C: { de: 'Kreuz', en: 'clubs' }, S: { de: 'Pik', en: 'spades' }, H: { de: 'Herz', en: 'hearts' }, D: { de: 'Karo', en: 'diamonds' } };
  /** Karten, die über dem Pik-Ass stehen, von unten nach oben. */
  const TOP = { ass: [], pikzwei: ['S2.0'], zweien: ['H2.0', 'C2.0', 'D2.0', 'S2.0'], joker: [SMALL, BIG], jokerzwei: ['S2.0', SMALL, BIG], jokerzweien: ['S2.0', 'D2.0', SMALL, BIG] };
  const group = (rules, c) => (TOP[rules.karten].includes(c) ? 'S' : c[0]);
  const height = (rules, c) => { const i = TOP[rules.karten].indexOf(c); return i < 0 ? RANKS.indexOf(c[1]) : 13 + i; };
  const sorted = (rules, hand) => hand.slice().sort((a, b) => ORDER.indexOf(group(rules, a)) - ORDER.indexOf(group(rules, b)) || height(rules, a) - height(rules, b));
  const s = (i) => `{s${i}}`; const minus = (n) => String(n).replace('-', '−'); const plus = (n) => (n > 0 ? `+${n}` : minus(n));
  const stiche = (n) => ({ de: `${n} ${n === 1 ? 'Stich' : 'Stiche'}`, en: `${n} ${n === 1 ? 'trick' : 'tricks'}` });
  const both = (a, b) => ({ de: a, en: b });

  /* ------------------------------------------------------------ Seiten */
  const size = (state) => state.hands.length;
  const mates = (state, side) => state.team.map((t, i) => (t === side ? i : -1)).filter((i) => i >= 0);
  const mate = (state, seat) => state.team.findIndex((t, i) => i !== seat && t === state.team[seat]);
  const sideCount = (state) => Math.max(...state.team) + 1;
  const names = (state, side, and = ', ') => mates(state, side).map(s).join(and);
  const sumOf = (state, side) => state.sum[state.team.indexOf(side)];
  /** Wie weit liegt die Seite dieses Sitzes hinter der besten anderen? */
  const behind = (state, seat) => Math.max(...state.sum.filter((_, i) => state.team[i] !== state.team[seat])) - state.sum[seat];
  const isNil = (state, i) => state.bids[i] === 0 && state.rules.nil > 0;
  const alive = (state, i) => isNil(state, i) && !state.tricks[i];
  /** Angesagte Stiche einer Seite, ohne Nil. */
  const need = (state, side) => kit.sum(mates(state, side), (i) => state.bids[i] || 0);
  const made = (state, side) => kit.sum(mates(state, side), (i) => (isNil(state, i) && state.rules.nilstiche !== 'partner' ? 0 : state.tricks[i]));
  const order = (state) => state.hands.map((_, k) => (state.dealer + 1 + k) % size(state));

  /* ------------------------------------------------------------ Karten */
  function pack(manifest, rules, n) {
    const top = TOP[rules.karten]; const jokers = top.includes(BIG); let cards = kit.buildDeck({ ...manifest.deck, jokers: 2 }).filter((c) => jokers || c[0] !== 'X');
    if (n === 4 && jokers && rules.reste === 'raus') cards = cards.filter((c) => c !== 'C2.0' && c !== 'H2.0');
    if (n === 3 && !jokers) { const low = top.includes('C2.0') ? 'C3.0' : 'C2.0'; cards = cards.filter((c) => c !== low); }
    return cards;
  }
  function deal(state, cards) {
    const n = size(state); const draw = n === 2 && state.rules.zuzweit === 'ziehen'; const each = n === 2 ? 13 : Math.floor(cards.length / n);
    state.hands = state.hands.map(() => []); state.stock = []; state.out = []; state.each = each; state.lim = state.hands.map(() => ({})); state.known = state.hands.map(() => ({})); state.neu = state.hands.map(() => []); state.wahl = state.hands.map(() => []);
    if (draw) { state.stock = cards.slice(); return; }
    cards.slice(0, each * n).forEach((c, i) => state.hands[(state.dealer + 1 + i) % n].push(c)); state.hands = state.hands.map((h) => sorted(state.rules, h));
    state.out = cards.slice(each * n).map((card) => ({ card, by: null }));
  }

  /**
   * Verteilt Karten zufällig auf Plätze: room[i] Karten für Platz i, may(i, karte) sagt, ob er sie haben kann.
   * Die Karten mit den wenigsten Möglichkeiten kommen zuerst. Geht es nicht auf, wird getauscht.
   */
  function spread(cards, room, may, rng) {
    const n = room.length; const left = room.slice(); const out = room.map(() => []);
    const list = kit.shuffle(cards, rng).map((c) => { const who = []; for (let i = 0; i < n; i++) if (may(i, c)) who.push(i); return { c, who }; }).sort((a, b) => a.who.length - b.who.length);
    for (const { c, who } of list) {
      let sum = 0; for (const i of who) sum += left[i];
      if (sum > 0) { let x = rng() * sum; let k = -1; for (const i of who) { if (!left[i]) continue; k = i; x -= left[i]; if (x < 0) break; } out[k].push(c); left[k] -= 1; continue; }
      let done = false;
      for (const i of who) for (let j = 0; j < n && !done; j++) if (left[j]) { const at = out[i].findIndex((x) => may(j, x)); if (at >= 0) { out[j].push(out[i][at]); out[i][at] = c; left[j] -= 1; done = true; } }
      if (!done) return null;
    }
    return out;
  }

  /* ------------------------------------------------------- Was geht? */
  /** Ein Stich gehört der höchsten Karte der ausgespielten Farbe oder dem höchsten Pik. */
  function winner(state) {
    const { rules, trick } = state; let best = trick[0]; for (const t of trick) if (beats(rules, t.card, best.card)) best = t; return best;
  }
  const beats = (rules, a, b) => (group(rules, a) === group(rules, b) ? height(rules, a) > height(rules, b) : group(rules, a) === 'S');
  const lowClub = (rules, hand) => hand.filter((c) => group(rules, c) === 'C').sort((a, b) => height(rules, a) - height(rules, b))[0];
  /** Darf jetzt mit Pik ausgespielt werden? */
  const open = (state) => { const { rules, count } = state; return state.broken || rules.pikauf === 'immer' || (rules.pikauf === 'erster' && count > 0) || (rules.pikauf === 'vierter' && count > 2); };

  function playable(state, seat) {
    const hand = state.hands[seat]; const { rules, trick } = state; const g = (c) => group(rules, c); const first = state.count === 0; const plain = () => { const x = hand.filter((c) => g(c) !== 'S'); return x.length ? x : hand; };
    if (first && rules.erster === 'kreuz' && (!trick.length || g(trick[0].card) === 'C')) { const c = lowClub(rules, hand); return c ? [c] : plain(); }
    if (!trick.length) return (first && rules.pikerster) || !open(state) ? plain() : hand;
    const led = g(trick[0].card); const same = hand.filter((c) => g(c) === led); const best = winner(state).card; const over = (list) => { const x = list.filter((c) => beats(rules, c, best)); return x.length ? x : list; };
    if (same.length) { if (rules.fordert && trick[0].card === BIG) return [same.reduce((a, b) => (height(rules, a) > height(rules, b) ? a : b))]; return rules.stechzwang ? over(same) : same; }
    if (first && rules.pikerster) return plain();
    return rules.stechzwang ? over(hand) : hand;
  }

  /** Mögliche Ansagen: ok sind die erlaubten, no die anderen mit Grund. */
  function bidsFor(state, seat, more = false) {
    const { rules, each } = state; const ok = []; const no = []; const own = state.hands[seat].filter((c) => group(rules, c) === 'S').length; const pal = state.duo ? mate(state, seat) : -1; const his = pal < 0 ? null : state.bids[pal];
    const others = kit.sum(state.bids, (b, i) => (i === seat ? 0 : b || 0)); const last = state.queue.length === 1; const now = more ? state.bids[seat] : -1;
    if (rules.art === 'mirror') return { ok: [own], no };
    if (rules.art === 'whiz') return { ok: own ? [0, own] : [0], no };
    for (let x = 0; x <= each; x++) {
      if (x <= now) continue; let why = null;
      if (rules.art === 'suicide') { if (his === 0 ? x < 4 : his === null ? x > 0 && x < 4 : x > 0) why = his === 0 ? both('Dein Partner spielt Nil, also mindestens vier', 'Your partner bids nil, so four at least') : his === null ? both('Nil oder mindestens vier', 'Nil or at least four') : both('Einer von euch muss Nil spielen', 'One of you has to bid nil'); }
      else {
        if (x === 0 && rules.nil && rules.nilab && behind(state, seat) < rules.nilab) why = both(`Nil geht erst mit ${rules.nilab} Punkten Rückstand`, `Nil needs you to be ${rules.nilab} points behind`);
        if (x === 0 && rules.nil && rules.doppelnil === 'verboten' && his === 0) why = both('Dein Partner spielt schon Nil', 'Your partner has already bid nil');
        if (x === 1 && rules.keineeins) why = both('Eins ansagen ist nicht erlaubt', 'A bid of one is not allowed');
        if (rules.mindest && his !== null && his + x < rules.mindest) why = both(`Zusammen müsst ihr mindestens ${rules.mindest} ansagen`, `Together you must bid at least ${rules.mindest}`);
        if (rules.haken && last && others + x === each) why = both(`Die Summe darf nicht genau ${each} sein`, `The total must not be exactly ${each}`);
      }
      if (why) no.push({ x, why }); else ok.push(x);
    }
    if (!ok.length && !more) ok.push(...no.splice(-1).map((a) => a.x));
    return { ok, no };
  }
  /** In der zweiten Runde darf man bleiben, außer der Haken verbietet es und es ginge auch höher. */
  const mayStay = (state, seat, ok) => !(state.rules.haken && state.queue.length === 1 && kit.sum(state.bids, (b) => b || 0) === state.each && ok.length);

  /** Was darf der Sitz ansagen, ohne seine Karten zu kennen? */
  function blindFor(state, seat) {
    const { rules, each } = state; if (rules.art !== 'klassisch' || state.frei) return []; const far = behind(state, seat) >= 100; const pal = state.duo ? mate(state, seat) : -1; if (pal >= 0 && state.bids[pal] > 0) return []; const out = [];
    if (rules.nil && (rules.blindnil === 'immer' || (rules.blindnil === 'hinten' && far)) && !(rules.doppelnil === 'verboten' && pal >= 0 && state.bids[pal] === 0)) out.push(0);
    if (rules.blindansage === 'immer' || (rules.blindansage === 'hinten' && far)) for (let x = state.duo ? 6 : Math.ceil(each * 0.3); x <= each; x++) out.push(x);
    return out;
  }
  /** Karten zum Wegwerfen: Neu geben ist erlaubt. */
  function poor(state, seat) {
    const how = state.rules.neugeben; if (how === 'nie' || state.phase !== 'reizen') return false; const hand = state.hands[seat]; if (!hand.some((c) => group(state.rules, c) === 'S')) return true;
    return how === 'schwach' && !hand.some((c) => height(state.rules, c) > 8);
  }

  /* ------------------------------------------------------------ Ablauf */
  const STAGES = ['blind', 'ziehen', 'ablegen', 'weitergeben', 'reizen', 'nachlegen', 'nil', 'spiel'];
  /** Beginnt den nächsten Abschnitt ab Nummer k, in dem jemand etwas zu entscheiden hat. */
  function go(state, ctx, k) {
    const { rules } = state; const wait = (phase, queue) => { state.phase = phase; state.queue = queue; state.turn = queue[0]; };
    for (; k < STAGES.length; k++) {
      state.stage = k; state.task = null; const all = order(state);
      switch (STAGES[k]) {
        case 'blind': { const who = all.filter((i) => blindFor(state, i).length); if (who.length) { who.forEach((i) => { state.seen[i] = false; }); wait('blind', who); return; } break; }
        case 'ziehen': if (state.stock.length) { state.offen = state.stock.shift(); wait('ziehen', [all[0]]); return; } break;
        case 'ablegen': if (rules.reste === 'geber' && state.out.length) { const d = state.dealer; const cards = state.out.map((x) => x.card); state.out = []; state.hands[d] = sorted(rules, [...state.hands[d], ...cards]); state.neu[d] = cards; choose(state, 'ablegen', [{ from: d, to: -1, k: cards.length }]); return; } break;
        case 'weitergeben': if (rules.weitergeben !== 'nie') { choose(state, 'weitergeben', all.map((i) => ({ from: i, to: rules.weitergeben === 'partner' ? mate(state, i) : (i + 1) % size(state), k: 3 }))); return; } break;
        case 'reizen': { const who = state.frei ? [] : all.filter((i) => state.bids[i] === null && !state.skip[i]); if (who.length) { wait('reizen', who); return; } break; }
        case 'nachlegen': { const who = rules.nachlegen && rules.art === 'klassisch' && !state.frei ? all.filter((i) => state.bids[i] !== null && !state.blind[i] && state.bids[i] < state.each) : []; if (who.length) { wait('nachlegen', who); return; } break; }
        case 'nil': { const list = gifts(state, false); if (list.length) { choose(state, 'nil', list); return; } break; }
        default: begin(state, ctx); return;
      }
    }
  }
  /** Beim Nil: erst gibt der Nil-Spieler Karten an den Partner (back = false), dann der Partner zurück. */
  function gifts(state, back) {
    const { rules, duo } = state; if (!duo) return [];
    return state.hands.map((_, i) => i).filter((i) => isNil(state, i) && !isNil(state, mate(state, i))).map((i) => { const k = state.blind[i] ? rules.blindtausch : rules.niltausch; return back ? { from: mate(state, i), to: i, k } : { from: i, to: mate(state, i), k }; }).filter((x) => x.k);
  }
  function choose(state, kind, list) { state.phase = 'karten'; state.task = { kind, list, back: false }; state.wahl = state.hands.map(() => []); state.turn = null; }
  const jobOf = (state, seat) => (state.phase === 'karten' ? state.task.list.find((x) => x.from === seat && !x.done) : null);

  function handOver(state, ctx) {
    const { task, rules } = state; if (task.kind !== 'nil' || !task.back) state.neu = state.hands.map(() => []); const bag = task.list.map((x) => ({ ...x, cards: state.wahl[x.from] })); state.wahl = state.hands.map(() => []);
    for (const { from, cards } of bag) { state.hands[from] = state.hands[from].filter((c) => !cards.includes(c)); for (const c of cards) delete state.known[from][c]; }
    for (const { from, to, cards } of bag) if (to < 0) for (const card of cards) state.out.push({ card, by: from }); else { state.hands[to].push(...cards); state.neu[to] = cards.slice(); for (const c of cards) state.known[to][c] = from; }
    state.hands = state.hands.map((h) => sorted(rules, h)); ctx.emit({ type: 'sound', name: 'take' });
    if (task.kind === 'nil' && !task.back) { choose(state, 'nil', gifts(state, true)); state.task.back = true; return; }
    go(state, ctx, state.stage + 1);
  }

  function begin(state, ctx) {
    const { rules } = state; const all = order(state); let first = all[0];
    if (rules.erster === 'geber') first = state.dealer; else if (rules.erster === 'hoch' && !state.frei) for (const i of all) { if ((state.bids[i] || 0) > (state.bids[first] || 0)) first = i; } else if (rules.erster === 'kreuz') { let low = null; for (const i of all) { const c = lowClub(rules, state.hands[i]); if (c && (!low || height(rules, c) < height(rules, low.c))) low = { c, i }; } if (low) first = low.i; }
    state.phase = 'spiel'; state.turn = first; state.queue = [];
    // Wer nach der Zahl seiner Pik ansagt, verrät sie. Nach einem Tausch stimmt das nicht mehr.
    const moved = state.duo && (rules.niltausch > 0 || rules.weitergeben !== 'nie');
    state.pik = state.bids.map((b) => (!moved && !state.frei && (rules.art === 'mirror' || (rules.art === 'whiz' && b > 0)) ? b : null));
    if (!state.frei && state.each > 1) ctx.emit({ type: 'sound', name: 'done' });
  }

  function say(state, seat, x, ctx, blind = false) {
    state.bids[seat] = x; state.blind[seat] = blind; const nil = isNil(state, seat);
    ctx.emit({ type: 'say', seat, sound: nil ? 'announce' : 'bid', text: nil ? (blind ? both('Blindes Nil!', 'Blind nil!') : both('Nil!', 'Nil!')) : blind ? both(`Blind ${x}!`, `Blind ${x}!`) : stiche(x) });
  }
  function next(state, ctx) { state.queue.shift(); if (state.queue.length) state.turn = state.queue[0]; else go(state, ctx, state.stage + 1); }

  /** Merkt sich, welche Höhen ein Sitz in einer Farbe noch haben kann. */
  function limit(state, seat, g, low, high) { const old = state.lim[seat][g] || [0, 99]; state.lim[seat][g] = [Math.max(old[0], low), Math.min(old[1], high)]; }
  function learn(state, seat, card) {
    const { rules, trick } = state; const g = group(rules, card); const h = height(rules, card); const first = state.count === 0;
    if (first && rules.erster === 'kreuz' && (!trick.length || group(rules, trick[0].card) === 'C')) { if (g === 'C') limit(state, seat, 'C', h, 99); else limit(state, seat, 'C', 1, 0); if (g === 'S') for (const x of 'CHD') limit(state, seat, x, 1, 0); return; }
    if (!trick.length) { if (g === 'S' && ((first && rules.pikerster) || !open(state))) for (const x of 'CHD') limit(state, seat, x, 1, 0); return; }
    const led = group(rules, trick[0].card); const best = winner(state).card; const bg = group(rules, best);
    if (g !== led) { limit(state, seat, led, 1, 0); if (first && rules.pikerster) { if (g === 'S') for (const x of 'CHD') limit(state, seat, x, 1, 0); return; } }
    else if (rules.fordert && trick[0].card === BIG) { limit(state, seat, 'S', 0, h); return; }
    if (rules.stechzwang && !beats(rules, card, best)) { if (g === led) { if (bg === led) limit(state, seat, led, 0, height(rules, best)); } else limit(state, seat, 'S', ...(bg === 'S' ? [0, height(rules, best)] : [1, 0])); }
  }

  function put(state, seat, card, ctx) {
    const { rules, trick } = state; learn(state, seat, card); const g = group(rules, card);
    state.hands[seat] = state.hands[seat].filter((c) => c !== card); state.neu[seat] = []; delete state.known[seat][card]; if (g === 'S' && state.pik[seat] !== null) state.pik[seat] -= 1;
    trick.push({ seat, card }); state.played[seat].push(card);
    if (g === 'S' && !state.broken) { state.broken = true; if (rules.pikauf !== 'immer' && group(rules, trick[0].card) !== 'S') ctx.emit({ type: 'bonus', seat, sound: 'close', text: both('Pik ist offen', 'Spades are broken') }); }
    if (trick.length === size(state)) { state.phase = 'stich'; state.turn = null; } else state.turn = (seat + 1) % size(state);
  }

  function collect(state, ctx) {
    const w = winner(state).seat; const side = state.team[w]; const nil = alive(state, w); state.tricks[w] += 1; state.count += 1; state.last = { winner: w, cards: state.trick }; state.trick = []; state.turn = w; state.phase = 'spiel';
    if (state.count === 1) state.lauf = { side, n: 0 }; if (state.lauf.side === side && state.lauf.n === state.count - 1) state.lauf.n += 1;
    ctx.emit({ type: 'trick', seat: w });
    if (nil) ctx.emit({ type: 'bonus', seat: w, sound: 'bust', text: both('Nil geplatzt', 'Nil broken') });
    else if (!state.frei && need(state, side) > 0 && made(state, side) === need(state, side) && !(isNil(state, w) && state.rules.nilstiche !== 'partner')) ctx.emit({ type: 'bonus', seat: w, sound: 'done', text: both('Ansage geschafft', 'Bid made') });
    if (state.hands.every((h) => !h.length)) { state.phase = 'ende'; state.turn = null; }
  }

  /* -------------------------------------------------------- Abrechnung */
  function score(state) {
    const { rules, frei } = state; const n = sideCount(state); const out = [];
    for (let side = 0; side < n; side++) {
      const who = mates(state, side); const lines = []; let points = 0; let bags = 0; let missed = false; let win = false; const foul = state.foul != null && state.team[state.foul] === side; const honest = state.foul != null && !foul;
      const add = (de, en, v, note) => { points += v; lines.push({ label: both(de, en), value: note ?? plus(v), v }); };
      if (frei) { const k = kit.sum(who, (i) => state.tricks[i]); add(`${names(state, side)}: ${stiche(k).de}`, `${names(state, side)}: ${stiche(k).en}`, 10 * k); out.push({ side, lines, points, bags: state.sacke[side], low: 0, need: 0, made: k, ok: true }); continue; }
      const nils = who.filter((i) => isNil(state, i)); const lost = nils.filter((i) => foul || (state.tricks[i] && !honest)); const all = !foul && kit.sum(who, (i) => state.tricks[i]) === state.each;
      const teamNeed = need(state, side); const extra = rules.nilstiche === 'partner' ? 0 : rules.nilstiche === 'sacke' ? kit.sum(nils, (i) => state.tricks[i]) : 0;
      // Eine Ansage je Seite, mit „Jeder muss selbst treffen“ eine je Spieler
      const parts = rules.jeder && who.length > 1 && !who.some((i) => state.skip[i]) ? who.filter((i) => !isNil(state, i)).map((i) => ({ by: s(i), need: state.bids[i], made: state.tricks[i], blind: state.blind[i] })) : [{ by: names(state, side), need: teamNeed, made: made(state, side), blind: who.some((i) => state.blind[i] && state.bids[i] > 0) }];
      let exact = false; let lucky = false;
      if (all && rules.boston !== 'aus' && !lost.length) { lucky = true; add(`${names(state, side)}: alle Stiche`, `${names(state, side)}: every trick`, 200); if (rules.boston === 'sieg') win = true; }
      else for (const p of parts) {
        const got = honest ? Math.max(p.made, p.need) : p.made; const big = p.need >= 10 && rules.zehn !== 'aus'; const over = got - p.need;
        const bust = foul || over < 0 || (rules.nilreisst && lost.length > 0) || (p.need > 0 && ((rules.ueber === 'drei' && over > 2) || (rules.ueber === 'doppelt' && over >= p.need))) || (big && rules.zehn === 'genau' && over > 0);
        const value = (big ? 200 : 10 * p.need) * (p.blind ? 2 : 1); const said = p.blind ? both('blind angesagt', 'bid blind') : both('angesagt', 'bid');
        if (!p.need && !bust) { bags += got; if (got || !nils.length) add(`${p.by}: nichts angesagt, ${got} geholt`, `${p.by}: nothing bid, ${got} taken`, 0, '0'); continue; }
        if (!p.need) continue;
        const loss = rules.fehlt === 'null' ? 0 : rules.fehlt === 'fehlende' && over < 0 && !foul ? 10 * over * (p.blind ? 2 : 1) : -value;
        add(`${p.by}: ${p.need} ${said.de}, ${got} geholt`, `${p.by}: ${said.en} ${p.need}, took ${got}`, bust ? loss : value); if (bust) missed = true; else { bags += over; if (!over) exact = true; }
      }
      if (!lucky) bags += extra;
      for (const i of nils) { const v = rules.nil * (state.blind[i] ? 2 : 1); const bad = lost.includes(i); add(`${s(i)}: ${state.blind[i] ? 'blindes Nil' : 'Nil'} ${bad ? 'verfehlt' : 'geschafft'}`, `${s(i)}: ${state.blind[i] ? 'blind nil' : 'nil'} ${bad ? 'failed' : 'made'}`, bad ? -v : v); }
      if (nils.length > 1 && !lost.length) { if (rules.doppelnil === '500') { const v = 500 - points; if (v > 0) add('Doppeltes Nil', 'Double nil', v); } else if (rules.doppelnil === 'sieg') win = true; }
      const who0 = names(state, side); const how = rules.sacke; let carry = state.sacke[side];
      if (bags) {
        const each = how === 'minus1' ? -1 : how === 'minus10' ? -10 : how === 'null' ? 0 : 1; const word = bags === 1 ? both('Überstich', 'bag') : both('Überstiche', 'bags');
        if (each) add(`${who0}: ${bags} ${word.de}`, `${who0}: ${bags} ${word.en}`, bags * each);
        const full = how === 'zehn' ? 10 : how === 'fuenf' ? 5 : 0; if (full) { carry += bags; const times = Math.floor(carry / full); if (times) { carry -= times * full; add(`${who0}: ${full === 10 ? 'zehn' : 'fünf'} Überstiche voll`, `${who0}: ${full === 10 ? 'ten' : 'five'} bags reached`, -10 * full * times); } }
      }
      if (rules.genau && exact) add(`${who0}: genau getroffen`, `${who0}: exact bid`, 10);
      if (rules.letzter && state.foul == null && state.last && state.team[state.last.winner] === side) add(`${s(state.last.winner)}: letzter Stich`, `${s(state.last.winner)}: last trick`, 10);
      const bemo = state.bemo[side]; if (bemo) { const ok = !foul && state.lauf.side === side && state.lauf.n >= bemo; add(`${who0}: die ersten ${bemo} Stiche`, `${who0}: the first ${bemo} tricks`, ok || honest ? 10 * bemo : -10 * bemo); }
      out.push({ side, lines, points, bags: carry, low: missed ? state.tief[side] + 1 : 0, need: teamNeed, made: made(state, side), ok: !missed, exact, win, lost, nils });
    }
    // Manche Regeln beenden die Partie sofort: Dann muss auch der Punktestand dazu passen.
    const end = () => out.map((x) => sumOf(state, x.side) + x.points); const patch = (x, v, de, en) => { x.points += v; x.lines.push({ label: both(de, en), value: plus(v), v }); };
    let over = false;
    if (!frei) {
      for (const x of out) if (x.win) { over = true; const top = Math.max(state.goal || 0, ...end().filter((_, i) => i !== x.side).map((v) => v + 10)); const v = top - end()[x.side]; if (v > 0) patch(x, v, `${names(state, x.side)}: Partie gewonnen`, `${names(state, x.side)}: game won`); }
      if (!over && rules.reihe) for (const x of out) if (x.low >= rules.reihe) { over = true; const v = Math.min(...end().filter((_, i) => i !== x.side)) - 10 - end()[x.side]; const word = rules.reihe === 2 ? both('zweimal nacheinander verfehlt, Partie verloren', 'missed twice in a row, game lost') : both('dreimal nacheinander verfehlt, Partie verloren', 'missed three times in a row, game lost'); if (v < 0) patch(x, v, `${names(state, x.side)}: ${word.de}`, `${names(state, x.side)}: ${word.en}`); else x.lines.push({ label: both(`${names(state, x.side)}: ${word.de}`, `${names(state, x.side)}: ${word.en}`), value: '', v: 0 }); }
      if (rules.verloren && end().some((v) => v <= -rules.verloren)) over = true;
    }
    return { sides: out, over };
  }

  /* ------------------------------------------------------------- Texte */
  function prompt(state, seat) {
    const { phase, turn, trick, rules } = state;
    if (phase === 'ende') return both('Runde beendet', 'Round over');
    if (phase === 'karten') {
      const job = jobOf(state, seat); if (!job) return state.task.kind === 'nil' ? both('Beim Nil tauschen die Partner Karten', 'The partners of a nil swap cards') : both('Die anderen suchen noch Karten aus', 'The others are still choosing cards');
      const k = job.k - state.wahl[seat].length; const what = k === 1 ? both('eine Karte', 'one card') : both(`${k} Karten`, `${k} cards`);
      if (!k) return job.to < 0 ? both('Diese Karten legst du weg', 'You put these cards aside') : both(`Das bekommt ${s(job.to)}`, `This goes to ${s(job.to)}`);
      return job.to < 0 ? both(`Leg ${what.de} weg`, `Put ${what.en} aside`) : both(`Such ${what.de} für ${s(job.to)} aus`, `Pick ${what.en} for ${s(job.to)}`);
    }
    if (phase === 'stich') { const w = winner(state).seat; return w === seat ? both('Der Stich geht an dich', 'You take the trick') : both(`Der Stich geht an ${s(w)}`, `${s(w)} takes the trick`); }
    if (turn !== seat) return phase === 'spiel' ? both(`${s(turn)} ist dran`, `${s(turn)} to play`) : phase === 'ziehen' ? both(`${s(turn)} zieht`, `${s(turn)} is drawing`) : both(`${s(turn)} sagt an`, `${s(turn)} is bidding`);
    if (phase === 'blind') return both('Willst du blind ansagen oder erst deine Karten sehen?', 'Bid blind, or look at your cards first?');
    if (phase === 'ziehen') return both('Behältst du diese Karte?', 'Do you keep this card?');
    if (phase === 'reizen') return rules.art === 'mirror' ? both('Angesagt wird die Zahl der Pik', 'Everyone bids the number of their spades') : both('Wie viele Stiche schaffst du?', 'How many tricks will you take?');
    if (phase === 'nachlegen') return both(`Bleibst du bei ${state.bids[seat] || (rules.nil ? 'Nil' : 0)}?`, `Do you stay at ${state.bids[seat] || (rules.nil ? 'nil' : 0)}?`);
    if (!trick.length) return both('Du spielst aus', 'You lead');
    const led = group(rules, trick[0].card); return state.hands[seat].some((c) => group(rules, c) === led) ? both(`Du bist dran: ${SUIT[led].de} bedienen`, `Your turn: follow ${SUIT[led].en}`) : led === 'S' ? both('Kein Pik: Wirf eine Karte ab', 'No spades: throw off a card') : both(`Kein ${SUIT[led].de}: Stich mit Pik oder wirf ab`, `No ${SUIT[led].en}: trump with a spade or throw off`);
  }

  function tip(state, seat) {
    const { phase, turn, trick, rules } = state; const hand = state.hands[seat]; if (!hand) return null; const pal = state.duo ? mate(state, seat) : -1;
    if (phase === 'karten') {
      const job = jobOf(state, seat); if (!job) return null;
      if (job.to < 0) return both('Du hast zwei Karten mehr als die anderen. Kleine Karten kurzer Farben brauchst du am wenigsten.', 'You have two cards more than the others. Low cards from short suits are the least use.');
      if (state.task.kind === 'nil') return isNil(state, seat) ? both('Gib hohe Pik und hohe Karten kurzer Farben ab. Damit müsstest du stechen.', 'Pass high spades and high cards from short suits. They would win tricks.') : both('Gib kleine Karten, unter denen dein Partner wegtauchen kann. Dein hohes Pik behältst du.', 'Pass low cards your partner can hide behind. Keep your high spades.');
      return rules.weitergeben === 'links' ? both('Gib Karten weg, die du nicht brauchst. Sie gehen an einen Gegner, also keine hohen Pik.', 'Pass cards you do not need. They go to an opponent, so no high spades.') : both('Gib deinem Partner, was ihm hilft: hohe Karten, oder die letzten Karten einer Farbe.', 'Help your partner: pass high cards, or the last cards of a suit.');
    }
    if (turn !== seat) return null; const far = behind(state, seat);
    if (phase === 'blind') return far >= 100 ? both(`Du liegst ${far} Punkte zurück. Blind zählt alles doppelt, ist aber sehr gewagt.`, `You are ${far} points behind. Blind counts double, but it is a big gamble.`) : both('Blind zählt alles doppelt, ist aber sehr gewagt.', 'Blind counts double, but it is a big gamble.');
    if (phase === 'ziehen') return both('Behältst du sie, legst du die nächste ungespielt weg. Willst du sie nicht, bekommst du die nächste.', 'If you keep it, the next card is put aside. If not, the next card is yours.');
    if (phase === 'nachlegen') return both('Erhöh nur, wenn dir die Ansagen der anderen Luft lassen.', 'Raise only if the other bids leave you room.');
    if (phase === 'reizen') {
      if (rules.art === 'mirror') return null; const his = pal >= 0 ? state.bids[pal] : null;
      if (rules.art === 'whiz') return both('Du hast die Wahl zwischen der Zahl deiner Pik und Nil.', 'You may bid the number of your spades, or nil.');
      return his ? both(`Dein Partner hat ${his} angesagt, das zählt zusammen. Zähl Asse, Könige und hohe oder lange Pik.`, `Your partner bid ${his}, and the two bids add up. Count aces, kings and high or long spades.`) : both('Zähl Asse, Könige mit Begleitung und hohe oder lange Pik. Lieber einen Stich zu wenig ansagen als einen zu viel.', 'Count aces, guarded kings and high or long spades. Better bid one too few than one too many.');
    }
    if (phase !== 'spiel') return null; const side = state.team[seat]; const left = need(state, side) - made(state, side); const du = state.duo; const led = trick.length ? group(rules, trick[0].card) : null; const follow = led && hand.some((c) => group(rules, c) === led);
    if (alive(state, seat)) return !trick.length ? both('Du willst keinen Stich. Spiel eine kleine Karte aus.', 'You want no trick at all. Lead a low card.') : follow ? both('Bleib unter der höchsten Karte. Nimm die größte, die noch darunter passt.', 'Stay below the highest card. Use the biggest one that still fits under it.') : both('Du musst nicht stechen. Wirf eine hohe Karte ab, die dir gefährlich werden kann.', 'You need not trump. Throw off a high card that could hurt you.');
    if (pal >= 0 && alive(state, pal)) return both('Dein Partner spielt Nil. Spiel hoch, damit er seine Karten darunter loswird.', 'Your partner is on nil. Play high so that their cards stay underneath.');
    if (state.frei) return both('Diese Runde wird nichts angesagt. Jeder Stich bringt zehn Punkte.', 'No bids in this round. Every trick is worth ten points.');
    if (left > 0) { const more = left === 1 ? both('ein Stich', 'one trick') : both(`${left} Stiche`, `${left} tricks`); if (!trick.length) return !open(state) ? both(`${du ? 'Euch' : 'Dir'} ${left === 1 ? 'fehlt' : 'fehlen'} noch ${more.de}. Pik darfst du erst ausspielen, wenn schon damit gestochen wurde.`, `You need ${more.en} more. You may not lead spades until one has been used to trump.`) : both(`${du ? 'Euch' : 'Dir'} ${left === 1 ? 'fehlt' : 'fehlen'} noch ${more.de}. Asse spielst du am besten früh, solange alle bedienen.`, `You need ${more.en} more. Aces are best led early, while everyone still follows.`);
      if (du && winner(state).seat === pal) return both('Der Stich gehört gerade deinem Partner. Spar deine hohen Karten.', 'Your partner is winning this trick. Save your high cards.');
      return follow ? both(`${du ? 'Euch' : 'Dir'} ${left === 1 ? 'fehlt' : 'fehlen'} noch ${more.de}. Kannst du nicht gewinnen, leg klein.`, `You need ${more.en} more. If you cannot win the trick, play low.`) : both('Mit Pik stichst du jede andere Farbe. Ein kleines genügt oft.', 'A spade beats every other suit. A low one is often enough.'); }
    return rules.sacke === 'null' || rules.sacke === 'plus' ? both('Eure Ansage ist geschafft. Jetzt könnt ihr die Gegner stören.', 'Your bid is made. Now you can upset the others.') : both(`${du ? 'Eure' : 'Deine'} Ansage ist geschafft. Jeder weitere Stich ist ein Überstich, also bleib lieber klein.`, 'Your bid is made. Every further trick is a bag, so rather play low.');
  }

  /** Warum geht diese Karte gerade nicht? */
  function why(state, seat, ok) {
    const out = {}; const { trick, rules } = state; const hand = state.hands[seat]; const first = state.count === 0; const led = trick.length ? group(rules, trick[0].card) : null; const same = led && hand.some((c) => group(rules, c) === led);
    for (const c of hand) {
      if (ok.includes(c)) continue; const g = group(rules, c);
      if (first && rules.erster === 'kreuz' && (!led || led === 'C')) out[c] = lowClub(rules, hand) ? both('Im ersten Stich legt jeder sein kleinstes Kreuz', 'Everyone plays their lowest club to the first trick') : both('Im ersten Stich ist Pik verboten', 'No spades in the first trick');
      else if (!led) out[c] = first && rules.pikerster ? both('Im ersten Stich ist Pik verboten', 'No spades in the first trick') : rules.pikauf === 'erster' ? both('Pik darfst du erst ab dem zweiten Stich ausspielen', 'You may lead spades from the second trick on') : rules.pikauf === 'vierter' ? both('Erst ab dem vierten Stich, oder wenn schon mit Pik gestochen wurde', 'From the fourth trick on, or once a spade has been used to trump') : both('Pik ist noch gesperrt: Erst muss jemand damit stechen', 'Spades are still closed: somebody has to trump first');
      else if (same && g !== led) out[c] = c[0] === led && g === 'S' ? both('Diese Karte zählt als Pik', 'This card counts as a spade') : both(`Du musst ${SUIT[led].de} bedienen`, `You must follow ${SUIT[led].en}`);
      else if (same) out[c] = rules.fordert && trick[0].card === BIG ? both('Der große Joker fordert dein höchstes Pik', 'The big joker calls for your highest spade') : both('Du musst höher spielen, wenn du kannst', 'You must play higher if you can');
      else out[c] = first && rules.pikerster && g === 'S' ? both('Im ersten Stich ist Pik verboten', 'No spades in the first trick') : both('Du musst stechen, wenn du kannst', 'You must trump if you can');
    }
    return out;
  }

  /** Zu dritt gibt es bis zu 18 Stiche. So viele Knöpfe passen auf kein Handy, darum ein Schieber. */
  const slide = (state, x) => (state.each > 13 && x > 0 ? { scale: 'stiche', value: x, label: stiche(x), tone: 'gold', ...(x === Math.floor(state.each / 3) ? { start: true } : {}) } : {});
  const label = (rules, x) => (x === 0 && rules.nil ? both('Nil', 'Nil') : String(x));

  return {
    /* Für ai.js */
    group, height, playable, bidsFor, blindFor, need, made, isNil, score, open, mate, BIG,

    setup(ctx) {
      const n = ctx.players; const duo = !!ctx.teams; const o = ctx.options; const empty = Array.from({ length: n }, () => []); const jokers = TOP[o.karten].includes(BIG);
      const rules = { art: o.art === 'suicide' && !duo ? 'klassisch' : o.art, karten: o.karten, reste: jokers ? o.reste : 'raus', zuzweit: o.zuzweit, weitergeben: o.weitergeben === 'partner' && !duo ? 'nie' : o.weitergeben, neugeben: o.neugeben, mindest: duo ? o.mindest : 0, haken: o.haken, keineeins: o.keineeins, nachlegen: o.nachlegen, blindansage: o.blindansage, bemo: o.bemo, nil: o.nil, nilab: o.nilab, niltausch: duo ? o.niltausch : 0, blindnil: o.blindnil, blindtausch: duo ? o.blindtausch : 0, nilstiche: o.nilstiche === 'partner' && !duo ? 'sacke' : o.nilstiche, nilreisst: o.nilreisst && duo, doppelnil: o.doppelnil, pikauf: o.pikauf, erster: o.erster, pikerster: o.pikerster, stechzwang: o.stechzwang, fordert: o.fordert && jokers, sacke: o.sacke, zehn: o.zehn, ueber: o.ueber, fehlt: o.fehlt, jeder: o.jeder && duo, genau: o.genau, letzter: o.letzter, boston: o.boston, reihe: o.reihe, verloren: o.verloren };
      if (!rules.nil && (rules.art === 'whiz' || rules.art === 'suicide')) rules.nil = 100;                    // beide Spielarten leben vom Nil
      const team = ctx.teams ? ctx.teams.slice() : empty.map((_, i) => i); const sides = Math.max(...team) + 1; const old = ctx.carry?.sacke?.length === sides ? ctx.carry : null;
      const state = {
        phase: 'start', stage: 0, queue: [], task: null, hands: empty, turn: null, trick: [], last: null, count: 0, broken: false, played: empty.map(() => []), offen: null, dealer: ctx.dealer, team, duo, rules, frei: o.ersteohne && ctx.round === 1,
        bids: empty.map(() => null), blind: empty.map(() => false), skip: empty.map(() => false), seen: empty.map(() => true), tricks: empty.map(() => 0), pik: empty.map(() => null), bemo: Array(sides).fill(0), lauf: { side: -1, n: 0 },
        sum: (ctx.totals || empty.map(() => 0)).slice(), goal: ctx.goal || 0, sacke: old ? old.sacke.slice() : Array(sides).fill(0), tief: old ? old.tief.slice() : Array(sides).fill(0),
      };
      deal(state, kit.shuffle(pack(ctx.manifest, rules, n), ctx.rng)); ctx.emit({ type: 'deal' }); go(state, ctx, 0); return state;
    },

    turn(state) {
      if (state.phase === 'karten') return state.task.list.filter((x) => !x.done).map((x) => x.from);
      return ['stich', 'ende'].includes(state.phase) || this.auto(state) ? null : state.turn;
    },

    auto(state) {
      if (state.phase === 'stich') return { id: 'stich', delay: 1000 };
      if (state.phase === 'reizen' && state.rules.art === 'mirror' && !state.rules.bemo && !poor(state, state.turn)) return { id: 'spiegel', delay: 900 };   // hier gibt es nichts zu entscheiden
      return null;
    },

    legal(state, seat) {
      const { phase, rules } = state;
      if (phase === 'karten') {
        const job = jobOf(state, seat); if (!job) return []; const wahl = state.wahl[seat];
        const list = state.hands[seat].filter((c) => wahl.length < job.k || wahl.includes(c)).map((card) => ({ id: `wahl:${card}`, card, selected: wahl.includes(card) }));
        if (wahl.length === job.k) list.push({ id: 'geben', label: job.to < 0 ? both('Weglegen', 'Put aside') : job.k === 1 ? both('Karte weitergeben', 'Pass the card') : both('Karten weitergeben', 'Pass the cards'), tone: 'gold' });
        return list;
      }
      if (seat !== state.turn || phase === 'stich' || phase === 'ende') return [];
      if (phase === 'spiel') return playable(state, seat).map((card) => ({ id: `play:${card}`, card }));
      if (phase === 'ziehen') return [{ id: 'behalten', label: both('Behalten', 'Keep it'), tone: 'gold', order: 0 }, { id: 'weg', label: both('Lieber die nächste', 'Take the next one'), tone: 'blue', order: 1 }];
      if (phase === 'blind') return [{ id: 'sehen', label: both('Karten ansehen', 'Look at my cards'), tone: 'gold', pace: 0.3 }, ...blindFor(state, seat).map((x) => ({ id: `blind:${x}`, label: x || !rules.nil ? String(x) : both('Blindes Nil', 'Blind nil'), tone: x ? 'blue' : 'red', ...(x ? { group: state.duo ? both('Blind für euch beide ansagen', 'Bid blind for both of you') : both('Blind ansagen', 'Bid blind') } : {}) }))];
      if (phase === 'nachlegen') { const { ok } = bidsFor(state, seat, true); return [...(mayStay(state, seat, ok) ? [{ id: 'bleiben', label: both('So lassen', 'Leave it'), tone: 'gold', pace: 0.5, order: -1 }] : []), ...ok.map((x) => ({ id: `erhoehen:${x}`, label: String(x), tone: 'blue', order: x, ...slide(state, x) }))]; }
      const list = bidsFor(state, seat).ok.map((x) => ({ id: `bid:${x}`, label: label(rules, x), tone: x === 0 && rules.nil ? 'red' : 'blue', order: x, ...slide(state, x) }));
      if (rules.bemo && !state.bemo[state.team[seat]]) for (const k of [6, 9]) list.push({ id: `bemo:${k}`, label: both(`Die ersten ${k} Stiche`, `The first ${k} tricks`), quiet: true, tone: 'muted', order: 90 + k });
      if (poor(state, seat)) list.push({ id: 'neu', label: both('Neu geben lassen', 'Ask for a new deal'), quiet: true, tone: 'gold', order: 89 });
      return list;
    },

    /** Gesperrte Ansagen stehen ohne Spielhilfe an ihrem gewohnten Platz. */
    tempting(state, seat) {
      if (seat !== state.turn || !['reizen', 'nachlegen'].includes(state.phase) || ['mirror', 'whiz'].includes(state.rules.art)) return [];
      const more = state.phase === 'nachlegen'; return bidsFor(state, seat, more).no.map(({ x, why: reason }) => ({ id: `${more ? 'erhoehen' : 'bid'}:${x}`, label: label(state.rules, x), tone: x === 0 && state.rules.nil ? 'red' : 'blue', order: x, ...slide(state, x), why: reason }));
    },

    apply(state, seat, id, ctx) {
      const [verb, arg] = id.split(':'); const { rules } = state;
      if (verb === 'play') put(state, seat, arg, ctx); else if (verb === 'stich') collect(state, ctx);
      else if (verb === 'wahl') state.wahl[seat] = state.wahl[seat].includes(arg) ? state.wahl[seat].filter((c) => c !== arg) : [...state.wahl[seat], arg];
      else if (verb === 'geben') { jobOf(state, seat).done = true; if (state.task.list.every((x) => x.done)) handOver(state, ctx); }
      else if (verb === 'behalten' || verb === 'weg') {
        const second = state.stock.shift(); const [mine, away] = verb === 'behalten' ? [state.offen, second] : [second, state.offen];
        state.hands[seat] = sorted(rules, [...state.hands[seat], mine]); state.neu[seat] = [mine]; state.out.push({ card: away, by: seat }); state.offen = null; const to = (seat + 1) % size(state);
        if (state.hands[to].length < state.each) { state.offen = state.stock.shift(); state.turn = to; state.queue = [to]; } else { state.out.push(...state.stock.map((card) => ({ card, by: null }))); state.stock = []; go(state, ctx, state.stage + 1); }
      } else if (verb === 'sehen') { state.seen[seat] = true; next(state, ctx); }
      else if (verb === 'blind') {
        const x = Number(arg); state.seen[seat] = true; say(state, seat, x, ctx, true);
        if (x && state.duo) { const pal = mate(state, seat); state.skip[pal] = true; state.seen[pal] = true; state.queue = state.queue.filter((i) => i !== pal); }   // eine blinde Ansage gilt für beide
        next(state, ctx);
      } else if (verb === 'bid') { say(state, seat, Number(arg), ctx); next(state, ctx); }
      else if (verb === 'spiegel') { const i = state.turn; say(state, i, bidsFor(state, i).ok[0], ctx); next(state, ctx); }
      else if (verb === 'bleiben') { ctx.emit({ type: 'say', seat, sound: 'pass', text: both('Ich bleibe dabei', 'I stay') }); next(state, ctx); } else if (verb === 'erhoehen') { say(state, seat, Number(arg), ctx); next(state, ctx); }
      else if (verb === 'bemo') { state.bemo[state.team[seat]] = Number(arg); ctx.emit({ type: 'say', seat, sound: 'announce', text: both(`Die ersten ${arg}!`, `The first ${arg}!`) }); }
      else if (verb === 'neu') { ctx.emit({ type: 'say', seat, sound: 'swap', text: both('Neu geben, bitte', 'New deal, please') }); state.bids = state.bids.map(() => null); state.blind = state.blind.map(() => false); state.skip = state.skip.map(() => false); state.seen = state.seen.map(() => true); state.bemo = state.bemo.map(() => 0); deal(state, kit.shuffle(pack(ctx.manifest, rules, size(state)), ctx.rng)); ctx.emit({ type: 'deal' }); go(state, ctx, 0); }
    },

    explain(state, seat, id) {
      const [verb, arg] = id.split(':'); const { rules, trick } = state; const hand = state.hands[seat]; const pal = state.duo ? mate(state, seat) : -1; const h = (c) => height(rules, c); const g = (c) => group(rules, c);
      if (verb === 'sehen') return both('blind ist hier zu gewagt', 'blind is too risky here'); if (verb === 'blind') return both('nur so könnt ihr noch aufholen', 'it is the only way to catch up');
      if (verb === 'behalten') return g(state.offen) === 'S' ? both('Pik ist Trumpf', 'spades are trumps') : both('hohe Karten holen Stiche', 'high cards win tricks'); if (verb === 'weg') return both('die nächste ist im Schnitt besser', 'the next one is better on average');
      if (verb === 'geben') return both('die brauchst du am wenigsten', 'you need these the least'); if (verb === 'bleiben') return both('mehr gibt dein Blatt nicht her', 'your hand is not worth more'); if (verb === 'neu') return both('mit diesem Blatt ist wenig zu holen', 'there is little to win with this hand'); if (verb === 'bemo') return both('du hast genug hohe Karten für den Anfang', 'you have enough high cards for the start');
      if (verb === 'bid' || verb === 'erhoehen') { const x = Number(arg); return x === 0 && rules.nil ? both('mit diesen Karten kannst du dich wegducken', 'with these cards you can duck every trick') : both('so viele Stiche sind im Schnitt drin', 'that is about what this hand takes'); }
      if (verb === 'wahl') { if (state.wahl[seat].includes(arg)) return both('die behältst du besser', 'you had better keep that one'); return h(arg) > 8 ? (isNil(state, seat) || state.task.to < 0 ? both('die würde dir einen Stich einbringen', 'it would win a trick for you') : both('die hilft deinem Partner', 'it helps your partner')) : hand.filter((c) => g(c) === g(arg)).length < 3 ? both(`dann hast du bald kein ${SUIT[g(arg)].de} mehr`, `then you will soon be out of ${SUIT[g(arg)].en}`) : both('die brauchst du am wenigsten', 'you need it the least'); }
      if (verb !== 'play') return null; const side = state.team[seat]; const left = need(state, side) - made(state, side); const others = state.hands.flat().concat(state.out.map((x) => x.card)); const boss = !others.some((c) => !hand.includes(c) && g(c) === g(arg) && h(c) > h(arg));
      if (!trick.length) { if (alive(state, seat)) return both('klein, damit ihn ein anderer nimmt', 'low, so that somebody else takes it'); if (pal >= 0 && alive(state, pal)) return h(arg) > 7 ? both('hoch, damit dein Partner darunter bleibt', 'high, so that your partner stays below') : both('da kann dein Partner drunter bleiben', 'your partner can stay below that'); if (left <= 0) return both('eure Ansage steht, jetzt lieber keine Stiche mehr', 'your bid is safe, so rather no more tricks'); return boss ? g(arg) === 'S' ? both('höher geht es nicht, und es zieht den anderen Pik', 'nothing beats it, and it draws spades') : both('die höchste Karte der Farbe', 'the highest card of the suit') : hand.filter((c) => g(c) === g(arg)).length < 3 ? both(`dann bist du ${SUIT[g(arg)].de} bald los und kannst stechen`, `you will soon be out of ${SUIT[g(arg)].en} and can trump`) : both('damit verrätst und verlierst du am wenigsten', 'it gives away the least'); }
      const best = winner(state); const wins = beats(rules, arg, best.card); const last = trick.length === size(state) - 1;
      if (wins) return alive(state, seat) ? both('darunter kommst du leider nicht', 'you cannot get below it') : pal >= 0 && best.seat === pal && alive(state, pal) ? both('so rettest du das Nil deines Partners', 'this rescues your partner’s nil') : last ? both('damit gehört der Stich dir', 'this wins the trick') : g(arg) === 'S' && g(trick[0].card) !== 'S' ? both('du stichst mit Trumpf', 'you trump it') : both('damit liegst du vorn', 'this puts you ahead');
      if (g(arg) !== g(trick[0].card)) return h(arg) > 8 && (alive(state, seat) || left <= 0) ? both('so wirst du eine gefährliche Karte los', 'this gets rid of a dangerous card') : both('die brauchst du nicht mehr', 'you do not need it any more');
      return best.seat === pal && !alive(state, pal) ? both('der Stich gehört schon deinem Partner', 'your partner is already winning it') : alive(state, seat) || left <= 0 ? both('damit bleibst du drunter', 'this stays below') : both('gewinnen kannst du ihn nicht, also klein', 'you cannot win it, so play low');
    },

    view(state, seat) {
      const { phase, hands, rules, trick, team, duo } = state; const over = phase === 'ende'; const n = hands.length; const blindMe = seat >= 0 && !state.seen[seat];
      const special = (c) => (c === BIG ? { mark: both('groß', 'big') } : c === SMALL && TOP[rules.karten].includes(c) ? { mark: both('klein', 'small') } : TOP[rules.karten].includes(c) && c[0] !== 'S' ? { mark: both('Pik', 'spade') } : {});
      const face = (c) => show(c, (state.neu[seat] || []).includes(c) && phase !== 'ziehen' ? { mark: both('neu', 'new') } : special(c));
      const zones = hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat && !blindMe ? h.map(face) : over ? h.map((c) => show(c)) : hide(h.length, `h${i}-`) }));
      if (phase === 'ziehen') { zones.push({ id: 'stock', kind: 'stack', keep: true, count: state.stock.length, cards: hide(Math.min(1, state.stock.length), 'stock'), label: both('Stapel', 'Stock') }); zones.push({ id: 'offen', kind: 'row', keep: true, cards: state.offen ? (seat === state.turn ? [show(state.offen, { from: 'stock', ...special(state.offen) })] : hide(1, 'offen')) : [], label: both('gezogen', 'drawn') }); }
      else zones.push({ id: 'trick', kind: 'trick', cards: trick.map((t) => show(t.card, { by: t.seat })) });
      const play = phase === 'spiel' || phase === 'stich'; const any = state.sum.some((x) => x);
      const seats = hands.map((h, i) => {
        const badges = []; const nil = isNil(state, i); const pre = state.blind[i] ? both('blind ', 'blind ') : both('', '');
        if (state.frei) badges.push({ text: stiche(state.tricks[i]), tone: 'muted' });
        else if (state.bids[i] === null) { if (state.skip[i]) badges.push({ text: play || over ? stiche(state.tricks[i]) : both('sagt nichts an', 'does not bid'), tone: 'muted' }); else if (phase === 'reizen' || phase === 'blind') badges.push({ text: i === state.turn ? both('sagt an', 'bidding') : both('noch nichts', 'no bid yet'), tone: 'muted' }); }
        else if (nil) badges.push({ text: state.tricks[i] ? both(`Nil geplatzt (${state.tricks[i]})`, `nil broken (${state.tricks[i]})`) : both(`${pre.de}Nil`, `${pre.en}Nil`), tone: state.tricks[i] ? 'red' : 'gold' });
        else badges.push(play || over ? { text: both(`${state.tricks[i]} von ${state.bids[i]}`, `${state.tricks[i]} of ${state.bids[i]}`), tone: state.tricks[i] < state.bids[i] ? 'blue' : state.tricks[i] === state.bids[i] ? 'green' : 'muted' } : { text: both(`${pre.de}${stiche(state.bids[i]).de}`, `${pre.en}${stiche(state.bids[i]).en}`), tone: 'blue' });
        if (!duo && any) badges.push({ text: both(`ges. ${minus(state.sum[i])}`, `total ${minus(state.sum[i])}`), tone: 'muted' });
        return { cards: h.length, tricks: state.tricks[i], badges };
      });
      const facts = []; const said = kit.sum(state.bids, (b) => b || 0); const mine = seat >= 0 ? team[seat] : 0; const bagged = rules.sacke === 'zehn' || rules.sacke === 'fuenf';
      if (rules.pikauf !== 'immer') facts.push({ label: both('Pik', 'Spades'), value: open(state) ? both('offen', 'open') : both('noch gesperrt', 'still closed'), icon: 'S' }); else facts.push({ label: both('Trumpf', 'Trumps'), value: both('Pik', 'spades'), icon: 'S' });
      if (!state.frei && phase !== 'ziehen' && state.bids.some((b) => b !== null)) facts.push({ label: both('Angesagt', 'Bids'), value: both(`${said} von ${state.each}`, `${said} of ${state.each}`) });
      if (bagged && state.sacke.some((x) => x)) facts.push({ label: both('Überstiche', 'Bags'), value: duo ? `${state.sacke[mine]} : ${state.sacke[1 - mine]}` : String(state.sacke[mine]) });
      const meters = duo && play && !state.frei ? [mine, 1 - mine].map((t) => ({ label: t === mine && seat >= 0 ? both(`Ihr: ${need(state, t)} angesagt`, `You: bid ${need(state, t)}`) : both(`${seat >= 0 ? 'Gegner' : names(state, t)}: ${need(state, t)} angesagt`, `${seat >= 0 ? 'They' : names(state, t)}: bid ${need(state, t)}`), value: made(state, t), max: state.each, ...(need(state, t) ? { goal: need(state, t) } : {}), mine: t === mine })) : [];
      const ok = phase === 'spiel' && state.turn === seat ? playable(state, seat) : null;
      return {
        phase: play ? 'play' : over ? 'ende' : 'bid', prompt: prompt(state, seat), tip: tip(state, seat), seats, zones, facts, meters, ...(ok ? { why: why(state, seat, ok) } : {}),
        ...(duo && any ? { score: { left: minus(sumOf(state, mine)), right: minus(sumOf(state, 1 - mine)), op: ':', leftLabel: seat >= 0 ? both('Ihr', 'You') : both(names(state, mine), names(state, mine)), rightLabel: seat >= 0 ? both('Gegner', 'They') : both(names(state, 1 - mine), names(state, 1 - mine)) } } : {}),
        ...(phase === 'reizen' && rules.art !== 'mirror' ? { plain: both('Wie viele Stiche schaffst du?', 'How many tricks will you take?') } : {}),
        ...(state.last ? { lastTrick: { winner: state.last.winner, cards: state.last.cards.map((t) => show(t.card, { by: t.seat })) } } : {}),
      };
    },

    result(state) {
      if (state.phase !== 'ende') return null; const { sides, over } = score(state); const pts = state.team.map((t) => sides[t].points); const top = Math.max(...pts); const { duo } = state;
      const lines = sides.flatMap((x) => x.lines.map((l) => ({ label: l.label, value: l.value }))); const best = sides.filter((x) => x.points === top);
      const feats = state.team.map((t, i) => { const x = sides[t]; return state.foul == null && !state.frei ? [x.exact && x.need > 0 && !x.lost.length && 'genau', x.nils.includes(i) && !x.lost.includes(i) && 'nil', x.nils.includes(i) && !x.lost.includes(i) && state.blind[i] && 'blind', state.bids[i] > 4 && state.tricks[i] >= state.bids[i] && 'viel', x.ok && sides.some((y) => y.side !== t && !y.ok) && 'gesetzt'].filter(Boolean) : []; });
      const title = state.foul != null ? both(`Foul: ${s(state.foul)}`, `Foul: ${s(state.foul)}`) : best.length > 1 ? both('Gleichstand in dieser Runde', 'A tied round') : both(`Beste Runde: ${names(state, best[0].side, ' und ')}`, `Best round: ${names(state, best[0].side, ' and ')}`);
      return {
        points: pts, winners: state.team.map((_, i) => i).filter((i) => pts[i] === top), title, lines, ...(feats.some((f) => f.length) ? { feats } : {}), ...(over ? { matchOver: true } : {}),
        carry: { sacke: sides.map((x) => x.bags), tief: sides.map((x) => x.low) },
        ...(state.foul != null ? { notes: [both(`${s(state.foul)} hat falsch gespielt. ${duo ? 'Diese Seite verfehlt ihre Ansage' : 'Die Ansage gilt als verfehlt'}, die anderen haben ihre geschafft.`, `${s(state.foul)} played a wrong card. That bid counts as missed, and everyone else’s as made.`)] } : {}),
        heads: pts.map((p) => (duo ? both(`${plus(p)} für euch`, `${plus(p)} for you two`) : both(`${plus(p)} Punkte`, `${plus(p)} points`))),
      };
    },

    /** Spielhilfe „Foul“: Eine falsche Karte beendet die Runde, die Ansage gilt als verfehlt. */
    foul(state, seat) { if (state.phase === 'spiel') { state.foul = seat; state.phase = 'ende'; state.turn = null; } },

    /** Mischt neu, was seat nicht wissen kann: fremde Hände, den Stapel und was verdeckt weggelegt wurde. */
    determinize(state, seat, rng) {
      const x = kit.clone(state); const { rules } = state; const n = size(state); const blindMe = seat >= 0 && !state.seen[seat]; const slots = [];
      for (let i = 0; i < n; i++) if (i !== seat || blindMe) { const sure = blindMe && i === seat ? [] : state.hands[i].filter((c) => state.known[i][c] === seat && seat >= 0); slots.push({ i, sure, cards: state.hands[i].filter((c) => !sure.includes(c)), pik: i === seat ? null : state.pik[i] === null ? null : state.pik[i] - sure.filter((c) => group(rules, c) === 'S').length }); }
      const hidden = state.out.map((o, k) => ({ o, k })).filter(({ o }) => seat < 0 || o.by !== seat); const drawn = state.offen && seat !== state.turn ? [state.offen] : [];
      slots.push({ i: -1, sure: [], cards: [...hidden.map(({ o }) => o.card), ...state.stock, ...drawn], pik: null });
      const g = (c) => group(rules, c); const may = (k, c) => { const l = slots[k].i >= 0 && state.lim[slots[k].i][g(c)]; if (!l) return true; const h = height(rules, c); return h >= l[0] && h <= l[1]; };
      const pool = slots.flatMap((y) => y.cards); const deal2 = () => {
        if (!slots.some((y) => y.pik !== null)) return spread(pool, slots.map((y) => y.cards.length), may, rng);
        // Wer seine Pik verraten hat, bekommt genau so viele. Der Rest wird danach verteilt.
        const pik = pool.filter((c) => g(c) === 'S'); const sure = slots.map((y) => y.pik); const rest = pik.length - kit.sum(sure, (q) => q || 0); if (rest < 0) return null;
        const free = slots.map((_, k) => k).filter((k) => sure[k] === null); const one = spread(pik, [...sure.map((q) => q || 0), rest], (k, c) => (k === slots.length ? free.some((f) => may(f, c)) : sure[k] !== null && may(k, c)), rng); if (!one) return null;
        const two = spread([...one[slots.length], ...pool.filter((c) => g(c) !== 'S')], slots.map((y, k) => y.cards.length - (sure[k] || 0)), (k, c) => (sure[k] === null || g(c) !== 'S') && may(k, c), rng); return two && slots.map((_, k) => (sure[k] === null ? two[k] : [...one[k], ...two[k]]));
      };
      let got = null; for (let k = 0; k < 4 && !got; k++) got = deal2();
      if (!got) {                                                              // sehr enge Lage: von der echten Verteilung aus gründlich weitertauschen, das geht immer auf
        got = slots.map((y) => y.cards.slice()); const full = got.map((_, k) => k).filter((k) => got[k].length);
        for (let k = 0; k < 500; k++) { const a = rng.pick(full); const b = rng.pick(full); if (a === b) continue; const p = rng.int(got[a].length); const q = rng.int(got[b].length); const c = got[a][p]; const d = got[b][q]; if (may(b, c) && may(a, d) && ((slots[a].pik === null && slots[b].pik === null) || (g(c) === 'S') === (g(d) === 'S'))) { got[a][p] = d; got[b][q] = c; } }
      }
      slots.forEach((y, k) => { if (y.i >= 0) { const { i } = y; x.hands[i] = sorted(rules, [...y.sure, ...got[k]]); if (i === seat) return; x.known[i] = Object.fromEntries(y.sure.map((c) => [c, seat])); x.neu[i] = []; x.wahl[i] = []; const job = jobOf(state, i); const done = state.phase === 'karten' && state.task.list.find((z) => z.from === i && z.done); if (done && !job) x.wahl[i] = kit.shuffle(x.hands[i], rng).slice(0, done.k); } });
      const rest = kit.shuffle(got.at(-1), rng); hidden.forEach(({ k }) => { x.out[k] = { ...x.out[k], card: rest.pop() }; }); if (drawn.length) x.offen = rest.pop(); x.stock = rest; return x;
    },
  };
};
