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
  const GELERNT = [0.018160, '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'];
  let TAB = GELERNT.length ? Float32Array.from(atob(GELERNT[1]), (x) => (x.charCodeAt(0) << 24 >> 24) * GELERNT[0]) : new Float32Array(TOP); const NT = 7; const CC = new Int32Array(64); const CV = new Float64Array(64); const CI = new Int32Array(64 * NT); let CN = 0;
  const min = (a, b) => (a < b ? a : b); const PH = [0, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6]; const LEN = [0, 1, 2, 3, 4, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6]; const pain = (x) => (x <= 0 ? 0 : x < 1.5 ? 1 : x < 2.5 ? 2 : x < 6 ? 3 : 4);
  /** Wer hat bisher Strafpunkte? 0 zwei Seiten, 1 noch niemand, 2/3 nur ich (wenig, viel), 4 bis 7 nur ein anderer (wenig, viel; hält er gerade den Stich?). */
  function moonState(g, p) { const { w, got } = g; if (w.nomoon) return 0; let who = -1; let sum = 0; for (let i = 0; i < g.n; i++) if (got[i]) { if (who >= 0 && w.side[i] !== who) return 0; who = w.side[i]; sum += got[i]; } if (who < 0) return 1; const big = sum >= 5 * w.unit ? 1 : 0; if (who === w.side[p]) return 2 + big; return 4 + big + (g.holder >= 0 && w.side[g.holder] === who ? 2 : 0); }
  /** Bewertet alle erlaubten Karten des Sitzes am Zug: CC Karten, CV Werte, CI die benutzten Zeilen. Sieht nur, was dieser Sitz sieht. */
  function rate(g) {
    moves(g); CN = 0; const p = g.turn; const b = p * 4; const { hand, all, led, w } = g; const { lady } = w; const unit = w.unit; const phase = PH[min(g.count, 17)]; const m = moonState(g, p); const mine = hand[b + S] & w.mask; const Q = g.queens <= 0 ? 0 : mine ? 1 : 2;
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
    for (let i = 0, k = 0; i < CN; i++) { let v = 0; for (let j = 0; j < NT; j++) v += TAB[CI[k++]]; CV[i] = v; }
    return CN;
  }
  let HEAT = 5;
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
    _lab: { deep, last, story, likely, guesses, PRICE, heat: (x) => { HEAT = x; }, world, fresh, deal, moves, play, habit, rate, wise, search, burden, name, num, L, CC, CV, CI, NT, get TOP() { return TOP; }, tab: (t) => { if (t) TAB = t; return TAB; } },
  };
};
