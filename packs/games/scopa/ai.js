/*
 * KI für Scopa. Stufe 1 und 2 bewerten jede Möglichkeit mit Faustregeln: Was bringt sie ein, und wie leicht fegt der
 * Nächste danach den Tisch? Stufe 1 irrt sich dabei oft und denkt nicht an die Gefahr, Stufe 2 merkt sich keine Karten.
 * Stufe 3 weiß, was schon weg ist, verteilt den Rest viele Male zufällig und rechnet die Karten auf den Händen
 * mit allen Möglichkeiten durch. Was danach noch kommt, wird je Verteilung ausgelost und mit abgerechnet.
 * Sind keine Karten mehr im Stapel, ist das zu zweit eine exakte Rechnung. Sind es noch zu viele Karten (Scopone),
 * spielt sie jeden eigenen Zug mit denselben Faustregeln bis zum Ende aus.
 *
 * Karten sind Zahlen: Farbe × 10 + Wert − 1, Farben C S H D. Eine Möglichkeit ist ein Bitmuster über die Karten auf dem Tisch.
 */
export default (kit) => {
  const SUITS = 'CSHD'; const ORDER = 'A234567JQK'; const PRIM = [16, 12, 13, 14, 15, 18, 21, 10, 10, 10]; const GOLD = 36; const KING = 39;
  const num = (id) => SUITS.indexOf(id[0]) * 10 + ORDER.indexOf(id[1]); const name = (c) => `${SUITS[(c / 10) | 0]}${ORDER[c % 10]}.0`;
  const bits = (x) => { let n = 0; for (; x; x &= x - 1) n += 1; return n; };

  /* ---------------------------------------------------------- Regeln in Zahlen */
  /** Was kann eine Karte vom Wert v nehmen? Bitmuster über T[0] bis T[n-1]. */
  function sums(T, n, want, out) { const go = (i, left, m) => { if (!left) { out.push(m); return; } for (let k = i; k < n && out.length < 60; k++) { const v = T[k] % 10 + 1; if (v <= left) go(k + 1, left - v, m | (1 << k)); } }; if (want > 0) go(0, want, 0); }
  function caps(T, n, v, R) {
    if (!n) return []; const out = []; if (v === 1 && R.ass) { let ace = false; for (let i = 0; i < n; i++) if (T[i] % 10 === 0) ace = true; if (!(R.assass && ace)) return [n > 30 ? -1 : (1 << n) - 1]; }
    if (R.art === 'quindici') { sums(T, n, 15 - v, out); return out; }
    for (let i = 0; i < n; i++) if (T[i] % 10 + 1 === v) out.push(1 << i); if (out.length && R.gleich && R.art !== 'cirulla') return out;
    const more = []; sums(T, n, v, more); for (const m of more) if (m & (m - 1)) out.push(m); if (R.art === 'cirulla') sums(T, n, 15 - v, out); return out;
  }
  // Was eine Seite hat, steht in zehn Zahlen: Karten, Karo, Karo als Bitmuster, beste Primiera je Farbe, Siebenen, Sechsen, Punkte aus Scope
  const W = 10; const CNT = 0; const COIN = 1; const MASK = 2; const BEST = 3; const SEV = 7; const SIX = 8; const PTS = 9;
  function gain(A, k, c) { const b = k * W; const s = (c / 10) | 0; const r = c % 10; A[b] += 1; if (s === 3) { A[b + COIN] += 1; A[b + MASK] |= 1 << r; } if (PRIM[r] > A[b + BEST + s]) A[b + BEST + s] = PRIM[r]; if (r === 6) A[b + SEV] += 1; else if (r === 5) A[b + SIX] += 1; }
  function lead(S, f) { let best = 0; let who = -1; for (let k = 0; k < S; k++) { const x = f(k); if (x > best) { best = x; who = k; } else if (x === best) who = -1; } return who; }
  const CHAIN = (m) => { let n = 0; while (n < 10 && m & (1 << n)) n += 1; return n; };
  /** Rechnet eine Runde ab, Punkte je Seite in out. */
  function settle(A, S, R, out) {
    for (let k = 0; k < S; k++) { const b = k * W; const m = A[b + MASK]; let p = A[b + PTS]; if (m & 64) p += 1; if (R.rebello && m & 512) p += 1; if (R.napola && (m & 7) === 7) p += CHAIN(m); if (R.grande && (m & 896) === 896) p += 5; if (R.kappe && m === 1023) p += 12; out[k] = p; }
    let w = lead(S, (k) => A[k * W + CNT]); if (w >= 0) out[w] += 1; w = lead(S, (k) => A[k * W + COIN]); if (w >= 0) out[w] += 1;
    if (R.primiera === 'klassisch') { w = lead(S, (k) => { const b = k * W + BEST; return A[b] && A[b + 1] && A[b + 2] && A[b + 3] ? A[b] + A[b + 1] + A[b + 2] + A[b + 3] : 0; }); if (w >= 0) out[w] += 1; } else if (R.primiera === 'siebenen') { w = lead(S, (k) => A[k * W + SEV] * 10 + A[k * W + SIX]); if (w >= 0) out[w] += 1; }
  }

  /* ---------------------------------------------------------- Lage */
  function world(state, me) {
    const R = state.rules; const S = state.piles.length; const n = state.hands.length; const base = new Int32Array(S * W); state.piles.forEach((p, k) => { for (const c of p) gain(base, k, num(c)); base[k * W + PTS] = state.scope[k] + state.extra[k]; });
    const fixed = state.hands.map((h, i) => (i === me || state.open[i] ? h.map(num) : null)); const pool = [...state.stock, ...state.hands.flatMap((h, i) => (fixed[i] ? [] : h))].map(num);
    return { n, S, me, R, team: state.team, base, fixed, size: state.hands.map((h) => h.length), pool, table: state.table.map(num), last: state.last === null ? -1 : state.team[state.last], turn: state.turn, stock: state.stock.length, each: state.each };
  }
  /** Wie viel ist es ungefähr wert, diese Karte zu bekommen? */
  function worth(R) {
    const w = new Float64Array(40); for (let c = 0; c < 40; c++) { const r = c % 10; w[c] = 0.055 + (c >= 30 ? 0.13 : 0) + (r === 6 ? 0.2 : r === 5 ? 0.07 : r === 0 ? 0.05 : 0); }
    w[GOLD] += 0.9; if (R.rebello) w[KING] += 0.95; if (R.napola) for (let r = 0; r < 3; r++) w[30 + r] += 0.45; if (R.grande) for (let r = 7; r < 10; r++) w[30 + r] += 0.6; return w;
  }
  /** Zu welchem Kartenwert fegt man einen Tisch mit dieser Summe leer? 0 heißt: mit keiner Karte. */
  const broom = (R, sum) => (R.art === 'quindici' ? (sum > 4 && sum < 15 ? 15 - sum : 0) : sum <= 10 ? sum : 0);
  const ends = (w, p) => !w.stock && w.size.every((x, i) => x === (i === p ? 1 : 0));

  /** Alle Möglichkeiten des Sitzes: { c, m } mit m = 0 für Hinlegen. */
  function moves(w, hand) {
    const list = []; for (const c of hand) { const all = caps(w.table, w.table.length, c % 10 + 1, w.R); if (all.length) for (const m of all) list.push({ c, m }); else list.push({ c, m: 0 }); }
    return w.R.pflicht && list.some((x) => x.m) ? list.filter((x) => x.m) : list;
  }
  /** Faustregel: Was bringt der Zug, und wie wahrscheinlich fegt der Nächste danach? left: ungesehene Karten je Wert. */
  function rate(w, x, val, left, fear) {
    const { table, R } = w; const n = table.length; let v = x.m ? val[x.c] : -val[x.c] * 0.55; let sum = x.m ? 0 : x.c % 10 + 1; let rest = x.m ? 0 : 1; const full = x.m && bits(x.m) === n;
    for (let i = 0; i < n; i++) if (x.m & (1 << i)) v += val[table[i]]; else { sum += table[i] % 10 + 1; rest += 1; }
    if (full && (!ends(w, w.me) || R.letzte) && !(x.c % 10 === 0 && R.ass === 'nimmt' && n > 1)) v += 1; if (!fear || !rest) return v;
    const total = kit.sum(left); const b = broom(R, sum); const k = w.size[(w.me + 1) % w.n] || w.each; const p = (z) => 1 - Math.pow(1 - z / Math.max(z, total), k);
    if (b) v -= p(left[b - 1]) * 1.05; if (R.art === 'cirulla' && sum > 4 && sum < 15) v -= p(left[14 - sum]); if (R.ass === 'scopa') v -= p(left[0]) * 0.6; return v;
  }

  /* ---------------------------------------------------------- Durchrechnen */
  const DEEP = 20; const AT = Array.from({ length: DEEP + 1 }, () => new Int32Array(6 * W)); const TT = Array.from({ length: DEEP + 1 }, () => new Int8Array(44)); const TN = new Int32Array(DEEP + 1); const LAST = new Int32Array(DEEP + 1); const OUT = new Float64Array(6);
  let G;
  /** Spielt die Hände ab Ebene d nach Faustregeln leer. Schreibt in A und RT, liefert, wie viele Karten liegen bleiben. */
  const RT = new Int8Array(44); const alive = new Int32Array(6); let taker = -1;
  function roll(A, d, p, count) {
    let n = TN[d]; const { R, val, left, total } = G; for (let i = 0; i < n; i++) RT[i] = TT[d][i]; for (let i = 0; i < G.n; i++) alive[i] = G.live[i]; taker = LAST[d]; const risk = (sum, size) => { const b = broom(R, sum); return b ? Math.min(0.8, left[b - 1] / total * size) : 0; };
    for (let q = p, k = count; k > 0; k--, q = (q + 1) % G.n) {
      const h = G.hand[q]; let best = -99; let bj = 0; let bm = 0; let any = false; let sum = 0; for (let i = 0; i < n; i++) sum += RT[i] % 10 + 1; const size = Math.ceil((k - 1) / G.n);
      for (let j = 0; j < h.length; j++) {
        if (!(alive[q] & (1 << j))) continue; const c = h[j]; const all = caps(RT, n, c % 10 + 1, R); const flat = c % 10 === 0 && R.ass === 'nimmt' && n > 1;
        if (!all.length) { if (R.pflicht && any) continue; const v = -val[c] * 0.55 - risk(sum + c % 10 + 1, size); if (v > best) { best = v; bj = j; bm = 0; } } else if (R.pflicht && !any) best = -99;
        for (const m of all) { any = true; let v = val[c]; let rest = sum; let u = n; for (let i = 0; i < n; i++) if (m & (1 << i)) { v += val[RT[i]]; rest -= RT[i] % 10 + 1; u -= 1; } v += u ? -risk(rest, size) : flat ? 0 : 1; if (v > best) { best = v; bj = j; bm = m; } }
      }
      const c = h[bj]; alive[q] &= ~(1 << bj); if (!bm) { RT[n++] = c; continue; } const t = G.team[q]; const flat = c % 10 === 0 && R.ass === 'nimmt' && n > 1; gain(A, t, c); taker = t; let u = 0; for (let i = 0; i < n; i++) if (bm & (1 << i)) gain(A, t, RT[i]); else RT[u++] = RT[i];
      n = u; if (!n && !flat && (k > 1 || G.stock || R.letzte)) A[t * W + PTS] += 1;
    }
    return n;
  }
  /** Am Ende der Suche: Was noch auf Händen und Tisch ist, bekommt, wen das Los trifft. Liegt nichts mehr im Stapel, zählt der Letzte. */
  function leaf(d, p, count) {
    const A = AT[DEEP]; const { S } = G; A.set(AT[d]); const T = TT[d]; const n = TN[d];
    if (G.roll && count) { const k = roll(A, d, p, count); if (G.stock || taker >= 0) for (let i = 0; i < k; i++) gain(A, G.stock ? G.owner[RT[i]] : taker, RT[i]); settle(A, S, G.R, OUT); return; }
    if (!count && !G.stock) { if (LAST[d] >= 0) for (let i = 0; i < n; i++) gain(A, LAST[d], T[i]); settle(A, S, G.R, OUT); return; }
    let sum = 0; for (let i = 0; i < n; i++) { gain(A, G.owner[T[i]], T[i]); sum += T[i] % 10 + 1; }
    if (count) for (let i = 0; i < G.n; i++) { const h = G.hand[i]; for (let j = 0; j < h.length; j++) if (G.live[i] & (1 << j)) gain(A, G.owner[h[j]], h[j]); }
    settle(A, S, G.R, OUT);
    if (n) { const b = broom(G.R, sum); if (b) { const h = count ? G.hand[p] : G.later[p]; let has = false; for (let j = 0; j < h.length; j++) if (h[j] % 10 + 1 === b && (!count || G.live[p] & (1 << j))) has = true; if (has) OUT[G.team[p]] += 0.9; } }
  }
  const value = (k) => { let o = 0; for (let i = 0; i < G.S; i++) if (i !== k) o += OUT[i]; return OUT[k] - o / (G.S - 1); };
  /** Spielt Zug (c, m) von Sitz p aus Ebene d nach d + 1. */
  function step(d, p, c, m, count) {
    const A = AT[d + 1]; A.set(AT[d]); const T = TT[d]; const U = TT[d + 1]; const n = TN[d]; const k = G.team[p]; LAST[d + 1] = LAST[d]; let u = 0;
    if (!m) { for (; u < n; u++) U[u] = T[u]; U[u++] = c; TN[d + 1] = u; return; }
    gain(A, k, c); let got = 0; let ace = false; for (let i = 0; i < n; i++) if (m & (1 << i)) { gain(A, k, T[i]); got += 1; if (T[i] % 10 === 0) ace = true; } else U[u++] = T[i]; TN[d + 1] = u; LAST[d + 1] = k;
    if (!u && (count > 1 || G.stock || G.R.letzte) && !(c % 10 === 0 && G.R.ass === 'nimmt' && (got > 1 || !ace))) A[k * W + PTS] += 1;
  }
  /** Zwei Seiten: Alpha-Beta aus Sicht von G.side. count: Karten auf allen Händen zusammen. */
  function duel(d, p, count, a, b) {
    if (!count || d >= G.limit) { leaf(d, p, count); return value(G.side); }
    const h = G.hand[p]; const mine = G.team[p] === G.side; const q = (p + 1) % G.n; const T = TT[d]; const n = TN[d]; let must = false; let best = mine ? -99 : 99;
    if (G.R.pflicht) for (let j = 0; j < h.length; j++) if (G.live[p] & (1 << j) && caps(T, n, h[j] % 10 + 1, G.R).length) must = true;
    for (let turn = 0; turn < 2; turn++) for (let j = 0; j < h.length; j++) {
      if (!(G.live[p] & (1 << j))) continue; const all = caps(T, n, h[j] % 10 + 1, G.R); if (!!all.length !== !turn || (must && turn)) continue; if (!all.length) all.push(0); G.live[p] &= ~(1 << j);   // erst alles, was etwas nimmt
      for (let i = 0; i < all.length && i < 12; i++) {
        step(d, p, h[j], all[i], count); const v = duel(d + 1, q, count - 1, a, b);
        if (mine) { if (v > best) best = v; if (v > a) a = v; } else { if (v < best) best = v; if (v < b) b = v; } if (a >= b) break;
      }
      G.live[p] |= 1 << j; if (a >= b) return best;
    }
    return best;
  }
  /** Mehr als zwei Seiten: Jeder nimmt, was ihm selbst am meisten bringt. Schreibt die Werte je Seite in out. */
  function round(d, p, count, out) {
    if (!count || d >= G.limit) { leaf(d, p, count); for (let k = 0; k < G.S; k++) out[k] = value(k); return; }
    const h = G.hand[p]; const k = G.team[p]; const q = (p + 1) % G.n; const kid = new Float64Array(G.S); let best = -99; let must = false; if (G.R.pflicht) for (let j = 0; j < h.length; j++) if (G.live[p] & (1 << j) && caps(TT[d], TN[d], h[j] % 10 + 1, G.R).length) must = true;
    for (let j = 0; j < h.length; j++) {
      if (!(G.live[p] & (1 << j))) continue; const all = caps(TT[d], TN[d], h[j] % 10 + 1, G.R); if (!all.length) { if (must) continue; all.push(0); } G.live[p] &= ~(1 << j);
      for (let i = 0; i < all.length && i < 8; i++) { step(d, p, h[j], all[i], count); round(d + 1, q, count - 1, kid); if (kid[k] > best) { best = kid[k]; out.set(kid); } }
      G.live[p] |= 1 << j;
    }
  }

  /** Eine denkbare Verteilung: fremde Hände, die nächsten Karten vom Stapel und wer den Rest einmal bekommt. */
  function deal(w, rng) {
    const { pool } = w; for (let i = pool.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
    let at = 0; for (let i = 0; i < w.n; i++) if (w.fixed[i]) G.hand[i] = w.fixed[i]; else { G.hand[i] = pool.slice(at, at + w.size[i]); at += w.size[i]; }
    AT[0].set(w.base); for (let c = 0; c < 40; c++) G.owner[c] = (rng() * w.S) | 0; const from = at;
    for (let i = 0; i < w.n; i++) { G.live[i] = (1 << G.hand[i].length) - 1; G.later[i] = w.stock ? pool.slice(at, at + w.each) : []; at += G.later[i].length; }
    for (let i = from; i < pool.length; i++) gain(AT[0], G.owner[pool[i]], pool[i]); TT[0].set(w.table); TN[0] = w.table.length; LAST[0] = w.last;
  }

  function think(w, list, rng, ms) {
    const hands = kit.sum(w.size); const known = !w.stock && w.fixed.filter((h) => !h).length < 2; const stop = performance.now() + ms; const sum = list.map(() => 0);
    G = { n: w.n, S: w.S, R: w.R, team: w.team, side: w.team[w.me], stock: w.stock, hand: Array(w.n), later: Array(w.n), live: new Int32Array(w.n), owner: new Int8Array(40), roll: hands > (w.S === 2 ? 12 : 9), limit: 0, val: worth(w.R), left: new Float64Array(10), total: Math.max(1, w.pool.length) };
    for (const c of w.pool) G.left[c % 10] += 1; G.limit = G.roll ? 1 : DEEP - 1; const out = new Float64Array(w.S); let runs = 0;
    for (; runs < (known ? 1 : ms > 105 ? 1e6 : 4000) && (runs < 6 || performance.now() < stop); runs++) {
      deal(w, rng);
      for (let i = 0; i < list.length; i++) {
        const { c, m } = list[i]; const j = G.hand[w.me].indexOf(c); G.live[w.me] &= ~(1 << j); step(0, w.me, c, m, hands);
        if (w.S === 2) sum[i] += duel(1, (w.me + 1) % w.n, hands - 1, -99, 99); else { round(1, (w.me + 1) % w.n, hands - 1, out); sum[i] += out[G.side]; } G.live[w.me] |= 1 << j;
      }
    }
    return sum.map((x) => x / runs);
  }

  /* ---------------------------------------------------------- Profi: gelenkte Baumsuche bis zum Ende der Runde */
  /**
   * c: Neugier · tau, floor: wie sehr die Faustregel lenkt · first: Abschlag für noch nie Geprüftes · noise: Streuung in den gedachten Runden (alles in Punkten) ·
   * fear: wie sehr die Faustregel eine Scopa des Nächsten fürchtet · sure: so viele Standardfehler werden vom Mittel abgezogen, bevor der beste Zug gewinnt ·
   * margin: um so viele Standardfehler muss er vor dem Vorschlag der Faustregel liegen
   */
  const PROFI = { c: 0.5, tau: 0.35, floor: 0.04, first: 0.05, noise: 0.25, fear: 1, sure: 1, margin: 1, rounds: 1e7 }; const START = { ...PROFI };
  const NODES = 60000; const seen = new Int32Array(NODES); const won = new Float64Array(NODES); let used = 1; const kids = new Map(); const keyOf = (node, c, m) => (node * 0x80000 + (m & 0x7ffff)) * 64 + c;
  // Die gedachte Runde: Tisch, Hände, Stapel, Beute je Seite, noch nicht gespielte Karten je Wert
  const T = new Int8Array(44); let tn = 0; const HA = Array.from({ length: 6 }, () => new Int8Array(14)); const HN = new Int32Array(6); const deck = new Int8Array(40); let dn = 0; let at = 0; const A = new Int32Array(6 * W); let holder = -1; let who = 0; const free = new Float64Array(10); let open = 0;
  const optC = new Int8Array(80); const optM = new Int32Array(80); const mark = new Float64Array(80); const prior = new Float64Array(80); const has = new Float64Array(10); const SUM = new Int16Array(2048); const PAY = new Float64Array(2048);
  function lay(w, rng) {
    const { pool } = w; for (let i = pool.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
    let k = 0; free.fill(0); open = 0; for (let i = 0; i < w.n; i++) { HN[i] = w.size[i]; for (let j = 0; j < w.size[i]; j++) { const c = w.fixed[i] ? w.fixed[i][j] : pool[k++]; HA[i][j] = c; free[c % 10]++; open++; } }
    dn = 0; at = 0; while (k < pool.length) { const c = pool[k++]; deck[dn++] = c; free[c % 10]++; open++; } tn = w.table.length; for (let i = 0; i < tn; i++) T[i] = w.table[i]; A.set(w.base); holder = w.last; who = w.turn;
  }
  const atEnd = (w) => { if (at < dn) return false; let k = 0; for (let i = 0; i < w.n; i++) k += HN[i]; return k === 1; };   // die allerletzte Karte der Runde
  const danger = new Float64Array(16); let nOpt = 0; const note = (c, m, v) => { if (nOpt < 79) { optC[nOpt] = c; optM[nOpt] = m; mark[nOpt++] = v; } };
  /** Bewertet alles, was der Sitz am Zug tun kann, nur mit dem, was er selbst weiß. Rückgabe: Anzahl der Möglichkeiten. */
  function weigh(w, val) {
    const { R } = w; const { art } = R; const p = who; const h = HA[p]; const mine = HN[p]; const next = HN[(p + 1) % w.n] || (at < dn ? w.each : 0); const end = atEnd(w); let must = false; let sum = 0; for (let i = 0; i < tn; i++) sum += T[i] % 10 + 1; nOpt = 0;
    // Chance, dass der Nächste einen Wert hat, den ich nicht sehe. danger[x]: Was droht, wenn Karten mit der Summe x liegen bleiben (15: jede größere)?
    for (let r = 0; r < 10; r++) has[r] = free[r]; for (let j = 0; j < mine; j++) has[h[j] % 10]--; const size = next / Math.max(1, open - mine) * PROFI.fear; const any = R.ass === 'scopa' ? Math.min(0.9, has[0] * size) * 0.6 : 0;
    danger[0] = 0; for (let x = 1; x < 16; x++) { const b = art === 'quindici' ? (x > 4 && x < 15 ? 15 - x : 0) : x < 11 ? x : 0; danger[x] = next ? any + (b ? Math.min(0.9, has[b - 1] * size) : 0) + (art === 'cirulla' && x > 4 && x < 15 ? Math.min(0.9, has[14 - x] * size) : 0) : 0; }
    const sweep = end && !R.letzte ? 0 : 1; const small = tn < 12; const all = 1 << tn; if (small) for (let m = 1; m < all; m++) { const i = 31 - Math.clz32(m & -m); SUM[m] = SUM[m & m - 1] + T[i] % 10 + 1; PAY[m] = PAY[m & m - 1] + val[T[i]]; }
    for (let j = 0; j < mine; j++) {
      const c = h[j]; const v = c % 10 + 1; const from = nOpt; const own = val[c];
      if (tn && v === 1 && R.ass) { let ace = false; for (let i = 0; i < tn; i++) if (T[i] % 10 === 0) ace = true; if (!(R.assass && ace)) { let pay = own + (R.ass === 'nimmt' && (tn > 1 || !ace) ? 0 : sweep); for (let i = 0; i < tn; i++) pay += val[T[i]]; note(c, -1, pay); must = true; continue; } }
      const flat = v === 1 && R.ass === 'nimmt' && (tn > 1 || T[0] % 10) ? 0 : sweep;
      if (small) {
        const want = art === 'quindici' ? 15 - v : v; let same = false; if (art !== 'quindici') for (let i = 0; i < tn; i++) if (T[i] % 10 + 1 === v) { same = true; const x = sum - v; note(c, 1 << i, own + val[T[i]] + (x ? -danger[x > 15 ? 15 : x] : flat)); }
        if (!(same && R.gleich && art !== 'cirulla')) for (let m = 1; m < all; m++) if (SUM[m] === want ? art === 'quindici' || m & (m - 1) : art === 'cirulla' && SUM[m] === 15 - v) { const x = sum - SUM[m]; note(c, m, own + PAY[m] + (x ? -danger[x > 15 ? 15 : x] : flat)); }
      } else for (const m of caps(T, tn, v, R)) { let pay = own; let x = sum; for (let i = 0; i < tn; i++) if (m >> i & 1) { pay += val[T[i]]; x -= T[i] % 10 + 1; } note(c, m, pay + (x ? -danger[x > 15 ? 15 : x] : flat)); }
      if (nOpt > from) must = true; else { const x = sum + v; note(c, 0, -own * 0.55 - danger[x > 15 ? 15 : x]); }
    }
    if (R.pflicht && must) { let u = 0; for (let i = 0; i < nOpt; i++) if (optM[i]) { optC[u] = optC[i]; optM[u] = optM[i]; mark[u++] = mark[i]; } nOpt = u; }
    return nOpt;
  }
  function put(w, c, m) {
    const p = who; const h = HA[p]; const { R } = w; const end = atEnd(w); let j = 0; while (h[j] !== c) j++; h[j] = h[--HN[p]]; free[c % 10]--; open--;
    if (!m) T[tn++] = c; else { const s = w.team[p]; const flat = c % 10 === 0 && R.ass === 'nimmt' && (tn > 1 || T[0] % 10 !== 0); gain(A, s, c); let u = 0; for (let i = 0; i < tn; i++) if (m >> i & 1 || m === -1) gain(A, s, T[i]); else T[u++] = T[i]; tn = u; holder = s; if (!u && !flat && (!end || R.letzte)) A[s * W + PTS]++; }
    who = (p + 1) % w.n; if (!HN[who] && at < dn) for (let i = 0; i < w.n; i++) for (; HN[i] < w.each && at < dn;) { HA[i][HN[i]++] = deck[at++]; }
  }
  function finish(w, val, rng, noise) {
    while (HN[who]) { const k = weigh(w, val); let b = 0; let high = -1e9; if (k > 1) for (let i = 0; i < k; i++) { const v = mark[i] + (rng() + rng() - 1) * noise; if (v > high) { high = v; b = i; } } put(w, optC[b], optM[b]); }
    if (holder >= 0) for (let i = 0; i < tn; i++) gain(A, holder, T[i]); settle(A, w.S, w.R, OUT);
  }
  const share = (w, k) => { let o = 0; for (let i = 0; i < w.S; i++) if (i !== k) o += OUT[i]; return OUT[k] - o / (w.S - 1); };
  /** Der beste Zug an der Wurzel. at(i) ist sein Knoten. Liegt er nicht sichtbar vor dem Vorschlag der Faustregel, gilt der. */
  function favourite(size, at, base) {
    let pickAt = -1; let high = -1e9; for (let i = 0; i < size; i++) { const x = at(i); if (!x) continue; const v = won[x] / seen[x] - PROFI.sure * 0.4 / Math.sqrt(seen[x]); if (v > high) { high = v; pickAt = i; } }
    const a = pickAt < 0 ? 0 : at(pickAt); const b = base < 0 ? 0 : at(base); if (a && b && a !== b && won[a] / seen[a] - won[b] / seen[b] < PROFI.margin * 0.4 * Math.sqrt(1 / seen[a] + 1 / seen[b])) return base; return pickAt;
  }
  /** Alle Verteilungen teilen sich einen Baum: Wer am Zug ist, entscheidet nach dem, was offen liegt, und nicht nach den Karten der anderen. Rückgabe wie moves(): { c, m }. */
  function ponder(w, rng, ms) {
    seen.fill(0, 0, used); won.fill(0, 0, used); kids.clear(); used = 1; const stop = performance.now() + ms; const { c, tau, floor, first, noise } = PROFI; const val = worth(w.R);
    let mean = 0; let square = 0; const tries = 32; for (let i = 0; i < tries; i++) { lay(w, rng); finish(w, val, rng, noise * 2); const v = share(w, w.team[w.me]); mean += v / tries; square += v * v / tries; } const unit = 0.4 / Math.max(0.4, Math.sqrt(Math.max(0, square - mean * mean)));
    const path = []; const actor = []; let runs = 0; let base = -1; const from = [];
    for (; runs < PROFI.rounds; runs++) {
      if ((runs & 7) === 7 && performance.now() > stop) break; lay(w, rng); path.length = 0; actor.length = 0; let node = 0; let grown = false;
      while (HN[who] && !grown && used < NODES - 2) {
        const p = who; const k = weigh(w, val); if (!runs && !node) for (let i = 0; i < k; i++) from.push({ c: optC[i], m: optM[i] }); if (k === 1) { put(w, optC[0], optM[0]); continue; }
        let high = -1e9; for (let i = 0; i < k; i++) if (mark[i] > high) { high = mark[i]; if (!node && !runs) base = i; } let all = 0; let some = 0; let sum = 0; for (let i = 0; i < k; i++) { all += prior[i] = Math.exp((mark[i] - high) / tau); const x = ids[i] = kids.get(keyOf(node, optC[i], optM[i])) || 0; if (x) { some += seen[x]; sum += won[x]; } }
        const usual = some ? sum / some : 0; const root = c * Math.sqrt(some + 1); const low = Math.min(floor, 0.5 / k); let b = 0; let score = -1e9;
        for (let i = 0; i < k; i++) { const x = ids[i]; const q = low + (1 - low * k) * prior[i] / all; const u = x ? won[x] / seen[x] + root * q / (1 + seen[x]) : usual - first + root * q; if (u > score) { score = u; b = i; } }
        let kid = ids[b]; if (!kid) { kid = used++; kids.set(keyOf(node, optC[b], optM[b]), kid); grown = true; } path.push(kid); actor.push(w.team[p]); node = kid; put(w, optC[b], optM[b]);
      }
      finish(w, val, rng, noise); for (let i = 0; i < path.length; i++) { seen[path[i]]++; won[path[i]] += share(w, actor[i]) * unit; }
    }
    ponder.rounds = runs; return from[favourite(from.length, (i) => kids.get(keyOf(0, from[i].c, from[i].m)), base)] || null;
  }
  const ids = new Int32Array(80);

  /* ---------------------------------------------------------- Entscheiden */
  function decide(state, seat, level, seed, ms, probe) {
    const w = world(state, seat); const rng = kit.makeRng(seed); const hand = w.fixed[seat]; const list = moves(w, hand); const val = worth(w.R); if (list.length === 1) return list[0];
    // Stufe 3 weiß, was schon weg ist. Stufe 2 sieht nur die eigene Hand und den Tisch
    const left = new Float64Array(10); if (level > 2) for (const c of w.pool) left[c % 10] += 1; else { left.fill(4); for (const c of [...hand, ...w.table]) left[c % 10] -= 1; }
    const score = list.map((x) => rate(w, x, val, left, level > 1) + (level === 1 ? rng() * 0.55 : rng() * 0.01)); if (level === 1 && rng() < 0.2) return rng.pick(list);
    const known = !w.stock && w.fixed.filter((h) => !h).length < 2; if (level > 3 && !probe?.old && !known) { Object.assign(PROFI, START, probe); const x = ponder(w, rng, ms * 0.9); if (x) return x.m === -1 ? { c: x.c, m: w.table.length > 30 ? -1 : (1 << w.table.length) - 1 } : x; }
    if (level > 2) { const deep = think(w, list, rng, level > 3 ? ms * 0.9 : 105); for (let i = 0; i < list.length; i++) score[i] = deep[i] + score[i] * 0.02; }
    let best = 0; for (let i = 1; i < list.length; i++) if (score[i] > score[best]) best = i; return list[best];
  }

  let last = { key: '', plan: null };
  return {
    /** Das Vorhaben hinter dem letzten Zug, für die Begründung im Tipp (explain). */
    goal: () => last.plan,
    /** Nur für Tests und Messungen. */
    _lab: { PROFI, ponder },
    engine: { caps, num, name, settle, world },
    top: 4,
    choose({ seat, level = 2, legal, sample, ms = 1200, options: ask }) {
      const state = sample(); const { pick } = state; const key = JSON.stringify([seat, level, state.hands[seat], state.table, state.stock.length, state.scope, state.piles.map((p) => p.length), state.rules]);
      if (last.key !== key) { let seed = 7; for (let i = 0; i < key.length; i++) seed = (seed * 31 + key.charCodeAt(i)) | 0; const x = decide(state, seat, level, seed >>> 0, ms, ask?.probe?.[level]); last = { key, plan: { card: name(x.c), cards: state.table.filter((_, i) => x.m & (1 << i)) } }; }
      const { card, cards } = last.plan; const can = new Set(legal.map((a) => a.id)); if (can.has(`leg:${card}`)) return `leg:${card}`; if (pick?.card !== card) return `wahl:${card}`;
      const wrong = pick.sel.find((c) => !cards.includes(c)); if (wrong) return `dazu:${wrong}`; const all = `nimm:${cards.map(kit.face).join('+')}`; return can.has(all) ? all : `dazu:${cards.find((c) => !pick.sel.includes(c))}`;
    },
  };
};
