/*
 * KI für Palace. Stufe 1 legt oft irgendetwas Erlaubtes und verschwendet Sonderkarten. Stufe 2 legt das Niedrigste, was passt,
 * hält Sonderkarten zurück und legt beim Tauschen ihre besten Karten offen hin. Stufe 3 merkt sich über sample(), wer welche
 * Karten aufgenommen hat, und spielt jede Möglichkeit in vielen denkbaren Verteilungen bis zum Ende durch.
 * Stufe 4 (Profi) macht das in einem schnelleren Nachbau (Arena) mit zehnmal so vielen Partien, in denen alle besser spielen:
 * Die Faustregel dort weiß, wann der Stapel leer ist und wer gleich fertig wird. Auch das Tauschen am Anfang probiert sie aus.
 *
 * Farben sind egal, deshalb genügen Werte: 0 bis 12 für 2 bis Ass, 13 für den Joker. In der Lage w sind H die Hände und O die
 * offenen Karten als Anzahl je Wert, Z die verdeckten und S der Stapel als Listen, P der Ablagestapel, k die Kartenzahl je Sitz.
 */
export default (kit, tune) => {
  const V = { welten: 12000, zeit: 330, tausch: 420, vorrang: 0.012, weit: 30, ...tune };
  const RANKS = '23456789TJQKAX'; const wert = (c) => (c[0] === 'X' ? 13 : RANKS.indexOf(c[1]));

  let kept = null;
  /** Was welcher Wert tut, einmal je Partie nachgeschlagen. */
  function rulesOf(state, game) {
    const { o } = state; const key = JSON.stringify([o, state.voll]); if (kept?.key === key) return kept; const all = [...RANKS];
    kept = { key, o, h: all.map((r) => game.height(o, r)), sp: all.map((r) => game.special(o, r)), burn: all.map((r) => game.burns(o, r)), clr: all.map((r) => game.clear(o, r)), low: RANKS.indexOf(o.tiefer), skip: RANKS.indexOf(o.aussetzen), turn: RANKS.indexOf(o.richtung), voll: state.voll, reset: o.zwei === 'alles', four: o.vier !== 'aus', plain: o.zwei === 'alles' && o.zehn === 'raeumt' && [o.unsichtbar, o.tiefer, o.aussetzen, o.richtung].every((r) => !r || r === 'aus') && o.ass === 'hoch' && o.joker === 'ohne' && o.vier === 'stapel' && o.gleich && !o.schluss && !o.probieren && o.wertung !== 'platz', solo: o.vier === 'einer', pick: o.joker === 'nehmen' };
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

  /* ---------------------------------------------------------------- */
  /* Profi: die Arena. Dieselben Regeln wie oben, nur ohne neue Listen: alles liegt in festen Feldern. */
  /* ---------------------------------------------------------------- */
  /** Faustregel von Stufe 4, in vielen tausend gedachten Partien gegen sich selbst eingestellt. */
  const K = { raeumt: 21.8, joker: 18, zwei: 9.5, weg: 13, gleiche: 0.2, vierling: 11.8, eigene: 6.7, nah: 0.7, spaet: 0, druck: 0.04, hoch: 1, streu: 0, ass: 0, koenig: 0, dame: 0, dick: 0.01, letzte: 0, ab: 10, ...tune?.faust };
  function arena(x, n) {
    const A = { x, n, H: new Int8Array(n * 14), O: new Int8Array(n * 14), nh: new Int16Array(n), no: new Int16Array(n), Z: new Int8Array(n * 6), nz: new Int16Array(n), S: new Int8Array(112), sl: 0, sp: 0, P: new Int8Array(112), pn: 0, turn: 0, dir: 1, out: new Int8Array(n), outn: 0, last: -1, takes: 0, faust: null };
    A.fit = new Uint8Array(15 * 14); const w = { x, P: [] }; for (let m = -1; m < 14; m++) for (let r = 0; r < 14; r++) A.fit[(m + 1) * 14 + r] = fits(w, r, m) ? 1 : 0; return A;
  }
  const setKeys = ['H', 'O', 'nh', 'no', 'Z', 'nz', 'P', 'out']; const numKeys = ['sl', 'sp', 'pn', 'turn', 'dir', 'outn', 'last', 'takes'];
  function clone4(a, b) { for (const k of setKeys) a[k].set(b[k]); for (const k of numKeys) a[k] = b[k]; }     // der Stapel ändert sich nie, nur die Stelle
  const all4 = (w, s) => w.nh[s] + w.no[s] + w.nz[s];
  const next4 = (w, s) => { const { n, dir } = w; let t = s; for (let k = 0; k < n; k++) { t += dir; if (t >= n) t = 0; else if (t < 0) t = n - 1; if (all4(w, t) > 0) return t; } return s; };
  const need4 = (w) => { const { x, P } = w; for (let i = w.pn - 1; i >= 0; i--) { const r = P[i]; if (x.clr[r]) continue; return r === 0 && x.reset ? -1 : r; } return -1; };
  const run4 = (w) => { const { P } = w; const i = w.pn - 1; if (i < 0) return 0; const r = P[i]; let k = 1; while (k <= i && P[i - k] === r) k++; return k; };
  function over4(w) { let left = 0; let one = -1; for (let s = 0; s < w.n; s++) if (all4(w, s)) { left++; one = s; } if (left > 1) return false; w.last = left ? one : w.out[w.outn - 1]; return true; }
  const barred4 = (w, s, r, k) => w.x.o.schluss && w.x.sp[r] && w.pn > 0 && all4(w, s) === k;
  function put4(w, s, r, n, from) {
    const { x } = w; const at = s * 14 + r; if (from === 0) { const k = Math.min(n, w.H[at]); w.H[at] -= k; w.nh[s] -= k; if (n > k) { w.O[at] -= n - k; w.no[s] -= n - k; } } else if (from === 1) { w.O[at] -= n; w.no[s] -= n; }
    for (let k = 0; k < n; k++) w.P[w.pn++] = r; while (w.nh[s] < x.voll && w.sp < w.sl) { w.H[s * 14 + w.S[w.sp++]] += 1; w.nh[s] += 1; }
    const done = !all4(w, s); if (done) w.out[w.outn++] = s; if (done && over4(w)) return; if (r === x.turn) w.dir = -w.dir;
    if (x.burn[r] || (x.four && (x.solo ? n >= 4 : run4(w) >= 4))) { w.pn = 0; w.turn = done || !x.o.nochmal ? next4(w, s) : s; return; }
    if (r === 12 && x.o.ass === 'wahl' && !done) { let t = -1; for (let i = 0; i < w.n; i++) if (i !== s && all4(w, i) && (t < 0 || all4(w, i) < all4(w, t))) t = i; w.turn = t; return; }
    w.turn = next4(w, s); if (r === x.skip) w.turn = next4(w, w.turn);
  }
  function take4(w, s, extra) {
    const at = s * 14; for (let i = 0; i < w.pn; i++) w.H[at + w.P[i]] += 1; w.nh[s] += w.pn; if (extra >= 0) { w.H[at + extra] += 1; w.nh[s] += 1; } w.pn = 0; w.takes += 1;
    if (w.takes >= 10 * w.n) { let l = -1; for (let i = 0; i < w.n; i++) if (all4(w, i) && (l < 0 || all4(w, i) > all4(w, l) || (all4(w, i) === all4(w, l) && i === s))) l = i; w.last = l; return; }   // so endet auch das Spiel nach zu vielen Aufnahmen
    w.turn = w.x.o.nachnehmen === 'selbst' ? s : next4(w, s);
  }
  /** Die Faustregel: Wert mal 16 plus Zahl der Karten, −1 heißt, nichts geht. */
  function rule4(w, s, k, rng) {
    const { x } = w; const hand = w.nh[s] > 0; const from = hand ? w.H : w.O; const at = s * 14; const row = (need4(w) + 1) * 14; const top = w.pn ? w.P[w.pn - 1] : -1; const same = top >= 0 && x.four && !x.solo ? run4(w) : 0; const late = w.sp >= w.sl; const foe = all4(w, next4(w, s)); const push = foe <= 4 ? k.druck * (5 - foe) : 0;
    let best = -1; let cost = 1e9; let many = 1;
    for (let r = 0; r < 14; r++) {
      const c = from[at + r]; if (!c || !w.fit[row + r]) continue; const sp = x.sp[r]; if (barred4(w, s, r, sp ? 1 : c)) continue; let m = sp ? 1 : c; let v;
      if (x.burn[r]) v = k.raeumt - Math.min(9, w.pn * k.nah); else if (r === 13) v = k.joker - (x.pick ? Math.min(5, w.pn * 0.4) : 0); else if (r === 0 && x.reset) v = k.zwei; else if (x.clr[r]) v = k.weg; else v = x.h[r] + (r === 12 ? k.ass : r === 11 ? k.koenig : r === 10 ? k.dame : 0) + (r === x.low ? 2 : 0) - (c - 1) * k.gleiche - (push + w.pn * k.dick) * x.h[r];
      if (late) v -= sp ? k.spaet : (c - 1) * k.letzte; if (!sp && !late && c > 1 && x.h[r] >= k.ab && k.hoch) m = 1;
      if (r === top && same + c >= 4) { v -= k.vierling; m = 4 - same; } else if (!sp && c >= 4) { v -= k.eigene; m = c; }
      if (rng) v += rng() * k.streu; if (v < cost) { cost = v; best = r; many = m; }
    }
    if (best >= 0 && hand && w.nh[s] === from[at + best] && all4(w, s) === w.nh[s]) many = from[at + best]; return best < 0 ? -1 : best * 16 + many;
  }
  /**
   * Dasselbe für die üblichen Regeln, gelernt aus einer halben Million Partien gegen sich selbst. Je größer die Zahl, desto lieber.
   * wert: je Kartenwert von 2 bis Ass, erst mit Stapel, dann ohne. Steht etwas doppelt da, gilt es ebenso. nach: Der Nächste spielt
   * von der Hand, von seinen offenen Karten oder blind. Dass er nicht schlagen kann, was ich lege, sieht jeder, der aufpasst.
   */
  const G = {
    wert: [[-6.33, 2, 1.23, 0.94, 0.33, -0.56, -1.4, -2.59, -22.43, -4.77, -6.27, -9.82, -11.02], [-9.49, 0.49, 1.24, 1.77, 1.8, 1.6, 0.79, -0.6, -25.66, -2.66, -5.1, -11.54, -20.04]],
    mehr: [3.02, 0.63], rest: [-2.67, -4.08], brand: [-5.46, -8.16], vier: [7.26, 8.95], quartett: [4.74, 5.17],
    nach: [-7.32, -7.58, 5.68], sonder: [-7.87, -3.53, -8.16], hoch: -3.06, stapelSonder: -3.68, vorHand: -2.15, eigene: -1.48, eigeneSonder: 1.86,
    ende: 3.98, leer: 5.14, zweit: 2.11, zweitSonder: -0.87, beginn: -5.89, zwei: -1.25,
    sperrt: [6.08, 13.09], sperrtStapel: [2.89, 9.59], zwingt: 3.18, streu: 1,
  };
  function rule5(w, s, rng) {
    const { x, H, O, P, pn, fit } = w; const hand = w.nh[s] > 0; const from = hand ? H : O; const at = s * 14; const row = (need4(w) + 1) * 14; const top = pn ? P[pn - 1] : -1; const same = pn ? run4(w) : 0; const l = w.sp >= w.sl ? 1 : 0; const nx = next4(w, s); const st = w.nh[nx] ? 0 : w.no[nx] ? 1 : 2; const deep = Math.min(4, pn / 5); const mine = Math.min(4, w.nh[s] / 5); const his = Math.min(3, w.nh[nx] / 5); const total = all4(w, s); const two = w.n === 2; const g = G; let best = -1; let top5 = -1e9;
    for (let r = 0; r < 13; r++) {
      const c = from[at + r]; if (!c || !fit[row + r]) continue; const h = r / 10; let z = g.wert[l][r];
      if (x.sp[r]) {
        z += g.rest[l] * (c - 1) + g.sonder[st] + g.stapelSonder * deep + g.eigeneSonder * mine + (two ? g.zweitSonder : 0) + (r ? g.brand[l] * deep : g.zwei * deep) + (r === top && same >= 3 ? g.vier[l] : 0) + (total === 1 ? g.ende : l && hand && w.nh[s] === 1 ? g.leer : 0) + rng() * g.streu; if (z > top5) { top5 = z; best = r * 16 + (total === c ? c : 1); } continue;
      }
      z += h * (g.nach[st] + g.hoch * deep + g.vorHand * his + g.eigene * mine + (two ? g.zweit : 0) + (pn ? 0 : g.beginn)); let cannot = false; let must = false;
      if (st === 1 || (st === 0 && l)) { const nf = w.nh[nx] ? H : O; const q = (r + 1) * 14; const a = nx * 14; cannot = true; for (let y = 1; y < 13 && cannot; y++) if (y !== 8 && nf[a + y] && fit[q + y]) cannot = false; if (cannot && (nf[a] || nf[a + 8])) { cannot = false; must = true; } }
      for (let m = c; ; m = 1) {
        const four = r === top && same + m >= 4; let v = z + g.mehr[l] * (m - 1) + g.rest[l] * (c - m) + (four ? g.vier[l] : cannot ? g.sperrt[st] + g.sperrtStapel[st] * Math.min(3, (pn + m) / 5) : must ? g.zwingt : 0) + (m >= 4 ? g.quartett[l] : 0) + (total === m ? g.ende : l && hand && w.nh[s] === m ? g.leer : 0) + rng() * g.streu; if (v > top5) { top5 = v; best = r * 16 + m; } if (m === 1) break;
      }
    }
    return best;
  }
  function play4(w, rng, faust = null, most = 700) {
    for (let g = 0; g < most && w.last < 0; g++) {
      const s = w.turn; const k = faust ? faust[s] : K; if (w.nh[s] + w.no[s] === 0) { const r = w.Z[s * 6 + --w.nz[s]]; if (w.fit[(need4(w) + 1) * 14 + r] && !barred4(w, s, r, 0)) put4(w, s, r, 1, 2); else take4(w, s, r); continue; }
      const m = faust || !w.x.plain ? rule4(w, s, k, rng) : rule5(w, s, rng); if (m >= 0) { put4(w, s, m >> 4, m & 15, w.nh[s] > 0 ? 0 : 1); continue; }
      if (w.x.o.probieren && w.sp < w.sl) { const r = w.S[w.sp++]; if (w.fit[(need4(w) + 1) * 14 + r]) put4(w, s, r, 1, 2); else take4(w, s, r); continue; }
      let extra = -1; if (w.x.o.offenmit && !w.nh[s]) { for (let r = 0; r < 14; r++) if (w.O[s * 14 + r] && (extra < 0 || w.x.cost[r] < w.x.cost[extra])) extra = r; w.O[s * 14 + extra] -= 1; w.no[s] -= 1; } take4(w, s, extra);
    }
  }
  /**
   * Wer wird Letzter? Schätzung für einen Stand mitten in der Partie, gelernt aus 400 000 Lagen (üblichen Regeln). Je Sitz zählen:
   * Handkarten, offene, verdeckte, Zehnen, Zweien, Asse, Könige, Bilder, Werte, Doppelte auf der Hand, offen Zehn und Zwei, Ass und König,
   * Bilder, ist dran, muss gleich aufnehmen (wie viel), ist als Nächster dran, leere Hand. Erste Zeile mit Stapel, zweite ohne.
   */
  const SORGE = [
    [0.1, 0, 0, -0.3, -0.05, -0.16, -0.15, -0.13, 0.06, 0.13, -0.42, -0.4, -0.26, -0.03, 0.07, -0.01, 0],
    [0.26, 0.42, 0.6, -0.58, 0.04, -0.29, -0.21, -0.13, 0.44, 0.04, -0.54, -0.49, -0.29, -0.14, 0.42, 0.01, -0.53],
  ];
  const sorge = new Float64Array(8);
  function guess4(w, seat) {
    const { n, H, O } = w; const f = SORGE[w.sp >= w.sl ? 1 : 0]; const need = (need4(w) + 1) * 14; const next = next4(w, w.turn); let all = 0;
    for (let s = 0; s < n; s++) {
      if (!all4(w, s)) { sorge[s] = 0; continue; } const at = s * 14; let kinds = 0; let twins = 0; for (let r = 1; r < 13; r++) { const c = H[at + r]; if (c) { kinds += 1; twins += c - 1; } }
      let z = f[0] * w.nh[s] / 5 + f[1] * w.no[s] + f[2] * w.nz[s] + f[3] * H[at + 8] + f[4] * H[at] + f[5] * H[at + 12] + f[6] * H[at + 11] + f[7] * (H[at + 10] + H[at + 9]) + f[8] * kinds / 4 + f[9] * twins / 3 + f[10] * (O[at + 8] + O[at]) + f[11] * (O[at + 12] + O[at + 11]) + f[12] * (O[at + 10] + O[at + 9]) + (w.nh[s] ? 0 : f[16]);
      if (s === w.turn) { z += f[13]; const from = w.nh[s] ? H : w.no[s] ? O : null; if (from) { let can = false; for (let r = 0; r < 14 && !can; r++) can = from[at + r] > 0 && w.fit[need + r] === 1; if (!can) z += f[14] * w.pn / 5; } } else if (s === next) z += f[15];
      sorge[s] = Math.exp(z); all += sorge[s];
    }
    return -sorge[seat] / all;
  }
  /** Wert für seat, wie worth(): Letzter ist schlecht, frühe Plätze zählen ein wenig. */
  function value4(w, seat) {
    let place = -1; for (let i = 0; i < w.outn; i++) if (w.out[i] === seat) place = i; const n = w.n;
    if (place < 0 || w.last === seat) { if (w.last === seat) place = n - 1; else { place = w.outn; const mine = all4(w, seat); for (let i = 0; i < n; i++) if (i !== seat && all4(w, i) && i !== w.last && all4(w, i) < mine) place += 1; } }
    return w.x.o.wertung === 'platz' ? -place : (place === n - 1 ? -1 : 0) - 0.06 * place / (n - 1);
  }
  /** Lage als Zahlen. Unbekanntes wird für jede Welt neu gemischt, aufgenommene Karten bleiben, wo alle sie gesehen haben. */
  function stage4(state, seat, x, rng) {
    const n = state.hands.length; const base = arena(x, n); const pool = []; const need = new Int16Array(n); const known = new Int8Array(n * 14); const add = (a, s, c) => { a[s * 14 + wert(c)] += 1; };
    state.hands.forEach((h, s) => { base.nh[s] = h.length; for (const c of h) if (s === seat || state.known[c] === s) add(known, s, c); else { pool.push(wert(c)); need[s] += 1; } base.nz[s] = 0; for (const c of state.zu[s]) if (c) { pool.push(wert(c)); base.nz[s] += 1; } for (const c of state.offen[s]) if (c) { add(base.O, s, c); base.no[s] += 1; } });
    for (const c of state.stock) pool.push(wert(c)); base.sl = state.stock.length; base.sp = 0; for (const c of state.pile) base.P[base.pn++] = wert(c); base.turn = state.turn ?? state.next; base.dir = state.dir; for (const s of state.raus) base.out[base.outn++] = s; base.takes = kit.sum(state.nahm); const l = Int8Array.from(pool);
    base.deal = () => { for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const y = l[i]; l[i] = l[j]; l[j] = y; } let k = 0; base.H.set(known); for (let s = 0; s < n; s++) { for (let i = 0; i < need[s]; i++) base.H[s * 14 + l[k++]] += 1; for (let i = 0; i < base.nz[s]; i++) base.Z[s * 6 + i] = l[k++]; } for (let i = 0; i < base.sl; i++) base.S[i] = l[k++]; };
    return base;
  }
  /** Eine Aktion aus legal() in der Arena. */
  function step4(w, seat, id, phase, after) {
    const [verb, card, n] = id.split(':'); const r = card && !/^\d$/.test(card) ? wert(card) : -1;
    if (verb === 'leg') put4(w, seat, r, +n, w.nh[seat] > 0 ? 0 : 1); else if (verb === 'nimm') { if (r >= 0) { w.O[seat * 14 + r] -= 1; w.no[seat] -= 1; } take4(w, seat, r); }
    else if (verb === 'probier') { const c = w.S[w.sp++]; if (w.fit[(need4(w) + 1) * 14 + c]) put4(w, seat, c, 1, 2); else take4(w, seat, c); }
    else if (verb === 'an') w.turn = +card; else if (verb === 'rein') put4(w, seat, w.P[w.pn - 1], 4 - run4(w), 0); if (phase === 'einwurf' && verb === 'lass') w.turn = after;
  }
  const dice4 = (seed) => { let y = seed; return () => { y = (y * 48271) % 2147483647; return y / 2147483647; }; };
  /** Lässt Möglichkeiten in denselben Welten gegeneinander antreten. go(w, i) führt die i-te aus. */
  function contest(base, count, go, seat, rng, end, most, lead = 0, far = 700) {
    const w = arena(base.x, base.n); w.S = base.S; let pool = Array.from({ length: count }, (_, i) => ({ i, sum: 0, sq: 0 })); let k = 0; const mean = (m) => m.sum / Math.max(1, k) + (m.i ? 0 : lead);   // lead: Vorsprung für die erste Möglichkeit, sie gilt, wenn nichts klar besser ist
    for (let t = 1; t <= most && pool.length > 1; t++) {
      if ((t & 3) === 0 && performance.now() > end) break; k = t; base.deal(); const seed = 1 + Math.floor(rng() * 2147483645);
      for (const m of pool) { clone4(w, base); go(w, m.i); if (w.last < 0) play4(w, dice4(seed), null, base.x.plain ? far : 700); const v = w.last < 0 ? guess4(w, seat) : value4(w, seat); m.sum += v; m.sq += v * v; }
      if (k >= 64 && k % 32 === 0) { const top = pool.reduce((a, b) => (mean(b) > mean(a) ? b : a)); const err = (m) => (m.sq / k - (m.sum / k) ** 2) / k; pool = pool.filter((m) => m === top || mean(top) - mean(m) < 2.6 * Math.sqrt(err(m) + err(top) + 1e-9)); }
    }
    return pool.reduce((a, b) => (mean(b) > mean(a) ? b : a)).i;
  }
  /** Tauschen: Welche Karten lege ich offen hin? Probiert alle Auswahlen, die nach Faustregel etwas taugen. */
  function swap4({ seat, rng, legal, game, ms }, state, x) {
    const own = [...state.hands[seat], ...state.offen[seat]]; const zahl = state.offen[seat].length; const seen = new Set(); const sets = []; const score = (c) => x.cost[wert(c)];
    const pick = (from, list) => { if (list.length === zahl) { const key = list.map(wert).sort().join(); if (!seen.has(key)) { seen.add(key); sets.push(list); } return; } for (let i = from; i < own.length; i++) pick(i + 1, [...list, own[i]]); }; pick(0, []);
    const best = game.best(state, seat); const mark = (l) => l.map(wert).sort().join(); const value = (l) => kit.sum(l, score) + (new Set(l.map(wert)).size < l.length ? 2 : 0); const list = [best, ...sets.filter((l) => mark(l) !== mark(best)).sort((a, b) => value(b) - value(a)).slice(0, 9)];
    const base = stage4(state, seat, x, rng); const nh = state.hands[seat].length; const alt = state.alt; const { o, dealer } = state; const n = state.hands.length; const low = (w, i) => { for (let h = -1; h < 15; h++) for (let r = 0; r < 14; r++) if (!x.sp[r] && x.h[r] === h && w.H[i * 14 + r]) return h; return 50; };
    // Ein fester Tausch je Spielweise, danach beginnt, wer die niedrigste Karte hat (oder wen die Regel nennt)
    const plans = list.map((l) => ({ O: tally(l), H: tally(own.filter((c) => !l.includes(c))) }));
    const go = (w, i) => { const p = plans[i]; for (let r = 0; r < 14; r++) { w.O[seat * 14 + r] = p.O[r]; w.H[seat * 14 + r] = p.H[r]; } w.nh[seat] = nh; w.no[seat] = zahl; const first = (dealer + 1) % n; let who = first; if (o.anfang === 'verlierer' && alt) who = alt.letzter; else if (o.anfang === 'sieger' && alt) who = alt.erster; else if (o.anfang !== 'links') for (let k = 0; k < n; k++) { const t = (first + k) % n; if (low(w, t) < low(w, who)) who = t; } w.turn = who; };
    const won = list[contest(base, list.length, go, seat, rng, performance.now() + Math.min(V.tausch, ms * 0.85), V.welten, 0.012)]; return won;
  }
  let plan = null;                                                                // was beim Tauschen offen liegen soll, einmal gerechnet und dann Schritt für Schritt ausgeführt

  function master(job, state, moves, x) {
    const { seat, rng, ms } = job; const base = stage4(state, seat, x, rng); const { phase } = state;
    // Der Zug nach Faustregel steht vorn und gilt, solange kein anderer klar besser ist: In verlorenen Lagen wäre sonst jeder gleich gut
    let usual = moves[0]; if (phase === 'spiel' && moves.some((a) => a.id.startsWith('leg'))) { base.deal(); const m = x.plain ? rule5(base, seat, () => 0) : rule4(base, seat, K, null); usual = moves.find((a) => a.id.startsWith('leg') && wert(a.card) === m >> 4 && +a.id.split(':')[2] === (m & 15)) || usual; }
    const list = [usual, ...moves.filter((a) => a !== usual)]; const i = contest(base, list.length, (w, k) => step4(w, seat, list[k].id, phase, state.next), seat, rng, performance.now() + Math.min(V.zeit, ms * 0.85), V.welten, V.vorrang, V.weit); return list[i].id;
  }
  function trade(job, state, x) {
    const { seat, legal } = job; const has = (id) => legal.some((a) => a.id === id); const cards = [...state.hands[seat], ...state.offen[seat]].sort().join(); if (plan?.cards !== cards || plan.seat !== seat) plan = { cards, seat, want: swap4(job, state, x).map(wert).sort((a, b) => a - b) };
    const want = tally([]); for (const r of plan.want) want[r] += 1; const on = tally(state.offen[seat]); const out = state.offen[seat].find((c) => on[wert(c)] > want[wert(c)]); const into = state.hands[seat].find((c) => on[wert(c)] < want[wert(c)]);
    if (!out || !into) return state.wahl[seat] ? `wahl:${state.wahl[seat]}` : 'fertig'; const chosen = state.wahl[seat]; if (chosen && chosen !== out && chosen !== into) return `wahl:${chosen}`; if (!chosen) return `wahl:${into}`; const other = chosen === into ? out : into; return has(`gegen:${other}`) ? `gegen:${other}` : 'fertig';
  }

  return {
    top: 4, arena: { rulesOf, stage4, play4, clone4, arena, step4, value4, guess4, put4, take4, need4, run4, next4, rule4, rule5, K },            // für Tests und zum Einstellen der Faustregel
    choose(job) {
      const { seat, level = 2, rng, legal, game, sample } = job; if (level === 4) job = { ms: 1200, ...job };
      const state = sample(); const { phase } = state; const has = (id) => legal.some((a) => a.id === id);
      if (phase === 'tausch' && level === 4) return trade(job, state, rulesOf(state, game));
      if (phase === 'tausch') { if (state.wahl[seat]) return `wahl:${state.wahl[seat]}`; return has('beste') && (level > 1 || rng() < 0.35) ? 'beste' : 'fertig'; }
      if (game.stage(state, seat) === 'zu' && phase === 'spiel') return legal[0].id;
      const x = rulesOf(state, game); const w = world(state, x);
      // Gleichwertige Karten nur einmal betrachten
      const seen = new Set(); const moves = legal.filter((a) => { const [verb, card, n] = a.id.split(':'); if (verb === 'rein' && card) return false; const key = `${verb}${card && verb !== 'an' ? wert(card) : card}${n}`; if (seen.has(key)) return false; seen.add(key); return true; }); if (moves.length === 1) return moves[0].id;
      if (level === 4) return master(job, state, moves, x);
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
