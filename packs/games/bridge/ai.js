/*
 * KI für Bridge.
 *
 * Reizen: Das Bietsystem steht in game.js (read, pick). Alle Stärken benutzen es, denn nur so verstehen sich Partner.
 * Stufe 1 verschätzt sich beim Zählen, Stufe 3 prüft knappe Entscheidungen zusätzlich an gedachten Verteilungen nach.
 *
 * Spielen:
 *  1. deals() denkt sich Verteilungen aus, die zu Reizung, Ausspiel und nicht bedienten Farben passen.
 *  2. Der Löser rechnet für jede erlaubte Karte aus, ob der Kontrakt damit noch geht, wenn alle fehlerlos spielen.
 *  3. Wo mehrere Karten gleich gut sind, entscheiden die Faustregeln (feel): Zweiter klein, Dritter hoch, Farbe des Partners zurück.
 *
 * Stufe 4 („Profi“) denkt beim Reizen jeden Ruf, der in Frage kommt, in gedachten Verteilungen zu Ende (auction) und weicht vom System nur
 * ab, wenn es sich deutlich lohnt und den Partner nicht belügt. Beim Spielen verwirft sie Verteilungen, mit denen jemand anders gereizt hätte (fits).
 *
 * Im Rechenkern sitzt der Alleinspieler immer auf Platz 0, der Dummy auf 2. Farben 0 Treff, 1 Karo, 2 Coeur, 3 Pik, 4 ohne Trumpf.
 * Ein Blatt sind vier Bitmuster zu 13 Bits, die Zwei ist Bit 0, das Ass Bit 12.
 */
