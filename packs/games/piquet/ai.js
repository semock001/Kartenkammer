/*
 * KI für Pikett. Stufe 1 folgt groben Faustregeln und irrt sich oft, Stufe 2 folgt guten Faustregeln.
 * Stufe 3 rechnet:
 *
 * Tauschen: Sie probiert alle Abwürfe in vielen gedachten Verteilungen von Talon und Gegnerblatt aus, zählt die Ansagen
 * genau und schätzt das Stichspiel mit einer Tabelle. Schlechte Abwürfe scheiden nach und nach aus.
 *
 * Stiche: Nach dem Tausch fehlen nur drei bis fünf Karten. Sie zählt alle Blätter auf, die der andere haben kann,
 * gewichtet sie nach dem, was er gesagt und wohl weggelegt hat, und rechnet jede Verteilung bis zum letzten Stich genau aus.
 *
 * Karten sind Zahlen: Farbe × 8 + Höhe (Sieben 0 bis Ass 7), eine Hand ist ein Bitmuster mit 32 Stellen.
 * Eine Farbe im Stichspiel ist ein „Muster“: eine führende 1, dann je Karte im Spiel ein Bit, 1 gehört A, 0 gehört B.
 * Weggelegte Karten kommen darin nicht vor, deshalb gleichen sich viele Lagen, und der Rechner kennt sie schon.
 */
