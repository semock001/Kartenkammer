/*
 * KI für Katz und Maus.
 *   1  denkt nur manchmal nach. Sonst spielt sie den Vorrat, wenn er gerade passt, oder irgendetwas, und legt gedankenlos ab
 *   2  sucht alle Zugfolgen durch, mit denen der Vorrat passt, und legt ordentlich ab
 *   3  wägt außerdem ab, ob der Gegner danach seinen Vorrat spielen kann, und lässt Karten liegen, die ihm helfen
 *
 *   4  Profi: sucht gründlicher und lässt die besten Zugfolgen gegeneinander antreten. Jede wird in Hunderten gedachter Verteilungen
 *      einige Runden weitergespielt, mit allen Ablagen, Vorräten und Partnern. Gezählt wird, wer danach im Vorrat vorn liegt
 *
 * Gesucht wird im Kopf mit Zahlen statt Karten: h = Höhe der Stapel in der Mitte, Werte 1 bis 13, 0 = Joker.
 * Verdeckte Karten kennt die KI nicht. Dafür rechnet sie mit der Zahl der Karten, die sie noch nicht gesehen hat.
 */
const bau = (kit, tune) => {
  const last = (l) => l[l.length - 1];
  const W = {
    ziel: 40,         // eine Karte vom Vorrat spielen
    aussicht: 14,     // nächstes Mal spielen können
    gefahr: 40,       // der Gegner kann als Nächstes spielen
    joker: 7,         // einen Joker ausgeben
    leer: 11,         // leere Hand, also neue Karten
    karte: 0.7,       // eine Handkarte weniger heißt eine neue mehr
    frei: 1.4,        // freie Ablage
    folge: 1.1, gleich: 0.5, zu: 2.1,   // wie man ablegt: absteigend, gleich, verdeckend
    zuege: 7, wahl: 10, glaube: 0.002, zeit: 900, welten: 4000,   // Profi: so viele Züge weit, so viele Zugfolgen, Gewicht der ersten Schätzung, Zeit und Verteilungen höchstens
    ...tune,
  };

  /** Wie wahrscheinlich kommt jemand mit n unbekannten Karten vom Stand h bis zum Wert goal? have: bekannte eigene Handkarten je Wert, piles: seine Ablagen. */
  function reach(ctx, h, goal, have, wild, piles, n) {
    if (goal === 0) return 1; let best = 0; let miss = 1;
    for (const top of new Set(h)) {
      if (top >= goal) continue; let gaps = 0; let chance = 1; let one = 0; let jokers = wild; const depth = piles.map((p) => p.length);
      for (let v = top + 1; v < goal; v++) {
        if (have && have[v] > 0) continue; const k = piles.findIndex((p, i) => depth[i] > 0 && p[depth[i] - 1] === v); if (k >= 0) { depth[k] -= 1; continue; }
        if (jokers > 0 && !(v === 1 && ctx.ohneAss)) { jokers -= 1; continue; }
        gaps += 1; const p = 1 - (1 - ctx.unseen[v] / ctx.total) ** n; one = one * p + chance * ctx.wildP(n); chance *= p; if (gaps > 4) { chance = 0; one = 0; break; }
      }
      const p = Math.min(1, chance + one * 0.8); if (p > best) best = p; miss *= 1 - p;
    }
    return 0.6 * best + 0.4 * (1 - miss);
  }

  /** Was die KI weiß, als Zahlen. */
  function read(state, seat, game) {
    const v = (c) => (game.isWild(state, c) ? 0 : game.val(c)); const n = state.hands.length;
    const seen = [...state.hands[seat], ...state.ablage.flat(2), ...state.mitte.flat(), ...state.vorrat.map(last).filter(Boolean)]; const decks = Math.max(2, n); const unseen = Array(14).fill(4 * decks);
    unseen[0] = 0; if (state.hoch === 12) { unseen[0] += 4 * decks; unseen[13] = 0; } const jokers = state.vorrat.flat().length + state.hands.flat().length + state.ablage.flat(2).length + state.mitte.flat().length + state.stapel.length - 52 * decks; unseen[0] += Math.max(0, jokers);
    for (const c of seen) unseen[v(c)] = Math.max(0, unseen[v(c)] - 1); const total = Math.max(1, unseen.reduce((a, b) => a + b, 0));
    const ctx = { unseen, total, ohneAss: state.ohneAss, hoch: state.hoch, wildP: (k) => 1 - (1 - unseen[0] / total) ** k };
    const friend = (s) => !!state.teams && state.teams[s] === state.teams[seat]; const mates = game.mates(state, seat);
    return { ctx, v, friend, mates, n };
  }

  /** Durchsucht alle Folgen dieses Zugs. Liefert die erste Aktion der besten. */
  function search(state, seat, legal, level, game, rng, lines = null, ms = 90) {
    const { ctx, v, friend, mates, n } = read(state, seat, game); const strong = level >= 3; const Q = lines ? { ...W, folge: F.folge, klein: F.klein } : { ...W, klein: 0.5 }; const end = performance.now() + ms; const LIMIT = lines ? 2500 : 900;
    const hand0 = Array(14).fill(0); for (const c of state.hands[seat]) hand0[v(c)] += 1; const goal = state.vorrat[seat].length ? v(last(state.vorrat[seat])) : null;
    // Ablagen, von denen gespielt werden darf: die eigenen, dann die des Partners. Nur die Lage oben zählt.
    const piles0 = state.ablage[seat].map((p) => p.map(v)); const extra0 = state.hilfe === 'alles' ? mates.flatMap((s) => state.ablage[s].map((p) => p.map(v))) : []; const mateGoals = mates.filter((s) => state.vorrat[s].length).map((s) => v(last(state.vorrat[s])));
    const ids = new Map(); for (const a of legal) if (a.zone && a.zone[0] === 'm' && !a.drag) ids.set(a.id, a);
    const foes = state.hands.map((_, s) => s).filter((s) => s !== seat && !friend(s) && state.vorrat[s].length).map((s) => ({ goal: v(last(state.vorrat[s])), piles: state.ablage[s].map((p) => p.map(v)), n: Math.max(state.handkarten, 1), near: ((s - seat + n) % n), left: state.vorrat[s].length }));
    const own = kit.sum(state.vorrat[seat].length ? [state.vorrat[seat].length] : [0]);
    const seen = new Set(); const best = { value: -1e9, first: null, drop: null }; let nodes = 0;

    const danger = (h) => { let d = 0; for (const f of foes) { const p = reach(ctx, h, f.goal, null, 0, f.piles, f.n) * (f.near === 1 ? 1 : 0.7); d = Math.max(d, p * (f.left < own ? 1.15 : 1) * (f.left <= 2 ? 1.6 : 1)); } return d * W.gefahr; };
    const consider = (value, first, drop, s, won) => {
      const x = value + rng() * 0.01; if (x > best.value) { best.value = x; best.first = first; best.drop = drop; } if (!lines) return;
      const key = `${s.h.join()}|${s.hand.join()}|${s.piles.map((p) => p.length).join()}|${s.extra.map((p) => p.length).join()}|${drop?.join() ?? ''}|${won ?? ''}`; const old = lines.get(key); if (old && old.value >= x) return;   // für Profi: jede Zugfolge mit dem Stand, den sie hinterlässt
      lines.set(key, { value: x, first, drop, won, h: s.h.slice(), hand: s.hand.slice(), piles: s.piles.map((p) => p.slice()), extra: s.extra.map((p) => p.slice()) });
    };

    /** Zug beenden: beste Ablage in diesem Stand. */
    function finish(s, first) {
      let base = -W.joker * s.jokers + W.karte * s.used; if (strong) base -= danger(s.h);
      const count = s.hand.reduce((a, b) => a + b, 0); if (!count) { consider(base + W.leer * (state.weiter ? 1 : 0.7), first, null, s, null); return; }
      const ordered = goal === null ? 0 : null;
      for (let c = 0; c < 14; c++) {
        if (!s.hand[c]) continue; s.hand[c] -= 1; const wild = s.hand[0];
        for (let k = 0; k < s.piles.length; k++) {
          const p = s.piles[k]; const t = last(p); let q; if (t === undefined) q = -Q.frei * 0.5; else if (c === 0) q = -2; else if (t === 0) q = -6; else if (t === c) q = Q.gleich; else if (t === c + 1) q = Q.folge; else q = -Q.zu - (goal && t < goal ? 0.8 : 0) - (p.length > 1 && last(p.slice(0, -1)) - t <= 1 && last(p.slice(0, -1)) >= t ? 0.6 : 0);
          if (c === 0) q -= 9; else if (goal && c < goal) q -= Q.klein; else q += 0.02 * c;
          p.push(c); const see = goal === null ? 0 : ordered ?? reach(ctx, s.h, goal, s.hand, wild, s.piles, state.handkarten - count + 1); p.pop();
          consider(base + q + W.aussicht * see * (strong ? 1 : 0.8), first, [c, k], s, null);
        }
        s.hand[c] += 1;
      }
    }

    function walk(s, first) {
      if (++nodes > LIMIT || performance.now() > end) return;
      const key = `${s.h.slice().sort((a, b) => a - b).join()}|${s.hand.join()}|${s.piles.map((p) => p.length).join()}|${s.extra.map((p) => p.length).join()}`; if (seen.has(key)) return; seen.add(key);
      if (first || !legal.every((a) => a.zone?.[0] === 'm')) finish(s, first);
      const tried = new Set();
      const step = (val, from, remove, undo, prize) => {
        s.h.forEach((height, i) => {
          if (val === 0 ? ctx.ohneAss && height === 0 : height !== val - 1) return; const mark = `${from}>${height}`; if (tried.has(mark)) return; tried.add(mark);
          const move = first || { val, from, height }; remove(); const old = s.h[i]; s.h[i] = old + 1 === ctx.hoch ? 0 : old + 1;
          if (val === 0) s.jokers += prize ? 0 : 1;
          if (prize) { const left = s.hand.reduce((a, b) => a + b, 0); consider(prize - W.joker * s.jokers + W.karte * s.used - (strong ? danger(s.h) * 0.25 : 0) + s.hand[0] * 2 + (left ? 0 : 3), move, null, s, from); } else if (s.hand.every((x) => !x) && state.weiter && from === 'hand') consider(W.leer * 1.2 - W.joker * s.jokers + W.karte * s.used - (strong ? danger(s.h) * 0.4 : 0), move, null, s, null); else walk(s, move);
          if (val === 0) s.jokers -= prize ? 0 : 1; s.h[i] = old; undo();
        });
      };
      if (goal !== null) step(goal, 'vorrat', () => {}, () => {}, W.ziel + (goal === 0 ? 1 : 0));
      mateGoals.forEach((g, i) => step(g, `partner${i}`, () => {}, () => {}, W.ziel * 0.85));
      for (let c = 1; c < 14; c++) if (s.hand[c]) step(c, 'hand', () => { s.hand[c] -= 1; s.used += 1; }, () => { s.hand[c] += 1; s.used -= 1; });
      s.piles.forEach((p, k) => { if (p.length) { const t = last(p); step(t, `a${k}`, () => { p.pop(); s.used += p.length ? 0.3 : 0.9; }, () => { s.used -= p.length ? 0.3 : 0.9; p.push(t); }); } });
      s.extra.forEach((p, k) => { if (p.length) { const t = last(p); step(t, `b${k}`, () => { p.pop(); }, () => { p.push(t); }); } });
      if (s.hand[0]) step(0, 'hand', () => { s.hand[0] -= 1; s.used += 1; }, () => { s.hand[0] += 1; s.used -= 1; });
    }
    // 'hand>h' muss je Wert verschieden sein: der Wert steckt schon in der Höhe (Wert = Höhe + 1), nur Joker brauchen ein eigenes Zeichen.
    walk({ h: state.mitte.map((m) => m.length), hand: hand0, piles: piles0, extra: extra0, used: 0, jokers: 0 }, null);
    return { best, ids };
  }

  /* ---------------------------------------------------------------- */
  /* Profi: gedachte Partien aus Zahlen. Je Sitz und Ablage DEEP Plätze, der Stapel zum Ziehen ist ein Haufen, aus dem man blind greift. */
  /* ---------------------------------------------------------------- */
  const DEEP = 80;
  /** Faustregel in den gedachten Partien: weg: so nah darf ein Stapel an die Karte eines Gegners, joker: so viele Joker ist eine Vorratskarte höchstens wert, der Rest sagt, wie abgelegt wird. In Tausenden Partien gegen sich selbst eingestellt: Freie Ablagen füllt man besser zuerst. */
  const F = { weg: 3, joker: 9, frei: 0.7, folge: -1, gleich: 0.5, zu: 2.1, ziel: 0.8, hoch: 0.6, paar: 0.2, klein: 1.4, wert: 0.02, platz: 0, ...tune?.faust };
  function blank(n, m, k) { return { n, m, k, hand: new Int8Array(n * 14), hn: new Int16Array(n), pile: new Int8Array(n * m * DEEP), pn: new Int16Array(n * m), v: new Int8Array(n * 40), vn: new Int16Array(n), h: new Int8Array(k), jk: new Int8Array(k), st: new Int8Array(400), sn: 0 }; }
  function copy(a, b) { a.hand.set(b.hand); a.hn.set(b.hn); a.pile.set(b.pile); a.pn.set(b.pn); a.v.set(b.v); a.vn.set(b.vn); a.h.set(b.h); a.jk.set(b.jk); a.st.set(b.st); a.sn = b.sn; }

  function theatre(state, seat, game, rng, faust = null) {
    const n = state.hands.length; const m = state.ablage[0].length; const K = state.mitte.length; const v = (c) => (game.isWild(state, c) ? 0 : game.val(c)); const top = state.hoch; const full = state.handkarten;
    const friends = state.hands.map((_, s) => game.mates(state, s)); const same = (a, b) => a === b || (!!state.teams && state.teams[a] === state.teams[b]); const help = state.hilfe === 'alles';
    const pool = Int8Array.from([...state.hands.flatMap((h, s) => (s === seat ? [] : h)), ...state.vorrat.flatMap((p) => p.slice(0, -1)), ...state.stapel].map(v)); const base = blank(n, m, K); const w = blank(n, m, K);
    // Was feststeht
    state.hands[seat].forEach((c) => { base.hand[seat * 14 + v(c)] += 1; }); state.hands.forEach((h, s) => { base.hn[s] = h.length; base.vn[s] = state.vorrat[s].length; if (h.length || state.vorrat[s].length) { const l = state.vorrat[s]; if (l.length) base.v[s * 40 + l.length - 1] = v(last(l)); } });
    state.ablage.forEach((row, s) => row.forEach((p, k) => { const l = p.slice(1 - DEEP); base.pn[s * m + k] = l.length; l.forEach((c, i) => { base.pile[(s * m + k) * DEEP + i] = v(c); }); })); state.mitte.forEach((p, k) => { base.h[k] = p.length; base.jk[k] = p.filter((c) => v(c) === 0).length; });
    /** Neue gedachte Verteilung der unbekannten Karten. */
    function deal() {
      for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const x = pool[i]; pool[i] = pool[j]; pool[j] = x; } let at = 0;
      for (let s = 0; s < n; s++) { if (s !== seat) { base.hand.fill(0, s * 14, s * 14 + 14); for (let i = 0; i < base.hn[s]; i++) base.hand[s * 14 + pool[at++]] += 1; } for (let i = 0; i < base.vn[s] - 1; i++) base.v[s * 40 + i] = pool[at++]; }
      base.sn = 0; while (at < pool.length) base.st[base.sn++] = pool[at++];
    }
    function draw(s) { while (w.hn[s] < full && w.sn) { const i = Math.floor(rng() * w.sn); w.hand[s * 14 + w.st[i]] += 1; w.st[i] = w.st[--w.sn]; w.hn[s] += 1; } }
    const goal = (s) => (w.vn[s] ? w.v[s * 40 + w.vn[s] - 1] : -1); const peek = (q) => (w.pn[q] ? w.pile[q * DEEP + w.pn[q] - 1] : -1);
    /** Eine Karte kommt auf Stapel k. Ist er voll, wandert er zurück in den Haufen. */
    function raise(k, wild) { w.h[k] += 1; if (wild) w.jk[k] += 1; if (w.h[k] >= top) { for (let x = 1; x <= top; x++) if (w.sn < 399) w.st[w.sn++] = x > w.jk[k] ? x : 0; w.h[k] = 0; w.jk[k] = 0; } }
    const won = (s) => { if (w.vn[s]) return false; if (!state.beide) return true; for (let x = 0; x < n; x++) if (same(s, x) && w.vn[x]) return false; return true; };
    const deep = new Int16Array(n * m); const used = new Int8Array(14);
    /** Wie viele Joker braucht s, um von Stapel k aus bis zum Wert g zu kommen? 99: gar nicht. Mit run wird es auch gespielt. */
    function chain(s, k, g, run) {
      const from = w.h[k]; if (from >= g) return 99; if (!run) { used.fill(0); for (let q = s * m; q < s * m + m; q++) deep[q] = w.pn[q]; if (help) for (const f of friends[s]) for (let q = f * m; q < f * m + m; q++) deep[q] = w.pn[q]; } let jokers = 0;
      for (let x = from + 1; x < g; x++) {
        const at = s * 14 + x; if (w.hand[at] - (run ? 0 : used[x]) > 0) { if (run) { w.hand[at] -= 1; w.hn[s] -= 1; raise(k, false); } else used[x] += 1; continue; }
        let q = -1; for (let i = s * m; i < s * m + m && q < 0; i++) { const d = run ? w.pn[i] : deep[i]; if (d && w.pile[i * DEEP + d - 1] === x) q = i; } if (q < 0 && help) for (const f of friends[s]) for (let i = f * m; i < f * m + m && q < 0; i++) { const d = run ? w.pn[i] : deep[i]; if (d && w.pile[i * DEEP + d - 1] === x) q = i; }
        if (q >= 0) { if (run) { w.pn[q] -= 1; raise(k, false); } else deep[q] -= 1; continue; }
        if (x === 1 && state.ohneAss) return 99; jokers += 1; if (run) { w.hand[s * 14] -= 1; w.hn[s] -= 1; raise(k, true); } else if (jokers > w.hand[s * 14]) return 99;
      }
      return jokers;
    }
    /** Hilft Stapelhöhe x einem Gegner? */
    function helps(s, x, k = F) { for (let f = 0; f < n; f++) { if (same(s, f) || !w.vn[f]) continue; const g = goal(f); if (g > x && g - 1 - x < k.weg) return true; } return false; }
    /** Ein ganzer Zug von s. Liefert true, wenn er damit gewinnt. fresh: Der Zug beginnt erst (Karten nachziehen). */
    function turn(s, fresh) {
      if (fresh) draw(s); const me = s * 14; const f = faust ? faust[s] : F;
      for (let guard = 0; guard < 60; guard++) {
        let bestK = -1; let cost = 99; let whose = s;                                                    // 1. den Vorrat, den eigenen zuerst
        for (let i = -1; i < friends[s].length && cost === 99; i++) { const o = i < 0 ? s : friends[s][i]; const g = goal(o); if (g < 0) continue; for (let k = 0; k < K; k++) { const c = g === 0 ? (state.ohneAss && !w.h[k] ? 99 : helps(s, w.h[k] + 1, f) ? 1 : 0) : chain(s, k, g, false); if (c < cost && c <= f.joker) { cost = c; bestK = k; whose = o; } } }
        if (cost < 99) { const g = goal(whose); if (g) chain(s, bestK, g, true); raise(bestK, g === 0); w.vn[whose] -= 1; if (!w.vn[whose] && won(whose)) return true; if (!w.hn[s] && state.weiter) draw(s); continue; }
        let moved = false;                                                                               // 2. was sonst passt, wenn es den Gegnern nicht hilft
        for (let k = 0; k < K; k++) {
          const x = w.h[k] + 1; if (helps(s, x === top ? 0 : x, f) && !(w.hn[s] === 1 && w.hand[me + x])) continue; if (w.hand[me + x]) { w.hand[me + x] -= 1; w.hn[s] -= 1; raise(k, false); moved = true; break; }
          for (let q = s * m; q < s * m + m; q++) if (w.pn[q] && w.pile[q * DEEP + w.pn[q] - 1] === x) { w.pn[q] -= 1; raise(k, false); moved = true; break; } if (moved) break;
        }
        if (moved) { if (!w.hn[s]) { if (state.weiter) draw(s); else return false; } continue; }
        break;
      }
      if (!w.hn[s]) return false; const g = goal(s); let best = -1e9; let bc = 0; let bq = s * m;                 // 3. ablegen: gleich, absteigend, auf einen freien Platz, sonst möglichst wenig verdecken
      for (let c = 0; c < 14; c++) { if (!w.hand[me + c]) continue; for (let q = s * m; q < s * m + m; q++) { const t = peek(q); let x = c === 0 ? -11 : g > 0 && c < g ? -f.klein : f.wert * c; if (w.hand[me + c] > 1) x += f.paar; if (t < 0) x -= f.frei; else if (c === 0) x -= 2; else if (t === 0) x -= 6; else if (t === c) x += f.gleich; else if (t === c + 1) x += f.folge; else x -= f.zu + (g > 0 && t < g ? f.ziel : 0) + (t < c ? f.hoch : 0) - (w.pn[q] > 3 ? f.platz : 0); if (x > best) { best = x; bc = c; bq = q; } } }
      w.hand[me + bc] -= 1; w.hn[s] -= 1; if (w.pn[bq] < DEEP) w.pile[bq * DEEP + w.pn[bq]++] = bc; return false;
    }
    /** Was ein Stand wert ist: Vorsprung im Vorrat, kurz vor dem Ziel zählt er mehr. */
    function worth(winner) {
      let mine = 0; let his = 99; for (let s = 0; s < n; s++) { if (same(s, seat)) { if (state.beide || s === seat || w.vn[s] < mine) mine = state.beide ? mine + w.vn[s] : w.vn[s]; } else if (state.beide && state.teams) his = his === 99 ? w.vn[s] : his + w.vn[s]; else his = Math.min(his, w.vn[s]); }
      const rest = state.wertung !== 'sieg'; if (winner >= 0) return same(winner, seat) ? 1 + (rest ? his * 0.05 : 0) : -1 - (rest ? mine * 0.05 : 0);
      const d = his - mine; return Math.tanh(d / (2.5 + 0.35 * Math.min(mine, his))) + (rest ? d * 0.03 : 0);
    }
    /** Spielt eine Zugfolge und danach einige Züge weiter. */
    function play(line) {
      copy(w, base); w.hand.set(line.hand, seat * 14); w.hn[seat] = line.hand.reduce((a, b) => a + b, 0); line.h.forEach((x, k) => { if (x < w.h[k] || (x === 0 && w.h[k])) w.jk[k] = 0; w.h[k] = x; }); line.piles.forEach((p, k) => { w.pn[seat * m + k] = Math.min(DEEP - 1, p.length); }); if (help) line.extra.forEach((p, i) => { w.pn[friends[seat][Math.floor(i / m)] * m + (i % m)] = Math.min(DEEP - 1, p.length); });
      if (line.won !== null) { const o = line.won === 'vorrat' ? seat : friends[seat].filter((f) => base.vn[f])[Number(line.won.slice(7))]; w.vn[o] -= 1; if (!w.vn[o] && won(o)) return worth(o); if (!w.hn[seat] && state.weiter) draw(seat); if (turn(seat, false)) return worth(seat); } else if (line.drop) { const [c, k] = line.drop; const q = seat * m + k; if (w.pn[q] < DEEP) w.pile[q * DEEP + w.pn[q]++] = c; } else if (!w.hn[seat] && state.weiter) { draw(seat); if (turn(seat, false)) return worth(seat); }
      for (let t = 1, s = seat; t <= W.zuege * Math.max(1, n / 2) || t % n; t++) { s = (s + 1) % n; if (turn(s, true)) return worth(s); }
      return worth(-1);
    }
    /** Eine ganze Partie nach Faustregel ab hier, für das Einstellen. Liefert den Sieger oder null. */
    const whole = (first, most = 240) => { copy(w, base); for (let t = 0, s = first; t < most; t++, s = (s + 1) % n) if (turn(s, true)) return s; return null; };
    return { deal, play, whole, left: (s) => w.vn[s] };
  }

  /** Lässt die besten Zugfolgen der Suche in denselben gedachten Verteilungen gegeneinander antreten. */
  function master(state, seat, legal, game, rng, ms) {
    const start = performance.now(); const end = start + Math.min(W.zeit, ms * 0.9); const lines = new Map(); const { best } = search(state, seat, legal, 4, game, rng, lines, Math.min(90, ms * 0.25));
    let arms = [...lines.values()].sort((a, b) => b.value - a.value).slice(0, W.wahl); if (arms.length < 2) return best; const mark = (a) => `${a.first ? `${a.first.val}${a.first.from}${a.first.height}` : a.drop?.join()}`; const T = theatre(state, seat, game, rng); arms.forEach((a) => { a.sum = 0; a.sq = 0; a.plus = a.value * W.glaube; });
    let done = 0; for (let i = 1; i <= W.welten; i++) {
      if (performance.now() > end || new Set(arms.map(mark)).size < 2) break; done = i; T.deal(); for (const a of arms) { const x = T.play(a); a.sum += x; a.sq += x * x; }
      if (i >= 32 && i % 16 === 0) { const mean = (x) => x.sum / i + x.plus; const top = arms.reduce((p, q) => (mean(q) > mean(p) ? q : p)); const err = (x) => (x.sq / i - (x.sum / i) ** 2) / i; arms = arms.filter((x) => x === top || mean(top) - mean(x) < 2.6 * Math.sqrt(err(x) + err(top) + 1e-9)); }
    }
    const mean = (x) => x.sum / Math.max(1, done) + x.plus; return arms.reduce((p, q) => (mean(q) > mean(p) ? q : p));
  }

  /** Übersetzt den gedachten Zug in eine erlaubte Aktion. */
  function toAction(state, seat, legal, move, game) {
    const v = (c) => (game.isWild(state, c) ? 0 : game.val(c)); const mates = game.mates(state, seat); const goals = mates.filter((s) => state.vorrat[s].length).map((s) => last(state.vorrat[s])); const extra = mates.flatMap((s) => state.ablage[s]);
    const from = move.from; const card = from === 'vorrat' ? [last(state.vorrat[seat])] : from === 'hand' ? state.hands[seat].filter((c) => v(c) === move.val) : from.startsWith('partner') ? [goals[Number(from.slice(7))]] : from[0] === 'a' ? [last(state.ablage[seat][Number(from.slice(1))])] : [last(extra[Number(from.slice(1))])];
    return legal.find((a) => card.includes(a.card) && a.zone[0] === 'm' && state.mitte[Number(a.zone.slice(1))].length === move.height)?.id;
  }

  return {
    top: 4, theatre, F,                                             // für Tests und zum Einstellen der Faustregel
    choose({ legal, seat, level, rng, game, sample, ms = 1200 }) {
      const state = sample(); const top = last(state.vorrat[seat]); const mid = legal.filter((a) => a.zone?.[0] === 'm' && !a.drag); const drop = legal.filter((a) => a.zone?.[0] === 'a');
      if (level === 1 && rng() < 0.6) {
        const now = mid.find((a) => a.card === top); if (now) return now.id;
        const plain = mid.filter((a) => !game.isWild(state, a.card)); if (plain.length && rng() < 0.75) return rng.pick(plain).id; if (mid.length && rng() < 0.25) return rng.pick(mid).id;
        const calm = drop.filter((a) => !game.isWild(state, a.card)); return (calm.length ? rng.pick(calm) : drop[0] || legal.find((a) => a.id === 'ende') || legal[0]).id;
      }
      const now = mid.find((a) => a.card === top && !a.choose); if (now) return now.id;   // je früher, desto eher weiß man, was darunter liegt
      const best = level === 4 ? master(state, seat, legal, game, rng, ms) : search(state, seat, legal, level, game, rng).best; const v = (c) => (game.isWild(state, c) ? 0 : game.val(c));
      if (best.first) { const id = toAction(state, seat, legal, best.first, game); if (id) return id; }
      if (best.drop) { const [c, k] = best.drop; const same = drop.filter((a) => v(a.card) === c); const hit = same.find((a) => Number(a.zone.split('.')[1]) === k) || same[0]; if (hit) return hit.id; }
      return (drop.find((a) => !game.isWild(state, a.card)) || legal.find((a) => a.id === 'ende') || drop[0] || legal[0]).id;
    },
  };
};
/*PROBE*/ export default (kit) => { const V = {"5": {"glaube": 0}, "6": {"glaube": 0.006}, "7": {"zuege": 12}}; const b = bau(kit); const alt = Object.fromEntries(Object.entries(V).map(([k, t]) => [k, bau(kit, t)])); return { ...b, choose: (x) => (alt[x.level] ? alt[x.level].choose({ ...x, level: 4 }) : b.choose(x)) }; };
