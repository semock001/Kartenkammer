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
 *
 * T sind die Rechenhilfen des Spiels, eingestellt auf die Hausregeln der Runde.
 */
export default (kit) => {
  const { SUITS } = kit;
  let last = { key: '', goal: null };       // das Vorhaben gilt, bis sich Hand oder Tisch ändern
  /** Auslagen, an die der Sitz gerade anlegen darf. */
  const laid = (T, state, seat) => state.melds.filter((m) => T.canAdd(state, seat, m));

  return {
    choose({ legal, seat, level, game, sample }) {
      const state = sample(); const T = game.tools.by(state.rules);
      const can = new Set(legal.map((a) => a.id));
      if (state.phase === 'draw') {
        const deep = level > 1 ? wantsDeep(T, state, seat, level, legal) : null;
        return deep || (can.has('ablage') && wantsOpen(T, state, seat, level) ? 'ablage' : 'stapel');
      }
      if (state.phase === 'klopfen') return wantsKnock(T, state, seat, level) ? 'klopfen' : 'lassen';

      const debts = T.debts(state).map((x) => x.joker);
      const key = JSON.stringify([seat, level, state.turns, state.must, debts, state.hands[seat], state.melds, state.pile.length, state.known, state.rules]);
      if (key !== last.key) last = { key, goal: plan(T, state, seat, level) };
      return step(T, state, seat, last.goal, can, game);
    },
  };

  /* ---------------------------------------------------------------- */
  /* Vom Vorhaben zum nächsten Tipp                                     */
  /* ---------------------------------------------------------------- */
  function step(T, state, seat, { cards, act }, can, game) {
    const { pick } = state; const inside = pick.every((c) => cards.includes(c));
    if (inside && pick.length === cards.length && can.has(act)) return act;
    if (cards.length > 1 && can.has('fertige')) {
      const quick = T.ready(state, seat).cards;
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
    const hand = state.hands[seat]; const out = state.out[seat]; const min = out ? 0 : state.rules.first; const { rules } = state;
    // Laune: Was wird übersehen? Hängt nur am Zug, damit sie während eines Zugs gleich bleibt.
    const mood = kit.makeRng(state.turns * 7919 + seat * 101 + hand.length * 13 + 5);
    const lazy = (one, two = 0) => !state.must && mood() < (level === 1 ? one : level === 2 ? two : 0);
    const [debt] = T.debts(state);
    if (hand.length === 1 && !debt && T.tossable(state, seat).length) return { cards: hand.slice(), act: 'abwerfen' };   // Schluss
    const near = laid(T, state, seat);

    // Kann ich jetzt Schluss machen?
    if (level > 1) { const win = goOut(T, hand, out ? state.melds : null, min, state, seat, level); if (win) return win; }

    // Hausregel: Der getauschte Joker muss gleich wieder auf den Tisch
    if (debt) return placeJoker(T, state, seat, debt.joker) || { cards: [], act: 'ruecktausch' };

    const late = danger(state, seat) <= (T.cost('X') > 30 ? 4 : 2);                     // jemand ist fast fertig: teure Joker loswerden
    if (out && level > 1 && rules.swap && !lazy(1, 0.5)) {
      for (const m of state.melds) {
        const c = hand.find((x) => T.swap(m, x)); if (!c || (state.must && c !== state.must)) continue;
        const { meld, joker } = T.swap(m, c);
        const next = { ...state, must: null, melds: state.melds.map((x) => (x === m ? meld : x)), hands: state.hands.map((h, i) => (i === seat ? [...h.filter((x) => x !== c), joker] : h)), swaps: [{ joker }] };
        if ((rules.back || (level === 3 && late && T.cost(joker) > 20)) && !placeJoker(T, next, seat, joker)) continue;
        return { cards: [c], act: `tausch:${m.id}` };
      }
    }
    // Auslegen
    let p = T.ready(state, seat);
    if (p && level > 1 && !state.must && stuck(rules, hand.length - p.cards.length)) p = shorter(T, state, seat, p, min);
    if (p && !lazy(out ? 0.35 : 0.4, 0.12)) return { cards: p.cards, act: 'auslegen' };
    if (state.must) {                             // aus der Ablage geholt: Die Karte muss jetzt liegen
      if (p) return { cards: p.cards, act: 'auslegen' };
      const c = state.must; const m = near.find((x) => T.extend(x, [c])); const t = out && state.melds.find((x) => T.swap(x, c));
      return m ? { cards: [c], act: T.swap(m, c) && !rules.back ? `tausch:${m.id}` : `an:${m.id}` } : t ? { cards: [c], act: `tausch:${t.id}` } : { cards: [], act: 'zurueck' };
    }

    // Anlegen: echte Karten immer, Joker nur, wenn es eng wird
    if (out) {
      const press = (level === 3 ? late : level === 2) || !T.tossable(state, seat).length;
      for (const c of hand.slice().sort((a, b) => T.cost(b) - T.cost(a))) {
        if (T.isWild(c) && !press) continue;
        const m = near.find((x) => T.extend(x, [c]));
        if (m && !lazy(0.5, 0.35)) return { cards: [c], act: T.swap(m, c) && !rules.back ? `tausch:${m.id}` : `an:${m.id}` };
      }
      if (rules.rob && !lazy(0.75, 0.3)) { const r = robberies(T, hand, state.melds, level === 3, press, near)[0]; if (r) return r; }
    }
    const away = discard(T, state, seat, level, mood);
    return away ? { cards: [away], act: 'abwerfen' } : { cards: [], act: 'behalten' };
  }

  /**
   * Darf niemand anlegen, kommt man mit einer einzelnen Karte nie mehr zum Schluss: Man zieht eine und
   * wirft eine ab. n Karten blieben nach dem Auslegen übrig, eine davon wird noch abgeworfen.
   */
  function stuck(rules, n) { return rules.add === 'nie' && n > 1 && n - 1 < (rules.last ? 3 : 2); }
  /** Weniger auslegen, damit genug für eine letzte Kombination auf der Hand bleibt: ganze Kombinationen oder Enden langer Reihen. null: lieber warten. */
  function shorter(T, state, seat, p, min) {
    const hand = state.hands[seat]; const real = !state.out[seat] && state.rules.pure; let best = null;
    const test = (cards) => {
      if (cards.length < 3 || stuck(state.rules, hand.length - cards.length)) return;
      const q = T.solve(cards, T.EXACT, real);
      if (q && q.points >= min && (!best || q.cards.length > best.cards.length)) best = q;
    };
    for (const m of p.melds) {
      const rest = p.cards.filter((c) => !m.cards.includes(c)); test(rest);
      if (m.cards.length > 3) for (const c of [m.cards[0], m.cards.at(-1)]) test([...rest, ...m.cards.filter((x) => x !== c)]);
    }
    return best;
  }

  /** Ein getauschter Joker: neue Auslage mit ihm oder anlegen. null, wenn es keinen Platz gibt. */
  function placeJoker(T, state, seat, joker) {
    const p = T.ready(state, seat); if (p?.cards.includes(joker)) return { cards: p.cards, act: 'auslegen' };
    if (state.rules.last && state.hands[seat].length < 2) return null;
    const m = laid(T, state, seat).find((x) => T.extend(x, [joker]));
    return m ? { cards: [joker], act: `an:${m.id}` } : null;
  }

  /*
   * Räuber-Rommé: Umbauten, bei denen Karten vom Tisch mithelfen, die beste zuerst (sie bringt die
   * teuersten Handkarten los). Eine lose Karte liegt so, dass ohne sie alles gültig bleibt, zum
   * Beispiel die vierte in einem Satz oder das Ende einer langen Reihe. Stufe 3 (both) nimmt auch
   * zwei Karten auf einmal, damit lassen sich Reihen teilen.
   */
  function robberies(T, hand, melds, both, press, near_ = melds) {
    const mine = hand.filter((c) => press || !T.isWild(c)); const table = melds.flatMap((m) => m.cards.map((c) => ({ c, m }))); const found = [];
    const add = (cards, act) => { const used = cards.filter((c) => hand.includes(c)); if (used.length && !(T.rules.last && used.length >= hand.length)) found.push({ cards, act, used, gain: kit.sum(used, T.cost) + used.length }); };
    const near = (a, b) => T.isWild(a) || T.isWild(b) || a[1] === b[1] || (a[0] === b[0] && gap(T, a, b) <= 2);
    for (const { c, m } of table) {
      if (!T.lift([m], [c])) continue;
      if (mine.filter((x) => near(x, c)).length > 1) {
        const p = T.solve([...mine, c], { ...T.BEST, must: c }); const meld = p?.melds.find((x) => x.cards.includes(c));
        if (meld) add([c, ...meld.cards.filter((x) => x !== c)], 'auslegen');
      }
      for (const x of mine) if (near(x, c)) for (const o of near_) if (o !== m && T.extend(o, [c, x])) add([c, x], `an:${o.id}`);
    }
    if (both) for (const x of mine) {
      if (T.isWild(x)) continue;
      const list = table.filter(({ c }) => near(x, c) && !T.isWild(c)).map(({ c }) => c);
      for (let i = 0; i < list.length; i++) for (let k = i + 1; k < list.length; k++) if (near(list[i], list[k]) && T.solve([x, list[i], list[k]], T.EXACT) && T.lift(melds, [list[i], list[k]])) add([list[i], list[k], x], 'auslegen');
    }
    return found.sort((a, b) => b.gain - a.gain);
  }
  /** Abstand zweier Karten einer Farbe, das Ass zählt oben und unten. */
  function gap(T, a, b) { const d = Math.abs(T.pos(a) - T.pos(b)); return Math.min(d, 13 - d); }

  /** Kleinste Hand unter den Gegnern, die schon ausgelegt haben. */
  function danger(state, seat) {
    return Math.min(14, ...state.hands.map((h, i) => (i === seat ? 14 : state.out[i] ? h.length : 14)));
  }

  /** Sucht eine Folge aus Auslegen, Anlegen, Tauschen und Umbauen, nach der höchstens eine Karte übrig ist. Liefert den ersten Schritt. */
  function goOut(T, hand, melds, min, state, seat, level) {
    const { rules } = state; const seen = new Set(); const safe = rules.toss === 'verboten' || rules.toss === 'schluss';
    const over = (cards) => cards.length <= 1 && !(safe && cards.some(T.isJoker));      // die letzte Karte muss auf die Ablage dürfen
    // Darf hier angelegt werden? Auslagen aus dieser Rechnung (own) gehören dem Sitz selbst.
    const reach = (m) => (melds ? (m.own ? rules.add !== 'nie' && (rules.add !== 'naechste' || T.canAdd(state, seat, m)) : T.canAdd(state, seat, m)) : rules.add === 'eigene' ? !!m.own : (rules.add || 'sofort') === 'sofort'); let nodes = 0; const limit = level === 3 ? 160 : 1; let robs = rules.rob ? (level === 3 ? 4 : 1) : 0;
    // owe: ein getauschter Joker, der noch auf den Tisch muss
    const search = (cards, table, owe, must) => {
      if (over(cards) && !owe) return { done: true };
      const key = `${cards.slice().sort().join()}|${table.map((m) => m.cards.length).join()}|${owe}`;
      if (seen.has(key) || ++nodes > limit) return null;
      seen.add(key);
      const full = T.lay(cards, T.FULL, must || owe);
      if (full && full.melds.length && over(cards.filter((c) => !full.cards.includes(c)))) return { cards: full.cards, act: 'auslegen' };
      if (!table.length || (rules.last && cards.length < 2)) return null;
      const order = cards.slice().sort((a, b) => T.isWild(a) - T.isWild(b) || T.cost(b) - T.cost(a)); let joker = false;
      for (const c of must ? [must] : order) {
        if (T.isJoker(c)) { if (joker) continue; joker = true; }
        for (const m of table) {
          const trade = T.swap(m, c);
          const free = reach(m);
          for (const meld of [free && (rules.back || !trade) ? T.extend(m, [c]) : null, trade?.meld]) {
            if (!meld) continue;
            const swapped = trade && meld === trade.meld; const rest = cards.filter((x) => x !== c); if (swapped) rest.push(trade.joker);
            if (search(rest, table.map((x) => (x === m ? meld : x)), swapped && rules.back ? trade.joker : owe === c ? null : owe)) return { cards: [c], act: `${swapped ? 'tausch' : 'an'}:${m.id}` };
          }
          if (!T.isWild(c) && (trade || (free && T.extend(m, [c])))) break;
        }
      }
      if (robs > 0 && !must && !owe && cards.length < 7) {
        robs -= 1;
        for (const r of robberies(T, cards, table, level === 3, true, table.filter(reach)).slice(0, 6)) {
          const rest = cards.filter((x) => !r.used.includes(x)); const left = T.lift(table, r.cards); const [verb, id] = r.act.split(':');
          const next = verb === 'an' ? left.map((m) => (m.id === id ? T.extend(m, r.cards) : m)) : [...left, ...T.solve(r.cards, T.EXACT).melds.map((m) => ({ ...m, own: true }))];
          if (search(rest, next.map((m, i) => ({ id: `n${i}`, ...m })), null)) return { cards: r.cards, act: r.act };
        }
      }
      return null;
    };
    const owe = T.debts(state)[0]?.joker || null;
    if (melds) { const s = search(hand, melds, owe, state.must); return s?.done ? null : s; }
    // Noch nichts ausgelegt: erst die Erstauslage, dann weitersehen.
    if (!T.may(state, seat)) return null;
    for (const g of [T.FULL, T.BEST, T.MOST]) {
      const p = T.lay(hand, g, state.must, rules.pure);
      if (!p || p.points < min) continue;
      const rest = hand.filter((c) => !p.cards.includes(c));
      if (over(rest) || search(rest, [...state.melds, ...p.melds.map((m, i) => ({ id: `neu${i}`, own: true, ...m }))], null)) return { cards: p.cards, act: 'auslegen' };
    }
    return null;
  }

  /* ---------------------------------------------------------------- */
  /* Ziehen und Abwerfen                                                */
  /* ---------------------------------------------------------------- */
  /** Tief in die Ablage greifen: Lohnt sich, was sofort auf den Tisch kommt, trotz der Karten, die mitkommen? */
  function wantsDeep(T, state, seat, level, legal) {
    const deep = legal.filter((a) => a.id.startsWith('tief:')); if (!deep.length) return null;
    const hand = state.hands[seat]; const out = state.out[seat]; const near = laid(T, state, seat); const real = !out && state.rules.pure; const mood = kit.makeRng(state.turns * 5281 + seat * 23 + 1);
    if (level === 2 && mood() < 0.3) return null;
    const left = (cards, must) => {               // was danach noch auf der Hand bliebe
      let p = T.solve(cards, must ? { ...T.BEST, must } : T.BEST, real); if (must && !out && p && p.points < state.rules.first) p = T.solve(cards, { ...T.MOST, must }, real);
      const rest = cards.filter((c) => !p?.cards.includes(c) && c !== must && !(out && !T.isWild(c) && near.some((m) => T.extend(m, [c]))));
      return { n: rest.length, dead: kit.sum(rest, (c) => (T.isWild(c) ? 4 : T.cost(c))) };
    };
    const now = left(hand); let best = null; let high = level === 3 ? 7 : 12;
    for (const { id, card } of deep) {
      const then = left([...hand, ...state.pile.slice(state.pile.indexOf(card))], card);
      const gain = then.n <= 1 ? 99 : now.dead - then.dead - 2.5 * Math.max(0, then.n - now.n) + (out ? 0 : 14);
      if (gain > high) { high = gain; best = id; }
    }
    return best;
  }

  function wantsOpen(T, state, seat, level) {
    const card = state.pile.at(-1); const hand = state.hands[seat]; const all = [...hand, card];
    const mood = kit.makeRng(state.turns * 6151 + seat * 17 + 3);
    if (mood() < [0, 0.4, 0.2, 0][level]) return false;
    if (level > 1 && state.rules.add === 'nie' && !state.rules.free && (!state.out[seat] || state.rules.now)) {   // sie muss gleich mit auf den Tisch: Bleibt dann noch genug übrig?
      const p = T.solve(all, { ...T.MOST, must: card }, !state.out[seat] && state.rules.pure);
      if (p && stuck(state.rules, all.length - p.cards.length)) return false;
    }
    if (T.isWild(card) && hand.length > 2) return true;
    if (state.out[seat] && (state.rules.now || state.melds.some((m) => T.swap(m, card)) || laid(T, state, seat).some((m) => T.extend(m, [card])))) return true;   // muss sie sofort liegen, ist sie nur dann erlaubt, wenn sie passt
    if (T.solve(all, T.BEST)?.cards.includes(card)) return true;
    if (!state.out[seat] && !state.rules.free) return true;                          // erlaubt heißt: Damit reicht es zum Auslegen
    if (level < 3 || weight(T, hand) > 24) return false;
    const eye = watch(T, state, seat);
    const now = rate(T, hand, state, seat, eye);
    const then = Math.min(...shortlist(T, hand, hand).map((c) => rate(T, all.filter((x) => x !== c), state, seat, eye).v));
    return then < now.v - now.gain * 3 - 1;                                          // sonst lieber der Stapel: Dort liegen auch Joker
  }

  /** Klopfen bringt die offene Karte und unbekannte dazu (je nach Hausregel eine oder zwei). Lohnt sich das? */
  function wantsKnock(T, state, seat, level) {
    const card = state.pile.at(-1); const hand = state.hands[seat]; const near = danger(state, seat); const fine = state.rules.fine || 1;
    const mood = kit.makeRng(state.turns * 4327 + seat * 29 + 11);
    if (mood() < [0, 0.6, 0.25, 0][level] || hand.length > 16) return false;            // noch mehr Karten wird man kaum noch los
    if (T.isWild(card)) return near > fine;
    if (level < 3 || weight(T, hand) > 24) return near > 2 + fine && hand.length > 3 && !!T.solve([...hand, card], T.BEST)?.cards.includes(card);
    const eye = watch(T, state, seat); let penalty = 0;
    for (const f in eye.left) penalty += eye.left[f] * (T.isWild(`${f}.9`) ? -12 : T.cost(`${f}.9`)) / eye.total;
    const scarce = T.chances(state, seat) === 1 ? 6 : 1;                               // das letzte Mal hebt man sich für etwas Gutes auf
    return rate(T, [...hand, card], state, seat, eye).v + penalty * fine < rate(T, hand, state, seat, eye).v - scarce;
  }

  function discard(T, state, seat, level, mood) {
    const hand = state.hands[seat]; const real = hand.filter((c) => !T.isWild(c));
    const free = T.tossable(state, seat); if (!free.length) return null;
    const melded = T.solve(hand, T.BEST)?.cards || [];
    let choice = free.filter((c) => !T.isWild(c) && !melded.includes(c));
    if (!choice.length) choice = free.filter((c) => !T.isWild(c));
    if (!choice.length) return free[0];
    let best = choice[0]; let low = Infinity;
    const deep = level === 3 && weight(T, hand) < 27; const eye = deep ? watch(T, state, seat) : null;
    for (const c of shortlist(T, choice.slice().sort(), hand)) {
      const rest = hand.filter((x) => x !== c); let v;
      if (deep) v = rate(T, rest, state, seat, eye).v + gift(T, c, state, seat, eye);
      else v = links(T, c, real) * (level === 1 ? 1.5 : 3) - T.cost(c) * (level === 1 ? 0.4 : 0.6) + mood() * (level === 1 ? 12 : level === 2 ? 10 : 1);
      if (v < low) { low = v; best = c; }
    }
    return best;
  }

  /** Wie aufwendig wird das Rechnen mit dieser Hand? Jeder Joker vervielfacht die Möglichkeiten. */
  function weight(T, hand) { return hand.length + 2 * hand.filter(T.isWild).length; }
  /** Bei großen Händen nur die sechs Karten genauer ansehen, die nach Faustregel am ehesten wegkönnen. */
  function shortlist(T, cards, hand) {
    if (weight(T, hand) < (T.rules.twos || T.rules.pure ? 17 : 21)) return cards;
    const real = hand.filter((c) => !T.isWild(c)); const v = new Map(cards.map((c) => [c, links(T, c, real) * 3 - T.cost(c) * 0.6]));
    return cards.slice().sort((a, b) => v.get(a) - v.get(b)).slice(0, 6);
  }

  /** Faustregel: Wie viele Nachbarn hat eine Karte auf der Hand? */
  function links(T, card, hand) {
    let n = 0;
    for (const c of hand) {
      if (c === card || (kit.face(c) === kit.face(card) && !T.rules.dupes)) continue;
      if (c[1] === card[1]) n += 1;
      else if (c[0] === card[0]) { const d = Math.min(Math.abs(T.pos(c) - T.pos(card)), Math.abs((T.pos(c) % 13) - (T.pos(card) % 13))); if (d === 1) n += 1; else if (d === 2) n += 0.6; }
    }
    return n;
  }

  /** Was noch kommen kann: alle Karten minus Hand, Auslagen, Ablage und offen Aufgenommenes. */
  function watch(T, state, seat) {
    const left = {}; let total = 0;
    for (const s of SUITS) for (const r of kit.RANKS) left[s + r] = state.rules.decks || 2;
    left.X = state.rules.jokers ?? 6;
    const gone = [...state.hands[seat], ...state.pile, ...state.melds.flatMap((m) => m.cards), ...state.known.flatMap((k, i) => (i === seat ? [] : k))];
    for (const c of gone) left[T.isJoker(c) ? 'X' : kit.face(c)] -= 1;
    for (const f in left) total += left[f];
    const low = danger(state, seat);
    return { left, near: laid(T, state, seat), total: Math.max(1, total), low, ahead: low <= 2 ? 1 : low <= 5 ? 5 : 10 };
  }

  /**
   * Bewertet eine Hand nach dem Abwerfen (kleiner ist besser): was sie kostet, abzüglich dessen,
   * was die nächsten Karten im Schnitt bringen. Geht alle Karten durch, die noch kommen können.
   */
  function rate(T, hand, state, seat, eye) {
    const out = state.out[seat]; const min = out ? 0 : state.rules.first; const { pure, corner } = state.rules;
    const split = (cards) => {
      const p = T.solve(cards, T.BEST); const rest = cards.filter((c) => !p.cards.includes(c)); let dead = 0; let high = 0;
      for (const c of rest) { const n = T.isWild(c) ? T.cost(c) * (eye.low <= 2 ? 1 : 0.2) : T.cost(c); dead += n; if (n > high) high = n; }
      return { dead, high, rest, points: p.points, used: p.cards };
    };
    const enough = (cards, p) => p.points >= min && (!pure || (T.solve(cards, T.MOST, true)?.points || 0) >= min);   // reicht es für die erste Auslage?
    const now = split(hand); let gain = 0;
    const suits = {}; const ranks = new Set();
    for (const c of hand) if (!T.isWild(c)) { (suits[c[0]] ||= []).push(T.pos(c)); ranks.add(c[1]); }
    const wilds = Object.keys(eye.left).filter((f) => T.isWild(f)); const many = kit.sum(wilds, (f) => eye.left[f]);   // alle Joker auf einmal
    for (const f in eye.left) {
      const wild = f === 'X'; const count = wild ? many : eye.left[f]; if (!count || (!wild && wilds.includes(f))) continue;
      const card = wild ? 'X9.9' : `${f}.9`; const p = wild ? 0 : T.pos(card);
      const near = wild || ranks.has(f[1]) || (suits[f[0]] || []).some((q) => Math.abs(q - p) <= 2 || (p === 14 && q <= 3) || (q === 14 && p <= 3) || (corner && Math.abs(q - p) >= 11));
      const fits = out && !wild && eye.near.some((m) => T.extend(m, [card]));
      if (!near && !fits) continue;
      let g = 0; let left = 9;
      if (near) {
        const all = [...hand, card]; const then = split(all);
        if (then.used.includes(card) || wild) { g = now.dead - (then.dead - then.high); left = then.rest.length; if (min && enough(all, then)) g += 30; }
      }
      if (fits && now.high > g) { g = now.high; left = Math.min(left, now.rest.length); }
      if (g <= 0) continue;
      if (out && left <= 1) g += 25;                                                   // damit wäre Schluss
      gain += g * count / eye.total;
    }
    return { v: now.dead - eye.ahead * gain, gain };
  }

  /** Was dem Nächsten eine abgeworfene Karte bringt. */
  function gift(T, card, state, seat, eye) {
    const next = (seat + 1) % state.hands.length;
    if (!state.out[next]) return 0;
    let n = 0;
    if (state.melds.some((m) => T.swap(m, card)) || laid(T, state, next).some((m) => T.extend(m, [card]))) n += 7;
    n += links(T, card, state.known[next]) * 3;
    return n * (state.hands[next].length <= 3 ? 1.6 : 1) * (eye.low <= 2 ? 1.3 : 1);
  }
};
