/*
 * KI für Bauernskat. Verteilt die verdeckten Karten zufällig, rechnet jede
 * Verteilung einige Stiche voraus (Alpha-Beta) und nimmt den Zug mit dem
 * besten Durchschnitt.
 */
export default (kit) => {
  const { suit, rank, eyes } = kit;
  const ORDER = { 7: 0, 8: 1, 9: 2, Q: 3, K: 4, T: 5, A: 6 };
  const JACKS = { D: 0, H: 1, S: 2, C: 3 };
  const SUIT_INDEX = { C: 0, S: 1, H: 2, D: 3 };

  /** Karte → [Farbgruppe, Stärke, Augen]; Gruppe 4 = Trumpf. */
  function encode(card, trump) {
    const j = rank(card) === 'J';
    const isTrump = j || suit(card) === trump;
    return { id: card, group: isTrump ? 4 : SUIT_INDEX[suit(card)], power: j ? 20 + JACKS[suit(card)] : ORDER[rank(card)], eyes: eyes(card) };
  }

  /** Vorausrechnung. Wert = Augen von me minus Augen des Gegners. */
  function solve(state, me, depth) {
    const top = [[], []];
    const under = [[], []];
    for (const s of [0, 1]) {
      state.slots[s].forEach((slot, i) => {
        top[s][i] = slot.top ? encode(slot.top, state.trump) : null;
        under[s][i] = slot.under ? encode(slot.under, state.trump) : null;
      });
    }
    const lead = state.trick.length ? encode(state.trick[0].card, state.trump) : null;

    const estimate = () => {
      let v = 0;
      for (const s of [0, 1]) {
        const sign = s === me ? 1 : -1;
        for (let i = 0; i < 8; i++) {
          for (const c of [top[s][i], under[s][i]]) if (c) v += sign * (c.group === 4 ? 3.2 + c.power * 0.18 : c.power === 6 ? 6 : c.power === 5 ? 1.5 : -0.3);
        }
      }
      return v;
    };

    const moves = (s, lead_) => {
      const all = [];
      const must = [];
      for (let i = 0; i < 8; i++) {
        const c = top[s][i];
        if (!c) continue;
        all.push(i);
        if (lead_ && c.group === lead_.group) must.push(i);
      }
      return must.length ? must : all;
    };

    function search(s, lead_, leadSeat, depthLeft, alpha, beta) {
      const list = moves(s, lead_);
      if (!list.length) return 0;
      if (depthLeft <= 0 && !lead_) return estimate();
      const max = s === me;
      let best = max ? -1e9 : 1e9;
      for (const i of list) {
        const c = top[s][i];
        const u = under[s][i];
        top[s][i] = null;
        let v;
        if (!lead_) {
          // Aufdecken passiert erst nach dem Stich, die Karte ist also noch gesperrt.
          v = search(1 - s, c, s, depthLeft - 1, alpha, beta);
          top[s][i] = c;
        } else {
          const beats = c.group === lead_.group ? c.power > lead_.power : c.group === 4;
          const winner = beats ? s : leadSeat;
          const gain = (c.eyes + lead_.eyes) * (winner === me ? 1 : -1);
          const opened = reveal();
          v = gain + search(winner, null, winner, depthLeft - 1, alpha - gain, beta - gain);
          hideAgain(opened);
          top[s][i] = c;
        }
        under[s][i] = u;
        if (max) { if (v > best) best = v; if (v > alpha) alpha = v; } else { if (v < best) best = v; if (v < beta) beta = v; }
        if (alpha >= beta) break;
      }
      return best;
    }
    function reveal() {
      const opened = [];
      for (const s of [0, 1]) for (let i = 0; i < 8; i++) if (!top[s][i] && under[s][i]) { top[s][i] = under[s][i]; under[s][i] = null; opened.push([s, i]); }
      return opened;
    }
    function hideAgain(opened) { for (const [s, i] of opened) { under[s][i] = top[s][i]; top[s][i] = null; } }

    const scores = new Map();
    for (const i of moves(me, lead)) {
      const c = top[me][i];
      const u = under[me][i];
      top[me][i] = null;
      let v;
      if (!lead) v = search(1 - me, c, me, depth - 1, -1e9, 1e9);
      else {
        const beats = c.group === lead.group ? c.power > lead.power : c.group === 4;
        const winner = beats ? me : 1 - me;
        const opened = reveal();
        v = (c.eyes + lead.eyes) * (winner === me ? 1 : -1) + search(winner, null, winner, depth - 1, -1e9, 1e9);
        hideAgain(opened);
      }
      top[me][i] = c;
      under[me][i] = u;
      scores.set(c.id, v);
    }
    return scores;
  }

  /** Grobe Güte der bekannten Karten für einen Trumpf. */
  function handValue(cards, trump) {
    let v = 0;
    for (const c of cards) {
      const e = encode(c, trump);
      if (e.group === 4) v += e.power >= 20 ? 3.4 + (e.power - 20) * 0.5 : 2 + (e.power === 6 ? 1 : e.power === 5 ? 0.7 : 0);
      else v += e.power === 6 ? 2 : e.power === 5 ? 0.8 : 0;
    }
    return trump === 'G' ? v * 1.02 - 1.2 : v;
  }

  const open = (view, seat) => view.zones.find((z) => z.id === `grid${seat}`).cards.filter((c) => c.face).map((c) => c.id);

  return {
    choose({ view, legal, seat, level, rng, sample }) {
      const mine = open(view, seat);
      if (view.phase === 'trump') {
        if (level === 1 && rng() < 0.4) return rng.pick(legal.slice(0, 4)).id;
        let best = legal[0];
        let bestValue = -1e9;
        for (const a of legal) {
          const v = handValue(mine, a.id.slice(6)) + rng() * (level === 1 ? 2 : 0.2);
          if (v > bestValue) { best = a; bestValue = v; }
        }
        return best.id;
      }
      if (view.phase === 'kontra' || view.phase === 're') {
        const trump = view.facts[0].icon;
        const edge = handValue(mine, trump) - handValue(open(view, 1 - seat), trump);
        const limit = view.phase === 'kontra' ? 3 : 4;
        return edge > limit + (level === 1 ? 2 : 0) ? legal[0].id : 'weiter';
      }
      if (level === 1 && rng() < 0.25) return rng.pick(legal).id;

      const hidden = view.zones.filter((z) => z.kind === 'grid').flatMap((z) => z.cards).filter((c) => !c.face).length;
      const total = view.seats[0].cards + view.seats[1].cards;
      const samples = hidden === 0 ? 1 : level === 1 ? 2 : level === 2 ? 8 : 40;
      const depth = hidden === 0 && total <= 12 ? 30 : level === 1 ? 2 : level === 2 ? 4 : 6;
      const until = Date.now() + (level === 3 ? 420 : 160);
      const sums = new Map(legal.map((a) => [a.card, 0]));
      for (let n = 0; n < samples; n++) {
        for (const [card, v] of solve(sample(), seat, depth)) sums.set(card, sums.get(card) + v);
        if (Date.now() > until) break;
      }
      let best = legal[0];
      for (const a of legal) if (sums.get(a.card) > sums.get(best.card)) best = a;
      return best.id;
    },
  };
};
