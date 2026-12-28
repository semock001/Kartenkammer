/*
 * KI für Go Fish. Lizenz: AGPL-3.0-only.
 *
 *   1  fragt drauflos und erinnert sich nur manchmal an die letzten zwei Fragen
 *   2  merkt sich die letzten Fragen, holt zuerst, was sie sicher weiß, und bleibt bei dem, wovon sie am meisten hat
 *   3  vergisst nichts. Sie denkt sich viele Verteilungen aus, die zu allen Fragen und Antworten passen, zählt nach, wer
 *      wie oft was hat, und verrät möglichst spät, was sie selbst sammelt.
 *   4  („Profi“) spielt jede mögliche Frage in vielen Verteilungen bis zum Ende durch, in einer eigenen schnellen Welt aus Anzahlen.
 *      So zählt mit, was eine Frage den anderen verrät und was sie sich dann holen. Außerdem schließt sie aus dem, was jemand
 *      nicht geholt hat, obwohl er es sicher bekommen hätte: Den Wert hat er wohl selbst nicht.
 *
 * Aus sample() liest sie nur das eigene Blatt und das, was alle wissen (state.wer, state.min, state.wann, Kartenzahlen).
 * Eine Frage besteht aus mehreren Schritten. Damit sie zusammenpassen, hängt der Zufall nur am Spielstand.
 */
