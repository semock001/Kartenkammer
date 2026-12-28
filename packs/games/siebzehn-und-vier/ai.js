/*
 * KI für Siebzehn und Vier. Lizenz: AGPL-3.0-only.
 *
 * Stufe 1  spielt nach Gefühl: Sie hört mal bei 13, mal erst bei 18 auf und setzt, wie es gerade kommt.
 * Stufe 2  hat feste Schwellen: Spieler hören ab 15 auf, die Bank ab 17.
 * Stufe 3  rechnet mit allen Karten, die sie nicht sieht: Wie wahrscheinlich ist überkaufen, wie
 *          wahrscheinlich gewinnt meine Summe? Als Bank wägt sie alle Einsätze gegeneinander ab.
 * Stufe 4  Profi: spielt das Blatt mit jeder Schwelle Tausende Male zu Ende. Fremde Karten denkt sie sich passend zu dem, was
 *          sie gesehen hat: Wer hoch setzt, hat meist ein Ass oder eine Zehn, wer mit zwei Karten aufhört, keine zwölf. Gezählt
 *          wird nicht nur die Münze, sondern der Platz: Wer vorn liegt, setzt klein und lässt die anderen kommen, wer
 *          zurückliegt, braucht die großen Einsätze, solange noch Blätter übrig sind.
 *
 * Alle Rechnungen kennen die Hausregeln: Kartenwerte, Ass 1 oder 11, Gleichstand, sofort gewinnende
 * Blätter und was sie bringen. Eine Hand ist dabei { sum, aces, n, sevens }.
 */
