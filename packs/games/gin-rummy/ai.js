/*
 * KI für Gin Rommé. Stufe 1 hält nur den Rest klein und verschätzt sich dabei. Stufe 2 achtet
 * zusätzlich darauf, was der Gegner von der Ablage genommen und liegen gelassen hat. Stufe 3 rechnet
 * jede denkbare nächste Karte durch (in Messungen war das mehr wert als Vorsicht beim Abwerfen).
 * Vor dem Klopfen denkt sie sich viele mögliche Gegnerblätter aus und schätzt, ob Weiterspielen
 * mehr bringt. Die Zugabe von 4 Punkten gleicht aus, dass sie beim Durchspielen einfacher spielt.
 *
 * Hausregeln: Welche Reihen es gibt und was ein Ass kostet, sagt das Rechenwerk des Spiels (game.calc). Zuschläge je Runde und
 * die Partien bei Hollywood machen einen Sieg mehr wert als den anderen, das fließt ins Klopfen ein. Darf man nur mit Gin
 * aufhören, sammelt sie genauso weiter: In Messungen war kein Plan besser, der nur auf passende Karten und nicht auf die Punkte sah.
 *
 * Stufe 4 („Profi“) schätzt das Blatt des Gegners aus allem, was er abgeworfen, genommen und liegen gelassen hat (dream), und spielt
 * jeden Zug, auch Klopfen, in vielen solchen Verteilungen zu Ende. Die Faustregeln darin stammen aus dem Selbstspiel: Wer auf Gin
 * wartet, gewinnt mehr, als er durch frühes Klopfen der anderen verliert, solange er weiß, wann Schluss sein muss.
 *
 * Karten sind Zahlen: Farbe × 13 + Höhe (Ass 0 … König 12). Eine Hand ist je Farbe ein Bitmuster.
 */
