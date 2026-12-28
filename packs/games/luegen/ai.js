/*
 * KI für Lügen. Drei Stufen:
 *   1  lügt ungeschickt und zweifelt nach Laune
 *   2  zählt die eigenen Karten: Wer selbst drei Könige hat, glaubt keine zwei
 *   3  schätzt für jede Ansage, wie wahrscheinlich sie gelogen ist: aus der eigenen Hand, aus allem,
 *      was seit dem Geben passiert ist, und daraus, wie oft jemand schon erwischt wurde. Sie wägt
 *      Gewinn und Verlust ab, mischt echte und falsche Karten und passt auf, wer bald fertig ist.
 * Die Hausregeln (Reihenfolge der Ansagen, Joker, zwei Kartenspiele, Passen …) stehen in state.regeln.
 *
 * Die KI liest nur ihr eigenes Blatt und Öffentliches: sample() würfelt alles andere neu aus, und
 * state.know[seat] ist genau das Wissen dieses Sitzes (Bit 0–7 = Hand von Sitz 0–7, Bit 8–15 = im
 * Stapel, gelegt von Sitz 0–7).
 *
 * Eine Ansage besteht aus mehreren Schritten (Karten wählen, dann legen). Damit alle Schritte zum
 * selben Plan gehören, kommt der Zufall aus dem eigenen Blatt und dem Spielstand: Für andere ist er
 * nicht vorhersehbar, bei jedem Schritt kommt aber derselbe Plan heraus.
 */
