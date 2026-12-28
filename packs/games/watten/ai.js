/*
 * KI für Watten.
 *
 *  1. Rechenkern auf Zahlen: Eine Karte ist 0 bis 32 (32 ist der Weli). solve() rechnet eine Runde mit offenen
 *     Karten zu Ende. Weil drei Stiche genügen, dauert das nur Bruchteile einer Millisekunde.
 *  2. Mögliche Verteilungen aus sample(). Was jemand genannt, gesagt, erhöht oder liegen gelassen hat, macht
 *     manche Verteilungen wahrscheinlicher als andere (belief). Daraus werden passende gezogen.
 *  3. guess() schätzt, was ein anderer Spieler von seinem Blatt hält, nur mit dem, was er selbst sieht. Damit sagt
 *     die KI voraus, wer aufgibt, und deutet, was eine Erhöhung bedeutet. So entstehen auch die Bluffs: Erhöht wird,
 *     wenn sich das über alle möglichen Blätter der Gegner lohnt, nicht nach Zufall.
 *  4. Gerechnet wird in Gewinnchancen der Partie (worth), damit der Punktestand mitzählt.
 */
export default (kit) => {
  const SUITS = 'CSHD'; const RANKS = '789TJQKA'; const WELI = 32;
  const CARDS = Array.from({ length: 33 }, (_, c) => (c === WELI ? 'D6.0' : `${SUITS[c >> 3]}${RANKS[c & 7]}.0`)); const CODE = Object.fromEntries(CARDS.map((id, c) => [id, c]));
  const suitOf = (c) => (c === WELI ? 3 : c >> 3);
  const LIMIT = { 1: 30, 2: 60, 3: 105, 4: 300 };        // Rechenzeit je Zug in ms
  const DRAWS = { 1: 12, 2: 60, 3: 260, 4: 1200 };        // gemischte Verteilungen
  const WORLDS = { 1: 3, 2: 8, 3: 70, 4: 300 };        // davon durchgerechnete

  /* ---------------------------------------------------------------- */
  /* Tabellen je Schlag und Trumpffarbe                                 */
  /* ---------------------------------------------------------------- */
  let game = null; let opt = null; let optKey = ''; let tables = {};
  const MODES = { nie: 0, hauptschlag: 1, erster: 2, trumpf: 3, farbe: 4 };
  function useRules(g, o) { game = g; opt = o; const key = `${o.krit}${o.guter}${o.weli}${o.zugeben}${o.blind}`; if (key !== optKey) { optKey = key; tables = {}; } }
  function tableOf(schlag, farbe) {
    const key = `${schlag}${farbe}`; if (tables[key]) return tables[key];
    const s = { opt, schlag, farbe }; const t = { pw: new Int8Array(33), tr: new Uint8Array(33), keep: new Uint8Array(33), chief: CODE[game.chief(s)], mode: opt.blind ? 0 : MODES[opt.zugeben], schlag: RANKS.indexOf(schlag), farbe: SUITS.indexOf(farbe) };
    CARDS.forEach((id, c) => { t.pw[c] = game.power(s, id); t.tr[c] = game.isTrump(s, id) ? 1 : 0; t.keep[c] = game.mayKeep(s, id) ? 1 : 0; });
    return (tables[key] = t);
  }

  /* ---------------------------------------------------------------- */
  /* Rechenkern                                                         */
  /* ---------------------------------------------------------------- */
  let T = null; let pw = null; let n = 4; let done = 0;                 // done: Stiche vor dem laufenden
  const side = new Int8Array(4); const held = [0, 1, 2, 3].map(() => new Int8Array(5)); const size = new Int8Array(4); const mask = new Int32Array(4);
  const TT = new Int32Array(1 << 14); const TV = new Int8Array(1 << 14); let gen = 0;
  /** Lädt eine Verteilung: hands je Sitz als Kartennummern, schwache zuerst. */
  function load(table, hands) {
    T = table; pw = T.pw; if (++gen > 126) { gen = 1; TT.fill(0); }
    for (let s = 0; s < n; s++) { const h = hands[s].slice().sort((a, b) => pw[a] - pw[b]); size[s] = h.length; mask[s] = (1 << h.length) - 1; for (let k = 0; k < h.length; k++) held[s][k] = h[k]; }
  }
  /** Erlaubte Karten als Bits (gleiche Regel wie playable() in game.js). */
  function legalMask(p, lead) {
    const m = mask[p]; if (lead < 0 || T.mode === 0) return m; const h = held[p]; const { tr, keep } = T; let need = 0;
    if (T.mode <= 2) { if (lead !== T.chief || (T.mode === 2 && done > 0)) return m; need = 1; } else if (tr[lead]) need = 2; else if (T.mode === 3) return m; else need = pw[lead] >= 20 ? 2 : 3;
    let own = 0; let low = 0;
    if (need < 3) { for (let k = 0; k < size[p]; k++) if (m >> k & 1 && tr[h[k]]) { own |= 1 << k; if (!keep[h[k]]) low = 1; } return !own || (need === 2 && !low) ? m : own; }
    const s = suitOf(lead); for (let k = 0; k < size[p]; k++) if (m >> k & 1) { if (pw[h[k]] >= 20) own |= 1 << k; else if (suitOf(h[k]) === s) { own |= 1 << k; low = 1; } }
    return low ? own : m;
  }
  /** Gewinnt Seite 0, wenn ab hier alle offen spielen? a, b: Stiche beider Seiten. */
  function lead0(leader, a, b) {
    if (a === 3) return 1; if (b === 3) return 0;
    const key = (mask[0] | mask[1] << 5 | mask[2] << 10 | mask[3] << 15 | leader << 20 | a << 22) | gen << 24; const slot = (Math.imul(key, 0x9e3779b1) >>> 18);
    if (TT[slot] === key) return TV[slot];
    // Hat der Ausspielende genug Karten, die niemand gegenüber übertrifft, ist die Runde entschieden.
    const own = side[leader]; let foe = 19; for (let s = 0; s < n; s++) if (side[s] !== own && mask[s]) foe = Math.max(foe, pw[held[s][31 - Math.clz32(mask[s])]]);
    let sure = 0; for (let k = size[leader] - 1; k >= 0 && pw[held[leader][k]] >= Math.max(20, foe); k--) if (mask[leader] >> k & 1) sure++;
    const v = sure >= 3 - (own === 0 ? a : b) ? 1 - own : step(leader, 0, -1, -1, -1, a, b); TT[slot] = key; TV[slot] = v; return v;
  }
  function step(p, laid, best, bestPower, lead, a, b) {
    if (laid === n) { done++; const v = side[best] === 0 ? lead0(best, a + 1, b) : lead0(best, a, b + 1); done--; return v; }
    const max = side[p] === 0; const want = max ? 1 : 0; const m = legalMask(p, lead); const h = held[p]; const next = p + 1 === n ? 0 : p + 1; const ls = lead < 0 ? -1 : suitOf(lead); const last = laid === n - 1;
    const mate = best >= 0 && side[best] === side[p];
    // Erst die Karten, die stechen: ausspielend von oben, sonst die billigste zuerst. Als Letzter genügt die billigste.
    let losers = 0; let low = -1;
    if (lead < 0) {
      for (let k = size[p] - 1; k >= 0; k--) if (m >> k & 1) { const c = h[k]; if (k < size[p] - 1 && m >> (k + 1) & 1 && pw[h[k + 1]] === pw[c] && pw[c] >= 20) continue; mask[p] ^= 1 << k; const v = step(next, 1, p, pw[c], c, a, b); mask[p] ^= 1 << k; if (v === want) return want; }
      return 1 - want;
    }
    for (let k = 0; k < size[p]; k++) if (m >> k & 1) {
      const c = h[k]; const power = pw[c] >= 20 ? pw[c] : suitOf(c) === ls && bestPower < 20 ? pw[c] : -1;
      if (power > bestPower) { if (mate && last) { if (low < 0) low = k; continue; } mask[p] ^= 1 << k; const v = step(next, laid + 1, p, power, lead, a, b); mask[p] ^= 1 << k; if (v === want) return want; if (last) break; } else losers |= 1 << k;
    }
    // Dann Abwerfen: jede einfache Karte, sonst nur der kleinste Trumpf.
    let plain = false;
    for (let k = 0; k < size[p]; k++) if (losers >> k & 1) { if (pw[h[k]] >= 20) { if (plain) break; plain = true; } else plain = true; mask[p] ^= 1 << k; const v = step(next, laid + 1, best, bestPower, lead, a, b); mask[p] ^= 1 << k; if (v === want) return want; if (pw[h[k]] >= 20) break; }
    if (low >= 0 && !plain) { mask[p] ^= 1 << low; const v = step(next, laid + 1, p, pw[h[low]], lead, a, b); mask[p] ^= 1 << low; if (v === want) return want; }
    return 1 - want;
  }

  /* ---------------------------------------------------------------- */
  /* Was denkt ein anderer über sein Blatt?                             */
  /* ---------------------------------------------------------------- */
  const FEATURES = 6; const seen = new Uint8Array(33); const X = new Float64Array(FEATURES); const top = new Float64Array(5);
  /**
   * Merkmale eines Blatts aus Sicht seines Besitzers. hand: Kartennummern, at: Stelle im Verlauf (log), an der er dran ist.
   * X: 1, Sicherheit der besten drei Karten, Aussicht auf den laufenden Stich, wer von den Gegnern noch kommt.
   */
  function features(st, t, seat, hand, at) {
    seen.fill(0); for (let i = 0; i < at; i++) seen[st.log[i]] = 1; for (const c of hand) seen[c] = 1;
    let unseen = 0; for (const c of st.deck) if (!seen[c]) unseen++;
    const trick = at % st.n; const from = at - trick; let foes = 0; let foesLater = 0; let mateLater = 0;
    for (let q = 0; q < st.n; q++) if (st.side[q] !== st.side[seat]) foes += 5 - Math.floor(at / st.n);
    for (let k = trick + 1; k < st.n; k++) { const q = (st.log2[from]?.seat ?? seat) + k; if (st.side[q % st.n] === st.side[seat]) mateLater++; else foesLater++; }
    const f = Math.min(0.95, foes / Math.max(1, unseen)); const over = (p) => { let u = 0; for (const c of st.deck) if (!seen[c] && t.pw[c] > p) u++; return u; };
    top.fill(0); let k = 0; for (const c of hand) top[k++] = t.pw[c] >= 20 ? (1 - f) ** over(t.pw[c]) : t.pw[c] * 0.012;
    top.sort(); // aufsteigend
    X[0] = 1; X[1] = top[4]; X[2] = top[3]; X[3] = top[2]; X[4] = 0; X[5] = 0;
    if (trick) {
      let b = 0; const lead = st.log[from]; const eff = (c) => (t.pw[c] >= 20 ? t.pw[c] : suitOf(c) === suitOf(lead) ? t.pw[c] : -1); for (let i = 1; i < trick; i++) if (eff(st.log[from + i]) > eff(st.log[from + b])) b = i;
      const bp = eff(st.log[from + b]); const mine = st.side[st.log2[from + b].seat] === st.side[seat]; const hold = (p) => (1 - Math.min(0.95, 5 / Math.max(5, unseen)) * foesLater * 0.8) ** (over(p) > 0 ? 1 : 0);
      let can = 0; for (const c of hand) if (eff(c) > bp) can = Math.max(can, hold(eff(c))); X[4] = mine ? Math.max(can, hold(bp)) : Math.max(can, mateLater * 0.25); X[5] = 1;
    }
    return X;
  }
  /** Gewichte je Zwischenstand (eigene Stiche * 3 + fremde), aus Selbstspiel gelernt. */
  let WEIGHTS = [[-0.93, 1.5, 1.93, 0.77, 0.83, -0.59], [-1.31, 1.4, 1.64, 0.92, 1.23, -1.09], [-2.85, 1.73, 1.48, -0.12, 0.93, -0.78], [-0.6, 1.89, 2.3, 0.96, 0.7, -0.47], [-1.05, 1.71, 1.62, 0.65, 0.89, -0.56], [-1.77, 1.26, 1.06, 0, 1.99, -1.23], [0.52, 3.24, 1.06, 0.23, 0.44, -0.03], [-0.42, 2.34, 0.83, 0, 1.54, -0.65], [-0.71, 1.42, 0, 0, 4.4, -2.53]];
  const logistic = (x) => 1 / (1 + Math.exp(-x));
  function guess(st, t, seat, hand, at) {
    const x = features(st, t, seat, hand, at); let a = 0; let b = 0; for (let i = 0; i < Math.floor(at / st.n); i++) if (st.side[st.won[i]] === st.side[seat]) a++; else b++;
    const w = WEIGHTS[Math.min(2, a) * 3 + Math.min(2, b)]; let z = 0; for (let i = 0; i < FEATURES; i++) z += w[i] * x[i]; return logistic(z);
  }
  /** So spielen andere erfahrungsgemäß: wann sie erhöhen, wann sie aufgeben. q ist ihre eigene Einschätzung. */
  const HABIT = { raise: [[0.05, 0.68, 12], [0.01, 0.8, 9], [0.01, 0.76, 9], [0.01, 0.8, 9]], fold: [[0.02, 0.44, 10], [0.02, 0.24, 7]] };
  /** nth: die wievielte Erhöhung der Runde es ist. Mit jeder gehört mehr dazu. */
  const raises = (q, nth) => { const [floor, at, steep] = HABIT.raise[Math.min(3, nth)]; return floor + (1 - floor) * logistic((q - at) * steep); };
const folds = (q, nth) => { const [floor, at, steep] = HABIT.fold[Math.min(1, nth)]; return floor + (0.97 - floor) * logistic((at - q) * steep); };   // je mehr schon auf dem Spiel steht, desto seltener

  /* ---------------------------------------------------------------- */
  /* Schlag und Farbe                                                   */
  /* ---------------------------------------------------------------- */
  /** Ungefährer Wert eines Blatts in Stichen, wenn Schlag und Farbe feststehen. */
  const VALUE = new Float64Array(64); for (let p = 0; p < 64; p++) VALUE[p] = p >= 61 ? 0.9 + (p - 61) * 0.05 : p === 50 ? 0.92 : p === 49 ? 0.86 : p === 48 ? 0.8 : p === 40 ? 0.62 : p >= 20 ? 0.16 + (p - 20) * 0.035 : p * 0.012;
  const handValue = (t, hand) => { let v = 0; for (const c of hand) v += VALUE[t.pw[c]]; return v; };
  const rankValue = (r, hand) => { let v = 0; let same = 0; for (const c of hand) if (c !== WELI && (c & 7) === r) { same++; if (!(opt.krit && (c === 0 || c === 24 || c === 22))) v += 0.62; } return v + (same > 1 ? 0.15 : 0); };
  /** Wie wahrscheinlich nennt jemand mit diesem Blatt gerade diese Farbe oder diesen Schlag? */
  function nameOdds(what, schlag, farbe, hand) {
    let all = 0; let own = 0;
    if (what === 'schlag') { for (let r = 0; r < 8; r++) { const e = Math.exp(5 * rankValue(r, hand)); all += e; if (RANKS[r] === schlag) own = e; } } else for (const f of SUITS) { const e = Math.exp(6 * handValue(tableOf(schlag, f), hand)); all += e; if (f === farbe) own = e; }
    return own / all;
  }

  /* ---------------------------------------------------------------- */
  /* Was macht eine Verteilung wahrscheinlich?                          */
  /* ---------------------------------------------------------------- */
  /** Öffentliche Lage, einmal je Zug aufbereitet. */
  function publicOf(state) {
    return { n: state.n, side: state.hands.map((_, s) => game.sideOf(state, s)), log: state.log.map((x) => CODE[x.card]), log2: state.log, won: state.won, deck: game.deckOf(opt).map((c) => CODE[c]) };
  }
  /** Blatt eines Sitzes, wie es an der Stelle at im Verlauf war. */
  const handAt = (st, seat, hand, at) => { const h = hand.slice(); for (let i = at; i < st.log.length; i++) if (st.log2[i].seat === seat) h.push(st.log[i]); return h; };
  function belief(state, st, t, hands, me, level) {
    let w = 1;
    for (const x of state.names) if (x.seat !== me && state[x.what] && !opt.blind && opt.ansage === 'laut') {
      const h = handAt(st, x.seat, hands[x.seat], 0); if (x.what === 'schlag') w *= nameOdds('schlag', state.schlag, null, h); else w *= state.names[0] === x ? 1 : nameOdds('farbe', state.schlag, state.farbe, h);
    }
    if (level < 2) return w; let nth = -1;
    for (const x of state.talk) {
      if (x.what === 'mehr') nth++; if (x.seat === me) continue; const at = x.trick * st.n + x.laid;
      if (x.what === 'mehr') w *= raises(guess(st, t, x.seat, handAt(st, x.seat, hands[x.seat], at), at), nth);
      else if (x.what === 'mit') w *= 1 - folds(guess(st, t, x.seat, handAt(st, x.seat, hands[x.seat], at), at), nth); else if (x.what === 'nein') w *= folds(guess(st, t, x.seat, handAt(st, x.seat, hands[x.seat], at), at), nth);
      else if (level > 2) { features(st, t, x.seat, handAt(st, x.seat, hands[x.seat], at), at); const good = X[1]; w *= x.what === 'hab' ? 0.12 + good : x.what === 'nix' ? 1.15 - good : 1.1 - 0.7 * Math.max(good * 0.6, X[4]); }
    }
    if (level < 3) return w;
    // Wer einen fremden Stich liegen lässt, hatte meist nichts Höheres.
    for (let i = 0; i < st.log.length; i++) {
      const k = i % st.n; if (!k) continue; const { seat } = st.log2[i]; if (seat === me) continue; const from = i - k; const lead = st.log[from]; const eff = (c) => (t.pw[c] >= 20 ? t.pw[c] : suitOf(c) === suitOf(lead) ? t.pw[c] : -1);
      let b = 0; for (let j = 1; j < k; j++) if (eff(st.log[from + j]) > eff(st.log[from + b])) b = j; const bp = eff(st.log[from + b]);
      if (st.side[st.log2[from + b].seat] === st.side[seat] || eff(st.log[i]) > bp) continue;
      let could = false; for (const c of hands[seat]) if (eff(c) > bp) could = true; for (let j = i + 1; j < st.log.length; j++) if (st.log2[j].seat === seat && eff(st.log[j]) > bp) could = true;
      if (could) w *= k === st.n - 1 ? 0.18 : 0.4;
    }
    return w;
  }

  /** Zieht passende Verteilungen: { t, hands } je Welt. */
  function imagine(sample, me, level, end) {
    const all = []; let sum = 0; let st = null;
    for (let i = 0; i < DRAWS[level] && (i < 8 || performance.now() < end); i++) {
      const s = sample(); st ||= publicOf(s); const hands = s.hands.map((h) => h.map((c) => CODE[c])); const t = s.schlag && s.farbe ? tableOf(s.schlag, s.farbe) : null;
      const w = Math.max(1e-9, t || s.schlag ? belief(s, st, t, hands, me, level) : 1); sum += w; all.push({ t, hands, w, schlag: s.schlag, farbe: s.farbe });
    }
    const out = []; const step1 = sum / WORLDS[level]; let at = step1 / 2; let run = 0;
    for (const x of all) { run += x.w; while (at < run && out.length < WORLDS[level]) { out.push(x); at += step1; } }
    // Bei knapper Zeit zählen die ersten, deshalb nicht in der Reihenfolge des Ziehens lassen.
    for (let i = out.length - 1, j = 7; i > 0; i--) { j = (j * 31 + 17) % (i + 1); [out[i], out[j]] = [out[j], out[i]]; }
    return { st, worlds: out };
  }

  /* ---------------------------------------------------------------- */
  /* Wert eines Punktestands                                            */
  /* ---------------------------------------------------------------- */
  const equity = {};
  /** Chance, die Partie bei a zu b Punkten zu gewinnen. Eine Runde bringt meist 2, manchmal 3 oder 4 Punkte. */
  function worth(goal, a, b) {
    if (a >= goal) return 1; if (b >= goal) return 0; const map = (equity[goal] ||= {}); const key = a * 64 + b; if (key in map) return map[key];
    let v = 0; for (const [gain, p] of [[2, 0.6], [3, 0.3], [4, 0.1]]) v += p * 0.5 * (worth(goal, a + gain, b) + worth(goal, a, b + gain)); return (map[key] = v);
  }
  function scale(state, me) {
    const own = state.sum[me]; const foes = state.sum.filter((_, s) => game.sideOf(state, s) !== game.sideOf(state, me)); const foe = Math.max(...foes); const { goal } = state;
    if (!goal) return { win: (v) => v, lose: (v) => -v, unit: 1 };
    const win = (v) => worth(goal, own + v, foe); const lose = (v) => worth(goal, own, foe + v); return { win, lose, unit: Math.max(0.01, (win(1) - lose(1)) / 2) };
  }

  /* ---------------------------------------------------------------- */
  /* Entscheiden                                                        */
  /* ---------------------------------------------------------------- */
  const setSides = (st, me) => { n = st.n; for (let s = 0; s < n; s++) side[s] = st.side[s] === st.side[me] ? 0 : 1; mask[3] = 0; };
  const count = (st, me) => { let a = 0; let b = 0; for (const w of st.won) if (st.side[w] === st.side[me]) a++; else b++; return [a, b]; };
  /** Wie der laufende Stich steht: { best, power, lead }. */
  function tableNow(st, t) {
    const laid = st.log.length % st.n; if (!laid) return { best: -1, power: -1, lead: -1, laid }; const from = st.log.length - laid; const lead = st.log[from]; let best = -1; let power = -2;
    for (let i = 0; i < laid; i++) { const c = st.log[from + i]; const p = t.pw[c] >= 20 ? t.pw[c] : suitOf(c) === suitOf(lead) ? t.pw[c] : -1; if (p > power) { power = p; best = st.log2[from + i].seat; } }
    return { best, power, lead, laid };
  }
  /** Rechnet eine Welt ab hier zu Ende. first: Karte, die p zuerst legt, oder -1. */
  function outcome(st, w, me, p, first) {
    const [a, b] = count(st, me); done = st.won.length; const { best, power, lead, laid } = tableNow(st, w.t); if (first < 0) return laid ? step(p, laid, best, power, lead, a, b) : lead0(p, a, b);
    let k = 0; while (held[p][k] !== first) k++; mask[p] ^= 1 << k; const e = w.t.pw[first] >= 20 ? w.t.pw[first] : lead < 0 || suitOf(first) === suitOf(lead) ? w.t.pw[first] : -1; const up = laid === 0 || e > power; const v = step((p + 1) % n, laid + 1, up ? p : best, up ? e : power, lead < 0 ? first : lead, a, b); mask[p] ^= 1 << k; return v;
  }

  /** Bewertet jede erlaubte Karte: Anteil der Welten, in denen die Runde gewonnen wird. */
  function weigh(st, worlds, me, cards, end) {
    setSides(st, me); const sum = new Float64Array(cards.length); const each = []; let k = 0;
    for (const w of worlds) { if (k >= 3 && performance.now() > end) break; load(w.t, w.hands); const row = cards.map((c, i) => { const v = outcome(st, w, me, me, c); sum[i] += v; return v; }); each.push(row); k++; }
    return { rate: Array.from(sum, (x) => x / Math.max(1, k)), each };
  }

  /* ---------------------------------------------------------------- */
  /* Profi: ein Baum für alle Verteilungen                              */
  /* ---------------------------------------------------------------- */
  /**
   * tree: Anteil der Zeit für die Baumsuche · c: Neugier · sure: so viele Standardfehler werden vom Mittel abgezogen, bevor die beste Karte gewinnt ·
   * high, freq, edge: Erhöhen ab dieser Aussicht, so oft, bei so viel erwartetem Vorteil · bluff, trick: Was ein Bluff im Schnitt kosten darf, wie oft er gemacht wird
   */
  const PROFI = { tree: 0.5, c: 0.5, sure: 1, high: 0.79, freq: 0.65, edge: 0.18, bluff: -0.12, trick: 0.25, fold: 0.17, stay: 0.12, back: 0.6, rounds: 1e7 }; const START = { ...PROFI };
  const NODES = 40000; const kids = new Int32Array(NODES * 33); const visits = new Int32Array(NODES); const gains = new Float64Array(NODES); const could = new Int32Array(NODES); let used = 1;
  /**
   * Wer am Zug ist, entscheidet nach dem, was offen liegt, und nicht nach den Karten der anderen: Alle Verteilungen teilen sich einen Baum.
   * Erst wo er aufhört, wird mit offenen Karten zu Ende gerechnet. Rückgabe: Chance je Karte, schon um die Unsicherheit gemindert.
   */
  function ponder(st, worlds, me, cards, end) {
    kids.fill(0, 0, used * 33); visits.fill(0, 0, used); gains.fill(0, 0, used); could.fill(0, 0, used); used = 1; setSides(st, me); const path = []; const actor = []; let runs = 0; const { c, sure } = PROFI; const from = st.won.length;
    for (; runs < PROFI.rounds; runs++) {
      if ((runs & 7) === 7 && performance.now() > end) break; const w = worlds[runs % worlds.length]; load(w.t, w.hands); let [a, b] = count(st, me); done = from; let { best, power, lead, laid } = tableNow(st, w.t); let p = me; path.length = 0; actor.length = 0; let node = 0; let v = -1;
      while (v < 0) {
        const m = legalMask(p, lead); const h = held[p]; let kid = 0; let at = -1; let score = -1e9;
        for (let k = 0; k < size[p]; k++) if (m >> k & 1) { const x = kids[node * 33 + h[k]]; if (!x) { const u = 1e6 + k; if (u > score) { score = u; at = k; kid = 0; } continue; } could[x]++; const u = gains[x] / visits[x] + c * Math.sqrt(Math.log(could[x] + 1) / visits[x]); if (u > score) { score = u; at = k; kid = x; } }
        const card = h[at]; const grown = !kid; if (!kid && used < NODES - 1) { kid = used++; kids[node * 33 + card] = kid; could[kid] = 1; } path.push(kid); actor.push(side[p]); node = kid; mask[p] ^= 1 << at;
        const e = w.t.pw[card] >= 20 ? w.t.pw[card] : lead < 0 || suitOf(card) === suitOf(lead) ? w.t.pw[card] : -1; if (!laid || e > power) { best = p; power = e; } if (lead < 0) lead = card; laid++; p = p + 1 === n ? 0 : p + 1;
        if (laid === n) { if (side[best] === 0) a++; else b++; done++; p = best; laid = 0; best = -1; power = -1; lead = -1; if (a === 3) v = 1; else if (b === 3) v = 0; }
        if (v < 0 && grown) v = laid ? step(p, laid, best, power, lead, a, b) : lead0(p, a, b);
      }
      for (let i = 0; i < path.length; i++) if (path[i]) { visits[path[i]]++; gains[path[i]] += actor[i] === 0 ? v : 1 - v; }
    }
    ponder.rounds = runs; return cards.map((x) => { const k = kids[x]; return k ? gains[k] / visits[k] - sure * 0.5 / Math.sqrt(visits[k]) : 0; });
  }

  /** Mit offenen Karten gerechnet wirkt alles etwas eindeutiger, als es ist. */
  const calm = (p) => 0.5 + (p - 0.5) * 0.92;
  /** Lohnt sich eine Erhöhung? win[i]: gewinnt die eigene Seite in Welt i, value: was die Runde jetzt wert ist. */
  function raiseGain(state, st, worlds, win, me, value, level) {
    const { win: W, lose: L, unit } = scale(state, me); let now = 0; let up = 0; let fold = 0; const foes = game.foesAfter(state, me); const at = st.log.length; const nth = state.talk.filter((x) => x.what === 'mehr').length + 1;
    win.forEach((v, i) => {
      const { t, hands } = worlds[i]; let f = 1; let back = 0; const p = calm(v);
      for (const s of opt.antwort === 'gemeinsam' ? foes : foes.slice(0, 1)) { const q = guess(st, t, s, hands[s], at); f *= folds(q, nth - 1); back = Math.max(back, raises(q, nth)); }
      if (level < 3) f *= 0.4; now += p * W(value) + (1 - p) * L(value);
      up += f * W(value) + (1 - f) * (p * W(value + 1) + (1 - p) * L(value + 1) + back * unit * (p > 0.5 ? 0.4 : -0.7)); fold += f;   // back: Sie erhöhen selbst noch einmal
    });
    const k = win.length || 1; return { gain: (up - now) / k / unit, fold: fold / k };
  }

  const SURE = 0.79;                 // ab dieser Aussicht wird ohne Hintergedanken erhöht
  const BLUFF = -0.12;               // so viel darf ein Bluff im Schnitt kosten, in Punkten. Wer nie blufft, dem glaubt jeder
  /** Hat der Sitz oder sein Partner in dieser Runde schon dieses Zeichen gegeben? */
  const told = (state, seat, what) => state.talk.some((x) => x.what === what && game.sideOf(state, x.seat) === game.sideOf(state, seat));
  function chooseCard({ state, st, worlds, legal, seat, level, rng, end }) {
    const plays = legal.filter((a) => a.id.startsWith('karte:')); const cards = plays.map((a) => CODE[a.card]); const may = (id) => legal.some((a) => a.id === id);
    const deep = level > 3 && PROFI.tree > 0; const start = performance.now(); const { rate, each } = weigh(st, worlds, seat, cards, deep ? end - (end - start) * PROFI.tree : end); const t0 = worlds[0].t; const strength = (c) => (opt.blind ? worlds.reduce((x, w) => x + w.t.pw[c], 0) / worlds.length : t0.pw[c]);
    // Haben die anderen schon zwei Stiche und liegen vorn, zählt nur noch stechen, auch wenn es hoffnungslos aussieht.
    const now = tableNow(st, t0); const last = now.best >= 0 && st.side[now.best] !== st.side[seat] && count(st, seat)[1] === 2 && !opt.blind; const beats = (c) => (t0.pw[c] >= 20 ? t0.pw[c] : suitOf(c) === suitOf(now.lead) ? t0.pw[c] : -1) > now.power;
    // Bei gleichen Aussichten die schwächere Karte, gute bleiben auf der Hand.
    const view = deep && cards.length > 1 ? ponder(st, worlds, seat, cards, end) : rate;
    const score = view.map((r, i) => r + (last && beats(cards[i]) ? 0.3 : 0) - strength(cards[i]) * 0.0012 + (level === 1 ? (rng() - 0.5) * 0.7 : level === 2 ? (rng() - 0.5) * 0.24 : 0)); let b = 0; score.forEach((x, i) => { if (x > score[b]) b = i; });
    const p = calm(rate[b]); brainLab.trace?.('karte', rate[b], seat);
    if (may('mehr')) {
      const win = each.map((row) => row[b]);
      if (level === 1) { if (p > 0.95 && win.length > 2 && handValue(t0, worlds[0].hands[seat]) > 1.6 && rng() < 0.5) return 'mehr'; } else {
        const { gain, fold } = raiseGain(state, st, worlds, win, seat, state.value, level); const bluff = p < 0.42;
        // Ein Bluff braucht eine gute Aussicht, dass die anderen aufgeben. Und nicht jeder, der sich lohnt, wird auch gemacht.
        const nth = state.talk.filter((x) => x.what === 'mehr').length;
        if (level === 2 ? (p > 0.7 + nth * 0.09 && gain > 0.2) || (bluff && !nth && fold > 0.05 && rng() < 0.08) : level === 3 ? gain > (bluff ? BLUFF : 0.18) + nth * 0.1 && (bluff ? fold > 0.17 && nth < 2 && !told(state, seat, 'nix') && rng() < 0.25 : p > SURE + nth * 0.05 && rng() < (st.won.length > 2 ? 0.45 : 0.65))
          : gain > (bluff ? PROFI.bluff : PROFI.edge) + nth * 0.1 && (bluff ? fold > PROFI.fold && nth < 2 && !told(state, seat, 'nix') && rng() < PROFI.trick : p > PROFI.high + nth * 0.05 && rng() < PROFI.freq)) return 'mehr';
      }
    }
    if (level > 1) { const sign = signal({ state, st, worlds, seat, legal, card: cards[b], level, rng }); if (sign) return sign; }
    return plays[b].id;
  }

  /** Dem Partner etwas zurufen: nur, wenn er in diesem Stich noch dran ist oder die Runde auf der Kippe steht. */
  function signal({ state, st, worlds, seat, legal, card, level, rng }) {
    if (opt.blind || !legal.some((a) => a.id === 'sag:hab')) return null; const mate = game.partnerOf(state, seat); const at = st.log.length; const laid = at % st.n;
    let later = false; for (let k = laid + 1; k < st.n; k++) if (((st.log2[at - laid]?.seat ?? seat) + k) % st.n === mate) later = true;
    const { t, hands } = worlds[0]; features(st, t, seat, hands[seat], at); const best = X[1]; const second = X[2]; const now = tableNow(st, t); const wins = now.best < 0 ? t.pw[card] : t.pw[card] >= 20 ? t.pw[card] : -1;
    if (!later && laid) return null; if (level === 2 && rng() < 0.5) return null;
    if (now.best >= 0 && st.side[now.best] !== st.side[seat] && wins <= now.power) return 'sag:du';
    if (best > 0.72 && second > 0.35) return 'sag:hab';
    return best < 0.22 && level > 2 && st.won.length < 2 && rng() < 0.35 ? 'sag:nix' : null;
  }

  function answer({ state, st, worlds, legal, seat, level, rng, end }) {
    const { ask } = state; const may = (id) => legal.some((a) => a.id === id); const giveUp = may('eher') ? 'eher' : 'auf'; setSides(st, seat); const win = [];
    for (const w of worlds) { if (win.length >= 3 && performance.now() > end) break; load(w.t, w.hands); win.push(outcome(st, w, seat, state.turn, -1)); }
    const p = calm(win.reduce((x, y) => x + y, 0) / win.length); brainLab.trace?.('antwort', p, seat); const { win: W, lose: L, unit } = scale(state, seat); const r = ask.value;
    if (level === 1) return p < 0.34 || handValue(worlds[0].t, worlds[0].hands[seat]) < 0.45 ? giveUp : 'mit';
    const go = (p * W(r) + (1 - p) * L(r) - L(r - 1)) / unit + (level > 3 ? PROFI.stay : level > 2 ? 0.12 : -0.15);      // danach darf nur noch die eigene Seite erhöhen
    if (may('mehr') && level > 2) { const { gain, fold } = raiseGain(state, st, worlds, win, seat, r, level); const nth = state.talk.filter((x) => x.what === 'mehr').length; if (gain > 0.2 + nth * 0.1 && (p > (level > 3 ? PROFI.back : 0.6) + nth * 0.08 || (fold > 0.4 && rng() < 0.5))) return 'mehr'; } else if (may('mehr') && p > 0.9) return 'mehr';
    return go > (giveUp === 'eher' ? 0.15 : 0) ? 'mit' : giveUp;
  }

  /** Schlag oder Farbe nennen: jede Möglichkeit in denselben Welten durchrechnen. */
  function chooseName({ state, st, worlds, legal, seat, level, rng, end }) {
    const { what } = state.names.find((x) => !state[x.what]); const hand = state.hands[seat].map((c) => CODE[c]); const value = (a) => { const [verb, arg] = a.id.split(':'); return verb === 'zeig' ? (what === 'schlag' ? arg[1] : arg[0]) : arg; };
    let list = [...new Map(legal.filter((a) => /^(schlag|farbe|zeig):/.test(a.id)).map((a) => [value(a), a])).entries()].map(([v, a]) => ({ v, a, own: what === 'schlag' ? rankValue(RANKS.indexOf(v), hand) : state.schlag ? handValue(tableOf(state.schlag, v), hand) : hand.reduce((x, c) => x + (suitOf(c) === SUITS.indexOf(v) ? 0.3 : 0), 0) }));
    list.sort((x, y) => y.own - x.own); if (level === 1) return { id: list[rng() < 0.75 ? 0 : Math.min(1, list.length - 1)].a.id, rate: 0.5 }; list = list.slice(0, level === 2 ? 3 : 5); const next = state.names.find((x) => !state[x.what] && x.what !== what); setSides(st, seat); let k = 0; const wins = new Float64Array(list.length);
    for (const w of worlds) {
      if (k >= 3 && performance.now() > end) break; k++;
      list.forEach((x, i) => {
        let schlag = what === 'schlag' ? x.v : state.schlag; let farbe = what === 'farbe' ? x.v : state.farbe;
        if (next) { const h = w.hands[next.seat]; if (next.what === 'farbe') { let b = -1; for (const f of SUITS) { const v = handValue(tableOf(schlag, f), h); if (v > b) { b = v; farbe = f; } } } else { let b = -1; for (const r of RANKS) { const v = handValue(tableOf(r, farbe), h); if (v > b) { b = v; schlag = r; } } } }
        load(tableOf(schlag, farbe), w.hands); done = 0; wins[i] += lead0(state.first, 0, 0);
      });
    }
    let b = 0; const score = list.map((x, i) => (wins[i] + 12 * (0.3 + x.own * 0.25)) / (k + 12));   // bei wenigen Welten zählt die Faustregel mehr
     score.forEach((x, i) => { if (x > score[b]) b = i; }); return { id: list[b].a.id, rate: wins[b] / k };
  }

  const brainLab = { PROFI, ponder, features, guess, publicOf, useRules, tableOf, CODE, load, legalMask, setTables: (w, h) => { WEIGHTS = w; Object.assign(HABIT, h || {}); }, HABIT, trace: null };

  return {
    /** Für Messungen und Tests. */
    lab: brainLab,

    top: 4,
    choose({ legal, seat, level, rng, game: g, sample, ms = 1200, options: ask }) {
      if (legal.length === 1) return legal[0].id; if (level > 3) { LIMIT[level] = ms * 0.9; DRAWS[level] = DRAWS[4]; WORLDS[level] = WORLDS[4]; Object.assign(PROFI, START, ask?.probe?.[level]); }
      const start = performance.now(); const end = start + LIMIT[level]; const state = sample(); useRules(g, state.opt); const ctx = { state, legal, seat, level, rng, end };
      Object.assign(ctx, imagine(sample, seat, level, start + LIMIT[level] * 0.45));
      if (state.phase === 'nennen' || state.phase === 'schoener') {
        if (state.phase === 'schoener') { let v = 0; const hand = state.hands[seat].map((c) => CODE[c]); for (let r = 0; r < 8; r++) v = Math.max(v, rankValue(r, hand)); for (const c of hand) if (opt.krit && (c === 0 || c === 24 || c === 22)) v += 0.9; return v > 0.95 ? 'nein' : 'ja'; }
        const { id, rate } = chooseName(ctx); return level > 1 && rate < 0.4 && legal.some((a) => a.id === 'schoener') ? 'schoener' : id;
      }
      return state.phase === 'antwort' ? answer(ctx) : chooseCard(ctx);
    },
  };
};
