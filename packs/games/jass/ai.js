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
 *  5. Profi (Stufe 4): Verteilungen zählen mehr, wenn die gespielten Karten zu ihnen passen (crowd). Alle Karten werden in
 *     denselben Verteilungen geprüft, darunter wächst je Karte ein Baum (deep). In den gedachten Runden spielen alle nach einer
 *     gelernten Tabelle (gauge), im Differenzler nach Faustregel. So sagt sie auch voraus, was welcher Trumpf bringt.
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
   * heat, soft: wie entschieden in gedachten Runden gespielt wird (je Punkt Unterschied), mit der Tabelle und nach Faustregel · trust, doubt: wie viel eine gespielte Karte über das Blatt verrät und wie oft jemand ganz anders denkt ·
   * share: Anteil der Zeit für die Verteilungen · wide: Neugier im Baum · cut, least: ab so vielen Durchgängen scheidet aus, wer so viele Standardfehler zurückliegt ·
   * flat: Um so viele Punkte gehen Spiele ohne Trumpf besser aus als vorhergesagt · most, rounds: so viele Verteilungen und Durchgänge höchstens (für Tests, sonst entscheidet die Uhr)
   */
  const PROFI = { heat: 0.4, soft: 0.12, trust: 0.45, doubt: 0.1, share: 0.25, wide: 0.35, cut: 2.6, least: 24, flat: 15, most: 4000, rounds: 1e7 };
  /*
   * Eine Karte bekommt die Summe weniger Zahlen aus einer Tabelle, je Blickwinkel eine Zeile. Die Tabelle stammt aus einigen Tausend Runden der Suche
   * gegen sich selbst: Um wie viele Punkte war welche Karte besser als die anderen? Damit spielen alle in den gedachten Runden, und damit prüft Stufe 4,
   * ob ein Blatt zu dem passt, was sein Besitzer gelegt hat. Jeder sieht dabei nur, was er am Tisch auch sähe.
   */
  const NT = 8; let TOP = 0; const room = (size) => { const o = TOP; TOP += size; return o; }; const least = (a, b) => (a < b ? a : b);
  const A1 = room(3 * 6 * 6 * 4 * 2); const A2 = room(3 * 9 * 6 * 2); const A3 = room(3 * 4 * 9 * 5 * 2); const A4 = room(3 * 4 * 2 * 3 * 2 * 2 * 2); const A5 = room(3 * 9 * 4 * 2 * 3); const A6 = room(3 * 4 * 6 * 3 * 2); const A7 = room(3 * 5 * 6 * 2 * 2);
  const F1 = room(5 * 3 * 3 * 4 * 4 * 2); const F2 = room(5 * 6 * 6 * 3 * 3); const F3 = room(5 * 9 * 5 * 3 * 3); const F4 = room(5 * 4 * 3 * 3 * 4); const F5 = room(5 * 5 * 6 * 4 * 3); const F6 = room(5 * 9 * 4 * 3); const F7 = room(5 * 9 * 9 * 3 * 3); const HINT = room(2 * 9 * 2);
  const LEARNED = [0.27648, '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AAAA9gAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA5QAA8QAA/wAAAAAA8QAA7wAA9QAA+wAA/AAA+gAA+wAAAQAA/AAA+wAAAQAABAAABAAAAQAAAgAABwAADAAACwAADAAABwAA8AAAAAAADwAAIAAA9AAA/gAACAAAEAAA7wAA9gAA+QAADwAA8AAA9QAA9QAAAgAA9AAA+gAA+gAAEQAA+QAA/AAABQAADAAA7gAAAAAACQAAAAAAAwAADAAAAwAAAwAA+wAA/wAABgAAAAAA+AAA/AAAAwAAEAAA8gAA9gAA/QAAAAAA8gAA9gAA/QAACAAABQAAGgAACgAAAAAABQAAEgAACwAAAAAAAgAADAAACAAAAAAA+gAAAgAAAwAACgAA9wAA+QAAAQAAAAAA9wAA+wAAAwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA+AAA7gAACQAA+AAA5AAAAAAAAAAA/gAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/wAAAAAA+QAAAAAAAAAA9gAAAAAA/AAAAgAAAAAAAAAA/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/kA/BEACPgAAgEACf4ABv8ABwQA+A0AAgwABf8A+/0A9/8ABRIACQUA9/wA/fsA/woABQYAAQAAAPwAAQoAAAMA+PkA+gUAAgAAAgAAAgAA9QAA/wAAAwAAAgAA6QAABgAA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BAAA+wAABAAABAAABAAA+QAAAwAABwAA/AAAAwAAAAAAAwAAAQAABAAAAgAABwAAAQAA/gAABwAA/wAA/AAACAAAAgAA/AAACAAAAAAA/QAABQAA+QAA/wAABQAA/QAA/AAACQAAAwAA/gAABAAA/wAA/wAABgAABAAA/gAABAAAAgAA+QAACwAA9wAAAAAA/QAA+wAABwAADgAA+AAAAQAAAwAA9AAAAgAACwAA/QAABQAACAAA+wAABAAACwAABAAABwAAAwAA/wAAAgAADAAADAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAA+AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA7QAA/AAAAAAAAAAA/gAAAAAAAAAABQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/AAA/gAAAAAA6wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEgAA+gAAAAAACwAA/wAAAAAAAAAA+wAAAAAA/AAAAgAAAAAA+wAA+QAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA+QAAAAAAAAAABQAAAAAAAAAA/QAAAAAAAwAA/gAAAAAAAAAA/gAAAAAA+QAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/wAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAQAA7gAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABgAAAwAAAAAAAAAABQAAAAAACQAAAAAAAAAA/QAAEwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA9AAA+AAAAAAAAAAA7QAAAAAAAAAAAAAA+fsAAgIC9/8A+PwJDAkH+/8G+fwGBwoB+P0H9/r/CwoDAwgDEhYC/fQM9Ab++wECCAT7/PoHAAEBAQMG9gb9CAz7BgL19wkHGx/y9u7wAvDo//YBBP///AIB/vQCBAX++gYC/PQDBgYD/AL+//QEBggCAPkDExAE/vgF+foDA/sGGQUA/QACAvr+CAUJ/QMFCf/8AgICAQv+IBLy9vPu/gH1+fv/BP33//8C/fgABgL+/wP6/Pn/AwMIAQEI+/X+AAQAAQT/DREA//oLAAYB/PwCBAoCBAICAwEDEQEEBwj/CgIDA/wACQMFGRT8+vDyAAz2/PoA/fv//P4A/vkCAv4A/PoF/v7///8AAP/++/v//v8CAQMDDQP++vsJ9/8DAf4ABQED+QH9AQABAP8E/AD/CgAGAAL9AfsHHwj68v/yAgn0/fkBBP7+9gEFAPUAAwMA9f39Aff/BQUF9Pr//fn/DAL+9f8FEwYD//8E8v/8AvYCAgX/9QYEBfoBBgYH8w0ECP8CBAb+/AEEFRD59v34/gHz+P7+AP3///z4+/r/APn/+/r9+/v/APkF/P/++v4AA/oC//wDCQMA/fkE9v77+/oA+gABAfkG/fsGBP4C/v8CAf4AAP0BBgUIEAMB8PjyAgMA+AL9Av/8+gD/9v8AAQD7+gH69v/9AP4B+/sA8/0EAf///AD+CQcB+/0I+QD++P//AQD/+QAF9wADA/8F/AQC/gMCAAIE/gYHEAL8+AL5/wL8+f8DA/z6AggA8/8AAvz9AQgA9/3/B/wBBAcC9f4BA/4BAAYBAwAA/v0I/Qz++v0CBwAAAgkF/P4DAQADAQwD/QH/AAEBAg4EB//69gD7AxPy/AP/Bv3//f//+AICBv76/f4A9wEAA/oC//4E9v8CAv7///7/Af8C//sD/f7+9/8BA/8DAf8F+f8BBQECAwAC/wMEBgYFAwME/vv2+gv4BQf2AP8B/gH+Af4C/gL9Av4C/gAA/wL/Av8D/gT/A/4D/wL/AQAA'];
  let TAB = LEARNED ? Float32Array.from(atob(LEARNED[1]), (x) => (x.charCodeAt(0) << 24 >> 24) * LEARNED[0]) : null; const CC = new Uint8Array(36); const CV = new Float64Array(36); const CI = new Int32Array(36 * NT); let CN = 0;
  const VC = (v) => (v < 2 ? 0 : v < 5 ? 1 : v < 12 ? 2 : 3); const PC = (v) => (v < 5 ? 0 : v < 13 ? 1 : v < 23 ? 2 : 3);
  /** Bewertet alle erlaubten Karten des Sitzes am Zug in Punkten: CC Karten, CV Werte, CI die benutzten Zeilen. */
  function gauge(g) {
    const liked = weigh(g); CN = 0; if (KIND === 'allein' || !TAB) { for (let s = 0; s < 4; s++) for (let x = L[s]; x; x &= x - 1) { const c = s * 9 + low(x); CC[CN] = c; CV[CN++] = mark[c]; } return CN; }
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
    for (let i = 0, k = 0; i < CN; i++) { let v = 0; if (TAB) for (let j = 0; j < NT; j++) v += TAB[CI[k++]]; else v = mark[CC[i]]; CV[i] = v; } return CN;
  }
  /** Kleiner schneller Zufall mit festem Anfang, damit jede Karte dieselbe Runde sieht. */
  const dice = (seed) => { let x = seed | 0; return () => { x = (x + 0x6D2B79F5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const warm = () => (TAB && KIND !== 'allein' ? PROFI.heat : PROFI.soft);
  /** Würfelt eine Karte nach diesen Werten, die besseren viel häufiger. */
  function wise(g, r) {
    moves(g); const n = gauge(g); if (n < 2) return CC[0]; const heat = warm(); let top = CV[0]; for (let i = 1; i < n; i++) if (CV[i] > top) top = CV[i]; let sum = 0; for (let i = 0; i < n; i++) sum += CV[i] = Math.exp(heat * (CV[i] - top));
    let x = r() * sum; for (let i = 0; i < n; i++) { x -= CV[i]; if (x < 0) return CC[i]; } return CC[n - 1];
  }
  function finishWise(g, r) { while (!g.done) { const c = wise(g, r); play(g, (c / 9) | 0, c % 9); } }

  const full = new Int32Array(16);
  /** Logarithmus der Chance, dass die anderen mit diesen Blättern (in cur) so gespielt hätten. */
  function playFits(g, moved, me, first, step) {
    for (let s = 0; s < 4; s++) { for (let p = 0; p < 4; p++) { const h = cur[p * 4 + s] | was[p * 4 + s]; full[p * 4 + s] = s === T ? CONV[h] : h; } g.all[s] = 511; }
    g.hand.set(full); g.none.fill(0); g.got.fill(0); g.won.fill(0); g.step = step; g.turn = first; g.led = -1; g.best = -1; g.suit = -1; g.holder = -1; g.top = -1; g.sum = 0; g.played = 0; g.count = 0; g.done = false; let sum = 0;
    if (KIND === 'allein') for (let p = 0; p < 4; p++) if (p !== me) { for (let s = 0; s < 4; s++) whole[s] = cur[p * 4 + s] | was[p * 4 + s]; g.guess[p] = know.state.opt.offen ? know.state.guess[p] : alone(whole, 0); }
    const heat = warm() * PROFI.trust;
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
    const heat = warm(); const { wide, cut } = PROFI; let all = 0; for (let i = 0; i < k0; i++) { const p = Math.exp(heat * (CV[i] - top)); all += p; arms.push({ c: CC[i], kid: used++, p, got: [], sum: 0 }); } for (const a of arms) a.p /= all; const every = arms.slice(); const path = []; let n = 0; 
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
    prepare(state, me, rules, level > 2, level > 3); mine.fill(0); put(mine, 0, state.hands[me]); const left = types.length;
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
    const state = sample(); prepare(state, me, rules, level > 2, level > 3); mine.fill(0); put(mine, 0, state.hands[me]);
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
    const state = sample(); prepare(state, me, rules, level > 1, level > 3); const worlds = worldsFor(sample, state, level === 1 ? 20 : 160, rng); const f = forecast(state, me, state.game.type, state.game.seat, worlds, rng); const own = (state.game.seat & 1) === (me & 1);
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
      const { view, legal, seat: me, level = 2, rng, sample, game: rules, ms = 1200 } = ask; const can = (id) => legal.some((a) => a.id === id);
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
      if (level > 3) { return id(ponder(sample, state, me, rng, ms * 0.9).c); }
      const { card } = search(sample, state, rng, skill); return id(card);
    },
    /** Nur für Tests und Messungen */
    _lab: { PROFI, HINT, NT, CC, CI, CV, gauge, TOP: () => TOP, setTable: (t) => { TAB = t; }, deep, ponder, crowd, table, contract, fresh, copy, moves, L, play, habit, finishGame, RULES, num, cardOf, V, SEARCH, LEVEL, prepare, worldsFor, forecast, rate, lay, setWorld: (h) => cur.set(h), know: () => know, search },
  };
};
