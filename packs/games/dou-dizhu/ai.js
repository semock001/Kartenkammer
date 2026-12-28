/*
 * KI für Dou Dizhu. Stufe 1 legt das Niedrigste, was geht, und achtet weder auf ihren Partner noch auf ihre Folgen.
 * Stufe 2 zerlegt ihre Hand in möglichst wenige Züge (plan() in game.js) und spielt nach Faustregeln, auch als Bauer
 * mit dem anderen Bauern zusammen. Stufe 3 probiert jeden guten Zug in vielen denkbaren Verteilungen aus und spielt
 * sie mit denselben Faustregeln zu Ende.
 *
 * Zum Durchspielen genügt je Sitz die Anzahl der Karten pro Rang (Farben sind egal). Weiche Karten werden vorher dahin
 * gegeben, wo sie der Hand am meisten helfen. w.P[sitz] ist die Zerlegung der Hand, ein Zug ist meist eine ihrer Gruppen.
 * choose() wird für jeden Tipp auf eine Karte neu gefragt, das Vorhaben merkt sie sich, solange sich die Lage nicht ändert.
 */
export default (kit, tune) => {
  const TWO = 12; const TIME = 130;

  /* ------------------------------------------------------- Durchspielen */
  function world(state, game, hands = state.hands, herr = state.herr) {
    const R = state.regel; const c = hands.map((h) => { const t = game.tally(R, h); return t.w ? game.settle(R, t.c, t.w) : t.c; }); const { top } = state;
    return { R, plan: game.plan, n: state.n, herr, c, P: c.map((x) => game.plan(R, x).groups), left: hands.map((h) => h.length), top: top && { g: top.g, m: top.m, a: top.a, r: top.r, n: top.n, b: top.b, seat: top.seat }, turn: state.turn, mal: 1, zuege: state.zuege.slice(), ab: state.ab, haus: state.haus };
  }
  const copy = (w) => ({ ...w, c: w.c.slice(), P: w.P.slice(), left: w.left.slice(), zuege: w.zuege.slice() });
  const foes = (w, p, q) => (p === w.herr) !== (q === w.herr);
  const beats = (x, top) => (x.b ? !top.b || x.b > top.b : !top.b && x.g === top.g && x.m === top.m && x.a === top.a && x.r > top.r);

  /** Führt einen Zug aus (null heißt passen). Liefert true, wenn jemand fertig ist. */
  function step(w, x) {
    const p = w.turn;
    if (x) {
      const c = w.c[p].slice(); w.c[p] = c;
      if (!x.g) { c[13] = 0; c[14] = 0; } else { const k = x.b && x.m === 1 ? x.n : x.g; for (let i = x.r; i < x.r + x.m; i++) c[i] -= k; if (x.x) for (const j of x.x) c[j] -= x.a; }
      w.left[p] -= x.n; w.zuege[p] += 1; w.top = { g: x.g, m: x.m, a: x.a, r: x.r, n: x.n, b: x.b, seat: p };
      if (x.b && (x.b >= 1e9 || x.n >= w.ab) && w.haus.bomben !== 'aus') w.mal *= 2;
      if (!w.left[p]) return true;
      const old = w.P[p]; const at = old.indexOf(x); w.P[p] = at >= 0 ? old.filter((_, i) => i !== at) : w.plan(w.R, c).groups;
      if (x.b >= 1e9) { w.top = null; return false; }
    }
    w.turn = (p + 1) % w.n; if (w.top && w.top.seat === w.turn) w.top = null;
    return false;
  }

  /* ---------------------------------------------------------- Faustregeln */
  /*
   * Die Zahlen sind in Zehntausenden Partien gegen sich selbst eingestellt. Eine Zeile je Rolle:
   * Gutsherr, der Bauer nach ihm, der Bauer vor ihm (er kann dem Gutsherrn den Weg versperren).
   * Schlagen darf so viel kosten: grund, mehr wenn ein Gegner fast fertig ist (eng, knapp) oder man selbst (kurz, mittel, sturm) oder oben schon viel liegt (hoch).
   * Preise: hohe einzelne Karten (einzel, zwei) und Paare (paar, zweien), Auseinanderreißen (riss), andere Beigaben (tausch).
   * Bomben erst, wenn ein Gegner höchstens so viele Karten hat (bombe) oder nur noch so wenige Züge fehlen (zuege).
   * Anfangen: Abzug vom Rang für lange Kombinationen (folge), Drillinge (drei), jede Karte (karte), Paare (wert), einzelne (solo).
   * Über den Partner legen: den Weg versperren (sperr, ab, preis), Kleines loswerden (frei), selbst fertig werden (mate).
   */
  const K = [
    { grund: 6.22, eng: 12, knapp: 5, kurz: 4, mittel: 1.5, hoch: 1, einzel: 0.5, zwei: 0.82, paar: 0.93, zweien: 1.43, riss: 0.4, tausch: 2, bombe: 2.89, zuege: 3, folge: 2.5, drei: 1.59, karte: 0.15, sperr: 9.94, ab: 8.44, preis: 4.64, frei: 4.02, sturm: 1, wert: 0.2, mate: 3, solo: -1.01 },
    { grund: 5.28, eng: 12, knapp: 5, kurz: 4, mittel: 1.5, hoch: 0.96, einzel: 1.2, zwei: 0.63, paar: 0.6, zweien: 3, riss: 0.4, tausch: 2, bombe: 3.09, zuege: 1.75, folge: 2.5, drei: 1.58, karte: -0.01, sperr: 7, ab: 3.79, preis: 3, frei: 6, sturm: 1, wert: 0.2, mate: 1.34, solo: 0 },
    { grund: 11.12, eng: 12, knapp: 5, kurz: 4, mittel: 1.5, hoch: 1, einzel: 0.95, zwei: 2.03, paar: 1.07, zweien: 3, riss: 0.22, tausch: 2, bombe: 6, zuege: 3, folge: 1.04, drei: 0.79, karte: 0.15, sperr: 7, ab: 6, preis: 3, frei: 6, sturm: 1, wert: -0.26, mate: 3, solo: 0 },
  ];
  const role = (w, p) => (p === w.herr ? 0 : (p + 1) % w.n === w.herr ? 2 : 1);
  /** Kleinste Kartenzahl bei Gegnern und bei Partnern. */
  function near(w, p) { let foe = 99; let mate = 99; for (let q = 0; q < w.n; q++) if (q !== p) { if (foes(w, p, q)) foe = Math.min(foe, w.left[q]); else mate = Math.min(mate, w.left[q]); } return { foe, mate }; }
  /** Wie stark ist eine Gruppe, wenn man sie ausspielt? 1 = kaum zu schlagen. */
  function strong(x) { if (x.b) return 1; if (x.m > 1) return x.g === 3 ? 0.9 : x.r + x.m > 11 ? 0.9 : 0.35 + x.m * 0.04 + (x.r + x.m) * 0.02; const top = [0, 14, 12, 11, 12][x.g]; return x.r >= top ? 1 : x.r >= top - 1 ? 0.8 : x.r >= top - 2 ? 0.55 : x.r / 30; }

  function lead(w, p, dice) {
    const G = w.P[p]; if (G.length === 1) return G[0]; const k = K[role(w, p)]; const { foe, mate } = near(w, p); const plain = G.filter((x) => !x.b); const bombs = G.length - plain.length;
    if (plain.length < 2 && bombs) return G.find((x) => x.b);                                    // Bombe, dann der Rest
    if (G.length === 2) { const [x, y] = strong(G[0]) >= strong(G[1]) ? G : [G[1], G[0]]; if (strong(x) > 0.7) return x; if (foe > y.n || y.n !== 1) return y; return x; }
    if (mate === 1 && foe > 1) { const c = w.c[p]; const low = c.findIndex((x) => x > 0); if (low < 9) return G.find((x) => x.g === 1 && x.m === 1 && x.r === low) || { g: 1, m: 1, a: 0, r: low, n: 1, b: 0, x: null }; }   // dem Partner die letzte Karte abnehmen
    let best = null; let score = 1e9;
    for (const x of plain) {
      let v = x.r - (x.m > 1 ? k.folge : 0) - (x.g === 3 ? k.drei : 0) - x.n * k.karte - (x.g === 2 && x.m === 1 ? k.wert : 0) - (x.n === 1 ? k.solo : 0) + (dice ? dice() * 2.5 : 0);
      if (x.n <= 2 && x.n === foe) v = strong(x) > 0.9 ? v : 30 - x.r;                           // der Gegner wäre damit fertig: wenn schon, dann hoch
      if (v < score) { score = v; best = x; }
    }
    return best;
  }

  /** Zu einem Drilling oder Flugzeug ab Rang r Beigaben der Art a suchen, die am wenigsten kosten. */
  function dress(w, p, r, m, a, x) {
    const base = { g: 3, m, a, r, n: (3 + a) * m, b: 0, x: null }; if (!a) return base; const list = []; const inside = (j) => j >= r && j < r + m;
    for (const y of w.P[p]) if (y !== x && y.m === 1 && !y.b) { if (y.g === a) list.push([y.r + (y.r >= TWO ? 20 : 0), y.r]); else if (y.g > a) list.push([y.r + 10 * y.g, y.r]); }
    if (x?.x) for (const j of x.x) if (x.a >= a) list.push([j + (x.a > a ? 8 : 0), j]);
    list.sort((y, z) => y[0] - z[0]); const own = []; let joker = false; for (const [, j] of list) { if (own.length === m) break; if (inside(j) || own.includes(j) || (j > TWO && (joker || a > 1))) continue; if (j > TWO) joker = true; own.push(j); }
    if (own.length < m) return null; base.x = own; return base;
  }
  /** Wert der Hand, nachdem x gespielt ist. */
  function after(w, p, x) { const c = w.c[p].slice(); for (let i = x.r; i < x.r + x.m; i++) c[i] -= x.g; if (x.x) for (const j of x.x) c[j] -= x.a; return w.plan(w.R, c).v; }
  const price = (k, g, m, r) => (m > 1 ? 0.5 : g === 1 ? Math.max(0, r - 8) * k.einzel + (r >= TWO ? k.zwei : 0) : Math.max(0, r - 7) * k.paar + (r >= TWO ? k.zweien : 0));

  function follow(w, p, dice) {
    const { top } = w; const G = w.P[p]; const c = w.c[p]; const k = K[role(w, p)]; const foe = foes(w, p, top.seat); const { foe: danger } = near(w, p); let best = null; let cost = 99;
    if (G.length <= 2) for (const x of G) if (beats(x, top) && (G.length === 1 || strong(x) > 0.75 || foe)) return x;
    const now = foe || top.m === 1 ? w.plan(w.R, c).v : 0;
    const take = (x, v) => { if (v < cost) { cost = v; best = x; } };
    if (!top.b && (foe || (top.g < 3 && top.m === 1))) {
      for (const x of G) if (!x.b && x.g === top.g && x.m === top.m && x.r > top.r) { if (x.a === top.a) take(x, price(k, x.g, x.m, x.r)); else { const y = dress(w, p, x.r, x.m, top.a, x); if (y) take(y, price(k, x.g, x.m, x.r) + (x.a && !top.a ? 4 : k.tausch)); } }
      if (cost > 3) for (let r = top.r + 1; r <= (top.m > 1 ? TWO - top.m : top.g === 1 ? 14 : TWO); r++) {   // etwas auseinanderreißen
        let ok = true; for (let i = r; i < r + top.m && ok; i++) if (c[i] < top.g || (c[i] === 4 && danger > 3)) ok = false; if (!ok) continue;
        const v0 = price(k, top.g, top.m, r); if (v0 >= cost) continue; const x = dress3(w, p, r, top); if (!x) continue;
        const ideal = top.m > 1 ? 7 - Math.max(0, r + top.m - 8) * (top.g === 3 ? 0.5 : 1) : 14 - r; take(x, v0 + Math.max(0, now + ideal - after(w, p, x)) * k.riss);
      }
    }
    const wobble = dice ? (dice() - 0.5) * 3 : 0; const turns = G.length; let sure = 0; for (const x of G) if (strong(x) > 0.75) sure += 1;
    if (!foe) {                                                                                  // der Partner liegt vorn
      const gate = foes(w, p, (p + 1) % w.n);                                                     // der Gutsherr kommt gleich nach mir
      if (!best || w.left[top.seat] <= 2) return best && turns <= 2 && strong(best) > 0.8 ? best : null;
      if (turns - sure <= 1 && cost < k.mate + 2) return best;
      if (gate && top.r < k.sperr && best.r >= k.ab && cost < k.preis + wobble) return best;       // ihm den Weg versperren
      return top.r < k.frei && best.r < 8 && cost < 1 ? best : null;
    }
    const limit = k.grund + wobble + (danger <= 2 ? k.eng : danger <= 5 ? k.knapp : 0) + (turns <= 3 ? k.kurz : turns <= 5 ? k.mittel : 0) + (top.r >= 9 && top.m === 1 ? k.hoch : 0) + (turns - sure <= 2 ? k.sturm : 0);
    if (best && cost <= limit) return best;
    if (danger > k.bombe + wobble && turns - sure > k.zuege - 1) return null; let bomb = null; for (const x of G) if (x.b && beats(x, top) && (!bomb || x.b < bomb.b)) bomb = x;
    return bomb;
  }
  const dress3 = (w, p, r, top) => (top.g === 3 ? dress(w, p, r, top.m, top.a, null) : { g: top.g, m: top.m, a: 0, r, n: top.n, b: 0, x: null });
  const habit = (w, p, dice) => (w.top ? follow(w, p, dice) : lead(w, p, dice));

  /** Spielt zu Ende. Was der Gutsherr je Bauer gewinnt (positiv) oder verliert. */
  function finish(w, dice) {
    for (let k = 0; k < 400; k++) { const p = w.turn; if (step(w, habit(w, p, dice))) return score(w, p); }
    return 0;
  }
  function score(w, p) {
    const won = p === w.herr; let { mal } = w; const farmers = w.zuege.reduce((x, z, i) => x + (i === w.herr ? 0 : z), 0);
    if (w.haus.fruehling !== 'aus' && ((won && !farmers) || (!won && w.zuege[w.herr] <= 1 && w.haus.fruehling === 'beide'))) mal *= 2;
    if (w.haus.grenze) mal = Math.min(mal, w.haus.grenze); return won ? mal : -mal;
  }

  /* ------------------------------------------------------------- Züge */
  /** Was Stufe 3 ausprobiert: alle Kombinationen, geordnet danach, was sie von der Hand übrig lassen. */
  function candidates(state, seat, game, most) {
    const R = state.regel; const hand = state.hands[seat]; const { c, w } = game.tally(R, hand); const cost = game.costs(R, c, w); const now = game.plan(R, w ? game.settle(R, c, w) : c).v;
    let raw = game.moves(R, c, w, state.top, cost); if (raw.length > 36) { const rough = (x) => (x.n === hand.length ? 99 : x.n - x.wild * 5 - x.r * 0.3 - (x.b ? 3 : 0)); raw = raw.sort((y, z) => rough(z) - rough(y)).slice(0, 36); }   // mit weichen Karten geht fast alles, genau gerechnet wird nur mit dem Sinnvollen
    const list = raw.map((x) => {
      const rest = c.map((k, i) => k - x.use[i]); const d = w - x.wild ? game.settle(R, rest, w - x.wild) : rest; const p = game.plan(R, d);
      return { x, c: d, P: p.groups, v: x.n === hand.length ? 1e6 : p.v - now + (x.b ? -4 : 0) - (state.top ? 0 : x.r * 0.35) };
    });
    return list.sort((y, z) => z.v - y.v).slice(0, most);
  }

  /* --------------------------------------------- Stufe 4: ein Suchbaum */
  const keyOf = (x) => { if (!x) return 0; let mask = 0; if (x.x) for (const j of x.x) mask |= 1 << j; return ((((x.g * 13 + x.m) * 3 + x.a) * 16 + x.r) * 32 + x.n) * 32768 + mask + 1; };
  /** Sinnvolle Züge im Baum: die Gruppen der eigenen Zerlegung, die passen, der Zug nach Faustregel und passen. */
  function choices(w, p) {
    const usual = habit(w, p, null); const out = [usual]; const seen = new Set([keyOf(usual)]); const add = (x) => { const k = keyOf(x); if (!seen.has(k)) { seen.add(k); out.push(x); } };
    for (const x of w.P[p]) if (!w.top || beats(x, w.top)) add(x); if (w.top) add(null); return out;
  }
  /* --------------------------------------------- Gelernte Spielweise */
  /*
   * So ziehen in Stufe 4 alle in den gedachten Partien: Unter den sinnvollen Zügen bekommt jeder eine Note aus wenigen Merkmalen, der beste wird gespielt,
   * mit etwas Zufall. Die Gewichte stammen aus Selbstspiel: In vielen tausend Lagen wurde jeder Zug oft zu Ende gespielt und die Gewichte so gestellt, dass
   * die Spielweise das Beste davon trifft. Zeilen: Gutsherr, Bauer nach ihm, Bauer vor ihm, je anfangen und schlagen.
   */
  const WISE = [
    [2.27, 0, -2.88, -3.86, -0.96, -0.05, -0.49, 2.47, 0, 0, 3.19, -2.4, 0, 0, 0, 0, 0, 6.41, -6.9, 0, 0, -1.52, -1.74, -1.12],
    [3.76, -2.51, -4.12, 0.65, 0.55, 3.75, 1.06, 2.3, -4.21, 1.03, 2.63, -0.29, 0, 0, -2.51, -2.57, -0.34, 1.6, -6.44, 0, 0, -0.18, -1.84, -1.08],
    [2.75, 0, -0.79, -6.61, 1.58, 5.42, -3.03, 5.08, 0.15, 0, 8.53, -2.73, 0, 0, 0, 0, 0, 7.2, -7.1, 4.16, 0, -0.01, -0.72, 2.52],
    [1.07, -4.52, -4.86, -1.6, 1.54, 2.08, 0.53, 0.98, -1.77, 0.67, 5.71, -4.77, 2.17, 0.7, -3.71, 0.95, -5.31, 1.81, -6.45, 0, -3, -2.34, -3.06, 0.66],
    [0.75, 0, 0.01, 5.87, 11.24, 5.45, -0.25, 10.1, -0.11, 0, 8.93, -3.56, 0, 0, 0, 0, 0, 5.83, -10.06, 4.26, 0, 0, 0.01, -2.58],
    [0.34, -4.05, -4.52, 8.13, 2, -0.79, 1.91, -1.62, -7.05, 1.7, -1.23, 5.39, -2.91, -0.89, -8.04, -0.78, -2.69, 0.14, -7.62, 0, -5.35, -3.41, -0.04, -2.36],
  ];
  const NF = 24; const NOTE = new Float64Array(NF); const GUM = Float64Array.from({ length: 1024 }, (_, i) => -Math.log(-Math.log((i + 0.5) / 1024)));
  const group = (w, p) => role(w, p) * 2 + (w.top ? 1 : 0);
  function features(w, p, x, usual, foe, mate, f) {
    f.fill(0); const G = w.P[p]; const turns = G.length; f[0] = usual ? 1 : 0; const { top } = w; const ally = top && !foes(w, p, top.seat);
    if (!x) { f[1] = 1; f[14] = ally ? 0 : 1; f[15] = foe <= 3 && !ally ? 1 : 0; f[16] = ally ? 0 : top.r / 14; f[20] = ally ? 1 - top.r / 14 : 0; f[23] = turns / 10; return; }
    const s = strong(x); const after = G.includes(x) ? turns - 1 : turns; const r = x.r / 14;
    if (x.b) { f[2] = 1; f[21] = foe <= 4 ? 1 : 0; f[22] = after <= 2 ? 1 : 0; } else if (x.m > 1) { f[6] = 1; f[7] = x.n / 10; f[5] = r; } else if (x.g === 1) f[3] = r; else if (x.g === 2) f[4] = r; else { f[5] = r; f[7] = x.n / 10; }
    f[8] = after / 10; f[9] = x.n === w.left[p] ? 1 : 0; f[10] = foe <= 2 ? s : 0; f[11] = foe === x.n && x.n <= 2 ? 1 - s : 0; f[12] = ally ? 1 : 0; f[13] = ally ? r : 0; f[17] = after <= 2 ? s : 0; f[18] = s; f[19] = !top && mate === x.n && x.n <= 2 ? 1 - r : 0; f[23] = !x.b && x.r >= TWO ? 1 : 0;
  }
  function style(w, p, dice, heat = 1) {
    const list = choices(w, p); if (list.length === 1) return list[0]; const g = WISE[group(w, p)]; const { foe, mate } = near(w, p); let best = list[0]; let score1 = -1e9;
    for (let i = 0; i < list.length; i++) { features(w, p, list[i], !i, foe, mate, NOTE); let v = 0; for (let k = 0; k < NF; k++) v += g[k] * NOTE[k]; if (dice) v += heat * GUM[Math.floor(dice() * 1024)]; if (v > score1) { score1 = v; best = list[i]; } } return best;
  }
  function finishWise(w, dice) { for (let k = 0; k < 400; k++) { const p = w.turn; if (step(w, style(w, p, dice, 0.6))) return score(w, p); } return 0; }
  /** Spielt an der Wurzel den Zug t. true: Damit ist seat fertig. */
  function begin(w, seat, t, size) {
    if (!t.x) { step(w, null); return false; } const { x } = t; w.c[seat] = t.c; w.P[seat] = t.P; w.left[seat] = size - x.n; w.zuege[seat] += 1; w.top = { g: x.g, m: x.m, a: x.a, r: x.r, n: x.n, b: x.b, seat }; if (x.b && (x.b >= 1e9 || x.n >= w.ab) && w.haus.bomben !== 'aus') w.mal *= 2; if (x.b >= 1e9) w.top = null; else w.turn = (seat + 1) % w.n; return !w.left[seat];
  }
  const gain = (v) => 0.5 + Math.sign(v) * (0.3 + 0.05 * Math.min(4, Math.log2(Math.abs(v) || 1)));      // gewinnen geht vor, Verdopplungen zählen gedämpft
  /** Ist die Suche entschieden? Wenn der Zweite in der restlichen Zeit nicht mehr aufholen kann oder schon deutlich schlechter ist. kids: { v, w } Besuche und Summe. */
  function settled(kids, rounds, began, until) {
    let a = null; let b = null; for (const k of kids) if (k) { if (!a || k.v > a.v) { b = a; a = k; } else if (!b || k.v > b.v) b = k; } if (!a || !b) return false; const now = performance.now();
    if (a.v - b.v > rounds * (until - now) / Math.max(1, now - began)) return true; const p = a.w / a.v; const q = b.w / b.v; return a.v > 300 && b.v > 40 && p - q > 3.5 * Math.sqrt(0.25 / a.v + 0.25 / b.v);
  }
  /**
   * Suchbaum nach Informationsmengen: Jeder Durchgang nimmt eine neue gedachte Verteilung und geht im selben Baum ein Stück tiefer. Gutsherr und Bauern suchen
   * darin jeweils das Beste für ihre Seite, am Rand geht es mit den Faustregeln weiter. So merkt er auch, was der Partner daraus machen kann.
   */
  function tree(state, seat, game, sample, rng, ms, tries) {
    const size = state.hands[seat].length; const root = { n: 0, sum: 0, kids: tries.map(() => null) }; const until = performance.now() + ms; const dice = kit.makeRng(Math.floor(rng() * 2 ** 31)); let rounds = 0;
    const pick = (node, list, first) => { const reach = node === root ? T4.root : T4.reach; let best = -1; let top = -1e9; const mean = node.n ? node.sum / node.n : 0.5; const log = Math.log(node.n + 1); list.forEach((k, i) => { const v = !k ? mean + (i === first ? 0.25 : -T4.shy) + reach * Math.sqrt(log / 2) + dice() * 1e-3 : k.w / k.v + reach * Math.sqrt(log / k.v); if (v > top) { top = v; best = i; } }); return best; };
    const fresh = () => ({ n: 0, sum: 0, v: 0, w: 0, kids: new Map() });
    let base = null; while (T4.fix ? rounds < T4.fix : rounds < T4.most && (rounds < 20 || performance.now() < until)) {
      if (!T4.fix && rounds > 200 && rounds % 64 === 0 && settled(root.kids, rounds, until - ms, until)) break;
      if (rounds % T4.again === 0) base = world(sample(), game); const w = copy(base); rounds += 1; const path = []; const at = pick(root, root.kids, 0); let node = root.kids[at]; let open = !node; if (open) { node = fresh(); root.kids[at] = node; } path.push([root, node, seat]); let end = begin(w, seat, tries[at], size) ? seat : -1;
      for (let depth = 0; depth < 60 && end < 0 && !open; depth++) {
        const p = w.turn; const list = choices(w, p); if (list.length === 1) { if (step(w, list[0])) end = p; continue; }
        const keys = list.map(keyOf); const i = pick(node, keys.map((k) => node.kids.get(k)), 0); let kid = node.kids.get(keys[i]); open = !kid; if (open) { kid = fresh(); node.kids.set(keys[i], kid); } path.push([node, kid, p]); if (step(w, list[i])) end = p; node = kid;
      }
      const v = gain(end >= 0 ? score(w, end) : T4.wise ? finishWise(w, dice) : finish(w, dice)); for (const [up, kid, p] of path) { const g = p === w.herr ? v : 1 - v; up.n += 1; up.sum += g; kid.v += 1; kid.w += g; }
    }
    const lot = Math.max(...root.kids.map((k) => k?.v || 0)); let best = 0; let high = -1; root.kids.forEach((k, i) => { if (k && k.v >= T4.share * lot && k.w / k.v > high) { high = k.w / k.v; best = i; } }); return tries[best].x;
  }
  const BASE = { flat: 1, reach: 0.3, root: 0.8, share: 0.3, shy: 0.05, wise: 1, again: 3, most: 30000, fix: 0, ...tune }; const T4 = { ...BASE };   // Neugier, Abzug für nie Probiertes, gelernte Spielweise statt Faustregeln, Durchgänge je Verteilung, Höchstzahl, feste Zahl statt der Uhr (Tests)

  function search(state, seat, game, sample, rng, time, pro = null) {
    const hand = state.hands[seat]; const all = candidates(state, seat, game, 14); if (all[0]?.v === 1e6) return all[0].x;
    const tries = all.map((k) => ({ ...k, sum: 0, plus: k.v * 0.004 }));   // plus: Sind zwei Züge gleich gut, dann der, der weniger Gutes kostet
    if (state.top) tries.push({ x: null, sum: 0, plus: 0 }); if (tries.length === 1) return tries[0].x; if (pro) { Object.assign(T4, BASE, pro); if (!T4.flat) return tree(state, seat, game, sample, rng, pro.ms || time, tries); }
    let live = tries; const end = performance.now() + time; const sign = seat === state.herr ? 1 : -1; let rounds = 0; let cut = 10;
    for (; rounds < (time > TIME ? 20000 : 1200) && (rounds < 10 || performance.now() < end); rounds++) {
      const base = world(sample(), game); const seed = Math.floor(rng() * 2 ** 31);
      for (const t of live) {
        const w = copy(base); let over = false;
        if (t.x) { const { x } = t; w.c[seat] = t.c; w.P[seat] = t.P; w.left[seat] = hand.length - x.n; w.zuege[seat] += 1; w.top = { g: x.g, m: x.m, a: x.a, r: x.r, n: x.n, b: x.b, seat }; if (x.b && (x.b >= 1e9 || x.n >= w.ab) && w.haus.bomben !== 'aus') w.mal *= 2; if (x.b >= 1e9) w.top = null; else w.turn = (seat + 1) % w.n; over = !w.left[seat]; } else step(w, null);
        const v = over ? score(w, seat) : (pro && T4.wise ? finishWise : finish)(w, kit.makeRng(seed)); t.sum += sign * Math.sign(v) * (1 + 0.6 * Math.log2(Math.abs(v) || 1)) + t.plus;   // gewinnen geht vor, Verdopplungen zählen gedämpft
      }
      if (rounds + 1 >= cut && live.length > 2) { live = live.slice().sort((y, z) => z.sum - y.sum).slice(0, Math.max(2, Math.ceil(live.length * 0.55))); cut *= 2; }
    }
    return live.reduce((y, z) => (z.sum > y.sum ? z : y)).x;
  }

  /** Stufe 1: das Niedrigste, was geht. Zweien und Bomben spielt sie, sobald sie kann. */
  function simple(state, seat, game, rng) {
    const R = state.regel; const { c, w } = game.tally(R, state.hands[seat]); const list = game.moves(R, c, w, state.top); if (state.top) { if (rng() < 0.12) return null; const plain = list.filter((x) => !x.b); return (plain.length ? plain : rng() < 0.5 ? list : [null]).reduce((x, y) => (!x || !y || x.r <= y.r ? x : y)); }
    const low = Math.min(...list.map((x) => x.r)); const some = list.filter((x) => x.r === low && !x.b); return some.length ? (rng() < 0.55 ? some.reduce((x, y) => (y.n > x.n ? y : x)) : rng.pick(some)) : list[0];
  }
  /** Stufe 2: die Faustregeln, ohne in andere Hände zu sehen. */
  function steady(state, seat, game) {
    const R = state.regel; const w = world(state, game); const x = habit(w, seat, null); if (!x) return null; const all = candidates(state, seat, game, 99); if (all[0].v === 1e6) return all[0].x;
    const fit = all.filter((y) => y.x.g === x.g && y.x.m === x.m && y.x.a === x.a && !y.x.b === !x.b && y.x.r === x.r); if (fit.length) return fit.reduce((y, z) => (z.x.wild < y.x.wild ? z : y)).x;
    return state.top ? (R.weich.length && all[0].v > -4 ? all[0].x : null) : all[0].x;
  }

  /* ------------------------------------------------------------ Ansagen */
  /** Blattwert nach Faustregel: Joker, Zweien, Asse und Bomben. */
  function strength(state, seat, game) {
    const { c, w } = game.tally(state.regel, state.hands[seat]); const k = state.regel.decks; const two = c[TWO]; let v = c[14] * 4 + c[13] * 3 + (c[13] === k && c[14] === k ? 1 : 0) + two * 2 + c[11] * 0.8 + w * 2.5; for (let i = 0; i < TWO; i++) if (c[i] > 3) v += 5; return v / k;
  }
  /** Wie oft gewinnt seat als Gutsherr (herr) oder dagegen? Und mit welchem Schnitt? */
  function chance(state, seat, game, sample, rng, herr, time) {
    let won = 0; let n = 0; let sum = 0; const end = performance.now() + time; const early = state.herr === null;
    for (; n < 600 && (n < 20 || performance.now() < end); n++) { const s = sample(); const hands = s.hands.slice(); if (early) hands[herr] = [...hands[herr], ...s.zusatz]; const w = world(s, game, hands, herr); w.top = null; w.turn = herr; const v = finish(w, kit.makeRng(Math.floor(rng() * 2 ** 31))) * (seat === herr ? 1 : -1); sum += v; if (v > 0) won += 1; }
    return { p: won / n, mean: sum / n };
  }
  function announce(state, seat, level, legal, game, sample, rng, time) {
    const can = new Set(legal.map((a) => a.id)); const { phase, hoch, haus } = state;
    const p = level > 2 ? chance(state, seat, game, sample, rng, state.herr ?? seat, time * 0.8).p : null; const v = p === null && phase !== 'doppeln' ? strength(state, seat, game) + (level === 1 ? (rng() - 0.5) * 6 : 0) : 0;
    if (phase === 'bieten') {
      if (haus.bieten === 'rauben') { const yes = p === null ? v >= (hoch ? 8.5 : 6.5) : p > (hoch ? 0.54 : 0.45); return can.has('passen') && !yes ? 'passen' : hoch ? 'rauben' : 'rufen'; }
      const want = p === null ? (v >= 9 ? 3 : v >= 7.5 ? 2 : v >= 6 ? 1 : 0) : p > 0.52 ? 3 : p > 0.48 ? 2 : p > 0.44 ? 1 : 0; const id = [3, 2, 1].map((k) => `bieten:${k}`).find((x) => can.has(x) && +x[7] <= want);
      return id || (can.has('passen') ? 'passen' : legal[0].id);
    }
    if (phase === 'doppeln') { if (p !== null) return p > 0.8 && can.has('doppeln:4') ? 'doppeln:4' : p > 0.6 ? 'doppeln:2' : 'doppeln:1'; const x = strength(state, seat, game) + (level === 1 ? (rng() - 0.5) * 8 : 0); return x > (seat === state.herr ? 13 : 9) ? 'doppeln:2' : 'doppeln:1'; }
    return (p === null ? v > 17 : p > (phase === 'offen' ? 0.88 : 0.93)) ? 'offen' : 'verdeckt';
  }

  /* --------------------------------------------------------- Auswählen */
  let last = { key: '', goal: null };
  return {
    /* Was sie gerade vorhat: { move, cards }. Der Tipp-Knopf begründet damit jede einzelne Karte. */
    goal: () => last.goal,
    top: 4,
    choose({ seat, level = 2, legal, sample, game, rng, ms = 400, options }) {
      const state = sample(); if (state.phase !== 'spiel') return announce(state, seat, level, legal, game, sample, rng, level > 3 ? ms : TIME);
      const hand = state.hands[seat]; const { pick, regel: R, top } = state; const key = `${level}|${seat}|${hand.join()}|${top ? `${top.seat}${top.cards.join()}` : ''}|${state.weg.length}|${R.weich.join()}`;
      if (last.key !== key) { const x = level === 1 ? simple(state, seat, game, rng) : level === 2 ? steady(state, seat, game) : search(state, seat, game, sample, rng, level > 3 ? options?.probe?.[level]?.ms || ms : TIME, level > 3 ? options?.probe?.[level] || {} : null); const cards = x ? game.pickCards(R, hand, x) : []; last = { key, goal: { move: x, cards } }; }
      const { cards, move } = last.goal; if (!move) return top ? 'passen' : 'vorschlag';
      const spare = pick.find((c) => !cards.includes(c)); if (spare) return `wahl:${spare}`; const more = cards.find((c) => !pick.includes(c)); if (more) return `wahl:${more}`;
      const ways = game.match(R, pick, top); const i = ways.findIndex((x) => game.kindOf(x) === game.kindOf(move)); return i > 0 ? `legen:${game.kindOf(move)}` : 'legen';
    },
  };
};
