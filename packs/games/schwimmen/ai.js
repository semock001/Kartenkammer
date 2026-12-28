/*
 * KI für Schwimmen: rechnet jeden Tausch durch und schätzt an zufälligen Verteilungen, ob sich Klopfen lohnt. CC0-1.0
 *
 * Stufe 4 („Profi“) spielt jeden möglichen Zug, auch Klopfen und Schieben, in vielen gedachten Verteilungen bis zum Ende des Blatts durch.
 * Es zählt, wen man danach vermutlich überlebt, nicht nur, ob man selbst ein Leben verliert.
 */
export default (kit, tune) => {
  let PROFI = { most: 20000, least: 8, guess: 16, lean: [0, 0.57, 0.42, 0.44, 0.44], cut: 2.6, margin: 1, ...tune };   // Verteilungen höchstens und mindestens, Möglichkeiten je fremdem Blatt und wie sehr die besseren zählen, ab wann ein Zug ausscheidet und wie deutlich er besser sein muss als die Faustregel
  const { suit, rank } = kit;
  const CARE = 0.3;   // Gewicht dafür, dem Nächsten nichts Gutes hinzulegen
  const MORE = { zwei: 2, drei: 3 };
  const worth = (c) => (rank(c) === 'A' ? 11 : 'TJQK'.includes(rank(c)) ? 10 : Number(rank(c)));

  /* ---------------------------------------------------------------- */
  /* Profi: eine eigene schnelle Welt für ein Blatt                      */
  /* ---------------------------------------------------------------- */
  /*
   * Karten sind Zahlen: Farbe + 4 × Höhe (Zwei 0 … Ass 12), zwei gleiche Karten gibt es nur bei doppeltem Blatt. o sind die Hausregeln:
   * { n, size, full, trips, fire, many, all, pass, late, last, again, stop, patterns }. W sind die Gewichte der schnellen Spielweise.
   */
  function makeWorld(o, W) {
    const { n, size, full } = o; const PT = Uint8Array.from({ length: 13 }, (_, r) => (r === 12 ? 11 : r > 7 ? 10 : r + 2)); const S = [0, 0, 0, 0]; const Q = [0, 0, 0, 0];
    const hands = Array.from({ length: n }, () => new Uint8Array(size)); const table = new Uint8Array(size); const deck = new Uint8Array(110); let deckN = 0; const alive = new Uint8Array(n); let turn = 0; let knocker = -1; let left = 0; let passes = 0; let zug = 0; let many = 0; let over = false; let hero = -1; let why = 0; let seed = 1;
    const rand = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
    /** Wert eines Blatts wie im Spiel, Feuer zählt full + 1. */
    function value(h) {
      S[0] = S[1] = S[2] = S[3] = 0; let same = true; const r0 = h[0] >> 2; for (let i = 0; i < size; i++) { const c = h[i]; const r = c >> 2; S[c & 3] += PT[r]; if (r !== r0) same = false; } if (same) { if (r0 === 12 && o.fire) return full + 1; if (o.trips) return full - 0.5; }
      let v = S[0]; if (S[1] > v) v = S[1]; if (S[2] > v) v = S[2]; if (S[3] > v) v = S[3]; return v > full ? full : v;
    }
    /** Aussicht: was sich aus dem Blatt noch machen lässt. */
    function hope(h) {
      const v = value(h); if (v >= full) return 100 + v; Q[0] = Q[1] = Q[2] = Q[3] = 0; for (let i = 0; i < size; i++) Q[h[i] & 3] += 1; let x = 0; for (let s = 0; s < 4; s++) if (Q[s] === size - 1) x = Math.max(x, S[s] * (many === 2 ? W.pairDuo : W.pair)); else if (size === 4 && Q[s] === 2) x = Math.max(x, S[s] * W.half);
      let twins = 0; for (let i = 0; i < size; i++) for (let j = 0; j < i; j++) if (h[i] >> 2 === h[j] >> 2) twins++; return v + x + (o.trips ? (size === 3 ? (twins ? W.twins : 0) : twins > 2 ? W.twins * 3 : 0) : 0);
    }
    const next = (p) => { do p = (p + 1) % n; while (!alive[p]); return p; };
    function finish(p, reason) { over = true; hero = p; why = reason; }
    function knock(p) { knocker = p; zug += 1; left = many - 1; if (o.last) turn = next(p); else finish(p, 0); }
    /** p hat getauscht (moved) oder geschoben. */
    function done(p, moved) {
      if (moved) { const v = value(hands[p]); if (v > full || (v === full && o.stop)) { finish(p, v > full ? 2 : 1); return; } passes = 0; if (o.again && knocker < 0 && (!o.late || zug >= many) && v >= limit()) { knock(p); return; } } else passes += 1;
      zug += 1; if (knocker >= 0) { left -= 1; if (!left) { finish(knocker, 0); return; } } else if (passes >= many) { if (o.pass === 'auf' || deckN < size) { finish(-1, 0); return; } for (let i = 0; i < size; i++) table[i] = deck[--deckN]; passes = 0; }
      turn = next(p);
    }
    const limit = () => { const round = Math.floor(zug / many); return W.k0 + (many === 2 ? W.duo : 0) + W.k1 * Math.min(3, round); };
    const A = new Uint8Array(size); const B = new Uint8Array(size);
    function trade(p, pat) { const h = hands[p]; for (let k = 0; k < pat.length; k += 2) { const x = h[pat[k]]; h[pat[k]] = table[pat[k + 1]]; table[pat[k + 1]] = x; } }
    function takeAll(p) { const h = hands[p]; for (let i = 0; i < size; i++) { const x = h[i]; h[i] = table[i]; table[i] = x; } }
    /** Was täte p nach Faustregel? Nummer des Tauschs, −1 schieben, −2 klopfen, 999 alle nehmen, 998 alle nehmen und klopfen. */
    function choice(p) {
      const h = hands[p]; const free = knocker < 0; const may = !o.late || zug >= many; const now = value(h); if (free && may && now >= limit()) return -2; if (free && o.all === 'klopft' && may) { const v = value(table); if (v > now && v >= limit()) return 998; }
      const judge = free ? hope : value; let best = -1; let top = judge(h) + (free ? 0.4 : 0) - W.care * value(table) + (o.pass === 'nie' && free ? -99 : 0); const pats = o.patterns;
      for (let i = 0; i < pats.length; i++) { const pat = pats[i]; trade(p, pat); const v = judge(h) - W.care * value(table) + rand() * 0.01; trade(p, pat); if (v > top) { top = v; best = i; } }
      if (o.all === 'frei' || (o.all === 'klopft' && !free)) { const v = judge(table) - W.care * now; if (v > top) best = 999; } return best;
    }
    function step() {
      const p = turn; const k = choice(p); if (k === -2) knock(p); else if (k === -1) done(p, false); else if (k === 999) { takeAll(p); done(p, true); } else if (k === 998) { takeAll(p); const v = value(hands[p]); if (v >= full) finish(p, v > full ? 2 : 1); else knock(p); } else { trade(p, o.patterns[k]); done(p, true); }
    }
    return { hands, table, deck, alive, value, hope, choice, step, knock, done, trade, takeAll, limit, rand, next, get over() { return over; }, get turn() { return turn; }, get hero() { return hero; }, get why() { return why; }, get zug() { return zug; }, set W(x) { W = x; },
      set(x) { deckN = x.deckN; turn = x.turn; knocker = x.knocker; left = x.left; passes = x.passes; zug = x.zug; many = x.many; if (x.seed) seed = x.seed | 0 || 1; over = false; hero = -1; why = 0; }, run() { for (let i = 0; i < 300 && !over; i++) step(); if (!over) finish(-1, 0); } };
  }
  const FAST = {pair: 0.22, pairDuo: 0.27, half: 0.25, twins: 1.5, care: 0.05, k0: 28.8, k1: 0, duo: -4.3};
  const FOUR = {pair: 0.19, pairDuo: 0.14, half: 0.25, twins: 2, care: 0.05, k0: 37, k1: 0, duo: -3};
  /** Wie wahrscheinlich überlebt jemand mit a Leben jemanden mit b, wenn jedes Mal einer von beiden gleich wahrscheinlich verliert? */
  const DUEL = []; for (let a = 0; a < 8; a++) { DUEL.push([]); for (let b = 0; b < 8; b++) DUEL[a].push(!a ? (b ? 0 : 0.5) : !b ? 1 : (DUEL[a - 1][b] + DUEL[a][b - 1]) / 2); }
  let fast = { key: '', w: null };
  /**
   * Profi: spielt jeden möglichen Zug in vielen gedachten Verteilungen bis zum Ende des Blatts. Es zählt, wen man danach vermutlich überlebt: Verliert
   * jemand mit seinem letzten Leben, ist das mehr wert als ein Leben bei jemandem mit dreien. Liefert { own, open } oder den Namen eines Knopfs.
   */
  function profi({ state, seat, legal, rng, game, ms }) {
    const { rules, swaps } = game.tools; const R = rules(state); const n = state.lives.length; const size = R.spielart === 41 ? 4 : 3; const code = (c) => kit.SUITS.indexOf(suit(c)) + 4 * kit.RANKS.indexOf(rank(c)); const until = performance.now() + ms;
    const patterns = []; const pickOf = []; const idx = Array.from({ length: size }, (_, i) => i); for (const x of swaps(state.hands[seat], state.table, R)) { const pat = x.own.flatMap((c, i) => [state.hands[seat].indexOf(c), state.table.indexOf(x.open[i])]); patterns.push(pat); pickOf.push(x); } if (!state.table.length || !idx.length) return null;
    const o = { n, size, full: R.spielart, trips: R.drilling, fire: R.feuer !== 'nie', all: R.alle, pass: R.schieben, late: R.klopfen === 'runde2', last: R.letzter !== 'keiner', again: R.nachtausch, stop: R.einunddreissig !== 'weiter', patterns }; const key = JSON.stringify([o, patterns]); if (fast.key !== key) fast = { key, w: makeWorld(o, size === 4 ? FOUR : FAST) }; const { w } = fast;
    const seats = state.lives.map((_, i) => i).filter((i) => state.lives[i] >= 0); const many = seats.length; const points = R.wertung === 'punkte'; const strokes = R.wertung === 'striche'; const lost = (l, k) => { const x = l - k; return Math.max(0, R.ohneschwimmen && x === 1 ? 0 : x); };
    /** Was ist das Ende dieses Blatts für mich wert? */
    const judge = () => {
      const v = w.hands.map((h, i) => (w.alive[i] ? w.value(h) : 99)); let low = 99; for (const i of seats) if (v[i] < low) low = v[i]; const fire = w.why === 2; const wrong = R.falsch && w.why === 0 && w.hero >= 0 && v[w.hero] === low; const cost = fire && R.feuer === 'zwei' ? 2 : 1;
      if (points) { let all = 0; let mine = 0; for (const i of seats) { const x = Math.min(o.full + 1, v[i]) * (wrong && i === w.hero ? -1 : 1); all += x; if (i === seat) mine = x; } return (mine - (all - mine) / (many - 1)) / 10; }
      const down = (i) => (fire ? v[i] <= o.full : w.why === 1 && R.einunddreissig === 'alle' ? v[i] < o.full : v[i] === low) ? (wrong && i === w.hero ? 2 : cost) : 0;
      if (strokes) { let sum = 0; for (const i of seats) sum += down(i) * (i === seat ? -1 : 1 / (many - 1)); return sum; }
      if (seats.every((i) => lost(state.lives[i] + 1, down(i)) <= 0)) return 0; const mine = lost(state.lives[seat] + 1, down(seat)); let sum = 0; for (const i of seats) if (i !== seat) sum += DUEL[Math.min(7, mine)][Math.min(7, lost(state.lives[i] + 1, down(i)))]; return sum;
    };
    const free = state.knocker === null; const has = (id) => legal.some((a) => a.id === id); let arms = []; const add = (what, act) => arms.push({ what, act, got: [] });
    if (has('fertig')) { add('fertig', () => { w.set({ ...now, zug: now.zug + 1, turn: w.next(seat) }); }); add('klopfen', () => w.knock(seat)); } else {
      patterns.forEach((pat, i) => add(pickOf[i], () => { w.trade(seat, pat); w.done(seat, true); })); if (has('schieben')) add('schieben', () => w.done(seat, false)); if (has('klopfen')) add('klopfen', () => w.knock(seat));
      if (has('alle')) add('alle', () => { w.takeAll(seat); if (R.alle === 'klopft' && free) { const v = w.value(w.hands[seat]); if (v >= o.full) w.done(seat, true); else w.knock(seat); } else w.done(seat, true); });
    }
    // Hin und her zu tauschen, um nicht schieben zu müssen, führt nirgendwohin: Nach vier Umläufen zählt nur noch ein Tausch, der das Blatt besser macht
    if (free && state.zug >= 4 * many) { const h = Uint8Array.from(state.hands[seat].map(code)); w.set({ deckN: 0, turn: seat, knocker: -1, left: 0, passes: 0, zug: state.zug, many }); const own = w.hope(h); const list = arms.filter((a) => (a.what === 'alle' ? w.hope(Uint8Array.from(state.table.map(code))) > own : typeof a.what === 'string') || a.what.hand && w.hope(Uint8Array.from(a.what.hand.map(code))) > own); if (list.length) arms = list; }
    let now = null; const mine = state.hands[seat].map(code); const open = state.table.map(code); const known = state.known.map((k) => k.map(code)); const pool = [...state.stock, ...state.hands.flatMap((h, i) => (i === seat ? [] : h.filter((c) => !state.known[i].includes(c))))].map(code); for (let i = 0; i < n; i++) w.alive[i] = state.lives[i] >= 0 ? 1 : 0;
    const guess = new Uint8Array(size); const hold = Array.from({ length: n }, () => new Uint8Array(size)); let count = 0; const total = pool.length; const draws = Math.min(5, state.zug / many);
    /** Fremde Blätter: Wer schon tauschen durfte, hat ein besseres Blatt als zufällige drei Karten. Zu den offen genommenen Karten passt meist, was er noch hat. Aus einigen Möglichkeiten gewinnt deshalb eher die mit guter Aussicht, wie sehr, ist nachgezählt. */
    const deal = () => {
      let at = 0; const pull = (k) => { const j = at + k + ((w.rand() * (total - at - k)) | 0); const t = pool[at + k]; pool[at + k] = pool[j]; pool[j] = t; };
      for (const i of seats) {
        if (i === seat) { hold[i].set(mine); continue; } const have = known[i].length; const need = size - have; const acted = Math.floor(draws + ((seat - i + n) % n) / n); let best = -1e9; const tries = need ? PROFI.guess : 1; const keep = [];
        for (let t = 0; t < tries; t++) { for (let k = 0; k < need; k++) pull(k); for (let k = 0; k < size; k++) guess[k] = k < have ? known[i][k] : pool[at + k - have]; const v = w.value(guess); if (v >= o.full && t < tries - 1) continue; const s = (acted ? w.hope(guess) * (need === 3 && acted < 2 ? 0.08 : PROFI.lean[need]) : 0) - Math.log(-Math.log(w.rand() + 1e-12) + 1e-12); if (s > best) { best = s; keep.length = 0; for (let k = 0; k < need; k++) keep.push(pool[at + k]); } }
        for (let k = 0; k < need; k++) { const j = pool.indexOf(keep[k], at + k); pool[j] = pool[at + k]; pool[at + k] = keep[k]; } for (let k = 0; k < size; k++) hold[i][k] = k < have ? known[i][k] : pool[at + k - have]; at += need;
      }
      for (let i = total - 1; i > at; i--) { const j = at + ((w.rand() * (i - at + 1)) | 0); const t = pool[i]; pool[i] = pool[j]; pool[j] = t; } return at;
    };
    const start = { deckN: 0, turn: seat, knocker: free ? -1 : state.knocker, left: state.last.length, passes: state.passes, zug: state.zug, many }; w.set({ ...start, seed: 1 + Math.floor(rng() * 2 ** 31) });
    w.hands[seat].set(mine); w.table.set(open); let base = arms[0]; if (has('fertig')) { if (w.value(w.hands[seat]) >= w.limit()) base = arms[1]; } else { const k = w.choice(seat); const what = k === -2 ? 'klopfen' : k > 900 ? 'alle' : k === -1 ? 'schieben' : pickOf[k]; base = arms.find((a) => a.what === what) || arms[0]; }
    const gap = (a, b) => { let m = 0; let q = 0; for (let k = 0; k < count; k++) { const d = a.got[k] - b.got[k]; m += d; q += d * d; } m /= count; return { m, se: Math.sqrt(Math.max(1e-9, q / count - m * m) / count) }; }; const best = () => arms.reduce((a, b) => (gap(b, a).m > 0 ? b : a));
    while (count < PROFI.most && arms.length > 1 && (count < PROFI.least || performance.now() < until)) {
      const at = deal(); const seed = 1 + Math.floor(rng() * 2 ** 31); for (const a of arms) { for (const i of seats) w.hands[i].set(hold[i]); w.table.set(open); for (let k = at; k < total; k++) w.deck[k - at] = pool[k]; now = { ...start, deckN: total - at, seed }; w.set(now); a.act(); w.run(); a.got.push(judge()); } count += 1;
      if (count >= 60 && count % 30 === 0) { const top = best(); arms = arms.filter((a) => { if (a === top) return true; const g = gap(top, a); return g.m < PROFI.cut * g.se; }); }
    }
    const top = arms.length > 1 ? best() : arms[0]; if (top !== base && arms.includes(base)) { const g = gap(top, base); if (g.m <= PROFI.margin * g.se) return base.what; } return top.what;
  }
  const BASIS = PROFI; const PROBE = (o, level) => { const p = o?.probe; PROFI = p ? { ...BASIS, ...(level > 4 ? p.b : p.a) } : BASIS; };

  let last = { key: '', what: null };
  return {
    top: 4,
    choose({ legal, seat, level, rng, sample, game, ms = 400, options: chosenRules }) {
      PROBE(chosenRules, level);
      const id = (x) => legal.find((a) => a.id === x)?.id;
      const state = sample();                                   // Offenes stimmt, Verdecktes ist gewürfelt
      const { strength, compare, swaps, rules, keepFrom } = game.tools;
      const R = rules(state); const value = (h) => game.tools.value(h, R); const full = R.spielart; const plain = full === 31;
      const hand = state.hands[seat];
      if (id('behalten')) return value(hand) >= (level === 1 ? keepFrom(state) - 3 : keepFrom(state)) ? 'behalten' : 'nehmen';

      const pro = level > 3; level = Math.min(3, level);
      const { table } = state; const free = state.knocker === null; const seats = state.lives.length;
      const others = state.lives.map((_, i) => i).filter((i) => i !== seat && state.lives[i] >= 0);
      const small = (state.deck?.ranks || []).includes('2');

      /** Aussicht: ein Paar in einer Farbe oder zwei Gleiche sind mehr wert als ihr Augenblickswert. */
      function hope(h) {
        let extra = 0;
        for (const s of kit.SUITS) { const same = h.filter((c) => suit(c) === s); if (same.length === 2 || (!plain && same.length === 3)) extra = Math.max(extra, kit.sum(same, worth) * (plain ? 0.32 : same.length === 3 ? 0.15 : 0.25)); }
        const twins = Math.max(...h.map((c) => h.filter((d) => rank(d) === rank(c)).length));
        return value(h) + extra + (!R.drilling ? 0 : plain ? (twins > 1 ? 1.5 : 0) : twins > 2 ? 4 : 0);
      }

      /* Was machen die anderen noch? Der beste Tausch eines Mitspielers: { v, hand, table }. */
      const best1 = (h, t) => {
        let best = { v: value(h), hand: h, table: t };
        if (R.alle !== 'verboten' && value(t) > best.v) best = { v: value(t), hand: t, table: h };
        for (const x of swaps(h, t, R)) { const v = value(x.hand); if (v > best.v) best = { v, hand: x.hand, table: x.table }; }
        return best;
      };

      // Mit vier Karten oder größerem Blatt wachsen die Blätter lange weiter: Wer schon öfter dran war, hat mehr als eine zufällige Hand.
      const turns = plain && !small && !R.mehrere ? 0 : Math.min(4, Math.floor(state.zug / (others.length + 1)));
      const grown = (s, o) => { let h = s.hands[o]; for (let k = 0; k < turns; k++) { const at = (o * 7 + k * h.length) % Math.max(1, s.stock.length - h.length); h = best1(h, s.stock.slice(at, at + h.length)).hand; } return h; };

      /**
       * Klopfen: Wie oft hätte ich das kleinste Blatt, wenn alle noch einmal gut tauschen? own und open sind
       * Hand und Tisch danach. Um Punkte zählt stattdessen, wie weit ich im Schnitt vorn läge (lead).
       */
      function risk(own, open, n) {
        const mine = value(own); let lost = 0; let lead = 0; const start = performance.now();
        for (let k = 0; k < n; k++) {
          if (k >= 12 && performance.now() - start > 70) { n = k; break; }   // vier Karten und viele Mitspieler: nach Uhr aufhören
          const s = k ? sample() : state; let t = open; const end = { [seat]: own };
          for (const o of others) { const h = grown(s, o); if (R.letzter === 'keiner') { end[o] = h; continue; } const b = best1(h, t); end[o] = b.hand; if (level === 3) t = b.table; }
          const key = strength(own, R); const diffs = others.map((o) => compare(strength(end[o], R), key));
          if (diffs.every((d) => d > 0)) lost += 1; else if (diffs.every((d) => d >= 0)) lost += 0.7;
          lead += mine - kit.sum(others, (o) => value(end[o])) / others.length;
        }
        return { lost: lost / n, lead: lead / n };
      }
      /** Lohnt es sich jetzt? Zieht sich das Blatt hin, wird sie mutiger. */
      function knocks(own, open) {
        const now = value(own); const rounds = state.zug / (others.length + 1); const late = turns || R.schieben === 'nie' ? Math.max(0, rounds - 5) : 0;
        if (level === 1) return now >= full - 8 && rng() < 0.5;
        if (plain && !small && now < 20 && !late && R.letzter === 'einer') return false;
        const r = risk(own, open, level === 3 ? 70 : 25);
        if (R.wertung === 'punkte') return r.lead > (level === 2 ? 1 : 3) - (R.falsch ? 0 : 0.5) - 2 * late;
        const brave = (level === 2 ? 0.75 : others.length === 1 ? 0.42 : 0.3) * (R.falsch ? 0.6 : 1);   // ausprobiert: wer vorsichtiger klopft, überlebt länger
        return r.lost < (brave + late / 2) / (others.length + 1);
      }

      if (pro) {                                                // einmal rechnen, dann Tipp für Tipp ausführen
        const key = [seat, state.blatt, state.zug, state.nach, hand.join(), table.join()].join('|'); if (last.key !== key) last = { key, what: profi({ state, seat, legal, rng, game, ms }) }; const { what } = last;
        if (typeof what === 'string') return id(what); const on = legal.filter((a) => a.selected); const cards = [...what.own, ...what.open]; const wrong = on.find((a) => a.card && !cards.includes(a.card)); if (wrong) return wrong.id;
        const mode = what.own.length > 1 && Object.keys(MORE).find((k) => MORE[k] === what.own.length); if (mode && !on.some((a) => a.id === mode)) return id(mode);
        const c = cards.find((x) => !on.some((a) => a.card === x)); return id(`${what.own.includes(c) ? 'hand' : 'tisch'}:${c}`);
      }
      /* Hausregel: Nach dem Tauschen darf man gleich klopfen. */
      if (id('fertig')) return knocks(hand, table) ? id('klopfen') : id('fertig');

      const judge = level === 1 || !free ? value : hope;
      const noise = () => (level === 1 ? rng() * 9 : 0);
      // Schon Ausgewähltes gilt: n Karten je Seite, meist eine (Hausregel „Auch zwei Karten“).
      const chosen = legal.filter((a) => a.selected && a.card).map((a) => a.card); const many = id('zwei') && legal.find((a) => a.selected && !a.card)?.id; const n = MORE[many] || 1;
      const options = swaps(hand, table, R).filter((x) => (chosen.length || many ? x.own.length === n && chosen.every((c) => x.own.includes(c) || x.open.includes(c)) : true));
      // Stufe 3 achtet darauf, was sie dem Nächsten hinlegt (geschätzt aus zufälligen Verteilungen seiner Hand).
      let after = seat; do after = (after + 1) % seats; while (state.lives[after] < 0);
      const guesses = level === 3 ? Array.from({ length: 10 }, (_, k) => (k ? sample() : state).hands[after]) : [];
      const gift = (t) => (guesses.length ? CARE * kit.sum(guesses, (h) => best1(h, t).v) / guesses.length : 0);
      const best = options.map((x) => ({ ...x, n: judge(x.hand) + noise() - gift(x.table) })).reduce((a, b) => (b.n > a.n ? b : a));
      /** Der nächste Tipp auf dem Weg zu diesem Tausch. */
      const step = (x) => { if (x.own.length > n) return Object.keys(MORE).find((k) => MORE[k] === x.own.length); const c = [...x.own, ...x.open].find((y) => !chosen.includes(y)); return id(`${x.own.includes(c) ? 'hand' : 'tisch'}:${c}`); };
      if (chosen.length || many) return step(best);

      const stay = judge(hand) + noise() - gift(table);
      const swapAll = id('alle') ? judge(table) + noise() - gift(hand) : -99;
      const wins = (h) => level > 1 && R.einunddreissig !== 'weiter' && value(h) >= full;   // 31 beendet das Blatt sofort, das geht vor
      if (wins(best.hand)) return step(best);
      if (id('alle') && wins(table)) return 'alle';
      if (id('klopfen') && knocks(hand, table)) return 'klopfen';
      if (R.alle === 'klopft' && free && id('alle')) {            // alle nehmen heißt hier klopfen: nur, wenn das neue Blatt gut genug ist
        if (value(table) >= full || (value(table) > value(hand) && knocks(table, hand))) return 'alle';
        return id('schieben') && best.n <= stay + (level === 3 ? 0.4 : 0) ? 'schieben' : forced();
      }
      if (id('schieben') && Math.max(best.n, swapAll) <= stay + (level === 3 ? 0.4 : 0)) return 'schieben';
      return swapAll > best.n ? id('alle') : forced();

      /** Der beste Tausch. Darf man nicht schieben und würde er schaden, klopft sie lieber, solange das nicht hoffnungslos ist. */
      function forced() {
        if (!id('schieben') && id('klopfen') && best.n < stay - 3 && value(hand) > full - 10 && level > 1) return 'klopfen';
        return step(best);
      }
    },
  };
};
