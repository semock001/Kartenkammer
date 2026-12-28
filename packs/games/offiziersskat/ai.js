/*
 * KI für Bauernskat. Verteilt die verdeckten Karten zufällig, rechnet jede
 * Verteilung einige Stiche voraus (Alpha-Beta) und nimmt den Zug mit dem
 * besten Durchschnitt.
 *
 * Vor dem Spiel (Trumpf, Reizen, Kontra) spielt Stufe 3 viele Verteilungen schnell zu Ende und lässt das
 * Ergebnis vom Spiel selbst abrechnen, so stimmen alle Hausregeln. Stufe 1 und 2 schätzen nach den bekannten Karten.
 * Bei Null zählt nur, ob der Ansager einen Stich machen muss.
 */
export default (kit) => {
  const { suit, rank, eyes } = kit;
  const ORDER = { 7: 0, 8: 1, 9: 2, Q: 3, K: 4, T: 5, A: 6 };
  const PLAIN = { 7: 0, 8: 1, 9: 2, J: 3, Q: 4, K: 5, T: 6, A: 7 };
  const NULLS = { 7: 0, 8: 1, 9: 2, T: 3, J: 4, Q: 5, K: 6, A: 7 };
  const JACKS = { D: 0, H: 1, S: 2, C: 3 };
  const SUIT_INDEX = { C: 0, S: 1, H: 2, D: 3 };

  /** Karte → Farbgruppe (4 = Trumpf), Stärke, Augen und was sie ungefähr noch einbringt. */
  function encode(card, trump, jacks) {
    const j = jacks && trump !== 'N' && rank(card) === 'J'; const isTrump = j || suit(card) === trump; const e = eyes(card);
    const power = j ? 20 + JACKS[suit(card)] : (trump === 'N' ? NULLS : jacks ? ORDER : PLAIN)[rank(card)];
    return { id: card, group: isTrump ? 4 : SUIT_INDEX[suit(card)], power, eyes: e, worth: isTrump ? 3.2 + power * 0.18 : e === 11 ? 6 : e === 10 ? 1.5 : -0.3 };
  }

  /**
   * Ein Brett zum Rechnen: Je Seite Plätze mit der Karte oben und der darunter. Handkarten sind Plätze ohne Karte darunter.
   * lead ist die ausgespielte Karte des anderen und from ihr Platz. Die Karte darunter ist bis zum Ende des Stichs gesperrt.
   */
  function board(state, trump, me) {
    const jacks = state.opt?.jacks !== false; const code = (c) => (c ? encode(c, trump, jacks) : null); const top = [[], []]; const under = [[], []]; let est = 0;
    for (const s of [0, 1]) {
      for (const slot of state.slots[s]) { top[s].push(code(slot.top)); under[s].push(code(slot.under)); }
      for (const c of state.hand?.[s] || []) { top[s].push(code(c)); under[s].push(null); }
      for (const c of [...top[s], ...under[s]]) if (c) est += s === me ? c.worth : -c.worth;
    }
    let lead = null; let from = -1;
    if (state.trick.length) { const s = state.trick[0].seat; lead = code(state.trick[0].card); from = state.slots[s].findIndex((x) => !x.top && x.under); if (from < 0) { from = top[s].length; top[s].push(null); under[s].push(null); } }

    const moves = (s, led) => {
      const all = []; const must = []; const t = top[s];
      for (let i = 0; i < t.length; i++) { const c = t[i]; if (!c) continue; all.push(i); if (led && c.group === led.group) must.push(i); }
      return must.length ? must : all;
    };
    const beats = (c, led) => (c.group === led.group ? c.power > led.power : c.group === 4);
    /** Wert davon, dass s den Platz i spielt. Danach ist alles wieder wie vorher. */
    function value(s, i, led, at, depth, alpha, beta) {
      const c = top[s][i]; const w = s === me ? c.worth : -c.worth; let v; top[s][i] = null; est -= w;
      if (!led) v = search(1 - s, c, i, depth - 1, alpha, beta);      // Aufdecken passiert erst nach dem Stich, die Karte ist also noch gesperrt
      else {
        const o = 1 - s; const won = beats(c, led) ? s : o; const gain = (c.eyes + led.eyes) * (won === me ? 1 : -1); const a = under[s][i]; const b = under[o][at];
        top[s][i] = a; under[s][i] = null; top[o][at] = b; under[o][at] = null;
        v = gain + search(won, null, -1, depth - 1, alpha - gain, beta - gain);
        under[s][i] = a; under[o][at] = b; top[o][at] = null;
      }
      top[s][i] = c; est += w; return v;
    }
    function search(s, led, at, depth, alpha, beta) {
      if (depth <= 0 && !led) return est; const list = moves(s, led); if (!list.length) return 0;
      const max = s === me; let best = max ? -1e9 : 1e9;
      for (const i of list) {
        const v = value(s, i, led, at, depth, alpha, beta);
        if (max) { if (v > best) best = v; if (v > alpha) alpha = v; } else { if (v < best) best = v; if (v < beta) beta = v; }
        if (alpha >= beta) break;
      }
      return best;
    }

    /* Null: Schafft es der Ansager, unter allen Stichen zu bleiben? Zu viele Möglichkeiten zählen als halb geschafft. */
    let nodes = 0;
    function dodge(s, i, led, at, decl) {
      const c = top[s][i]; let v; top[s][i] = null; if (!led) v = escape(1 - s, c, i, decl); else {
        const o = 1 - s; const won = beats(c, led) ? s : o;
        if (won === decl) v = 0; else { const a = under[s][i]; const b = under[o][at]; top[s][i] = a; under[s][i] = null; top[o][at] = b; under[o][at] = null; v = escape(won, null, -1, decl); under[s][i] = a; under[o][at] = b; top[o][at] = null; }
      }
      top[s][i] = c; return v;
    }
    function escape(s, led, at, decl) {
      if (++nodes > 1500) return 0.5; const list = moves(s, led); if (!list.length) return 1; const t = top[s];
      // Der Ansager versucht zuerst die höchste Karte, die drunter bleibt, der andere spielt niedrig aus
      const rate_ = (c) => (s !== decl ? (led ? (beats(c, led) ? c.power : 40 - c.power) : c.power) : led && beats(c, led) ? 40 : led ? -c.power : c.power);
      list.sort((a, b) => rate_(t[a]) - rate_(t[b])); let best = s === decl ? 0 : 1;
      for (const i of list) { const v = dodge(s, i, led, at, decl); if (s === decl ? v > best : v < best) best = v; if (best === (s === decl ? 1 : 0)) break; }
      return best;
    }

    /** Ab hier zu Ende spielen, jede Karte depth weit vorausgerechnet. pick: Der erste Zug steht schon fest. */
    function run(who, led, at, depth, pick = -1) {
      const sum = [0, 0]; const tricks = [0, 0];
      for (;;) {
        const list = moves(who, led); if (!list.length) return { eyes: sum, tricks }; const sign = who === me ? 1 : -1;
        if (pick < 0) { [pick] = list; let best = -1e9; if (list.length > 1) for (const i of list) { const v = sign * value(who, i, led, at, depth, -1e9, 1e9); if (v > best) { best = v; pick = i; } } }
        const c = top[who][pick]; top[who][pick] = null; est -= sign * c.worth; const i = pick; pick = -1;
        if (!led) { led = c; at = i; who = 1 - who; continue; }
        const o = 1 - who; const won = beats(c, led) ? who : o; sum[won] += c.eyes + led.eyes; tricks[won]++;
        for (const [x, k] of [[who, i], [o, at]]) { top[x][k] = under[x][k]; under[x][k] = null; }
        who = won; led = null; at = -1;
      }
    }

    return {
      /** Karte → Wert für me, depth Karten weit gerechnet. */
      solve(depth) { return moves(me, lead).map((i) => [top[me][i].id, value(me, i, lead, from, depth, -1e9, 1e9)]); },
      /** Dasselbe für Null: 1 heißt, der Ansager kommt durch. */
      solveNull(decl) { return moves(me, lead).map((i) => { nodes = 0; return [top[me][i].id, dodge(me, i, lead, from, decl)]; }); },
      escapes(s, decl) { nodes = 0; return escape(s, null, -1, decl); },
      /** Spielt zügig zu Ende, s spielt aus. Liefert Augen und Stiche je Seite. */
      finish: (s, depth) => run(s, null, -1, depth),
      /** Wie solve, aber jede Karte wird bis zum letzten Stich weitergespielt und mit worth(eigene, fremde Augen) bewertet. Danach ist alles wieder wie vorher. */
      rollout(depth, worth) {
        const keep = [top[0].slice(), top[1].slice(), under[0].slice(), under[1].slice(), est];
        return moves(me, lead).map((i) => {
          const c = top[me][i]; const r = run(me, lead, from, depth, i); [0, 1].forEach((s) => { keep[s].forEach((x, k) => { top[s][k] = x; }); keep[s + 2].forEach((x, k) => { under[s][k] = x; }); }); est = keep[4];
          return [c.id, worth(r.eyes[me], r.eyes[1 - me])];
        });
      },
    };
  }

  /* ---------------------------------------------------------------- Vor dem Spiel */
  /** Grobe Güte der bekannten Karten für einen Trumpf. */
  function handValue(cards, trump, jacks = true) {
    let v = 0;
    for (const c of cards) {
      const e = encode(c, trump, jacks); const top = jacks ? 6 : 7;
      if (e.group === 4) v += e.power >= 20 ? 3.4 + (e.power - 20) * 0.5 : 2 + (e.power === top ? 1 : e.power === top - 1 ? 0.7 : 0);
      else v += e.power === top ? 2 : e.power === top - 1 ? 0.8 : 0;
    }
    return trump === 'G' ? v * 1.02 - 1.2 : v;
  }
  /** Was seat von sich und was alle vom anderen sehen. */
  const known = (state, seat, viewer) => [...state.slots[seat].filter((x) => x.top && x.open).map((x) => x.top), ...(state.hand && seat === viewer ? state.hand[seat].slice(0, state.sicht[seat]) : [])];
  const allCards = (state, s) => [...state.slots[s].flatMap((x) => [x.top, x.under]), ...(state.hand?.[s] || [])].filter(Boolean);

  /**
   * Durchschnittliches Ergebnis (eigene Punkte minus die des anderen) für mehrere Vorhaben { trump, decl }, alle an denselben
   * Verteilungen gemessen. mark: Kontra-Stand, bid: Reizwert.
   */
  function forecast({ sample, game }, seat, plans, ms, max = 60) {
    const sums = plans.map(() => 0); const end = performance.now() + ms; let n = 0;
    while (n < max && (n < 4 || performance.now() < end)) {
      const s = sample(); const played = [allCards(s, 0), allCards(s, 1)]; const done = new Map();
      plans.forEach(({ trump, decl, bid, kontra = 1 }, k) => {
        const first = 1 - s.dealer; const key = trump === 'N' ? `N${decl}` : trump;
        if (!done.has(key)) { const b = board({ ...s, trick: [] }, trump, seat); if (trump === 'N') { const ok = b.escapes(first, decl) >= 1; done.set(key, { eyes: [60, 60], tricks: [0, 1].map((x) => ((x === decl) === ok ? 0 : 1)) }); } else done.set(key, b.finish(first, 2)); }
        const r = game.result({ ...s, ...done.get(key), phase: 'end', trump, declarer: decl, kontra, played, bid: bid ? { value: bid } : undefined, foul: null });
        sums[k] += r.points[seat] - r.points[1 - seat];
      });
      n++;
    }
    return sums.map((x) => x / n);
  }

  /** Bestes Spiel nach Augenmaß, für Stufe 1 und 2. */
  function guess(state, seat, list, rng, blur) {
    const jacks = state.opt?.jacks !== false; const mine = known(state, seat, seat); const theirs = known(state, 1 - seat, seat); let best = null;
    for (const t of list) { if (t === 'N') continue; const v = handValue(mine, t, jacks) - (theirs.length > 4 ? 0.7 * handValue(theirs, t, jacks) : 0) + rng() * blur; if (!best || v > best.v) best = { t, v }; }
    return best;
  }

  /** Wie weit lohnt es sich mitzubieten? */
  function bidding(job) {
    const { legal, seat, level, rng, sample, game } = job; const state = sample(); const yes = legal[0].id; const no = legal[1].id; const at = yes === 'halten' ? state.bid.value : Number(yes.slice(4));
    const list = game.games({ ...state, bid: { value: at } });
    if (level < 3) { const { t, v } = guess(state, seat, list, rng, level === 1 ? 5 : 0.5); const reach = game.BASE[t] * (v > 7 ? 3 : 2); return v > 2.5 && at <= reach ? yes : no; }
    const plans = [seat, 1 - seat].flatMap((decl) => list.map((trump) => ({ trump, decl, bid: at }))); const r = forecast(job, seat, plans, 130);
    const mine = Math.max(...r.slice(0, list.length)); const theirs = Math.min(...r.slice(list.length)); return mine > theirs ? yes : no;
  }

  return {
    /* Für Messungen */
    board, forecast,

    choose(job) {
      const { view, legal, seat, level, rng, sample, game } = job;
      if (view.phase === 'reizen') return bidding(job);
      const state = sample(); const bid = state.bid?.value || 0;
      if (view.phase === 'trump') {
        if (level === 1 && rng() < 0.4) return rng.pick(legal.slice(0, 4)).id;
        const list = legal.map((a) => a.id.slice(6)); if (level < 3) return `trump:${guess(state, seat, list, rng, level === 1 ? 2 : 0.2).t}`;
        const r = forecast(job, seat, list.map((trump) => ({ trump, decl: seat, bid })), 160); return legal[r.indexOf(Math.max(...r))].id;
      }
      if (view.phase === 'kontra' || view.phase === 're') {
        const { trump, declarer } = state;
        if (level === 3 || trump === 'N') { const [v] = forecast(job, seat, [{ trump, decl: declarer, bid }], level === 3 ? 160 : 60); return v > (level === 1 ? 20 : 0) ? legal[0].id : 'weiter'; }
        const jacks = state.opt?.jacks !== false; const edge = handValue(known(state, seat, seat), trump, jacks) - handValue(known(state, 1 - seat, seat), trump, jacks) * (state.hand ? 1.6 : 1);
        const limit = view.phase === 'kontra' ? 3 : 4;
        return edge > limit + (level === 1 ? 2 : 0) ? legal[0].id : 'weiter';
      }
      if (legal.length === 1) return legal[0].id;
      if (level === 1 && rng() < 0.25) return rng.pick(legal).id;

      const left = kit.sum([0, 1], (s) => allCards(state, s).length); const nul = state.trump === 'N';
      const hidden = kit.sum(state.slots.flat(), (x) => (x.under ? 1 : 0)) + (state.hand?.[1 - seat].length || 0);
      const samples = hidden === 0 ? 1 : level === 1 ? 2 : level === 2 ? 8 : 60;
      const depth = hidden === 0 && left <= 12 ? 30 : level === 1 ? 2 : level === 2 ? 4 : state.hand && left > 20 ? 5 : 6;
      const until = performance.now() + 150;
      // Zählen nicht die Augen selbst, ist vor allem wichtig, ob es für 61 und für Schneider reicht
      const goal = seat === state.declarer ? 61 : 60; const [have, his] = [state.eyes[seat], state.eyes[1 - seat]];
      const worth = (a, b) => (state.opt?.augen ? a - b : (a - b) * 0.4 + (have + a >= goal ? 60 : 0) + (his + b <= 30 ? 25 : 0) - (have + a <= 30 ? 25 : 0));
      const sums = new Map(legal.map((a) => [a.card, 0]));
      for (let n = 0; n < samples; n++) {
        const b = board(n ? sample() : state, state.trump, seat);
        for (const [card, v] of nul ? b.solveNull(state.declarer) : level === 3 && depth < 30 ? b.rollout(2, worth) : b.solve(depth)) sums.set(card, sums.get(card) + (nul && seat !== state.declarer ? -v : v));
        if (performance.now() > until) break;
      }
      let best = legal[0];
      for (const a of legal) if (sums.get(a.card) > sums.get(best.card)) best = a;
      return best.id;
    },
  };
};
