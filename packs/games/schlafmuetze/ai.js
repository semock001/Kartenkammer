/*
 * KI für Schlafmütze. Die Kunst liegt im Reagieren, und wie schnell jemand ist, steht in game.live().
 * Hier geht es nur darum, welche Karte man weitergibt:
 *   1  sammelt, was am häufigsten da ist, und gibt manchmal aus Versehen die falsche her
 *   2  sammelt das Häufigste und gibt immer etwas anderes weiter
 *   3  merkt sich dazu, was vom Nachbarn kommt und was sie selbst weggegeben hat, und bleibt bei einer Sorte
 *   4  Profi: rechnet aus allem, was bei ihr vorbeikam, wer was sammelt (viele gedachte Verteilungen, durch die das ganze bisherige
 *      Weitergeben noch einmal läuft), und probiert darin jede Karte aus: Mit welcher habe ich am ehesten zuerst alles zusammen?
 *      Mit Ziehstapel und bei Folgen zählt sie statt dessen, welche Karten überhaupt noch kommen können.
 */
export default (kit, tune) => {
  const P = { welten: 360, zeit: 45, weit: 40, irr: 0.12, zweiter: 0.72, finte: 0.12, ...tune };
  const { rank } = kit;
  const count = (list, r) => list.filter((x) => x === r).length;

  /* ---------------------------------------------------------------- */
  /* Profi: Karten sind hier nur Zahlen je Wert (die letzte Spalte sind Joker). */
  /* ---------------------------------------------------------------- */
  /** Welchen Wert gibt jemand mit diesem Blatt her? Er behält, wovon er am meisten hat, und gibt etwas Einzelnes. Selten irrt er sich. */
  function habit(h, at, R, rng) {
    let keep = -1; let top = 0; let ties = 0; let sum = 0;
    for (let r = 0; r < R; r++) { const n = h[at + r]; sum += n; if (n > top) { top = n; keep = r; ties = 1; } else if (n === top && n && rng() * ++ties < 1) keep = r; }
    if (rng() < P.irr) { let k = Math.floor(rng() * sum); for (let r = 0; r < R; r++) { k -= h[at + r]; if (k < 0) return r; } }
    let least = 99; let pick = keep; ties = 0; for (let r = 0; r < R; r++) { const n = h[at + r]; if (!n || r === keep) continue; if (n < least) { least = n; pick = r; ties = 1; } else if (n === least && rng() * ++ties < 1) pick = r; }
    return pick < 0 ? R : pick;                                                   // nur Joker im Blatt
  }
  /** Wie wahrscheinlich gäbe jemand mit diesem Blatt genau den Wert want her? */
  function likely(h, at, R, want) {
    if (!h[at + want]) return 0; if (want === R) return 0.02; let top = 0; let tops = 0; let least = 99; let leasts = 0; let sum = 0; for (let r = 0; r < R; r++) { const n = h[at + r]; sum += n; if (n > top) { top = n; tops = 1; } else if (n && n === top) tops += 1; }
    for (let r = 0; r < R; r++) { const n = h[at + r]; if (n && (n < top || tops > 1)) { if (n < least) { least = n; leasts = 1; } else if (n === least) leasts += 1; } }
    return P.irr * h[at + want] / sum + (1 - P.irr) * (h[at + want] === least ? 1 / leasts : 0);
  }
  const full = (h, at, R, need) => { const wild = h[at + R]; for (let r = 0; r < R; r++) if (h[at + r] + wild >= need && h[at + r]) return true; return false; };

  /** Gedachte Verteilungen, die zu allem passen, was der Sitz bisher bekommen und gegeben hat. Sitz 0 bin ich, von k geht es an k + 1. */
  function worlds(hand, merk, deck, R, n, need, rng, end) {
    const W = R + 1; const size = n * W; const list = []; const mine = hand.slice(); for (const r of merk.bekam) mine[r] -= 1; for (const r of merk.gab) mine[r] += 1; const others = []; deck.forEach((k, r) => { for (let i = 0; i < k - mine[r]; i++) others.push(r); }); if (mine.some((x) => x < 0)) return null;
    const mix = () => { for (let i = others.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const x = others[i]; others[i] = others[j]; others[j] = x; } };
    for (let p = 0; p < P.welten; p++) { const h = new Uint8Array(size); mine.forEach((k, r) => { h[r] = k; }); mix(); others.forEach((r, i) => { h[(1 + i % (n - 1)) * W + r] += 1; }); list.push(h); }
    let now = list; const gives = new Int8Array(n);
    for (let t = 0; t < merk.bekam.length; t++) {
      if (performance.now() > end) return null; const from = merk.bekam[t]; const w = now.map((h) => { for (let s = 1; s < n; s++) if (full(h, s * W, R, need)) return 0; return likely(h, (n - 1) * W, R, from); }); const all = w.reduce((a, b) => a + b, 0); if (!all) return null;
      const next = []; let u = rng() / now.length; let k = 0; let c = w[0] / all;                                                     // Welten, die gut passen, mehrfach weiterführen
      for (let i = 0; i < now.length; i++) { const at = u + i / now.length; while (c < at && k < now.length - 1) c += w[++k] / all; next.push(now[k].slice()); }
      for (const h of next) { gives[0] = merk.gab[t]; gives[n - 1] = from; for (let s = 1; s < n - 1; s++) gives[s] = habit(h, s * W, R, rng); for (let s = 0; s < n; s++) { h[s * W + gives[s]] -= 1; h[((s + 1) % n) * W + gives[s]] += 1; } }
      now = next;
    }
    return now.filter((h) => { for (let s = 1; s < n; s++) if (full(h, s * W, R, need)) return false; return true; });
  }
  /** Mit welcher Karte habe ich am ehesten zuerst alles zusammen? Liefert den Wert, den ich hergebe. */
  function plan(hand, merk, deck, R, n, need, rng, ms) {
    const start = performance.now(); const end = start + Math.min(P.zeit, ms * 0.8); const all = worlds(hand, merk, deck, R, n, need, rng, start + (end - start) * 0.5); if (!all?.length) return null;
    const W = R + 1; const arms = []; for (let r = 0; r < R; r++) if (hand[r]) arms.push({ r, sum: 0 }); const h = new Uint8Array(n * W); const gives = new Int8Array(n);
    for (let i = 0; i < Math.max(all.length, 600) && (i < 8 || performance.now() < end); i++) for (const a of arms) {
      h.set(all[i % all.length]); let got = 0.85;
      for (let t = 0; t < P.weit; t++) {
        gives[0] = t ? habit(h, 0, R, rng) : a.r; for (let s = 1; s < n; s++) gives[s] = habit(h, s * W, R, rng); for (let s = 0; s < n; s++) { h[s * W + gives[s]] -= 1; h[((s + 1) % n) * W + gives[s]] += 1; }
        const me = full(h, 0, R, need); let other = false; for (let s = 1; s < n && !other; s++) other = full(h, s * W, R, need); if (me || other) { got = me && other ? 0.5 + P.zweiter / 2 : me ? 1 : P.zweiter; got -= t * 0.0005 * (me ? 1 : -1); break; }
      }
      a.sum += got;
    }
    return arms.reduce((x, y) => (y.sum > x.sum ? y : x)).r;
  }
  const choose2 = (n, k) => { let x = 1; for (let i = 0; i < k; i++) x *= (n - i) / (i + 1); return x; };
  /** Mit Ziehstapel: Was ich weitergegeben habe, kommt erst nach dem Mischen wieder. Zählt, ob der Rest noch reicht. */
  function hopes(ranks, gab, need) { const have = {}; for (const r of ranks) have[r] = (have[r] || 0) + 1; const v = {}; for (const [r, h] of Object.entries(have)) { const gone = count(gab, r); const left = 4 - h - gone; const miss = Math.max(0, need - h); v[r] = left >= miss ? Math.log(choose2(left, miss)) - 1.6 * miss : -20 + h - gone; } return v; }
  /** Bei Folgen: Jede Karte zählt für alle Folgen, in die sie passt, und die mit den meisten Karten am stärksten. */
  function runs(cards, need, merk) {
    const at = (r) => '23456789TJQKA'.indexOf(r); const have = new Set(cards.map((c) => at(rank(c)))); const v = new Map(cards.map((c) => [c, 0]));
    for (let from = -1; from <= 13 - need; from++) { const span = Array.from({ length: need }, (_, k) => (from + k < 0 ? 12 : from + k)); const hit = span.filter((x) => have.has(x)).length; let p = 9 ** hit; for (const x of span) if (!have.has(x)) p *= 1 + 0.2 * Math.min(2, merk.bekam.slice(-8).filter((r) => at(r) === x).length); for (const c of cards) if (span.includes(at(rank(c)))) v.set(c, v.get(c) + p); }
    const twice = new Set(); for (const c of cards) { const r = rank(c); if (twice.has(r)) v.set(c, -1); twice.add(r); } return v;                                  // zwei gleiche nützen in einer Folge nichts
  }

  function master({ hand, give, merk, options, view, rng, ms, seat, legal }) {
    const bluff = legal.find((a) => a.id === 'finte'); if (bluff && options.fehlgriff !== 'nichts' && rng() < P.finte) return bluff.id;
    const real = hand.filter((c) => c[0] !== 'X'); const list = give.filter((a) => a.card[0] !== 'X'); if (!list.length) return give[0].id; const need = options.karten;
    if (options.sammeln === 'folge') { const v = runs(real, need, merk); return list.reduce((a, b) => (v.get(b.card) < v.get(a.card) ? b : a)).id; }
    if (!options.ziehen) {
      const n = view.seats.filter((s, i) => i === seat || s.idle !== 'over').length; const ranks = '23456789TJQKA'.slice(-n).split(''); const R = n; const num = (r) => (r === 'X' || ranks.indexOf(r) < 0 ? R : ranks.indexOf(r)); const jokers = options.joker;
      const deck = Array.from({ length: R + 1 }, (_, r) => (r === R ? jokers : need)); for (let j = 1; j <= jokers; j++) deck[j - 1] -= 1;   // jeder Joker ersetzt eine Karte eines anderen Werts
      const own = new Array(R + 1).fill(0); for (const c of hand) own[c[0] === 'X' ? R : num(rank(c))] += 1; const best = plan(own, { gab: merk.gab.map(num), bekam: merk.bekam.map(num) }, deck, R, n, need, rng, ms);
      const hit = best === null ? null : list.find((a) => num(rank(a.card)) === best); if (hit) return hit.id;
    }
    const v = hopes(real.map(rank), merk.gab, need); return list.reduce((a, b) => (v[rank(b.card)] < v[rank(a.card)] ? b : a)).id;
  }

  return {
    top: 4,
    choose({ view, legal, seat, level, rng, game, options, ms = 1200 }) {
      const sign = legal.find((a) => a.id === 'zeichen'); const give = legal.filter((a) => a.card); const { merk } = view; const z = game.ZEICHEN[options.art];
      const hand = view.zones.find((x) => x.owner === seat && x.kind === 'hand').cards.map((c) => c.id); const folge = options.sammeln === 'folge';
      const up = view.seats.some((s, i) => i !== seat && s.badges.some((b) => b.text.de === z.kurz.de));
      if (up || game.best(hand, options.karten, folge).length >= options.karten || !give.length) return sign.id;
      if (merk.impuls < game.LEICHTGLAEUBIG[level - 1]) return sign.id;                         // fällt auf die Finte herein
      if (level === 4) return master({ hand, give, merk, options, view, rng, ms, seat, legal });
      const bluff = legal.find((a) => a.id === 'finte'); if (bluff && rng() < 0.05) return bluff.id;

      if (level === 1 && rng() < 0.2) return rng.pick(give).id;
      const keep = game.best(hand, options.karten, folge); const loose = give.filter((a) => !keep.includes(a.card));
      if (!loose.length) return rng.pick(give).id;
      if (keep.length < 3 && merk.gab.length > 5 && rng() < 0.2) return rng.pick(give).id;         // sammeln zwei dasselbe Paar, kommt sonst nie jemand weiter
      if (folge || level < 3) {
        if (level === 1 || folge) return rng.pick(loose).id;
        const single = Math.min(...loose.map((a) => count(hand.map(rank), rank(a.card)))); return rng.pick(loose.filter((a) => count(hand.map(rank), rank(a.card)) === single)).id;
      }
      // Stufe 3: Was der Nachbar loswerden will, kommt eher noch einmal. Was ich weggegeben habe, sammelt vielleicht schon jemand.
      const ranks = hand.filter((c) => c[0] !== 'X').map(rank); const flow = merk.bekam.slice(-6); const sent = merk.gab.slice(-8);
      const worth = (r) => count(ranks, r) * 10 + count(flow, r) * 1.5 - count(sent, r) * 2;
      const list = give.filter((a) => a.card[0] !== 'X').map((a) => ({ a, v: worth(rank(a.card)) + rng() * 0.5 })).sort((x, y) => x.v - y.v);
      return list[0].a.id;
    },
  };
};
