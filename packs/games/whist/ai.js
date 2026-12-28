/*
 * KI für Whist und seine Verwandten. Ein Motor für alle Spielarten: Er kennt Trumpf oder keinen, umgekehrte Reihenfolge,
 * wertlose Joker, Spiele auf wenige Stiche, den Stapel beim Deutschen Whist und die Gnadenkarte beim Knockout.
 *  Karten spielen: Monte-Carlo-Baumsuche. Vor jedem Durchgang wandern verdeckte Karten zwischen den anderen hin und her,
 *  den Rest spielt sie nach Faustregeln (habit) zu Ende. Jeder denkt dabei an seine eigene Seite.
 *  Bieten, Trumpf wählen, hoch oder tief: Sie spielt jede Möglichkeit in denselben gedachten Verteilungen durch.
 *  Stufe 4 („Profi“) hat eine gelernte Spielweise (gauge): eine Tabelle, die jede Karte nach dem bewertet, was der Sitz sieht. Damit
 *  spielen alle in den gedachten Partien, auch beim Bieten. Damit prüft sie, welche Verteilungen zu den gelegten Karten passen (guesses),
 *  und sucht weiter (deep): Jede erlaubte Karte bekommt dieselben Verteilungen, das macht den Vergleich ruhig.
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
      log: null, num, none: Int32Array.from({ length: n }, (_, i) => [...SUITS].reduce((x, g, k) => x | (state.lim[i][g] ? 1 << k : 0), 0)), first: Int32Array.from({ length: Q }, () => -1),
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
  const fresh = (n) => ({ w: null, n, hand: new Int32Array(n * Q), all: new Int32Array(Q), cnt: new Int32Array(n), tricks: new Int32Array(n), val: new Float64Array(n), none: new Int32Array(n), first: new Int32Array(Q), wait: false });
  function load(w, g) {
    g.w = w; g.T = w.T; g.hand.set(w.base); g.all.set(w.all); g.turn = w.turn; g.count = w.count; g.acted = w.acted; g.led = -1; g.bestG = 0; g.bestH = -1; g.holder = -1; g.done = false; g.at = 0; g.teil = w.teil; g.active = 0; g.left = 0; if (w.none) { g.none.set(w.none); g.first.set(w.first); } else { g.none.fill(0); g.first.fill(-1); }
    for (let i = 0; i < w.n; i++) { g.tricks[i] = w.tricks[i]; let c = 0; for (let s = 0; s < Q; s++) c += count(g.hand[i * Q + s]); g.cnt[i] = c; g.left += c; if (c) g.active += 1; } for (const { seat, c } of w.trick) { lay(g, seat, c); if (!g.cnt[seat]) g.active += 1; }
  }
  const beat = (g, s, h) => (s === g.bestG ? h > g.bestH : s === 4 ? false : g.bestG === 4 || s === g.T);
  /** Karte liegt: ausgespielte Farbe und bisher beste Karte. Wertlose Joker bestimmen keine Farbe. */
  function lay(g, p, c) { const s = G[c]; const h = H[c]; if (g.led < 0 && s !== 4) g.led = s; if (g.holder < 0 || beat(g, s, h)) { g.bestG = s; g.bestH = h; g.holder = p; } }
  function moves(g) { const p = g.turn; const b = p * Q; const { hand, led, w } = g; const same = led >= 0 ? hand[b + led] : 0; for (let s = 0; s < Q; s++) L[s] = same ? (s === led ? same : 0) : hand[b + s]; g.wait = !!w.dog[p] && g.cnt[p] === 1 && g.count < w.each - 1; }
  const step = (g) => { do g.turn = g.turn + 1 === g.n ? 0 : g.turn + 1; while (!g.cnt[g.turn]); };
  function play(g, c) {
    const p = g.turn; const { w } = g; if (c !== WAIT) { g.hand[p * Q + G[c]] &= ~(1 << H[c]); g.all[G[c]] &= ~(1 << H[c]); g.cnt[p] -= 1; g.left -= 1; if (g.led >= 0 && G[c] !== g.led) g.none[p] |= 1 << g.led; const lead = g.led < 0; lay(g, p, c); if (lead && g.led >= 0 && g.first[g.led] < 0) g.first[g.led] = p; } g.acted += 1; if (g.acted < g.active) { step(g); return; } g.acted = 0; if (g.holder < 0) { step(g); return; }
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
  function reset() { if (!kids) { kids = new Int32Array(SIZE * R); seen = new Int32Array(SIZE); won = new Float64Array(SIZE); could = new Int32Array(SIZE); paid = new Float64Array(SIZE * 8); } paid.fill(0, 0, used * 8); kids.fill(0, 0, used * R); seen.fill(0, 0, used); won.fill(0, 0, used); could.fill(0, 0, used); used = 1; }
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

  /* ---------------------------------------------------------- Gelernte Spielweise (Stufe 4) */
  /*
   * Eine Karte bekommt die Summe weniger Zahlen aus einer Tabelle: je Blickwinkel eine Zeile. Die Tabelle stammt aus einigen Tausend
   * Partien der Suche gegen sich selbst. Damit spielen alle in den gedachten Partien, und damit prüft Stufe 4, ob ein Blatt zu dem passt, was sein Besitzer gelegt hat.
   */
  const GELERNT = [0.040217, '/QcVF/4EBAMCAv/8AAL7AAb8//wA+fb1+wMFDv4DBwMBBAP4BwH1/Ab8+/oI9vXyAgAIBQEDAQYCAv4B/wL/AAEA//cH//X1/QIACQL9/AP0/wP//gL/+QMA+vcD+/XzAAEDA/sEBAYFAQMDAQAGAAL++/sE/Pj5BAQFCgQDBgkAAgYEAAEDAP0A//v//vsA+P8FBQ8JCQUGBQMG/wIDA/z8//379fH27AH08/8CAv4D/wQDBfkDAQX9/QQQAfwB+vv8/f7/Af3+/wIBBQEBAQQCAf0JAfgA/P0B+AH++/8EAf0I9vz6AQP69fz//fbvAwEF/gcBBwr4/AL/AQABBf8C+vv6//r2BQwICAEGDA0JAQkK/wAFAQIA/vr9+/v+7BAuLOMCD0r38RM1/fQBMf4L+vcV8M6UCP3t/fT5EPQLCvjv8AAAGPkACAUY7fYEFP/1+Az49AIQ+f765AAMCNkOCgYRAff7/Bjl7Afy+wn+/QIJ5vcC8/4D/PQRAwUDAgb5Bv4L+/sJ+wkDBv8CAwH9BQIA+QMAFgD6CPH/AwIK/goB+PcFAez7/gX1CAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA+fH7AAAF9vsD//sCAAMB/gf9//oFDQb9BwkEBPsC/gABAfz/A//+AP7//AIEAgP2BQT6//sF/wEE+fgDAP4CAQAAAPsGCAf49AEAAf0BAQEC/wH+AQAB/gAAAP8DBP/9/PwCAwIC/gIJ/gIAAAL//wgAAAAAAfn4AQP/APz6Awb+/QABBgEE/gID/f0DBf0AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMA+/b17AAIAfv39e4ABwH6+fXsAAgC+/z59AAIAvz9+fAABgD+/fv5AAQBAQMAAAADAwMDBQAAAwQECQkFAP4BCAwMCgD7AQQMDBAA+/3/CAoNAPz7/QQICgD++Pz4+v0AB/v49vr4AAED/fj5+wABAv37+/gA/v77+/wAAP39/f3+/wABAAAABQYA/v4AAAYHAAIAAwADBgADAQEACQkAAgME/gUHAAYBAwAGEAAF/gH+AQYA7vsSAwMDAO3/AAEHxwDx9PEFDgYA/woEBgkNABH8BwIK+wAF9vzvBQIA9Pf8/AwaAP3z/fj8GQDnBAACBjgA/Qj59AcbAPjt//3+KQALAPD1+wkAEAoN0+74AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB/wEEAf8A8gUEBQACAAz6+QUDAQD+AQIDAwEA+Qb8BQECAAQC+wIC/gAHAAkC/gEAAwP//P/8AAn+/f/7/wAHAPf4/voABAn9+/j7AA0G/fL++wAFA/b7Av4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHAAK+P7/BQUHBQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABoAAw/5CfQJ/wX4AAbsCAEF9AbzAAAAAAAAAAAAAAAAAAAAAAAAAAATAAIG+wX6A/QG9gAD/wcCBwIE/vkABPoF+wf8Bv0AAAAAAAAAAAAAFAAD//kC+QP0A/sA/wMC/wUEAAMAAAP+Bf8DAf/9/QD//AX9BAED+A0AAvz7/P3/9v36AAEF/fkAAwIB/gAA/gD/AwIDAfwA/gUA/wcBBf0QAAP/BQX/DvwL/AD8BQL9AP38BPoA/gUDAQIBAwH4APv8/v/9CQf8CgAB/gT+AwYD/QAAAgED/wEHAv7+AP0E/wL/Af79/gD9A/8G/wUC/AIA/fz+AQH5APz7AP8DAAEA8v0H+wAAAQEAAPsBBv4A/v8ABAD3AQb4APcE/vYA9fz89wAACAL2AggDA/oA/gMB/gECAAP6AP0HAfsD/wYJ8gD0/vn7++/89vYA+wT+C/v7/fn8AP4EAQMA/P73AAAA/QP9AvkDBVYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/AAAAAAAAAAAA8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMAAAAAAAAAAAAPEAAAAAAAAAAAD/AAAAAAAAAAAAAAAAAAAAAAAAACMAAAAAAAAAAAD8AAAAAAAAAAAA+gAAAAAAAAAAAOUAAAAAAAAAAAD6AAAAAAAAAAAABwAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAwAAAAAAAAAAAAYAAAAAAAAAAAD4AAAAAAAAAAAACAAAAAAAAAAAAPkAAAAAAAAAAAAPAAAAAAAAAAAA9wAAAAAAAAAAAAAAAAAAAAAAAADRAAAAAAAAAAAABQAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAzQAAAAAAAAAAAPYAAAAAAAAAAAAAAAAAAAAAAAAA/QAAAAAAAAAAAMsAAAAAAAAAAAD1AAAAAAAAAAAAAwAAAAAAAAAAAPUAAAAAAAAAAADkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA9QAAAAAAAAAAABgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP4AAAAAAAAAAAD7AAAAAAAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAAAAAAAA/QAAAAAAAAAAAAAAAAAAAAAAAAD2AAAAAAAAAAAA/QAAAAAAAAAAAP8AAAAAAAAAAAD3AAAAAAAAAAAA/QAAAAAAAAAAAPUAAAAAAAAAAAD7AAAAAAAAAAAAAQAAAAAAAAAAAAkAAAAAAAAAAAAJAAAAAAAAAAAA/wAAAAAAAAAAAPwAAAAAAAAAAAD+AAAAAAAAAAAAAQAAAAAAAAAAAPUAAAAAAAAAAAD+AAAAAAAAAAAAAgAAAAAAAAAAAAEAAAAAAAAAAAACAAAAAAAAAAAAAwAAAAAAAAAAAAYAAAAAAAAAAAAWAAAAAAAAAAAACAAAAAAAAAAAAA0AAAAAAAAAAAAEAAAAAAAAAAAAJ/f8+88IAgHbAQL72QAN/wAAAgwAAADxAAAA9wAAAP4z6PrwAQ4E/wUIBv4CCgYAAAAAAAAAAAAAAAAAAAAAABjW/t0XDwXzHQQBAgEDAAEAAAAAAAAAAAAAAAAAAAAAI/76Ba8NAhTiBPkT+Af8EAAAAAAAAAAAAAAAAAAAAAA26/z67hL8GvEBABQA/wD8AAAAAAAAAAAAAAAAAAAAAA/4+/oAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAARgAAAOkAAADsAAAA5gAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA7QAAAAkAAAADAAAABwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAv3y8ff8/wABAgAA+v79/v8DAgEDBAQCAP/76QYNA/sIDP39CA38+QUI/vgJDAP9AOnxAwMB9vr/DPQAAQIGBAEJBQgB/QMLAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAD/wEDAv0AAwD7AAIB/QAA//0AAgD/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABwH4+QP/+fkFBv76AwD7+AMB//sFAv7/AP37+woC+gILC/7+AwP3/AMF+/4HBf8E9ebi/QT5+wUDCwAK/gEACgIKBAgC9wYSAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD9AQIEAwEBAQH+AAEA/AAA/QAAAP7/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABQL9/w4B/vsJBAH8AwH9+gMB//4GAgIBAPr5ARL8/QIE/fv///r1/Qb5+/7/AAAE4uDUAwsD/gQHCBELFAQDAQj//wf/+QEJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgMC///9/fsDA/0BAgL//QQAAP0D//8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAf3+AAUBA/8HAQQBA/8B/wUAAwEGAQMG/vwCCQf7/QIF+v0A/fb1/vr5///2+wMG6wDxJQEHBgUD9wkB+P8E8wH5Cgb2+gX+AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA///+8wb7AAAH/wAEAf4BBQb/AP4CAP//AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA+/4CBwIBBf4C/QP+A/7/AgL/AwQB/wMF9wEIBff3Bwb29AIH+vT+Avj8AgL9AAcJBRshEwACEvz49Qv17PwC/fL99PD8Bvr4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/xDxAAED+gEA+/v+BAED/gL6AQMG//8DAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA+wADFgD/A//7/QAD/fz+/AD8AAH7/AIFAQgDEuv/BfT3+Qj39f0F+PYBCQgGAw0EGDAWLe7wCf7w9Ovx+/v46g/1/voG/gL2AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAfoIAPv9+AH/CP/9A///Af4E/AL/AwUAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/QodAAAB9AD5//QA9AP8APsA/ADzBAMADQMKAP3+9AD+Av0ABf7/AAUDBQAE/wIA9vZJAAb45AAJ//AABAffAAIEAgDxCgIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABvb4AAQNBgAB/wIA7QMAAAYBAAD8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAwUHBtbyGGgIAvLxD/308Qft8wIJC/v7DAX7+f3+9fwKB/n4AwEA//D7+AENB/z3AwAFBwAAAAAAAAAAB/n2+gAAAAAAAAAAB/34+gAAAAAAAAAAAv3+AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/fH6/AD8/QIABAsKCvHq5+jo7efp6/D1+gD66e/u7PLz8/f1/wAA+ff39/j8+v38AQAAAPX6+/v4AAD8AgMGEgDyCP7/AwH/AgYKEAAA+AQA//0CAgAFDgAAAP78/f4BAQEECAAAAAD6/Pv9CfYQAgEHFAAABxESHgsTDhQXHQAAABMSCg8MCQ0SGAAAAAAEAwcFCQkKDQAAAAAA7/sGCP0BAgQB/Pv9/uzn3enl6Ofl6evr7Af29/X08fHw9PLv8AMD9/Pz9Pb7+fr5+wIDAAX/APkC/f75AAsOCwD9/v77APsGBwkICx4A8/v6+vr/BAYEDgMHAP/+/Pz/BgAHAwABAAD//wIA/fwA/fsLCgAADw4RDR0VEBIcGBIAAAoPERgHBBMQEQMCAAANBAsGDAoPBQEAAAAAAfoD9Pnv/PsK8PLu5+7w8OncBNrX7+zs7vv96ubYDuH2/97n7QAA8wX9+PkA/f3zCAAAAADoCwgI8gT48O8EGAD9/usaAwQODxckCwAA/f0QIxf9FAQGFgAAAPwD7gABCvr/DgAAAAAXDh4FCBcR8SYMLwAAFvf+DgsJECQPFAAAAAb5CBMG+wgJEQAAAAD9/wARBAH2BQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB+v8B/P4C/vj7+Qf/+f/6/wf4CPT7CwACBf8J+P0H+vwC/gAA/foEAAYC/gL9+gAAAAD+/wD9AgT3+gQB9AD+BQIEAv8ABPv+AQAA/AUAAf8CAP4C/wAAAAX9AAUI//z/AAAAAAAAAAb+AwIHDgD/BAAAAAAD+gADAAMCAgAAAAAAAAD//AEAAQAAAAAB/gABAgABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA6/4MAAAAAAAAAPADAAAAAAAAAAMDAAAAAAAACfkBAAAAAAAAAAYBAAAAAAAADvkAAAAAAAAA6ff6BwT/9v4HAO30AAIEAP0DAAwDAAgAAAAAFwbxDPntAAAAAAv+AP7+AAAAFhD6BwD0BgAA4vYAAAAA7wIPAOj1AAAAAPsHAAoJAAAAAPsFAwIOAAAA9wUDAAENAAAAAAIE/gwOAAAA8f0LwwIgAAAAAAAAAO4MAAAAAAAAAPsKAAAAAAAAEvEEAAAAAAAAAAEGAAAAAAAAG/IEAAAAAAAA4fcCAP0B7QMQAPnxAAD+APIEAAn7AAP5AAAAEwX+BwL+AAAAAAIGAAX8AAAACRj5Evv0CgAAsvILAAAA2Q4iANnvAAAAAPsVABoWAAAAAP4LAxMMAAAA6foGAAIJAAAAAAAB9Q8nAAAA5wgGGwb0AAAAAAAAAAcFAAAAAAAAAPn9AAAAAAAABgX5AAAAAAAAAAEBAAAAAAAA4f8EAAAAAAAACQIHAAL7+wEAAAIJAAD+AAH5AAD9AP8LAAAA/AED8f4DAAAAAAAAAP0CAAAA9fP+CQABCwAAGgoFAAAAEf3uAAsQAAAAAAP0APbyAAAAAAH//QD+AAAABAEBAP0BAAAAAAAA9//kAAAA/AYFCAAA+AAA/QAA/AAA/AAACAAA/QAADAAA9QAAEAAA9wAAAAAABAAAAwAA/QAA/gAAAAAAAgAA/wAA/QAA9gAA+QAA+QAAAAAAAAAAAQAABgAA/gAA/AAA/gAA+AAA9wAA/AAAAgAA+AAAAAAA/QAA9gAAAAAAAQAA+wAA9wAA/AAA/wAA+gAA/QAA/gAAAQAABAAAAQAA/wAA/AAAAQAAAQAAAgAA/wAABAAAAwAAAQAABQAABgAABwAACwAABwAACgAACAAACQAABwAABgAABAAAAAAAAAAA/wv8AfUEBBEACAQL/w8HEw36/AcHCw0F+vn7DAsC8dzx+/X3/gf19uQA9wYE//QA/AUCBQAA/AEBDQoA/v7/EwsA+fT/FBIA/AP8/OcA+AT5AfYA/gUDBwQA+gADCP4A+wAACwQA/QT/GBYA+f35B+8A/wAA/PgA/vz/Av8A/fwAAAEA/gIAEA8A/wYHEBgAAfoA8PUA/vkA8vAAAvwD/AMAAwIDAAIABwYDAwkA+wH++gkAA/gE7eoABf4D8/IABgEE9vwABQH/8wIA/gMC9wQAAwYA/f8A+wD4BQAI/AADAQAI+QAEAAAGAAAFBAD6+QD1/wD0+AD39wDk9wD0DQAB/gD7AgAH+gAGBgAAAAAIBQAH+QAEAQD39gD8/wD5/wDzBwAB/QABCAD//wAD/AAD+gD9BAD++gD9AgD9AQAEAAAB+QD4/gAF/wD+BQAB9gAADQAA+wAEAwD9AAAFAgAG+QD97gADAAACAwAB/QABAwABAAAHBwABAgAFBwAI/gAB/QD/CAD++AD/AwAEFwACBQAIBgD/BAAIBQACAQAD+AABDgAB/AAAAQAAAQAA2wAAJQAACAAAAQAA9wAACAAA+QAACwAA/AAAEQAA9QAA4wAA+gAA/QAABAAABQAABgAA9AAAAQAAAAAAAgAA8gAA6gAA9gAA/wAA+QAAAgAAAwAA9AAA+AAA/QAAAwAABQAA+QAA+QAA9AAA/QAAAAAA/gAABwAA+gAA9QAA/wAABAAA7gAA+AAA/AAAAQAABAAA/gAA/wAACAAADgAAAgAAAwAAAwAAAQAAAwAADQAAAQAAEQAAAwAAEQAACwAADgAACQAADAAACQAACAAAEQAA+QAA+gAA9wD9CQADAwD+/P0NAAADDiX+AAABAgIV/QABDf/x6gDt+/b2AQz1APcA/PYCA+0A/wMEAQgA+wP/Dg0A//79BAkA+vn/EwQA8vr9Av8AAAv3A/YA+AUDAf8ABf//B/cAAQT/+AEA/wH/E/0A+frvAvkA+gAMAwcAAAf7/PkABgAIBfsA/wEC/P0AAgkE+BcA/egB+/4ABAYB//YAAgIACPYABAMA//4A/wMDBg0ABgEAAAwA+fADAvsA/gIJ//kAB/wG7/kA/gAD8wYAAv8D+/8AAAAAAAAA1gAAKgAA8gAL/QDx9wD2BgAC8AD++wDyBAD46QD2/wDj6AD1/QAHFAD9/wADEgAG4wAEMAAA+gAIHwABAgD+6AAD8AD04gD59gD//QAAAwD/EAAJBQACAgAABAAB/gAA+wAHDAAADgD+FAD98gAD/QAAAgAIAAAA/AAMBgACAgACDAD/BQAAAgAIAgAADQD/8gD//wAA/gAC/wAACwABAwAACQADAQD9/AAEBQAAAAAAAAAABgD9AAACAAAKAAD//wABAAAF8QAGAAAEAAAAAAAAAAAAAAAAFAAA7AAAAAAABAAAAAAAAwAA/wAA+AAA/wAA/QAACQAA/wAA/AAAAAAAAwAA/wAAAAAAAAAA/QAAAwAAAAAAAAAAEQAA/QAA+AAAAwAABgAAAAAABgAAAAAA/wAA/AAAAgAA/AAAFQAABgAAAgAAAgAA/wAABwAA+QAAAAAA/QAABAAAAwAA/gAACAAAAQAA+AAAAAAA/gAAAQAAAgAAAQAA/AAAAAAAAQAA+wAAAwAAAAAA+QAAAAAA9wAAAgAA9gAA+wAA/gAA+AAABAAA/QAA/AAA/gAAAAAAAAAAAAD/Av7+AAD+AvMCAAD+AP8ABQAA/PwBBQD/8Q4K/gIDAAAAAAb/AP0AAP4BAAIAAv4A/fwAAQAA+gAAA////AAA/gEBAAkAAAMAAAEA/wIAAAgAA/8A//4AAP8AAf8AAQEAAQQAAP0BAAAA/wIBAP0AAgABAAMA/AP+AAAABAD+AP0AAf8AAAAAAwL/AAAABP4AAP8A//sAAAAA//8AAAAAAgEAAP8AAv8AAAEAAwr+AAMAAv39AAMA//cA//8A//v+AP4AAP4AAQAAAAAAAAAADAAW9ADqCgAA+gAH/gAA/gAABQD+AgABAAAEAQADAQD5BQAL/AD6AQD/AwAAAAAACgAB+gADAgD+/wAAAwABAQADCAAG+AADAwAD/wD9AAAABAD/BAAB/gAAAgD9AAAACAD/+AACBQD//gAG9wD/+QAABAAA8wAB/QAA/QABAgD9/AAACQAA/gAAAwABAAAABwD6AAAAAAD8AAD/AQAAAAAA/wAB/QD/AQAAAAAAAAAAAAAA+wD6/QAAAAD3AAAA/AAAAAAA/QD/AAACAAAAAgAAAAAAAAAA+PH2BAAA9/v8AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA+PIJ/QAA8/76/QAA/gD/CAAAAAAAAAAAAAAAAAAAAAAAAAAA+ewDAQAA9fr7+wAA+f4AAgAAAAAAAAAAAAAAAAAA+gAAAgAA+gUBAAAA9vr5/QAA/PQIDAAA+wAAAAAA/f8AAwAA+v7+AQAA/ev9/AAA+fcI/gAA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/QAAAAAABgAA+AAA8AAAAQAAAAAABwAA/AAA8gAA/QAAAAAADwAA/wAA+QAA8gAAAAAA9wAA9QAA/gAAAAAAAAAA/AAA6wAA9wAA+QAAAAAAAAAA9wAA9QAA8QAAAAAA/gAA+gAA8gAA8wAAAAAAAgAA/QAA7gAA9gAAAAAACAAA/gAA9wAA6gAAAAAA+wAA9AAA/AAAAAAAAAAADwAA/wAA/wAA/wAAAAAA/gAABQAA9QAA/AAAAAAAAQAAAAAA9gAA9QAAAAAAAgAABwAAAQAA9QAAAAAADAAADQAA/wAA9AAAAAAABgAAAAAABAAAAAAAAAAAAgAA/AAAAQAAAQAAAAAACgAAAwAA+QAAAgAAAAAABAAADQAA/AAA/QAAAAAABAAACQAABAAA9AAAAAAACQAADQAACwAA/wAAAAAABgAACQAABQAAAwAAAAAAGgAADAAABgAABAAAAAAACwAACAAABgAAAwAAAAAA/gAACAAABgAA/QAAAAAABwAACQAADgAACAAAAAAACAAACwAADQAAAAAAAAAA8wAAFwAAAAAABAAAAAAA5AAA8wAABQAAAQAAAAAA+QAA8AAA+wAAAgAAAAAA/QAA+AAA/QAAAQAAAAAAAAAA/QAAAAAAAAAAAAAA+wAA/gAAAAAAAAAAAAAABgAABQAAAAAAAAAAAAAABQAAAAAA/QAA/gAAAAAA/gAAAgAA/gAA+wAAAAAAAAAA/gAA/wAA/wAAAAAAAAAA9wAA/gAAAAAAAAAA/wAA/wAA/gAA/wAAAAAABgAA+gAAAAAA+gAAAAAAAgAA9gAA/QAA+AAAAAAAAwAAAAAA/wAA/wAAAAAAAAAA+QAA/gAA/wAAAAAAAQAA/gAAAAAA/QAAAAAA/wAAAQAAAAAA/QAAAAAABwAA+QAACgAA9wAAAAAABgAAAgAA/gAA/gAAAAAAAgAAAgAA/wAA/AAAAAAAAQAAAgAA/gAAAwAAAAAAAAAA/gAA/QAA+wAAAAAAAQAAAAAA/gAAAAAAAAAAAwAACQAA/QAAAQAAAAAABQAAAwAAAQAA/QAAAAAABAAAAgAA/gAA/gAAAAAAAQAAAgAA/wAAAgAAAAAAAAAA+gAA/wAAAAAAAAAAAAAA/QAA/wAAAAAAAAAAAQAABgAAAQAAAgAAAAAABAAABwAA/QAABAAAAAAAAQAAAAAAAgAA/QAAAAAABQAAAAAA/wAA/gAAAAAAAQAA/wAA/wAAAAAAAAAAAQAAAAAAAAAAAAAABPoE+gT9AQEC+///A/3//Pv9+vn4Afj+9wT1AeoA7QHzAfYC8wX7AP0BBAEM/w4AEwMZ/wL9AwYC+wL//v4U//0ICgAF/wcBCv8JBAUFB/oI/wn9AwIBAgP8/gIA/Pz7/v34AfcA+ALy//cA+//y//b+//v9AAL/Bf8CAQoAEv0cAf4E/wP/BQUBBAf6/wkK/gAI/RD7B/0K/wz89QzzCfMD/An9Bv0O/wcBFAkPCRsQCRAGEQAZAB8AGAAbABQADgAIAAEA9wDyAOkA2wDLAAAA/v3/A/j//v7x/fv0+AHz/+kE7/3tAe8AAAAA/gADAPMA/QD3APoA9AD5AO4A9gD8APoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPoA/gABAP4ABgD7AP8ABQAAAAYA+wD/AAAAAAAABQEGAP0AAwUDAAcAAv4HAP0A/gQFAPwAAwEDAPwABwEHAAEAAAAAAAAABAX8AAEAAwYFAAQAAQcBAPQAAv8GAAMAAwcAAPkABQAHAP4AAAAAAAAABf8FAP4AA/8FAPcAAAIBAPsAAAYFAP8AAwIGAP4ABwQJAPgAAAAAAAAAAQIDAAAAAQAFAAgAAAMIAAMAAfwDAPQABAIFAPsACAIBAAAAAAAAAAAABQP9APsAAP4CAP8AAQAGAAEAAAMGAAEABAIAAAIADAYIAAAAAAAAAAAAAfv+AP0A/wMDAAUA/wQGAPMAAf0GAAMABgYCAP8ACAQMAPkAAAAAAAAAA/kBAAMAAvwBAAAA/wAEAAEAAAEEAAsABAkAAAEACwYKAP4AAAAAAAAAA/0AAAcA//36AAAAAAIAAAYAAfwHAAAABgUKAAEADAkFAAQAAAAAAAAABPr/AAcA//75AAcA/PsFAP4AAP0IAP0ABwD9AAEADgYIAAgAAAAAAAAAAgT6AAAA/fkAAAMA//7+AP0A/vsFAAIABfkBAP0ADwYKAP8AAAAAAAAAAgUAAAQA/fz+APwA/fYAAAQA+fP9AAMAAfL7AAIACQH+AAAAAAAAAAAAAxP7AAkABPn3AAIA9e7rAAYA8Or0AP8A9fX9AAEABPvrAP0AAAAAAAAA/x0BAAEA//LoAAMA8ezUAAIA5e/cAAIA7eTxAPwA7/v8AP4A/wAABQAAEwAA9f8A/QAADgAA/Pr//QIACwAA+wb5AAH9DwAA/AEA/QICDQL8/QD+/f8ACQIB9QL8+/0DBP39AAAAAAAAAAAA/QEAAAAA/wAA/gYBAP4ACwAA/foH//8DFQAA/P8AAv7+EP4E+gACAAEAEP7/9P4E/wP9AwMDAQAA+wAA7QAADgAAAwAA8wAAEwAAAwAA6gAAFwAAAQAA6AAAGQAAAQAA6gAAIAAAAwAA5QAAKQAABgAA6wAAAAAAAAAAAAAAAAAAAAAAAAAA8wAAAAAAAAAA8QAAAAAA8wAA7wAAAAAA+AAA6QAAAAAAAQAA7gAAAAAADgAA//UNCwL4EQ3oAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA7cwQGBUIHhz6AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA9QAACQAAGAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAuwAA8QAA+AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPsHAAAAAP8BAAH/AQAABfsE/Aj4CfYG+gb6/AT+Av8B/wEAAP4C/gL4CPsG/AT8BPwE/AT5B/cJ/QP+Av4C/AT2CvMN9wn8BPkH+Qf6BvAQ9gryDvgI/wH+AgAA/wEB/wT8A/38BPoH/AT9AwH/BPwAAP8B+Aj3CfgI9Az/AQ=='];
  let TOP = 0; const room = (size) => { const o = TOP; TOP += size; return o; };

  const A1 = room(3 * 2 * 6 * 6 * 4); const A2 = room(3 * 2 * 13 * 7); const A3 = room(3 * 10 * 4 * 5 * 2); const A4 = room(3 * 2 * 3 * 2 * 4 * 2 * 2); const A5 = room(7 * 3 * 2 * 6 * 4); const A6 = room(4 * 2 * 4 * 3 * 4); const A7 = room(3 * 2 * 3 * 4 * 13);
  const F1 = room(3 * 3 * 6 * 3 * 3); const F2 = room(3 * 3 * 6 * 6 * 2 * 3); const F3 = room(13 * 6 * 2 * 3); const F4 = room(13 * 13 * 3 * 2); const F5 = room(6 * 7 * 7 * 3); const F6 = room(3 * 3 * 6 * 3 * 2); const F7 = room(3 * 6 * 3 * 3 * 4);
  const D1 = room(4 * 3 * 3 * 3 * 5); const D2 = room(4 * 13 * 3 * 3); const D3 = room(4 * 6 * 6 * 5 * 3); const D4 = room(4 * 3 * 13 * 2); const D5 = room(13 * 7 * 3 * 2); const D6 = room(4 * 7 * 3 * 3); const D7 = room(4 * 4 * 3 * 3); const PAUSE = room(1);
  const HINT = room(3 * 3 * 7 * 2); const NT = 8;

  let TAB = GELERNT.length ? Float32Array.from(atob(GELERNT[1]), (x) => (x.charCodeAt(0) << 24 >> 24) * GELERNT[0]) : new Float32Array(TOP); const CC = new Int32Array(64); const CV = new Float64Array(64); const CI = new Int32Array(64 * NT); let CN = 0;
  const PH = [0, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 6, 6, 6, 6, 6]; const top12 = (h) => (h > 12 ? 12 : h);
  const half = () => 0.5;
  /** Bewertet alle erlaubten Karten des Sitzes am Zug: CC Karten, CV Werte, CI die benutzten Zeilen. Sieht nur, was dieser Sitz sieht. */
  function gauge(g) {
    const hint = habit(g, half); CN = 0; const { w, hand, all, led, n, none, T } = g; const p = g.turn; const b = p * Q; const pal = w.mate[p]; const phase = PH[max0(13 - g.cnt[p])]; const m = w.low ? 2 : T < 0 ? 1 : 0;
    const later = g.active - 1 - g.acted; const pos = later === 0 ? 2 : later === 1 ? 1 : 0; const ns = T >= 0 ? min(count(hand[b + T]), 4) : 0; const trumps = T >= 0 ? count(all[T] & ~hand[b + T]) : 0;
    /** Zusammenhängende Karten: wie viele weitere gleichwertige liegen in derselben Hand? */
    const twin = (own, others, h) => { let k = 0; for (let i = h + 1; i < 13; i++) { if (others >> i & 1) break; if (own >> i & 1) k++; } return min(k, 2); };
    if (g.holder < 0) {
      for (let s = 0; s < Q; s++) {
        if (!L[s]) continue; const own = hand[b + s]; const others = all[s] & ~own; const len = count(own); const o = min(count(others), 9); const sc = s === T ? 1 : 0; const l4 = len > 3 ? 3 : len - 1; let foeOut = 0; for (let i = 0; i < n; i++) if (i !== p && i !== pal && none[i] >> s & 1 && T >= 0 && !(none[i] >> T & 1)) foeOut++; foeOut = min(foeOut, 2); const palOut = pal >= 0 && T >= 0 && none[pal] >> s & 1 && !(none[pal] >> T & 1) ? 1 : 0; const who = g.first[s]; const by = who < 0 ? 0 : who === p ? 1 : who === pal ? 2 : 3;
        for (let x = thin(g, s); x; x &= x - 1) {
          const h = low(x); const up = min(count(others & above(h)), 5); const dn = min(count(others & below(h)), 5); const r = top12(h); const i = CN * NT;
          CI[i] = A1 + (((m * 2 + sc) * 6 + up) * 6 + dn) * 4 + l4; CI[i + 1] = A2 + ((m * 2 + sc) * 13 + r) * 7 + min(len, 6); CI[i + 2] = A3 + (((m * 10 + o) * 4 + min(up, 3)) * 5 + ns) * 2 + sc; CI[i + 3] = A4 + (((((m * 2 + palOut) * 3 + foeOut) * 2 + sc) * 4 + min(up, 3)) * 2 + (ns ? 1 : 0)) * 2 + (trumps ? 1 : 0); CI[i + 4] = A5 + (((phase * 3 + m) * 2 + sc) * 6 + up) * 4 + l4; CI[i + 5] = A6 + (((by * 2 + sc) * 4 + min(up, 3)) * 3 + m) * 4 + l4; CI[i + 6] = A7 + (((m * 2 + sc) * 3 + twin(own, others, h)) * 4 + min(up, 3)) * 13 + r; CC[CN++] = s * W + h;
        }
      }
    } else {
      const lit = all[g.bestG] & ~hand[b + g.bestG]; const firm = !later || (!(lit & above(g.bestH)) && (g.bestG === T || !trumps)); const hold = g.holder === pal && pal >= 0 ? (firm ? 2 : 1) : 0; const bh = top12(g.bestH);
      if (led >= 0 && hand[b + led]) {
        const s = led; const own = hand[b + s]; const others = all[s] & ~own; const len = min(count(own), 6); const tr = s === T ? 1 : 0; const cut = g.bestG !== s; const over = cut ? 0 : L[s] & above(g.bestH); const under = L[s] & ~over; const list = thin(g, s); const lo = over ? low(over) : -1; let ho = -1; for (let x = list & over; x; x &= x - 1) ho = low(x); let hu = -1; for (let x = list & under; x; x &= x - 1) hu = low(x);
        let ruff = 0; if (T >= 0 && s !== T) for (let k = 1; k <= later; k++) { const q = (p + k) % n; if (q !== pal && none[q] >> s & 1 && !(none[q] >> T & 1)) ruff = 1; }
        for (let x = list; x; x &= x - 1) {
          const h = low(x); const up = min(count(others & above(h)), 5); const dn = min(count(others & below(h)), 5); const o = over >> h & 1; const kind = o ? (h === lo ? (lo === ho ? 5 : 2) : h === ho ? 3 : 4) : h === hu ? 0 : 1; const r = top12(h); const i = CN * NT;
          CI[i] = F1 + (((m * 3 + pos) * 6 + kind) * 3 + hold) * 3 + min(up, 2); CI[i + 1] = F2 + ((((m * 3 + pos) * 6 + up) * 6 + dn) * 2 + o) * 3 + hold; CI[i + 2] = F3 + ((r * 6 + kind) * 2 + tr) * 3 + m; CI[i + 3] = F4 + ((cut ? 0 : bh) * 13 + r) * 6 + pos * 2 + (hold ? 1 : 0); CI[i + 4] = F5 + ((kind * 7 + len) * 7 + phase) * 3 + m; CI[i + 5] = F6 + (((m * 3 + hold) * 6 + kind) * 3 + pos) * 2 + ruff; CI[i + 6] = F7 + (((twin(own, others, h) * 6 + kind) * 3 + pos) * 3 + m) * 4 + min(up, 3); CC[CN++] = s * W + h;
        }
      } else for (let s = 0; s < Q; s++) {
        if (!L[s]) continue; const own = hand[b + s]; const others = all[s] & ~own; const len = min(count(own), 6); const who = s < 4 ? g.first[s] : -1; const by = who < 0 ? 0 : who === p ? 1 : who === pal ? 2 : 3;
        for (let x = thin(g, s); x; x &= x - 1) {
          const h = low(x); const r = top12(h); const wins = beat(g, s, h); const up = min(count(others & above(h)), 5); const dn = min(count(others & below(h)), 5); const type = s !== T ? (len === 1 ? 1 : 0) : wins ? 2 : 3; const i = CN * NT;
          CI[i] = D1 + (((type * 3 + hold) * 3 + pos) * 3 + m) * 5 + ns; CI[i + 1] = D2 + ((type * 13 + r) * 3 + pos) * 3 + m; CI[i + 2] = D3 + (((type * 6 + up) * 6 + dn) * 5 + min(len, 4)) * 3 + m; CI[i + 3] = D4 + ((type * 3 + hold) * 13 + bh) * 2 + (g.bestG === T ? 1 : 0); CI[i + 4] = D5 + ((r * 7 + len) * 3 + m) * 2 + (s === T ? 1 : 0); CI[i + 5] = D6 + ((type * 7 + phase) * 3 + hold) * 3 + m; CI[i + 6] = D7 + ((type * 4 + by) * 3 + min(up, 2)) * 3 + m; CC[CN++] = s * W + h;
        }
      }
    }
    if (g.wait) { for (let j = 0; j < NT; j++) CI[CN * NT + j] = PAUSE; CC[CN++] = WAIT; }
    { const t = HINT + (((g.holder < 0 ? 0 : led >= 0 && hand[b + led] ? 1 : 2) * 3 + m) * 7 + phase) * 2; let own = -1; for (let i = 0; i < CN; i++) { const c = CC[i]; CI[i * NT + 7] = t; if (G[c] === G[hint] && c <= hint && (own < 0 || c > CC[own])) own = i; } if (own >= 0) CI[own * NT + 7] += 1; }   // was die Faustregel täte
    for (let i = 0, k = 0; i < CN; i++) { let v = 0; for (let j = 0; j < NT; j++) v += TAB[CI[k++]]; CV[i] = v; }
    return CN;
  }

  /** Wer hat in dieser Runde was gelegt, der Reihe nach? Der Tisch kennt die Karten je Sitz, die Reihenfolge ergibt sich aus den Stichen. */
  function story(state, w) {
    const { n } = w; if (!w.pair) return null; const was = state.played.map((l) => l.map((c) => w.num[c])); if (!w.count) return w.trick.map((t) => [t.seat, t.c]); if (was.some((l) => l.length < w.count) || state.last?.cards?.length !== n) return null;
    for (let k = 0; k < n; k++) {
      let lead = (state.dealer + 1 + k) % n; const log = []; let ok = true;
      for (let t = 0; t < w.count && ok; t++) { let best = lead; const from = lead; for (let i = 0; i < n; i++) { const p = (from + i) % n; const c = was[p][t]; log.push([p, c]); if (i && (G[c] === G[was[best][t]] ? c > was[best][t] : G[c] !== 4 && (G[c] === w.T || G[was[best][t]] === 4))) best = p; } if (t === w.count - 1 && state.last.cards[0].seat !== from) ok = false; lead = best; }
      if (ok && lead === (w.trick.length ? w.trick[0].seat : w.turn)) { for (const t of w.trick) log.push([t.seat, t.c]); return log; }
    } return null;
  }
  /** Stellt den Anfang der Runde wieder her: die gedachten Hände samt allem, was schon gefallen ist. */
  function dawn(w, g) {
    g.w = w; g.T = w.T; g.hand.set(w.base); g.all.set(w.all); for (const [p, c] of w.log) { g.hand[p * Q + G[c]] |= 1 << H[c]; g.all[G[c]] |= 1 << H[c]; } g.turn = w.log.length ? w.log[0][0] : w.turn; g.count = 0; g.acted = 0; g.led = -1; g.bestG = 0; g.bestH = -1; g.holder = -1; g.done = false; g.at = 0; g.teil = 0; g.active = 0; g.left = 0; g.none.fill(0); g.first.fill(-1);
    for (let i = 0; i < w.n; i++) { g.tricks[i] = 0; let c = 0; for (let s = 0; s < Q; s++) c += count(g.hand[i * Q + s]); g.cnt[i] = c; g.left += c; if (c) g.active += 1; }
  }

  let HEAT = 8; const min = (a, b) => (a < b ? a : b); const max0 = (x) => (x > 0 ? x : 0); const last = { n: 0, ess: 0 };
  /** Kleiner schneller Zufall mit festem Anfang, damit jede Karte dieselbe Verteilung sieht. */
  function dice(seed) { let x = seed | 0; return () => { x = (x + 0x6D2B79F5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  /** Würfelt eine Karte nach den gelernten Werten, die besseren viel häufiger. */
  function wise(g, rng) { const n = gauge(g); if (n < 2) return CC[0]; let top = CV[0]; for (let i = 1; i < n; i++) if (CV[i] > top) top = CV[i]; let sum = 0; for (let i = 0; i < n; i++) sum += CV[i] = Math.exp(HEAT * (CV[i] - top)); let x = rng() * sum; for (let i = 0; i < n; i++) { x -= CV[i]; if (x < 0) return CC[i]; } return CC[n - 1]; }

  const PRICE = { heat: 2, floor: 0.05, trust: 0.7 };
  /** Wie gut erklärt diese Verteilung, was die anderen gelegt haben? Spielt die Runde bis hierher nach. Logarithmus der Wahrscheinlichkeit. */
  function likely(w, g) {
    dawn(w, g); let v = 0; const { log } = w;
    for (let i = 0; i < log.length; i++) {
      const [p, c] = log[i]; if (p !== w.me) { const k = gauge(g); if (k > 1) { let top = -1e9; let own = -1; for (let j = 0; j < k; j++) { if (CV[j] > top) top = CV[j]; if (G[CC[j]] === G[c] && CC[j] <= c && (own < 0 || CC[j] > CC[own])) own = j; } if (own < 0) return -1e9; let sum = 0; for (let j = 0; j < k; j++) sum += Math.exp(PRICE.heat * (CV[j] - top)); v += Math.log((1 - PRICE.floor) * Math.exp(PRICE.heat * (CV[own] - top)) / sum + PRICE.floor / k); } }
      play(g, c);
    }
    return v;
  }
  /** Denkt sich viele Verteilungen aus und behält die glaubhaften: Liste von Händen, jede so oft, wie sie gut passt. */
  function guesses(w, rng, { most = 1500, keep = 400, ms = 1e9, steps = 7 } = {}) {
    const g = fresh(w.n); const stop = now() + ms; const list = []; const val = []; let top = -1e9; mix(w, 60, rng);
    for (let i = 0; i < most; i++) { if ((i & 15) === 15 && i > 60 && now() > stop) break; mix(w, steps, rng); const v = (w.log ? PRICE.trust * likely(w, g) : 0) + (w.said ? w.said(w.base) : 0); list.push(w.base.slice()); val.push(v); if (v > top) top = v; }
    let sum = 0; let two = 0; const p = val.map((v) => { const x = Math.exp(v - top); sum += x; two += x * x; return x; }); last.ess = sum * sum / two; const out = []; const step = sum / keep; let x = rng() * step; let acc = 0; for (let i = 0; i < p.length; i++) { acc += p[i]; while (x < acc && out.length < keep) { out.push(list[i]); x += step; } }
    for (let i = out.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = out[i]; out[i] = out[j]; out[j] = t; } return out;
  }

  let paid;
  /**
   * Alle Karten bekommen dieselben Verteilungen, darunter wächst je Karte ein Baum: Jeder Mitspieler geht Zügen nach, die ihm bisher
   * gut bekommen sind oder die er nach der gelernten Spielweise gern macht. Wer sichtlich zurückliegt, scheidet aus.
   * Liefert [[Karte, Durchgänge, Mittel, Vorliebe]], die beste zuerst.
   */
  function deep(w, rng, { rounds = 1e9, ms = 1e9, wide = 0.35, least = 24, cut = 3.2, worlds = null, steps = 7 } = {}) {
    reset(); const g = fresh(w.n); const stop = now() + ms; const was = w.base.slice(); if (!worlds) mix(w, 40, rng); load(w, g); gauge(g); let arms = []; { let sum = 0; let top = -1e9; for (let i = 0; i < CN; i++) top = Math.max(top, CV[i]); for (let i = 0; i < CN; i++) sum += Math.exp(HEAT * (CV[i] - top)); for (let i = 0; i < CN; i++) arms.push({ c: CC[i], kid: used++, got: [], sum: 0, p: Math.exp(HEAT * (CV[i] - top)) / sum }); }
    const every = arms.slice(); const path = []; let n = 0;
    for (; n < rounds && arms.length > 1; n++) {
      if ((n & 3) === 3 && n > 7 && now() > stop) break; const seed = (rng() * 2 ** 32) | 0; if (worlds) w.base.set(worlds[n % worlds.length]); else mix(w, steps, rng);
      for (const arm of arms) {
        load(w, g); path.length = 0; let node = arm.kid; const me = g.turn; play(g, arm.c); let grown = false; const r = dice(seed);
        while (!g.done) {
          if (grown || used >= SIZE - 2) { play(g, wise(g, r)); continue; }
          const k = gauge(g); let top = CV[0]; for (let i = 1; i < k; i++) if (CV[i] > top) top = CV[i]; let sum = 0; for (let i = 0; i < k; i++) sum += CV[i] = Math.exp(HEAT * 0.5 * (CV[i] - top)); const root = Math.sqrt(seen[node] + 1); const p = g.turn; let best = -1; let score = -1e9; let kid = 0; const mean = seen[node] ? paid[node * 8 + p] / seen[node] : 0;
          for (let i = 0; i < k; i++) { const q = kids[node * R + CC[i]]; const m = q ? seen[q] : 0; const v = (m ? paid[q * 8 + p] / m : mean - 0.02) + wide * CV[i] / sum * root / (1 + m); if (v > score) { score = v; best = CC[i]; kid = q; } }
          if (!kid) { kid = used++; kids[node * R + best] = kid; grown = true; } path.push(kid); play(g, best); node = kid;
        }
        const v = g.val[me]; arm.got.push(v); arm.sum += v; path.push(arm.kid); const m = g.val.length; for (const q of path) { seen[q] += 1; for (let i = 0; i < m; i++) paid[q * 8 + i] += g.val[i]; }
      }
      if (n + 1 >= least && (n & 7) === 7) { const lead = arms.reduce((a, b) => (b.sum > a.sum ? b : a)); arms = arms.filter((a) => { if (a === lead) return true; let v = 0; const m = (lead.sum - a.sum) / (n + 1); for (let i = 0; i <= n; i++) v += (lead.got[i] - a.got[i] - m) ** 2; return m < cut * Math.sqrt(v / n / (n + 1)) || (v === 0 && n < 40); }); }
    }
    if (worlds) w.base.set(was); last.n = n; return every.map((a) => [a.c, a.got.length, a.sum / Math.max(1, a.got.length), a.p]).sort((a, b) => b[1] - a[1] || b[2] - a[2]);
  }

  const PROFI = { ms: 0, most: 2000, rounds: 1e9, bids: 9000 };   // Tests rechnen mit fester Zahl von Verteilungen statt nach der Uhr
  /** Karte der Stufe 4: erst glaubhafte Verteilungen, dann die Suche. */
  function ponder(w, state, rng, ms) {
    if (PROFI.ms) ms = PROFI.ms; const start = now(); const g = fresh(w.n); load(w, g); if (gauge(g) < 2) return CC[0]; w.log = story(state, w);
    const worlds = guesses(w, rng, { most: PROFI.most, ms: ms * 0.15 }); return deep(w, rng, { worlds, rounds: PROFI.rounds, ms: ms * 0.9 - (now() - start) })[0][0];
  }

  /* ---------------------------------------------------------- Vor dem ersten Stich */
  /** Verteilt alles, was me nicht kennt, neu: Hände und Rest als Namen. */
  function dealer(state, me, rng) {
    const sure = new Set([...state.shown]); const open = [...state.hands.flatMap((h, i) => (i === me ? [] : h)), ...state.rest].filter((c) => !sure.has(c)).sort(); const need = state.hands.map((h, i) => (i === me ? 0 : h.filter((c) => !sure.has(c)).length));
    return () => { for (let i = open.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = open[i]; open[i] = open[j]; open[j] = t; } let at = 0; const hands = state.hands.map((h, i) => (i === me ? h : [...h.filter((c) => sure.has(c)), ...open.slice(at, at += need[i])])); return { hands, rest: open.slice(at) }; };
  }
  /** Spielt eine Verteilung nach Faustregeln zu Ende. */
  function run(w, g, hands, num, first, dice) { w.base.fill(0); w.all.fill(0); hands.forEach((h, i) => { for (const id of h) { const c = num[id]; w.base[i * Q + G[c]] |= 1 << H[c]; } }); for (let i = 0; i < w.n; i++) for (let s = 0; s < Q; s++) w.all[s] |= w.base[i * Q + s]; w.turn = first; load(w, g); while (!g.done) play(g, smart ? wise(g, dice) : habit(g, dice)); }
  const blank = (state, extra) => ({ n: state.hands.length, team: state.team, base: new Int32Array(state.hands.length * Q), all: new Int32Array(Q), trick: [], count: 0, acted: 0, teil: 0, vor: 0, tricks: state.hands.map(() => 0), dog: state.hands.map(() => 0), mate: state.team.map((_, i) => (i + 2) % 4), pair: true, table: bySeats(14, () => 0), maker: -1, T: -1, low: false, each: 13, ...extra });
  /** Legt nach der Blinden alles bis auf zwölf Karten weg: erst wertlose Joker, dann Kleines aus kurzen Farben. first: Farbe, die zuerst weg soll. */
  function drop(cards, { num, T }, k, first = -1) {
    const len = [0, 0, 0, 0, 0]; const mask = [0, 0, 0, 0, 0]; for (const id of cards) { len[G[num[id]]] += 1; mask[G[num[id]]] |= 1 << H[num[id]]; }
    const value = (id) => { const c = num[id]; const s = G[c]; const h = H[c]; if (s === 4) return -9; if (s === T) return 100 + h; const m = mask[s]; const top = h === 12 ? 30 : h === 11 ? (m >> 12 & 1 ? 24 : len[s] > 1 ? 11 : 6) : h === 10 && m >> 11 & 3 ? 9 : h === 9 && m >> 10 & 7 ? 4 : 0; return top + h * 0.15 + len[s] * (T < 0 ? 3 : 0.9) - (s === first && h < 12 ? 9 : 0); };
    return cards.slice().sort((a, b) => value(a) - value(b)).slice(0, k);
  }
  /** Welche Farben lohnen den Versuch? Grobe Stärke von zwölf Karten bei diesem Trumpf. */
  function power(hand, { num, T }) { let v = 0; const len = [0, 0, 0, 0, 0]; for (const id of hand) { const c = num[id]; const s = G[c]; const h = H[c]; len[s] += 1; v += s === 4 ? 0 : s === T ? 0.75 + (h > 9 ? (h - 9) * 0.12 : 0) : h === 12 ? 1 : h === 11 ? 0.6 : h === 10 ? 0.25 : 0; } for (let s = 0; s < 4; s++) if (T < 0) v += Math.max(0, len[s] - 4) * 0.5; return v; }

  let smart = false;   // Stufe 4 spielt auch beim Bieten nach der gelernten Spielweise durch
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
      if (legal.length === 1) return legal[0].id; const state = sample(); if (state.art === 'deutsch') level = Math.min(level, 3); const skill = level > 3 ? { ...SKILL[3], ms: (PROFI.ms || ms) * 0.85, bidMs: (PROFI.ms || ms) * 0.85, rounds: PROFI.ms ? 500 : 60000, bid: PROFI.bids, deals: PROFI.bids } : SKILL[level] || SKILL[2]; const ids = legal.map((a) => a.id); const can = (id) => ids.includes(id); const { phase } = state; smart = level > 3;
      if (phase === 'bieten') return bidding(state, seat, game, ids, rng, skill); if (phase === 'wahl' || phase === 'ansage') return highLow(state, seat, game, rng, skill);
      if (phase === 'trumpf') { if (state.art === 'knockout') return `trumpf:${pickTrump(state, seat, game, rng, skill)}`; const list = chances(state, seat, game, modesFor(state, state.hands[seat], game, [state.bid.kind], true), rng, skill.bidMs, skill.deals); const top = list.map((x) => ({ x, v: worth(state, seat, state.bid, x.hist) })).sort((a, b) => b.v - a.v)[0].x.mode; return top.trump ? `trumpf:${top.trump}` : `richtung:${top.tief ? 'tief' : 'hoch'}`; }
      if (phase === 'ablegen') { const plan = discard(state, seat, game, skill.plans); const wahl = state.wahl[seat]; const wrong = wahl.find((c) => !plan.includes(c)); if (wrong) return `wahl:${wrong}`; const more = plan.find((c) => !wahl.includes(c)); return more ? `wahl:${more}` : 'weg'; }
      const w = world(state, seat, game); if (level > 2) infer(w, state); const id = (c) => (c === WAIT ? 'warten' : `play:${w.name[c]}`);
      if (level === 1) { if (rng() < 0.3) return rng.pick(ids); const g = fresh(w.n); mix(w, 20, rng); load(w, g); const x = id(habit(g, rng)); return can(x) ? x : ids[0]; }
      if (level > 3 && state.teil !== 1) { const x = id(ponder(w, state, rng, ms)); if (can(x)) return x; }
      const best = search(w, rng, level === 2 && !w.pair ? { ...skill, rounds: 45 } : skill)[0]; const x = best && id(best.c); return can(x) ? x : ids[0];
    },
    /** Nur für Tests und Messungen. */
    _lab: { PROFI, ponder, deep, last, likely, guesses, PRICE, gauge, wise, CC, CV, CI, NT, TOP, HINT, heat: (x) => { HEAT = x; }, tab: (t) => { if (t) TAB = t; return TAB; }, story, SKILL, OVER, W, K, WAIT, book, world, infer, fresh, load, moves, play, habit, mix, search, chances, thumb, drop, highLow, edge, discard, points, rate, strong, L },
  };
};
