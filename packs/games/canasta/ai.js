/*
 * KI für Canasta. Farben sind (bis auf die roten Dreien und bei Folgen) egal, deshalb rechnet sie nur mit Anzahlen je Wert.
 * Stufe 1 und 2 spielen nach Faustregeln, Stufe 1 übersieht dabei vieles. Stufe 3 prüft ihre wenigen sinnvollen
 * Möglichkeiten (Paket oder Stapel, auslegen oder warten, welche Karte weg) in vielen gedachten Verteilungen
 * und spielt jede mit denselben Faustregeln bis zum Ende der Runde.
 *
 * Stufe 4 („Profi“) macht es wie Stufe 3, nur gründlicher: mehr Möglichkeiten (auch nur einen Teil auslegen), Faustregeln, die
 * sehen, wann das ganze Blatt auf den Tisch passt, und Verteilungen, die zum bisherigen Spiel passen: Was jemand abgeworfen hat,
 * hat er kaum noch, und was zu seinen Reihen passt, liegt schon. Die Zeit bekommen die Züge, die noch im Rennen sind.
 *
 * choose() wird für jeden Tipp neu gefragt. Der Zufall hängt nur an der Lage, so verfolgt sie ein Vorhaben bis zum Ende.
 *
 * Werte als Zahlen: 0 schwarze Drei, 1 bis 11 Vier bis Ass, 12 Zwei, 13 Joker, 14 rote Drei. Gibt es Folgen, steckt die Farbe
 * mit drin (Wert + 16 · Farbe), und fine[sitz] zählt genau diese Karten.
 * Dürfen mehrere Reihen eines Werts liegen (multi), stehen in nat und wil nur die angefangenen, fertige zählt books.
 */
