/*
 * KI für Blackjack. Lizenz: AGPL-3.0-only.
 *
 * Stufe 1  spielt nach Gefühl: hört mal bei 13, mal erst bei 18 auf, achtet nicht auf die Bank und setzt, wie es gerade kommt.
 * Stufe 2  kennt die Grundstrategie mit den üblichen Vereinfachungen: teilt nur Asse und Achten, verdoppelt nur
 *          mit 10 und 11, bleibt gegen eine schwache Bank immer ab 12 stehen und setzt meist wie zuletzt.
 * Stufe 3  spielt die vollständige Grundstrategie und setzt nach den Karten, die noch im Schlitten sind.
 * Stufe 4  Profi: merkt sich jede Karte und rechnet jede Entscheidung genau mit denen, die noch im Schlitten sind. Gewonnen hat
 *          am Ende, wer die meisten Münzen hat, also setzt sie wie im Turnier: groß, solange sie jemanden einholen muss,
 *          klein, wenn sie vorn liegt, und mit guten Karten im Schlitten lieber mehr. Im letzten Blatt zieht sie auch nach
 *          Stand: Wer mit 17 sicher Zweiter wird, nimmt noch eine Karte. Allein am Tisch zählt nur der Schnitt.
 *
 * Die Grundstrategie ist nicht eingetippt, sondern für die Regeln am Tisch gerechnet: Aus Zahl der Kartenspiele,
 * offener Bankkarte und eigenem Blatt folgt der Erwartungswert jeder erlaubten Entscheidung, in Einsätzen. Die
 * Wahrscheinlichkeiten gelten für frische Kartenspiele ohne die Karten, die gerade offen liegen, und bleiben
 * beim Weiterrechnen gleich. Das genügt: Die Abweichung ist viel kleiner als der Unterschied zwischen zwei Zügen.
 */
