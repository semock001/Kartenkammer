/*
 * KI für Katz und Maus.
 *   1  denkt nur manchmal nach. Sonst spielt sie den Vorrat, wenn er gerade passt, oder irgendetwas, und legt gedankenlos ab
 *   2  sucht alle Zugfolgen durch, mit denen der Vorrat passt, und legt ordentlich ab
 *   3  wägt außerdem ab, ob der Gegner danach seinen Vorrat spielen kann, und lässt Karten liegen, die ihm helfen
 *
 * Gesucht wird im Kopf mit Zahlen statt Karten: h = Höhe der Stapel in der Mitte, Werte 1 bis 13, 0 = Joker.
 * Verdeckte Karten kennt die KI nicht. Dafür rechnet sie mit der Zahl der Karten, die sie noch nicht gesehen hat.
 */
export default (kit, tune) => {
  const last = (l) => l[l.length - 1];
  const W = {
    ziel: 40,         // eine Karte vom Vorrat spielen
    aussicht: 14,     // nächstes Mal spielen können
    gefahr: 40,       // der Gegner kann als Nächstes spielen
    joker: 7,         // einen Joker ausgeben
    leer: 11,         // leere Hand, also neue Karten
    karte: 0.7,       // eine Handkarte weniger heißt eine neue mehr
    frei: 1.4,        // freie Ablage
    folge: 1.1, gleich: 0.5, zu: 2.1,   // wie man ablegt: absteigend, gleich, verdeckend
    ...tune,
  };
  const LIMIT = 900;  // so viele Zwischenstände höchstens

  /** Wie wahrscheinlich kommt jemand mit n unbekannten Karten vom Stand h bis zum Wert goal? have: bekannte eigene Handkarten je Wert, piles: seine Ablagen. */
  function reach(ctx, h, goal, have, wild, piles, n) {
    if (goal === 0) return 1; let best = 0; let miss = 1;
    for (const top of new Set(h)) {
      if (top >= goal) continue; let gaps = 0; let chance = 1; let one = 0; let jokers = wild; const depth = piles.map((p) => p.length);
      for (let v = top + 1; v < goal; v++) {
        if (have && have[v] > 0) continue; const k = piles.findIndex((p, i) => depth[i] > 0 && p[depth[i] - 1] === v); if (k >= 0) { depth[k] -= 1; continue; }
        if (jokers > 0 && !(v === 1 && ctx.ohneAss)) { jokers -= 1; continue; }
        gaps += 1; const p = 1 - (1 - ctx.unseen[v] / ctx.total) ** n; one = one * p + chance * ctx.wildP(n); chance *= p; if (gaps > 4) { chance = 0; one = 0; break; }
      }
      const p = Math.min(1, chance + one * 0.8); if (p > best) best = p; miss *= 1 - p;
    }
    return 0.6 * best + 0.4 * (1 - miss);
  }

  /** Was die KI weiß, als Zahlen. */
  function read(state, seat, game) {
    const v = (c) => (game.isWild(state, c) ? 0 : game.val(c)); const n = state.hands.length;
    const seen = [...state.hands[seat], ...state.ablage.flat(2), ...state.mitte.flat(), ...state.vorrat.map(last).filter(Boolean)]; const decks = Math.max(2, n); const unseen = Array(14).fill(4 * decks);
    unseen[0] = 0; if (state.hoch === 12) { unseen[0] += 4 * decks; unseen[13] = 0; } const jokers = state.vorrat.flat().length + state.hands.flat().length + state.ablage.flat(2).length + state.mitte.flat().length + state.stapel.length - 52 * decks; unseen[0] += Math.max(0, jokers);
    for (const c of seen) unseen[v(c)] = Math.max(0, unseen[v(c)] - 1); const total = Math.max(1, unseen.reduce((a, b) => a + b, 0));
    const ctx = { unseen, total, ohneAss: state.ohneAss, hoch: state.hoch, wildP: (k) => 1 - (1 - unseen[0] / total) ** k };
    const friend = (s) => !!state.teams && state.teams[s] === state.teams[seat]; const mates = game.mates(state, seat);
    return { ctx, v, friend, mates, n };
  }

  /** Durchsucht alle Folgen dieses Zugs. Liefert die erste Aktion der besten. */
  function search(state, seat, legal, level, game, rng) {
    const { ctx, v, friend, mates, n } = read(state, seat, game); const strong = level === 3; const end = performance.now() + 90;
    const hand0 = Array(14).fill(0); for (const c of state.hands[seat]) hand0[v(c)] += 1; const goal = state.vorrat[seat].length ? v(last(state.vorrat[seat])) : null;
    // Ablagen, von denen gespielt werden darf: die eigenen, dann die des Partners. Nur die Lage oben zählt.
    const piles0 = state.ablage[seat].map((p) => p.map(v)); const extra0 = state.hilfe === 'alles' ? mates.flatMap((s) => state.ablage[s].map((p) => p.map(v))) : []; const mateGoals = mates.filter((s) => state.vorrat[s].length).map((s) => v(last(state.vorrat[s])));
    const ids = new Map(); for (const a of legal) if (a.zone && a.zone[0] === 'm' && !a.drag) ids.set(a.id, a);
    const foes = state.hands.map((_, s) => s).filter((s) => s !== seat && !friend(s) && state.vorrat[s].length).map((s) => ({ goal: v(last(state.vorrat[s])), piles: state.ablage[s].map((p) => p.map(v)), n: Math.max(state.handkarten, 1), near: ((s - seat + n) % n), left: state.vorrat[s].length }));
    const own = kit.sum(state.vorrat[seat].length ? [state.vorrat[seat].length] : [0]);
    const seen = new Set(); const best = { value: -1e9, first: null, drop: null }; let nodes = 0;

    const danger = (h) => { let d = 0; for (const f of foes) { const p = reach(ctx, h, f.goal, null, 0, f.piles, f.n) * (f.near === 1 ? 1 : 0.7); d = Math.max(d, p * (f.left < own ? 1.15 : 1) * (f.left <= 2 ? 1.6 : 1)); } return d * W.gefahr; };
    const consider = (value, first, drop) => { const x = value + rng() * 0.01; if (x > best.value) { best.value = x; best.first = first; best.drop = drop; } };

    /** Zug beenden: beste Ablage in diesem Stand. */
    function finish(s, first) {
      let base = -W.joker * s.jokers + W.karte * s.used; if (strong) base -= danger(s.h);
      const count = s.hand.reduce((a, b) => a + b, 0); if (!count) { consider(base + W.leer * (state.weiter ? 1 : 0.7), first, null); return; }
      const ordered = goal === null ? 0 : null;
      for (let c = 0; c < 14; c++) {
        if (!s.hand[c]) continue; s.hand[c] -= 1; const wild = s.hand[0];
        for (let k = 0; k < s.piles.length; k++) {
          const p = s.piles[k]; const t = last(p); let q; if (t === undefined) q = -W.frei * 0.5; else if (c === 0) q = -2; else if (t === 0) q = -6; else if (t === c) q = W.gleich; else if (t === c + 1) q = W.folge; else q = -W.zu - (goal && t < goal ? 0.8 : 0) - (p.length > 1 && last(p.slice(0, -1)) - t <= 1 && last(p.slice(0, -1)) >= t ? 0.6 : 0);
          if (c === 0) q -= 9; else if (goal && c < goal) q -= 0.5; else q += 0.02 * c;
          p.push(c); const see = goal === null ? 0 : ordered ?? reach(ctx, s.h, goal, s.hand, wild, s.piles, state.handkarten - count + 1); p.pop();
          consider(base + q + W.aussicht * see * (strong ? 1 : 0.8), first, [c, k]);
        }
        s.hand[c] += 1;
      }
    }

    function walk(s, first) {
      if (++nodes > LIMIT || performance.now() > end) return;
      const key = `${s.h.slice().sort((a, b) => a - b).join()}|${s.hand.join()}|${s.piles.map((p) => p.length).join()}|${s.extra.map((p) => p.length).join()}`; if (seen.has(key)) return; seen.add(key);
      if (first || !legal.every((a) => a.zone?.[0] === 'm')) finish(s, first);
      const tried = new Set();
      const step = (val, from, remove, undo, prize) => {
        s.h.forEach((height, i) => {
          if (val === 0 ? ctx.ohneAss && height === 0 : height !== val - 1) return; const mark = `${from}>${height}`; if (tried.has(mark)) return; tried.add(mark);
          const move = first || { val, from, height }; remove(); const old = s.h[i]; s.h[i] = old + 1 === ctx.hoch ? 0 : old + 1;
          if (val === 0) s.jokers += prize ? 0 : 1;
          if (prize) { const left = s.hand.reduce((a, b) => a + b, 0); consider(prize - W.joker * s.jokers + W.karte * s.used - (strong ? danger(s.h) * 0.25 : 0) + s.hand[0] * 2 + (left ? 0 : 3), move, null); } else if (s.hand.every((x) => !x) && state.weiter && from === 'hand') consider(W.leer * 1.2 - W.joker * s.jokers + W.karte * s.used - (strong ? danger(s.h) * 0.4 : 0), move, null); else walk(s, move);
          if (val === 0) s.jokers -= prize ? 0 : 1; s.h[i] = old; undo();
        });
      };
      if (goal !== null) step(goal, 'vorrat', () => {}, () => {}, W.ziel + (goal === 0 ? 1 : 0));
      mateGoals.forEach((g, i) => step(g, `partner${i}`, () => {}, () => {}, W.ziel * 0.85));
      for (let c = 1; c < 14; c++) if (s.hand[c]) step(c, 'hand', () => { s.hand[c] -= 1; s.used += 1; }, () => { s.hand[c] += 1; s.used -= 1; });
      s.piles.forEach((p, k) => { if (p.length) { const t = last(p); step(t, `a${k}`, () => { p.pop(); s.used += p.length ? 0.3 : 0.9; }, () => { s.used -= p.length ? 0.3 : 0.9; p.push(t); }); } });
      s.extra.forEach((p, k) => { if (p.length) { const t = last(p); step(t, `b${k}`, () => { p.pop(); }, () => { p.push(t); }); } });
      if (s.hand[0]) step(0, 'hand', () => { s.hand[0] -= 1; s.used += 1; }, () => { s.hand[0] += 1; s.used -= 1; });
    }
    // 'hand>h' muss je Wert verschieden sein: der Wert steckt schon in der Höhe (Wert = Höhe + 1), nur Joker brauchen ein eigenes Zeichen.
    walk({ h: state.mitte.map((m) => m.length), hand: hand0, piles: piles0, extra: extra0, used: 0, jokers: 0 }, null);
    return { best, ids };
  }

  /** Übersetzt den gedachten Zug in eine erlaubte Aktion. */
  function toAction(state, seat, legal, move, game) {
    const v = (c) => (game.isWild(state, c) ? 0 : game.val(c)); const mates = game.mates(state, seat); const goals = mates.filter((s) => state.vorrat[s].length).map((s) => last(state.vorrat[s])); const extra = mates.flatMap((s) => state.ablage[s]);
    const from = move.from; const card = from === 'vorrat' ? [last(state.vorrat[seat])] : from === 'hand' ? state.hands[seat].filter((c) => v(c) === move.val) : from.startsWith('partner') ? [goals[Number(from.slice(7))]] : from[0] === 'a' ? [last(state.ablage[seat][Number(from.slice(1))])] : [last(extra[Number(from.slice(1))])];
    return legal.find((a) => card.includes(a.card) && a.zone[0] === 'm' && state.mitte[Number(a.zone.slice(1))].length === move.height)?.id;
  }

  return {
    choose({ legal, seat, level, rng, game, sample }) {
      const state = sample(); const top = last(state.vorrat[seat]); const mid = legal.filter((a) => a.zone?.[0] === 'm' && !a.drag); const drop = legal.filter((a) => a.zone?.[0] === 'a');
      if (level === 1 && rng() < 0.6) {
        const now = mid.find((a) => a.card === top); if (now) return now.id;
        const plain = mid.filter((a) => !game.isWild(state, a.card)); if (plain.length && rng() < 0.75) return rng.pick(plain).id; if (mid.length && rng() < 0.25) return rng.pick(mid).id;
        const calm = drop.filter((a) => !game.isWild(state, a.card)); return (calm.length ? rng.pick(calm) : drop[0] || legal.find((a) => a.id === 'ende') || legal[0]).id;
      }
      const now = mid.find((a) => a.card === top && !a.choose); if (now) return now.id;   // je früher, desto eher weiß man, was darunter liegt
      const { best } = search(state, seat, legal, level, game, rng); const v = (c) => (game.isWild(state, c) ? 0 : game.val(c));
      if (best.first) { const id = toAction(state, seat, legal, best.first, game); if (id) return id; }
      if (best.drop) { const [c, k] = best.drop; const same = drop.filter((a) => v(a.card) === c); const hit = same.find((a) => Number(a.zone.split('.')[1]) === k) || same[0]; if (hit) return hit.id; }
      return (drop.find((a) => !game.isWild(state, a.card)) || legal.find((a) => a.id === 'ende') || drop[0] || legal[0]).id;
    },
  };
};
