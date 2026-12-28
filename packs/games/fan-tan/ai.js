/*
 * KI für Fan Tan.
 *
 *  - rate() ist die Faustregel: Gut ist, was den Weg für eigene Karten weiter außen frei macht oder eine Reihe beendet.
 *    Schlecht ist, was nur den anderen eine Tür öffnet.
 *  - Stufe 3 spielt jede Möglichkeit in vielen denkbaren Verteilungen (sample) zu Ende. Alle legen dabei nach der Faustregel.
 *    So merkt sie auch, wann sich Passen, ein Joker oder eine zurückgehaltene Karte lohnt.
 *  - Stufe 4 (Profi) rechnet dasselbe mit Bits statt Karten und schafft damit Tausende Verteilungen je Zug. Wer passen musste,
 *    bekommt darin nichts, was gepasst hätte, und getauschte Joker bleiben, wo sie sind.
 */
const bau = (kit, tune) => {
  const P = { zeit: 330, welten: 6000, ...tune };
  const { suit, rank } = kit;
  const LIMIT = 90;                                    // Rechenzeit je Zug in ms
  const quiet = (rng) => ({ rng, emit() {} });

  /** own, far: eine eigene Karte dahinter, je weiter außen desto mehr · next: gleich die nächste · gift: die nächste nützt anderen · foe: weitere fremde · end: Ende der Reihe */
  const W = { own: 1.1, far: 0.12, next: 0.5, gift: 0.75, foe: 0.22, end: 0.4 };
  /** Faustregel für eine Karte: eigene Karten dahinter gegen fremde. */
  function rate(state, seat, card) {
    const { line, round, size, ace } = state.opt; const s = suit(card); const r = rank(card); const laid = state.laid[s]; if (!state.start) return start(state, seat, card);
    const own = new Set(); for (const c of state.hands[seat]) if (c !== card && suit(c) === s) own.add(rank(c));
    const zero = line.indexOf(state.start); const at = line.indexOf(r); let v = 0;
    const walk = (list) => { let open = 0; let far = 0; list.forEach((x, i) => { if (laid.includes(x)) return; far++; if (own.has(x)) { v += W.own + W.far * far; if (!open) v += W.next; } else { open++; v -= open === 1 ? W.gift : W.foe; } }); return far; };
    if (round) { const rest = []; for (let i = 1; i < size; i++) rest.push(line[(at + i) % line.length]); if (!walk(rest.slice(0, size - 1 - ((at - zero + line.length) % line.length)))) v += W.end; return v; }
    if (at < 0) return 0.4;                            // Ass an beliebigem Ende
    const up = line.slice(at + 1); const down = line.slice(0, at).reverse(); if (at === zero) { walk(up); walk(down); } else if (!walk(at > zero ? up : down)) v += ace === 'tunnel' ? -0.3 : W.end;
    return v;
  }
  /** Anfang mit freier Wahl: ein Wert, um den herum die eigenen Karten dicht liegen. */
  function start(state, seat, card) {
    const { line, round } = state.opt; const at = line.indexOf(rank(card)); if (at < 0) return -5; let v = 0;
    for (const c of state.hands[seat]) { const i = line.indexOf(rank(c)); v -= i < 0 ? line.length / 2 : round ? (i - at + line.length) % line.length : Math.abs(i - at); if (i === at) v += 1.5; }
    return v;
  }

  /** Was ein Spieler nach der Faustregel tut. loose macht ihn etwas unberechenbar. */
  function quick(state, seat, rng, loose) {
    const open = game.fits(state); const own = open.filter((c) => state.hands[seat].includes(c)); let best = null; let top = -1e9;
    for (const c of own) { const v = rate(state, seat, c) + rng() * loose; if (v > top) { top = v; best = `leg:${c}`; } }
    if (!own.length || top < -1.5) for (const c of game.jokerFor(state, seat, open)) { const v = rate(state, seat, c) + 0.6 + rng() * loose; if (v > top) { top = v; best = `joker:${c}`; } }
    if (!best) return null;
    if (state.more === 'darf') return top > -0.4 ? best : 'fertig';
    return !state.opt.must && !state.more && top < -1.6 && state.opt.pass !== 'zahlt' && !state.opt.limit && game.mayPass(state, seat) ? 'passen' : best;
  }
  function finish(state, rng) {
    const ctx = quiet(rng); let guard = 0;
    while (state.phase === 'play' && guard++ < 400) { const seat = state.turn; const id = quick(state, seat, rng, 0.5); if (id) game.apply(state, seat, id, ctx); else game.apply(state, null, 'passt', ctx); }
    return state;
  }
  let game = null;

  /* ---------------------------------------------------------------- */
  /* Profi: Blätter und Reihen als Bitmasken, je Farbe eine. Bit i ist der i-te Wert der Reihe, beim Ass an beiden Enden kommt es zuletzt. */
  /* ---------------------------------------------------------------- */
  /** Faustregel von Stufe 4, dieselben Größen wie W. */
  const F = { ...W, next: -0.2, streu: 0.3, ...tune?.faust };
  const SUIT = 'CSHD'; const bits = new Uint8Array(8192); for (let i = 1; i < 8192; i++) bits[i] = bits[i >> 1] + (i & 1);
  const tables = new Map();
  /** Was die Regeln für eine Reihe bedeuten: Welche Werte passen zu diesem Stand, und was liegt weiter außen? */
  function tableOf(state) {
    const { opt, start } = state; const key = JSON.stringify([opt.line, opt.size, start, opt.ace, opt.round, opt.lowFirst, opt.closed]); let T = tables.get(key); if (T) return T;
    const names = opt.ace === 'beide' ? [...opt.line, 'A'] : opt.line; const zero = opt.line.indexOf(start); const len = opt.line.length; const open = new Int16Array(8192).fill(-1);
    const paths = names.map((_, at) => { if (at >= len) return []; if (opt.round) return [Array.from({ length: Math.max(0, opt.size - 1 - ((at - zero + len) % len)) }, (_x, i) => (at + 1 + i) % len)]; const up = []; for (let i = at + 1; i < len; i++) up.push(i); const down = []; for (let i = at - 1; i >= 0; i--) down.push(i); return at === zero ? [up, down] : [at > zero ? up : down]; });
    /** Bits, die als Nächstes passen. Die Antwort gibt einmal das Spiel selbst. */
    const fits = (mask) => { let x = open[mask]; if (x < 0) { x = 0; for (const c of game.fits({ opt: { ...opt, single: false }, start, must: null, laid: { S: names.filter((_, i) => mask >> i & 1), H: [], C: [], D: [] } })) if (suit(c) === 'S') x |= 1 << names.indexOf(rank(c)); open[mask] = x; } return x; };
    T = { names, zero, len, paths, fits, start: 1 << zero, full: (1 << names.length) - 1, line: opt.line }; tables.set(key, T); if (tables.size > 40) tables.delete(tables.keys().next().value); return T;
  }

  /** Die Runde als Bitmasken. Danach liefert deal() neue gedachte Blätter, und play() spielt einen Zug und dann alles zu Ende. faust: Gewichte je Sitz, sonst F. */
  function stage(state, seat, rng, faust = null) {
    const { opt, n } = state; const T = tableOf(state); const { names } = T; const all = opt.closed; const isFull = (m) => bits[m] === opt.size;
    const hand = new Uint16Array(n * 4); const wild = new Uint8Array(n); const laid = new Uint16Array(4); const count = new Uint8Array(n); const passes = new Int16Array(n); const strikes = new Int8Array(n); const shut = new Int8Array(n); const lost = new Int16Array(n); const lostEyes = new Int16Array(n);
    const bit = (c) => 1 << names.indexOf(rank(c)); const joker = (c) => c[0] === 'X'; const EYES = names.map((r) => ({ A: 1, T: 10, J: 10, Q: 10, K: 10 })[r] ?? Number(r)); const eyes = (p) => { let e = wild[p] * 20; for (let s = 0; s < 4; s++) for (let m = hand[p * 4 + s]; m; m &= m - 1) e += EYES[31 - Math.clz32(m & -m)]; return e; };
    // Was feststeht: mein Blatt, die Reihen, bekannte Karten. Der Rest wird für jede Welt neu verteilt, wer gepasst hat, bekommt nichts Passendes.
    const base = { hand: new Uint16Array(n * 4), wild: new Uint8Array(n), laid: Uint16Array.from([0, 1, 2, 3].map((s) => state.laid[SUIT[s]].reduce((m, r) => m | 1 << names.indexOf(r), 0))) }; const need = state.hands.map((h, p) => (p === seat ? 0 : h.length)); const give = (p, c) => { if (joker(c)) base.wild[p] += 1; else base.hand[p * 4 + SUIT.indexOf(suit(c))] |= bit(c); };
    for (const c of state.hands[seat]) give(seat, c); const sure = new Set(); for (const x of state.known) if (x.seat !== seat && (x.by === null || x.by === seat) && state.hands[x.seat].includes(x.card)) { give(x.seat, x.card); need[x.seat] -= 1; sure.add(x.card); }
    const pool = state.hands.flatMap((h, p) => (p === seat ? [] : h)).filter((c) => !sure.has(c)).map((c) => ({ joker: joker(c), s: joker(c) ? 0 : SUIT.indexOf(suit(c)), b: joker(c) ? 0 : bit(c), ok: state.hands.map((_, p) => p).filter((p) => p !== seat && !state.none[p].includes(c)) })); const others = state.hands.map((_, p) => p).filter((p) => p !== seat); const free = new Int8Array(n);
    function deal() {
      for (let t = 0; t < 12; t++) {
        for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const x = pool[i]; pool[i] = pool[j]; pool[j] = x; } hand.set(base.hand); wild.set(base.wild); for (let p = 0; p < n; p++) free[p] = need[p]; let ok = true;
        for (let tight = 0; tight < 2 && ok; tight++) for (const c of pool) {           // erst, was nicht jeder haben kann
          if ((c.ok.length < others.length) === !!tight) continue; const list = c.ok.length && t < 11 ? c.ok : others; let sum = 0; for (const p of list) sum += free[p]; if (!sum) { ok = false; break; } let k = rng() * sum; let who = -1; for (const p of list) { k -= free[p]; if (k < 0 && free[p]) { who = p; break; } } if (who < 0) who = list.find((p) => free[p]); free[who] -= 1; if (c.joker) wild[who] += 1; else hand[who * 4 + c.s] |= c.b;
        }
        if (ok) return true;
      }
      return false;
    }
    const wurf = new Uint16Array(n * 4); const lage = new Uint16Array(4); const M = { own: 1.06, far: 0.04, next: -0.4, gift: -0.39, foe: 0.45, end: 1.35, ...tune?.wahl };
    const V = (p, s, at) => { const paths = T.paths[at]; const own = wurf[p * 4 + s] & ~(1 << at); const on = lage[s]; let v = 0; let beyond = 0; for (const path of paths) { let open = 0; let far = 0; for (const x of path) { const b = 1 << x; if (on & b) continue; far += 1; if (own & b) { v += M.own + M.far * far; if (!open) v += M.next; } else { open += 1; v -= open === 1 ? M.gift : M.foe; } } beyond += far; } return beyond ? v : v + M.end; };
    function gewicht(ev) { wurf.set(hand); lage.set(base.laid); let lw = 0; for (let i = ev.length - 1; i >= 0; i--) { const e = ev[i]; lage[e.s] &= ~(1 << e.at); wurf[e.p * 4 + e.s] |= 1 << e.at; if (e.p === seat) continue; let z = 0; let own = 0; for (let s = 0; s < 4; s++) for (let m = (T.fits(lage[s])) & wurf[e.p * 4 + s]; m; m &= m - 1) { const at = 31 - Math.clz32(m & -m); const x = Math.exp(V(e.p, s, at) / (tune?.tau || 1)); z += x; if (s === e.s && at === e.at) own = x; } lw += Math.log((own / z) * 0.95 + 0.02); } return lw; }
    /** Faustregel wie rate(), nur mit eigenen Gewichten. */
    function value(p, s, at) {
      const f = faust ? faust[p] : F; const paths = T.paths[at]; if (!paths.length) return 0.4; const own = hand[p * 4 + s] & ~(1 << at); const on = laid[s]; let v = 0; let beyond = 0;
      for (const path of paths) { let open = 0; let far = 0; for (const x of path) { const b = 1 << x; if (on & b) continue; far += 1; if (own & b) { v += f.own + f.far * far; if (!open) v += f.next; } else { open += 1; v -= open === 1 ? f.gift : f.foe; } } beyond += far; }
      return !beyond && (at !== T.zero || opt.round) ? v + (opt.ace === 'tunnel' ? -0.3 : f.end) : v;
    }
    const out = []; const thrown = []; let turn = 0; let more = null; let idle = 0;
    const doors = (s) => { const m = laid[s]; if (isFull(m)) return 0; if (opt.single && !(m & T.start)) for (let x = 0; x < 4; x++) if (x !== s && laid[x] && !isFull(laid[x])) return 0; return T.fits(m); };
    const playing = (p) => !out.includes(p) && !thrown.includes(p); const activeCount = () => n - out.length - thrown.length;
    function advance() { more = null; if (!activeCount()) return; do turn = (turn + 1) % n; while (!playing(turn)); }
    function over() { return activeCount() < 2 || (isFull(laid[0]) && isFull(laid[1]) && isFull(laid[2]) && isFull(laid[3])) || (opt.score !== 'platz' && out.length > 0); }
    function able(p) { for (let s = 0; s < 4; s++) { const o = doors(s); if (o & (wild[p] ? T.full : hand[p * 4 + s])) return true; } return false; }
    /** Karte at von Farbe s liegt, von p oder von einem Joker. Liefert true, wenn die Runde vorbei ist. */
    function lay(p, s, at, asJoker) {
      const b = 1 << at; if (asJoker) { wild[p] -= 1; for (let q = 0; q < n; q++) if (hand[q * 4 + s] & b) { hand[q * 4 + s] &= ~b; wild[q] += 1; break; } } else hand[p * 4 + s] &= ~b; count[p] -= 1; laid[s] |= b; idle = 0; let again = false;
      if (isFull(laid[s])) { shut[p] += 1; if (all === 'nochmal') again = true; } if (count[p] && over()) return true; if (!count[p]) { out.push(p); if (over()) return true; advance(); return false; }
      if (opt.more === 'ende' && !again && !opt.round) again = opt.ace === 'beide' ? names[at] === 'A' : at === 0 || at === T.len - 1; if (opt.more === 'folge') again = true; if (again && able(p)) { more = opt.more === 'folge' || !opt.must ? 'darf' : 'muss'; return false; } advance(); return false;
    }
    function pass(p) {
      passes[p] += 1; idle += 1;
      if (opt.limit) { strikes[p] += 1; if (strikes[p] > opt.limit) { lost[p] = count[p]; lostEyes[p] = eyes(p); for (let s = 0; s < 4; s++) { laid[s] |= hand[p * 4 + s]; hand[p * 4 + s] = 0; } wild[p] = 0; count[p] = 0; idle = 0; if (activeCount() > 1) { const t = turn; thrown.push(p); turn = t; advance(); } else thrown.push(p); return over(); } }
      if (opt.pass === 'karte') { let g = p; do g = (g + n - 1) % n; while (!playing(g)); if (g !== p && count[g] > 1) { let k = Math.floor(rng() * count[g]); if (k < wild[g]) { wild[g] -= 1; wild[p] += 1; } else { k -= wild[g]; for (let s = 0; s < 4; s++) { const c = bits[hand[g * 4 + s]]; if (k >= c) { k -= c; continue; } let m = hand[g * 4 + s]; while (k--) m &= m - 1; const b = m & -m; hand[g * 4 + s] &= ~b; hand[p * 4 + s] |= b; break; } } count[g] -= 1; count[p] += 1; } }
      advance(); return false;
    }
    let bs = 0; let ba = 0; let bj = false;
    /** Sucht den Zug nach der Faustregel. Liefert 0 passen, 1 legen, 2 aufhören. */
    function pick(p) {
      let top = -1e9; let own = false; for (let s = 0; s < 4; s++) for (let m = doors(s) & hand[p * 4 + s]; m; m &= m - 1) { const at = 31 - Math.clz32(m & -m); own = true; const v = value(p, s, at) + rng() * (faust ? faust[p] : F).streu; if (v > top) { top = v; bs = s; ba = at; bj = false; } }
      if (wild[p] && (!own || top < -1.5)) for (let s = 0; s < 4; s++) for (let m = doors(s) & ~hand[p * 4 + s]; m; m &= m - 1) { const at = 31 - Math.clz32(m & -m); const v = value(p, s, at) + 0.6 + rng() * 0.5; if (v > top) { top = v; bs = s; ba = at; bj = true; } }
      if (top < -1e8) return 0; if (more === 'darf') return top > -0.4 ? 1 : 2; return !opt.must && !more && top < -1.6 && opt.pass !== 'zahlt' && !opt.limit && idle < activeCount() - 1 ? 0 : 1;
    }
    /** Punkte wie in der Abrechnung des Spiels, dazu ein wenig für den ersten Platz. */
    function score(whole) {
      const order = [...out]; for (let p = 0; p < n; p++) if (playing(p)) order.push(p); for (let i = thrown.length - 1; i >= 0; i--) order.push(thrown[i]); const w = order[0]; const left = (p) => (lost[p] || count[p]); let mine = 0; let sum = 0; let pot = 0; if (opt.score === 'topf') for (let p = 0; p < n; p++) pot += 1 + state.extra[p] + (opt.pass === 'zahlt' ? passes[p] : 0) + (p === w ? 0 : left(p)); let rest = 0; if (opt.score === 'plus') for (let p = 0; p < n; p++) if (p !== w) rest += left(p);
      for (let p = 0; p < n; p++) { const cost = opt.pass === 'zahlt' ? passes[p] : 0; let x; if (opt.score === 'topf') x = (p === w ? pot : 0) - 1 - state.extra[p] - cost - (p === w ? 0 : left(p)); else x = (opt.score === 'platz' ? n - 1 - order.indexOf(p) : opt.score === 'sieg' ? (p === w ? 1 : 0) : opt.score === 'plus' ? (p === w ? rest : 0) : p === w ? 0 : opt.score === 'augen' ? -(lostEyes[p] || eyes(p)) : -left(p)) - cost; if (opt.closed === 'bonus') x += shut[p]; sum += x; if (whole) whole[p] = x; if (p === seat) mine = x; }
      return whole || mine - (sum - mine) / (n - 1) + (w === seat ? (opt.score === 'augen' ? 5 : opt.score === 'sieg' ? 0 : 1) : 0);
    }
    function play(a, saved, savedWild, whole = false) {
      hand.set(saved); wild.set(savedWild); laid.set(base.laid); for (let p = 0; p < n; p++) { count[p] = state.hands[p].length; passes[p] = state.passes[p]; strikes[p] = state.strikes[p]; shut[p] = state.shut[p]; lost[p] = state.lost[p] ? state.lost[p].length : 0; lostEyes[p] = state.lost[p] ? lostWorth[p] : 0; } out.length = 0; out.push(...state.out); thrown.length = 0; thrown.push(...state.thrown); turn = seat; more = state.more; idle = state.idle;
      let done = false; if (a) { if (a.kind === 1) done = lay(seat, a.s, a.at, a.joker); else if (a.kind === 0) done = pass(seat); else advance(); }
      for (let i = 0; i < 500 && !done; i++) { const p = turn; const k = pick(p); if (k === 1) done = lay(p, bs, ba, bj); else if (k === 0) done = pass(p); else advance(); }
      return score(whole ? [] : null);
    }
    const lostWorth = state.lost.map((l) => (l ? kit.sum(l, (c) => (joker(c) ? 20 : EYES[names.indexOf(rank(c))])) : 0));
    return { deal, play, hand, wild, names, gewicht };
  }
  function master({ legal, seat, rng, ms }, state) {
    const end = performance.now() + Math.min(P.zeit, ms * 0.85); const { n } = state; const { deal, play, hand, wild, names, gewicht } = stage(state, seat, rng); const EV = (tune?.lesen ? state.spur : []).map((e) => ({ p: e.p, s: SUIT.indexOf(e.c[0]), at: names.indexOf(e.c[1]) })); const pool = []; { let sum = 0; for (let i = 0; i < (tune?.lesen ? 500 : 1); i++) { if (!deal()) break; const lw = gewicht(EV); pool.push({ lw, h: hand.slice() }); } const m = Math.max(...pool.map((x) => x.lw)); for (const x of pool) { x.w = Math.exp(x.lw - m); sum += x.w; } let a = 0; for (const x of pool) { a += x.w / sum; x.c = a; } } const ziehe = () => { const u = rng(); let lo = 0; let hi = pool.length - 1; while (lo < hi) { const k = (lo + hi) >> 1; if (pool[k].c < u) lo = k + 1; else hi = k; } hand.set(pool[lo].h); return true; };
    let arms = []; for (const a of legal) { const [verb, c] = a.id.split(':'); const kind = c ? 1 : verb === 'fertig' ? 2 : 0; arms.push({ id: a.id, kind, s: c ? SUIT.indexOf(suit(c)) : 0, at: c ? names.indexOf(rank(c)) : 0, joker: verb === 'joker', sum: 0, sq: 0 }); }
    let k = 0; const saved = new Uint16Array(n * 4); const savedWild = new Uint8Array(n);
    for (let i = 1; i <= P.welten; i++) {
      if ((i & 7) === 0 && performance.now() > end) break; if (!(tune?.lesen ? ziehe() : deal())) break; saved.set(hand); savedWild.set(wild); for (const a of arms) { const x = play(a, saved, savedWild); a.sum += x; a.sq += x * x; } k = i;
      if (i >= 64 && i % 32 === 0) { const top = arms.reduce((p, q) => (q.sum > p.sum ? q : p)); const err = (x) => (x.sq / i - (x.sum / i) ** 2) / i; arms = arms.filter((x) => x === top || (top.sum - x.sum) / i < 2.8 * Math.sqrt(err(x) + err(top) + 1e-9)); if (arms.every((x) => x.id === top.id)) break; }
    }
    return k ? arms.reduce((p, q) => (q.sum > p.sum ? q : p)).id : null;
  }

  return {
    W, top: 4, stage: (g, ...x) => { game = g; return stage(...x); }, F,   // stage und F für Tests und zum Einstellen der Faustregel
    choose({ legal, seat, level, rng, game: g, sample, ms = 1200 }) {
      if (legal.length === 1) return legal[0].id;
      if (level === 4) { game = g; const now = sample(); if (now.start) { const id = master({ legal, seat, rng, ms }, now); if (id) return id; } }
      const began = performance.now(); game = g; const state = sample(); const value = (a) => { const [verb, c] = a.id.split(':'); return c ? rate(state, seat, c) + (verb === 'joker' ? 0.4 : 0) : a.id === 'fertig' ? -0.4 : -1.4; };
      const list = legal.map((a) => ({ id: a.id, v: value(a) })).sort((a, b) => b.v - a.v);
      // Stufe 1 legt einfach irgendetwas, das passt.
      if (level === 1) { const cards = list.filter((x) => x.id !== 'passen'); return cards[rng.int(cards.length)].id; }
      // Stufe 2 sieht zuerst auf die eigenen Karten und denkt selten daran, was sie den anderen öffnet.
      if (level === 2) { const plain = legal.map((a) => { const c = a.id.split(':')[1]; return { id: a.id, v: (c ? (state.start ? g.reach(state, seat, c) : value(a) * 0.3) : a.id === 'fertig' ? -0.5 : -1) + rng() * 0.7 }; }); return plain.reduce((x, y) => (y.v > x.v ? y : x)).id; }
      const few = list.slice(0, 7).map((x) => ({ ...x, sum: 0 })); let n = 0;
      while (n < 250 && (n < 3 || performance.now() - began < LIMIT)) {
        const world = n ? sample() : state; const seed = rng.int(1e9);
        for (const x of few) { const s = g.copy(world); const r = kit.makeRng(seed); g.apply(s, seat, x.id, quiet(r)); finish(s, r); const p = g.points(s); x.sum += p[seat] - (kit.sum(p, (y) => y) - p[seat]) / (p.length - 1) + (g.places(s)[0] === seat ? 1 : 0); }
        n++;
      }
      let best = few[0]; for (const x of few) if (x.sum / n + x.v * 0.1 > best.sum / n + best.v * 0.1) best = x; return best.id;
    },
  };
};
/*PROBE*/ export default (kit) => { const V = {"5": {"lesen": 1, "welten": 500}, "6": {"welten": 500}, "7": {"lesen": 1, "welten": 500, "tau": 0.6}}; const b = bau(kit); const alt = Object.fromEntries(Object.entries(V).map(([k, t]) => [k, bau(kit, t)])); return { ...b, choose: (x) => (alt[x.level] ? alt[x.level].choose({ ...x, level: 4 }) : b.choose(x)) }; };
