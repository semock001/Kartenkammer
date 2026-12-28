/*
 * KI für Palace. Stufe 1 legt oft irgendetwas Erlaubtes und verschwendet Sonderkarten. Stufe 2 legt das Niedrigste, was passt,
 * hält Sonderkarten zurück und legt beim Tauschen ihre besten Karten offen hin. Stufe 3 merkt sich über sample(), wer welche
 * Karten aufgenommen hat, und spielt jede Möglichkeit in vielen denkbaren Verteilungen bis zum Ende durch.
 *
 * Farben sind egal, deshalb genügen Werte: 0 bis 12 für 2 bis Ass, 13 für den Joker. In der Lage w sind H die Hände und O die
 * offenen Karten als Anzahl je Wert, Z die verdeckten und S der Stapel als Listen, P der Ablagestapel, k die Kartenzahl je Sitz.
 */
export default (kit) => {
  const RANKS = '23456789TJQKAX'; const wert = (c) => (c[0] === 'X' ? 13 : RANKS.indexOf(c[1]));

  let kept = null;
  /** Was welcher Wert tut, einmal je Partie nachgeschlagen. */
  function rulesOf(state, game) {
    const { o } = state; const key = JSON.stringify([o, state.voll]); if (kept?.key === key) return kept; const all = [...RANKS];
    kept = { key, o, h: all.map((r) => game.height(o, r)), sp: all.map((r) => game.special(o, r)), burn: all.map((r) => game.burns(o, r)), clr: all.map((r) => game.clear(o, r)), low: RANKS.indexOf(o.tiefer), skip: RANKS.indexOf(o.aussetzen), turn: RANKS.indexOf(o.richtung), voll: state.voll, reset: o.zwei === 'alles', four: o.vier !== 'aus', solo: o.vier === 'einer', pick: o.joker === 'nehmen' };
    kept.cost = all.map((r, i) => (kept.burn[i] ? 17 : i === 13 ? 16 : i === 0 && kept.reset ? 15 : kept.clr[i] ? 13 : kept.h[i] + (i === kept.low ? 2 : 0))); return kept;
  }
  const tally = (cards) => { const a = new Array(14).fill(0); for (const c of cards) if (c) a[wert(c)]++; return a; };
  function world(state, x) {
    return { x, H: state.hands.map(tally), O: state.offen.map(tally), Z: state.zu.map((z) => z.filter(Boolean).map(wert)), nh: state.hands.map((h) => h.length), no: state.offen.map((z) => z.filter(Boolean).length), S: state.stock.map(wert), sp: 0, P: state.pile.map(wert), turn: state.turn ?? state.next, dir: state.dir, out: state.raus.slice(), last: -1 };
  }
  const copy = (w) => ({ ...w, H: w.H.map((a) => a.slice()), O: w.O.map((a) => a.slice()), Z: w.Z.map((a) => a.slice()), nh: w.nh.slice(), no: w.no.slice(), P: w.P.slice(), out: w.out.slice() });
  const total = (w, s) => w.nh[s] + w.no[s] + w.Z[s].length;
  const next = (w, s) => { const n = w.nh.length; for (let k = 1; k <= n; k++) { const t = (s + w.dir * k + n * k) % n; if (total(w, t) > 0) return t; } return s; };
  /** Was zu schlagen ist: -1 alles, sonst der Wert. */
  function need(w) { const { x, P } = w; for (let i = P.length - 1; i >= 0; i--) { const r = P[i]; if (x.clr[r]) continue; return r === 0 && x.reset ? -1 : r; } return -1; }
  function fits(w, r, n) { const { x } = w; if (n < 0) return true; if (n === 13) return r === 13; if (x.sp[r]) return true; const d = x.h[r] - x.h[n]; return n === x.low ? d < 0 || (d === 0 && x.o.gleich) : d > 0 || (d === 0 && x.o.gleich); }
  const run = (w) => { const { P } = w; let n = 0; const r = P[P.length - 1]; while (n < P.length && P[P.length - 1 - n] === r) n++; return n; };

  /** n Karten vom Wert r liegen auf dem Stapel: nachziehen, abräumen, weiter. from: 0 Hand, 1 offen, 2 verdeckt oder vom Stapel. */
  function put(w, s, r, n, from) {
    const { x } = w; if (from === 0) { const k = Math.min(n, w.H[s][r]); w.H[s][r] -= k; w.nh[s] -= k; if (n > k) { w.O[s][r] -= n - k; w.no[s] -= n - k; } } else if (from === 1) { w.O[s][r] -= n; w.no[s] -= n; }
    for (let k = 0; k < n; k++) w.P.push(r); while (w.nh[s] < x.voll && w.sp < w.S.length) { w.H[s][w.S[w.sp++]]++; w.nh[s]++; }
    const done = total(w, s) === 0; if (done) w.out.push(s); if (over(w)) return; if (r === x.turn) w.dir = -w.dir;
    if (x.burn[r] || (x.four && (x.solo ? n >= 4 : run(w) >= 4))) { w.P = []; w.turn = done || !x.o.nochmal ? next(w, s) : s; return; }
    if (r === 12 && x.o.ass === 'wahl' && !done) { let t = -1; for (let i = 0; i < w.nh.length; i++) if (i !== s && total(w, i) && (t < 0 || total(w, i) < total(w, t))) t = i; w.turn = t; return; }
    w.turn = next(w, s); if (r === x.skip) w.turn = next(w, w.turn);
  }
  function take(w, s, extra) { for (const r of w.P) w.H[s][r]++; w.nh[s] += w.P.length; if (extra >= 0) { w.H[s][extra]++; w.nh[s]++; } w.P = []; w.turn = w.x.o.nachnehmen === 'selbst' ? s : next(w, s); }
  function over(w) { let left = 0; let one = -1; for (let s = 0; s < w.nh.length; s++) if (total(w, s)) { left++; one = s; } if (left > 1) return false; w.last = left ? one : w.out[w.out.length - 1]; return true; }
  const barred = (w, s, r, n) => w.x.o.schluss && w.x.sp[r] && w.P.length > 0 && total(w, s) === n;

  /** Faustregel: der günstigste Wert, der passt, alle gleichen zusammen, Sonderkarten einzeln. -1: nichts geht. */
  function habit(w, s, rng) {
    const { x } = w; const hand = w.nh[s] > 0; const from = hand ? w.H[s] : w.O[s]; const n = need(w); const top = w.P.length ? w.P[w.P.length - 1] : -1; const same = top >= 0 && x.four && !x.solo ? run(w) : 0; let best = -1; let cost = 1e9; let many = 1; const near = w.P.length;
    for (let r = 0; r < 14; r++) {
      const c = from[r]; if (!c || !fits(w, r, n) || barred(w, s, r, x.sp[r] ? 1 : c)) continue;
      let v = x.cost[r] - (x.sp[r] ? 0 : (c - 1) * 0.9) + (rng ? rng() * 1.2 : 0); if (r === top && same + c >= 4) v -= 8; else if (!x.sp[r] && c >= 4) v -= 6; if (x.burn[r]) v -= Math.min(8, near * 0.7); if (r === 13 && x.pick) v -= Math.min(5, near * 0.4);
      if (v < cost) { cost = v; best = r; many = r === top && same + c >= 4 ? 4 - same : x.sp[r] ? 1 : c; }
    }
    if (best >= 0 && total(w, s) === from[best] && hand && w.nh[s] === from[best]) many = from[best]; return best < 0 ? -1 : best * 16 + many;
  }
  /** Spielt nach Faustregeln zu Ende, höchstens so viele Züge. */
  function playout(w, rng) {
    for (let g = 0; g < 420 && w.last < 0; g++) {
      const s = w.turn; if (w.nh[s] + w.no[s] === 0) { const r = w.Z[s].pop(); if (fits(w, r, need(w)) && !barred(w, s, r, 0)) put(w, s, r, 1, 2); else take(w, s, r); continue; }
      const m = habit(w, s, rng); if (m >= 0) { put(w, s, m >> 4, m & 15, w.nh[s] > 0 ? 0 : 1); continue; }
      if (w.x.o.probieren && w.sp < w.S.length) { const r = w.S[w.sp++]; if (fits(w, r, need(w))) put(w, s, r, 1, 2); else take(w, s, r); continue; }
      let extra = -1; if (w.x.o.offenmit && !w.nh[s]) { for (let r = 0; r < 14; r++) if (w.O[s][r] && (extra < 0 || w.x.cost[r] < w.x.cost[extra])) extra = r; w.O[s][extra]--; w.no[s]--; } take(w, s, extra);
    }
    return w;
  }
  /** Wert für seat: Letzter ist schlecht, frühe Plätze sind ein kleines bisschen besser. Wurde nicht zu Ende gespielt, zählen die Karten. */
  function worth(w, seat) {
    const n = w.nh.length; const list = w.out.slice(); if (w.last < 0) list.push(...w.nh.map((_, s) => s).filter((s) => total(w, s)).sort((a, b) => total(w, a) - total(w, b))); else if (!list.includes(w.last)) list.push(w.last);
    const place = list.indexOf(seat); return w.x.o.wertung === 'platz' ? -place : (place === n - 1 ? -1 : 0) - 0.12 * place / (n - 1);
  }

  /** Führt eine Aktion aus legal() in w aus. */
  function step(w, seat, id, phase) {
    const [verb, card, n] = id.split(':'); const r = card && !/^\d$/.test(card) ? wert(card) : -1;
    if (verb === 'leg') put(w, seat, r, +n, w.nh[seat] > 0 ? 0 : 1); else if (verb === 'nimm') { if (r >= 0) { w.O[seat][r]--; w.no[seat]--; } take(w, seat, r); }
    else if (verb === 'probier') { const c = w.S[w.sp++]; if (fits(w, c, need(w))) put(w, seat, c, 1, 2); else take(w, seat, c); }
    else if (verb === 'an') w.turn = +card; else if (verb === 'rein') put(w, seat, w.P[w.P.length - 1], 4 - run(w), 0);
    if (phase === 'einwurf' && verb === 'lass') w.turn = w.after;
  }

  return {
    choose({ seat, level = 2, rng, legal, game, sample }) {
      const state = sample(); const { phase } = state; const has = (id) => legal.some((a) => a.id === id);
      if (phase === 'tausch') { if (state.wahl[seat]) return `wahl:${state.wahl[seat]}`; return has('beste') && (level > 1 || rng() < 0.35) ? 'beste' : 'fertig'; }
      if (game.stage(state, seat) === 'zu' && phase === 'spiel') return legal[0].id;
      const x = rulesOf(state, game); const w = world(state, x);
      // Gleichwertige Karten nur einmal betrachten
      const seen = new Set(); const moves = legal.filter((a) => { const [verb, card, n] = a.id.split(':'); if (verb === 'rein' && card) return false; const key = `${verb}${card && verb !== 'an' ? wert(card) : card}${n}`; if (seen.has(key)) return false; seen.add(key); return true; }); if (moves.length === 1) return moves[0].id;
      let usual = moves[0].id;
      if (phase === 'einwurf') usual = 'rein'; else if (phase === 'wahl') usual = moves.reduce((a, b) => (total(w, +b.id.slice(3)) < total(w, +a.id.slice(3)) ? b : a)).id;
      else if (has('probier')) usual = 'probier'; else if (moves.every((a) => a.id.startsWith('nimm:'))) usual = moves.reduce((a, b) => (x.cost[wert(b.card)] < x.cost[wert(a.card)] ? b : a)).id;
      else { const m = habit(w, seat, null); usual = m < 0 ? 'nimm' : moves.find((a) => a.card && a.id.startsWith('leg') && wert(a.card) === m >> 4 && +a.id.split(':')[2] === (m & 15))?.id || moves[0].id; }
      if (level === 1) return rng() < 0.45 ? rng.pick(moves.filter((a) => a.id !== 'nimm' || moves.length === 1)).id : usual;
      if (level === 2) return usual;

      let pool = moves.map((a) => ({ id: a.id, sum: 0, sq: 0 })); const end = performance.now() + 120; let rounds = 0;
      while (rounds < 1200 && pool.length > 1 && (rounds < 16 || performance.now() < end)) {
        const base = world(sample(), x); base.after = state.next; const seed = Math.floor(rng() * 2 ** 31); rounds++;
        for (const m of pool) { const y = copy(base); step(y, seat, m.id, phase); const v = worth(playout(y, kit.makeRng(seed)), seat); m.sum += v; m.sq += v * v; }
        if (rounds % 48 === 0) { const top = pool.reduce((a, b) => (b.sum > a.sum ? b : a)); pool = pool.filter((m) => (top.sum - m.sum) / rounds < 2.6 * Math.sqrt(Math.max(0.02, (top.sq + m.sq) / rounds) / rounds)); }   // klar Schlechteres nicht weiter ausprobieren
      }
      const bias = 0.02; const value = (m) => m.sum / rounds + (m.id === usual ? bias : 0); return pool.reduce((a, b) => (value(b) > value(a) ? b : a)).id;
    },
  };
};
