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

  const fresh = () => ({ hand: new Int32Array(16), all: new Int32Array(4), got: new Int32Array(4), won: new Int32Array(4), none: new Int32Array(4), guess: new Int32Array(4), val: new Float64Array(4), step: 1, turn: 0, led: -1, best: -1, suit: -1, holder: -1, top: -1, sum: 0, played: 0, count: 0, done: false });
  function copy(a, b) { b.hand.set(a.hand); b.all.set(a.all); b.got.set(a.got); b.won.set(a.won); b.none.set(a.none); b.guess.set(a.guess); b.step = a.step; b.turn = a.turn; b.led = a.led; b.best = a.best; b.suit = a.suit; b.holder = a.holder; b.top = a.top; b.sum = a.sum; b.played = a.played; b.count = a.count; b.done = a.done; }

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
      if (s !== g.led && (s !== T || g.led === T)) g.none[p] |= 1 << g.led;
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

  function prepare(state, me, rules, clever, wise = false) {
    const { log, game } = state; const others = [0, 1, 2, 3].filter((p) => p !== me); was.fill(0); may.fill(511); for (const x of log) put(was, x.seat, [x.card]);
    const t = game && rules.trumpOf(game); let lead = null; let top = -1;
    log.forEach((x, i) => {
      const s = x.card[0]; if (i % 4 === 0) { lead = s; top = -1; }
      if (s !== lead && (s !== t || lead === t)) may[x.seat * 4 + SUITS.indexOf(lead)] = lead === t ? 1 << PLAIN.indexOf('J') : 0;
      if (s === t) { const k = TRUMPS.indexOf(x.card[1]); if (lead !== t && k < top && state.opt.untertrumpf !== 'frei') for (const q of SUITS) if (q !== t) may[x.seat * 4 + SUITS.indexOf(q)] = 0; top = Math.max(top, k); }
    });
    const list = rules.contracts(state); const left = state.sheet ? [0, 1].map((x) => rules.choices(state, x)) : null;
    know = { wise, state, me, rules, others, list, left, clever, quiet: others.filter((p) => state.opt.weisen !== 'ohne' && state.weis[p]?.length === 0), push: state.pushed ? state.first : -1 };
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
    const g = fresh(); g.step = state.step; g.turn = state.turn; g.count = state.winners.length; for (let p = 0; p < 4; p++) { g.got[p] = state.pts[p]; g.won[p] = state.tricks[p]; g.guess[p] = state.guess[p] ?? 0; g.none[p] = 0; if (p !== know.me) for (let s = 0; s < 4; s++) if (!(may[p * 4 + s] & ~(1 << PLAIN.indexOf('J')))) g.none[p] |= 1 << s; }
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

  /* ---------------------------------------------------------------- Profi: gelernte Spielweise */
  /**
   * heat: wie entschieden in gedachten Runden gespielt wird (je Punkt Unterschied) · trust, doubt: wie viel eine gespielte Karte über das Blatt verrät und wie oft jemand ganz anders denkt ·
   * share: Anteil der Zeit für die Verteilungen · wide: Neugier im Baum · cut, least: ab so vielen Durchgängen scheidet aus, wer so viele Standardfehler zurückliegt ·
   * flat: Um so viele Punkte gehen Spiele ohne Trumpf besser aus als vorhergesagt · most, rounds: so viele Verteilungen und Durchgänge höchstens (für Tests, sonst entscheidet die Uhr)
   */
  const PROFI = { heat: 0.12, trust: 0.8, doubt: 0.1, share: 0.25, wide: 0.35, cut: 2.6, least: 24, table: 1, flat: 15, wise: 1, most: 4000, rounds: 1e7 }; const START = { ...PROFI };
  /*
   * Eine Karte bekommt die Summe weniger Zahlen aus einer Tabelle, je Blickwinkel eine Zeile. Die Tabelle stammt aus einigen Tausend Runden der Suche
   * gegen sich selbst: Um wie viele Punkte war welche Karte besser als die anderen? Damit spielen alle in den gedachten Runden, und damit prüft Stufe 4,
   * ob ein Blatt zu dem passt, was sein Besitzer gelegt hat. Jeder sieht dabei nur, was er am Tisch auch sähe.
   */
  const NT = 8; let TOP = 0; const room = (size) => { const o = TOP; TOP += size; return o; }; const least = (a, b) => (a < b ? a : b);
  const A1 = room(3 * 6 * 6 * 4 * 2); const A2 = room(3 * 9 * 6 * 2); const A3 = room(3 * 4 * 9 * 5 * 2); const A4 = room(3 * 4 * 2 * 3 * 2 * 2 * 2); const A5 = room(3 * 9 * 4 * 2 * 3); const A6 = room(3 * 4 * 6 * 3 * 2); const A7 = room(3 * 5 * 6 * 2 * 2);
  const F1 = room(5 * 3 * 3 * 4 * 4 * 2); const F2 = room(5 * 6 * 6 * 3 * 3); const F3 = room(5 * 9 * 5 * 3 * 3); const F4 = room(5 * 4 * 3 * 3 * 4); const F5 = room(5 * 5 * 6 * 4 * 3); const F6 = room(5 * 9 * 4 * 3); const F7 = room(5 * 9 * 9 * 3 * 3); const HINT = room(2 * 9 * 2);
  const LEARNED = [0.24179, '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AwAA/QAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA5AAA9AAA+AAACgAA7QAA7gAA+QAA+gAA9gAA8gAA9wAACQAA+AAA+gAAAwAAAAAABAAA/QAABQAABAAACwAADwAAFgAAAAAA8AAA/wAAEwAA/wAA9AAAAgAAFgAAEQAA8gAA+AAAAAAADAAA9AAA9wAACAAAAAAA9AAA8AAABQAABwAA9AAA+AAA/wAAFgAABwAAMgAABgAAAAAABgAACgAADAAAAAAA/QAA/AAA/QAAAAAA9QAA+wAAAgAAAAAA7wAA+AAA+AAABAAA7wAA7QAA/QAA/gAA9gAACQAA/QAAAAAA+gAA/wAA9wAAAAAA/wAADQAADAAAAAAA+gAABAAABwAAAgAA7wAA+QAA+AAABgAA9wAA8wAA/gAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA9gAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA7wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACBEA6vsAAggAAgAABRYAEAAAFAQA+wAABAUAEf0ABA4AAAAAEAMADwQA+gEAAPQAARIABf4ABf0AAAAABv4A9vwA/wYAAAAA/wAADwAA7AAAAAAA/wAA+QAA2wAAAAAAAwAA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/gAA/AAAAwAACwAADQAA+AAAAgAABAAA9gAABAAADQAA8wAABgAABQAA/wAABQAAAAAA8AAABwAABwAA/gAABAAADQAAAQAADQAAAgAA/gAABwAA+AAABQAABAAACwAA+AAACAAAAQAABQAABwAABAAA+QAABwAABQAA+QAA/wAAAwAA+AAAAAAA+wAACgAACQAABAAABgAA9QAABQAADwAAAwAA9gAACgAAAQAA/QAAEgAADgAA/gAABQAAFQAA/QAADwAAGwAA+AAA8QAABAAACgAA/gAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA9gAAAAAA+gAAAAAAAAAA9gAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAABAAAAAAAAAAA+gAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/foKDAf//f8C+vv99xD+/AEB+/QH6gL+/hAL+Pb+/AQA/QIOBhD7BPgG/P4JAAECBwL7AAAKBgIAD/8N+fb2BAkC+v4KA/71GhX2AfDuAPvl9wEO//n8BAT89fUGCQQEDQT7/usEDQb68wL//Pn/EgUJAwcEDQv7+/0K/P/2//8AEf8CCgT+CgP/A/8CBfkECAIEAwL2AgQNERHr7fn5+PcB+/vz/v8BBAryAfz/AwQCCf/8/vv/EAcKBwb2+/QFCQkCAQn9EQr9+vkC+QAOAAQDBQT9+QYNCgf69QMI6/YKBgwPAwH8Ag4IFBEC9vPv/ADyAv38Bf4E9AIB9voPEAUG///5+PgLDwEF9f77+foDGQAF8gAAC/sAGQEC/BAQ+wQEDgj9/eoBBwb5EAEA+/oGDgMAHAj4+wADBwXq8/b2Ag/xAgL//AL7/Pr0+fgBAwX9+/4DA/L9BAQL+QD5//T6+QL9+Ab/FAcCEvsH+wL7/vgDAgP9Av4ACQMKAv8IAf8CCwkMBPwD/f4GIBTu7wDxCAgO/fcI//76AAH79Pv//v/9/AP++f0JAP3/BgUC+ff/BfwG/wMFEf34AgL+/AAAARsH/QMG+f8BAwn9BwP8AwUBCwQDAv8FAAb3Duzy+/kA+vkI+v8BAPz4/v769/76APwC/f3/+AsA/PsC/vsC8QD4/voAAwUAAAQE6/UI+QME+/kBA/v8+wT/9/sA/QIC/AEP+vr/8wMBAAIA/QUI+QP/APzy9AAJ+/34A/wC9/8F/gH9Bf4E9/wF+f8EBfwD9gQC/v/8Bv4CBf/98AEAAAQC9/0G8/8HAwAFAAH6+AUFAwL+BgL++QT/BAP79v/w9QIABQX0+AEFCf78AP369gIDAfv9/vsD9QD+C/7/9/8B9wEABf8C/v3/AP7+AP8DAQEAAv0BBv8H+gABAQH/Cv8J/AUE/wEIBQb8BgQG//70Awb4+wH5Av0C/QH/Av4C/QL+A/0F+wAA/QT9BP8C/wP/Av4D/QP+AgAA'];
  let TAB = LEARNED ? Float32Array.from(atob(LEARNED[1]), (x) => (x.charCodeAt(0) << 24 >> 24) * LEARNED[0]) : null; const CC = new Uint8Array(36); const CV = new Float64Array(36); const CI = new Int32Array(36 * NT); let CN = 0;
  const VC = (v) => (v < 2 ? 0 : v < 5 ? 1 : v < 12 ? 2 : 3); const PC = (v) => (v < 5 ? 0 : v < 13 ? 1 : v < 23 ? 2 : 3);
  /** Bewertet alle erlaubten Karten des Sitzes am Zug in Punkten: CC Karten, CV Werte, CI die benutzten Zeilen. */
  function gauge(g) {
    const liked = weigh(g); CN = 0; if (KIND === 'allein' || (!(TAB && PROFI.table) && !gauge.rows)) { for (let s = 0; s < 4; s++) for (let x = L[s]; x; x &= x - 1) { const c = s * 9 + low(x); CC[CN] = c; CV[CN++] = mark[c]; } return CN; }
    const p = g.turn; const b = p * 4; const { hand, all, led, none, count: ph } = g; const down = T < 0 && DOWN[ph]; const role = (p & 1) === DECL ? 0 : 1; const pal = p ^ 2; const ns = T < 0 ? 0 : least(BITS[hand[b + T]], 4); const to = T < 0 ? 0 : least(BITS[all[T] & ~hand[b + T]], 5); const t3 = to === 0 ? 0 : to < 3 ? 1 : 2;
    if (led < 0) {
      for (let s = 0; s < 4; s++) {
        if (!L[s]) continue; const own = hand[b + s]; const others = all[s] & ~own; const len = BITS[own]; const o = least(BITS[others], 8); const m = T < 0 ? 2 : s === T ? 1 : 0; let foeOut = 0; for (let k = 1; k < 4; k += 2) if (none[(p + k) & 3] >> s & 1 && (T < 0 || !(none[(p + k) & 3] >> T & 1))) foeOut++; const palOut = none[pal] >> s & 1;
        for (let x = L[s]; x; x &= x - 1) {
          const k = low(x); const r = down ? 8 - k : k; const up = least(BITS[others & (down ? under(k) : over(k))], 5); const dn = least(BITS[others & (down ? over(k) : under(k))], 5); const u4 = least(up, 3); const i = CN * NT; const v = VC(V[s * 9 + k]);
          CI[i] = A1 + (((m * 6 + up) * 6 + dn) * 4 + least(len - 1, 3)) * 2 + role; CI[i + 1] = A2 + ((m * 9 + r) * 6 + least(len, 6) - 1) * 2 + role; CI[i + 2] = A3 + (((m * 4 + u4) * 9 + o) * 5 + ns) * 2 + role; CI[i + 3] = A4 + (((((m * 4 + u4) * 2 + palOut) * 3 + foeOut) * 2 + (to ? 1 : 0)) * 2 + (ns ? 1 : 0)) * 2 + role;
          CI[i + 4] = A5 + (((m * 9 + ph) * 4 + u4) * 2 + role) * 3 + t3; CI[i + 5] = A6 + (((m * 4 + v) * 6 + up) * 3 + t3) * 2 + role; CI[i + 6] = A7 + (((m * 5 + ns) * 6 + to) * 2 + role) * 2 + (up ? 0 : 1); CI[i + 7] = HINT + ph * 2 + (s * 9 + k === liked ? 1 : 0); CC[CN++] = s * 9 + k;
        }
      }
    } else {
      const { suit, best, holder, played } = g; const lit = all[suit] & ~hand[b + suit] & (T < 0 && down ? under(best) : over(best)); const later = 3 - played; const open = later === 3 || later === 1 || (later === 2); const foeLater = later > 0; const firm = !foeLater || (!lit && (suit === T || !to)); void open; const hold = holder === pal ? (firm ? 2 : 1) : 0; const pot = PC(g.sum); const m = T < 0 ? 2 : led === T ? 1 : 0; const bk = down ? 8 - best : best;
      for (let s = 0; s < 4; s++) {
        if (!L[s]) continue; const own = hand[b + s]; const others = all[s] & ~own; const len = least(BITS[own], 5) - 1; const beat = s === suit ? L[s] & (T < 0 && down ? under(best) : over(best)) : s === T ? L[s] : 0; const rest = L[s] & ~beat;
        for (let x = L[s]; x; x &= x - 1) {
          const k = low(x); const wins = beat >> k & 1; const group = wins ? beat : rest; const type = s === led ? (wins ? 1 : 0) : s === T ? (wins ? 2 : 3) : 4; const r = down ? 8 - k : k; const up = least(BITS[others & (down ? under(k) : over(k))], 5); const dn = least(BITS[others & (down ? over(k) : under(k))], 5); const v = VC(V[s * 9 + k]);
          const lowest = down ? high(group) === k : low(group) === k; const highest = down ? low(group) === k : high(group) === k; const kind = lowest ? (highest ? 3 : 0) : highest ? 2 : 1; const i = CN * NT;
          CI[i] = F1 + ((((type * 3 + played - 1) * 3 + hold) * 4 + pot) * 4 + v) * 2 + role; CI[i + 1] = F2 + (((type * 6 + up) * 6 + dn) * 3 + hold) * 3 + played - 1; CI[i + 2] = F3 + (((type * 9 + r) * 5 + len) * 3 + m) * 3 + hold; CI[i + 3] = F4 + (((type * 4 + kind) * 3 + played - 1) * 3 + hold) * 4 + pot;
          CI[i + 4] = F5 + (((type * 5 + ns) * 6 + to) * 4 + pot) * 3 + m; CI[i + 5] = F6 + ((type * 9 + ph) * 4 + v) * 3 + hold; CI[i + 6] = F7 + (((type * 9 + bk) * 9 + r) * 3 + played - 1) * 3 + m; CI[i + 7] = HINT + 18 + ph * 2 + (s * 9 + k === liked ? 1 : 0); CC[CN++] = s * 9 + k;
        }
      }
    }
    for (let i = 0, k = 0; i < CN; i++) { let v = 0; if (TAB && PROFI.table) for (let j = 0; j < NT; j++) v += TAB[CI[k++]]; else v = mark[CC[i]]; CV[i] = v; } return CN;
  }
  /** Kleiner schneller Zufall mit festem Anfang, damit jede Karte dieselbe Runde sieht. */
  const dice = (seed) => { let x = seed | 0; return () => { x = (x + 0x6D2B79F5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  /** Würfelt eine Karte nach diesen Werten, die besseren viel häufiger. */
  function wise(g, r) {
    moves(g); const n = gauge(g); if (n < 2) return CC[0]; let top = CV[0]; for (let i = 1; i < n; i++) if (CV[i] > top) top = CV[i]; let sum = 0; for (let i = 0; i < n; i++) sum += CV[i] = Math.exp(PROFI.heat * (CV[i] - top));
    let x = r() * sum; for (let i = 0; i < n; i++) { x -= CV[i]; if (x < 0) return CC[i]; } return CC[n - 1];
  }
  function finishWise(g, r) { while (!g.done) { const c = wise(g, r); play(g, (c / 9) | 0, c % 9); } }

  const full = new Int32Array(16);
  /** Logarithmus der Chance, dass die anderen mit diesen Blättern (in cur) so gespielt hätten. */
  function playFits(g, moved, me, first, step) {
    for (let s = 0; s < 4; s++) { for (let p = 0; p < 4; p++) { const h = cur[p * 4 + s] | was[p * 4 + s]; full[p * 4 + s] = s === T ? CONV[h] : h; } g.all[s] = 511; }
    g.hand.set(full); g.none.fill(0); g.got.fill(0); g.won.fill(0); g.step = step; g.turn = first; g.led = -1; g.best = -1; g.suit = -1; g.holder = -1; g.top = -1; g.sum = 0; g.played = 0; g.count = 0; g.done = false; let sum = 0;
    if (KIND === 'allein') for (let p = 0; p < 4; p++) if (p !== me) { for (let s = 0; s < 4; s++) whole[s] = cur[p * 4 + s] | was[p * 4 + s]; g.guess[p] = know.state.opt.offen ? know.state.guess[p] : alone(whole, 0); }
    const heat = PROFI.heat * PROFI.trust;
    for (const c of moved) {
      if (g.turn !== me) { moves(g); const n = gauge(g); if (n > 1) { let top = CV[0]; let own = -1e9; for (let i = 0; i < n; i++) { if (CV[i] > top) top = CV[i]; if (CC[i] === c) own = CV[i]; } let all = 0; for (let i = 0; i < n; i++) all += Math.exp(heat * (CV[i] - top)); sum += Math.log((1 - PROFI.doubt) * Math.exp(heat * (own - top)) / all + PROFI.doubt / n); } }
      play(g, (c / 9) | 0, c % 9);
    }
    return sum;
  }
  /** Zieht mögliche Verteilungen, wägt sie nach dem Verlauf und liefert eine Auswahl, in der wahrscheinliche öfter vorkommen. */
  function crowd(sample, state, me, rng, until) {
    const moved = state.log.map((x) => num(x.card)); const g = fresh(); const need = [NEED[0], NEED[1]]; NEED[0] = NEED[1] = 1e9; const judging = PROFI.trust > 0 && state.log.some((x, i) => x.seat !== me && i < 32);
    const list = []; let high = -1e9; const most = judging ? PROFI.most : Math.min(PROFI.most, 600);
    for (let k = 0; k < most; k++) {
      if ((k & 7) === 7 && k > 15 && performance.now() > until) break; if (k % 100 === 0) { restart(k ? sample() : state); mix(40, rng); } else mix(8, rng);
      const w = judging ? playFits(g, moved, me, state.log[0].seat, state.step) : 0; if (w > high) high = w; list.push({ h: Int32Array.from(cur), w });
    }
    NEED[0] = need[0]; NEED[1] = need[1]; if (!judging) return list.map((x) => x.h);
    let all = 0; for (const x of list) all += x.w = Math.exp(x.w - high); const out = []; const size = 1024; let x = rng() * all / size; let c = 0; for (const e of list) { c += e.w; while (x < c && out.length < size) { out.push(e.h); x += all / size; } }
    for (let i = out.length - 1; i > 0; i--) { const j = rng.int(i + 1); const t = out[i]; out[i] = out[j]; out[j] = t; } return out;
  }
  const paid = new Float64Array(SIZE * 4);
  /**
   * Alle Karten bekommen dieselben Verteilungen, darunter wächst je Karte ein Baum: Jeder Mitspieler geht Zügen nach, die ihm bisher gut bekommen sind
   * oder die er nach der gelernten Spielweise gern macht, ohne die Karten der anderen zu kennen. Wer sichtlich zurückliegt, scheidet aus.
   * Liefert [{ c, n, mean }], die beste Karte zuerst, mean in Punkten.
   */
  function deep(worlds, board, rng, stop) {
    paid.fill(0, 0, used * 4); reset(); const g = fresh(); cur.set(worlds[0]); copy(board, g); lay(g, rng); moves(g); const k0 = gauge(g); const me = g.turn; let arms = []; let top = -1e9; for (let i = 0; i < k0; i++) top = Math.max(top, CV[i]);
    let all = 0; for (let i = 0; i < k0; i++) { const p = Math.exp(PROFI.heat * (CV[i] - top)); all += p; arms.push({ c: CC[i], kid: used++, p, got: [], sum: 0 }); } for (const a of arms) a.p /= all; const every = arms.slice(); const path = []; let n = 0; const { wide, cut, heat } = PROFI;
    for (; n < PROFI.rounds && arms.length > 1; n++) {
      if ((n & 1) && n > 5 && performance.now() > stop) break; const seed = rng.int(2 ** 31); const h = worlds[n % worlds.length];
      for (const arm of arms) {
        cur.set(h); copy(board, g); const r = dice(seed); lay(g, r); path.length = 0; let node = arm.kid; let grown = false; play(g, (arm.c / 9) | 0, arm.c % 9);
        while (!g.done) {
          if (grown || used >= SIZE - 2) { const c = wise(g, r); play(g, (c / 9) | 0, c % 9); continue; }
          moves(g); const k = gauge(g); const p = g.turn; if (k === 1) { play(g, (CC[0] / 9) | 0, CC[0] % 9); continue; }
          let most = CV[0]; for (let i = 1; i < k; i++) if (CV[i] > most) most = CV[i]; let sum = 0; for (let i = 0; i < k; i++) sum += CV[i] = Math.exp(heat * 0.5 * (CV[i] - most)); const root = Math.sqrt(seen[node] + 1); const mean = seen[node] ? paid[node * 4 + p] / seen[node] : 0; let best = 0; let score = -1e9;
          for (let i = 0; i < k; i++) { const q = kids[node * 36 + CC[i]]; const m = q ? seen[q] : 0; const v = (m ? paid[q * 4 + p] / m : mean - 0.02) + wide * CV[i] / sum * root / (1 + m); if (v > score) { score = v; best = i; } }
          const at = node * 36 + CC[best]; let kid = kids[at]; if (!kid) { kid = kids[at] = used++; grown = true; } path.push(kid); node = kid; const c = CC[best]; play(g, (c / 9) | 0, c % 9);
        }
        const v = g.val[me]; arm.got.push(v); arm.sum += v; path.push(arm.kid); for (const q of path) { seen[q] += 1; for (let i = 0; i < 4; i++) paid[q * 4 + i] += g.val[i]; }
      }
      if (n + 1 >= PROFI.least && (n & 7) === 7) { const lead = arms.reduce((a, b) => (b.sum > a.sum ? b : a)); arms = arms.filter((a) => { if (a === lead) return true; let v = 0; const m = (lead.sum - a.sum) / (n + 1); for (let i = 0; i <= n; i++) v += (lead.got[i] - a.got[i] - m) ** 2; return m < cut * Math.sqrt(v / n / (n + 1)) || (v === 0 && n < 40); }); }
    }
    deep.rounds = n; deep.list = every.map((a) => ({ c: a.c, n: a.got.length, mean: 160 * a.sum / Math.max(1, a.got.length), p: a.p })).sort((a, b) => b.n - a.n || b.mean - a.mean || b.p - a.p); return deep.list;
  }
  /** Karte der Stufe 4: erst glaubhafte Verteilungen, dann die Suche. */
  function ponder(sample, state, me, rng, ms) {
    const start = performance.now(); const worlds = crowd(sample, state, me, rng, start + ms * PROFI.share); const list = deep(worlds, table(state), rng, start + ms); ponder.list = list; ponder.rounds = deep.rounds; ponder.worlds = worlds.length; return list[0];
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
      if (know.wise) finishWise(g, rng); else finishGame(g, rng, 4); const t = me & 1; const a = g.got[t] + g.got[t + 2]; const n = g.won[t] + g.won[t + 2]; const x = a + (n === 9 ? EXTRA[t] : 0); own.push(x); lead += x - (157 - a + (n === 0 ? EXTRA[1 - t] : 0));
    }
    const tilt = know.wise && type.length > 1 ? ((seat ^ me) & 1 ? -PROFI.flat : PROFI.flat) : 0; return { type, lead: lead / own.length + tilt, own: tilt ? own.map((x) => Math.max(0, x + tilt / 2)) : own };   // Spiele ohne Trumpf gehen für den, der sie wählt, besser aus als vorhergesagt
  }
  function worldsFor(sample, state, n, rng) { const out = []; restart(state); mix(60, rng); for (let i = 0; i < n; i++) { if (i % 60 === 59) { restart(sample()); mix(40, rng); } else mix(12, rng); out.push(Int32Array.from(cur)); } return out; }

  function chooseTrump({ legal, seat: me, level, rng, sample, game: rules, ms }) {
    const state = sample(); const types = legal.filter((a) => a.id.startsWith('trumpf:')).flatMap((a) => (a.id === 'trumpf:slalom' ? ['slalomo', 'slalomu'] : [a.id.slice(7)])); const idOf = (type) => (legal.some((a) => a.id === `trumpf:${type}`) ? `trumpf:${type}` : 'trumpf:slalom'); const push = legal.some((a) => a.id === 'schieben');
    prepare(state, me, rules, level > 2, level > 3 && PROFI.wise); mine.fill(0); put(mine, 0, state.hands[me]); const left = types.length;
    const quick = types.map((type) => ({ type, v: gain(state, rules, type, rate(mine, 0, type) + (level === 1 ? (rng() + rng() - 1) * 45 : 0), left) })).sort((a, b) => b.v - a.v);
    if (level < 3) return push && quick[0].v < (state.sheet ? 25 : PUSH) * (level === 1 ? 0.75 : 1) ? 'schieben' : idOf(quick[0].type);
    // Die eigenen Weise zählen mit dem Faktor mit
    const bonus = state.opt.weisen !== 'ohne' && !state.opt.weiseinfach ? rules.melds(state.hands[me], state.opt).reduce((n, w) => n + w.points, 0) : 0; const extra = (type) => (bonus ? rules.factorOf(state, type) * bonus * (bonus > 20 ? 0.8 : 0.35) : 0);
    const bonusOf = (type) => (level > 3 && type.length > 1 ? PROFI.flat : 0); const start = performance.now(); const more = level > 3 ? ms * 0.85 / 130 : 1; const worlds = worldsFor(sample, state, Math.min(PROFI.most, Math.round(260 * more)), rng); const few = quick.slice(0, 4); const slot = 110 * more / (few.length + 1); const list = few.map((q, i) => { const f = forecast(state, me, q.type, me, worlds, rng, start + 20 * more + slot * (i + 1)); return { id: idOf(q.type), v: gain(state, rules, q.type, f.lead, left) + extra(q.type) }; });
    if (push) {
      // Schieben: In jeder gedachten Verteilung wählt der Partner nach seinem Blattwert.
      const mate = (me + 2) % 4; const by = {}; for (const w of worlds) { let best = types[0]; let most = -1e9; for (const type of types) { const v = gain(state, rules, type, rate(w, mate * 4, type) + bonusOf(type), left); if (v > most) { most = v; best = type; } } (by[best] ||= []).push(w); }
      state.pushed = true; let sum = 0; for (const type in by) { sum += by[type].length * (gain(state, rules, type, forecast(state, me, type, mate, by[type], rng, start + 130 * more).lead, left) + extra(type)); } state.pushed = false; list.push({ id: 'schieben', v: sum / worlds.length });
    }
    return list.sort((a, b) => b.v - a.v)[0].id;
  }

  /** Sidi Barrani: Was brächte ein Gebot, was das Passen? Erst kommt das Spiel, dann (chosen) die Punktzahl. */
  function chooseBid({ legal, seat: me, level, rng, sample, game: rules, ms }) {
    const state = sample(); prepare(state, me, rules, level > 2, level > 3 && PROFI.wise); mine.fill(0); put(mine, 0, state.hands[me]);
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
    const state = sample(); prepare(state, me, rules, level > 1, level > 3 && PROFI.wise); const worlds = worldsFor(sample, state, level === 1 ? 20 : 160, rng); const f = forecast(state, me, state.game.type, state.game.seat, worlds, rng); const own = (state.game.seat & 1) === (me & 1);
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
      if (level > 3 && !probe?.old) { return id(ponder(sample, state, me, rng, ms * 0.9).c); }
      const { card } = search(sample, state, rng, skill); return id(card);
    },
    /** Nur für Tests und Messungen */
    _lab: { PROFI, HINT, NT, CC, CI, CV, gauge, TOP: () => TOP, setTable: (t) => { TAB = t; }, deep, ponder, crowd, table, contract, fresh, copy, moves, L, play, habit, finishGame, RULES, num, cardOf, V, SEARCH, LEVEL, prepare, worldsFor, forecast, rate, lay, setWorld: (h) => cur.set(h), know: () => know, search },
  };
};
