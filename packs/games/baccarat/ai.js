/*
 * KI für Baccarat. Lizenz: AGPL-3.0-only.
 *
 * Punto Banco und Mini-Baccarat: Jede Figur hat ein Temperament (state.style), das eine ganze Partie lang gleich bleibt.
 * Stufe 1  glaubt an ihr Glück: Gleichstand und Nebenwetten, Verdoppeln nach einem Verlust oder hohe Einsätze aus dem Bauch.
 * Stufe 2  sucht Muster im Verlauf und setzt mal mit, mal gegen die Serie. Das hilft nichts, kostet aber auch nicht viel.
 * Stufe 3  rechnet: Sie nimmt die Wette, die im Schnitt am wenigsten kostet, setzt klein und merkt sich, welche Karten
 *          schon weg sind. Ist der Schlitten halb leer, zählt sie die Chancen mit den übrigen Karten genau aus.
 *
 * Chemin de Fer: Stufe 1 zieht nach Gefühl, Stufe 2 nach der üblichen Tabelle, Stufe 3 rechnet als Bank aus, womit sie
 * gegen alle möglichen Blätter von Punto öfter gewinnt. Mit fünf mischt sie Ziehen und Bleiben so, dass die Bank nichts lernt.
 * Alles beruht auf offenen Karten. Verdecktes aus sample() ist gewürfelt und zählt hier nur als Menge.
 */
export default (kit) => {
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
  function stake({ state, legal, seat, level, game }) {
    const can = (id) => legal.some((a) => a.id === id); const chips = legal.filter((a) => a.id.startsWith('chip:')).map((a) => Number(a.id.slice(5)));
    const bets = state.bets[seat]; const placed = Object.keys(bets); const same = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((f) => a[f] === b[f]);
    const fields = [...new Set(game.view(state, seat).fields.rows.flat().map((f) => f.id))]; const want = plan({ state, seat, level, chips, fields, odds: game.odds });
    if (can('wieder') && same(want, state.last[seat])) return 'wieder';
    if (placed.some((f) => bets[f] > (want[f] || 0))) return 'fertig';   // Tipp für jemanden, der schon selbst gesetzt hat
    const next = Object.keys(want).find((f) => (bets[f] || 0) < want[f] && can(`auf:${f}`)); if (!next) return placed.length ? 'fertig' : 'aussetzen';
    const chip = chips.filter((c) => c <= want[next] - (bets[next] || 0)).at(-1) || chips[0];
    return state.chip[seat] === chip ? `auf:${next}` : `chip:${chip}`;
  }

  /* ---------------------------------------------------------------- */
  /* Chemin de Fer                                                      */
  /* ---------------------------------------------------------------- */
  function holdBank({ state, legal, seat, level, rng }) {
    const news = legal.filter((a) => a.id.startsWith('bank:')).map((a) => a.id); const rich = state.coins[seat] + state.pot;
    if (!news.length) { const limit = level === 1 ? 2 : level === 2 ? 0.35 : state.o.abgabe ? 0.2 : 0.45; return level === 1 ? (rng() < 0.8 ? 'halten' : 'abgeben') : state.pot > rich * limit ? 'abgeben' : 'halten'; }
    if (level === 1) return rng.pick(news);
    const most = rich * (level === 2 ? 0.12 : state.o.abgabe ? 0.06 : 0.2); return news.filter((id) => Number(id.slice(5)) <= most).at(-1) || news[0];
  }
  function against({ state, legal, seat, level, rng }) {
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
  function bankGain(state) {
    const b = kit.sum(state.banco, worth) % 10; const third = state.punto.length > 2 ? worth(state.punto[2]) : null; const { punto5 } = state.o;
    const pool = [...split(state.stock + state.burnt), ...state.punto.slice(0, 2)]; const n = count(pool); const size = pool.length; let gain = 0;
    const five = punto5 === 'zieht' ? 1 : DRAW_FIVE; const slip = punto5 === 'frei' ? 0.05 : 0;                                     // wer frei wählen darf, greift auch mal daneben
    for (let x = 0; x < 10; x++) for (let y = 0; y < 10; y++) {
      const p = (x + y) % 10; const ways = n[x] * (n[y] - (x === y ? 1 : 0)); if (p > 7 || ways <= 0) continue;
      const draws = p < 5 ? 1 - slip : p === 5 ? five : slip; const w = ways * (third === null ? 1 - draws : draws); if (!w) continue;
      n[x] -= 1; n[y] -= 1; const end = (p + (third || 0)) % 10; let drawn = 0;
      for (let e = 0; e < 10; e++) drawn += n[e] * Math.sign((b + e) % 10 - end);
      gain += w * (drawn / (size - 2) - Math.sign(b - end)); n[x] += 1; n[y] += 1;
    }
    return gain;
  }
  function playBank({ state, level, rng, game }) {
    const b = kit.sum(state.banco, worth) % 10; const third = state.punto.length > 2 ? worth(state.punto[2]) : null;
    if (level === 1) return b < 5 || rng() < (b === 5 ? 0.7 : 0.2) ? 'karte' : 'bleibt';
    return (level === 2 ? game.odds.bankDraws(b, third) : bankGain(state) > 0) ? 'karte' : 'bleibt';
  }

  return {
    choose({ legal, seat, level, rng, game, sample }) {
      if (legal.length === 1) return legal[0].id;
      const all = { state: sample(), legal, seat, level, rng, game };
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
