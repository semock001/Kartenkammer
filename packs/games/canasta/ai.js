/*
 * KI für Canasta. Farben sind (bis auf die roten Dreien) egal, deshalb rechnet sie nur mit Anzahlen je Wert.
 * Stufe 1 und 2 spielen nach Faustregeln, Stufe 1 übersieht dabei vieles. Stufe 3 prüft ihre wenigen sinnvollen
 * Möglichkeiten (Paket oder Stapel, auslegen oder warten, welche Karte weg) in vielen gedachten Verteilungen
 * und spielt jede mit denselben Faustregeln bis zum Ende der Runde.
 *
 * choose() wird für jeden Tipp neu gefragt. Der Zufall hängt nur an der Lage, so verfolgt sie ein Vorhaben bis zum Ende.
 *
 * Werte als Zahlen: 0 schwarze Drei, 1 bis 11 Vier bis Ass, 12 Zwei, 13 Joker, 14 rote Drei.
 */
export default (kit) => {
  const RANKS = '3456789TJQKA2'; const VAL = [5, 5, 5, 5, 5, 10, 10, 10, 10, 10, 10, 20, 20, 50, 0];
  const code = (c) => (c[0] === 'X' ? 13 : c[1] === '3' && 'HD'.includes(c[0]) ? 14 : RANKS.indexOf(c[1]));

  /* ---------------------------------------------------------- Lage */
  function counts(cards) { const a = new Uint8Array(15); for (const c of cards) a[code(c)] += 1; return a; }
  function world(state, me, game) {
    const n = state.hands.length; const T = state.melds.length; const { rules } = state;
    const nat = []; const wil = []; const pts = [];
    for (let t = 0; t < T; t++) { nat[t] = new Uint8Array(15); wil[t] = new Uint8Array(15); pts[t] = 0; for (const r of Object.keys(state.melds[t])) for (const c of state.melds[t][r]) { const k = r === 'W' ? 14 : RANKS.indexOf(r); if (game.isWild(c)) wil[t][k] += 1; else nat[t][k] += 1; pts[t] += VAL[code(c)]; } }
    const known = state.hands.map((h, i) => counts(i === me ? h : state.known[i])); const need = state.hands.map((h, i) => (i === me ? 0 : h.length - state.known[i].length));
    const pool = [...state.stock, ...state.hands.flatMap((h, i) => (i === me ? [] : h.filter((c) => !state.known[i].includes(c))))].map(code);
    return { n, T, me, team: state.team, rules, nat, wil, pts, known, need, pool: Uint8Array.from(pool), stock: state.stock.length, pile: state.pile.map(code), ice: rules.gefroren || state.pile.some((c) => game.isWild(c) || game.isRed(c)), reds: state.reds.map((x) => x.length), min: state.melds.map((_, t) => game.need(state, t)), laid: state.laid.slice(), turn: state.turn, size: state.hands.map((h) => h.length), phase: state.phase, busy: state.busy, lead: state.sum.slice() };
  }
  /** Eine denkbare Verteilung als eigene Spielwelt. */
  function deal(w, rng) {
    const a = w.pool.slice(); for (let i = a.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const x = a[i]; a[i] = a[j]; a[j] = x; }
    const hand = w.known.map((h) => h.slice()); let at = 0; const later = [];
    for (let i = 0; i < w.n; i++) for (let k = 0; k < w.need[i]; k++) { while (a[at] === 14) { later.push(14); at++; } hand[i][a[at++]] += 1; }
    const stock = Array.from(a.subarray(at)); for (const x of later) stock.splice((rng() * (stock.length + 1)) | 0, 0, x);
    return { ...w, hand, stock, nat: w.nat.map((x) => x.slice()), wil: w.wil.map((x) => x.slice()), pts: w.pts.slice(), pile: w.pile.slice(), reds: w.reds.slice(), min: w.min.slice(), laid: w.laid.slice(), size: w.size.slice(), out: -1, done: false, hidden: false };
  }

  const full = (g, t) => { let k = 0; for (let r = 1; r < 12; r++) if (g.nat[t][r] + g.wil[t][r] >= 7) k++; return k + (g.wil[t][14] >= 7 ? 1 : 0); };
  const isOpen = (g, t) => g.pts[t] > 0;
  function score(g, t) {
    let v = g.pts[t]; let k = 0; for (let r = 1; r < 12; r++) if (g.nat[t][r] + g.wil[t][r] >= 7) { v += g.wil[t][r] ? 300 : 500; k++; } if (g.wil[t][14] >= 7) { v += g.rules.joker; k++; }
    const red = g.reds[t] === 4 ? 800 : g.reds[t] * 100; v += (g.rules.dreien ? k : g.pts[t]) ? red : -red; if (g.out >= 0 && g.team[g.out] === t) v += g.hidden ? 200 : 100;
    for (let i = 0; i < g.n; i++) if (g.team[i] === t) for (let r = 0; r < 14; r++) v -= g.hand[i][r] * VAL[r]; return v;
  }

  /* ---------------------------------------------------------- Auslegen */
  const L = new Uint8Array(15);                                     // was ausgelegt werden soll, je Wert
  /**
   * Erste Auslage ab min Punkten, möglichst ohne Joker. key: Wert der obersten Karte des Pakets, sonst -1.
   * Schreibt die Handkarten in L und liefert die Zahl der Joker darin, oder -1.
   */
  function opening(h, min, key, most) {
    const two = h[12]; const all = two + h[13]; const base = key >= 0 ? VAL[key] * (1 + h[key]) : 0;
    for (let w = 0; w <= Math.min(all, most); w++) for (let big = 0; big < (w ? 2 : 1); big++) {
      L.fill(0); const x = big ? Math.min(w, h[13]) : Math.max(0, w - two); L[13] = x; L[12] = w - x; let p = base + x * 50 + (w - x) * 20; if (key >= 0) L[key] = h[key]; let pairs = 0; let room = key >= 0 ? 3 : 0;
      for (let r = 11; r > 0 && (p < min || w > room); r--) if (r !== key && h[r] >= 3) { L[r] = h[r]; p += h[r] * VAL[r]; room += 3; }
      for (let r = 11; r > 0 && pairs < w && (p < min || w - pairs > room); r--) if (r !== key && h[r] === 2) { L[r] = 2; p += 2 * VAL[r]; pairs++; room += 2; }
      if (p < min || w - pairs > room) continue; let any = key >= 0; for (let r = 1; r < 12; r++) if (L[r]) any = true; if (!any) continue;
      for (let r = 1; r < 12; r++) if (r !== key && L[r] >= 3 && p - L[r] * VAL[r] >= min && w - pairs <= room - 3) { p -= L[r] * VAL[r]; L[r] = 0; room -= 3; }
      return w;
    }
    return -1;
  }
  const laying = () => { let n = 0; for (let r = 0; r < 15; r++) n += L[r]; return n; };
  /** Legt L aus der Hand von p aus. Joker füllen erst Paare auf, dann, was einem Canasta am nächsten ist. */
  function put(g, p, extra = -1, only = 0) {
    const t = g.team[p]; const h = g.hand[p]; const nat = g.nat[t]; const wil = g.wil[t]; if (extra >= 0) { nat[extra] += 1; g.pts[t] += VAL[extra]; }
    for (let r = 0; r < 12; r++) if (L[r]) { nat[r] += L[r]; h[r] -= L[r]; g.pts[t] += L[r] * VAL[r]; g.size[p] -= L[r]; }
    for (let r = 13; r > 11; r--) while (L[r]) {
      let to = only; if (!to) { let best = -1; for (let k = 1; k < 12; k++) { const m = nat[k] + wil[k]; if (!nat[k] || wil[k] >= 3 || (!L[k] && k !== extra && m >= 7)) continue; const v = (m < 3 ? 100 : 0) + (m === 6 ? 50 : 0) + (m < 7 ? m : -5); if (v > best) { best = v; to = k; } } }
      if (!to) break; wil[to] += 1; h[r] -= 1; L[r] -= 1; g.size[p] -= 1; g.pts[t] += VAL[r];
    }
    g.min[t] = 0; g.busy = true;
  }

  /** Was legt man nach Faustregel aus? Schreibt L, liefert { n, to } (to: Reihe, die Joker bekommt). */
  function layPlan(g, p, bold) {
    const t = g.team[p]; const h = g.hand[p]; const size = g.size[p]; const ready = full(g, t); L.fill(0);
    if (g.min[t]) { const late = g.stock.length < 40 || g.pts.some((x, k) => k !== t && x > 0); const w = opening(h, g.min[t], -1, bold ? 4 : late ? 2 : 1); if (w < 0) { L.fill(0); return { n: 0, to: 0 }; } const n = laying(); if (size - n < 2) { L.fill(0); return { n: 0, to: 0 }; } return { n, to: 0 }; }
    let n = 0; let gain = ready;
    for (let r = 1; r < 12; r++) { const m = g.nat[t][r] + g.wil[t][r]; if (h[r] && (m || h[r] >= 3)) { L[r] = h[r]; n += h[r]; if (m < 7 && m + h[r] >= 7) gain += 1; } }
    // Joker, um ein Canasta voll zu machen
    let to = 0; const wild = h[12] + h[13]; const near = Math.min(...g.size.filter((_, i) => g.team[i] !== t));
    if (wild) { let best = 9; for (let r = 1; r < 12; r++) { const have = g.nat[t][r] + g.wil[t][r] + L[r]; const miss = 7 - have; if (!(g.nat[t][r] || L[r]) || miss <= 0 || miss > wild || g.wil[t][r] + miss > 3) continue; const pure = !g.wil[t][r] && have >= 5 && near > 4 && ready >= g.rules.goals; if (!pure && miss < best && (miss < 3 || gain < g.rules.goals)) { best = miss; to = r; } }
      if (to) { let k = best; const two = Math.min(k, h[12]); L[12] = two; k -= two; L[13] = k; n += best; gain += 1; } }
    if (g.rules.joker && !to && (wild >= 5 || g.wil[t][14])) { const k = Math.min(wild, 7 - g.wil[t][14]); if (k > 0 && (g.wil[t][14] || k >= 3)) { L[12] = Math.min(k, h[12]); L[13] = k - L[12]; n += k; to = 14; if (g.wil[t][14] + k >= 7) gain += 1; } }
    const keep = gain >= g.rules.goals ? 0 : 2; while (n > size - keep) { let r = 11; while (r > 0 && !L[r]) r--; if (!r) { L[12] = L[13] = 0; to = 0; break; } const m = g.nat[t][r] + g.wil[t][r]; const x = m ? 1 : L[r]; L[r] -= x; n -= x; if (to === r) { L[12] = L[13] = 0; to = 0; } n = laying(); }
    n = laying(); if (n > size - (after(g, t, to) >= g.rules.goals ? 0 : 2)) { L.fill(0); return { n: 0, to: 0 }; }
    // Paar und Joker als neue Reihe, wenn es eng wird
    return { n, to };
  }
  /** Canastas des Teams, wenn L liegt. */
  function after(g, t, to) { let k = 0; const w = L[12] + L[13]; for (let r = 1; r < 12; r++) if (g.nat[t][r] + g.wil[t][r] + L[r] + (to === r ? w : 0) >= 7) k++; return k + (g.wil[t][14] + (to === 14 ? w : 0) >= 7 ? 1 : 0); }
  function putPlan(g, p, plan) { if (!plan.n) return; if (plan.to === 14) { const t = g.team[p]; for (const r of [12, 13]) { g.wil[t][14] += L[r]; g.hand[p][r] -= L[r]; g.size[p] -= L[r]; g.pts[t] += L[r] * VAL[r]; L[r] = 0; } } put(g, p, -1, plan.to === 14 ? 0 : plan.to); }

  /* ---------------------------------------------------------- Paket */
  /** 0 geht nicht, 1 passt zu einer Reihe, 2 Paar aus der Hand, 3 eine Karte und ein Joker. Bei der ersten Auslage steht danach L bereit. */
  function takeable(g, p) {
    const k = g.pile.length; if (!k) return 0; const r = g.pile[k - 1]; if (r === 0 || r > 11) return 0; const t = g.team[p]; const h = g.hand[p]; const m = g.nat[t][r] + g.wil[t][r];
    if (m >= 7 && g.rules.fertig) return 0; const rest = g.size[p] + k - 1; const free = full(g, t) >= g.rules.goals || (m === 6);
    if (g.min[t]) { if (h[r] < 2) return 0; const w = opening(h, g.min[t], r, 3); return w >= 0 && rest - laying() >= 2 ? 2 : 0; }
    if (m && !g.ice) return rest >= 2 || free ? 1 : 0; if (h[r] >= 2) return rest - 2 >= 2 || free ? 2 : 0; if (!g.ice && h[r] === 1 && h[12] + h[13]) return rest - 2 >= 2 ? 3 : 0; return 0;
  }
  function take(g, p, how) {
    const r = g.pile[g.pile.length - 1]; const t = g.team[p]; const h = g.hand[p]; if (!g.min[t] || how !== 2) { L.fill(0); if (how === 2) L[r] = 2; if (how === 3) { L[r] = 1; L[h[12] ? 12 : 13] = 1; } }
    put(g, p, r); for (let i = 0; i < g.pile.length - 1; i++) { const x = g.pile[i]; if (x === 14) g.reds[t] += 1; else { h[x] += 1; g.size[p] += 1; } } g.pile.length = 0; g.ice = g.rules.gefroren;
  }
  function wantsPile(g, p, how, rng) {
    const k = g.pile.length; const t = g.team[p]; if (g.size[p] <= 3 && full(g, t) >= g.rules.goals && k < 5) return false;
    if (g.min[t]) return k >= 3 || g.stock.length < 40 || rng() < 0.35; const r = g.pile[k - 1]; const m = g.nat[t][r] + g.wil[t][r]; return k >= 3 || m >= 3 || (how === 2 ? rng() < 0.6 : how === 1 || rng() < 0.3);
  }

  /* ---------------------------------------------------------- Abwerfen */
  /** Wie teuer ist es, Wert r abzuwerfen? Zählt, was der Nächste damit anfangen kann und was es die eigene Hand kostet. */
  function price(g, p, r, eye) {
    const h = g.hand[p]; const t = g.team[p]; const mine = h[r]; const next = (p + 1) % g.n; const o = g.team[next]; const pile = g.pile.length + 1;
    if (r === 0) return pile > 3 ? 1 : 9; if (r > 11) return (r === 13 ? 85 : 45) - (g.ice || !isOpen(g, o) || isOpen(g, t) ? 0 : Math.min(30, pile * 4));
    let risk = 0; const m = g.nat[o][r] + g.wil[o][r];
    if (o !== t) {
      const out = Math.max(0, 8 - g.nat[0][r] - g.nat[1][r] - (g.T > 2 ? g.nat[2][r] : 0) - mine - eye.gone[r]); const lam = out * g.size[next] / Math.max(1, eye.hidden) * (eye.gone[r] ? 0.55 : 1); const two = eye.sure[next][r] >= 2 ? 1 : 1 - Math.exp(-lam) * (1 + lam); const one = 1 - Math.exp(-lam);
      if (g.min[o]) risk = two * 0.6; else if (g.ice) risk = two; else if (m && !(g.rules.fertig && m >= 7)) risk = 1; else risk = Math.min(1, two + one * 0.35);
    }
    const own = g.nat[t][r] + g.wil[t][r]; const use = own ? (own >= 7 ? 12 : 24) : mine >= 3 ? 26 : mine === 2 ? 11 + VAL[r] * 0.4 : 0; return risk * (14 + pile * 13) + use - VAL[r] * 0.25;
  }
  function look(g) { const gone = new Uint8Array(15); for (const x of g.pile) gone[x] += 1; let hidden = g.stock.length; for (let i = 0; i < g.n; i++) if (i !== g.turn) hidden += g.size[i]; return { gone, hidden, sure: g.known }; }
  function drop(g, p, rng, noise) { const eye = look(g); let best = -1; let cost = 1e9; for (let r = 0; r < 14; r++) if (g.hand[p][r]) { const v = price(g, p, r, eye) + rng() * noise; if (v < cost) { cost = v; best = r; } } return best; }

  /* ---------------------------------------------------------- Durchspielen */
  function throwAway(g, p, r) { g.hand[p][r] -= 1; g.size[p] -= 1; g.pile.push(r); if (r > 11) g.ice = true; if (!g.size[p]) { end(g, p); return; } if (g.busy) g.laid[p] = true; g.busy = false; g.turn = (p + 1) % g.n; g.phase = 'ziehen'; }
  function end(g, p) { g.done = true; g.out = p; if (p >= 0) g.hidden = !g.laid[p]; }
  function pull(g, p) { let n = g.rules.draw; while (n && g.stock.length) { const c = g.stock.pop(); if (c === 14) { g.reds[g.team[p]] += 1; continue; } g.hand[p][c] += 1; g.size[p] += 1; n--; } g.phase = 'spielen'; if (n === g.rules.draw) end(g, -1); }
  function turn(g, rng) {
    const p = g.turn; if (g.phase === 'ziehen') { const how = takeable(g, p); if (how && (wantsPile(g, p, how, rng) || !g.stock.length)) { if (g.min[g.team[p]]) takeable(g, p); take(g, p, how); g.phase = 'spielen'; if (!g.size[p]) { end(g, p); return; } } else { if (!g.stock.length) { end(g, -1); return; } pull(g, p); if (g.done) return; } }
    for (let i = 0; i < 3; i++) { const plan = layPlan(g, p, false); if (!plan.n) break; putPlan(g, p, plan); if (!g.size[p]) { end(g, p); return; } }
    if (g.size[p] === 1 && full(g, g.team[p]) < g.rules.goals) { g.done = true; return; }                // kommt nur vor, wenn die Faustregel sich verplant
    throwAway(g, p, drop(g, p, rng, 5));
  }
  function play(g, rng, limit = 90) { for (let i = 0; i < limit && !g.done; i++) turn(g, rng); let best = -1e9; const t = g.team[g.me]; for (let k = 0; k < g.T; k++) if (k !== t) best = Math.max(best, score(g, k)); return score(g, t) - best; }

  /** Vergleicht Möglichkeiten in denselben gedachten Verteilungen. options: Funktionen (g) => void. Liefert die Nummer der besten. */
  function compare(w, options, rng, rounds) {
    if (options.length < 2) return 0; const sum = options.map(() => 0); const stop = performance.now() + 420;
    for (let k = 0; k < rounds && (k < 12 || performance.now() < stop); k++) { const seed = Math.floor(rng() * 2 ** 31); options.forEach((f, i) => { const dice = kit.makeRng(seed); const g = deal(w, dice); f(g); sum[i] += g.done ? play(g, dice) : play(g, dice); }); }
    let best = 0; for (let i = 1; i < sum.length; i++) if (sum[i] > sum[best]) best = i; return best;
  }

  /* ---------------------------------------------------------- Vom Vorhaben zum Tipp */
  /** Echte Karten zu L aus der Hand. */
  function pickCards(hand, want) { const left = want.slice(); return hand.filter((c) => { const r = code(c); if (!left[r]) return false; left[r] -= 1; return true; }); }

  function decide(state, seat, level, game, legal) {
    const w = world(state, seat, game); const key = `${seat}|${level}|${state.turns}|${state.phase}|${state.hands[seat].join()}|${state.pile.length}|${state.stock.length}`; let seed = 7; for (let i = 0; i < key.length; i++) seed = (seed * 31 + key.charCodeAt(i)) | 0; const rng = kit.makeRng(seed >>> 0);
    const can = (id) => legal.some((a) => a.id === id);
    if (state.phase === 'ziehen') {
      const other = can('stapel') ? 'stapel' : 'schluss'; if (!can('paket')) return { cards: [], act: other };
      const g = deal(w, rng); const how = takeable(g, seat) || 2; if (level === 1) return { cards: [], act: rng() < 0.6 ? 'paket' : other }; if (level === 2 || other === 'schluss') return { cards: [], act: wantsPile(g, seat, how, rng) || other === 'schluss' ? 'paket' : other };
      const best = compare(w, [(x) => { const k = takeable(x, seat); if (k) { take(x, seat, k); x.phase = 'spielen'; if (!x.size[seat]) end(x, seat); } }, (x) => pull(x, seat)], rng, 900); return { cards: [], act: best === 0 ? 'paket' : other };
    }
    // Auslegen: höchstens drei Möglichkeiten, eine davon ist warten
    const hand = state.hands[seat]; const base = deal(w, kit.makeRng(1)); const tries = []; const seen = new Set();
    const add = (cards, to) => { if (!cards || !cards.length) return; const k = `${cards.slice().sort().join()}|${to || ''}`; if (seen.has(k)) return; const x = game.lay(state, seat, cards, to ? { to } : {}); if (!x.ok) return; seen.add(k); tries.push({ cards, act: to ? `an:${to}` : 'auslegen', out: x.rest <= 1 && game.done(x.melds).length >= state.rules.goals }); };
    const total = game.whole(state, seat); if (total) add(total);
    const plan = layPlan(base, seat, level === 3); if (plan.n) {
      const only = plan.to && RANKS[plan.to]; const wild = pickCards(hand, L.map((x, r) => (r > 11 ? x : 0))); const real = pickCards(hand, L.map((x, r) => (r < 12 ? x : 0)));
      if (plan.to === 14) add(wild, 'W'); if (base.min[state.team[seat]]) add([...real, ...wild]); else { add(real); if (only) add(wild, only); if (!real.length && only) add(wild, only); if (wild.length && only && real.length) add([...real.filter((c) => c[1] === only), ...wild]); }
    }
    if (level === 1 && tries.length && !tries[0].out && rng() < 0.3) tries.length = 0;
    if (level < 3 && tries.length) return tries[0];
    const drops = []; { const eye = look(base); for (let r = 0; r < 14; r++) if (base.hand[seat][r]) drops.push({ r, v: price(base, seat, r, eye) + (level === 1 ? rng() * 45 : 0) }); drops.sort((a, b) => a.v - b.v); }
    const cardOf = (r) => hand.find((c) => code(c) === r); const mayDrop = hand.length > 1 || game.done(state.melds[state.team[seat]]).length >= state.rules.goals;
    if (!mayDrop) return tries[0] || { cards: [hand[0]], act: 'abwerfen' };
    if (level < 3) return { cards: [cardOf(drops[0].r)], act: 'abwerfen' };
    const throwIt = (r) => (g) => throwAway(g, seat, r);
    if (tries.length) {
      const options = tries.map((x) => (g) => { const c = counts(x.cards); L.set(c); const to = x.act.startsWith('an:') ? (x.act === 'an:W' ? 14 : RANKS.indexOf(x.act[3])) : 0; putPlan(g, seat, { n: x.cards.length, to }); if (!g.size[seat]) end(g, seat); });
      options.push(throwIt(drops[0].r)); const best = compare(w, options, rng, 700); if (best < tries.length) return tries[best];
    }
    const few = drops.slice(0, 5); return { cards: [cardOf(few[compare(w, few.map((d) => throwIt(d.r)), rng, 800)].r)], act: 'abwerfen' };
  }

  let last = { key: '', goal: null };
  return {
    /** Das Vorhaben hinter dem letzten Zug, für die Begründung im Tipp (explain). */
    goal: () => last.goal,
    choose({ seat, level = 2, legal, sample, game }) {
      const state = sample(); const can = new Set(legal.map((a) => a.id)); const key = JSON.stringify([seat, level, state.turns, state.phase, state.hands[seat], state.pile.length, state.melds, state.rules]);
      if (last.key !== key) last = { key, goal: decide(state, seat, level, game, legal) };
      const { cards, act } = last.goal; const { pick } = state;
      // Zwei gleiche Karten sind austauschbar: Es zählt, was gewählt ist, nicht welches Exemplar
      const rest = cards.slice(); const spare = []; for (const c of pick) { const i = rest.indexOf(c); if (i >= 0) rest.splice(i, 1); else spare.push(c); }
      const extra = spare.find((c) => { const i = rest.findIndex((x) => code(x) === code(c)); if (i < 0) return true; rest.splice(i, 1); return false; });
      if (extra) return can.has('leeren') ? 'leeren' : `wahl:${extra}`; if (!rest.length && can.has(act)) return act;
      if (cards.length > 2 && !pick.length && can.has('fertige')) { const quick = game.ready(state, seat); if (quick.length === cards.length && quick.every((c) => cards.includes(c))) return 'fertige'; }
      if (rest.length) return `wahl:${rest[0]}`;
      return can.has('abwerfen') ? 'abwerfen' : can.has('stapel') ? 'stapel' : legal[0].id;
    },
  };
};
