/*
 * KI für Siebzehn und Vier. Lizenz: AGPL-3.0-only.
 *
 * Stufe 1  spielt nach Gefühl: Sie hört mal bei 13, mal erst bei 18 auf und setzt, wie es gerade kommt.
 * Stufe 2  hat feste Schwellen: Spieler hören ab 15 auf, die Bank ab 17.
 * Stufe 3  rechnet mit allen Karten, die sie nicht sieht: Wie wahrscheinlich ist überkaufen, wie
 *          wahrscheinlich gewinnt meine Summe? Als Bank wägt sie alle Einsätze gegeneinander ab.
 *
 * Alle Rechnungen kennen die Hausregeln: Kartenwerte, Ass 1 oder 11, Gleichstand, sofort gewinnende
 * Blätter und was sie bringen. Eine Hand ist dabei { sum, aces, n, sevens }.
 */
export default (kit) => {
  const GOAL = 21; const BUST = 22; const FIRE = 23; const TOP = 24;  // TOP: Die Bank hat drei Siebenen oder fünf Karten
  const BANK_STOP = 17;                                             // so spielt eine vernünftige Bank
  // Wie wahrscheinlich hört ein Gegner bei dieser Summe auf? (geschätzt, für die Bank)
  const STOPS = { 13: 0.12, 14: 0.35, 15: 0.65, 16: 0.8, 17: 0.92, 18: 0.98, 19: 1, 20: 1 };
  const stops = (t) => (t < 13 ? 0.04 : STOPS[t] || 0);

  return {
    choose({ legal, seat, level, rng, sample, game }) {
      const state = sample();                                       // Offenes stimmt, Verdecktes ist gewürfelt und wird hier nicht benutzt
      const { rules, worth, count } = game.tools; const R = rules(state); const big = R.karten.startsWith('52');
      const has = (id) => legal.some((a) => a.id === id);
      const hand = state.hands[seat]; const { sum, soft } = count(hand, R);
      const bank = state.phase === 'bank';

      /* ------------------------------------------------ Stufe 1 und 2 */
      if (state.phase === 'setzen' && level < 3) {
        const bets = legal.map((a) => a.id).filter((id) => id !== 'bankspiel'); const top = bets.length - 1; const pick = (i) => bets[Math.max(0, Math.min(top, i))];
        if (has('bankspiel') && rng() < (level === 1 ? 0.06 : sum === 11 ? 0.35 : 0)) return 'bankspiel';
        if (level === 1) return rng.pick(bets);
        return pick((hand.length && sum >= 10 ? 2 : 1) + (rng() < 0.2 ? (rng() < 0.5 ? 1 : -1) : 0));
      }
      if (state.phase !== 'setzen') {
        const more = (id) => (has(id) ? id : 'genug'); const five = R.fuenf && hand.length === 4;   // die fünfte Karte könnte gewinnen
        if (sum <= 10 && (level < 3 || !has('kaufen'))) return has('kaufen') && rng() < (level === 1 ? 0.2 : sum >= 8 ? 0.5 : 0.1) ? 'kaufen' : more('karte');
        if (level === 1) return sum < 13 + rng.int(6) ? more('karte') : 'genug';
        if (level === 2) return sum < (soft ? 18 : bank ? 17 : big ? 16 : 15) + (five && !bank ? 2 : 0) ? more('karte') : 'genug';
      }

      /* ------------------------------------------------ Stufe 3: rechnen */
      // Wie viele Karten jedes Werts kennt sie nicht? Werte absteigend, gleiche zusammengefasst.
      const deck = kit.buildDeck(state.deck); const VALUES = [...new Set(deck.map((c) => worth(c, R)))].sort((a, b) => b - a);
      const left = VALUES.map((v) => deck.filter((c) => worth(c, R) === v).length); const spot = (c) => VALUES.indexOf(worth(c, R));
      state.hands.forEach((h, i) => { if (i === seat || state.open[i]) for (const c of h) left[spot(c)] -= 1; });
      const tiny = big ? 3e-6 : 0;                                  // mit 52 Karten gibt es sehr viele seltene Wege, die lässt sie weg

      /** Ruft fn(wert, wahrscheinlichkeit) für jede mögliche nächste Karte auf, die dabei aus left fehlt. */
      function each(fn) {
        const n = kit.sum(left);
        for (let i = 0; i < VALUES.length; i++) {
          if (!left[i]) continue;
          const p = left[i] / n;
          left[i] -= 1; fn(VALUES[i], p); left[i] += 1;
        }
      }
      const EMPTY = { sum: 0, aces: 0, n: 0, sevens: true };
      const own = { sum, aces: soft ? 1 : 0, n: hand.length, sevens: hand.every((c) => kit.rank(c) === '7') };
      function add(h, v) {
        let s = h.sum + v; let aces = R.ass === 'einself' ? h.aces + (v === 11 ? 1 : 0) : 0;
        while (s > GOAL && aces) { s -= 10; aces -= 1; }
        return { sum: s, aces, n: h.n + 1, sevens: h.sevens && v === 7, fire: h.n === 1 && h.first === 11 && v === 11, first: h.n ? h.first : v };
      }
      const special = (h) => (h.sum <= GOAL && ((R.sieben && h.sevens && h.n === 3) || (R.fuenf && h.n >= 5)) ? (h.sevens && h.n === 3 && R.sieben) || R.fuenf : 0);   // was ein sofort gewinnendes Blatt bringt

      /** Womit endet die Bank? Wahrscheinlichkeiten für 0 bis 21, überkauft, Feuer und TOP. */
      function bankEnds() {
        const ends = new Array(25).fill(0);
        const go = (h, p) => {
          if (h.fire) { ends[FIRE] += p; return; }
          if (h.sum > GOAL) { ends[BUST] += p; return; }
          if (special(h)) { ends[TOP] += p; return; }
          if (h.n > 1 && h.sum >= BANK_STOP) { ends[h.sum] += p; return; }
          if (p < tiny) { ends[BUST] += p * 0.4; ends[18] += p * 0.6; return; }
          each((v, q) => go(add(h, v), p * q));
        };
        go(EMPTY, 1);
        return ends;
      }
      /** Erwarteter Gewinn je gesetzter Münze, wenn sie mit dieser Summe stehen bleibt. */
      function standing(ends, t) {
        let win = ends[BUST]; for (let k = 0; k < t; k++) win += ends[k];
        return 2 * win - 1 + (R.gleichstand === 'zurueck' ? ends[t] : 0) - (R.feuerbank ? (state.feuer - 1) * ends[FIRE] : 0);
      }
      function drawing(ends, h, p = 1) {
        let ev = 0;
        each((v, q) => { ev += q * best(ends, add(h, v), p * q); });
        return ev;
      }
      const fireworks = (alone) => (alone ? 1 : state.feuer);
      function best(ends, h, p, alone = false) {
        if (h.fire) return fireworks(alone);
        if (h.sum > GOAL) return -1;
        const top = special(h); if (top) return alone ? 1 : top;
        if (h.sum === GOAL) return R.einundzwanzig === 'bank' ? standing(ends, GOAL) : R.einundzwanzig === 'doppelt' && !alone ? 2 : 1;
        const stay = standing(ends, h.sum); const hard = !h.aces && !(R.fuenf && h.n === 4);
        if ((hard && h.sum >= 19) || p < tiny * 10) return stay;
        return Math.max(stay, drawing(ends, h, p));
      }

      /** Was ist die erste Karte wert? Ohne Karte heißt: blind gesetzt. */
      function opening(h, alone) {
        let ev = 0;
        if (!h.n) { each((v, p) => { ev += p * opening(add(h, v), alone); }); return ev; }
        const ends = bankEnds();
        each((v, p) => { ev += p * best(ends, add(h, v), p, alone); });
        return ev;
      }

      if (state.phase === 'setzen') {
        const bets = legal.map((a) => a.id).filter((id) => id !== 'bankspiel'); const top = bets.length - 1; const pick = (i) => bets[Math.max(0, Math.min(top, i))];
        const start = hand.length ? { ...own, first: worth(hand[0], R) } : EMPTY;
        const ev = opening(start, false);
        const mood = rng();                                         // nicht jedes Mal gleich, sonst liest man die erste Karte ab
        if (has('bankspiel') && opening(start, true) > 0.12 && mood < 0.6) return 'bankspiel';
        if (ev > 0.1) return pick(mood < 0.8 ? top : top - 1);
        if (ev > 0) return pick(mood < 0.6 ? top - 1 : mood < 0.8 ? top : 1);
        return pick(mood < 0.85 ? 0 : 1);
      }

      /** Verteilung der Summe eines Gegners, der mit so vielen verdeckten Karten stehen geblieben ist. */
      function standers(cards) {
        const odds = new Array(GOAL).fill(0); let all = 0;
        const go = (h, p) => {
          if (h.fire || h.sum >= GOAL || p < Math.max(1e-9, tiny)) return;
          if (h.n === cards) { odds[h.sum] += p * stops(h.sum); all += p * stops(h.sum); return; }
          each((v, q) => go(add(h, v), p * q * (h.n > 1 ? 1 - stops(h.sum) : 1)));
        };
        go(EMPTY, 1);
        return all ? odds.map((x) => x / all) : null;
      }

      /** Die Bank: Lohnt noch eine Karte gegen alle, die noch im Spiel sind? */
      function bankDraws() {
        const gain = new Array(BUST + 1).fill(0); const known = {}; let pot = 0;
        state.hands.forEach((h, i) => {
          if (i === seat || !['steht', 'ein'].includes(state.status[i])) return;
          const bet = state.stakes[i]; pot += bet;
          const odds = state.open[i] ? null : (known[h.length] ||= standers(h.length) || new Array(GOAL).fill(1 / GOAL));
          for (let s = 0; s <= BUST; s++) {
            const lose = s === BUST ? 1 : odds ? kit.sum(odds.slice(s + 1)) : s < GOAL ? 1 : 0;
            const tie = R.gleichstand !== 'zurueck' || s === BUST ? 0 : odds ? odds[s] || 0 : s === GOAL ? 1 : 0;
            gain[s] += bet * (1 - 2 * lose - tie);
          }
        });
        const value = (h, p) => (h.sum > GOAL ? gain[BUST] : special(h) ? pot : h.sum === GOAL || p < tiny ? gain[h.sum] : Math.max(gain[h.sum], draw(h, p)));
        const draw = (h, p = 1) => { let ev = 0; each((v, q) => { ev += q * value(add(h, v), p * q); }); return ev; };
        return draw(own) > gain[sum];
      }

      if (!has('karte')) return 'genug';
      if (bank) return bankDraws() ? 'karte' : 'genug';
      const ends = bankEnds(); const next = drawing(ends, own);
      if (sum > 10 && next <= standing(ends, sum)) return 'genug';
      return has('kaufen') && next > 0.03 ? 'kaufen' : 'karte';     // kaufen lohnt, wenn das Blatt im Schnitt gewinnt
    },
  };
};
