/*
 * KI für Hearts. Stufe 1 folgt groben Faustregeln und irrt sich oft. Stufe 2 und 3 suchen mit vielen
 * gedachten Verteilungen (Monte-Carlo-Baumsuche): Jede Runde mischt sie die unbekannten Karten neu, geht
 * den bisher besten Zügen nach und spielt den Rest nach Faustregeln zu Ende. Jeder im Baum denkt an
 * seinen eigenen Vorteil, in Partnerschaft an den seiner Seite. Stufe 3 sucht länger und prüft außerdem,
 * ob sich ein Durchmarsch lohnt.
 *
 * Karten sind Zahlen: Farbe × 26 + Höhe × 2 + Exemplar (Höhe: Zwei 0 bis Ass 12), Farben C S H D.
 * Eine Hand sind vier Bitmuster mit zwei Bits je Höhe, weil am großen Tisch jede Karte doppelt da ist.
 */
export default (kit) => {
  const SUITS = 'CSHD'; const RANKS = '23456789TJQKA'; const C = 0; const S = 1; const H = 2; const D = 3;
  const num = (id) => SUITS.indexOf(id[0]) * 26 + RANKS.indexOf(id[1]) * 2 + Number(id[3] || 0); const name = (c) => `${SUITS[(c / 26) | 0]}${RANKS[(c % 26) >> 1]}.${c & 1}`;
  const count = (x) => { x -= (x >> 1) & 0x55555555; x = (x & 0x33333333) + ((x >> 2) & 0x33333333); return (((x + (x >> 4)) & 0x0f0f0f0f) * 0x01010101) >> 24; };
  const low = (x) => 31 - Math.clz32(x & -x); const high = (x) => 31 - Math.clz32(x);
  /** Alle Karten einer Farbe unter der Höhe h. */
  const below = (h) => (1 << (2 * h)) - 1;
  const HOW = { aufheben: 0, erste: 1, zweite: 2 };

  /* ---------------------------------------------------------- Lage */
  function world(state, me, game) {
    const n = state.hands.length; const { rules } = state; const own = new Int32Array(4); for (const c of state.hands[me]) own[SUITS.indexOf(c[0])] |= 1 << (num(c) % 26);
    const cost = new Int16Array(104); const gain = new Int16Array(104); const mult = new Uint8Array(104).fill(1); const up = new Int32Array(4); const bad = new Int32Array(4); const shown = state.doppelt || []; const prize = game.bonus(rules);
    for (let c = 0; c < 104; c++) {
      if (c & 1 && !(state.decks > 1)) continue; const id = name(c); const s = (c / 26) | 0; cost[c] = game.worth(state, id); if (cost[c]) bad[s] |= 1 << (c % 26); const twice = shown.includes(id);
      if (id.slice(0, 2) === prize) gain[c] = twice ? 20 : 10; if (rules.kreuzzehn && id.slice(0, 2) === 'CT') mult[c] = twice ? 4 : 2; if (twice) up[s] |= 1 << (c % 26);
    }
    const black = game.black(rules); const lady = black ? RANKS.indexOf(black[1]) : -1; const mask = black ? 3 << (2 * lady) : 0;
    const spare = state.rest || []; const seats = []; for (let i = 0; i < n; i++) if (i !== me) seats.push(i); if (spare.length) seats.push(n);   // Sitz n ist der verdeckte Rest vom Geben
    const held = (i) => (i === n ? spare : state.hands[i]); const sure = seats.map((i) => (i === n ? [] : state.hands[i].filter((c) => state.known[i][c] === me || shown.includes(c)).map(num))); const pool = [[], [], [], []]; const first = state.first ? num(state.first) : -1; const dark = [];
    seats.forEach((i, k) => { for (const id of held(i)) { const c = num(id); if (sure[k].includes(c)) continue; if (c >= 26 && c < 52 && mask & (1 << (c % 26)) && state.ohne?.some(Boolean)) dark.push(c % 26); else pool[(c / 26) | 0].push(c % 26); } });
    const may = [0, 1, 2, 3].map((s) => seats.map((_, k) => k).filter((k) => seats[k] === n || !state.voids[seats[k]][SUITS[s]])); const mayDark = may[S].filter((k) => !state.ohne?.[seats[k]]);
    const got = state.won.map((_, i) => game.taken(state, i)); const less = new Int32Array(n); const fac = new Int32Array(n).fill(1); state.won.forEach((list, i) => { for (const id of list) { less[i] += gain[num(id)]; fac[i] *= mult[num(id)]; } });
    const pile = [...state.trick.map((t) => t.card), ...(state.liegt || [])].map(num); const all = [0, 0, 0, 0]; for (let i = 0; i <= n; i++) for (const id of i === n ? spare : state.hands[i]) all[SUITS.indexOf(id[0])] |= 1 << (num(id) % 26);
    const total = game.total(state) || 1; const sum = pile.reduce((a, c) => a + cost[c], 0); const out = [...state.hands.flat(), ...spare].map(num); const alone = got.map((_, i) => i); const side = state.teams && rules.partner === 'gemeinsam' ? state.teams : alone; const team = state.teams || alone;
    const w = {
      n, me, rules, own, cost, gain, mult, up, bad, mask, lady, total, unit: total / 26, seats, sure, pool, dark, may, mayDark, pairs: !!state.teams, need: seats.map((i, k) => held(i).length - sure[k].length), got, less, fac, tricks: state.tricks, all, side, team, first, how: state.decks > 1 ? HOW[rules.gleich] ?? 0 : 1, double: state.decks > 1,
      nomoon: rules.durchmarsch === 'nie', self: rules.durchmarsch === 'selbst' || rules.durchmarsch === 'wahl', sonne: !!rules.sonne && rules.durchmarsch !== 'nie', dameweg: !!rules.dameweg && !!black, limits: !!rules.dameweg || shown.length > 0,
      turn: state.turn, trick: state.trick.map((t) => [t.seat, num(t.card)]), sum, gained: pile.reduce((a, c) => a + gain[c], 0), pileFac: pile.reduce((a, c) => a * mult[c], 1), rest: total - got.reduce((a, x) => a + x, 0) - sum, extra: out.filter((c) => gain[c] || mult[c] > 1).length + pile.filter((c) => gain[c] || mult[c] > 1).length,
      count: state.count, broken: state.broken || rules.offen, queens: out.filter((c) => c >= 26 && c < 52 && mask & (1 << (c % 26))).length, jacks: out.filter((c) => gain[c]).length, leds: [0, 1, 2, 3].reduce((x, s) => x | (state.led?.[SUITS[s]] ? 1 << s : 0), 0), size: state.hands.reduce((a, x) => a + x.length, 0),
    };
    return w;
  }
  const fresh = (w) => ({ w, n: w.n, rules: w.rules, hand: new Int32Array((w.n + 1) * 4), all: new Int32Array(4), got: new Int32Array(w.n), less: new Int32Array(w.n), fac: new Int32Array(w.n), tricks: new Int32Array(w.n), val: new Float64Array(w.n), who: new Int8Array(13), shooter: -1 });

  /** Eine denkbare Verteilung. Wer eine Farbe nicht bedient hat, bekommt keine Karte dieser Farbe. */
  function deal(w, rng, g) {
    const { hand } = g; hand.fill(0); for (let s = 0; s < 4; s++) { hand[w.me * 4 + s] = w.own[s]; g.all[s] = w.all[s]; }
    const left = w.need.slice(); w.sure.forEach((list, k) => { for (const c of list) hand[w.seats[k] * 4 + ((c / 26) | 0)] |= 1 << (c % 26); }); const spare = w.seats.indexOf(w.n);
    const choose = (who) => { let sum = 0; for (const k of who) sum += left[k]; if (!sum) return -1; let pick = -1; let x = rng() * sum; for (const k of who) { if (!left[k]) continue; pick = k; x -= left[k]; if (x < 0) break; } return pick; };
    for (const b of w.dark) { let pick = choose(w.mayDark); if (pick < 0) pick = choose(w.may[S]); if (pick < 0) pick = left.findIndex((x) => x > 0); hand[w.seats[pick] * 4 + S] |= 1 << b; left[pick] -= 1; }
    const order = [0, 1, 2, 3].sort((a, b) => w.may[a].length - w.may[b].length);
    for (const s of order) {
      const cards = w.pool[s]; const who = w.may[s];
      for (let i = cards.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = cards[i]; cards[i] = cards[j]; cards[j] = t; }
      for (const b of cards) {
        let pick = choose(spare >= 0 && s * 26 + b === w.first ? who.filter((k) => k !== spare) : who);
        if (pick < 0) pick = make(w, g, s, left); if (pick < 0) pick = left.findIndex((x) => x > 0); hand[w.seats[pick] * 4 + s] |= 1 << b; left[pick] -= 1;
      }
    }
    g.sum = w.sum; g.gained = w.gained; g.pileFac = w.pileFac; g.rest = w.rest; g.extra = w.extra; g.count = w.count; g.broken = w.broken; g.queens = w.queens; g.jacks = w.jacks; g.leds = w.leds; g.size = w.size; g.done = false; g.spare = spare >= 0;
    g.led = -1; g.best = -1; g.holder = -1; g.one = 0; g.played = 0; g.turn = w.turn; g.lead = w.turn;
    for (const [seat, c] of w.trick) { if (g.led < 0) { g.led = (c / 26) | 0; g.lead = seat; } rank(g, seat, c); g.played += 1; }
    for (let i = 0; i < w.n; i++) { g.got[i] = w.got[i]; g.less[i] = w.less[i]; g.fac[i] = w.fac[i]; g.tricks[i] = w.tricks[i]; }
  }
  /** Alle, die Farbe s haben dürfen, sind voll: Einer gibt eine andere Karte an jemanden ab, der noch Platz hat. */
  function make(w, g, s, left) {
    for (const k of w.may[s]) for (let j = 0; j < left.length; j++) {
      if (!left[j]) continue;
      for (let t = 0; t < 4; t++) { if (t === s || !w.may[t].includes(j)) continue; const from = w.seats[k] * 4 + t; let x = g.hand[from]; for (const c of w.sure[k]) if (((c / 26) | 0) === t) x &= ~(1 << (c % 26)); if (t === S) x &= ~w.mask; if (!x) continue; const b = low(x); g.hand[from] &= ~(1 << b); g.hand[w.seats[j] * 4 + t] |= 1 << b; left[j] -= 1; left[k] += 1; return k; }
    }
    return -1;
  }

  /* ---------------------------------------------------------- Regeln */
  const L = new Int32Array(4);
  function moves(g) {
    const { hand, w } = g; const b = g.turn * 4; const { bad } = w;
    if (g.led >= 0) {
      let same = hand[b + g.led];
      if (same) {
        L[0] = L[1] = L[2] = L[3] = 0;
        if (w.limits) { if (w.up[g.led] && !(g.leds & (1 << g.led))) same = same & ~w.up[g.led] || same; if (w.dameweg && g.led === S && same & w.mask && g.best > w.lady) same &= w.mask; }
        L[g.led] = same; return;
      }
      for (let s = 0; s < 4; s++) L[s] = hand[b + s];
      if (g.count === 0 && !g.rules.erster) clean(bad);
      if (w.dameweg && L[S] & w.mask) { L[S] &= w.mask; L[C] = L[H] = L[D] = 0; }
      return;
    }
    for (let s = 0; s < 4; s++) L[s] = hand[b + s];
    if (g.count === 0 && !g.rules.erster) clean(bad);
    if (!g.broken && (L[C] | L[S] | L[D])) L[H] = 0;
    if (w.limits) for (let s = 0; s < 4; s++) if (L[s] & w.up[s] && !(g.leds & (1 << s)) && hand[b + s] & ~w.up[s]) { const rest = L[s] & ~w.up[s]; if (rest || (s !== C && L[C]) || (s !== S && L[S]) || (s !== D && L[D]) || (s !== H && L[H])) L[s] = rest; }
  }
  function clean(bad) { if ((L[C] & ~bad[C]) | (L[S] & ~bad[S]) | (L[H] & ~bad[H]) | (L[D] & ~bad[D])) for (let s = 0; s < 4; s++) L[s] &= ~bad[s]; }

  /** Ordnet eine Karte in den laufenden Stich ein: Wer gewinnt gerade? */
  function rank(g, p, c) {
    if (((c / 26) | 0) !== g.led) return; const h = (c % 26) >> 1; const r = 1 << h;
    if (!(g.one & r)) { g.one |= r; g.who[h] = p; if (h > g.best) { g.best = h; g.holder = p; } return; }
    if (g.w.how === 0) { g.one &= ~r; if (h === g.best) { g.best = g.one ? high(g.one) : -1; g.holder = g.one ? g.who[g.best] : -1; } } else if (g.w.how === 2) { g.who[h] = p; if (h === g.best) g.holder = p; }
  }
  /** Hat eine Seite alles? Liefert einen Sitz davon oder -1. */
  function moonOf(g) { const { w, got } = g; if (w.nomoon) return -1; for (let i = 0; i < g.n; i++) if (got[i]) { let x = 0; for (let k = 0; k < g.n; k++) if (w.side[k] === w.side[i]) x += got[k]; return x === w.total ? i : -1; } return -1; }
  const swept = (g, moon) => { for (let i = 0; i < g.n; i++) if (g.tricks[i] && g.w.side[i] !== g.w.side[moon]) return false; return true; };
  const P = new Float64Array(8);
  function finish(g) {
    g.done = true; const { n, w, got, val } = g; const all = w.total; const moon = moonOf(g);
    if (moon < 0) for (let i = 0; i < n; i++) P[i] = (got[i] - g.less[i]) * g.fac[i];
    else {
      let f = 1; for (let i = 0; i < n; i++) if (w.side[i] === w.side[moon]) f = Math.max(f, g.fac[i]); const prize = all * f * (w.sonne && swept(g, moon) ? 2 : 1); let seen = 0;
      for (let i = 0; i < n; i++) { P[i] = -g.less[i] * g.fac[i]; if (w.self) { if (i === moon) P[i] -= prize; } else if (w.team[i] !== w.team[moon] && !(seen & (1 << w.team[i]))) { seen |= 1 << w.team[i]; P[i] += prize; } }
    }
    let sum = 0; for (let i = 0; i < n; i++) sum += P[i];
    if (!w.pairs) { for (let i = 0; i < n; i++) val[i] = (0.4 * (sum - P[i]) / (n - 1) - P[i]) / all; return; }      // vor allem selbst wenig, ein bisschen auch: die anderen viel
    const sides = Math.max(...w.team) + 1; for (let i = 0; i < n; i++) { let own = 0; for (let k = 0; k < n; k++) if (w.team[k] === w.team[i]) own += P[k]; val[i] = (0.4 * (sum - own) / Math.max(1, sides - 1) - own) / all; }
  }
  function play(g, c) {
    const { w } = g; const p = g.turn; const s = (c / 26) | 0; const bit = 1 << (c % 26); g.hand[p * 4 + s] &= ~bit; g.all[s] &= ~bit; g.size -= 1;
    if (g.led < 0) { g.led = s; g.lead = p; g.one = 0; g.best = -1; }
    rank(g, p, c);
    const x = w.cost[c]; g.sum += x; g.rest -= x; if (w.gain[c]) { g.gained += w.gain[c]; g.jacks -= 1; } g.pileFac *= w.mult[c]; if (s === S && bit & w.mask) { g.queens -= 1; if (g.rules.dame) g.broken = true; } if (s === H) g.broken = true;
    g.played += 1; if (g.played < g.n) { g.turn = (p + 1) % g.n; return; }
    let at = g.holder; if (g.best < 0) at = g.size ? -1 : g.lead; g.leds |= 1 << g.led; g.played = 0; g.led = -1; g.best = -1; g.count += 1;
    if (at < 0) { g.turn = g.lead; return; }                       // alles aufgehoben, der Stich bleibt liegen
    if (g.spare) { g.spare = false; const q = g.n * 4; for (let t = 0; t < 4; t++) for (let y = g.hand[q + t]; y; y &= y - 1) { const k = t * 26 + low(y); g.sum += w.cost[k]; g.rest -= w.cost[k]; g.gained += w.gain[k]; if (w.gain[k]) g.jacks -= 1; g.pileFac *= w.mult[k]; if (t === S && w.mask & (1 << (k % 26))) g.queens -= 1; g.all[t] &= ~(1 << (k % 26)); } for (let t = 0; t < 4; t++) g.hand[q + t] = 0; }
    g.got[at] += g.sum; g.tricks[at] += 1; if (g.gained) { g.less[at] += g.gained; g.gained = 0; } if (g.pileFac > 1) { g.fac[at] *= g.pileFac; g.pileFac = 1; } g.sum = 0; g.turn = at;
    if (!g.size || (!g.rest && !left(g) && !(w.sonne && moonOf(g) >= 0 && swept(g, moonOf(g))))) finish(g);
  }
  /** Ist noch eine Karte im Spiel, die am Ende etwas ändert (Karo-Bube, Kreuz-Zehn)? */
  function left(g) { if (!g.w.extra) return false; if (g.jacks) return true; if (!g.rules.kreuzzehn) return false; return !!(g.all[C] & (3 << 16)); }

  /* ---------------------------------------------------------- Faustregeln */
  /** Hat bisher nur eine Seite Strafpunkte, und zwar viele? Dann droht ein Durchmarsch. */
  function threat(g) { const { w, got } = g; if (w.nomoon) return -1; let who = -1; let sum = 0; for (let i = 0; i < g.n; i++) if (got[i]) { if (who >= 0 && w.side[i] !== who) return -1; who = w.side[i]; sum += got[i]; } return who >= 0 && sum >= 9 * w.unit ? who : -1; }

  function habit(g, rng) {
    moves(g); const p = g.turn; const b = p * 4; const { hand, all, led, w } = g; const { mask, lady, unit } = w; if (g.shooter === p) { const c = shoot(g); if (c >= 0) return c; }
    const last = g.played === g.n - 1; const danger = threat(g); const queen = g.queens > 0; const mine = w.side[p];
    if (led < 0) {
      let best = -1; let cost = 1e9;
      for (let s = 0; s < 4; s++) {
        if (!L[s]) continue; const others = all[s] & ~hand[b + s];
        for (let k = 0; k < 2; k++) {
          const c = k ? high(L[s]) : low(L[s]); const h = c >> 1; if (k && (h === low(L[s]) >> 1 || s === H || s === S || g.count > 4)) break;
          const up = count(others & ~below(h + 1)); const down = count(others & below(h)); const sum = up + down;
          const win = !sum ? 1 : !down ? 0 : !up ? 1 : Math.pow(down / sum, up > 2 ? 1.6 : 1);
          let harm = s === H ? g.n : sum < g.n ? 3.2 : sum < g.n * 2 ? 1.6 : 0.5;
          if (s === S && queen) harm = hand[b + S] & mask ? 4 : h > lady ? 9 : 0.4;
          let v = win * harm - (k ? 0.13 * h : 0.05 * h) + (s === S && queen && h < lady && !(hand[b + S] & ~below(lady)) ? -0.8 : 0) + rng() * 0.7;
          if (s === S && h === lady) v += 8; else if (s !== H && w.cost[s * 26 + c]) v += win * w.cost[s * 26 + c] / unit; if (danger === mine) v = win * -3 - h * 0.05 + rng() * 0.5;
          if (v < cost) { cost = v; best = s * 26 + c; }
        }
      }
      return best;
    }
    if (hand[b + led]) {
      const x = L[led]; const under = g.best < 0 ? 0 : x & below(g.best + (w.double && w.how < 2 ? 1 : 0)); const own = led === S && x & mask;   // eine gleiche Karte nimmt den Stich nicht
      if (own && g.best > lady) return S * 26 + low(own);
      if (danger >= 0 && danger !== mine && g.holder >= 0 && w.side[g.holder] === danger && g.sum > 0 && g.sum < 5 * unit) { const over = x & ~below(g.best + 1); if (over) return led * 26 + high(over); }   // Durchmarsch verhindern
      if (g.gained && led === D && g.sum < 4 * unit) return led * 26 + high(x);
      const free = last && !g.sum && g.pileFac === 1 && !g.spare && !(led === D && g.jacks && !g.gained); const safe = own ? x & ~mask : x;
      if (free && safe && (g.count < 6 || !under)) return led * 26 + high(safe);
      if (under) { const y = own ? under & ~mask : under; if (y) return led * 26 + high(y); }
      if (!safe) return led * 26 + low(x);
      if (last) return led * 26 + high(safe);
      if (led === S && queen && !own) { const y = safe & below(lady); return led * 26 + (y ? high(y) : low(safe)); }
      if ((g.count === 0 && !g.spare) || (g.count === 1 && led !== H)) return led * 26 + high(safe);
      return led * 26 + low(safe);
    }
    // nicht bedienen: das Gefährlichste loswerden, aber einem Durchmarsch nichts schenken
    const keep = danger >= 0 && danger !== mine && g.holder >= 0 && w.side[g.holder] === danger; const mate = w.pairs && g.holder >= 0 && w.team[g.holder] === w.team[p]; let best = -1; let most = -1e9;
    for (let s = 0; s < 4; s++) {
      let x = L[s]; const others = all[s] & ~hand[b + s];
      while (x) {
        const c = high(x); const h = c >> 1; x &= ~(1 << c); const cost = w.cost[s * 26 + c]; const small = count(hand[b + s] & below(Math.min(h, 6)));
        let v = h * 0.5 - small * 0.9 + (others ? 0 : -4) + rng() * 0.6; if (s === S && mask) v += h === lady ? 30 : h > lady && queen ? 14 : -3; if (cost && !(s === S && h === lady)) v += 2.5 + cost / unit; if (w.gain[s * 26 + c]) v -= 9; if (w.mult[s * 26 + c] > 1) v += 7;
        if (keep && cost) v -= 25; if (mate && cost) v -= 14; if (v > most) { most = v; best = s * 26 + c; } if (s === D || (s === C && !(g.rules.kreuzzehn && x & (3 << 16)))) break;
      }
    }
    return best;
  }
  /** Wer alles holen will, nimmt sichere Stiche mit und wirft Harmloses ab. */
  function shoot(g) {
    const { w } = g; const p = g.turn; const b = p * 4; const { hand, all, led } = g; for (let i = 0; i < g.n; i++) if (w.side[i] !== w.side[p] && g.got[i]) return -1;
    if (led < 0) {
      let best = -1; let v = -1e9;
      for (let s = 0; s < 4; s++) { if (!L[s]) continue; const others = all[s] & ~hand[b + s]; const c = high(L[s]); const over = count(others & ~below((c >> 1) + 1)); const x = (over ? 0 : 20) - over * 3 + count(L[s]) + (s === H && !over ? 4 : 0); if (x > v) { v = x; best = s * 26 + c; } }
      return best;
    }
    const x = L[led]; if (hand[b + led]) { const over = x & ~below(g.best + 1); if (over) return led * 26 + (g.played === g.n - 1 ? low(over) : high(over)); return led * 26 + low(x); }
    let best = -1; let v = 1e9; for (let s = 0; s < 4; s++) { if (!L[s]) continue; const c = low(L[s]); const y = (c >> 1) + (w.cost[s * 26 + c] ? 40 : 0) + count(L[s]); if (y < v) { v = y; best = s * 26 + c; } } return best;
  }

  /* ---------------------------------------------------------- Baumsuche */
  const SIZE = 40000; let kids; let seen; let won; let could; let used = 1;
  function reset() { if (!kids) { kids = new Int32Array(SIZE * 52); seen = new Int32Array(SIZE); won = new Float64Array(SIZE); could = new Int32Array(SIZE); } kids.fill(0, 0, used * 52); seen.fill(0, 0, used); won.fill(0, 0, used); could.fill(0, 0, used); used = 1; }

  /** Sucht und liefert { face, mean }: das meistbesuchte Blatt (Farbe × 13 + Höhe) und sein mittleres Ergebnis. Zwei gleiche Karten sind derselbe Zug. */
  function search(w, rng, { rounds, ms, shooter = -1 }) {
    reset(); const g = fresh(w); g.shooter = shooter; const path = []; const actor = []; const stop = performance.now() + ms;
    for (let n = 0; n < rounds; n++) {
      if ((n & 31) === 31 && performance.now() > stop) break;
      deal(w, rng, g); path.length = 0; actor.length = 0; let node = 0; let grown = false;
      while (!g.done) {
        if (grown || used >= SIZE - 2) { play(g, habit(g, rng)); continue; }
        moves(g); const p = g.turn; let best = -1; let score = -1e9; let kid = 0;
        for (let s = 0; s < 4; s++) for (let x = L[s]; x; x &= x - 1) {
          const c = low(x); if (c & 1 && L[s] & (1 << (c - 1))) continue; const k = kids[node * 52 + s * 13 + (c >> 1)]; let v;
          if (!k) v = 50 + rng(); else { could[k] += 1; v = won[k] / seen[k] + 0.32 * Math.sqrt(Math.log(could[k] + 1) / seen[k]); }
          if (v > score) { score = v; best = s * 26 + c; kid = k; }
        }
        if (!kid) { kid = used++; kids[node * 52 + ((best / 26) | 0) * 13 + ((best % 26) >> 1)] = kid; could[kid] = 1; grown = true; }
        path.push(kid); actor.push(p); node = kid; play(g, best);
      }
      for (let i = 0; i < path.length; i++) { seen[path[i]] += 1; won[path[i]] += g.val[actor[i]]; }
    }
    let face = -1; let most = 0; for (let c = 0; c < 52; c++) { const k = kids[c]; if (k && seen[k] > most) { most = seen[k]; face = c; } }
    return { face, mean: face < 0 ? -9 : won[kids[face]] / seen[kids[face]] };
  }

  /* ---------------------------------------------------------- Weitergeben */
  /** Wie gern gäbe man jede Karte weg? Liste, die lästigsten zuerst. hand sind vier Bitmuster. */
  function burden(hand, at, w) {
    const out = []; const { lady, mask, unit } = w; const spades = hand[at + S]; const guard = mask ? count(spades & below(lady)) : 0;
    for (let s = 0; s < 4; s++) {
      const len = count(hand[at + s]); for (let x = hand[at + s]; x; x &= x - 1) {
        const c = low(x); const h = c >> 1; const cost = w.cost[s * 26 + c]; let v;
        if (s === S && mask) v = h === lady ? (guard >= 4 ? 2 : 14) : h > lady ? (guard >= 4 ? 3 : 10.5 + (h === 12 ? 0.5 : 0)) + (cost ? 5 : 0) : -5;
        else if (s === H) v = (h >= 8 ? 3.5 + (h - 7) * 1.3 : h * 0.45 - 1) + (cost / unit > 6 ? 5 : 0); else v = h * 0.62 + (len <= 2 ? 3.4 : len === 3 ? 1.4 : 0) - count(hand[at + s] & below(Math.min(h, 5))) * 0.9 - (s === C ? 0.6 : 0) + (cost ? 5 : 0);
        if (g10(w, s, h)) v -= 7; if (w.mult[s * 26 + c] > 1) v += 5; out.push({ c: s * 26 + c, v });
      }
    }
    return out.sort((a, b) => b.v - a.v);
  }
  /** Hohes Karo behalten, wenn der Karo-Bube Punkte bringt. */
  const g10 = (w, s, h) => s === D && !!w.rules.karobube && h >= (w.rules.karobube === 'zehn' ? 8 : 9);
  const has = (hand, at, c) => hand[at + ((c / 26) | 0)] & (1 << (c % 26));

  /** Spielt eine gedachte Verteilung nach Faustregeln zu Ende. Beginnt mit der festen ersten Karte oder links vom Geber. */
  function rollout(g, state, dice) {
    const { w, hand } = g; g.turn = state.lead ?? 0; if (w.first >= 0) for (let p = 0; p < w.n; p++) if (has(hand, p * 4, w.first)) g.turn = p;
    if (w.first >= 0) play(g, w.first); while (!g.done) play(g, habit(g, dice));
  }

  /** Prüft mehrere Gruppen von Karten in vielen gedachten Verteilungen, auch auf Durchmarsch. */
  function gift(state, seat, w, rng, ms, game) {
    const size = state.zahl || 3; const list = burden(w.own, 0, w); const tries = []; const pick = (from, need, cards, v) => { if (!need) { tries.push({ cards, v, shooter: -1 }); return; } for (let i = from; i <= Math.min(list.length, size + 4) - need; i++) pick(i + 1, need - 1, [...cards, list[i].c], v + list[i].v); };
    pick(0, size, [], 0); tries.sort((a, b) => b.v - a.v); tries.length = Math.min(tries.length, 12);
    if (state.teams) { const kind = list.filter((x) => !w.cost[x.c] && w.mult[x.c] === 1).slice(0, size); if (kind.length === size) tries.push({ cards: kind.map((x) => x.c), v: 0, shooter: -1 }); }   // geht es an den Partner, dann lieber etwas Harmloses
    let strong = 0; for (let s = 0; s < 4; s++) { let x = w.own[s]; for (let h = 12; h >= 0 && x & (3 << (2 * h)); h--) strong += 1; } const lows = []; for (let s = 0; s < 4; s++) for (let x = w.own[s]; x; x &= x - 1) lows.push(s * 26 + low(x));
    const order = (c) => ((c % 26) >> 1) + (((c / 26) | 0) === H ? -6 : 0); if (strong >= 4 && !w.nomoon) tries.push({ cards: lows.sort((a, b) => order(a) - order(b)).slice(0, size), v: 0, shooter: seat });
    const g = fresh(w); const { n } = w; const sum = tries.map(() => 0); const stop = performance.now() + ms; let k = 0;
    for (; k < (ms > 320 ? 400 : 110) && (k < 30 || performance.now() < stop); k++) {
      const seed = Math.floor(rng() * 2 ** 31);
      tries.forEach((t, i) => {
        const dice = kit.makeRng(seed); deal(w, dice, g); const { hand } = g; const gifts = [];
        for (let p = 0; p < n; p++) gifts.push(p === seat ? t.cards : burden(hand, p * 4, w).slice(0, size).map((x) => x.c));
        for (let p = 0; p < n; p++) for (const c of gifts[p]) hand[p * 4 + ((c / 26) | 0)] &= ~(1 << (c % 26));
        const give = (p, c) => { hand[p * 4 + ((c / 26) | 0)] |= 1 << (c % 26); };
        if (state.wie === 'mitte') { const all = kit.shuffle(gifts.flat(), dice); gifts.forEach((x, p) => { for (const c of all.splice(0, x.length)) give(p, c); }); } else gifts.forEach((x, p) => x.forEach((c, j) => give(game.target(state, p, j), c)));
        g.shooter = t.shooter; rollout(g, state, dice); sum[i] += g.val[seat];
      });
    }
    let best = 0; for (let i = 1; i < tries.length; i++) if (sum[i] > sum[best]) best = i; return tries[best].cards.map(name);
  }

  /** Lohnt es sich, eine Karte offen anzumelden? Dieselben gedachten Partien einmal mit und einmal ohne. */
  function expose(state, seat, game, rng, rounds) {
    const can = state.hands[seat].filter((c) => game.showable(state.rules, c)); const seed = Math.floor(rng() * 2 ** 31);
    const mean = (cards) => { const w = world({ ...state, doppelt: cards }, seat, game); const g = fresh(w); let sum = 0; for (let k = 0; k < rounds; k++) { const dice = kit.makeRng(seed + k); deal(w, dice, g); rollout(g, state, dice); sum += g.val[seat] * w.total; } return sum / rounds; };   // in Strafpunkten, denn verdoppelt ist mehr im Spiel
    if (!can.length) return []; const base = mean([]); return can.filter((c) => mean([c]) > base + 0.35);
  }

  /** Durchmarsch: den anderen geben oder selbst abziehen? Es zählt, wie die Partie danach steht. */
  function reward(state, seat, game) {
    const n = game.prizeOf(state); const side = (i) => (state.teams ? state.teams[i] : i); const foes = state.sum.map((_, i) => i).filter((i) => side(i) !== side(seat)); const now = state.sum[seat]; const goal = state.goal || 100;
    const others = foes.map((i) => state.sum[i] + n); const ends = Math.max(now, ...others) >= goal; if (ends) return Math.min(...others) > now ? 'andere' : 'selbst';   // Schluss nur, wenn man dann vorn liegt
    return now >= goal * 0.6 ? 'selbst' : 'andere';
  }

  let memo = null;   // die einmal gewählten Karten, bis sie abgegeben sind
  return {
    top: 4,
    choose({ seat, level = 2, rng, legal, sample, game, ms = 1200 }) {
      const state = sample(); if (state.phase === 'mond') return `mond:${level === 1 ? rng.pick(['andere', 'selbst']) : reward(state, seat, game)}`;
      if (legal.length === 1) return legal[0].id;
      if (state.phase === 'geben' || state.phase === 'melden') {
        const giving = state.phase === 'geben'; const size = state.zahl || 3; const key = `${state.phase}|${seat}|${level}|${state.hands[seat].join()}`; const dice = kit.makeRng([...key].reduce((x, c) => (x * 31 + c.charCodeAt(0)) >>> 0, 7));   // jeder Tipp wird neu gefragt, auch von einem anderen Rechen-Thread: gleiche Lage, gleiche Wahl
        if (memo?.key !== key) {
          const want = () => { if (!giving) return level === 1 ? state.hands[seat].filter((c) => game.showable(state.rules, c) && dice() < 0.25) : expose(state, seat, game, dice, level > 2 ? 90 : 24); const w = world(state, seat, game); return level > 2 ? gift(state, seat, w, dice, level > 3 ? ms * 0.9 : 320, game) : burden(w.own, 0, w).map((x) => ({ c: name(x.c), v: x.v + (level === 1 ? dice() * 9 : 0) })).sort((a, b) => b.v - a.v).slice(0, size).map((x) => x.c); };
          memo = { key, want: want() };
        }
        const have = state.wahl[seat]; const { want } = memo; const verb = giving ? 'wahl' : 'zeig'; const wrong = have.find((c) => !want.includes(c)); if (wrong && (level > 2 || !giving || have.length === size)) return `${verb}:${wrong}`;
        const more = (!giving || have.length < size) && want.find((c) => !have.includes(c)); return more ? `${verb}:${more}` : giving ? 'geben' : 'fertig';
      }
      const w = world(state, seat, game); const id = (f) => legal.find((a) => a.card.startsWith(`${SUITS[(f / 13) | 0]}${RANKS[f % 13]}`))?.id ?? legal[0].id;
      if (level === 1) { if (rng() < 0.22) return rng.pick(legal).id; const g = fresh(w); deal(w, rng, g); const x = `play:${name(habit(g, rng))}`; return legal.some((a) => a.id === x) ? x : legal[0].id; }
      if (level === 2) { const { face } = search(w, rng, { rounds: 160, ms: 110 }); return id(face); }
      let plan = search(w, rng, { rounds: level > 3 ? 50000 : 5000, ms: level > 3 ? ms * 0.6 : 230 }); const mine = kit.sum(w.got, (x) => x) === 0 ? 0 : w.got.reduce((a, x, i) => a + (w.side[i] === w.side[seat] ? x : 0), 0); const others = w.got.some((x, i) => x && w.side[i] !== w.side[seat]);
      let strong = 0; for (let s = 0; s < 4; s++) { const o = w.all[s] & ~w.own[s]; for (let x = w.own[s]; x; x &= x - 1) if (!(o & ~below((low(x) >> 1) + 1))) strong += 1; }
      if (!others && !w.nomoon && (mine >= 4 * w.unit || strong >= 3)) { const bold = search(w, rng, { rounds: level > 3 ? 20000 : 2500, ms: level > 3 ? ms * 0.3 : 110, shooter: seat }); if (bold.face >= 0 && bold.mean > plan.mean + 0.02) plan = bold; }
      return id(plan.face);
    },
  };
};