export default (kit) => {
  const SUITS = 'CSHD'; const RANKS = '789TJQKA'; const num = (id) => SUITS.indexOf(id[0]) * 8 + RANKS.indexOf(id[1]); const name = (c) => `${SUITS[c >> 3]}${RANKS[c & 7]}.0`;
  const mask = (ids) => ids.reduce((x, id) => x | (1 << num(id)), 0); const by = (H, s) => (H >>> (s * 8)) & 255; const cards = (H) => { const out = []; for (let c = 0; c < 32; c++) if (H >>> c & 1) out.push(c); return out; };

  /* ---------------------------------------------------------- Tabellen */
  /*
   * Gelernt aus eigenen Simulationen: PLAY sagt, was ein Muster im Stichspiel wert ist (90 000 genau gerechnete Verteilungen),
   * KEEP, was eine behaltene Farbe wert ist (0 Vorhand, 1 Geber), SETS dasselbe für 0 bis 4 gleiche Karten je Rang ab der Zehn.
   */
  const read = (text, step, off) => Float64Array.from(text.match(/../g), (x) => (parseInt(x, 36) - off) * step);
  const PLAY = read('dwdwcncudic2f0d5ercgcgarggekexdqepcocmagcpbgcb9nhgerflf3ggf4f3f2eacjcob4cgb2b190cectcv9pd8b1b490i9fufpdlgye4e2g8i7gpgqg8gugeg5g9etcec9b9cgb5ay9bcabbb39vb4a6ac71cde7e6b0e8b3b681ekbvc2aecra8af8qjigjgie5gmeheqc5icfhfmcufscqcqhcjngigmhlh0hhh9hgiahahdhbhbh2h6hxgdcccgbcctazb19xcmb2b49yb39s9v6ucrb2b1blb8bhb384b9bjbb8eba8n8j4zcgfefcclfkckce95fkcgcs96co999c69g7e3doa9dtagac9wegbkboa4bm9xa07yknhgheezhef3f8c0hefyfrcig4cxckb3joh6h0dshbdrdpbrhge3e0bqdvbqbpjal3hwhqfai1f3fbi0idfmfshzfphzhziuk4i4i9hpi2hsi2ipi4hphsivhhj4i7k0l2dhczbtdibobyajdtc0bdawbwbwas7qddbfc1bcblbfbm8fb6aaa1939w8o8k41d8bfb3dabscgc09gbccpcm9wc49u9g63bbbyd59mcual9n5zcka8am77ac79762ccrgzgndcgydkegaagye5dda7dgaeag6qgoeedyb0ekb4b06vewapb48kas7u8c4rhffqfbbcf9bxca8jfqc6cq9vck9s8ua1gkcycobcdjb2bc9tdfb6b79ebl9r8q6jlsihhsfjicgifvcziufqfhd7f0d8d49lighkhbdkh1e9dga8hjdpdtapedaqasa9keioi9eyi5fdf3bhj5fnfabdficabsawj2fqfhd8fyczcwauftcxd9ascyasask8miixitg7iwg8fvdujtgugcdugmdme5jajsh3gpe1h4eaeej5hbe2e6ixe3ieiykxlbibhwiohziji9j6ifhyhtifhvi6i4kkjzjgi2i1ifiuiskbiej3hok6iakhkfkp', 0.01, 500); const BASE = 0.84;
  const KEEP = [read('5k44452r452r2w1u543k3o2i3u2p3e3t5e3v3z2m442x3e3i543r4e48524s6x9m604m4n3g4q3l3w3i5s4l4y485e4u616u674z5a4i5q555y697n7183869w9vdlei6i595a435d474f436c555d525q5a60776r5k5p59645o626x7g707h898u98agda7i6i6m686x6k6u7j8e828d8o9j9paibt9e949e9pakapb7cddodyeffhiciojtk97d5x5y4s604z56506z5w645u6c66708i7c6b6h626o6c6z83847u8h9a959zbqeu86757a6q7f707j878s8g8v959b9lauch9a909c9n9ta4b8ccclcwe1f0f4glj5jf8a7i7o7j7s7v839092999iad9zanbcdg9k9o9xana7axbgd5codgdvf3eog7h8ijaub0b8bvbic7cie8dweof0fyfdgfgyirezfwg4hbgghniajumtnentmzp8oppfbu', 0.1, 200), read('5k4c4b2t4b2u2u1f523f3h1x3j1y2d2e543j3k203m212c1n4b2n33273d2k4l755o4a4a2z4a2z3325503n3r2l3z2s3u4l553s3v2j452u3f3s5g474y4x6j669maw6g5k5j3s5i3s3u30664h4k3b4n3g404u6c4p4q3g4u3m3s3v5q4j4u4n5p5n759p705g5g465i4b4i4k6f5a5i50645i687l745y635l6p686o7b998o9596cwc7edea7y67664l674m4p3n6y5c5g4b5j4h4x5w735m5m4g5p4i4w546k5j5v5w6g6c81at7z6b6d556e585i5979646d606q6k7a8l7f6d6k656w6j7a7r8s8i989fa7ame5eb8d6x6w5y6y6067667s6y736z79737n8k7x74776y7f787i7t8y8q959f9o9ubfcr90858a7x8f858e8ka09oa09tafadbcc0auakasaob6b5btcdgafqg9fhhsgrhqah', 0.1, 200)];
  const SETS = [[0.0, -2.7, -4.7, -3.0, 7.7, 0.0, -3.4, -6.0, -4.4, 7.2, 0.0, -4.8, -8.6, -7.2, 6.5, 0.0, -5.0, -8.2, -5.5, 11.2, 0.0, -4.6, -5.8, -1.8, 13.7], [0.0, -2.3, -4.3, -4.0, 6.6, 0.0, -2.5, -4.5, -3.9, 6.4, 0.0, -4.1, -7.6, -7.5, 6.3, 0.0, -5.6, -10.1, -8.9, 7.6, 0.0, -6.4, -10.7, -6.3, 8.2]];

  const COUNT = new Uint8Array(256); const EYES = new Uint8Array(256); const RUNS = new Uint8Array(256); const RUN = new Uint8Array(256);      // je Farbe: Karten, Augen, Punkte aller Folgen, beste Folge
  for (let b = 1; b < 256; b++) {
    for (let h = 0; h < 8; h++) if (b >> h & 1) { COUNT[b] += 1; EYES[b] += [7, 8, 9, 10, 10, 10, 10, 11][h]; }
    for (let t = 7; t >= 2; t--) { if (!(b >> t & 1) || b >> (t + 1) & 1) continue; let n = 1; while (n <= t && b >> (t - n) & 1) n++; if (n > 2) { RUNS[b] += n < 5 ? n : n + 10; RUN[b] = Math.max(RUN[b], n * 10 + t); } }
  }
  /** Muster einer Farbe aus den Karten von A und B. */
  const pattern = (a, b) => { let p = 1; for (let h = 7; h >= 0; h--) if (a >> h & 1) p = p * 2 + 1; else if (b >> h & 1) p *= 2; return p; };
  let PAT = null; const patterns = () => { PAT = new Uint16Array(65536); for (let a = 0; a < 256; a++) for (let b = 0; b < 256; b++) if (!(a & b)) PAT[a << 8 | b] = pattern(a, b); };
  const same = (H, h) => ((H >>> h) & 1) + ((H >>> (h + 8)) & 1) + ((H >>> (h + 16)) & 1) + ((H >>> (h + 24)) & 1);

  /* ---------------------------------------------------------- Ansagen */
  let R = null;                                                    // Regeln der laufenden Frage, dazu trump (Farbe oder -1)
  const pointKey = (H) => { let m = 0; for (let s = 0; s < 4; s++) { const b = by(H, s); const k = COUNT[b] * 100 + EYES[b]; if (k > m) m = k; } return m; };
  const pointWorth = (k) => (R.tenth ? Math.floor((k % 100 + 5) / 10) : (k / 100) | 0);
  const runKey = (H) => Math.max(RUN[H & 255], RUN[H >>> 8 & 255], RUN[H >>> 16 & 255], RUN[H >>> 24]);
  const runWorth = (H) => RUNS[H & 255] + RUNS[H >>> 8 & 255] + RUNS[H >>> 16 & 255] + RUNS[H >>> 24];
  const setKey = (H) => { for (let n = 4; n > 2; n--) for (let h = 7; h > 2; h--) if (same(H, h) === n) return n * 10 + h; return 0; };
  const setWorth = (H) => { let v = 0; for (let h = 3; h < 8; h++) { const n = same(H, h); v += n === 4 ? 14 : n === 3 ? 3 : 0; } return v; };
  /** Ansagen beider Seiten: Unterschied für Vorhand mit Repique. need: so viele Ausspiele fehlen ihr noch bis zur Pique, 0 heißt keine Aussicht. */
  let need = 0;
  function declare(E, Y, e0, y0) {
    let e = e0; let y = y0; let extra = 0; const big = R.boni !== 'ohne'; const check = () => { if (big && !extra) { if (e >= 30 && !y) extra = 60; else if (y >= 30 && !e) extra = -60; } };
    const a = pointKey(E); const b = pointKey(Y); if (a > b) e += pointWorth(a); else if (b > a) y += pointWorth(b); check();
    const c = runKey(E); const d = runKey(Y); if (c > d) e += runWorth(E); else if (d > c) y += runWorth(Y); check(); const f = setKey(E); const g = setKey(Y); if (f > g) e += setWorth(E); else if (g > f) y += setWorth(Y); check();
    need = R.boni === 'beide' && !extra && !y && e < 30 && e > 17 ? 30 - e : 0; return e - y + extra;
  }
  /** Geschätztes Stichspiel, wenn Vorhand ausspielt: erst eine Kennzahl aus der Tabelle, dann die Kennlinie mit Mehrheit und Kapott. */
  function race(E, Y) {
    let x = BASE; for (let s = 0; s < 4; s++) x += PLAY[PAT[by(E, s) << 8 | by(Y, s)]]; if (R.trump >= 0) x += 0.55 * (COUNT[by(E, R.trump)] - COUNT[by(Y, R.trump)]);
    const a = x < 0 ? -x : x; const v = a + 11 * Math.tanh(a) + 30 / (1 + Math.exp((7 - a) / 0.8)); return 1.08 * (x < 0 ? -v : v);
  }
  function worth(E, Y, e0, y0) { const v = declare(E, Y, e0, y0); const n = need; const r = race(E, Y); return v + r + (n ? 30 / (1 + Math.exp((n * 1.2 + 6 - r) / 3)) : 0); }

  /* ---------------------------------------------------------- Tauschen */
  const kept = (H, who) => { const F = KEEP[who]; const S = SETS[who]; let v = F[H & 255] + F[H >>> 8 & 255] + F[H >>> 16 & 255] + F[H >>> 24]; for (let h = 3; h < 8; h++) v += S[(h - 3) * 5 + same(H, h)]; if (R.trump >= 0) v += 2.5 * COUNT[by(H, R.trump)]; return v; };
  /** Alle Möglichkeiten, genau k Karten wegzulegen, als Bitmuster. */
  function subsets(H, k) { const c = cards(H); const out = []; const go = (from, left, m) => { if (!left) { out.push(m); return; } for (let i = from; i <= c.length - left; i++) go(i + 1, left - 1, m | (1 << c[i])); }; go(0, k, 0); return out; }
  function away(H, k, who) { let best = 0; let top = -1e9; for (const m of subsets(H, k)) { const v = kept(H & ~m, who); if (v > top) { top = v; best = m; } } return best; }

  /** Probiert alle Abwürfe aus. In jeder Runde kommen neue Verteilungen dazu, und die schlechtere Hälfte scheidet aus. */
  function swap(state, seat, rng, ms, game, deep = false) {
    const E = game.elder(state); const first = seat === E; const o = 1 - seat; const own = mask(state.hands[seat]); const fixed = state.karte ? num(state.karte) : -1; const pool = []; for (let c = 0; c < 32; c++) if (!(own >>> c & 1) && c !== fixed) pool.push(c);
    const left = state.talon.length; const most = first ? 5 : left; const low = first || state.rules.geber ? 1 : 0; const took = state.tausch[o] || 0; const who = first ? 0 : 1; const e0 = state.stand[E]; const y0 = state.stand[1 - E];
    let list = []; for (let k = most; k >= low; k--) { const of = subsets(own, k).map((m) => ({ m, k, v: kept(own & ~m, who), sum: 0, n: 0 })).sort((a, b) => b.v - a.v); list.push(...of.slice(0, k === most ? 90 : k === most - 1 ? 24 : 8)); }
    const stop = performance.now() + ms; let batch = deep ? 40 : 24; let final = list.length < 7; const done = () => performance.now() > stop;                // feste Zahl von Runden, die Uhr ist nur die Notbremse
    while (list.length > 1 && !done()) {
      let n = 0; for (; n < batch && !done(); n++) {
        for (let i = pool.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
        let hand = 0; for (let i = 0; i < 12; i++) hand |= 1 << pool[i]; const talon = pool.slice(12, 20); if (fixed >= 0) talon.splice(first ? 7 : left - 1, 0, fixed);
        if (first) { const mine = []; const his = []; for (const x of list) { const { k } = x; if (mine[k] === undefined) { let d = 0; for (let i = 0; i < k; i++) d |= 1 << talon[i]; mine[k] = d; const r = 8 - k; const u = away(hand, r, 1); let y = hand & ~u; for (let i = k; i < 8; i++) y |= 1 << talon[i]; his[k] = y; } x.sum += worth((own & ~x.m) | mine[k], his[k], e0, y0); } } else {
          const drawn = talon.slice(left, left + took); const u = took ? away(hand, took, 0) : 0; let e = hand & ~u; for (const c of drawn) e |= 1 << c;
          for (const x of list) { let d = 0; for (let i = 0; i < x.k; i++) d |= 1 << talon[i]; x.sum -= worth(e, (own & ~x.m) | d, e0, y0); }
        }
      }
      for (const x of list) x.n += n; if (!n) break; list.sort((a, b) => b.sum / b.n - a.sum / a.n); if (final && !deep) break;
      if (!deep) { list.length = Math.ceil(list.length / 2); final = list.length < 7; batch = final ? 700 : Math.min(400, batch * 2); continue; }
      // Stufe 4: so viele Verteilungen, wie die Zeit hergibt. Wer deutlich zurückliegt, scheidet aus
      const top = list[0]; const gap = 28 / Math.sqrt(top.n); list = list.filter((x, i) => !i || top.sum / top.n - x.sum / x.n < Math.max(0.12, gap)); batch = Math.min(400, batch * 2); if (top.n > 12000) break;
    }
    return cards(list[0].m).map(name);
  }
  /** Faustregel ohne Stichproben: lange Farbe, hohe Karten, Folgen und gleiche behalten. */
  function simple(H, k) {
    const LONG = [0, 0, 0.4, 1.4, 3.6, 6.5, 9.5, 12, 15]; const value = (X) => { let v = 0; for (let s = 0; s < 4; s++) { const b = by(X, s); const n = COUNT[b]; v += LONG[n] + RUNS[b] * 0.75 + (b >> 7 & 1) * 3.2 + (b >> 6 & 1) * (b >> 7 ? 2.6 : n > 1 ? 1.5 : 0.5) + (b >> 5 & 1) * ((b & 192) === 192 ? 2.4 : n > 2 ? 1 : 0.3); } for (let h = 3; h < 8; h++) v += [0, 0, 0.8, 4.5, 14][same(X, h)]; return v; };
    let best = 0; let top = -1e9; for (const m of subsets(H, k)) { const v = value(H & ~m); if (v > top) { top = v; best = m; } } return cards(best).map(name);
  }
  function novice(H, k, rng) { return cards(H).map((c) => ({ c, v: (c & 7) + COUNT[by(H, c >> 3)] * 0.8 + (same(H, c & 7) > 2 && (c & 7) > 2 ? 4 : 0) + rng() * 4 })).sort((a, b) => a.v - b.v).slice(0, k).map((x) => name(x.c)); }

  /* ---------------------------------------------------------- Stiche genau rechnen */
  const LEN = new Uint8Array(512); const HAS = [new Uint8Array(512), new Uint8Array(512)]; const GROUP = [[], []]; const DROP = new Uint16Array(4096);   // Länge, Karten je Seite, unterschiedliche Karten je Seite, Muster ohne Karte i
  for (let p = 1; p < 512; p++) {
    LEN[p] = 31 - Math.clz32(p); for (let i = 0; i < LEN[p]; i++) { HAS[p >> i & 1 ? 0 : 1][p] += 1; DROP[p * 8 + i] = ((p >> (i + 1)) << i) | (p & ((1 << i) - 1)); }
    for (const o of [0, 1]) { const g = []; for (let i = LEN[p] - 1; i >= 0; i--) if ((p >> i & 1) !== o && (i === LEN[p] - 1 || (p >> (i + 1) & 1) === o)) g.push(i); GROUP[o][p] = g; }
  }
  const SIZE = 1 << 17; let KEY = null; let LOW; let HIGH; const HAND = new Int32Array(64); const WAGE = { a: 1, b: 1, last: 1, pique: 0, elder: 0, trump: false };
  function fresh() { if (!KEY) { KEY = new Float64Array(SIZE); LOW = new Float32Array(SIZE); HIGH = new Float32Array(SIZE); } else KEY.fill(0); }
  /**
   * Bestes Ergebnis für A (Punkte von A minus Punkte von B), wenn beide alles sehen. p0 bis p3 sind die Muster, bei Trumpf ist p0 die Trumpffarbe.
   * lead spielt aus, won sind die Stiche von A bisher, n die Karten je Hand. Wer nicht bedienen kann, wirft nur seine niedrigste Karte einer Farbe ab.
   */
  function solve(p0, p1, p2, p3, lead, won, n, alpha, beta) {
    if (!n) return won === 12 ? 40 * WAGE.a : won === 0 ? -40 * WAGE.b : won > 6 ? 10 * WAGE.a : won < 6 ? -10 * WAGE.b : 0;
    let a = p0; let b = p1; let c = p2; let d = p3; let t; if (!WAGE.trump) { if (a < b) { t = a; a = b; b = t; } if (c < d) { t = c; c = d; d = t; } if (a < c) { t = a; a = c; c = t; } if (b < d) { t = b; b = d; d = t; } if (b < c) { t = b; b = c; c = t; } } else { if (b < c) { t = b; b = c; c = t; } if (c < d) { t = c; c = d; d = t; } if (b < c) { t = b; b = c; c = t; } }
    const key = ((((a * 512 + b) * 512 + c) * 512 + d) * 2 + lead) * 16 + won; const at = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791) ^ Math.imul(d, 50331653) ^ Math.imul(lead * 16 + won, 2654435761)) >>> 15;
    if (KEY[at] === key) { const lo = LOW[at]; const hi = HIGH[at]; if (lo >= beta || lo === hi) return lo; if (hi <= alpha) return hi; if (lo > alpha) alpha = lo; if (hi < beta) beta = hi; }
    const from = alpha; const to = beta; const o = n * 4; HAND[o] = a; HAND[o + 1] = b; HAND[o + 2] = c; HAND[o + 3] = d; const max = lead === 0; const foe = 1 - lead; const sign = max ? WAGE.a : -WAGE.b; const other = max ? -WAGE.b : WAGE.a; const last = n === 1 ? WAGE.last : 0; let best = max ? -1e4 : 1e4;
    const all = 12 - n; const pq = WAGE.pique && lead === WAGE.elder && all + 1 === WAGE.pique && (lead ? all - won : won) === all ? 30 * sign : 0;             // mit diesem Ausspiel erreicht Vorhand 30, und der Geber hat noch nichts
    search: for (let pass = 0; pass < 2; pass++) for (let s = 0; s < 4; s++) {                                                                               // die höchste Karte jeder Farbe zuerst
      const p = HAND[o + s]; for (const i of GROUP[lead][p]) {
        if ((i === LEN[p] - 1) !== !pass) continue; let v = max ? 1e4 : -1e4; let lo = alpha; let hi = beta; const base = sign + pq;
        if (HAS[foe][p]) { const g = GROUP[foe][p]; for (let k = g.length - 1; k >= 0; k--) { const j = g[k]; const q = j > i ? DROP[DROP[p * 8 + j] * 8 + i] : DROP[DROP[p * 8 + i] * 8 + j]; const x = base + (j > i ? other * (1 + last) : sign * last); const w = j > i ? foe : lead; const r = x + solve(s === 0 ? q : a, s === 1 ? q : b, s === 2 ? q : c, s === 3 ? q : d, w, won + (w ? 0 : 1), n - 1, lo - x, hi - x); if (max) { if (r < v) v = r; if (v < hi) hi = v; } else { if (r > v) v = r; if (v > lo) lo = v; } if (lo >= hi) break; } } else {
          const q = DROP[p * 8 + i]; for (let u = 0; u < 4; u++) { if (u === s) continue; const pu = HAND[o + u]; const g = GROUP[foe][pu]; if (!g.length) continue; const ruff = WAGE.trump && u === 0; const z = DROP[pu * 8 + g[g.length - 1]]; const x = base + (ruff ? other * (1 + last) : sign * last); const w = ruff ? foe : lead; const r = x + solve(s === 0 ? q : u === 0 ? z : a, s === 1 ? q : u === 1 ? z : b, s === 2 ? q : u === 2 ? z : c, s === 3 ? q : u === 3 ? z : d, w, won + (w ? 0 : 1), n - 1, lo - x, hi - x); if (max) { if (r < v) v = r; if (v < hi) hi = v; } else { if (r > v) v = r; if (v > lo) lo = v; } if (lo >= hi) break; }
        }
        if (max) { if (v > best) best = v; if (best > alpha) alpha = best; } else { if (v < best) best = v; if (best < beta) beta = best; } if (alpha >= beta) break search;
      }
    }
    if (KEY[at] !== key) { KEY[at] = key; LOW[at] = -1e4; HIGH[at] = 1e4; } if (best <= from) HIGH[at] = Math.min(HIGH[at], best); else if (best >= to) LOW[at] = Math.max(LOW[at], best); else { LOW[at] = best; HIGH[at] = best; } return best;
  }

  /* ---------------------------------------------------------- Was kann der andere haben? */
  /** Alles, was der Sitz weiß: eigene Karten, sichere Karten des anderen, mögliche Karten und wie viele davon er hat. */
  function world(state, me) {
    const o = 1 - me; const own = mask(state.hands[me]); const sure = mask(state.hands[o].filter((c) => state.bekannt[o].includes(c))); const seen = (c) => c === state.karte || state.gesehen[me].includes(c);
    const pool = mask([...state.hands[o], ...state.weg[o], ...state.talon.filter((c) => !seen(c))]) & ~sure; let may = 0; for (const c of cards(pool)) if (!state.voids[o][SUITS[c >> 3]]) may |= 1 << c;
    return { me, o, own, sure, pool, may, need: state.hands[o].length - cards(sure).length, played: mask(state.gespielt[o]), n: state.hands[me].length };
  }
  /** Passt ein ganzes Blatt zu dem, was der andere gesagt hat? Jeder Widerspruch macht es unwahrscheinlich, ausgeschlossen ist er nicht. */
  function fits(state, w, game) {
    const E = game.elder(state); const isE = w.o === E; const { wort } = state; const none = (art) => (isE ? art !== 'punkt' : state.fertig && !state.posten.some((x) => x.seat === w.o && x.art === art)); const { punkt, folge, satz } = wort; const high = (r) => RANKS.indexOf(r);
    const pointOf = (e) => (e.augen != null ? [e.n * 100 + e.augen, e.n * 100 + e.augen] : [e.n * 100, e.n * 100 + 99]); const runOf = (e) => (e.top != null ? [e.n * 10 + e.top, e.n * 10 + e.top] : [e.n * 10, e.n * 10 + 9]); const setOf = (e) => [e.n * 10 + high(e.r), e.n * 10 + high(e.r)];
    const rule = (art, x, range) => { if (x.antwort === 'keine') return none(art) ? (k) => k === 0 : null; if (!x.e) return null; const [lo, hi] = range(x.e); if (isE) return (k) => k >= lo && k <= hi; if (x.antwort === 'gut') return x.frage ? (k) => k < lo && k >= lo - (lo % (art === 'punkt' ? 100 : 10)) : (k) => k < lo; if (x.antwort === 'nicht') return (k) => k > hi; if (x.antwort === 'gleich') return (k) => k === lo; return null; };
    const a = rule('punkt', punkt, pointOf); const b = rule('folge', folge, runOf); const c = rule('satz', satz, setOf); const count = (art) => state.posten.filter((x) => x.seat === w.o && x.art === art).length;
    const shownRuns = state.fertig || isE ? count('folge') : 0; const manyRuns = (H) => { let n = 0; for (let s = 0; s < 4; s++) if (RUN[by(H, s)]) n += 1; return n; };
    return (H) => { let f = 1; if (a && !a(pointKey(H))) f *= 0.04; if (b && !b(runKey(H))) f *= 0.04; if (c && !c(setKey(H))) f *= 0.04; if (shownRuns && manyRuns(H) > shownRuns) f *= 0.1; return f; };
  }
  /** Alle möglichen Blätter mit Gewicht. Was jemand kaum weggelegt hätte, ist weniger wahrscheinlich. */
  function layouts(state, w, game, bend = w.o === state.dealer ? 0.26 : 0.12) {
    const c = cards(w.may); const k = w.need; const out = []; const ok = fits(state, w, game); const who = w.o === game.elder(state) ? 0 : 1; const outside = w.pool & ~w.may; const n = c.length;
    const go = (from, left, m) => { if (!left) { const hand = w.may & ~m; const full = hand | w.sure | w.played; const lost = kept(full | m | outside, who) - kept(full, who); out.push({ hand: hand | w.sure, w: ok(full) * Math.exp(-bend * lost) }); return; } for (let i = from; i <= n - left; i++) go(i + 1, left - 1, m | (1 << c[i])); };
    go(0, Math.max(0, n - k), 0); let sum = 0; for (const x of out) sum += x.w; for (const x of out) x.w /= sum || 1; return out;
  }

  /** Punkte sind nicht immer gleich viel wert: In der letzten Runde kann ein sicherer Verlierer unter dem Rubikon nur noch die Rechnung kleiner halten. */
  function stakes(state, me, game) {
    const goal = game.target(state); if (!goal || state.nr < goal || state.nr === goal + 1 || !state.grenze) return [1, 1]; const f = game.factor(state); const at = [me, 1 - me].map((i) => state.sum[i] + f * state.stand[i]); const rest = f * (state.fertig ? 24 - state.stiche[0] - state.stiche[1] : 75);
    if (at[1] - at[0] < rest || at[0] >= state.grenze) return [1, 1]; return at[0] + rest >= state.grenze ? [2, 1] : [-1, 1];
  }

  function play(state, seat, legal, rng, ms, game) {
    const w = world(state, seat); const E = game.elder(state); const led = state.trick.length ? num(state.trick[0].card) : -1; const all = layouts(state, w, game); const { trump } = R; const order = trump >= 0 ? [trump, ...[0, 1, 2, 3].filter((s) => s !== trump)] : [0, 1, 2, 3]; const start = performance.now();
    const unseen = w.pool | w.sure | (led >= 0 ? 1 << led : 0); const moves = []; for (const c of legal.map((a) => num(a.card)).sort((a, b) => a - b)) { const twin = moves.find((m) => m.c >> 3 === c >> 3 && !(unseen & ((1 << c) - (1 << (m.c + 1))) & (255 << ((c >> 3) * 8)))); if (twin) twin.c = led < 0 ? c : twin.c; else moves.push({ c, sum: 0 }); }   // gleichwertige Karten nur einmal rechnen
    if (moves.length === 1) return name(moves[0].c);
    const [a, b] = stakes(state, seat, game); Object.assign(WAGE, { a, b, last: state.rules.letzter ? 1 : 0, trump: trump >= 0, elder: E === seat ? 0 : 1, pique: 0 }); const done = 12 - w.n; if (R.boni === 'beide' && !state.gross[E] && !state.stand[1 - E] && state.fertig) WAGE.pique = done + (led >= 0 ? 1 : 0) + 30 - state.stand[E];
    fresh(); const won = state.stiche[seat]; const last = w.n === 1 ? WAGE.last : 0; const pq = WAGE.pique && WAGE.elder === 0 && done + 1 === WAGE.pique && won === done ? 30 * a : 0;
    const value = (hand, c) => {
      const mine = w.own & ~(1 << c); const s = c >> 3; const next = (A, B, lead, x, tricks) => { const p = order.map((u) => PAT[by(A, u) << 8 | by(B, u)]); return x + solve(p[0], p[1], p[2], p[3], lead, tricks, w.n - 1, -1e4, 1e4); };
      if (led >= 0) { const win = s === led >> 3 ? c > led : s === trump; return next(mine, hand, win ? 0 : 1, win ? a * (1 + last) : -b * last, won + (win ? 1 : 0)); }
      let worst = 1e4; const follow = by(hand, s); const from = follow ? cards(hand & (255 << (s * 8))) : [0, 1, 2, 3].filter((u) => by(hand, u)).map((u) => cards(hand & (255 << (u * 8)))[0]);
      for (const d of from) { const lost = d >> 3 === s ? d > c : d >> 3 === trump; worst = Math.min(worst, next(mine, hand & ~(1 << d), lost ? 1 : 0, a + pq + (lost ? -b * (1 + last) : a * last), won + (lost ? 0 : 1))); } return worst;
    };
    const add = (x, weight) => { for (const m of moves) m.sum += weight * value(x.hand, m.c); };
    all.sort((x, y) => y.w - x.w); let covered = 0; let n = 0;
    if (all.length <= 24) for (const x of all) { if (x.w < 0.002 && n > 3) break; add(x, x.w); n += 1; if (n > 3 && performance.now() - start > ms) break; } else {
      // zu viele für alle: der Wahrscheinlichkeit nach ziehen, schon Gerechnetes zählt einfach mehrfach
      const line = []; for (const x of all) { covered += x.w; line.push(covered); } const known = new Map(); for (; n < 900; n++) { const r = rng() * covered; let lo = 0; let hi = line.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (line[mid] < r) lo = mid + 1; else hi = mid; } let v = known.get(lo); if (!v) { if (n > 3 && performance.now() - start > ms) break; v = moves.map((m) => value(all[lo].hand, m.c)); known.set(lo, v); } moves.forEach((m, i) => { m.sum += v[i]; }); }
    }
    let best = moves[0]; for (const m of moves) if (m.sum > best.sum + 1e-6) best = m; return name(best.c);
  }

  /* ---------------------------------------------------------- Faustregeln für Stufe 1 und 2 */
  function habit(state, seat, legal, level, rng) {
    const w = world(state, seat); const rest = w.pool | w.sure; const list = legal.map((a) => num(a.card)); const led = state.trick.length ? num(state.trick[0].card) : -1; const above = (c) => COUNT[by(rest, c >> 3) >> ((c & 7) + 1)]; const long = (c) => COUNT[by(w.own, c >> 3)]; const pick = (score) => { let best = list[0]; let top = -1e9; for (const c of list) { const v = score(c); if (v > top) { top = v; best = c; } } return name(best); };
    if (level === 1 && rng() < 0.25) return name(rng.pick(list)); const noise = level === 1 ? 4 : 0;
    if (led < 0) return level === 1 ? pick((c) => (c & 7) + rng() * noise) : pick((c) => (above(c) ? 0 : 20) + long(c) * 2 + (above(c) ? (long(c) > 3 ? (c & 7) * 0.3 : -(c & 7) * 0.3 - (above(c) === 1 ? 2 : 0)) : 0) + (R.trump >= 0 && c >> 3 === R.trump ? 3 : 0));
    const wins = (c) => (c >> 3 === led >> 3 ? c > led : c >> 3 === R.trump); if (list.some(wins)) return pick((c) => (wins(c) ? 50 : 0) - (c & 7) + rng() * noise);
    // Abwerfen: klein, und Könige und Damen nicht blank machen
    return pick((c) => { const b = by(w.own, c >> 3); const r = rest & (255 << ((c >> 3) * 8)) ? 0 : 5; const guard = (b >> 6 & 1 && !(b >> 7) && COUNT[b] === 2) || (b >> 5 & 1 && !(b >> 6) && COUNT[b] <= 3); return -(c & 7) * 1.5 - (level > 1 ? r + (guard ? 6 : 0) + (long(c) > 4 ? 2 : 0) : 0) + rng() * noise; });
  }

  let memo = null;   // der einmal beschlossene Tausch, bis er bestätigt ist
  return {
    solve, layouts, world, kept, setRules, subsets, WAGE, fresh, race: (E, Y) => race(E, Y), ready: patterns,

    top: 4,
    choose({ seat, level = 2, rng, legal, sample, game, ms = 400 }) {
      const state = sample(); setRules(state); if (!PAT) patterns(); const has = (id) => legal.some((a) => a.id === id);
      if (state.phase === 'blanche') return 'blanche';
      if (state.phase === 'melden') {
        // Verschweigen lohnt sich nur, wenn eigene Punkte die Rechnung erhöhen: letzte Runde, sicher verloren, unter dem Rubikon
        const mute = level > 2 && stakes(state, seat, game)[0] < 0; if (!mute) return 'ansagen'; if (has('verschweigen')) return 'verschweigen'; return legal.find((a) => a.selected)?.id || 'ansagen';
      }
      if (state.phase === 'tauschen') {
        const key = `${seat}|${level}|${state.hands[seat].join()}|${state.talon.length}`; const dice = kit.makeRng([...key].reduce((x, c) => (x * 31 + c.charCodeAt(0)) >>> 0, 7));   // jeder Tipp wird neu gefragt: gleiche Lage, gleiche Wahl
        if (memo?.key !== key) { const H = mask(state.hands[seat]); const max = Math.min(5, state.talon.length); memo = { key, want: level > 3 ? swap(state, seat, dice, ms * 0.9, game, true) : level > 2 ? swap(state, seat, dice, 100, game) : level === 2 ? simple(H, max) : novice(H, Math.min(max, 2 + dice.int(3)), dice) }; }
        const wrong = state.wahl.find((c) => !memo.want.includes(c)); if (wrong) return `wahl:${wrong}`; const more = memo.want.find((c) => !state.wahl.includes(c)); return more ? `wahl:${more}` : 'tauschen';
      }
      const plays = legal.filter((a) => a.card); if (plays.length === 1) return plays[0].id; return `play:${level > 2 ? play(state, seat, plays, rng, level > 3 ? ms * 0.9 : 90, game) : habit(state, seat, plays, level, rng)}`;
    },
  };
  function setRules(state) { R = { tenth: state.rules.punkt === 'augen', boni: state.rules.boni, trump: state.trumpf ? SUITS.indexOf(state.trumpf) : -1 }; }
};
