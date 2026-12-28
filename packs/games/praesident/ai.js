/*
 * KI für Präsident. Stufe 1 legt immer das Niedrigste, was geht, und reißt dabei Paare auseinander.
 * Stufe 2 hält gleiche Karten zusammen und spart hohe Karten. Stufe 3 spielt jede Möglichkeit
 * in vielen denkbaren Verteilungen bis zum Rundenende durch und nimmt die mit dem besten Platz.
 *
 * Zum Durchspielen genügt je Sitz die Anzahl der Karten pro Wert (Farben sind egal). i ist der
 * Platz im Wert 3 bis 2 (0 bis 12), h die Höhe, bei einer Revolution also umgekehrt.
 *
 * Mit Hausregeln, die mehr als die Anzahl brauchen (Joker, Reihen, Farbzwang, Abräumen …), rechnet sie stattdessen mit den
 * echten Regeln aus game.js voraus. Das ist langsamer, dafür versteht sie so jede Kombination davon.
 */
export default (kit) => {
  const { rank } = kit;

  function world(state, game) {
    const c = state.hands.map((h) => { const a = Array(13).fill(0); for (const x of h) a[game.ORDER.indexOf(rank(x))] += 1; return a; });
    const t = state.top;
    return { c, left: state.hands.map((h) => h.length), top: t && { i: game.ORDER.indexOf(rank(t.cards[0])), n: t.cards.length, seat: t.seat }, passed: state.passed.slice(), turn: state.turn, order: state.order.slice(), flip: state.umgedreht, vier: state.vier, wieder: state.wieder };
  }
  const high = (w, i) => (w.flip ? 12 - i : i);

  /** Vernünftiger Zug nach Faustregeln: { i, n } oder null (passen). rng streut ein wenig. */
  function habit(w, s, rng) {
    const c = w.c[s]; const own = []; for (let i = 0; i < 13; i++) if (c[i]) own.push(i); own.sort((a, b) => high(w, a) - high(w, b));
    if (!w.top) {
      if (own.length === 1) return { i: own[0], n: c[own[0]] };
      const quad = own.find((i) => c[i] === 4 && w.vier === 'raeumen'); if (quad !== undefined && own.length === 2) return { i: quad, n: 4 };
      if (own.length === 2 && high(w, own[1]) >= 11) return { i: own[1], n: c[own[1]] };   // erst sichern, dann mit dem Rest fertig werden
      const pick = rng && rng() < 0.15 ? 1 : 0; const i = own[pick]; return { i, n: c[i] };
    }
    const { n } = w.top; const beat = high(w, w.top.i); let best = null; let cost = 99; let near = 99;
    for (let k = 0; k < w.left.length; k++) if (k !== s && w.left[k]) near = Math.min(near, w.left[k]);
    for (const i of own) {
      const quad = w.vier === 'raeumen' && c[i] === 4; if (quad && (w.left[s] <= 8 || near <= 3) && n < 4) { if (6 < cost) { cost = 6; best = { i, n: 4 }; } }
      if (c[i] < n || high(w, i) <= beat || (quad && n < 4)) continue;
      if (c[i] === w.left[s] && c[i] === n) return { i, n };
      const x = high(w, i) * 0.6 + (c[i] > n ? 3.2 : 0) + (high(w, i) >= 11 ? 3 : 0); if (x < cost) { cost = x; best = { i, n }; }
    }
    const limit = 8.2 + (near <= 3 ? 4 : 0) + (own.length <= 3 ? 3 : 0) + (rng ? (rng() - 0.5) * 3 : 0);
    return cost <= limit ? best : null;
  }

  function next(w) {
    const n = w.left.length;
    for (let k = 1; k <= n; k++) {
      const s = (w.turn + k) % n;
      if (s === w.top.seat) { clear(w); return; }
      if (w.left[s] && !w.passed[s]) { w.turn = s; return; }
    }
  }
  function clear(w) { const n = w.left.length; let s = w.top.seat; for (let k = 0; k < n && !w.left[s]; k++) s = (s + 1) % n; w.top = null; w.passed.fill(false); w.turn = s; }
  /** Führt einen Zug aus. true, wenn die Runde vorbei ist. */
  function step(w, m) {
    const s = w.turn; if (!m) { w.passed[s] = true; next(w); return false; }
    w.c[s][m.i] -= m.n; w.left[s] -= m.n; w.top = { i: m.i, n: m.n, seat: s }; if (w.wieder) w.passed.fill(false);
    if (m.n === 4 && w.vier === 'revolution') w.flip = !w.flip;
    if (!w.left[s]) { w.order.push(s); const rest = w.left.map((_, k) => k).filter((k) => w.left[k]); if (rest.length === 1) { w.order.push(rest[0]); return true; } }
    if (m.n === 4 && w.vier === 'raeumen') clear(w); else next(w);
    return false;
  }
  const copy = (w) => ({ ...w, c: w.c.map((a) => a.slice()), left: w.left.slice(), top: w.top && { ...w.top }, passed: w.passed.slice(), order: w.order.slice() });

  /** Welche k Karten gibt man zurück? Niedrige Einzelkarten zuerst, Paare bleiben zusammen. */
  function spare(state, seat, k, game, level) {
    const hand = state.hands[seat].slice(); const out = [];
    for (let n = 0; n < k; n++) {
      const worth = (c) => (game.isJoker(c) ? 30 : game.at(c)) + (level > 1 ? [0, 0, 4.5, 6, 12][Math.min(4, hand.filter((x) => rank(x) === rank(c)).length)] : 0);
      const c = hand.reduce((a, x) => (worth(x) < worth(a) ? x : a)); out.push(c); hand.splice(hand.indexOf(c), 1);
    }
    return out;
  }

  /* ---------------------------------------------------------------- */
  /* Mit Hausregeln: Vorausrechnen mit den echten Regeln                */
  /* ---------------------------------------------------------------- */
  const light = (s) => ({ ...s, hands: s.hands.map((h) => h.slice()), pile: s.pile.slice(-2), passed: s.passed.slice(), order: s.order.slice(), unten: s.unten.slice(), wahl: s.wahl.map(() => []), neu: s.neu.map(() => []), known: null });

  /** Vernünftige Kombination nach Faustregeln oder null (passen). */
  function usual(game, s, seat, dice, list = game.combos(s, seat)) {
    if (!list.length) return null; const hand = s.hands[seat]; const goal = game.target(s); const r = game.rules(s); const count = Array(14).fill(0); for (const c of hand) count[game.at(c)] += 1;
    let near = 99; for (let k = 0; k < s.hands.length; k++) if (k !== seat && s.hands[k].length) near = Math.min(near, s.hands[k].length);
    const bad = r.ende === 'alles' ? 0 : hand.filter((c) => game.spoils(s, { cards: [c] })).length; let best = null; let top = -1e9; const kinds = count.filter(Boolean).length;
    for (const m of list) {
      const rest = hand.length - m.n; const spoilt = bad ? m.cards.filter((c) => game.spoils(s, { cards: [c] })).length : 0; const wild = m.i < 13 ? m.cards.filter(game.isJoker).length : 0;
      const h = game.hi(s, m.i) + (m.art === 'reihe' ? (m.n - 1) * (s.umgedreht ? -0.5 : 0.5) : 0); const bomb = m.art === 'satz' && m.n >= 4;
      if (!rest) { if (spoilt) { if (-60 > top) { top = -60; best = m; } continue; } return m; }
      let torn = 0; if (m.art === 'satz') { if (m.i < 13 && count[m.i] > m.n - wild) torn = 3; } else for (let k = m.i; k < m.i + m.n; k++) if (count[k] > 1) torn += 1.4;
      let v = -torn - wild * 4 + (dice ? dice() * 1.2 : 0); if (bad && rest <= bad - spoilt) v -= 14; if (spoilt && hand.length < 8) v += 2.5;
      if (!goal) {
        v += m.n * 2.6 - h * 0.75; if (bomb) v -= hand.length > 8 ? 6 : 0;
        if (kinds === 2 && m.art === 'satz' && rest === hand.length - count[m.i] && h >= 11) v += 14;            // erst sichern, dann mit dem Rest fertig werden
      } else v += 9.5 - h * 0.6 - (h >= 11 ? 3 : 0) + (m.n - goal.n) * 0.8 + (bomb && hand.length > 8 && near > 3 ? -5 : 0) + (near <= 3 ? 4 : 0) + (kinds <= 3 ? 3 : 0) + (r.raeumt !== 'keine' && (m.i === 5 || m.i >= 11) ? 1.5 : 0) + (r.gleich === 'aussetzen' && m.i === goal.i ? 1 : 0);
      if (v > top) { top = v; best = m; }
    }
    return goal && top < 0 ? null : best;
  }
  /** Spielt nach Faustregeln weiter, bis der Platz von seat feststeht. */
  function playOn(game, s, seat, dice) {
    for (let g = 0; g < 400 && s.phase !== 'ende' && s.hands[seat].length; g++) {
      if (s.phase === 'raeumen') game.lead(s, game.nextLead(s));
      else if (s.phase === 'gabe') game.hand7(s, spare(s, s.gabe.seat, s.gabe.n, game, 2), null);
      else { const who = s.turn; const m = usual(game, s, who, dice); if (m) game.put(s, who, m, null); else if (s.top) { s.passed[who] = true; game.advance(s); } else return 0; }
    }
    const n = s.hands.length; const at = s.order.indexOf(seat); const low = s.unten.indexOf(seat); return at >= 0 ? n - 1 - at + (at ? 0 : 0.4) : low >= 0 ? low : 0;
  }
  /** Eine Kombination als Aktion. */
  const actionOf = (legal, m) => (!m ? 'passen' : legal.find((a) => a.card === m.cards[0] && (m.art === 'reihe' ? a.id === `reihe:${a.card}:${m.i}:${m.n}` : a.id === `leg:${a.card}:${m.n}` || a.id === `leg:${a.card}:${m.n}:${m.i}`))?.id || legal.find((a) => a.cards && a.cards.length === m.n && m.cards.every((c) => a.cards.includes(c)))?.id);

  function general({ state, seat, level, rng, legal, game, sample, ms }) {
    const all = game.combos(state, seat); const may = legal.some((a) => a.id === 'passen');
    if (level === 1) {
      if (may && rng() < 0.12) return 'passen';
      const list = all.filter((m) => m.n < 4 || m.art === 'reihe' || state.top).sort((a, b) => game.hi(state, a.i) - game.hi(state, b.i) || a.n - b.n); const m = rng() < 0.75 ? list[0] : rng.pick(all); return actionOf(legal, m || all[0]);
    }
    const plain = usual(game, state, seat, null, all); if (level === 2) return actionOf(legal, plain || (may ? null : all[0]));
    // Stufe 3: die aussichtsreichsten Möglichkeiten durchspielen
    let options = all; if (options.length > 9) { const s = new Set(plain ? [plain] : []); for (const m of [...all].sort((a, b) => b.n - a.n || game.hi(state, a.i) - game.hi(state, b.i))) if (s.size < 9) s.add(m); options = [...s]; }
    if (may) options = [null, ...options]; if (options.length === 1) return actionOf(legal, options[0]);
    const score = options.map((m) => (m === plain ? 0.6 : 0)); const end = performance.now() + (level > 3 ? ms : 130);
    for (let rounds = 0; rounds < (level > 3 ? 20000 : 400) && (rounds < 6 || performance.now() < end); rounds++) {
      const base = sample(); const seed = Math.floor(rng() * 2 ** 31);
      options.forEach((m, k) => { const s = light(base); const dice = kit.makeRng(seed); if (m) game.put(s, seat, { ...m, cards: m.cards.slice() }, null); else { s.passed[seat] = true; game.advance(s); } score[k] += playOn(game, s, seat, dice); });
    }
    let best = 0; for (let k = 1; k < options.length; k++) if (score[k] > score[best] + 1e-9) best = k;
    return actionOf(legal, options[best]);
  }

  /* ---------------------------------------------------------------- */
  /* Stufe 4: Suchbaum über gedachte Verteilungen, zu zweit genau        */
  /* ---------------------------------------------------------------- */
  /** Alle Züge des Sitzes, der dran ist: Wert * 8 + Anzahl, 0 heißt passen. */
  function moves(w, out) {
    const c = w.c[w.turn]; let n = 0; const { top } = w; if (!top) { for (let i = 0; i < 13; i++) for (let k = c[i]; k > 0; k--) out[n++] = i * 8 + k; return n; }
    const beat = high(w, top.i); for (let i = 0; i < 13; i++) { if (c[i] >= top.n && high(w, i) > beat) out[n++] = i * 8 + top.n; if (c[i] >= 4 && w.vier === 'raeumen' && (top.n !== 4 || high(w, i) <= beat)) out[n++] = i * 8 + 4; } out[n++] = 0; return n;
  }
  const unpack = (m) => (m ? { i: m >> 3, n: m & 7 } : null);

  /** Sind nur noch zwei dabei, kennt jeder die Karten des anderen. Wird der, der dran ist, vor dem anderen fertig? null: zu viele Möglichkeiten. */
  function duel(w0, most) {
    const memo = new Map(); let nodes = 0; const code = (c) => { let x = 0; for (let i = 0; i < 13; i++) x = x * 5 + c[i]; return x; }; const quad = w0.vier === 'raeumen'; const twist = w0.vier === 'revolution';
    /** c: Karten dessen, der dran ist, d: die des anderen, ti, tn: was liegt (tn 0: nichts). */
    function wins(c, d, left, ti, tn, flip) {
      if (++nodes > most) return null; const key = `${code(c)},${code(d)},${ti * 8 + tn}${flip ? 'f' : ''}`; const old = memo.get(key); if (old !== undefined) return old; const h = (i) => (flip ? 12 - i : i); let open = false; let won = false;
      const list = []; for (let i = 0; i < 13; i++) if (c[i]) { if (!tn) for (let k = c[i]; k > 0; k--) list.push([i, k]); else { if (c[i] >= tn && h(i) > h(ti)) list.push([i, tn]); if (c[i] === 4 && quad && (tn !== 4 || h(i) <= h(ti))) list.push([i, 4]); } }
      list.sort((a, b) => (tn ? h(a[0]) - h(b[0]) : b[1] - a[1] || h(a[0]) - h(b[0])));
      for (const [i, k] of list) { if (k === left) { won = true; break; } const e = c.slice(); e[i] -= k; const v = k === 4 && quad ? wins(e, d, left - k, 0, 0, flip) : flipWin(wins(d, e, size(d), i, k, twist && k === 4 ? !flip : flip)); if (v) { won = true; break; } if (v === null) open = true; }
      if (!won && tn) { const v = flipWin(wins(d, c, size(d), 0, 0, flip)); if (v) won = true; else if (v === null) open = true; }
      const out = won ? true : open ? null : false; if (out !== null) memo.set(key, out); return out;
    }
    const flipWin = (v) => (v === null ? null : !v); const size = (c) => { let n = 0; for (let i = 0; i < 13; i++) n += c[i]; return n; };
    return (w) => { const a = w.turn; const b = w.left.findIndex((n, s) => n && s !== a); return wins(w.c[a], w.c[b], w.left[a], w.top ? w.top.i : 0, w.top ? w.top.n : 0, w.flip); };
  }

  /**
   * Suchbaum nach Informationsmengen: Jeder Durchgang nimmt eine neue gedachte Verteilung und geht im selben Baum ein Stück tiefer. Jeder Sitz sucht darin
   * seinen eigenen Platz. Am Rand des Baums geht es mit den Faustregeln weiter. Liefert die Züge der Wurzel mit Zahl der Besuche und Schnitt.
   */
  function tree(draw, seat, rng, ms, most) {
    const root = { n: 0, kids: new Map() }; const until = performance.now() + ms; const LIST = Array.from({ length: 60 }, () => new Int16Array(40)); let rounds = 0;
    while (rounds < most && (rounds < 60 || performance.now() < until)) {
      const w = draw(); const dice = kit.makeRng(Math.floor(rng() * 2 ** 31)); let node = root; const path = []; let over = false; rounds += 1;
      for (let depth = 0; depth < 60 && !over; depth++) {
        const who = w.turn; const list = LIST[depth]; const n = moves(w, list); if (n === 1) { over = step(w, unpack(list[0])); continue; }   // nur eine Möglichkeit: kein eigener Knoten
        if (node.usual === undefined) { const h = habit(w, who, null) || (w.top ? null : { i: list[0] >> 3, n: list[0] & 7 }); node.usual = h ? h.i * 8 + h.n : 0; }
        let best = null; let top = -1e9; let move = -1; const mean = node.n ? node.sum / node.n : 0.5; const log = Math.log(node.n + 1);
        for (let k = 0; k < n; k++) { const m = list[k]; const kid = node.kids.get(m); const v = !kid ? mean + (m === node.usual ? 0.25 : -T4.shy) + T4.reach * Math.sqrt(log / 2) + dice() * 1e-3 : kid.w / kid.v + T4.reach * Math.sqrt(log / kid.v); if (v > top) { top = v; best = kid; move = m; } }
        const fresh = !best; if (fresh) { best = { n: 0, sum: 0, v: 0, w: 0, kids: new Map() }; node.kids.set(move, best); } path.push([node, best, who]); over = step(w, unpack(move)); node = best; if (fresh) break;
      }
      for (let g = 0; g < 400 && !over; g++) over = step(w, habit(w, w.turn, dice));
      const N = w.left.length; for (const [up, kid, who] of path) { const place = w.order.indexOf(who); const v = place < 0 ? 0 : (N - 1 - place) / (N - 1); up.n += 1; up.sum = (up.sum || 0) + v; kid.v += 1; kid.w += v; }
    }
    return [...root.kids].map(([m, k]) => ({ m, v: k.v, mean: k.w / k.v })).sort((a, b) => b.v - a.v);
  }
  const T4 = { reach: 0.35, shy: 0.05 };

  return {
    top: 4,
    choose({ seat, level = 2, rng, legal, game, sample, ms = 400, options: opts }) {
      const state = sample();
      if (state.phase === 'gabe') { const want = spare(state, seat, state.gabe.n, game, level); const have = state.wahl[seat]; const wrong = have.find((c) => !want.includes(c)); const more = want.find((c) => !have.includes(c)); return wrong || more ? `wahl:${wrong || more}` : 'geben'; }
      if (state.phase === 'geben') {
        const k = state.tausch.find((t) => t.an === seat && !t.fertig).karten.length; const want = spare(state, seat, k, game, level); const have = state.wahl[seat];
        const swap = level > 2 && have.find((c) => !want.includes(c));   // nur der Tippgeber korrigiert, was schon gewählt ist
        const more = have.length < k && want.find((c) => !have.includes(c)); return swap || more ? `wahl:${swap || more}` : 'geben';
      }
      if (state.schlicht === false) return general({ state, seat, level, rng, legal, game, sample, ms });
      const hand = state.hands[seat]; const idOf = (m) => (m ? `leg:${(state.muss && rank(state.muss) === game.ORDER[m.i] && state.muss) || hand.find((c) => rank(c) === game.ORDER[m.i])}:${m.n}` : 'passen');
      const all = game.plays(state, seat).map(({ r, n }) => ({ i: game.ORDER.indexOf(r), n })); const w = world(state, game);
      if (level === 1) {
        if (state.top && rng() < 0.12) return 'passen';
        const low = all.filter((m) => m.n < 4 || state.top?.cards.length === 4).sort((a, b) => high(w, a.i) - high(w, b.i) || a.n - b.n)[0] || all[0]; return idOf(!state.top && rng() < 0.5 ? { i: low.i, n: w.c[seat][low.i] } : low);
      }
      if (level === 2) return idOf(habit(w, seat, null) || (state.top ? null : all[0]));

      const options = state.top ? [null, ...all] : all; if (options.length === 1) return idOf(options[0]);
      if (level > 3) {
        const pr = opts?.probe?.[level] || {}; Object.assign(T4, { reach: 0.35, shy: 0.05 }, pr);
        if (w.left.filter(Boolean).length === 2 && !pr.noduel) { const see = duel(w, 150000); for (const m of [...options].reverse()) { const x = copy(w); const over = step(x, m); const v = over ? true : x.turn === seat ? see(x) : see(x) === false; if (v) return idOf(m); } }
        if (!pr.flat) { const got = tree(() => world(sample(), game), seat, rng, pr.ms || ms, 30000); return idOf(unpack(got[0].m)); }
        ms = pr.ms || ms;
      }
      const score = options.map(() => 0); const n = w.left.length; const end = performance.now() + (level > 3 ? ms : 140); let rounds = 0;
      for (; rounds < (level > 3 ? 20000 : 400) && (rounds < 12 || performance.now() < end); rounds++) {
        const base = world(sample(), game); const seed = Math.floor(rng() * 2 ** 31);
        options.forEach((m, k) => {
          const x = copy(base); const dice = kit.makeRng(seed); let over = step(x, m);
          for (let g = 0; g < 400 && !over && x.left[seat]; g++) over = step(x, habit(x, x.turn, dice));
          const place = x.order.indexOf(seat); score[k] += n - 1 - (place < 0 ? n - 1 : place) + (place === 0 ? 0.4 : 0);
        });
      }
      let best = 0; for (let k = 1; k < options.length; k++) if (score[k] > score[best] + 1e-9) best = k;
      return legal.some((a) => a.id === idOf(options[best])) ? idOf(options[best]) : idOf(all[0]);
    },
  };
};
