/*
 * KI für Briscola, zu zweit bis zu fünft.
 *
 *  1. Rechenkern auf Zahlen: Je Sitz und Farbe zehn Bits, höhere Karten stehen höher.
 *  2. Faustregeln (judge): Wer bekommt den Stich wohl, wie viele Augen liegen darin, was ist die Karte später noch wert?
 *     Dabei zählt sie mit, welche Karten noch fehlen, mehr weiß sie nicht.
 *  3. Vorausrechnung: jede Karte in vielen gedachten Verteilungen (sample) zu Ende spielen. Sind nur noch wenige Karten
 *     da, rechnet sie genau. Zu zweit kennt sie am Ende jede Karte des Gegners, denn alle anderen sind gefallen.
 *  4. Zu fünft probiert sie jeden Ruf in gedachten Verteilungen aus und bietet nur, was meistens gut geht.
 */
export default (kit) => {
  const SUITS = 'CSHD'; const EYES = [0, 0, 0, 0, 0, 2, 3, 4, 10, 11]; const FULL = 1023;
  const bitsOf = (x) => { let c = 0; while (x) { x &= x - 1; c++; } return c; };
  const COUNT = Uint8Array.from({ length: 1024 }, (_, x) => bitsOf(x)); const topOf = (x) => 31 - Math.clz32(x);

  /* ------------------------------------------------------------ Welt */
  let n = 2; let T = -1; let follow = 0; let need = 61; let caller = -1; let calledCard = -1;     // follow: 0 nie, 1 wenn der Stapel leer ist, 2 immer
  const hand = new Int32Array(20); const cnt = new Int32Array(5); const gone = new Int32Array(4); const eyes = new Int32Array(5); const trick = new Int32Array(5); const talon = new Int32Array(40); const side = new Int8Array(5);
  let left = 0; let up = -1; let tn = 0; let leader = 0; let best = 0; let pot = 0; let shown = true;   // shown: Der gerufene Partner ist bekannt
  const keep = new Int32Array(64); const start = new Int32Array(64);   // start: Ausgangslage des Mischers, keep: die gerade gemischte Welt
  function save(to = keep) { const keep = to; keep.set(hand, 0); keep.set(cnt, 20); keep.set(gone, 25); keep.set(eyes, 29); keep.set(trick, 34); keep[39] = left; keep[40] = up; keep[41] = tn; keep[42] = leader; keep[43] = best; keep[44] = pot; keep[45] = shown ? 1 : 0; }
  function load(from = keep) { const keep = from; for (let i = 0; i < 20; i++) hand[i] = keep[i]; for (let i = 0; i < 5; i++) { cnt[i] = keep[20 + i]; eyes[i] = keep[29 + i]; trick[i] = keep[34 + i]; } for (let i = 0; i < 4; i++) gone[i] = keep[25 + i]; left = keep[39]; up = keep[40]; tn = keep[41]; leader = keep[42]; best = keep[43]; pot = keep[44]; shown = keep[45] === 1; }

  /** Übernimmt einen Spielzustand. Karte = Farbe × 10 + Stärke. */
  function world(state, ladder) {
    const num = (c) => SUITS.indexOf(c[0]) * 10 + ladder.indexOf(c[1]); n = state.n; T = state.trump ? SUITS.indexOf(state.trump) : -1; follow = state.opt.bedienen === 'immer' ? 2 : state.opt.bedienen === 'ende' && n < 5 ? 1 : 0;
    hand.fill(0); gone.fill(0); state.hands.forEach((h, p) => { cnt[p] = h.length; for (const c of h) { const x = num(c); hand[p * 4 + ((x / 10) | 0)] |= 1 << x % 10; } }); for (const x of state.log) { const c = num(x.card); gone[(c / 10) | 0] |= 1 << c % 10; }
    if (n === 3) gone[0] |= 1 << ladder.indexOf('2');
    left = state.talon.length; state.talon.forEach((c, i) => { talon[i] = num(c); }); up = state.up ? talon[0] : -1; for (let p = 0; p < n; p++) eyes[p] = state.eyes[p];
    tn = state.trick.length; best = 0; pot = 0; leader = tn ? state.trick[0].seat : state.turn; state.trick.forEach((x, i) => { trick[i] = num(x.card); pot += EYES[trick[i] % 10]; if (i && beats(trick[i], trick[best])) best = i; });
    caller = state.caller ?? -1; need = state.need; calledCard = state.called ? num(state.called) : -1; shown = n < 5 || (calledCard >= 0 && (gone[(calledCard / 10) | 0] >> calledCard % 10 & 1) === 1); sides(state);
  }
  function sides(state) {
    for (let p = 0; p < n; p++) side[p] = n === 4 ? p % 2 : n < 4 ? p : p === caller ? 0 : 1;
    if (n === 5 && calledCard >= 0) { const s = (calledCard / 10) | 0; const b = 1 << calledCard % 10; for (let p = 0; p < 5; p++) if (hand[p * 4 + s] & b) side[p] = 0; for (const x of state.log) if (x.card === state.called) side[x.seat] = 0; }
  }
  const beats = (a, b) => { const x = (a / 10) | 0; return x === ((b / 10) | 0) ? a > b : x === T; };

  function play(p, c) {
    const s = (c / 10) | 0; hand[p * 4 + s] &= ~(1 << c % 10); cnt[p]--; gone[s] |= 1 << c % 10; if (tn === 0) { leader = p; best = 0; pot = 0; } trick[tn] = c; pot += EYES[c % 10]; if (tn && beats(c, trick[best])) best = tn; if (c === calledCard) shown = true;
    if (++tn < n) return;
    const w = (leader + best) % n; eyes[w] += pot; leader = w; tn = 0; pot = 0; best = 0;
    if (left) { for (let k = 0; k < n; k++) { const q = (w + k) % n; const d = talon[--left]; hand[q * 4 + ((d / 10) | 0)] |= 1 << d % 10; cnt[q]++; } if (!left) up = -1; }
  }
  const strict = () => follow === 2 || (follow === 1 && !left);
  /** Farbe, die p bedienen muss, oder -1. */
  function forced(p) { if (!tn || !strict()) return -1; const s = (trick[0] / 10) | 0; return hand[p * 4 + s] ? s : -1; }

  /* ------------------------------------------------------------ Faustregeln */
  /**
   * Gewichte in Augen, durch Selbstspiel eingestellt. later: erwartete Augen je Karte, die noch kommt · rich, mid, poor: wie gern
   * jemand für viele, einige oder keine Augen trumpft · suit: wie gern man in der Farbe überbietet · t0, t5, t8: was ein kleiner Trumpf,
   * ein Trumpfbild und ein Trumpf-Ass oder eine Trumpf-Drei wert sind · load, court: was ein Ass oder ein Bild anderer Farben wert ist ·
   * lead: ein hohes Blatt auszuspielen
   */
  const NAMES = ['later', 'rich', 'mid', 'poor', 'suit', 't0', 't5', 't8', 'load', 'court', 'lead'];
  const RULES = {
    2: [3.3, 0.93, 0.42, 0.1, 1, 4, 3.5, 28, 2.8, -1.5, -5],
    3: [2, 0.9, 0.35, 0.1, 0.9, 7, 11, 24.5, -3.3, 1.2, -2.4],
    4: [0.8, 0.86, 0.05, 0.17, 0.84, 3.4, 8.6, 30, 3, 1, 0],
    5: [-2.2, 1, 0.38, 0.13, 0.9, -0.2, 5.6, 19, 2.7, -0.5, 0],
  };
  /** Für wie wahrscheinlich hält p, dass q zu ihm gehört? Zu fünft ist der Partner erst geheim. */
  function trust(p, q) {
    if (p === q) return 1; if (n < 5 || shown) return side[p] === side[q] ? 1 : 0;
    if (p === caller) return 0.25; if (side[p] === 0) return q === caller ? 1 : 0; return q === caller ? 0 : 0.67;
  }
  function judge(p, c, w, pool) {
    const s = (c / 10) | 0; const r = c % 10; const v = EYES[r]; const wins = !tn || beats(c, trick[best]); const b = wins ? c : trick[best]; const holder = wins ? p : (leader + best) % n; const rest = n - 1 - tn; const sum = pot + v;
    const bs = (b / 10) | 0; const mine = p * 4; const over = COUNT[FULL & ~gone[bs] & ~hand[mine + bs] & ~((2 << b % 10) - 1)]; const trumps = T >= 0 && bs !== T ? COUNT[FULL & ~gone[T] & ~hand[mine + T]] : 0;
    let ours = trust(p, holder); const will = sum >= 10 ? w[1] : sum >= 4 ? w[2] : w[3];
    for (let k = 1; k <= rest; k++) {
      const q = (p + k) % n; const m = cnt[q]; const a = pool ? 1 - Math.max(0, 1 - over / pool) ** m : 0; const t = pool ? 1 - Math.max(0, 1 - trumps / pool) ** m : 0; const f = trust(p, q);
      const wants = ours === 0 || ours === 1 ? Math.abs(f - ours) : 0.6; const o = wants * (1 - (1 - a * w[4]) * (1 - t * will)); ours = ours * (1 - o) + f * o;
    }
    let x = (sum + rest * w[0]) * (2 * ours - 1);
    x -= s === T ? (r < 5 ? w[5] + r * 0.2 : r < 8 ? w[6] + r * 0.3 : w[7] + r * 0.2) : v >= 10 ? w[8] : v ? w[9] : r * 0.05;
    if (!tn && v >= 10) x += w[10];
    return x;
  }
  let picked = 0; const marks = new Float64Array(40); const cards = new Int32Array(40);
  function weighAll(p) {
    const w = RULES[n]; const f = forced(p); let k = 0; let pool = 0; for (let s = 0; s < 4; s++) pool += 10 - COUNT[gone[s]]; pool -= cnt[p];
    for (let s = 0; s < 4; s++) { if (f >= 0 && s !== f) continue; let h = hand[p * 4 + s]; while (h) { const r = topOf(h); h ^= 1 << r; cards[k] = s * 10 + r; marks[k] = judge(p, cards[k], w, pool); k++; } }
    picked = 0; for (let i = 1; i < k; i++) if (marks[i] > marks[picked]) picked = i; return k;
  }
  function pick(p) { if (cnt[p] === 1) { for (let s = 0; s < 4; s++) if (hand[p * 4 + s]) return s * 10 + topOf(hand[p * 4 + s]); } weighAll(p); return cards[picked]; }
  const over = () => !left && !tn && !cnt[leader];
  function finish() { while (!over()) { const p = (leader + tn) % n; play(p, pick(p)); } }

  /** Ergebnis für p: gewonnen, verloren, dazu ein wenig für jedes Auge. */
  function payoff(p) {
    if (n === 3) { const other = Math.max(eyes[(p + 1) % 3], eyes[(p + 2) % 3]); const d = eyes[p] - other; return (d > 0 ? 1 : d < 0 ? -0.5 : 0) + d * 0.004; }
    let e = 0; for (let q = 0; q < n; q++) if (side[q] === side[p]) e += eyes[q];
    if (n === 5) { const goal = side[p] ? 121 - need : need; return (e >= goal ? 1 : -1) + (e - goal) * 0.004; }
    return (e > 60 ? 1 : e < 60 ? -1 : 0) + (e - 60) * 0.004;
  }

  /* ------------------------------------------------------------ Genau rechnen */
  /** Augen, die Partei 0 ab hier noch holt, wenn alle alle Karten sehen (Alpha-Beta). Nicht zu dritt. */
  function solve(alpha, beta) {
    if (over()) return 0; const p = (leader + tn) % n; const max = side[p] === 0; const f = forced(p); let value = max ? -1 : 999;
    for (let s = 0; s < 4; s++) {
      if (f >= 0 && s !== f) continue; let h = hand[p * 4 + s];
      while (h) {
        const r = topOf(h); h ^= 1 << r; const c = s * 10 + r; const l0 = leader; const b0 = best; const p0 = pot; const t0 = tn; const n0 = left; let v;
        hand[p * 4 + s] ^= 1 << r; cnt[p]--; if (!tn) { leader = p; best = 0; pot = 0; } trick[tn] = c; pot += EYES[r]; if (tn && beats(c, trick[best])) best = tn; tn++;
        if (tn === n) {
          const w = (leader + best) % n; const gain = side[w] ? 0 : pot; const old = [trick[0], trick[1], trick[2], trick[3], trick[4]]; leader = w; tn = 0; const draws = left ? n : 0;
          for (let k = 0; k < draws; k++) { const q = (w + k) % n; const d = talon[--left]; hand[q * 4 + ((d / 10) | 0)] |= 1 << d % 10; cnt[q]++; }
          v = gain + solve(alpha - gain, beta - gain);
          for (let k = draws - 1; k >= 0; k--) { const q = (w + k) % n; const d = talon[left++]; hand[q * 4 + ((d / 10) | 0)] &= ~(1 << d % 10); cnt[q]--; }
          for (let i = 0; i < 5; i++) trick[i] = old[i];
        } else v = solve(alpha, beta);
        leader = l0; best = b0; pot = p0; tn = t0; left = n0; hand[p * 4 + s] ^= 1 << r; cnt[p]++;
        if (max) { if (v > value) value = v; if (v > alpha) alpha = v; } else { if (v < value) value = v; if (v < beta) beta = v; }
        if (alpha >= beta) return value;
      }
    }
    return value;
  }
  function solved(p) {
    const x = solve(-1, 999); let e = x; let all = 0; for (let q = 0; q < n; q++) { all += eyes[q]; if (side[q] === 0) e += eyes[q]; } const own = side[p] === 0 ? e : 120 - e; void all;
    if (n === 5) { const goal = side[p] ? 121 - need : need; return (own >= goal ? 1 : -1) + (own - goal) * 0.004; }
    return (own > 60 ? 1 : own < 60 ? -1 : 0) + (own - 60) * 0.004;
  }

  /* ------------------------------------------------------------ Suche */
  const now = () => performance.now();
  /** Mischt die unbekannten Karten sehr schnell neu. Muss bedient werden, macht das Spiel es selbst, weil es Fehlfarben beachtet. */
  function dealer(game, state, seat, sample, ladder, rng) {
    const h = game.hidden(state, seat); if (h.gone.some((g) => Object.keys(g).length)) return () => world(sample(), ladder);
    const num = (c) => SUITS.indexOf(c[0]) * 10 + ladder.indexOf(c[1]); const pool = h.pool.map(num); world(state, ladder); const base = hand.slice();
    h.room.forEach((m, p) => { if (m) { for (let s = 0; s < 4; s++) base[p * 4 + s] = 0; for (const c of h.sure[p]) { const x = num(c); base[p * 4 + ((x / 10) | 0)] |= 1 << x % 10; } } });
    save(start); const from = h.fixed;
    return () => {
      for (let i = pool.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
      load(start); hand.set(base); let k = 0; for (let p = 0; p < n; p++) for (let m = h.room[p]; m > 0; m--) { const c = pool[k++]; hand[p * 4 + ((c / 10) | 0)] |= 1 << c % 10; }
      for (let i = from; k < pool.length; i++) talon[i] = pool[k++]; if (calledCard >= 0) sides(state);
    };
  }
  /** worlds, ms: gedachte Verteilungen und Zeitgrenze · lean: Vertrauen in die Faustregel, Stufe 2 verlässt sich ganz darauf · exact: ab so vielen Karten (Hände und Stapel) genau rechnen · call: nötige Siegchance für einen Ruf · tries: Verteilungen dafür */
  const SKILL = { 1: { call: 0.58, tries: 10 }, 2: { worlds: 1, ms: 40, exact: 6, lean: 10, call: 0.54, tries: 24 }, 3: { worlds: 420, ms: 120, exact: 10, lean: 0.01, call: 0.5, tries: 120 } };

  function explore(seat, state, mix, ladder, skill, legal) {
    const until = now() + skill.ms; let sure = false; const list = legal.map((a) => ({ id: a.id, c: SUITS.indexOf(a.card[0]) * 10 + ladder.indexOf(a.card[1]), sum: 0, k: 0 }));
    for (let k = 0; k < skill.worlds; k++) {
      mix(); let total = left; for (let p = 0; p < n; p++) total += cnt[p]; const sharp = n !== 3 && total <= skill.exact + tn; save(); weighAll(seat);
      if (!k) for (const o of list) for (let i = 0; i < 40; i++) if (cards[i] === o.c) { o.hint = marks[i]; break; }
      for (const o of list) { load(); play(seat, o.c); if (!sharp) finish(); o.sum += sharp ? solved(seat) : payoff(seat); o.k++; }
      if (sharp && state.n === 2 && !state.talon.length) { sure = true; break; }                              // alles bekannt: eine Rechnung genügt
      if (list.length > 2 && k % 60 === 59) { list.sort((a, b) => b.sum / b.k - a.sum / a.k); const lead = list[0].sum / list[0].k; while (list.length > 2 && lead - list.at(-1).sum / list.at(-1).k > 1.2 / Math.sqrt(k)) list.pop(); }
      if ((k & 7) === 7 && now() > until) break;
    }
    const lean = sure ? 0 : skill.lean; return list.sort((a, b) => b.sum / b.k - a.sum / a.k + ((b.hint || 0) - (a.hint || 0)) * lean)[0].id;
  }

  /* ------------------------------------------------------------ Profi: gelenkte Baumsuche */
  /**
   * c: Neugier · tau, floor: wie sehr die Faustregel lenkt · first: Abschlag für noch nie Geprüftes · noise: Streuung in den gedachten Runden ·
   * tail: ab so vielen Karten (Hände und Stapel) wird jede gedachte Runde genau zu Ende gerechnet · sure: so viele Standardfehler werden vom Mittel abgezogen, bevor der beste Zug gewinnt ·
   * margin: um so viele Standardfehler muss er vor dem Vorschlag der Faustregel liegen
   */
  const PROFI = { c: 0.5, tau: 5, floor: 0.05, first: 0.05, noise: 3, tail: 6, sure: 1, margin: 1, most: 600, rounds: 1e7 }; const START = { ...PROFI };
  const NODES = 60000; let kids = null; let seen = null; let won = null; let used = 1; const prior = new Float64Array(40); const val = new Float64Array(5); const unit = new Float64Array(5);
  /** Zu Ende spielen und das Ergebnis je Sitz in val schreiben. */
  function runOut(noise, rng, tail) {
    while (!over()) {
      if (tail) { let total = left; for (let q = 0; q < n; q++) total += cnt[q]; if (total <= tail) { const v = solved(0); for (let q = 0; q < n; q++) val[q] = side[q] === side[0] ? v : -v; return; } }
      const p = (leader + tn) % n; if (cnt[p] === 1) { play(p, pick(p)); continue; } const k = weighAll(p); let b = 0; let high = -1e9; for (let i = 0; i < k; i++) { const v = marks[i] + (rng() + rng() - 1) * noise; if (v > high) { high = v; b = i; } } play(p, cards[b]);
    }
    for (let q = 0; q < n; q++) val[q] = payoff(q);
  }
  /** Der beste Zug an der Wurzel. at(i) ist sein Knoten. Liegt er nicht sichtbar vor dem Vorschlag der Faustregel, gilt der. */
  function favourite(size, at, base) {
    let pickAt = -1; let high = -1e9; for (let i = 0; i < size; i++) { const x = at(i); if (!x) continue; const v = won[x] / seen[x] - PROFI.sure * 0.4 / Math.sqrt(seen[x]); if (v > high) { high = v; pickAt = i; } }
    const a = pickAt < 0 ? 0 : at(pickAt); const b = base < 0 ? 0 : at(base); if (a && b && a !== b && won[a] / seen[a] - won[b] / seen[b] < PROFI.margin * 0.4 * Math.sqrt(1 / seen[a] + 1 / seen[b])) return base; return pickAt;
  }
  /**
   * Alle Verteilungen teilen sich einen Baum: Wer am Zug ist, entscheidet nach dem, was offen liegt, und nicht nach den Karten der anderen.
   * So fällt niemand darauf herein, dass in der gedachten Runde alle alles wissen.
   */
  function ponder(mix, until, rng) {
    if (!kids) { kids = new Int32Array(NODES * 40); seen = new Int32Array(NODES); won = new Float64Array(NODES); } kids.fill(0, 0, used * 40); seen.fill(0, 0, used); won.fill(0, 0, used); used = 1; const { c, tau, floor, first, noise } = PROFI; const tail = n === 2 ? PROFI.tail : 0;
    // Wie weit streut das Ergebnis? Daran misst sich, was ein großer Unterschied ist.
    const mean = [0, 0, 0, 0, 0]; const square = [0, 0, 0, 0, 0]; const tries = 24; for (let i = 0; i < tries; i++) { mix(); runOut(noise * 2, rng, tail); for (let q = 0; q < n; q++) { mean[q] += val[q] / tries; square[q] += val[q] * val[q] / tries; } } for (let q = 0; q < n; q++) unit[q] = 0.4 / Math.max(0.15, Math.sqrt(Math.max(0, square[q] - mean[q] * mean[q])));
    const path = []; const actor = []; let runs = 0; let base = -1;
    for (; runs < PROFI.rounds; runs++) {
      if ((runs & 7) === 7 && now() > until) break; mix(); path.length = 0; actor.length = 0; let node = 0; let grown = false;
      while (!over() && !grown && used < NODES - 2) {
        const p = (leader + tn) % n; const k = weighAll(p); if (k === 1) { play(p, cards[0]); continue; }
        let high = -1e9; for (let i = 0; i < k; i++) if (marks[i] > high) { high = marks[i]; if (!node && !runs) base = cards[i]; } let all = 0; let some = 0; let sum = 0; for (let i = 0; i < k; i++) { all += prior[i] = Math.exp((marks[i] - high) / tau); const x = kids[node * 40 + cards[i]]; if (x) { some += seen[x]; sum += won[x]; } }
        const usual = some ? sum / some : 0; const root = c * Math.sqrt(some + 1); let b = 0; let score = -1e9;
        for (let i = 0; i < k; i++) { const x = kids[node * 40 + cards[i]]; const q = floor + (1 - floor * k) * prior[i] / all; const u = x ? won[x] / seen[x] + root * q / (1 + seen[x]) : usual - first + root * q; if (u > score) { score = u; b = i; } }
        const at = node * 40 + cards[b]; let kid = kids[at]; if (!kid) { kid = kids[at] = used++; grown = true; } path.push(kid); actor.push(p); node = kid; play(p, cards[b]);
      }
      runOut(noise, rng, tail); for (let i = 0; i < path.length; i++) { const p = actor[i]; seen[path[i]]++; won[path[i]] += val[p] * unit[p]; }
    }
    ponder.rounds = runs; return favourite(40, (i) => kids[i], base);
  }

  /** Siegchance, wenn seat die Karte vom Rang r in Farbe s ruft und goal Augen braucht. */
  function chanceOf(seat, deals, s, r, goal, until = Infinity) {
    let ok = 0; let k = 0; const card = s * 10 + r;
    for (const d of deals) {
      if (k >= 40 && (k & 7) === 0 && now() > until) break; k++;
      n = 5; T = s; follow = d.follow; need = goal; caller = seat; calledCard = card; hand.set(d.hand); cnt.fill(8); gone.fill(0); eyes.fill(0); left = 0; up = -1; tn = 0; best = 0; pot = 0; shown = false; leader = d.first;
      for (let p = 0; p < 5; p++) side[p] = p === seat || hand[p * 4 + s] >> r & 1 ? 0 : 1; finish(); let e = 0; for (let p = 0; p < 5; p++) if (!side[p]) e += eyes[p]; if (e >= goal) ok++;
    }
    return ok / k;
  }
  function dealsFor(state, mix, tries) { const out = []; for (let k = 0; k < tries; k++) { mix(); out.push({ hand: hand.slice(), first: state.first, follow }); } return out; }

  return {
    top: 4,
    choose({ legal, seat, level = 2, rng, sample, game, ms = 1200, options: ask }) {
      const has = (id) => legal.some((a) => a.id === id); const state = sample(); const ladder = game.LADDER[state.opt.leiter]; const skill = level > 3 ? { ...SKILL[3], ms: ms * 0.9, worlds: 20000, tries: Math.min(PROFI.most, ms) } : SKILL[level] || SKILL[2];
      if (has('tauschen') && (level > 1 || rng() < 0.7)) return 'tauschen';
      if (has('zeichen') && (level > 1 || rng() < 0.7)) return 'zeichen';

      const until = level > 3 ? now() + skill.ms : Infinity;
      if (state.phase === 'ruf') {
        const deals = dealsFor(state, dealer(game, state, seat, sample, ladder, rng), skill.tries); const own = state.hands[seat]; const steps = game.ladderOf(state); const first = state.bid === null ? 0 : state.bid + 1; const noise = () => (level === 1 ? (rng() - 0.5) * 0.3 : 0);
        // So hoch wie möglich rufen: Je tiefer die Karte, desto schwächer der Partner
        for (let i = first; i < Math.min(steps.length, first + 4); i++) {
          if (!has(`ruf:${i}`)) break; let good = 0;
          for (let s = 0; s < 4; s++) { if (own.includes(`${SUITS[s]}${steps[i].rank}.0`) || own.filter((c) => c[0] === SUITS[s]).length < 2) continue; good = Math.max(good, chanceOf(seat, deals, s, ladder.indexOf(steps[i].rank), steps[i].need, until) + noise()); }
          if (good > skill.call) return `ruf:${i}`;
        }
        return 'passe';
      }
      if (state.phase === 'farbe') {
        const r = ladder.indexOf(state.wanted); let good = 'farbe:C'; let high = -9;
        if (state.log.length) { const count = (s) => state.hands[seat].filter((c) => c[0] === s).reduce((a, c) => a + 2 + ladder.indexOf(c[1]), 0) - (state.hands[seat].includes(`${s}${state.wanted}.0`) ? 12 : 0); for (const s of SUITS) if (count(s) > high) { high = count(s); good = `farbe:${s}`; } return good; }
        const deals = dealsFor(state, dealer(game, state, seat, sample, ladder, rng), skill.tries * 2);
        for (let s = 0; s < 4; s++) { const alone = state.hands[seat].includes(`${SUITS[s]}${state.wanted}.0`); const x = (chanceOf(seat, deals, s, r, state.need, until) - 0.5) * (alone ? 2 : 1); if (x > high) { high = x; good = `farbe:${SUITS[s]}`; } }
        return good;
      }

      const plays = legal.filter((a) => a.card); if (plays.length === 1) return plays[0].id;
      if (level === 1) {
        if (rng() < 0.15) return rng.pick(plays).id; world(state, ladder); const k = weighAll(seat); let b = 0; let high = -1e9; for (let i = 0; i < k; i++) { const v = marks[i] + (rng() + rng() - 1) * 9; if (v > high) { high = v; b = i; } }
        const id = `karte:${SUITS[(cards[b] / 10) | 0]}${ladder[cards[b] % 10]}.0`; return has(id) ? id : plays[0].id;
      }
      const probe = ask?.probe?.[level]; if (level > 3 && !probe?.old && !(state.n === 2 && !state.talon.length)) {
        Object.assign(PROFI, START, probe); const c = ponder(dealer(game, state, seat, sample, ladder, rng), now() + skill.ms, rng); const id = `karte:${SUITS[(c / 10) | 0]}${ladder[c % 10]}.0`; if (has(id)) return id;
      }
      return explore(seat, state, dealer(game, state, seat, sample, ladder, rng), ladder, skill, plays);
    },
    /** Für Tests und zum Einstellen. */
    _lab: { PROFI, ponder, NAMES, RULES, SKILL, world, play, pick, finish, payoff, solve, over, save, load, chanceOf, state: () => ({ eyes: [...eyes], next: (leader + tn) % n, left, tn }), side: () => [...side] },
  };
};