export default (kit, tune) => {
  /*
   * Gewichte der Faustregeln. OLD spielen die Stufen 1 bis 3. PRO hat sich in vielen Partien gegen OLD durchgesetzt und spielt für Profi, auch in
   * seinen gedachten Partien. two, ice, one, seen: wie wahrscheinlich der Nächste das Paket mit dieser Karte bekommt, base und pile: was das kostet,
   * own, full, three, pair, pairVal, val: was die Karte der eigenen Hand wert ist, black, blackBig, joker, deuce, freeze: Sperren und Einfrieren,
   * big, lone, both, wild: ab wann das Paket lohnt, first, late: Joker in der ersten Auslage, whole: mit dem ganzen Blatt Schluss machen.
   * Nur PRO: shun: so selten hat jemand noch, was er abgeworfen hat, wide: Abwürfe zur Auswahl, parts: auch nur einen Teil auslegen, most, least, cut,
   * margin: Verteilungen höchstens und mindestens, ab wann ein Zug ausscheidet, wie deutlich er besser sein muss.
   */
  const OLD = { two: 0.6, ice: 1, one: 0.35, seen: 0.55, base: 14, pile: 13, own: 24, full: 12, three: 26, pair: 11, pairVal: 0.4, val: 0.25, black: 9, blackBig: 1, joker: 85, deuce: 45, freeze: 4, big: 3, lone: 0.35, both: 0.6, wild: 0.3, first: 1, late: 2, whole: 0, noise: 5 };
  const PRO = { ...OLD, whole: 1, wild: 0, joker: 120, deuce: 70, three: 20, pair: 8, shun: 0.7, wide: 8, most: 6000, least: 8, cut: 2.6, margin: 0.8, parts: 1, ...tune };
  const BIG = { ...PRO, wild: OLD.wild, joker: OLD.joker, deuce: OLD.deuce, three: OLD.three, pair: OLD.pair };      // Samba, Hand and Foot und die anderen großen: Dort war an den Gewichten nichts zu holen
  let Q = OLD; let until = 0;
  const RANKS = '3456789TJQKA2'; const VAL = [5, 5, 5, 5, 5, 10, 10, 10, 10, 10, 10, 20, 20, 50, 0]; const SUITS = 'CSHD';
  const code = (c) => (c[0] === 'X' ? 13 : c[1] === '3' && 'HD'.includes(c[0]) ? 14 : RANKS.indexOf(c[1]));
  const exact = (c) => { const r = code(c); return r > 0 && r < 12 ? r + 16 * SUITS.indexOf(c[0]) : r; };

  /* ---------------------------------------------------------- Lage */
  function counts(cards) { const a = new Uint8Array(15); for (const c of cards) a[code(c)] += 1; return a; }
  /** Auslagen eines Teams als Zahlen. */
  function table(melds, game, multi) {
    const nat = new Uint8Array(15); const wil = new Uint8Array(15); const books = { clean: 0, mixed: 0, runs: 0 }; const lines = []; const shut = new Uint8Array(15); let pts = 0;
    for (const r of Object.keys(melds)) {
      const cards = melds[r]; for (const c of cards) pts += VAL[code(c)];
      if (game.isRun(r)) { if (cards.length >= 7) books.runs += 1; else lines.push({ s: SUITS.indexOf(r[1]), lo: code(cards[0]), hi: code(cards.at(-1)) }); continue; }
      const k = r === 'W' ? 14 : RANKS.indexOf(r[0]); if (multi && k < 14 && cards.length >= 7) { books[cards.some(game.isWild) ? 'mixed' : 'clean'] += 1; shut[k] += 1; continue; }
      for (const c of cards) if (game.isWild(c)) wil[k] += 1; else nat[k] += 1;
    }
    return { nat, wil, books, lines, shut, pts };
  }
  function world(state, me, game) {
    const n = state.hands.length; const T = state.melds.length; const rules = game.rules(state); const multi = rules.mehr; const see = rules.folgen ? exact : code;
    const all = state.melds.map((m) => table(m, game, multi)); const pick = (key) => all.map((x) => x[key]); const total = state.stock.length + state.pile.length + state.hands.flat().length + (state.foot || []).flatMap((f) => f || []).length + state.reds.flat().length + state.melds.flatMap((m) => Object.values(m).flat()).length;
    const known = state.hands.map((h, i) => counts(i === me ? h : state.known[i])); const need = state.hands.map((h, i) => (i === me ? 0 : h.length - state.known[i].length));
    const pool = [...state.stock, ...state.hands.flatMap((h, i) => (i === me ? [] : h.filter((c) => !state.known[i].includes(c)))), ...(state.foot || []).flatMap((f) => f || [])].map(see);
    const hold = VAL.slice(); if (rules.schwarz) hold[0] = rules.schwarz; const shun = Q.shun ? shunned(state, n) : null;
    return {
      shun, late: state.turns >= n, n, T, me, team: state.team, rules, nat: pick('nat'), wil: pick('wil'), pts: pick('pts'), known, need, pool: Uint8Array.from(pool), stock: state.stock.length, pile: state.pile.map(see), ice: rules.gefroren || state.pile.some((c) => game.isWild(c) || game.isRed(c)), reds: state.reds.map((x) => x.length), min: state.melds.map((_, t) => game.need(state, t)), laid: state.laid.slice(), turn: state.turn, size: state.hands.map((h) => h.length), phase: state.phase, busy: state.busy, lead: state.sum.slice(),
      multi, strict: !!(rules.echt || rules.gemischt || rules.folge), books: pick('books'), shut: pick('shut'), lines: pick('lines'), feet: state.foot ? state.foot.map((f) => f?.length || 0) : null, finest: rules.folgen ? state.hands.map((h, i) => { const a = new Uint8Array(64); for (const c of i === me ? h : state.known[i]) a[exact(c)] += 1; return a; }) : null,
      each: Math.round(total / 54) * 4, hold, big: state.melds.map((_, t) => game.big(state, t)), alone: rules.solo && state.allein === null, red: game.redWorth, slow: multi || n > 4 || rules.art !== 'klassisch',
    };
  }
  /** Was hat wer abgeworfen? Jeder wirft in jedem Zug eine Karte ab, also sagt der Platz im Paket, von wem sie ist. Davon hat er wohl nicht viele. */
  function shunned(state, n) { const out = Array.from({ length: n }, () => new Uint8Array(15)); const { pile } = state; for (let j = 0; j < pile.length; j++) { const k = pile.length - 1 - j; if (!k && pile.length > state.turns) break; out[(state.turn - 1 - j + n * pile.length) % n][code(pile[k])] = 1; } return out; }
  /**
   * Wie gern hat i diese Karte noch auf der Hand? Wer ausgelegt hat, hat angelegt, was zu den eigenen Reihen passt, und Drillinge liegen auch. Es bleiben
   * Paare und das, was der Gegner brauchen könnte. Die Zahlen sind an vielen echten Partien abgezählt.
   */
  function likes(w, i, h, r) {
    let v = w.shun[i][r] ? 1 - Q.shun : 1; const t = w.team[i]; if (w.multi) return v; if (w.min[t]) return r > 11 && w.late ? v * 0.4 : v; if (r > 11) return v * 0.5; if (!r) return v * 0.6; if (w.nat[t][r]) return v * 0.05; if (h[r] > 1) return v * 0.05; if (h[r]) return v;
    for (let k = 0; k < w.T; k++) if (k !== t && w.nat[k][r]) return v * 0.75; return v * 0.42;
  }
  /** Eine denkbare Verteilung als eigene Spielwelt. */
  function deal(w, rng) {
    const a = w.pool.slice(); for (let i = a.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const x = a[i]; a[i] = a[j]; a[j] = x; }
    const hand = w.known.map((h) => h.slice()); let at = 0; const later = []; const fine = w.finest && w.finest.map((x) => x.slice());
    for (let i = 0; i < w.n; i++) for (let k = 0; k < w.need[i]; k++) { while (a[at] === 14) { later.push(14); at++; } if (w.shun) for (let t = 0; t < 8 && rng() > likes(w, i, hand[i], a[at] & 15); t++) { const j = at + ((rng() * (a.length - at)) | 0); if (a[j] !== 14) { const x = a[at]; a[at] = a[j]; a[j] = x; } } if (fine) fine[i][a[at]] += 1; hand[i][a[at++] & 15] += 1; }
    const foot = w.feet && w.feet.map((k) => { if (!k) return null; const f = a.slice(at, at + k); at += k; return f; });
    const stock = Array.from(a.subarray(at)); for (const x of later) stock.splice((rng() * (stock.length + 1)) | 0, 0, x);
    const g = { ...w, hand, stock, nat: w.nat.map((x) => x.slice()), wil: w.wil.map((x) => x.slice()), pts: w.pts.slice(), pile: w.pile.slice(), reds: w.reds.slice(), min: w.min.slice(), laid: w.laid.slice(), size: w.size.slice(), out: -1, done: false, hidden: false, fine, foot };
    if (w.multi) { g.books = w.books.map((x) => ({ ...x })); g.shut = w.shut.map((x) => x.slice()); g.lines = w.lines.map((l) => l.map((x) => ({ ...x }))); } return g;
  }

  const full = (g, t) => { let k = 0; for (let r = 1; r < 12; r++) if (g.nat[t][r] + g.wil[t][r] >= 7) k++; if (g.multi) { const b = g.books[t]; k += b.clean + b.mixed + b.runs; } return k + (g.wil[t][14] >= 7 ? 1 : 0); };
  /** Reichen die Canastas zum Schlussmachen? plus: L wäre schon ausgelegt, Joker davon in Reihe to. */
  function ready(g, t, plus = false, to = 0) {
    const { goals, echt, gemischt, folge } = g.rules; const k = plus ? after(g, t, to) : full(g, t); if (k < goals) return false; if (!g.strict) return true;
    let { clean, mixed, runs } = g.books[t]; const w = plus ? L[12] + L[13] : 0; for (let r = 1; r < 12; r++) { const j = g.wil[t][r] + (plus && to === r ? w : 0); if (g.nat[t][r] + j + (plus ? L[r] : 0) >= 7) { if (j) mixed += 1; else clean += 1; } } return clean + runs >= echt && mixed >= gemischt && runs >= folge;
  }
  const isOpen = (g, t) => g.pts[t] > 0;
  function score(g, t) {
    let v = g.pts[t]; let k = 0; for (let r = 1; r < 12; r++) if (g.nat[t][r] + g.wil[t][r] >= 7) { v += g.wil[t][r] ? 300 : 500; k++; } if (g.wil[t][14] >= 7) { v += g.rules.joker; k++; } else if (g.wil[t][14]) v -= g.rules.offen;
    if (g.multi) { const b = g.books[t]; v += b.clean * 500 + b.mixed * 300 + b.runs * g.rules.folgen; k += b.clean + b.mixed + b.runs; }
    const red = g.red(g.rules, g.reds[t]); v += (g.rules.dreien ? k >= Number(g.rules.dreien) : g.pts[t]) ? red : -red; if (g.out >= 0 && g.team[g.out] === t) v += g.hidden ? g.rules.verdeckt : g.rules.aus;
    for (let i = 0; i < g.n; i++) if (g.team[i] === t) { for (let r = 0; r < 14; r++) v -= g.hand[i][r] * g.hold[r]; if (g.foot?.[i]) for (const c of g.foot[i]) v -= g.hold[c & 15]; } return v;
  }

  /* ---------------------------------------------------------- Auslegen */
  const L = new Uint8Array(15);                                     // was ausgelegt werden soll, je Wert
  /**
   * Erste Auslage ab min Punkten, möglichst ohne Joker. key: Wert der obersten Karte des Pakets, sonst -1.
   * Schreibt die Handkarten in L und liefert die Zahl der Joker darin, oder -1.
   */
  function opening(h, min, key, most, rules) {
    const two = h[12]; const all = two + h[13]; const base = key >= 0 ? VAL[key] * (1 + h[key]) : 0; const jokers = rules.wild;
    for (let w = 0; w <= Math.min(all, most); w++) for (let big = 0; big < (w ? 2 : 1); big++) {
      L.fill(0); const x = big ? Math.min(w, h[13]) : Math.max(0, w - two); L[13] = x; L[12] = w - x; let p = base + x * 50 + (w - x) * 20; if (key >= 0) L[key] = h[key]; let pairs = 0; let room = key >= 0 ? jokers : 0; let whole = key >= 0;
      for (let r = 11; r > 0 && (p < min || w > room); r--) if (r !== key && h[r] >= 3) { L[r] = h[r]; p += h[r] * VAL[r]; room += jokers; whole = true; }
      for (let r = 11; r > 0 && pairs < w && (p < min || w - pairs > room); r--) if (r !== key && h[r] === 2) { L[r] = 2; p += 2 * VAL[r]; pairs++; room += jokers - 1; }
      if (p < min || w - pairs > room || (rules.erst && w && (w > pairs || !whole))) continue; let any = key >= 0; for (let r = 1; r < 12; r++) if (L[r]) any = true; if (!any) continue;
      if (!rules.erst) for (let r = 1; r < 12; r++) if (r !== key && L[r] >= 3 && p - L[r] * VAL[r] >= min && w - pairs <= room - jokers) { p -= L[r] * VAL[r]; L[r] = 0; room -= jokers; }
      return w;
    }
    return -1;
  }
  const NONE = [];
  /** Erste Auslage eines Sitzes. Reichen gleiche Werte nicht, helfen Folgen aus der Hand. Liefert diese Folgen oder null, der Rest steht in L. */
  function start(g, p, key, most) {
    const h = g.hand[p]; const t = g.team[p]; const min = g.min[t];
    if (g.big[t]) { let to = 0; let best = 0; for (let r = 1; r < 12; r++) { const n = h[r] + (key === r ? 1 : 0); if (n > best && n + Math.min(g.rules.wild, h[12] + h[13]) >= 7) { best = n; to = r; } } L.fill(0); if (!to) return null; L[to] = h[to]; const w = Math.max(0, 7 - best); L[12] = Math.min(w, h[12]); L[13] = w - L[12]; if (key >= 0) L[key] = h[key]; return NONE; }
    if (opening(h, min, key, most, g.rules) >= 0) return NONE; if (!g.fine) return null; const list = stretches(g, p); if (!list.length) return null; let v = 0;
    for (const x of list) for (let i = x.lo; i <= x.hi; i++) { h[i] -= 1; v += VAL[i]; } let ok = true; if (v >= min && key < 0) L.fill(0); else ok = opening(h, Math.max(1, min - v), key, most, g.rules) >= 0;
    for (const x of list) for (let i = x.lo; i <= x.hi; i++) h[i] += 1; return ok ? list : null;
  }
  const laying = () => { let n = 0; for (let r = 0; r < 15; r++) n += L[r]; return n; };
  /** Volle Reihen werden zu fertigen Canastas (nur multi). */
  function shutUp(g, t) {
    const nat = g.nat[t]; const wil = g.wil[t]; const b = g.books[t];
    for (let r = 1; r < 12; r++) while (nat[r] + wil[r] >= 7) { const rest = g.rules.zu ? nat[r] + wil[r] - 7 : 0; if (wil[r]) b.mixed += 1; else b.clean += 1; g.shut[t][r] += 1; nat[r] = rest; wil[r] = 0; }
  }
  /** Legt L aus der Hand von p aus. Joker füllen erst Paare auf, dann, was einem Canasta am nächsten ist. */
  function put(g, p, extra = -1, only = 0) {
    const t = g.team[p]; const h = g.hand[p]; const nat = g.nat[t]; const wil = g.wil[t]; if (extra >= 0) { nat[extra] += 1; g.pts[t] += VAL[extra]; }
    for (let r = 0; r < 12; r++) if (L[r]) { if (g.fine) for (let k = 0; k < L[r]; k++) spare(g, p, r); if (!(g.multi && !nat[r] && !wil[r] && L[r] < 3 && r !== extra && g.shut[t][r] && !g.rules.zu)) nat[r] += L[r]; h[r] -= L[r]; g.pts[t] += L[r] * VAL[r]; g.size[p] -= L[r]; }
    for (let r = 13; r > 11; r--) while (L[r]) {
      let to = only; if (!to) { let best = -1; for (let k = 1; k < 12; k++) { const m = nat[k] + wil[k]; if (!nat[k] || wil[k] >= g.rules.wild || (!L[k] && k !== extra && m >= 7)) continue; const v = (m < 3 ? 100 : 0) + (m === 6 ? 50 : 0) + (m < 7 ? m : -5); if (v > best) { best = v; to = k; } } }
      if (!to) break; wil[to] += 1; h[r] -= 1; if (g.fine) g.fine[p][r] -= 1; L[r] -= 1; g.size[p] -= 1; g.pts[t] += VAL[r];
    }
    if (g.multi) shutUp(g, t); g.min[t] = 0; g.big[t] = false; g.busy = true;
  }

  /** Wie viele von n gleichen Karten passen ohne Joker auf den Tisch (nur multi)? */
  function fits(g, t, r, n) { const m = g.nat[t][r] + g.wil[t][r]; if (!m) return n > 2 ? (g.rules.zu && n > 7 && n < 10 ? 7 : n) : g.shut[t][r] && !g.rules.zu ? n : 0; if (!g.rules.zu) return n; return n <= 7 - m || n - 7 + m >= 3 ? n : 7 - m; }
  const mateFoot = (g, p) => { if (!g.foot) return false; for (let i = 0; i < g.n; i++) if (i !== p && g.team[i] === g.team[p] && g.foot[i]) return true; return false; };
  /** Mit dem Schlussmachen warten, solange der Partner noch seinen Fuß hat und niemand sonst fast fertig ist. */
  const patient = (g, p, near) => near > 3 && !g.foot?.[p] && mateFoot(g, p);
  /** Was legt man nach Faustregel aus? Schreibt L, liefert { n, to } (to: Reihe, die Joker bekommt). */
  function layPlan(g, p, bold) {
    const t = g.team[p]; const h = g.hand[p]; const size = g.size[p]; const { goals } = g.rules; const done = full(g, t); const foot = !!g.foot?.[p]; L.fill(0);
    if (g.min[t]) { const late = g.stock.length < 40 || g.pts.some((x, k) => k !== t && x > 0); const lines = start(g, p, -1, bold ? 4 : late || g.multi ? Q.late : Q.first); if (!lines) { L.fill(0); return { n: 0, to: 0 }; } const n = laying(); const all = lines.reduce((k, x) => k + x.hi - x.lo + 1, n); if (size - all < 2 && !foot) { L.fill(0); return { n: 0, to: 0 }; } return { n: all, to: 0, lines }; }
    let n = 0; let gain = done;
    for (let r = 1; r < 12; r++) { const m = g.nat[t][r] + g.wil[t][r]; if (!h[r]) continue; if (g.multi) { const k = fits(g, t, r, h[r]); L[r] = k; n += k; if (m + k >= 7) gain += 1; } else if (m || h[r] >= 3) { L[r] = h[r]; n += h[r]; if (m < 7 && m + h[r] >= 7) gain += 1; } }
    // Joker, um ein Canasta voll zu machen
    let to = 0; const wild = h[12] + h[13]; const near = Math.min(...g.size.filter((_, i) => g.team[i] !== t)); const lack = g.strict && g.books[t].clean < g.rules.echt; let save = 0;
    if (lack) { let best = 0; for (let r = 1; r < 12; r++) if (g.nat[t][r] + L[r] > best && !g.wil[t][r]) { best = g.nat[t][r] + L[r]; save = r; } }   // die Reihe, aus der das echte Canasta werden soll
    if (wild) { let best = 9; for (let r = 1; r < 12; r++) { const have = g.nat[t][r] + g.wil[t][r] + L[r]; const miss = 7 - have; if (!(g.nat[t][r] || L[r]) || miss <= 0 || miss > wild || g.wil[t][r] + miss > g.rules.wild || r === save) continue; const pure = !g.wil[t][r] && have >= 5 && near > 4 && done >= goals; if (!pure && miss < best && (miss < 3 || gain < goals)) { best = miss; to = r; } }
      if (to) { let k = best; const two = Math.min(k, h[12]); L[12] = two; k -= two; L[13] = k; n += best; gain += 1; } }
    if (g.rules.joker && !to && (wild >= 5 || g.wil[t][14]) && g.wil[t][14] < 7) { const k = Math.min(wild, 7 - g.wil[t][14]); if (k > 0 && (g.wil[t][14] || k >= 3)) { L[12] = Math.min(k, h[12]); L[13] = k - L[12]; n += k; to = 14; if (g.wil[t][14] + k >= 7) gain += 1; } }
    if ((foot || ((g.slow || Q.whole) && !g.foot)) && wild) {   // alles loswerden, auch mit Paar und Joker: mit Fuß immer, sonst nur, wenn damit Schluss ist (bei Hand and Foot hat der Partner etwas dagegen)
      const [two, one] = [L[12], L[13]]; L[12] = L[13] = 0; const base = n - two - one; let k = 0; let more = 0; const pairs = []; for (let r = 1; r < 12 && k < wild; r++) if (h[r] === 2 && !L[r] && !g.nat[t][r] && !g.wil[t][r]) { pairs.push(r); k += 1; more += 2; }
      let room = 0; for (let r = 1; r < 12; r++) { const m = g.nat[t][r] + L[r] + g.wil[t][r]; if (m > 2 && m < 7 && (r !== save || !foot)) room += Math.min(g.rules.wild - g.wil[t][r], 7 - m); } const all = Math.min(wild, k + room); const rest = size - base - more - all;
      if (foot ? !to : rest < 2 && ready(g, t, true) && !patient(g, p, near)) { for (const r of pairs) L[r] = 2; if (rest < 2) k = all; to = 0; L[12] = Math.min(k, h[12]); L[13] = k - L[12]; n = base + more + k; } else { L[12] = two; L[13] = one; }
    }
    const enough = () => (g.strict ? ready(g, t, true, to) : gain >= goals); const wait = patient(g, p, near);
    const keep = foot || (enough() && !wait) ? 0 : 2; while (n > size - keep) { let r = 11; while (r > 0 && !L[r]) r--; if (!r) { L[12] = L[13] = 0; to = 0; break; } const m = g.nat[t][r] + g.wil[t][r]; const x = m ? 1 : L[r]; L[r] -= x; n -= x; if (to === r) { L[12] = L[13] = 0; to = 0; } n = laying(); }
    n = laying(); if (n > size - (foot || (ready(g, t, true, to) && !wait) ? 0 : 2)) { L.fill(0); return { n: 0, to: 0 }; }
    return { n, to };
  }
  /** Canastas des Teams, wenn L liegt. */
  function after(g, t, to) { let k = g.multi ? g.books[t].clean + g.books[t].mixed + g.books[t].runs : 0; const w = L[12] + L[13]; for (let r = 1; r < 12; r++) if (g.nat[t][r] + g.wil[t][r] + L[r] + (to === r ? w : 0) >= 7) k++; return k + (g.wil[t][14] + (to === 14 ? w : 0) >= 7 ? 1 : 0); }
  function putPlan(g, p, plan) {
    if (!plan.n) return; if (plan.lines?.length) for (const x of plan.lines) newLine(g, p, x.s, x.lo, x.hi);
    if (plan.to === 14) { const t = g.team[p]; for (const r of [12, 13]) { g.wil[t][14] += L[r]; g.hand[p][r] -= L[r]; if (g.fine) g.fine[p][r] -= L[r]; g.size[p] -= L[r]; g.pts[t] += L[r] * VAL[r]; L[r] = 0; } } put(g, p, -1, plan.to === 14 ? 0 : plan.to);
  }

  /* ---------------------------------------------------------- Folgen (nur mit fine) */
  /** Wie wertvoll ist diese Karte für Folgen? Nachbarn auf der Hand und eigene Folgen auf dem Tisch. */
  function bond(g, p, c) {
    const f = g.fine[p]; const r = c & 15; const s = c >> 4; if (r < 1 || r > 11 || f[c] > 1) return 0; let v = 0; for (let d = -2; d < 3; d++) { const x = r + d; if (d && x > 0 && x < 12 && f[x + 16 * s]) v += d * d === 1 ? 9 : 5; }
    for (const l of g.lines[g.team[p]]) if (l.s === s) { const d = r > l.hi ? r - l.hi : l.lo - r; if (d > 0 && l.hi - l.lo + d < 7) v += d === 1 ? 45 : d === 2 ? 22 : 8; } return v;
  }
  /** Nimmt eine Karte dieses Werts aus fine, und zwar die, die für Folgen am wenigsten taugt. */
  function spare(g, p, r) { const f = g.fine[p]; if (!r) { f[0] -= 1; return 0; } let best = -1; let v = 1e9; for (let s = 0; s < 4; s++) if (f[r + 16 * s]) { const x = bond(g, p, r + 16 * s); if (x < v) { v = x; best = r + 16 * s; } } if (best >= 0) f[best] -= 1; return best; }
  /** Folgen ab drei Karten auf der Hand. */
  function stretches(g, p) { const f = g.fine[p]; const out = []; for (let s = 0; s < 4; s++) for (let r = 1; r < 10; r++) { let hi = r; while (hi < 12 && f[hi + 16 * s] && hi - r < 7) hi += 1; if (hi - r > 2) { out.push({ s, lo: r, hi: hi - 1 }); r = hi - 1; } } return out; }
  function takeCard(g, p, r, s) { g.fine[p][r + 16 * s] -= 1; g.hand[p][r] -= 1; g.size[p] -= 1; g.pts[g.team[p]] += VAL[r]; }
  function newLine(g, p, s, lo, hi) { const t = g.team[p]; for (let r = lo; r <= hi; r++) takeCard(g, p, r, s); if (hi - lo === 6) g.books[t].runs += 1; else g.lines[t].push({ s, lo, hi }); g.busy = true; }
  function grown(g, t, l) { if (l.hi - l.lo === 6) { g.lines[t].splice(g.lines[t].indexOf(l), 1); g.books[t].runs += 1; } g.busy = true; }
  /** Legt an eigene Folgen an und beginnt neue. */
  function layRuns(g, p) {
    const t = g.team[p]; const f = g.fine[p]; const h = g.hand[p]; const free = () => g.size[p] > 3 || !!g.foot?.[p] || (g.size[p] > 0 && ready(g, t));
    for (const l of g.lines[t].slice()) for (let go = true; go && l.hi - l.lo < 6 && free();) { const up = l.hi < 11 && f[l.hi + 1 + 16 * l.s]; const r = up ? l.hi + 1 : l.lo > 1 && f[l.lo - 1 + 16 * l.s] ? l.lo - 1 : 0; const m = r ? g.nat[t][r] + g.wil[t][r] : 0; go = r > 0 && !(m > 4 && l.hi - l.lo < 4); if (go) { takeCard(g, p, r, l.s); if (up) l.hi += 1; else l.lo -= 1; grown(g, t, l); } }
    for (const x of stretches(g, p)) { let clash = 0; for (let r = x.lo; r <= x.hi; r++) if (h[r] > 2 || g.nat[t][r] > 2) clash += 1; const len = x.hi - x.lo + 1; if (len - clash > 1 && (g.size[p] - len > 1 || g.foot?.[p])) newLine(g, p, x.s, x.lo, x.hi); }
  }

  /* ---------------------------------------------------------- Paket */
  const grab = (g) => (g.rules.nimm ? Math.min(g.rules.nimm, g.pile.length) : g.pile.length);
  const lineFor = (g, t, c) => { const s = c >> 4; const r = c & 15; let best = null; for (const l of g.lines[t]) if (l.s === s && l.hi - l.lo < 6 && (r === l.hi + 1 || r === l.lo - 1) && (!best || l.hi - l.lo > best.hi - best.lo)) best = l; return best; };
  /** 0 geht nicht, 1 passt zu einer Reihe, 2 Paar aus der Hand, 3 eine Karte und ein Joker, 4 passt an eine Folge. Bei der ersten Auslage steht danach L bereit. */
  function takeable(g, p) {
    const k = g.pile.length; if (!k) return 0; const c = g.pile[k - 1]; const r = c & 15; if (r === 0 || r > 11) return 0; const t = g.team[p]; const h = g.hand[p]; const m = g.nat[t][r] + g.wil[t][r]; g.first = null;
    if (m >= 7 && g.rules.fertig) return 0; const rest = g.size[p] + grab(g) - 1; const foot = !!g.foot?.[p]; const free = foot || (g.strict ? ready(g, t) : full(g, t) >= g.rules.goals) || (m === 6 && !g.strict);
    if (g.min[t]) { if (h[r] < 2) return 0; const lines = start(g, p, r, 3); if (!lines) return 0; const n = lines.reduce((x, l) => x + l.hi - l.lo + 1, laying()); g.first = lines; return rest - n >= 2 || foot ? 2 : 0; }
    if (g.fine && !g.ice) { const l = lineFor(g, t, c); if (l && (rest >= 2 || free) && l.hi - l.lo + 1 >= m) return 4; }
    if (m && !g.ice) return rest >= 2 || free ? 1 : 0; if (h[r] >= 2) return rest - 2 >= 2 || free ? 2 : 0; if (!g.ice && g.rules.misch && h[r] === 1 && h[12] + h[13]) return rest - 2 >= 2 ? 3 : 0; return 0;
  }
  function take(g, p, how) {
    const c = g.pile[g.pile.length - 1]; const r = c & 15; const t = g.team[p]; const h = g.hand[p]; const from = g.pile.length - grab(g); if (!g.min[t] || how !== 2) { L.fill(0); if (how === 2) L[r] = 2; if (how === 3) { L[r] = 1; L[h[12] ? 12 : 13] = 1; } }
    if (how === 4) { const l = lineFor(g, t, c); if (r > l.hi) l.hi += 1; else l.lo -= 1; g.pts[t] += VAL[r]; grown(g, t, l); } else { if (g.min[t] && g.first?.length) for (const x of g.first) newLine(g, p, x.s, x.lo, x.hi); put(g, p, r); }
    for (let i = from; i < g.pile.length - 1; i++) { const x = g.pile[i]; if (x === 14) g.reds[t] += 1; else { h[x & 15] += 1; if (g.fine) g.fine[p][x] += 1; g.size[p] += 1; } } g.pile.length = from; g.ice = g.rules.gefroren || (from > 0 && g.pile.some((x) => (x & 15) > 11)); if (g.alone) split(g, p);
  }
  /** Zu dritt einer gegen zwei: p spielt ab jetzt allein, die beiden anderen zusammen. */
  function split(g, p) {
    const [a, b] = [0, 1, 2].filter((i) => i !== p).map((i) => g.team[i]); const me = g.team[p]; for (let r = 0; r < 15; r++) { g.nat[a][r] += g.nat[b][r]; g.wil[a][r] += g.wil[b][r]; } const two = (list) => [list[me], list[a]];
    g.pts[a] += g.pts[b]; g.reds[a] += g.reds[b]; g.min[a] = g.pts[a] ? 0 : Math.max(g.min[a], g.min[b]); if (g.multi) { for (const k of ['clean', 'mixed', 'runs']) g.books[a][k] += g.books[b][k]; for (let r = 0; r < 15; r++) g.shut[a][r] += g.shut[b][r]; g.lines[a].push(...g.lines[b]); g.books = two(g.books); g.shut = two(g.shut); g.lines = two(g.lines); }
    g.nat = two(g.nat); g.wil = two(g.wil); g.pts = two(g.pts); g.reds = two(g.reds); g.min = two(g.min); g.big = two(g.big); g.team = [0, 1, 2].map((i) => (i === p ? 0 : 1)); g.T = 2; g.alone = false; if (g.multi) for (const t of [0, 1]) shutUp(g, t);
  }
  function wantsPile(g, p, how, rng) {
    const k = grab(g); const t = g.team[p]; if (g.alone && k < 10) return false;   // allein gegen zwei lohnt sich nur für ein großes Paket
    if (g.size[p] <= 3 && ready(g, t) && k < 5 && !g.foot?.[p]) return false;
    if (g.min[t]) return k >= Q.big || g.stock.length < 40 || rng() < Q.lone; const r = g.pile[g.pile.length - 1] & 15; const m = g.nat[t][r] + g.wil[t][r]; return k >= Q.big || m >= 3 || how === 4 || (how === 2 ? rng() < Q.both : how === 1 || rng() < Q.wild);
  }

  /* ---------------------------------------------------------- Abwerfen */
  /** Wie teuer ist es, diese Karte abzuwerfen? Zählt, was der Nächste damit anfangen kann und was es die eigene Hand kostet. */
  function price(g, p, c, eye) {
    const r = c & 15; const h = g.hand[p]; const t = g.team[p]; const mine = h[r]; const next = (p + 1) % g.n; const o = g.team[next]; const pile = g.rules.nimm ? Math.min(g.rules.nimm, g.pile.length + 1) : g.pile.length + 1;
    if (r === 0) return (pile > 3 ? Q.blackBig : Q.black) - (g.rules.schwarz ? 6 : 0); if (r > 11) return (r === 13 ? Q.joker : Q.deuce) - (g.ice || !isOpen(g, o) || isOpen(g, t) ? 0 : Math.min(30, pile * Q.freeze));
    let risk = 0; const m = g.nat[o][r] + g.wil[o][r];
    if (o !== t) {
      let out = g.each - mine - eye.gone[r]; for (let k = 0; k < g.T; k++) out -= g.nat[k][r] + (g.multi ? g.shut[k][r] * 6 : 0); out = Math.max(0, out); const lam = out * g.size[next] / Math.max(1, eye.hidden) * (eye.gone[r] ? Q.seen : 1); const two = eye.sure[next][r] >= 2 ? 1 : 1 - Math.exp(-lam) * (1 + lam); const one = 1 - Math.exp(-lam);
      if (g.min[o]) risk = two * Q.two; else if (g.ice) risk = two * Q.ice; else if ((m && !(g.rules.fertig && m >= 7)) || (g.fine && lineFor(g, o, c))) risk = 1; else risk = Math.min(1, two + (g.rules.misch ? one * Q.one : 0));
    }
    const own = g.nat[t][r] + g.wil[t][r]; const use = (own ? (own >= 7 ? Q.full : Q.own) : mine >= 3 ? Q.three : mine === 2 ? Q.pair + VAL[r] * Q.pairVal : 0) + (g.fine ? bond(g, p, c) : 0); return risk * (Q.base + pile * Q.pile) + use - VAL[r] * Q.val;
  }
  function look(g) { const gone = new Uint8Array(15); for (const x of g.pile) gone[x & 15] += 1; let hidden = g.stock.length; for (let i = 0; i < g.n; i++) { if (i !== g.turn) hidden += g.size[i]; if (g.foot?.[i]) hidden += g.foot[i].length; } return { gone, hidden, sure: g.known }; }
  function drop(g, p, rng, noise) {
    const eye = look(g); let best = -1; let cost = 1e9; for (let r = 0; r < 14; r++) if (g.hand[p][r]) { if (g.fine && r > 0 && r < 12) { for (let s = 0; s < 4; s++) if (g.fine[p][r + 16 * s]) { const v = price(g, p, r + 16 * s, eye) + rng() * noise; if (v < cost) { cost = v; best = r + 16 * s; } } } else { const v = price(g, p, r, eye) + rng() * noise; if (v < cost) { cost = v; best = r; } } } return best;
  }

  /* ---------------------------------------------------------- Durchspielen */
  function throwAway(g, p, c) { const r = c & 15; g.hand[p][r] -= 1; if (g.fine) g.fine[p][c] -= 1; g.size[p] -= 1; g.pile.push(c); if (r > 11) g.ice = true; if (!g.size[p] && !footUp(g, p)) { end(g, p); return; } if (g.busy) g.laid[p] = true; g.busy = false; g.turn = (p + 1) % g.n; g.phase = 'ziehen'; }
  function end(g, p) { g.done = true; g.out = p; if (p >= 0) g.hidden = !g.laid[p] && !g.foot; }
  function gain(g, p) { while (g.stock.length) { const c = g.stock.pop(); if (c === 14) { g.reds[g.team[p]] += 1; continue; } g.hand[p][c & 15] += 1; if (g.fine) g.fine[p][c] += 1; g.size[p] += 1; return true; } return false; }
  /** Die Hand ist leer: Gibt es noch einen Fuß? */
  function footUp(g, p) { const f = g.foot?.[p]; if (!f) return false; g.foot[p] = null; for (const c of f) if (c === 14) { g.reds[g.team[p]] += 1; gain(g, p); } else { g.hand[p][c & 15] += 1; if (g.fine) g.fine[p][c] += 1; g.size[p] += 1; } return true; }
  function pull(g, p) { let n = g.rules.draw; while (n && gain(g, p)) n--; g.phase = 'spielen'; if (n === g.rules.draw) end(g, -1); }
  function turn(g, rng) {
    const p = g.turn; if (g.phase === 'ziehen') { const how = takeable(g, p); if (how && (wantsPile(g, p, how, rng) || !g.stock.length)) { if (g.min[g.team[p]]) takeable(g, p); take(g, p, how); g.phase = 'spielen'; if (!g.size[p] && !footUp(g, p)) { end(g, p); return; } } else { if (!g.stock.length) { end(g, -1); return; } pull(g, p); if (g.done) return; } }
    for (let i = 0; i < 3; i++) { const before = g.size[p]; if (g.fine && !g.min[g.team[p]]) layRuns(g, p); const plan = layPlan(g, p, false); if (plan.n) putPlan(g, p, plan); if (!g.size[p]) { if (!footUp(g, p)) { end(g, p); return; } i = 0; continue; } if (g.size[p] === before) break; }
    if (g.size[p] === 1 && !g.foot?.[p] && !ready(g, g.team[p])) { g.done = true; return; }                // kommt nur vor, wenn die Faustregel sich verplant
    throwAway(g, p, drop(g, p, rng, Q.noise));
  }
  function margin(g) { let best = -1e9; const t = g.team[g.me]; for (let k = 0; k < g.T; k++) if (k !== t) best = Math.max(best, score(g, k)); return score(g, t) - best; }
  function play(g, rng, limit = g.slow ? 28 : 90) { for (let i = 0; i < limit && !g.done; i++) turn(g, rng); return margin(g); }

  /**
   * Vergleicht Möglichkeiten in denselben gedachten Verteilungen. options: Funktionen (g, rng) => void. Liefert die Nummer der besten.
   * In den großen Spielweisen schwanken die Ergebnisse stark. Dort muss der Vorsprung vor fav, der Wahl nach Faustregel, deutlich sein.
   */
  function compare(w, options, rng, rounds, limit, fav = 0) {
    if (options.length < 2) return 0; if (Q !== OLD) return duel(w, options, rng, limit, fav); const sum = options.map(() => 0); const square = options.map(() => 0); const got = options.map(() => 0); let n = 0; const stop = performance.now() + (w.slow ? 200 : 420);
    for (let k = 0; k < rounds && (k < 12 || performance.now() < stop); k++) { const seed = Math.floor(rng() * 2 ** 31); options.forEach((f, i) => { const dice = kit.makeRng(seed); const g = deal(w, dice); f(g, dice); got[i] = play(g, dice, limit); sum[i] += got[i]; }); n += 1; if (w.slow) for (let i = 0; i < got.length; i++) square[i] += (got[i] - got[fav]) ** 2; }
    if (w.slow) { let best = fav; let lead = 25; for (let i = 0; i < sum.length; i++) if (i !== fav) { const m = (sum[i] - sum[fav]) / n; const v = m - Math.sqrt(Math.max(0, square[i] / n - m * m) / n); if (v > lead) { lead = v; best = i; } } return best; }
    let best = 0; for (let i = 1; i < sum.length; i++) if (sum[i] > sum[best]) best = i; return best;
  }

  /** Dasselbe für Profi: Er nutzt seine ganze Zeit für die Züge, die noch im Rennen sind. Wer deutlich zurückliegt, scheidet aus. */
  function duel(w, options, rng, limit, fav) {
    if (!PRO.most) return fav; let live = options.map((_, i) => i); const got = options.map(() => []); let n = 0; const gap = (a, b) => { let m = 0; let q = 0; for (let k = 0; k < n; k++) { const d = got[a][k] - got[b][k]; m += d; q += d * d; } m /= n; return { m, se: Math.sqrt(Math.max(1e-9, q / n - m * m) / n) }; };
    while (n < PRO.most && live.length > 1 && (n < PRO.least || performance.now() < until)) {
      const seed = Math.floor(rng() * 2 ** 31); for (const i of live) { const dice = kit.makeRng(seed); const g = deal(w, dice); options[i](g, dice); got[i].push(play(g, dice, limit)); } n += 1;
      if (n >= 40 && n % 20 === 0) { let top = live[0]; for (const i of live) if (i !== top && gap(i, top).m > 0) top = i; live = live.filter((i) => { if (i === top || (w.slow && i === fav)) return true; const g = gap(top, i); return g.m < PRO.cut * g.se; }); }
    }
    // In den großen Spielweisen endet die gedachte Partie nach ein paar Runden, der Wert ist dann nur ungefähr: Der Vorsprung vor der Faustregel muss deutlich sein
    if (w.slow) { let best = fav; let lead = 25; for (const i of live) if (i !== fav) { const g = gap(i, fav); const v = g.m - (1 + 5 / Math.sqrt(n)) * g.se; if (v > lead) { lead = v; best = i; } } return best; }
    let best = live.includes(fav) ? fav : live[0]; for (const i of live) if (i !== best) { const g = gap(i, best); if (g.m > (best === fav ? PRO.margin + 5 / Math.sqrt(n) : 0) * g.se) best = i; } return best;
  }

  /* ---------------------------------------------------------- Vom Vorhaben zum Tipp */
  /** Echte Karten zu L aus der Hand. */
  function pickCards(hand, want) { const left = want.slice(); return hand.filter((c) => { const r = code(c); if (!left[r]) return false; left[r] -= 1; return true; }); }
  /** Eine echte Auslage in der gedachten Welt: Die Reihen werden genau so übernommen, wie lay() sie legt. */
  function lays(g, seat, cards, melds, game) {
    const t = g.team[seat]; const x = table(melds, game, true); for (const k of ['nat', 'wil', 'books', 'lines', 'shut', 'pts']) g[k][t] = x[k]; g.min[t] = 0; g.big[t] = false; g.busy = true;
    for (const c of cards) { g.hand[seat][code(c)] -= 1; if (g.fine) g.fine[seat][exact(c)] -= 1; g.size[seat] -= 1; } if (!g.size[seat] && !footUp(g, seat)) end(g, seat);
  }
  /** Alles ausgelegt und Schluss: Was auf der Hand war, zählt jetzt plus. */
  function goOut(g, p) { const t = g.team[p]; for (let r = 0; r < 14; r++) { g.pts[t] += g.hand[p][r] * VAL[r]; g.hand[p][r] = 0; } g.size[p] = 0; end(g, p); }

  /** Der Partner fragt: Darf ich Schluss machen? Verglichen wird, ob es sich lohnt, noch eine Runde zu warten. */
  function answer(state, seat, level, game, rng) {
    const w = world(state, seat, game); const asker = state.turn; if (level === 1) return rng() < 0.65 ? 'ja' : 'nein'; const enemy = Math.min(...state.hands.map((h, i) => (state.team[i] === state.team[seat] ? 99 : h.length + (state.foot?.[i] ? 11 : 0))));
    if (level === 2) { if (enemy < 3) return 'ja'; return state.foot?.[seat] || game.cost(state, state.hands[seat]) > 90 ? 'nein' : 'ja'; }
    const later = (g, dice) => { if (g.size[asker] > 1) throwAway(g, asker, drop(g, asker, dice, 5)); else { g.turn = (asker + 1) % g.n; g.phase = 'ziehen'; } for (let i = 1; i < g.n && !g.done; i++) turn(g, dice); if (!g.done) goOut(g, asker); };
    return compare(w, [(g) => goOut(g, asker), later], rng, 500, 0) === 0 ? 'ja' : 'nein';
  }

  function decide(state, seat, strength, game, legal) {
    const level = Math.min(3, strength); const w = world(state, seat, game); const key = `${seat}|${strength}|${state.turns}|${state.phase}|${state.hands[seat].join()}|${state.pile.length}|${state.stock.length}`; let seed = 7; for (let i = 0; i < key.length; i++) seed = (seed * 31 + key.charCodeAt(i)) | 0; const rng = kit.makeRng(seed >>> 0);
    const can = (id) => legal.some((a) => a.id === id); if (state.phase === 'frage') return { cards: [], act: answer(state, seat, level, game, rng) };
    if (state.phase === 'ziehen') {
      const other = can('stapel') ? 'stapel' : 'schluss'; if (!can('paket')) return { cards: [], act: other };
      const g = deal(w, rng); const how = takeable(g, seat) || 2; if (level === 1) return { cards: [], act: rng() < 0.6 ? 'paket' : other }; if (level === 2 || other === 'schluss') return { cards: [], act: wantsPile(g, seat, how, rng) || other === 'schluss' ? 'paket' : other };
      const best = compare(w, [(x) => { const k = takeable(x, seat); if (k) { take(x, seat, k); x.phase = 'spielen'; if (!x.size[seat] && !footUp(x, seat)) end(x, seat); } }, (x) => pull(x, seat)], rng, 900, undefined, w.slow && !wantsPile(g, seat, how, rng) ? 1 : 0); return { cards: [], act: best === 0 ? 'paket' : other };
    }
    // Auslegen: wenige Möglichkeiten, eine davon ist warten
    const hand = state.hands[seat]; const base = deal(w, kit.makeRng(1)); const tries = []; const seen = new Set(); const { rules } = w; const own = state.melds[state.team[seat]];
    const add = (cards, to) => { if (!cards || !cards.length) return; const k = `${cards.slice().sort().join()}|${to || ''}`; if (seen.has(k)) return; const x = game.lay(state, seat, cards, to ? { to } : {}); if (!x.ok) return; seen.add(k); tries.push({ cards, melds: x.melds, act: to ? `an:${to}` : 'auslegen', out: x.rest <= 1 && !state.foot?.[seat] && game.meets(rules, x.melds) }); };
    const mates = state.team.map((_, i) => i).filter((i) => i !== seat && state.team[i] === state.team[seat]); const heavy = mates.some((i) => state.foot?.[i]) || mates.some((i) => state.hands[i].length > 3); const enemy = Math.min(...state.hands.map((h, i) => (state.team[i] === state.team[seat] ? 99 : h.length + (state.foot?.[i] ? 11 : 0))));
    if (can('fragen') && (level === 3 || !mates.some((i) => state.foot?.[i]) || enemy < 3)) tries.push({ cards: [], act: 'fragen', out: true });   // Fragen kostet nichts: Der Partner kennt seine Karten besser
    const total = game.whole(state, seat); if (total && !(tries.length && heavy)) add(total);
    if (level < 3 && w.multi && patient(base, seat, enemy)) tries.length = 0;
    let shy = false;   // Stufe 2 würde hier noch nicht auslegen, Stufe 3 braucht dafür einen guten Grund
    if (w.multi) { if (!(level < 3 && tries.length)) shy = options(state, seat, level, game, base, add, own, rules); } else {
      shy = level === 3 && w.slow && !tries.length && base.min[state.team[seat]] > 0 && !layPlan(base, seat, false).n; const plan = layPlan(base, seat, level === 3); if (plan.n) {
        const only = plan.to && RANKS[plan.to]; const wild = pickCards(hand, L.map((x, r) => (r > 11 ? x : 0))); const real = pickCards(hand, L.map((x, r) => (r < 12 ? x : 0)));
        if (plan.to === 14) add(wild, own.W ? 'W' : undefined); if (base.min[state.team[seat]]) add([...real, ...wild]); else { add(real); if (strength > 3 && PRO.parts) for (const r of new Set(real.map((c) => c[1]))) add(real.filter((c) => c[1] !== r)); if (only) add(wild, only); if (!real.length && only) add(wild, only); if (wild.length && only && real.length) add([...real.filter((c) => c[1] === only), ...wild]); }
      }
    }
    if (level < 3 && w.multi && patient(base, seat, enemy)) { const calm = tries.filter((x) => !x.out); if (calm.length || hand.length > 1) tries.splice(0, tries.length, ...calm); }
    if (level === 1 && tries.length && !tries[0].out && rng() < 0.3) tries.length = 0;
    if (level < 3 && tries.length) return tries[0];
    const drops = []; { const eye = look(base); const codes = [...new Set(hand.map(w.finest ? exact : code))].sort((a, b) => (a & 15) - (b & 15) || a - b); for (const r of codes) drops.push({ r, v: price(base, seat, r, eye) + (level === 1 ? rng() * 45 : 0) }); drops.sort((a, b) => a.v - b.v); }
    const cardOf = (r) => hand.find((c) => (w.finest ? exact(c) : code(c)) === r); const mayDrop = hand.length > 1 || !!state.foot?.[seat] || game.meets(rules, own);
    if (!mayDrop) return tries[0] || { cards: [hand[0]], act: 'abwerfen' };
    if (level < 3) return { cards: [cardOf(drops[0].r)], act: 'abwerfen' };
    const throwIt = (r) => (g) => throwAway(g, seat, r);
    if (tries.length) {
      const list = tries.map((x) => (g) => {
        if (x.act === 'fragen') { goOut(g, seat); return; } if (w.multi) { lays(g, seat, x.cards, x.melds, game); return; }
        const c = counts(x.cards); L.set(c); const to = x.act.startsWith('an:') ? (x.act === 'an:W' ? 14 : RANKS.indexOf(x.act[3])) : x.melds.W !== own.W ? 14 : 0; putPlan(g, seat, { n: x.cards.length, to }); if (!g.size[seat]) end(g, seat);
      });
      list.push(throwIt(drops[0].r)); const best = compare(w, list, rng, 700, undefined, shy && w.slow && !tries[0].out ? tries.length : 0); if (best < tries.length) return tries[best];
    }
    const few = drops.slice(0, strength > 3 ? PRO.wide : 5); return { cards: [cardOf(few[compare(w, few.map((d) => throwIt(d.r)), rng, 800)].r)], act: 'abwerfen' };
  }
  /** Mehrere Reihen je Wert und Folgen: erst alles ohne Joker, was der Tisch hergibt, dann Joker dahin, wo ein Canasta fertig wird oder die Hand leer. Liefert true, wenn die erste Auslage viele Joker kostet. */
  function options(state, seat, level, game, base, add, own, rules) {
    const hand = state.hands[seat]; const t = state.team[seat]; const fit = game.ready(state, seat); const wilds = fit ? fit.filter(game.isWild).length : 0; const foot = !!state.foot?.[seat];
    if (base.min[t]) { const late = base.stock.length < 60 || base.pts.some((x, k) => k !== t && x > 0); const shy = wilds > (late ? 3 : 2); if (fit && (level === 3 || !shy)) add(fit); return shy; }
    add(fit); if (level === 3 && fit && rules.folgen) { const held = fit.filter((c) => { const r = RANKS[code(c)]; const k = game.groupOf(rules, own, r); return !(k && own[k].length + fit.filter((x) => x[1] === r).length < 7 && bond(base, seat, exact(c)) > 19); }); if (held.length < fit.length) add(held); }   // was an einer Folge fehlt, muss nicht gleich zu den gleichen Karten
    if (level === 3 && fit && rules.folgen) for (const x of game.runsIn(hand, own)) add(x.cards, x.key);
    const plan = layPlan(base, seat, level === 3); if (!plan.n) return false; const wild = pickCards(hand, L.map((x, r) => (r > 11 ? x : 0))); const real = pickCards(hand, L.map((x, r) => (r < 12 ? x : 0))); if (!wild.length) return false;
    if (plan.to === 14) { add(wild, own.W ? 'W' : null); return false; } const r = plan.to && RANKS[plan.to]; const k = r && game.groupOf(rules, own, r);
    if (k) add(wild, k); if (r) add([...real.filter((c) => c[1] === r), ...wild]); if (foot || !r) add([...real, ...wild]);
    if (foot && !fit) for (const x of Object.keys(own)) if (x !== 'W' && !game.isRun(x) && own[x].length < 7) add(wild.slice(0, 1), x); return false;
  }

  let last = { key: '', goal: null };
  return {
    top: 4,
    /** Das Vorhaben hinter dem letzten Zug, für die Begründung im Tipp (explain). */
    goal: () => last.goal,
    choose({ seat, level = 2, legal, sample, game, ms = 400 }) {
      until = performance.now() + ms; const state = sample(); Q = level < 4 ? OLD : state.hands.length > 4 || game.rules(state).mehr || game.rules(state).art !== 'klassisch' ? BIG : PRO; const can = new Set(legal.map((a) => a.id)); const key = JSON.stringify([seat, level, state.turns, state.phase, state.hands[seat], state.pile.length, state.melds, state.rules, ...(state.antwort ? [state.antwort] : [])]);
      if (last.key !== key) last = { key, goal: decide(state, seat, level, game, legal) };
      const { act } = last.goal; let { cards } = last.goal; const { pick } = state; if (game.rules(state).mehr) cards = [...cards.filter(game.isWild), ...cards.filter((c) => !game.isWild(c))];   // Joker zuerst, dann bleiben Paare gewählt
      // Zwei gleiche Karten sind austauschbar: Es zählt, was gewählt ist, nicht welches Exemplar
      const same = game.rules(state).folgen ? exact : code; const rest = cards.slice(); const spare = []; for (const c of pick) { const i = rest.indexOf(c); if (i >= 0) rest.splice(i, 1); else spare.push(c); }
      const extra = spare.find((c) => { const i = rest.findIndex((x) => same(x) === same(c)); if (i < 0) return true; rest.splice(i, 1); return false; });
      if (extra) return can.has('leeren') ? 'leeren' : `wahl:${extra}`; if (!rest.length && can.has(act)) return act;
      if (cards.length > 2 && !pick.length && can.has('fertige')) { const quick = game.ready(state, seat); if (quick.length === cards.length && quick.every((c) => cards.includes(c))) return 'fertige'; }
      if (rest.length) return `wahl:${rest[0]}`;
      return can.has('abwerfen') ? 'abwerfen' : can.has('stapel') ? 'stapel' : legal[0].id;
    },
  };
};
