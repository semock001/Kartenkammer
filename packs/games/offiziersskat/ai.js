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
  /** Uhr für alle Zeitgrenzen. Mit der Stellschraube fix steht sie still: Dann zählen feste Stückzahlen, und gleiche Lagen ergeben gleiche Züge (Tests, Messungen). */
  let frozen = false; const clock = () => (frozen ? 0 : performance.now());
  function freeze(rng, what) { frozen = true; let h = 2166136261; const text = JSON.stringify(what); for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619); rng.state = h; }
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
    const sums = plans.map(() => 0); const end = clock() + ms; let n = 0;
    while (n < max && (n < 4 || clock() < end)) {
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
    const plans = [seat, 1 - seat].flatMap((decl) => list.map((trump) => ({ trump, decl, bid: at }))); const r = job.see ? outlook(job, seat, plans, job.see) : forecast(job, seat, plans, 130);
    const mine = Math.max(...r.slice(0, list.length)); const theirs = Math.min(...r.slice(list.length)); return mine > theirs ? yes : no;
  }

  /* ---------------------------------------------------------------- Profi */
  /*
   * Derselbe Gedanke wie oben, aber auf Zahlen: Jede Karte ist ein Bit, nach Farbgruppe und Stärke sortiert (Gruppe 4 ist Trumpf).
   * below nennt die Karte unter einer Karte. Eine Stellung ist damit durch die offenen Karten beider Seiten bestimmt, und ein
   * Stellungsspeicher spart das doppelte Rechnen. So reicht die Vorausrechnung etwa doppelt so weit.
   */
  let GRP; let EYE; let WORTH; let OVER; let GM; let bitOf; const decks = {};
  const top = (x) => 31 - Math.clz32(x);
  function sortDeck(trump, jacks) {
    const key = `${trump}${jacks}`;
    if (!decks[key]) {
      const d = decks[key] = { GRP: new Uint8Array(32), EYE: new Uint8Array(32), WORTH: new Float64Array(32), OVER: new Int32Array(32), GM: new Int32Array(5), bitOf: {} };
      const cards = ['C', 'S', 'H', 'D'].flatMap((s) => [...'789TJQKA'].map((r) => encode(`${s}${r}.0`, trump, jacks))).sort((a, b) => a.group - b.group || a.power - b.power);
      cards.forEach((c, i) => { d.bitOf[c.id] = i; d.GRP[i] = c.group; d.EYE[i] = c.eyes; d.WORTH[i] = c.worth; d.GM[c.group] |= 1 << i; });
      for (let i = 0; i < 32; i++) d.OVER[i] = d.GM[d.GRP[i]] & (i === 31 ? 0 : -1 << (i + 1));
    }
    ({ GRP, EYE, WORTH, OVER, GM, bitOf } = decks[key]);
  }
  const open_ = new Int32Array(2); const buried = new Int32Array(2); const real = new Int8Array(32); const blank = new Int8Array(32).fill(-1); let below = real; let hero = 0; let est_ = 0; let work = 0; let bell = 0;
  const CELLS = 1 << 17; const cellA = new Int32Array(CELLS); const cellB = new Int32Array(CELLS); const cellTag = new Int32Array(CELLS); const cellVal = new Float64Array(CELLS); const cellMove = new Int8Array(CELLS); let world = 1;
  const LATE = { late: true }; const PLY = Array.from({ length: 40 }, () => new Int8Array(16)); const RATE = Array.from({ length: 40 }, () => new Float64Array(16));
  const sortIn = (list, rate, n, c, r) => { let k = n; while (k > 0 && rate[k - 1] < r) { list[k] = list[k - 1]; rate[k] = rate[k - 1]; k--; } list[k] = c; rate[k] = r; };
  /** Vorsprung an Augen für hero ab hier, wenn beide alles sehen; nach depth Karten wird geschätzt. s spielt aus. */
  function outplay(s, alpha, beta, depth, ply) {
    const mine = open_[s]; if (!mine) return 0; if (depth <= 0) return est_;
    if ((++work & 2047) === 0 && clock() > bell) throw LATE;
    const cell = ((Math.imul(open_[0], 0x9e3779b1) ^ Math.imul(open_[1], 0x85ebca77)) >>> 15) ^ (s * 0x1555); const tag = world * 256 + depth * 8 + s * 4; let hint = -1; const a0 = alpha; const b0 = beta;
    if (cellA[cell] === open_[0] && cellB[cell] === open_[1] && (cellTag[cell] >> 8) === world && (cellTag[cell] >> 2 & 1) === s) {
      hint = cellMove[cell]; if ((cellTag[cell] >> 3 & 31) === depth) { const kind = cellTag[cell] & 3; const v = cellVal[cell]; if (kind === 3 || (kind === 1 && v >= beta) || (kind === 2 && v <= alpha)) return v; }
    }
    const max = s === hero; const sign = max ? 1 : -1; const his = open_[1 - s]; const list = PLY[ply]; const rate = RATE[ply]; let n = 0; let last = -1;
    for (let m = mine; m;) {
      const c = top(m); m ^= 1 << c; if (last >= 0 && GRP[last] === GRP[c] && EYE[last] === EYE[c] && below[last] < 0 && below[c] < 0 && !(OVER[c] & ~OVER[last] & (his | buried[1 - s]))) { last = c; continue; } last = c;
      const g = GRP[c]; const follow = his & GM[g]; const beaten = follow ? (follow & OVER[c]) !== 0 : g !== 4 && (his & GM[4]) !== 0;
      sortIn(list, rate, n++, c, c === hint ? 1000 : beaten ? -EYE[c] - (g === 4 ? 4 : 0) : 20 + EYE[c] - (g === 4 ? 3 : 0));
    }
    let best = max ? -1e9 : 1e9; let move = -1;
    for (let k = 0; k < n; k++) {
      const c = list[k]; const w = sign * WORTH[c]; open_[s] ^= 1 << c; est_ -= w; const v = answer(1 - s, c, alpha, beta, depth - 1, ply + 1); open_[s] ^= 1 << c; est_ += w;
      if (max) { if (v > best) { best = v; move = c; } if (v > alpha) alpha = v; } else { if (v < best) { best = v; move = c; } if (v < beta) beta = v; }
      if (alpha >= beta) break;
    }
    cellA[cell] = open_[0]; cellB[cell] = open_[1]; cellTag[cell] = tag | (best <= a0 ? 2 : best >= b0 ? 1 : 3); cellVal[cell] = best; cellMove[cell] = move;
    return best;
  }
  /** Dasselbe, wenn c schon liegt und s antwortet. Danach werden die Karten darunter umgedreht. */
  function answer(s, c, alpha, beta, depth, ply) {
    const g = GRP[c]; const can = open_[s] & GM[g] || open_[s]; const o = 1 - s; const max = s === hero; const sign = max ? 1 : -1; const list = PLY[ply]; const rate = RATE[ply]; let n = 0; let last = -1; const his = open_[o] | buried[o] | 1 << c;
    for (let m = can; m;) {
      const r = top(m); m ^= 1 << r; if (last >= 0 && GRP[last] === GRP[r] && EYE[last] === EYE[r] && below[last] < 0 && below[r] < 0 && !(OVER[r] & ~OVER[last] & his)) { last = r; continue; } last = r;
      const wins = GRP[r] === g ? r > c : GRP[r] === 4; sortIn(list, rate, n++, r, wins ? 30 + EYE[r] - (GRP[r] === 4 ? 6 + (r & 15) * 0.1 : 0) : -EYE[r] - (GRP[r] === 4 ? 5 : 0));
    }
    let best = max ? -1e9 : 1e9; const u = below[c];
    for (let k = 0; k < n; k++) {
      const r = list[k]; const wins = GRP[r] === g ? r > c : GRP[r] === 4; const w = wins ? s : o; const gain = (EYE[c] + EYE[r]) * (w === hero ? 1 : -1); const x = below[r]; const ws = sign * WORTH[r]; const keepS = open_[s]; const keepO = open_[o];
      open_[s] = keepS & ~(1 << r) | (x >= 0 ? 1 << x : 0); if (u >= 0) open_[o] = keepO | 1 << u; est_ -= ws; if (x >= 0) below[r] = -1; if (u >= 0) below[c] = -1;
      const v = gain + outplay(w, alpha - gain, beta - gain, depth - 1, ply + 1);
      open_[s] = keepS; open_[o] = keepO; est_ += ws; below[r] = x; below[c] = u;
      if (max) { if (v > best) best = v; if (v > alpha) alpha = v; } else { if (v < best) best = v; if (v < beta) beta = v; }
      if (alpha >= beta) break;
    }
    return best;
  }
  /** Legt eine Verteilung in den Rechner. Liefert die ausgespielte Karte des anderen oder -1. */
  function lay(state, me) {
    hero = me; world = (world + 1) & 0x3fffff; below = real; below.fill(-1); est_ = 0; open_[0] = open_[1] = buried[0] = buried[1] = 0; const led = state.trick.length ? bitOf[state.trick[0].card] : -1; const from = state.trick.length ? state.trick[0].seat : -1;
    for (const s of [0, 1]) {
      const put = (c) => { if (c) est_ += (s === me ? 1 : -1) * WORTH[bitOf[c]]; };
      for (const x of state.slots[s]) { put(x.top); put(x.under); if (x.under) buried[s] |= 1 << bitOf[x.under]; if (x.top) { open_[s] |= 1 << bitOf[x.top]; if (x.under) below[bitOf[x.top]] = bitOf[x.under]; } else if (x.under && s === from) below[led] = bitOf[x.under]; }
      for (const c of state.hand?.[s] || []) { put(c); open_[s] |= 1 << bitOf[c]; }
    }
    return led;
  }
  /** Was ein Endstand wert ist: gewonnen, Schneider, sonst die Augen. blur: So unsicher ist die Schätzung noch. */
  function verdict(state, me, eyes, blur) {
    if (state.opt?.augen) return eyes; const mine = me === state.declarer; const d = mine ? eyes : 120 - eyes; const s = (x) => 1 / (1 + Math.exp(-(d - x) / blur)); const low = state.simple ? 1 : 2; const f = state.simple ? 1 : low;
    const v = s(60.5) * (1 + s(89.5)) - (1 - s(60.5)) * f * (1 + (1 - s(30.5))); return (mine ? v : -v) + eyes * 0.004;
  }
  /**
   * Was unter den Karten liegt, weiß am Tisch niemand. Wer jede Verteilung mit offenen Karten ausrechnet, plant mit Karten, die noch keiner
   * kennt. Solange viel verdeckt ist, spielt Profi deshalb jede Verteilung ehrlich zu Ende: Beide denken depth Karten weit, aber nur mit
   * dem, was gerade offen liegt. Umgedreht wird erst, wenn der Stich vorbei ist. first: Diese Karte ist schon entschieden. Liefert die Augen von hero.
   */
  function honest(s, led, first, depth) {
    let got = 0; let c = led;
    while (c >= 0 || open_[s]) {
      const o = 1 - s; const sign = s === hero ? 1 : -1;
      if (c < 0) { c = first >= 0 ? first : planLead(s, depth); first = -1; open_[s] ^= 1 << c; est_ -= sign * WORTH[c]; s = o; continue; }
      let r = first; first = -1; if (r < 0) r = planReply(s, c, depth); open_[s] ^= 1 << r; est_ -= sign * WORTH[r]; const w = (GRP[r] === GRP[c] ? r > c : GRP[r] === 4) ? s : o; if (w === hero) got += EYE[c] + EYE[r];
      if (real[r] >= 0) { open_[s] |= 1 << real[r]; real[r] = -1; } if (real[c] >= 0) { open_[o] |= 1 << real[c]; real[c] = -1; } c = -1; s = w;
    }
    return got;
  }
  function planLead(s, depth) {
    const mine = open_[s]; if (!(mine & (mine - 1))) return top(mine); const sign = s === hero ? 1 : -1; below = blank; let best = -1; let high = -1e9;
    for (let m = mine; m;) { const x = top(m); m ^= 1 << x; const w = sign * WORTH[x]; open_[s] ^= 1 << x; est_ -= w; const v = sign * answer(1 - s, x, -1e9, 1e9, depth - 1, 1); open_[s] ^= 1 << x; est_ += w; if (v > high) { high = v; best = x; } }
    below = real; return best;
  }
  function planReply(s, c, depth) {
    const can = open_[s] & GM[GRP[c]] || open_[s]; if (!(can & (can - 1))) return top(can); const sign = s === hero ? 1 : -1; const o = 1 - s; below = blank; let best = -1; let high = -1e9;
    for (let m = can; m;) { const x = top(m); m ^= 1 << x; const w = (GRP[x] === GRP[c] ? x > c : GRP[x] === 4) ? s : o; const e = sign * WORTH[x]; open_[s] ^= 1 << x; est_ -= e; const v = sign * ((EYE[x] + EYE[c]) * (w === hero ? 1 : -1) + outplay(w, -1e9, 1e9, depth - 1, 1)); open_[s] ^= 1 << x; est_ += e; if (v > high) { high = v; best = x; } }
    below = real; return best;
  }
  const PRO = { blur: 1, fade: 0.4, quick: 2, fore: true, honest: 18, plan: 3 };
  function proPlay({ sample, seat, legal, ms }, state, P) {
    const until = clock() + ms; sortDeck(state.trump, state.opt?.jacks !== false); const cards = legal.map((a) => a.card); const hidden = state.slots.flat().some((x) => x.under) || !!state.hand?.[1 - seat].length;
    let left = 0; for (const s of [0, 1]) left += allCards(state, s).length; const sums = cards.map(() => 0); let mass = 0; let n = 0; let depth = left <= 16 ? 31 : 8 + (left & 1); let goal = 0; for (const x of state.trick) goal += kit.eyes(x.card); for (const s of [0, 1]) for (const c of allCards(state, s)) goal += eyes(c);
    const open = hidden && left > P.honest; const row = new Float64Array(cards.length); let live = cards.map((_, i) => i); const rows = [];
    for (; n < (P.fix || (left <= 14 ? 400 : 4000)); n++) {
      const start = clock(); bell = n < 1 ? until + 60 : until; if (n && start > until) break; const one = n ? sample() : state; const led = lay(one, seat); const keep = [open_[0], open_[1], est_, below.slice()];
      try {
        if (open) for (const i of live) { row[i] = verdict(one, seat, one.eyes[seat] + honest(seat, led, bitOf[cards[i]], P.plan), 1); open_[0] = keep[0]; open_[1] = keep[1]; est_ = keep[2]; real.set(keep[3]); }
        else for (const i of live) { const b = bitOf[cards[i]]; const v = led >= 0 ? reply_(seat, b, led, depth) : lead_(seat, b, depth); const d = left - 1 - depth; row[i] = verdict(one, seat, one.eyes[seat] + (goal + v) / 2, P.blur + (d > 0 ? P.fade * d : 0)); }
      } catch (e) { open_[0] = keep[0]; open_[1] = keep[1]; est_ = keep[2]; below = real; below.set(keep[3]); if (e !== LATE) throw e; break; }
      const took = P.fix ? 1e9 : clock() - start; if (!open && n < 3 && depth < 31 && hidden && took < ms / 80) { depth = depth + 2 >= left ? 31 : depth + 2; n = -1; if (depth) { sums.fill(0); mass = 0; rows.length = 0; continue; } }
      if (!open && depth < 31 && !hidden) { live.forEach((i) => { sums[i] = row[i]; }); mass = 1; depth = depth + 2 >= left ? 31 : depth + 2; continue; }   // alles offen: immer tiefer
      for (const i of live) sums[i] += row[i]; mass++; rows.push(row.slice()); if (!hidden) break;
      if (rows.length >= 12 && rows.length % 6 === 0) {
        const lead = live.reduce((a, b) => (sums[b] > sums[a] ? b : a));
        live = live.filter((i) => { if (i === lead) return true; let m = 0; for (const r of rows) m += r[lead] - r[i]; m /= rows.length; let v = 0; for (const r of rows) v += (r[lead] - r[i] - m) ** 2; return m <= 2.6 * Math.sqrt(v / (rows.length - 1) / rows.length); }); if (live.length < 2) break;
      }
    }
    globalThis.PROBE?.(`${open ? 'e' : 'd'}${left}`, mass); if (!mass) return null;
    return cards[live.reduce((a, b) => (sums[b] > sums[a] ? b : a))];
  }
  function lead_(s, c, depth) { const w = WORTH[c]; open_[s] ^= 1 << c; est_ -= w; const v = answer(1 - s, c, -1e9, 1e9, depth, 1); open_[s] ^= 1 << c; est_ += w; return v; }
  function reply_(s, r, c, depth) {
    const o = 1 - s; const wins = GRP[r] === GRP[c] ? r > c : GRP[r] === 4; const w = wins ? s : o; const gain = (EYE[c] + EYE[r]) * (w === hero ? 1 : -1); const x = below[r]; const u = below[c]; const a = open_[s]; const b = open_[o]; est_ -= WORTH[r];
    open_[s] = a & ~(1 << r) | (x >= 0 ? 1 << x : 0); if (u >= 0) open_[o] = b | 1 << u; if (x >= 0) below[r] = -1; if (u >= 0) below[c] = -1; const v = gain + outplay(w, -1e9, 1e9, depth, 1); open_[s] = a; open_[o] = b; below[r] = x; below[c] = u; est_ += WORTH[r]; return v;
  }

  /** Spielt die Verteilung im Rechner zügig zu Ende: Jeder nimmt die Karte, die depth Karten weit am besten aussieht. Liefert Augen und Stiche je Sitz. */
  function hurry(s, depth) {
    const got = [0, 0]; const tricks = [0, 0];
    while (open_[s]) {
      const o = 1 - s; const sign = s === hero ? 1 : -1; let c = -1; let high = -1e9;
      if (open_[s] & (open_[s] - 1)) for (let m = open_[s]; m;) { const x = top(m); m ^= 1 << x; const w = sign * WORTH[x]; open_[s] ^= 1 << x; est_ -= w; const v = sign * answer(o, x, -1e9, 1e9, depth - 1, 1); open_[s] ^= 1 << x; est_ += w; if (v > high) { high = v; c = x; } } else c = top(open_[s]);
      open_[s] ^= 1 << c; est_ -= sign * WORTH[c]; const can = open_[o] & GM[GRP[c]] || open_[o]; let r = -1; high = -1e9; const wins = (x) => (GRP[x] === GRP[c] ? x > c : GRP[x] === 4);
      if (can & (can - 1)) for (let m = can; m;) {
        const x = top(m); m ^= 1 << x; const w = wins(x) ? o : s; const a = open_[o]; const b = open_[s]; const u = below[x]; const z = below[c]; const e = est_; est_ += sign * WORTH[x]; open_[o] = a & ~(1 << x) | (u >= 0 ? 1 << u : 0); if (z >= 0) open_[s] = b | 1 << z; below[x] = -1; below[c] = -1;
        const v = -sign * ((EYE[x] + EYE[c]) * (w === hero ? 1 : -1) + outplay(w, -1e9, 1e9, depth - 2, 1)); open_[o] = a; open_[s] = b; below[x] = u; below[c] = z; est_ = e; if (v > high) { high = v; r = x; }
      } else r = top(can);
      const w = wins(r) ? o : s; got[w] += EYE[c] + EYE[r]; tricks[w]++; est_ += sign * WORTH[r]; open_[o] ^= 1 << r; if (below[r] >= 0) open_[o] |= 1 << below[r]; if (below[c] >= 0) open_[s] |= 1 << below[c]; below[r] = -1; below[c] = -1; s = w;
    }
    return { eyes: got, tricks };
  }
  /** Wie forecast(), nur mit dem schnellen Rechner und damit an viel mehr Verteilungen. Null bleibt bei der alten Rechnung. */
  function outlook(job, seat, plans, P) {
    const { sample, game, ms } = job; const until = clock() + ms; bell = 1e15; const sums = plans.map(() => 0); let n = 0;
    while (n < (P.fix * 4 || 3000) && (n < 8 || clock() < until)) {
      const s = sample(); const played = [allCards(s, 0), allCards(s, 1)]; const done = new Map(); const first = 1 - s.dealer; const jacks = s.opt?.jacks !== false;
      plans.forEach(({ trump, decl, bid, kontra = 1 }, k) => {
        const key = trump === 'N' ? `N${decl}` : trump;
        if (!done.has(key)) { if (trump === 'N') { const ok = board({ ...s, trick: [] }, trump, seat).escapes(first, decl) >= 1; done.set(key, { eyes: [60, 60], tricks: [0, 1].map((x) => ((x === decl) === ok ? 0 : 1)) }); } else { sortDeck(trump, jacks); lay({ ...s, trick: [] }, seat); done.set(key, hurry(first, P.quick)); } }
        const r = game.result({ ...s, ...done.get(key), phase: 'end', trump, declarer: decl, kontra, played, bid: bid ? { value: bid } : undefined, foul: null }); sums[k] += r.points[seat] - r.points[1 - seat];
      });
      n++;
    }
    globalThis.PROBE?.(`vor ${plans.length}`, n); return sums.map((x) => x / n);
  }

  return {
    /* Für Messungen */
    board, forecast,
    top: 4,

    choose(given) {
      const pro = given.level > 3 ? { ...PRO, ...given.options?.probe?.[given.level] } : null; const job = pro ? { ...given, level: 3, ms: pro.ms ?? given.ms ?? 400, see: pro.fore ? pro : null } : given; const { view, legal, seat, level, rng, sample, game } = job; frozen = false; if (pro?.fix) freeze(rng, [seat, legal.map((a) => a.id), view.zones, view.phase]);
      if (view.phase === 'reizen') return bidding(job);
      const state = sample(); const bid = state.bid?.value || 0;
      if (view.phase === 'trump') {
        if (level === 1 && rng() < 0.4) return rng.pick(legal.slice(0, 4)).id;
        const list = legal.map((a) => a.id.slice(6)); if (level < 3) return `trump:${guess(state, seat, list, rng, level === 1 ? 2 : 0.2).t}`;
        const all = list.map((trump) => ({ trump, decl: seat, bid })); const r = job.see ? outlook(job, seat, all, job.see) : forecast(job, seat, all, 160); return legal[r.indexOf(Math.max(...r))].id;
      }
      if (view.phase === 'kontra' || view.phase === 're') {
        const { trump, declarer } = state;
        if (level === 3 || trump === 'N') { const one = [{ trump, decl: declarer, bid }]; const [v] = job.see ? outlook(job, seat, one, job.see) : forecast(job, seat, one, level === 3 ? 160 : 60); return v > (level === 1 ? 20 : 0) ? legal[0].id : 'weiter'; }
        const jacks = state.opt?.jacks !== false; const edge = handValue(known(state, seat, seat), trump, jacks) - handValue(known(state, 1 - seat, seat), trump, jacks) * (state.hand ? 1.6 : 1);
        const limit = view.phase === 'kontra' ? 3 : 4;
        return edge > limit + (level === 1 ? 2 : 0) ? legal[0].id : 'weiter';
      }
      if (legal.length === 1) return legal[0].id;
      if (level === 1 && rng() < 0.25) return rng.pick(legal).id;

      if (pro && state.trump !== 'N') { const card = proPlay(job, state, pro); if (card) return legal.find((a) => a.card === card).id; }
      const left = kit.sum([0, 1], (s) => allCards(state, s).length); const nul = state.trump === 'N';
      const hidden = kit.sum(state.slots.flat(), (x) => (x.under ? 1 : 0)) + (state.hand?.[1 - seat].length || 0);
      const samples = hidden === 0 ? 1 : level === 1 ? 2 : level === 2 ? 8 : 60;
      const depth = hidden === 0 && left <= 12 ? 30 : level === 1 ? 2 : level === 2 ? 4 : state.hand && left > 20 ? 5 : 6;
      const until = clock() + 150;
      // Zählen nicht die Augen selbst, ist vor allem wichtig, ob es für 61 und für Schneider reicht
      const goal = seat === state.declarer ? 61 : 60; const [have, his] = [state.eyes[seat], state.eyes[1 - seat]];
      const worth = (a, b) => (state.opt?.augen ? a - b : (a - b) * 0.4 + (have + a >= goal ? 60 : 0) + (his + b <= 30 ? 25 : 0) - (have + a <= 30 ? 25 : 0));
      const sums = new Map(legal.map((a) => [a.card, 0]));
      for (let n = 0; n < samples; n++) {
        const b = board(n ? sample() : state, state.trump, seat);
        for (const [card, v] of nul ? b.solveNull(state.declarer) : level === 3 && depth < 30 ? b.rollout(2, worth) : b.solve(depth)) sums.set(card, sums.get(card) + (nul && seat !== state.declarer ? -v : v));
        if (clock() > until) break;
      }
      let best = legal[0];
      for (const a of legal) if (sums.get(a.card) > sums.get(best.card)) best = a;
      return best.id;
    },
  };
};
