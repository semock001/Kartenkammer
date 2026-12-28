/*
 * KI für Jass (Schieber, Coiffeur, Differenzler, Sidi Barrani).
 *
 *  1. Rechenkern auf Zahlen: Eine Hand sind vier Bitmuster, je Farbe eines. Im Trumpf stehen die Karten nach
 *     Trumpfstärke, sonst von der Sechs bis zum Ass. Eine Runde zu Ende zu spielen dauert Mikrosekunden.
 *  2. Faustregeln (judge): Hält der Stich? Gehört er dem Partner? Was wäre die Karte später noch wert?
 *     Jeder weiß dabei nur, was er am echten Tisch auch wüsste.
 *  3. Blattwert (rate): was ein Blatt in jedem Spiel ungefähr bringt. Danach wählt und schiebt Stufe 2, und
 *     Stufe 3 schließt aus Wahl, Schieben und Geboten der anderen auf deren Karten.
 *  4. Suche (search): viele gedachte Verteilungen, darin geht ein Baum den bisher besten Zügen nach.
 *
 * Alles Wissen stammt aus sample(). Dort ist Verborgenes neu gemischt.
 */
export default (kit) => {
  const SUITS = 'CSHD'; const PLAIN = '6789TJQKA'; const TRUMPS = '678TQKA9J'; const BUUR = 1 << 8;
  const count = (x) => { x -= (x >> 1) & 0x55555555; x = (x & 0x33333333) + ((x >> 2) & 0x33333333); return (((x + (x >> 4)) & 0x0f0f0f0f) * 0x01010101) >> 24; };
  const BITS = Uint8Array.from({ length: 512 }, (_, x) => count(x));
  const low = (x) => 31 - Math.clz32(x & -x); const high = (x) => 31 - Math.clz32(x);
  const over = (k) => ~((2 << k) - 1) & 511; const under = (k) => (1 << k) - 1;
  /** Chance, dass ein bestimmter von drei Mitspielern keine von n fehlenden Karten hat. */
  const NONE = Float64Array.from({ length: 40 }, (_, n) => (2 / 3) ** n);

  /* ---------------------------------------------------------------- Spiel, das gerade gerechnet wird */
  let T = -1; let RULE = 0; let KIND = 'paar'; let DECL = 0; let TARGET = 0;
  const DOWN = new Uint8Array(9); const V = new Uint8Array(36); const EXTRA = [100, 100]; const NEED = [1e9, 1e9];
  const num = (card) => SUITS.indexOf(card[0]) * 9 + (SUITS.indexOf(card[0]) === T ? TRUMPS : PLAIN).indexOf(card[1]);
  const cardOf = (c) => { const s = (c / 9) | 0; return `${SUITS[s]}${(s === T ? TRUMPS : PLAIN)[c % 9]}.0`; };

  /** Stellt Trumpf, Richtung und Kartenwerte ein. game: { type, seat, turn } wie in game.js. */
  function contract(state, game, rules) {
    T = SUITS.indexOf(game.type); if (game.type.length > 1) T = -1;
    for (let n = 0; n < 9; n++) DOWN[n] = T < 0 && rules.isDown(game, n) ? 1 : 0;
    for (let c = 0; c < 36; c++) V[c] = rules.eyes(cardOf(c), game, state.opt);
    RULE = { nurtrumpf: 0, not: 1, frei: 2 }[state.opt.untertrumpf]; DECL = game.seat === null ? 0 : game.seat % 2;
    KIND = { schieber: 'paar', coiffeur: 'feld', sidi: 'gebot', differenzler: 'allein' }[state.art];
    for (let t = 0; t < 2; t++) { EXTRA[t] = state.opt.kontermatch && t !== DECL ? 200 : state.opt.match; NEED[t] = 1e9; }
  }
  /** Wie viele Punkte fehlen jedem Team, bis es sich bedanken kann? (ohne Faktor, die Stiche dieser Runde zählen mit) */
  function targets(state, f, extra = [0, 0]) {
    if (state.art !== 'schieber' || !state.goal || state.opt.bedanken === 'ende') return;
    for (let t = 0; t < 2; t++) NEED[t] = Math.ceil((state.goal - state.base[t] - extra[t]) / f);
  }

  const fresh = () => ({ hand: new Int32Array(16), all: new Int32Array(4), got: new Int32Array(4), won: new Int32Array(4), guess: new Int32Array(4), val: new Float64Array(4), step: 1, turn: 0, led: -1, best: -1, suit: -1, holder: -1, top: -1, sum: 0, played: 0, count: 0, done: false });
  function copy(a, b) { b.hand.set(a.hand); b.all.set(a.all); b.got.set(a.got); b.won.set(a.won); b.guess.set(a.guess); b.step = a.step; b.turn = a.turn; b.led = a.led; b.best = a.best; b.suit = a.suit; b.holder = a.holder; b.top = a.top; b.sum = a.sum; b.played = a.played; b.count = a.count; b.done = a.done; }

  const L = new Int32Array(4);
  /** Erlaubte Karten des Sitzes am Zug, je Farbe ein Bitmuster in L. */
  function moves(g) {
    const b = g.turn * 4; const { hand, led } = g; for (let s = 0; s < 4; s++) L[s] = hand[b + s];
    if (led < 0) return;
    const same = hand[b + led];
    if (T < 0) { if (same) for (let s = 0; s < 4; s++) if (s !== led) L[s] = 0; return; }
    if (led === T) { if (same & ~BUUR) for (let s = 0; s < 4; s++) if (s !== T) L[s] = 0; return; }
    const up = RULE === 2 || g.top < 0 ? L[T] : L[T] & over(g.top);
    if (same) { for (let s = 0; s < 4; s++) if (s !== led && s !== T) L[s] = 0; L[T] = up; return; }
    let rest = 0; for (let s = 0; s < 4; s++) if (s !== T) rest |= L[s];
    if (rest || (RULE === 1 && up)) L[T] = up;
  }
  function finish(g) {
    g.done = true; const { got, won, val, guess } = g;
    if (KIND === 'allein') {
      let all = 0; for (let p = 0; p < 4; p++) { val[p] = Math.abs(got[p] - guess[p]); all += val[p]; }
      for (let p = 0; p < 4; p++) val[p] = (0.12 * (all - val[p]) / 3 - val[p]) / 45; return;      // vor allem selbst treffen, ein bisschen auch die anderen stören
    }
    const a = got[0] + got[2] + (won[0] + won[2] === 9 ? EXTRA[0] : 0); const b = got[1] + got[3] + (won[1] + won[3] === 9 ? EXTRA[1] : 0); let v = (a - b) / 160;
    if (KIND === 'feld') v = DECL ? (78 - b) / 80 : (a - 78) / 80;
    else if (KIND === 'gebot') { const made = (DECL ? b : a) >= TARGET; v = (a - b + (made === (DECL === 0) ? TARGET : -TARGET)) / 200; }
    else if (a >= NEED[0] || b >= NEED[1]) v = v * 0.1 + (a >= NEED[0] ? 1.5 : -1.5);
    val[0] = val[2] = v; val[1] = val[3] = -v;
  }
  function play(g, s, k) {
    const p = g.turn; const bit = 1 << k; g.hand[p * 4 + s] &= ~bit; g.all[s] &= ~bit;
    if (g.led < 0) { g.led = g.suit = s; g.best = k; g.holder = p; g.top = s === T ? k : -1; } else {
      if (s === g.suit ? (T < 0 && DOWN[g.count] ? k < g.best : k > g.best) : s === T) { g.best = k; g.suit = s; g.holder = p; }
      if (s === T && k > g.top) g.top = k;
    }
    g.sum += V[s * 9 + k]; g.played += 1; if (g.played < 4) { g.turn = (p + g.step) & 3; return; }
    const w = g.holder; g.count += 1; g.got[w] += g.sum + (g.count === 9 ? 5 : 0); g.won[w] += 1; g.sum = 0; g.played = 0; g.led = -1; g.top = -1; g.turn = w;
    if (g.count === 9 || (KIND === 'paar' && g.got[w] + g.got[w ^ 2] >= NEED[w & 1])) finish(g);
  }

  /* ---------------------------------------------------------------- Faustregeln */
  /**
   * Gewichte in Punkten, durch Selbstspiel eingestellt.
   * later: Punkte, die je Mitspieler noch dazukommen · ruff: wie gern Gegner stechen · mate: wie oft der Partner noch rettet ·
   * trump, base: was ein sicherer und was irgendein Trumpf später wert ist · ace, king: dasselbe für die höchste und zweithöchste Karte einer Farbe ·
   * draw, hold: Trumpf ausspielen als wählendes Team und als Gegner · boss, plain, far: sichere, niedrige und lange Farben ausspielen
   */
  const RULES = {
    farbe: { later: 1.4, ruff: 0.63, mate: 0.23, trump: 29.6, base: 1.9, ace: 6.1, king: 4.1, draw: 14.8, hold: -2.2, boss: 4.1, plain: -3.1, far: 0.2 },
    ohne: { later: 2.8, ruff: 0, mate: 0.41, trump: 0, base: 0, ace: 15.8, king: 6.2, draw: 0, hold: 0, boss: 6.9, plain: 1.8, far: 2 },
  };
  const U = new Int32Array(4); const mark = new Float64Array(36);
  let W = RULES.farbe;
  /** Chance, dass ein Gegner hinter mir die Karte (s, k) schlägt. */
  function danger(s, k, down) {
    const h = BITS[U[s] & (down ? under(k) : over(k))]; const a = 1 - NONE[h];
    return s === T || T < 0 || !U[T] ? a : 1 - (1 - a) * (1 - (1 - NONE[BITS[U[T]]]) * W.ruff);
  }
  /** Bewertet Karte (s, k) für den Sitz am Zug. */
  function judge(g, s, k) {
    const p = g.turn; const down = T < 0 && DOWN[g.count]; const v = V[s * 9 + k]; const rest = 3 - g.played; const foes = (rest + 1) >> 1; const mateLeft = g.played < 2;
    const takes = g.led < 0 || (s === g.suit ? (down ? k < g.best : k > g.best) : s === T); let ours;
    if (takes || ((g.holder ^ p) & 1) === 0) {
      const x = foes ? danger(takes ? s : g.suit, takes ? k : g.best, down) : 0; const lost = foes === 2 ? 1 - (1 - x) * (1 - x) : x;
      ours = 1 - lost * (mateLeft ? 1 - W.mate * 0.4 : 1);
    } else ours = mateLeft ? danger(g.suit, g.best, down) * W.mate : 0;
    let x = (g.sum + v + rest * W.later) * (2 * ours - 1);
    if (g.count < 8) {
      const up = T < 0 && (g.count < 7 ? DOWN[g.count + 1] !== DOWN[g.count] : false) ? !down : down;                // die Richtung im nächsten Stich
      const h = BITS[U[s] & (up ? under(k) : over(k))];
      if (s === T) x -= W.trump * NONE[h] + W.base; else if (U[s]) { if (!h) x -= W.ace; else if (h === 1) x -= W.king; }
    }
    if (g.led < 0) {
      if (s === T) x += U[T] ? ((p & 1) === DECL ? W.draw : W.hold) : -4;
      else { const h = BITS[U[s] & (down ? under(k) : over(k))]; x += h ? W.plain : W.boss; x += W.far * BITS[g.hand[p * 4 + s]]; }
    }
    return x;
  }
  /** Differenzler: Hilft es, diesen Stich zu bekommen? */
  function judgeAlone(g, s, k) {
    const p = g.turn; const down = T < 0 && DOWN[g.count]; const rest = 3 - g.played; const takes = g.led < 0 || (s === g.suit ? (down ? k < g.best : k > g.best) : s === T);
    const win = takes ? Math.pow(1 - danger(s, k, down), rest) : 0; const pot = g.sum + V[s * 9 + k] + rest * 4.2;
    // Was der Rest der Hand noch bringt
    let more = 0; const left = 8 - g.count;
    if (left) for (let q = 0; q < 4; q++) { let h = g.hand[p * 4 + q]; if (q === s) h &= ~(1 << k); for (; h; h &= h - 1) { const j = low(h); const n = BITS[U[q] & (down ? under(j) : over(j))]; more += q === T ? 5 + 17 * NONE[n] : (T < 0 ? 18 : 12) * NONE[n * 2]; } }
    const need = g.guess[p] - g.got[p] - Math.min(more, left * 22);
    return -win * Math.abs(need - pot) - (1 - win) * Math.abs(need);
  }
  function weigh(g) {
    const b = g.turn * 4; W = T < 0 ? RULES.ohne : RULES.farbe; for (let s = 0; s < 4; s++) U[s] = g.all[s] & ~g.hand[b + s];
    const rate1 = KIND === 'allein' ? judgeAlone : judge; let best = -1; let most = -1e9;
    for (let s = 0; s < 4; s++) for (let x = L[s]; x; x &= x - 1) { const k = low(x); const v = mark[s * 9 + k] = rate1(g, s, k); if (v > most) { most = v; best = s * 9 + k; } }
    return best;
  }
  function habit(g, rng, noise) {
    moves(g); let n = 0; let only = 0; for (let s = 0; s < 4; s++) if (L[s]) { n += BITS[L[s]]; only = s * 9 + low(L[s]); } if (n === 1) return only;
    const best = weigh(g); if (!noise) return best;
    let pick = best; let most = -1e9; for (let s = 0; s < 4; s++) for (let x = L[s]; x; x &= x - 1) { const c = s * 9 + low(x); const v = mark[c] + (rng() + rng() - 1) * noise; if (v > most) { most = v; pick = c; } }
    return pick;
  }
  function finishGame(g, rng, noise) { while (!g.done) { const c = habit(g, rng, noise); play(g, (c / 9) | 0, c % 9); } }

  /* ---------------------------------------------------------------- Blattwert */
  /** Karten einer Farbe von der Reihenfolge ohne Trumpf in die Trumpfreihenfolge und gespiegelt für Undenufe. */
  const CONV = Uint16Array.from({ length: 512 }, (_, h) => { let o = 0; for (let k = 0; k < 9; k++) if (h >> PLAIN.indexOf(TRUMPS[k]) & 1) o |= 1 << k; return o; });
  const BACK = Uint16Array.from({ length: 512 }, (_, h) => { let o = 0; for (let k = 0; k < 9; k++) if (h >> k & 1) o |= 1 << (8 - k); return o; });
  /**
   * Erwarteter Vorsprung des wählenden Teams in Punkten, als Summe über die vier Farben. Aus 600 000 Testrunden
   * mit den Faustregeln gelernt. trumps: Sechs bis Buur · size: Zahl der Trümpfe · run: ununterbrochene Reihe von oben
   */
  const WORTH = {
    trumps: [12.1, 12.5, 12.8, 17, 14.1, 16.1, 23.5, 36.3, 54.3], size: [-16, -27.5, -28.4, -11.7, 3.6, 12.2, 16.3, 18.7, 20, 20], short: [-5.2, -7, -6.9, -4.9, -2.4, -0.3, 0, 0, 0, 0],
    ace: 14.1, two: 9.8, three: 7.3, bareKing: 4.9, king: 7.8, ten: -0.6, queen: 1.2, base: -31.5, run: [0, 21.7, 37.9, 52.4, 51, 67.2, 75, 80, 85, 90],
  };
  const inTrump = new Float64Array(512); const beside = new Float64Array(512); const topDown = new Float64Array(512);
  for (let h = 0; h < 512; h++) {
    const n = BITS[h]; const has = (r) => h >> PLAIN.indexOf(r) & 1; let r = 0; while (r < 9 && h >> (8 - r) & 1) r++;
    let v = WORTH.size[n]; for (let k = 0; k < 9; k++) if (h >> k & 1) v += WORTH.trumps[k]; inTrump[h] = v;
    v = WORTH.short[n] + (has('T') ? WORTH.ten : 0); if (has('A')) v += WORTH.ace + (has('K') ? WORTH.two + (has('Q') ? WORTH.three : 0) : 0); else if (has('K')) v += n > 1 ? WORTH.king : WORTH.bareKing; else if (has('Q')) v += WORTH.queen; beside[h] = v;
    v = WORTH.run[r]; if (!r && has('K') && n > 1) v += 13.3 + (has('Q') ? 4 : 0); if (r === 1 && has('Q')) v += 4.3; if (r === 2 && has('J')) v += 10.9; topDown[h] = v - (r ? 4.9 * (n - r) : 6.5 * n) + (n ? 0 : 4.4);
  }
  /** Blattwert für ein Spiel. h sind vier Bitmuster ab Stelle at, in der Reihenfolge ohne Trumpf. */
  function rate(h, at, type) {
    const t = type.length > 1 ? -1 : SUITS.indexOf(type); let v = 0;
    if (t >= 0) { v = WORTH.base + inTrump[CONV[h[at + t]]]; for (let s = 0; s < 4; s++) if (s !== t) v += beside[h[at + s]]; return v; }
    let up = 7; let down = 7; for (let s = 0; s < 4; s++) { up += topDown[h[at + s]]; down += topDown[BACK[h[at + s]]]; }
    return type === 'oben' ? up : type === 'unten' ? down : (type === 'gusti' || type === 'slalomo' ? up * 0.6 + down * 0.4 : up * 0.4 + down * 0.6) - 4;
  }

  /* ---------------------------------------------------------------- Mögliche Verteilungen */
  const cur = new Int32Array(16); const was = new Int32Array(16); const may = new Int32Array(16); const held = new Int32Array(16); const whole = new Int32Array(4); const fit = new Float64Array(4);
  const RUN3 = Uint8Array.from({ length: 512 }, (_, h) => (h & h >> 1 & h >> 2 ? 1 : 0));
  const put = (list, p, cards) => { for (const c of cards) list[p * 4 + SUITS.indexOf(c[0])] |= 1 << PLAIN.indexOf(c[1]); };
  let know = null;
  /** Nutzen einer Wahl in Punkten: mit Faktor, im Coiffeur gemessen daran, was das Feld sonst noch bringen könnte. */
  function gain(state, rules, type, lead, left) { const f = rules.factorOf(state, type); return state.sheet ? f * (lead / 2 - 21 * Math.min(1, (left - 1) / 5)) : f * lead; }
  const PUSH = 85;   // so viel bringt es im Mittel, wenn der Partner wählt (je Faktor 1)

  function prepare(state, me, rules, clever) {
    const { log, game } = state; const others = [0, 1, 2, 3].filter((p) => p !== me); was.fill(0); may.fill(511); for (const x of log) put(was, x.seat, [x.card]);
    const t = game && rules.trumpOf(game); let lead = null; let top = -1;
    log.forEach((x, i) => {
      const s = x.card[0]; if (i % 4 === 0) { lead = s; top = -1; }
      if (s !== lead && (s !== t || lead === t)) may[x.seat * 4 + SUITS.indexOf(lead)] = lead === t ? 1 << PLAIN.indexOf('J') : 0;
      if (s === t) { const k = TRUMPS.indexOf(x.card[1]); if (lead !== t && k < top && state.opt.untertrumpf !== 'frei') for (const q of SUITS) if (q !== t) may[x.seat * 4 + SUITS.indexOf(q)] = 0; top = Math.max(top, k); }
    });
    const list = rules.contracts(state); const left = state.sheet ? [0, 1].map((x) => rules.choices(state, x)) : null;
    know = { state, me, rules, others, list, left, clever, quiet: others.filter((p) => state.opt.weisen !== 'ohne' && state.weis[p]?.length === 0), push: state.pushed ? state.first : -1 };
    if (state.pushed && state.opt.ausspiel === 'partner' && game) know.push = (game.seat + 2) % 4;
  }
  /** Wie gut passt das Blatt von p zu dem, was er gewählt, geboten oder verschwiegen hat? */
  function fitOf(p) {
    const { state, rules, list, left, quiet, push } = know; for (let s = 0; s < 4; s++) whole[s] = cur[p * 4 + s] | was[p * 4 + s]; let v = 0;
    if (quiet.includes(p) && (RUN3[whole[0]] || RUN3[whole[1]] || RUN3[whole[2]] || RUN3[whole[3]] || whole[0] & whole[1] & whole[2] & whole[3] & 0x1f8)) v -= 2.5;
    const { art, game } = state;
    if (art === 'schieber' || art === 'coiffeur') {
      const chose = game && game.seat === p; if (!chose && push !== p) return v;
      const own = left ? left[p & 1] : list; let all = 0; let pick = 0; const free = !(chose && push >= 0);
      for (const type of own) { const x = Math.exp(gain(state, rules, type, rate(whole, 0, type), own.length) / 45); all += x; if (chose && type === game.type) pick = x; }
      if (free) { const x = Math.exp((left ? 25 : PUSH) / 45); all += x; if (!chose) pick = x; }
      return v + Math.log(pick / all + 0.01);
    }
    if (art === 'sidi') {
      const bid = state.bids[p]; if (!bid) return v; let best = -1e9; let own = -1e9; for (const type of list) { const x = rate(whole, 0, type); if (x > best) best = x; if (type === bid.type) own = x; }
      return v + (bid === 'weiter' ? -Math.log(1 + Math.exp((best - 55) / 18)) : -Math.log(1 + Math.exp((best - own) / 18)) - Math.log(1 + Math.exp((bid.points - 95 - own / 2) / 14)));
    }
    if (art === 'differenzler' && state.opt.offen && state.guess[p] !== null) { const d = (alone(whole, 0) - state.guess[p]) / 18; return v - d * d / 2; }
    return v;
  }
  /** Neue Verteilung aus sample(): beachtet alles, was sicher feststeht. */
  function restart(state) {
    cur.fill(0); held.fill(0); for (let p = 0; p < 4; p++) { put(cur, p, state.hands[p]); if (p === know.me) continue; for (const w of state.weis[p] || []) put(held, p, w.cards); }
    for (const c in state.shown) put(held, state.shown[c], [c]); if (know.clever) for (const p of know.others) fit[p] = fitOf(p);
  }
  function nth(p, n) { for (let s = 0; s < 4; s++) { let h = cur[p * 4 + s] & ~held[p * 4 + s]; const c = BITS[h]; if (n < c) { while (n--) h &= h - 1; return s * 9 + low(h); } n -= c; } return -1; }
  const size = (p) => BITS[cur[p * 4] & ~held[p * 4]] + BITS[cur[p * 4 + 1] & ~held[p * 4 + 1]] + BITS[cur[p * 4 + 2] & ~held[p * 4 + 2]] + BITS[cur[p * 4 + 3] & ~held[p * 4 + 3]];
  /** Tauscht verdeckte Karten zwischen zwei Mitspielern. Was zu den Ansagen passt, bleibt eher. */
  function mix(steps, rng) {
    const { others, clever } = know;
    for (let n = 0; n < steps; n++) {
      const r = rng.int(3); const a = others[r]; const b = others[(r + 1) % 3]; const na = size(a); const nb = size(b); if (!na || !nb) continue;
      const x = nth(a, rng.int(na)); const y = nth(b, rng.int(nb)); const xs = (x / 9) | 0; const ys = (y / 9) | 0; const xb = 1 << (x % 9); const yb = 1 << (y % 9);
      if (!(may[b * 4 + xs] & xb) || !(may[a * 4 + ys] & yb)) continue;
      cur[a * 4 + xs] ^= xb; cur[b * 4 + xs] ^= xb; cur[a * 4 + ys] ^= yb; cur[b * 4 + ys] ^= yb; if (!clever) continue;
      const fa = fitOf(a); const fb = fitOf(b); const d = fa + fb - fit[a] - fit[b];
      if (d >= 0 || rng() < Math.exp(d)) { fit[a] = fa; fit[b] = fb; } else { cur[a * 4 + xs] ^= xb; cur[b * 4 + xs] ^= xb; cur[a * 4 + ys] ^= yb; cur[b * 4 + ys] ^= yb; }
    }
  }
  /** Geschätzte Punkte eines Blatts im Differenzler. */
  function alone(h, at) {
    if (T < 0) { let v = 6; for (let s = 0; s < 4; s++) { const x = DOWN[0] ? BACK[h[at + s]] : h[at + s]; let r = 0; while (r < 9 && x >> (8 - r) & 1) r++; v += r * 17; if (!r && x & 128) v += x & 64 ? 12 : 5; } return Math.min(150, v); }
    let v = -2; for (let s = 0; s < 4; s++) { const x = h[at + s]; if (s === T) { const c = CONV[x]; for (let k = 0; k < 9; k++) if (c >> k & 1) v += SOLO[k]; } else v += x & 256 ? 12 : x & 128 ? 3 : 0; } return Math.max(0, Math.min(157, v));
  }
  const SOLO = [5, 5, 6, 12, 10, 11, 15, 21, 32];

  /** Die laufende Runde als Rechenzustand, noch ohne Karten. */
  function table(state) {
    const g = fresh(); g.step = state.step; g.turn = state.turn; g.count = state.winners.length; for (let p = 0; p < 4; p++) { g.got[p] = state.pts[p]; g.won[p] = state.tricks[p]; g.guess[p] = state.guess[p] ?? 0; }
    for (const x of state.trick) { const c = num(x.card); const s = (c / 9) | 0; const k = c % 9; if (g.led < 0) { g.led = g.suit = s; g.best = k; g.holder = x.seat; g.top = s === T ? k : -1; } else { if (s === g.suit ? (T < 0 && DOWN[g.count] ? k < g.best : k > g.best) : s === T) { g.best = k; g.suit = s; g.holder = x.seat; } if (s === T && k > g.top) g.top = k; } g.sum += V[c]; g.played += 1; }
    return g;
  }
  /** Legt die gedachte Verteilung in g ab. */
  function lay(g, rng) {
    for (let s = 0; s < 4; s++) { g.all[s] = 0; for (let p = 0; p < 4; p++) { const h = s === T ? CONV[cur[p * 4 + s]] : cur[p * 4 + s]; g.hand[p * 4 + s] = h; g.all[s] |= h; } }
    if (KIND === 'allein' && !know.state.opt.offen) for (const p of know.others) { for (let s = 0; s < 4; s++) whole[s] = cur[p * 4 + s] | was[p * 4 + s]; g.guess[p] = Math.max(0, alone(whole, 0) + Math.round((rng() + rng() - 1) * 16)); }
  }

  /* ---------------------------------------------------------------- Baumsuche */
  const SIZE = 60000; let kids; let seen; let won; let could; let used = 1;
  function reset() { if (!kids) { kids = new Int32Array(SIZE * 36); seen = new Int32Array(SIZE); won = new Float64Array(SIZE); could = new Int32Array(SIZE); } kids.fill(0, 0, used * 36); seen.fill(0, 0, used); won.fill(0, 0, used); could.fill(0, 0, used); used = 1; }
  const SEARCH = { curious: 0.35, hint: 0.03, noise: 6 };
  /** Sucht und liefert { card, mean }: den meistbesuchten Zug und sein mittleres Ergebnis. */
  function search(sample, state, rng, { rounds, ms }) {
    reset(); const base = table(state); const g = fresh(); const path = []; const actor = []; const stop = performance.now() + ms; let n = 0;
    for (; n < rounds; n++) {
      if ((n & 15) === 15 && performance.now() > stop) break;
      if (n % 100 === 0) { restart(n ? sample() : state); mix(40, rng); } else mix(5, rng);
      copy(base, g); lay(g, rng); path.length = 0; actor.length = 0; let node = 0; let grown = false;
      while (!g.done) {
        if (grown || used >= SIZE - 2) { const c = habit(g, rng, SEARCH.noise); play(g, (c / 9) | 0, c % 9); continue; }
        moves(g); const p = g.turn; let best = -1; let score = -1e9; let kid = 0; let open = false;
        for (let s = 0; s < 4; s++) for (let x = L[s]; x; x &= x - 1) if (!kids[node * 36 + s * 9 + low(x)]) open = true;
        const first = open ? weigh(g) : -1; const top = open ? mark[first] : 0;
        for (let s = 0; s < 4; s++) for (let x = L[s]; x; x &= x - 1) {
          const c = s * 9 + low(x); const k = kids[node * 36 + c]; let v;
          if (!k) v = 5 + (mark[c] - top) * SEARCH.hint; else { could[k] += 1; v = won[k] / seen[k] + SEARCH.curious * Math.sqrt(Math.log(could[k] + 1) / seen[k]); }
          if (v > score) { score = v; best = c; kid = k; }
        }
        if (!kid) { kid = used++; kids[node * 36 + best] = kid; could[kid] = 1; grown = true; }
        path.push(kid); actor.push(p); node = kid; play(g, (best / 9) | 0, best % 9);
      }
      for (let i = 0; i < path.length; i++) { seen[path[i]] += 1; won[path[i]] += g.val[actor[i]]; }
    }
    let card = -1; let most = 0; for (let c = 0; c < 36; c++) { const k = kids[c]; if (k && seen[k] > most) { most = seen[k]; card = c; } }
    search.rounds = n; return { card, mean: card < 0 ? -9 : won[kids[card]] / seen[kids[card]] };
  }

  /* ---------------------------------------------------------------- Profi: Schlüsse aus gespielten Karten und längere Suche */
  /**
   * heat, doubt: Wie streng gespielte Karten auf das Blatt schließen lassen (in Punkten) und wie oft jemand ganz anders denkt ·
   * share: Anteil der Zeit für die Verteilungen · c: Neugier · tau, floor: wie sehr die Faustregel die Suche lenkt · noise: Streuung in den gedachten Runden · tail: ab so vielen offenen Karten wird jede gedachte Runde genau zu Ende gerechnet ·
   * first: Abschlag für noch nie Geprüftes · sure: so viele Standardfehler werden vom Mittel abgezogen, bevor der beste Zug gewinnt ·
   * margin: um so viele Standardfehler muss er vor dem Vorschlag der Faustregel liegen ·
   * most, rounds: so viele Verteilungen und gedachte Runden höchstens (für Tests, sonst entscheidet die Uhr)
   */
  const PROFI = { heat: 9, doubt: 0.12, share: 0.3, most: 4000, c: 0.5, tau: 9, floor: 0.04, noise: 6, first: 0.05, sure: 1, margin: 1, tail: 0, rounds: 1e7 };
  const START = { ...PROFI }; const full = new Int32Array(16);
  /** Logarithmus der Chance, dass die anderen mit diesen Blättern (in cur) so gespielt hätten. */
  function playFits(g, moved, me, first, step) {
    for (let s = 0; s < 4; s++) { for (let p = 0; p < 4; p++) { const h = cur[p * 4 + s] | was[p * 4 + s]; full[p * 4 + s] = s === T ? CONV[h] : h; } g.all[s] = 511; }
    g.hand.set(full); g.got.fill(0); g.won.fill(0); g.step = step; g.turn = first; g.led = -1; g.best = -1; g.suit = -1; g.holder = -1; g.top = -1; g.sum = 0; g.played = 0; g.count = 0; g.done = false; let sum = 0;
    if (KIND === 'allein') for (let p = 0; p < 4; p++) if (p !== me) { for (let s = 0; s < 4; s++) whole[s] = cur[p * 4 + s] | was[p * 4 + s]; g.guess[p] = know.state.opt.offen ? know.state.guess[p] : alone(whole, 0); }
    for (const c of moved) {
      const s = (c / 9) | 0; const k = c % 9;
      if (g.turn !== me) {
        moves(g); let n = 0; for (let q = 0; q < 4; q++) n += BITS[L[q]];
        if (n > 1) { const best = weigh(g); const top = mark[best]; let all = 0; for (let q = 0; q < 4; q++) for (let x = L[q]; x; x &= x - 1) all += Math.exp((mark[q * 9 + low(x)] - top) / PROFI.heat); sum += Math.log((1 - PROFI.doubt) * Math.exp((mark[c] - top) / PROFI.heat) / all + PROFI.doubt / n); }
      }
      play(g, s, k);
    }
    return sum;
  }
  /** Zieht mögliche Verteilungen, wägt sie nach dem Verlauf und liefert eine Auswahl, in der wahrscheinliche öfter vorkommen. */
  function crowd(sample, state, me, rng, until) {
    const moved = state.log.map((x) => num(x.card)); const g = fresh(); const need = [NEED[0], NEED[1]]; NEED[0] = NEED[1] = 1e9; const judging = PROFI.heat && state.log.some((x, i) => x.seat !== me && i < 32);
    const list = []; let high = -1e9; const most = judging ? PROFI.most : Math.min(PROFI.most, 600);
    for (let k = 0; k < most; k++) {
      if ((k & 7) === 7 && k > 15 && performance.now() > until) break; if (k % 100 === 0) { restart(k ? sample() : state); mix(40, rng); } else mix(8, rng);
      const w = judging ? playFits(g, moved, me, state.log[0].seat, state.step) : 0; if (w > high) high = w; list.push({ h: Int32Array.from(cur), w });
    }
    NEED[0] = need[0]; NEED[1] = need[1]; if (!judging) return list.map((x) => x.h);
    let all = 0; for (const x of list) all += x.w = Math.exp(x.w - high); const out = []; const size = 1024; let x = rng() * all / size; let c = 0; for (const e of list) { c += e.w; while (x < c && out.length < size) { out.push(e.h); x += all / size; } }
    for (let i = out.length - 1; i > 0; i--) { const j = rng.int(i + 1); const t = out[i]; out[i] = out[j]; out[j] = t; } return out;
  }
  /* Endspiel: Kennen alle alle Karten, will jedes Team möglichst viele Punkte. Welche Karten noch da sind und wer ausspielt, bestimmt allein, was zu holen ist; das merkt sich eine Tabelle. */
  const KEEP = 1 << 14; const keyA = new Int32Array(KEEP); const keyB = new Int32Array(KEEP); const age = new Int32Array(KEEP); const atLeast = new Int16Array(KEEP); const atMost = new Int16Array(KEEP); let deal = 0;
  const trail = Array.from({ length: 40 }, () => new Int32Array(9)); const picks = Array.from({ length: 40 }, () => new Uint8Array(9));
  /** Punkte, die Sitz 0 und 2 ab hier noch holen, wenn alle offen und richtig spielen (Alpha-Beta). */
  function solve(g, depth, alpha, beta) {
    if (g.count === 9) return 0; let slot = -1; let ka = 0; let kb = 0; const a0 = alpha; const b0 = beta;
    if (g.played === 0) {
      ka = g.all[0] | g.all[1] << 9 | g.all[2] << 18 | g.turn << 27; kb = g.all[3]; slot = Math.imul(ka ^ kb * 0x9e3779b1, 0x5bd1e995) >>> 18;
      if (age[slot] === deal && keyA[slot] === ka && keyB[slot] === kb) { const lo = atLeast[slot]; const hi = atMost[slot]; if (lo >= beta) return lo; if (hi <= alpha) return hi; if (lo === hi) return lo; if (lo > alpha) alpha = lo; if (hi < beta) beta = hi; }
    }
    moves(g); const p = g.turn; const at = p * 4; const list = picks[depth]; let n = 0;
    // Von gleichwertigen Nachbarn genügt einer: gleich viele Punkte, und dazwischen fehlt keine Karte mehr.
    for (let s = 0; s < 4; s++) { let last = -1; for (let x = L[s]; x; x ^= 1 << last) { const k = high(x); if (last >= 0 && n && V[s * 9 + k] === V[s * 9 + last] && !((g.all[s] & ~g.hand[at + s]) & under(last) & over(k)) && !(g.played && s === g.suit && g.best < last && g.best > k)) { list[n - 1] = s * 9 + k; last = k; continue; } list[n++] = s * 9 + k; last = k; } }
    const max = (p & 1) === 0; let value = max ? -1 : 999; const t = trail[depth]; t[0] = g.led; t[1] = g.suit; t[2] = g.best; t[3] = g.holder; t[4] = g.top; t[5] = g.sum; t[6] = g.played;
    for (let i = 0; i < n; i++) {
      const c = list[i]; const s = (c / 9) | 0; const k = c % 9; const bit = 1 << k; g.hand[at + s] ^= bit; g.all[s] ^= bit; let v;
      if (t[6] === 0) { g.led = g.suit = s; g.best = k; g.holder = p; g.top = s === T ? k : -1; } else { if (s === g.suit ? (T < 0 && DOWN[g.count] ? k < g.best : k > g.best) : s === T) { g.best = k; g.suit = s; g.holder = p; } if (s === T && k > g.top) g.top = k; }
      g.sum += V[c];
      if (t[6] === 3) { const w = g.holder; g.count += 1; const gain = w & 1 ? 0 : g.sum + (g.count === 9 ? 5 : 0); g.sum = 0; g.played = 0; g.led = -1; g.top = -1; g.turn = w; v = gain + solve(g, depth + 1, alpha - gain, beta - gain); g.count -= 1; } else { g.played = t[6] + 1; g.turn = (p + g.step) & 3; v = solve(g, depth + 1, alpha, beta); }
      g.hand[at + s] ^= bit; g.all[s] ^= bit; g.led = t[0]; g.suit = t[1]; g.best = t[2]; g.holder = t[3]; g.top = t[4]; g.sum = t[5]; g.played = t[6]; g.turn = p;
      if (max) { if (v > value) value = v; if (v > alpha) alpha = v; } else { if (v < value) value = v; if (v < beta) beta = v; } if (alpha >= beta) break;
    }
    if (slot >= 0) { if (age[slot] !== deal || keyA[slot] !== ka || keyB[slot] !== kb) { age[slot] = deal; keyA[slot] = ka; keyB[slot] = kb; atLeast[slot] = 0; atMost[slot] = 999; } if (value > a0 && value > atLeast[slot]) atLeast[slot] = value; if (value < b0 && value < atMost[slot]) atMost[slot] = value; }
    return value;
  }
  /** Rechnet die gedachte Runde genau zu Ende und schreibt ihren Wert in g.val. */
  function settleExact(g) {
    deal += 1; const rest = 157 - g.got[0] - g.got[1] - g.got[2] - g.got[3]; const x = solve(g, 0, -1, 999); const mine = g.won[0] + g.won[2] === g.count && x === rest; const theirs = g.won[1] + g.won[3] === g.count && x === 0;
    g.got[0] += x; g.got[1] += rest - x; g.won[0] = mine ? 9 : 1; g.won[2] = 0; g.won[1] = theirs ? 9 : 1; g.won[3] = 0; finish(g);
  }
  /** Der beste Zug an der Wurzel. at(i) ist sein Knoten. Liegt er nicht sichtbar vor dem Vorschlag der Faustregel, gilt der. */
  function favourite(size, at, base) {
    let pickAt = -1; let high = -1e9; for (let i = 0; i < size; i++) { const x = at(i); if (!x) continue; const v = won[x] / seen[x] - PROFI.sure * 0.4 / Math.sqrt(seen[x]); if (v > high) { high = v; pickAt = i; } }
    const a = pickAt < 0 ? 0 : at(pickAt); const b = base < 0 ? 0 : at(base); if (a && b && a !== b && won[a] / seen[a] - won[b] / seen[b] < PROFI.margin * 0.4 * Math.sqrt(1 / seen[a] + 1 / seen[b])) return base; return pickAt;
  }
  /** Baumsuche wie search(), aber über gewogene Verteilungen, und die Faustregel lenkt, welche Züge zuerst und wie oft geprüft werden. */
  function ponder(sample, state, me, rng, ms) {
    const start = performance.now(); const stop = start + ms; const worlds = crowd(sample, state, me, rng, start + ms * PROFI.share);
    reset(); const board = table(state); const g = fresh(); const path = []; const actor = []; let n = 0; let base = -1; const { c: curious, tau, floor, noise } = PROFI;
    for (; n < PROFI.rounds; n++) {
      if ((n & 15) === 15 && performance.now() > stop) break;
      cur.set(worlds[n % worlds.length]); copy(board, g); lay(g, rng); path.length = 0; actor.length = 0; let node = 0; let grown = false;
      while (!g.done) {
        if (grown || used >= SIZE - 2) { if (KIND !== 'allein' && 36 - g.count * 4 - g.played <= PROFI.tail) { settleExact(g); break; } const c = habit(g, rng, noise); play(g, (c / 9) | 0, c % 9); continue; }
        moves(g); const p = g.turn; const liked = weigh(g); const top = mark[liked]; if (!node && !n) base = liked; let all = 0; let some = 0; let count = 0; let open = 0;
        for (let s = 0; s < 4; s++) for (let x = L[s]; x; x &= x - 1) { const c = s * 9 + low(x); all += mark[c] = Math.exp((mark[c] - top) / tau); count += 1; const k = kids[node * 36 + c]; if (k) { some += seen[k]; } else open += 1; }
        // Noch nie Gespieltes gilt vorerst als etwas schlechter als das, was die Lage bisher wert war.
        let mean = 0; if (some) { let sum = 0; for (let s = 0; s < 4; s++) for (let x = L[s]; x; x &= x - 1) { const k = kids[node * 36 + s * 9 + low(x)]; if (k) sum += won[k]; } mean = sum / some; }
        const root = curious * Math.sqrt(some + 1); let best = -1; let score = -1e9; let kid = 0;
        for (let s = 0; s < 4; s++) for (let x = L[s]; x; x &= x - 1) {
          const c = s * 9 + low(x); const k = kids[node * 36 + c]; const prior = floor + (1 - floor * count) * mark[c] / all; const v = k ? won[k] / seen[k] + root * prior / (1 + seen[k]) : mean - PROFI.first + root * prior;
          if (v > score) { score = v; best = c; kid = k; }
        }
        if (!kid) { kid = used++; kids[node * 36 + best] = kid; grown = true; }
        path.push(kid); actor.push(p); node = kid; play(g, (best / 9) | 0, best % 9);
      }
      for (let i = 0; i < path.length; i++) { seen[path[i]] += 1; won[path[i]] += g.val[actor[i]]; }
    }
    const card = favourite(36, (c) => kids[c], base);
    ponder.rounds = n; ponder.worlds = worlds.length; return { card, mean: card < 0 ? -9 : won[kids[card]] / seen[kids[card]] };
  }

  /* ---------------------------------------------------------------- Ansagen */
  const LEVEL = { 1: { noise: 16, slip: 0.12 }, 2: { rounds: 90, ms: 60 }, 3: { rounds: 20000, ms: 125, clever: true } };
  const mine = new Int32Array(4);

  /** Ausgang eines Spiels in vielen Testrunden: lead ist der mittlere Vorsprung meines Teams, own seine Punkte je Runde. Nach until ist Schluss, mindestens 40 Runden sind es immer. */
  function forecast(state, me, type, seat, worlds, rng, until = 1e12) {
    const { rules } = know; contract(state, { type, seat, turn: state.opt.wechsel }, rules); KIND = 'paar'; NEED[0] = NEED[1] = 1e9; const g = fresh(); const own = []; let lead = 0;
    for (const w of worlds) {
      if (own.length >= 40 && (own.length & 7) === 0 && performance.now() > until) break;
      cur.set(w); lay(g, rng); g.all.fill(511); g.got.fill(0); g.won.fill(0); g.step = state.step; g.turn = state.opt.ausspiel === 'partner' && state.pushed ? seat : state.first; g.led = -1; g.top = -1; g.sum = 0; g.played = 0; g.count = 0; g.done = false;
      finishGame(g, rng, 4); const t = me & 1; const a = g.got[t] + g.got[t + 2]; const n = g.won[t] + g.won[t + 2]; const x = a + (n === 9 ? EXTRA[t] : 0); own.push(x); lead += x - (157 - a + (n === 0 ? EXTRA[1 - t] : 0));
    }
    return { type, lead: lead / own.length, own };
  }
  function worldsFor(sample, state, n, rng) { const out = []; restart(state); mix(60, rng); for (let i = 0; i < n; i++) { if (i % 60 === 59) { restart(sample()); mix(40, rng); } else mix(12, rng); out.push(Int32Array.from(cur)); } return out; }

  function chooseTrump({ legal, seat: me, level, rng, sample, game: rules, ms }) {
    const state = sample(); const types = legal.filter((a) => a.id.startsWith('trumpf:')).flatMap((a) => (a.id === 'trumpf:slalom' ? ['slalomo', 'slalomu'] : [a.id.slice(7)])); const idOf = (type) => (legal.some((a) => a.id === `trumpf:${type}`) ? `trumpf:${type}` : 'trumpf:slalom'); const push = legal.some((a) => a.id === 'schieben');
    prepare(state, me, rules, level > 2); mine.fill(0); put(mine, 0, state.hands[me]); const left = types.length;
    const quick = types.map((type) => ({ type, v: gain(state, rules, type, rate(mine, 0, type) + (level === 1 ? (rng() + rng() - 1) * 45 : 0), left) })).sort((a, b) => b.v - a.v);
    if (level < 3) return push && quick[0].v < (state.sheet ? 25 : PUSH) * (level === 1 ? 0.75 : 1) ? 'schieben' : idOf(quick[0].type);
    // Die eigenen Weise zählen mit dem Faktor mit
    const bonus = state.opt.weisen !== 'ohne' && !state.opt.weiseinfach ? rules.melds(state.hands[me], state.opt).reduce((n, w) => n + w.points, 0) : 0; const extra = (type) => (bonus ? rules.factorOf(state, type) * bonus * (bonus > 20 ? 0.8 : 0.35) : 0);
    const start = performance.now(); const more = level > 3 ? ms * 0.85 / 130 : 1; const worlds = worldsFor(sample, state, Math.min(PROFI.most, Math.round(260 * more)), rng); const few = quick.slice(0, 4); const slot = 110 * more / (few.length + 1); const list = few.map((q, i) => { const f = forecast(state, me, q.type, me, worlds, rng, start + 20 * more + slot * (i + 1)); return { id: idOf(q.type), v: gain(state, rules, q.type, f.lead, left) + extra(q.type) }; });
    if (push) {
      // Schieben: In jeder gedachten Verteilung wählt der Partner nach seinem Blattwert.
      const mate = (me + 2) % 4; const by = {}; for (const w of worlds) { let best = types[0]; let most = -1e9; for (const type of types) { const v = gain(state, rules, type, rate(w, mate * 4, type), left); if (v > most) { most = v; best = type; } } (by[best] ||= []).push(w); }
      state.pushed = true; let sum = 0; for (const type in by) { sum += by[type].length * (gain(state, rules, type, forecast(state, me, type, mate, by[type], rng, start + 130 * more).lead, left) + extra(type)); } state.pushed = false; list.push({ id: 'schieben', v: sum / worlds.length });
    }
    return list.sort((a, b) => b.v - a.v)[0].id;
  }

  /** Sidi Barrani: Was brächte ein Gebot, was das Passen? Erst kommt das Spiel, dann (chosen) die Punktzahl. */
  function chooseBid({ legal, seat: me, level, rng, sample, game: rules, ms }) {
    const state = sample(); prepare(state, me, rules, level > 2); mine.fill(0); put(mine, 0, state.hands[me]);
    const now = state.bid?.points || 0; const friend = !!state.bid && (state.bid.seat & 1) === (me & 1); const chosen = state.pick && state.pick !== 'slalom' ? state.pick : null; const can = (id) => legal.some((a) => a.id === id);
    const steps = [40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 157, 257].filter((n) => n > now); let plan = null;
    const quick = rules.contracts(state).filter((type) => !chosen || type === chosen).map((type) => ({ type, v: rate(mine, 0, type) + (level === 1 ? (rng() + rng() - 1) * 40 : 0) })).sort((a, b) => b.v - a.v);
    if (level < 3) {
      const { type, v } = quick[0]; const most = steps.filter((n) => n <= Math.min(150, 78 + v / 2 - (level === 1 ? 0 : 8))).at(-1);
      if (most && v > 25 && !(friend && v < 60)) plan = { type, points: Math.max(steps[0], most - 20) };
    } else {
      const start = performance.now(); const more = level > 3 ? ms * 0.85 / 150 : 1; const worlds = worldsFor(sample, state, Math.min(PROFI.most, Math.round(220 * more)), rng); const share = (f, n, own) => f.own.filter((x) => (own ? x >= n : 157 - Math.min(157, x) >= n)).length / f.own.length;
      const value = (f, n, own) => f.lead + (own ? n : -n) * (2 * share(f, n, own) - 1);
      let most = 12 + (state.bid ? value(forecast(state, me, state.bid.type, state.bid.seat, worlds, rng, start + 45 * more), now, friend) : -6);
      for (const [i, { type }] of quick.slice(0, 3).entries()) {
        const f = forecast(state, me, type, me, worlds, rng, start + (75 + 30 * i) * more); const good = steps.filter((n) => value(f, n, true) > most && share(f, n, true) >= 0.58); if (!good.length) continue;
        const top = good.reduce((a, b) => (value(f, b, true) > value(f, a, true) ? b : a)); most = value(f, top, true); plan = { type, points: top > 150 ? top : good.includes(top - 20) ? top - 20 : steps[0] };      // nicht gleich alles verraten
      }
    }
    if (chosen) return `bieten:${plan?.points || steps[0]}`;
    if (!plan) return can('weiter') ? 'weiter' : 'farbe:slalomo';
    return can(`farbe:${plan.type}`) ? `farbe:${plan.type}` : can('farbe:slalom') ? 'farbe:slalom' : 'farbe:slalomo';
  }

  /** Verdoppeln, wenn die eigene Seite deutlich vorn liegen sollte. */
  function chooseKontra({ seat: me, level, rng, sample, game: rules }) {
    const state = sample(); prepare(state, me, rules, level > 1); const worlds = worldsFor(sample, state, level === 1 ? 20 : 160, rng); const f = forecast(state, me, state.game.type, state.game.seat, worlds, rng); const own = (state.game.seat & 1) === (me & 1);
    if (state.art !== 'sidi') return f.lead > (own ? 55 : 25) ? 'kontra' : 'weiter';
    const n = state.bid.points; const made = f.own.filter((x) => (own ? x >= n : 157 - Math.min(157, x) >= n)).length / f.own.length; return (own ? made > 0.8 : made < 0.3) ? 'kontra' : 'weiter';
  }

  /** Differenzler: die Ansage, von der die eigenen Punkte im Mittel am wenigsten abweichen. */
  function chooseGuess({ seat: me, level, rng, sample, game: rules, ms }) {
    const state = sample(); prepare(state, me, rules, false); contract(state, state.game, rules); mine.fill(0); put(mine, 0, state.hands[me]); const rough = alone(mine, 0); const clip = (n) => Math.max(0, Math.min(157, Math.round(n)));
    if (level < 3) return `ansage:${clip(rough + (rng() + rng() - 1) * (level === 1 ? 35 : 10))}`;
    const g = fresh(); let best = rough; let least = 1e9; const span = level > 3 ? ms * 0.85 : 130; const stop = performance.now() + span; const worlds = worldsFor(sample, state, Math.min(PROFI.most, Math.round(150 * span / 130)), rng); contract(state, state.game, rules); const base = table(state); base.turn = state.first;
    for (let d = -24; d <= 24; d += 6) {
      const n = clip(rough + d); let off = 0; let k = 0; const until = stop - span * (24 - d) / 60; for (const w of worlds) { if (k >= 30 && performance.now() > until) break; k++; cur.set(w); copy(base, g); lay(g, rng); g.guess[me] = n; finishGame(g, rng, 4); off += Math.abs(g.got[me] - n); }
      off /= k; if (off < least) { least = off; best = n; }
    }
    return `ansage:${best}`;
  }

  return {
    top: 4,
    choose(ask) {
      const { view, legal, seat: me, level = 2, rng, sample, game: rules, ms = 1200 } = ask; const probe = ask.options?.probe?.[level]; if (level > 3) Object.assign(PROFI, START, probe); const can = (id) => legal.some((a) => a.id === id);
      if (view.phase === 'ansage') return chooseTrump(ask);
      if (view.phase === 'steigern') return chooseBid(ask);
      if (view.phase === 'schaetzen') return chooseGuess(ask);
      if (view.phase === 'kontra') return chooseKontra(ask);
      const state = sample();
      if (can('bedanken') && state.base[me & 1] + rules.worth(state, me & 1) >= state.goal && (level > 1 || rng() < 0.7)) return 'bedanken';
      if (can('weisen')) {
        // Haben die Gegner schon mehr gemeldet und kommt der Partner nicht mehr dran, verrät ein Weis nur Karten.
        const best = (p) => Math.max(0, ...(state.weis[p] || []).map((w) => w.points)); const top = best(me ^ 1 ? (me + 1) % 4 : 1); const foes = Math.max(best((me + 1) % 4), best((me + 3) % 4), top * 0); const own = rules.melds(state.hands[me], state.opt)[0].points;
        return state.opt.weisen !== 'alle' && foes > own && best((me + 2) % 4) < foes && state.weis[(me + 2) % 4] !== null ? 'still' : 'weisen';
      }
      const cards = legal.filter((a) => a.card); const skill = level > 3 ? { ...LEVEL[3], rounds: 1e7, ms: ms * 0.9 } : LEVEL[level] || LEVEL[2]; if (cards.length === 1) return cards[0].id;
      prepare(state, me, rules, !!skill.clever); contract(state, state.game, rules); if (KIND === 'gebot') TARGET = state.bid.points;
      const f = rules.factor(state); targets(state, f, [0, 1].map((t) => rules.worth(state, t) - (state.pts[t] + state.pts[t + 2]) * f));
      const id = (c) => `karte:${cardOf(c)}`;
      if (level === 1) { if (rng() < skill.slip) return rng.pick(cards).id; restart(state); const g = table(state); lay(g, rng); return id(habit(g, rng, skill.noise)); }
      if (level > 3 && !probe?.old) { return id(ponder(sample, state, me, rng, ms * 0.9).card); }
      const { card } = search(sample, state, rng, skill); return id(card);
    },
    /** Nur für Tests und Messungen */
    _lab: { PROFI, solve, settleExact, setDeal: () => { deal += 1; }, setTurn: (x) => { T = x; }, ponder, search, contract, fresh, copy, moves, L, play, habit, finishGame, RULES, num, cardOf, V, SEARCH, LEVEL },
  };
};
