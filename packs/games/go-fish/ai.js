/*
 * KI für Go Fish. Lizenz: AGPL-3.0-only.
 *
 *   1  fragt drauflos und erinnert sich nur manchmal an die letzten zwei Fragen
 *   2  merkt sich die letzten Fragen, holt zuerst, was sie sicher weiß, und bleibt bei dem, wovon sie am meisten hat
 *   3  vergisst nichts. Sie denkt sich viele Verteilungen aus, die zu allen Fragen und Antworten passen, zählt nach, wer
 *      wie oft was hat, und verrät möglichst spät, was sie selbst sammelt.
 *
 * Aus sample() liest sie nur das eigene Blatt und das, was alle wissen (state.wer, state.min, state.wann, Kartenzahlen).
 * Eine Frage besteht aus mehreren Schritten. Damit sie zusammenpassen, hängt der Zufall nur am Spielstand.
 */
export default (kit, tune) => {
  const W = { deals: 40, fresh: 5, again: 0.35, quiet: 0.35, step: [0, 0.12, 0.3, 0.6, 1.3], ...tune };
  const { rank } = kit;

  /** Alle Fragen, die gerade möglich sind: Person, Wert und vielleicht eine bestimmte Karte. */
  function questions(state, seat, game) {
    const people = state.hands.map((_, i) => i).filter((i) => i !== seat && state.hands[i].length); const out = [];
    for (const r of game.ranksOf(state.hands[seat])) for (const to of people) if (state.regeln.frage === 'karte') for (const card of game.lack(state, seat, r)) out.push({ to, r, card }); else out.push({ to, r, card: null });
    return out;
  }
  /** So viel ist es wert, zu have Karten noch k zu bekommen. */
  const gain = (state, have, k) => (state.regeln.satz === 2 ? 1 : W.step[Math.min(4, have + k)] - W.step[have]);

  function plan3(state, seat, game, dice, sample) {
    const list = questions(state, seat, game); const n = state.hands.length; const hits = list.map(() => 0); const worth = list.map(() => 0); const risk = Object.fromEntries(game.ranksOf(state.hands[seat]).map((r) => [r, 0]));
    for (let d = 0; d < W.deals; d++) {
      const x = d ? sample() : state; const has = x.hands.map((h) => { const c = {}; for (const card of h) c[rank(card)] = (c[rank(card)] || 0) + 1; return c; });
      list.forEach((q, i) => { const k = q.card ? (x.hands[q.to].includes(q.card) ? 1 : 0) : has[q.to][q.r] || 0; if (k) { hits[i]++; worth[i] += gain(state, has[seat][q.r], state.regeln.frage === 'alle' ? k : 1); } }); for (const r in risk) for (let i = 0; i < n; i++) if (i !== seat && has[i][r]) { risk[r] += 1 / W.deals; break; }
    }
    let best = null; list.forEach((q, i) => {
      const p = hits[i] / W.deals; const have = game.count(state.hands[seat], q.r); const told = state.min[seat][q.r] > 0;      // schon verraten: Dann kostet noch eine Frage nichts mehr
      const value = worth[i] / W.deals + (state.regeln.weiter ? p * W.again : 0) - (told ? 0 : (1 - p) * W.quiet * risk[q.r] * W.step[have] * 2) + dice() * 0.03; if (!best || value > best.value) best = { ...q, value };
    }); return best;
  }

  /** Stufe 1 und 2: ein Gedächtnis mit Lücken. */
  function plan12(state, seat, game, dice, level) {
    const fresh = level === 1 ? 2 : W.fresh; const recalls = (i, r) => state.fragen - state.wann[i][r] < fresh && (level === 2 || dice() < 0.5); let best = null; const total = kit.sum(state.hands, (h) => h.length) - state.hands[seat].length + state.stock.length;
    for (const q of questions(state, seat, game)) {
      const have = game.count(state.hands[seat], q.r); let p = Math.min(0.9, (4 - have) * state.hands[q.to].length / Math.max(1, total)); if (recalls(q.to, q.r)) p = state.min[q.to][q.r] > 0 ? (q.card && !(game.mask(state, seat, q.card) & (1 << q.to)) ? 0 : 0.95) : p * 0.15;
      const value = level === 1 ? p * 0.6 + dice() : p * (gain(state, have, 1) + 0.4) + dice() * 0.12; if (!best || value > best.value) best = { ...q, value };
    } return best;
  }

  let last = { key: '', plan: null };      // der Plan für alle Schritte einer Frage, nur um nicht mehrmals dasselbe zu rechnen
  return {
    choose({ legal, seat, level, rng, game, sample }) {
      if (legal[0].id.startsWith('angel:')) return legal[rng.int(legal.length)].id;
      const state = sample(); const hand = state.hands[seat].slice().sort(); const key = [hand.join(''), seat, level, state.fragen, JSON.stringify(state.min[seat]), state.stock.length].join('|'); const dice = kit.makeRng(key); const has = (id) => legal.some((a) => a.id === id);
      if (last.key !== key) last = { key, plan: level === 3 ? plan3(state, seat, game, dice, sample) : plan12(state, seat, game, dice, level) }; const { plan } = last;
      if (state.wen !== plan.to) { const id = state.wen === null ? `wen:${plan.to}` : 'zurueck'; if (has(id)) return id; } if (state.wert !== plan.r) return has(`wert:${plan.r}`) ? `wert:${plan.r}` : `karte:${hand.find((c) => rank(c) === plan.r)}`;
      return plan.card && has(`farbe:${plan.card[0]}`) ? `farbe:${plan.card[0]}` : legal[0].id;
    },
  };
};
