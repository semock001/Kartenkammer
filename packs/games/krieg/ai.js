/*
 * KI für Krieg. Lizenz: AGPL-3.0-only.
 *
 * Beim gewöhnlichen Krieg gibt es nichts zu entscheiden, da deckt sie nur auf. Mit zwei oder drei Karten auf der Hand:
 *   1  legt irgendetwas, auch im Stechen
 *   2  spart für das Stechen und legt dort die höchste Karte
 *   3  merkt sich, welche Karten wo gelandet sind, schätzt, was drüben auf der Hand steckt, und legt die Karte, für die
 *      der Augenblick am günstigsten ist: hohe, wenn viel auf dem Tisch liegt, niedrige, wenn drüben Hohes droht.
 *   4  Profi: spielt jede Karte in vielen gedachten Verteilungen bis zum Schluss durch. Ohne Karten auf der Hand hilft auch das
 *      nicht, dann entscheidet allein das Glück.
 * Aus sample() liest sie nur, was dieser Sitz wissen kann: den eigenen Stapel und ausgedachte Karten auf der anderen Seite.
 */
export default (kit, tune) => {
  const W = { deals: 40, keep: 4.5, war: 0.3, welten: 1500, zeit: 260, ...tune };
  const edge = (game, state, card, list) => (list.length ? kit.sum(list, (c) => Math.sign(game.compare(state, card, c))) / list.length : 0);

  /** Spielt die Partie zu Ende. h: Stapel beider Seiten, b: Beutehaufen, first: meine erste Karte. Beide werfen Niedriges ab und stechen hoch. Liefert 1, 0,5 oder 0. */
  function finish(R, cmp, value, h, b, table, depth, count, war, first, seat, rng) {
    const mix = (l) => { for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const x = l[i]; l[i] = l[j]; l[j] = x; } return l; }; const size = (i) => h[i].length + b[i].length; const restock = (i, need) => { if (h[i].length < need && b[i].length) { h[i].push(...mix(b[i])); b[i] = []; } };
    const pick = (i, high) => { if (i === seat && first !== null) { const c = first; first = null; return h[i].splice(h[i].indexOf(c), 1)[0]; } let k = 0; const n = Math.min(R.hand, h[i].length); for (let j = 1; j < n; j++) if (high ? value[h[i][j]] > value[h[i][k]] : value[h[i][j]] < value[h[i][k]]) k = j; return h[i].splice(k, 1)[0]; };
    const over = (w) => (w === null ? 0.5 : w === seat ? 1 : 0); const covered = (d) => ({ farbe: 1, mehr: d })[R.krieg] ?? R.krieg;
    for (let t = 0; t < 400; t++) {
      let up;
      if (war) {
        const n = covered(depth); up = [0, 1].map((i) => { const c = pick(i, true); const from = Math.max(0, Math.min(R.hand - 1, h[i].length - Math.min(n, h[i].length))); table[i].push(...h[i].splice(from, n)); return c; });
      } else { for (const i of [0, 1]) restock(i, R.hand); if (!h[0].length || !h[1].length) return over(!h[0].length && !h[1].length ? null : h[0].length ? 0 : 1); up = [0, 1].map((i) => pick(i, depth > 0)); count += 1; }
      const d = cmp[up[0]][up[1]];
      if (!d) { table[0].push(up[0]); table[1].push(up[1]); depth += 1; const n = covered(depth); for (const i of [0, 1]) restock(i, n + 1); const [x, y] = [h[0].length, h[1].length]; if (!x || !y) return over(!x && !y ? null : x ? 0 : 1); if (R.rest === 'verliert' && (x < n + 1 || y < n + 1) && x !== y) return over(x > y ? 0 : 1); war = n > 0; continue; }
      let w = d > 0 ? 0 : 1; if (war && R.retter && table[1 - w].some((c) => value[c] === R.retterWert)) w = 1 - w; const won = mix([...table[0], ...table[1], ...up]); if (R.beute === 'haufen') b[w].push(...won); else h[w].push(...won); table = [[], []]; depth = 0; war = false;
      if (!size(1 - w)) return over(w); if (count >= R.schluss && size(0) !== size(1)) return over(size(0) > size(1) ? 0 : 1);
    }
    return size(0) === size(1) ? 0.5 : over(size(0) > size(1) ? 0 : 1);
  }
  /** Profi: jede Karte in denselben Verteilungen und mit demselben weiteren Glück. */
  function master({ legal, seat, rng, game, sample, ms }, cards) {
    const until = performance.now() + Math.min(W.zeit, ms * 0.8); const state = sample(); const all = [...state.hands.flat(), ...state.beute.flat(), ...state.tisch.flat().map((x) => x.card)]; const num = new Map(all.map((c, i) => [c, i])); const cmp = all.map((a) => all.map((b) => Math.sign(game.compare(state, a, b)))); const value = cmp.map((row) => kit.sum(row, (x) => x)); const saviour = all.findIndex((c) => c[0] !== 'X' && kit.rank(c) === (state.regeln.blatt === 32 ? '7' : '6')); const R = { ...state.regeln, schluss: state.regeln.schluss || 300, retterWert: saviour >= 0 && state.regeln.retter ? value[saviour] : NaN };
    const got = cards.map(() => 0); const same = new Map(); const arms = cards.map((c, k) => { const v = value[num.get(c)]; if (!same.has(v)) same.set(v, k); return same.get(v); }); const list = [...new Set(arms)]; if (list.length < 2) return legal[0].id;   // gleich hohe Karten sind gleich gut
    for (let i = 0; i < W.welten && (i < 8 || performance.now() < until); i++) { const x = i ? sample() : state; const nums = (l) => l.map((c) => num.get(c)); for (let r = 0; r < 2; r++) { const salt = 1 + Math.floor(rng() * 2147483646); for (const k of list) { let y = salt; const dice = () => { y = (y * 48271) % 2147483647; return y / 2147483647; }; got[k] += finish(R, cmp, value, x.hands.map(nums), x.beute.map(nums), x.tisch.map((t) => t.map((z) => num.get(z.card))), x.tiefe, x.zaehler, x.phase === 'krieg', num.get(cards[k]), seat, dice); } } }
    return legal[list.reduce((a, b) => (got[b] > got[a] ? b : a))].id;
  }

  return {
    top: 4,
    choose({ legal, seat, level, rng, game, sample, ms = 1200 }) {
      if (!legal[0].id.startsWith('karte:')) return legal.some((a) => a.id === 'auf') ? 'auf' : legal[rng.int(legal.length)].id;
      if (level === 1) return rng.pick(legal).id;
      if (level === 4) return master({ legal, seat, rng, game, sample, ms }, legal.map((a) => a.card));
      const cards = legal.map((a) => a.card); const state = sample(); const foe = 1 - seat; const war = state.phase === 'krieg' || state.tiefe > 0; const all = [...state.hands.flat(), ...state.beute.flat()]; const worth = cards.map((c) => edge(game, state, c, all));
      if (level === 2) { let best = 0; worth.forEach((x, k) => { if (war ? x > worth[best] : x + rng() < worth[best] + rng()) best = k; }); return legal[best].id; }
      const now = cards.map(() => 0); for (let i = 0; i < W.deals; i++) { const x = i ? sample() : state; const theirs = game.held(x, foe); cards.forEach((c, k) => { now[k] += edge(game, state, c, theirs) / W.deals; }); }
      const stake = 1 + kit.sum(state.tisch, (t) => t.length) / 2 + (state.phase === 'krieg' ? 1 : 0);
      // Hohe Karten auf der Hand sind mehr wert als ausgespielte: Das nächste Stechen kommt bestimmt. Kurz vor Schluss gilt das nicht mehr.
      const left = state.regeln.schluss - state.zaehler; const keep = war ? W.war : left < 3 ? 0 : W.keep;
      let best = 0; const value = cards.map((_, k) => stake * now[k] - keep * worth[k] + rng() * 0.02); value.forEach((x, k) => { if (x > value[best]) best = k; }); return legal[best].id;
    },
  };
};
