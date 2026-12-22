/*
 * KI für Siebzehn und Vier. Lizenz: AGPL-3.0-only.
 *
 * Stufe 1  spielt nach Gefühl: Sie hört mal bei 13, mal erst bei 18 auf und setzt, wie es gerade kommt.
 * Stufe 2  hat feste Schwellen: Spieler hören ab 15 auf, die Bank ab 17.
 * Stufe 3  rechnet mit allen Karten, die sie nicht sieht: Wie wahrscheinlich ist überkaufen, wie
 *          wahrscheinlich gewinnt meine Summe? Als Bank wägt sie alle Einsätze gegeneinander ab.
 */
export default (kit) => {
  const VALUES = [11, 10, 9, 8, 7, 4, 3, 2];
  const GOAL = 21; const BUST = 22; const FIRE = 23;
  const BANK_STOP = 17;                                             // so spielt eine vernünftige Bank
  // Wie wahrscheinlich hört ein Gegner bei dieser Summe auf? (geschätzt, für die Bank)
  const STOPS = { 13: 0.12, 14: 0.35, 15: 0.65, 16: 0.8, 17: 0.92, 18: 0.98, 19: 1, 20: 1 };
  const stops = (t) => (t < 13 ? 0.04 : STOPS[t] || 0);

  const worth = (card) => kit.eyes(card) || Number(kit.rank(card));
  const total = (hand) => kit.sum(hand, worth);

  /** Wie viele Karten jedes Werts kennt seat nicht? */
  function count(state, seat) {
    const left = VALUES.map(() => 4);
    state.hands.forEach((h, i) => { if (i === seat || state.open[i]) for (const c of h) left[VALUES.indexOf(worth(c))] -= 1; });
    return left;
  }
  const size = (left) => kit.sum(left);

  /** Ruft fn(wert, wahrscheinlichkeit) für jede mögliche nächste Karte auf, die dabei aus left fehlt. */
  function each(left, fn) {
    const n = size(left);
    for (let i = 0; i < VALUES.length; i++) {
      if (!left[i]) continue;
      const p = left[i] / n;
      left[i] -= 1; fn(VALUES[i], p); left[i] += 1;
    }
  }

  /** Womit endet die Bank? Liste der Wahrscheinlichkeiten für 0 bis 21, überkauft (22) und Feuer (23). */
  function bankEnds(left) {
    const ends = new Array(24).fill(0);
    const go = (sum, cards, p) => {
      if (cards > 1 && cards === 2 && sum === BUST) { ends[FIRE] += p; return; }
      if (sum > GOAL) { ends[BUST] += p; return; }
      if (cards > 1 && sum >= BANK_STOP) { ends[sum] += p; return; }
      each(left, (v, q) => go(sum + v, cards + 1, p * q));
    };
    go(0, 0, 1);
    return ends;
  }
  /** Erwarteter Gewinn je gesetzter Münze, wenn ich mit sum stehen bleibe. */
  function standing(ends, sum) { let win = ends[BUST]; for (let t = 0; t < sum; t++) win += ends[t]; return 2 * win - 1; }
  function drawing(left, ends, sum) {
    let ev = 0;
    each(left, (v, p) => { ev += p * best(left, ends, sum + v); });
    return ev;
  }
  function best(left, ends, sum) {
    if (sum > GOAL) return -1;
    if (sum === GOAL) return standing(ends, sum);
    const stay = standing(ends, sum);
    return sum >= 19 ? stay : Math.max(stay, drawing(left, ends, sum));
  }

  /** Was ist die erste Karte wert? first = null heißt: blind gesetzt. */
  function opening(left, first, feuer) {
    let ev = 0;
    if (first === null) { each(left, (v, p) => { ev += p * opening(left, v, feuer); }); return ev; }
    const ends = bankEnds(left);
    each(left, (v, p) => { ev += p * (first + v === BUST ? feuer : best(left, ends, first + v)); });
    return ev;
  }

  /** Verteilung der Summe eines Gegners, der mit so vielen verdeckten Karten stehen geblieben ist. */
  function standers(left, cards) {
    const odds = new Array(GOAL).fill(0); let all = 0;
    const go = (sum, k, p) => {
      if (sum >= GOAL || p < 1e-9) return;
      if (k === cards) { odds[sum] += p * stops(sum); all += p * stops(sum); return; }
      each(left, (v, q) => go(sum + v, k + 1, p * q * (k > 1 ? 1 - stops(sum) : 1)));
    };
    go(0, 0, 1);
    return all ? odds.map((x) => x / all) : null;
  }

  /** Die Bank: Was bringt jede eigene Summe gegen alle, die noch im Spiel sind? */
  function bankPlan(state, seat, left) {
    const gain = new Array(BUST + 1).fill(0); const known = {};
    state.hands.forEach((h, i) => {
      if (i === seat || !['steht', 'ein'].includes(state.status[i])) return;
      const bet = state.stakes[i];
      const odds = state.open[i] ? null : (known[h.length] ||= standers(left, h.length) || new Array(GOAL).fill(1 / GOAL));
      for (let sum = 0; sum <= BUST; sum++) {
        const lose = sum === BUST ? 1 : odds ? kit.sum(odds.slice(sum + 1)) : sum < GOAL ? 1 : 0;
        gain[sum] += bet * (1 - 2 * lose);
      }
    });
    const value = (sum) => (sum >= BUST ? gain[BUST] : sum === GOAL ? gain[GOAL] : Math.max(gain[sum], draw(sum)));
    const draw = (sum) => { let ev = 0; each(left, (v, p) => { ev += p * value(sum + v); }); return ev; };
    return (sum) => draw(sum) > gain[sum];
  }

  return {
    choose({ legal, seat, level, rng, sample }) {
      const state = sample();                                       // Offenes stimmt, Verdecktes ist gewürfelt und wird hier nicht benutzt
      const hand = state.hands[seat]; const sum = total(hand);
      const bank = state.phase === 'bank';

      /* Einsatz */
      if (state.phase === 'setzen') {
        const bets = legal.map((a) => a.id); const top = bets.length - 1; const pick = (i) => bets[Math.max(0, Math.min(top, i))];
        if (level === 1) return rng.pick(bets);
        if (level === 2) return pick((hand.length && sum >= 10 ? 2 : 1) + (rng() < 0.2 ? (rng() < 0.5 ? 1 : -1) : 0));
        const left = count(state, seat);
        const ev = opening(left, hand.length ? sum : null, state.feuer);
        const mood = rng();                                         // nicht jedes Mal gleich, sonst liest man die erste Karte ab
        if (ev > 0.1) return pick(mood < 0.8 ? top : top - 1);
        if (ev > 0) return pick(mood < 0.6 ? top - 1 : mood < 0.8 ? top : 1);
        return pick(mood < 0.85 ? 0 : 1);
      }

      /* Karte oder genug */
      if (sum <= 10) return 'karte';
      if (level === 1) return sum < 13 + rng.int(6) ? 'karte' : 'genug';
      if (level === 2) return sum < (bank ? 17 : 15) ? 'karte' : 'genug';
      const left = count(state, seat);
      if (bank) return bankPlan(state, seat, left)(sum) ? 'karte' : 'genug';
      const ends = bankEnds(left);
      return drawing(left, ends, sum) > standing(ends, sum) ? 'karte' : 'genug';
    },
  };
};
