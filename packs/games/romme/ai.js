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
 * Stufe 4 („Profi“) legt aus und an wie Stufe 3. Was sie zieht, was sie abwirft und ob sie die erste Auslage noch zurückhält,
 * probiert sie aus: Sie denkt sich viele Verteilungen aus, in denen die anderen schon ein paarmal gezogen und abgeworfen
 * haben, und spielt jeden Zug darin mit denselben Karten zu Ende. Dafür gibt es eine eigene schnelle Welt aus Zahlen
 * (makeWorld), eine Runde dauert darin weniger als eine Fünftelmillisekunde. Kennt die Welt eine Hausregel nicht (Räuber,
 * Zweien als Joker, um die Ecke, tief greifen, klopfen …), spielt Profi wie Stufe 3.
 *
 * T sind die Rechenhilfen des Spiels, eingestellt auf die Hausregeln der Runde.
 */
export default (kit, tune) => {
  const { SUITS } = kit;
  let PROFI = { most: 4000, least: 8, wide: 7, old: 1, joker: 0.88, near: 22, foe: { w0: -5 }, cut: 2.6, margin: 0.4, ...tune };   // Verteilungen höchstens und mindestens, Züge zur Auswahl, ab wann einer ausscheidet und wie deutlich er besser sein muss
  /* ---------------------------------------------------------------- */
  /* Profi: eine eigene schnelle Welt                                   */
  /* ---------------------------------------------------------------- */
  /*
   * Karten sind Zahlen: Farbe × 13 + Höhe (Ass 0, Zwei 1 … König 12), der Joker ist 52. Eine Hand ist eine Liste von
   * Anzahlen. In Reihen gibt es 14 Plätze, das Ass steht auf 0 und auf 13. Auslagen: Reihe { k: 0, s, lo, hi, j } mit j als
   * Muster der Plätze, auf denen ein Joker liegt, Satz { k: 1, s: Höhe, lo: Muster der Farben, hi: Zahl der Joker }.
   */
  const JO = 52; const BITS = Uint8Array.from({ length: 16 }, (_, m) => (m & 1) + (m >> 1 & 1) + (m >> 2 & 1) + (m >> 3 & 1));
  const codeOf = (c) => (c[0] === 'X' ? JO : SUITS.indexOf(c[0]) * 13 + (kit.RANKS.indexOf(c[1]) + 1) % 13);
  const ones = (x) => { let n = 0; for (; x; x &= x - 1) n++; return n; };

  /** W sind die Gewichte der schnellen Spielweise. Gefunden wurden sie in vielen tausend Partien gegen sich selbst. */
  function makeWorld(R, Ws) {
    let W = Ws[0];
    const COST = new Uint8Array(53); for (let c = 0; c < 52; c++) { const r = c % 13; COST[c] = r === 0 ? (R.ace === 'eins' ? 1 : 11) : Math.min(10, r + 1); } COST[JO] = R.price;
    const PT = Uint8Array.from({ length: 14 }, (_, p) => (p === 0 ? (R.ace === 'elf' ? 11 : 1) : p === 13 ? (R.ace === 'eins' ? 1 : 11) : Math.min(10, p + 1)));
    const at = (s, p) => s * 13 + (p === 13 ? 0 : p);

    /* ---- Zerlegen: alle Kombinationen aufzählen, dann die beste verträgliche Auswahl ---- */
    const MAX = 160; const mCards = new Uint8Array(MAX * 5); const mN = new Uint8Array(MAX); const mJ = new Uint8Array(MAX); const mPts = new Uint8Array(MAX); const mVal = new Float64Array(MAX); const suf = new Float64Array(MAX + 1);
    const mK = new Uint8Array(MAX); const mS = new Uint8Array(MAX); const mLo = new Uint8Array(MAX); const mHi = new Uint8Array(MAX); const mM = new Uint16Array(MAX); let M = 0;
    const work = new Uint8Array(53); const sm = new Uint16Array(4); const stack = new Uint8Array(24); const sol = new Uint8Array(24); let solN = 0; let top = 0; let nodes = 0; let jokers = 0;
    const add = (k, s, lo, hi, m, n, j, pts) => { mK[M] = k; mS[M] = s; mLo[M] = lo; mHi[M] = hi; mM[M] = m; mN[M] = n; mJ[M] = j; mPts[M] = pts; M += 1; };
    function list(cnt, J, rich) {
      M = 0;
      for (let s = 0; s < 4; s++) { let m = 0; const b = s * 13; for (let r = 0; r < 13; r++) if (cnt[b + r]) m |= 1 << r; if (m & 1) m |= 8192; sm[s] = m; }
      for (let s = 0; s < 4 && M < MAX - 40; s++) {
        const m = sm[s]; if (!(m & (m - 1))) continue; const b = s * 13;
        for (let len = 3; len < 6; len++) for (let lo = 0; lo + len <= 14; lo++) {
          const w = ((1 << len) - 1) << lo; const miss = w & ~m; if (miss && (!J || (miss & (miss - 1)))) continue;
          if (miss) { if (miss === 1 << lo && (len > 3 ? !rich || lo + len < 14 : lo + len < 14)) continue; if (len > 3 && !rich && miss === 1 << (lo + len - 1)) continue; }
          let n = 0; let pts = 0; for (let p = lo; p < lo + len; p++) { pts += PT[p]; if (!(miss >> p & 1)) mCards[M * 5 + n++] = b + (p === 13 ? 0 : p); }
          add(0, s, lo, lo + len - 1, miss, n, miss ? 1 : 0, pts);
        }
      }
      for (let r = 0; r < 13 && M < MAX - 12; r++) {
        const q = (sm[0] >> r & 1) | (sm[1] >> r & 1) << 1 | (sm[2] >> r & 1) << 2 | (sm[3] >> r & 1) << 3; const k = BITS[q]; if (k < 2 || (k === 2 && !J)) continue; const v = COST[r];
        for (let x = 3; x < 16; x++) {
          const n = BITS[x]; if (n < 2 || (x & ~q)) continue; const make = (j) => { let i = 0; for (let s = 0; s < 4; s++) if (x >> s & 1) mCards[M * 5 + i++] = s * 13 + r; add(1, r, x, j, 0, n, j, v * (n + j)); };
          if (n > 2) make(0); if (J && n < 4 && (n === 2 || rich)) make(1);
        }
      }
    }
    function dig(i, v, depth, J) {
      if (v > top) { top = v; solN = depth; for (let k = 0; k < depth; k++) sol[k] = stack[k]; }
      for (; i < M; i++) {
        if (v + suf[i] <= top || nodes > 3000) return; if (mJ[i] > J) continue; const a = i * 5; const n = mN[i]; let k = 0; while (k < n && work[mCards[a + k]]) k++; if (k < n) continue; nodes++;
        for (k = 0; k < n; k++) work[mCards[a + k]] -= 1; stack[depth] = i; dig(i, v + mVal[i], depth + 1, J - mJ[i]); for (k = 0; k < n; k++) work[mCards[a + k]] += 1;
      }
    }
    /** goal 0: möglichst wenig Wert übrig, 1: möglichst viele Punkte (erste Auslage), 2: möglichst viele Karten. Die Auswahl steht in sol. */
    function solve(cnt, goal) {
      jokers = cnt[JO]; list(cnt, jokers, goal > 0); top = 0; solN = 0; nodes = 0; if (!M) return 0; work.set(cnt);
      for (let i = 0; i < M; i++) { let nat = 0; for (let k = 0; k < mN[i]; k++) nat += COST[mCards[i * 5 + k]]; mVal[i] = goal === 0 ? nat + 0.01 - mJ[i] * 0.5 : goal === 1 ? mPts[i] + nat * 0.01 : mN[i] + mJ[i] + mPts[i] * 0.001; }
      suf[M] = 0; for (let i = M - 1; i >= 0; i--) suf[i] = suf[i + 1] + mVal[i] * 2; dig(0, 0, 0, jokers); return top;
    }
    const worthOf = () => { let p = 0; for (let k = 0; k < solN; k++) p += mPts[sol[k]]; return p; };

    /* ---- Der Tisch ---- */
    const n = R.n; const cnt = Array.from({ length: n }, () => new Uint8Array(53)); const loose = Array.from({ length: n }, () => new Uint8Array(53)); const size = new Uint8Array(n); const out = new Uint8Array(n); const pts = new Uint16Array(n);
    const seen = new Uint8Array(53); const stock = new Uint8Array(170); let stockN = 0; const pile = new Uint8Array(170); let pileN = 0; let melds = []; const fit = new Uint8Array(53); const trade = new Uint8Array(53); let mixes = 0; let turn = 0; let count = 0; let phase = 0; let seed = 1; let winner = -1; let grand = false; let over = false; const known = Array.from({ length: n }, () => new Uint8Array(53));
    const rand = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };

    /** Was passt an welche Auslage, und wo liegt ein Joker, den man holen kann? Zählt auch, wie viele Joker noch angelegt werden könnten. */
    let room = 0;
    function read() {
      fit.fill(0); trade.fill(0); room = 0;
      for (let i = 0; i < melds.length; i++) {
        const m = melds[i];
        if (m.k) { if (BITS[m.lo] + m.hi < 4) { for (let s = 0; s < 4; s++) if (!(m.lo >> s & 1)) fit[s * 13 + m.s] = i + 1; if (!m.hi) room += 1; } else if (m.hi && R.swap) for (let s = 0; s < 4; s++) if (!(m.lo >> s & 1)) trade[s * 13 + m.s] = i + 1; if (m.hi && R.swap) for (let s = 0; s < 4; s++) if (!(m.lo >> s & 1)) trade[s * 13 + m.s] = i + 1; } else {
          if (m.lo > 0) fit[at(m.s, m.lo - 1)] = i + 1; if (m.hi < 13) fit[at(m.s, m.hi + 1)] = i + 1; const j = ones(m.j); room += Math.max(0, m.hi - m.lo + 1 - 2 * j - 1);
          if (m.j && R.swap) for (let p = m.lo; p <= m.hi; p++) if (m.j >> p & 1) trade[at(m.s, p)] = i + 1;
        }
      }
    }
    function laySol(p) {
      const h = cnt[p]; const l = loose[p];
      for (let k = 0; k < solN; k++) { const i = sol[k]; for (let c = 0; c < mN[i]; c++) { const x = mCards[i * 5 + c]; h[x] -= 1; seen[x] += 1; if (known[p][x]) known[p][x] -= 1; } h[JO] -= mJ[i]; seen[JO] += mJ[i]; size[p] -= mN[i] + mJ[i]; melds.push({ k: mK[i], s: mS[i], lo: mLo[i], hi: mHi[i], j: mM[i] }); }
      l.set(h); pts[p] = 0; read();
    }
    /** Neu ordnen: loose sind die Karten, die in keiner Kombination stecken, pts die Punkte der Kombinationen. */
    function sort(p) { const v = solve(cnt[p], 0); const l = loose[p]; l.set(cnt[p]); if (v > 0) { for (let k = 0; k < solN; k++) { const i = sol[k]; for (let c = 0; c < mN[i]; c++) l[mCards[i * 5 + c]] -= 1; l[JO] -= mJ[i]; } } pts[p] = worthOf(); }
    /** Kann die Karte c mit der Hand eine Kombination bilden? */
    function touches(h, c) {
      if (c === JO || h[JO]) return true; const r = c % 13; const b = c - r; let q = 0; for (let s = 0; s < 4; s++) if (h[s * 13 + r] || s * 13 === b) q++; if (q > 2) return true;
      const on = (p) => p >= 0 && p < 14 && h[b + (p === 13 ? 0 : p)] > 0; const run = (p) => (on(p - 2) && on(p - 1)) || (on(p - 1) && on(p + 1)) || (on(p + 1) && on(p + 2)); return run(r) || (r === 0 && run(13));
    }
    function gain(p, c) { cnt[p][c] += 1; size[p] += 1; if (touches(cnt[p], c)) sort(p); else loose[p][c] += 1; }

    /** Was bringt es, die Karte zu behalten? Zählt die Karten, die noch kommen können und sie in eine Kombination bringen. */
    function links(h, c) {
      const r = c % 13; const b = c - r; let v = 0; const live = (x) => { const k = R.copies - seen[x] - h[x]; return k > 0 ? k : 0; };
      let mate = 0; let free = 0; for (let s = 0; s < 4; s++) { const x = s * 13 + r; if (x === c) continue; if (h[x]) mate++; else free += live(x); } if (mate) v += W.set * free * (mate > 1 ? W.more : 1);
      const walk = (p) => {
        const get = (q) => (q >= 0 && q < 14 ? h[b + (q === 13 ? 0 : q)] : 0); const may = (q) => (q >= 0 && q < 14 ? live(b + (q === 13 ? 0 : q)) : 0); let x = 0; const d1 = get(p - 1); const u1 = get(p + 1);
        if (d1) x += may(p - 2) + (u1 ? 0 : may(p + 1)); if (u1) x += may(p + 2) + (d1 ? 0 : may(p - 1)); if (get(p - 2) && !d1) x += may(p - 1); if (get(p + 2) && !u1) x += may(p + 1); return x;
      };
      v += W.run * (r === 0 ? Math.max(walk(0), walk(13)) : walk(r)); if (h[c] > 1) v -= W.twin; return v;
    }
    /** Fehlt zu einer Auslage nur noch die Karte dazwischen? */
    function far(c) { const r = c % 13; const s = (c / 13) | 0; for (const m of melds) if (!m.k && m.s === s && (r === m.lo - 2 || r === m.hi + 2 || (r === 0 && m.hi === 11))) return 1; return 0; }
    function low(p) { let d = 14; for (let i = 0; i < n; i++) if (i !== p && out[i] && size[i] < d) d = size[i]; return d; }
    /** Wie ungern gibt p die Karte c her? */
    function hold(p, c, near) {
      const next = (p + 1) % n; let v = links(cnt[p], c); const age = count / n; if (!out[p]) v *= 1 + W.points * COST[c]; else if (W.mid) v += W.mid * far(c);
      v -= COST[c] * (out[p] ? W.cost + W.fear / near : (near < 14 ? W.costLate + W.fearLate / near : W.costEarly + W.age * age));
      if (out[next]) { if (fit[c] || trade[c]) v += W.gift; const k = known[next]; const r = c % 13; if (r > 0 && k[c - 1]) v += W.giftNear; if (r < 12 && k[c + 1]) v += W.giftNear; }
      return v;
    }
    function shed(p) {
      const l = loose[p]; const h = cnt[p]; const near = low(p); let best = -1; let v = 1e9; for (let c = 0; c < 52; c++) if (l[c]) { const x = hold(p, c, near) + rand() * 0.01; if (x < v) { v = x; best = c; } }
      if (best < 0) for (let c = 0; c < 52; c++) if (h[c]) { const x = hold(p, c, near); if (x < v) { v = x; best = c; } } return best < 0 ? JO : best;
    }
    function toss(p, c) { cnt[p][c] -= 1; size[p] -= 1; if (known[p][c]) known[p][c] -= 1; if (loose[p][c]) loose[p][c] -= 1; else sort(p); pile[pileN++] = c; seen[c] += 1; }
    function finish(p, g) { over = true; winner = p; grand = g; }
    function next() {
      turn = (turn + 1) % n; phase = 0; count += 1; if (stockN) return; if (mixes >= R.mixes || pileN < 2) { finish(-1, false); return; }
      const t = pile[--pileN]; for (let i = 0; i < pileN; i++) { stock[i] = pile[i]; seen[pile[i]] -= 1; } stockN = pileN; for (let i = stockN - 1; i > 0; i--) { const j = (rand() * (i + 1)) | 0; const x = stock[i]; stock[i] = stock[j]; stock[j] = x; } pile[0] = t; pileN = 1; mixes += 1;
    }
    /** Eine Karte an eine Auslage legen. */
    function addTo(p, c) {
      const m = melds[fit[c] - 1]; const r = c % 13; if (m.k) m.lo |= 1 << ((c / 13) | 0); else if (r ? r === m.lo - 1 : m.lo === 1) m.lo -= 1; else m.hi += 1;
      cnt[p][c] -= 1; size[p] -= 1; seen[c] += 1; if (known[p][c]) known[p][c] -= 1; if (loose[p][c]) loose[p][c] -= 1; else sort(p); read();
    }
    function addJoker(p) {
      for (const m of melds) { if (m.k) { if (BITS[m.lo] < 3 || m.hi || BITS[m.lo] > 3) continue; m.hi = 1; } else { const len = m.hi - m.lo + 1; const j = ones(m.j); if ((j + 1) * 2 >= len + 1) continue; if (m.hi < 13) { m.hi += 1; m.j |= 1 << m.hi; } else if (m.lo > 0) { m.lo -= 1; m.j |= 1 << m.lo; } else continue; }
        cnt[p][JO] -= 1; loose[p][JO] -= 1; size[p] -= 1; seen[JO] += 1; read(); return true; } return false;
    }
    function swapFor(p, c) { const m = melds[trade[c] - 1]; if (m.k) { m.lo |= 1 << ((c / 13) | 0); m.hi = 0; } else { const r = c % 13; m.j &= ~(1 << (r || (m.j & 1 ? 0 : 13))); } cnt[p][c] -= 1; seen[c] += 1; seen[JO] -= 1; if (known[p][c]) known[p][c] -= 1; cnt[p][JO] += 1; sort(p); read(); }

    /** Darf p jetzt auslegen, und reicht es? Die Auswahl steht danach in sol. */
    function enough(p) { if (R.wait && count < n) return false; if (pts[p] >= R.first) { solve(cnt[p], 0); return solN > 0; } let high = 0; const h = cnt[p]; for (let c = 0; c < 53; c++) high += h[c] * (c === JO ? 10 : COST[c]); if (high < R.first || (pts[p] < R.first * 0.4 && !h[JO])) return false; solve(h, 1); return worthOf() >= R.first; }
    const draws = (p) => { const c = stock[--stockN]; gain(p, c); };
    function pick(p) {
      const t = pileN ? pile[pileN - 1] : -1; let take = false;
      if (t >= 0 && out[p]) { take = t === JO || fit[t] > 0 || trade[t] > 0; if (!take && touches(cnt[p], t)) { cnt[p][t] += 1; const before = solve(cnt[p], 0); cnt[p][t] -= 1; take = before > solve(cnt[p], 0) + 0.5; } if (!take && W.take < 90) take = links(cnt[p], t) - COST[t] * W.takeCost > W.take; }
      else if (t >= 0 && !(R.wait && count < n) && (t === JO || touches(cnt[p], t))) { cnt[p][t] += 1; size[p] += 1; solve(cnt[p], 1); if (worthOf() >= R.first) for (let k = 0; k < solN && !take; k++) { const i = sol[k]; if (t === JO ? mJ[i] : false) take = true; for (let c = 0; c < mN[i]; c++) if (mCards[i * 5 + c] === t) take = true; } cnt[p][t] -= 1; size[p] -= 1; }
      if (!take) { draws(p); return -1; } pileN -= 1; seen[t] -= 1; known[p][t] += 1; gain(p, t); return t;
    }
    /** Auslegen und anlegen, was geht. Liefert true, wenn p fertig ist. stay: noch nicht auslegen. */
    function lay(p, stay) {
      const fresh = !out[p]; let pure = fresh;
      if (fresh) { if (stay || !enough(p)) return false; if (!must) { let left = size[p]; for (let k = 0; k < solN; k++) left -= mN[sol[k]] + mJ[sol[k]]; if (left > 1 && W.w0 + W.w1 * left + (left < 4 ? W.w2 : 0) - W.w3 * count / n - (low(p) < 14 ? W.w4 : 0) > 0) return false; } laySol(p); out[p] = 1; sort(p); }
      for (let go = true; go;) {
        go = false; if (pts[p] > 0) { solve(cnt[p], 0); if (solN) { laySol(p); sort(p); go = true; } }
        const h = cnt[p]; for (let c = 0; c < 52; c++) if (h[c]) { if (trade[c] && (low(p) > W.swapLow || size[p] < 4)) { swapFor(p, c); pure = false; go = true; } else if (fit[c]) { if (pure && size[p] < 3) { let j = h[JO]; if (size[p] - j < 2 && !j) break; } addTo(p, c); pure = false; go = true; } }
      }
      if (cnt[p][JO]) { const rest = size[p] - cnt[p][JO]; const near = low(p); if ((rest < 2 && cnt[p][JO] <= room) || near <= W.jokerLow) while (cnt[p][JO] && !(size[p] === 1) && addJoker(p)) pure = false; }
      if (size[p] < 2) { if (size[p]) { let c = 0; while (!cnt[p][c]) c++; toss(p, c); } finish(p, fresh && pure); return true; } return false;
    }
    let must = false;
    function step(stay) { const p = turn; W = Ws[p] || Ws[0]; if (phase === 0) { must = pick(p) >= 0 && !out[p]; phase = 1; } if (lay(p, stay && !must)) return; must = false; toss(p, shed(p)); if (!size[p]) { finish(p, false); return; } next(); }
    function owe(i) { let v = 0; const h = cnt[i]; for (let c = 0; c < 53; c++) v += h[c] * COST[c]; return R.bare && !grand && winner >= 0 && i !== winner && !out[i] ? v * 2 : v; }
    /** Punkte von p am Ende, minus der Schnitt der anderen. */
    function value(p) {
      const f = grand && R.grand ? 2 : 1; let all = 0; let mine = 0; let win = 0; for (let i = 0; i < n; i++) if (i !== winner) { const v = owe(i) * f; win += v; all -= v; if (i === p) mine = -v; } if (winner >= 0 && !R.minus) { all += win; if (winner === p) mine = win; } return mine - (all - mine) / (n - 1);
    }
    function run(p, limit = 400) { for (let k = 0; k < limit && !over; k++) step(false); if (!over) winner = -1; return value(p); }

    return {
      R, W, cnt, loose, size, out, pts, seen, stock, pile, fit, trade, known, solve, sort, touches, links, hold, shed, toss, next, lay, step, run, value, read, low, pick, draws, gain, enough, worthOf, laySol, COST, rand, set W(x) { W = x; },
      get sol() { return Array.from({ length: solN }, (_, k) => { const i = sol[k]; return { k: mK[i], s: mS[i], lo: mLo[i], hi: mHi[i], cards: Array.from(mCards.slice(i * 5, i * 5 + mN[i])), j: mJ[i] }; }); },
      get over() { return over; }, get turn() { return turn; }, get melds() { return melds; }, get winner() { return winner; }, get pileN() { return pileN; }, get stockN() { return stockN; }, get count() { return count; }, get grand() { return grand; },
      set(o) { if (o.seed !== undefined) seed = o.seed | 0 || 1; if (o.stockN !== undefined) stockN = o.stockN; if (o.pileN !== undefined) pileN = o.pileN; if (o.melds) melds = o.melds; if (o.turn !== undefined) turn = o.turn; if (o.count !== undefined) count = o.count; if (o.phase !== undefined) phase = o.phase; if (o.mixes !== undefined) mixes = o.mixes; if (o.must !== undefined) must = o.must; over = false; winner = -1; grand = false; },
    };
  }
  const FAST = {set: 1.6, run: 1.6, more: 1.2, cost: 0.184, fear: 2.46, costLate: 0.3, fearLate: 2, costEarly: 0.1, age: 0.02, gift: 7, giftNear: 2, take: 99, takeCost: 0.3, points: 0, twin: 2, mid: 0, w0: 1.2, w1: 0, w2: 0, w3: 0.5, w4: 3, swapLow: 0.7, jokerLow: 1.64};
  /* ---------------------------------------------------------------- */
  /* Profi: Züge in vielen gedachten Verteilungen vergleichen           */
  /* ---------------------------------------------------------------- */
  /** Kennt die schnelle Welt diese Hausregeln? Sonst spielt Profi wie Stufe 3. */
  const able = (r) => !(r.corner || r.rob || r.twos || r.back || r.dupes || r.deep || r.knock || r.pure || r.now || r.free) && (r.add || 'sofort') === 'sofort' && (r.toss || 'frei') === 'frei';
  let lab = null;
  /** Alles, was seat weiß, als Zahlen: der Ausgangspunkt für jede gedachte Verteilung. */
  function scene(T, state, seat) {
    const r = state.rules; const n = state.hands.length; const R = { n, first: r.first, wait: !!r.wait, price: r.price ?? 20, swap: !!r.swap, copies: r.decks || 2, mixes: r.mixes ?? 2, grand: !!r.grand, minus: !!r.minus, bare: !!r.bare, ace: r.ace || null };
    const key = JSON.stringify([R, seat, PROFI.foe]); if (lab?.key !== key) lab = { key, w: makeWorld(R, Array.from({ length: n }, (_, i) => (i === seat ? FAST : { ...FAST, ...PROFI.foe }))) }; const { w } = lab;
    const count = (cards) => { const a = new Uint8Array(53); for (const c of cards) a[codeOf(c)] += 1; return a; }; const seen = count([...state.pile, ...state.melds.flatMap((m) => m.cards)]);
    const melds = state.melds.map((m) => {
      if (m.kind === 'set') { let lo = 0; let hi = 0; for (const c of m.cards) if (T.isWild(c)) hi += 1; else lo |= 1 << SUITS.indexOf(c[0]); return { k: 1, s: m.rank === 14 ? 0 : m.rank - 1, lo, hi, j: 0 }; }
      let j = 0; m.cards.forEach((c, i) => { if (T.isWild(c)) j |= 1 << (m.from - 1 + i); }); return { k: 0, s: SUITS.indexOf(m.suit), lo: m.from - 1, hi: m.from + m.cards.length - 2, j };
    });
    const pool = [...state.stock, ...state.hands.flatMap((h, i) => (i === seat ? [] : h.filter((c) => !state.known[i].includes(c))))].map(codeOf);
    return { w, n, seat, seen, melds, pool, pile: state.pile.map(codeOf), mine: count(state.hands[seat]), known: state.known.map(count), size: state.hands.map((h) => h.length), need: state.hands.map((h, i) => (i === seat ? 0 : h.length - state.known[i].length)), out: state.out.map(Number), stock: state.stock.length, count: state.turns, mixes: state.mixes };
  }
  /**
   * Eine gedachte Verteilung. Fremde Blätter sind nicht zufällig: Wer schon ein paarmal dran war, hat schlechte Karten
   * abgeworfen, und wer noch nicht ausgelegt hat, konnte es wohl nicht. Deshalb zieht und wirft jeder in Gedanken ein paarmal.
   */
  function dream(s, seed) {
    const { w, n, seat } = s; const pool = s.pool.slice(); w.set({ seed, melds: s.melds.map((m) => ({ ...m })), stockN: s.stock, pileN: s.pile.length, turn: seat, count: s.count, mixes: s.mixes, phase: 1, must: false });
    w.seen.set(s.seen); w.read(); let left = pool.length; const pull = () => { const k = (w.rand() * left) | 0; const c = pool[k]; left -= 1; pool[k] = pool[left]; return c; }; const back = (c) => { pool[left] = c; left += 1; };
    for (let i = 0; i < n; i++) {
      w.known[i].set(s.known[i]); w.out[i] = s.out[i]; w.size[i] = s.size[i]; const h = w.cnt[i]; h.set(i === seat ? s.mine : s.known[i]); if (i === seat) { w.sort(i); continue; }
      const turns = Math.min(8, Math.floor((s.count + (n - 1 - ((i - seat + n) % n))) / n)); const out = s.out[i];
      const odd = (c) => (c === JO ? (out || turns > 0) && w.rand() < PROFI.joker : out ? w.fit[c] || w.touches(h, c) : false);      // Joker und Fertiges lägen längst auf dem Tisch
      for (let go = 0; go < 4; go++) {
        for (let k = 0; k < s.need[i]; k++) { let c = pull(); for (let t = 0; t < 6; t++) { h[c] += 1; const bad = odd(c); if (!bad) break; h[c] -= 1; back(c); c = pull(); if (t === 5) h[c] += 1; } }
        w.sort(i);
        for (let t = 0; t < turns; t++) {
          const c = pull(); h[c] += 1; if (odd(c)) { h[c] -= 1; back(c); continue; } w.sort(i); if (!out && w.enough(i)) { h[c] -= 1; w.sort(i); back(c); continue; }
          const l = w.loose[i]; const k = s.known[i]; for (let x = 0; x < 52; x++) if (l[x] && k[x]) l[x] = Math.max(0, l[x] - k[x]);   // offen Genommenes ist noch da, das weiß man
          let d = w.shed(i); if (h[d] <= k[d]) d = c; h[d] -= 1; w.sort(i); back(d);
        }
        if (go > 2 || out || !turns || w.pts[i] < PROFI.near || w.rand() < 0.3) break;                    // wer nahe an der ersten Auslage ist, bleibt es nicht lange
        for (let x = 0; x < 53; x++) for (let k = h[x] - s.known[i][x]; k > 0; k--) back(x); h.set(s.known[i]);
      }
    }
    for (let k = 0; k < s.stock; k++) w.stock[k] = pull(); for (let k = 0; k < s.pile.length; k++) w.pile[k] = s.pile[k];
    return { cnt: w.cnt.map((x) => x.slice()), loose: w.loose.map((x) => x.slice()), pts: w.pts.slice(), stock: w.stock.slice(0, s.stock), seed };
  }
  /** Dieselbe Verteilung noch einmal hinlegen. */
  function lie(s, d) {
    const { w, n } = s; w.seen.set(s.seen); w.out.set(s.out); w.size.set(s.size); w.pts.set(d.pts); w.stock.set(d.stock); for (let i = 0; i < n; i++) { w.cnt[i].set(d.cnt[i]); w.loose[i].set(d.loose[i]); w.known[i].set(s.known[i]); }
    for (let k = 0; k < s.pile.length; k++) w.pile[k] = s.pile[k]; w.set({ seed: d.seed, melds: s.melds.map((m) => ({ ...m })), stockN: s.stock, pileN: s.pile.length, turn: s.seat, count: s.count, mixes: s.mixes, phase: 1, must: false }); w.read();
  }
  /**
   * arms: Funktionen (w) => void, die einen Zug in die Welt setzen. Alle sehen dieselben Verteilungen, wer deutlich zurückliegt, scheidet aus.
   * Liefert die Nummer des besten Zugs, im Zweifel 0.
   */
  function duel(s, arms, ms, rng) {
    if (!PROFI.most) return 0; const { w } = s; const until = performance.now() + ms; let live = arms.map((_, i) => i); const got = arms.map(() => []); let n = 0; const G = PROFI;
    const gap = (a, b) => { let m = 0; let q = 0; const x = got[a]; const y = got[b]; for (let k = 0; k < n; k++) { const d = x[k] - y[k]; m += d; q += d * d; } m /= n; return { m, se: Math.sqrt(Math.max(1e-9, q / n - m * m) / n) }; };
    while (n < G.most && live.length > 1 && (n < G.least || performance.now() < until)) {
      const d = dream(s, Math.floor(rng() * 2 ** 31) + 1); for (const i of live) { lie(s, d); arms[i](w); got[i].push(w.over ? w.value(s.seat) : w.run(s.seat)); } n += 1;
      if (n >= 40 && n % 20 === 0) { let top = live[0]; for (const i of live) if (i !== top && gap(i, top).m > 0) top = i; live = live.filter((i) => { if (i === top) return true; const g = gap(top, i); return g.m < G.cut * g.se; }); }
    }
    let best = live.includes(0) ? 0 : live[0]; for (const i of live) if (i !== best) { const g = gap(i, best); if (g.m > (best === 0 ? G.margin : 0) * g.se) best = i; } return best;
  }

  /** Stapel oder offene Karte? */
  function profiDraw(T, state, seat, legal, ms, rng) {
    if (!legal.some((a) => a.id === 'ablage')) return null; const base = wantsOpen(T, state, seat, 3); const s = scene(T, state, seat); const t = s.pile.at(-1); const w = s.w;
    const take = () => { w.set({ pileN: s.pile.length - 1, phase: 1, must: !s.out[seat] }); w.seen[t] -= 1; w.known[seat][t] += 1; w.gain(seat, t); w.step(false); }; const draw = () => { w.draws(seat); w.set({ phase: 1 }); w.step(false); };
    return (base ? ['ablage', 'stapel'] : ['stapel', 'ablage'])[duel(s, base ? [take, draw] : [draw, take], ms, rng)];
  }
  /** Was werfe ich ab, und lege ich die erste Auslage schon hin? goal ist das Vorhaben der Stufe 3. */
  function profiPlay(T, state, seat, goal, ms, rng) {
    const first = goal.act === 'auslegen' && !state.out[seat] && !state.must && state.hands[seat].length - goal.cards.length > 1; if (goal.act !== 'abwerfen' && !first) return goal;
    const free = T.tossable(state, seat); if (free.length < 2) return goal; const s = scene(T, state, seat); const { w } = s; lie(s, dream(s, 1)); const near = w.low(seat); const loose = w.loose[seat];
    const away = [...new Map(free.filter((c) => !T.isWild(c)).map((c) => [codeOf(c), c])).entries()].map(([k, c]) => ({ k, c, v: w.hold(seat, k, near) + (loose[k] ? 0 : 60) })).sort((a, b) => a.v - b.v);
    if (!away.length) return goal; const drop = (k) => () => { w.toss(seat, k); if (!w.size[seat]) w.finish(seat, false); else w.next(); };
    if (first) { const lay = () => { w.step(false); }; const wait = () => { w.step(true); }; if (duel(s, [lay, wait], ms / 2, rng) === 0) return goal; ms /= 2; }
    const list = away.slice(0, PROFI.wide); if (!first && goal.act === 'abwerfen') { const k = codeOf(goal.cards[0]); const i = list.findIndex((x) => x.k === k); const x = i < 0 ? away.find((y) => y.k === k) : list.splice(i, 1)[0]; if (x) { if (PROFI.old) list.unshift(x); else list.push(x); } }
    const c = list[duel(s, list.map((x) => drop(x.k)), ms, rng)].c; return { cards: [c], act: 'abwerfen' };
  }
  const BASIS = PROFI; function PROBE(o, level) { const p = o?.probe; PROFI = p ? { ...BASIS, ...(level > 4 ? p.b : p.a) } : BASIS; }

  let last = { key: '', goal: null };       // das Vorhaben gilt, bis sich Hand oder Tisch ändern
  /** Auslagen, an die der Sitz gerade anlegen darf. */
  const laid = (T, state, seat) => state.melds.filter((m) => T.canAdd(state, seat, m));

  return {
    top: 4,
    choose({ legal, seat, level, game, sample, rng, ms = 400, options }) {
      const state = sample(); const T = game.tools.by(state.rules);
      const can = new Set(legal.map((a) => a.id)); const pro = level > 3 && able(state.rules); PROBE(options, level); level = Math.min(level, 3);
      if (pro && state.phase === 'draw') { const id = profiDraw(T, state, seat, legal, ms / 2, rng); if (id) return id; }
      if (state.phase === 'draw') {
        const deep = level > 1 ? wantsDeep(T, state, seat, level, legal) : null;
        return deep || (can.has('ablage') && wantsOpen(T, state, seat, level) ? 'ablage' : 'stapel');
      }
      if (state.phase === 'klopfen') return wantsKnock(T, state, seat, level) ? 'klopfen' : 'lassen';

      const debts = T.debts(state).map((x) => x.joker);
      const key = JSON.stringify([seat, level, pro, state.turns, state.must, debts, state.hands[seat], state.melds, state.pile.length, state.known, state.rules]);
      if (key !== last.key) { last = { key, goal: plan(T, state, seat, level) }; if (pro) last.goal = profiPlay(T, state, seat, last.goal, ms, rng); }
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
