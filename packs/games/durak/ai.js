/*
 * KI für Durak. Stufe 1 legt meist das Kleinste, verschenkt aber Trümpfe und nimmt manchmal ohne Not auf. Stufe 2 spielt
 * nach Faustregeln: niedrig angreifen, billig schlagen, gute Karten sparen, solange der Stapel reicht. Stufe 3 merkt sich
 * über sample() alle gefallenen und aufgenommenen Karten und spielt jede Möglichkeit in vielen denkbaren Verteilungen bis
 * zum Schluss durch. Sind bei leerem Stapel nur noch zwei dabei, kennt sie jede Karte und rechnet das Ende genau aus.
 *
 * Karten sind hier Zahlen: Farbe * 13 + Rang (0 bis 12), Joker 52 und 53. Ein Spielstand w ist ein flaches Objekt:
 * H Hände, S Stapel, a und d Angriffs- und Abwehrkarten, k bis zu dieser Stelle ist alles geschlagen, ph 0 Angriff,
 * 1 Abwehr, 2 Nachlegen, 3 Mitgeben, 4 Ende. rk sind die Werte auf dem Tisch als Bits, no die Werte, zu denen jemand schon Nein gesagt hat.
 */
export default (kit, tune) => {
  const RANKS = '23456789TJQKA';
  const num = (c) => (c[0] === 'X' ? 51 + Number(c[1]) : 'CSHD'.indexOf(c[0]) * 13 + RANKS.indexOf(c[1]));
  const name = (k) => (k > 51 ? `X${k - 51}.0` : `${'CSHD'[k / 13 | 0]}${RANKS[k % 13]}.0`);
  const bit = (k) => (k > 51 ? 0 : 1 << (k % 13)); const bits = (text) => { let m = 0; for (const r of text || '') if (r !== 'X') m |= 1 << RANKS.indexOf(r); return m; };

  /** Was für die ganze Runde gleich bleibt: wer wen schlägt und wie viel eine Karte wert ist. */
  let kept = null;
  function rulesOf(state, game) {
    const o = state.o; const key = JSON.stringify([o, state.trumpf, state.teams, state.voll]); if (kept?.key === key) return kept;
    const beat = new Uint8Array(54 * 54); const val = new Float64Array(54); const ts = 'CSHD'.indexOf(state.trumpf); const low = RANKS.indexOf(state.niedrig);
    for (let a = 0; a < 54; a++) { val[a] = a > 51 ? 22 + a - 51 : (a % 13 - low) * 9 / (12 - low) + ((a / 13 | 0) === ts ? 10 : o.pik && (a / 13 | 0) === 1 ? 2 : 0); for (let d = 0; d < 54; d++) if (a !== d && game.beats(o, state.trumpf, name(a), name(d))) beat[a * 54 + d] = 1; }
    const trump = (c) => c > 51 || (c / 13 | 0) === ts;
    kept = { key, o, beat, val, ts, low, trump, teams: state.teams, voll: state.voll, cap: o.grenze === 'sechs' ? 6 : 99, push: o.schieben !== 'aus' }; return kept;
  }

  function world(state, x) {
    let rk = 0; const a = []; const d = []; const v = []; let more = false;
    for (const p of state.paare) { a.push(num(p.a)); d.push(p.d ? num(p.d) : -1); v.push(p.von); rk |= bit(num(p.a)) | (p.d ? bit(num(p.d)) : 0); if (p.dazu) more = true; }
    return { x, H: state.hands.map((h) => h.map(num)), S: state.stock.map(num), sp: 0, a, d, v, ang: state.ang, opf: state.opfer, gr: state.grenze, ph: { angriff: 0, abwehr: 1, nachlegen: 2, zugabe: 3 }[state.phase] ?? 2, rk, no: state.fertig.map(bits), nimmt: state.nimmt, clean: !state.weg.length, more, seen: bits(state.gezeigt.map((c) => c[1])), first: state.zug === 1, out: state.raus.slice(), gone: state.leer.slice(), lost: -1, sixes: 0 };
  }
  const copy = (w) => ({ ...w, H: w.H.map((h) => h.slice()), a: w.a.slice(), d: w.d.slice(), v: w.v.slice(), no: w.no.slice(), out: w.out.slice(), gone: w.gone.slice() });

  /* ------------------------------------------------------- Regeln, schnell */
  const mates = (w, p, q) => p === q || (w.x.teams !== null && w.x.teams[p] === w.x.teams[q]);
  const next = (w, s) => { const n = w.H.length; for (let k = 1; k <= n; k++) { const t = (s + k) % n; if (w.H[t].length) return t; } return -1; };
  const foe = (w, s) => { const n = w.H.length; for (let k = 1; k <= n; k++) { const t = (s + k) % n; if (w.H[t].length && !mates(w, s, t)) return t; } return -1; };
  const cap = (w) => Math.min(w.x.cap, w.x.o.erste5 && w.clean ? 5 : 99);
  const openOne = (w) => { for (let i = 0; i < w.a.length; i++) if (w.d[i] < 0) return i; return -1; };
  function drop(w, s, c) { const h = w.H[s]; h.splice(h.indexOf(c), 1); w.rk |= bit(c); if (!h.length) w.gone.push(s); }
  function put(w, s, c) { drop(w, s, c); w.a.push(c); w.d.push(-1); w.v.push(s); }
  function begin(w, s) { w.ang = s; w.opf = foe(w, s); w.a = []; w.d = []; w.v = []; w.rk = 0; w.no.fill(0); w.nimmt = false; w.more = false; w.gr = Math.min(cap(w), w.H[w.opf].length); w.ph = 0; w.first = false; }
  function lose(w, s) { w.lost = s; w.ph = 4; }
  const lowest = (w) => { let n = 0; for (let i = 0; i < w.a.length; i++) if (w.d[i] < 0 && w.a[i] < 52 && w.a[i] % 13 === w.x.low) n++; return n; };
  /** Wie settle() im Spiel. */
  function settle(w) {
    if (w.sp >= w.S.length) {
      let mine = 0; let others = 0; let left = 0; for (let s = 0; s < w.H.length; s++) if (mates(w, s, w.opf)) mine += w.H[s].length; else others += w.H[s].length; for (const c of w.d) if (c < 0) left++;
      if (!others && (w.nimmt || mine > left)) { w.sixes = lowest(w); for (const s of w.gone) w.out.push(s); lose(w, w.opf); return; }
    }
    w.ph = w.nimmt ? 3 : openOne(w) >= 0 ? 1 : 2;
  }
  function wrap(w) {
    const { ang, opf, x } = w; const n = w.H.length; const six = w.nimmt ? lowest(w) : 0;
    if (w.nimmt) { const h = w.H[opf]; for (const c of w.a) h.push(c); for (const c of w.d) if (c >= 0) h.push(c); const g = w.gone.indexOf(opf); if (g >= 0) w.gone.splice(g, 1); } else w.clean = false;
    if (w.sp < w.S.length) {
      const fill = (s) => { if (w.out.includes(s)) return; const h = w.H[s]; if (h.length >= x.voll || w.sp >= w.S.length) return; if (!h.length) { const g = w.gone.indexOf(s); if (g >= 0) w.gone.splice(g, 1); } while (h.length < x.voll && w.sp < w.S.length) h.push(w.S[w.sp++]); };
      if (x.o.auffuellen === 'folge') for (const s of w.v) if (s !== opf) fill(s);
      for (let k = 0; k < n; k++) { const s = (ang + k) % n; if (s !== opf) fill(s); } fill(opf);
    }
    for (const s of w.gone) w.out.push(s); w.gone = [];
    let left = 0; let last = -1; let one = -1; let sides = 0; for (let s = 0; s < n; s++) if (w.H[s].length) { left++; last = s; const t = x.teams ? x.teams[s] : s; if (one < 0) { one = t; sides = 1; } else if (one !== t) sides = 2; }
    if (sides < 2) { w.sixes = w.nimmt ? six : 0; lose(w, left ? last : x.o.gleich === 'verteidiger' ? w.out.at(-1) : -1); return; }
    begin(w, !w.nimmt && w.H[opf].length ? opf : next(w, opf));
  }
  /** Darf s gerade nachlegen? */
  function may(w, s) {
    if (!w.H[s].length || mates(w, s, w.opf)) return false; const m = w.x.o.nachlegen; if (m === 'alle') return true; if (m === 'keiner') return false; if (s === w.ang) return true; if (m === 'angreifer') return false;
    if (next(w, w.opf) === s) return true; const n = w.H.length; for (let k = 1; k < n; k++) { const t = (w.opf - k + n) % n; if (w.H[t].length || t === w.ang) return t === s; } return false;
  }
  /** Zu wem ließe sich der Angriff weiterschieben? extra Karten kommen dazu. */
  function passTo(w, extra) {
    if (!w.x.push || w.more || w.a[0] > 51 || (w.x.o.erstnicht && w.first)) return -1; for (const c of w.d) if (c >= 0) return -1;
    const t = foe(w, w.opf); const k = w.a.length + extra; return t >= 0 && w.H[t].length >= k && k <= cap(w) ? t : -1;
  }
  function pass(w, t) { w.ang = w.opf; w.opf = t; w.gr = Math.min(cap(w), w.H[t].length); }

  /* ------------------------------------------------------------ Faustregeln */
  /** Werte aus vielen Partien gegen sich selbst: bis zu welchem Preis man schlägt, nachlegt und mitgibt. */
  const P = { beat: 14, late: 20, add: 8, gift: 7, pair: 1.8, fresh: 1.4 };

  function lead(w, s, rng) {
    const h = w.H[s]; const { val, trump } = w.x; let best = h[0]; let cost = 1e9; let count = 0; for (const c of h) if (c < 52) count |= 1 << (c % 13);
    for (const c of h) {
      let same = 0; if (count) for (const e of h) if (e !== c && e < 52 && c < 52 && e % 13 === c % 13 && !trump(e)) same++;
      const v = val[c] - P.pair * same + (rng ? rng() * 1.5 : 0); if (v < cost) { cost = v; best = c; }
    }
    return best;
  }
  function defend(w, s, rng) {
    const { beat, val, trump, push, o } = w.x; const h = w.H[s]; const left = w.S.length - w.sp; const dry = left <= 0;
    let i = -1; let need = 0; for (let k = 0; k < w.a.length; k++) if (w.d[k] < 0) { need++; if (i < 0 || val[w.a[k]] > val[w.a[i]]) i = k; }   // die schwerste Karte zuerst
    let best = -1; let cost = 1e9; for (const c of h) if (beat[w.a[i] * 54 + c]) { const v = val[c] + (w.rk & bit(c) ? 0 : P.fresh); if (v < cost) { cost = v; best = c; } }
    if (push) {
      const t = passTo(w, 1); if (t >= 0) { let mine = -1; for (const c of h) if (c < 52 && c % 13 === w.a[0] % 13 && (mine < 0 || val[c] < val[mine])) mine = c; if (mine >= 0 && (!trump(mine) || best < 0 || cost > val[mine] + 2 || need > 1)) { put(w, s, mine); pass(w, t); return true; } }
      if (o.schieben === 'zeigen' && w.a[0] < 52 && !(w.seen & bit(w.a[0]))) { const u = passTo(w, 0); const show = w.x.ts * 13 + w.a[0] % 13; if (u >= 0 && h.includes(show)) { w.seen |= bit(show); pass(w, u); return true; } }
    }
    const limit = dry ? 99 : (left > 6 * w.H.length ? P.beat : left > 6 ? (P.beat + P.late) / 2 : P.late) + (rng ? (rng() - 0.5) * 4 : 0);
    if (best < 0 || cost > limit) return false;
    if (need > 1) { let sure = 0; for (let k = 0; k < w.a.length; k++) if (w.d[k] < 0) for (const c of h) if (beat[w.a[k] * 54 + c]) { sure++; break; } if (sure < need || h.length < need) return false; }
    drop(w, s, best); w.d[i] = best; return true;
  }
  /** Was s nachlegt (gift: der Verteidiger nimmt ohnehin auf), oder -1. */
  function more(w, s, gift, rng) {
    const h = w.H[s]; const { val, trump } = w.x; const dry = w.sp >= w.S.length; let best = -1; let cost = 1e9; const no = w.no[s]; let good = 0;
    for (const c of h) { const b = bit(c); if (!(w.rk & b)) { good++; continue; } if (no & b) continue; if (val[c] < cost) { cost = val[c]; best = c; } }
    if (best < 0) return -1; const noise = rng ? (rng() - 0.5) * 2.5 : 0;
    if (dry) return !trump(best) || !good || h.length <= 2 ? best : -1;
    return cost + noise <= (gift ? P.gift : P.add) + (w.S.length - w.sp <= 6 ? 2 : 0) ? best : -1;
  }
  /** Spielt nach Faustregeln bis zum Ende. */
  function playout(w, rng) {
    const n = w.H.length;
    for (let g = 0; g < 900 && w.ph !== 4; g++) {
      if (w.ph === 0) { put(w, w.ang, lead(w, w.ang, rng)); settle(w); }
      else if (w.ph === 1) { if (!defend(w, w.opf, rng)) { w.nimmt = true; w.no.fill(0); if (w.x.o.zugabe) settle(w); else if (w.sp >= w.S.length) { settle(w); if (w.ph !== 4) wrap(w); } else wrap(w); } else settle(w); }
      else {
        let any = false; const gift = w.ph === 3;
        for (let k = 0; k < n && !any && w.a.length < w.gr; k++) { const s = (w.ang + k) % n; if (!may(w, s)) continue; const c = more(w, s, gift, rng); if (c >= 0) { put(w, s, c); any = true; settle(w); } }
        if (!any) wrap(w);
      }
    }
    return w;
  }
  /** Was der Ausgang für seat bedeutet, in Strichen. */
  function worth(w, seat) {
    if (w.lost < 0) return 0; const { o, teams } = w.x; const lost = mates(w, seat, w.lost); const extra = o.klappen && lost ? w.sixes : 0; if (o.wertung !== 'platz' || teams) return lost ? -1 - extra : 0;
    return lost ? 1 - w.H.length - extra : 0 - Math.max(0, w.out.filter((s) => s !== w.lost).indexOf(seat));
  }

  /* --------------------------------------------------- Endspiel zu zweit */
  /** Rechnet genau aus, wie es ausgeht: 1 gewinnt der Angreifer, 0 unentschieden, -1 verliert er. Hände als je zwei Zahlen mit Bits. null, wenn die Zeit nicht reicht. */
  function solver(x, clean, until) {
    const { beat, val, o } = x; const memo = new Map(); let nodes = 0; const STOP = { stop: true };
    const list = (lo, hi) => { const out = []; for (let m = lo; m; m &= m - 1) out.push(31 - Math.clz32(m & -m)); for (let m = hi; m; m &= m - 1) out.push(57 - Math.clz32(m & -m)); return out.sort((p, q) => val[p] - val[q]); };   // lo: Kreuz und Pik, hi: Herz, Karo und Joker
    const L = (c) => (c < 26 ? 1 << c : 0); const U = (c) => (c < 26 ? 0 : 1 << (c - 26)); const size = (lo, hi) => { let n = 0; for (let m = lo; m; m &= m - 1) n++; for (let m = hi; m; m &= m - 1) n++; return n; };
    const none = o.gleich === 'verteidiger' ? 1 : 0;   // beide zugleich fertig: für den Angreifer
    const keyOf = (a, b, c, d, e) => { let h = 0x9e3779b9; let g = 0x85ebca6b; for (const v of [a, b, c, d, e]) { h = Math.imul(h ^ v, 0x5bd1e995); h ^= h >>> 15; g = Math.imul(g ^ v, 0x1b873593); g ^= g >>> 13; } return (h >>> 0) * 2097152 + (g >>> 11); };
    const tick = () => { if ((++nodes & 1023) === 0 && performance.now() > until) throw STOP; };
    const most = (n, fresh) => Math.min(x.cap, o.erste5 && fresh ? 5 : 99, n);

    /** Neuer Angriff von A gegen D. */
    function start(al, ah, dl, dh, fresh, shown) {
      tick(); if (!al && !ah) return dl || dh ? 1 : none; if (!dl && !dh) return -1;
      const key = keyOf(al, ah, dl, dh, (fresh ? 1 : 0) | shown << 1); const old = memo.get(key); if (old !== undefined) return old; memo.set(key, 0);   // kommt dieselbe Lage unterwegs wieder, dreht man sich im Kreis
      let best = -1; const gr = most(size(dl, dh), fresh); const hand = list(al, ah);
      for (const c of hand) {
        best = Math.max(best, answer(al & ~L(c), ah & ~U(c), dl, dh, [c], 0, 0, bit(c), 1, gr, fresh, shown, true)); if (best === 1) break;
        if (o.mehrfach && c < 52) { const same = hand.filter((e) => e < 52 && e % 13 === c % 13); if (same[0] !== c) continue; let nl = al & ~L(c); let nh = ah & ~U(c); const open = [c]; for (const e of same.slice(1, gr)) { nl &= ~L(e); nh &= ~U(e); open.push(e); best = Math.max(best, answer(nl, nh, dl, dh, open.slice(), 0, 0, bit(c), open.length, gr, fresh, shown, true)); } if (best === 1) break; }
      }
      memo.set(key, best); return best;
    }
    /** D muss die offenen Karten schlagen. tl, th: was schon geschlagen auf dem Tisch liegt. */
    function answer(al, ah, dl, dh, open, tl, th, rk, k, gr, fresh, shown, whole) {
      tick(); if (!al && !ah && size(dl, dh) > open.length) return 1;
      const a = open[0]; let best = 1;   // aus Sicht des Angreifers, D sucht das Kleinste
      for (const c of list(dl, dh)) {
        if (!beat[a * 54 + c]) continue; const nl = dl & ~L(c); const nh = dh & ~U(c); const rest = open.slice(1); const t1 = tl | L(a) | L(c); const t2 = th | U(a) | U(c); const r = rk | bit(a) | bit(c);
        const v = rest.length ? answer(al, ah, nl, nh, rest, t1, t2, r, k, gr, fresh, shown, false) : attack(al, ah, nl, nh, t1, t2, r, k, gr, fresh, shown); if (v < best) { best = v; if (best === -1) return -1; }
      }
      if (whole && x.push && a < 52 && !(o.erstnicht && fresh)) {
        const have = size(al, ah); const top = most(99, fresh);
        if (have > k && k + 1 <= top) for (const c of list(dl, dh)) if (c < 52 && c % 13 === a % 13) { const v = -answer(dl & ~L(c), dh & ~U(c), al, ah, [...open, c], tl, th, rk, k + 1, most(have, fresh), fresh, shown, true); if (v < best) { best = v; if (best === -1) return -1; } }
        const s = x.ts * 13 + a % 13; if (o.schieben === 'zeigen' && !(shown & bit(a)) && have >= k && (dl & L(s) || dh & U(s))) { const v = -answer(dl, dh, al, ah, open, tl, th, rk, k, most(have, fresh), fresh, shown | bit(a), true); if (v < best) { best = v; if (best === -1) return -1; } }
      }
      if (best > -1) { let gl = tl; let gh = th; for (const c of open) { gl |= L(c); gh |= U(c); } best = Math.min(best, give(al, ah, dl, dh, gl, gh, rk, k, gr, fresh, -1, shown)); }
      return best;
    }
    /** Alles ist geschlagen: A legt nach oder lässt es. */
    function attack(al, ah, dl, dh, tl, th, rk, k, gr, fresh, shown) {
      tick(); if (!al && !ah) return dl || dh ? 1 : none; if (!dl && !dh) return -1;
      let best = -start(dl, dh, al, ah, false, shown); if (best === 1 || k >= gr || o.nachlegen === 'keiner') return best;
      for (const c of list(al, ah)) if (rk & bit(c)) { best = Math.max(best, answer(al & ~L(c), ah & ~U(c), dl, dh, [c], tl, th, rk, k + 1, gr, fresh, shown, false)); if (best === 1) return 1; }
      return best;
    }
    /** D nimmt auf: A gibt noch etwas mit, immer in aufsteigender Folge, damit nichts doppelt gerechnet wird. */
    function give(al, ah, dl, dh, tl, th, rk, k, gr, fresh, last, shown) {
      tick(); if (!al && !ah) return 1; let best = start(al, ah, dl | tl, dh | th, fresh, shown); if (best === 1 || k >= gr || !o.zugabe || o.nachlegen === 'keiner') return best;
      for (const c of list(al, ah)) if (c > last && rk & bit(c)) { best = Math.max(best, give(al & ~L(c), ah & ~U(c), dl, dh, tl | L(c), th | U(c), rk, k + 1, gr, fresh, c, shown)); if (best === 1) return 1; }
      return best;
    }

    /** Wert der Lage w für den, der gerade dran ist. */
    return (w, seat) => {
      const m = (h) => { let lo = 0; let hi = 0; for (const c of h) { lo |= L(c); hi |= U(c); } return [lo, hi]; };
      if (w.ph === 4) return w.lost < 0 ? 0 : w.lost === seat ? -1 : 1;
      const [al, ah] = m(w.H[w.ang]); const [dl, dh] = m(w.H[w.opf]); const done = []; const open = []; w.a.forEach((c, i) => { if (w.d[i] < 0) open.push(c); else done.push(c, w.d[i]); }); const [tl, th] = m(done); const sign = seat === w.ang ? 1 : -1;
      try {
        if (w.ph === 0) return sign * start(al, ah, dl, dh, w.clean, w.seen);
        if (w.ph === 1) return sign * answer(al, ah, dl, dh, open, tl, th, w.rk, w.a.length, w.gr, w.clean, w.seen, !done.length && !w.more);
        if (w.ph === 2) return sign * attack(al, ah, dl, dh, tl, th, w.rk, w.a.length, w.gr, w.clean, w.seen);
        const [gl, gh] = m(open); return sign * give(al, ah, dl, dh, tl | gl, th | gh, w.rk, w.a.length, w.gr, w.clean, -1, w.seen);
      } catch (e) { if (e === STOP) return null; throw e; }
    };
  }

  /* ----------------------------------------------------------------- Züge */
  /** Führt eine Aktion aus legal() im schnellen Spielstand aus. fertig heißt: Zu diesen Werten legt s nichts mehr. */
  function step(w, seat, id) {
    const [verb, card, k] = id.split(':'); const c = card && num(card);
    if (verb === 'an') { const same = [c, ...w.H[seat].filter((e) => e !== c && e < 52 && c < 52 && e % 13 === c % 13).sort((p, q) => w.x.val[p] - w.x.val[q])].slice(0, +k || 1); for (const e of same) put(w, seat, e); settle(w); }
    else if (verb === 'ab') { drop(w, seat, c); w.d[+k] = c; settle(w); }
    else if (verb === 'schieb') { const t = passTo(w, 1); put(w, seat, c); pass(w, t); settle(w); }
    else if (verb === 'zeig') { w.seen |= bit(c); pass(w, foe(w, w.opf)); settle(w); }
    else if (verb === 'nimm') { w.nimmt = true; w.no.fill(0); if (w.x.o.zugabe && w.x.o.nachlegen !== 'keiner') settle(w); else { settle(w); if (w.ph !== 4) wrap(w); } }
    else if (verb === 'dazu') { put(w, seat, c); w.more = true; settle(w); }
    else if (verb === 'fertig') { w.no[seat] |= w.rk; let any = false; for (let s = 0; s < w.H.length && !any; s++) any = w.a.length < w.gr && may(w, s) && w.H[s].some((e) => w.rk & bit(e) & ~w.no[s]); if (!any) wrap(w); }
  }

  /* --------------------------------------------- Stufe 4: ein Suchbaum */
  const code = (kind, c = 0, k = 0) => kind * 8192 + c * 64 + k; const [AN, AB, SCHIEB, ZEIG, NIMM, DAZU, FERTIG] = [1, 2, 3, 4, 5, 6, 7]; const VERB = { an: AN, ab: AB, schieb: SCHIEB, zeig: ZEIG, nimm: NIMM, dazu: DAZU, fertig: FERTIG };
  const codeOf = (id) => { const [verb, card, k] = id.split(':'); return code(VERB[verb], card ? num(card) : 0, verb === 'an' ? +k || 1 : +k || 0); };
  /** Wer muss sich entscheiden? Beim Nachlegen der Reihe nach ab dem Angreifer. Will oder kann niemand mehr, geht es mit dem nächsten Angriff weiter. */
  function actor(w) {
    for (let guard = 0; guard < 60 && w.ph !== 4; guard++) {
      if (w.ph === 0) return w.ang; if (w.ph === 1) return w.opf; const n = w.H.length;
      if (w.a.length < w.gr) for (let k = 0; k < n; k++) { const s = (w.ang + k) % n; if (!may(w, s)) continue; const free = w.rk & ~w.no[s]; if (free) for (const c of w.H[s]) if (free & bit(c)) return s; } wrap(w);
    }
    return -1;
  }
  /** Alle Züge von s. Beim Abwehren kommt immer die schwerste offene Karte zuerst dran. */
  function moves(w, s, out) {
    const h = w.H[s]; let n = 0; const { x } = w;
    if (w.ph === 0) { for (const c of h) { out[n++] = code(AN, c, 1); if (x.o.mehrfach && c < 52) { let same = 0; let first = true; for (const e of h) if (e < 52 && e % 13 === c % 13) { same++; if (x.val[e] < x.val[c]) first = false; } if (first) for (let k = 2; k <= Math.min(same, w.gr); k++) out[n++] = code(AN, c, k); } } return n; }
    if (w.ph === 1) {
      let i = -1; let need = 0; for (let k = 0; k < w.a.length; k++) if (w.d[k] < 0) { need++; if (i < 0 || x.val[w.a[k]] > x.val[w.a[i]]) i = k; } if (need <= h.length) for (const c of h) if (x.beat[w.a[i] * 54 + c]) out[n++] = code(AB, c, i);
      if (x.push) { const t = passTo(w, 1); if (t >= 0) for (const c of h) if (c < 52 && c % 13 === w.a[0] % 13) out[n++] = code(SCHIEB, c); if (x.o.schieben === 'zeigen' && w.a[0] < 52 && !(w.seen & bit(w.a[0])) && passTo(w, 0) >= 0) { const c = x.ts * 13 + w.a[0] % 13; if (h.includes(c)) out[n++] = code(ZEIG, c); } }
      out[n++] = code(NIMM); return n;
    }
    for (const c of h) if (w.rk & bit(c)) out[n++] = code(DAZU, c); out[n++] = code(FERTIG); return n;
  }
  function act(w, s, m) {
    const kind = Math.floor(m / 8192); const c = (m >> 6) & 127; const k = m & 63;
    if (kind === AN) { put(w, s, c); if (k > 1) { const same = w.H[s].filter((e) => e < 52 && e % 13 === c % 13).sort((p, q) => w.x.val[p] - w.x.val[q]).slice(0, k - 1); for (const e of same) put(w, s, e); } settle(w); }
    else if (kind === AB) { drop(w, s, c); w.d[k] = c; settle(w); } else if (kind === SCHIEB) { const t = passTo(w, 1); put(w, s, c); pass(w, t); settle(w); } else if (kind === ZEIG) { w.seen |= bit(c); pass(w, foe(w, w.opf)); settle(w); }
    else if (kind === NIMM) { w.nimmt = true; w.no.fill(0); settle(w); if (w.ph !== 4 && (!w.x.o.zugabe || w.x.o.nachlegen === 'keiner')) wrap(w); } else if (kind === DAZU) { put(w, s, c); w.more = true; settle(w); } else w.no[s] |= w.rk;
  }
  /** Der Zug nach Faustregeln. */
  function usualOf(w, s) {
    if (w.ph === 0) return code(AN, lead(w, s, null), 1); if (w.ph === 1) { const v = copy(w); if (!defend(v, s, null)) return code(NIMM); if (v.a.length > w.a.length) return code(SCHIEB, v.a.at(-1)); if (v.opf !== w.opf) return code(ZEIG, w.x.ts * 13 + w.a[0] % 13); const i = v.d.findIndex((c, k) => c >= 0 && w.d[k] < 0); return code(AB, v.d[i], i); }
    const c = more(w, s, w.ph === 3, null); return c >= 0 ? code(DAZU, c) : code(FERTIG);
  }
  /* --------------------------------------------- Gelernte Spielweise */
  /*
   * So ziehen in Stufe 4 alle in den gedachten Partien. Jeder Zug bekommt eine Note aus wenigen Merkmalen, der mit der besten wird gespielt (mit etwas Zufall).
   * Die Gewichte stammen aus Selbstspiel: In einigen zehntausend Lagen wurde jeder Zug oft zu Ende gespielt, und die Gewichte wurden so gestellt, dass die
   * Spielweise das Beste davon trifft. Je Entscheidung (Angriff, Abwehr, Nachlegen, Mitgeben) gibt es drei Zeilen: voller Stapel, bald leer, leer.
   */
  const FEW = 9; const NOTE = new Float64Array(FEW); const GUM = Float64Array.from({ length: 1024 }, (_, i) => -Math.log(-Math.log((i + 0.5) / 1024)));
  const stage = (w) => { const left = w.S.length - w.sp; return left <= 0 ? 2 : left <= 2 * w.H.length ? 1 : 0; };
  /** Merkmale einer Karte: Höhe, Trumpf, Höhe des Trumpfs, gleiche ohne Trumpf auf der Hand. */
  function lookAt(w, s, c, f) { const { x } = w; const t = x.trump(c); const high = c > 51 ? 1 : (c % 13 - x.low) / (12 - x.low); f[0] = 1; f[1] = t ? 0 : high; f[2] = t ? 1 : 0; f[3] = t ? high : 0; let same = 0; if (c < 52) for (const e of w.H[s]) if (e !== c && e < 52 && e % 13 === c % 13 && !x.trump(e)) same++; f[4] = same; }
  function features(w, s, m, f) {
    const kind = Math.floor(m / 8192); const c = (m >> 6) & 127; const n = w.H[s].length; const foeN = w.H[w.opf].length;
    if (kind === NIMM) { let v = 0; let tr = 0; let k = 0; for (const c1 of w.a) { k++; v += w.x.val[c1]; if (w.x.trump(c1)) tr++; } for (const c1 of w.d) if (c1 >= 0) { k++; v += w.x.val[c1]; if (w.x.trump(c1)) tr++; } f[0] = 0; f[1] = k / 6; f[2] = v / 40; f[3] = tr; f[4] = n / 6; f[5] = 0; f[6] = 0; f[7] = 0; f[8] = 0; return; }
    if (kind === FERTIG) { f.fill(0); return; }
    lookAt(w, s, c, f);
    if (kind === AN) { f[5] = foeN <= 2 ? w.x.val[c] / 20 : 0; f[6] = n === 1 ? 1 : 0; f[7] = n <= 3 ? f[1] : 0; f[8] = n <= 3 ? f[2] : 0; }
    else if (kind === AB) { let need = 0; for (const d of w.d) if (d < 0) need++; f[5] = w.rk & bit(c) ? 1 : 0; f[6] = need - 1; f[7] = n / 6; f[8] = w.a.length / 6; }
    else if (kind === DAZU) { f[5] = foeN / 6; f[6] = n / 6; f[7] = n === 1 ? 1 : 0; f[8] = w.a.length / 6; }
    else { f[5] = 0; f[6] = 0; f[7] = 0; f[8] = 0; }                                                                              // schieben und zeigen: siehe style()
  }
  const WISE = [[-0,-8.14,-8.09,-3.87,1.5,0,0,0,0,0,0,0,0,0],[0,-9.94,-9.04,-5.09,1.96,0,0,0,0,0,0,0,0,0],[-0,-8.37,-8.7,-3.01,0.51,-3.63,0,0.35,-2.54,0,0,0,0,0],[-1.66,3.34,-3.08,10.26,3.79,6.02,0,-1.12,-0.38,0,0.45,3.93,3.65,1.12],[-2.48,1.88,-7.89,4.29,2.78,6.55,0,0.05,4.37,0,-7.13,4.57,-1.26,-0.05],[7.58,1.9,-5.47,-1.28,1.47,5.13,0,3.19,3.84,0,-3.33,-1.83,-1.05,-3.19],[1.36,-4.2,-8.51,-3.33,-2.57,0.06,3.12,0,2.42,0,0,0,0,0],[4.25,-1.75,-8.04,-4.39,-2.19,4.5,-1.1,-0.01,1.81,0,0,0,0,0],[4.46,-1.79,-4.14,-1.43,-1.06,1.85,3.21,1.28,2.71,0,0,0,0,0],[1.11,-6.11,-8.97,-3.33,0.83,-0.71,3.96,0.03,2.07,0,0,0,0,0],[2.54,-1.78,-9.06,-4.01,-0.96,1.21,0.93,-0,1.88,0,0,0,0,0],[5.36,-2.64,-9.44,-3.82,-0.12,0.61,-0,0.76,1.13,0,0,0,0,0]];
  const FEAT = new Float64Array(FEW); const MOVES = new Int32Array(120);
  const TURNS = (w) => (w.ph === 0 ? 0 : w.ph === 1 ? 1 : w.ph === 2 ? 2 : 3);
  function style(w, s, dice, heat = 1) {
    const n = moves(w, s, MOVES); if (n === 1) return MOVES[0]; const g = WISE[TURNS(w) * 3 + stage(w)]; let best = MOVES[0]; let top = -1e9;
    for (let i = 0; i < n; i++) { const m = MOVES[i]; const kind = Math.floor(m / 8192); features(w, s, m, FEAT); let v = 0; if (kind === NIMM) for (let k = 0; k < 5; k++) v += g[FEW + k] * FEAT[k]; else for (let k = 0; k < FEW; k++) v += g[k] * FEAT[k]; if (kind === SCHIEB || kind === ZEIG) v += 1.5; if (dice) v += heat * GUM[Math.floor(dice() * 1024)]; if (v > top) { top = v; best = m; } }
    return best;
  }
  function playWise(w, dice) { for (let g = 0; g < 900 && w.ph !== 4; g++) { const s = actor(w); if (s < 0) break; act(w, s, style(w, s, dice)); } return w; }
  /** Ist die Suche entschieden? Wenn der Zweite in der restlichen Zeit nicht mehr aufholen kann oder schon deutlich schlechter ist. kids: { v, w } Besuche und Summe. */
  function settled(kids, rounds, began, until) {
    let a = null; let b = null; for (const k of kids) if (k) { if (!a || k.v > a.v) { b = a; a = k; } else if (!b || k.v > b.v) b = k; } if (!a || !b) return false; const now = performance.now();
    if (a.v - b.v > rounds * (until - now) / Math.max(1, now - began)) return true; const p = a.w / a.v; const q = b.w / b.v; return a.v > 300 && b.v > 40 && p - q > 3.5 * Math.sqrt(0.25 / a.v + 0.25 / b.v);
  }
  /**
   * Suchbaum nach Informationsmengen: Jeder Durchgang nimmt eine neue gedachte Verteilung und geht im selben Baum ein Stück tiefer. Jeder Sitz sucht darin,
   * was für ihn gut ist, am Rand geht es mit den Faustregeln weiter. first: die Züge, die an der Wurzel erlaubt sind.
   */
  function tree(draw, seat, first, rng, ms, most) {
    const root = { n: 0, sum: 0, kids: new Map(), usual: undefined }; const until = performance.now() + ms; const LIST = Array.from({ length: 80 }, () => new Int32Array(120)); let rounds = 0; const dice = kit.makeRng(Math.floor(rng() * 2 ** 31));
    while (T4.fix ? rounds < T4.fix : rounds < most && (rounds < 40 || performance.now() < until)) {
      if (!T4.fix && rounds > 300 && rounds % 64 === 0 && settled(root.kids.values(), rounds, until - ms, until)) break;
      const w = draw(); let node = root; const path = []; rounds += 1;
      for (let depth = 0; depth < 80 && w.ph !== 4; depth++) {
        const who = depth ? actor(w) : seat; if (who < 0) break; const list = depth ? LIST[depth] : first; const n = depth ? moves(w, who, list) : first.length; if (n === 1) { act(w, who, list[0]); continue; }
        if (node.usual === undefined) node.usual = T4.wise ? style(w, who, null) : usualOf(w, who); const reach = depth ? T4.reach : T4.root; let best = null; let top = -1e9; let move = -1; const mean = node.n ? node.sum / node.n : 0.6; const log = Math.log(node.n + 1);
        for (let k = 0; k < n; k++) { const m = list[k]; const kid = node.kids.get(m); const v = !kid ? mean + (m === node.usual ? 0.3 : -T4.shy) + reach * Math.sqrt(log / 2) + dice() * 1e-3 : kid.w / kid.v + reach * Math.sqrt(log / kid.v); if (v > top) { top = v; best = kid; move = m; } }
        const fresh = !best; if (fresh) { best = { n: 0, sum: 0, v: 0, w: 0, kids: new Map(), usual: undefined }; node.kids.set(move, best); } path.push([node, best, who]); act(w, who, move); node = best; if (fresh) break;
      }
      if (T4.wise) playWise(w, dice); else playout(w, dice); const scale = w.x.o.wertung === 'platz' && !w.x.teams ? w.H.length : 1; for (const [up, kid, who] of path) { const v = Math.max(0, 1 + worth(w, who) / scale); up.n += 1; up.sum += v; kid.v += 1; kid.w += v; }
    }
    const list = [...root.kids].map(([m, k]) => ({ m, v: k.v, mean: k.w / k.v })).sort((a, b) => b.v - a.v); const most4 = list[0].v; const got = list.filter((x) => x.v >= T4.share * most4).sort((a, b) => b.mean - a.mean);
    const plain = got.find((x) => x.m === root.usual);              // kein sichtbarer Unterschied: dann der gewöhnliche Zug
    return plain && plain.v > 60 && plain.mean > got[0].mean - T4.lean * Math.sqrt(0.25 / plain.v) ? [plain, ...got] : got;
  }
  const BASE = { reach: 0.3, shy: 0.05, wise: 1, lean: 0.5, root: 0.8, share: 0.3, fix: 0, ...tune }; const T4 = { ...BASE };   // Neugier, Abzug für nie Probiertes, gelernte Spielweise statt Faustregeln, Neigung zum gewöhnlichen Zug in Standardfehlern, Neugier an der Wurzel, ab diesem Anteil der Besuche des Ersten zählt der Schnitt, feste Zahl von Durchgängen statt der Uhr (Tests)
  /** Gedachte Verteilungen in einem Rutsch: Welche Karten offen sind, bleibt gleich, nur der Rest wird neu gemischt. */
  function dealerOf(state, seat, x, rng) {
    const base = world(state, x); const spots = []; state.hands.forEach((h, s) => { if (s !== seat) h.forEach((c, i) => { if (state.known[c] !== s) spots.push([base.H[s], s, i]); }); }); const tail = state.offen ? 1 : 0; for (let i = 0; i < base.S.length - tail; i++) spots.push([base.S, -1, i]);
    const cards = spots.map(([l, , i]) => l[i]); return () => { for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const c = cards[i]; cards[i] = cards[j]; cards[j] = c; } const w = copy(base); w.S = base.S.slice(); spots.forEach(([, s, i], k) => { if (s < 0) w.S[i] = cards[k]; else w.H[s][i] = cards[k]; }); return w; };
  }

  /** Der Zug nach Faustregeln als id. */
  function habit(w, seat, legal) {
    const has = (id) => legal.some((a) => a.id === id); const v = copy(w); const { val } = w.x;
    if (w.ph === 0) {
      const c = lead(w, seat, null); const same = legal.filter((a) => a.cards && a.card === name(c)); if (!same.length) return `an:${name(c)}`;
      const dull = w.H[seat].filter((e) => e < 52 && c < 52 && e % 13 === c % 13 && !w.x.trump(e)).length; const best = same.filter((a) => a.cards.length <= Math.max(1, dull)).at(-1); return best?.id || same[0].id;
    }
    if (w.ph === 1) {
      const n = v.a.length; const seen = v.seen; if (!defend(v, seat, null)) return 'nimm';
      if (v.a.length > n) return `schieb:${name(v.a.at(-1))}`; if (v.seen !== seen) return legal.find((a) => a.id.startsWith('zeig'))?.id || 'nimm';
      const i = v.d.findIndex((c, k) => c >= 0 && w.d[k] < 0); const id = `ab:${name(v.d[i])}:${i}`; return has(id) ? id : 'nimm';
    }
    const c = more(w, seat, w.ph === 3, null); const id = c >= 0 ? `dazu:${name(c)}` : 'fertig'; return has(id) ? id : legal.filter((a) => a.id.startsWith('dazu')).sort((a, b) => val[num(a.card)] - val[num(b.card)])[0]?.id || 'fertig';
  }

  /** Schummeln: erwischen und selbst probieren. Liefert eine id oder null, wenn normal gespielt wird. */
  function trick(state, seat, level, rng, legal, game) {
    const ids = new Set(legal.map((a) => a.id)); const sharp = rng() < [0, 0.35, 0.65, 0.92, 1][level]; const falsch = state.paare.some((p) => (seat === state.opfer ? p.falsch && !p.d : p.d && !game.beats(state.o, state.trumpf, p.a, p.d)));
    if (ids.has('gut')) return falsch && sharp ? 'ruf' : 'gut'; if (ids.has('ruf') && falsch && sharp) return 'ruf';
    const flip = legal.find((a) => a.id === 'mogel'); if (!flip) return null; const bad = legal.filter((a) => (a.id.startsWith('ab:') || a.id.startsWith('dazu:')) && a.tone === 'red'); const plain = legal.filter((a) => a.card);
    if (flip.selected) { const pick = bad.length ? bad : plain; return pick.length ? pick.sort((a, b) => 'CSHDX'.indexOf(a.card[0]) - 'CSHDX'.indexOf(b.card[0]) || (a.card < b.card ? -1 : 1))[0].id : 'mogel'; }
    return level < 3 && state.phase === 'abwehr' && !plain.length && rng() < 0.22 ? 'mogel' : null;
  }

  return {
    top: 4,
    choose({ seat, level = 2, rng, legal, game, options, sample, ms = 400 }) {
      const state = sample(); if (options?.schummeln) { const t = trick(state, seat, level, rng, legal, game); if (t) return t; legal = legal.filter((a) => !['mogel', 'ruf', 'gut'].includes(a.id) && a.tone !== 'red' || a.id === 'nimm'); }
      if (legal.some((a) => a.id === 'tausch') && (level > 1 || rng() < 0.6)) return 'tausch'; const moves = legal.filter((a) => a.id !== 'tausch'); if (moves.length === 1) return moves[0].id;
      const x = rulesOf(state, game); const w = world(state, x); const usual = habit(w, seat, moves);
      if (level === 1) {
        const r = rng(); if (w.ph === 1 && r < 0.12) return 'nimm'; if (w.ph === 1) { const all = moves.filter((a) => a.id.startsWith('ab:')); if (r < 0.4 && all.length) return rng.pick(all).id; return all.length ? all.sort((a, b) => x.val[num(a.card)] - x.val[num(b.card)])[0].id : usual; }
        if (r < 0.4) return rng.pick(moves).id; return usual;
      }
      if (level === 2) return usual;

      const begun = performance.now(); const live = w.H.filter((h) => h.length).length; let pool = moves.map((a) => ({ id: a.id, sum: 0, sq: 0 }));
      // Zu zweit bei leerem Stapel ist alles bekannt.
      if (live === 2 && !w.S.length && w.H.every((h, s) => h.length || s === seat || s === w.ang || s === w.opf) && !x.teams) {
        const value = solver(x, w.clean, begun + (level > 3 ? ms * 0.6 : 70)); let best = -2; let late = false; const rated = [];
        for (const m of [...pool].sort((a, b) => (b.id === usual) - (a.id === usual))) { const y = copy(w); step(y, seat, m.id); const v = value(y, seat); if (v === null) { late = true; break; } rated.push([m, v]); best = Math.max(best, v); if (best === 1) break; }
        if (late) { const alive = pool.filter((m) => !rated.some(([r, v]) => r === m && v < 0)); if (alive.length) pool = alive; }   // Zeit um: Wenigstens fallen die sicher verlorenen Züge weg
        else { pool = rated.filter(([, v]) => v === best).map(([m]) => m); if (best === 1 || pool.length === 1) return pool[0].id; if (pool.some((m) => m.id === usual)) return usual; }
      }
      const pr = options?.probe?.[level] || {}; Object.assign(T4, BASE, pr); if (level > 3) ms = pr.ms || ms;
      if (level > 3 && w.H.length > 2) { if (pool.length === 1) return pool[0].id; const by = new Map(pool.map((m) => [codeOf(m.id), m.id])); const got = tree(dealerOf(state, seat, x, rng), seat, [...by.keys()], rng, Math.max(10, begun + ms - performance.now()), 60000); return by.get(got[0].m); }
      const end = begun + (level > 3 ? ms : 125); let rounds = 0;   // zu zweit auch in Stufe 4: Die gelernten Gewichte stammen aus Partien zu viert und bringen dort nichts
      const most = level > 3 ? 20000 : 900;
      while (rounds < most && pool.length > 1 && (rounds < 16 || performance.now() < end)) {
        const base = world(sample(), x); const seed = Math.floor(rng() * 2 ** 31); rounds++;
        for (const m of pool) { const y = copy(base); step(y, seat, m.id); const v = worth(playout(y, kit.makeRng(seed)), seat); m.sum += v; m.sq += v * v; }
        if (rounds % 48 === 0) { const lead1 = pool.reduce((a, b) => (b.sum > a.sum ? b : a)); pool = pool.filter((m) => { const n = rounds; const gap = (lead1.sum - m.sum) / n; const sd = Math.sqrt(Math.max(0.02, (lead1.sq + m.sq) / n) / n); return gap < 2.6 * sd; }); }   // klar Schlechteres nicht weiter ausprobieren
      }
      const bias = 0.035; const best = pool.reduce((a, b) => (b.sum / rounds + (b.id === usual ? bias : 0) > a.sum / rounds + (a.id === usual ? bias : 0) ? b : a)); return best.id;
    },
  };
};