const bau = (kit, tune) => {
  const GOAL = 21; const P = { rang: 1, laenge: 14, kosten: 0.05, muenze: 0.5, ...tune };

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
  function edge(R, { weich17, aufgeben, natural }, pool = null) {
    const key = JSON.stringify([R, weich17, aufgeben]); if (!pool && key in edges) return edges[key];
    const deck = pool || fresh(R.decks, []); const all = pool ? kit.sum(pool) : 52 * R.decks; const less = (out) => { if (!pool) return fresh(R.decks, out); const l = pool.slice(); for (const v of out) l[v] = Math.max(0, l[v] - 1); return l; }; let ev = 0;   // pool: die Karten, die wirklich noch da sind
    for (let up = 1; up <= 10; up++) for (let hole = R.spielart === 'offen' ? 1 : 0; hole <= (R.spielart === 'offen' ? 10 : 0); hole++) {
      const bank = hole ? [up, hole] : [up]; const left = less(bank); const n = all - bank.length; const w = (deck[up] / all) * (hole ? less([up])[hole] / (all - 1) : 1); if (!w) continue;
      const ask = solver(R, weich17, left, bank, R.spielart === 'klassisch'); const jackBank = hole ? (up + hole === 11 && (up === 1 || hole === 1) ? 1 : 0) : up === 1 ? left[10] / n : up === 10 ? left[1] / n : 0;
      for (let a = 1; a <= 10; a++) for (let b = a; b <= 10; b++) {
        const q = (left[a] / n) * (left[b] / n) * (a === b ? 1 : 2); if (!q) continue;
        if (a === 1 && b === 10) { ev += w * q * (1 - jackBank) * natural; continue; }
        if (jackBank === 1) { ev -= w * q; continue; }
        const e = ask([a, b], false, 1); const pick = Math.max(e.stehen, e.karte, allowDouble(R, a, b) ? e.doppeln : -9, a === b && R.teilen > 1 ? e.teilen : -9, aufgeben ? -0.5 : -9);
        ev += w * q * (R.spielart === 'klassisch' ? (1 - jackBank) * pick - jackBank : pick);
      }
    }
    return pool ? ev : (edges[key] = ev);
  }
  const allowDouble = (R, a, b) => { const s = a + b; const least = { neun: 9, zehn: 10 }[R.doppeln]; return !least || (a !== 1 && s >= least && s <= 11); };

  /* ---------------------------------------------------------------- */
  /* Profi: genau rechnen, Karte für Karte                              */
  /* ---------------------------------------------------------------- */
  /** Womit endet die Bank? Rechnet mit den Karten in left, ohne Zurücklegen. Liefert [17, 18, 19, 20, 21, überkauft, Blackjack]. */
  function dealer(left, all, bank, weich17, peeked) {
    const out = [0, 0, 0, 0, 0, 0, 0]; const l = Float64Array.from(left); const no = bank.length === 1 ? (bank[0] === 1 ? 10 : bank[0] === 10 ? 1 : 0) : 0; let sum0 = 0; let soft0 = 0;
    for (const v of bank) { sum0 += v; if (v === 1) soft0 = 1; }                    // sum zählt jedes Ass als 1, soft heißt: Eins davon dürfte 11 zählen
    const go = (low, ace, n, p, deep) => {
      const high = ace && low <= 11; const sum = high ? low + 10 : low; if (low > GOAL) { out[5] += p; return; } if (deep || bank.length > 1) if (sum > 17 || (sum === 17 && !(weich17 && high))) { out[sum - 17] += p; return; }
      const skip = !deep && peeked ? l[no] || 0 : 0;                                 // nachgesehen: Diese Karte liegt nicht verdeckt
      for (let v = 1; v <= 10; v++) { const k = l[v]; if (k <= 0) continue; if (!deep && v === no) { if (!peeked) out[6] += p * k / n; continue; } l[v] = k - 1; go(low + v, ace || v === 1, n - 1, p * k / (n - skip), deep + 1); l[v] = k; }
    };
    go(sum0, soft0, all, 1, 0); return out;
  }
  /**
   * Genauer Wert jeder Entscheidung. pay(k, e) sagt, was k gewonnene Einsätze wert sind, wenn die Bank bei e endet
   * (0 bis 4 für 17 bis 21, 5 überkauft, 6 Blackjack). Ohne besonderen Grund ist das einfach k.
   */
  function exact(R, weich17, left, bank, peeked, pay = (k) => k) {
    const base = left.slice(); const ends = new Map(); const memo = new Map(); const least = { neun: 9, zehn: 10 }[R.doppeln]; const total0 = kit.sum(base); const apart = total0 > 120 ? 1 : bank.length === 1 && bank[0] < 7 ? 2 : 4; const until = performance.now() + 250;
    const add = (sum, soft, v) => { let s = sum + v; let a = soft; if (v === 1 && s + 10 <= GOAL) { s += 10; a = true; } if (s > GOAL && a) { s -= 10; a = false; } return [s, a]; };
    /** Verteilung der Bank, wenn ich die Karten took gezogen habe. Bei vollem Schlitten ändern ein paar Karten mehr oder weniger nichts. */
    const house = (took) => { const t = took.slice(0, performance.now() > until ? 0 : apart); const key = t.join(); let d = ends.get(key); if (!d) { const l = base.slice(); for (const v of t) l[v] -= 1; d = dealer(l, total0 - t.length, bank, weich17, peeked); ends.set(key, d); } return d; };
    const each = (took, k) => { const d = house(took); let ev = 0; for (let e = 0; e < 7; e++) if (d[e]) ev += d[e] * pay(typeof k === 'function' ? k(e) : k, e); return ev; };
    const stand = (sum, took, m) => each(took, (e) => (e === 6 ? (R.nurerster ? -1 : -m) : e === 5 || sum > e + 17 ? m : sum === e + 17 ? (R.gleichstand === 'bank' ? -m : 0) : -m));
    /** Verloren ist verloren. Hat die Bank einen späten Blackjack, zahlt sie auch schnelle Gewinne nicht zurück. */
    const flat = (k, took) => each(took, k);
    function draw(h, m, once) {
      let ev = 0; const n = total0 - h.took.length;
      for (let v = 1; v <= 10; v++) {
        const have = base[v] - h.took.filter((x) => x === v).length; if (have <= 0) continue; const [sum, soft] = add(h.sum, h.soft, v); const took = [...h.took, v].sort((a, b) => a - b); const count = h.n + 1; const sevens = h.sevens && v === 7; let x;
        if (sum > GOAL) x = flat(-m, took); else if (R.sieben && sevens && count === 3 && !h.split) x = flat(1.5 * m, took); else if (R.viele && count >= R.viele) x = flat(m, took); else if (once || sum === GOAL) x = stand(sum, took, m); else x = best({ sum, soft, n: count, sevens, split: h.split, took });
        ev += x * have / n;
      }
      return ev;
    }
    const mayDouble = (h) => (h.n === 2 || R.doppeln === 'immer') && (!h.split || R.nachteilen) && (!least || (!h.soft && h.sum >= least && h.sum <= 11));
    function best(h) { const key = `${h.took.join()}|${h.n}|${h.sum}${h.soft}`; if (memo.has(key)) return memo.get(key); const ev = Math.max(stand(h.sum, h.took, 1), draw(h, 1, false), mayDouble(h) ? draw(h, 2, true) : -1e9); memo.set(key, ev); return ev; }
    return (cards, split) => { const [sum, soft] = cards.reduce(([a, b], v) => add(a, b, v), [0, false]); const h = { sum, soft, n: cards.length, sevens: cards.every((c) => c === 7), split, took: [] }; return { stehen: stand(sum, [], 1), karte: draw(h, 1, false), doppeln: draw(h, 2, true), aufgeben: flat(-0.5, []), ende: house([]) }; };
  }

  /* ---------------------------------------------------------------- */
  /* Profi: der Stand am Tisch                                          */
  /* ---------------------------------------------------------------- */
  /* So oft endet die Bank dort, und so oft gewinnt oder hält ein Blatt dagegen, das ordentlich gespielt wird. Letzte Zeile: Blackjack. */
  const ENDS = [[0.145, 0.60, 0.12], [0.139, 0.46, 0.13], [0.134, 0.32, 0.13], [0.175, 0.17, 0.18], [0.073, 0.06, 0.09], [0.284, 0.84, 0], [0.05, 0, 0.045]];
  const WINS = [[1, 0.78], [1.5, 0.1], [2, 0.12]]; const LOSSES = [[-1, 0.9], [-2, 0.1]];
  const NORM = kit.sum(ENDS, ([p, w, t]) => p * (w * 1.17 - (1 - w - t) * 1.1));                 // so viel bringt diese Tafel im Schnitt
  /** Ausgänge eines ganzen Blatts, wenn die Bank bei e endet. more: so viel ist es heute besser als die Tafel. */
  function outcomes(e, more) { const [, w0, t] = ENDS[e]; const w = Math.max(0, Math.min(1 - t, w0 + (e === 6 ? 0 : more / 2.27))); return [...WINS.map(([k, p]) => [k, p * w]), [0, t], ...LOSSES.map(([k, p]) => [k, p * (1 - w - t)])]; }

  /**
   * Turnierrechnung: Wie wahrscheinlich bin ich am Ende vorn, wenn ich nach diesem Blatt x Münzen habe und danach klug setze?
   * mine: mein Stand, rivals: [{ score, bet, now: e => [[Gewinn, Wahrscheinlichkeit]…] oder null }], after: Blätter danach, steps: Einsätze
   */
  function race({ mine, rivals, after, steps, more }) {
    const unit = steps[0] >= 4 ? 2 : 1; const far = Math.min(900, Math.ceil(((after + 2) * steps.at(-1) * 1.6 + Math.max(0, ...rivals.map((r) => Math.abs(r.score - mine)))) / unit)); const size = 2 * far + 1; const at = (x) => Math.max(0, Math.min(size - 1, Math.round((x - mine) / unit) + far));
    const blend = Array.from({ length: 7 }, (_, e) => outcomes(e, 0).map(([k, p]) => [k, p * ENDS[e][0]])); const usual = [2, 1.5, 1, 0, -1, -2].map((k) => [k, kit.sum(blend.flat().filter((x) => x[0] === k), (x) => x[1])]);
    const spread = (a, list, bet) => { const out = new Float64Array(size); for (const [k, p] of list) { const d = Math.round(k * bet / unit); for (let i = 0; i < size; i++) if (a[i]) out[Math.max(0, Math.min(size - 1, i + d))] += a[i] * p; } return out; };
    const later = rivals.map((r) => { let a = new Float64Array(size); a[far] = 1; for (let i = 0; i < after; i++) a = spread(a, usual, r.bet); return a; });
    /** Tafel für ein Ende e der Bank: Wert jedes Stands nach diesem Blatt. */
    const table = (e) => {
      let v = new Float64Array(size).fill(1);
      rivals.forEach((r, n) => { const now = r.now ? r.now(e) : [[0, 1]]; const a = new Float64Array(size); for (const [k, p] of now) { const d = Math.round((r.score - mine + k) / unit); for (let i = 0; i < size; i++) if (later[n][i]) a[Math.max(0, Math.min(size - 1, i + d))] += later[n][i] * p; } let sum = 0; for (let i = 0; i < size; i++) { v[i] *= sum + a[i] / 2; sum += a[i]; } });
      for (let i = 0; i < size; i++) v[i] += (i - far) * unit * P.muenze / (steps.at(-1) * 5);                     // bei gleicher Aussicht lieber mehr Münzen
      for (let n = 0; n < after; n++) { const w = new Float64Array(size); for (let i = 0; i < size; i++) { let top = -1; for (const b of steps) { let x = 0; for (const [k, p] of usual) x += p * v[Math.max(0, Math.min(size - 1, i + Math.round(k * b / unit)))]; if (x > top) top = x; } w[i] = top; } v = w; }
      return v;
    };
    const tables = []; const value = (x, e) => (tables[e] ||= table(e))[at(x)];
    /** Bester Einsatz für ein neues Blatt. */
    const stake = (bets) => { let best = bets[0]; let top = -1; for (const b of bets) { let x = 0; for (let e = 0; e < 7; e++) for (const [k, p] of outcomes(e, more)) x += ENDS[e][0] * p * value(mine + k * b, e); if (x > top + 1e-4) { top = x; best = b; } } return best; };
    return { value, stake };
  }
  const HOUSE = (e, hand, sum) => (e === 6 ? -1 : e === 5 || sum > e + 17 ? 1 : sum === e + 17 ? 0 : -1);

  /** Entscheidung von Stufe 4. */
  function master({ legal, seat, state, game, frame = {} }) {
    const { rules, worth, count, cut, NATURAL } = game.tools; const R = rules(state); const can = (id) => legal.some((a) => a.id === id); const low = (c) => (worth(c) === 11 ? 1 : worth(c)); const n = state.coins.length;
    const pool = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; for (const c of state.open ? state.stock : [...state.stock, ...state.house.slice(1)]) pool[low(c)] += 1; if (kit.sum(pool) < 12) fresh(1, []).forEach((x, v) => { pool[v] += x; });
    const about = { weich17: state.weich17, aufgeben: state.aufgeben, natural: NATURAL[R.auszahlung] }; const setting = state.phase === 'setzen'; const bets = legal.filter((a) => a.id.startsWith('setze:')).map((a) => Number(a.id.slice(6)));
    const mix = state.stock.length <= cut(state) || R.mischen === 'immer'; const more = setting ? edge(R, about, mix ? null : pool) - NORM : 0;                    // so gut ist das nächste Blatt
    // Stand: freie Münzen und alles, was noch auf dem Tisch liegt
    const total = (s) => (frame.totals?.[s] || 0) + state.coins[s] - state.debt[s] - state.base[s] + (setting ? state.bets[s] || 0 : kit.sum(state.hands[s], (h) => (h.won === null ? h.bet : 0))); const after = Math.min(P.laenge, state.blaetter - state.blatt + Math.max(0, (frame.rounds || 1) - (frame.round || 1)) * state.blaetter); const steps = { 50: [2, 4, 6, 10], 100: [2, 4, 10, 20], 200: [4, 10, 20, 50] }[state.start] || [2, 4, 10, 20];
    const seats = state.coins.map((_, s) => s).filter((s) => s !== seat); const usual = (s) => Math.max(steps[1], state.last[s] || 0);
    const now = (s) => (setting ? (e) => outcomes(e, more).map(([k, p]) => [k * usual(s), p]) : (e) => {
      let list = [[0, 1]]; for (const h of state.hands[s]) { if (h.won !== null) continue; const { sum } = count(h.cards); const one = h.status === 'steht' ? [[HOUSE(e, h, sum) * h.bet, 1]] : h.status === 'blackjack' ? [[e === 6 ? 0 : 1.5 * h.bet, 1]] : outcomes(e, 0).map(([k, p]) => [k * h.bet, p]); list = list.flatMap(([a, p]) => one.map(([b, q]) => [a + b, p * q])); }
      const sum = new Map(); for (const [k, p] of list) sum.set(k, (sum.get(k) || 0) + p); return [...sum];
    });
    const R0 = n > 1 && P.rang ? race({ mine: total(seat), rivals: seats.map((s) => ({ score: total(s), bet: usual(s), now: now(s) })), after, steps, more }) : null;

    if (setting) {
      if (!bets.length) return null; if (R0) return `setze:${R0.stake(bets)}`; const quarter = bets.filter((b) => b * 4 <= state.coins[seat]); return `setze:${more + NORM > 0 && quarter.length ? quarter.at(-1) : bets[0]}`;
    }
    const bank = state.house.slice(0, state.open ? 2 : 1).map(low); const early = state.phase === 'versichern'; const h = early ? state.hands[seat][0] : state.hands[seat][state.at]; const cards = h.cards.map(low); const peeked = R.spielart === 'klassisch';
    const mine = total(seat); const pay = (offset = 0) => (R0 ? (k, e) => R0.value(mine + offset + k * h.bet, e) : (k) => k + offset / h.bet); const ask = (offset, seen) => exact(R, state.weich17, pool, bank, seen, pay(offset))(cards, h.split);
    /** Teilen: Wert je Blatt aus der Rechnung mit Zurücklegen, dann als zwei Blätter auf den Stand umgelegt. */
    const split = (v, u) => { const ev = Math.max(-1.6, Math.min(1.6, solver(R, state.weich17, pool, bank, peeked)(cards, h.split, state.hands[seat].length).teilen)); if (!R0) return ev; const w = 0.5 + ev / 4; let x = 0; v.ende.forEach((p, e) => { if (p) x += p * (e === 6 ? u(R.nurerster ? -1 : -2, 6) : w * w * u(2, e) + 2 * w * (1 - w) * u(0, e) + (1 - w) ** 2 * u(-2, e)); }); return x; };
    const options = (v, u, list) => list.map((id) => [id, id === 'teilen' ? split(v, u) : v[id]]).reduce((a, b) => (b[1] > a[1] + 1e-9 ? b : a));

    if (early) {
      const ten = bank[0] === 1 ? pool[10] / kit.sum(pool) : bank[0] === 10 ? pool[1] / kit.sum(pool) : 0; const u = pay(); const jack = count(h.cards).sum === GOAL; const two = allowDouble(R, cards[0], cards[1]);
      const go = (offset) => { const x = pay(offset); if (jack) return { ev: x(NATURAL[R.auszahlung], 5), bad: x(0, 6) }; const v = ask(offset, true); return { ev: options(v, x, ['stehen', 'karte', ...(two ? ['doppeln'] : []), ...(R.teilen > 1 && cards[0] === cards[1] ? ['teilen'] : [])])[1], bad: x(-1, 6) }; };
      const plain = go(0); const ohne = ten * plain.bad + (1 - ten) * plain.ev; let best = 'ohne'; let top = ohne;
      if (can('versichern')) { const x = go(-0.5 * h.bet); const cover = ten * (R0 ? u(jack ? 1 : 0, 6) : jack ? 1 : 0) + (1 - ten) * x.ev; if (cover > top + 1e-9) { best = 'versichern'; top = cover; } }
      if (can('aufgeben')) { const x = ten * u(-0.5, 6) + (1 - ten) * u(-0.5, 5); if (x > top + 1e-9) best = 'aufgeben'; }
      return best;
    }
    const list = ['stehen', 'karte', 'doppeln', 'teilen', 'aufgeben'].filter(can); if (!can('karte')) { if (!can('teilen')) return 'stehen'; const v = ask(0, peeked); return options(v, pay(), ['stehen', 'teilen'])[0]; }
    // Vor dem letzten Blatt bleibt sie bei vernünftigen Zügen: Was im Schnitt deutlich schlechter ist, macht auch ein Turnierspieler nicht
    let sane = list; if (R0 && after) { const v = exact(R, state.weich17, pool, bank, peeked)(cards, h.split); v.teilen = can('teilen') ? solver(R, state.weich17, pool, bank, peeked)(cards, h.split, state.hands[seat].length).teilen : -9; const top = Math.max(...list.map((id) => v[id])); sane = list.filter((id) => v[id] > top - P.kosten); }
    return sane.length < 2 ? sane[0] : options(ask(0, peeked), pay(), sane)[0];
  }

  return {
    top: 4,
    edge, solver, fresh, exact, race,                               // für die Tests

    choose({ legal, seat, level, rng, sample, game, frame }) {
      if (legal.length === 1) return legal[0].id;
      const state = sample();                                       // Offenes stimmt, Verdecktes ist gewürfelt und wird hier nur als Menge benutzt
      if (level === 4) return master({ legal, seat, state, game, frame });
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
/*PROBE*/ export default (kit) => { const V = {"5": {"muenze": 0.1}, "6": {"muenze": 1.5}, "7": {"muenze": 4}}; const b = bau(kit); const alt = Object.fromEntries(Object.entries(V).map(([k, t]) => [k, bau(kit, t)])); return { ...b, choose: (x) => (alt[x.level] ? alt[x.level].choose({ ...x, level: 4 }) : b.choose(x)) }; };
