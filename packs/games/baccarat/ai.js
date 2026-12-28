/*
 * KI für Baccarat. Lizenz: AGPL-3.0-only.
 *
 * Punto Banco und Mini-Baccarat: Jede Figur hat ein Temperament (state.style), das eine ganze Partie lang gleich bleibt.
 * Stufe 1  glaubt an ihr Glück: Gleichstand und Nebenwetten, Verdoppeln nach einem Verlust oder hohe Einsätze aus dem Bauch.
 * Stufe 2  sucht Muster im Verlauf und setzt mal mit, mal gegen die Serie. Das hilft nichts, kostet aber auch nicht viel.
 * Stufe 3  rechnet: Sie nimmt die Wette, die im Schnitt am wenigsten kostet, setzt klein und merkt sich, welche Karten
 *          schon weg sind. Ist der Schlitten halb leer, zählt sie die Chancen mit den übrigen Karten genau aus.
 * Stufe 4  Profi: zählt von der ersten Karte an mit und kennt den Preis jeder Wette. Weil am Ende vorn liegt, wer die meisten
 *          Münzen hat, und keine Wette auf Dauer etwas bringt, setzt sie wie im Turnier: Sie rechnet für jeden Einsatz aus, wie oft
 *          sie damit nach dem letzten Coup Erste ist. Wer zurückliegt, setzt größer oder auf die andere
 *          Seite als der Erste, wer führt, hält sich zurück.
 *
 * Chemin de Fer: Stufe 1 zieht nach Gefühl, Stufe 2 nach der üblichen Tabelle, Stufe 3 rechnet als Bank aus, womit sie
 * gegen alle möglichen Blätter von Punto öfter gewinnt. Stufe 4 hält und wechselt die Bank
 * außerdem nach dem Stand am Tisch. Mit fünf mischt sie Ziehen und Bleiben so, dass die Bank nichts lernt.
 * Alles beruht auf offenen Karten. Verdecktes aus sample() ist gewürfelt und zählt hier nur als Menge.
 */