export default (kit, tune) => {
  let PROFI = { most: 6000, least: 8, think: 60, wide: 7, old: 1, cut: 2.6, margin: 0.8, ...tune };   // Verteilungen höchstens und mindestens, Tauschschritte je gedachtem Blatt, Züge zur Auswahl, ab wann einer ausscheidet und wie deutlich er besser sein muss
  const SUITS = 'CHSD'; const RANKS = 'A23456789TJQK';
  const num = (id) => SUITS.indexOf(id[0]) * 13 + RANKS.indexOf(id[1]); const id = (c) => `${SUITS[(c / 13) | 0]}${RANKS[c % 13]}.0`;
  /** Abstand zweier Höhen. Passt das Ass auch über den König, liegen die beiden nebeneinander. */
  const apart = (w, a, b) => { const d = Math.abs((a % 13) - (b % 13)); return w.round ? Math.min(d, 13 - d) : d; };

  /** Übrige Punkte der Hand (Liste von Zahlen), ohne skip und mit extra. game ist hier das Rechenwerk für die geltenden Regeln. */
  const M = [0, 0, 0, 0];
  function rest(game, hand, skip = -1, extra = -1) {
    M[0] = M[1] = M[2] = M[3] = 0; for (const c of hand) if (c !== skip) M[(c / 13) | 0] |= 1 << (c % 13);
    if (extra >= 0) M[(extra / 13) | 0] |= 1 << (extra % 13);
    return game.left(M[0], M[1], M[2], M[3]);
  }
  /** Kleinster Rest, wenn man mit extra elf Karten hat und die beste ablegt (nicht extra selbst, falls keep). */
  function after(game, hand, extra, keep = false) {
    let best = keep ? 999 : rest(game, hand); for (const c of hand) { const n = rest(game, hand, c, extra); if (n < best) best = n; } return best;
  }

  /** Was weiß der Sitz? */
  function look(state, seat, game, part) {
    const o = game.opt(state); const calc = game.calc(state); const val = Array.from({ length: 52 }, (_, c) => calc.worth(id(c)));
    const rules = { calc, val, round: o.ass !== 'unten', wrap: o.ass === 'rund', gin: o.gin, under: o.unter, box: part.box, mine: part.mine, his: part.his };
    const you = 1 - seat; const hand = state.hands[seat].map(num); const pile = state.pile.map(num); const theirs = state.known[you].map(num);
    const seen = new Set([...hand, ...pile, ...theirs]); const unseen = []; for (let c = 0; c < 52; c++) if (!seen.has(c)) unseen.push(c);
    return { ...rules, hand, pile, theirs, unseen, refused: state.refused[you].map(num), size: state.hands[you].length, limit: state.limit, stock: state.stock.length, draws: state.draws };
  }

  /** Wie sehr hilft die Karte dem Gegner? Zählt, welche Kombinationen er damit fertig hätte. */
  function danger(w, card) {
    const s = (card / 13) | 0; const r = card % 13; const have = new Set(w.theirs); const free = new Set(w.unseen); const p = w.size / Math.max(w.size, w.unseen.length);
    const odds = (c) => (have.has(c) ? 1 : free.has(c) ? p : 0); let sum = 0;
    const others = [0, 1, 2, 3].filter((x) => x !== s).map((x) => odds(x * 13 + r)); sum += others[0] * others[1] + others[0] * others[2] + others[1] * others[2];
    for (let from = r - 2; from <= r; from++) if ((from >= 0 && from + 2 < 13) || (w.round && [11, -2].includes(from)) || (w.wrap && [12, -1].includes(from))) { let q = 1; for (let k = from; k < from + 3; k++) if (k !== r) q *= odds(s * 13 + (k + 13) % 13); sum += q; }
    for (const x of w.refused) if (x % 13 === r || (((x / 13) | 0) === s && apart(w, x, r) === 1)) sum *= 0.7;   // Nachbarn hat er schon verschmäht
    return sum;
  }
  /** Wie gut steht eine Zehnerhand da? Kleiner ist besser: Rest jetzt und im Schnitt nach der nächsten Karte. */
  function outlook(game, w, hand, deep) {
    const now = rest(game, hand);
    if (!deep) return now; let sum = 0;
    for (const u of w.unseen) sum += Math.min(now, after(game, hand, u)); return now * 0.15 + (sum / Math.max(1, w.unseen.length)) * 1.1;
  }

  /** Denkbares Gegnerblatt. Je länger die Runde dauert, desto besser geordnet: aus mehreren Zufallsblättern das beste. */
  function guess(game, w, rng, n = w.size) {
    let best = null; let low = 1e9; const tries = 1 + Math.floor(w.draws / 2.5);
    for (let t = 0; t < tries; t++) {
      const pool = w.unseen.slice(); const hand = w.theirs.slice(); while (hand.length < n && pool.length) { const k = (rng() * pool.length) | 0; hand.push(pool[k]); pool[k] = pool.at(-1); pool.pop(); }
      const left = rest(game, hand); if (left < low) { low = left; best = hand; }
    }
    return best;
  }

  /* ---------------------------------------------------------- Durchspielen */
  /** Einfacher Zug für das Durchspielen: Rest klein halten, bei Gleichstand das Höchste weg. */
  function shed(game, w, hand, not) { let best = -1; let low = 1e9; for (const c of hand) { if (c === not) continue; const v = rest(game, hand, c) - w.val[c] * 0.04 + near(w, hand, c) * 0.9; if (v < low) { low = v; best = c; } } return best; }
  const near = (w, hand, c) => { let n = 0; for (const x of hand) if (x !== c && (x % 13 === c % 13 || (((x / 13) | 0) === ((c / 13) | 0) && apart(w, x, c) < 3))) n++; return n; };
  /** So viel ist ein Sieg mit points für den Klopfer wert, eine Niederlage ist negativ: samt Kasten und in allen Partien, in denen er zählt. */
  const stake = (w, points, me) => (points > 0 ? points + w.box : points - w.box) * (points > 0 === me ? w.mine : w.his);
  /** Ergebnis in Punkten aus Sicht des Klopfers. Beim Anlegen genügt hier eine Schätzung. */
  function settle(game, w, mine, theirs) {
    const a = rest(game, mine); const b = rest(game, theirs); if (a === 0) return w.gin + b;
    let c = b; if (b) { const melds = game.arrange(mine.map(id)).melds; c = game.layOff(theirs.map(id), melds).left; }
    return c <= a ? -(w.under + a - c) : c - a;
  }
  /** Spielt die Runde ab hier zu Ende. me hat gerade abgelegt, der Gegner ist dran. */
  function playout(game, w, mine, theirs, up, rng) {
    const pool = w.unseen.filter((c) => !theirs.includes(c)); for (let i = pool.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; const t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
    const hands = [mine.slice(), theirs.slice()]; let who = 1; let top = up; let stock = Math.min(w.stock, pool.length);
    for (let n = 0; n < 40 && stock > 2; n++) {
      const h = hands[who]; const now = rest(game, h); let card; let taken = -1;
      if (top >= 0 && after(game, h, top, true) < now - 3) { card = top; taken = top; } else { card = pool[--stock]; if (card === undefined) break; }
      h.push(card); const d = shed(game, w, h, taken); h.splice(h.indexOf(d), 1); top = d; const left = rest(game, h);
      if (left <= w.limit) { const v = stake(w, settle(game, w, h, hands[1 - who]), who === 0); return who === 0 ? v : -v; }
      who = 1 - who;
    }
    return 0;
  }

  /** Entscheidung im Duell: seat ist 0 oder 1, legal und state kennen nur diesen Tisch. */
  function decide({ seat, level, rng, legal, state, kern, part }) {
    const has = (x) => legal.some((a) => a.id === x); if (has('gross')) return 'gross';
    const w = look(state, seat, kern, part); const { hand, calc } = w;

    /* Ziehen: Lohnt die offene Karte? */
    if (has('nehmen') || has('ablage') || has('stapel')) {
      const yes = has('nehmen') ? 'nehmen' : 'ablage'; const no = has('passen') ? 'passen' : 'stapel'; if (!has(yes)) return no;
      const top = w.pile.at(-1); const now = rest(calc, hand); const then = after(calc, hand, top, true);
      if (level === 1) return then < now - 2 || (then < now && rng() < 0.5) ? yes : no;
      const joins = rest(calc, hand, -1, top) - now < 0;                          // steckt sie danach in einer Kombination?
      if (then <= w.limit && then < now && (joins || then <= 5)) return yes;
      if (joins) return yes;
      let sum = 0; for (const u of w.unseen) sum += Math.min(now, after(calc, hand, u)); const stock = sum / Math.max(1, w.unseen.length);
      return then < stock - (level > 2 ? 1.5 : 6) ? yes : no;
    }

    /* Ablegen oder klopfen */
    const plays = legal.filter((a) => a.card).map((a) => num(a.card)); const knock = has('klopfen') && kern.knockWith(state, seat);
    if (knock && knock.left === 0) return 'klopfen';
    if (level === 1) {
      if (knock && rng() < 0.85) return 'klopfen'; let best = plays[0]; let low = 1e9;
      for (const c of plays) { const v = rest(calc, hand, c) + rng() * 5; if (v < low) { low = v; best = c; } } return `ab:${id(best)}`;
    }
    let best = plays[0]; let low = 1e9; const deep = level > 2;
    for (const c of plays) {
      const ten = hand.filter((x) => x !== c); const v = outlook(calc, w, ten, deep) + (deep ? 0 : danger(w, c) * 6) - w.val[c] * 0.05; if (v < low) { low = v; best = c; }
    }
    if (!knock) return `ab:${id(best)}`;
    if (!deep) return knock.left <= 10 && (w.draws < 14 || knock.left <= 5) ? 'klopfen' : `ab:${id(best)}`;

    // Klopfen oder weiter? Beides an denselben gedachten Gegnerblättern messen
    const mine = hand.filter((c) => id(c) !== knock.card); const stay = hand.filter((c) => c !== best); let a = 0; let b = 0; let n = 0; const end = performance.now() + 150;
    for (; n < 160 && (n < 24 || performance.now() < end); n++) { const theirs = guess(calc, w, rng, 10); a += stake(w, settle(calc, w, mine, theirs), true); b += playout(calc, w, stay, theirs, best, rng); }
    return a / n >= b / n + 2 * (w.mine + w.his) ? 'klopfen' : `ab:${id(best)}`;
  }

  /* ---------------------------------------------------------------- */
  /* Profi: eine eigene schnelle Welt                                   */
  /* ---------------------------------------------------------------- */
  /** calc: Rechenwerk der Hausregel. o: { limit, gin, under, big, box, mine, his, round, wrap }. W: Gewichte der schnellen Spielweise. */
  function makeWorld(calc, o, W) {
    const { left } = calc; const V = Array.from({ length: 52 }, (_, c) => calc.worth(id(c))); const H = [new Uint16Array(4), new Uint16Array(4)]; const K = [new Uint16Array(4), new Uint16Array(4)]; const G = new Uint16Array(4); const D = [new Uint16Array(4), new Uint16Array(4)]; const X = [new Uint16Array(4), new Uint16Array(4)];      // Blätter, offen Genommenes, Gesehenes (Ablage), Abgeworfenes, Verschmähtes
    const stock = new Uint8Array(52); const deck = new Uint8Array(52); let n = 0; let top = -1; let turn = 0; let draws = 0; let seed = 1; let over = false; let score = 0;
    const rand = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; }; const rest = (h) => left(h[0], h[1], h[2], h[3]);
    const T4 = [0, 0, 0, 0];
    /** Wie viele Karten, die noch kommen können, machen aus c und einer Nachbarin eine Kombination? */
    function links(h, seen, c) {
      const s = (c / 13) | 0; const r = c % 13; let v = 0; const m = h[s]; const dead = m | seen[s]; let mate = 0; let free = 0;
      for (let x = 0; x < 4; x++) if (x !== s) { if (h[x] >> r & 1) mate++; else if (!(seen[x] >> r & 1)) free++; } if (mate) v += W.set * free * mate;
      const on = (k) => (k < 0 || k > 12 ? (o.round && (k === 13 || k === -1) ? m >> (k + 13) % 13 & 1 : 0) : m >> k & 1); const may = (k) => (k < 0 || k > 12 ? (o.round && (k === 13 || k === -1) ? !(dead >> (k + 13) % 13 & 1) : false) : !(dead >> k & 1));
      if (on(r - 1)) { if (may(r - 2)) v += W.run; if (!on(r + 1) && may(r + 1)) v += W.run; } if (on(r + 1)) { if (may(r + 2)) v += W.run; if (!on(r - 1) && may(r - 1)) v += W.run; }
      if (on(r - 2) && !on(r - 1) && may(r - 1)) v += W.run; if (on(r + 2) && !on(r + 1) && may(r + 1)) v += W.run; return v;
    }
    /** Hilft die Karte dem Gegner? Nach dem, was er offen genommen hat. */
    function gift(k, c) { const s = (c / 13) | 0; const r = c % 13; let v = 0; for (let x = 0; x < 4; x++) if (x !== s && k[x] >> r & 1) v += W.gift; if (k[s] >> (r + 1) & 1 || (r && k[s] >> (r - 1) & 1)) v += W.gift; return v; }
    /** Beste Ablage: möglichst wenig Rest, möglichst viele Aussichten. */
    function shed(p, not) {
      const h = H[p]; const k = K[1 - p]; const late = draws * W.late; let best = -1; let low = 1e9;
      for (let s = 0; s < 4; s++) for (let m = h[s]; m; m &= m - 1) { const r = 31 - Math.clz32(m & -m); const c = s * 13 + r; if (c === not) continue; h[s] &= ~(1 << r); const v = rest(h) * (1 + late) - V[c] * W.high + links(h, G, c) + gift(k, c); h[s] |= 1 << r; if (v < low) { low = v; best = c; } }
      return best;
    }
    const has = (h, c) => h[(c / 13) | 0] >> c % 13 & 1; const put = (h, c) => { h[(c / 13) | 0] |= 1 << c % 13; }; const cut = (h, c) => { h[(c / 13) | 0] &= ~(1 << c % 13); };
    /** Kleinster Rest nach dem Nehmen von c, wenn eine andere Karte geht. */
    function after(h, c) { put(h, c); let best = 999; for (let s = 0; s < 4; s++) for (let m = h[s]; m; m &= m - 1) { const x = s * 13 + 31 - Math.clz32(m & -m); if (x === c) continue; h[s] &= ~(m & -m); const v = rest(h); h[s] |= m & -m; if (v < best) best = v; } cut(h, c); return best; }
    const near = (h, c) => { const s = (c / 13) | 0; const r = c % 13; const m = h[s]; let q = 0; for (let x = 0; x < 4; x++) if (x !== s) q += h[x] >> r & 1; if (q > 1) return true; const b = o.round ? m | m << 13 : m; const on = (k) => k >= 0 && (b >> k & 1); return (on(r - 1) && on(r - 2)) || (on(r - 1) && on(r + 1)) || (on(r + 1) && on(r + 2)) || (o.round && ((on(r + 12) && on(r + 11)) || (on(r + 12) && on(r + 1)))); };
    /** Was bleibt dem Gegner nach dem Anlegen? Schnell gerechnet: Er legt an, was an die Kombinationen des Klopfers passt. */
    function settle(p) {
      const a = rest(H[p]); const u = H[1 - p]; const b = rest(u); if (a === 0) return { a, b, v: o.gin + b }; let c = b;
      if (b) { const m = calc.arrange(list(H[p])); c = calc.layOff(list(u), m.melds).left; } return { a, b: c, v: c <= a ? -(o.under + a - c) : c - a };
    }
    const list = (h) => { const out = []; for (let s = 0; s < 4; s++) for (let r = 0; r < 13; r++) if (h[s] >> r & 1) out.push(id(s * 13 + r)); return out; };
    /** Wert für Sitz 0. Zuschläge je Runde machen einen Sieg mehr wert. */
    function end(p, v) { over = true; const won = v > 0 ? p : 1 - p; const x = (Math.abs(v) + o.box) * (won === 0 ? o.mine : o.his); score = won === 0 ? x : -x; }
    function throwOut(p, c) { cut(H[p], c); cut(K[p], c); put(G, c); put(D[p], c); top = c; }
    function step() {
      const p = turn; const h = H[p]; let taken = -1; if (n <= 2) { over = true; score = 0; return; }
      if (top >= 0) { const now = rest(h); if (near(h, top)) { const x = after(h, top); if (x < now - W.meld || (x <= o.limit && x < now)) taken = top; } else if (W.take < 50 && V[top] < W.low) { const x = after(h, top); if (x < now - W.take) taken = top; } }
      if (taken >= 0) { put(h, taken); put(K[p], taken); cut(G, taken); } else { if (top >= 0) put(X[p], top); put(h, stock[--n]); draws += 1; } finish(p, taken);
    }
    function finish(p, taken) {
      const h = H[p]; if (o.big && rest(h) === 0) { end(p, o.big + rest(H[1 - p])); return; } const c = shed(p, taken); throwOut(p, c); const r = rest(h);
      if (r <= o.limit) { if (r === 0 || wants(p, r)) { end(p, settle(p).v); return; } } else if (r <= o.limit + 4) { put(h, c); let best = -1; let low = 99; for (let s = 0; s < 4; s++) for (let m = h[s]; m; m &= m - 1) { const x = s * 13 + 31 - Math.clz32(m & -m); if (x === taken) continue; h[s] &= ~(m & -m); const v = rest(h); h[s] |= m & -m; if (v < low) { low = v; best = x; } } if (low <= o.limit && (low === 0 || wants(p, low))) { cut(h, best); cut(K[p], best); end(p, settle(p).v); return; } cut(h, c); }
      turn = 1 - p;
    }
    /** Klopfen oder auf Gin warten? */
    const wants = (p, r) => { const k = W.knock + W.knockLate * draws; if (r > k) return false; return !W.outs || r <= k - W.outs * outs(H[p]); };
    /** Wie viele ungesehene Karten machen aus der Hand Gin? */
    function outs(h) { let k = 0; for (let c = 0; c < 52; c++) if (!has(h, c) && !has(G, c) && near(h, c) && after(h, c) === 0) k++; return k; }
    /* ---- Was hält der Gegner? ---- */
    const F = new Float64Array(9); const ones = (x) => { let k = 0; for (; x; x &= x - 1) k++; return k; };
    /** Merkmale eines denkbaren Blatts h für Sitz p: wie geordnet es ist und wie gut es zu dem passt, was er abgeworfen und liegen gelassen hat. */
    function traits(h, p) {
      const d = D[p]; const x = X[p]; const all = h[0] | h[1] | h[2] | h[3]; F.fill(0); F[0] = rest(h) / 10; F[1] = F[0] * Math.min(20, draws) / 10; let pairs = 0;
      for (let s = 0; s < 4; s++) {
        const m = h[s]; const near = (m << 1 | m >> 1) & 8191; const far = (m << 2 | m >> 2) & 8191; const a = h[(s + 1) & 3]; const b = h[(s + 2) & 3]; const c = h[(s + 3) & 3]; const two = (a & b) | (a & c) | (b & c); const made = (m << 1 & m >> 1) | (m << 1 & m << 2) | (m >> 1 & m >> 2) | two;
        F[2] += ones(near & d[s]); F[3] += ones((a | b | c) & d[s]); F[4] += ones(made & d[s] & 8191); F[5] += ones(made & x[s] & 8191); F[6] += ones(near & x[s]) + ones((a | b | c) & x[s]); pairs += ones(m & m >> 1) + ones(m & (a | b | c)) / 2; F[8] += ones(far & d[s]);
      }
      F[7] = pairs * Math.min(20, draws) / 100; return F;
    }
    const weigh = (h, p) => { const f = traits(h, p); let v = 0; for (let i = 0; i < 9; i++) v += f[i] * W.eye[i]; return v; };
    /**
     * Ein denkbares Blatt für den Gegner p aus pool (Karten, die ich nicht gesehen habe): Erst zufällig, dann wird Karte um Karte getauscht,
     * und je besser ein Blatt zu seinem bisherigen Spiel passt, desto eher bleibt es. pool[0 bis need) ist danach das Blatt.
     */
    function dream(p, pool, many, need, rounds) {
      const h = H[p]; h.set(K[p]); for (let i = 0; i < need; i++) { const j = i + ((rand() * (many - i)) | 0); const t = pool[i]; pool[i] = pool[j]; pool[j] = t; put(h, pool[i]); } if (many <= need || !need) return; let now = weigh(h, p);
      for (let k = 0; k < rounds; k++) { const i = (rand() * need) | 0; const j = need + ((rand() * (many - need)) | 0); cut(h, pool[i]); put(h, pool[j]); const v = weigh(h, p); if (v >= now || rand() < Math.exp(v - now)) { now = v; const t = pool[i]; pool[i] = pool[j]; pool[j] = t; } else { cut(h, pool[j]); put(h, pool[i]); } }
    }
    return { H, K, G, D, X, traits, dream, stock, V, rest, links, shed, after, near, settle, step, finish, throwOut, put, cut, has, list, rand, gift,
      get over() { return over; }, get score() { return score; }, get turn() { return turn; }, get draws() { return draws; }, get top() { return top; }, get n() { return n; },
      set(x) { if (x.seed !== undefined) seed = x.seed | 0 || 1; if (x.n !== undefined) n = x.n; if (x.top !== undefined) top = x.top; if (x.turn !== undefined) turn = x.turn; if (x.draws !== undefined) draws = x.draws; over = false; score = 0; }, set W(x) { W = x; }, end,
      run() { for (let i = 0; i < 90 && !over; i++) step(); return score; } };
  }
  let MINE = {set: 0.7, run: 0.7, high: -0.31, late: 0, gift: 0.82, meld: 0, take: 60, low: 5, knock: 0.84, knockLate: -0.15, sure: 99, eye: [-0.314, -1.288, -0.654, -0.938, -1.01, -1.04, -0.284, 0.382, -0.339]};
  let FOE = {set: 0.7, run: 0.7, high: -0.31, late: 0, gift: 0.82, meld: 0, take: 60, low: 5, knock: 6, knockLate: -0.15, sure: 99, eye: [-0.314, -1.288, -0.654, -0.938, -1.01, -1.04, -0.284, 0.382, -0.339]};
  /**
   * Vergleicht Züge in denselben gedachten Verteilungen. arms: Funktionen, die einen Zug in die Welt setzen und das Ergebnis liefern, deal legt die
   * nächste Verteilung hin. Wer deutlich zurückliegt, scheidet aus. Liefert die Nummer des besten, im Zweifel 0.
   */
  function duel(deal, arms, ms) {
    if (!PROFI.most) return 0; const until = performance.now() + ms; let live = arms.map((_, i) => i); const got = arms.map(() => []); let n = 0;
    const gap = (a, b) => { let m = 0; let q = 0; const x = got[a]; const y = got[b]; for (let k = 0; k < n; k++) { const d = x[k] - y[k]; m += d; q += d * d; } m /= n; return { m, se: Math.sqrt(Math.max(1e-9, q / n - m * m) / n) }; };
    while (n < PROFI.most && live.length > 1 && (n < PROFI.least || performance.now() < until)) {
      const lie = deal(); for (const i of live) { lie(); got[i].push(arms[i]()); } n += 1;
      if (n >= 40 && n % 20 === 0) { let top = live[0]; for (const i of live) if (i !== top && gap(i, top).m > 0) top = i; live = live.filter((i) => { if (i === top) return true; const g = gap(top, i); return g.m < PROFI.cut * g.se; }); }
    }
    let best = live.includes(0) ? 0 : live[0]; for (const i of live) if (i !== best) { const g = gap(i, best); if (g.m > (best === 0 ? PROFI.margin : 0) * g.se) best = i; } return best;
  }
  /** Profi: denkt sich Blätter für den Gegner aus, die zu seinem Spiel passen, und spielt jeden Zug darin zu Ende. */
  function profi({ seat, rng, legal, state, kern, part, ms }) {
    const has = (x) => legal.some((a) => a.id === x); if (has('gross')) return 'gross'; const knock = has('klopfen') && kern.knockWith(state, seat); if (knock && knock.left === 0) return 'klopfen';
    const calc = kern.calc(state); const o = kern.opt(state); const you = 1 - seat; const w = makeWorld(calc, { limit: state.limit, gin: o.gin, under: o.unter, big: o.gross, box: part.box, mine: part.mine, his: part.his, round: o.ass !== 'unten' }, MINE); const mask = (cards) => { const m = new Uint16Array(4); for (const c of cards) w.put(m, num(c)); return m; };
    const hand = mask(state.hands[seat]); const known = [0, 1].map((p) => mask(state.known[p])); const pile = mask(state.pile); const top = state.pile.length ? num(state.pile.at(-1)) : -1; const drawing = !state.phase.startsWith('abw');
    const thrown = mask([...state.refused[seat], ...state.known[seat], ...(drawing && state.phase !== 'angebot' && !state.first ? state.pile.slice(-1) : [])].filter((c) => c !== state.up)); const refused = mask(state.refused[you]);
    const pool = [...state.stock, ...state.hands[you].filter((c) => !state.known[you].includes(c))].map(num); const need = state.hands[you].length - state.known[you].length; const n = state.stock.length; const face = seat === 0 ? 1 : -1; const foe = new Uint16Array(4); const deck = new Uint8Array(n);
    const deal = () => {
      const seed = Math.floor(rng() * 2 ** 31) + 1; w.W = MINE; w.set({ seed, draws: state.draws }); w.K[you].set(known[you]); w.D[you].set(thrown); w.X[you].set(refused); w.dream(you, pool, pool.length, need, PROFI.think); foe.set(w.H[you]);
      for (let i = pool.length - 1; i > need; i--) { const j = need + ((w.rand() * (i - need + 1)) | 0); const t = pool[i]; pool[i] = pool[j]; pool[j] = t; } for (let i = 0; i < n; i++) deck[i] = pool[need + i];
      return () => { w.H[seat].set(hand); w.H[you].set(foe); w.K[0].set(known[0]); w.K[1].set(known[1]); w.G.set(pile); w.stock.set(deck); w.set({ seed, n, top, turn: seat, draws: state.draws }); };
    };
    const run = () => { for (let i = 0; i < 90 && !w.over; i++) { w.W = w.turn === seat ? MINE : FOE; w.step(); } return w.score * face; };
    if (drawing) {
      const yes = has('nehmen') ? 'nehmen' : 'ablage'; const no = has('passen') ? 'passen' : 'stapel'; if (!has(yes)) return no; const now = w.rest(hand); w.H[seat].set(hand); w.set({ draws: state.draws });
      if (w.near(hand, top) && w.after(hand, top) <= now) return yes; const base = decide({ seat, level: 3, rng, legal, state, kern, part }) === yes;
      const take = () => { w.W = MINE; w.put(w.H[seat], top); w.put(w.K[seat], top); w.cut(w.G, top); w.finish(seat, top); return run(); };
      const leave = () => { w.W = MINE; if (state.phase === 'angebot') { if (state.passed) w.set({ turn: you, top: -1 }); else w.set({ turn: you }); return run(); } w.put(w.H[seat], w.stock[n - 1]); w.set({ n: n - 1, draws: state.draws + 1 }); w.finish(seat, -1); return run(); };
      return [base ? yes : no, base ? no : yes][duel(deal, base ? [take, leave] : [leave, take], ms / 2)];
    }
    const taken = state.taken ? num(state.taken) : -1; w.H[seat].set(hand); w.G.set(pile); w.K[you].set(known[you]); w.set({ draws: state.draws }); const list = [];
    for (const a of legal) if (a.card) { const c = num(a.card); if (c === taken) continue; w.cut(w.H[seat], c); const v = w.rest(w.H[seat]) * (1 + state.draws * MINE.late) - w.V[c] * MINE.high + w.links(w.H[seat], w.G, c) + w.gift(known[you], c); w.put(w.H[seat], c); list.push({ c, v, act: a.id }); }
    list.sort((a, b) => a.v - b.v); const arms = list.slice(0, PROFI.wide); const old = decide({ seat, level: 3, rng, legal: legal.filter((a) => a.id !== 'klopfen'), state, kern, part }); if (PROFI.old) { const at = arms.findIndex((x) => x.act === old); if (at < 0) arms.unshift(list.find((x) => x.act === old)); else arms.unshift(...arms.splice(at, 1)); }
    const plays = arms.map((x) => () => { w.throwOut(seat, x.c); w.set({ turn: you }); return run(); }); const acts = arms.map((x) => x.act);
    if (knock) { const c = num(knock.card); plays.push(() => { w.throwOut(seat, c); w.end(seat, w.settle(seat).v); return w.score * face; }); acts.push('klopfen'); }
    return acts[duel(deal, plays, ms)];
  }
  const BASIS = PROFI; function PROBE(o, level) { const p = o?.probe; PROFI = p ? { ...BASIS, ...(level > 4 ? p.b : p.a) } : BASIS; MINE = { ...MINE0, ...PROFI.mine }; FOE = { ...FOE0, ...PROFI.foe }; }
  const MINE0 = MINE; const FOE0 = FOE;

  return {
    top: 4,
    choose({ seat, level = 2, rng, legal, sample, game, ms = 400, options }) {
      PROBE(options, level);
      // Zu dritt und zu viert sitzt man an einem von mehreren Duellen, am zweiten Tisch heißen die Karten C2.1
      const part = game.part(sample(), seat); const plain = (x) => x?.replace(/\.1$/, '.0'); const list = part.k ? legal.map((a) => ({ ...a, id: plain(a.id), card: plain(a.card) })) : legal;
      const pick = (level > 3 ? profi : decide)({ seat: part.me, level, rng, legal: list, state: part.sub, kern: game, part, ms }); return part.k ? legal[list.findIndex((a) => a.id === pick)].id : pick;
    },
  };
};
