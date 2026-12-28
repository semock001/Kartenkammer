/*
 * KI für Poker. Drei Stufen:
 *   1  spielt fast jedes Blatt mit und geht zu oft mit. Setzt selbst nur mit guten Karten.
 *   2  wählt ihre Startblätter aus und kennt Topfchancen, rechnet aber gegen irgendein Blatt:
 *      Dass eine Erhöhung etwas bedeutet, merkt sie kaum.
 *   3  schätzt für jeden Gegner, welche Blätter zu seinen bisherigen Zügen passen, und rechnet
 *      dagegen. Für jede Einsatzhöhe wägt sie ab: Wie oft steigen alle aus, und was gewinne ich
 *      sonst? Bluffs entstehen dabei von selbst, dort wo sie sich lohnen. Wer nie aussteigt, wird
 *      nicht geblufft: Dafür führt sie Buch, wie jeder an diesem Tisch spielt.
 *
 * Die KI liest nur ihr eigenes Blatt und was am Tisch zu sehen war: sample() würfelt alles andere
 * neu aus, und diese Karten benutzt sie nie. Ihr Zufall hängt an der Lage und am eigenen Blatt.
 * So führt dieselbe Lage immer zum selben Zug, und für die anderen bleibt er unvorhersehbar.
 *
 * Für Texas Hold'em rechnet sie mit allen 1326 Blättern (plainField). Für jede andere Spielweise würfelt sie
 * einige hundert Blätter aus den Karten, die sie nicht sieht, und misst deren Stärke an denselben gedachten
 * Fortsetzungen wie die eigene (wideField). Danach denken beide gleich.
 */