export default (kit) => {
  const pop = new Uint8Array(8192); for (let i = 1; i < 8192; i++) pop[i] = pop[i >> 1] + (i & 1);
  const hi = new Int8Array(8192).fill(-1); for (let i = 1; i < 8192; i++) hi[i] = 31 - Math.clz32(i);
  const num = (id) => 'CDHS'.indexOf(id[0]) * 13 + '23456789TJQKA'.indexOf(id[1]); const nameOf = (c) => `${'CDHS'[(c / 13) | 0]}${'23456789TJQKA'[c % 13]}.0`;

  /* ================================================================ */
  /* Löser: alle vier Blätter offen                                     */
  /* ================================================================ */
  /*
   * Fragt immer nur: Schafft Seite 0 (Sitze 0 und 2) noch mindestens need Stiche? Nach jedem Stich wird das Ergebnis gemerkt,
   * und zwar nur mit den hohen Karten, auf die es ankam (L). Alle kleineren zählen als gleich, so passt ein Eintrag auf viele Lagen.
   */
  const H = new Int32Array(16); const ALL = new Int32Array(4); const SEQ = new Int32Array(4); let trump = 4;   // SEQ: Besitzer der Karten einer Farbe von oben nach unten, je 2 Bits
  const BK = 1 << 12; const WAY = 16; const B1 = new Int32Array(BK); const B2 = new Int32Array(BK); const BG = new Int32Array(BK); const BN = new Int32Array(BK); const BM = new Int32Array(BK);
  const EK = new Int32Array(BK * WAY); const E = new Int32Array(BK * WAY * 4); const EV = new Int32Array(BK * WAY); let gen = 0;
  const MV = new Int32Array(1000); const MW = new Float64Array(1000); const M2 = new Int32Array(1400); const W2 = new Float64Array(1400);
  const L = new Int32Array(960); const QL = new Int32Array(4); const STOP = { stop: true }; let nodes = 0; let limit = 0; let stop = 0;
  /** Gewichte der Zugreihenfolge, durch Messen eingestellt: Je früher der richtige Zug kommt, desto weniger muss gerechnet werden. */
  const W = [27.77, -28.53, -40.75, 13.84, -1.1, -5.14, -0.2, 1.07, -3.61, -1.03, -2.59, 8.57, 0.02, 7.29, -0.72, 5.65, 13.28, 52.49, 11.67, 33.63, 7.49, 0.23, 6.41, -3.87, 39.56, -1.94, 4.76, 1.3, 4.59, -2.38, -7.41, 36.97, -26.12, -1.8, 2.03, 2.06];

  /** Lädt eine Verteilung. trick: Karten, die schon liegen, [{ p, c }]. fresh: neue Verteilung, die Tabelle gilt nicht mehr. */
  function load(hands, trick, fresh) {
    if (fresh) gen++; for (let i = 0; i < 16; i++) H[i] = hands[i]; for (const t of trick) H[t.p * 4 + ((t.c / 13) | 0)] |= 1 << t.c % 13;
    for (let s = 0; s < 4; s++) { ALL[s] = H[s] | H[4 + s] | H[8 + s] | H[12 + s]; let q = 1; for (let r = 12; r >= 0; r--) if (ALL[s] >> r & 1) { let o = 0; while (!(H[o * 4 + s] >> r & 1)) o++; q = q << 2 | o; } SEQ[s] = q; }
    for (const t of trick) H[t.p * 4 + ((t.c / 13) | 0)] ^= 1 << t.c % 13;
  }

  /** Sichere Stiche der Seite am Ausspiel, ohne den Zug abzugeben: erst die eigenen hohen Karten, dann einmal hinüber zum Partner. */
  function quick(p, need) {
    const a = p * 4; const l = ((p + 1) & 3) * 4; const d = ((p + 2) & 3) * 4; const r = ((p + 3) & 3) * 4; let q = 0; QL[0] = QL[1] = QL[2] = QL[3] = 13;
    const t = trump; let lt = 0; let rt = 0; let extra = 0; let cross = false;
    if (t < 4) {
      lt = H[l + t]; rt = H[r + t]; const mine = H[a + t]; const n = Math.max(pop[lt], pop[rt]);
      let x = mine; let k = 0; let rest = ALL[t]; let low = 13; while (x && hi[x] === hi[rest]) { low = hi[x]; k++; x &= ~(1 << low); rest &= ~(1 << low); }
      if (k >= n) { if (n) { lt = 0; rt = 0; QL[t] = low; } if (pop[H[d + t]] <= k) k = pop[mine]; } else if (k) QL[t] = low; q = k; if (q >= need) return q;
    }
    for (let s = 0; s < 4; s++) {
      if (s === t) continue; const mine = H[a + s]; const pd = H[d + s]; const both = mine | pd; if (!both) continue; const lo = pop[H[l + s]]; const ro = pop[H[r + s]]; const lm = pop[mine]; const lp = pop[pd]; const safe = Math.min(lt ? lo : 13, rt ? ro : 13); const longest = Math.max(lo, ro);
      let y = both; let rest = ALL[s]; let km = 0; let kp = 0; let low = 13; while (y && hi[y] === hi[rest]) { const c = hi[y]; low = c; if (mine >> c & 1) km++; else kp++; y &= ~(1 << c); rest &= ~(1 << c); } if (!km && !kp && longest) continue;
      if (lp && lp < km + kp) {   // der Partner müsste hohe Karten zugeben: nur zählen, was oben ganz mir gehört
        km = 0; let x = mine; rest = ALL[s]; low = 13; while (x && hi[x] === hi[rest]) { low = hi[x]; km++; x &= ~(1 << low); rest &= ~(1 << low); }
        if (km >= longest && km >= lp) km = lm; if (km > safe) km = safe; if (km) { q += km; if (longest) QL[s] = low; if (q >= need) return q; } continue;
      }
      const full = km + kp >= longest; let mk = km; if (km >= longest && lp <= km) mk = lm; if (mk > safe) mk = safe;
      let pk = 0; if (kp) { pk = full ? Math.max(kp, lp - km) : kp; if (km + pk > safe) pk = Math.max(0, safe - km); } else if (lp > lm && full) pk = Math.min(lp - Math.max(km, lm), Math.max(0, safe - km));
      q += mk; if ((mk || pk) && longest) QL[s] = low; if (q >= need) return q; if (kp && lm > km && km + 1 <= safe) cross = true; if (pk > 0) extra += pk;
    }
    return cross ? q + extra : q;
  }
  function rem(s, r) { const at = pop[ALL[s] & ((1 << r) - 1)] * 2; const q = SEQ[s]; ALL[s] &= ~(1 << r); SEQ[s] = (q >>> (at + 2)) << at | (q & ((1 << at) - 1)); }

  /** Kann Seite 0 von den letzten left Stichen noch need machen? p spielt aus. */
  function lead(p, left, need) {
    const D = left * 16; L[D] = L[D + 1] = L[D + 2] = L[D + 3] = 13; if (need <= 0) return true; if (need > left) return false; if (++nodes > limit || ((nodes & 1023) === 0 && performance.now() > stop)) throw STOP; const max = (p & 1) === 0;
    if (left === 1) {
      let s = 0; while (!H[p * 4 + s]) s++; let best = H[p * 4 + s]; let w = p; let bs = s; let many = false;
      for (let k = 1; k < 4; k++) { const q = (p + k) & 3; const c = H[q * 4 + bs]; if (c) { many = true; if (c > best) { best = c; w = q; } } else if (trump < 4 && bs !== trump && H[q * 4 + trump]) { bs = trump; best = H[q * 4 + trump]; w = q; many = false; } }
      if (many) L[D + bs] = hi[best]; return (w & 1) === 0;
    }
    const want = max ? need : left - need + 1; if (quick(p, want) >= want) { L[D] = QL[0]; L[D + 1] = QL[1]; L[D + 2] = QL[2]; L[D + 3] = QL[3]; return max; }
    if (trump < 4) {   // die höchsten Trümpfe der anderen Seite stechen auf jeden Fall
      const all = ALL[trump]; if (all) { const t = hi[all]; for (let z = 1; z < 4; z += 2) { let x = H[((p + z) & 3) * 4 + trump]; if (x >> t & 1) { let k = 0; let rest = all; let low = 13; while (x && hi[x] === hi[rest]) { low = hi[x]; k++; x &= ~(1 << low); rest &= ~(1 << low); } if (max ? left - k < need : k >= need) { L[D + trump] = low; return !max; } } } }
    } else if (max ? left - 1 < need : need <= 1) {   // ohne Trumpf: hat die andere Seite in jeder Farbe die höchste Karte, bekommt sie einen Stich
      let ok = true; const a = p * 4; const d = ((p + 2) & 3) * 4; for (let s = 0; s < 4 && ok; s++) if (ALL[s] && hi[H[a + s] | H[d + s]] === hi[ALL[s]]) ok = false; if (ok) { for (let s = 0; s < 4; s++) if (H[a + s] | H[d + s]) L[D + s] = hi[ALL[s]]; return !max; }
    }
    let k1 = 0; let k2 = p; for (let s = 0; s < 4; s++) { k1 = k1 << 8 | pop[H[s]] << 4 | pop[H[4 + s]]; k2 = k2 << 4 | pop[H[8 + s]]; } k2 = k2 << 4 | pop[ALL[0]]; k2 = k2 << 4 | pop[ALL[1]]; k2 = k2 << 4 | pop[ALL[2]];
    let h = Math.imul(k1, 0x9E3779B1) ^ Math.imul(k2, 0x85EBCA77); h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D); h = (h ^ (h >>> 13)) & (BK - 1); if (BG[h] !== gen || B1[h] !== k1 || B2[h] !== k2) { BG[h] = gen; B1[h] = k1; B2[h] = k2; BN[h] = 0; BM[h] = -1; }
    const n0 = pop[ALL[0]] * 2; const n1 = pop[ALL[1]] * 2; const n2 = pop[ALL[2]] * 2; const n3 = pop[ALL[3]] * 2; const e0 = h * WAY; const cnt = Math.min(BN[h], WAY); let tm = -1;
    for (let i = 0; i < cnt; i++) {
      const e = e0 + i; const k = EK[e]; const j = e * 4; if (SEQ[0] >>> (n0 - (k & 31)) !== E[j] || SEQ[1] >>> (n1 - (k >> 5 & 31)) !== E[j + 1] || SEQ[2] >>> (n2 - (k >> 10 & 31)) !== E[j + 2] || SEQ[3] >>> (n3 - (k >> 15 & 31)) !== E[j + 3]) continue;
      const v = EV[e]; const lb = v & 15; if (tm < 0) tm = v >> 8; if (lb >= need || (v >> 4 & 15) < need) { for (let s = 0; s < 4; s++) { let c = (k >> (5 * s) & 31) >> 1; if (c) { let x = ALL[s]; while (--c) x &= ~(1 << hi[x]); L[D + s] = hi[x]; } } return lb >= need; }
    }
    const n = leads(p, D, tm, BM[h]); let res = !max; let bm = 0; let c0 = 13; let c1 = 13; let c2 = 13; let c3 = 13; const f = D - 4;
    for (let i = 0; i < n; i++) {
      let w = i; for (let j = i + 1; j < n; j++) if (MW[D + j] > MW[D + w]) w = j; const m = MV[D + w]; MV[D + w] = MV[D + i]; MW[D + w] = MW[D + i];
      const s = m >> 4; const r = m & 15; H[p * 4 + s] ^= 1 << r; const x = follow((p + 1) & 3, 1, left, need, s, r, p, s, m, 0, 0, 1); H[p * 4 + s] ^= 1 << r;
      if (x === max) { res = max; bm = m; c0 = L[f]; c1 = L[f + 1]; c2 = L[f + 2]; c3 = L[f + 3]; break; } if (L[f] < c0) c0 = L[f]; if (L[f + 1] < c1) c1 = L[f + 1]; if (L[f + 2] < c2) c2 = L[f + 2]; if (L[f + 3] < c3) c3 = L[f + 3];
    }
    L[D] = c0; L[D + 1] = c1; L[D + 2] = c2; L[D + 3] = c3; if (res === max) BM[h] = bm;
    const t0 = pop[ALL[0] >> c0] * 2; const t1 = pop[ALL[1] >> c1] * 2; const t2 = pop[ALL[2] >> c2] * 2; const t3 = pop[ALL[3] >> c3] * 2; const e = e0 + BN[h]++ % WAY; const j = e * 4;
    EK[e] = t0 | t1 << 5 | t2 << 10 | t3 << 15; E[j] = SEQ[0] >>> (n0 - t0); E[j + 1] = SEQ[1] >>> (n1 - t1); E[j + 2] = SEQ[2] >>> (n2 - t2); E[j + 3] = SEQ[3] >>> (n3 - t3); EV[e] = (res ? need : 0) | (res ? left : need - 1) << 4 | bm << 8; return res;
  }
  /** Mögliche Karten zum Ausspielen mit Gewicht. Gleichwertige (König und Dame auf einer Hand) kommen nur einmal vor. */
  function leads(p, base, tm, bk) {
    let n = 0; const l = ((p + 1) & 3) * 4; const d = ((p + 2) & 3) * 4; const r = ((p + 3) & 3) * 4; const game = trump < 4;
    for (let s = 0; s < 4; s++) {
      let x = H[p * 4 + s]; if (!x) continue; const all = ALL[s]; const lo = H[l + s]; const pd = H[d + s]; const ro = H[r + s]; const topOpp = hi[lo | ro]; const len = pop[x]; let w = 0; const side = game && s !== trump; const lt = side && !lo && H[l + trump]; const rt = side && !ro && H[r + trump];
      if (side) { if (!pd && H[d + trump]) w += W[0]; if (lt) w += W[1]; if (rt) w += W[2]; if (len === 1 && H[p * 4 + trump]) w += W[15]; }
      if (pd) { if (hi[pd] > topOpp) w += W[3]; else if (hi[pd] > hi[lo]) w += W[4]; } if (ro && hi[ro] > hi[x | pd]) w += W[5]; w += (game ? W[7] : W[6]) * len + W[14] * (len + pop[pd] - pop[lo] - pop[ro]);
      if (s === trump) w += hi[x | pd] > topOpp ? W[8] : W[9]; if (bk >= 0 && bk >> 4 === s) w += W[13];
      while (x) {
        const t = hi[x]; x &= ~(1 << t); let v = w; if (t > topOpp && !lt && !rt) v += hi[pd] > topOpp ? W[10] : W[11]; else v -= t * W[12]; const m = s << 4 | t; if (tm >= 0 && m === tm) v = 1000; MV[base + n] = m; MW[base + n] = v; n++;
        let below = all & ((1 << t) - 1); while (x && hi[x] === hi[below]) { x &= ~(1 << hi[x]); below &= ~(1 << hi[below]); }
      }
    }
    return n;
  }
  /** Der k-te nach dem Ausspieler legt. bs, br: Farbe und Rang der führenden Karte, w: wem sie gehört, ls: ausgespielte Farbe, cnt: Karten der führenden Farbe im Stich. */
  function follow(p, k, left, need, bs, br, w, ls, c0, c1, c2, cnt) {
    const max = (p & 1) === 0; const at = left * 16 - k * 4; const mb = 470 + (left * 3 + k) * 14; const mine = p * 4; let n = 0; const same = H[mine + ls]; const mate = ((w ^ p) & 1) === 0; const next = H[((p + 1) & 3) * 4 + ls];
    if (same) {
      let x = same; const all = ALL[ls];
      while (x) {
        const t = hi[x]; x &= ~(1 << t); let v; const wins = bs === ls && t > br;
        if (k === 3) v = wins && !mate ? 40 - t : 20 - t; else if (k === 2) v = !wins ? W[22] - t : mate && br >= hi[next] ? W[18] - t : t > hi[next] ? W[19] - t : W[20] + t * W[21]; else if (!wins) v = W[26] - t; else { const pd = hi[H[((p + 2) & 3) * 4 + ls]]; v = pd > br && pd > hi[next] ? W[23] - t : t > hi[next] ? W[24] - t : W[25] + t * W[33]; }
        M2[mb + n] = ls << 4 | t; W2[mb + n] = v; n++; let below = all & ((1 << t) - 1); while (x && hi[x] === hi[below]) { x &= ~(1 << hi[x]); below &= ~(1 << hi[below]); }
      }
    } else for (let s = 0; s < 4; s++) {
      let x = H[mine + s]; if (!x) continue; const all = ALL[s]; const len = pop[x];
      while (x) {
        const t = hi[x]; x &= ~(1 << t); let v; if (s === trump) v = (bs !== trump || t > br ? (mate && (k === 3 || (bs !== trump && next && br >= hi[next])) ? W[30] : W[31]) : W[32]) - t; else v = W[27] - t * W[34] + len * W[28] + (t === hi[all] ? W[29] : 0) + (len === 2 && t !== hi[all] && (1 << hi[all]) & H[mine + s] ? W[35] : 0);
        M2[mb + n] = s << 4 | t; W2[mb + n] = v; n++; let below = all & ((1 << t) - 1); while (x && hi[x] === hi[below]) { x &= ~(1 << hi[x]); below &= ~(1 << hi[below]); }
      }
    }
    let l0 = 13; let l1 = 13; let l2 = 13; let l3 = 13; const f = at - 4;
    for (let i = 0; i < n; i++) {
      let b = i; for (let j = i + 1; j < n; j++) if (W2[mb + j] > W2[mb + b]) b = j; const m = M2[mb + b]; M2[mb + b] = M2[mb + i]; W2[mb + b] = W2[mb + i];
      const x = lay(p, k, left, need, bs, br, w, ls, c0, c1, c2, cnt, m); if (x === max) { L[at] = L[f]; L[at + 1] = L[f + 1]; L[at + 2] = L[f + 2]; L[at + 3] = L[f + 3]; return max; }
      if (L[f] < l0) l0 = L[f]; if (L[f + 1] < l1) l1 = L[f + 1]; if (L[f + 2] < l2) l2 = L[f + 2]; if (L[f + 3] < l3) l3 = L[f + 3];
    }
    L[at] = l0; L[at + 1] = l1; L[at + 2] = l2; L[at + 3] = l3; return !max;
  }
  /** Legt die Karte m (Farbe × 16 + Rang) und rechnet weiter. */
  function lay(p, k, left, need, bs, br, w, ls, c0, c1, c2, cnt, m) {
    const mine = p * 4; const s = m >> 4; const r = m & 15; const beats = s === bs ? r > br : s === trump; const nw = beats ? p : w; const nb = beats ? s : bs; const nr = beats ? r : br; const nc = s === nb ? (s === bs ? cnt + 1 : 1) : cnt; let x; H[mine + s] ^= 1 << r;
    if (k < 3) x = follow((p + 1) & 3, k + 1, left, need, nb, nr, nw, ls, c0, k === 1 ? m : c1, k === 2 ? m : c2, nc); else {
      const a0 = ALL[0]; const a1 = ALL[1]; const a2 = ALL[2]; const a3 = ALL[3]; const q0 = SEQ[0]; const q1 = SEQ[1]; const q2 = SEQ[2]; const q3 = SEQ[3]; rem(c0 >> 4, c0 & 15); rem(c1 >> 4, c1 & 15); rem(c2 >> 4, c2 & 15); rem(s, r);
      x = lead(nw, left - 1, need - ((nw & 1) === 0 ? 1 : 0)); ALL[0] = a0; ALL[1] = a1; ALL[2] = a2; ALL[3] = a3; SEQ[0] = q0; SEQ[1] = q1; SEQ[2] = q2; SEQ[3] = q3; const f = left * 16 - 16; if (nc > 1 && nr < L[f + nb]) L[f + nb] = nr;   // mit dem Rang gewonnen, nicht bloß als Einziger mit der Farbe
    }
    H[mine + s] ^= 1 << r; return x;
  }
  /** Schafft Seite 0 noch need Stiche, wenn p jetzt c legt? Die Verteilung ist geladen, trick liegt schon. */
  function works(p, c, trick, left, need) {
    const m = ((c / 13) | 0) << 4 | c % 13; const k = trick.length; if (!k) { const s = m >> 4; H[p * 4 + s] ^= 1 << (m & 15); const x = follow((p + 1) & 3, 1, left, need, s, m & 15, p, s, m, 0, 0, 1); H[p * 4 + s] ^= 1 << (m & 15); return x; }
    const code = trick.map((t) => ((t.c / 13) | 0) << 4 | t.c % 13); let bs = code[0] >> 4; let br = code[0] & 15; let w = trick[0].p; let cnt = 1; for (let i = 1; i < k; i++) { const s = code[i] >> 4; const r = code[i] & 15; if (s === bs) { cnt++; if (r > br) { br = r; w = trick[i].p; } } else if (s === trump) { bs = s; br = r; w = trick[i].p; cnt = 1; } }
    return lay(p, k, left, need, bs, br, w, code[0] >> 4, code[0], code[1] || 0, code[2] || 0, cnt, m);
  }

  /* ================================================================ */
  /* Lage und gedachte Verteilungen                                     */
  /* ================================================================ */
  const HCP = new Uint8Array(8192); for (let i = 0; i < 8192; i++) HCP[i] = (i >> 12 & 1) * 4 + (i >> 11 & 1) * 3 + (i >> 10 & 1) * 2 + (i >> 9 & 1);
  /** Alles, was für die Rechnung zählt, mit dem Alleinspieler auf Platz 0. Verdecktes stammt aus sample() und ist neu gemischt. */
  function world(state, seat, game, wise) {
    const c = state.contract; const turnTo = c ? c.seat : 0; const at = (s) => (s - turnTo + 4) & 3; const me = at(seat); const hands = new Int32Array(16); const gone = new Int32Array(16); const put = (m, s, card) => { const x = num(card); m[at(s) * 4 + ((x / 13) | 0)] |= 1 << x % 13; };
    state.hands.forEach((h, s) => h.forEach((card) => put(hands, s, card))); const log = [...state.log, ...state.trick].map((t) => ({ p: at(t.seat), c: num(t.card) })); for (const t of log) gone[t.p * 4 + ((t.c / 13) | 0)] |= 1 << t.c % 13;
    const sees = (p) => p === me || (c && state.open && p === 2) || (c && state.fuer && me === 2 && p === 0); const hidden = [0, 1, 2, 3].filter((p) => !sees(p)); const none = game.voids(state); const bare = hidden.map((p) => [0, 1, 2, 3].map((s) => !!none[(p + turnTo) & 3]['CDHS'[s]]));
    const own = hidden.map((p) => state.hands[(p + turnTo) & 3].map(num)); const w = { me, hands, gone, log, hidden, bare, own, strain: c ? c.strain : 4, trick: state.trick.map((t) => ({ p: at(t.seat), c: num(t.card) })), claims: hidden.map(() => []), open: state.open, exact: hidden.map((p) => (state.opt.mini || state.opt.punkte === 'alle' ? state.hcp[(p + turnTo) & 3] : -1)), wise, named: [[], [], [], []] };
    if (!state.opt.mini) {   // was die Reizung über jeden versprochen hat
      const { sense, know } = game.read(state); for (let p = 0; p < 4; p++) w.named[p] = know[(p + turnTo) & 3].named;
      if (wise) state.calls.forEach((call, i) => { const k = hidden.indexOf(at((state.dealer + i) & 3)); if (k < 0) return; const m = sense[i]; const list = (m.rules || [{ pts: [m.lo, m.hi], len: Object.fromEntries(m.min.map((a, s) => [s, [a, m.max[s]]])), bal: m.bal }]).map((r) => ({ kind: r.hcp ? 0 : r.pts ? 1 : r.fit ? 2 : -1, a: (r.hcp || r.pts || r.fit || [0])[0], b: (r.hcp || r.pts || r.fit || [0, 40])[1], len: Object.entries(r.len || {}).map(([s, l]) => [+s, l[0], l[1]]), bal: !!r.bal, stop: r.stop || [], count: r.count ?? -1 })); if (list.some((r) => r.kind >= 0 || r.len.length || r.bal || r.count >= 0)) w.claims[k].push(list); });
    }
    /* Zeichen im Gegenspiel: Was sagt die erste Karte, was sagt der Partner zu meiner Farbe? */
    w.signs = hidden.map(() => []); if (wise && c) for (let i = 0; i + 1 < log.length; i += 4) { const l = log[i]; const s = (l.c / 13) | 0; if (i === 0) { const k = hidden.indexOf(l.p); if (k >= 0) w.signs[k].push({ lead: true, s, r: l.c % 13 }); } const mate = log[i + 2]; if (mate && l.p % 2 === 1 && l.p === me && ((mate.c / 13) | 0) === s && !log.slice(0, i).some((t) => ((t.c / 13) | 0) === s)) { const k = hidden.indexOf(mate.p); if (k >= 0 && hi[1 << (log[i + 1].c % 13)] !== undefined && mate.c % 13 < 9) w.signs[k].push({ s, r: mate.c % 13 }); } }
    return w;
  }
  const over = (v, a, b) => (v < a ? a - v : v > b ? v - b : 0);
  /** Wie schlecht passt das Blatt auf Platz k zu dem, was sein Besitzer gezeigt hat? 0 heißt: genau richtig. */
  function strain(w, k) {
    const b = w.hidden[k] * 4; const { hands, gone } = w; const m0 = hands[b] | gone[b]; const m1 = hands[b + 1] | gone[b + 1]; const m2 = hands[b + 2] | gone[b + 2]; const m3 = hands[b + 3] | gone[b + 3]; const len = [pop[m0], pop[m1], pop[m2], pop[m3]]; const hcp = HCP[m0] + HCP[m1] + HCP[m2] + HCP[m3]; let e = w.exact[k] >= 0 ? Math.abs(hcp - w.exact[k]) * 3 : 0;
    if (w.claims[k].length) {
      let long = 0; let short = 0; let twos = 0; let thin = false; for (let s = 0; s < 4; s++) { const n = len[s]; if (n > 4) long += n - 4; if (n < 3) short += n === 0 ? 5 : n === 1 ? 3 : 1; if (n === 2) twos++; if (n < 2) thin = true; } const val = [hcp, hcp + long, hcp + Math.max(long, short)]; const flat = !thin && twos < 2;
      for (const list of w.claims[k]) { let best = 99; for (const r of list) { let v = r.kind < 0 ? 0 : over(val[r.kind], r.a, r.b); for (const [s, lo, up] of r.len) v += over(len[s], lo, up) * 1.7; if (r.bal && !flat) v += 2.5; if (r.count >= 0) v += ((m0 >> 12) + (m1 >> 12) + (m2 >> 12) + (m3 >> 12)) % 4 === r.count ? 0 : 6; for (const s of r.stop) if (!HCP[hands[b + s] | gone[b + s]]) v += 1.2; if (v < best) best = v; } e += best; }
    }
    for (const g of w.signs[k]) {
      const all = hands[b + g.s] | gone[b + g.s]; const up = pop[all >> (g.r + 1)];
      if (g.lead) { if (g.r > 7) { if (!(all >> (g.r - 1) & 1) && pop[all] > 2) e += 1; if (g.r < 11 && all >> (g.r + 1) & 1) e += 0.8; } else { if (w.strain < 4 && all >> 12 & 1 && g.s !== w.strain) e += 1.5; if (all >> 11 & 1 && (all >> 12 & 1 || all >> 10 & 1)) e += 1; if (pop[all] > 3 && w.strain === 4) e += Math.abs(up - 3) * 0.5; if (pop[all] < 3 && pop[all] === 2 && up) e += 0.7; } } else { const good = (all & 0x1c00) !== 0; if (g.r > 4 && !good) e += 0.5; if (g.r < 3 && good && pop[all] > 2) e += 0.4; }
    }
    return e;
  }
  /** Würfelt die verdeckten Karten weiter: viele kleine Tausche, die zur Reizung passen sollen. So kommen glaubhafte Verteilungen häufiger vor. */
  function stir(w, rng, steps) {
    const { own, hidden, hands, bare } = w; const n = hidden.length; if (n < 2) return; w.cost ||= own.map((_, k) => strain(w, k));
    for (let i = 0; i < steps; i++) {
      const a = (rng() * n) | 0; const b = (a + 1 + ((rng() * (n - 1)) | 0)) % n; const x = (rng() * own[a].length) | 0; const y = (rng() * own[b].length) | 0; const c = own[a][x]; const d = own[b][y]; if (c === undefined || d === undefined) continue; const sc = (c / 13) | 0; const sd = (d / 13) | 0; if (bare[a][sd] || bare[b][sc]) continue;
      const pa = hidden[a] * 4; const pb = hidden[b] * 4; const flip = () => { hands[pa + sc] ^= 1 << c % 13; hands[pb + sc] ^= 1 << c % 13; hands[pa + sd] ^= 1 << d % 13; hands[pb + sd] ^= 1 << d % 13; }; flip(); const ea = strain(w, a); const eb = strain(w, b); const diff = ea + eb - w.cost[a] - w.cost[b];
      if (diff <= 0 || rng() < Math.exp(-1.2 * diff)) { own[a][x] = d; own[b][y] = c; w.cost[a] = ea; w.cost[b] = eb; } else flip();
    }
  }

  /* ================================================================ */
  /* Faustregeln                                                        */
  /* ================================================================ */
  /** Erste Karte gegen den Kontrakt: Wie gern spielt man diese Karte aus? */
  function firstLead(w, c) {
    const s = (c / 13) | 0; const r = c % 13; const m = w.hands[4 + s]; const n = pop[m]; const nt = w.strain === 4; const has = (x) => m >> x & 1; const seq = r > 7 && has(r - 1) && !(r < 12 && has(r + 1) && r + 1 !== 12); let v = 0;
    const mate = w.named[3].includes(s); const theirs = w.named[0].includes(s) || w.named[2].includes(s); if (mate) v += nt ? 4 : 3; if (theirs) v -= nt ? 3 : 1.5; const at = pop[m >> (r + 1)];   // so viele höhere Karten derselben Farbe
    const right = seq ? true : n === 2 ? at === 0 : n === 1 ? true : m & 0x1f00 ? (n > 3 ? at === 3 : at === n - 1) : n > 3 ? at === 3 : at === (nt ? 0 : 1); if (!right) v -= 4;
    if (nt) { v += n * 0.9 + HCP[m] * 0.15; if (seq && n > 2) v += 1.2 + (has(r - 2) ? 1 : 0); if (n < 3 && !mate) v -= 2; if (n > 3 && has(12) && has(11) && !seq) v += 0.3; } else if (s === w.strain) v += n > 1 && !HCP[m] ? -0.2 : -2.5; else {
      const small = pop[w.hands[4 + w.strain]]; if (n === 1) v += small && small < 4 ? 2.6 : 0; if (r === 12 && has(11)) v += 3.4; else if (r === 12) v -= n === 1 ? 0 : 1.6; else if (has(12)) v -= 3.2; else if (seq) v += r === 11 ? 2.6 : r === 10 ? 1.7 : 1; else if (n === 2) v += HCP[m] ? -1.6 : 0.8; else if (HCP[m]) v += has(11) ? -0.5 : 0; else v += 0.6;
    }
    return v;
  }
  /** Kleine Vorlieben, wenn die Rechnung keinen Unterschied sieht. p legt c. */
  function feel(w, p, c) {
    const { trick, hands, gone, me } = w; const s = (c / 13) | 0; const r = c % 13; const k = trick.length; const t = w.strain; const ours = p % 2 === 0; const mine = hands[p * 4 + s]; const view = (q) => (q === me || (w.open && q === 2) || (q === 0 && me === 2) || q === p ? hands[q * 4 + s] : 0);
    const left = 8191 & ~(gone[s] | gone[4 + s] | gone[8 + s] | gone[12 + s]); const known = view(p) | (ours ? view((p + 2) & 3) : 0); const out = left & ~known; const master = !(left & ~mine & ~((2 << r) - 1)); const tr = t < 4 ? hands[p * 4 + t] : 0; let v = -r * 0.02;
    if (!k) {
      if (!w.log.length) return firstLead(w, c) * 0.25;
      if (ours) { const enemy = t < 4 ? pop[8191 & ~(gone[t] | gone[4 + t] | gone[8 + t] | gone[12 + t] | hands[t] | hands[8 + t])] : 0; if (s === t && enemy) v += master ? 1.2 : 0.4; if (s !== t && enemy && master) v -= 0.3; const both = pop[hands[s]] + pop[hands[8 + s]]; if (t === 4 || !enemy) v += both * 0.08 - pop[out] * 0.05; if (!master && known & ~((2 << r) - 1) && !(mine >> 12 & 1)) v += 0.25; return v; }
      const first = w.log[0]; if (first && ((first.c / 13) | 0) === s) v += first.p === ((p + 2) & 3) ? 0.7 : 0.45; if (s === t) v -= 0.3; if (w.named[0].includes(s)) v -= 0.2; const dum = hands[8 + s]; if (p === 1 && HCP[dum] > 0 && HCP[dum] < 8) v += 0.2; if (p === 3 && !HCP[dum]) v += 0.25; if (HCP[mine] && !master && r < 9) v -= 0.2; if (mine >> 12 & 1 && t < 4 && s !== t && r < 12) v -= 0.6; if (r > 7 && mine >> (r - 1) & 1) v += 0.35 + r * 0.03; if (t === 4) v += pop[mine] * 0.12; return v;
    }
    const ls = (trick[0].c / 13) | 0; let best = trick[0]; for (const x of trick) { const xs = (x.c / 13) | 0; const bs = (best.c / 13) | 0; if (xs === bs ? x.c > best.c : xs === t) best = x; } const bs = (best.c / 13) | 0; const wins = s === bs ? c > best.c : s === t; const mate = best.p % 2 === p % 2;
    if (s !== ls) {   // nicht bedienen
      if (s === t) return wins ? (mate ? -1 : 0.8) - r * 0.03 : -1.5; const len = pop[mine]; v += len * 0.12 - r * 0.06; if (master) v -= 0.8; if (HCP[mine] && len < 4 && r < 9 && len - 1 < 12 - hi[mine] + 1) v -= 0.5; return v;
    }
    if (k === 3) return wins && !mate ? 1 - r * 0.05 : -r * 0.05; const next = view((p + 1) & 3); const more = pop[out & ~((2 << r) - 1)];
    if (k === 1) { if (!wins) return -r * 0.05; if (ours && view((p + 2) & 3) >> (r + 1)) return -0.2 - r * 0.02; const honour = trick[0].c % 13 > 7; return (master ? 0.3 : honour && r > 8 ? 0.35 : -0.3) - r * 0.02; }
    if (mate && best.c % 13 >= hi[next | (ours || !w.open || p === 1 ? out : 0)]) return signal(w, p, s, r);   // Partner behält den Stich
    if (wins) return (more ? 0.5 + r * 0.03 : 1) - r * 0.01; return signal(w, p, s, r);
  }
  /** Im Gegenspiel zur Farbe des Partners: hohe Karte heißt „gern weiter“, kleine heißt „lieber etwas anderes“. */
  function signal(w, p, s, r) { if (p % 2 === 0 || r > 8) return -r * 0.05; const m = w.hands[p * 4 + s]; return w.trick[0].p === ((p + 2) & 3) && m & 0x1c00 ? r * 0.04 : -r * 0.05; }

  /* ================================================================ */
  /* Karte wählen                                                       */
  /* ================================================================ */
  /** Fasst Karten zusammen, die gerade dasselbe wert sind (Sieben und Acht, wenn beide auf dieser Hand liegen). */
  function groups(w, p, cards) {
    const out = []; const all = [0, 1, 2, 3].map((s) => w.hands[s] | w.hands[4 + s] | w.hands[8 + s] | w.hands[12 + s]); for (const t of w.trick) all[(t.c / 13) | 0] |= 1 << t.c % 13;
    for (const c of cards.slice().sort((a, b) => b - a)) { const g = out.at(-1); if (g && ((g.at(-1) / 13) | 0) === ((c / 13) | 0)) { const s = (c / 13) | 0; const between = all[s] & ((1 << g.at(-1) % 13) - 1) & ~((2 << c % 13) - 1); if (!between) { g.push(c); continue; } } out.push([c]); } return out;
  }
  function playCard(state, seat, game, level, rng, legal, time) {
    const w = world(state, seat, game, level > 2); const c = state.contract; trump = c.strain; const p = (state.turn - c.seat + 4) & 3; const cards = legal.filter((a) => a.card).map((a) => num(a.card)); const lists = groups(w, p, cards); const best = lists.map((g) => g.map((x) => [x, feel(w, p, x)]).sort((a, b) => b[1] - a[1])[0]); const id = (x) => `karte:${nameOf(x)}`;
    if (level === 1) { if (rng() < 0.12) return rng.pick(cards.map(id)); return id(best.map(([x, v]) => [x, v + rng() * 0.7]).sort((a, b) => b[1] - a[1])[0][0]); }
    if (best.length === 1) return id(best[0][0]);
    const left = 13 - ((state.log.length / 4) | 0); const goal = game.goalOf(c) - game.tricksOf(state, c.seat % 2); const sign = p % 2 ? -1 : 1; const start = performance.now(); const ms = level > 3 ? time * 0.7 : level > 2 ? 120 : 45; const most = level > 3 ? 200 : level > 2 ? 60 : 5; const sum = best.map(() => 0); let tries = 0; let done = 0;
    // Früh im Spiel nur die besten Einfälle prüfen, die dafür öfter. Bei wenigen Verteilungen wird der Rechnung unten nur halb geglaubt (done + 3).
    const opening = !w.log.length; const wide = opening ? 4 : left > 11 ? 5 : left > 10 ? 7 : 13; const field = best.map((b, i) => [b[1], i]).sort((a, b) => b[0] - a[0]).slice(0, wide).map((x) => x[1]); let aim = goal > 0 && goal <= left ? goal : null; let guess = goal <= 0 ? Math.ceil(left / 2) : Math.floor(left / 2);
    const top4 = level > 3; stir(w, rng, top4 ? 900 : level > 2 ? 500 : 0); const seen = field.map(() => []); const past = top4 && !state.opt.mini ? heard(state, game, w) : null;
    while (done < most && tries < 400) {
      const now = performance.now() - start; if (tries && (now > ms || (done > (top4 ? 23 : 9) && done % 4 === 0 && clear(seen)))) break; tries++; if (tries > 1) stir(w, rng, level > 2 ? 90 : 40); if (past) for (let k = 0; k < 4 && !fits(w, game, past, rng); k++) stir(w, rng, 60);
      const need = aim ?? Math.min(left, Math.max(1, guess)); limit = (left > 11 ? 26000 : 60000) * field.length; nodes = 0; stop = start + ms * 1.35;
      try {
        load(w.hands, w.trick, true); const got = field.map((i) => works(p, best[i][0], w.trick, left, need)); const any = got.includes(true); const all = !got.includes(false); let extra = null; if (all && need < left) extra = field.map((i) => works(p, best[i][0], w.trick, left, need + 1)); else if (!any && need > 1) extra = field.map((i) => works(p, best[i][0], w.trick, left, need - 1));
        field.forEach((i, k) => { const v = sign * ((got[k] ? aim === null ? 1 : 10 : 0) + (extra?.[k] ? 1 : 0)); sum[i] += v; seen[k].push(v); }); done++; if (aim === null) guess += all && extra?.includes(true) ? 1 : !any ? -1 : 0;
      } catch (e) { if (e !== STOP) throw e; }
    }
    let at = field[0]; let top = -1e9; for (const i of field) { const v = sum[i] / (done + 3) + best[i][1] * (opening ? 1.6 : done < 8 ? 0.7 : 0.35); if (v > top) { top = v; at = i; } } stats.tries += tries; stats.done += done; stats.calls++; return id(best[at][0]);
  }
  /** Was die verdeckten Sitze gerufen haben, dazu die Lage davor. */
  function heard(state, game, w) { const { calls, dealer, opt } = state; const out = []; calls.forEach((c, i) => { const p = (dealer + i - state.contract.seat + 8) & 3; if (w.hidden.includes(p)) out.push({ c, p, r: game.read({ calls: calls.slice(0, i), dealer, opt }) }); }); return out; }
  /** Hätten sie mit diesen Blättern wirklich so gereizt? Jeder Widerspruch macht die Verteilung viermal unwahrscheinlicher. */
  function fits(w, game, past, rng) {
    const hand = {}; let odd = 0; for (const x of past) { if (!hand[x.p]) { const l = []; for (let s = 0; s < 4; s++) for (let m = w.hands[x.p * 4 + s] | w.gone[x.p * 4 + s]; m; m &= m - 1) l.push(NAMES[s * 13 + 31 - Math.clz32(m & -m)]); hand[x.p] = l; } if (game.pick(x.r, hand[x.p]) !== x.c) odd++; } return !odd || rng() < 0.25 ** odd;
  }
  /** Ist die Wahl schon entschieden? Entweder sieht die Rechnung nirgends einen Unterschied, oder eine Karte liegt klar vorn. */
  function clear(seen) {
    const n = seen[0].length; const mean = seen.map((l) => l.reduce((a, b) => a + b, 0) / n); const top = mean.indexOf(Math.max(...mean));
    return seen.every((l, k) => { if (k === top) return true; const d = mean[top] - mean[k]; let v = 0; for (let i = 0; i < n; i++) v += (seen[top][i] - l[i] - d) ** 2; return v === 0 ? n > 11 : d > 2.6 * Math.sqrt(v / (n - 1) / n); });
  }
  const stats = { tries: 0, done: 0, calls: 0 };

  /* ================================================================ */
  /* Reizen                                                             */
  /* ================================================================ */
  function call(state, seat, game, level, rng, legal) {
    const reading = game.read(state); const hand = state.hands[seat]; let skew = 0; if (level === 1) skew = [-2, -1, 0, 0, 1, 2, 3][Math.floor(rng() * 7)]; const c = game.pick(reading, hand, skew); return legal.some((a) => a.id === `ruf:${c}`) ? `ruf:${c}` : 'ruf:P';
  }
  /** Minibridge: Der Alleinspieler sieht den Dummy und wählt den Kontrakt. */
  function choose(state, seat, game, level, rng, legal) {
    const a = game.look(state.hands[seat]); const b = game.look(state.hands[(seat + 2) % 4]); const exact = state.opt.stufe === 'genau'; const say = (lv, t) => { const c = 'CDHSN'[t]; const row = exact ? String(lv) : lv > 6 ? 'd' : lv > 5 ? 'c' : lv >= [5, 5, 4, 4, 3][t] ? 'b' : 'a'; return `kontrakt:${row}${c}`; };
    const hcp = a.hcp + b.hcp; const fit = [0, 1, 2, 3].map((s) => a.len[s] + b.len[s]); const worth = (s) => { const [x, y] = a.len[s] >= b.len[s] ? [a, b] : [b, a]; return x.hcp + x.long * 0.8 + y.hcp + y.len.reduce((n, l, i) => n + (i === s ? 0 : [4, 2.6, 1][l] || 0), 0) * (y.len[s] > 2 ? 1 : 0.4) + (fit[s] - 8) * 0.9; }; const open = [0, 1, 2, 3].filter((s) => !a.stop[s] && !b.stop[s]).length; const off = level === 1 ? rng() * 5 - 2.5 : 0;
    const list = [0, 1, 2, 3].filter((s) => fit[s] > 6).map((s) => { const v = worth(s) + off - (fit[s] < 8 ? 3 : 0); const game4 = s > 1 ? 24.5 : 28; const tricks = 6 + Math.round((v - 20) / 3 + 1.6); return { s, v, lv: v > 36 && a.aces + b.aces > 3 ? 7 : v > 32.5 && a.aces + b.aces > 2 ? 6 : v >= game4 ? (s > 1 ? 4 : 5) : Math.max(1, Math.min(s > 1 ? 3 : 4, tricks - 7)), worthy: v >= game4 ? (s > 1 ? 30 : 24) : s > 1 ? 10 + fit[s] : 6 + fit[s] }; });
    const nt = hcp + (a.long + b.long) * 0.5 + off; list.push({ s: 4, v: nt, lv: nt > 36 ? 7 : nt > 32.5 ? 6 : nt >= 24.5 && open < 2 ? 3 : nt >= 22.5 ? 2 : 1, worthy: nt >= 24.5 && open < 1 ? 28 : nt >= 24.5 && open < 2 ? 22 : open ? 8 : 15 }); list.sort((x, y) => (y.lv > 5) - (x.lv > 5) || y.worthy - x.worthy);
    const id = say(list[0].lv, list[0].s); return legal.some((x) => x.id === id) ? id : legal[0].id;
  }

  /* ================================================================ */
  /* Reizen auf Stufe 4: jeden Ruf zu Ende denken                       */
  /* ================================================================ */
  /*
   * Aus der bisherigen Reizung entstehen gedachte Verteilungen. In jeder reizen alle nach dem System weiter, einmal nach jedem Ruf, der in Frage kommt.
   * Was der Kontrakt am Ende bringt, sagt eine Schätzung der Stiche aus allen vier Blättern (traits). Ihre Gewichte stammen aus einigen Tausend vom Löser ausgerechneten Blättern,
   * sie liegt im Schnitt weniger als einen Stich daneben und ist zehntausendmal schneller. Vom System weicht er nur ab, wenn es sich sichtlich lohnt, denn der Partner liest jeden Ruf nach dem System.
   */
  const NF = 53; const GEWICHT = { suit: [2.1, 1.58, 0.82, 0.27, 0.28, 0.07, 0.05, -0.13, 0.12, -0.16, -0.15, -0.02, -0.09, 0, 0, 0, 0, 0, 0, 0, 0, 2.06, 1.51, 0.94, 0.5, 0.24, -0.38, 0.2, -0.51, -0.03, -0.05, 0.17, 0.12, -0.4, -0.12, -0.43, 0, 0, 0, 0, -1.09, -1.03, -0.45, 0.45, 0.95, 1.25, 1.21, 0.8, 0.23, -0.01, -0.01, 0.02, 0.03], nt: [-3.06, 1.22, 1.56, 0.95, 0.46, 0.17, 0.08, -0.18, 0.3, -0.15, -0.04, 0.21, -0.13, -0.09, 1.22, -0.26, 0.01, -0.09, 0.02, -0.06, 0.11, 0, 0, 0, 0, 0, 0, 0.38, -0.3, -0.09, 0.04, 0, 0, 0, 0, 0, 0.04, -0.02, -0.21, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }; const TR = new Float64Array(64); const SPREAD = [0.85, 1.1];
  /** Merkmale von vier offenen Blättern. h: Alleinspieler auf Platz 0, t: Trumpf oder 4. */
  function traits(h, t, f) {
    f.fill(0); f[0] = 1; const min = Math.min; const max = Math.max; let k = 1; let on = 0; let off = 0; let kOn = 0; let kOff = 0; let quick = 0; let slow = 0; let run = 0; let theirs = 0; let stops = 0; const nt = t === 4; let lead = 0;
    const tA = nt ? 0 : pop[h[t]]; const tB = nt ? 0 : pop[h[8 + t]];
    for (let s = 0; s < 4; s++) {
      const a = h[s]; const l = h[4 + s]; const b = h[8 + s]; const r = h[12 + s]; const us = a | b; const them = l | r; const la = pop[a]; const lb = pop[b]; const n = max(la, lb); const tr = s === t; const at = tr ? 21 : 1;
      for (let j = 0; j < 5; j++) if (us >> (12 - j) & 1) f[at + j] += 1;                     // hohe Karten
      // sichere Stiche von oben, gedeckelt durch die Länge
      let x = us; let top = 0; for (let c = 12; c >= 0 && us >> c & 1; c--) top++; const q = min(top, n); quick += q; const need = max(pop[l], pop[r]); if (top >= need && n > need) run += n - min(n, max(q, need)); if (q >= need) run += 0; void x;
      let up = 0; for (let c = 12; c >= 0 && them >> c & 1; c--) up++; const ln = max(pop[l], pop[r]); if (nt) { theirs = max(theirs, up ? ln : 0); if (!up) stops++; lead = max(lead, ln - (top ? 1 : 0) - (hi[us & ~(us & (us - 1))] >= 0 ? 0 : 0)); }
      for (let c = 11; c >= 9; c--) if (them >> c & 1) {                                     // fehlende Figur: sitzt sie vor oder hinter unserer Gabel?
        const above = us & ~((2 << c) - 1); if (!above) { continue; } const under = c > 0 ? us >> (c - 1) & 1 : 0; const w = l >> c & 1 ? 1 : 3; const inB = pop[b & ~((1 << (c - 1)) - 1)] > pop[a & ~((1 << (c - 1)) - 1)]; const good = inB ? w === 1 : w === 3; const len = pop[w === 1 ? l : r]; if (c >= 10) { if (good) on += under ? 1 : 0.5; else off += under ? 1 : 0.5; } if (len < 3 && c >= 10) f[27] += len === 1 ? 1 : 0.5; }
      if (them >> 12 & 1 && us >> 11 & 1 && !tr) { const w = l >> 12 & 1 ? 1 : 3; const inB = b >> 11 & 1; const bare = pop[inB ? b : a] === 1; if (bare) f[28] += 1; else if (inB ? w === 1 : w === 3) kOn++; else kOff++; }
      if (us >> 11 & 1 && us >> 10 & 1) slow++; const tot = la + lb; f[29] += max(0, tot - 7) * (tr ? 0 : 1); if (!tr) { f[30] += max(0, n - 4); if (!nt) {
        const shortB = tB <= tA; const lens = shortB ? lb : la; const tt = min(tA, tB); f[31] += lens === 0 ? min(tt, 3) : lens === 1 ? min(tt, 2) : lens === 2 ? min(tt, 1) : 0; const o = shortB ? la : lb; f[32] += o === 0 ? 2 : o === 1 ? 1 : 0; const t1 = pop[h[4 + t]]; const t3 = pop[h[12 + t]]; if (pop[l] < 2 && t1) f[33] += 1; if (pop[r] < 2 && t3) f[33] += 1; if (!lens) f[34] += us >> 12 & 1 ? 1 : 0; const lose = min(min(la, lb), [3, 3, 2, 2, 1, 2, 1, 1, 0][0] - (us >> 12 & 1) - (us >> 11 & 1) - (us >> 10 & 1)); f[35] += max(0, lose); } }
      if (nt) { const loseN = max(la, lb); f[36] += min(loseN, 3 - 0); const holes = 3 - (us >> 12 & 1) - (us >> 11 & 1) - (us >> 10 & 1); f[37] += tot >= 8 ? max(0, n - holes) : 0; f[38] += tot >= 7 && holes <= 1 ? 1 : 0; }
    }
    void k; f[6] = on; f[7] = off; f[8] = kOn; f[9] = kOff; f[10] = quick; f[11] = run; f[12] = slow;
    if (nt) { f[13] = theirs; f[14] = stops; f[15] = lead; const hc = f[1] * 4 + f[2] * 3 + f[3] * 2 + f[4]; f[16] = max(0, hc - 20); f[17] = max(0, hc - 26); f[18] = max(0, 16 - hc); f[19] = min(quick, 9); f[20] = stops === 0 ? 1 : 0; }
    else { const n = tA + tB; f[40 + max(0, min(7, n - 4))] = 1; const need = max(pop[h[4 + t]], pop[h[12 + t]]); f[26] = need; f[48] = max(tA, tB); f[49] = f[35] >= 4 ? f[35] - 4 : 0; const hc = (f[1] + f[21]) * 4 + (f[2] + f[22]) * 3 + (f[3] + f[23]) * 2 + f[4] + f[24]; f[50] = max(0, hc - 26); f[51] = max(0, 16 - hc); f[52] = min(quick, 8); }
  }
  const ROT = new Int32Array(16); const NAMES = Array.from({ length: 52 }, (_, c) => nameOf(c));
  /** Geschätzte Stiche, wenn Sitz d mit Trumpf t spielt. */
  function foretell(hands, d, t) { for (let p = 0; p < 4; p++) for (let s = 0; s < 4; s++) ROT[p * 4 + s] = hands[((p + d) & 3) * 4 + s]; traits(ROT, t, TR); const g = t === 4 ? GEWICHT.nt : GEWICHT.suit; let v = 0; for (let i = 0; i < NF; i++) v += TR[i] * g[i]; return v < 0 ? 0 : v > 13 ? 13 : v; }
  const bell = (x) => { const a = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2); const e = 1 - ((((1.061405429 * a - 1.453152027) * a + 1.421413741) * a - 0.284496736) * a + 0.254829592) * a * Math.exp(-x * x / 2); return x < 0 ? (1 - e) / 2 : (1 + e) / 2; };
  /** Mittlere Punkte eines Kontrakts bei so vielen geschätzten Stichen, aus Sicht des Alleinspielers. Wer ohne Kontra weit daneben liegt, wäre meist kontriert worden. */
  const tables = new Map();
  function worthOf(game, c, vul, mean) {
    const key = `${c.level}${c.strain}${c.x}${vul ? 'g' : ''}`; let t = tables.get(key); if (!t) {
      const at = Array.from({ length: 14 }, (_, k) => { const r = game.count(c, k, vul); if (r.won) return r.points; const down = game.goalOf(c) - k; return -(c.x || down < 2 ? r.points : (r.points + game.count({ ...c, x: 1 }, k, vul).points) / 2); });
      const sd = SPREAD[c.strain === 4 ? 1 : 0]; t = Array.from({ length: 131 }, (_, i) => { const m = i / 10; let v = 0; let last = 0; for (let k = 0; k < 14; k++) { const p = k === 13 ? 1 : bell((k + 0.5 - m) / sd); v += (p - last) * at[k]; last = p; } return v; }); tables.set(key, t);
    } const i = Math.min(129, Math.floor(mean * 10)); const f = mean * 10 - i; return t[i] * (1 - f) + t[i + 1] * f;
  }
  const PROFI = { ms: 0, most: 3000 };   // Tests rechnen mit fester Zahl von Verteilungen statt nach der Uhr
  const BID = { edge: 15, tell: 18, sure: 2.2, trust: 0.25, least: 20 };
  /** So viele Punkte muss ein Ruf besser sein als der nach System. Wer dem Partner damit etwas Falsches erzählt, braucht umso mehr, am wenigsten noch bei Geboten, nach denen meist Schluss ist. */
  function strictness(game, reading, look, c) {
    if (c === 'P') return BID.edge; const m = game.meaning(reading.rules, c, reading.x); let lie = over(look.hcp, m.lo - 1, m.hi + 1) + (m.bal && !look.bal ? 1.5 : 0); for (let s = 0; s < 4; s++) lie += 1.5 * over(look.len[s], m.min[s], m.max[s]);
    const last = c === '3N' || (c[0] > '3' && c[0] < '8'); return BID.edge + lie * (last ? 4 : BID.tell) + (c === 'XX' ? 45 : c[0] < '8' ? [0, 0, 0, 0, 0, 20, 60, 200][+c[0]] : 0);
  }
  /** So hoch reizt in Gedanken niemand ins Blaue: Das System hat dort oben keine sinnvollen Regeln, und auf fremde Fehler setzt Stufe 4 nicht. */
  const calm = (c, list, foe) => (c[0] >= (foe ? '5' : '7') && c[0] < '8' && !list.some((x) => x === '4N') ? 'P' : c);
  function auction(state, seat, game, rng, legal, ms) {
    const { calls, dealer, opt } = state; const stop = performance.now() + (PROFI.ms || ms); const seen = new Map(); const read = (list) => { const key = list.join(); let r = seen.get(key); if (!r) { r = game.read({ calls: list, dealer, opt }); seen.set(key, r); } return r; };
    const own = game.pick(read(calls), state.hands[seat]); const ids = new Set(legal.map((a) => a.id.slice(4))); if (!ids.has(own)) return own; const top = calls.filter(game.isBid).at(-1); const base = top ? game.bid(top) : null; const cand = new Set([own, 'P', 'X', 'XX']);
    const now0 = read(calls); const { P } = now0.x; const look = game.look(state.hands[seat]); const strong = look.pts + Math.min(P.hi, P.lo + 8);   // nur, was zu dem passt, was der Partner gezeigt hat
    for (let t = 0; t < 5; t++) { if (t < 4 && look.len[t] < 5 && look.len[t] + P.min[t] < 7) continue; const low = !base ? 1 : base.strain < t ? base.level : base.level + 1; for (const l of [low, low + 1, t === 4 ? 3 : t > 1 ? 4 : 5, 6]) if (l >= low && l < (strong > 29 ? 7 : 6)) cand.add(`${l}${'CDHSN'[t]}`); }
    let arms = [...cand].filter((c) => ids.has(c)).map((c) => ({ c, sum: 0, got: [] })); if (arms.length < 2) return own; const mine = arms[0]; const every = arms;
    const w = world(state, seat, game, true); stir(w, rng, 800); const past = calls.map((c, i) => ({ c, p: (dealer + i) & 3, r: read(calls.slice(0, i)) })).filter((x) => x.p !== seat);
    const names = (p) => { const out = []; for (let s = 0; s < 4; s++) for (let x = w.hands[p * 4 + s]; x; x &= x - 1) out.push(NAMES[s * 13 + 31 - Math.clz32(x & -x)]); return out; };
    let n = 0; for (; n < PROFI.most && arms.length > 1; n++) {
      if (performance.now() > stop) break; let hands;
      for (let k = 0; k < 5; k++) { stir(w, rng, 60); hands = [0, 1, 2, 3].map((p) => (p === seat ? state.hands[seat] : names(p))); let odd = 0; for (const x of past) if (game.pick(x.r, hands[x.p]) !== x.c) odd++; if (!odd || rng() < BID.trust ** odd) break; }   // Hätte er mit diesem Blatt wirklich so gerufen?
      const done = new Map(); const score = (c, x = c.x) => { const key = `${c.level}${c.strain}${c.seat}${x}`; let v = done.get(key); if (v === undefined) { v = worthOf(game, x === c.x ? c : { ...c, x }, state.vul[c.seat & 1], foretell(w.hands, c.seat, c.strain)) * ((c.seat & 1) === (seat & 1) ? 1 : -1); done.set(key, v); } return v; };
      /* Was bringt der Kontrakt am Ende? Haben die Gegner uns überboten, hätten sie auch passen oder kontrieren können. Darum zählt halb, was unser letztes Gebot gebracht hätte: Bluffs, die nur gegen fremde Fehler gewinnen, lohnen sich so nicht. */
      const settle = (list) => {
        const c = game.settled(list, dealer); if (!c) return 0; const v = score(c); if ((c.seat & 1) === (seat & 1)) return v; let at = -1; for (let i = list.length - 1; i >= calls.length; i--) if (game.isBid(list[i]) && ((dealer + i - seat) & 1) === 0) { at = i; break; } if (at < 0) return v;
        const ours = game.settled([...list.slice(0, at + 1), 'P', 'P', 'P'], dealer); const w2 = opt.kontra ? Math.min(score(ours), score(ours, 1)) : score(ours); return v > w2 ? (v + w2) / 2 : v;
      };
      for (const a of arms) {
        if (n < BID.least && performance.now() > stop) return calm(own, calls, false); const list = [...calls, a.c]; while (list.length < 40 && (list.length < 4 || list.at(-1) !== 'P' || list.at(-2) !== 'P' || list.at(-3) !== 'P')) list.push(calm(game.pick(read(list), hands[(dealer + list.length) & 3]), list, (list.length + dealer - seat) & 1));
        const v = settle(list); a.sum += v; a.got.push(v);
      }
      if ((n & 7) === 7 && n > 14) { const lead = arms.reduce((a, b) => (b.sum > a.sum ? b : a)); arms = arms.filter((a) => a === lead || a === mine || gap(lead, a) < 2.5); if (arms.length === 2 && arms[1 - arms.indexOf(lead)] === mine && gap(lead, mine) > 4 && n > 60) { n++; break; } }
    }
    const lead = arms.reduce((a, b) => (b.sum > a.sum ? b : a)); const m = (lead.sum - mine.sum) / Math.max(1, n); void every; bids.n = n; bids.list = every.map((a) => [a.c, a.got.length, Math.round(a.sum / Math.max(1, a.got.length))]); return lead !== mine && n >= BID.least && m > strictness(game, now0, look, lead.c) && gap(lead, mine) > BID.sure ? lead.c : calm(own, calls, false);
  }
  /** Abstand zweier Möglichkeiten in Standardfehlern, in denselben Verteilungen gemessen. */
  function gap(a, b) { const n = Math.min(a.got.length, b.got.length); let m = 0; for (let i = 0; i < n; i++) m += a.got[i] - b.got[i]; m /= n; let v = 0; for (let i = 0; i < n; i++) v += (a.got[i] - b.got[i] - m) ** 2; return v ? m / Math.sqrt(v / (n - 1) / n) : m ? 99 : 0; }
  const bids = { n: 0, list: [] };

  return {
    stats,
    /** Nur für Tests und Messungen. */
    _lab: { PROFI, BID, bids, GEWICHT, SPREAD, auction, foretell, traits, worthOf, world, stir, load, works, lead },
    top: 4,
    choose({ seat, level = 2, rng, legal, sample, game, ms = 1200 }) {
      if (legal.length === 1) return legal[0].id; const state = sample(); if (!state) return legal[0].id;
      if (state.phase === 'ansage') { if (level > 3) { const c = `ruf:${auction(state, seat, game, rng, legal, ms * 0.85)}`; if (legal.some((a) => a.id === c)) return c; } return call(state, seat, game, level, rng, legal); } if (state.phase === 'kontrakt') return choose(state, seat, game, level, rng, legal);
      if (state.frage) return 'ja'; const own = legal.filter((a) => a.card); if (!own.length) return legal[0].id; if (own.length === 1) return own[0].id; return playCard(state, seat, game, level, rng, own, ms);
    },
  };
};