export default (kit, tune) => {
  const P = { weit: 14, muenze: 0.003, voll: 300, ...tune };
  const DRAW_FIVE = 9 / 11;                                         // so oft zieht ein perfekter Punto mit fünf
  const worth = (card) => { const r = kit.rank(card); return r === 'A' ? 1 : Number(r) || 0; };
  const split = (stack) => stack.match(/.{4}/g) || [];
  const count = (cards) => { const n = new Array(10).fill(0); for (const c of cards) n[worth(c)] += 1; return n; };

  /* ---------------------------------------------------------------- */
  /* Chancen mit den Karten, die noch da sind                            */
  /* ---------------------------------------------------------------- */
  let known = { key: '', list: null };                              // mehrere Figuren fragen dasselbe
  /** Alle Ausgänge [{ p, b, np, nb, w }], w ist die Wahrscheinlichkeit. n: Wie viele Karten zählen 0, 1, … 9? */
  function outcomes(n, bankDraws) {
    const key = n.join(); if (known.key === key) return known.list;
    let size = kit.sum(n); const all = new Map();
    const take = (v) => { const w = n[v] / size; n[v] -= 1; size -= 1; return w; }; const back = (v) => { n[v] += 1; size += 1; };
    const add = (p, b, np, nb, w) => { const k = p * 1000 + b * 100 + np * 10 + nb; all.set(k, (all.get(k) || 0) + w); };
    const pairs = (w, fn) => { for (let x = 0; x < 10; x++) { if (!n[x]) continue; const wx = take(x) * w; for (let y = x; y < 10; y++) { if (!n[y]) continue; fn((x + y) % 10, take(y) * wx * (x === y ? 1 : 2)); back(y); } back(x); } };
    const each = (w, fn) => { for (let x = 0; x < 10; x++) { if (!n[x]) continue; fn(x, take(x) * w); back(x); } };
    pairs(1, (p, wp) => pairs(wp, (b, w) => {
      if (p > 7 || b > 7) add(p, b, 2, 2, w);
      else if (p > 5) { if (bankDraws(b, null)) each(w, (e, we) => add(p, (b + e) % 10, 2, 3, we)); else add(p, b, 2, 2, w); } else each(w, (t, wt) => { const q = (p + t) % 10; if (bankDraws(b, t)) each(wt, (e, we) => add(q, (b + e) % 10, 3, 3, we)); else add(q, b, 3, 2, wt); });
    }));
    known = { key, list: [...all].map(([k, w]) => ({ p: Math.floor(k / 1000), b: Math.floor(k / 100) % 10, np: Math.floor(k / 10) % 10, nb: k % 10, w })) };
    return known.list;
  }

  /** Erwarteter Gewinn je Münze für jedes Feld. Mit vollem Schlitten genügen die bekannten Durchschnittswerte. */
  function values(state, fields, odds) {
    const out = {}; const cards = split(state.stock + state.burnt); const fresh = cards.length > 210 || state.cut === 3 || !state.o.schnitt; const row = [8, 6, 4, 2].indexOf(state.o.spiele);
    const list = fresh ? null : outcomes(count(cards), odds.bankDraws);
    for (const f of fields) {
      const bet = odds.bets[f];
      if (!list || ['paar', 'perfekt'].includes(f)) out[f] = -bet.cost(state.o)[row] / 100;
      else if (f === 'ppaar' || f === 'bpaar') { const by = {}; for (const c of cards) by[kit.rank(c)] = (by[kit.rank(c)] || 0) + 1; out[f] = 12 * kit.sum(Object.values(by), (k) => k * (k - 1)) / (cards.length * (cards.length - 1)) - 1; } else out[f] = kit.sum(list, (r) => r.w * bet.win(r, 100, state.o)) / 100;
    }
    return out;
  }

  /* ---------------------------------------------------------------- */
  /* Setzen                                                             */
  /* ---------------------------------------------------------------- */
  /** Was will die Figur in diesem Coup setzen? In derselben Lage immer dasselbe, denn gelegt wird in mehreren Schritten. */
  function plan({ state, seat, level, chips, fields, odds }) {
    const style = state.style[seat]; const rng = kit.makeRng(`${style}/${state.coup}/${state.trail}/${seat}`); const { trail } = state; const last = trail.at(-1); const before = trail.at(-2);
    const most = Math.min(state.o.grenze || 500, state.coins[seat]); const pay = (n) => Math.max(20, Math.floor(Math.min(n, most) / 20) * 20); const chip = (k) => chips[Math.min(k, chips.length - 1)];
    const extra = fields.filter((f) => !['punto', 'banco', 'gleich'].includes(f)); const side = rng() < 0.5 ? 'punto' : 'banco';

    if (level === 1) {
      const lucky = extra.length && rng() < 0.6 ? { [rng.pick(extra)]: 20 } : {};
      switch (style % 4) {
        case 0: return { [side]: pay(chip(rng.int(2))), gleich: pay(chip(rng.int(2))), ...lucky };                                    // träumt vom Gleichstand
        case 1: { const was = state.last[seat]; const [f] = ['punto', 'banco'].filter((x) => was[x]); return f && state.streak[seat] === 0 && trail ? { [f]: pay(was[f] * 2) } : { [f || side]: 20, ...lucky }; }   // verdoppelt nach jedem Verlust
        case 2: return rng() < 0.2 ? { gleich: pay(chip(rng.int(3))), ...lucky } : { [side]: pay(chip(rng.int(chips.length))), ...lucky };   // aus dem Bauch
        default: return { [last === 'G' ? 'gleich' : last === 'P' ? 'punto' : 'banco']: pay(last && last === before ? chip(2) : chip(1)), ...lucky };   // springt auf jede Serie
      }
    }
    if (level === 2) {
      const n = pay(chip(rng() < 0.2 ? 0 : 1)); const tie = rng() < 0.08 ? { gleich: 20 } : {};
      if (style % 3 === 0) return { [last === 'P' ? 'punto' : 'banco']: n, ...tie };                                                    // geht mit der Serie
      if (style % 3 === 1) return { [last && last === before ? (last === 'P' ? 'banco' : 'punto') : side]: n, ...tie };                  // setzt gegen sie
      return { banco: n, ...tie };
    }
    const ev = values(state, fields, odds); const best = ['banco', 'punto'].reduce((a, f) => (ev[f] > ev[a] ? f : a)); const bold = pay(state.coins[seat] / 8);
    const want = { [best]: ev[best] > 0.003 ? bold : pay(style % 4 === 0 && rng() < 0.4 ? 40 : 20) };
    for (const f of fields) if (f !== 'punto' && f !== 'banco' && ev[f] > 0.02) want[f] = 20;   // kommt nur vor, wenn der Schlitten gerade günstig ist
    return want;
  }
  function stake({ state, legal, seat, level, game, frame }) {
    const can = (id) => legal.some((a) => a.id === id); const chips = legal.filter((a) => a.id.startsWith('chip:')).map((a) => Number(a.id.slice(5)));
    const bets = state.bets[seat]; const placed = Object.keys(bets); const same = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((f) => a[f] === b[f]);
    const fields = [...new Set(game.view(state, seat).fields.rows.flat().map((f) => f.id))]; const want = level === 4 ? plan4({ state, seat, fields, odds: game.odds, frame }) : plan({ state, seat, level, chips, fields, odds: game.odds });
    if (can('wieder') && same(want, state.last[seat])) return 'wieder';
    if (placed.some((f) => bets[f] > (want[f] || 0))) return 'fertig';   // Tipp für jemanden, der schon selbst gesetzt hat
    const next = Object.keys(want).find((f) => (bets[f] || 0) < want[f] && can(`auf:${f}`)); if (!next) return placed.length ? 'fertig' : 'aussetzen';
    const chip = chips.filter((c) => c <= want[next] - (bets[next] || 0)).at(-1) || chips[0];
    return state.chip[seat] === chip ? `auf:${next}` : `chip:${chip}`;
  }

  /* ---------------------------------------------------------------- */
  /* Profi: Wie oft bin ich am Ende vorn?                               */
  /* ---------------------------------------------------------------- */
  const COUP = [[1, 0.4462], [0, 0.0952], [-1, 0.4586]];             // Punto gewinnt, Gleichstand, Banco gewinnt
  /** Verteilung, was n Münzen auf diesem Feld bringen: [[Vielfaches, Wahrscheinlichkeit]…]. Paare zählt sie nicht mit, die lohnen nie. */
  function odds4(state, f, odds, list) { const sum = new Map(); for (const r of list) { const k = odds.bets[f].win(r, 100, state.o) / 100; sum.set(k, (sum.get(k) || 0) + r.w); } return [...sum]; }
  /**
   * Turnierrechnung. later: so viele Coups folgen noch, scores: Stand aller, stakes: so viel setzen die anderen gewöhnlich,
   * moves: was ich in jedem späteren Coup setzen kann, [[Einsatz, Verteilung]…]. Liefert (Stände) => Aussicht auf Platz eins.
   */
  function race({ later, seat, scores, stakes, moves, most }) {
    const unit = later ? Math.max(5, most / 40) : 1; const apart = Math.max(...scores.map((x) => Math.abs(x - scores[seat]))); const far = Math.ceil(((later + 1.5) * most + 200 + Math.min(3000, apart)) / unit); const size = 2 * far + 1; const clip = (i) => (i < 0 ? 0 : i >= size ? size - 1 : i); const mid = scores[seat];
    const at = (a, x) => { const y = x / unit + far; const i = Math.floor(y); if (i < 0) return a[0]; if (i >= size - 1) return a[size - 1]; return a[i] + (a[i + 1] - a[i]) * (y - i); };
    const noise = scores.map((_, s) => { if (s === seat) return null; let a = new Float64Array(size); a[far] = 1; for (let c = 0; c < later; c++) { const b = new Float64Array(size); for (const [k, p] of COUP) { const d = Math.round(k * stakes[s] / unit); for (let i = 0; i < size; i++) if (a[i]) b[clip(i + d)] += a[i] * p; } a = b; } return a; });
    const memo = new Map();
    return (now) => {
      const key = now.map((x, s) => (s === seat ? 0 : x)).join(); let v = memo.get(key);
      if (!v) {
        v = new Float64Array(size).fill(1); now.forEach((x, s) => { if (s === seat) return; const d = Math.round((x - mid) / unit); let below = 0; const p = new Float64Array(size); for (let i = 0; i < size; i++) p[clip(i + d)] += noise[s][i]; for (let i = 0; i < size; i++) { v[i] *= below + p[i] / 2; below += p[i]; } });
        for (let i = 0; i < size; i++) v[i] += (i - far) * unit * P.muenze;
        for (let c = 0; c < later; c++) { const w = v.slice(); for (const [n, list] of moves) for (let i = 0; i < size; i++) { let x = 0; for (const [k, p] of list) x += p * at(v, (i - far) * unit + k * n); if (x > w[i]) w[i] = x; } v = w; }
        memo.set(key, v);
      }
      return at(v, now[seat] - mid);
    };
  }
  const table = (state, seat, frame) => { const total = frame?.totals || []; return state.coins.map((c, s) => (total[s] || 0) + c - state.debt[s] - state.base[s] + (s === state.bank ? state.pot : 0) + (state.put?.[s] && ['wahlP', 'wahlB'].includes(state.phase) ? state.put[s] : 0) + (state.phase === 'setzen' && !state.wait.includes(s) ? kit.sum(Object.values(state.bets[s])) : 0)); };
  const coupsLeft = (state, frame) => Math.min(P.weit, state.coups - state.coup + Math.max(0, (frame?.rounds || 1) - (frame?.round || 1)) * state.coups);
  const sizes = (most) => [...new Set([20, 40, 60, 100, 140, 200, 300, 500].filter((n) => n <= most))];

  /** Was will Stufe 4 in diesem Coup setzen? { feld: münzen } */
  function plan4({ state, seat, fields, odds, frame }) {
    const cards = split(state.stock + state.burnt); const o = state.o; const most = Math.min(o.grenze || 500, Math.floor(state.coins[seat] / 20) * 20); const counted = o.schnitt && state.cut !== 3 && cards.length < P.voll;
    const list = outcomes(counted ? count(cards) : [16, 4, 4, 4, 4, 4, 4, 4, 4, 4].map((n) => n * o.spiele), odds.bankDraws); const open = fields.filter((f) => !['paar', 'perfekt', 'ppaar', 'bpaar'].includes(f)).map((f) => [f, odds4(state, f, odds, list)]); const ev = (l) => kit.sum(l, ([k, p]) => k * p);
    const main = open.filter(([f]) => f === 'punto' || f === 'banco').reduce((a, b) => (ev(b[1]) > ev(a[1]) ? b : a));
    if (state.coins.length === 1) { const plus = ev(main[1]); return { [main[0]]: plus > 0 ? Math.max(20, Math.min(most, Math.floor(state.coins[0] / 6 / 20) * 20)) : 20 }; }   // allein zählt nur der Schnitt
    const scores = table(state, seat, frame); const later = coupsLeft(state, frame); const usual = (s) => Math.min(500, kit.sum(Object.values(state.last[s])) || 40); const side = (s) => (state.last[s].punto ? 'punto' : state.last[s].banco ? 'banco' : main[0]);
    // Alle spielen denselben Coup: Wer auf dasselbe setzt wie der Erste, holt ihn so nicht ein. joint: [[Vielfaches, 1 Punto, 0 Gleichstand, −1 Banco, Wahrscheinlichkeit]…]
    const rivals = scores.map((_, s) => s).filter((s) => s !== seat); const lead = rivals.reduce((x, s) => (scores[s] > scores[x] ? s : x)); const fair = list.filter((r) => r.b > r.p); const paid = kit.sum(fair, (r) => r.w * odds.bets.banco.win(r, 100, o) / 100) / kit.sum(fair, (r) => r.w); const theirs = (s, w) => usual(s) * (side(s) === 'punto' ? w : w < 0 ? paid : -w);
    const joint = (f) => { const sum = new Map(); for (const r of list) { const k = odds.bets[f].win(r, 100, o) / 100; const w = Math.sign(r.p - r.b); const key = `${k}|${w}`; const x = sum.get(key); if (x) x[2] += r.w; else sum.set(key, [k, w, r.w]); } return [...sum.values()]; };
    const plain = Object.fromEntries(['punto', 'banco', 'gleich'].map((f) => [f, joint(f)])); const steps = sizes(most); const apart = scores[seat] - scores[lead]; const unit = later ? Math.max(5, most / 40) : 1; const far = Math.ceil(((later + 1.5) * (most + usual(lead)) + 200 + Math.min(3000, Math.abs(apart))) / unit); const size = 2 * far + 1; const clip = (i) => (i < 0 ? 0 : i >= size ? size - 1 : i);
    const at = (v, d) => { const y = d / unit + far; const i = Math.floor(y); return i < 0 ? v[0] : i >= size - 1 ? v[size - 1] : v[i] + (v[i + 1] - v[i]) * (y - i); };
    // Nach dem letzten Coup: Vorsprung vor dem Ersten, und die Übrigen sind auch nicht vorbeigezogen
    let v = new Float64Array(size); for (let i = 0; i < size; i++) v[i] = i > far ? 1 : i === far ? 0.5 : 0;
    for (const s of rivals) {
      if (s === lead) continue; const other = side(s) === side(lead) ? 0.12 : 0.6; const [x, y] = [usual(s), usual(lead)]; let q = new Float64Array(size); q[clip(Math.round((scores[s] - scores[lead]) / unit) + far)] = 1;
      for (let c = 0; c <= later; c++) { const n = new Float64Array(size); for (const [d, p] of [[x - y, (1 - other) * 0.4524], [y - x, (1 - other) * 0.4524], [x + y, other * 0.4524], [-x - y, other * 0.4524], [0, 0.0952]]) { const k = Math.round(d / unit); for (let i = 0; i < size; i++) if (q[i]) n[clip(i + k)] += q[i] * p; } q = n; }
      let below = 0; for (let i = 0; i < size; i++) { v[i] *= below + q[i] / 2; below += q[i]; }
    }
    for (let i = 0; i < size; i++) v[i] += (i - far) * unit * P.muenze;
    const moves = [[0, plain.punto], ...steps.flatMap((n) => [[n, plain.punto], [n, plain.banco]]), [Math.min(most, 100), plain.gleich], [most, plain.gleich]]; const shift = [-1, 0, 1].map((w) => theirs(lead, w)); const worth = (table, d, n, l) => { let x = 0; for (const [k, w, p] of l) x += p * at(table, d + k * n - shift[w + 1]); return x; };
    for (let c = 0; c < later; c++) { const w = new Float64Array(size); for (let i = 0; i < size; i++) { let top = -1e9; for (const [n, l] of moves) { const x = worth(v, (i - far) * unit, n, l); if (x > top) top = x; } w[i] = top; } v = w; }
    let best = null; let top = -1e9; for (const [f] of open) { const l = plain[f] || joint(f); for (const n of steps) { const x = worth(v, apart, n, l) - (f === 'punto' || f === 'banco' ? 0 : 0.004); if (x > top + 1e-4) { top = x; best = { [f]: n }; } } }   // ausgefallene Felder nur, wenn sie wirklich helfen
    return worth(v, apart, 0, plain.punto) > top + 0.01 ? {} : best;
  }

  /** Chemin de Fer: Bank halten oder dagegen setzen, je nachdem, was die Aussicht auf Platz eins hebt. Liefert den Wert für Gewinn, Gleichstand und Verlust um n. */
  function view4({ state, seat, frame }) {
    const scores = table(state, seat, frame); const most = state.o.grenze || 500; const later = coupsLeft(state, frame); const list = COUP;
    return { scores, look: race({ later, seat, scores, stakes: scores.map(() => 60), most, moves: sizes(most).map((n) => [n, list]) }) };
  }
  function hold4(all) {
    const { state, legal, seat } = all; const { scores, look } = view4(all); const rake = state.o.abgabe ? 0.95 : 1; const n = scores.length; const rivals = scores.map((_, s) => s).filter((s) => s !== seat); let best = legal[0].id; let top = -1;
    for (const a of legal) {
      const pot = a.id === 'halten' ? state.pot : a.id === 'abgeben' ? 0 : Number(a.id.slice(5)); let v = 0;
      if (!pot) v = look(scores) + 0.001; else for (const [c, q] of [[pot, 0.5], [Math.min(pot, 40 * (n - 1)), 0.5]]) for (const [k, p] of COUP) { const now = scores.slice(); now[seat] += k > 0 ? -c : k < 0 ? c * rake : 0; for (const s of rivals) now[s] += k * c / rivals.length; v += p * q * look(now); }
      if (v > top) { top = v; best = a.id; }
    }
    return best;
  }
  function against4(all) {
    const { state, legal, seat } = all; const { scores, look } = view4(all); const rake = state.o.abgabe && state.bank >= 0 ? 0.95 : 1; let best = 'passe'; let top = -1;
    for (const a of legal) { const n = a.id === 'banco' ? state.pot : a.id === 'passe' ? 0 : Number(a.id.slice(8)); let v = n ? 0 : 0.002; for (const [k, p] of COUP) { const now = scores.slice(); now[seat] += k * n; if (state.bank >= 0) now[state.bank] -= k > 0 ? n : k * n * rake; v += p * look(now); } if (v > top) { top = v; best = a.id; } }
    return best;
  }

  /* ---------------------------------------------------------------- */
  /* Chemin de Fer                                                      */
  /* ---------------------------------------------------------------- */
  function holdBank(all) {
    const { state, legal, seat, level, rng } = all; if (level === 4 && state.coins.length > 1) return hold4(all);
    const news = legal.filter((a) => a.id.startsWith('bank:')).map((a) => a.id); const rich = state.coins[seat] + state.pot;
    if (!news.length) { const limit = level === 1 ? 2 : level === 2 ? 0.35 : state.o.abgabe ? 0.2 : 0.45; return level === 1 ? (rng() < 0.8 ? 'halten' : 'abgeben') : state.pot > rich * limit ? 'abgeben' : 'halten'; }
    if (level === 1) return rng.pick(news);
    const most = rich * (level === 2 ? 0.12 : state.o.abgabe ? 0.06 : 0.2); return news.filter((id) => Number(id.slice(5)) <= most).at(-1) || news[0];
  }
  function against(all) {
    const { state, legal, seat, level, rng } = all; if (level === 4 && state.coins.length > 1) return against4(all);
    const some = legal.filter((a) => a.id.startsWith('dagegen:')).map((a) => a.id); const can = legal.some((a) => a.id === 'banco'); const share = state.pot / Math.max(1, state.coins[seat]);
    if (level === 1) { const x = rng(); return can && x < 0.3 ? 'banco' : x > 0.9 || !some.length ? (can && x < 0.6 ? 'banco' : 'passe') : rng.pick(some); }
    if (can && (share <= (level === 2 ? 0.1 : 0.05) || !some.length) && rng() < 0.7) return 'banco';
    if (!some.length) return 'passe';
    return level === 2 && some[1] && rng() < 0.5 ? some[1] : some[0];
  }
  function playPunto({ state, level, rng }) {
    const p = kit.sum(state.punto, worth) % 10;
    if (level === 1) return rng() < [0.95, 0.95, 0.95, 0.9, 0.8, 0.35, 0.15, 0.05][p] ? 'karte' : 'bleibt';
    return p < 5 || (p === 5 && rng() < (level === 2 ? 0.5 : DRAW_FIVE)) ? 'karte' : 'bleibt';
  }
  /** Zieht die Bank besser? Verglichen wird über alle Blätter, die Punto nach seinem Zug noch haben kann. */
  function bankGain(state, pay = Math.sign) {
    const b = kit.sum(state.banco, worth) % 10; const third = state.punto.length > 2 ? worth(state.punto[2]) : null; const { punto5 } = state.o;
    const pool = [...split(state.stock + state.burnt), ...state.punto.slice(0, 2)]; const n = count(pool); const size = pool.length; let gain = 0;
    const five = punto5 === 'zieht' ? 1 : DRAW_FIVE; const slip = punto5 === 'frei' ? 0.05 : 0;                                     // wer frei wählen darf, greift auch mal daneben
    for (let x = 0; x < 10; x++) for (let y = 0; y < 10; y++) {
      const p = (x + y) % 10; const ways = n[x] * (n[y] - (x === y ? 1 : 0)); if (p > 7 || ways <= 0) continue;
      const draws = p < 5 ? 1 - slip : p === 5 ? five : slip; const w = ways * (third === null ? 1 - draws : draws); if (!w) continue;
      n[x] -= 1; n[y] -= 1; const end = (p + (third || 0)) % 10; let drawn = 0;
      for (let e = 0; e < 10; e++) drawn += n[e] * pay((b + e) % 10 - end);
      gain += w * (drawn / (size - 2) - pay(b - end)); n[x] += 1; n[y] += 1;
    }
    return gain;
  }
  function playBank(all) {
    const { state, level, rng, game } = all;
    const b = kit.sum(state.banco, worth) % 10; const third = state.punto.length > 2 ? worth(state.punto[2]) : null;
    if (level === 1) return b < 5 || rng() < (b === 5 ? 0.7 : 0.2) ? 'karte' : 'bleibt';
    return (level === 2 ? game.odds.bankDraws(b, third) : bankGain(state, level === 4 && state.coins.length > 1 ? result4(all) : undefined) > 0) ? 'karte' : 'bleibt';
  }

  /** Was Gewinn, Gleichstand und Verlust dieses Coups für die Bank am Ende wert sind. */
  function result4(all) { const { state, seat } = all; const { scores, look } = view4(all); const rake = state.o.abgabe ? 0.95 : 1; const u = [-1, 0, 1].map((k) => { const now = scores.slice(); now[seat] += k > 0 ? state.cover * rake : k * state.cover; state.put.forEach((n, s) => { now[s] -= k * n; }); return look(now); }); return (d) => u[Math.sign(d) + 1]; }

  return {
    top: 4,
    plan4,                                                          // für die Tests

    choose({ legal, seat, level, rng, game, sample, frame }) {
      if (legal.length === 1) return legal[0].id;
      const all = { state: sample(), legal, seat, level, rng, game, frame };
      switch (all.state.phase) {
        case 'setzen': return stake(all);
        case 'halten': return holdBank(all);
        case 'dagegen': return against(all);
        case 'wahlP': return playPunto(all);
        case 'wahlB': return playBank(all);
        default: return legal[0].id;
      }
    },
  };
};
