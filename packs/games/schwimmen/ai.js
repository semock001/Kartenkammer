/* KI für Schwimmen: rechnet jeden Tausch durch und schätzt an zufälligen Verteilungen, ob sich Klopfen lohnt. CC0-1.0 */
export default (kit) => {
  const { suit, rank } = kit;
  const CARE = 0.3;   // Gewicht dafür, dem Nächsten nichts Gutes hinzulegen
  const MORE = { zwei: 2, drei: 3 };
  const worth = (c) => (rank(c) === 'A' ? 11 : 'TJQK'.includes(rank(c)) ? 10 : Number(rank(c)));

  return {
    choose({ legal, seat, level, rng, sample, game }) {
      const id = (x) => legal.find((a) => a.id === x)?.id;
      const state = sample();                                   // Offenes stimmt, Verdecktes ist gewürfelt
      const { strength, compare, swaps, rules, keepFrom } = game.tools;
      const R = rules(state); const value = (h) => game.tools.value(h, R); const full = R.spielart; const plain = full === 31;
      const hand = state.hands[seat];
      if (id('behalten')) return value(hand) >= (level === 1 ? keepFrom(state) - 3 : keepFrom(state)) ? 'behalten' : 'nehmen';

      const { table } = state; const free = state.knocker === null; const seats = state.lives.length;
      const others = state.lives.map((_, i) => i).filter((i) => i !== seat && state.lives[i] >= 0);
      const small = (state.deck?.ranks || []).includes('2');

      /** Aussicht: ein Paar in einer Farbe oder zwei Gleiche sind mehr wert als ihr Augenblickswert. */
      function hope(h) {
        let extra = 0;
        for (const s of kit.SUITS) { const same = h.filter((c) => suit(c) === s); if (same.length === 2 || (!plain && same.length === 3)) extra = Math.max(extra, kit.sum(same, worth) * (plain ? 0.32 : same.length === 3 ? 0.15 : 0.25)); }
        const twins = Math.max(...h.map((c) => h.filter((d) => rank(d) === rank(c)).length));
        return value(h) + extra + (!R.drilling ? 0 : plain ? (twins > 1 ? 1.5 : 0) : twins > 2 ? 4 : 0);
      }

      /* Was machen die anderen noch? Der beste Tausch eines Mitspielers: { v, hand, table }. */
      const best1 = (h, t) => {
        let best = { v: value(h), hand: h, table: t };
        if (R.alle !== 'verboten' && value(t) > best.v) best = { v: value(t), hand: t, table: h };
        for (const x of swaps(h, t, R)) { const v = value(x.hand); if (v > best.v) best = { v, hand: x.hand, table: x.table }; }
        return best;
      };

      // Mit vier Karten oder größerem Blatt wachsen die Blätter lange weiter: Wer schon öfter dran war, hat mehr als eine zufällige Hand.
      const turns = plain && !small && !R.mehrere ? 0 : Math.min(4, Math.floor(state.zug / (others.length + 1)));
      const grown = (s, o) => { let h = s.hands[o]; for (let k = 0; k < turns; k++) { const at = (o * 7 + k * h.length) % Math.max(1, s.stock.length - h.length); h = best1(h, s.stock.slice(at, at + h.length)).hand; } return h; };

      /**
       * Klopfen: Wie oft hätte ich das kleinste Blatt, wenn alle noch einmal gut tauschen? own und open sind
       * Hand und Tisch danach. Um Punkte zählt stattdessen, wie weit ich im Schnitt vorn läge (lead).
       */
      function risk(own, open, n) {
        const mine = value(own); let lost = 0; let lead = 0; const start = performance.now();
        for (let k = 0; k < n; k++) {
          if (k >= 12 && performance.now() - start > 70) { n = k; break; }   // vier Karten und viele Mitspieler: nach Uhr aufhören
          const s = k ? sample() : state; let t = open; const end = { [seat]: own };
          for (const o of others) { const h = grown(s, o); if (R.letzter === 'keiner') { end[o] = h; continue; } const b = best1(h, t); end[o] = b.hand; if (level === 3) t = b.table; }
          const key = strength(own, R); const diffs = others.map((o) => compare(strength(end[o], R), key));
          if (diffs.every((d) => d > 0)) lost += 1; else if (diffs.every((d) => d >= 0)) lost += 0.7;
          lead += mine - kit.sum(others, (o) => value(end[o])) / others.length;
        }
        return { lost: lost / n, lead: lead / n };
      }
      /** Lohnt es sich jetzt? Zieht sich das Blatt hin, wird sie mutiger. */
      function knocks(own, open) {
        const now = value(own); const rounds = state.zug / (others.length + 1); const late = turns || R.schieben === 'nie' ? Math.max(0, rounds - 5) : 0;
        if (level === 1) return now >= full - 8 && rng() < 0.5;
        if (plain && !small && now < 20 && !late && R.letzter === 'einer') return false;
        const r = risk(own, open, level === 3 ? 70 : 25);
        if (R.wertung === 'punkte') return r.lead > (level === 2 ? 1 : 3) - (R.falsch ? 0 : 0.5) - 2 * late;
        const brave = (level === 2 ? 0.75 : others.length === 1 ? 0.42 : 0.3) * (R.falsch ? 0.6 : 1);   // ausprobiert: wer vorsichtiger klopft, überlebt länger
        return r.lost < (brave + late / 2) / (others.length + 1);
      }

      /* Hausregel: Nach dem Tauschen darf man gleich klopfen. */
      if (id('fertig')) return knocks(hand, table) ? id('klopfen') : id('fertig');

      const judge = level === 1 || !free ? value : hope;
      const noise = () => (level === 1 ? rng() * 9 : 0);
      // Schon Ausgewähltes gilt: n Karten je Seite, meist eine (Hausregel „Auch zwei Karten“).
      const chosen = legal.filter((a) => a.selected && a.card).map((a) => a.card); const many = id('zwei') && legal.find((a) => a.selected && !a.card)?.id; const n = MORE[many] || 1;
      const options = swaps(hand, table, R).filter((x) => (chosen.length || many ? x.own.length === n && chosen.every((c) => x.own.includes(c) || x.open.includes(c)) : true));
      // Stufe 3 achtet darauf, was sie dem Nächsten hinlegt (geschätzt aus zufälligen Verteilungen seiner Hand).
      let after = seat; do after = (after + 1) % seats; while (state.lives[after] < 0);
      const guesses = level === 3 ? Array.from({ length: 10 }, (_, k) => (k ? sample() : state).hands[after]) : [];
      const gift = (t) => (guesses.length ? CARE * kit.sum(guesses, (h) => best1(h, t).v) / guesses.length : 0);
      const best = options.map((x) => ({ ...x, n: judge(x.hand) + noise() - gift(x.table) })).reduce((a, b) => (b.n > a.n ? b : a));
      /** Der nächste Tipp auf dem Weg zu diesem Tausch. */
      const step = (x) => { if (x.own.length > n) return Object.keys(MORE).find((k) => MORE[k] === x.own.length); const c = [...x.own, ...x.open].find((y) => !chosen.includes(y)); return id(`${x.own.includes(c) ? 'hand' : 'tisch'}:${c}`); };
      if (chosen.length || many) return step(best);

      const stay = judge(hand) + noise() - gift(table);
      const swapAll = id('alle') ? judge(table) + noise() - gift(hand) : -99;
      const wins = (h) => level > 1 && R.einunddreissig !== 'weiter' && value(h) >= full;   // 31 beendet das Blatt sofort, das geht vor
      if (wins(best.hand)) return step(best);
      if (id('alle') && wins(table)) return 'alle';
      if (id('klopfen') && knocks(hand, table)) return 'klopfen';
      if (R.alle === 'klopft' && free && id('alle')) {            // alle nehmen heißt hier klopfen: nur, wenn das neue Blatt gut genug ist
        if (value(table) >= full || (value(table) > value(hand) && knocks(table, hand))) return 'alle';
        return id('schieben') && best.n <= stay + (level === 3 ? 0.4 : 0) ? 'schieben' : forced();
      }
      if (id('schieben') && Math.max(best.n, swapAll) <= stay + (level === 3 ? 0.4 : 0)) return 'schieben';
      return swapAll > best.n ? id('alle') : forced();

      /** Der beste Tausch. Darf man nicht schieben und würde er schaden, klopft sie lieber, solange das nicht hoffnungslos ist. */
      function forced() {
        if (!id('schieben') && id('klopfen') && best.n < stay - 3 && value(hand) > full - 10 && level > 1) return 'klopfen';
        return step(best);
      }
    },
  };
};
