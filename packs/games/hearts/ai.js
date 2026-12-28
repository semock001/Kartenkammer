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
      count: state.count, broken: state.broken || rules.offen, none: Int32Array.from({ length: n }, (_, i) => [0, 1, 2, 3].reduce((x, s) => x | (state.voids[i][SUITS[s]] ? 1 << s : 0), 0)), queens: out.filter((c) => c >= 26 && c < 52 && mask & (1 << (c % 26))).length, jacks: out.filter((c) => gain[c]).length, leds: [0, 1, 2, 3].reduce((x, s) => x | (state.led?.[SUITS[s]] ? 1 << s : 0), 0), size: state.hands.reduce((a, x) => a + x.length, 0),
    };
    w.plain = !(state.decks > 1) && !spare.length && !state.teams && !shown.length && !prize && !rules.kreuzzehn && !rules.maria && !rules.wert && !rules.dameweg && !rules.offen && !rules.dame && !rules.erster && rules.damen !== 'herz' && rules.damen !== 'bube' && rules.damen !== 'keine' && !w.nomoon && !w.sonne;
    return w;
  }
  const fresh = (w) => ({ w, n: w.n, rules: w.rules, hand: new Int32Array((w.n + 1) * 4), all: new Int32Array(4), got: new Int32Array(w.n), less: new Int32Array(w.n), fac: new Int32Array(w.n), tricks: new Int32Array(w.n), val: new Float64Array(w.n), who: new Int8Array(13), none: new Int32Array(w.n + 1), shooter: -1 });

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
    begin(w, g);
  }
  /** Alles außer den Händen auf den Stand am Tisch bringen. */
  function begin(w, g) {
    const spare = w.seats.indexOf(w.n); g.sum = w.sum; g.gained = w.gained; g.pileFac = w.pileFac; g.rest = w.rest; g.extra = w.extra; g.count = w.count; g.broken = w.broken; g.queens = w.queens; g.jacks = w.jacks; g.leds = w.leds; g.size = w.size; g.done = false; g.spare = spare >= 0;
    g.led = -1; g.best = -1; g.holder = -1; g.one = 0; g.played = 0; g.turn = w.turn; g.lead = w.turn;
    for (const [seat, c] of w.trick) { if (g.led < 0) { g.led = (c / 26) | 0; g.lead = seat; } rank(g, seat, c); g.played += 1; }
    for (let i = 0; i < w.n; i++) { g.got[i] = w.got[i]; g.less[i] = w.less[i]; g.fac[i] = w.fac[i]; g.tricks[i] = w.tricks[i]; g.none[i] = w.none[i]; }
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
    if (g.led < 0) { g.led = s; g.lead = p; g.one = 0; g.best = -1; } else if (s !== g.led) g.none[p] |= 1 << g.led;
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

  /* ---------------------------------------------------------- Gelernte Spielweise (Stufe 4) */
  /*
   * Eine Karte bekommt die Summe weniger Zahlen aus einer Tabelle: je Blickwinkel eine Zeile (wie viele höhere sind noch draußen, wie lang ist
   * die Farbe, was liegt im Stich, droht ein Durchmarsch …). Die Tabelle stammt aus einigen Tausend Partien der Baumsuche gegen sich selbst.
   */
  let TOP = 0; const room = (size) => { const o = TOP; TOP += size; return o; };
  const A1 = room(3 * 3 * 13 * 3); const A2 = room(3 * 6 * 6 * 3 * 2); const A3 = room(3 * 7 * 7); const A4 = room(3 * 3 * 6 * 5); const A5 = room(8 * 3 * 6 * 6); const A6 = room(4 * 3 * 6 * 6); const A7 = room(8 * 3 * 13);
  const F1 = room(3 * 3 * 6 * 5); const F2 = room(3 * 6 * 6 * 2 * 4); const F3 = room(3 * 3 * 13 * 3); const F4 = room(6 * 7 * 7); const F5 = room(8 * 6 * 5 * 3); const F6 = room(3 * 6 * 5 * 5 * 3); const F7 = room(3 * 13 * 13);
  const D1 = room(3 * 3 * 13); const D2 = room(7 * 6 * 6 * 3); const D3 = room(8 * 3 * 13 * 2); const D4 = room(3 * 13 * 7); const D5 = room(7 * 3 * 13); const D6 = room(5 * 3 * 13); const D7 = room(3 * 5 * 3 * 7);
  const GELERNT = [0.053715, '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/v/7///+//3++/8B+/v8/wD6//79/vz9AAAA+/z8/f/7/f77//38AAAAAAAAAgMAAQAAAQICAwUAAQMDAgIFAwAAAf0A/wAAAP4A/wEBAf8CAf///gAAAQD//wH9AP/+AAAA/P8A///+/QL/AAAAAAAAAAAA//0B/AH9/wD6AAAAAAAAAAAA/AH9/AH+AAAAAAAAAAAAAAAA/f3+/v///v7//wAAAAD//wEAAP8AAQEBAgIA//////////7/AQACAgAAAQAFAgQAAQEGBPv++/3+AP///f8AAf8BAAAAAAIBAgECAgICAQAAAAEA/wABAAEA/wD/AAAA/wD+AP4A/QABAAEA/wD/AP4A/wD9AP4A/gD+AA0AAQD+AAQAAwACAAAAAQAAAAAAAAACAAAAAAD/AP4A/QAAAP0AAQACAAAAAgADAAIAAgACAAIAAwD/AP4AAQABAP8A/gD+AAEA/wD/AAYA/wABAPwA/gD5AP8A/wAAAAAAAAABAAAAAwAAAP8AAAADAAIABQABAAAA/wACAAEABAAAAAEAAgD/AAEAAgACAAEAAAAAAAEA/wABAAsAAQD/APgA/AD8APsA/gD/AAAA/wD/AP8A/AD9AAAAAAD9AP8A/wD/AP8A/gD/AP8AAQAAAAEA/gD+AP0A/AD+AP8A/QD9AP8AAAD+AAQAAQABAAIAAgD/AAEAAgAAAAIAAgACAAIAAwAEAAQA/gD8AP0A/QD+AP0A/gD+AP4A/gD+AP4A/gD8APwA/AD9AP8A/wAAAP8A/QD/AAcA/gD9AP8AAQABAAIAAgADAAQABAAFAAUABwAHAAkAAAIAAwAAAAAAAAACAAMA/wAAAP8AAAAAAP4AAgABAAMAAQAAAAAA/QD+AAAA/QAAAAAA/wADAAEAAQADAAAA/wD/AP8A/gD/AP8A/gD7AAcAAwADAAIAAQAAAAIAAwABAAAAAgD/AAAAAgAEAAMAAQADAAIAAwACAAQA/gDjAAAA/AAFAAQABgAFAAEAAAD/AP4A/QD7APgA+QD4AAIBAv/9/QABAAD//v8AAwAB/v7/AAICAf/+/gADAQD//v0AAgIA//79AAMDAP///QACAgD/AP8AAAH/AAAAAAEBAAAAAAACAf//AAAA/wH/AAACAAAB////AgD/Av////8AAAEA/P8AAP8B//7/AQD/AP///gEA/gEA/gABAP7///8AAgAB/v/+/wEAAf79/gAEAAL9/f8ABAD//f3+AgUAHRAC+vH0AAT//v8AAQAE//7+AAMABQH9APz9AAUB/v78/gAEA//9/f4ABwMA/Pz/AAYEAf78+wAGBAH+/f0ABwIB//39AAQBAQD+/wADAAEAAP8A/gABAAECAAAAAP8AAwAAAP//AQQAAgD+/QADAQL/Af4AAP8AAQEDAgD+//8A/wD9AAAAAAIAAAAAAAAAAAAAAAAAAP//AP/////+AAIAAf/+AP3+//7/AP0Q/wACAgADAgMBAf8A/v78/f7//v4AAAAA/wAAAP39/f79/v///f4U/wH//wABAAECAgECAQIB/f3//wAAAAEBAAAAAf39/v/9//3+/P8P////////AAEBAgEDAwMC/v8AAAABAQABAQAAAP7//gD+//7//v4K//7+/gD//wEAAQEBAwICAAABAQEAAQIBAQD//wIDAQECAAICAgL1AgD9//7+//8A/wD/AAAABAMBAQEAAAH///7+/wQEAwQFAwIEBAPeAgEAAAIB//7+/gH+/v7//v39////AQMEBAQFBf79/v8A///+/f0NAwP7/Pz7+/3/AQMGBggIAAH/AAD/AAEBAgICAgD//v/+/v////8KAAIAAAAC/v7+/wACAwMFAAACAQAAAAAA/wD//wAAAP8A/v8AAQAEAQAAAAIDAgIBAP8AAP8AAAAAAAABAP/+/v7//QAAAAEBAAEAAAD9/v0AAAABBQMCAf/9/fz8AAAAAAAAAv/+/v38/gAAAAD/AQABAQH4/v8AAAAAAQICAQL9/Pz4AAYEAv7+/QAIAv7+AP0ABgH///8AAAADAf//AAAAAgD/AQAAAAMBAAAAAAAA//8AAQAAAAD/AAEAAAACAP8AAAAAAP/+AAAAAAD///8AAAAAAP/+AAAAAAD9/QAAAAAA/f0AAAAAAP8AAA0A+vn9AgAL/fz8/wIACP/9//4AAAAG/fr/AQAABP7/AAEAAAL/AP8AAAAAAv3/AgAAAAL+/wYAAAAAAP8AAAAAAP//AQAAAAAB/wAAAAAA////AAAAAAD9/gAAAAAA/v4AAAAAAAIAAA8D/fr5/wAQAfz6/PwAEAH9+/wAAAAGBAD8AAAABQIA//4AAAL/AAD/AAAABQP+AQAAAAABAQAAAAD+/wEBAAAAAAP/AAAAAAD/AP8AAAAA/AABAAAAAAD//gAAAAAA/v8AAAAAAPz/AAAAAP4CAAAA/wH/Av4AAP8CAAEB/wP9B/kC/gAAAAD/AQH/BPwH+Qj4AAAAAAP9Av4B/wL+A/0AAAAA/wH+AgAABPwH+QAAAAD/AQAAAv4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAC/gH/AQD/Af4CAf8D/QL9Av4AAAX79wkAAAAAAf8AAAAAAf8G+gAAAAAC/gAAAf8C/gT8AAAAAAAA/wH+Av0D9wkAAAAA/wH/Af4C/QP8BAAAAAAB/wAAAAAC/gL+AAAAAAAAAAAC/gH/Av4AAAAAAv4B/wAAAAAAAAH/AAAB/wAAAAD3CfcJAAAAAAH/Av7/AfgIAAAAAAAAAAAB//8B/AT/AQAAAAAB/wAAAAD9A/8BAAAAAAL+Av4AAP4C/wEAAAAAAf8B/gH/AAD/AQAAAAAAAAH/Af8B/gH/'];
  const HINT = room(3 * 8 * 7 * 2); let TAB = GELERNT.length ? Float32Array.from(atob(GELERNT[1]), (x) => (x.charCodeAt(0) << 24 >> 24) * GELERNT[0]) : new Float32Array(TOP); const NT = 8; const CC = new Int32Array(64); const CV = new Float64Array(64); const CI = new Int32Array(64 * NT); let CN = 0;
  const min = (a, b) => (a < b ? a : b); const PH = [0, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6]; const LEN = [0, 1, 2, 3, 4, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6]; const pain = (x) => (x <= 0 ? 0 : x < 1.5 ? 1 : x < 2.5 ? 2 : x < 6 ? 3 : 4);
  /** Wer hat bisher Strafpunkte? 0 zwei Seiten, 1 noch niemand, 2/3 nur ich (wenig, viel), 4 bis 7 nur ein anderer (wenig, viel; hält er gerade den Stich?). */
  function moonState(g, p) { const { w, got } = g; if (w.nomoon) return 0; let who = -1; let sum = 0; for (let i = 0; i < g.n; i++) if (got[i]) { if (who >= 0 && w.side[i] !== who) return 0; who = w.side[i]; sum += got[i]; } if (who < 0) return 1; const big = sum >= 5 * w.unit ? 1 : 0; if (who === w.side[p]) return 2 + big; return 4 + big + (g.holder >= 0 && w.side[g.holder] === who ? 2 : 0); }
  /** Bewertet alle erlaubten Karten des Sitzes am Zug: CC Karten, CV Werte, CI die benutzten Zeilen. Sieht nur, was dieser Sitz sieht. */
  const half = () => 0.5;
  function rate(g) {
    const hint = habit(g, half); CN = 0; const p = g.turn; const b = p * 4; const { hand, all, led, w } = g; const { lady } = w; const unit = w.unit; const phase = PH[min(g.count, 17)]; const m = moonState(g, p); const mine = hand[b + S] & w.mask; const Q = g.queens <= 0 ? 0 : mine ? 1 : 2;
    const later = g.n - 1 - g.played; const ph3 = g.count < 3 ? 0 : g.count < 7 ? 1 : 2;
    if (led < 0) {
      const brk = g.broken ? 1 : 0; const guard = min(count(hand[b + S] & below(max0(lady))), 4);
      for (let s = 0; s < 4; s++) {
        let x = L[s]; if (!x) continue; const sc = s === S ? 1 : s === H ? 2 : 0; const own = hand[b + s]; const others = all[s] & ~own; const len = count(own); const l3 = len < 2 ? 0 : len < 3 ? 1 : 2; let voids = 0; for (let i = 0; i < g.n; i++) if (i !== p && g.none[i] >> s & 1) voids++; voids = min(voids, 3);
        while (x) {
          const c = low(x); x &= x - 1; const h = c >> 1; if (c & 1 && L[s] & (1 << (c - 1))) continue; const up = min(count(others & ~below(h + 1)), 5); const dn = min(count(others & below(h)), 5); const i = CN * NT;
          CI[i] = A1 + ((sc * 3 + Q) * 13 + h) * 3 + ph3; CI[i + 1] = A2 + (((sc * 6 + up) * 6 + dn) * 3 + l3) * 2 + brk; CI[i + 2] = A3 + (sc * 7 + LEN[len]) * 7 + phase; CI[i + 3] = A4 + ((sc * 3 + Q) * 6 + up) * 5 + guard; CI[i + 4] = A5 + ((m * 3 + sc) * 6 + up) * 6 + dn; CI[i + 5] = A6 + ((voids * 3 + sc) * 6 + up) * 6 + dn; CI[i + 6] = A7 + (m * 3 + sc) * 13 + h; CC[CN++] = s * 26 + c;
        }
      }
    } else if (hand[b + led]) {
      const s = led; const sc = s === S ? 1 : s === H ? 2 : 0; const own = hand[b + s]; const others = all[s] & ~own; const len = LEN[count(own)]; const pos = later === 0 ? 2 : later === 1 ? 1 : 0; const pts = pain(g.sum / unit); let x = L[s]; const best = g.best; const under = x & below(best + (w.double && w.how < 2 ? 1 : 0)); const over = x & ~under; const hu = under ? high(under) : -1; const lo = over ? low(over) : -1; const ho = over ? high(over) : -1; const lows = min(count(own & below(6)), 4); const ph4 = g.count < 2 ? 0 : g.count < 5 ? 1 : g.count < 9 ? 2 : 3;
      while (x) {
        const c = low(x); x &= x - 1; const h = c >> 1; if (c & 1 && L[s] & (1 << (c - 1))) continue; const up = min(count(others & ~below(h + 1)), 5); const dn = min(count(others & below(h)), 5); const o = over >> c & 1; const kind = o ? (c >> 1 === lo >> 1 ? (lo >> 1 === ho >> 1 ? 5 : 2) : c >> 1 === ho >> 1 ? 3 : 4) : c >> 1 === hu >> 1 ? 0 : 1; const i = CN * NT;
        CI[i] = F1 + ((pos * 3 + sc) * 6 + kind) * 5 + pts; CI[i + 1] = F2 + (((pos * 6 + up) * 6 + dn) * 2 + o) * 4 + ph4; CI[i + 2] = F3 + ((sc * 3 + Q) * 13 + h) * 3 + pos; CI[i + 3] = F4 + (kind * 7 + len) * 7 + phase; CI[i + 4] = F5 + ((m * 6 + kind) * 5 + pts) * 3 + pos; CI[i + 5] = F6 + (((sc * 6 + kind) * 5 + lows) * 5 + min(up, 4)) * 3 + pos; CI[i + 6] = F7 + (sc * 13 + h) * 13 + max0(best); CC[CN++] = s * 26 + c;
      }
    } else {
      const his = g.holder >= 0 && g.got[g.holder] > 0 ? 1 : 0;
      for (let s = 0; s < 4; s++) {
        let x = L[s]; if (!x) continue; const sc = s === S ? 1 : s === H ? 2 : 0; const own = hand[b + s]; const others = all[s] & ~own; const n = count(own); const len = LEN[n];
        while (x) {
          const c = low(x); x &= x - 1; const h = c >> 1; if (c & 1 && L[s] & (1 << (c - 1))) continue; const up = min(count(others & ~below(h + 1)), 5); const dn = min(count(others & below(h)), 5); const lows = min(count(own & below(min(h, 7))), 4); const i = CN * NT;
          CI[i] = D1 + (sc * 3 + Q) * 13 + h; CI[i + 1] = D2 + ((len * 6 + up) * 6 + dn) * 3 + sc; CI[i + 2] = D3 + ((m * 3 + sc) * 13 + h) * 2 + his; CI[i + 3] = D4 + (sc * 13 + h) * 7 + len; CI[i + 4] = D5 + (phase * 3 + sc) * 13 + h; CI[i + 5] = D6 + (lows * 3 + sc) * 13 + h; CI[i + 6] = D7 + ((sc * 5 + lows) * 3 + ph3) * 7 + len; CC[CN++] = s * 26 + c;
        }
      }
    }
    { const t = HINT + (((led < 0 ? 0 : hand[b + led] ? 1 : 2) * 8 + m) * 7 + phase) * 2; for (let i = 0; i < CN; i++) CI[i * NT + 7] = t + (CC[i] >> 1 === hint >> 1 ? 1 : 0); }   // was die Faustregel täte
    for (let i = 0, k = 0; i < CN; i++) { let v = 0; for (let j = 0; j < NT; j++) v += TAB[CI[k++]]; CV[i] = v; }
    return CN;
  }
  let HEAT = 8;
  const max0 = (x) => (x > 0 ? x : 0);
  /** Würfelt eine Karte nach diesen Werten. */
  function wise(g, rng) { const n = rate(g); if (n < 2) return CC[0]; let top = CV[0]; for (let i = 1; i < n; i++) if (CV[i] > top) top = CV[i]; let sum = 0; for (let i = 0; i < n; i++) sum += CV[i] = Math.exp(HEAT * (CV[i] - top)); let x = rng() * sum; for (let i = 0; i < n; i++) { x -= CV[i]; if (x < 0) return CC[i]; } return CC[n - 1]; }

  /* ---------------------------------------------------------- Baumsuche */
  const SIZE = 40000; let kids; let seen; let won; let could; let used = 1;
  function reset() { if (!kids) { kids = new Int32Array(SIZE * 52); seen = new Int32Array(SIZE); won = new Float64Array(SIZE); could = new Int32Array(SIZE); paid = new Float64Array(SIZE * 8); } paid.fill(0, 0, used * 8); kids.fill(0, 0, used * 52); seen.fill(0, 0, used); won.fill(0, 0, used); could.fill(0, 0, used); used = 1; }

  /** Sucht und liefert { face, mean }: das meistbesuchte Blatt (Farbe × 13 + Höhe) und sein mittleres Ergebnis. Zwei gleiche Karten sind derselbe Zug. */
  function search(w, rng, { rounds, ms, shooter = -1, wise: smart = false }) {
    reset(); const g = fresh(w); g.shooter = shooter; const path = []; const actor = []; const stop = performance.now() + ms;
    for (let n = 0; n < rounds; n++) {
      if ((n & 31) === 31 && performance.now() > stop) break;
      deal(w, rng, g); path.length = 0; actor.length = 0; let node = 0; let grown = false;
      while (!g.done) {
        if (grown || used >= SIZE - 2) { play(g, smart ? wise(g, rng) : habit(g, rng)); continue; }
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
    const list = []; for (let c = 0; c < 52; c++) { const k = kids[c]; if (k && seen[k]) list.push([((c / 13) | 0) * 26 + (c % 13) * 2, seen[k], +(won[k] / seen[k]).toFixed(4)]); } list.sort((a, b) => b[1] - a[1]);
    return { face, mean: face < 0 ? -9 : won[kids[face]] / seen[kids[face]], list };
  }

  /* ---------------------------------------------------------- Was die anderen vermutlich haben (Stufe 4) */
  /** Wer hat in dieser Runde was gelegt? Der Tisch kennt nur die Reihenfolge der Karten, den Rest erzählt der letzte Stich. Liefert [[Sitz, Karte]] oder null. */
  function story(state, w) {
    if (!w.plain) return null; const { n } = w; const log = state.gone.map(num); if (log.length !== w.count * n + w.trick.length) return null; if (!w.count) return w.trick.slice();
    const at = new Int32Array(log.length); let lead = 0; for (let i = 0; i < log.length; i += n) { let best = 0; for (let k = 0; k < n && i + k < log.length; k++) { at[i + k] = (lead + k) % n; const c = log[i + k]; const b = log[i + best]; if (((c / 26) | 0) === ((b / 26) | 0) && c > b) best = k; } lead = (lead + best) % n; }
    const shift = ((w.trick.length ? w.trick[0][0] - at[w.count * n] : state.turn - lead) + 2 * n) % n; return log.map((c, i) => [(at[i] + shift) % n, c]);
  }
  const PRICE = { heat: 2, floor: 0.05 };
  /** Wie gut erklärt diese Verteilung, was die anderen gelegt haben? Spielt die Runde bis hierher nach. Logarithmus der Wahrscheinlichkeit. */
  function likely(w, g, now) {
    const { hand } = g; const { log, n } = w; for (let i = 0; i < n * 4; i++) hand[i] = now[i]; for (let s = 0; s < 4; s++) g.all[s] = w.all[s]; for (const [p, c] of log) { hand[p * 4 + ((c / 26) | 0)] |= 1 << (c % 26); g.all[(c / 26) | 0] |= 1 << (c % 26); }
    g.sum = 0; g.gained = 0; g.pileFac = 1; g.rest = w.total; g.extra = 0; g.count = 0; g.broken = w.rules.offen; g.queens = w.lady < 0 ? 0 : 1; g.jacks = 0; g.leds = 0; g.size = w.size + log.length; g.done = false; g.spare = false; g.led = -1; g.best = -1; g.holder = -1; g.one = 0; g.played = 0; g.turn = log[0][0]; g.lead = g.turn; g.got.fill(0); g.less.fill(0); g.fac.fill(1); g.tricks.fill(0); g.none.fill(0);
    let v = 0; const skip = w.first >= 0 ? 1 : 0; for (let i = 0; i < log.length; i++) { const [p, c] = log[i]; if (p !== w.me && i >= skip) { const k = rate(g); if (k > 1) { let top = -1e9; let own = -1; for (let j = 0; j < k; j++) { if (CV[j] > top) top = CV[j]; if (CC[j] === c) own = j; } if (own < 0) return -1e9; let sum = 0; for (let j = 0; j < k; j++) sum += Math.exp(PRICE.heat * (CV[j] - top)); v += Math.log((1 - PRICE.floor) * Math.exp(PRICE.heat * (CV[own] - top)) / sum + PRICE.floor / k); } } play(g, c); }
    return v;
  }
  /** Denkt sich viele Verteilungen aus und behält die glaubhaften: Liste von Händen, jede so oft, wie sie gut passt. */
  function guesses(w, rng, { most = 1200, keep = 300, ms = 1e9, trust = 1 } = {}) {
    const g = fresh(w); const size = w.n * 4; const stop = performance.now() + ms; const list = []; const val = []; let top = -1e9; for (let i = 0; i < most; i++) { if ((i & 15) === 15 && i > 60 && performance.now() > stop) break; deal(w, rng, g); const h = Int32Array.from(g.hand.subarray(0, size)); const v = trust * likely(w, g, h); list.push(h); val.push(v); if (v > top) top = v; }
    let sum = 0; let two = 0; const p = val.map((v) => { const x = Math.exp(v - top); sum += x; two += x * x; return x; }); last.ess = sum * sum / two; const out = []; let x = rng(); let acc = 0; let k = 0; const step = sum / keep; x *= step; for (let i = 0; i < p.length; i++) { acc += p[i]; while (x < acc && k < keep) { out.push(list[i]); x += step; k++; } }
    for (let i = out.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = out[i]; out[i] = out[j]; out[j] = t; } return out;
  }

  /* ---------------------------------------------------------- Suche der Stufe 4 */
  let paid;
  /**
   * Alle Karten bekommen dieselben Verteilungen, darunter wächst je Karte ein Baum: Jeder Mitspieler geht Zügen nach, die ihm bisher
   * gut bekommen sind oder die er nach der gelernten Spielweise gern macht. Wer sichtlich zurückliegt, scheidet aus.
   * Liefert die Karten nach ihrem Mittelwert: [[Karte, Durchgänge, Mittel]].
   */
  function deep(w, rng, { rounds = 1e9, ms = 1e9, c: wide = 0.35, shooter = -1, least = 24, cut = 2.6, depth = 99, worlds = null }) {
    reset(); const g = fresh(w); g.shooter = shooter; const stop = performance.now() + ms; deal(w, rng, g); rate(g); let arms = []; const root = Math.max(1, CN);
    { let sum = 0; let top = -1e9; for (let i = 0; i < CN; i++) top = Math.max(top, CV[i]); for (let i = 0; i < CN; i++) sum += Math.exp(HEAT * (CV[i] - top)); for (let i = 0; i < CN; i++) arms.push({ c: CC[i], kid: used++, got: [], sum: 0, p: Math.exp(HEAT * (CV[i] - top)) / sum }); }
    const every = arms.slice(); const path = []; const actor = []; let n = 0;
    for (; n < rounds && arms.length > 1; n++) {
      if ((n & 3) === 3 && n > 7 && performance.now() > stop) break; const seed = (rng() * 2 ** 32) | 0;
      for (const arm of arms) {
        if (worlds) { g.hand.set(worlds[n % worlds.length]); g.all.set(w.all); begin(w, g); } else deal(w, dice(seed), g); path.length = 0; actor.length = 0; let node = arm.kid; const me = g.turn; play(g, arm.c); let grown = false; const r = dice(seed + 77);
        while (!g.done) {
          if (grown || used >= SIZE - 2 || path.length >= depth) { play(g, wise(g, r)); continue; }
          const k = rate(g); let top = CV[0]; for (let i = 1; i < k; i++) if (CV[i] > top) top = CV[i]; let sum = 0; for (let i = 0; i < k; i++) sum += CV[i] = Math.exp(HEAT * 0.5 * (CV[i] - top)); const root2 = Math.sqrt(seen[node] + 1); const p = g.turn; let best = -1; let score = -1e9; let kid = 0; const mean = seen[node] ? paid[node * 8 + p] / seen[node] : 0;
          for (let i = 0; i < k; i++) { const id = node * 52 + ((CC[i] / 26) | 0) * 13 + ((CC[i] % 26) >> 1); const q = kids[id]; const m = q ? seen[q] : 0; const v = (m ? paid[q * 8 + p] / m : mean - 0.02) + wide * CV[i] / sum * root2 / (1 + m); if (v > score) { score = v; best = CC[i]; kid = q; } }
          if (!kid) { kid = used++; kids[node * 52 + ((best / 26) | 0) * 13 + ((best % 26) >> 1)] = kid; grown = true; } path.push(kid); play(g, best); node = kid;
        }
        const v = g.val[me]; arm.got.push(v); arm.sum += v; path.push(arm.kid); for (const q of path) { seen[q] += 1; for (let i = 0; i < g.n; i++) paid[q * 8 + i] += g.val[i]; }
      }
      if (n + 1 >= least && (n & 7) === 7) { const lead = arms.reduce((a, b) => (b.sum > a.sum ? b : a)); arms = arms.filter((a) => { if (a === lead) return true; let v = 0; const m = (lead.sum - a.sum) / (n + 1); for (let i = 0; i <= n; i++) v += (lead.got[i] - a.got[i] - m) ** 2; return m < cut * Math.sqrt(v / n / (n + 1)) || (v === 0 && n < 40); }); }
    }
    void root; void actor; last.n = n; return every.map((a) => [a.c, a.got.length, a.sum / Math.max(1, a.got.length), a.p]).sort((a, b) => b[1] - a[1] || b[2] - a[2]);
  }
  const last = { n: 0, ess: 0 };
  /** Kleiner schneller Zufall mit festem Anfang, damit jede Karte dieselbe Verteilung sieht. */
  function dice(seed) { let x = seed | 0; return () => { x = (x + 0x6D2B79F5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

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

  /* Was sind die zehn Karten wert, die man behält, und was bewirkt eine weggegebene? Auch diese Zahlen sind gelernt: aus einer Million nach der gelernten Spielweise gespielter Runden. */
  const BEHALTEN = [0.0013653, 'AfXo5vT49w0AAfPq7fH89AD67Ofu8/YCAAD57O/s9/wA+PHq7fb8CAAA+PHt8/X+AAD48uny+QUAAADo4uPy8gD68e7t9/8FAAD08vPs9v0AAPry7vL3/QAAANzg5PHuAAD17+rs8QMAAAD17+TuAgAAAP/i7Ob5AAAAANHLz+zr5fEIGCArJQAqJRsbGx0lAKWPsPIcGRsAAO70CBMcGgDp4t72DQ4kAAD8FgcPFwgAANe41/IF8QAAANf2+f76AOjg4voMDBIAAPURDBARBgAA26/V+QbqAAAA6ekBBRMAAPDN2+4EBQAAAPjn6wIMAAAA1cvv79oAAAAA2+T23wPq7fsPHC4tAPTr7fsODyIA697s+AkYIAAA8vDtAP0AAPPo5PcHFQgAAOji8fr+DgAA9+b0AP8YAAAA5N/o8QIA8eXi+AkdAAAA8enu+AkXAADp5fADBS4AAADY2/D19QAA7t7u/hAaAAAA0tjrBRoAAAD35PMPJgAAAADEycP5Ae3MuNH218a70+3Lwbe31MO8vsq+tLPL+QDt3tn3+OTY5fju5Nvb7Obd2NkK39LOBvz+/Pr7HwT7+/8M9/39AAr5+PYC/vj1B/wAGhIJIB0LDRceBgMMBw3/DAgaBAAFE/8AABkhIAMAFxYBCQAlCA34AAgDBQAACwAAAADro4GN2+++ocrw9dTZ6vj58e/qCfn38PkD8sKtyPT+2+H2/v37/vwg/gYC+O8CCwPk+/bm6fUACAcMCP4GFg8N+QwUExf6CggF+QAKDRMF4gsXGRQFDx8S6PAMGREBACASAwAADR0GGQEVKxnxABMR2voABB0HAAD2BgAAAAPFmYXE1rKUm8bBoZeW1bOho6/znpuV6QAR59DbA/zr7fju+PP2+ATn8P7o/ffoBgEALBUaJwEZHCUuAQ0cLTYAEhosDwAKAv8CADYyNSQAGS09IQMgLTwJABQzC/4AEQACAAAqPQ/1AC85DQIAGh4IAAAQ/gAAAAL/AAAA8PHx7e7u7vLt8PPz6+/17e/v9fXw9u/3+vPv9vXv9fTw+e/u/fPw0uXk5ufI8d3o7N3m59Pq8Nrl6+nq8+3P6e/s9ejr8hkmA/X5/PD75d7k5OLk1NLm6uP28PDy7fPv8vTy/PPz8vX89fHz+vbw8/P1/Pz4'];
  const K1 = 0; const K2 = 3 * 16 * 8; const K3 = K2 + 3 * 5 * 5 * 5; const KN = K3 + 3 * 13 * 3; let KEEP = BEHALTEN.length ? Float32Array.from(atob(BEHALTEN[1]), (x) => (x.charCodeAt(0) << 24 >> 24) * BEHALTEN[0]) : new Float32Array(KN);
  const kind = (s) => (s === S ? 1 : s === H ? 2 : 0);
  /** Die beiden Zeilen der Tabelle für eine Farbe (Bitmuster mit zwei Bits je Höhe). */
  const row1 = (s, x) => { let top = 0; for (let h = 9; h < 13; h++) if (x & (3 << (2 * h))) top |= 1 << (h - 9); return K1 + (kind(s) * 16 + top) * 8 + min(count(x), 7); };
  const row2 = (s, x) => K2 + ((kind(s) * 5 + min(count(x & below(4)), 4)) * 5 + min(count(x & below(9) & ~below(4)), 4)) * 5 + min(count(x & ~below(9)), 4);
  const row3 = (c, way) => K3 + (kind((c / 26) | 0) * 13 + ((c % 26) >> 1)) * 3 + way;
  /** Alle Möglichkeiten, size Karten wegzugeben, nach dem gelernten Wert: [{ cards, v }]. way: 0 nach links, 1 gegenüber, 2 nach rechts. */
  function plans(hand, size, way) {
    const list = []; for (let s = 0; s < 4; s++) for (let x = hand[s]; x; x &= x - 1) list.push(s * 26 + low(x)); const out = []; const memo = [new Map(), new Map(), new Map(), new Map()]; const worthOf = (s, x) => { let v = memo[s].get(x); if (v === undefined) { v = KEEP[row1(s, x)] + KEEP[row2(s, x)]; memo[s].set(x, v); } return v; };
    const left = hand.slice(); const go = (from, cards, v) => { if (cards.length === size) { let sum = v; for (let s = 0; s < 4; s++) sum += worthOf(s, left[s]); out.push({ cards: cards.slice(), v: sum }); return; } for (let i = from; i <= list.length - size + cards.length; i++) { const c = list[i]; const s = (c / 26) | 0; left[s] ^= 1 << (c % 26); cards.push(c); go(i + 1, cards, v + KEEP[row3(c, way)]); cards.pop(); left[s] ^= 1 << (c % 26); } };
    go(0, [], 0); return out.sort((a, b) => b.v - a.v);
  }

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

  /** Weitergeben auf Stufe 4: Die gelernten Zahlen schlagen vor, Durchspielen vieler Verteilungen prüft nach. Beides zählt, der Vorschlag wie 80 Runden. */
  function present(state, seat, w, rng, ms, game) {
    const size = state.zahl || 3; const way = state.weit - 1; const { n } = w; const arms = plans(w.own, size, way).slice(0, 14).map((x) => ({ cards: x.cards, v: x.v, sum: 0, got: [], shooter: -1 })); const stop = performance.now() + ms; const g = fresh(w);
    let strong = 0; for (let s = 0; s < 4; s++) { let x = w.own[s]; for (let h = 12; h >= 0 && x & (1 << (2 * h)); h--) strong += 1; } if (strong >= 4) { const order = (c) => ((c % 26) >> 1) + (((c / 26) | 0) === H ? -6 : 0); const lows = []; for (let s = 0; s < 4; s++) for (let x = w.own[s]; x; x &= x - 1) lows.push(s * 26 + low(x)); arms.push({ cards: lows.sort((a, b) => order(a) - order(b)).slice(0, size), v: arms[0].v, sum: 0, got: [], shooter: seat }); }
    let on = arms.slice(); const mean = (a, k) => (a.sum + 80 * a.v) / (k + 80);
    for (let k = 0; k < 2000 && on.length > 1; k++) {
      if ((k & 3) === 3 && k > 11 && performance.now() > stop) break; const seed = (rng() * 2 ** 32) | 0; deal(w, dice(seed), g); const base = Int32Array.from(g.hand); const gifts = []; for (let p = 0; p < n; p++) gifts.push(p === seat ? null : burden(base, p * 4, w).slice(0, size).map((x) => x.c));
      for (const a of on) {
        begin(w, g); g.hand.set(base); g.all.set(w.all); for (let p = 0; p < n; p++) for (const c of gifts[p] || a.cards) g.hand[p * 4 + ((c / 26) | 0)] &= ~(1 << (c % 26)); for (let p = 0; p < n; p++) (gifts[p] || a.cards).forEach((c, j) => { g.hand[game.target(state, p, j) * 4 + ((c / 26) | 0)] |= 1 << (c % 26); });
        const r = dice(seed + 5); g.shooter = a.shooter; g.turn = 0; for (let p = 0; p < n; p++) if (has(g.hand, p * 4, w.first)) g.turn = p; play(g, w.first); while (!g.done) play(g, g.turn === a.shooter ? habit(g, r) : wise(g, r)); a.sum += g.val[seat]; a.got.push(g.val[seat]);
      }
      if ((k & 15) === 15) { const lead = on.reduce((a, b) => (mean(b, k + 1) > mean(a, k + 1) ? b : a)); on = on.filter((a) => { if (a === lead) return true; const m = (lead.sum - a.sum) / (k + 1); let v = 0; for (let i = 0; i <= k; i++) v += (lead.got[i] - a.got[i] - m) ** 2; return mean(lead, k + 1) - mean(a, k + 1) < 2.2 * Math.sqrt(v / k / (k + 1)); }); }
    }
    const k = on[0].got.length; return on.reduce((a, b) => (mean(b, k) > mean(a, k) ? b : a)).cards.map(name);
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

  const dice2 = (key) => dice([...key].reduce((x, c) => (x * 31 + c.charCodeAt(0)) | 0, 11));
  let memo = null;   // die einmal gewählten Karten, bis sie abgegeben sind
  return {
    top: 4,
    choose({ seat, level = 2, rng, legal, sample, game, ms = 1200 }) {
      const state = sample(); if (state.phase === 'mond') return `mond:${level === 1 ? rng.pick(['andere', 'selbst']) : reward(state, seat, game)}`;
      if (legal.length === 1) return legal[0].id;
      if (state.phase === 'geben' || state.phase === 'melden') {
        const giving = state.phase === 'geben'; const size = state.zahl || 3; const key = `${state.phase}|${seat}|${level}|${state.hands[seat].join()}`; const dice = kit.makeRng([...key].reduce((x, c) => (x * 31 + c.charCodeAt(0)) >>> 0, 7));   // jeder Tipp wird neu gefragt, auch von einem anderen Rechen-Thread: gleiche Lage, gleiche Wahl
        if (memo?.key !== key) {
          const want = () => { if (!giving) return level === 1 ? state.hands[seat].filter((c) => game.showable(state.rules, c) && dice() < 0.25) : expose(state, seat, game, dice, level > 2 ? 90 : 24); const w = world(state, seat, game); if (level > 3 && level !== 6 && level !== 7 && w.plain && w.n === 4 && state.weit && !state.wie && (state.zahl || 3) === 3 && w.first >= 0 && BEHALTEN.length) return present(state, seat, w, dice2(key), ms * 0.9, game); return level > 2 ? gift(state, seat, w, dice, level > 3 ? ms * 0.9 : 320, game) : burden(w.own, 0, w).map((x) => ({ c: name(x.c), v: x.v + (level === 1 ? dice() * 9 : 0) })).sort((a, b) => b.v - a.v).slice(0, size).map((x) => x.c); };
          memo = { key, want: want() };
        }
        const have = state.wahl[seat]; const { want } = memo; const verb = giving ? 'wahl' : 'zeig'; const wrong = have.find((c) => !want.includes(c)); if (wrong && (level > 2 || !giving || have.length === size)) return `${verb}:${wrong}`;
        const more = (!giving || have.length < size) && want.find((c) => !have.includes(c)); return more ? `${verb}:${more}` : giving ? 'geben' : 'fertig';
      }
      const w = world(state, seat, game); const id = (f) => legal.find((a) => a.card.startsWith(`${SUITS[(f / 13) | 0]}${RANKS[f % 13]}`))?.id ?? legal[0].id;
      if (level === 1) { if (rng() < 0.22) return rng.pick(legal).id; const g = fresh(w); deal(w, rng, g); const x = `play:${name(habit(g, rng))}`; return legal.some((a) => a.id === x) ? x : legal[0].id; }
      if (level === 2) { const { face } = search(w, rng, { rounds: 160, ms: 110 }); return id(face); }
      if (level > 3 && level !== 6 && w.plain) {
        w.log = story(state, w); const start = performance.now(); const worlds = w.log && level !== 5 ? guesses(w, rng, { most: 2000, keep: 400, ms: ms * 0.15, trust: 0.7 }) : null; const mine = w.got[seat]; const others = w.got.some((x, i) => x && i !== seat); let strong = 0; for (let s = 0; s < 4; s++) { const o = w.all[s] & ~w.own[s]; for (let x = w.own[s]; x; x &= x - 1) if (!(o & ~below((low(x) >> 1) + 1))) strong += 1; }
        const dare = !others && (mine >= 4 || strong >= 3); const left = () => ms * 0.92 - (performance.now() - start); let best = deep(w, rng, { ms: left() * (dare ? 0.7 : 1), worlds })[0]; if (dare) { const bold = deep(w, rng, { ms: left(), shooter: seat, worlds })[0]; if (bold[2] > best[2] + 0.02) best = bold; } return id(((best[0] / 26) | 0) * 13 + ((best[0] % 26) >> 1));
      }
      let plan = search(w, rng, { rounds: level > 3 ? 50000 : 5000, ms: level > 3 ? ms * 0.6 : 230 }); const mine = kit.sum(w.got, (x) => x) === 0 ? 0 : w.got.reduce((a, x, i) => a + (w.side[i] === w.side[seat] ? x : 0), 0); const others = w.got.some((x, i) => x && w.side[i] !== w.side[seat]);
      let strong = 0; for (let s = 0; s < 4; s++) { const o = w.all[s] & ~w.own[s]; for (let x = w.own[s]; x; x &= x - 1) if (!(o & ~below((low(x) >> 1) + 1))) strong += 1; }
      if (!others && !w.nomoon && (mine >= 4 * w.unit || strong >= 3)) { const bold = search(w, rng, { rounds: level > 3 ? 20000 : 2500, ms: level > 3 ? ms * 0.3 : 110, shooter: seat }); if (bold.face >= 0 && bold.mean > plan.mean + 0.02) plan = bold; }
      return id(plan.face);
    },
    /** Nur für Tests und Messungen. */
    _lab: { present, plans, row1, row2, row3, KN, keep: (t) => { if (t) KEEP = t; return KEEP; }, deep, last, story, likely, guesses, PRICE, heat: (x) => { HEAT = x; }, world, fresh, deal, moves, play, habit, rate, wise, search, burden, name, num, L, CC, CV, CI, NT, HINT, get TOP() { return TOP; }, tab: (t) => { if (t) TAB = t; return TAB; } },
  };
};
