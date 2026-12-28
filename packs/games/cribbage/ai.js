/*
 * KI für Cribbage.
 *
 * Ablegen: Für jede Möglichkeit wird ausgerechnet, was die behaltenen Karten im Schnitt über alle Starter zählen,
 * plus oder minus dem, was die weggelegten in der Krippe wert sind (Tabellen unten, in eigenen Probespielen gegen
 * Gegner ermittelt, die selbst nach diesen Tabellen ablegen). Stufe 3 spielt die besten Möglichkeiten danach in
 * gedachten Runden durch: Anlegen, Zählen in der richtigen Reihenfolge, Krippe. Bewertet wird die Aussicht auf den
 * Sieg nach dem Spielstand. So nimmt sie kurz vor dem Ziel das, was jetzt reicht, und nicht das, was im Schnitt mehr bringt.
 *
 * Anlegen: Stufe 3 denkt sich viele passende Gegnerblätter aus (wer etwas behält, behält eher Gutes) und spielt jede
 * eigene Karte darin zu Ende. Stufe 2 wägt sofortige Punkte gegen die Gefahr der nächsten Karte ab. Stufe 1 übersieht
 * manches, denkt nicht an die Krippe und verzählt sich.
 *
 * Karten sind Zahlen: Farbe × 13 + Höhe (Ass 0 … König 12), beim Anlegen zählt nur die Höhe.
 */