const bau = (kit, tune) => {
  const P = { welten: 40000, zeit: 260, weit: 12, rang: 1, muenze: 1.5, ...tune };
  const GOAL = 21; const BUST = 22; const FIRE = 23; const TOP = 24;  // TOP: Die Bank hat drei Siebenen oder fünf Karten
  const BANK_STOP = 17;                                             // so spielt eine vernünftige Bank
  // Wie wahrscheinlich hört ein Gegner bei dieser Summe auf? (geschätzt, für die Bank)
  const STOPS = { 13: 0.12, 14: 0.35, 15: 0.65, 16: 0.8, 17: 0.92, 18: 0.98, 19: 1, 20: 1 };
  const stops = (t) => (t < 13 ? 0.04 : STOPS[t] || 0);

  /* ---------------------------------------------------------------- */
  /* Profi: das Blatt als Zahlen. Eine Hand ist { s Summe, a weiche Asse, n Karten, f erste Karte, sev nur Siebenen, fire zwei Asse }. */
  /* ---------------------------------------------------------------- */
  const blank = () => ({ s: 0, a: 0, n: 0, f: 0, sev: true, fire: false });
  const clear = (h) => { h.s = 0; h.a = 0; h.n = 0; h.f = 0; h.sev = true; h.fire = false; };
  function put(R, h, v) { h.n += 1; h.s += v; if (v === 11 && R.ass === 'einself') h.a += 1; while (h.s > GOAL && h.a) { h.s -= 10; h.a -= 1; } if (v !== 7) h.sev = false; if (h.n === 1) h.f = v; else if (h.n === 2) h.fire = h.f === 11 && v === 11; }
  const mine = (R, h) => (R.sieben && h.sev && h.n === 3 ? R.sieben : R.fuenf && h.n >= 5 && h.s <= GOAL ? R.fuenf : 0);   // gewinnt sofort
  /** Was bringt dieses Blatt gleich? null: Es wartet auf die Bank. */
  function atOnce(R, h, feuer, alone) { if (h.fire) return alone ? 1 : feuer; const top = mine(R, h); if (top) return alone ? 1 : top; if (h.s > GOAL) return -1; if (h.s === GOAL && R.einundzwanzig !== 'bank') return alone || R.einundzwanzig === 'sofort' ? 1 : 2; return null; }
  /** Karten, aus denen gezogen wird. Gezogene wandern ans Ende, reset legt alle zurück. */
  function pile(cards, rng) { const l = Int8Array.from(cards); let n = l.length; return { reset() { n = l.length; }, at: () => n, back(k) { n = k; }, take() { if (!n) return 5; const i = Math.floor(rng() * n); n -= 1; const x = l[i]; l[i] = l[n]; l[n] = x; return x; } }; }

  /** Eckwerte einer Spielart: Ab welcher Summe hört ein guter Spieler auf, und wie oft gewinnt er damit? Einmal je Regelwerk gerechnet. */
  const kinds = {};
  function kind(R, feuer, deck) {
    const key = JSON.stringify([R, feuer]); if (kinds[key]) return kinds[key]; const rng = kit.makeRng?.(7) || lehmer(7); const pack = pile(deck, rng); const h = blank(); const b = blank(); let best = null;
    for (let T = 13; T <= 19; T++) {
      let ev = 0; const odds = new Map(); const N = 1500;
      for (let i = 0; i < N; i++) { pack.reset(); clear(h); clear(b); put(R, h, pack.take()); put(R, h, pack.take()); let now = atOnce(R, h, feuer, false); while (now === null && h.s < T) { put(R, h, pack.take()); now = atOnce(R, h, feuer, false); } if (now === null) { while (b.n < 2 || (b.s < BANK_STOP && !mine(R, b) && !b.fire)) put(R, b, pack.take()); now = versus(R, h, b); } ev += now; odds.set(now, (odds.get(now) || 0) + 1 / N); }
      if (!best || ev / N > best.ev) best = { T, ev: ev / N, odds: [...odds] };
    }
    return (kinds[key] = best);
  }
  /** Eigener kleiner Zufall für feste Tafeln, damit der Tisch immer gleich spielt. */
  function lehmer(x) { return () => { x = (x * 48271) % 2147483647; return x / 2147483647; }; }
  const versus = (R, h, b) => (b.fire || mine(R, b) ? -1 : b.s > GOAL || h.s > b.s ? 1 : h.s === b.s && R.gleichstand === 'zurueck' ? 0 : -1);

  /**
   * Wettlauf gegen einen Mitspieler: Wie wahrscheinlich liege ich am Ende vor ihm, wenn ich jetzt d Münzen Vorsprung habe?
   * roles nennt je Blatt, das noch kommt, die Bank: 1 ich, 2 er, 0 jemand anders. Dazwischen wählt jeder seine Einsätze.
   */
  function duel(roles, steps, odds, others, far) {
    const size = 2 * far + 1; let w = new Float64Array(size); for (let i = 0; i < size; i++) w[i] = i > far ? 1 : i === far ? 0.5 : 0; const clip = (i) => (i < 0 ? 0 : i >= size ? size - 1 : i);
    const blend = (a, f) => { const out = new Float64Array(size); for (const [k, p] of odds) for (const b of [steps[0], steps.at(-1)]) { const d = Math.round(f * k * b); for (let i = 0; i < size; i++) out[i] += a[clip(i + d)] * p * 0.5; } return out; };
    const choose = (a, f) => { const out = new Float64Array(size); for (let i = 0; i < size; i++) { let top = -1; for (const b of steps) { let x = 0; for (const [k, p] of odds) x += p * a[clip(i + Math.round(f * k * b))]; if (x > top) top = x; } out[i] = top; } return out; };
    for (let j = roles.length - 1; j >= 0; j--) { if (roles[j] === 1) { w = blend(w, -2); for (let k = 0; k < others; k++) w = blend(w, -1); } else if (roles[j] === 2) { for (let k = 0; k < others; k++) w = blend(w, 1); w = choose(w, 2); } else w = choose(blend(w, -1), 1); }
    return (d) => w[clip(Math.round(d) + far)];
  }

  function master({ legal, seat, rng, state, game, frame = {}, ms }) {
    const { rules, worth } = game.tools; const R = rules(state); const end = performance.now() + Math.min(P.zeit, ms * 0.8); const n = state.coins.length; const all = state.coins.map((_, i) => i); const boss = state.bank; const alone = state.allein !== null && state.allein !== undefined;
    const deck = kit.buildDeck(state.deck); const gone = new Set(); state.hands.forEach((h, i) => { if (i === seat || state.open[i]) for (const c of h) gone.add(c); }); const pack = pile(deck.filter((c) => !gone.has(c)).map((c) => worth(c, R)), rng); const K = kind(R, state.feuer, deck.map((c) => worth(c, R)));
    const setting = state.phase === 'setzen'; const steps = { 20: [1, 2, 5], 50: [1, 2, 5, 10], 100: [2, 5, 10, 20] }[state.start] || [1, 2, 5, 10]; const can = (id) => legal.some((a) => a.id === id);
    // Wie es nach diesem Blatt weitergeht: Stand gegen jeden Mitspieler
    const later = Math.min(P.weit, state.blaetter - state.blatt + Math.max(0, (frame.rounds || 1) - (frame.round || 1)) * state.blaetter); const turnOf = (j) => (state.wandern === 'fest' ? (boss + Math.floor((state.blatt + j) / state.blaetter)) % n : state.wandern === 'bleibt' ? -1 : (boss + 1 + j) % n);
    const far = Math.min(700, Math.max(120, (later + 2) * steps.at(-1) * 3)); const cache = new Map(); const base = all.map((i) => (frame.totals?.[i] || 0) + state.coins[i] - state.debt[i] - state.base[i]);
    const race = all.map((i) => { if (i === seat) return null; const roles = Array.from({ length: later }, (_, j) => (turnOf(j) === seat ? 1 : turnOf(j) === i ? 2 : 0)); const key = roles.join(''); if (!cache.has(key)) cache.set(key, duel(roles, steps, K.odds, Math.max(0, n - 2), far)); return cache.get(key); });
    const small = P.muenze / (steps.at(-1) * 5); const worthOf = (delta) => { const me = base[seat] + delta[seat]; let p = P.rang ? 1 : 0; if (P.rang) for (let i = 0; i < n; i++) if (i !== seat) p *= race[i](me - base[i] - delta[i]); return p + me * (P.rang ? small : 1); };

    /* Wie die anderen spielen: Ab der guten Schwelle hören die meisten auf, manche früher, manche später. */
    const stop = (s) => (s < K.T - 1 ? 0.03 : s === K.T - 1 ? 0.25 : s === K.T ? 0.8 : s === K.T + 1 ? 0.93 : 1);
    /** Passt der Einsatz zur ersten Karte? Mit Ass und Zehn setzt man hoch, mit Kleinem niedrig. */
    const trust = (v, bet) => { if (state.blind || !bet || alone) return 1; const good = v === 11 || (v === 10 && !R.karten.endsWith('z')) ? 2 : v >= 10 || v <= 4 ? 1 : 0; const high = bet >= steps.at(-1) || bet >= Math.min(steps.at(-1), Math.floor(state.coins[boss] / (n - 1))) ? 2 : bet > steps[0] ? 1 : 0; return [[1, 0.5, 0.25], [0.6, 1, 0.6], [0.15, 0.6, 1]][good][high]; };
    const hands = all.map(blank); const delta = new Float64Array(n); const rivals = all.filter((i) => i !== seat && i !== boss); const live = (i) => ['wartet', 'dran', 'steht', 'ein'].includes(state.status[i]); const known = (i) => i === seat || state.open[i];
    const start = all.map((i) => { const h = blank(); if (known(i)) for (const c of state.hands[i]) put(R, h, worth(c, R)); return h; }); const load = (h, x) => { h.s = x.s; h.a = x.a; h.n = x.n; h.f = x.f; h.sev = x.sev; h.fire = x.fire; };
    /** Denkt sich Blätter aus, die zu allem passen, was am Tisch zu sehen war. */
    function world() {
      pack.reset();
      for (const i of rivals) {
        const h = hands[i]; if (known(i)) { load(h, start[i]); continue; } if (!live(i)) continue; const m = state.hands[i].length; const bet = state.stakes[i]; const done = state.status[i] === 'steht'; const from = pack.at();
        for (let t = 0; t < 40; t++) { pack.back(from); clear(h); let ok = true; for (let k = 0; k < m && ok; k++) { put(R, h, pack.take()); if (k === 0) ok = setting || rng() < trust(h.f, state.first[i] || bet); else if (done) ok = !h.fire && h.s < GOAL && !mine(R, h) && (k === m - 1 ? rng() < stop(h.s) : rng() > stop(h.s)); } if (ok) break; }
      }
      const b = hands[boss]; if (known(boss)) load(b, start[boss]); else { clear(b); for (let k = 0; k < state.hands[boss].length; k++) put(R, b, pack.take()); }
      if (seat !== boss) load(hands[seat], start[seat]);
    }
    /** Ein Spieler zieht, bis er aufhört. Liefert, was er gleich gewinnt oder verliert, sonst null. T: feste Schwelle, sonst nach Gewohnheit. */
    function play(h, T, only) { while (h.n < 2) put(R, h, pack.take()); let now = atOnce(R, h, state.feuer, only); while (now === null && h.s < GOAL && (T ? h.s < T : rng() > stop(h.s))) { put(R, h, pack.take()); now = atOnce(R, h, state.feuer, only); } return now; }
    /** Die Bank zieht bis T (0: wie üblich ab 17, bei 16 mal so, mal so) und rechnet mit allen ab. */
    function settle(T, bets, solo) {
      const b = hands[boss]; while (b.n < 2) put(R, b, pack.take()); while (!b.fire && !mine(R, b) && b.s < GOAL && (T ? b.s < T : b.s < 16 || (b.s === 16 && (state.regeln?.regelbank || rng() < 0.5)))) put(R, b, pack.take());
      for (let i = 0; i < n; i++) { if (i === boss || !bets[i]) continue; let k = versus(R, hands[i], b); if (k < 0 && b.fire && R.feuerbank && !solo) k = -state.feuer; const x = k * bets[i]; delta[i] += x; delta[boss] -= x; }
    }
    const waiting = new Float64Array(n); const pay = (i, k, bet) => { delta[i] += k * bet; delta[boss] -= k * bet; };
    /** Alle vor der Bank: Wer noch nicht dran war, spielt jetzt. */
    function crowd() { for (let i = 0; i < n; i++) waiting[i] = 0; for (const i of rivals) { if (!live(i) && !setting) continue; const bet = setting ? guess(i) : state.stakes[i]; if (state.status[i] === 'steht' || state.status[i] === 'ein') { waiting[i] = bet; continue; } const now = play(hands[i], 0, false); if (now === null) waiting[i] = bet; else pay(i, now, bet); } }
    const guess = (i) => { const v = hands[i].f; const top = steps.at(-1); return state.blind ? steps[1] : v === 11 || (v === 10 && !R.karten.endsWith('z')) ? top : v >= 10 || v <= 4 ? steps[1] : steps[0]; };

    let arms;
    if (setting) {
      const bets = legal.filter((a) => a.id.startsWith('setze:')).map((a) => Number(a.id.slice(6))); arms = bets.map((b) => ({ id: `setze:${b}`, bet: b })); if (can('bankspiel')) arms.push({ id: 'bankspiel', bet: state.coins[boss], solo: true });
    } else if (seat === boss) { arms = [{ id: 'genug', T: 1 }]; if (can('karte')) for (let T = Math.max(12, start[seat].s + 1); T <= 20; T++) arms.push({ id: 'karte', T }); if (can('karte') && start[seat].s >= 20) arms.push({ id: 'karte', T: GOAL }); } else {
      arms = [{ id: 'genug', T: 1 }]; for (const id of ['karte', 'kaufen']) if (can(id)) for (let T = Math.max(12, start[seat].s + 1); T <= Math.max(20, Math.min(GOAL, start[seat].s + 1)); T++) arms.push({ id, T, extra: id === 'kaufen' ? state.first[seat] : 0 });
    }
    if (arms.length < 2) return arms[0]?.id; for (const a of arms) { a.sum = 0; a.sq = 0; }
    for (let i = 1; i <= P.welten; i++) {
      if ((i & 15) === 0 && performance.now() > end) break; world(); const from = pack.at();
      if (setting) {                                                                 // Einsatz: ein Blatt, alle Einsätze daran gemessen
        const now = play(hands[seat], K.T, false); delta.fill(0); crowd(); settle(0, waiting, false); const b = hands[boss]; const duelled = versus(R, hands[seat], b);
        const k = now === null ? (duelled < 0 && b.fire && R.feuerbank ? -state.feuer : duelled) : now; const others = Array.from(delta);
        for (const a of arms) { if (a.solo) { delta.fill(0); const x = Math.max(-1, Math.min(1, k)) * a.bet; delta[seat] = x; delta[boss] = -x; } else { for (let j = 0; j < n; j++) delta[j] = others[j]; delta[seat] = k * a.bet; delta[boss] -= k * a.bet; } const u = worthOf(delta); a.sum += u; a.sq += u * u; }
        continue;
      }
      const keep = hands.map((h) => ({ ...h }));
      for (const a of arms) {
        pack.back(from); all.forEach((j) => load(hands[j], keep[j])); delta.fill(0);
        if (seat === boss) { for (const j of rivals) waiting[j] = live(j) ? state.stakes[j] : 0; if (a.id === 'karte') { put(R, hands[seat], pack.take()); } settleBoss(a, waiting); } else {
          const bet = state.stakes[seat] + (a.extra || 0); let now = null; if (a.id !== 'genug') { put(R, hands[seat], pack.take()); now = atOnce(R, hands[seat], state.feuer, alone); if (now === null) now = play(hands[seat], a.T, alone); }
          crowd(); if (now !== null) pay(seat, now, bet); waiting[seat] = now === null ? bet : 0; settle(0, waiting, alone);
        }
        const u = worthOf(delta); a.sum += u; a.sq += u * u;
      }
      if (i >= 200 && i % 100 === 0) { const top = arms.reduce((p, q) => (q.sum > p.sum ? q : p)); const err = (x) => (x.sq / i - (x.sum / i) ** 2) / i; arms = arms.filter((x) => x === top || (top.sum - x.sum) / i < 3 * Math.sqrt(err(x) + err(top) + 1e-12)); if (arms.every((x) => x.id === top.id)) break; }
    }
    /** Die Bank bleibt stehen oder zieht bis T, dann wird abgerechnet. */
    function settleBoss(a, bets) { settle(a.id === 'genug' ? 1 : a.T, bets, alone); }
    return arms.reduce((p, q) => (q.sum > p.sum + 1e-12 ? q : p)).id;
  }

  return {
    top: 4,
    choose({ legal, seat, level, rng, sample, game, frame, ms = 1200 }) {
      const state = sample();                                       // Offenes stimmt, Verdecktes ist gewürfelt und wird hier nicht benutzt
      if (level === 4) return state.phase === 'fertig' || legal.length < 2 ? legal[0].id : master({ legal, seat, rng, state, game, frame, ms });
      const { rules, worth, count } = game.tools; const R = rules(state); const big = R.karten.startsWith('52');
      const has = (id) => legal.some((a) => a.id === id);
      const hand = state.hands[seat]; const { sum, soft } = count(hand, R);
      const bank = state.phase === 'bank';

      /* ------------------------------------------------ Stufe 1 und 2 */
      if (state.phase === 'setzen' && level < 3) {
        const bets = legal.map((a) => a.id).filter((id) => id !== 'bankspiel'); const top = bets.length - 1; const pick = (i) => bets[Math.max(0, Math.min(top, i))];
        if (has('bankspiel') && rng() < (level === 1 ? 0.06 : sum === 11 ? 0.35 : 0)) return 'bankspiel';
        if (level === 1) return rng.pick(bets);
        return pick((hand.length && sum >= 10 ? 2 : 1) + (rng() < 0.2 ? (rng() < 0.5 ? 1 : -1) : 0));
      }
      if (state.phase !== 'setzen') {
        const more = (id) => (has(id) ? id : 'genug'); const five = R.fuenf && hand.length === 4;   // die fünfte Karte könnte gewinnen
        if (sum <= 10 && (level < 3 || !has('kaufen'))) return has('kaufen') && rng() < (level === 1 ? 0.2 : sum >= 8 ? 0.5 : 0.1) ? 'kaufen' : more('karte');
        if (level === 1) return sum < 13 + rng.int(6) ? more('karte') : 'genug';
        if (level === 2) return sum < (soft ? 18 : bank ? 17 : big ? 16 : 15) + (five && !bank ? 2 : 0) ? more('karte') : 'genug';
      }

      /* ------------------------------------------------ Stufe 3: rechnen */
      // Wie viele Karten jedes Werts kennt sie nicht? Werte absteigend, gleiche zusammengefasst.
      const deck = kit.buildDeck(state.deck); const VALUES = [...new Set(deck.map((c) => worth(c, R)))].sort((a, b) => b - a);
      const left = VALUES.map((v) => deck.filter((c) => worth(c, R) === v).length); const spot = (c) => VALUES.indexOf(worth(c, R));
      state.hands.forEach((h, i) => { if (i === seat || state.open[i]) for (const c of h) left[spot(c)] -= 1; });
      const tiny = big ? 3e-6 : 0;                                  // mit 52 Karten gibt es sehr viele seltene Wege, die lässt sie weg

      /** Ruft fn(wert, wahrscheinlichkeit) für jede mögliche nächste Karte auf, die dabei aus left fehlt. */
      function each(fn) {
        const n = kit.sum(left);
        for (let i = 0; i < VALUES.length; i++) {
          if (!left[i]) continue;
          const p = left[i] / n;
          left[i] -= 1; fn(VALUES[i], p); left[i] += 1;
        }
      }
      const EMPTY = { sum: 0, aces: 0, n: 0, sevens: true };
      const own = { sum, aces: soft ? 1 : 0, n: hand.length, sevens: hand.every((c) => kit.rank(c) === '7') };
      function add(h, v) {
        let s = h.sum + v; let aces = R.ass === 'einself' ? h.aces + (v === 11 ? 1 : 0) : 0;
        while (s > GOAL && aces) { s -= 10; aces -= 1; }
        return { sum: s, aces, n: h.n + 1, sevens: h.sevens && v === 7, fire: h.n === 1 && h.first === 11 && v === 11, first: h.n ? h.first : v };
      }
      const special = (h) => (h.sum <= GOAL && ((R.sieben && h.sevens && h.n === 3) || (R.fuenf && h.n >= 5)) ? (h.sevens && h.n === 3 && R.sieben) || R.fuenf : 0);   // was ein sofort gewinnendes Blatt bringt

      /** Womit endet die Bank? Wahrscheinlichkeiten für 0 bis 21, überkauft, Feuer und TOP. */
      function bankEnds() {
        const ends = new Array(25).fill(0);
        const go = (h, p) => {
          if (h.fire) { ends[FIRE] += p; return; }
          if (h.sum > GOAL) { ends[BUST] += p; return; }
          if (special(h)) { ends[TOP] += p; return; }
          if (h.n > 1 && h.sum >= BANK_STOP) { ends[h.sum] += p; return; }
          if (p < tiny) { ends[BUST] += p * 0.4; ends[18] += p * 0.6; return; }
          each((v, q) => go(add(h, v), p * q));
        };
        go(EMPTY, 1);
        return ends;
      }
      /** Erwarteter Gewinn je gesetzter Münze, wenn sie mit dieser Summe stehen bleibt. */
      function standing(ends, t) {
        let win = ends[BUST]; for (let k = 0; k < t; k++) win += ends[k];
        return 2 * win - 1 + (R.gleichstand === 'zurueck' ? ends[t] : 0) - (R.feuerbank ? (state.feuer - 1) * ends[FIRE] : 0);
      }
      function drawing(ends, h, p = 1) {
        let ev = 0;
        each((v, q) => { ev += q * best(ends, add(h, v), p * q); });
        return ev;
      }
      const fireworks = (alone) => (alone ? 1 : state.feuer);
      function best(ends, h, p, alone = false) {
        if (h.fire) return fireworks(alone);
        if (h.sum > GOAL) return -1;
        const top = special(h); if (top) return alone ? 1 : top;
        if (h.sum === GOAL) return R.einundzwanzig === 'bank' ? standing(ends, GOAL) : R.einundzwanzig === 'doppelt' && !alone ? 2 : 1;
        const stay = standing(ends, h.sum); const hard = !h.aces && !(R.fuenf && h.n === 4);
        if ((hard && h.sum >= 19) || p < tiny * 10) return stay;
        return Math.max(stay, drawing(ends, h, p));
      }

      /** Was ist die erste Karte wert? Ohne Karte heißt: blind gesetzt. */
      function opening(h, alone) {
        let ev = 0;
        if (!h.n) { each((v, p) => { ev += p * opening(add(h, v), alone); }); return ev; }
        const ends = bankEnds();
        each((v, p) => { ev += p * best(ends, add(h, v), p, alone); });
        return ev;
      }

      if (state.phase === 'setzen') {
        const bets = legal.map((a) => a.id).filter((id) => id !== 'bankspiel'); const top = bets.length - 1; const pick = (i) => bets[Math.max(0, Math.min(top, i))];
        const start = hand.length ? { ...own, first: worth(hand[0], R) } : EMPTY;
        const ev = opening(start, false);
        const mood = rng();                                         // nicht jedes Mal gleich, sonst liest man die erste Karte ab
        if (has('bankspiel') && opening(start, true) > 0.12 && mood < 0.6) return 'bankspiel';
        if (ev > 0.1) return pick(mood < 0.8 ? top : top - 1);
        if (ev > 0) return pick(mood < 0.6 ? top - 1 : mood < 0.8 ? top : 1);
        return pick(mood < 0.85 ? 0 : 1);
      }

      /** Verteilung der Summe eines Gegners, der mit so vielen verdeckten Karten stehen geblieben ist. */
      function standers(cards) {
        const odds = new Array(GOAL).fill(0); let all = 0;
        const go = (h, p) => {
          if (h.fire || h.sum >= GOAL || p < Math.max(1e-9, tiny)) return;
          if (h.n === cards) { odds[h.sum] += p * stops(h.sum); all += p * stops(h.sum); return; }
          each((v, q) => go(add(h, v), p * q * (h.n > 1 ? 1 - stops(h.sum) : 1)));
        };
        go(EMPTY, 1);
        return all ? odds.map((x) => x / all) : null;
      }

      /** Die Bank: Lohnt noch eine Karte gegen alle, die noch im Spiel sind? */
      function bankDraws() {
        const gain = new Array(BUST + 1).fill(0); const known = {}; let pot = 0;
        state.hands.forEach((h, i) => {
          if (i === seat || !['steht', 'ein'].includes(state.status[i])) return;
          const bet = state.stakes[i]; pot += bet;
          const odds = state.open[i] ? null : (known[h.length] ||= standers(h.length) || new Array(GOAL).fill(1 / GOAL));
          for (let s = 0; s <= BUST; s++) {
            const lose = s === BUST ? 1 : odds ? kit.sum(odds.slice(s + 1)) : s < GOAL ? 1 : 0;
            const tie = R.gleichstand !== 'zurueck' || s === BUST ? 0 : odds ? odds[s] || 0 : s === GOAL ? 1 : 0;
            gain[s] += bet * (1 - 2 * lose - tie);
          }
        });
        const value = (h, p) => (h.sum > GOAL ? gain[BUST] : special(h) ? pot : h.sum === GOAL || p < tiny ? gain[h.sum] : Math.max(gain[h.sum], draw(h, p)));
        const draw = (h, p = 1) => { let ev = 0; each((v, q) => { ev += q * value(add(h, v), p * q); }); return ev; };
        return draw(own) > gain[sum];
      }

      if (!has('karte')) return 'genug';
      if (bank) return bankDraws() ? 'karte' : 'genug';
      const ends = bankEnds(); const next = drawing(ends, own);
      if (sum > 10 && next <= standing(ends, sum)) return 'genug';
      return has('kaufen') && next > 0.03 ? 'kaufen' : 'karte';     // kaufen lohnt, wenn das Blatt im Schnitt gewinnt
    },
  };
};
/*PROBE*/ export default (kit) => { const V = {"5": {"muenze": 0.5}, "6": {"muenze": 4}}; const b = bau(kit); const alt = Object.fromEntries(Object.entries(V).map(([k, t]) => [k, bau(kit, t)])); return { ...b, choose: (x) => (alt[x.level] ? alt[x.level].choose({ ...x, level: 4 }) : b.choose(x)) }; };
