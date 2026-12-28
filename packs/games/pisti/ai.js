/*
 * KI für Pişti. Vom Stapel zählen nur Kartenzahl, Punkte und oberster Wert, deshalb rechnet sie mit drei Zahlen.
 * Stufe 1 und 2 spielen nach Faustregeln, Stufe 1 mit groben Fehlern, Stufe 2 ohne Gedächtnis für gefallene Karten.
 * Stufe 3 weiß, was noch fehlt, und merkt sich, wer einen Wert nicht genommen hat. Sie verteilt die unbekannten Karten
 * viele Male und rechnet die Hände bis zum nächsten Geben durch. Sind es zu viele Karten, spielt sie sie nach Faustregeln aus.
 * Beim Bluff-Pişti rechnet sie, wie wahrscheinlich die Behauptung ist, und blufft selbst nur ab und zu.
 *
 * Karten sind Zahlen: Farbe × 13 + Wert, Farben C S H D, Werte 2 bis Ass als 0 bis 12. Der Bube ist 9.
 */
export default (kit) => {
  const ORDER = '23456789TJQKA'; const SUITS = 'CSHD'; const J = 9; const num = (id) => SUITS.indexOf(id[0]) * 13 + ORDER.indexOf(id[1]); const name = (c) => `${SUITS[(c / 13) | 0]}${ORDER[c % 13]}.0`; const EACH = 3 / 26;

  /* ---------------------------------------------------------- Lage */
  function world(state, me, game) {
    const R = state.rules; const S = state.piles.length; const worth = new Int8Array(52); for (let c = 0; c < 52; c++) worth[c] = game.value(R, name(c));
    const cnt = state.piles.map((p) => p.length); const pts = state.piles.map((p, k) => kit.sum(p, (c) => worth[num(c)]) + state.bonus[k]);
    const pool = [...state.stock, ...state.hands.flatMap((h, i) => (i === me ? [] : h))].map(num); const known = state.pile.map(num);
    return { n: state.hands.length, S, me, R, team: state.team, worth, cnt, pts, pool, hand: state.hands[me].map(num), size: state.hands.map((h) => h.length), stock: state.stock.length, pile: known.length, pv: kit.sum(known, (c) => worth[c]), top: known.length ? known.at(-1) % 13 : -1, miss: state.miss.map((x) => [...x].map((r) => ORDER.indexOf(r))), last: state.last === null ? -1 : state.team[state.last], dealer: state.team[state.dealer] };
  }
  const fire = (R, r, last) => (last && !R.letzte ? 0 : r === J ? { doppelt: 2, einfach: 1, nein: 0 }[R.bube] * R.wert : R.wert);

  /* ---------------------------------------------------------- Faustregel */
  /** Wie gut ist es, c zu spielen? left: ungesehene Karten je Wert, total: alle zusammen, size: Karten beim Nächsten. */
  function rate(w, c, n, pv, top, left, total, size, last) {
    const r = c % 13; const v = w.worth[c]; const { R } = w;
    if (n && (r === J || r === top)) return v + pv + (n + 1) * EACH + (n === 1 && r === top ? fire(R, r, last) : 0) - (r === J && r !== top ? 2.2 : 0) + 0.3;
    const p = total ? 1 - Math.pow(1 - left[r] / Math.max(left[r], total), size) : 0; const jack = total ? 1 - Math.pow(1 - left[J] / Math.max(left[J], total), size) : 0;
    const gain = v + pv + (n + 1) * EACH; return -v * 0.5 - p * (gain + (n ? 0 : fire(R, r, false))) - jack * gain * 0.6 - (r === J ? 3 : 0);
  }

  /* ---------------------------------------------------------- Durchrechnen */
  const DEEP = 17; const CNT = Array.from({ length: DEEP }, () => new Int32Array(4)); const PTS = Array.from({ length: DEEP }, () => new Int32Array(4)); const N = new Int32Array(DEEP); const PV = new Int32Array(DEEP); const TOP = new Int32Array(DEEP); const LAST = new Int32Array(DEEP); const OUT = new Float64Array(4); let G;
  const heir = (d) => (G.w.R.rest === 'niemand' ? -1 : G.w.R.rest === 'geber' ? G.w.dealer : LAST[d]);
  /** Alle Hände sind leer: abrechnen. Was noch im Stapel ist, hat das Los verteilt. Was liegt, holt am ehesten, wer als Nächster passt. */
  function leaf(d, p) {
    const { w } = G; const c = CNT[d]; const s = PTS[d]; let k = -1; let extra = 0;
    if (N[d]) { if (!w.stock) k = heir(d); else { k = G.coin; for (let i = 0; i < w.n; i++) { const q = (p + i) % w.n; const h = G.later[q]; let fit = false; for (let j = 0; j < h.length; j++) { const r = h[j] % 13; if (r === TOP[d]) { fit = true; if (!i && N[d] === 1) extra = fire(w.R, r, false); } else if (r === J && N[d] > 1) fit = true; } if (fit) { k = w.team[q]; break; } } } }
    let best = 0; let who = -1; for (let i = 0; i < w.S; i++) { const x = c[i] + G.cnt[i] + (i === k ? N[d] : 0); OUT[i] = s[i] + G.pts[i] + (i === k ? PV[d] + extra : 0); if (x > best) { best = x; who = i; } else if (x === best) who = -1; } if (who >= 0) OUT[who] += 3;
  }
  const value = (k) => { let o = 0; for (let i = 0; i < G.w.S; i++) if (i !== k) o += OUT[i]; return OUT[k] - o / (G.w.S - 1); };
  function step(d, p, c, last) {
    const { w } = G; const r = c % 13; const k = w.team[p]; const e = d + 1; CNT[e].set(CNT[d]); PTS[e].set(PTS[d]); LAST[e] = LAST[d];
    if (N[d] && (r === J || r === TOP[d])) { CNT[e][k] += N[d] + 1; PTS[e][k] += PV[d] + w.worth[c] + (N[d] === 1 && r === TOP[d] ? fire(w.R, r, last) : 0); N[e] = 0; PV[e] = 0; TOP[e] = -1; LAST[e] = k; } else { N[e] = N[d] + 1; PV[e] = PV[d] + w.worth[c]; TOP[e] = r; }
  }
  /** Zwei gleichwertige Karten einer Hand braucht man nur einmal zu versuchen. */
  const twin = (h, live, j) => { for (let i = 0; i < j; i++) if (live & (1 << i) && h[i] % 13 === h[j] % 13 && G.w.worth[h[i]] === G.w.worth[h[j]]) return true; return false; };
  function duel(d, p, count, a, b) {
    if (!count) { leaf(d, p); return value(G.side); } const { w } = G; const h = G.hand[p]; const mine = w.team[p] === G.side; let best = mine ? -999 : 999;
    for (let pass = 0; pass < 2; pass++) for (let j = 0; j < h.length; j++) {
      const live = G.live[p]; if (!(live & (1 << j))) continue; const r = h[j] % 13; if ((N[d] > 0 && (r === J || r === TOP[d])) !== !pass || twin(h, live, j)) continue; G.live[p] = live & ~(1 << j);
      step(d, p, h[j], count === 1 && !w.stock); const v = duel(d + 1, (p + 1) % w.n, count - 1, a, b); G.live[p] = live; if (mine) { if (v > best) best = v; if (v > a) a = v; } else { if (v < best) best = v; if (v < b) b = v; } if (a >= b) return best;
    }
    return best;
  }
  /** Mehr als zwei Seiten: Jeder sucht das Beste für sich. */
  function round(d, p, count, out) {
    const { w } = G; if (!count) { leaf(d, p); for (let k = 0; k < w.S; k++) out[k] = value(k); return; } const h = G.hand[p]; const k = w.team[p]; const kid = new Float64Array(w.S); let best = -999;
    for (let j = 0; j < h.length; j++) { const live = G.live[p]; if (!(live & (1 << j)) || twin(h, live, j)) continue; G.live[p] = live & ~(1 << j); step(d, p, h[j], count === 1 && !w.stock); round(d + 1, (p + 1) % w.n, count - 1, kid); G.live[p] = live; if (kid[k] > best) { best = kid[k]; out.set(kid); } }
  }
  /** Viele Karten: jeden nach Faustregel spielen lassen. */
  function roll(d, p, count) {
    const { w } = G; for (; count; count--, d++, p = (p + 1) % w.n) {
      const h = G.hand[p]; let bj = 0; let best = -999; const size = G.hand[(p + 1) % w.n].length ? Math.ceil((count - 1) / w.n) : 0;
      for (let j = 0; j < h.length; j++) if (G.live[p] & (1 << j)) { const v = rate(w, h[j], N[d], PV[d], TOP[d], G.left, G.total, size, count === 1 && !w.stock); if (v > best) { best = v; bj = j; } }
      G.live[p] &= ~(1 << bj); step(d, p, h[bj], count === 1 && !w.stock);
    }
    leaf(d, p); return value(G.side);
  }

  function deal(w, rng) {
    const { pool } = w; for (let i = pool.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
    let at = 0; for (let i = 0; i < w.n; i++) {
      if (i === w.me) { G.hand[i] = w.hand; continue; }
      // Wer einen Wert hat liegen lassen, hat ihn wohl nicht: solche Karten gegen andere tauschen
      for (let j = at; j < at + w.size[i]; j++) for (let k = 0; k < 6 && w.miss[i].includes(pool[j] % 13); k++) { const q = at + w.size[i] + ((rng() * (pool.length - at - w.size[i])) | 0); if (q >= pool.length) break; const t = pool[j]; pool[j] = pool[q]; pool[q] = t; }
      G.hand[i] = pool.slice(at, at + w.size[i]); at += w.size[i];
    }
    for (let i = 0; i < w.n; i++) { G.live[i] = (1 << G.hand[i].length) - 1; G.later[i] = w.stock ? pool.slice(at, at + 4) : []; at += G.later[i].length; }
    G.cnt.fill(0); G.pts.fill(0); G.coin = (rng() * w.S) | 0; for (const h of G.later) for (const c of h) { const k = (rng() * w.S) | 0; G.cnt[k] += 1; G.pts[k] += w.worth[c]; } for (; at < pool.length; at++) { const k = (rng() * w.S) | 0; G.cnt[k] += 1; G.pts[k] += w.worth[pool[at]]; }
  }
  /** Mittlerer Wert jeder Karte der eigenen Hand. */
  function think(w, cards, rng, ms) {
    const count = kit.sum(w.size); const stop = performance.now() + ms; const sum = cards.map(() => 0); const out = new Float64Array(w.S); const exact = !w.stock && w.n === 2; const small = count <= (w.S === 2 ? 9 : 7);
    G = { w, side: w.team[w.me], hand: Array(w.n), later: Array(w.n), live: new Int32Array(w.n), cnt: new Int32Array(4), pts: new Int32Array(4), coin: 0, left: new Float64Array(13), total: Math.max(1, w.pool.length) }; for (const c of w.pool) G.left[c % 13] += 1;
    CNT[0].fill(0); PTS[0].fill(0); w.cnt.forEach((x, k) => { CNT[0][k] = x; PTS[0][k] = w.pts[k]; }); N[0] = w.pile; PV[0] = w.pv; TOP[0] = w.top; LAST[0] = w.last; let runs = 0;
    for (; runs < (exact ? 1 : ms > 90 ? 1e6 : 6000) && (runs < 8 || performance.now() < stop); runs++) {
      deal(w, rng); for (let i = 0; i < cards.length; i++) {
        const j = w.hand.indexOf(cards[i]); const all = G.live.slice(); G.live[w.me] &= ~(1 << j); step(0, w.me, cards[i], count === 1 && !w.stock); const q = (w.me + 1) % w.n;
        if (!small) sum[i] += roll(1, q, count - 1); else if (w.S === 2) sum[i] += duel(1, q, count - 1, -999, 999); else { round(1, q, count - 1, out); sum[i] += out[G.side]; } G.live.set(all);
      }
    }
    return sum.map((x) => x / runs);
  }

  /* ---------------------------------------------------------- Profi: gelenkte Baumsuche bis zum Ende der Runde */
  /**
   * c: Neugier · tau, floor: wie sehr die Faustregel lenkt · first: Abschlag für noch nie Geprüftes · noise: Streuung in den gedachten Runden ·
   * sure: so viele Standardfehler werden vom Mittel abgezogen, bevor der beste Zug gewinnt ·
   * margin: um so viele Standardfehler muss er vor dem Vorschlag der Faustregel liegen
   */
  const PROFI = { c: 0.5, tau: 1.2, floor: 0.06, first: 0.05, noise: 0.8, sure: 1, margin: 1, rounds: 1e7 }; const START = { ...PROFI };
  const NODES = 60000; const WIDE = 26; let kids = null; let seen = null; let won = null; let used = 1;
  // Die gedachte Runde: Hände, Rest des Stapels, der Haufen in drei Zahlen, Karten und Punkte je Seite, noch nicht gespielte Karten je Wert
  const HA = Array.from({ length: 4 }, () => new Int8Array(4)); const HN = new Int32Array(4); const deck = new Int8Array(52); let dn = 0; let at = 0; let pn = 0; let pv = 0; let top = -1; let holder = -1; let who = 0; const cs = new Int32Array(4); const ps = new Int32Array(4); const free = new Float64Array(13); const un = new Float64Array(13); let open = 0;
  const optC = new Int32Array(4); const mark = new Float64Array(4); const prior = new Float64Array(4); const special = (c) => c === 47 || c === 0; const slotOf = (c) => c % 13 + (special(c) ? 13 : 0);   // Karo-Zehn und Kreuz-Zwei zählen mehr als ihresgleichen
  const isLast = (w, p) => { if (at < dn || HN[p] !== 1) return false; for (let q = 0; q < w.n; q++) if (q !== p && HN[q]) return false; return true; };
  function lay(w, rng) {
    const { pool } = w; for (let i = pool.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
    let k = 0; open = 0; free.fill(0); for (const c of pool) free[c % 13]++; for (const c of w.hand) free[c % 13]++; open = pool.length + w.hand.length;
    for (let i = 0; i < w.n; i++) {
      if (i === w.me) { HN[i] = w.hand.length; for (let j = 0; j < w.hand.length; j++) HA[i][j] = w.hand[j]; continue; } const end = k + w.size[i];
      // Wer einen Wert hat liegen lassen, hat ihn wohl nicht: solche Karten gegen andere tauschen
      for (let j = k; j < end; j++) for (let t = 0; t < 6 && w.miss[i].includes(pool[j] % 13); t++) { const q = end + ((rng() * (pool.length - end)) | 0); if (q >= pool.length) break; const x = pool[j]; pool[j] = pool[q]; pool[q] = x; }
      HN[i] = w.size[i]; for (let j = 0; j < w.size[i]; j++) HA[i][j] = pool[k++];
    }
    dn = 0; at = 0; while (k < pool.length) deck[dn++] = pool[k++]; pn = w.pile; pv = w.pv; top = w.top; holder = w.last; who = w.me; for (let i = 0; i < w.S; i++) { cs[i] = w.cnt[i]; ps[i] = w.pts[i]; }
  }
  /** Bewertet die Karten des Sitzes am Zug. Er weiß, was gefallen ist und was er selbst hat. */
  function weigh(w) {
    const p = who; const h = HA[p]; const m = HN[p]; const q = (p + 1) % w.n; const size = HN[q] || (at < dn ? 4 : 0); const last = isLast(w, p); for (let r = 0; r < 13; r++) un[r] = free[r]; for (let j = 0; j < m; j++) un[h[j] % 13]--; let k = 0;
    for (let j = 0; j < m; j++) { let twice = false; for (let i = 0; i < k; i++) if (slotOf(optC[i]) === slotOf(h[j])) twice = true; if (twice) continue; optC[k] = h[j]; mark[k++] = rate(w, h[j], pn, pv, top, un, open - m, size, last); } return k;
  }
  function put(w, c) {
    const p = who; const h = HA[p]; const r = c % 13; const k = w.team[p]; const last = isLast(w, p); let j = 0; while (h[j] !== c) j++; h[j] = h[--HN[p]]; free[r]--; open--;
    if (pn && (r === J || r === top)) { cs[k] += pn + 1; ps[k] += pv + w.worth[c] + (pn === 1 && r === top ? fire(w.R, r, last) : 0); pn = 0; pv = 0; top = -1; holder = k; } else { pn++; pv += w.worth[c]; top = r; }
    who = (p + 1) % w.n; if (!HN[who] && at < dn) for (let i = 0; i < w.n; i++) for (HN[i] = 0; HN[i] < 4 && at < dn;) HA[i][HN[i]++] = deck[at++];
  }
  function finish(w, rng, noise) {
    while (HN[who]) { const k = weigh(w); let b = 0; let high = -1e9; for (let i = 0; i < k; i++) { const v = mark[i] + (rng() + rng() - 1) * noise; if (v > high) { high = v; b = i; } } put(w, optC[b]); }
    const heirs = w.R.rest === 'niemand' ? -1 : w.R.rest === 'geber' ? w.dealer : holder; let best = 0; let lead = -1; for (let i = 0; i < w.S; i++) { const x = cs[i] + (i === heirs ? pn : 0); OUT[i] = ps[i] + (i === heirs ? pv : 0); if (x > best) { best = x; lead = i; } else if (x === best) lead = -1; } if (lead >= 0) OUT[lead] += 3;
  }
  const worthOf = (w, k) => { let o = 0; for (let i = 0; i < w.S; i++) if (i !== k) o += OUT[i]; return OUT[k] - o / (w.S - 1); };
  /** Der beste Zug an der Wurzel. at(i) ist sein Knoten. Liegt er nicht sichtbar vor dem Vorschlag der Faustregel, gilt der. */
  function favourite(size, at, base) {
    let pickAt = -1; let high = -1e9; for (let i = 0; i < size; i++) { const x = at(i); if (!x) continue; const v = won[x] / seen[x] - PROFI.sure * 0.4 / Math.sqrt(seen[x]); if (v > high) { high = v; pickAt = i; } }
    const a = pickAt < 0 ? 0 : at(pickAt); const b = base < 0 ? 0 : at(base); if (a && b && a !== b && won[a] / seen[a] - won[b] / seen[b] < PROFI.margin * 0.4 * Math.sqrt(1 / seen[a] + 1 / seen[b])) return base; return pickAt;
  }
  /** Alle Verteilungen teilen sich einen Baum: Wer am Zug ist, entscheidet nach dem, was offen liegt, und nicht nach den Karten der anderen. next: liefert eine neue Lage, denn auch die verdeckten Karten unten im Haufen sind geraten. */
  function ponder(w, next, rng, ms) {
    if (!kids) { kids = new Int32Array(NODES * WIDE); seen = new Int32Array(NODES); won = new Float64Array(NODES); } kids.fill(0, 0, used * WIDE); seen.fill(0, 0, used); won.fill(0, 0, used); used = 1; const stop = performance.now() + ms; const { c, tau, floor, first, noise } = PROFI;
    let mean = 0; let square = 0; const tries = 32; for (let i = 0; i < tries; i++) { lay(w, rng); finish(w, rng, noise * 2); const v = worthOf(w, w.team[w.me]); mean += v / tries; square += v * v / tries; } const unit = 0.4 / Math.max(1, Math.sqrt(Math.max(0, square - mean * mean)));
    const path = []; const actor = []; let runs = 0; let base = -1;
    for (; runs < PROFI.rounds; runs++) {
      if ((runs & 7) === 7) { if (performance.now() > stop) break; w = next(); } lay(w, rng); path.length = 0; actor.length = 0; let node = 0; let grown = false;
      while (HN[who] && !grown && used < NODES - 2) {
        const p = who; const k = weigh(w); if (k === 1) { put(w, optC[0]); continue; }
        let high = -1e9; for (let i = 0; i < k; i++) if (mark[i] > high) { high = mark[i]; if (!node && !runs) base = slotOf(optC[i]); } let all = 0; let some = 0; let sum = 0; for (let i = 0; i < k; i++) { all += prior[i] = Math.exp((mark[i] - high) / tau); const x = kids[node * WIDE + slotOf(optC[i])]; if (x) { some += seen[x]; sum += won[x]; } }
        const usual = some ? sum / some : 0; const root = c * Math.sqrt(some + 1); let b = 0; let score = -1e9;
        for (let i = 0; i < k; i++) { const x = kids[node * WIDE + slotOf(optC[i])]; const q = floor + (1 - floor * k) * prior[i] / all; const u = x ? won[x] / seen[x] + root * q / (1 + seen[x]) : usual - first + root * q; if (u > score) { score = u; b = i; } }
        const to = node * WIDE + slotOf(optC[b]); let kid = kids[to]; if (!kid) { kid = kids[to] = used++; grown = true; } path.push(kid); actor.push(w.team[p]); node = kid; put(w, optC[b]);
      }
      finish(w, rng, noise); for (let i = 0; i < path.length; i++) { seen[path[i]]++; won[path[i]] += worthOf(w, actor[i]) * unit; }
    }
    ponder.rounds = runs; return favourite(WIDE, (i) => kids[i], base);
  }

  /* ---------------------------------------------------------- Bluff-Pişti */
  /** Wie wahrscheinlich hat jemand mit size Karten einen Wert, von dem left unter total unbekannten Karten sind? */
  const chance = (left, total, size) => { let p = 1; for (let i = 0; i < size; i++) p *= Math.max(0, total - left - i) / Math.max(1, total - i); return 1 - p; };
  function doubt(state, seat, level, rng) {
    const { claim } = state; const r = state.pile[0][1]; const all = [...state.stock, ...state.hands.flatMap((h, i) => (i === seat ? [] : h)), claim.card]; const left = level > 2 ? all.filter((c) => c[1] === r).length : 3 - state.hands[seat].filter((c) => c[1] === r).length;
    if (left <= 0) return true; if (level === 1) return rng() < 0.3; const real = chance(left, all.length, state.hands[claim.seat].length + 1); const honest = real / (real + (1 - real) * 0.12); return rng() < 1 / (1 + Math.exp((honest - 0.75) * 22));
  }

  return {
    _lab: { PROFI, ponder }, engine: { world, num, name, think, rate },
    top: 4,
    choose({ seat, level = 2, rng, legal, sample, game, ms = 1200, options: ask }) {
      const state = sample(); if (state.phase === 'frage') return doubt(state, seat, level, rng) ? 'zweifeln' : 'glauben';
      const w = world(state, seat, game); const cards = w.hand.filter((c, i) => w.hand.findIndex((x) => x % 13 === c % 13 && w.worth[x] === w.worth[c]) === i); const id = (c) => `leg:${name(c)}`; const bluff = legal.some((a) => a.id.startsWith('bluff:'));
      const left = new Float64Array(13); if (level > 2) for (const c of w.pool) left[c % 13] += 1; else { left.fill(4); for (const c of w.hand) left[c % 13] -= 1; if (w.top >= 0) left[w.top] -= 1; } const next = w.size[(seat + 1) % w.n]; const last = !w.stock && kit.sum(w.size) === 1; const total = kit.sum(left);
      let score = cards.map((c) => rate(w, c, w.pile, w.pv, w.top, left, total, next, last) + (level === 1 ? rng() * 3 : rng() * 0.02)); const probe = ask?.probe?.[level]; const tree = level > 3 && !probe?.old && cards.length > 1 && !(w.n === 2 && !w.stock); if (tree) Object.assign(PROFI, START, probe); if (level > 2 && cards.length > 1 && !tree) { const deep = think(w, cards, rng, level > 3 ? ms * 0.9 : 90); score = deep.map((x, i) => x + score[i] * 0.02); }
      let best = 0; for (let i = 1; i < cards.length; i++) if (score[i] > score[best]) best = i; let pick = level === 1 && rng() < 0.15 ? rng.pick(cards) : cards[best]; if (tree) { const slot = ponder(w, () => world(sample(), seat, game), rng, ms * 0.9); pick = cards.find((c) => slotOf(c) === slot) ?? pick; }
      if (bluff) {
        const match = cards.find((c) => c % 13 === w.top); if (match !== undefined && (match % 13 !== J || w.R.bube !== 'nein')) return rng() < (level === 1 ? 0.5 : 0.9) ? `bluff:${name(match)}` : id(match);
        const free = left[w.top]; const low = cards.filter((c) => !w.worth[c]); if (low.length && level > 1 && free > 1 && rng() < 0.09) return `bluff:${name(low[0])}`; if (level === 1 && rng() < 0.05) return `bluff:${name(rng.pick(cards))}`;
      }
      return id(pick);
    },
  };
};
