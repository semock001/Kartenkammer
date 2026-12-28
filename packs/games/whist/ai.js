/*
 * KI für Whist und seine Verwandten. Ein Motor für alle Spielarten: Er kennt Trumpf oder keinen, umgekehrte Reihenfolge,
 * wertlose Joker, Spiele auf wenige Stiche, den Stapel beim Deutschen Whist und die Gnadenkarte beim Knockout.
 *  Karten spielen: Monte-Carlo-Baumsuche. Vor jedem Durchgang wandern verdeckte Karten zwischen den anderen hin und her,
 *  den Rest spielt sie nach Faustregeln (habit) zu Ende. Jeder denkt dabei an seine eigene Seite.
 *  Bieten, Trumpf wählen, hoch oder tief: Sie spielt jede Möglichkeit in denselben gedachten Verteilungen durch.
 *
 * Karten sind Zahlen: Gruppe × 16 + Höhe, Gruppen C S H D und X (Joker ohne Trumpf). Höher gewinnt immer, auch beim
 * Tiefspiel, denn die Höhe hängt von der Reihenfolge am Tisch ab (book). Eine Hand sind fünf Bitmuster.
 */
export default (kit) => {
  const SUITS = 'CSHDX'; const W = 16; const Q = 5; const K = Q * W; const WAIT = K; const now = () => performance.now(); const RANKS = '23456789TJQKA';
  const G = Uint8Array.from({ length: K + 1 }, (_, c) => c >> 4); const H = Uint8Array.from({ length: K + 1 }, (_, c) => c & 15);
  const count = (x) => { x -= (x >> 1) & 0x55555555; x = (x & 0x33333333) + ((x >> 2) & 0x33333333); return (((x + (x >> 4)) & 0x0f0f0f0f) * 0x01010101) >> 24; };
  const low = (x) => 31 - Math.clz32(x & -x); const high = (x) => 31 - Math.clz32(x); const below = (h) => (1 << h) - 1; const above = (h) => ~((2 << h) - 1); const bySeats = (n, f) => Array.from({ length: n }, (_, i) => f(i));

  /** Nummer jeder Karte je Trumpf und Reihenfolge und zurück. */
  const books = {}; const DECK = kit.buildDeck({ ranks: [...RANKS], jokers: 2 });
  function book(game, mode) { const key = `${mode.trump}${mode.tief}${mode.ass}`; if (books[key]) return books[key]; const num = {}; const name = []; for (const c of DECK) { const x = SUITS.indexOf(game.group(mode, c)) * W + game.height(mode, c); num[c] = x; name[x] = c; } return (books[key] = { num, name, T: mode.trump ? SUITS.indexOf(mode.trump) : -1 }); }

  /* ---------------------------------------------------------- Was ein Ergebnis wert ist */
  const PAIRS = ['klassisch', 'bid', 'minnesota', 'norwegisch'];
  /** Punkte beider Paare, wenn Paar 0 am Ende k Stiche hat. */
  function points(state, k, { bid = state.bid, tief = state.tief, grand = state.grand } = {}) {
    const { art, rules, team } = state; const t = k > 6 ? 0 : 1; const w = t ? 13 - k : k; const out = [0, 0];
    if (art === 'klassisch') out[t] = w - 6;
    else if (art === 'bid') { const m = team[bid.seat]; const own = m ? 13 - k : k; const need = 6 + bid.level; const two = bid.kind === 'n' && rules.ohnewert === 'doppelt' ? 2 : 1; out[m] = own >= need ? (own - 6) * two * (own === 13 && rules.alle === 'doppelt' ? 2 : 1) + (own === 13 && rules.alle === 'sieg' ? 20 : 0) : -bid.level * two - (need - own) * 0.03; }
    else { const nor = art === 'norwegisch'; if (tief) out[1 - t] = (w - 6) * (nor ? 2 : 1); else out[t] = (w - 6) * (nor ? 4 : 1) * (team[grand] === t || rules.gegenwert === 'einfach' ? 1 : 2); } return out;
  }
  /** Punkte als Wert für Paar 0: Das Ziel zu erreichen zählt mehr als jeder Punkt darüber. */
  function rate(state, pts) {
    const { art, ziel, rules } = state; const sum = art === 'klassisch' && rules.rubber ? state.spiel : [0, 1].map((t) => state.sum[state.team.indexOf(t)]); const scale = art === 'norwegisch' ? 16 : art === 'bid' ? 7 : 4; const bonus = scale * 0.45;
    const v = pts.map((p, t) => { const left = ziel - sum[t]; return p > 0 && p >= left ? Math.max(left, 0) + bonus : art === 'bid' && rules.minusende && sum[t] + p <= -ziel ? p - bonus : p; }); return (v[0] - v[1]) / scale;
  }

  /* ---------------------------------------------------------- Lage */
  function world(state, me, game) {
    const { art, team, mode } = state; const n = state.hands.length; const { num, name, T } = book(game, mode); const base = new Int32Array(n * Q); const all = new Int32Array(Q); const own = state.abgelegt === me; const add = (c) => { all[G[c]] |= 1 << H[c]; return c; };
    state.hands.forEach((h, i) => h.forEach((id) => { const c = add(num[id]); base[i * Q + G[c]] |= 1 << H[c]; })); const may = (i) => [...SUITS].map((g) => !state.lim[i][g]); const slots = [];
    for (let i = 0; i < n; i++) if (i !== me) slots.push({ i, may: may(i), cards: state.hands[i].filter((c) => state.known[i][c] !== me && state.offen?.card !== c && !state.shown.includes(c)).map((c) => num[c]) });
    const rest = own ? [] : state.rest.filter((c) => !state.shown.includes(c)).map((c) => add(num[c])); if (!own) for (const c of state.rest) add(num[c]); const yes = [true, true, true, true, true]; if (rest.length) slots.push({ i: -1, may: yes, cards: rest }); const draw = state.teil === 1 ? state.stock.slice(1).map((c) => add(num[c])) : []; if (draw.length) slots.push({ i: -2, may: yes, cards: draw }); const up = state.teil === 1 ? add(num[state.up]) : -1;
    const pair = PAIRS.includes(art); const vor = state.vor === 0 ? 1 : 0;
    return {
      n, me, name, team, T, base, all, slots: slots.filter((x) => x.cards.length), draw, up, teil: state.teil, reset: state.rules.deutschzaehlt === 'zweite', half: state.rules.deutschzaehlt === 'alle' ? 26 : 13, art, pair, low: state.tief, vor, table: pair ? bySeats(14, (k) => rate(state, points(state, k))) : null,
      mate: team.map((_, i) => (pair ? (i + 2) % 4 : -1)), turn: state.turn, acted: state.done, count: state.count, tricks: state.tricks.slice(), each: state.k, dog: team.map((_, i) => (game.isDog(state, i) ? 1 : 0)), in: team.map((_, i) => !state.aus.includes(i)), pet: team.map((_, i) => state.rules.gnade !== 'nie' && !state.hund[i] && !state.gnade[i] && (state.rules.gnade === 'jeder' || !state.gnade.some((x) => x))),
      maker: art === 'bid' ? state.bid.seat : -1, trick: state.trick.map((t) => ({ seat: t.seat, c: num[t.card] })), lean: bySeats(n, () => null),
    };
  }
  /** Was wir aus dem Verhalten der anderen schließen: Wer Trumpf bestimmt hat, hat ihn lang, wer eine Farbe ausspielt, hat davon meist mehr. */
  function infer(w, state) {
    const row = (f) => Float64Array.from({ length: K }, (_, c) => f(G[c], H[c])); const POWER = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0.1, 0.18, 0.28, 0.4];
    for (let i = 0; i < w.n; i++) { if (i === w.me) continue; const led = state.anfang[i] ? SUITS.indexOf(state.anfang[i]) : -1; const call = state.bids[i]; const sign = state.art !== 'minnesota' && state.art !== 'norwegisch' ? 0 : call === 'h' ? 1 : call ? -0.7 : 0; if (led < 0 && !sign && i !== w.maker) continue; w.lean[i] = row((g, h) => (g === led && g !== w.T ? 0.3 : 0) + sign * (POWER[h] || 0) + (i === w.maker ? (g === w.T ? 0.7 + h * 0.03 : (POWER[h] || 0) * (w.T < 0 ? 1.5 : 0.8)) : 0)); }
    if (w.maker >= 0 && w.maker !== w.me) w.away = row((g, h) => (g === w.T ? -3 : -(POWER[h] || 0) * 4));
  }
  /** Lässt verdeckte Karten wandern. Was jemand nicht haben kann, bekommt er nie. */
  function mix(w, steps, rng) {
    const { slots, base, lean } = w; const m = slots.length; if (m < 2) return; const move = (i, c, d) => { if (i >= 0) { base[i * Q + G[c]] ^= 1 << H[c]; base[i * Q + G[d]] ^= 1 << H[d]; } }; const of = (i) => (i >= 0 ? lean[i] : i === -1 ? w.away : null);
    for (let k = 0; k < steps; k++) {
      const a = slots[(rng() * m) | 0]; const b = slots[(rng() * m) | 0]; if (a === b) continue; const p = (rng() * a.cards.length) | 0; const q = (rng() * b.cards.length) | 0; const c = a.cards[p]; const d = b.cards[q]; if (!b.may[G[c]] || !a.may[G[d]]) continue;
      const la = of(a.i); const lb = of(b.i); if (la || lb) { const x = (la ? la[d] - la[c] : 0) + (lb ? lb[c] - lb[d] : 0); if (x < 0 && rng() > Math.exp(x)) continue; } move(a.i, c, d); move(b.i, d, c); a.cards[p] = d; b.cards[q] = c;
    }
  }

  /* ---------------------------------------------------------- Durchgang */
  const L = new Int32Array(Q);
  const fresh = (n) => ({ w: null, n, hand: new Int32Array(n * Q), all: new Int32Array(Q), cnt: new Int32Array(n), tricks: new Int32Array(n), val: new Float64Array(n), wait: false });
  function load(w, g) {
    g.w = w; g.T = w.T; g.hand.set(w.base); g.all.set(w.all); g.turn = w.turn; g.count = w.count; g.acted = w.acted; g.led = -1; g.bestG = 0; g.bestH = -1; g.holder = -1; g.done = false; g.at = 0; g.teil = w.teil; g.active = 0; g.left = 0;
    for (let i = 0; i < w.n; i++) { g.tricks[i] = w.tricks[i]; let c = 0; for (let s = 0; s < Q; s++) c += count(g.hand[i * Q + s]); g.cnt[i] = c; g.left += c; if (c) g.active += 1; } for (const { seat, c } of w.trick) { lay(g, seat, c); if (!g.cnt[seat]) g.active += 1; }
  }
  const beat = (g, s, h) => (s === g.bestG ? h > g.bestH : s === 4 ? false : g.bestG === 4 || s === g.T);
  /** Karte liegt: ausgespielte Farbe und bisher beste Karte. Wertlose Joker bestimmen keine Farbe. */
  function lay(g, p, c) { const s = G[c]; const h = H[c]; if (g.led < 0 && s !== 4) g.led = s; if (g.holder < 0 || beat(g, s, h)) { g.bestG = s; g.bestH = h; g.holder = p; } }
  function moves(g) { const p = g.turn; const b = p * Q; const { hand, led, w } = g; const same = led >= 0 ? hand[b + led] : 0; for (let s = 0; s < Q; s++) L[s] = same ? (s === led ? same : 0) : hand[b + s]; g.wait = !!w.dog[p] && g.cnt[p] === 1 && g.count < w.each - 1; }
  const step = (g) => { do g.turn = g.turn + 1 === g.n ? 0 : g.turn + 1; while (!g.cnt[g.turn]); };
  function play(g, c) {
    const p = g.turn; const { w } = g; if (c !== WAIT) { g.hand[p * Q + G[c]] &= ~(1 << H[c]); g.all[G[c]] &= ~(1 << H[c]); g.cnt[p] -= 1; g.left -= 1; lay(g, p, c); } g.acted += 1; if (g.acted < g.active) { step(g); return; } g.acted = 0; if (g.holder < 0) { step(g); return; }
    const o = g.holder; g.tricks[o] += 1; g.count += 1;
    if (g.teil === 1) { const a = g.at ? w.draw[g.at - 1] : w.up; const b = w.draw[g.at]; g.at += 2; g.hand[o * Q + G[a]] |= 1 << H[a]; g.hand[(1 - o) * Q + G[b]] |= 1 << H[b]; g.cnt[0] += 1; g.cnt[1] += 1; g.left += 2; if (g.at > w.draw.length) { g.teil = 2; if (w.reset) { g.tricks[0] = 0; g.tricks[1] = 0; } } }
    g.led = -1; g.bestH = -1; g.holder = -1; if (!g.left) { finish(g); return; } let k = 0; for (let i = 0; i < g.n; i++) if (g.cnt[i]) k += 1; g.active = k; g.turn = o; if (!g.cnt[o]) step(g);
  }
  function finish(g) {
    g.done = true; const { w, val, tricks, n } = g; if (w.pair) { const v = w.table[tricks[0] + tricks[2] + w.vor]; val[0] = val[2] = v; val[1] = val[3] = -v; return; }
    if (w.art === 'deutsch') { const v = (tricks[0] - tricks[1]) / w.half; val[0] = 0.6 * v + (v > 0 ? 0.4 : v < 0 ? -0.4 : 0); val[1] = -val[0]; return; }
    let top = 0; for (let i = 0; i < n; i++) top = Math.max(top, tricks[i]); let sum = 0; let k = 0; for (let i = 0; i < n; i++) { if (!w.in[i]) continue; val[i] = tricks[i] ? 1 + (tricks[i] === top ? 0.25 : 0) : w.pet[i] ? 0.4 : 0; sum += val[i]; k += 1; } for (let i = 0; i < n; i++) val[i] = w.in[i] ? val[i] - 0.5 * (sum - val[i]) / (k - 1) : 0;
  }

  /* ---------------------------------------------------------- Faustregeln */
  /** Eine vernünftige Karte für g.turn. Damit wird jeder Durchgang zu Ende gespielt. */
  function habit(g, rng) {
    moves(g); let only = -1; let many = 0; for (let s = 0; s < Q; s++) if (L[s]) { many += count(L[s]); only = s * W + low(L[s]); }
    const { w, hand, all, led, T } = g; const p = g.turn; const b = p * Q; const later = g.active - 1 - g.acted; if (g.wait) { const s = G[only]; const h = H[only]; const wins = g.holder < 0 || beat(g, s, h); const up = count(all[s] & ~hand[b + s] & above(h)); return wins && (!later || !up || (s === T && up < 2) || w.each - g.count < 3 && up < 3) ? only : WAIT; } if (many === 1) return only;
    if (w.low) return shy(g, b, later, rng); if (g.teil === 1) return fetch(g, b, rng); if (g.holder < 0) return lead(g, b, rng);
    const pal = w.mate[p]; const mine = g.holder === pal; const x = led >= 0 ? hand[b + led] : 0; const others = all[g.bestG] & ~hand[b + g.bestG]; const firm = !later || (!(others & above(g.bestH)) && (T < 0 || g.bestG === T || count(others) > 2));
    if (x) { const at = led * W; const over = g.bestG === led ? x & above(g.bestH) : 0; if (!over || (mine && firm)) return at + low(x); if (!later) return at + low(over); const top = high(over); const o = all[led] & ~hand[b + led]; const up = count(o & above(top)); if (!up) return at + top; if (mine && g.bestH > 8) return at + low(x); return at + (later === 1 || (up < 2 && rng() < 0.6) || (!w.pair && !g.tricks[p] && rng() < 0.5) ? top : low(x)); }
    if (T >= 0 && L[T] && !(mine && (firm || (g.bestH > 9 && rng() < 0.7)))) { const o = g.bestG === T ? L[T] & above(g.bestH) : L[T]; if (o) return T * W + low(o); } if (led < 0) { let c = -1; for (let s = 0; s < 4; s++) if (L[s] && (c < 0 || high(L[s]) > H[c])) c = s * W + high(L[s]); if (c >= 0) return c; }
    return shed(g, b, rng);
  }
  /** Wertlosestes zum Abwerfen: kleine Karten aus kurzen Farben, nie die höchste einer Farbe. */
  function shed(g, b, rng) { let best = -1; let v = -1e9; const { T } = g; const own = T >= 0 ? count(g.hand[b + T]) : 0; for (let s = 0; s < Q; s++) { if (!L[s]) continue; const h = low(L[s]); if (s === 4) return s * W + h; const o = g.all[s] & ~g.hand[b + s]; const len = count(L[s]); const y = (s === T ? -14 : 0) - h * 0.6 - (o & above(h) ? 0 : 6) - (T < 0 ? len * 0.7 : len * 0.2) + (len === 1 && own ? 2 : 0) - (len === 2 && L[s] >> 11 & 1 ? 1.5 : 0) + rng() * 1.2; if (y > v) { v = y; best = s * W + h; } } return best; }
  function lead(g, b, rng) {
    const { hand, all, T, w, n } = g; const ns = T >= 0 ? count(hand[b + T]) : 0; const foes = T >= 0 ? count(all[T] & ~hand[b + T]) : 0; const drive = ns > 3 || w.team[g.turn] === w.team[w.maker]; let best = -1; let v = -1e9;
    for (let s = 0; s < Q; s++) {
      if (!L[s]) continue; const others = all[s] & ~hand[b + s]; const o = count(others); const len = count(L[s]); const top = high(L[s]); const bot = low(L[s]);
      for (let k = 0; k < 2; k++) {
        const h = k ? top : bot; if (k && top === bot) break; const up = s === 4 ? 9 : count(others & above(h)); let y = rng() * 1.2;
        if (s === T) y += up ? (drive && foes ? (k && up < 2 ? 1.6 : 0.4) : -1.8) - (k && up > 1 ? 1 : 0) : foes ? (drive ? 5 : 1.4) : 1.5;
        else if (!up) y += T < 0 || !foes ? 4 + len * 0.3 : 4.6 - (o < n - 1 ? 3 : o < 2 * n - 3 ? 1.2 : 0); else y += (k ? (up === 1 && len > 2 && T < 0 ? 0.6 : -1.6) : 0) + len * (T < 0 ? 0.5 : 0.22) + (T >= 0 && len < 3 && ns > 1 ? 1.4 : 0) - h * 0.06 - (up === 1 && len > 1 && !k ? 0.8 : 0) - (s === 4 ? 4 : 0);
        if (y > v) { v = y; best = s * W + h; }
      }
    } return best;
  }
  /** Spiel auf wenige Stiche: drunter bleiben, Gefährliches loswerden. */
  function shy(g, b, later, rng) {
    const { hand, all, led } = g; let best = -1; let v = -1e9; const x = led >= 0 ? hand[b + led] : 0; if (x) { const under = x & below(g.bestH); return led * W + (under ? high(under) : later ? low(x) : high(x)); }
    for (let s = 0; s < 4; s++) { if (!L[s]) continue; const others = all[s] & ~hand[b + s]; const o = count(others); if (g.holder < 0) { for (let k = 0; k < 2; k++) { const h = k ? high(L[s]) : low(L[s]); const up = count(others & above(h)); const y = up * 1.1 - (o - up) * 1.2 - (o ? 0 : 9) + rng() * 1.3; if (y > v) { v = y; best = s * W + h; } } } else { const h = high(L[s]); const y = count(others & below(h)) + (count(L[s]) < 3 ? 1.5 : 0) - count(L[s] & 0x1f) * 0.6 - (o ? 0 : 5) + rng() * 1.2; if (y > v) { v = y; best = s * W + h; } } } return best;
  }
  /** Deutsches Whist, erste Hälfte: Der Stich ist so viel wert wie die offene Karte. */
  const price = (T, c) => (G[c] === T ? 0.45 + H[c] * 0.045 : H[c] === 12 ? 0.9 : H[c] === 11 ? 0.6 : H[c] === 10 ? 0.35 : H[c] * 0.015);
  function fetch(g, b, rng) {
    const { T, hand, all, led, w } = g; const gain = price(T, g.at ? w.draw[g.at - 1] : w.up) - 0.3; let small = -1; let v = 9; for (let s = 0; s < Q; s++) if (L[s]) { const c = s * W + low(L[s]); const y = price(T, c) + rng() * 0.06; if (y < v) { v = y; small = c; } }
    if (g.holder < 0) { if (gain < 0.1) return small; let best = small; let x = -1e9; for (let s = 0; s < 4; s++) if (L[s]) { const h = high(L[s]); const o = all[s] & ~hand[b + s]; const y = gain * (1 - Math.min(1, count(o & above(h)) * 0.28)) - price(T, s * W + h) * 0.45 + rng() * 0.05; if (y > x) { x = y; best = s * W + h; } } return x > -0.1 ? best : small; }
    if (gain <= 0) return small; const over = led >= 0 && L[led] && hand[b + led] ? (g.bestG === led ? L[led] & above(g.bestH) : 0) : 0; if (over) { const c = led * W + low(over); return price(T, c) < gain + 0.45 ? c : small; } if (hand[b + led]) return small; const o = T >= 0 && L[T] ? (g.bestG === T ? L[T] & above(g.bestH) : L[T]) : 0; return o && price(T, T * W + low(o)) < gain + 0.2 ? T * W + low(o) : small;
  }

  /* ---------------------------------------------------------- Baumsuche */
  const SIZE = 16000; const R = K + 1; let kids; let seen; let won; let could; let used = 1;
  function reset() { if (!kids) { kids = new Int32Array(SIZE * R); seen = new Int32Array(SIZE); won = new Float64Array(SIZE); could = new Int32Array(SIZE); } kids.fill(0, 0, used * R); seen.fill(0, 0, used); won.fill(0, 0, used); could.fill(0, 0, used); used = 1; }
  /** Von Karten, zwischen denen nichts Fremdes liegt, bleibt nur die kleinste. */
  function thin(g, s) { const own = g.hand[g.turn * Q + s]; let others = g.all[s] & ~own; if (g.holder >= 0 && g.bestG === s) others |= 1 << g.bestH; let out = 0; let last = -1; for (let x = L[s]; x; x &= x - 1) { const h = low(x); if (last < 0 || others & below(h) & above(last)) out |= 1 << h; last = h; } return out; }
  function search(w, rng, { rounds, ms, steps = 8 }) {
    reset(); const g = fresh(w.n); const path = []; const actor = []; const stop = now() + ms; mix(w, 40, rng);
    for (let n = 0; n < rounds; n++) {
      if ((n & 31) === 31 && n > 90 && now() > stop) break; mix(w, steps, rng); load(w, g); path.length = 0; actor.length = 0; let node = 0; let grown = false;
      while (!g.done) {
        if (grown || used >= SIZE - 2) { play(g, habit(g, rng)); continue; } moves(g); const p = g.turn; let best = -1; let score = -1e9; let kid = 0;
        const look = (c) => { const k = kids[node * R + c]; let v; if (!k) v = 50 + rng(); else { could[k] += 1; v = won[k] / seen[k] + 0.3 * Math.sqrt(Math.log(could[k] + 1) / seen[k]); } if (v > score) { score = v; best = c; kid = k; } };
        if (g.wait) look(WAIT); for (let s = 0; s < Q; s++) for (let x = L[s] && thin(g, s); x; x &= x - 1) look(s * W + low(x));
        if (!kid) { kid = used++; kids[node * R + best] = kid; could[kid] = 1; grown = true; } path.push(kid); actor.push(p); node = kid; play(g, best);
      }
      for (let i = 0; i < path.length; i++) { seen[path[i]] += 1; won[path[i]] += g.val[actor[i]]; }
    }
    const list = []; for (let c = 0; c < R; c++) { const k = kids[c]; if (k && seen[k]) list.push({ c, n: seen[k], mean: won[k] / seen[k] }); } return list.sort((a, b) => b.n - a.n);
  }

  /* ---------------------------------------------------------- Vor dem ersten Stich */
  /** Verteilt alles, was me nicht kennt, neu: Hände und Rest als Namen. */
  function dealer(state, me, rng) {
    const sure = new Set([...state.shown]); const open = [...state.hands.flatMap((h, i) => (i === me ? [] : h)), ...state.rest].filter((c) => !sure.has(c)).sort(); const need = state.hands.map((h, i) => (i === me ? 0 : h.filter((c) => !sure.has(c)).length));
    return () => { for (let i = open.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = open[i]; open[i] = open[j]; open[j] = t; } let at = 0; const hands = state.hands.map((h, i) => (i === me ? h : [...h.filter((c) => sure.has(c)), ...open.slice(at, at += need[i])])); return { hands, rest: open.slice(at) }; };
  }
  /** Spielt eine Verteilung nach Faustregeln zu Ende. */
  function run(w, g, hands, num, first, dice) { w.base.fill(0); w.all.fill(0); hands.forEach((h, i) => { for (const id of h) { const c = num[id]; w.base[i * Q + G[c]] |= 1 << H[c]; } }); for (let i = 0; i < w.n; i++) for (let s = 0; s < Q; s++) w.all[s] |= w.base[i * Q + s]; w.turn = first; load(w, g); while (!g.done) play(g, habit(g, dice)); }
  const blank = (state, extra) => ({ n: state.hands.length, team: state.team, base: new Int32Array(state.hands.length * Q), all: new Int32Array(Q), trick: [], count: 0, acted: 0, teil: 0, vor: 0, tricks: state.hands.map(() => 0), dog: state.hands.map(() => 0), mate: state.team.map((_, i) => (i + 2) % 4), pair: true, table: bySeats(14, () => 0), maker: -1, T: -1, low: false, each: 13, ...extra });
  /** Legt nach der Blinden alles bis auf zwölf Karten weg: erst wertlose Joker, dann Kleines aus kurzen Farben. first: Farbe, die zuerst weg soll. */
  function drop(cards, { num, T }, k, first = -1) {
    const len = [0, 0, 0, 0, 0]; const mask = [0, 0, 0, 0, 0]; for (const id of cards) { len[G[num[id]]] += 1; mask[G[num[id]]] |= 1 << H[num[id]]; }
    const value = (id) => { const c = num[id]; const s = G[c]; const h = H[c]; if (s === 4) return -9; if (s === T) return 100 + h; const m = mask[s]; const top = h === 12 ? 30 : h === 11 ? (m >> 12 & 1 ? 24 : len[s] > 1 ? 11 : 6) : h === 10 && m >> 11 & 3 ? 9 : h === 9 && m >> 10 & 7 ? 4 : 0; return top + h * 0.15 + len[s] * (T < 0 ? 3 : 0.9) - (s === first && h < 12 ? 9 : 0); };
    return cards.slice().sort((a, b) => value(a) - value(b)).slice(0, k);
  }
  /** Welche Farben lohnen den Versuch? Grobe Stärke von zwölf Karten bei diesem Trumpf. */
  function power(hand, { num, T }) { let v = 0; const len = [0, 0, 0, 0, 0]; for (const id of hand) { const c = num[id]; const s = G[c]; const h = H[c]; len[s] += 1; v += s === 4 ? 0 : s === T ? 0.75 + (h > 9 ? (h - 9) * 0.12 : 0) : h === 12 ? 1 : h === 11 ? 0.6 : h === 10 ? 0.25 : 0; } for (let s = 0; s < 4; s++) if (T < 0) v += Math.max(0, len[s] - 4) * 0.5; return v; }

  const MIN = 24;   // so viele Verteilungen sind es immer, auch wenn die Uhr auf einem langsamen Gerät schon abgelaufen ist
  /** Faustregel: Stiche des Paars aus der Blattstärke, als Häufigkeit. Die Geraden stammen aus 250 durchgespielten Blättern und liegen im Schnitt 0,4 Stiche daneben, so genau wie 17 Stichproben. */
  function thumb(hand, b) { const [mean, wide] = b.T < 0 ? [6.25 + 0.652 * power(hand, b), 2.2] : [5.34 + 0.707 * power(hand, b), 1.77]; const out = bySeats(14, (k) => Math.exp(-0.5 * ((k - mean) / wide) ** 2)); const all = out.reduce((x, y) => x + y, 0); return out.map((v) => 17 * v / all); }
  /** Wie oft holt mein Paar mit diesem Trumpf wie viele Stiche? Liefert je Möglichkeit eine Häufigkeit über 0 bis 13. Beim Bieten zählt die Faustregel mit, je mehr Verteilungen, desto weniger. */
  function chances(state, me, game, modes, rng, ms, most) {
    const next = dealer(state, me, rng); const g = fresh(4); const list = modes.map((mode) => { const b = book(game, mode); return { mode, b, hist: state.phase === 'bieten' ? thumb(state.hands[me], b) : bySeats(14, () => 0), w: blank(state, { T: b.T, maker: me }) }; }); const stop = now() + ms; let k = 0;
    for (; k < most && (k < MIN || now() < stop); k++) { const { hands, rest } = next(); const seed = (rng() * 2 ** 31) | 0; for (const x of list) { const full = state.phase === 'bieten' ? [...hands[me], ...rest] : hands[me]; const away = drop(full, x.b, full.length - 12); run(x.w, g, hands.map((h, i) => (i === me ? full.filter((c) => !away.includes(c)) : h)), x.b.num, me, kit.makeRng(seed)); x.hist[g.tricks[me] + g.tricks[(me + 2) % 4] + 1] += 1; } }
    for (const x of list) { const all = x.hist.reduce((a, b) => a + b, 0); x.hist = x.hist.map((v) => v / all); } return list;
  }
  /** Wert eines Gebots für mein Paar bei dieser Häufigkeit der Stiche. */
  function worth(state, me, bid, hist) { let v = 0; const m = state.team[me]; for (let k = 0; k < 14; k++) if (hist[k]) { const x = rate(state, points(state, m ? 13 - k : k, { bid: { ...bid, seat: me } })); v += hist[k] * (m ? -x : x); } return v; }
  const modesFor = (state, hand, game, kinds, all) => { const { ass } = state.rules; const pick = (tief) => [...'CSHD'].map((trump) => ({ trump, tief, ass })).sort((a, b) => power(hand, book(game, b)) - power(hand, book(game, a))).slice(0, all ? 4 : 2); return [...(kinds.includes('h') ? pick(false) : []), ...(kinds.includes('t') ? pick(true) : []), ...(kinds.includes('n') ? [false, true].map((tief) => ({ trump: null, tief, ass })) : [])]; };
  const kindOf = (mode) => (!mode.trump ? 'n' : mode.tief ? 't' : 'h');
  /** So oft wird ein Gebot dieser Höhe von einem Späteren übertroffen, und so viel ist es im Schnitt wert, wenn ein anderer spielt. */
  const OVER = [0, 0, 0, 0.42, 0.24, 0.1, 0.03, 0]; const USUAL = [0, 0, 0, 0.45, 0.42, 0.22, 0, -0.2];
  function bidding(state, me, game, ids, rng, { bidMs, deals, noise }) {
    const bids = ids.filter((x) => x.startsWith('bid:')).map((id) => ({ id, ...game.parse(id.slice(4)) })); if (!bids.length) return ids[0]; const kinds = [...new Set(bids.map((b) => b.kind))]; const list = chances(state, me, game, modesFor(state, state.hands[me], game, kinds), rng, bidMs, deals);
    const later = state.queue.length - 1; const side = (i) => (state.team[i] === state.team[me] ? 1 : -1); const now0 = state.bid ? side(state.bid.seat) * USUAL[state.bid.level] : 0;
    // Passen: Entweder bleibt es beim letzten Gebot, oder ein Späterer übernimmt. Zwei der drei anderen sind Gegner
    const pass = now0 + (state.bid ? 0 : later ? -0.1 : 0); let best = ids.includes('passen') ? { id: 'passen', v: pass } : { id: bids[0].id, v: -9 };
    for (const b of bids) { let own = -9; for (const x of list) if (kindOf(x.mode) === b.kind) own = Math.max(own, worth(state, me, b, x.hist)); const keep = (1 - OVER[b.level]) ** later; const v = keep * own + (1 - keep) * -0.13 - 0.04 * (b.level - 3) + (noise ? (rng() - 0.5) * noise : 0); if (v > best.v + (best.id === 'passen' ? 0.02 : 0)) best = { id: b.id, v }; } return best.id;
  }

  /** Hoch oder tief: jeder Ausgang in denselben Verteilungen. Wer noch nicht dran war, entscheidet nach seinen hohen Karten. */
  const strong = (hand) => hand.reduce((v, c) => v + [4, 3, 2, 1][['A', 'K', 'Q', 'J'].indexOf(c[1])] || v, 0);
  /** Vorteil von „hoch“ gegenüber „tief“. */
  function edge(state, me, game, rng, { bidMs, deals }) {
    const next = dealer(state, me, rng); const { num } = book(game, game.PLAIN); const g = fresh(4); const seats = game.order(state); const w = blank(state); const nor = state.art === 'norwegisch'; const limit = nor ? 14 : 12; const stop = now() + bidMs; const sum = [0, 0]; let k = 0; const said = state.bids.map((b) => !!b); const tab = {}; const table = (key, extra) => (tab[key] ||= bySeats(14, (x) => rate(state, points(state, x, extra))));
    for (; k < deals && (k < MIN || now() < stop); k++) { let hands; for (let t = 0; t < 8; t++) { ({ hands } = next()); if (!seats.some((i) => i !== me && said[i] && strong(hands[i]) > limit)) break; } const seed = (rng() * 2 ** 31) | 0; const wish = hands.map((h, i) => (i === me || said[i] ? false : strong(h) >= limit)); [true, false].forEach((up, j) => { const caller = seats.find((i) => (i === me ? up : wish[i])); const low1 = caller === undefined; w.low = low1; w.table = low1 ? table('t', { tief: true }) : table(caller, { tief: false, grand: caller }); run(w, g, hands, num, low1 ? seats[0] : (caller + 3) % 4, kit.makeRng(seed)); sum[j] += g.val[me]; }); }
    const rule = nor ? 0.085 * (strong(state.hands[me]) - 12.4) : 0.04 * (strong(state.hands[me]) - 12); return (sum[0] - sum[1] + 10 * rule) / (k + 10);   // auch hier zählt eine Faustregel wie zehn Verteilungen mit
  }
  const highLow = (state, me, game, rng, skill) => (edge(state, me, game, rng, skill) + (skill.noise ? (rng() - 0.5) * skill.noise : 0) > 0 ? 'hoch' : state.art === 'norwegisch' ? 'passen' : 'tief');
  /** Knockout: Trumpf nach Durchspielen aller vier Farben. */
  function pickTrump(state, me, game, rng, { bidMs, deals, noise }) {
    const next = dealer({ ...state, shown: [] }, me, rng); const g = fresh(state.hands.length); const list = [...'CSHD'].map((x) => ({ x, v: 0, b: book(game, { ...game.PLAIN, trump: x }), w: null })); const probe = { ...state, phase: 'spiel', turn: me, trick: [], done: 0 }; for (const x of list) x.w = { ...world({ ...probe, mode: { ...game.PLAIN, trump: x.x } }, me, game) }; const stop = now() + bidMs;
    for (let k = 0; k < deals && (k < MIN || now() < stop); k++) { const { hands } = next(); const seed = (rng() * 2 ** 31) | 0; for (const x of list) { run(x.w, g, hands, x.b.num, me, kit.makeRng(seed)); x.v += g.val[me] + (noise ? (rng() - 0.5) * noise : 0); } } return list.sort((a, b) => b.v - a.v)[0].x;
  }
  /** Weglegen nach der Blinden: einige Pläne (Farbe zuerst loswerden) in festen Verteilungen verglichen, damit jeder Klick zum selben Plan gehört. */
  function discard(state, me, game, plans) {
    const b = book(game, state.mode); const hand = state.hands[me].slice().sort(); const list = [-1, 0, 1, 2, 3].filter((s) => s !== b.T).slice(0, plans).map((s) => drop(hand, b, state.weg, s)); if (list.length === 1) return list[0]; const rng = kit.makeRng(77); const next = dealer(state, me, rng); const g = fresh(4); const w = blank(state, { T: b.T, maker: me }); const sum = list.map(() => 0);
    for (let k = 0; k < 60; k++) { const { hands } = next(); const seed = (rng() * 2 ** 31) | 0; list.forEach((away, j) => { run(w, g, hands.map((h, i) => (i === me ? hand.filter((c) => !away.includes(c)) : h)), b.num, me, kit.makeRng(seed)); sum[j] += g.tricks[me] + g.tricks[(me + 2) % 4]; }); } return list[sum.indexOf(Math.max(...sum))];
  }

  const SKILL = { 1: { deals: 14, bidMs: 40, noise: 0.4, plans: 1 }, 2: { rounds: 130, ms: 90, deals: 60, bidMs: 60, noise: 0, plans: 1 }, 3: { rounds: 9000, ms: 110, deals: 900, bidMs: 110, noise: 0, plans: 5 } };
  return {
    top: 4,
    choose({ seat, level = 2, rng, legal, sample, game, ms = 1200 }) {
      if (legal.length === 1) return legal[0].id; const state = sample(); const skill = level > 3 ? { ...SKILL[3], ms: ms * 0.85, bidMs: ms * 0.85, rounds: 60000, bid: 9000, deals: 9000 } : SKILL[level] || SKILL[2]; const ids = legal.map((a) => a.id); const can = (id) => ids.includes(id); const { phase } = state;
      if (phase === 'bieten') return bidding(state, seat, game, ids, rng, skill); if (phase === 'wahl' || phase === 'ansage') return highLow(state, seat, game, rng, skill);
      if (phase === 'trumpf') { if (state.art === 'knockout') return `trumpf:${pickTrump(state, seat, game, rng, skill)}`; const list = chances(state, seat, game, modesFor(state, state.hands[seat], game, [state.bid.kind], true), rng, skill.bidMs, skill.deals); const top = list.map((x) => ({ x, v: worth(state, seat, state.bid, x.hist) })).sort((a, b) => b.v - a.v)[0].x.mode; return top.trump ? `trumpf:${top.trump}` : `richtung:${top.tief ? 'tief' : 'hoch'}`; }
      if (phase === 'ablegen') { const plan = discard(state, seat, game, skill.plans); const wahl = state.wahl[seat]; const wrong = wahl.find((c) => !plan.includes(c)); if (wrong) return `wahl:${wrong}`; const more = plan.find((c) => !wahl.includes(c)); return more ? `wahl:${more}` : 'weg'; }
      const w = world(state, seat, game); if (level > 2) infer(w, state); const id = (c) => (c === WAIT ? 'warten' : `play:${w.name[c]}`);
      if (level === 1) { if (rng() < 0.3) return rng.pick(ids); const g = fresh(w.n); mix(w, 20, rng); load(w, g); const x = id(habit(g, rng)); return can(x) ? x : ids[0]; }
      const best = search(w, rng, level === 2 && !w.pair ? { ...skill, rounds: 45 } : skill)[0]; const x = best && id(best.c); return can(x) ? x : ids[0];
    },
    /** Nur für Tests und Messungen. */
    _lab: { SKILL, OVER, W, K, WAIT, book, world, infer, fresh, load, moves, play, habit, mix, search, chances, thumb, drop, highLow, edge, discard, points, rate, strong, L },
  };
};
