/*
 * KI für Lügen. Drei Stufen:
 *   1  lügt ungeschickt und zweifelt nach Laune
 *   2  zählt die eigenen Karten: Wer selbst drei Könige hat, glaubt keine zwei
 *   3  schätzt für jede Ansage, wie wahrscheinlich sie gelogen ist: aus der eigenen Hand, aus allem,
 *      was seit dem Geben passiert ist, und daraus, wie oft jemand schon erwischt wurde. Sie wägt
 *      Gewinn und Verlust ab, mischt echte und falsche Karten und passt auf, wer bald fertig ist.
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

  /** Verteilung: Wie viele Karten hat jemand, wenn jede mit der Wahrscheinlichkeit in list bei ihm liegt? */
  function spread(list) {
    const p = [1, 0, 0, 0, 0];
    for (const q of list) for (let k = 4; k >= 0; k--) p[k] = p[k] * (1 - q) + (k ? p[k - 1] * q : 0);
    return p;
  }
  const atLeast = (p, n) => { let s = 0; for (let k = n; k < 5; k++) s += p[k]; return s; };

  /**
   * Wie wahrscheinlich ist die letzte Ansage gelogen? Geht den Stapel Ansage für Ansage durch und
   * führt mit, wie viele echte Karten bis dahin schon darin liegen dürften (used[0..4]).
   */
  function doubtful(state, seat) {
    const { pile, hands, claim } = state;
    const know = state.know[seat];
    const size = hands.map((h, i) => h.length + kit.sum(pile, (x) => (x.seat === i ? x.cards.length : 0)));
    // Karten des angesagten Werts, die ich nicht selbst habe, mit allen möglichen Besitzern
    const loose = [];
    state.cards.forEach((c, i) => { if (rank(c) === claim.rank && know[i] & ~BOTH(seat)) loose.push(know[i]); });
    const room = loose.map((m) => size.reduce((s, n, i) => s + (i !== seat && m & BOTH(i) ? n : 0), 0));
    const all = kit.sum(size);
    const before = size.slice();
    let used = [1, 0, 0, 0, 0];
    let lie = 0;
    pile.forEach((x, t) => {
      const n = x.cards.length; const who = x.seat; const had = before[who];
      before[who] -= n;
      if (who === seat) return;
      const done = t === pile.length - 1 && !hands[who].length;
      const { lies, truths } = state.record[who];
      const habit = Math.min(1.6, Math.max(0.6, (2 * (1 + lies)) / (2 + lies + truths)));
      const next = [0, 0, 0, 0, 0]; let good = 0; let bad = 0;
      // Ehrliche eröffnen mit ihrer größten Gruppe. Wie wahrscheinlich ist, dass das n Karten dieses Werts sind?
      const usual = spread([1, 1, 1, 1].map(() => Math.min(1, had / all)));
      const ranks = state.ranks.length - state.gone.length;
      const biggest = (1 - atLeast(usual, n + 1)) ** (ranks - 1) / (1 + (ranks - 1) * usual[n]);
      used.forEach((w, u) => {
        if (!w || u > loose.length) return;
        const p = spread(loose.map((m, i) => (m & BOTH(who) ? (room[i] === size[who] ? 1 : had / room[i]) * (1 - u / loose.length) : 0)));
        for (let k = 0; k < 5; k++) {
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
          next[Math.min(4, u + n)] += g;
          next[Math.min(4, u + (t === 0 ? 0 : Math.min(k, n - 1)))] += b;
        }
      });
      const total = good + bad;
      lie = total ? bad / total : 1;
      if (total) used = next.map((w) => w / total);
    });
    return lie;
  }

  /** Wie wahrscheinlich glaubt man mir n Karten vom Wert r nicht? */
  function risk(state, seat, r, n, lying, rest) {
    const know = state.know[seat];
    const N = state.hands.length;
    const before = state.claim ? kit.sum(state.pile, (x) => x.cards.length) : 0;
    const base = Math.min(0.8, W.base + W.crowd * (N - 3) + W.more * (n - 1) + W.over * Math.max(0, before + n - 4) + (rest === 0 ? 0.45 : rest < 3 ? 0.12 : 0));
    const judges = state.everyone || rest === 0 ? N - 1 : 1;
    let fine = 1;
    for (let k = 1; k <= judges; k++) {
      const who = (seat + k) % N;
      let sure = 0;
      if (lying) {                                         // Hat jemand so viele echte, dass er die Lüge sicher erkennt?
        const list = [];
        state.cards.forEach((c, i) => {
          if (rank(c) !== r || !(know[i] & HAND(who))) return;
          let s = 0; for (let j = 0; j < N; j++) if (j !== seat && know[i] & BOTH(j)) s += state.hands[j].length;
          list.push(Math.min(1, state.hands[who].length / (s || 1)));
        });
        sure = atLeast(spread(list), Math.max(1, 5 - n));
      }
      fine *= (1 - sure) * (k === 1 ? 1 - base : 1 - base * 0.25);
    }
    return 1 - fine;
  }

  /** Was ein Blatt noch kostet: Einzelne Karten sind lästiger als Paare und Drillinge. */
  const COST = [0, 1.15, 1.8, 2.2, 2.8];
  function burden(hand, quads) {
    const n = {};
    for (const c of hand) n[rank(c)] = (n[rank(c)] || 0) + 1;
    let s = 0;
    for (const r in n) s += n[r] === 4 && quads ? 0.2 : COST[n[r]];
    return s;
  }
  /** Reihenfolge, in der man falsche Karten loswerden will: Einzelne zuerst. */
  const junk = (hand, not, dice) => hand.filter((c) => rank(c) !== not).map((c) => ({ c, v: count(hand, rank(c)) + dice() * 0.8 })).sort((a, b) => a.v - b.v).map((x) => x.c);

  /** Alle vernünftigen Arten zu legen, mit ihrem erwarteten Nutzen in Karten. */
  function plans(state, seat, dice) {
    const hand = state.hands[seat];
    const heap = kit.sum(state.pile, (x) => x.cards.length);
    const now = burden(hand, state.quads);
    const out = [];
    const add = (cards, r) => {
      const n = cards.length;
      if (!n || n > 4 || out.some((x) => x.rank === r && x.cards.length === n && x.cards.every((c) => cards.includes(c)))) return;
      const lying = cards.some((c) => rank(c) !== r);
      const rest = hand.filter((c) => !cards.includes(c));
      const q = risk(state, seat, r, n, lying, rest.length);
      const shed = now - burden(rest, state.quads) + (rest.length ? 0 : W.win) + (rest.length && rest.every((c) => rank(c) === rank(rest[0])) ? 1.5 : 0);
      const value = lying ? (1 - q) * shed - q * (heap + W.tempo * 0.7) : shed + q * (W.tempo + (heap + n) * W.share / (state.hands.length - 1));
      out.push({ cards, rank: r, value });
    };
    if (state.claim) {
      const r = state.claim.rank;
      const real = hand.filter((c) => rank(c) === r);
      const other = junk(hand, r, dice);
      add(real, r);
      for (let f = 1; f <= 3; f++) add([...real, ...other.slice(0, f)], r);
    } else {
      for (const r of state.ranks) {
        if (state.gone.includes(r)) continue;
        const real = hand.filter((c) => rank(c) === r);
        const other = junk(hand, r, dice);
        if (real.length) { add(real, r); add([...real, ...other.slice(0, 1)], r); if (real.length === 1) add([...real, ...other.slice(0, 2)], r); }
        for (let f = 1; f <= 3; f++) add(other.slice(0, f), r);
      }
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
    const p = doubtful(state, seat);
    const N = state.hands.length;
    const heap = kit.sum(state.pile, (x) => x.cards.length);
    const theirs = state.hands[state.claim.seat].length;
    if (!theirs) {
      const mine = state.hands[seat].length;
      const place = (cards) => state.hands.filter((h, i) => i !== seat && h.length > cards).length;
      const later = 1.15 * (2 * (N - 1) + ((N - 1) * (N - 2)) / 2) / N;       // was eine offene Runde im Schnitt bringt
      return 3 * (p * later + (1 - p) * place(mine + heap) - place(mine));
    }
    const right = W.tempo + (heap * W.share) / (N - 1) + W.near / theirs;
    return p * right - (1 - p) * (heap + W.tempo * 0.5);
  }

  /* ---------------------------------------------------------------- */
  /* Stufe 1 und 2                                                     */
  /* ---------------------------------------------------------------- */
  function clumsy(state, seat, dice) {
    const hand = state.hands[seat];
    const mixed = kit.shuffle(hand, dice);
    if (state.claim) {
      const real = hand.filter((c) => rank(c) === state.claim.rank);
      return real.length && dice() < 0.7 ? { cards: real, rank: state.claim.rank } : { cards: mixed.slice(0, 1 + dice.int(3)), rank: state.claim.rank };
    }
    const ranks = state.ranks.filter((r) => !state.gone.includes(r));
    if (dice() < 0.5) { const r = rank(mixed[0]); return { cards: hand.filter((c) => rank(c) === r), rank: r }; }
    return { cards: mixed.slice(0, 1 + dice.int(4)), rank: dice.pick(ranks) };
  }
  function counting(state, seat, dice) {
    const hand = state.hands[seat];
    if (state.claim) {
      const r = state.claim.rank;
      const real = hand.filter((c) => rank(c) === r);
      const other = junk(hand, r, dice);
      if (real.length) return { cards: dice() < 0.15 && real.length < 3 ? [...real, ...other.slice(0, 1)] : real, rank: r };
      return { cards: other.slice(0, dice() < 0.65 ? 1 : 2), rank: r };
    }
    const groups = [...new Set(hand.map(rank))].map((r) => ({ r, v: count(hand, r) + dice() }));
    const best = groups.reduce((a, b) => (b.v > a.v ? b : a)).r;
    const real = hand.filter((c) => rank(c) === best);
    return { cards: dice() < 0.2 && real.length < 3 ? [...real, ...junk(hand, best, dice).slice(0, 1)] : real, rank: best };
  }
  /** Zweifelt Stufe 1 oder 2? */
  function suspects(state, seat, level, dice) {
    const { claim } = state;
    const total = kit.sum(state.pile, (x) => x.cards.length);
    const done = !state.hands[claim.seat].length;
    if (level === 1) return dice() < (done ? 0.6 : 0.2 + (total > 4 ? 0.12 : 0));
    const own = count(state.hands[seat], claim.rank);
    if (own + claim.n > 4) return true;
    return dice() < (done ? 0.8 : 0.06 + 0.1 * (own + claim.n === 4 ? 1 : 0) + 0.1 * Math.max(0, Math.min(4, total + own - 4)));
  }

  return {
    doubtful,                                              // für Tests: geschätzte Lügenwahrscheinlichkeit
    choose({ legal, seat, level, sample }) {
      const has = (id) => legal.some((a) => a.id === id);
      const state = sample();
      const hand = state.hands[seat].slice().sort();
      state.hands[seat] = hand;
      const dice = kit.makeRng([hand.join(''), seat, level, state.lays, state.reveals, state.phase].join('|'));
      const mood = dice();                                 // immer gleich viele Würfe, sonst zerfällt der Plan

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
        const list = plans(state, seat, dice);
        if (state.claim) list.push({ doubt: true, value: doubtValue(state, seat) });
        plan = soft(list, dice, W.soft);
      } else if (state.claim && suspects(state, seat, level, dice)) plan = { doubt: true };
      else plan = (level === 2 ? counting : clumsy)(state, seat, dice);
      if (plan.doubt) return 'zweifel';

      // Den Plan Schritt für Schritt ausführen: abwählen, was nicht dazugehört, wählen, was fehlt, legen
      const picked = legal.filter((a) => a.selected).map((a) => a.card);
      const wrong = picked.find((c) => !plan.cards.includes(c));
      if (wrong) return `wahl:${wrong}`;
      const missing = plan.cards.find((c) => !picked.includes(c));
      if (missing) return `wahl:${missing}`;
      if (state.claim) return 'leg';
      return has(`leg:${plan.rank}`) ? `leg:${plan.rank}` : 'mehr';
    },
  };
};