export default (kit, tune) => {
  const T = {
    trials: 1500,                     // Stichproben je Entscheidung
    runs: 36,                         // Fortsetzungen, um ein Blatt auf dem Flop einzuschätzen
    base: 0.15, slope: 0.7, soft: 0.07,  // ab welcher Stärke geht jemand bei welchem Preis noch mit
    most: 1.1,                        // höher als so viele Töpfe setzt sie nicht. Mehr bringt gemessen nichts, und als Tipp wäre es kein guter Rat
    push: 0.06, seat: 0.01,           // was starke Blätter in späteren Runden dazugewinnen, was der letzte Platz wert ist
    heat: 0.025,                      // wie oft sie auch den zweitbesten Zug nimmt, in Topfgrößen
    ip: 0.03, oop: 0.06,              // so viel mehr als die Topfchance muss es vor dem Flop sein
    set: 0.04, wide: 1, loose: 2,                  // Zugabe für Paare, die ein Drilling werden können; wie breit sie eröffnet, und wie viel breiter, wenn die anderen zu viel mitgehen
    ...tune,
  };
  const SUITS = 'CSHD'; const ORDER = '23456789TJQKA';
  // Startblätter vom besten zum schlechtesten, aus eigenen Simulationen gegen alle, gegen gute und gegen sehr gute Blätter
  const BEST = ('AA KK QQ JJ AKs TT AQs AKo 99 AJs AQo 88 ATs 77 AJo A9s KQs ATo 66 A8s KJs A7s 55 KQo A6s A9o A4s A5s KTs QJs 44 A8o A2s A3s KJo QTs A7o K9s JTs 33 KTo A6o Q9s A5o K8s K7s QJo A4o 22 '
    + 'T9s J9s QTo A2o K6s A3o K5s Q8s T8s K9o 98s K4s JTo J8s Q7s K3s 87s Q6s Q9o 97s K2s K8o J7s K7o Q5s T7s Q4s Q2s T9o J9o 96s 76s J6s K6o Q3s 75s Q8o 86s J5s 54s 65s 85s J4s K5o T6s 98o J3s T8o T4s J2s '
    + 'K4o J8o T5s 95s K3o 64s T3s K2o Q7o T2s 74s 87o 43s 97o Q6o 84s 53s Q5o J7o 94s T7o 52s 93s 73s 92s Q4o 76o 63s 42s Q3o 82s 86o 65o 83s 32s Q2o 62s T6o 96o J5o 75o J6o 54o J4o 72s J3o 85o 64o 95o '
    + 'T5o J2o 74o T4o T3o 84o 53o 94o T2o 43o 92o 93o 63o 73o 52o 42o 83o 82o 32o 62o 72o').split(' ');

  /* ---------------------------------------------------------------- */
  /* Alle 1326 Blätter aus zwei Karten                                  */
  /* ---------------------------------------------------------------- */
  const N = 1326; const FIRST = new Uint8Array(N); const SECOND = new Uint8Array(N); const LO = new Int32Array(N); const HI = new Int32Array(N);
  const PRE = new Float32Array(N);                                // Stärke vor dem Flop: 1 das beste, 0 das schlechteste
  const CLO = new Int32Array(52); const CHI = new Int32Array(52);
  for (let c = 0; c < 52; c++) if (c < 26) CLO[c] = 1 << c; else CHI[c] = 1 << (c - 26);
  const index = (card) => SUITS.indexOf(card[0]) * 13 + ORDER.indexOf(card[1]);
  const pairOf = (a, b) => (a > b ? a * (a - 1) / 2 + b : b * (b - 1) / 2 + a);
  {
    const groups = {};
    for (let a = 1; a < 52; a++) for (let b = 0; b < a; b++) {
      const id = pairOf(a, b); FIRST[id] = a; SECOND[id] = b; LO[id] = CLO[a] | CLO[b]; HI[id] = CHI[a] | CHI[b];
      const [x, y] = [a % 13, b % 13].sort((p, q) => q - p); const name = ORDER[x] + ORDER[y] + (x === y ? '' : Math.floor(a / 13) === Math.floor(b / 13) ? 's' : 'o');
      (groups[name] ||= []).push(id);
    }
    let above = 0; for (const name of BEST) { const ids = groups[name]; for (const id of ids) PRE[id] = 1 - (above + ids.length / 2) / N; above += ids.length; }
  }
  const curve = (x) => 1 / (1 + Math.exp(-x));
  const clamp = (lo, x, hi) => Math.max(lo, Math.min(hi, x));
  const hash = (list) => { let h = 2166136261; for (const n of list) h = Math.imul(h ^ (n | 0), 16777619); return h >>> 0; };

  /* ---------------------------------------------------------------- */
  /* Wie stark ist jedes Blatt auf diesem Tisch?                        */
  /* ---------------------------------------------------------------- */
  const memory = new Map();                                       // nur eine Abkürzung: Dasselbe käme jedes Mal wieder heraus
  /** Rangplatz jedes Blatts zwischen 0 und 1, mit allem, was noch kommen kann. −1: Karte liegt schon da. */
  function strength(rate, board) {
    const key = board.slice().sort((a, b) => a - b).join(); const known = memory.get(key); if (known) return known;
    let lo = 0; let hi = 0; for (const c of board) { lo |= CLO[c]; hi |= CHI[c]; }
    const ids = []; for (let id = 0; id < N; id++) if (!(LO[id] & lo) && !(HI[id] & hi)) ids.push(id);
    const left = []; for (let c = 0; c < 52; c++) if (!(CLO[c] & lo) && !(CHI[c] & hi)) left.push(c);
    const total = new Float64Array(N); const seen = new Uint16Array(N); const values = new Int32Array(ids.length); const sorted = new Int32Array(ids.length);
    const run = (l, h) => {
      let n = 0; for (const id of ids) if (!(LO[id] & l) && !(HI[id] & h)) values[n++] = rate(lo | l | LO[id], hi | h | HI[id]);
      const some = sorted.subarray(0, n); some.set(values.subarray(0, n)); some.sort(); n = 0;
      for (const id of ids) {
        if (LO[id] & l || HI[id] & h) continue; const v = values[n++];
        let a = 0; let b = some.length; while (a < b) { const m = (a + b) >> 1; if (some[m] < v) a = m + 1; else b = m; }
        let e = a; let f = some.length; while (e < f) { const m = (e + f) >> 1; if (some[m] <= v) e = m + 1; else f = m; }
        total[id] += (a + e) / 2 / some.length; seen[id] += 1;
      }
    };
    if (board.length === 5) run(0, 0); else if (board.length === 4) for (const c of left) run(CLO[c], CHI[c]);
    else { const dice = kit.makeRng(hash(board)); for (let k = 0; k < T.runs; k++) { const a = dice.pick(left); let b = a; while (b === a) b = dice.pick(left); run(CLO[a] | CLO[b], CHI[a] | CHI[b]); } }
    const q = new Float32Array(N).fill(-1); for (const id of ids) q[id] = total[id] / (seen[id] || 1);
    if (board.length < 5) { const order = Float32Array.from(ids, (id) => q[id]).sort(); for (const id of ids) { let a = 0; let b = order.length; while (a < b) { const m = (a + b) >> 1; if (order[m] < q[id]) a = m + 1; else b = m; } q[id] = a / order.length; } }
    if (memory.size > 40) memory.delete(memory.keys().next().value);
    memory.set(key, q); return q;
  }

  /* ---------------------------------------------------------------- */
  /* Was können die anderen haben?                                      */
  /* ---------------------------------------------------------------- */
  /** Spielweise aus der Statistik der Sitzung. Am Anfang zählt vor allem, was üblich ist. */
  function styleOf(book) {
    const mix = (hits, tries, usual, weight) => (hits + usual * weight) / (tries + weight);
    return { play: mix(book.joined, book.n, 0.36, 10), lift: mix(book.lifts, book.n, 0.16, 10), bold: mix(book.bets, book.bets + book.checks, 0.36, 10), wild: mix(book.raises, book.faced, 0.07, 14), give: mix(book.gave, book.faced, 0.42, 8) };
  }
  /**
   * Bleibt jemand mit der Stärke q dabei? size ist der Einsatz im Verhältnis zu Topf und Einsatz: 0,5 heißt so viel
   * wie der Topf. So oft muss ein Bluff in dieser Höhe klappen, und ungefähr so viele Blätter werfen vernünftige Gegner weg.
   */
  const stays = (q, size, st) => curve((q - (T.base + T.slope * size + (st.give - 0.42) * 0.8)) / T.soft);
  /** Setzen und erhöhen: meistens mit den besten Blättern, dazu ein Anteil Bluffs. Wie viele, verrät die Statistik. */
  const attack = (q, often, bluffs, edge) => { const good = (1 - bluffs) * often; const bad = bluffs * often / (1 - good); return bad + (0.92 - bad) * curve((q - 1 + good * 1.05) / edge); };
  const opens = (q, st) => attack(q, st.bold, 0.28, 0.05);
  const lifts = (q, st) => attack(q, st.wild, 0.2, 0.025);

  /** Wie gut passt ein Zug zu einem Blatt der Stärke q? raises: Erhöhungen davor (1 heißt nur die Blinds). */
  function fits(entry, st, raises) {
    const price = entry.owed / (entry.pot + entry.owed || 1);
    if (entry.r === 0) {
      const wide = raises <= 1 ? st.lift * 1.1 : raises === 2 ? st.lift * 0.4 : st.lift * 0.2;
      if (entry.a === 'rauf') return (q) => 0.01 + curve((q - 1 + wide) / 0.035);
      if (entry.a === 'schieben') return (q) => 1 - 0.7 * curve((q - 1 + st.lift) / 0.04);
      const range = raises <= 1 ? st.play * 1.15 : clamp(0.04, st.play * (1.3 - 1.7 * price) * (raises > 2 ? 0.5 : 1), 0.9);
      return (q) => 0.01 + curve((q - 1 + range) / 0.05) * (1 - 0.7 * curve((q - 1 + wide) / 0.03));
    }
    if (!entry.owed) return entry.a === 'rauf' ? (q) => opens(q, st) : (q) => 1 - 0.85 * opens(q, st);
    const size = price / (1 - price);
    return entry.a === 'rauf' ? (q) => lifts(q, st) : (q) => 0.01 + stays(q, size, st) * (1 - lifts(q, st));
  }

  /** Gewichte aller Blätter, die seat haben kann, als aufsteigende Summe zum schnellen Ziehen. */
  function rangeOf(state, seat, levels, lo, hi) {
    const w = new Float64Array(N); for (let id = 0; id < N; id++) w[id] = LO[id] & lo || HI[id] & hi ? 0 : 1;
    const st = styleOf(state.book[seat]); let raises = 1;
    for (const e of state.log) {
      if (e.s === seat) { const fit = fits(e, st, raises); const q = levels[e.r]; for (let id = 0; id < N; id++) if (w[id]) w[id] *= fit(q[id]); }
      if (e.a === 'rauf') raises += 1;
    }
    let all = 0; for (let id = 0; id < N; id++) { all += w[id]; w[id] = all; }
    return { seat, st, w, all };
  }
  function draw(w, x) { let a = 0; let b = N - 1; while (a < b) { const m = (a + b) >> 1; if (w[m] <= x) a = m + 1; else b = m; } return a; }

  /** Stichproben: Jeder Gegner bekommt ein passendes Blatt, der Tisch wird aufgefüllt, alle werden verglichen. */
  function simulate(rate, mine, board, foes, trials, dice) {
    const m = foes.length; const out = { n: trials, m, me: new Int32Array(trials), foe: new Int32Array(trials * m), id: new Int16Array(trials * m), luck: new Float32Array(trials * m * 2) };
    let lo0 = LO[mine]; let hi0 = HI[mine]; let bl = 0; let bh = 0; for (const c of board) { bl |= CLO[c]; bh |= CHI[c]; } lo0 |= bl; hi0 |= bh;
    for (let t = 0; t < trials; t++) {
      let lo = lo0; let hi = hi0; let l = bl; let h = bh;
      for (let k = 0; k < m; k++) {
        const { w, all } = foes[k]; let id = 0; let tries = 0;
        do id = all > 0 && tries < 12 ? draw(w, dice() * all) : Math.floor(dice() * N); while ((LO[id] & lo || HI[id] & hi) && ++tries < 400);
        lo |= LO[id]; hi |= HI[id]; out.id[t * m + k] = id; out.luck[(t * m + k) * 2] = dice(); out.luck[(t * m + k) * 2 + 1] = dice();
      }
      for (let k = board.length; k < 5;) { const c = Math.floor(dice() * 52); if (CLO[c] & lo || CHI[c] & hi) continue; lo |= CLO[c]; hi |= CHI[c]; l |= CLO[c]; h |= CHI[c]; k += 1; }
      out.me[t] = rate(l | LO[mine], h | HI[mine]);
      for (let k = 0; k < m; k++) { const id = out.id[t * m + k]; out.foe[t * m + k] = rate(l | LO[id], h | HI[id]); }
    }
    /** Anteil am Topf in Versuch t, wenn nur die Gegner in mask dabeibleiben (ein Bit je Gegner). */
    out.part = (t, mask) => { let tie = 1; for (let k = 0; k < m; k++) if (mask & (1 << k)) { const v = out.foe[t * m + k]; if (v > out.me[t]) return 0; if (v === out.me[t]) tie += 1; } return 1 / tie; };
    return out;
  }
  /** Anteil am Topf, wenn alle dabeibleiben. */
  function equity(sim) { let won = 0; const all = (1 << sim.m) - 1; for (let t = 0; t < sim.n; t++) won += sim.part(t, all); return won / sim.n; }

  /* ---------------------------------------------------------------- */
  /* Alle anderen Spielweisen: Stichprobe statt Tabelle                 */
  /* ---------------------------------------------------------------- */
  /**
   * Würfelt Blätter, die ein Gegner haben könnte, und gedachte Fortsetzungen. Beim Ziehen bekommt jeder Gegner nur Blätter,
   * mit denen man üblicherweise so viele Karten tauscht wie er. Liefert dasselbe wie plainField.
   */
  function wideField(look) {
    const { state, seat, own, board, poker, judge: J, foes, final } = look; const draw = J.mode === 'ziehen'; const low = !!J.low; const only = J.low === 'nur'; const dice = kit.makeRng(hash([state.blatt, seat, hash(own), state.street, ...board, state.log.length, 77])); const most = poker.limitOf(state);
    const known = new Set([...own, ...board, ...(state.thrown[seat] || []).map(poker.code)]); state.hands.forEach((h, i) => { if (i !== seat && state.open[i]) for (const c of h) known.add(poker.code(c)); }); const left = poker.deckOf(state).map(poker.code).filter((c) => !known.has(c));
    const deal = (n, not = [], by = dice) => { const out = []; for (let guard = 0; out.length < n && guard < 400; guard++) { const c = left[Math.floor(by() * left.length)]; if (!out.includes(c) && !not.includes(c)) out.push(c); } return out; };
    const size = Math.max(...foes.map((i) => state.hands[i].length), own.length); const miss = draw ? 0 : 5 - board.length; const togo = (i) => final - state.drew[i].length;   // so oft tauscht er noch
    const work = (J.mode === 'omaha' ? (size * (size - 1) / 2) * 10 : size === 3 ? 3 : 2) * (low ? 2 : 1); const wait = draw ? Math.max(...foes.map(togo), togo(seat)) : miss; const runs = wait ? clamp(8, Math.round(360000 / (130 * work)), draw ? 36 : 40) : 1; const many = wait ? 130 : clamp(130, Math.round(200000 / work), 320);
    const pip = (list) => { let a = 0; let b = 0; for (const c of list) if (c < 26) a |= 1 << c; else b |= 1 << (c - 26); return [a, b]; };
    /** Beim Ziehen: So geht dieses Blatt aus, wenn noch n-mal nach Gewohnheit getauscht wird. */
    const finish = (hand, n, by = dice) => { let h = hand; for (let i = 0; i < n; i++) { const out = poker.habit(J, h, most); if (!out.length) break; h = [...h.filter((c) => !out.includes(c)), ...deal(out.length, h, by)]; } return h; };
    const empty = J.prep([]); const tables = draw ? [] : Array.from({ length: runs }, () => deal(miss)); const preps = tables.map((t) => J.prep([...board, ...t])); const masks = tables.map(pip);
    /** Werte vieler Blätter bei jeder Fortsetzung, hoch und tief hintereinander. */
    function values(hands, ps, n) { const R = draw ? runs : ps.length; const V = new Int32Array(hands.length * R); const D = low ? new Int32Array(hands.length * R) : null; hands.forEach((h, p) => { for (let r = 0; r < R; r++) { const x = draw ? finish(h, n) : h; const on = draw ? empty : ps[r]; if (!only) V[p * R + r] = J.hi(x, on); if (D) D[p * R + r] = J.lo(x, on); } }); return { V, D, R }; }
    const duel = (a, b) => (a > b ? 1 : a === b ? 0.5 : 0); const versus = (v, d, x, y) => (only ? duel(d, y) : d || y ? (duel(v, x) + duel(d, y)) / 2 : duel(v, x));
    /** Welchen Teil des Topfs gewinnt Blatt p (aus a) gegen andere (aus b) im Schnitt? */
    function average(a, p, b, count) { let sum = 0; let n = 0; const step = Math.max(1, Math.floor(count / 9)); for (let r = 0; r < a.R; r++) for (let j = (p * 7 + r) % step; j < count; j += step) { sum += versus(a.V[p * a.R + r], a.D ? a.D[p * a.R + r] : 0, b.V[j * b.R + r % b.R], b.D ? b.D[j * b.R + r % b.R] : 0); n += 1; } return sum / n; }
    const ranks = (raw) => { const order = Float64Array.from(raw).sort(); return { of: (x) => { let a = 0; let b = order.length; while (a < b) { const m = (a + b) >> 1; if (order[m] < x) a = m + 1; else b = m; } let e = a; while (e < order.length && order[e] === x) e += 1; return (a + e) / 2 / order.length; } }; };
    const place = (vals, count) => { const raw = Float64Array.from({ length: count }, (_, p) => average(vals, p, vals, count)); const at = ranks(raw); return { q: Float32Array.from(raw, at.of), at }; };

    // Gruppen: Wer gleich viele Karten getauscht hat, teilt sich eine Stichprobe. Ohne Ziehen gibt es nur eine.
    const groups = new Map();
    function group(i) {
      const past = draw ? state.drew[i] : []; const key = past.join(); if (groups.has(key)) return groups.get(key); const hands = []; const story = []; let tries = 0;
      while (hands.length < many) { tries += 1; let h = deal(size); const old = [h]; let ok = true; for (const n of past) { let out = poker.habit(J, h, most); if (out.length !== n) { if (tries < 2500 && dice() < 0.985) { ok = false; break; } out = h.slice().sort((a, b) => a % 13 - b % 13).slice(0, n); } h = [...h.filter((c) => !out.includes(c)), ...deal(n, h)]; old.push(h); } if (ok) { hands.push(h); story.push(old); } }
      const vals = values(hands, preps, draw ? togo(i) : 0); const now = place(vals, many); const g = { hands, story, vals, now, bits: hands.map(pip), levels: new Map([[state.street, now.q]]) }; groups.set(key, g); return g;
    }
    /** Stärke derselben Blätter in einer früheren Setzrunde, mit weniger Fortsetzungen geschätzt. */
    function before(g, r) {
      if (g.levels.has(r)) return g.levels.get(r); let vals; if (draw) { const hands = g.story.map((old) => old[Math.min(r, old.length - 1)]); const R = 4; const V = new Int32Array(many * R); const D = low ? new Int32Array(many * R) : null; hands.forEach((h, p) => { for (let k = 0; k < R; k++) { const x = finish(h, final - r); if (!only) V[p * R + k] = J.hi(x, empty); if (D) D[p * R + k] = J.lo(x, empty); } }); vals = { V, D, R }; } else { const part = board.slice(0, r ? r + 2 : 0); vals = values(g.hands, Array.from({ length: 7 }, () => J.prep([...part, ...deal(5 - part.length, part)])), 0); }
      const { q } = place(vals, many); g.levels.set(r, q); return q;
    }
    /** Eigene Werte. swap: Nach dem Tausch fehlen Karten, dann wird jede Fortsetzung mehrmals gewürfelt, für jeden Plan mit denselben Würfeln. */
    const mine = (hand, swap = false) => {
      const more = swap && draw ? 6 : 1; const n = runs * more; const by = swap ? kit.makeRng(4711 + state.blatt) : dice; const V = new Int32Array(n); const D = low ? new Int32Array(n) : null;
      for (let r = 0; r < n; r++) { const x = !draw ? hand : swap ? finish([...hand, ...deal(5 - hand.length, hand, by)], Math.max(0, togo(seat) - 1), by) : finish(hand, togo(seat), by); const on = draw ? empty : preps[r]; if (!only) V[r] = J.hi(x, on); if (D) D[r] = J.lo(x, on); }
      return { V, D, R: runs, more };
    };
    const me = mine(own); const ref = group(foes[0]); const q = ref.now.at.of(average(me, 0, ref.vals, many));

    const base = (i) => { const g = group(i); return { seat: i, g, st: styleOf(state.book[i]), now: g.now.q }; }; const sumUp = (w) => { let all = 0; for (let i = 0; i < w.length; i++) { all += w[i]; w[i] = all; } return all; };
    return {
      q, twin: false, trials: 800,
      any: (seats) => seats.map((i) => { const w = new Float64Array(many).fill(1); return { ...base(i), w, all: sumUp(w) }; }),
      foes: (seats) => seats.map((i) => { const f = base(i); const w = new Float64Array(many).fill(1); let raises = 1; for (const e of state.log) { if (e.s === i) { const fit = fits(e, f.st, raises); const level = before(f.g, e.r); for (let p = 0; p < many; p++) w[p] *= fit(level[p]); } if (e.a === 'rauf') raises += 1; } return { ...f, w, all: sumUp(w) }; }),
      sim(list, trials, rng) {
        const m = list.length; const id = new Int16Array(trials * m); const luck = new Float32Array(trials * m * 2); const run = new Int16Array(trials);
        for (let t = 0; t < trials; t++) {
          const r = Math.floor(rng() * runs); run[t] = r; let [a, b] = draw ? [0, 0] : masks[r];
          for (let k = 0; k < m; k++) { const { w, all, g } = list[k]; let p = 0; let tries = 0; do { const x = rng() * (all || 1); let lo = 0; let hi = many - 1; if (all && tries < 14) { while (lo < hi) { const c = (lo + hi) >> 1; if (w[c] <= x) lo = c + 1; else hi = c; } p = lo; } else p = Math.floor(rng() * many); } while ((g.bits[p][0] & a || g.bits[p][1] & b) && ++tries < 40); a |= g.bits[p][0]; b |= g.bits[p][1]; id[t * m + k] = p; luck[(t * m + k) * 2] = rng(); luck[(t * m + k) * 2 + 1] = rng(); }
        }
        const share = (own_) => (t, mask) => {
          const r = run[t]; const at0 = r + runs * (t % own_.more); const v = own_.V[at0]; const d = own_.D ? own_.D[at0] : 0; let high = 1; let deep = 1; let any = d > 0;
          for (let k = 0; k < m; k++) if (mask & (1 << k)) { const { vals } = list[k].g; const at = id[t * m + k] * vals.R + r % vals.R; if (high) { const x = vals.V[at]; if (x > v) high = 0; else if (x === v) high += 1; } if (vals.D) { const y = vals.D[at]; if (y) any = true; if (deep) { if (y > d) deep = 0; else if (y === d) deep += 1; } } }
          const h = high ? 1 / high : 0; const l = deep ? 1 / deep : 0; return only ? l : low && any ? (h + (d ? l : 0)) / 2 : h;
        };
        const sim = { n: trials, m, id, luck, part: share(me) };
        /** Dasselbe mit anderen eigenen Karten: nach dem Weglegen oder Tauschen von n Karten. */
        sim.with = (hand) => { const part = share(mine(hand, true)); let sum = 0; const all = (1 << m) - 1; for (let t = 0; t < trials; t++) sum += part(t, all); return sum / trials; };
        return sim;
      },
    };
  }

  /* ---------------------------------------------------------------- */
  /* Die Lage aus Sicht des Sitzes                                      */
  /* ---------------------------------------------------------------- */
  function read({ legal, seat, sample, game }) {
    const state = sample(); const { poker } = game; const judge = poker.judge(state); const { plain } = judge; const hand = state.hands[seat].map(plain ? index : poker.code); const board = state.board.map(plain ? index : poker.code);
    const foes = state.coins.map((_, i) => i).filter((i) => i !== seat && state.in[i] && !state.folded[i]);
    const owed = Math.min(state.coins[seat], Math.max(0, state.level - state.bet[seat])); const mine = state.put[seat] + owed;
    const raises = legal.filter((a) => a.id.startsWith('rauf:')).map((a) => ({ id: a.id, to: Number(a.id.slice(5)) }));
    const n = state.coins.length; const after = (i) => (i - state.dealer - 1 + n) % n;      // Reihenfolge nach dem Flop, der Geber zuletzt
    const look = {
      state, seat, hand: plain ? pairOf(...hand) : -1, own: hand, board, poker, judge, foes, owed, raises, call: owed ? 'mit' : 'schieben', fold: owed ? 'raus' : 'schieben',
      pot: state.dead + kit.sum(state.put, (p) => Math.min(p, mine)) + (state.heads ? kit.sum(foes, (i) => (state.coins[i] || state.put[i] > mine ? 0 : Math.round(state.heads[i] * (state.kopf === 'steigend' ? 0.75 : 1)))) : 0), unit: state.big, final: poker.lastStreet(state),   // wer all-in ist und verliert, bringt sein Kopfgeld
      behind: foes.filter((i) => state.acted[i] === null && state.coins[i] > 0).length,       // wie viele nach mir noch gar nichts gesagt haben
      last: foes.every((i) => after(i) < after(seat) || !state.coins[i]),
      depth: Math.min(state.coins[seat] + state.bet[seat], Math.max(0, ...foes.map((i) => state.coins[i] + state.bet[i]))),
      dice: kit.makeRng(hash([state.blatt, seat, plain ? pairOf(...hand) : hash(hand), state.log.length, state.street, ...board, ...state.coins])),
    };
    look.field = plain ? plainField(look, poker.rate) : wideField(look); return look;
  }
  /** Texas Hold'em: alle Blätter aus zwei Karten, die Stärken stehen in Tabellen. */
  function plainField(look, rate) {
    const { state, hand, board } = look; return {
      q: state.street ? strength(rate, board)[hand] : PRE[hand], twin: FIRST[hand] % 13 === SECOND[hand] % 13, trials: T.trials,
      foes: (seats) => foesOf(look, rate, seats), any: (seats) => seats.map((s) => ({ seat: s, w: flat(), all: N })), sim: (list, trials, dice) => simulate(rate, hand, board, list, trials, dice),
    };
  }
  /** Erhöhen auf ungefähr to. Bliebe danach kaum etwas übrig, dann gleich alles. */
  function raiseTo(look, to) {
    if (!look.raises.length) return look.call;
    const top = look.raises.at(-1); if (to > top.to * 0.62) return top.id;
    return look.raises.reduce((a, b) => (Math.abs(b.to - to) < Math.abs(a.to - to) ? b : a)).id;
  }
  const raisesSoFar = (state) => state.log.filter((e) => e.r === 0 && e.a === 'rauf').length;
  /** Erhöht der letzte Angreifer ständig? 0 heißt unauffällig, 1 heißt bei jedem Blatt. Nach ein paar Blättern merkt das jeder. */
  function pushy({ state }) { const b = state.last === null ? null : state.book[state.last]; return b && b.n > 5 ? clamp(0, (b.lifts / b.n - 0.35) / 0.65, 1) : 0; }

  /* ---------------------------------------------------------------- */
  /* Stufe 1: geht gern mit                                             */
  /* ---------------------------------------------------------------- */
  function easy(look) {
    const { state, dice, owed, pot, unit } = look; const { q } = look.field; const mood = dice();
    if (!state.street) {
      if (q > 0.95 && mood < 0.6 && raisesSoFar(state) < 2) return raiseTo(look, state.level + unit * (1 + dice.int(3)));
      if (!owed) return 'schieben';
      const dear = owed / Math.max(1, state.coins[look.seat]);
      return q > Math.min(0.95 - 0.05 * mood - 0.2 * pushy(look), 0.3 + 1.5 * dear - 0.15 * mood) ? 'mit' : 'raus';   // Spitzenblätter wirft auch sie nie weg
    }
    if (!owed) {
      if (q > 0.85 ? mood < 0.6 : mood < 0.08) return raiseTo(look, state.level + pot * (0.25 + 0.35 * dice()));
      return 'schieben';
    }
    const share = owed / (pot + owed);
    if (q > 0.96 && mood < 0.35) return raiseTo(look, state.level + owed + pot * 0.5);
    return q > Math.min(0.94, 0.2 + 0.8 * share + 0.55 * (owed / state.coins[look.seat]) - 0.25 * mood) ? 'mit' : 'raus';   // je größer der Teil vom eigenen Rest, desto vorsichtiger
  }

  /* ---------------------------------------------------------------- */
  /* Stufe 2: spielt nach Tabelle und Topfchancen                       */
  /* ---------------------------------------------------------------- */
  function medium(look) {
    const { state, dice, owed, pot, unit, foes } = look; const mood = dice();
    if (!state.street) {
      const { q } = look.field; const raised = raisesSoFar(state); const dear = owed / Math.max(1, state.coins[look.seat] + state.bet[look.seat]);
      const nerve = 0.3 * pushy(look);
      if (look.depth < 10 * unit) return q > (raised ? 0.82 - nerve : 0.72) ? raiseTo(look, look.depth) : owed ? 'raus' : 'schieben';
      if (!raised) return q > (foes.length < 3 ? 0.72 : 0.86) ? raiseTo(look, unit * 3) : !owed ? 'schieben' : q > (foes.length < 3 ? 0.35 : 0.58) ? 'mit' : 'raus';
      if (q > 0.965 && raised < 3) return raiseTo(look, state.level * 3);
      return q > Math.min(0.92, 0.76 + 0.5 * dear - 0.05 * mood + (raised > 1 ? 0.1 : 0)) - nerve ? 'mit' : 'raus';
    }
    const eq = equity(look.field.sim(look.field.any(foes), 400, dice)); const fair = 1 / (foes.length + 1);
    if (!owed) {
      if (eq > fair + 0.16 * (2 - fair) / 1.5 && mood < 0.85) return raiseTo(look, pot * (0.45 + 0.3 * dice()));
      // Bluff: am River nur mit Blättern, die beim Aufdecken ohnehin verlieren, und in derselben Höhe wie mit guten
      return mood < (state.street < look.final ? 0.06 : eq < fair * 0.6 ? 0.2 : 0) ? raiseTo(look, pot * (0.45 + 0.3 * dice())) : 'schieben';
    }
    const need = owed / (pot + owed);
    if (eq > 0.86 && mood < 0.7) return raiseTo(look, state.level + (pot + owed) * 0.7);
    return eq > need + 0.1 + 0.12 * (owed / state.coins[look.seat]) ? 'mit' : 'raus';
  }
  let even = null; const flat = () => (even ||= Float64Array.from({ length: N }, (_, i) => i + 1));

  /* ---------------------------------------------------------------- */
  /* Stufe 3                                                            */
  /* ---------------------------------------------------------------- */
  /** Alles, was schon gesehen wurde, und für jeden Gegner die passenden Blätter. */
  function foesOf(look, rate, seats) {
    const { state, board, seat } = look; let lo = LO[look.hand]; let hi = HI[look.hand];
    for (const c of board) { lo |= CLO[c]; hi |= CHI[c]; }
    state.hands.forEach((h, i) => { if (i !== seat && state.open[i]) for (const c of h.map(index)) { lo |= CLO[c]; hi |= CHI[c]; } });
    const levels = [PRE]; for (let r = 1; r <= state.street; r++) levels.push(strength(rate, board.slice(0, r + 2)));
    return seats.map((s) => ({ ...rangeOf(state, s, levels, lo, hi), now: levels[state.street] }));
  }

  // Wie viele Blätter eröffnen, je nachdem, wie viele nach mir noch kommen
  const OPEN = [0.6, 0.62, 0.42, 0.3, 0.24, 0.2, 0.17, 0.15];
  function hardStart(look) {
    const { state, seat, dice, owed, pot, unit, foes, behind } = look; const { q } = look.field; const raised = raisesSoFar(state); const mood = dice();
    const short = look.depth / unit; const joined = state.log.filter((e) => e.r === 0 && e.a === 'mit' && !state.folded[e.s]).length;
    const duel = foes.length === 1; const loose = kit.sum(foes, (s) => styleOf(state.book[s]).play) / foes.length - 0.36;   // über null: Hier wird zu viel mitgegangen
    const wide = T.wide * clamp(0.85, 1 + T.loose * loose, 1.7) * (duel && !raised ? 0.72 : OPEN[Math.min(7, behind)]);
    if (!raised) {
      if (!owed) return q > 1 - (joined > 1 ? 0.13 : 0.2) ? raiseTo(look, state.level * (3 + joined) || pot * 0.8) : 'schieben';   // im Big Blind
      if (short <= 10) return q > 1 - wide * (0.75 + 0.5 * Math.max(0, 1 - short / 8)) ? raiseTo(look, look.depth) : 'raus';
      if (q > 1 - wide * (joined ? 0.6 : 1)) return raiseTo(look, state.level * ((duel ? 2.5 : 2.5 + 0.5 * dice()) + joined + 4 * Math.max(0, loose)));
      const cheap = owed / (pot + owed) < 0.25 && short > 25;
      return joined && cheap && q > 0.45 - 0.5 * Math.max(0, loose) ? 'mit' : 'raus';
    }
    const involved = foes.filter((s) => state.log.some((e) => e.s === s && (e.a === 'mit' || e.a === 'rauf')));
    const eq = equity(look.field.sim(look.field.foes(involved), look.field.trials, dice)); const need = owed / (pot + owed); const fair = 1 / (involved.length + 1);
    const final = owed >= state.coins[seat] * 0.6 || involved.every((s) => !state.coins[s]);
    const strong = eq > fair + (raised > 1 ? 0.1 : 0.07) + 0.02 * behind;
    if (strong && mood < 0.9) return raiseTo(look, state.level * (look.last ? 3 : 3.6) + (involved.length - 1) * state.level);
    if (!final && raised === 1 && involved.length === 1 && q > 0.55 && q < 0.8 && mood < 0.07 && styleOf(state.book[involved[0]]).give > 0.35) return raiseTo(look, state.level * 3.3);
    const twin = look.field.twin && look.depth > 14 * owed;   // ein kleines Paar trifft jedes achte Mal einen Drilling und gewinnt dann viel
    const extra = final ? 0.015 : (look.last ? T.ip : T.oop) + 0.015 * behind - (twin ? T.set : 0);
    return eq > need + extra ? 'mit' : 'raus';
  }

  function hardPlay(look) {
    const { state, seat, dice, owed, pot, foes } = look; const list = look.field.foes(foes); const sim = look.field.sim(list, look.field.trials, dice); const { m } = sim;
    const more = look.final - state.street; const fair = 1 / (m + 1); const { q } = look.field; const eq = equity(sim);
    // Was ein Anteil heute wert ist: Starke Blätter gewinnen später noch etwas dazu, schwache müssen oft vorher aufgeben.
    const ripe = (e, over) => (more && !over ? clamp(0, e + T.push * (e - fair) * (more > 1 ? 1.5 : 1) + (look.last ? T.seat : -T.seat) * (e > 0.95 ? 0 : 1), 1.15) : e);
    const allIn = owed >= state.coins[seat] || foes.every((s) => !state.coins[s]);
    const plans = [{ id: look.call, v: ripe(eq, allIn) * (pot + owed) - owed }]; if (owed) plans.push({ id: 'raus', v: 0 });

    const sizes = new Map(); const total = kit.sum(state.put) + state.dead + owed;
    for (const f of [0, 0.35, 0.55, 0.8, 1.15, 1.8, 99]) { const goal = state.level + f * total; const r = look.raises.reduce((a, b) => (!a || Math.abs(b.to - goal) < Math.abs(a.to - goal) ? b : a), null); if (r && r.to - state.level <= T.most * total) sizes.set(r.id, r); }
    for (const { id, to } of sizes.values()) {
      const x = to - state.bet[seat]; let quiet = 0; let share = 0; let stake = 0; let met = 0;
      const pay = list.map((f) => Math.min(Math.max(0, to - state.bet[f.seat]), state.coins[f.seat])); const size = pay.map((y) => y / (total - owed + x));
      for (let t = 0; t < sim.n; t++) {
        let mask = 0; let lost = false; let sum = 0;
        for (let k = 0; k < m; k++) {
          const at = t * m + k; const f = list[k]; const p = f.now[sim.id[at]];
          if (pay[k] && sim.luck[at * 2] > stays(p, size[k], f.st)) continue;
          mask |= 1 << k; sum += pay[k];
          if (state.coins[f.seat] > pay[k] && q < 0.88 && sim.luck[at * 2 + 1] < lifts(p, f.st)) lost = true;   // Er erhöht noch einmal, und ich muss aufgeben
        }
        if (!mask) quiet += 1; else { met += 1; stake += sum; if (!lost) share += sim.part(t, mask); }
      }
      const e = met ? share / met : 0; const full = met ? pot + owed + (x - owed) + stake / met : 0;
      plans.push({ id, v: (quiet * (pot) + met * (ripe(e, x >= state.coins[seat]) * full - x)) / sim.n });
    }
    return soft(plans, dice, T.heat * (pot + owed));
  }
  /** Zufällig, aber der beste Plan viel öfter als die anderen. */
  function soft(plans, dice, heat) {
    const top = Math.max(...plans.map((p) => p.v)); const good = plans.filter((p) => p.v > top - 4 * heat); const w = good.map((p) => Math.exp((p.v - top) / heat));
    let x = dice() * kit.sum(w); for (let i = 0; i < good.length; i++) { x -= w[i]; if (x <= 0) return good[i].id; }
    return good[0].id;
  }

  /* ---------------------------------------------------------------- */
  /* Karten weglegen und tauschen                                       */
  /* ---------------------------------------------------------------- */
  let memo = null;                                                // die einmal gewählten Karten, bis getauscht ist: Jeder Tipp wird neu gefragt
  function swap(look, level, legal) {
    const { state, seat, own, poker, judge } = look; const most = poker.limitOf(state); const key = `${judge.mode}${judge.low}${state.rules.joker}${most}|${state.blatt}|${seat}|${level}|${state.street}|${state.drew[seat].length}|${state.log.length}|${state.hands[seat].join()}`;
    if (memo?.key !== key) {
      const usual = poker.habit(judge, own, most); let out = usual;
      if (level === 1 && look.dice() < 0.3) out = own.filter((c) => !judge.W[c]).sort((a, b) => a % 13 - b % 13).slice(0, 1 + look.dice.int(3));   // wirft auch mal etwas Gutes weg
      else if (level > 1) {
        const plans = []; for (let set = 0; set < 32; set++) { const gone = own.filter((c, i) => set & (1 << i)); if (gone.some((c) => judge.W[c]) || gone.length > most + (most === 3 && own.some((c, i) => !(set & (1 << i)) && c % 13 === 12) ? 1 : 0)) continue; plans.push(gone); }
        const { field } = look; const sim = field.sim(level > 2 ? field.foes(look.foes) : field.any(look.foes), level > 2 ? 900 : 500, look.dice); let best = -1;
        for (const gone of plans) { const v = sim.with(own.filter((c) => !gone.includes(c))) + (gone.length === usual.length && gone.every((c) => usual.includes(c)) ? 0.02 : 0); if (v > best) { best = v; out = gone; } }
      }
      memo = { key, want: state.hands[seat].filter((c) => out.includes(poker.code(c))) };
    }
    const have = state.wahl[seat]; const wrong = have.find((c) => !memo.want.includes(c)); const next = wrong || memo.want.find((c) => !have.includes(c)); const id = next ? `wahl:${next}` : 'tauschen'; return legal.some((a) => a.id === id) ? id : legal.at(-1).id;
  }
  /** Pineapple: Welche der drei Karten hilft am wenigsten? */
  function drop(look, level) {
    const { state, seat, own, field } = look; if (level === 1 && look.dice() < 0.35) return `weg:${look.dice.pick(state.hands[seat])}`;
    const sim = field.sim(level > 2 ? field.foes(look.foes) : field.any(look.foes), level > 2 ? 500 : 150, look.dice); const v = own.map((c) => sim.with(own.filter((x) => x !== c))); return `weg:${state.hands[seat][v.indexOf(Math.max(...v))]}`;
  }

  return {
    choose({ legal, seat, level, game, rng, sample }) {
      const first = legal[0].id.split(':')[0];
      if (first === 'art') { const state = sample(); return kit.makeRng(hash([state.blatt, seat, ...state.coins])).pick(legal).id; }
      if (first === 'ja') return 'ja';                            // am Durchschnitt ändert es nichts, und so bleibt es spannend
      if (first === 'blind') { const state = sample(); return kit.makeRng(hash([state.blatt, seat, state.level, ...state.coins]))() < [0, 0.3, 0.06, 0][level] ? 'blind:ja' : 'blind:nein'; }   // auf Dauer kostet es Münzen
      if (legal.some((a) => a.id === 'kaufen')) return 'kaufen';
      if (legal.some((a) => a.id === 'zeigen')) {                 // Nach einem geglückten Bluff zeigen ihn manche gern her
        const state = sample(); const bluff = game.poker.judge(state).plain && state.board.length > 2 && strength(game.poker.rate, state.board.map(index))[pairOf(...state.hands[seat].map(index))] < 0.35;
        return bluff && kit.makeRng(hash([state.blatt, seat, ...state.hands[seat].map(index)]))() < [0, 0.3, 0.15, 0.1][level] ? 'zeigen' : 'weiter';
      }
      const look = read({ legal, seat, sample, game }); if (first === 'weg') return drop(look, level); if (look.state.phase === 'tausch') return swap(look, level, legal);
      const id = level === 1 ? easy(look) : level === 2 ? medium(look) : look.state.street ? hardPlay(look) : hardStart(look);
      if (legal.some((a) => a.id === id)) return id;
      return legal.some((a) => a.id === 'schieben') ? 'schieben' : id === 'raus' ? 'raus' : legal[rng.int(Math.min(2, legal.length))].id;
    },
  };
};
