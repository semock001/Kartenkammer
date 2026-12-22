/*
 * KI für Blackjack. Lizenz: AGPL-3.0-only.
 *
 * Stufe 1  spielt nach Gefühl: hört mal bei 13, mal erst bei 18 auf, achtet nicht auf die Bank und setzt, wie es gerade kommt.
 * Stufe 2  kennt die Grundstrategie mit den üblichen Vereinfachungen: teilt nur Asse und Achten, verdoppelt nur
 *          mit 10 und 11, bleibt gegen eine schwache Bank immer ab 12 stehen und setzt meist wie zuletzt.
 * Stufe 3  spielt die vollständige Grundstrategie und setzt nach den Karten, die noch im Schlitten sind.
 *
 * Die Tabellen gelten genau für diese Regeln: sechs Kartenspiele, Bank sieht vorher nach, Verdoppeln mit jedem
 * Blatt und nach dem Teilen. Jede Zelle ist nachgerechnet (Erwartungswert aller Möglichkeiten je Kartenbild).
 */
export default (kit) => {
  // Spalten: Die Bank zeigt 2 3 4 5 6 7 8 9 10 Ass.
  // K Karte, S stehen, D verdoppeln (sonst Karte), d verdoppeln (sonst stehen), G aufgeben (sonst Karte), g aufgeben (sonst stehen)
  const HARD = {
    9: 'KDDDDKKKKK', 10: 'DDDDDDDDKK', 11: 'DDDDDDDDDK', 12: 'KKSSSKKKKK',
    13: 'SSSSSKKKKK', 14: 'SSSSSKKKKK', 15: 'SSSSSKKKGK', 16: 'SSSSSKKGGG',
  };
  const SOFT = {
    13: 'KKKDDKKKKK', 14: 'KKKDDKKKKK', 15: 'KKDDDKKKKK', 16: 'KKDDDKKKKK', 17: 'KDDDDKKKKK', 18: 'SddddSSKKK',
  };
  const PAIR = {                                                    // T teilen; Zehnerwerte und Fünfen nie
    11: 'TTTTTTTTTT', 2: 'TTTTTT....', 3: 'TTTTTT....', 4: '...TT.....', 6: 'TTTTT.....', 7: 'TTTTTT....', 8: 'TTTTTTTTTT', 9: 'TTTTT.TT..',
  };
  // Hausregel „Bank zieht bei Soft 17“: Nur diese Zellen ändern sich.
  const SOFT17 = { hard: { 11: 'DDDDDDDDDD', 15: 'SSSSSKKKGG', 17: 'SSSSSSSSSg' }, soft: { 18: 'dddddSSKKK', 19: 'SSSSdSSSSS' }, pair: { 8: 'TTTTTTTTTt' } };   // t: lieber aufgeben, sonst teilen

  const worth = (card) => { const r = kit.rank(card); return r === 'A' ? 11 : 'TJQK'.includes(r) ? 10 : Number(r); };
  function count(cards) {
    let sum = 0; let aces = 0;
    for (const c of cards) { const w = worth(c); sum += w; if (w === 11) aces += 1; }
    while (sum > 21 && aces) { sum -= 10; aces -= 1; }
    return { sum, soft: aces > 0 };
  }

  /** Grundstrategie: Aktion für dieses Blatt gegen die offene Karte up. can(aktion): Ist sie gerade erlaubt? */
  function basic(cards, up, can, weich17) {
    const col = up - 2; const { sum, soft } = count(cards); const extra = weich17 ? SOFT17 : { hard: {}, soft: {}, pair: {} };
    if (can('teilen')) {
      const cell = (extra.pair[worth(cards[0])] || PAIR[worth(cards[0])] || '')[col];
      if (cell === 't' && can('aufgeben')) return 'aufgeben';
      if (cell === 'T' || cell === 't') return 'teilen';
    }
    const row = soft ? extra.soft[sum] || SOFT[sum] || (sum > 18 ? 'S' : 'K').repeat(10) : extra.hard[sum] || HARD[sum] || (sum >= 17 ? 'S' : 'K').repeat(10);
    const cell = row[col];
    if ('Dd'.includes(cell)) return can('doppeln') ? 'doppeln' : cell === 'D' ? 'karte' : 'stehen';
    if ('Gg'.includes(cell)) return can('aufgeben') ? 'aufgeben' : cell === 'G' ? 'karte' : 'stehen';
    return cell === 'S' ? 'stehen' : 'karte';
  }

  /** Wie viele hohe Karten mehr als niedrige sind je Kartenspiel noch im Schlitten? Zählt nur, was alle gesehen haben. */
  function rich(pool) {
    if (!pool.length) return 0;
    return kit.sum(pool, (c) => { const w = worth(c); return w >= 10 ? 1 : w <= 6 ? -1 : 0; }) / (pool.length / 52);
  }

  function bet(state, seat, level, rng, legal) {
    const bets = legal.map((a) => a.id); const top = bets.length - 1; const pick = (i) => bets[Math.max(0, Math.min(top, i))];
    if (level === 1) return rng.pick(bets);
    if (level === 2) { const last = bets.indexOf(`setze:${state.last[seat]}`); return pick((last < 0 ? 1 : last) + (rng() < 0.3 ? (rng() < 0.5 ? 1 : -1) : 0)); }
    // Steht das Mischen an, zählt nichts mehr. Nie mehr als ein Viertel des Guthabens auf einmal.
    const plus = state.stock.length <= 78 ? 0 : rich(state.stock); const want = plus >= 2 ? 3 : plus >= 1 ? 2 : plus > -1 ? 1 : 0;
    const most = bets.filter((id) => Number(id.split(':')[1]) * 4 <= state.coins[seat]).length - 1;
    return pick(Math.min(want, Math.max(0, most)));
  }

  return {
    choose({ legal, seat, level, rng, sample }) {
      if (legal.length === 1) return legal[0].id;
      const state = sample();                                       // Offenes stimmt, Verdecktes ist gewürfelt und wird hier nur als Menge benutzt
      const can = (id) => legal.some((a) => a.id === id);
      if (state.phase === 'setzen') return bet(state, seat, level, rng, legal);

      if (state.phase === 'versichern') {
        const mine = count(state.hands[seat][0].cards).sum;
        if (level === 1) return rng() < 0.4 ? 'versichern' : 'ohne';
        if (level === 2) return mine >= 20 ? 'versichern' : 'ohne';  // ein gutes Blatt „absichern“: beliebt, aber falsch
        const pool = [...state.stock, state.house[1]];
        return pool.filter((c) => worth(c) === 10).length * 3 > pool.length ? 'versichern' : 'ohne';
      }

      const { cards } = state.hands[seat][state.at]; const { sum, soft } = count(cards); const up = worth(state.house[0]);
      if (level === 1) {
        if (can('teilen') && rng() < 0.4) return 'teilen';
        if (can('aufgeben') && sum >= 14 && sum <= 16 && rng() < 0.15) return 'aufgeben';
        if (can('doppeln') && (sum === 10 || sum === 11) && rng() < 0.25) return 'doppeln';
        return sum < 13 + rng.int(6) ? 'karte' : 'stehen';
      }
      if (level === 2) {
        if (can('teilen') && (worth(cards[0]) === 11 || worth(cards[0]) === 8)) return 'teilen';
        if (can('aufgeben') && !soft && sum === 16 && up === 10) return 'aufgeben';
        if (soft) return sum >= 18 ? 'stehen' : 'karte';
        if (can('doppeln') && (sum === 10 || sum === 11) && sum > up) return 'doppeln';
        return sum >= 17 || (sum >= 12 && up <= 6) ? 'stehen' : 'karte';
      }
      return basic(cards, up, can, state.weich17);
    },
  };
};
