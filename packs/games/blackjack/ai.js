/*
 * KI für Blackjack. Lizenz: AGPL-3.0-only.
 *
 * Stufe 1  spielt nach Gefühl: hört mal bei 13, mal erst bei 18 auf, achtet nicht auf die Bank und setzt, wie es gerade kommt.
 * Stufe 2  kennt die Grundstrategie mit den üblichen Vereinfachungen: teilt nur Asse und Achten, verdoppelt nur
 *          mit 10 und 11, bleibt gegen eine schwache Bank immer ab 12 stehen und setzt meist wie zuletzt.
 * Stufe 3  spielt die vollständige Grundstrategie und setzt nach den Karten, die noch im Schlitten sind.
 *
 * Die Grundstrategie ist nicht eingetippt, sondern für die Regeln am Tisch gerechnet: Aus Zahl der Kartenspiele,
 * offener Bankkarte und eigenem Blatt folgt der Erwartungswert jeder erlaubten Entscheidung, in Einsätzen. Die
 * Wahrscheinlichkeiten gelten für frische Kartenspiele ohne die Karten, die gerade offen liegen, und bleiben
 * beim Weiterrechnen gleich. Das genügt: Die Abweichung ist viel kleiner als der Unterschied zwischen zwei Zügen.
 */
export default (kit) => {
  const GOAL = 21;

  /** Rechnet für eine Lage. left: Zahl der Karten je Wert 1 bis 10 (Ass ist 1), bank: Werte der bekannten Bankkarten. */
  function solver(R, weich17, left, bank, peeked) {
    const all = left.reduce((a, b) => a + b, 0); const p = left.map((n) => n / all);
    const add = ([sum, soft], v) => {                                // soft: ein Ass zählt gerade 11
      let s = sum + v; let a = soft; if (v === 1 && s + 10 <= GOAL) { s += 10; a = true; }
      if (s > GOAL && a) { s -= 10; a = false; }
      return [s, a];
    };
    const hand = (cards) => cards.reduce(add, [0, false]);

    /* Die Bank: Womit endet sie? ends[17…21], ends[22] überkauft; jack: Wahrscheinlichkeit, dass sie noch Blackjack bekommt. */
    const known = {};
    function house([sum, soft]) {
      if (sum > GOAL) return { 22: 1 };
      if (sum > 17 || (sum === 17 && !(weich17 && soft))) return { [sum]: 1 };
      const key = soft ? -sum : sum; if (known[key]) return known[key];
      const out = {}; for (let v = 1; v <= 10; v++) { const e = house(add([sum, soft], v)); for (const k in e) out[k] = (out[k] || 0) + p[v] * e[k]; }
      return (known[key] = out);
    }
    let ends = {}; let jack = 0;
    if (bank.length > 1) ends = house(hand(bank)); else {
      const no = bank[0] === 1 ? 10 : bank[0] === 10 ? 1 : 0;        // diese zweite Karte wäre Blackjack
      for (let v = 1; v <= 10; v++) { if (v === no) continue; const e = house(add(hand(bank), v)); for (const k in e) ends[k] = (ends[k] || 0) + (p[v] / (no ? 1 - p[no] : 1)) * e[k]; }
      if (no && !peeked) jack = p[no];
    }

    /* Der Spieler. Alles gilt zuerst für den Fall, dass die Bank keinen Blackjack hat. */
    const stand = (sum) => { let ev = 0; for (const k in ends) { const b = Number(k); ev += ends[k] * (b > GOAL || sum > b ? 1 : sum === b ? (R.gleichstand === 'bank' ? -1 : 0) : -1); } return ev; };
    const least = { neun: 9, zehn: 10 }[R.doppeln];
    const memo = new Map();
    /** h: { s: [summe, soft], n: Karten, sevens, split }. Ende nach dieser Karte oder Wert der besten Fortsetzung. */
    function after(h, v, stop) {
      const s = add(h.s, v); const n = h.n + 1; const sevens = h.sevens && v === 7;
      if (s[0] > GOAL) return -1;
      if (R.sieben && sevens && n === 3 && !h.split) return 1.5;
      if (R.viele && n >= R.viele) return 1;
      return stop || s[0] === GOAL ? stand(s[0]) : best({ s, n, sevens, split: h.split });
    }
    const next = (h, stop) => { let ev = 0; for (let v = 1; v <= 10; v++) if (p[v]) ev += p[v] * after(h, v, stop); return ev; };
    const mayDouble = (h) => (h.n === 2 || R.doppeln === 'immer') && (!h.split || R.nachteilen) && (!least || (!h.s[1] && h.s[0] >= least && h.s[0] <= 11));
    function best(h) {
      const n = R.viele ? h.n : Math.min(h.n, 3); const key = `${h.s[0]}${h.s[1] ? 's' : ''}|${n}|${h.sevens && h.n < 3 && R.sieben ? 7 : 0}|${h.split ? 1 : 0}`;
      if (memo.has(key)) return memo.get(key);
      const ev = Math.max(stand(h.s[0]), next(h, false), mayDouble(h) ? 2 * next(h, true) : -9);
      memo.set(key, ev); return ev;
    }
    /** Zwei Blätter aus einem Paar vom Wert c. hands: so viele Blätter liegen vor dem Teilen. */
    function split(c, hands) {
      const again = hands + 1 < R.teilen; let ev = 0;
      for (let v = 1; v <= 10; v++) {
        if (!p[v]) continue;
        const s = hand([c, v]); const h = { s, n: 2, sevens: false, split: true }; let one;
        if (c === 1 && R.asse !== 'frei') one = v === 1 && again && R.asse === 'nochmal' ? Math.max(stand(s[0]), split(1, hands + 1)) : stand(s[0]);
        else { one = s[0] === GOAL ? stand(GOAL) : best(h); if (v === c && again) one = Math.max(one, split(c, hands + 1)); }
        ev += p[v] * one;
      }
      return 2 * ev;
    }

    /** Erwartungswert jeder Aktion für diese Karten. Ein später Blackjack der Bank kostet, was dann auf dem Tisch liegt. */
    return (cards, isSplit, hands) => {
      const h = { s: hand(cards), n: cards.length, sevens: cards.every((c) => c === 7), split: isSplit };
      const all2 = (ev, bets) => (1 - jack) * ev - jack * (R.nurerster ? 1 : bets);
      return {
        stehen: all2(stand(h.s[0]), 1), karte: all2(next(h, false), 1), doppeln: all2(2 * next(h, true), 2),
        teilen: cards.length === 2 && cards[0] === cards[1] ? all2(split(cards[0], hands), 2) : -9, aufgeben: -0.5, jack,
      };
    };
  }

  /** Karten je Wert in frischen Kartenspielen, ohne die genannten. */
  function fresh(decks, out) { const left = [0, ...new Array(9).fill(4 * decks), 16 * decks]; for (const v of out) left[v] = Math.max(0, left[v] - 1); return left; }

  /** Vorteil des Spielers bei bester Spielweise, je Einsatz. Einmal je Regelwerk über alle Anfänge gerechnet. */
  const edges = {};
  function edge(R, { weich17, aufgeben, natural }) {
    const key = JSON.stringify([R, weich17, aufgeben]); if (key in edges) return edges[key];
    const deck = fresh(R.decks, []); const all = 52 * R.decks; let ev = 0;
    for (let up = 1; up <= 10; up++) for (let hole = R.spielart === 'offen' ? 1 : 0; hole <= (R.spielart === 'offen' ? 10 : 0); hole++) {
      const bank = hole ? [up, hole] : [up]; const left = fresh(R.decks, bank); const n = all - bank.length; const w = (deck[up] / all) * (hole ? fresh(R.decks, [up])[hole] / (all - 1) : 1);
      const ask = solver(R, weich17, left, bank, R.spielart === 'klassisch'); const jackBank = hole ? (up + hole === 11 && (up === 1 || hole === 1) ? 1 : 0) : up === 1 ? left[10] / n : up === 10 ? left[1] / n : 0;
      for (let a = 1; a <= 10; a++) for (let b = a; b <= 10; b++) {
        const q = (left[a] / n) * (left[b] / n) * (a === b ? 1 : 2); if (!q) continue;
        if (a === 1 && b === 10) { ev += w * q * (1 - jackBank) * natural; continue; }
        if (jackBank === 1) { ev -= w * q; continue; }
        const e = ask([a, b], false, 1); const pick = Math.max(e.stehen, e.karte, allowDouble(R, a, b) ? e.doppeln : -9, a === b && R.teilen > 1 ? e.teilen : -9, aufgeben ? -0.5 : -9);
        ev += w * q * (R.spielart === 'klassisch' ? (1 - jackBank) * pick - jackBank : pick);
      }
    }
    return (edges[key] = ev);
  }
  const allowDouble = (R, a, b) => { const s = a + b; const least = { neun: 9, zehn: 10 }[R.doppeln]; return !least || (a !== 1 && s >= least && s <= 11); };

  return {
    edge, solver, fresh,                                            // für die Tests

    choose({ legal, seat, level, rng, sample, game }) {
      if (legal.length === 1) return legal[0].id;
      const state = sample();                                       // Offenes stimmt, Verdecktes ist gewürfelt und wird hier nur als Menge benutzt
      const { rules, worth, count, cut, NATURAL } = game.tools; const R = rules(state);
      const can = (id) => legal.some((a) => a.id === id); const low = (c) => (worth(c) === 11 ? 1 : worth(c));

      if (state.phase === 'setzen') return bet();
      const bank = state.house.slice(0, state.open ? 2 : 1).map(low);
      const [first] = state.hands[seat]; const h = state.phase === 'versichern' ? first : state.hands[seat][state.at];
      const { cards } = h; const { sum, soft } = count(cards); const up = worth(state.house[0]);
      /** Gerechnete Werte für dieses Blatt: frische Kartenspiele ohne die offenen Bankkarten und die eigenen. */
      const values = () => solver(R, state.weich17, fresh(R.decks, [...bank, ...cards.map(low)]), bank, state.phase !== 'versichern' && R.spielart === 'klassisch')(cards.map(low), h.split, state.hands[seat].length);

      if (state.phase === 'versichern') {
        if (can('versichern')) {
          if (level === 1 && rng() < 0.4) return 'versichern';
          if (level === 2 && sum >= 20) return 'versichern';        // ein gutes Blatt „absichern“: beliebt, aber falsch
          if (level === 3) { const pool = R.spielart === 'europa' ? state.stock : [...state.stock, state.house[1]]; if (pool.filter((c) => worth(c) === 10).length * 3 > pool.length) return 'versichern'; }
        }
        if (!can('aufgeben')) return 'ohne';                        // früh aufgeben: vor dem Nachsehen, also samt Blackjack der Bank
        if (level === 1) return sum >= 14 && sum <= 16 && rng() < 0.15 ? 'aufgeben' : 'ohne';
        if (level === 2) return !soft && sum >= 14 && sum <= 16 ? 'aufgeben' : 'ohne';
        const v = values(); return Math.max(v.stehen, v.karte, can('aufgeben') && allowDouble(R, low(cards[0]), low(cards[1])) ? v.doppeln : -9, R.teilen > 1 ? v.teilen : -9) < -0.5 ? 'aufgeben' : 'ohne';
      }

      if (!can('karte')) return level === 1 && rng() < 0.5 ? 'stehen' : can('teilen') ? 'teilen' : 'stehen';   // zwei Asse nach dem Teilen
      if (level === 1) {
        if (can('teilen') && rng() < 0.4) return 'teilen';
        if (can('aufgeben') && sum >= 14 && sum <= 16 && rng() < 0.15) return 'aufgeben';
        if (can('doppeln') && (sum === 10 || sum === 11) && rng() < 0.25) return 'doppeln';
        return sum < 13 + rng.int(6) ? 'karte' : 'stehen';
      }
      if (level === 2) {
        const late = R.spielart === 'europa' && up >= 10;           // Blackjack der Bank kostet hier auch, was dazukommt
        if (can('teilen') && (up !== 11 || !late) && (worth(cards[0]) === 11 || (worth(cards[0]) === 8 && !late))) return 'teilen';
        if (can('aufgeben') && !soft && sum === 16 && up === 10) return 'aufgeben';
        if (R.viele && cards.length === R.viele - 1 && sum <= (soft ? 20 : 15)) return 'karte';
        if (state.open) { const b = count(state.house).sum; if (b >= 17) return sum > b || (sum === b && (sum >= 19 || R.gleichstand !== 'bank')) ? 'stehen' : 'karte'; return can('doppeln') && (sum === 10 || sum === 11) ? 'doppeln' : sum >= 12 && b >= 12 && !soft ? 'stehen' : sum >= 17 ? 'stehen' : 'karte'; }
        if (soft) return sum >= 18 ? 'stehen' : 'karte';
        if (can('doppeln') && (sum === 10 || sum === 11) && sum > up && !late) return 'doppeln';
        return sum >= 17 || (sum >= 12 && up <= 6) ? 'stehen' : 'karte';
      }
      const v = values();
      return ['stehen', 'karte', 'doppeln', 'teilen', 'aufgeben'].filter(can).reduce((a, b) => (v[b] > v[a] + 1e-9 ? b : a));

      /** Einsatz. Nebenwetten macht nur Stufe 1 öfter, Stufe 3 nie: Sie kosten auf Dauer viel mehr als das Spiel selbst. */
      function bet() {
        const sides = legal.filter((a) => a.id.startsWith('wette:') && !a.selected);
        if (sides.length && level < 3 && rng() < (level === 1 ? 0.12 : 0.03)) return rng.pick(sides).id;
        const bets = legal.map((a) => a.id).filter((id) => id.startsWith('setze:')); const top = bets.length - 1; const pick = (i) => bets[Math.max(0, Math.min(top, i))];
        if (level === 1) return rng.pick(bets);
        if (level === 2) { const last = bets.indexOf(`setze:${state.last[seat]}`); return pick((last < 0 ? 1 : last) + (rng() < 0.3 ? (rng() < 0.5 ? 1 : -1) : 0)); }
        // Steht das Mischen an, zählt nichts mehr. Bessere oder schlechtere Regeln verschieben die Schwelle: Eine hohe Karte
        // mehr je Kartenspiel ist etwa ein halbes Prozent wert. Nie mehr als ein Viertel des Guthabens auf einmal.
        const mix = state.stock.length <= cut(state) || R.mischen === 'immer';
        const plus = (mix ? 0 : rich(state.stock)) + shift(); const want = plus >= 2 ? 3 : plus >= 1 ? 2 : plus > -1 ? 1 : 0;
        const most = bets.filter((id) => Number(id.split(':')[1]) * 4 <= state.coins[seat]).length - 1;
        return pick(Math.min(want, Math.max(0, most)));
      }
      /** Wie viele hohe Karten mehr als niedrige sind je Kartenspiel noch im Schlitten? Zählt nur, was alle gesehen haben. */
      function rich(pool) { return pool.length ? kit.sum(pool, (c) => { const w = worth(c); return w >= 10 ? 1 : w <= 6 ? -1 : 0; }) / (pool.length / 52) : 0; }
      function shift() {
        const usual = rules({}); if (JSON.stringify(R) === JSON.stringify(usual)) return 0;
        return (edge(R, { weich17: state.weich17, aufgeben: state.aufgeben, natural: NATURAL[R.auszahlung] }) - edge(usual, { weich17: false, aufgeben: false, natural: 1.5 })) / 0.005;
      }
    },
  };
};