export default (kit, tune) => {
  const { rank } = kit;
  const HAND = (seat) => 1 << seat;
  const BOTH = (seat) => 257 << seat;                    // Hand oder im Stapel von seat gelegt
  const W = {
    tempo: 2,            // so viele Karten ist es wert, selbst eröffnen zu dürfen
    share: 1,            // was mir ein fremder dicker Stapel bringt, geteilt durch die Gegner
    near: 5,             // Zuschlag, wenn jemand fast fertig ist
    honest: 0.75,        // so oft wird ehrlich eröffnet
    follow: 0.78,        // so oft wird ehrlich nachgelegt, wenn es geht
    base: 0.2, crowd: 0.02, more: 0.08, over: 0.1,   // wie misstrauisch der Nächste ist: Grundwert, je Mitspieler, je Karte, je Ansage über vier
    win: 12,             // Wert des Rundensiegs in Karten
    soft: 0.5,           // wie sehr der Zufall mitspielt
    ...tune,
  };
  const count = (list, r) => { let n = 0; for (const c of list) if (rank(c) === r) n += 1; return n; };

  const joker = (c) => c[0] === 'X';
  const real = (c, r) => joker(c) || rank(c) === r;

  /** Verteilung: Wie viele Karten hat jemand, wenn jede mit der Wahrscheinlichkeit in list bei ihm liegt? */
  function spread(list) {
    const top = Math.max(4, list.length); const p = [1]; for (let k = 1; k <= top; k++) p.push(0);
    for (const q of list) for (let k = top; k >= 0; k--) p[k] = p[k] * (1 - q) + (k ? p[k - 1] * q : 0);
    return p;
  }
  const atLeast = (p, n) => { let s = 0; for (let k = n; k < p.length; k++) s += p[k]; return s; };

  /**
   * Wie wahrscheinlich ist die letzte Ansage gelogen? Geht den Stapel Ansage für Ansage durch und
   * führt mit, wie viele echte Karten bis dahin schon darin liegen dürften (used[0..4]).
   */
  function doubtful(state, seat) {
    const { pile, hands, claim } = state; const rule = state.regeln || {};
    if (rule.ehrlich && !hands[claim.seat].length) return 0;              // die letzten Karten müssen stimmen
    const know = state.know[seat]; const weg = 1 << 16; const away = state.weg?.length || 0;
    const size = hands.map((h, i) => h.length + kit.sum(pile, (x) => (x.seat === i ? x.cards.length : 0)));
    // Karten des angesagten Werts, die ich nicht selbst habe, mit allen möglichen Besitzern
    const loose = [];
    state.cards.forEach((c, i) => { if (real(c, claim.rank) && know[i] & ~BOTH(seat)) loose.push(know[i]); });
    const room = loose.map((m) => size.reduce((s, n, i) => s + (i !== seat && m & BOTH(i) ? n : 0), m & weg ? away : 0));
    const all = kit.sum(size);
    const before = size.slice();
    const top = Math.max(4, loose.length); const none = () => Array(top + 1).fill(0); let used = none(); used[0] = 1;
    let lie = 0;
    pile.forEach((x, t) => {
      const n = x.cards.length; const who = x.seat; const had = before[who];
      before[who] -= n;
      if (who === seat || (x.rank && x.rank !== claim.rank)) return;     // andere Ansagen sagen über diesen Wert wenig
      const done = t === pile.length - 1 && !hands[who].length;
      const { lies, truths } = state.record[who];
      const habit = Math.min(1.6, Math.max(0.6, (2 * (1 + lies)) / (2 + lies + truths)));
      const next = none(); let good = 0; let bad = 0;
      // Ehrliche eröffnen mit ihrer größten Gruppe. Wie wahrscheinlich ist, dass das n Karten dieses Werts sind?
      const usual = spread([1, 1, 1, 1].map(() => Math.min(1, had / all)));
      const ranks = state.ranks.length - state.gone.length;
      const biggest = (1 - atLeast(usual, n + 1)) ** (ranks - 1) / (1 + (ranks - 1) * usual[n]);
      used.forEach((w, u) => {
        if (!w || u > loose.length) return;
        const p = spread(loose.map((m, i) => (m & BOTH(who) ? (room[i] === size[who] ? 1 : had / room[i]) * (1 - u / loose.length) : 0)));
        for (let k = 0; k < p.length; k++) {
          if (!p[k]) continue;
          let g; let b;
          if (t === 0) {
            g = done ? (k === n ? 1 : 0) : W.honest * (k === n ? biggest : k > n ? 0.05 : 0);
            b = done ? (k === n ? 0 : (n === 1 ? 0.01 : 0.08) / ranks) : ((1 - W.honest) * [0, 0.25, 0.4, 0.3, 0.05][n]) / ranks;
          } else {
            const f = n - k;
            g = done ? (k === n ? 0.9 : 0) : k === n ? W.follow : k > n ? 0.08 : 0;
            b = done ? (f > 0 ? [0, 0.4, 0.25, 0.25, 0.25][n] : 0) : k === 0 ? [0, 0.32, 0.14, 0.04, 0.012][n] : f > 0 ? (1 - W.follow) * [0, 0.7, 0.25, 0.05][f] : 0.03;
          }
          g *= w * p[k]; b *= w * p[k] * habit;
          good += g; bad += b;
          next[Math.min(top, u + n)] += g;
          next[Math.min(top, u + (t === 0 ? 0 : Math.min(k, n - 1)))] += b;
        }
      });
      const total = good + bad;
      lie = total ? bad / total : 1;
      if (total) used = next.map((w) => w / total);
    });
    return rule.mehrlegen && hands[claim.seat].length ? lie + (1 - lie) * 0.06 : lie;
  }

  /** Wie wahrscheinlich glaubt man mir n Karten vom Wert r nicht? */
  function risk(state, seat, r, n, lying, rest) {
    const know = state.know[seat]; const all = (state.je || 4) + (state.regeln?.joker || 0);
    const N = state.hands.length;
    const before = state.claim ? kit.sum(state.pile, (x) => (!x.rank || x.rank === r ? x.n ?? x.cards.length : 0)) : 0;
    const base = Math.min(0.8, W.base + W.crowd * (N - 3) + W.more * (n - 1) + W.over * Math.max(0, before + n - all) + (rest === 0 ? 0.45 : rest < 3 ? 0.12 : 0));
    const judges = state.everyone || rest === 0 ? N - 1 : 1;
    let fine = 1;
    for (let k = 1; k <= judges; k++) {
      const who = (seat + k) % N;
      let sure = 0;
      if (lying) {                                         // Hat jemand so viele echte, dass er die Lüge sicher erkennt?
        const list = [];
        state.cards.forEach((c, i) => {
          if (!real(c, r) || !(know[i] & HAND(who))) return;
          let s = 0; for (let j = 0; j < N; j++) if (j !== seat && know[i] & BOTH(j)) s += state.hands[j].length;
          list.push(Math.min(1, state.hands[who].length / (s || 1)));
        });
        sure = atLeast(spread(list), Math.max(1, all + 1 - n));
      }
      fine *= (1 - sure) * (k === 1 ? 1 - base : 1 - base * 0.25);
    }
    return 1 - fine;
  }

  /** Was ein Blatt noch kostet: Einzelne Karten sind lästiger als Paare und Drillinge. */
  const COST = [0, 1.15, 1.8, 2.2, 2.8];
  function burden(hand, quads, taboo) {
    const n = {};
    let s = 0;
    for (const c of hand) if (joker(c)) s += 0.45; else if (taboo && rank(c) === 'A') s += 1.7; else n[rank(c)] = (n[rank(c)] || 0) + 1;     // Joker gehen immer
    for (const r in n) s += n[r] >= 4 && quads ? 0.2 + (n[r] > 4 ? COST[Math.min(4, n[r] - 4)] : 0) : COST[Math.min(4, n[r])] + Math.max(0, n[r] - 4) * 0.7;
    return s;
  }
  /** Reihenfolge, in der man falsche Karten loswerden will: Einzelne zuerst. */
  const junk = (hand, not, dice, taboo) => hand.filter((c) => !real(c, not)).map((c) => ({ c, v: (taboo && rank(c) === 'A' ? -2 : count(hand, rank(c))) + dice() * 0.8 })).sort((a, b) => a.v - b.v).map((x) => x.c);

  /** Alle vernünftigen Arten zu legen, mit ihrem erwarteten Nutzen in Karten. sneak: eine Karte mehr, als angesagt wird. */
  function plans(state, seat, dice, game) {
    const hand = state.hands[seat]; const rule = game.rules(state); const most = game.most(state);
    const heap = kit.sum(state.pile, (x) => x.cards.length);
    const now = burden(hand, state.quads, rule.asse);
    const out = [];
    const add = (cards, r, sneak = false) => {
      const n = cards.length - (sneak ? 1 : 0);
      if (!n || n > most || out.some((x) => x.rank === r && x.sneak === sneak && x.cards.length === cards.length && x.cards.every((c) => cards.includes(c)))) return;
      const wrong = cards.filter((c) => !real(c, r)).length; const lying = wrong > 0 && !(sneak && wrong === 1);
      const rest = hand.filter((c) => !cards.includes(c));
      if (!rest.length && (sneak || (rule.ehrlich && wrong))) return;
      let q = !rest.length && rule.ehrlich ? 0.05 : risk(state, seat, r, n, lying, rest.length); if (wrong && !sneak && rule.pruefen === 'eine') q *= wrong / n;
      const shed = now - burden(rest, state.quads, rule.asse) + (rest.length ? 0 : W.win) + (rest.length && rest.every((c) => rank(c) === rank(rest[0])) ? 1.5 : 0);
      const value = wrong ? (1 - q) * shed - q * (heap + W.tempo * 0.7) : shed + q * (W.tempo + (heap + n) * W.share / (state.hands.length - 1));
      out.push({ cards, rank: r, value, sneak });
    };
    const wild = hand.filter(joker);
    for (const r of game.claims(state)) {
      const own = hand.filter((c) => rank(c) === r);
      const other = junk(hand, r, dice, rule.asse);
      if (state.claim) {
        add(own.slice(0, most), r);
        for (let f = 1; f <= 3; f++) add([...own, ...other.slice(0, f)], r);
      } else {
        if (own.length) { add(own.slice(0, most), r); add([...own, ...other.slice(0, 1)], r); if (own.length === 1) add([...own, ...other.slice(0, 2)], r); }
        for (let f = 1; f <= 3; f++) add(other.slice(0, f), r);
      }
      for (let k = 1; k <= wild.length; k++) add([...own, ...wild.slice(0, k)].slice(-most), r);
      if (rule.mehrlegen) for (const set of [own, [...own, ...wild]]) if (set.length) add([...set.slice(0, most), ...other.slice(0, 1)], r, true);
    }
    return out;
  }

  /** Zufällig, aber gute Pläne viel öfter als schlechte. */
  function soft(list, dice, heat) {
    const top = Math.max(...list.map((x) => x.value));
    const weights = list.map((x) => Math.exp((x.value - top) / heat));
    let r = dice() * kit.sum(weights);
    for (let i = 0; i < list.length; i++) { r -= weights[i]; if (r <= 0) return list[i]; }
    return list[0];
  }

  /** Nutzen des Zweifelns in Karten, bei der letzten Ansage in Punkten. Null heißt: gleich gut wie glauben. */
  function doubtValue(state, seat) {
    let p = doubtful(state, seat); if (state.regeln?.pruefen === 'eine' && state.claim.n > 1) p *= 0.45 + 0.55 / state.claim.n;   // von mehreren Karten trifft man nicht immer die falsche
    const N = state.hands.length;
    const heap = kit.sum(state.pile, (x) => x.cards.length);
    const theirs = state.hands[state.claim.seat].length;
    if (!theirs && !state.regeln?.bisletzter) {
      const mine = state.hands[seat].length;
      const place = (cards) => state.hands.filter((h, i) => i !== seat && h.length > cards).length;
      const later = 1.15 * (2 * (N - 1) + ((N - 1) * (N - 2)) / 2) / N;       // was eine offene Runde im Schnitt bringt
      return 3 * (p * later + (1 - p) * place(mine + heap) - place(mine));
    }
    const right = W.tempo + (heap * W.share) / (N - 1) + W.near / (theirs || 0.6);
    return p * right - (1 - p) * (heap + W.tempo * 0.5);
  }

  /* ---------------------------------------------------------------- */
  /* Stufe 1 und 2                                                     */
  /* ---------------------------------------------------------------- */
  function clumsy(state, seat, dice, game) {
    const hand = state.hands[seat]; const ranks = game.claims(state);
    const mixed = kit.shuffle(hand, dice);
    if (state.claim) {
      const r = ranks.length > 1 ? dice.pick(ranks) : ranks[0];
      const own = hand.filter((c) => real(c, r));
      return own.length && dice() < 0.7 ? { cards: own, rank: r } : { cards: mixed.slice(0, 1 + dice.int(3)), rank: r };
    }
    if (dice() < 0.5) { const r = rank(mixed[0]); return { cards: hand.filter((c) => rank(c) === r), rank: ranks.includes(r) ? r : dice.pick(ranks) }; }
    return { cards: mixed.slice(0, 1 + dice.int(4)), rank: dice.pick(ranks) };
  }
  function counting(state, seat, dice, game) {
    const hand = state.hands[seat]; const ranks = game.claims(state);
    if (state.claim) {
      const r = ranks.reduce((a, b) => (count(hand, b) > count(hand, a) ? b : a));
      const own = hand.filter((c) => rank(c) === r); if (!own.length) own.push(...hand.filter(joker).slice(0, 1));
      const taboo = game.rules(state).asse; const other = junk(hand, r, dice, taboo);
      if (own.length) return { cards: dice() < (taboo && own.length < hand.length && hand.some((c) => rank(c) === 'A') ? 0.5 : 0.15) && own.length < 3 ? [...own, ...other.slice(0, 1)] : own, rank: r };
      return { cards: other.slice(0, dice() < 0.65 ? 1 : 2), rank: r };
    }
    const groups = [...new Set(hand.map(rank))].filter((r) => ranks.includes(r)).map((r) => ({ r, v: count(hand, r) + dice() }));
    if (!groups.length) return { cards: junk(hand, null, dice).slice(0, 1).concat(hand).slice(0, 1), rank: dice.pick(ranks) };
    const best = groups.reduce((a, b) => (b.v > a.v ? b : a)).r;
    const own = hand.filter((c) => rank(c) === best);
    const taboo = game.rules(state).asse; return { cards: dice() < (taboo && hand.some((c) => rank(c) === 'A') ? 0.6 : 0.2) && own.length < 3 ? [...own, ...junk(hand, best, dice, taboo).slice(0, 1)] : own, rank: best };
  }
  /** Macht einen Plan erlaubt: nicht zu viele Karten, und die letzten müssen mit der Hausregel stimmen. */
  function fit(plan, state, seat, game) {
    const hand = state.hands[seat]; const cards = plan.cards.slice(0, game.most(state));
    if (game.rules(state).ehrlich && cards.length === hand.length && cards.some((c) => !real(c, plan.rank))) {
      const honest = game.claims(state).find((r) => hand.every((c) => real(c, r))); if (honest) return { cards, rank: honest };
      if (cards.length === 1) return { doubt: true, cards, forced: true }; cards.pop();
    }
    return { ...plan, cards };
  }
  /** Zweifelt Stufe 1 oder 2? */
  function suspects(state, seat, level, dice) {
    const { claim } = state; const all = (state.je || 4) + (state.regeln?.joker || 0);
    const total = kit.sum(state.pile, (x) => (!x.rank || x.rank === claim.rank ? x.n ?? x.cards.length : 0));
    const done = !state.hands[claim.seat].length;
    if (level === 1) return dice() < (done ? 0.6 : 0.2 + (total > all ? 0.12 : 0));
    if (done && state.regeln?.ehrlich) return false;
    const own = state.hands[seat].filter((c) => real(c, claim.rank)).length;
    if (own + claim.n > all) return true;
    return dice() < (done ? 0.8 : 0.06 + 0.1 * (own + claim.n === all ? 1 : 0) + 0.1 * Math.max(0, Math.min(4, total + own - all)));
  }

  return {
    doubtful,                                              // für Tests: geschätzte Lügenwahrscheinlichkeit
    choose({ legal, seat, level, sample, game }) {
      if (legal.length === 1) return legal[0].id;
      const has = (id) => legal.some((a) => a.id === id);
      const state = sample();
      const hand = state.hands[seat].slice().sort();
      state.hands[seat] = hand;
      const dice = kit.makeRng([hand.join(''), seat, level, state.lays, state.reveals, state.phase].join('|'));
      const mood = dice();                                 // immer gleich viele Würfe, sonst zerfällt der Plan
      if (state.phase === 'zeig') return dice.pick(legal).id;

      // Glauben oder zweifeln, wenn der ganze Tisch gefragt ist
      if (state.phase === 'frage') {
        const no = level === 3 ? doubtValue(state, seat) + (dice() - 0.5) * W.soft > (state.hands[state.claim.seat].length ? 0.8 : 0.3) : suspects(state, seat, level, dice) && (level === 2 || dice() < 0.5 || !state.hands[state.claim.seat].length);
        if (no) return 'zweifel';
        // Wer wenig von dem Wert hat, wird auch später nichts beweisen können
        return has('raus') && count(hand, state.claim.rank) < 2 && dice() < 0.8 ? 'raus' : 'glaub';
      }

      const four = legal.find((a) => a.id.startsWith('vier:'));
      if (four && (level > 1 || mood < 0.6)) return four.id;

      let plan;
      if (level === 3) {
        const list = plans(state, seat, dice, game);
        if (state.claim) list.push({ doubt: true, value: doubtValue(state, seat) });
        if (has('passe')) list.push({ pass: true, value: -0.4 });
        plan = soft(list, dice, W.soft);
      } else if (state.claim && suspects(state, seat, level, dice)) plan = { doubt: true };
      else plan = fit((level === 2 ? counting : clumsy)(state, seat, dice, game), state, seat, game);
      if (level < 3 && has('passe') && (plan.forced || (!plan.doubt && (level === 2 ? plan.cards.every((c) => !real(c, plan.rank)) && mood < 0.5 : mood < 0.12)))) return 'passe';
      if (plan.pass) return 'passe';
      if (plan.doubt) return 'zweifel';

      // Den Plan Schritt für Schritt ausführen: abwählen, was nicht dazugehört, wählen, was fehlt, legen
      const picked = legal.filter((a) => a.selected).map((a) => a.card);
      const wrong = picked.find((c) => !plan.cards.includes(c));
      if (wrong) return `wahl:${wrong}`;
      const missing = plan.cards.find((c) => !picked.includes(c));
      if (missing) return has(`wahl:${missing}`) ? `wahl:${missing}` : 'heimlich';                 // für die fünfte Karte muss die Heimlichkeit schon an sein
      if (!!plan.sneak !== !!legal.find((a) => a.id === 'heimlich')?.selected) return 'heimlich';
      if (has('leg')) return 'leg';
      return has(`leg:${plan.rank}`) ? `leg:${plan.rank}` : 'mehr';
    },
  };
};