export default (kit) => {
  /* Wert von zwei Karten in der Krippe zu zweit, in Zehnteln: A-A, A-2, … A-K, 2-2, 2-3, … K-K */
  const OWN = '55 42 45 56 55 38 38 37 34 35 37 35 35 58 70 44 55 38 38 36 37 36 38 36 36 60 48 60 38 37 39 38 36 39 37 37 58 65 38 38 38 37 36 39 36 37 89 65 60 55 55 68 71 68 68 58 48 45 52 31 34 32 32 60 66 40 32 35 32 33 55 46 38 34 33 33 53 42 40 31 32 50 46 35 30 55 49 41 50 36 50';
  const FOE = '63 51 52 59 62 49 50 49 47 46 49 45 45 66 75 54 63 50 50 50 48 47 50 47 46 69 61 69 50 51 50 49 47 50 47 46 68 74 54 49 50 48 46 49 46 45 97 76 70 63 62 76 79 76 75 71 63 57 63 43 46 43 42 72 78 52 44 47 44 43 67 57 50 47 44 43 64 55 50 42 42 62 56 47 40 67 56 50 61 46 59';
  /* Dasselbe für eine einzelne Karte zu dritt und zu viert */
  const ONE = { 3: ['42 43 43 43 66 45 46 47 45 41 44 40 40', '44 45 46 46 68 47 47 47 45 43 47 43 42'], 4: ['43 44 45 44 67 42 42 42 41 40 46 42 43', '44 47 48 46 68 45 46 46 43 42 47 44 44'] };
  const list = (t) => t.split(' ').map((x) => x / 10); const square = (t) => { const v = list(t); const m = Array.from({ length: 13 }, () => []); let i = 0; for (let a = 0; a < 13; a++) for (let b = a; b < 13; b++) m[a][b] = m[b][a] = v[i++]; return m; };
  const PAIR = { own: square(OWN), foe: square(FOE) }; const SINGLE = Object.fromEntries(Object.entries(ONE).map(([n, [a, b]]) => [n, { own: list(a), foe: list(b) }]));
  const W = (r) => (r > 8 ? 10 : r + 1); const joker = (c) => c[0] === 'X'; const clock = () => performance.now();

  /** Alle Teilmengen mit k Karten: [gewählt, Rest]. */
  function picks(cards, k) { const out = []; const walk = (i, take, rest) => { if (take.length === k) { out.push([take, [...rest, ...cards.slice(i)]]); return; } if (cards.length - i < k - take.length) return; walk(i + 1, [...take, cards[i]], rest); walk(i + 1, take, [...rest, cards[i]]); }; walk(0, [], []); return out; }

  /* ------------------------------------------------------------ Was weiß der Sitz? */
  function look(state, seat, game) {
    const mine = [...state.hands[seat], ...state.blatt[seat], ...state.gelegt[seat], ...state.zweit[seat], ...state.reihe.map((x) => x.card), ...state.alt.map((x) => x.card), ...(state.starter ? [state.starter] : [])];
    const seen = new Set(mine.filter((c) => !joker(c)).map(game.num)); const unseen = []; for (let c = 0; c < 52; c++) if (!seen.has(c)) unseen.push(c);
    const { side, rules, goal, krippe, dealer } = state; const n = side.length; const mates = (a, b) => side[a] === side[b];
    return { state, seat, game, n, side, rules, goal, krippe, dealer, unseen, seen, sign: rules.lowball ? -1 : 1, ours: mates(krippe, seat), mates };
  }
  const cribValue = (w, cards) => { if (w.rules.nurAnlegen) return 0; const t = w.ours ? 'own' : 'foe'; const v = cards.length === 2 ? PAIR[t][cards[0] % 13][cards[1] % 13] : kit.sum(cards, (c) => (SINGLE[w.n] || SINGLE[3])[t][c % 13]); return w.ours ? v : -v; };
  /** Schnitt über alle Starter. Joker sind vorher durch passende Karten ersetzt. */
  function mean(w, cards) { let s = 0; let n = 0; for (const c of w.unseen) { s += w.game.points(cards, c, false, w.rules); n++; } return s / Math.max(1, n); }
  /** Setzt für Joker nacheinander die Karte ein, die am meisten bringt. */
  function fillIn(w, cards) { const out = cards.filter((c) => !joker(c)).map(w.game.num); for (const c of cards) if (joker(c)) { let best = -1; let pick = 4; for (let k = 0; k < 52; k++) if (!out.includes(k)) { const p = w.game.points([...out, k], -1, false, w.rules) + (k % 13 === 4 ? 0.5 : 0); if (p > best) { best = p; pick = k; } } out.push(pick); } return out; }
  /** Wie gut lässt sich mit diesen Karten anlegen? Klein und verschieden ist gut. */
  const nimble = (cards) => { let s = 0; for (const c of cards) { const r = c % 13; s += r < 4 ? 0.32 : r === 4 ? -0.12 : r > 8 ? -0.08 : 0.04; } return s; };

  /* ------------------------------------------------------------ Aussicht auf den Sieg */
  /** Chance auf den Sieg nach dieser Runde: Wer als Nächster gibt, ist etwa sechs Punkte im Vorteil. Je weiter das Ziel, desto mehr Zufall. */
  function chance(w, stand) {
    const { goal, side } = w; const me = side[w.seat]; const next = side[(w.dealer + 1) % w.n]; const need = stand.map((s, i) => goal - s + (i === next ? -2.6 : 2.6)); const wide = 4.7 * Math.sqrt(Math.max(1.3, kit.sum(need) / need.length / 6.6)); let sum = 0; let mine = 0;
    need.forEach((d, i) => { const e = Math.exp(-w.sign * d / wide); sum += e; if (i === me) mine = e; }); return mine / sum;
  }
  function value(w, stand, won) {
    const me = w.side[w.seat]; if (won >= 0) { if (w.sign > 0) return won === me ? 1 : 0; const low = Math.min(...stand); return stand[me] === low ? 1 : 0; }
    if (w.goal) return chance(w, stand); let o = 0; stand.forEach((s, i) => { if (i !== me) o += s; }); return 0.5 + w.sign * (stand[me] - o / (stand.length - 1)) / 100;
  }
  /** Steckt Punkte im gedachten Spiel. true: jemand ist am Ziel. */
  function add(w, stand, seat, p, peg) { const k = w.side[seat]; if (w.goal) { const room = w.goal - stand[k]; if (w.rules.linie === 'genau' && p > room) return false; if (w.rules.linie === 'anlegen' && !peg) p = Math.min(p, Math.max(0, room - 1)); } stand[k] += p; return w.goal > 0 && stand[k] >= w.goal; }

  /* ------------------------------------------------------------ Anlegen */
  /** Schnelle Spielweise: sofortige Punkte gegen das, was der Nächste daraus machen könnte. Liefert den Platz in der Hand oder -1. */
  function choose(w, hand, seq, sum, seat, noise = 0, rng = null) {
    let best = -1; let top = -1e9; const last = seq.length ? seq[seq.length - 1] : -9;
    for (let i = 0; i < hand.length; i++) {
      const r = hand[i]; const s = sum + W(r); if (s > 31) continue; if (hand.indexOf(r) < i) continue; seq.push(r); const g = w.game.gain(seq, s); seq.pop();
      const partner = w.n === 4; let v = g; if (s < 31) { v -= s === 5 || s === 21 ? 0.95 : s < 5 ? 0 : s < 15 ? 0.34 : s === 15 ? 0.1 : s > 21 ? 0.12 : 0.22; if (seq.length && Math.abs(r - last) < 3 && r !== last) v -= 0.38; if (r === last) v -= 0.25; }
      if (!seq.length) { if (hand.indexOf(r, i + 1) > 0) v += 0.45; if (r === 4) v -= 0.4; } else if (r < 4 && s < 26) v -= 0.22; if (partner && !seq.length) v += r > 5 && r < 9 ? 0.1 : 0;
      v = v * w.sign + (w.sign < 0 ? s * 0.004 : W(r) * 0.012) + (noise ? (rng() - 0.5) * noise : 0); if (v > top) { top = v; best = i; }
    }
    return best;
  }
  /** Spielt das Anlegen zu Ende. S: { hands (Höhen), seq, sum, go, last, turn, stand }. Liefert die Seite am Ziel oder -1. */
  function play(w, S) {
    const { n, side, rules } = w; let { sum, go, last, turn } = S; const { hands, seq, stand } = S; let left = 0; for (const h of hands) left += h.length; if (!left) return -1;
    const lead = () => { seq.length = 0; sum = 0; go = 0; for (let k = 1; k <= n; k++) { const s = (last + k) % n; if (hands[s].length) { turn = s; return; } } };
    for (let guard = 0; guard < 200; guard++) {
      const h = hands[turn]; const i = go >> turn & 1 || !h.length ? -1 : choose(w, h, seq, sum, turn);
      if (i < 0) {
        go |= 1 << turn; if (go === (1 << n) - 1) { if (rules.letzte && last >= 0 && add(w, stand, last, 1, true)) return side[last]; if (rules.einmal) return -1; lead(); continue; }
        turn = (turn + 1) % n; continue;
      }
      const [r] = h.splice(i, 1); left -= 1; sum += W(r); seq.push(r); last = turn; const g = w.game.gain(seq, sum) + (!left && sum < 31 && rules.letzte ? 1 : 0); if (g && add(w, stand, turn, g, true)) return side[turn];
      if (!left) return -1; if (sum === 31) { if (rules.einmal) return -1; lead(); continue; } turn = (turn + 1) % n;
    }
    return -1;
  }
  const order = (w) => { const o = Array.from({ length: w.n }, (_, i) => (w.dealer + 1 + i) % w.n); return w.n === 4 && w.rules.paarweise ? [...o.filter((s) => !w.mates(s, w.dealer)), ...o.filter((s) => w.mates(s, w.dealer))] : o; };
  /** Zählt nach dem Anlegen alle Blätter der Reihe nach: Wer zuerst zählt, ist zuerst am Ziel. */
  function tally(w, stand, scores, crib) { if (w.rules.nurAnlegen) return -1; for (const s of order(w)) if (scores[s] && add(w, stand, s, scores[s], false)) return w.side[s]; return crib && add(w, stand, w.krippe, crib, false) ? w.side[w.krippe] : -1; }

  /* ------------------------------------------------------------ Gedachte Gegner */
  const draw = (pool, rng) => { const i = (rng() * pool.length) | 0; const c = pool[i]; pool[i] = pool[pool.length - 1]; pool.pop(); return c; };
  /** Grobe Ablage der anderen: Was behalten sie wohl? */
  function keepOf(w, cards, away, own) {
    let best = null; let top = -1e9; for (const [out, stay] of cards.length > 7 ? picks(cards.slice(0, 6), 2) : picks(cards, away)) { let v = w.game.points(stay, -1, false, w.rules) * w.sign; for (const c of stay) v += c % 13 === 4 ? 0.9 * w.sign : 0.02; const t = out.length === 2 ? PAIR[own ? 'own' : 'foe'][out[0] % 13][out[1] % 13] : (SINGLE[w.n] || SINGLE[3])[own ? 'own' : 'foe'][out[0] % 13]; v += (own ? t : -t) * w.sign; if (v > top) { top = v; best = [out, stay]; } }
    return best;
  }

  /** Ablegen in gedachten Runden messen. cands: [{ out, stay }]. */
  function trial(w, cands, rng, worlds, ms) {
    const { n, seat, state, rules } = w; const sum = cands.map(() => 0); const end = clock() + ms; const { plan } = state; let done = 0;
    for (let k = 0; k < worlds && (k < 12 || clock() < end); k++) {
      const pool = w.unseen.slice(); const held = []; const laid = []; for (let s = 0; s < n; s++) if (s !== seat) { const cards = []; for (let i = 0; i < Math.min(7, plan.n); i++) cards.push(draw(pool, rng)); const [out, stay] = keepOf(w, cards, plan.weg, w.mates(w.krippe, s)); held[s] = stay; laid.push(...out); }
      if (n === 3) laid.push(draw(pool, rng)); const start = draw(pool, rng); const scores = held.map((h) => (h ? w.game.points(h, start, false, rules) : 0));
      cands.forEach((c, i) => {
        const stand = state.stand.slice(); let won = -1; if (start % 13 === 10 && rules.heels && add(w, stand, w.dealer, 2, false)) won = w.side[w.dealer];
        if (won < 0) { const hands = Array.from({ length: n }, (_, s) => (s === seat ? c.stay : held[s]).map((x) => x % 13)); won = play(w, { hands, seq: [], sum: 0, go: 0, last: -1, turn: (w.dealer + 1) % n, stand }); }
        if (won < 0) { scores[seat] = w.game.points(c.stay, start, false, rules) + (c.more ? w.game.points(c.more, start, false, rules) : 0); won = tally(w, stand, scores, w.game.points([...laid, ...c.out], start, true, rules)); }
        sum[i] += value(w, stand, won);
      }); done += 1;
    }
    return sum.map((x) => x / Math.max(1, done));
  }

  /* ------------------------------------------------------------ Ablegen */
  /** Alle Möglichkeiten mit ihrem Schnitt, die beste zuerst. */
  function options(w, hand, away) {
    const all = picks(hand, away).map(([out, stay]) => { const f = fillIn(w, stay); const o = fillIn(w, out); const jokers = kit.sum(out, (c) => (joker(c) ? 1 : 0)); return { ids: out, out: o, stay: f, v: (w.rules.nurAnlegen ? 0 : mean(w, f)) * w.sign + cribValue(w, o) * w.sign + (nimble(f) * (w.rules.nurAnlegen ? 4 : 1) - jokers * 4) * w.sign }; });
    return all.sort((a, b) => b.v - a.v);
  }
  /** Zehn Karten: zwei in die Krippe, vier zum Ausspielen, vier ins zweite Blatt. */
  function halves(w, hand) {
    const p = (c) => w.game.points(c, -1, false, w.rules) + kit.sum(c, (x) => (x % 13 === 4 ? 0.7 : 0)); const rough = []; const as = new Map(); const nums = hand.map((c) => { const [k] = joker(c) ? [4 + 13 * as.size] : [w.game.num(c)]; as.set(k, c); return k; });
    for (const [out, rest] of picks(nums, hand.length > 8 ? 2 : 0)) { const crib = out.length ? cribValue(w, out) : 0; const [first, ...others] = rest; for (const [three, more] of picks(others, 3)) { const a = [first, ...three]; rough.push({ out, a, b: more, v: (p(a) + p(more) + crib) * w.sign }); } }
    rough.sort((x, y) => y.v - x.v); const best = rough.slice(0, 40).map((x) => ({ ...x, v: (mean(w, x.a) + mean(w, x.b) + (x.out.length ? cribValue(w, x.out) : 0)) * w.sign })).sort((x, y) => y.v - x.v)[0]; const swap = nimble(best.a) * w.sign < nimble(best.b) * w.sign;
    const id = (l) => l.map((x) => as.get(x)); return { out: id(best.out), second: id(swap ? best.a : best.b) };
  }
  const MEMO = new Map();
  function discard(w, level, rng) {
    const { state, seat } = w; const hand = state.hands[seat]; const step = state.schritt[seat]; const key = [level, hand.join(), step, state.stand.join(), seat, w.krippe, w.dealer, JSON.stringify(w.rules), w.goal].join('|'); if (MEMO.has(key)) return MEMO.get(key); let out;   // jede Karte ist ein eigener Zug, gerechnet wird nur einmal
    if (state.plan.zweit) { const h = halves(w, hand); out = step ? h.second : h.out; if (level === 1 && rng() < 0.5) out = kit.shuffle(hand, rng).slice(0, out.length); } else if (level < 3) {
      // Beide sehen nur, was schon auf der Hand liegt, und schätzen. Stufe 2 denkt mit einer Faustregel an die Krippe, Stufe 1 gar nicht
      const thumb = (o) => (w.rules.nurAnlegen ? 0 : (kit.sum(o, (c) => (c % 13 === 4 ? 1.6 : 0)) + (o.length > 1 ? (o[0] % 13 === o[1] % 13 ? 1.6 : Math.abs((o[0] % 13) - (o[1] % 13)) < 3 ? 0.6 : 0) : 0)) * (w.ours ? 1 : -1));
      const all = picks(hand, state.plan.weg).map(([o, stay]) => { const f = fillIn(w, stay); const v = (w.rules.nurAnlegen ? nimble(f) * 3 : w.game.points(f, -1, false, w.rules)) + (level > 1 ? thumb(fillIn(w, o)) + kit.sum(f, (c) => (c % 13 === 4 ? 0.7 : 0)) : 0) - kit.sum(o, (c) => (joker(c) ? 9 : 0)); return { ids: o, v: v * w.sign + rng() * (level === 1 ? 4.6 : 1.5) }; }).sort((x, y) => y.v - x.v); out = all[0].ids;
    } else {
      const all = options(w, hand, state.plan.weg); out = all[0].ids; const last = !!w.goal && state.goal - Math.max(...state.stand) < 35;   // im Endspiel zählt, was jetzt reicht
      const near = w.rules.nurAnlegen ? all.slice(0, 8) : all.filter((x, i) => i < 6 && x.v > all[0].v - (last ? 5 : 1.6)); if (near.length > 1) { const t = trial(w, near, rng, 160, 90); const flat = (w.goal ? 0.0062 : 0.01) * (last ? 0.15 : 1); let top = -9; near.forEach((x, i) => { const v = t[i] + x.v * flat; if (v > top) { top = v; out = x.ids; } }); }
    }
    if (MEMO.size > 200) MEMO.clear(); MEMO.set(key, out); return out;
  }

  /* ------------------------------------------------------------ Ausspielen */
  function layout(w, level, legal, rng) {
    const { state, seat, n } = w; const seq = state.reihe.map((x) => x.r); const rankOf = (id) => { const [c, as] = id.slice(5).split('='); return as ? w.game.RANKS.indexOf(as) : w.game.num(c) % 13; };
    const cards = legal.map((a) => ({ id: a.id, r: rankOf(a.id), card: a.card })); if (cards.length === 1) return cards[0].id; const ranks = cards.map((c) => c.r);
    if (level < 3) { if (level === 1 && rng() < 0.35) return rng.pick(cards).id; return cards[choose(w, ranks, seq, state.count, seat, level === 1 ? 3 : 1.5, rng)].id; }
    const rest = (card) => { const l = state.hands[seat].slice(); l.splice(l.indexOf(card), 1); return l.map((c) => (joker(c) ? 0 : w.game.num(c) % 13)); }; const seen = new Set(); const cands = cards.filter((c) => { const k = `${c.r}${joker(c.card)}`; return !seen.has(k) && seen.add(k); }).map((c) => ({ ...c, rest: rest(c.card), sum: 0, now: w.game.gain([...seq, c.r], state.count + W(c.r)) }));
    const played = state.hands.map((_, s) => [...state.alt, ...state.reihe].filter((x) => x.seat === s && !joker(x.card)).map((x) => w.game.num(x.card))); const start = w.game.num(state.starter); const own = fillIn(w, state.blatt[seat]); const mine = w.game.points(own, start, false, w.rules); const bonus = state.zweit[seat].length ? w.game.points(fillIn(w, state.zweit[seat]), start, false, w.rules) : 0; const put = fillIn(w, state.gelegt[seat]);
    const go0 = state.go.reduce((m, g, i) => m | (g ? 1 << i : 0), 0); const others = Array.from({ length: n }, (_, s) => s).filter((s) => s !== seat).sort((a, b) => state.min[b] - state.min[a]); const end = clock() + 60; let k = 0;
    for (; k < 220 && (k < 20 || clock() < end); k++) {
      const pool = w.unseen.slice(); const held = []; const scores = []; scores[seat] = mine + bonus;
      for (const s of others) {
        const m = state.hands[s].length; const low = state.min[s]; let pick = null; let best = -1; const fit = low ? pool.filter((c) => W(c % 13) >= low) : pool;
        for (let t = 0; t < (m ? 3 : 1); t++) { const bag = fit.slice(); const got = []; for (let i = 0; i < m && bag.length; i++) got.push(draw(bag, rng)); const v = (w.game.core([...played[s], ...got]) * w.sign + kit.sum(got, (c) => (c % 13 === 4 ? 1 : 0)) + 6) * (0.35 + rng()); if (v > best || !pick) { best = v; pick = got; } }   // wer sein Blatt ausgesucht hat, hält eher etwas Passendes
        for (const c of pick) pool.splice(pool.indexOf(c), 1); held[s] = pick.map((c) => c % 13); scores[s] = w.game.points([...played[s], ...pick], start, false, w.rules) + (state.zweit[s].length ? 7 : 0);
      }
      const crib = put.slice(); while (crib.length < 4) crib.push(draw(pool, rng)); const fromCrib = w.game.points(crib, start, true, w.rules);
      for (const c of cands) {
        const stand = state.stand.slice(); const hands = held.map((h) => (h ? h.slice() : null)); hands[seat] = c.rest.slice(); const sum = state.count + W(c.r); let left = 0; for (const h of hands) left += h.length; const g = c.now + (!left && sum < 31 && w.rules.letzte ? 1 : 0); let won = g && add(w, stand, seat, g, true) ? w.side[seat] : -1;
        if (won < 0 && left) { const full = sum === 31; if (!(full && w.rules.einmal)) { let turn = (seat + 1) % n; if (full) while (!hands[turn].length) turn = (turn + 1) % n; won = play(w, { hands, seq: full ? [] : [...seq, c.r], sum: full ? 0 : sum, go: full ? 0 : go0, last: seat, turn, stand }); } }
        if (won < 0) won = tally(w, stand, scores, fromCrib); c.sum += value(w, stand, won);
      }
    }
    cands.sort((a, b) => b.sum - a.sum || a.r - b.r); return cands[0].id;
  }

  return {
    choose({ seat, level = 2, rng, legal, sample, game }) {
      const state = sample(); const w = look(state, seat, game); const { phase } = state; const has = (id) => legal.some((a) => a.id === id);
      if (phase === 'ablegen') {
        const want = discard(w, level, rng); const now = state.wahl[seat]; const wrong = now.find((c) => !want.includes(c)); if (wrong) return `wahl:${wrong}`;
        const next = want.find((c) => !now.includes(c)); return next ? `wahl:${next}` : 'legen';
      }
      if (phase === 'anlegen') return layout(w, level, legal, rng);
      if (phase === 'bieten') {
        // Eigene Krippe gegen fremde: Die Hälfte des Unterschieds ist sie wert, den Rest hätte man selbst vom Gebot des Gegners
        const best = (ours) => { const x = { ...w, ours }; return state.plan.zweit ? (ours ? 4.6 : -5) : options(x, state.hands[seat], state.plan.weg)[0].v; }; const diff = best(true) - best(false); const next = state.gebot.hoch + 1; const rival = Math.max(...state.stand.filter((_, i) => i !== w.side[seat]));
        const most = Math.floor(diff / 2 + (level === 1 ? rng() * 4 - 2 : -0.2)); if (state.goal && rival + next >= state.goal) return 'passen'; if (state.gebot.seat != null && w.mates(state.gebot.seat, seat)) return 'passen'; return next <= most && has(`biet:${next}`) ? `biet:${next}` : 'passen';
      }
      const { z } = state;
      if (phase === 'ansagen') { let n = z.sum; if (z.steps.length > 1 && rng() < [0, 0.34, 0.09, 0][level]) n -= rng.pick(z.steps).p; return has(`zahl:${n}`) ? `zahl:${n}` : legal[0].id; }
      if (phase === 'muggins') return z.sum > z.said && rng() < [0, 0.45, 0.85, 1][level] ? `mehr:${z.sum}` : 'stimmt';
      return legal[0].id;
    },
    chance, look,
  };
};
