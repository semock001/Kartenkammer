/*
 * KI für Rommé. Sie sieht nur, was ein Mensch auf ihrem Platz auch sieht: die eigene Hand, die
 * Auslagen, die Ablage und welche Karten andere offen aufgenommen haben.
 *
 * Ein Zug besteht aus Vorhaben: { cards, act }. cards sind die Karten, die dafür gewählt sein
 * müssen, act ist der Knopf danach. choose() wird für jeden Tipp neu gefragt und rechnet ohne
 * echten Zufall, deshalb verfolgt sie ein Vorhaben bis zum Ende.
 *
 * Stufe 1 übersieht Auslagen und wirft gern das Falsche ab. Stufe 2 spielt ordentlich nach
 * Faustregeln. Stufe 3 zählt mit, welche Karten noch kommen können, und achtet auf den Nächsten.
 */
export default (kit) => {
  const { SUITS } = kit;
  let last = { key: '', goal: null };       // das Vorhaben gilt, bis sich Hand oder Tisch ändern

  return {
    choose({ legal, seat, level, game, sample }) {
      const T = game.tools; const state = sample();
      const can = new Set(legal.map((a) => a.id));
      if (state.phase === 'draw') return can.has('ablage') && wantsOpen(T, state, seat, level) ? 'ablage' : 'stapel';

      if (state.phase === 'klopfen') return wantsKnock(T, state, seat, level) ? 'klopfen' : 'lassen';

      const key = JSON.stringify([seat, level, state.turns, state.must, state.hands[seat], state.melds, state.pile.length, state.known, state.rules]);
      if (key !== last.key) last = { key, goal: plan(T, state, seat, level) };
      return step(state, seat, last.goal, can, game);
    },
  };

  /* ---------------------------------------------------------------- */
  /* Vom Vorhaben zum nächsten Tipp                                     */
  /* ---------------------------------------------------------------- */
  function step(state, seat, { cards, act }, can, game) {
    const { pick } = state; const inside = pick.every((c) => cards.includes(c));
    if (inside && pick.length === cards.length && can.has(act)) return act;
    if (cards.length > 1 && can.has('fertige')) {
      const quick = game.tools.ready(state, seat).cards;
      if (quick.length === cards.length && quick.every((c) => cards.includes(c))) return 'fertige';
    }
    for (const c of cards) {
      if (pick.includes(c)) continue;
      const next = kit.clone(state); game.apply(next, seat, `wahl:${c}`, { rng: null, emit() {} });
      if (next.pick.every((x) => cards.includes(x)) && (next.pick.length > pick.length || !inside)) return `wahl:${c}`;
    }
    return can.has('leeren') ? 'leeren' : pick.length ? `wahl:${pick.at(-1)}` : `wahl:${cards[0]}`;
  }

  /* ---------------------------------------------------------------- */
  /* Was nehme ich mir vor?                                             */
  /* ---------------------------------------------------------------- */
  function plan(T, state, seat, level) {
    const hand = state.hands[seat]; const out = state.out[seat]; const min = out ? 0 : state.rules.first;
    // Laune: Was wird übersehen? Hängt nur am Zug, damit sie während eines Zugs gleich bleibt.
    const mood = kit.makeRng(state.turns * 7919 + seat * 101 + hand.length * 13 + 5);
    const lazy = (one, two = 0) => !state.must && mood() < (level === 1 ? one : level === 2 ? two : 0);

    // Kann ich jetzt Schluss machen?
    if (level > 1) { const win = goOut(T, hand, out ? state.melds : null, min, state, level === 3 ? 160 : 1); if (win) return win; }

    if (out && level > 1 && state.rules.swap && !lazy(1, 0.5)) {
      for (const m of state.melds) { const c = hand.find((x) => T.swap(m, x)); if (c) return { cards: [c], act: `tausch:${m.id}` }; }
    }
    // Auslegen
    const p = T.ready(state, seat);
    if (p && !lazy(out ? 0.35 : 0.4, 0.12)) return { cards: p.cards, act: 'auslegen' };
    if (state.must) return p ? { cards: p.cards, act: 'auslegen' } : { cards: [], act: 'zurueck' };

    // Anlegen: echte Karten immer, Joker nur, wenn es eng wird
    if (out) {
      const press = level === 3 ? danger(state, seat) <= 2 : level === 2;
      for (const c of hand.slice().sort((a, b) => T.cost(b) - T.cost(a))) {
        if (T.isJoker(c) && !press) continue;
        const m = state.melds.find((x) => T.extend(x, [c]));
        if (m && !lazy(0.5, 0.35)) return { cards: [c], act: state.rules.swap && T.swap(m, c) ? `tausch:${m.id}` : `an:${m.id}` };
      }
    }
    return { cards: [discard(T, state, seat, level, mood)], act: 'abwerfen' };
  }

  /** Kleinste Hand unter den Gegnern, die schon ausgelegt haben. */
  function danger(state, seat) {
    return Math.min(14, ...state.hands.map((h, i) => (i === seat ? 14 : state.out[i] ? h.length : 14)));
  }

  /** Sucht eine Folge aus Auslegen, Anlegen und Tauschen, nach der höchstens eine Karte übrig ist. Liefert den ersten Schritt. */
  function goOut(T, hand, melds, min, state, limit) {
    const seen = new Set(); let nodes = 0;
    const search = (cards, table) => {
      if (cards.length <= 1) return { done: true };
      const key = `${cards.slice().sort().join()}|${table.map((m) => m.cards.length).join()}`;
      if (seen.has(key) || ++nodes > limit) return null;
      seen.add(key);
      const full = T.solve(cards, T.FULL);
      if (full && full.melds.length && full.cards.length >= cards.length - 1) return { cards: full.cards, act: 'auslegen' };
      if (!table.length) return null;
      const order = cards.slice().sort((a, b) => T.isJoker(a) - T.isJoker(b) || T.cost(b) - T.cost(a)); let joker = false;
      for (const c of order) {
        if (T.isJoker(c)) { if (joker) continue; joker = true; }
        for (const m of table) {
          const trade = state.rules.swap ? T.swap(m, c) : null; const meld = trade ? trade.meld : T.extend(m, [c]);
          if (!meld) continue;
          const rest = cards.filter((x) => x !== c); if (trade) rest.push(trade.joker);
          if (search(rest, table.map((x) => (x === m ? meld : x)))) return { cards: [c], act: `${trade ? 'tausch' : 'an'}:${m.id}` };
          if (!T.isJoker(c)) break;
        }
      }
      return null;
    };
    if (melds) { const s = search(hand, melds); return s?.done ? null : s; }
    // Noch nichts ausgelegt: erst die Erstauslage, dann weitersehen.
    const must = state.must ? { must: state.must } : {};
    for (const g of [T.FULL, T.BEST, T.MOST]) {
      const p = T.solve(hand, { ...g, ...must });
      if (!p || !p.melds.length || p.points < min) continue;
      const rest = hand.filter((c) => !p.cards.includes(c));
      if (rest.length <= 1 || search(rest, [...state.melds, ...p.melds.map((m, i) => ({ id: `neu${i}`, ...m }))])) return { cards: p.cards, act: 'auslegen' };
    }
    return null;
  }

  /* ---------------------------------------------------------------- */
  /* Ziehen und Abwerfen                                                */
  /* ---------------------------------------------------------------- */
  function wantsOpen(T, state, seat, level) {
    const card = state.pile.at(-1); const hand = state.hands[seat]; const all = [...hand, card];
    const mood = kit.makeRng(state.turns * 6151 + seat * 17 + 3);
    if (mood() < [0, 0.4, 0.2, 0][level]) return false;
    if (T.isJoker(card) && hand.length > 2) return true;
    if (state.out[seat] && state.melds.some((m) => T.extend(m, [card]) || (state.rules.swap && T.swap(m, card)))) return true;
    if (T.solve(all, T.BEST)?.cards.includes(card)) return true;
    if (!state.out[seat] && !state.rules.free) return true;                          // erlaubt heißt: Damit reicht es zum Auslegen
    if (level < 3) return false;
    const eye = watch(T, state, seat);
    const now = rate(T, hand, state, seat, eye);
    const then = Math.min(...hand.map((c) => rate(T, all.filter((x) => x !== c), state, seat, eye).v));
    return then < now.v - now.gain * 3 - 1;                                          // sonst lieber der Stapel: Dort liegen auch Joker
  }

  /** Klopfen bringt die offene Karte und eine unbekannte dazu. Lohnt sich das? */
  function wantsKnock(T, state, seat, level) {
    const card = state.pile.at(-1); const hand = state.hands[seat]; const near = danger(state, seat);
    const mood = kit.makeRng(state.turns * 4327 + seat * 29 + 11);
    if (mood() < [0, 0.6, 0.25, 0][level]) return false;
    if (T.isJoker(card)) return near > 1;
    if (level < 3) return near > 3 && hand.length > 3 && !!T.solve([...hand, card], T.BEST)?.cards.includes(card);
    const eye = watch(T, state, seat); let penalty = 0;
    for (const f in eye.left) penalty += eye.left[f] * (f === 'X' ? -12 : T.cost(`${f}.9`)) / eye.total;
    return rate(T, [...hand, card], state, seat, eye).v + penalty < rate(T, hand, state, seat, eye).v - 1;
  }

  function discard(T, state, seat, level, mood) {
    const hand = state.hands[seat]; const real = hand.filter((c) => !T.isJoker(c));
    const free = hand.filter((c) => c !== state.taken || hand.length === 1);
    const melded = T.solve(hand, T.BEST)?.cards || [];
    let choice = free.filter((c) => !T.isJoker(c) && !melded.includes(c));
    if (!choice.length) choice = free.filter((c) => !T.isJoker(c));
    if (!choice.length) return free[0];
    let best = choice[0]; let low = Infinity;
    const eye = level === 3 ? watch(T, state, seat) : null;
    for (const c of choice.slice().sort()) {
      const rest = hand.filter((x) => x !== c); let v;
      if (level === 3) v = rate(T, rest, state, seat, eye).v + gift(T, c, state, seat, eye);
      else v = links(T, c, real) * (level === 1 ? 1.5 : 3) - T.cost(c) * (level === 1 ? 0.4 : 0.6) + mood() * (level === 1 ? 12 : 10);
      if (v < low) { low = v; best = c; }
    }
    return best;
  }

  /** Faustregel: Wie viele Nachbarn hat eine Karte auf der Hand? */
  function links(T, card, hand) {
    let n = 0;
    for (const c of hand) {
      if (c === card || kit.face(c) === kit.face(card)) continue;
      if (c[1] === card[1]) n += 1;
      else if (c[0] === card[0]) { const d = Math.min(Math.abs(T.pos(c) - T.pos(card)), Math.abs((T.pos(c) % 13) - (T.pos(card) % 13))); if (d === 1) n += 1; else if (d === 2) n += 0.6; }
    }
    return n;
  }

  /** Was noch kommen kann: alle Karten minus Hand, Auslagen, Ablage und offen Aufgenommenes. */
  function watch(T, state, seat) {
    const left = {}; let total = 0;
    for (const s of SUITS) for (const r of kit.RANKS) left[s + r] = 2;
    left.X = 6;
    const gone = [...state.hands[seat], ...state.pile, ...state.melds.flatMap((m) => m.cards), ...state.known.flatMap((k, i) => (i === seat ? [] : k))];
    for (const c of gone) left[T.isJoker(c) ? 'X' : kit.face(c)] -= 1;
    for (const f in left) total += left[f];
    const low = danger(state, seat);
    return { left, total: Math.max(1, total), low, ahead: low <= 2 ? 1 : low <= 5 ? 5 : 10 };
  }

  /**
   * Bewertet eine Hand nach dem Abwerfen (kleiner ist besser): was sie kostet, abzüglich dessen,
   * was die nächsten Karten im Schnitt bringen. Geht alle Karten durch, die noch kommen können.
   */
  function rate(T, hand, state, seat, eye) {
    const out = state.out[seat]; const min = out ? 0 : state.rules.first;
    const split = (cards) => {
      const p = T.solve(cards, T.BEST); const rest = cards.filter((c) => !p.cards.includes(c)); let dead = 0; let high = 0;
      for (const c of rest) { const n = T.isJoker(c) ? (eye.low <= 2 ? 20 : 4) : T.cost(c); dead += n; if (n > high) high = n; }
      return { dead, high, rest, points: p.points, used: p.cards };
    };
    const now = split(hand); let gain = 0;
    const suits = {}; const ranks = new Set();
    for (const c of hand) if (!T.isJoker(c)) { (suits[c[0]] ||= []).push(T.pos(c)); ranks.add(c[1]); }
    for (const f in eye.left) {
      if (!eye.left[f]) continue;
      const card = f === 'X' ? 'X9.9' : `${f}.9`; const p = f === 'X' ? 0 : T.pos(card);
      const near = f === 'X' || ranks.has(f[1]) || (suits[f[0]] || []).some((q) => Math.abs(q - p) <= 2 || (p === 14 && q <= 3) || (q === 14 && p <= 3));
      const fits = out && f !== 'X' && state.melds.some((m) => T.extend(m, [card]));
      if (!near && !fits) continue;
      let g = 0; let left = 9;
      if (near) {
        const then = split([...hand, card]);
        if (then.used.includes(card) || f === 'X') { g = now.dead - (then.dead - then.high); left = then.rest.length; if (min && then.points >= min) g += 30; }
      }
      if (fits && now.high > g) { g = now.high; left = Math.min(left, now.rest.length); }
      if (g <= 0) continue;
      if (out && left <= 1) g += 25;                                                   // damit wäre Schluss
      gain += g * eye.left[f] / eye.total;
    }
    return { v: now.dead - eye.ahead * gain, gain };
  }

  /** Was dem Nächsten eine abgeworfene Karte bringt. */
  function gift(T, card, state, seat, eye) {
    const next = (seat + 1) % state.hands.length;
    if (!state.out[next]) return 0;
    let n = 0;
    if (state.melds.some((m) => T.extend(m, [card]) || (state.rules.swap && T.swap(m, card)))) n += 7;
    n += links(T, card, state.known[next]) * 3;
    return n * (state.hands[next].length <= 3 ? 1.6 : 1) * (eye.low <= 2 ? 1.3 : 1);
  }
};