export default (kit, tune) => {
  const W = { most: 5000, least: 8, cut: 2.6, twice: 2, tries: 5, doubt: 0.4, margin: 0.3, deals: 40, fresh: 5, again: 0.35, quiet: 0.35, step: [0, 0.12, 0.3, 0.6, 1.3], ...tune };
  const { rank } = kit;

  /** Alle Fragen, die gerade möglich sind: Person, Wert und vielleicht eine bestimmte Karte. */
  function questions(state, seat, game) {
    const people = state.hands.map((_, i) => i).filter((i) => i !== seat && state.hands[i].length); const out = [];
    for (const r of game.ranksOf(state.hands[seat])) for (const to of people) if (state.regeln.frage === 'karte') for (const card of game.lack(state, seat, r)) out.push({ to, r, card }); else out.push({ to, r, card: null });
    return out;
  }
  /** So viel ist es wert, zu have Karten noch k zu bekommen. */
  const gain = (state, have, k) => (state.regeln.satz === 2 ? 1 : W.step[Math.min(4, have + k)] - W.step[have]);

  function plan3(state, seat, game, dice, sample, ms = 0) {
    const list = questions(state, seat, game); const n = state.hands.length; const hits = list.map(() => 0); const worth = list.map(() => 0); const risk = Object.fromEntries(game.ranksOf(state.hands[seat]).map((r) => [r, 0]));
    const end = performance.now() + ms; let D = W.deals;      // Profi zählt gründlicher nach
    for (let d = 0; d < D; d++) {
      if (ms && d === D - 1 && D < W.deals * 8 && performance.now() < end) D += W.deals; const x = d ? sample() : state; const has = x.hands.map((h) => { const c = {}; for (const card of h) c[rank(card)] = (c[rank(card)] || 0) + 1; return c; });
      list.forEach((q, i) => { const k = q.card ? (x.hands[q.to].includes(q.card) ? 1 : 0) : has[q.to][q.r] || 0; if (k) { hits[i]++; worth[i] += gain(state, has[seat][q.r], state.regeln.frage === 'alle' ? k : 1); } }); for (const r in risk) for (let i = 0; i < n; i++) if (i !== seat && has[i][r]) { risk[r] += 1 / W.deals; break; }
    }
    for (const r in risk) risk[r] *= W.deals / D; let best = null; list.forEach((q, i) => {
      const p = hits[i] / D; const have = game.count(state.hands[seat], q.r); const told = state.min[seat][q.r] > 0;      // schon verraten: Dann kostet noch eine Frage nichts mehr
      const value = worth[i] / D + (state.regeln.weiter ? p * W.again : 0) - (told ? 0 : (1 - p) * W.quiet * risk[q.r] * W.step[have] * 2) + dice() * 0.03; if (!best || value > best.value) best = { ...q, value };
    }); return best;
  }

  /** Stufe 1 und 2: ein Gedächtnis mit Lücken. */
  function plan12(state, seat, game, dice, level) {
    const fresh = level === 1 ? 2 : W.fresh; const recalls = (i, r) => state.fragen - state.wann[i][r] < fresh && (level === 2 || dice() < 0.5); let best = null; const total = kit.sum(state.hands, (h) => h.length) - state.hands[seat].length + state.stock.length;
    for (const q of questions(state, seat, game)) {
      const have = game.count(state.hands[seat], q.r); let p = Math.min(0.9, (4 - have) * state.hands[q.to].length / Math.max(1, total)); if (recalls(q.to, q.r)) p = state.min[q.to][q.r] > 0 ? (q.card && !(game.mask(state, seat, q.card) & (1 << q.to)) ? 0 : 0.95) : p * 0.15;
      const value = level === 1 ? p * 0.6 + dice() : p * (gain(state, have, 1) + 0.4) + dice() * 0.12; if (!best || value > best.value) best = { ...q, value };
    } return best;
  }

  /* ---------------------------------------------------------------- */
  /* Profi: eine eigene schnelle Welt                                   */
  /* ---------------------------------------------------------------- */
  /*
   * Es zählt nur, wer wie viele Karten eines Werts hat: cnt[sitz * 13 + wert]. Was alle wissen, steht daneben: least (so viele hat er mindestens)
   * und open (so viele seiner Karten könnten es sein, 0 heißt: sicher keine). Alle fragen nur nach dem, was sie wissen können.
   */
  /** o: { n, set, one, again, luck, left, empty, fresh, end, worth }, W: Gewichte der schnellen Spielweise. */
  function makeWorld(o, W) {
    const { n } = o; const cnt = new Uint8Array(n * 13); const least = new Uint8Array(n * 13); const open = new Uint8Array(n * 13); const size = new Uint8Array(n); const pond = new Uint8Array(52); const gone = new Uint8Array(13); const score = new Float64Array(n); let deep = 0; let turn = 0; let over = false; let seed = 1; let asks = 0;
    const rand = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
    /** p bekommt eine Karte. shown: Alle sehen, welche. */
    function gain(p, r, shown) { const i = p * 13 + r; cnt[i] += 1; size[p] += 1; if (shown) least[i] = Math.min(4, least[i] + 1); else for (let k = p * 13; k < p * 13 + 13; k++) if (open[k] < 60) open[k] += 1; if (cnt[i] >= o.set) lay(p, r); }
    function lay(p, r) { const i = p * 13 + r; cnt[i] -= o.set; size[p] -= o.set; least[i] = Math.max(0, least[i] - o.set); gone[r] += o.set; score[p] += o.worth[r]; if (gone[r] > 3) for (let q = 0; q < n; q++) { least[q * 13 + r] = 0; open[q * 13 + r] = 0; } }
    function fill() { if (o.empty === 'raus') return; for (let p = 0; p < n; p++) if (!size[p] && deep) for (let k = o.empty === 'neu' ? o.fresh : 1; k > 0 && deep; k--) gain(p, pond[--deep], false); }
    /** Wie wahrscheinlich hat q den Wert r, nach dem, was p weiß? */
    function odds(p, q, r) { const j = q * 13 + r; if (least[j]) return 1; if (!open[j]) return 0; let seen = cnt[p * 13 + r] + gone[r]; for (let x = 0; x < n; x++) if (x !== p) seen += least[x * 13 + r]; const free = 4 - seen; if (free <= 0) return 0; const m = Math.min(open[j], size[q]); return 1 - (1 - free / Math.max(free, hidden - size[p])) ** m; }
    let hidden = 0;
    /** Frage von p an q nach r. Liefert, ob p weiterfragt. */
    function ask(p, q, r) {
      const i = p * 13 + r; const j = q * 13 + r; if (!least[i]) least[i] = 1; const k = o.one ? Math.min(1, cnt[j]) : cnt[j]; asks += 1;
      if (k) { cnt[j] -= k; size[q] -= k; least[j] = o.one ? Math.max(0, least[j] - k) : 0; if (!o.one) open[j] = 0; for (let x = 0; x < k; x++) { cnt[i] += 1; size[p] += 1; least[i] = Math.min(4, least[i] + 1); } while (cnt[i] >= o.set) lay(p, r); return o.again; }
      open[j] = 0; if (deep) { const c = pond[--deep]; gain(p, c, c === r); if (c === r && o.luck) return true; } turn = o.left ? (p + 1) % n : q; return null;
    }
    function step() {
      if (o.end === 'erster') { for (let p = 0; p < n; p++) if (!size[p]) { over = true; return; } } if (o.end === 'teich' && !deep) { over = true; return; }
      fill(); let k = 0; while (k < n && !size[turn]) { turn = (turn + 1) % n; k++; } if (k === n) { over = true; return; } let others = 0; for (let q = 0; q < n; q++) if (q !== turn && size[q]) others++; if (!others || asks > 150) { over = true; return; }
      const p = turn; hidden = deep; for (let q = 0; q < n; q++) hidden += size[q]; let best = -1; let bq = 0; let br = 0;
      for (let r = 0; r < 13; r++) { const have = cnt[p * 13 + r]; if (!have) continue; const told = least[p * 13 + r] > 0; for (let q = 0; q < n; q++) if (q !== p && size[q]) { const w = odds(p, q, r); const v = w * (1 + W.have * have) + (w === 1 ? W.sure : 0) + (told ? W.told : 0) * (1 - w) + rand() * W.noise; if (v > best) { best = v; bq = q; br = r; } } }
      if (ask(p, bq, br) === false) turn = (p + 1) % n;
    }
    const value = (p) => { let all = 0; for (let q = 0; q < n; q++) all += score[q]; return score[p] - (all - score[p]) / (n - 1); };
    return { cnt, least, open, size, pond, gone, score, gain, lay, ask, step, value, odds, rand, get over() { return over; }, get turn() { return turn; }, get deep() { return deep; }, set W(x) { W = x; },
      set(x) { if (x.seed !== undefined) seed = x.seed | 0 || 1; if (x.deep !== undefined) deep = x.deep; if (x.turn !== undefined) turn = x.turn; if (x.asks !== undefined) asks = x.asks; over = false; }, run() { for (let i = 0; i < 400 && !over; i++) step(); } };
  }
  const FAST = {have: 0.4, sure: 0.5, told: 0.5, noise: 0.1};
  /**
   * Wer hat etwas wohl nicht? Wer dran war und einen Wert liegen ließ, von dem alle wussten, wo er steckt, hat ihn selbst nicht: Sonst hätte er ihn
   * geholt. Seine letzte Frage erkennt man daran, dass er den Wert seither sicher hat. Liefert je Sitz die Werte.
   */
  function without(state, seat) {
    const R = [...kit.RANKS]; return state.hands.map((_, q) => {
      if (q === seat) return []; const { wann, min } = state; const last = Math.max(-1, ...R.map((r) => (min[q][r] > 0 ? wann[q][r] : -1))); if (last < 1) return [];
      return R.filter((r) => !min[q][r] && wann[q][r] !== last && min.some((m, x) => x !== q && m[r] > 0 && wann[x][r] < last));
    });
  }
  /** Eine gedachte Verteilung, die eher dazu passt. Er kann die Karte ja seither geangelt haben: Nachgezählt kommt das 0,4-mal so oft vor, wie der Zufall sagt. */
  function likely(sample, none, dice) { let x = null; for (let t = 0; t < W.tries; t++) { x = sample(); let odd = 0; none.forEach((list, q) => { if (list.length) for (const c of x.hands[q]) if (list.includes(rank(c))) odd += 1; }); if (!odd || dice() < W.doubt ** odd) return x; } return x; }
  /** Profi: jede Frage in vielen Verteilungen zu Ende spielen, die zu allem passen, was bisher zu hören war. Wer deutlich zurückliegt, scheidet aus. */
  function plan4(state, seat, game, dice, sample, ms) {
    const { regeln } = state; const n = state.hands.length; const until = performance.now() + ms; const R = kit.RANKS; const byRank = regeln.wertung === 'wert';
    const o = { n, set: regeln.satz, one: regeln.frage === 'eine', again: regeln.weiter, luck: regeln.glueck, left: regeln.danach !== 'gefragt', empty: regeln.leer, fresh: regeln.start, end: regeln.ende, worth: [...R].map((r) => (byRank ? (r === 'A' ? 1 : 'TJQK'.includes(r) ? 10 : Number(r)) : 1)) }; const w = makeWorld(o, FAST);
    const pond = 1 << n; const know = new Uint8Array(n * 13); const may = new Uint8Array(n * 13); const gone = new Uint8Array(13);
    [...R].forEach((r, k) => { const cards = kit.SUITS.map((s) => `${s}${r}.0`); gone[k] = cards.filter((c) => !state.wer[c]).length; for (let p = 0; p < n; p++) { const i = p * 13 + k; know[i] = state.min[p][r]; const free = cards.some((c) => state.wer[c] & (1 << p) && state.wer[c] & pond || (state.wer[c] & (1 << p) && state.wer[c] & (state.wer[c] - 1))); const age = state.wann[p][r]; may[i] = know[i] ? state.hands[p].length : !free ? 0 : age >= 0 && age < state.fragen ? Math.min(state.hands[p].length, 1 + Math.floor((state.fragen - age) / n / 2)) : state.hands[p].length; } });
    let arms = questions(state, seat, game).map((q) => ({ ...q, r: q.r, k: R.indexOf(q.r), got: [], hit: 0, gain: 0, risk: 0 })); const every = arms; let count = 0; const none = without(state, seat);
    // Sicheres kostet nichts, wenn der Wert ohnehin verraten ist: Erst holen, dann raten, denn nach einem Nein ist die Reihe weg
    const safe = arms.filter((a) => state.min[a.to][a.r] > 0); const free = safe.filter((a) => state.min[seat][a.r] > 0).sort((a, b) => game.count(state.hands[seat], b.r) - game.count(state.hands[seat], a.r))[0]; if (free && regeln.weiter) return free;
    const gap = (a, b) => { let m = 0; let q = 0; for (let k = 0; k < count; k++) { const d = a.got[k] - b.got[k]; m += d; q += d * d; } m /= count; return { m, se: Math.sqrt(Math.max(1e-9, q / count - m * m) / count) }; }; const best = () => arms.reduce((a, b) => (gap(b, a).m > 0 ? b : a));
    while (count < W.most && arms.length > 1 && (count < W.least || performance.now() < until)) {
      const x = likely(sample, none, dice); const hands = x.hands.map((h) => h.map((c) => R.indexOf(rank(c)))); const deck = x.stock.map((c) => R.indexOf(rank(c)));
      for (const a of arms) a.sum = 0; for (let twice = 0; twice < W.twice; twice++) {
        const seed = 1 + Math.floor(dice() * 2 ** 31); for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(dice() * (i + 1)); const t = deck[i]; deck[i] = deck[j]; deck[j] = t; }
        for (const a of arms) {
          w.cnt.fill(0); w.score.fill(0); hands.forEach((h, p) => { w.size[p] = h.length; for (const r of h) w.cnt[p * 13 + r] += 1; }); w.least.set(know); w.open.set(may); w.gone.set(gone); w.pond.set(deck); w.set({ seed, deep: deck.length, turn: seat, asks: state.fragen });
          if (w.ask(seat, a.to, a.k) === false) w.set({ turn: (seat + 1) % n }); w.run(); a.sum += w.value(seat) / W.twice;
        }
      }
      for (const a of arms) a.got.push(a.sum); count += 1;
      for (const a of every) { const k = hands[a.to].filter((r) => r === a.k).length; if (k) { a.hit += 1; a.gain += gain(state, game.count(state.hands[seat], a.r), regeln.frage === 'alle' ? k : 1); } if (hands.some((h, p) => p !== seat && h.includes(a.k))) a.risk += 1; }
      if (count >= 30 && count % 15 === 0) { const top = best(); arms = arms.filter((a) => { if (a === top) return true; const g = gap(top, a); return g.m < W.cut * g.se; }); }
    }
    // Was Stufe 3 fragen würde, gilt, solange nichts sichtlich besser ist: Nach wenigen Verteilungen ist der Beste oft nur der Glücklichste
    const plain = (a) => { const p = a.hit / count; const told = state.min[seat][a.r] > 0; return a.gain / count + (regeln.weiter ? p * W.again : 0) - (told ? 0 : (1 - p) * W.quiet * a.risk / count * W.step[Math.min(4, game.count(state.hands[seat], a.r))] * 2); };
    let top = arms.length > 1 ? best() : arms[0]; const own = every.reduce((a, b) => (plain(b) > plain(a) ? b : a)); if (own !== top && arms.includes(own)) { const g = gap(top, own); if (g.m <= (W.margin + 5 / Math.sqrt(count)) * g.se) top = own; }
    return (regeln.weiter && !state.min[top.to][top.r] && safe.find((a) => a.r === top.r)) || top;
  }

  let last = { key: '', plan: null };      // der Plan für alle Schritte einer Frage, nur um nicht mehrmals dasselbe zu rechnen
  return {
    top: 4,
    choose({ legal, seat, level, rng, game, sample, ms = 400 }) {
      if (legal[0].id.startsWith('angel:')) return legal[rng.int(legal.length)].id;
      const state = sample(); const hand = state.hands[seat].slice().sort(); const key = [hand.join(''), seat, level, state.fragen, JSON.stringify(state.min[seat]), state.stock.length].join('|'); const dice = kit.makeRng(key); const has = (id) => legal.some((a) => a.id === id);
      if (last.key !== key) last = { key, plan: level > 3 && state.regeln.frage !== 'karte' ? plan4(state, seat, game, dice, sample, ms) : level > 2 ? plan3(state, seat, game, dice, sample, level > 3 ? ms : 0) : plan12(state, seat, game, dice, level) }; const { plan } = last;
      if (state.wen !== plan.to) { const id = state.wen === null ? `wen:${plan.to}` : 'zurueck'; if (has(id)) return id; } if (state.wert !== plan.r) return has(`wert:${plan.r}`) ? `wert:${plan.r}` : `karte:${hand.find((c) => rank(c) === plan.r)}`;
      return plan.card && has(`farbe:${plan.card[0]}`) ? `farbe:${plan.card[0]}` : legal[0].id;
    },
  };
};
