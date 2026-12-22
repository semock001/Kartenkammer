/*
 * KI für Hearts. Stufe 1 folgt groben Faustregeln und irrt sich oft. Stufe 2 und 3 suchen mit vielen
 * gedachten Verteilungen (Monte-Carlo-Baumsuche): Jede Runde mischt sie die unbekannten Karten neu, geht
 * den bisher besten Zügen nach und spielt den Rest nach Faustregeln zu Ende. Jeder im Baum denkt an
 * seinen eigenen Vorteil. Stufe 3 sucht länger und prüft außerdem, ob sich ein Durchmarsch lohnt.
 *
 * Karten sind Zahlen: Farbe × 13 + Höhe (Zwei 0 bis Ass 12), Farben C S H D. Eine Hand sind vier Bitmuster.
 */
export default (kit) => {
  const SUITS = 'CSHD'; const RANKS = '23456789TJQKA'; const C = 0; const S = 1; const H = 2; const D = 3; const Q = 10;
  const num = (id) => SUITS.indexOf(id[0]) * 13 + RANKS.indexOf(id[1]); const name = (c) => `${SUITS[(c / 13) | 0]}${RANKS[c % 13]}.0`;
  const count = (x) => { x -= (x >> 1) & 0x55555555; x = (x & 0x33333333) + ((x >> 2) & 0x33333333); return (((x + (x >> 4)) & 0x0f0f0f0f) * 0x01010101) >> 24; };
  const low = (x) => 31 - Math.clz32(x & -x); const high = (x) => 31 - Math.clz32(x); const below = (h) => (1 << h) - 1;
  const pain = (rules, s, h) => (s === H ? 1 : s !== S ? 0 : h === Q ? 13 : rules.maria ? (h === 11 ? 10 : h === 12 ? 7 : 0) : 0);

  /* ---------------------------------------------------------- Lage */
  function world(state, me, game) {
    const n = state.hands.length; const { rules } = state; const own = new Int32Array(4); for (const c of state.hands[me]) own[SUITS.indexOf(c[0])] |= 1 << RANKS.indexOf(c[1]);
    const seats = []; for (let i = 0; i < n; i++) if (i !== me) seats.push(i);
    const sure = seats.map((i) => state.hands[i].filter((c) => state.known[i][c] === me).map(num)); const pool = [[], [], [], []];
    seats.forEach((i, k) => { for (const c of state.hands[i]) if (!sure[k].includes(num(c))) pool[SUITS.indexOf(c[0])].push(RANKS.indexOf(c[1])); });
    const may = [0, 1, 2, 3].map((s) => seats.map((_, k) => k).filter((k) => !state.voids[seats[k]][SUITS[s]]));
    const got = state.won.map((w, i) => game.taken(state, i)); let best = -1; let holder = -1; let sum = 0; let jack = false; const led = state.trick.length ? SUITS.indexOf(state.trick[0].card[0]) : -1;
    for (const t of state.trick) { const s = SUITS.indexOf(t.card[0]); const h = RANKS.indexOf(t.card[1]); if (s === led && h > best) { best = h; holder = t.seat; } sum += pain(rules, s, h); if (t.card === game.JACK) jack = true; }
    const rest = game.total(rules) - got.reduce((a, x) => a + x, 0) - sum; const all = [0, 0, 0, 0]; for (const hand of state.hands) for (const c of hand) all[SUITS.indexOf(c[0])] |= 1 << RANKS.indexOf(c[1]);
    return { n, me, rules, own, seats, sure, need: seats.map((i, k) => state.hands[i].length - sure[k].length), pool, may, turn: state.turn, led, best, holder, sum, jack, got, rest, all, played: state.trick.length, count: state.count, broken: state.broken || rules.offen, queen: state.gone.includes(game.QUEEN) ? 0 : 1, jackAt: state.won.findIndex((w) => w.includes(game.JACK)), jackLeft: rules.karobube && state.hands.some((x) => x.includes(game.JACK)), size: state.hands.reduce((a, x) => a + x.length, 0) };
  }
  const fresh = (w) => ({ n: w.n, rules: w.rules, hand: new Int32Array(w.n * 4), all: new Int32Array(4), got: new Int32Array(w.n), val: new Float64Array(w.n), shooter: -1 });

  /** Eine denkbare Verteilung. Wer eine Farbe nicht bedient hat, bekommt keine Karte dieser Farbe. */
  function deal(w, rng, g) {
    const { hand } = g; hand.fill(0); for (let s = 0; s < 4; s++) { hand[w.me * 4 + s] = w.own[s]; g.all[s] = w.all[s]; }
    const left = w.need.slice(); w.sure.forEach((list, k) => { for (const c of list) hand[w.seats[k] * 4 + ((c / 13) | 0)] |= 1 << (c % 13); });
    const order = [0, 1, 2, 3].sort((a, b) => w.may[a].length - w.may[b].length);
    for (const s of order) {
      const cards = w.pool[s]; const who = w.may[s];
      for (let i = cards.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = cards[i]; cards[i] = cards[j]; cards[j] = t; }
      for (const h of cards) {
        let sum = 0; for (const k of who) sum += left[k]; let pick = -1;
        if (sum > 0) { let x = rng() * sum; for (const k of who) { if (!left[k]) continue; pick = k; x -= left[k]; if (x < 0) break; } } else pick = make(w, g, s, left);
        if (pick < 0) pick = left.findIndex((x) => x > 0); hand[w.seats[pick] * 4 + s] |= 1 << h; left[pick] -= 1;
      }
    }
    g.turn = w.turn; g.led = w.led; g.best = w.best; g.holder = w.holder; g.sum = w.sum; g.jack = w.jack; g.rest = w.rest; g.played = w.played; g.count = w.count; g.broken = w.broken; g.queen = w.queen; g.jackAt = w.jackAt; g.jackLeft = w.jackLeft; g.size = w.size; g.done = false;
    for (let i = 0; i < w.n; i++) g.got[i] = w.got[i];
  }
  /** Alle, die Farbe s haben dürfen, sind voll: Einer gibt eine andere Karte an jemanden ab, der noch Platz hat. */
  function make(w, g, s, left) {
    for (const k of w.may[s]) for (let j = 0; j < left.length; j++) {
      if (!left[j]) continue;
      for (let t = 0; t < 4; t++) { if (t === s || !w.may[t].includes(j)) continue; const from = w.seats[k] * 4 + t; let x = g.hand[from]; for (const c of w.sure[k]) if (((c / 13) | 0) === t) x &= ~(1 << (c % 13)); if (!x) continue; const h = low(x); g.hand[from] &= ~(1 << h); g.hand[w.seats[j] * 4 + t] |= 1 << h; left[j] -= 1; left[k] += 1; return k; }
    }
    return -1;
  }

  /* ---------------------------------------------------------- Regeln */
  const L = new Int32Array(4);
  function moves(g) {
    const b = g.turn * 4; const { hand } = g; for (let s = 0; s < 4; s++) L[s] = 0;
    if (g.led >= 0) {
      const same = hand[b + g.led]; if (same) { L[g.led] = same; return; }
      for (let s = 0; s < 4; s++) L[s] = hand[b + s];
      if (g.count === 0 && !g.rules.erster) { const bad = 1 << Q | (g.rules.maria ? 3 << 11 : 0); if (L[C] | L[D] | (L[S] & ~bad)) { L[H] = 0; L[S] &= ~bad; } }
      return;
    }
    for (let s = 0; s < 4; s++) L[s] = hand[b + s];
    if (!g.broken && (L[C] | L[S] | L[D])) L[H] = 0;
  }
  function finish(g) {
    g.done = true; const { n, rules, got, val } = g; const all = rules.maria ? 43 : 26; let moon = -1; for (let i = 0; i < n; i++) if (got[i] === all) moon = i;
    let sum = 0; for (let i = 0; i < n; i++) { let p = moon < 0 ? got[i] : rules.durchmarsch === 'selbst' ? (i === moon ? -all : 0) : i === moon ? 0 : all; if (rules.karobube && g.jackAt === i) p -= 10; val[i] = p; sum += p; }
    for (let i = 0; i < n; i++) val[i] = (0.4 * (sum - val[i]) / (n - 1) - val[i]) / all;      // vor allem selbst wenig, ein bisschen auch: die anderen viel
  }
  function play(g, s, h) {
    const p = g.turn; const bit = 1 << h; g.hand[p * 4 + s] &= ~bit; g.all[s] &= ~bit; g.size -= 1;
    if (g.led < 0) { g.led = s; g.best = h; g.holder = p; } else if (s === g.led && h > g.best) { g.best = h; g.holder = p; }
    const x = pain(g.rules, s, h); g.sum += x; g.rest -= x; if (s === S && h === Q) { g.queen = 0; if (g.rules.dame) g.broken = true; } if (s === H) g.broken = true; if (s === D && h === 9 && g.rules.karobube) g.jack = true;
    g.played += 1; if (g.played < g.n) { g.turn = (p + 1) % g.n; return; }
    const w = g.holder; g.got[w] += g.sum; if (g.jack) { g.jackAt = w; g.jackLeft = false; } g.sum = 0; g.jack = false; g.played = 0; g.led = -1; g.best = -1; g.turn = w; g.count += 1;
    if ((!g.rest && !g.jackLeft) || !g.size) finish(g);
  }

  /* ---------------------------------------------------------- Faustregeln */
  /** Hat bisher nur einer Strafpunkte, und zwar viele? Dann droht ein Durchmarsch. */
  function threat(g) { let who = -1; for (let i = 0; i < g.n; i++) if (g.got[i]) { if (who >= 0) return -1; who = i; } return who >= 0 && g.got[who] >= 9 ? who : -1; }

  function habit(g, rng) {
    moves(g); const p = g.turn; const b = p * 4; const { hand, all, led } = g; if (g.shooter === p) { const c = shoot(g); if (c >= 0) return c; }
    const last = g.played === g.n - 1; const danger = threat(g);
    if (led < 0) {
      let best = -1; let cost = 1e9;
      for (let s = 0; s < 4; s++) {
        if (!L[s]) continue; const others = all[s] & ~hand[b + s];
        for (let k = 0; k < 2; k++) {
          const h = k ? high(L[s]) : low(L[s]); if (k && (h === low(L[s]) || s === H || s === S || g.count > 4)) break;
          const up = count(others & ~below(h + 1)); const down = count(others & below(h)); const sum = up + down;
          const win = !sum ? 1 : !down ? 0 : !up ? 1 : Math.pow(down / sum, up > 2 ? 1.6 : 1);
          let harm = s === H ? g.n : sum < g.n ? 3.2 : sum < g.n * 2 ? 1.6 : 0.5;
          if (s === S && g.queen) harm = hand[b + S] & (1 << Q) ? 4 : h > Q ? 9 : 0.4;
          let v = win * harm - (k ? 0.13 * h : 0.05 * h) + (s === S && g.queen && h < Q && !(hand[b + S] >> Q) ? -0.8 : 0) + rng() * 0.7;
          if (s === S && h === Q) v += 8; if (danger === p) v = win * -3 - h * 0.05 + rng() * 0.5;
          if (v < cost) { cost = v; best = s * 13 + h; }
        }
      }
      return best;
    }
    if (hand[b + led]) {
      const x = L[led]; const under = x & below(g.best); const lady = led === S && x & (1 << Q);
      if (lady && g.best > Q) return S * 13 + Q;
      if (danger >= 0 && danger !== p && g.holder === danger && g.sum > 0 && g.sum < 5) { const over = x & ~below(g.best + 1); if (over) return led * 13 + high(over); }   // Durchmarsch verhindern
      if (g.rules.karobube && led === D && g.jack && g.sum < 4) return led * 13 + high(x);
      const free = last && !g.sum && !(led === D && g.jackLeft && !g.jack); const safe = lady ? x & ~(1 << Q) : x;
      if (free && safe && (g.count < 6 || !under)) return led * 13 + high(safe);
      if (under) { const y = lady ? under & ~(1 << Q) : under; if (y) return led * 13 + high(y); }
      if (!safe) return led * 13 + Q;
      if (last) return led * 13 + high(safe);
      if (led === S && g.queen && !lady) { const y = safe & below(Q); return led * 13 + (y ? high(y) : low(safe)); }
      if (g.count === 0 || (g.count === 1 && led !== H)) return led * 13 + high(safe);
      return led * 13 + low(safe);
    }
    // nicht bedienen: das Gefährlichste loswerden, aber einem Durchmarsch nichts schenken
    const keep = danger >= 0 && danger !== p && g.holder === danger; let best = -1; let most = -1e9;
    for (let s = 0; s < 4; s++) {
      let x = L[s]; const others = all[s] & ~hand[b + s];
      while (x) {
        const h = high(x); x &= ~(1 << h); const cost = pain(g.rules, s, h); const small = count(hand[b + s] & below(Math.min(h, 6)));
        let v = h * 0.5 - small * 0.9 + (others ? 0 : -4) + rng() * 0.6; if (s === S) v += h === Q ? 30 : h > Q && g.queen ? 14 : -3; if (s === H) v += 3.5; if (s === D && h === 9 && g.rules.karobube) v -= 9;
        if (keep && cost) v -= 25; if (v > most) { most = v; best = s * 13 + h; } if (s !== S && s !== H) break;
      }
    }
    return best;
  }
  /** Wer alles holen will, nimmt sichere Stiche mit und wirft Harmloses ab. */
  function shoot(g) {
    const p = g.turn; const b = p * 4; const { hand, all, led } = g; for (let i = 0; i < g.n; i++) if (i !== p && g.got[i]) return -1;
    if (led < 0) {
      let best = -1; let v = -1e9;
      for (let s = 0; s < 4; s++) { if (!L[s]) continue; const others = all[s] & ~hand[b + s]; const h = high(L[s]); const sure = !(others & ~below(h + 1)); const x = (sure ? 20 : 0) - count(others & ~below(h + 1)) * 3 + count(L[s]) + (s === H && sure ? 4 : 0); if (x > v) { v = x; best = s * 13 + h; } }
      return best;
    }
    const x = L[led]; if (hand[b + led]) { const over = x & ~below(g.best + 1); if (over) return led * 13 + (g.played === g.n - 1 ? low(over) : high(over)); return led * 13 + low(x); }
    let best = -1; let v = 1e9; for (let s = 0; s < 4; s++) { if (!L[s]) continue; const h = low(L[s]); const y = h + (pain(g.rules, s, h) ? 40 : 0) + count(L[s]); if (y < v) { v = y; best = s * 13 + h; } } return best;
  }

  /* ---------------------------------------------------------- Baumsuche */
  const SIZE = 40000; let kids; let seen; let won; let could; let used = 1;
  function reset() { if (!kids) { kids = new Int32Array(SIZE * 52); seen = new Int32Array(SIZE); won = new Float64Array(SIZE); could = new Int32Array(SIZE); } kids.fill(0, 0, used * 52); seen.fill(0, 0, used); won.fill(0, 0, used); could.fill(0, 0, used); used = 1; }

  /** Sucht und liefert { card, mean }: den meistbesuchten Zug und sein mittleres Ergebnis. */
  function search(w, rng, { rounds, ms, shooter = -1 }) {
    reset(); const g = fresh(w); g.shooter = shooter; const path = []; const actor = []; const stop = performance.now() + ms;
    for (let n = 0; n < rounds; n++) {
      if ((n & 31) === 31 && performance.now() > stop) break;
      deal(w, rng, g); path.length = 0; actor.length = 0; let node = 0; let grown = false;
      while (!g.done) {
        if (grown || used >= SIZE - 2) { const c = habit(g, rng); play(g, (c / 13) | 0, c % 13); continue; }
        moves(g); const p = g.turn; let best = -1; let score = -1e9; let kid = 0;
        for (let s = 0; s < 4; s++) for (let x = L[s]; x; x &= x - 1) {
          const c = s * 13 + low(x); const k = kids[node * 52 + c]; let v;
          if (!k) v = 50 + rng(); else { could[k] += 1; v = won[k] / seen[k] + 0.32 * Math.sqrt(Math.log(could[k] + 1) / seen[k]); }
          if (v > score) { score = v; best = c; kid = k; }
        }
        if (!kid) { kid = used++; kids[node * 52 + best] = kid; could[kid] = 1; grown = true; }
        path.push(kid); actor.push(p); node = kid; play(g, (best / 13) | 0, best % 13);
      }
      for (let i = 0; i < path.length; i++) { seen[path[i]] += 1; won[path[i]] += g.val[actor[i]]; }
    }
    let card = -1; let most = 0; for (let c = 0; c < 52; c++) { const k = kids[c]; if (k && seen[k] > most) { most = seen[k]; card = c; } }
    return { card, mean: card < 0 ? -9 : won[kids[card]] / seen[kids[card]] };
  }

  /* ---------------------------------------------------------- Weitergeben */
  /** Wie gern gäbe man jede Karte weg? Liste, die lästigsten zuerst. hand sind vier Bitmuster. */
  function burden(hand, at, rules) {
    const out = []; const spades = hand[at + S]; const guard = count(spades & below(Q));
    for (let s = 0; s < 4; s++) {
      const len = count(hand[at + s]); for (let x = hand[at + s]; x; x &= x - 1) {
        const h = low(x); let v;
        if (s === S) v = h === Q ? (guard >= 4 ? 2 : 14) : h > Q ? (guard >= 4 ? 3 : 10.5 + (h === 12 ? 0.5 : 0)) + (rules.maria ? 5 : 0) : -5;
        else if (s === H) v = h >= 8 ? 3.5 + (h - 7) * 1.3 : h * 0.45 - 1; else v = h * 0.62 + (len <= 2 ? 3.4 : len === 3 ? 1.4 : 0) - count(hand[at + s] & below(Math.min(h, 5))) * 0.9 - (s === C ? 0.6 : 0);
        if (rules.karobube && s === D && h >= 9) v -= 7; out.push({ c: s * 13 + h, v });
      }
    }
    return out.sort((a, b) => b.v - a.v);
  }
  const has = (hand, at, c) => hand[at + ((c / 13) | 0)] & (1 << (c % 13));

  /** Prüft mehrere Dreiergruppen in vielen gedachten Verteilungen, auch auf Durchmarsch. */
  function gift(state, seat, w, rng, ms) {
    const list = burden(w.own, 0, w.rules); const top = list.slice(0, 7).map((x) => x.c); const tries = [];
    for (let a = 0; a < 5; a++) for (let b = a + 1; b < 6; b++) for (let c = b + 1; c < 7; c++) tries.push({ cards: [top[a], top[b], top[c]], v: list[a].v + list[b].v + list[c].v, shooter: -1 });
    tries.sort((a, b) => b.v - a.v); tries.length = Math.min(tries.length, 12);
    let strong = 0; for (let s = 0; s < 4; s++) { let h = 12; while (h >= 0 && w.own[s] & (1 << h)) { strong += 1; h--; } } const lows = []; for (let s = 0; s < 4; s++) for (let x = w.own[s]; x; x &= x - 1) lows.push(s * 13 + low(x));
    if (strong >= 4) tries.push({ cards: lows.sort((a, b) => a % 13 - b % 13 + (((a / 13) | 0) === H ? -6 : 0) - (((b / 13) | 0) === H ? -6 : 0)).slice(0, 3), v: 0, shooter: seat });
    const g = fresh(w); const n = w.n; const step = state.weit; const sum = tries.map(() => 0); const stop = performance.now() + ms; let k = 0; const first = num(state.first);
    for (; k < 110 && (k < 40 || performance.now() < stop); k++) {
      const seed = Math.floor(rng() * 2 ** 31);
      tries.forEach((t, i) => {
        const dice = kit.makeRng(seed); deal(w, dice, g); const { hand } = g; const gifts = [];
        for (let p = 0; p < n; p++) gifts.push(p === seat ? t.cards : burden(hand, p * 4, w.rules).slice(0, 3).map((x) => x.c));
        for (let p = 0; p < n; p++) for (const c of gifts[p]) hand[p * 4 + ((c / 13) | 0)] &= ~(1 << (c % 13));
        for (let p = 0; p < n; p++) for (const c of gifts[p]) hand[((p + step) % n) * 4 + ((c / 13) | 0)] |= 1 << (c % 13);
        for (let p = 0; p < n; p++) if (has(hand, p * 4, first)) g.turn = p; g.shooter = t.shooter;
        play(g, C, first % 13); while (!g.done) { const c = habit(g, dice); play(g, (c / 13) | 0, c % 13); }
        sum[i] += g.val[seat];
      });
    }
    let best = 0; for (let i = 1; i < tries.length; i++) if (sum[i] > sum[best]) best = i; return tries[best].cards.map(name);
  }

  let memo = null;   // die einmal gewählten drei Karten, bis sie abgegeben sind
  return {
    choose({ seat, level = 2, rng, legal, sample, game }) {
      const state = sample(); const w = world(state, seat, game);
      if (state.phase === 'geben') {
        const key = `${seat}|${level}|${state.hands[seat].join()}`; const dice = kit.makeRng([...key].reduce((x, c) => (x * 31 + c.charCodeAt(0)) >>> 0, 7));   // jeder Tipp wird neu gefragt, auch von einem anderen Rechen-Thread: gleiche Lage, gleiche Wahl
        if (memo?.key !== key) memo = { key, want: level > 2 ? gift(state, seat, w, dice, 320) : burden(w.own, 0, w.rules).map((x) => ({ c: name(x.c), v: x.v + (level === 1 ? dice() * 9 : 0) })).sort((a, b) => b.v - a.v).slice(0, 3).map((x) => x.c) };
        const have = state.wahl[seat]; const { want } = memo; const wrong = have.find((c) => !want.includes(c)); if (wrong && (level > 2 || have.length === 3)) return `wahl:${wrong}`;
        const more = have.length < 3 && want.find((c) => !have.includes(c)); return more ? `wahl:${more}` : 'geben';
      }
      if (legal.length === 1) return legal[0].id; const id = (c) => `play:${name(c)}`;
      if (level === 1) { if (rng() < 0.22) return rng.pick(legal).id; const g = fresh(w); deal(w, rng, g); const x = id(habit(g, rng)); return legal.some((a) => a.id === x) ? x : legal[0].id; }
      if (level === 2) { const { card } = search(w, rng, { rounds: 160, ms: 110 }); return id(card); }
      let plan = search(w, rng, { rounds: 5000, ms: 230 }); const mine = w.got[seat]; const others = w.got.some((x, i) => x && i !== seat);
      let strong = 0; for (let s = 0; s < 4; s++) { const o = w.all[s] & ~w.own[s]; for (let x = w.own[s]; x; x &= x - 1) if (!(o & ~below(low(x) + 1))) strong += 1; }
      if (!others && (mine >= 4 || strong >= 3)) { const bold = search(w, rng, { rounds: 2500, ms: 110, shooter: seat }); if (bold.card >= 0 && bold.mean > plan.mean + 0.02) plan = bold; }
      return id(plan.card);
    },
  };
};
