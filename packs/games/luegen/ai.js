/*
 * KI für Lügen. Vier Stufen:
 *   1  lügt ungeschickt und zweifelt nach Laune
 *   2  zählt die eigenen Karten: Wer selbst drei Könige hat, glaubt keine zwei
 *   3  schätzt für jede Ansage, wie wahrscheinlich sie gelogen ist: aus der eigenen Hand, aus allem,
 *      was seit dem Geben passiert ist, und daraus, wie oft jemand schon erwischt wurde. Sie wägt
 *      Gewinn und Verlust ab, mischt echte und falsche Karten und passt auf, wer bald fertig ist.
 *   4  probiert jeden Plan in Hunderten gedachten Runden bis zum Ende aus. Die Verteilungen dafür passen zu allem, was sie weiß, und
 *      erklären die Ansagen im Stapel so gut wie möglich: Wer zwei Damen ansagt, hat sie meistens auch. Fast gleich gute Pläne wechseln
 *      sich ab, damit man nicht berechenbar wird. Mit Hausregeln, die das schnelle Durchspielen nicht kennt (Joker, Passen, Asse,
 *      heimlich mehr, nur eine Karte prüfen, bis zum Letzten), spielt sie wie Stufe 3.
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
  /* Stufe 4: probiert jeden Plan in vielen gedachten Runden aus        */
  /* ---------------------------------------------------------------- */
  /*
   * Zum Durchspielen genügt je Sitz die Anzahl der Karten pro Wert. Ein Spielstand w: H[sitz * R + wert] Hand, L ebenso das im Stapel Gelegte,
   * S Handgrößen, said wie oft ein Wert in diesem Stapel behauptet wurde, r, n, who, lie die letzte Ansage, final: Es waren die letzten Karten.
   * So spielen die anderen: logistische Kurven, angepasst an die Entscheidungen aus einigen tausend Runden der Stufe 3.
   */
  // Je Zeile: Grundwert, bekannte echte (Hand und selbst gelegt), Karten der Ansage, behauptet, Stapel, Ansagen über vier, 1 / Karten des anderen, erste Ansage, eigene Karten, selbst keine
  const P = {
    doubt: [-5.07, -1.177, -0.82, 0.593, 0.593, 1.028, 3.322, 0.807, 0.016, 0.698], lie: [-2.279, -0.354, -1.651, 0.401, 0.401, 0.889, 0.662, 1.979, 0.08, -2.109],
    lastDoubt: [-6.477, 0.675, 0.464, 1.187, 1.187, -1.37, 0, 0, 0, 0], lastLie: [-14.97, 3.88, -2.59, 2.131, 2.131, -3.14, 0, 0, 0, 0],   // dasselbe, wenn jemand seine letzten Karten legt
    open: 0.09, part: 0.035, extra: 0.02, pair: 0.11,             // falsch eröffnen, eine falsche dazu, beim Nachlegen eine dazu, zwei statt einer falschen
  };
  /* Dürfen alle zweifeln, lügt man seltener, und wer gefragt wird, ohne dran zu sein, zweifelt anders als der Nächste. */
  const ALL = {
    ...P, doubt: [-9.909, 0.469, -0.73, 0.916, 0.916, -0.114, 3.536, -0.192, -0.016, 4.279], lie: [-0.784, 0.352, -1.042, 0.27, 0.27, -0.154, -0.439, -1.174, -0.009, -2.352],
    ask: [-4.315, -0.388, 0.705, 0.346, 0.346, 1.066, 5.951, -3.909, 0.043, -2.839], lastDoubt: [-9.174, 0.564, 3.171, 1.014, 1.014, 1.803, 0, -2.735, 0.261, -0.893], lastLie: [4.953, -0.351, -0.882, -0.381, -0.381, 0.591, 0, -8.524, 0.033, -1.563],
    open: 0.036, part: 0.014,
  };
  const curve = (x) => 1 / (1 + Math.exp(-x));
  /** Kann das schnelle Durchspielen diese Hausregeln? */
  const simple = (state) => { const r = state.regeln || {}; return !r.joker && !r.mehrlegen && !r.passen && !r.asse && !r.bisletzter && r.pruefen !== 'eine' && !state.weg?.length; };

  function frame(state) {
    const { ranks } = state; const R = ranks.length; const N = state.hands.length; const at = Object.fromEntries(ranks.map((r, i) => [r, i])); const rule = state.regeln || {};
    return { R, N, at, je: state.je || 4, most: Math.min(4, rule.anzahl || 4), limit: state.limit || 24, quads: state.quads, everyone: state.everyone, loser: rule.eroeffnen === 'verlierer', honest: !!rule.ehrlich, way: rule.ansage || 'gleich' };
  }
  function world(f, state) {
    const { R, N, at } = f; const H = new Int8Array(N * R); const L = new Int8Array(N * R); const said = new Int8Array(R); let heap = 0; state.hands.forEach((h, s) => { for (const c of h) H[s * R + at[rank(c)]] += 1; });
    for (const x of state.pile) { for (const c of x.cards) L[x.seat * R + at[rank(c)]] += 1; heap += x.cards.length; said[at[x.rank ?? state.claim.rank]] += x.n ?? x.cards.length; }
    const c = state.claim; const top = state.pile.at(-1); const gone = new Uint8Array(R); for (const r of state.gone) gone[at[r]] = 1;
    return { H, L, said, gone, S: Int8Array.from(state.hands, (h) => h.length), heap, depth: state.pile.length, r: c ? at[c.rank] : -1, n: c ? c.n : 0, who: c ? c.seat : -1, lie: !!c && top.cards.some((x) => rank(x) !== c.rank), final: !!c && !state.hands[c.seat].length, turn: state.turn ?? -1, reveals: state.reveals, end: -1, skip: 0 };
  }
  const copy = (w) => ({ ...w, H: w.H.slice(), L: w.L.slice(), said: w.said.slice(), gone: w.gone.slice(), S: w.S.slice() });
  const after = (f, w, s) => { do s = (s + 1) % f.N; while (!w.S[s]); return s; };
  /** Legt Karten: list sind Werte, r der behauptete. */
  function put(f, w, s, list, r) { const { R } = f; let lie = false; for (const x of list) { w.H[s * R + x] -= 1; w.L[s * R + x] += 1; if (x !== r) lie = true; } const n = list.length; w.S[s] -= n; w.heap += n; w.said[r] += n; w.depth += 1; w.r = r; w.n = n; w.who = s; w.lie = lie; w.final = !w.S[s]; w.skip = 0; w.turn = after(f, w, s); }
  /** s zweifelt an der letzten Ansage. */
  function call(f, w, s) {
    const { R, N } = f; const loser = w.lie ? w.who : s; const opener = f.loser ? loser : w.lie ? s : w.who; w.reveals += 1; if (w.final && !w.lie) { for (let p = 0; p < N; p++) for (let x = 0; x < R; x++) w.H[s * R + x] += w.L[p * R + x]; w.S[s] += w.heap; w.end = w.who; return; }
    for (let p = 0; p < N; p++) for (let x = 0; x < R; x++) { w.H[loser * R + x] += w.L[p * R + x]; w.L[p * R + x] = 0; } w.S[loser] += w.heap; w.heap = 0; w.said.fill(0); w.depth = 0; w.r = -1; w.final = false; w.turn = opener; if (w.reveals >= f.limit) w.end = -2;
  }
  /** Punkte für me minus der Schnitt der anderen. */
  function score(f, w, me) {
    const { N } = f; const { S } = w; let sum = 0; let mine = 0; const least = w.end === -2 ? Math.min(...S) : 0;
    for (let s = 0; s < N; s++) { let p = 0; for (let k = 0; k < N; k++) if (S[k] > S[s]) p += 1; if (w.end === -2 ? S[s] === least : s === w.end) p = w.end === -2 ? 2 * p : 2 * (N - 1); if (s === me) mine = p; else sum += p; } return mine - sum / (N - 1);
  }
  /** Welche Werte darf der Nächste behaupten? Schreibt sie in out und liefert ihre Zahl. */
  function allowed(f, w, out) {
    if (w.depth && f.way === 'gleich') { out[0] = w.r; return 1; } const { R } = f; let n = 0; const open = []; for (let r = 0; r < R; r++) if (!w.gone[r]) open.push(r); if (!w.depth || !open.includes(w.r)) { for (const r of open) out[n++] = r; return n; }
    const k = open.indexOf(w.r); const go = (d) => open[(k + d + open.length) % open.length]; for (const r of new Set(f.way === 'hoch' ? [go(1)] : f.way === 'runter' ? [go(-1)] : f.way === 'nah' ? [go(-1), go(0), go(1)] : [go(-1), go(1)])) out[n++] = r; return n;
  }
  /** Spielt die Runde zu Ende. Ich glaube meinen Schätzungen, die anderen spielen nach P. */
  const MAY = new Int8Array(16); const BAG = [];
  function finish(f, w, me, dice) {
    const { R, N, je, most } = f; const { H, L, S, said } = w; const G = f.everyone ? ALL : P;
    for (let guard = 0; guard < 500 && w.end === -1; guard++) {
      const s = w.turn; const base = s * R;
      if (w.depth) {
        // Glauben oder zweifeln. Dürfen alle zweifeln, kommt der Nächste zuletzt dran. skip: Diese haben schon geglaubt
        let done = false; const others = f.everyone ? N - 1 : 1;
        for (let k = 1; k <= others; k++) {
          const who = !f.everyone ? s : w.final ? (w.who + k) % N : k === others ? s : (s + k) % N; if (who === w.who || !S[who] || w.skip >> who & 1) continue;
          const c0 = H[who * R + w.r]; const known = c0 + L[who * R + w.r]; let no;
          if (known + w.n > je) no = who === me || dice() < 0.97; else if (w.final && f.honest) no = false; else {
            const c = who === me ? (w.final ? G.lastLie : G.lie) : w.final ? G.lastDoubt : who === s || !f.everyone ? G.doubt : G.ask;
            const x = c[0] + c[1] * known + c[2] * w.n + c[3] * said[w.r] + c[4] * w.heap + c[5] * Math.max(0, said[w.r] + known - je) + (w.final ? 0 : c[6] / S[w.who]) + (w.depth === 1 ? c[7] : 0) + c[8] * S[who] + (c0 ? 0 : c[9]);
            if (who !== me) no = dice() < curve(x); else { const p = curve(x); no = w.final ? p > 0.12 : p * (2 + w.heap / (N - 1) + 5 / S[w.who]) > (1 - p) * (w.heap + 1); }
          }
          if (no) { call(f, w, who); done = true; break; }
        }
        w.skip = 0;
        if (done) continue; if (w.final) { w.end = w.who; break; }
      }
      if (f.quads) { let off = false; for (let r = 0; r < R; r++) if (H[base + r] >= 4 && r !== w.r && !w.gone[r]) { H[base + r] -= 4; S[s] -= 4; if (je === 4) w.gone[r] = 1; off = true; } if (off && !S[s]) { w.end = s; break; } }
      const n = allowed(f, w, MAY); let r = -1; let top = -1;
      if (w.depth) { for (let i = 0; i < n; i++) { const v = H[base + MAY[i]] + dice() * 0.5; if (v > top) { top = v; r = MAY[i]; } } }
      else { const bluff = dice() < G.open && S[s] > 1; for (let i = 0; i < n; i++) { const c = H[base + MAY[i]]; const v = bluff ? dice() : c ? c + dice() * 1.6 : dice() * 0.1; if (v > top) { top = v; r = MAY[i]; } } if (bluff) { lay(f, w, s, r, 0, 1 + (dice() < 0.6 ? 1 : 0), dice); continue; } }
      const own = Math.min(most, H[base + r]); if (own) lay(f, w, s, r, own, own < most && own < S[s] && dice() < (w.depth ? G.extra : G.part) ? 1 : 0, dice);
      else if (f.honest && S[s] < 2) { if (w.depth) call(f, w, s); else w.end = -2; } else lay(f, w, s, r, 0, S[s] > 2 && most > 1 && dice() < G.pair ? 2 : 1, dice);
    }
    if (w.end === -1) w.end = -2; return score(f, w, me);
  }
  /** Legt good echte und bad falsche Karten, von den falschen zuerst die einzelnen. */
  function lay(f, w, s, r, good, bad, dice) {
    const { R } = f; const base = s * R; BAG.length = 0; for (let k = 0; k < good; k++) BAG.push(r); for (let k = 0; k < bad; k++) { let best = -1; let top = 1e9; for (let x = 0; x < R; x++) { if (x === r) continue; let c = w.H[base + x]; for (const y of BAG) if (y === x) c -= 1; if (c < 1) continue; const v = c + dice() * 0.8; if (v < top) { top = v; best = x; } } if (best < 0) { if (!BAG.length) BAG.push(r); break; } BAG.push(best); }
    put(f, w, s, BAG, r);
  }

  /**
   * Gedachte Verteilungen, die zu den Ansagen passen: Zwei Karten tauschen den Platz, wenn mein Wissen es zulässt und die neue Verteilung
   * die Ansagen mindestens so gut erklärt, sonst nur manchmal (Metropolis). So kommen gelogene Ansagen genau so oft vor, wie es wahrscheinlich ist.
   */
  function dreamer(f, state, seat, dice) {
    const { R, at, N } = f; const know = state.know[seat]; const index = new Map(state.cards.map((c, i) => [c, i])); const spots = []; const card = []; const ranks = state.ranks.length - state.gone.length;
    state.hands.forEach((h, s) => { if (s !== seat) for (const c of h) { spots.push([s, -1, HAND(s)]); card.push(c); } }); state.pile.forEach((x, j) => { if (x.seat !== seat) for (const c of x.cards) { spots.push([x.seat, j, 256 << x.seat]); card.push(c); } });
    const mask = card.map((c) => know[index.get(c)]); const val = card.map((c) => at[rank(c)]); const claims = state.pile.map((x) => ({ s: x.seat, r: at[x.rank ?? state.claim.rank], n: x.n ?? x.cards.length }));
    const hold = new Int8Array(N * R); const pile = new Int8Array(claims.length * R); spots.forEach(([s, j], i) => { if (j < 0) hold[s * R + val[i]] += 1; else pile[j * R + val[i]] += 1; });
    const bold = state.record.map((x) => Math.min(3, Math.max(0.4, (2 * (1 + x.lies)) / (2 + x.lies + x.truths))));
    /** Wie gut erklärt diese Verteilung alle Ansagen? Logarithmus. */
    const G = f.everyone ? ALL : P; const over = (n, k) => { let x = 1; for (let i = 0; i < k; i++) x = x * (n - i) / (i + 1); return Math.max(1, x); };
    function fit() {
      let sum = 0; const have = hold.slice(); const total = new Int16Array(N); for (let s = 0; s < N; s++) for (let r = 0; r < R; r++) total[s] += have[s * R + r];
      for (let j = claims.length - 1; j >= 0; j--) {
        const { s, r, n } = claims[j]; if (s === seat) continue; const left = have[s * R + r]; const t = pile[j * R + r]; for (let x = 0; x < R; x++) have[s * R + x] += pile[j * R + x]; const c0 = left + t; const b = bold[s]; let p;
        // Falsche Karten: Gerade diese hätte er nehmen müssen, meistens lauter einzelne
        const bad = n - t; let which = 1; if (bad) { let ones = 0; let odd = false; for (let x = 0; x < R; x++) { if (x === r) continue; if (have[s * R + x] === 1) ones += 1; else if (pile[j * R + x]) odd = true; } const any = 1 / over(total[s] + n - c0, bad); which = ones < bad ? any : 0.15 * any + (odd ? 0 : 0.85 / over(ones, bad)); }
        if (!j) { let same = 0; for (let x = 0; x < R; x++) if (have[s * R + x]) same += Math.exp(1.5 * have[s * R + x]); const pick = c0 ? Math.exp(1.5 * c0) / same : 0; const only = total[s] < 1; p = !bad ? pick * (left ? 0.06 : 0.87) : t ? pick * 1.4 * G.part * b * which : ((only ? 0.9 : G.open * [0, 0.35, 0.45, 0.2, 0.05][n]) * b * which) / ranks; } else p = c0 ? (!bad && !left ? 0.96 : bad ? 0.015 * b * which : 0.015) : [0, 0.88, 0.11, 0.015, 0.005][n] * which;
        total[s] += n; sum += Math.log(p + 1e-9);
      }
      return sum;
    }
    let now = fit(); const M = spots.length;
    const shake = (times) => {
      for (let k = 0; k < times; k++) {
        const a = Math.floor(dice() * M); const b = Math.floor(dice() * M); const x = spots[a]; const y = spots[b]; if (val[a] === val[b] || (x[0] === y[0] && x[1] === y[1]) || !(mask[a] & y[2]) || !(mask[b] & x[2])) continue;
        const move = (p, v, d) => { if (p[1] < 0) hold[p[0] * R + v] += d; else pile[p[1] * R + v] += d; }; const swap = () => { move(x, val[a], -1); move(y, val[b], -1); const v = val[a]; val[a] = val[b]; val[b] = v; const m = mask[a]; mask[a] = mask[b]; mask[b] = m; move(x, val[a], 1); move(y, val[b], 1); };
        if (!claims.length) { swap(); continue; } swap(); const next = fit(); if (next >= now || dice() < Math.exp(next - now)) now = next; else swap();
      }
    };
    shake(M ? 600 : 0);
    const root = world(f, state); const own = root.H.slice(seat * R, seat * R + R); const ownLaid = root.L.slice(seat * R, seat * R + R);
    return () => {
      shake(M ? 24 : 0); const w = copy(root); w.H.set(hold); w.H.set(own, seat * R); w.L.fill(0); w.L.set(ownLaid, seat * R); claims.forEach((c, j) => { if (c.s !== seat) for (let x = 0; x < R; x++) w.L[c.s * R + x] += pile[j * R + x]; });
      const j = claims.length - 1; if (j >= 0) w.lie = pile[j * R + claims[j].r] !== claims[j].n; return w;
    };
  }

  /** Wählt den Plan, der in den gedachten Runden am meisten bringt. Fast gleich gute wechseln sich ab, damit man nicht berechenbar wird. */
  let memo = null;
  function pro(state, seat, dice, game, ms, may) {
    const f = frame(state); const { at } = f; const until = performance.now() + ms; const list = []; const ask = state.phase === 'frage';
    if (!ask) { const all = plans(state, seat, dice, game).sort((a, b) => b.value - a.value); const kinds = new Set(); for (const x of all) { const key = `${x.rank}|${x.cards.map(rank).sort().join('')}`; if (kinds.has(key) || list.length > 13) continue; kinds.add(key); list.push({ ...x, put: x.cards.map((c) => at[rank(c)]), r: at[x.rank] }); } }
    if (state.claim) list.push({ doubt: true }); if (ask) list.push({ trust: true }); if (list.length === 1) return list[0];
    const next = dreamer(f, state, seat, dice); let live = list.map((x) => ({ ...x, sum: 0, sq: 0, n: 0 })); let rounds = 0; let cut = 60;
    while (T4.fix ? rounds < T4.fix : rounds < T4.most && (rounds < 40 || performance.now() < until)) {
      const base = next(); const salt = Math.floor(dice() * 2 ** 31); rounds += 1;
      for (const x of live) {
        const w = copy(base); const luck = kit.makeRng(salt); if (x.doubt) call(f, w, seat); else if (x.trust) { for (let k = 0; k < f.N; k++) if (k === seat || !state.wait.includes(k)) w.skip |= 1 << k; if (!w.final) w.skip &= ~(1 << w.turn); } else put(f, w, seat, x.put, x.r);
        const v = w.end !== -1 ? score(f, w, seat) : finish(f, w, seat, luck); x.sum += v; x.sq += v * v; x.n += 1;
      }
      if (rounds === cut) { cut *= 2; const top = live.reduce((a, b) => (b.sum > a.sum ? b : a)); live = live.filter((x) => { const gap = (top.sum - x.sum) / rounds; const err = Math.sqrt(((x.sq + top.sq) / rounds) / rounds); return x === top || gap < 2.2 * err; }); if (live.length < 2) break; }
    }
    const top = Math.max(...live.map((x) => x.sum / x.n)); const close = live.filter((x) => x.sum / x.n > top - 3 * T4.heat); return soft(close.map((x) => ({ ...x, value: x.sum / x.n })), dice, T4.heat);
  }
  const T4 = { most: 12000, heat: 0.02, fix: 0, ...tune?.pro };   // höchstens so viele gedachte Runden, wie oft auch der zweitbeste Plan drankommt, feste Zahl von Runden statt der Uhr (Tests)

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
    top: 4,
    choose({ legal, seat, level, sample, game, rng, ms = 400 }) {
      if (legal.length === 1) return legal[0].id;
      const has = (id) => legal.some((a) => a.id === id);
      const state = sample();
      const hand = state.hands[seat].slice().sort();
      state.hands[seat] = hand;
      const dice = kit.makeRng([hand.join(''), seat, level, state.lays, state.reveals, state.phase].join('|'));
      const mood = dice();                                 // immer gleich viele Würfe, sonst zerfällt der Plan
      if (state.phase === 'zeig') return dice.pick(legal).id;
      const deep = level > 3 && simple(state);
      const think = () => { const key = [state.phase, seat, hand.join(''), state.lays, state.reveals, state.claim?.rank, state.hands.map((h) => h.length)].join('|'); if (memo?.key !== key) memo = { key, plan: pro(state, seat, rng, game, ms) }; return memo.plan; };   // jede gewählte Karte ist ein eigener Zug, gerechnet wird nur einmal

      // Glauben oder zweifeln, wenn der ganze Tisch gefragt ist
      if (state.phase === 'frage') {
        const no = deep ? !!think().doubt : level > 2 ? doubtValue(state, seat) + (dice() - 0.5) * W.soft > (state.hands[state.claim.seat].length ? 0.8 : 0.3) : suspects(state, seat, level, dice) && (level === 2 || dice() < 0.5 || !state.hands[state.claim.seat].length);
        if (no) return 'zweifel';
        // Wer wenig von dem Wert hat, wird auch später nichts beweisen können
        return has('raus') && count(hand, state.claim.rank) < 2 && dice() < 0.8 ? 'raus' : 'glaub';
      }

      const four = legal.find((a) => a.id.startsWith('vier:'));
      if (four && (level > 1 || mood < 0.6)) return four.id;

      let plan;
      if (deep) plan = think();
      else if (level > 2) {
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
