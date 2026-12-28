/*
 * KI für Binokel.
 *
 * Aufbau
 *  1. Rechenkern auf Zahlen: Je Farbe sind zwölf Bits belegt, zwei je Rang (doppeltes Blatt). Eine Hand sind vier
 *     Zahlen. Eine ganze Runde zu Ende zu spielen dauert ein paar Mikrosekunden.
 *  2. Faustregeln (judge): bewerten jede Karte mit dem, was ihr Spieler am Tisch wissen kann.
 *  3. Mögliche Verteilungen (Worlds): Ausgehend von sample() werden verdeckte Karten getauscht. Gezeigte Fehlfarben,
 *     nicht erfüllter Stichzwang und fehlende Meldungen schließen Verteilungen aus.
 *  4. Vorausrechnung: jede Karte in vielen Verteilungen zu Ende spielen. Beim Reizen, Drücken und bei der Frage
 *     nach dem Abgehen genauso, mit fertigen Runden statt einzelner Karten.
 *
 * Alles Wissen stammt aus sample(). Dort ist Verborgenes neu gemischt.
 */
export default (kit) => {
  const SUITS = 'CSHD'; const RANK = '7JQKTA';
  const codeOf = (id) => SUITS.indexOf(id[0]) * 12 + RANK.indexOf(id[1]) * 2 + (id[3] === '1' ? 1 : 0);
  const CNT = new Uint8Array(4096); const ONE = new Uint8Array(4096); const TWO = new Uint8Array(4096); const EYE = new Uint8Array(4096);
  for (let m = 0; m < 4096; m++) for (let p = 0; p < 6; p++) { const k = (m >> 2 * p & 1) + (m >> 2 * p + 1 & 1); CNT[m] += k; if (k) ONE[m] |= 1 << p; if (k > 1) TWO[m] |= 1 << p; }
  const top = (m) => 31 - Math.clz32(m);
  const ABOVE = Int32Array.from({ length: 6 }, (_, p) => 4095 & -1 << 2 * p + 2);
  const VALUE = { deutsch: [0, 2, 3, 4, 10, 11], einfach: [0, 0, 5, 5, 10, 10] };
  const J = 1; const Q = 2; const K = 3; const T10 = 4; const A = 5; const LONG = 0b111110; const KQ = 1 << K | 1 << Q;

  /* ------------------------------------------------------------ Laufende Welt */
  let n = 3; let order = [0, 1, 2]; const nextOf = new Int8Array(4); let boss = 0; let T = 0; let art = 0;                    // art: 0 Trumpf, 1 Durch, 2 Untendurch
  let force = 0; let last10 = 10; let eyesOf = VALUE.deutsch; let R = null;                                            // R: Hausregeln für Meldung und Abrechnung
  const H = new Int32Array(16); const cap = new Int8Array(16); const gone = new Int32Array(4); const DECK = new Int32Array(4); const side = new Int8Array(4);
  const pts = new Int32Array(4); const won = new Uint8Array(4); const unseen = new Int32Array(4); const open = new Uint8Array(4);
  let ls = 0; let bs = 0; let bp = 0; let bw = 0; let tn = 0; let pot = 0; let who = 0; let left = 0; let broken = false;
  let NONE = new Float64Array(49);

  /** Regeln und Sitze einer Partie festlegen. */
  function table(state) {
    R = state.opt; force = R.stichzwang === 'voll' ? 0 : R.stichzwang === 'trumpf' ? 1 : 2; last10 = R.letzter ? 10 : 0; eyesOf = VALUE[R.augen];
    for (let m = 0; m < 4096; m++) { let e = 0; for (let p = 0; p < 6; p++) e += eyesOf[p] * ((m >> 2 * p & 1) + (m >> 2 * p + 1 & 1)); EYE[m] = e; }
    DECK.fill(R.blatt === 48 ? 4095 : 4092); seatsAre(state.act);
    const hidden = state.act.length - 1 + (state.blind.length ? 1 : 0); NONE = Float64Array.from({ length: 49 }, (_, k) => (1 - 1 / hidden) ** k);
  }
  function seatsAre(list) { order = list; n = list.length; list.forEach((x, i) => { nextOf[x] = list[(i + 1) % n]; }); }
  /** Vertrag: Spieler, Trumpf (-1 ohne), Art. team: Partei je Sitz oder null. */
  function contract(seat, trump, kind, team) { boss = seat; T = trump; art = kind; for (let x = 0; x < 4; x++) side[x] = x === seat || (team && team[x] === team[seat]) ? 1 : 0; chooseRules(!!team && n === 4); }
  function fresh(first, size) { gone.fill(0); cap.fill(5); pts.fill(0); won.fill(0); tn = 0; pot = 0; who = first; left = size; broken = false; }

  const L = new Int32Array(4);
  /** Erlaubte Karten von p nach L. */
  function legal(p) {
    const at = p * 4; if (!tn) { L[0] = H[at]; L[1] = H[at + 1]; L[2] = H[at + 2]; L[3] = H[at + 3]; return; }
    let h = H[at + ls]; L[0] = L[1] = L[2] = L[3] = 0;
    if (h) { if (bs === ls && (force === 0 || (force === 1 && ls === T))) { const up = h & ABOVE[bp]; if (up) h = up; } L[ls] = h; return; }
    if (T >= 0 && (h = H[at + T])) { if (bs === T && force !== 2) { const up = h & ABOVE[bp]; if (up) h = up; } L[T] = h; return; }
    L[0] = H[at]; L[1] = H[at + 1]; L[2] = H[at + 2]; L[3] = H[at + 3];
  }
  function play(p, x, b) {
    const bit = 1 << b; const pw = b >> 1; H[p * 4 + x] &= ~bit; gone[x] |= bit; pot += eyesOf[pw];
    if (!tn) { ls = bs = x; bp = pw; bw = p; } else {
      const wins = x === bs ? pw > bp : x === T;
      if (x === ls) { if (!wins && bs === ls && (force === 0 || (force === 1 && ls === T)) && cap[p * 4 + x] > bp) cap[p * 4 + x] = bp; } else {
        cap[p * 4 + ls] = -1; if (T >= 0) { if (x !== T) cap[p * 4 + T] = -1; else if (!wins && force !== 2 && cap[p * 4 + T] > bp) cap[p * 4 + T] = bp; }
      }
      if (wins) { bs = x; bp = pw; bw = p; }
    }
    who = nextOf[p]; if (++tn < n) return;
    left--; if (!left) pot += last10; pts[bw] += pot; won[bw]++; who = bw; tn = 0; pot = 0;
    if ((art === 1 && bw !== boss) || (art === 2 && bw === boss)) broken = true;
  }

  /* ------------------------------------------------------------ Faustregeln */
  /**
   * Gewichte in Augen, durch Selbstspiel eingestellt. later: erwartete Augen je Mitspieler · mate: was ein Stich des
   * Partners wert ist · trump, tpow, tboss: was ein Trumpf, seine Höhe und der höchste Trumpf später wert sind · ace: eine
   * sichere Karte ausgeben · ten: eine wacklige Zehn loswerden · blank: sich freistellen · bare: Zehn blank stehen lassen ·
   * lead*: Ausspielen (Trumpf, hoher Trumpf, je Trumpf Überhang, wacklige Karte, in fremde Fehlfarbe, in die des Partners, lange Farbe)
   */
  const NAMES = ['later', 'mate', 'trump', 'tpow', 'tboss', 'ace', 'ten', 'blank', 'bare', 'leadTrump', 'leadHigh', 'leadLong', 'leadPlain', 'leadFoe', 'leadMate', 'leadSuit'];
  const weights = (list) => Object.fromEntries(NAMES.map((k, i) => [k, list[i]]));
  const RULES = {
    solo: {
      boss: weights([-0.8, 0.4, 25.7, 5.5, 9.5, 5.1, 0.7, 42.5, -3.7, 0.6, 22.9, 13.1, -1.7, -9.9, 2.2, -2.8]),
      foe: weights([0.2, 0.9, 81.7, 3.7, 4.5, 0.9, -2.8, 18.8, 3.7, -1.7, 3.3, -0.8, -1.5, 37.6, -0.4, 0.6]),
    },
    kreuz: {
      boss: weights([0.6, 0.7, 12.1, 5.1, 1.7, 8, 2.3, 2.4, 6.3, 3.8, 12.8, 0.2, -2.3, -9.9, 3.9, 1.9]),
      mate: weights([0.7, 0.9, 11.2, 1.2, 7.8, 9.1, -0.4, 0.8, -1.7, 1.4, 0.8, 0.4, -2.8, 0.4, -7.1, 0.2]),
      foe: weights([0.9, 0.9, 12.4, 3.3, 5, 0.2, 3.2, -1.1, -1.4, -1.5, 10.8, -13.9, -3.5, 5.9, -1.2, -1.7]),
    },
  };
  const brain = [null, null, null, null];
  function chooseRules(cross) { const set = cross ? RULES.kreuz : RULES.solo; for (let x = 0; x < 4; x++) brain[x] = x === boss ? set.boss : side[x] ? set.mate || set.boss : set.foe; }

  /** Chance, dass Sitz q (noch nicht dran) die Karte (x, pw) schlägt. lead: ausgespielte Farbe. */
  function overtake(q, x, pw, lead) {
    const at = q * 4; const free = cap[at + lead] < 0 ? 1 : NONE[open[lead]]; let c = 0;
    if (x === lead && free < 1 && cap[at + lead] > pw) c = (1 - free) * (1 - NONE[CNT[unseen[x] & ABOVE[pw]]]);
    if (T >= 0 && lead !== T && cap[at + T] >= 0) { const h = x === T ? (cap[at + T] > pw ? CNT[unseen[T] & ABOVE[pw]] : 0) : open[T]; c += free * (1 - NONE[h]); }
    return c;
  }
  /** Bewertet die Karte (x, b) für Sitz p in Augen. */
  function judge(p, x, b, W) {
    const pw = b >> 1; const lead = tn ? ls : x; const rest = n - 1 - tn; const mine = side[p]; const total = pot + eyesOf[pw] + rest * W.later + (left === 1 ? last10 : 0);
    let ours = 0; let theirs = 0; const beats = !tn || (x === bs ? pw > bp : x === T);
    if (beats) {
      let keep = 1; let mate = 0;
      for (let k = 0, q = nextOf[p]; k < rest; k++, q = nextOf[q]) { const o = overtake(q, x, pw, lead); if (side[q] === mine) mate += keep * o; else theirs += keep * o; keep *= 1 - o; }
      ours = keep + mate * W.mate;
    } else {
      const own = bw === p ? 1 : side[bw] === mine ? W.mate : 0; let keep = 1; let mate = 0; let foe = 0;
      for (let k = 0, q = nextOf[p]; k < rest; k++, q = nextOf[q]) { const o = overtake(q, bs, bp, lead); if (side[q] === mine) mate += keep * o; else foe += keep * o; keep *= 1 - o; }
      ours = keep * own + mate * W.mate; theirs = foe + (side[bw] === mine ? 0 : keep);
    }
    let v = total * (ours - theirs); if (left < 2) return v;
    const higher = CNT[unseen[x] & ABOVE[pw]]; const hand = H[p * 4 + x] & ~(1 << b);
    if (x === T) v -= W.trump + W.tpow * pw + (higher ? 0 : W.tboss); else {
      if (!higher && open[x]) v -= W.ace; else if (pw === T10 && higher) v += W.ten;
      if (!hand) { if (T >= 0 && H[p * 4 + T]) v += W.blank; } else if (CNT[hand] === 1 && top(hand) >> 1 === T10 && unseen[x] & ABOVE[T10]) v -= W.bare;
    }
    if (!tn) {
      if (x === T) { v += W.leadTrump + W.leadLong * (CNT[H[p * 4 + T]] - open[T] * (1 - NONE[1])); if (!higher) v += W.leadHigh; } else {
        if (higher) v += W.leadPlain; v += W.leadSuit * CNT[hand];
        for (let k = 1, q = nextOf[p]; k < n; k++, q = nextOf[q]) if (cap[q * 4 + x] < 0 && T >= 0 && cap[q * 4 + T] >= 0) v += side[q] === mine ? W.leadMate : W.leadFoe;
      }
    }
    return v;
  }
  /** Durch und Untendurch: Der eine will alle Stiche, der andere keinen. */
  function judgeOdd(p, x, b) {
    const pw = b >> 1; const higher = CNT[unseen[x] & ABOVE[pw]]; const beats = !tn || (x === bs ? pw > bp : x === T); const long = CNT[H[p * 4 + x]];
    if (art === 1) {
      if (p !== boss) return beats ? 50 - pw : pw === A || !higher ? -8 - pw : x === T ? -4 - pw : -pw + (long > 2 ? 1 : 0);      // Gegner: gewinnen, sonst Hohes behalten
      return tn ? (beats ? 10 - pw : -pw) : (higher ? -20 * higher : 0) + (x === T ? 8 : 0) + pw + long;
    }
    if (p === boss) { if (!tn) { const under = CNT[unseen[x]] - higher; return higher * 3 - under * 4 - pw; } return beats ? -50 - pw : pw * 3 + (higher ? 0 : 6) - long; }
    if (!tn) return -pw * 3 + CNT[unseen[x]]; if (bw === boss && !beats) return 20 + pw; return beats ? (tn === n - 1 ? pw : -3 * pw) : pw - 1;
  }
  const optX = new Uint8Array(24); const optB = new Uint8Array(24); const mark = new Float64Array(24);
  /** Bewertet alle erlaubten Karten von p. Von zwei gleichen Karten zählt nur eine. */
  function weigh(p) {
    legal(p); let k = 0; const at = p * 4;
    for (let x = 0; x < 4; x++) { let m = L[x]; while (m) { const b = top(m); m &= ~(3 << (b & ~1)); optX[k] = x; optB[k++] = b; } }
    if (k === 1) { mark[0] = 0; return 1; }
    for (let x = 0; x < 4; x++) { unseen[x] = DECK[x] & ~gone[x] & ~H[at + x]; open[x] = CNT[unseen[x]]; }
    const W = brain[p]; for (let i = 0; i < k; i++) mark[i] = art ? judgeOdd(p, optX[i], optB[i]) : judge(p, optX[i], optB[i], W);
    return k;
  }
  function step() { const k = weigh(who); let b = 0; for (let i = 1; i < k; i++) if (mark[i] > mark[b]) b = i; play(who, optX[b], optB[b]); }
  function finish() { if (luck && !art) finishWise(luck); else while (left && !broken) step(); }

  /* ------------------------------------------------------------ Meldung und Abrechnung */
  /** Was vier Farbmasken bei Trumpf t zu melden haben. */
  function meldOf(a, b, c, d, t) {
    let v = 0; const m = [a, b, c, d];
    for (let x = 0; x < 4; x++) {
      const o = ONE[m[x]]; if ((o & KQ) !== KQ) continue; const w = TWO[m[x]]; let two = (w & KQ) === KQ ? 2 : 1;
      if ((o & LONG) === LONG && (x === t || R.familie !== 'trumpf')) { const f = (w & LONG) === LONG ? 2 : 1; v += f * (x === t ? 150 : 100); if (!R.familienpaar) two -= f; }
      v += two * (x === t ? 40 : 20);
    }
    const all = ONE[a] & ONE[b] & ONE[c] & ONE[d]; if (all) { const twice = TWO[a] & TWO[b] & TWO[c] & TWO[d]; for (const [r, w] of [[A, 100], [K, 80], [Q, 60], [J, 40]]) if (all >> r & 1) v += twice >> r & 1 ? (R.acht === 'staffel' ? w * 10 : 1000) : w; }
    if (ONE[b] >> Q & 1 && ONE[d] >> J & 1) v += TWO[b] >> Q & 1 && TWO[d] >> J & 1 ? R.doppelbinokel : 40;
    return v;
  }
  const round = (x) => (R.runden === 'genau' ? x : Math.floor((x + (R.runden === 'sechs' ? 4 : 5)) / 10) * 10);
  const melds = new Int32Array(4); let base = new Int32Array(4); let had = new Uint8Array(4); let weg = 0; let bid = 0; let sums = null; let goal = 0; let made = false; let reach = 0;
  const pay = new Float64Array(4); const all = [];
  /** Punkte der fertig gespielten Runde je Sitz in pay. */
  function settle(team, seats) {
    pay.fill(0); const V = art === 1 ? R.durch : R.untendurch;
    if (art) { made = !broken; for (const x of seats) if (side[x]) pay[x] = made ? V : -V; return; }
    for (const x of seats) {
      if (pay[x]) continue; const mate = team ? seats.find((y) => y !== x && team[y] === team[x]) : undefined;
      let eyes = base[x] + pts[x]; let tricks = had[x] + won[x]; let m = melds[x]; if (mate !== undefined) { eyes += base[mate] + pts[mate]; tricks += had[mate] + won[mate]; m += melds[mate]; }
      if (side[x]) eyes += weg; let v = round(eyes) + (tricks || !R.nurstich ? m : 0);
      if (side[x]) { reach = eyes + (tricks || !R.nurstich ? m : 0); made = v >= bid; if (!made) v = -bid * (R.doppelt ? 2 : 1); }
      pay[x] = v; if (mate !== undefined) pay[mate] = v;
    }
  }
  /** Der Spieler gibt vor dem ersten Stich auf. */
  function concede(team, seats) { pay.fill(0); made = false; for (const x of seats) { const mate = team ? seats.find((y) => y !== x && team[y] === team[x]) : undefined; pay[x] = side[x] ? -bid : melds[x] + (mate !== undefined ? melds[mate] : 0) + R.abgeld; } }
  /** Nutzen für Sitz me: eigene Punkte gegen den Schnitt der anderen, dazu ein Bonus für das Ende der Partie. */
  function gain(me, team, seats) {
    let other = 0; let k = 0; for (const x of seats) if (x !== me && !(team && team[x] === team[me])) { other += pay[x]; k++; }
    let v = pay[me] - other / k;
    if (goal && sums) { let hi = -1e9; let at = -1; let tie = false; for (const x of seats) { const y = sums[x] + pay[x]; if (y > hi) { hi = y; at = x; tie = false; } else if (y === hi && !(team && team[x] === team[at])) tie = true; } if (hi >= goal && !tie) v += (at === me || (team && team[at] === team[me]) ? 0.35 : k > 1 ? -0.2 : -0.35) * goal; }
    return v;
  }

  /* ------------------------------------------------------------ Trumpf und Drücken */
  const wk = new Int32Array(4);
  /** Grobe Schätzung der Augen, die ein Blatt als Spieler in den Stichen holt. */
  function guess(m, t, size) {
    const tr = m[t]; const len = CNT[tr]; let v = 40 + len * 11 * 12 / size + CNT[tr & ABOVE[K]] * 6 + CNT[tr & ABOVE[T10]] * 6;
    for (let x = 0; x < 4; x++) if (x !== t) { const s = m[x]; const c = CNT[s]; v += CNT[s & ABOVE[T10]] * 13; if (!c) v += 10; else if (c === 1 && !(s & ABOVE[T10])) v += 4; if (CNT[s & ABOVE[T10]] === 2) v += CNT[s & ABOVE[K] & ~ABOVE[T10]] * 6; }
    return v;
  }
  /** Was ein Blatt vor dem Dabb ungefähr wert ist: Meldung und Augen beim besten Trumpf. */
  function rough(m, size) { let v = 0; for (let t = 0; t < 4; t++) v = Math.max(v, meldOf(m[0], m[1], m[2], m[3], t) + guess(m, t, size)); return v; }
  /** Nimmt k Karten aus den Farbmasken m, die am wenigsten fehlen. Liefert die gedrückten Karten als Masken. */
  function press(m, t, k, noise, rng) {
    const out = [0, 0, 0, 0];
    for (; k > 0; k--) {
      const now = meldOf(m[0], m[1], m[2], m[3], t); let bx = -1; let bb = 0; let best = -1e9;
      for (let x = 0; x < 4; x++) {
        let r = m[x]; const c = CNT[r]; const aces = CNT[r & ABOVE[T10]];
        while (r) {
          const b = top(r); r &= ~(3 << (b & ~1)); const pw = b >> 1; const was = m[x]; m[x] &= ~(1 << b); const loss = now - meldOf(m[0], m[1], m[2], m[3], t); m[x] = was;
          let v = -loss * 0.9; if (x === t) v -= 26 + pw * 2; else {
            if (pw === A) v -= 16; else if (pw === T10) v += aces === 2 ? -4 : aces ? 2 : 8; else v += pw - 1;
            if (pw !== A) v += c <= k ? (aces ? 2 : 14 - 3 * c) : 4 - c;                 // eine Farbe ganz loswerden
          }
          if (noise) v += (rng() - 0.5) * noise; if (v > best) { best = v; bx = x; bb = b; }
        }
      }
      m[bx] &= ~(1 << bb); out[bx] |= 1 << bb;
    }
    return out;
  }
  const eyesIn = (m) => EYE[m[0]] + EYE[m[1]] + EYE[m[2]] + EYE[m[3]];
  /** Der Spieler nimmt den Dabb auf, drückt nach Faustregel und nennt den besten Trumpf. hand: Masken mit Dabb. */
  function plan(hand, dn, size) {
    let best = null;
    for (let t = 0; t < 4; t++) {
      if (CNT[hand[t]] < 3) continue; for (let x = 0; x < 4; x++) wk[x] = hand[x]; const m = [...wk]; const out = press(m, t, dn); const v = meldOf(m[0], m[1], m[2], m[3], t) + guess(m, t, size) + eyesIn(out);
      if (!best || v > best.v) best = { t, v, hand: m, out };
    }
    return best;
  }

  /** Blatt für ein Durch mit Trumpf t: Drückt die schwächsten Karten. Liefert null, wenn es nicht nach allen Stichen aussieht. fixed: schon gedrückt. */
  function forDurch(hand, t, dn, size, fixed) {
    const m = hand.slice(); let out = fixed; if (!fixed) { out = [0, 0, 0, 0]; for (let i = 0; i < dn; i++) { let bx = -1; let bb = 0; let low = 1e9; for (let x = 0; x < 4; x++) if (m[x]) { const c = m[x]; const b = 31 - Math.clz32(c & -c); const v = (b >> 1) + (x === t ? 20 : CNT[c & ABOVE[T10]] === 2 ? 6 : 0) + CNT[c]; if (v < low) { low = v; bx = x; bb = b; } } m[bx] &= ~(1 << bb); out[bx] |= 1 << bb; } }
    let v = 0; for (let x = 0; x < 4; x++) { const aces = CNT[m[x] & ABOVE[T10]]; v += x === t ? CNT[m[x]] : aces === 2 ? CNT[m[x]] : aces; } return v >= size - 1 ? { t: R.durchtrumpf === 'ohne' ? -1 : t, art: 1, hand: m, out } : null;
  }
  /** Blatt für ein Untendurch: Drückt die höchsten Karten. */
  function forUnten(hand, dn, fixed) {
    const m = hand.slice(); let out = fixed; if (!fixed) { out = [0, 0, 0, 0]; for (let i = 0; i < dn; i++) { let bx = -1; let hi = -1; for (let x = 0; x < 4; x++) if (m[x]) { const v = (top(m[x]) >> 1) * 3 - CNT[m[x]]; if (v > hi) { hi = v; bx = x; } } const b = top(m[bx]); m[bx] &= ~(1 << b); out[bx] |= 1 << b; } }
    let high = 0; for (let x = 0; x < 4; x++) high += CNT[m[x] & ABOVE[K]] * 2 + CNT[m[x] & ABOVE[Q] & ~ABOVE[K]]; return high <= 4 ? { t: -1, art: 2, hand: m, out } : null;
  }
  /** Alle Sonderspiele, an die man mit diesem Blatt denken darf. */
  function oddIdeas(hand, dn, size, price, fixed) {
    const list = []; if (R.durch >= Math.max(1, price)) for (let t = 0; t < 4; t++) if (CNT[hand[t]] > 3 || R.durchtrumpf === 'ohne') { const o = forDurch(hand, t, dn, size, fixed); if (o) list.push(o); }
    if (R.untendurch >= Math.max(1, price)) { const o = forUnten(hand, dn, fixed); if (o) list.push(o); } return list;
  }
  /** Spielt ein Sonderspiel aus. Der Partner setzt aus. */
  function runOdd(seat, o, deal, state) {
    const { team, seats } = state; const mate = team ? seats.find((x) => x !== seat && team[x] === team[seat]) : undefined; seatsAre(seats.filter((x) => x !== mate)); contract(seat, o.t, o.art, team);
    for (const x of seats) for (let y = 0; y < 4; y++) H[x * 4 + y] = x === seat ? o.hand[y] : deal[x][y]; fresh(R.ausspiel === 'vorhand' && order.includes(state.first) ? state.first : seat, state.size); finish(); settle(team, seats); seatsAre(seats); return made;
  }

  /** Klappt das Sonderspiel auch dann, wenn die anderen ihre Karten untereinander neu mischen? */
  function firm(seat, o, deal, state, rng) {
    if (!runOdd(seat, o, deal, state)) return false; const rest = state.seats.filter((x) => x !== seat); const all = []; for (const x of rest) for (let y = 0; y < 4; y++) for (let m = deal[x][y]; m; m &= m - 1) all.push(y * 12 + top(m & -m));
    for (let k = 0; k < 4; k++) { const mix2 = kit.shuffle(all, rng); const other = [null, null, null, null]; for (const x of rest) { other[x] = [0, 0, 0, 0]; for (const c of mix2.splice(0, state.size)) other[x][c / 12 | 0] |= 1 << c % 12; } if (!runOdd(seat, o, other, state)) return false; }
    return true;
  }

  /* ------------------------------------------------------------ Mögliche Verteilungen vor dem ersten Stich */
  const pool = new Uint8Array(48); let poolN = 0;
  const maskOf = (cards) => { const m = [0, 0, 0, 0]; for (const c of cards) { const k = codeOf(c); m[k / 12 | 0] |= 1 << k % 12; } return m; };
  function mix(rng, upTo) { for (let i = 0; i < upTo; i++) { const j = i + Math.floor(rng() * (poolN - i)); const c = pool[i]; pool[i] = pool[j]; pool[j] = c; } }
  /** Spielt die Runde für einen Spieler aus, der den Dabb schon hat. deal: Masken aller Sitze. Liefert false, wenn er abgeht. */
  function runRound(seat, p, deal, state, value) {
    const { team, seats } = state; seatsAre(seats); contract(seat, p.t, 0, team); bid = value;
    for (const x of seats) { const h = x === seat ? p.hand : deal[x]; for (let i = 0; i < 4; i++) H[x * 4 + i] = h[i]; melds[x] = meldOf(h[0], h[1], h[2], h[3], p.t); }
    base.fill(0); had.fill(0); weg = eyesIn(p.out); let own = melds[seat]; if (team) for (const x of seats) if (x !== seat && team[x] === team[seat]) own += melds[x] + 25;
    if (R.ab !== 'nie' && own + guess(p.hand, p.t, state.size) + weg < value - 30) { concede(team, seats); reach = own + 100; return false; }
    fresh(R.ausspiel === 'vorhand' ? state.first : seat, state.size); finish(); settle(team, seats); return true;
  }
  const now = () => performance.now();

  /**
   * Reizen: Wie gut ist es, für value zu spielen, und wie gut, es den anderen zu lassen? In vielen Verteilungen wird
   * beides ausgespielt. Liefert die Ergebnisse als Spieler je Gebot, damit auch höhere Gebote bewertet werden können.
   */
  function auction(state, me, rng, until, most, listen) {
    table(state); const { seats, size, dn, team } = state; const mine = maskOf(state.hands[me]); poolN = 0; for (const o of state.hands.keys()) if (o !== me) for (const c of state.hands[o]) pool[poolN++] = codeOf(c); for (const c of [...state.dabb, ...state.blind]) pool[poolN++] = codeOf(c);
    const others = seats.filter((x) => x !== me); const need = dn + others.length * size; const reachList = []; const foes = []; const passList = []; const power = []; let k = 0; const deal = [null, null, null, null];
    for (; k < most && (k % 8 || now() < until); k++) {
      mix(rng, need); let i = 0; const dabb = [0, 0, 0, 0]; for (; i < dn; i++) dabb[pool[i] / 12 | 0] |= 1 << pool[i] % 12;
      deal[me] = mine; for (const o of others) { const m = [0, 0, 0, 0]; for (let j = 0; j < size; j++, i++) m[pool[i] / 12 | 0] |= 1 << pool[i] % 12; deal[o] = m; }
      const own = mine.map((x, j) => x | dabb[j]); const p = plan(own, dn, size); runRound(me, p, deal, state, 0); let other = 0; let c = 0; for (const x of seats) if (!side[x]) { other += pay[x]; c++; }
      let total = pay[me]; if (listen) for (const o of oddIdeas(own, dn, size, state.bid)) if (firm(me, o, deal, state, rng) && pay[me] * 0.8 > total) { total = pay[me] * 0.8; other = 0; } reachList.push(total); foes.push(other / c);
      // Und wenn ich es lasse? Dann spielt der Höchstbietende, oder wer das beste Blatt hat.
      let rival = state.boss; let q = null; let price = state.bid;
      if (rival === null) for (const o of others) { if (state.bids[o] === 'weg') continue; const x = plan(deal[o].map((y, j) => y | dabb[j]), dn, size); const v = x.v + (team ? 60 : 0) - 25; if (v >= R.mindest && (!q || v > q.v)) { q = x; rival = o; price = R.mindest + Math.max(0, Math.round((v - 30 - R.mindest) / 20) * 10); } }
      else if (rival !== me) q = plan(deal[rival].map((y, j) => y | dabb[j]), dn, size);
      if (q) { runRound(rival, q, deal, state, price); let v = gain(me, team, seats); const own = pay[rival]; if (listen) for (const o of oddIdeas(deal[rival].map((y, j) => y | dabb[j]), dn, size, price)) if (firm(rival, o, deal, state, rng) && pay[rival] * 0.8 > own) v = gain(me, team, seats) * 0.8; passList.push(v); } else passList.push(R.passen === 'neu' ? 0 : -20);
      if (listen) power.push(others.map((o) => rough(deal[o], size)));
    }
    // Wer bietet, hat etwas, und wer weg ist, eher nicht: Verteilungen, die zu den Geboten passen, zählen mehr.
    const weight = new Float64Array(k).fill(1); if (listen && others.some((o) => state.bids[o] !== null)) {
      const usual = power.reduce((a, l) => a + kit.sum(l), 0) / k / others.length; const mean = reachList.reduce((a, b) => a + b, 0) / k; const level = mean - 0.75 * (rough(mine, size) - usual);
      for (let i = 0; i < k; i++) others.forEach((o, j) => { const b = state.bids[o]; if (b === null) return; const limit = level + 0.75 * (power[i][j] - usual) - 40; weight[i] *= 0.03 + 1 / (1 + Math.exp(b === 'weg' ? (limit - state.bid - 20) / 25 : (b - limit) / 20)); });
    }
    let mass = 0; let pass = 0; let mean = 0; for (let i = 0; i < k; i++) { mass += weight[i]; pass += weight[i] * passList[i]; mean += weight[i] * reachList[i]; } pass /= mass; mean /= mass;
    /** Erwarteter Nutzen, für v zu spielen. Wer es kommen sieht, geht ab. */
    const worth = (v) => { let s = 0; let hit = 0; const lose = v * (R.doppelt ? 2 : 1); for (let i = 0; i < k; i++) { pay.fill(0); const ok = reachList[i] >= v; if (ok) hit += weight[i]; const mineNow = ok ? reachList[i] : reachList[i] < v - 60 && R.ab !== 'nie' ? -v : -lose; for (const x of seats) pay[x] = x === me || (team && team[x] === team[me]) ? mineNow : foes[i]; s += weight[i] * gain(me, team, seats); } return { v: s / mass, hit: hit / mass }; };
    return { pass, worth, mean, k };
  }

  /* ------------------------------------------------------------ Verteilungen im Spiel */
  /** Verdeckte Karten je Fach: fremde Hände, Gedrücktes, drittes Blatt. Tauscht Paare, solange alles Bekannte stimmt. */
  function Worlds(state, me, soft) {
    const box = []; const known = state.opt.offen && state.phase !== 'dabb' ? new Set(state.dabb) : new Set(); const shown = state.phase === 'zeigen' || state.phase === 'play'; const checks = shown && state.art === 'trumpf';
    const t = state.trumpf ? SUITS.indexOf(state.trumpf) : -1; const lim = state._limits; const full = new Int32Array(16); const target = new Int32Array(4);
    state.hands.forEach((h, o) => {
      if (o === me || !h.length) return; const fixed = new Set(shown ? state.melds[o].list.flatMap((m) => m.cards) : []); const b = { seat: o, slots: [], keep: [0, 0, 0, 0], ok: o === state.boss };
      for (const c of h) { const k = codeOf(c); if (fixed.has(c)) b.keep[k / 12 | 0] |= 1 << k % 12; else b.slots.push(k | (known.has(c) ? 64 : 0)); }
      for (const k of h.map(codeOf)) full[o * 4 + (k / 12 | 0)] |= 1 << k % 12; for (const x of state.log) if (x.seat === o) { const k = codeOf(x.card); full[o * 4 + (k / 12 | 0)] |= 1 << k % 12; }
      target[o] = checks ? state.melds[o].sum : -1; b.cap = [...SUITS].map((x) => lim[o][x]); box.push(b);
    });
    if (state.weg.length && me !== state.boss) box.push({ seat: -1, slots: state.weg.map((c) => codeOf(c) | (known.has(c) ? 64 : 0)), cap: [5, 5, 5, 5], ok: true, weg: true });
    if (state.blind.length) box.push({ seat: -1, slots: state.blind.map(codeOf), cap: [5, 5, 5, 5], ok: false });
    const live = box.filter((b) => b.slots.length); const wrong = (o) => (target[o] < 0 ? 0 : Math.abs(meldOf(full[o * 4], full[o * 4 + 1], full[o * 4 + 2], full[o * 4 + 3], t) - target[o]));
    const bad = [0, 0, 0, 0]; for (const b of live) if (b.seat >= 0) bad[b.seat] = wrong(b.seat);
    /** Was ein Spieler ungern drückt: Trümpfe, Asse. */
    const dear = (c) => { const x = (c & 63) / 12 | 0; const p = ((c & 63) % 12) >> 1; return x === t ? 4 : p === A ? 2.5 : p === T10 ? -0.4 : 0; };
    const swap = (rng) => {
      const a = live[Math.floor(rng() * live.length)]; const b = live[Math.floor(rng() * live.length)]; if (a === b) return; const i = Math.floor(rng() * a.slots.length); const j = Math.floor(rng() * b.slots.length); const c = a.slots[i]; const d = b.slots[j];
      if ((c & 64 && !b.ok) || (d & 64 && !a.ok)) return; const cx = (c & 63) / 12 | 0; const cb = (c & 63) % 12; const dx = (d & 63) / 12 | 0; const db = (d & 63) % 12;
      if (cb >> 1 > b.cap[cx] || db >> 1 > a.cap[dx]) return;
      if (soft && (a.weg || b.weg)) { const e = a.weg ? dear(d) - dear(c) : dear(c) - dear(d); if (e > 0 && rng() > Math.exp(-e)) return; }
      const turn = (o, x, bit, y, bit2) => { full[o * 4 + x] ^= bit; full[o * 4 + y] ^= bit2; };
      if (a.seat >= 0) turn(a.seat, cx, 1 << cb, dx, 1 << db); if (b.seat >= 0) turn(b.seat, dx, 1 << db, cx, 1 << cb);
      const wa = a.seat >= 0 ? wrong(a.seat) : 0; const wb = b.seat >= 0 ? wrong(b.seat) : 0;
      if (wa + wb > (a.seat >= 0 ? bad[a.seat] : 0) + (b.seat >= 0 ? bad[b.seat] : 0)) { if (a.seat >= 0) turn(a.seat, cx, 1 << cb, dx, 1 << db); if (b.seat >= 0) turn(b.seat, dx, 1 << db, cx, 1 << cb); return; }
      a.slots[i] = d; b.slots[j] = c; if (a.seat >= 0) bad[a.seat] = wa; if (b.seat >= 0) bad[b.seat] = wb;
    };
    return {
      stir(rng, times) { if (live.length > 1) for (let i = 0; i < times; i++) swap(rng); },
      /** Aktuelle Verteilung in Masken je Sitz (out: 16 Zahlen). Liefert die gedrückten Augen. */
      write(out) { let w = 0; for (const b of box) { if (b.seat >= 0) { for (let x = 0; x < 4; x++) out[b.seat * 4 + x] = b.keep[x]; for (const c of b.slots) out[b.seat * 4 + ((c & 63) / 12 | 0)] |= 1 << (c & 63) % 12; } else if (b.weg) for (const c of b.slots) w += eyesOf[((c & 63) % 12) >> 1]; } return w; },
    };
  }

  /** Setzt die laufende Welt auf den Stand des echten Tisches, ohne die fremden Hände. */
  const start = new Int32Array(16); const caps = new Int8Array(16); const goneNow = new Int32Array(4); const now0 = { ls: 0, bs: 0, bp: 0, bw: 0, tn: 0, pot: 0, who: 0, left: 0 };
  function setTable(state, me) {
    table(state); contract(state.boss, state.trumpf ? SUITS.indexOf(state.trumpf) : -1, state.art === 'durch' ? 1 : state.art === 'unten' ? 2 : 0, state.team); bid = state.bid; goneNow.fill(0); start.fill(0);
    state.melds.forEach((m, x) => { melds[x] = m.sum; base[x] = state.eyes[x]; had[x] = state.tricks[x]; }); for (const { card } of state.log) { const k = codeOf(card); goneNow[k / 12 | 0] |= 1 << k % 12; }
    for (let x = 0; x < state.hands.length; x++) for (let y = 0; y < 4; y++) caps[x * 4 + y] = state._limits[x][SUITS[y]];
    maskOf(state.hands[me]).forEach((m, x) => { start[me * 4 + x] = m; }); now0.tn = state.trick.length; now0.pot = 0; now0.who = state.turn; now0.left = Math.max(...state.act.map((x) => state.hands[x].length));
    if (now0.tn) { now0.pot = kit.sum(state.trick, (x) => eyesOf[(codeOf(x.card) % 12) >> 1]); const first = codeOf(state.trick[0].card); now0.ls = first / 12 | 0; let b = state.trick[0]; for (const x of state.trick) { const c = codeOf(x.card); const d = codeOf(b.card); const cx = c / 12 | 0; const dx = d / 12 | 0; if (cx === dx ? c % 12 >> 1 > d % 12 >> 1 : cx === T) b = x; } const k = codeOf(b.card); now0.bs = k / 12 | 0; now0.bp = k % 12 >> 1; now0.bw = b.seat; }
  }
  function load(w) { H.set(w.h); cap.set(caps); gone.set(goneNow); pts.fill(0); won.fill(0); weg = w.weg; broken = false; ({ ls, bs, bp, bw, tn, pot, who, left } = now0); }

  /** Spielt jede erlaubte Karte in vielen Verteilungen zu Ende. Liste, beste zuerst. */
  function explore(state, me, rng, skill, until) {
    const worlds = Worlds(state, me, skill.soft); const mineWeg = me === state.boss && state.art === 'trumpf' ? kit.sum(state.weg, (c) => eyesOf[(codeOf(c) % 12) >> 1]) : 0; const w = { h: new Int32Array(16), weg: 0 };
    worlds.stir(rng, 150); const seats = state.seats; w.h.set(start); w.weg = worlds.write(w.h) || mineWeg; load(w); const k = weigh(me); let list = []; for (let i = 0; i < k; i++) list.push({ x: optX[i], b: optB[i], hint: k > 1 ? mark[i] : 0, sum: 0, n: 0 });
    if (k === 1) return list;
    for (let i = 0; i < skill.worlds && (i % 4 || now() < until); i++) {
      worlds.stir(rng, 25); w.h.set(start); w.weg = worlds.write(w.h) || mineWeg;
      for (const o of list) {
        load(w); play(me, o.x, o.b); finish(); settle(state.team, seats); let v = gain(me, state.team, seats);
        if (!art) v += ((side[me] ? 1 : -1) * (reach - bid) * 0.25) + (side[me] ? 0 : (base[me] + pts[me]) * 0.05); else if (art === 1) v += (side[me] ? 1 : -1) * won[boss] * 4; else v += (side[me] ? -1 : 1) * won[boss] - left * (side[me] ? 1 : -1);
        o.sum += v; o.n++;
      }
      if (list.length > 2 && i % 24 === 23) { list.sort((a, b) => b.sum / b.n - a.sum / a.n); const lead = list[0].sum / list[0].n; list = list.filter((o, j) => j < 2 || lead - o.sum / o.n < 900 / (i + 1)); }
    }
    const score = (o) => o.sum / Math.max(1, o.n) + skill.prior * o.hint; return list.sort((a, b) => score(b) - score(a));
  }

  /* ------------------------------------------------------------ Profi: gelernte Spielweise */
  /**
   * heat, soft: wie entschieden in gedachten Runden gespielt wird, mit Tabelle und nach Faustregel · trust, doubt: wie viel eine gespielte Karte über das Blatt verrät und wie oft jemand ganz anders denkt ·
   * share: Anteil der Zeit für die Verteilungen · wide: Neugier im Baum · cut, least: ab so vielen Durchgängen scheidet aus, wer so viele Standardfehler zurückliegt ·
   * most, rounds: so viele Verteilungen und Durchgänge höchstens (für Tests, sonst entscheidet die Uhr)
   */
  const PROFI = { heat: 0.12, soft: 0.1, trust: 0.8, doubt: 0.1, share: 0.25, wide: 0.35, cut: 2.6, least: 24, table: 1, wise: 1, most: 3000, rounds: 1e7 }; const START = { ...PROFI };
  /*
   * Eine Karte bekommt die Summe weniger Zahlen aus einer Tabelle, je Blickwinkel eine Zeile. Die Tabelle stammt aus einigen Tausend Runden der Suche
   * gegen sich selbst: Um wie viel war welche Karte besser als die anderen? Damit spielen alle in den gedachten Runden, und damit prüft Stufe 4,
   * ob ein Blatt zu dem passt, was sein Besitzer gelegt hat. Jeder sieht dabei nur, was er am Tisch auch sähe. Für Durch und Untendurch bleibt die Faustregel.
   */
  const NT = 8; let TOP = 0; const room = (size) => { const o = TOP; TOP += size; return o; }; const min = (a, b) => (a < b ? a : b); const max0 = (x) => (x > 0 ? x : 0);
  const A1 = room(2 * 6 * 6 * 4 * 3); const A2 = room(12 * 6 * 3 * 4); const A3 = room(2 * 4 * 6 * 7 * 3); const A4 = room(2 * 4 * 2 * 3 * 2 * 2 * 3); const A5 = room(2 * 12 * 4 * 3 * 4); const A6 = room(12 * 7 * 4 * 3); const A7 = room(2 * 7 * 4 * 3 * 2 * 4);
  const F1 = room(5 * 3 * 3 * 4 * 3 * 3); const F2 = room(5 * 6 * 6 * 3 * 3); const F3 = room(5 * 6 * 6 * 3 * 3 * 2); const F4 = room(5 * 4 * 3 * 3 * 4); const F5 = room(5 * 7 * 4 * 4 * 3); const F6 = room(5 * 12 * 6 * 3); const F7 = room(5 * 6 * 6 * 3 * 4 * 3); const HINT = room(2 * 12 * 2);
  const LEARNED = null;
  let TAB = LEARNED ? Float32Array.from(atob(LEARNED[1]), (x) => (x.charCodeAt(0) << 24 >> 24) * LEARNED[0]) : null; const CC = new Uint8Array(24); const CV = new Float64Array(24); const CI = new Int32Array(24 * NT); let CN = 0;
  const VC = (v) => (v < 2 ? 0 : v < 5 ? 1 : 2); const PC = (v) => (v < 5 ? 0 : v < 13 ? 1 : v < 22 ? 2 : 3); const gelernt = () => TAB && PROFI.table && !art;
  /** Bewertet alle erlaubten Karten von p: CC Karten (Farbe mal 6 plus Rang), CV Werte, CI die benutzten Zeilen. Rückgabe: Anzahl. */
  function gauge(p) {
    const k0 = weigh(p); CN = k0; let liked = 0; for (let k = 0; k < k0; k++) { CC[k] = optX[k] * 6 + (optB[k] >> 1); CV[k] = mark[k]; if (mark[k] > mark[liked]) liked = k; } if (k0 === 1 || art || (!gelernt() && !gauge.rows)) return k0;
    const at = p * 4; const role = p === boss ? 0 : side[p] ? 1 : 2; const ns = min(CNT[H[at + T]], 6); const to = open[T] === 0 ? 0 : open[T] < 3 ? 1 : open[T] < 6 ? 2 : 3; const ph = min(left - 1, 11);
    // Wie viel fehlt dem Spieler noch? Was er gedrückt hat, wissen die anderen nicht, sie rechnen mit etwas.
    let have = 20; for (const q of order) if (side[q]) have += base[q] + pts[q] + melds[q]; const lack = bid - have; const need = lack <= 0 ? 0 : lack < 50 ? 1 : lack < 110 ? 2 : 3;
    if (!tn) {
      for (let k = 0; k < k0; k++) {
        const x = optX[k]; const pw = optB[k] >> 1; const tr = x === T ? 1 : 0; const up = min(CNT[unseen[x] & ABOVE[pw]], 5); const dn = min(open[x] - CNT[unseen[x] & ABOVE[pw]], 5); const u4 = min(up, 3); const len = CNT[H[at + x]]; const o = min(open[x], 5); let mateOut = 0; let foeOut = 0;
        for (const q of order) if (q !== p && cap[q * 4 + x] < 0 && cap[q * 4 + T] >= 0) { if (side[q] === side[p]) mateOut = 1; else foeOut++; } foeOut = min(foeOut, 2); const i = k * NT;
        CI[i] = A1 + (((tr * 6 + up) * 6 + dn) * 4 + min(len - 1, 3)) * 3 + role; CI[i + 1] = A2 + (((tr * 6 + pw) * 6 + min(len, 6) - 1) * 3 + role) * 4 + need; CI[i + 2] = A3 + (((tr * 4 + u4) * 6 + o) * 7 + ns) * 3 + role; CI[i + 3] = A4 + (((((tr * 4 + u4) * 2 + mateOut) * 3 + foeOut) * 2 + (to ? 1 : 0)) * 2 + (ns ? 1 : 0)) * 3 + role;
        CI[i + 4] = A5 + (((tr * 12 + ph) * 4 + u4) * 3 + role) * 4 + to; CI[i + 5] = A6 + (((tr * 6 + pw) * 7 + ns) * 4 + to) * 3 + role; CI[i + 6] = A7 + ((((tr * 7 + ns) * 4 + to) * 3 + role) * 2 + (up ? 0 : 1)) * 4 + need; CI[i + 7] = HINT + ph * 2 + (k === liked ? 1 : 0);
      }
    } else {
      const later = n - 1 - tn; let foeLater = false; for (let q = nextOf[p], i = 0; i < later; i++, q = nextOf[q]) if (side[q] !== side[p]) foeLater = true; const firm = !foeLater || (!(unseen[bs] & ABOVE[bp]) && (bs === T || !open[T])); const hold = side[bw] === side[p] ? (firm ? 2 : 1) : 0; const pt = PC(pot); const beatsNow = (x, pw) => (x === bs ? pw > bp : x === T);
      for (let k = 0; k < k0; k++) {
        const x = optX[k]; const pw = optB[k] >> 1; const wins = beatsNow(x, pw); const type = x === ls ? (wins ? 1 : 0) : x === T ? (wins ? 2 : 3) : 4; const up = min(CNT[unseen[x] & ABOVE[pw]], 5); const dn = min(open[x] - CNT[unseen[x] & ABOVE[pw]], 5); const len = min(CNT[H[at + x]], 6) - 1;
        const same = k + 1 < k0 && optX[k + 1] === x && beatsNow(x, optB[k + 1] >> 1) === wins; const before = k > 0 && optX[k - 1] === x && beatsNow(x, optB[k - 1] >> 1) === wins; const kind = same ? (before ? 1 : 2) : before ? 0 : 3; const i = k * NT;
        CI[i] = F1 + ((((type * 3 + later) * 3 + hold) * 4 + pt) * 3 + VC(eyesOf[pw])) * 3 + role; CI[i + 1] = F2 + (((type * 6 + up) * 6 + dn) * 3 + hold) * 3 + later; CI[i + 2] = F3 + ((((type * 6 + pw) * 6 + len) * 3 + hold) * 3 + role) * 2 + (ls === T ? 1 : 0); CI[i + 3] = F4 + (((type * 4 + kind) * 3 + later) * 3 + hold) * 4 + pt;
        CI[i + 4] = F5 + (((type * 7 + ns) * 4 + to) * 4 + pt) * 3 + role; CI[i + 5] = F6 + ((type * 12 + ph) * 6 + pw) * 3 + hold; CI[i + 6] = F7 + ((((type * 6 + bp) * 6 + pw) * 3 + later) * 4 + need) * 3 + role; CI[i + 7] = HINT + 24 + ph * 2 + (k === liked ? 1 : 0);
      }
    }
    if (gelernt()) for (let k = 0, i = 0; k < k0; k++) { let v = 0; for (let x = 0; x < NT; x++) v += TAB[CI[i++]]; CV[k] = v; } return k0;
  }
  const warm = () => (gelernt() ? PROFI.heat : PROFI.soft);
  /** Kleiner schneller Zufall mit festem Anfang, damit jede Karte dieselbe Runde sieht. */
  const dice = (seed) => { let x = seed | 0; return () => { x = (x + 0x6D2B79F5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  /** Würfelt nach diesen Werten, welche Möglichkeit p nimmt, die besseren viel häufiger. */
  function wise(p, r) {
    const k = gauge(p); if (k < 2) return 0; const heat = warm(); let high = CV[0]; for (let i = 1; i < k; i++) if (CV[i] > high) high = CV[i]; let sum = 0; for (let i = 0; i < k; i++) sum += CV[i] = Math.exp(heat * (CV[i] - high));
    let x = r() * sum; for (let i = 0; i < k; i++) { x -= CV[i]; if (x < 0) return i; } return k - 1;
  }
  function finishWise(r) { while (left && !broken) { const i = wise(who, r); play(who, optX[i], optB[i]); } }
  const was = new Int32Array(16); let luck = null;   // luck: Stufe 4 spielt auch beim Reizen und Drücken mit der gelernten Spielweise voraus
  /** Logarithmus der Chance, dass die anderen mit diesen Blättern so gespielt hätten. */
  function playFits(h, state, me) {
    for (let i = 0; i < 16; i++) H[i] = h[i] | was[i]; fresh(state.log[0].seat, state.size); let sum = 0; const heat = warm() * PROFI.trust;
    for (const { seat, card } of state.log) {
      const c = codeOf(card); const x = c / 12 | 0; const b = c % 12;
      if (seat !== me) { const k = gauge(seat); if (k > 1) { let high = -1e9; let own = -1e9; for (let i = 0; i < k; i++) { if (CV[i] > high) high = CV[i]; if (CC[i] === x * 6 + (b >> 1)) own = CV[i]; } let all = 0; for (let i = 0; i < k; i++) all += Math.exp(heat * (CV[i] - high)); sum += Math.log((1 - PROFI.doubt) * Math.exp(heat * (own - high)) / all + PROFI.doubt / k); } }
      play(seat, x, b);
    }
    return sum;
  }
  /** Zieht mögliche Verteilungen und liefert eine Auswahl, in der wahrscheinliche öfter vorkommen: { h, weg }. */
  function crowd(state, me, rng, skill, until) {
    const worlds = Worlds(state, me, skill.soft); const mineWeg = me === state.boss && state.art === 'trumpf' ? kit.sum(state.weg, (c) => eyesOf[(codeOf(c) % 12) >> 1]) : 0;
    was.fill(0); for (const { seat, card } of state.log) { const c = codeOf(card); was[seat * 4 + (c / 12 | 0)] |= 1 << c % 12; } const judging = PROFI.trust > 0 && state.log.some((x) => x.seat !== me); const list = []; let high = -1e9; worlds.stir(rng, 150);
    for (let k = 0; k < (judging ? PROFI.most : Math.min(PROFI.most, 600)); k++) {
      if (k > 15 && (k & 7) === 7 && now() > until) break; worlds.stir(rng, 25); const w = { h: Int32Array.from(start), weg: 0, w: 0 }; w.weg = worlds.write(w.h) || mineWeg; if (judging) { w.w = playFits(w.h, state, me); if (w.w > high) high = w.w; } list.push(w);
    }
    if (!judging) return list; let all = 0; for (const x of list) all += x.w = Math.exp(x.w - high);
    const out = []; const size = 1024; let x = rng() * all / size; let c = 0; for (const e of list) { c += e.w; while (x < c && out.length < size) { out.push(e); x += all / size; } } return kit.shuffle(out, rng);
  }
  const NODES = 50000; const WIDE = 24; let kids = null; let seen = null; let paid = null; let used = 1; const val = new Float64Array(4);
  /** Ergebnis der fertig gedachten Runde für jeden Sitz, dazu etwas für alles, was Entschiedenes noch ordentlich zu Ende bringt. */
  function reward(state) {
    settle(state.team, state.seats);
    for (const x of state.seats) {
      const up = side[x] ? 1 : -1; let v = gain(x, state.team, state.seats); if (!art) v += up * (reach - bid) * 0.25 + (side[x] ? 0 : (base[x] + pts[x]) * 0.05); else if (art === 1) v += up * won[boss] * 4; else v -= up * won[boss] + left * up; val[x] = v;
    }
  }
  /**
   * Alle Karten bekommen dieselben Verteilungen, darunter wächst je Karte ein Baum: Jeder Mitspieler geht Zügen nach, die ihm bisher gut bekommen sind
   * oder die er nach der gelernten Spielweise gern macht, ohne die Karten der anderen zu kennen. Wer sichtlich zurückliegt, scheidet aus.
   * Liefert [{ c, n, mean }], die beste Karte zuerst.
   */
  function deep(state, me, rng, skill, until) {
    const begun = now(); const { wide, cut, share } = PROFI; const bag = crowd(state, me, rng, skill, begun + (until - begun) * share); const path = []; const heat = warm(); const scale = 0.0025;
    if (!kids) { kids = new Int32Array(NODES * WIDE); seen = new Int32Array(NODES); paid = new Float64Array(NODES * 4); } kids.fill(0, 0, used * WIDE); seen.fill(0, 0, used); paid.fill(0, 0, used * 4); used = 1;
    load(bag[0]); const k0 = gauge(me); let arms = []; { let high = -1e9; let all = 0; for (let i = 0; i < k0; i++) high = Math.max(high, CV[i]); for (let i = 0; i < k0; i++) { const p = Math.exp(heat * (CV[i] - high)); all += p; arms.push({ c: CC[i], x: optX[i], b: optB[i], kid: used++, p, got: [], sum: 0 }); } for (const a of arms) a.p /= all; } const every = arms.slice(); let runs = 0;
    for (; runs < PROFI.rounds && arms.length > 1; runs++) {
      if ((runs & 1) && runs > 5 && now() > until) break; const w = bag[runs % bag.length]; const seed = rng.int(2 ** 31);
      for (const arm of arms) {
        load(w); const r = dice(seed); path.length = 0; let node = arm.kid; let grown = false; play(me, arm.x, arm.b);
        while (left && !broken) {
          const p = who; if (grown || used >= NODES - 2) { const i = wise(p, r); play(p, optX[i], optB[i]); continue; } const k = gauge(p); if (k === 1) { play(p, optX[0], optB[0]); continue; }
          let high = CV[0]; for (let i = 1; i < k; i++) if (CV[i] > high) high = CV[i]; let sum = 0; for (let i = 0; i < k; i++) sum += CV[i] = Math.exp(heat * 0.5 * (CV[i] - high)); const root = Math.sqrt(seen[node] + 1); const mean = seen[node] ? paid[node * 4 + p] / seen[node] : 0; let good = 0; let score = -1e9;
          for (let i = 0; i < k; i++) { const q = kids[node * WIDE + CC[i]]; const m = q ? seen[q] : 0; const u = (m ? paid[q * 4 + p] / m : mean - 0.02) + wide * CV[i] / sum * root / (1 + m); if (u > score) { score = u; good = i; } }
          const at = node * WIDE + CC[good]; let kid = kids[at]; if (!kid) { kid = kids[at] = used++; grown = true; } path.push(kid); node = kid; play(p, optX[good], optB[good]);
        }
        reward(state); const v = val[me] * scale; arm.got.push(v); arm.sum += v; path.push(arm.kid); for (const q of path) { seen[q]++; for (let i = 0; i < 4; i++) paid[q * 4 + i] += val[i] * scale; }
      }
      if (runs + 1 >= PROFI.least && (runs & 7) === 7) { const lead = arms.reduce((a, b) => (b.sum > a.sum ? b : a)); arms = arms.filter((a) => { if (a === lead) return true; let v = 0; const m = (lead.sum - a.sum) / (runs + 1); for (let i = 0; i <= runs; i++) v += (lead.got[i] - a.got[i] - m) ** 2; return m < cut * Math.sqrt(v / runs / (runs + 1)) || (v === 0 && runs < 40); }); }
    }
    deep.rounds = runs; deep.worlds = bag.length; deep.list = every.map((a) => ({ c: a.c, x: a.x, b: a.b, n: a.got.length, mean: a.sum / scale / Math.max(1, a.got.length), p: a.p })).sort((a, b) => b.n - a.n || b.mean - a.mean || b.p - a.p); return deep.list;
  }

  /** Nach dem Melden: Lohnt sich das Spielen, oder ist Abgehen billiger? */
  function stay(state, me, rng, skill, until) {
    const worlds = Worlds(state, me, skill.soft); const mineWeg = kit.sum(state.weg, (c) => eyesOf[(codeOf(c) % 12) >> 1]); const w = { h: new Int32Array(16), weg: mineWeg }; let s = 0; let hit = 0; let k = 0; const seats = state.seats;
    worlds.stir(rng, 100); now0.tn = 0; now0.left = state.size; now0.who = R.ausspiel === 'vorhand' ? state.first : me;
    for (; k < skill.worlds && (k % 8 || now() < until); k++) { worlds.stir(rng, 25); w.h.set(start); worlds.write(w.h); load(w); finish(); settle(state.team, seats); s += gain(me, state.team, seats); if (made) hit++; }
    concede(state.team, seats); return { play: s / k, give: gain(me, state.team, seats), hit: hit / k };
  }

  /**
   * Drücken und Ansagen: Aus der Faustregel je Trumpf und ein paar Tauschvorschlägen wird ausgespielt, was am meisten bringt.
   * Liefert { t, art, out } mit den gedrückten Karten als Masken.
   */
  function design(state, me, rng, skill, until, fixed, every) {
    table(state); const { seats, team, size, dn } = state; const pressed = fixed ? maskOf(state.weg) : null; const hand = maskOf([...state.hands[me]]); const others = seats.filter((x) => x !== me); poolN = 0; bid = state.bid;
    for (const o of state.hands.keys()) if (o !== me) for (const c of state.hands[o]) pool[poolN++] = codeOf(c); for (const c of state.blind) pool[poolN++] = codeOf(c);
    const ideas = []; const seen = new Set(); const add = (t, kind, m, out) => { const id = `${t}|${kind}|${out.join()}`; if (seen.has(id)) return; seen.add(id); ideas.push({ t, art: kind, hand: m, out, sum: 0, n: 0, hit: 0, v: kind ? 0 : meldOf(m[0], m[1], m[2], m[3], t) + guess(m, t, size) + eyesIn(out) }); };
    for (let t = 0; t < 4; t++) {
      if (fixed) { add(t, 0, hand, pressed); continue; } if (CNT[hand[t]] < 3) continue;
      const m = hand.slice(); const out = press(m, t, dn); add(t, 0, m, out); for (let i = 0; i < skill.ideas; i++) { const m2 = hand.slice(); const out2 = press(m2, t, dn, 14, rng); add(t, 0, m2, out2); }
    }
    ideas.sort((a, b) => b.v - a.v); ideas.length = Math.min(ideas.length, fixed ? 4 : skill.ideas * 2 + 2);
    for (const o of oddIdeas(hand, dn, size, bid, pressed)) add(o.t, o.art, o.hand, o.out);
    const deal = [null, null, null, null]; let list = ideas; const need = others.length * size;
    for (let i = 0; i < skill.worlds && (i % 4 || now() < until); i++) {
      mix(rng, need); let c = 0; for (const o of others) { const m = [0, 0, 0, 0]; for (let j = 0; j < size; j++, c++) m[pool[c] / 12 | 0] |= 1 << pool[c] % 12; deal[o] = m; }
      for (const o of list) {
        if (!o.art) runRound(me, o, deal, state, state.bid); else runOdd(me, o, deal, state);
        o.sum += gain(me, team, seats) + (o.art ? 0 : (reach - bid) * 0.05); o.n++; if (made) o.hit++;
      }
      if (list.length > 3 && i % 16 === 15) { list.sort((a, b) => b.sum / b.n - a.sum / a.n); list = list.slice(0, Math.max(3, Math.ceil(list.length * 0.6))); }
    }
    seatsAre(seats); if (every) return ideas; for (const o of list) if (o.art && o.hit / o.n < 0.8) o.sum = -1e9 * o.n;
    return list.sort((a, b) => b.sum / Math.max(1, b.n) - a.sum / Math.max(1, a.n) || b.v - a.v)[0];
  }

  /**
   * ms: Zeitgrenze · worlds: Verteilungen · ideas: Vorschläge beim Drücken je Trumpf · prior: Gewicht der Faustregel ·
   * soft: Gedrücktes nach Wahrscheinlichkeit · margin: so viel besser als Passen muss ein Gebot sein
   */
  const SKILL = {
    1: { ms: 40 },
    2: { ms: 90, worlds: 7, deals: 10, ideas: 0, prior: 1.2, soft: false, margin: 25 },
    3: { ms: 140, worlds: 900, deals: 1200, ideas: 5, prior: 0.15, soft: true, margin: 10 },
  };
  let memo = null;                                                  // was beim Drücken beschlossen wurde, gilt bis zum Ansagen
  const cardsIn = (m) => { const out = []; for (let x = 0; x < 4; x++) for (let b = 0; b < 12; b++) if (m[x] >> b & 1) out.push(`${SUITS[x]}${RANK[b >> 1]}.${b & 1}`); return out; };

  return {
    top: 4,
    choose({ legal: list, seat: me, level, rng, sample, game, ms = 1200, options: ask }) {
      const probe = ask?.probe?.[level]; if (level > 3) Object.assign(PROFI, START, probe); luck = level > 3 && PROFI.wise ? rng : null;
      const skill = level > 3 ? { ...SKILL[3], ms: ms * 0.9, worlds: PROFI.most * 4, deals: PROFI.most * 4, ideas: 8 } : SKILL[level] || SKILL[2]; const until = now() + skill.ms; const can = (id) => list.some((a) => a.id === id); const state = sample(); state._limits = game.limits(state); sums = state.sum; goal = state.goal;
      const { phase } = state;
      if (phase === 'melden') return 'melden';
      if (phase === 'zeigen' && !can('spielen')) return 'weiter';

      if (phase === 'reizen') {
        const low = Math.min(...list.filter((a) => a.value).map((a) => a.value)); const highest = Math.max(...list.filter((a) => a.value).map((a) => a.value)); const snap = (v) => Math.min(highest, low + Math.max(0, Math.floor((v - low) / state.opt.schritt)) * state.opt.schritt);
        if (level === 1) {
          table(state); const m = maskOf(state.hands[me]); let best = 0; for (let t = 0; t < 4; t++) best = Math.max(best, meldOf(m[0], m[1], m[2], m[3], t) + guess(m, t, state.size)); const mood = Math.sin(kit.sum(state.hands[me], (c) => codeOf(c) * 7.3)) * 35;   // Tagesform, bleibt über das ganze Reizen gleich
          const limit = best + (state.team ? 45 : 10) + mood; return low > limit ? 'weg' : `bid:${low}`;
        }
        const a = auction(state, me, rng, until, skill.deals, level > 2); const w = a.worth(low); if (w.v <= a.pass + skill.margin) return 'weg';
        // Gleich etwas höher einsteigen spart Zeit und verrät weniger, solange es sich noch klar lohnt.
        let v = low; if (state.bids[me] === null) while (v + state.opt.schritt <= highest) { const next = a.worth(v + state.opt.schritt); if (next.v <= a.pass + skill.margin || next.hit < 0.72 || v - low >= 60) break; v += state.opt.schritt; }
        return `bid:${snap(v)}`;
      }

      if (phase === 'druecken') {
        const key = state.hands[me].slice().sort().join() + state.bid + level; let out;
        if (memo && memo.key === key) out = memo.out; else {
          if (level === 1) { table(state); const m = maskOf(state.hands[me]); let best = null; for (let t = 0; t < 4; t++) { const c = m.slice(); const o = press(c, t, state.dn, 30, rng); const v = meldOf(c[0], c[1], c[2], c[3], t) + CNT[c[t]] * 12; if (!best || v > best.v) best = { v, out: o }; } out = cardsIn(best.out); } else out = cardsIn(design(state, me, rng, skill, until, false).out);
          memo = { key, out };
        }
        const wrong = state.wahl.find((c) => !out.includes(c)); if (wrong) return `wahl:${wrong}`; const next = out.find((c) => !state.wahl.includes(c)); return next ? `wahl:${next}` : 'druecken';
      }

      if (phase === 'ansage') {
        if (state.sonder) return can('spielen') ? 'spielen' : `trumpf:${[...SUITS].sort((a, b) => state.hands[me].filter((c) => c[0] === b).length - state.hands[me].filter((c) => c[0] === a).length)[0]}`;
        if (level === 1) { table(state); const m = maskOf(state.hands[me]); let best = 0; let hi = -1; for (let t = 0; t < 4; t++) { const v = meldOf(m[0], m[1], m[2], m[3], t) + CNT[m[t]] * 12; if (v > hi) { hi = v; best = t; } } return `trumpf:${SUITS[best]}`; }
        const o = design(state, me, rng, skill, until, true); return o.art === 1 && can('durch') ? 'durch' : o.art === 2 && can('unten') ? 'unten' : `trumpf:${SUITS[Math.max(0, o.t)]}`;
      }

      setTable(state, me);
      if (phase === 'frage' || phase === 'zeigen') {
        if (!can('ab')) return 'spielen'; if (phase === 'frage') { const m = maskOf(state.hands[me]); melds.fill(state.team ? 20 : 45); melds[me] = meldOf(m[0], m[1], m[2], m[3], T); }
        if (level === 1) return melds[me] + 150 + (state.team ? 60 : 0) < bid ? 'ab' : 'spielen';
        const x = stay(state, me, rng, skill, until); return x.give > x.play ? 'ab' : 'spielen';
      }

      const cards = list.filter((a) => a.card); const pick = (o) => cards.find((a) => a.card.startsWith(SUITS[o.x] + RANK[o.b >> 1])).id;
      if (level === 1) {
        if (rng() < 0.15) return rng.pick(cards).id; const w = { h: start, weg: 0 }; load(w); const k = weigh(me); let b = 0; let hi = -1e9; for (let i = 0; i < k; i++) { const v = mark[i] + (rng() + rng() - 1) * 14; if (v > hi) { hi = v; b = i; } }
        return pick({ x: optX[b], b: optB[b] });
      }
      if (level > 3 && cards.length > 1) return pick(deep(state, me, rng, skill, until)[0]);
      return pick(explore(state, me, rng, skill, until)[0]);
    },
    /** Nur für Tests und zum Einstellen der Gewichte. */
    _lab: { PROFI, HINT, NT, CC, CI, CV, gauge, TOP: () => TOP, setTable: (t) => { TAB = t; }, deep, start, rough, design, oddIdeas, cardsIn, table, contract, fresh, finish, settle, meldOf, maskOf, plan, runRound, setTable2: setTable, load, legal, L, H, pay, RULES, NAMES, play, pts, step, SKILL, auction, state: () => ({ who, tn, left, broken, made, reach }) },
  };
};
