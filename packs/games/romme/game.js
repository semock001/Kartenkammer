/*
 * Rommé mit 110 Karten, je nach Hausregel mit weniger Jokern und einem oder drei Kartenspielen.
 *
 * state.phase:  draw (ziehen) → play (auslegen, anlegen, abwerfen) → draw … → end
 *               Mit der Hausregel „Klopfen“ kommt nach dem Griff zum Stapel klopfen dazwischen: Die
 *               Sitze in state.ask dürfen die offene Karte haben, gegen eine Strafkarte.
 * state.melds:  Auslagen. Reihe: { id, kind: 'run', suit, from, cards }, der Platz einer Karte
 *               ergibt sich aus from + Index (Ass ist 1 oder 14). Mit der Hausregel „Um die Ecke“ geht
 *               es hinter dem Ass weiter: 15 ist die Zwei. Satz: { id, kind: 'set', rank, cards }.
 * state.known:  offen aufgenommene Karten, die noch auf der Hand sind. Die kennt jeder.
 * state.pick:   gewählte Karten. Mit der Hausregel „Räuber-Rommé“ können auch Karten vom Tisch dabei sein.
 *
 * Das Herzstück ist solve(): Es zerlegt Karten in Sätze und Reihen, mit Jokern. Daraus
 * folgt alles andere: was auslegbar ist, wie die Hand sortiert wird und was die KI denkt.
 *
 * Welche Karte ein Joker ist und was sonst noch gilt, steht in state.rules. Alle Rechenhilfen nehmen
 * diese Regeln als letzten Wert (how). Ohne ihn gilt das normale Rommé.
 */
export default (kit) => {
  const { show, hide, SUITS, cardName } = kit;
  const JOKER = 20;       // Joker auf der Hand, wenn die Hausregel nichts anderes sagt
  const MIXES = 2;        // so oft wird die Ablage neu gemischt, danach endet die Runde
  const BRAKE = 1400;     // Notbremse: so viele Schritte hat keine echte Runde
  const DEEP = 8;         // so viele Karten der Ablage sind offen, wenn man tief hineingreifen darf
  const LONG = 14;        // längste Reihe: einmal herum, mit dem Ass an beiden Enden
  const EFFORT = 60000;   // so viele Reste sieht sich solve() höchstens an, das reicht für jede übliche Hand
  // Hinweis auf ausgelegten Jokern. Bube, Dame und König heißen je nach Kartenset anders, dort steht nichts.
  const SHOWN = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', { rank: 'J' }, { rank: 'Q' }, { rank: 'K' }, 'A'];

  const isJoker = (card) => card[0] === 'X';
  const pos = (card) => kit.RANKS.indexOf(card[1]) + 2;                             // 2 bis 14, Ass ist 14
  /** Punkte eines Kartenwerts. Das Ass zählt unten (1) eins und oben (14) elf, mit der Hausregel ace: 'elf' oder 'eins' immer dasselbe. */
  const value = (p, ace) => (p === 1 ? (ace === 'elf' ? 11 : 1) : p === 14 ? (ace === 'eins' ? 1 : 11) : p > 10 ? 10 : p);
  const at = (q) => (q > 14 ? q - 13 : q < 2 ? q + 13 : q);                          // Platz in einer Reihe → Kartenwert, auch um die Ecke
  const isWild = (card, how) => isJoker(card) || (!!how?.twos && card[1] === '2');  // kann für andere Karten stehen
  const look = (card) => (isJoker(card) ? 'X' : kit.face(card));
  const cost = (card, how) => (isWild(card, how) ? how?.price ?? JOKER : value(pos(card), how?.ace));   // was eine Karte auf der Hand kostet
  const costs = (hand, how) => kit.sum(hand, (c) => cost(c, how));
  const natural = (cards, how) => cards.filter((c) => !isWild(c, how));

  /* ---------------------------------------------------------------- */
  /* Karten zerlegen                                                    */
  /* ---------------------------------------------------------------- */
  /*
   * Sucht die beste Aufteilung in Sätze und Reihen. goal gewichtet, was zählt:
   *   points Punkte der Auslage, natural Wert der echten Karten, card je Karte,
   *   joker  je Karte, die Joker sein kann, wild je Karte, die wirklich für eine andere steht
   *   all    keine Karte darf übrig bleiben
   *   must   diese Karte muss dabei sein
   * how sind die Hausregeln: twos (Zweien sind auch Joker), apart (keine zwei Joker nebeneinander),
   * corner (Reihen laufen über das Ass hinweg), real (Joker sind gerade nicht erlaubt),
   * single (höchstens ein Joker je Kombination), dupes (gleiche Farben im Satz), ace (was das Ass zählt).
   * Regel für Joker: In jeder Kombination liegen mehr echte Karten als Joker.
   *
   * Liefert { melds, points, cards } oder null. Karten werden der Reihe nach verplant (Farbe,
   * dann Wert); schon gelöste Reste merkt sich memo, deshalb geht das in Bruchteilen einer Millisekunde.
   * Sind Zweien auch Joker, wird zuerst festgelegt, wie viele davon zu den Jokern gehen. Die anderen
   * sind für diesen Versuch echte Zweien. Alle Versuche teilen sich das Gedächtnis, das kostet kaum mehr.
   */
  function solve(cards, goal, how = {}) {
    const { twos, apart, corner, real, single, dupes, ace } = how; const val = (p) => value(p, ace);
    const have = new Uint8Array(64); const pool = {}; const jokers = [];
    const list = cards.slice().sort();
    if (goal.must) { list.splice(list.indexOf(goal.must), 1); list.unshift(goal.must); }
    for (const c of list) {
      if (isJoker(c)) { jokers.push(c); continue; }
      const t = SUITS.indexOf(c[0]) * 16 + pos(c);
      have[t] += 1; (pool[t] ||= []).push(c);
    }
    const free0 = real ? 0 : jokers.length;
    if (real && jokers.length && (goal.all || isJoker(goal.must || '-'))) return null;
    const types = Object.keys(pool).map(Number);
    // Jeder Rest bekommt eine eigene Zahl. Bei sehr vielen Karten reicht die Genauigkeit nicht, dann rechnet BigInt.
    const wide = types.reduce((n, t) => n * (have[t] + 1), 64) > Number.MAX_SAFE_INTEGER; const place = {};
    let unit = wide ? 1n : 1; let code0 = wide ? 0n : 0;
    for (const t of types) { place[t] = unit; const n = wide ? BigInt(have[t]) : have[t]; code0 += unit * n; unit *= wide ? n + 1n : n + 1; }
    const must = !goal.must ? -1 : isJoker(goal.must) ? 0 : SUITS.indexOf(goal.must[0]) * 16 + pos(goal.must);
    const wp = goal.points || 0; const wn = goal.natural || 0; const wj = goal.joker || 0; const ww = goal.wild || 0; const wc = goal.card || 0;
    const memo = new Map(); const NONE = { v: 0 }; let effort = 0;

    /*
     * k: ab dieser Kartenart ist noch nichts verplant, free: Joker übrig, code: was noch da ist.
     * done: 1 heißt, must ist erledigt. Sonst fehlt noch 0 die echte Karte, 2 ein Joker, 3 eins von beidem.
     */
    function best(k, free, code, done) {
      while (k < types.length && !have[types[k]]) k += 1;
      if (k === types.length) return (goal.all && free) || done !== 1 ? null : NONE;
      const key = wide ? `${code}|${free}|${done}` : (code * 16 + free) * 4 + done;
      const old = memo.get(key);
      if (old !== undefined) return old;
      if ((effort += 1) > EFFORT) return goal.all || done !== 1 ? null : NONE;        // riesige Hand: Der Rest bleibt eben liegen
      const t = types[k]; const p = t & 15; const base = t - p; const two = twos && p === 2;
      let top = null; const front = []; const taken = [];
      const attempt = (kind, from, n, j, pts, sum, w) => {
        let c = code - place[t]; let d = t === must && done !== 2 ? 1 : done;
        for (let i = front.length + taken.length - 1; i >= 0; i--) {
          const x = i < taken.length ? taken[i] : front[i - taken.length];
          if (x) { c -= place[x]; if (x === must && d !== 2) d = 1; } else if (d > 1) d = 1;
        }
        const rest = best(k, free - j, c, d);
        if (!rest) return;
        const v = rest.v + wp * pts + wn * sum + wj * w + ww * j + wc * (n + j) - 1;          // −1: lieber wenige lange Auslagen
        if (!top || v > top.v) top = { v, kind, suit: base >> 4, from, pts, taken: [...front.slice().reverse(), t, ...taken], rest };
      };
      have[t] -= 1;

      // Reihen, in denen t die niedrigste echte Karte ist (davor Joker und das Ass, um die Ecke auch König, Dame …)
      let same = 1; for (let q = 2; q <= 14; q++) same += have[base + q];
      const most = Math.min(free, same - 1, single ? 1 : 99); const last = corner ? 99 : 14;
      // Eine Zwei, die auch Joker sein kann, zählt beim Sparen wie ein Joker, auch wenn sie als echte Zwei liegt.
      const up = (from, q, n, j, pts, sum, w, gap) => {
        if (n + j >= 3 && n > j) attempt('run', from, n, j, pts, sum, w);
        if (q > last || n + j === LONG) return;
        const r = q > 14 ? q - 13 : q; const v = val(r); const x = base + r; const odd = twos && r === 2;
        if (have[x]) {
          have[x] -= 1; taken.push(x);
          up(from, q + 1, n + 1, j, pts + v, sum + (odd ? 0 : v), odd ? w + 1 : w, false);
          taken.pop(); have[x] += 1;
        }
        if (j < most && !(apart && gap)) { taken.push(0); up(from, q + 1, n, j + 1, pts + v, sum, w + 1, true); taken.pop(); }
      };
      // q ist der Platz vor dem Anfang. Unter 1 geht es nur um die Ecke weiter: 0 ist der König, und das Ass zählt dann elf.
      const down = (q, n, j, pts, sum, w, gap) => {
        const turn = q < 0 ? 13 : 0;
        up(q + 1 + turn, p + 1 + turn, n, j, pts, sum, w, false);
        if (q < (corner ? -11 : 1) || n + j === LONG) return;
        const r = q === 1 ? 14 : q < 1 ? q + 13 : q; const v = q === 1 ? val(1) : val(r) + (q === 0 ? val(14) - val(1) : 0); const x = base + r;
        if (have[x]) {
          have[x] -= 1; front.push(x);
          down(q - 1, n + 1, j, pts + v, sum + val(r), w, false);
          front.pop(); have[x] += 1;
        }
        if (j < most && !(apart && gap)) { front.push(0); down(q - 1, n, j + 1, pts + v, sum, w + 1, true); front.pop(); }
      };
      down(p - 1, 1, 0, val(p), two ? 0 : val(p), two ? 1 : 0, false);

      // Sätze: t und gleiche Werte aus späteren Farben, dazu höchstens ein Joker
      const others = []; for (let x = t + 16; x < 64; x += 16) if (have[x]) others.push(x);
      const asSet = () => {
        const n = taken.length + 1; const sum = two ? 0 : n * val(p); const w = two ? n : 0;
        if (n > 2) attempt('set', p, n, 0, n * val(p), sum, w);
        if (n < 4 && free) { taken.push(0); attempt('set', p, n, 1, (n + 1) * val(p), sum, w + 1); taken.pop(); }
      };
      // Hausregel: Dieselbe Farbe darf doppelt im Satz liegen, mehr als vier Karten hat er trotzdem nicht
      const grow = (i) => {
        for (let k = i; k < same4.length && taken.length < 3; k++) {
          if (!have[same4[k]]) continue;
          have[same4[k]] -= 1; taken.push(same4[k]); asSet(); grow(k); taken.pop(); have[same4[k]] += 1;
        }
      };
      const same4 = dupes ? [t, ...others] : null; if (dupes) grow(0);
      else for (let m = 1; m < 1 << others.length; m++) {
        for (let i = 0; i < others.length; i++) if (m >> i & 1) { have[others[i]] -= 1; taken.push(others[i]); }
        asSet();
        for (const x of taken) have[x] += 1;
        taken.length = 0;
      }

      // Karte bleibt übrig
      if (!goal.all) { const rest = best(k, free, code - place[t], done); if (rest && (!top || rest.v > top.v)) top = rest; }
      have[t] += 1;
      memo.set(key, top);
      return top;
    }

    let first = null; let turned = []; const twosHere = twos && !real ? types.filter((t) => (t & 15) === 2) : [];
    const choose = (i, free, code, gone) => {
      if (i === twosHere.length) {
        const got = best(0, free, code, must < 0 ? 1 : must === 0 ? 2 : !gone.includes(must) ? 0 : have[must] ? 3 : 2);
        if (got && (!first || got.v > first.v)) { first = got; turned = gone; }
        return;
      }
      const t = twosHere[i]; const n = have[t]; let c = code; const list = [...gone];
      for (let k = 0; k <= n; k++) { choose(i + 1, free + k, c, list.slice()); have[t] -= 1; c -= place[t]; list.push(t); }
      have[t] = n;
    };
    choose(0, free0, code0, []);
    if (!first) return null;
    for (const t of turned) jokers.push(pool[t].pop());
    if (goal.must) {                              // must oder die gleiche Zwei zuerst nehmen
      const i = jokers.includes(goal.must) ? jokers.indexOf(goal.must) : jokers.findIndex((c) => look(c) === look(goal.must));
      if (i > 0) jokers.unshift(...jokers.splice(i, 1));
    }
    const out = { melds: [], points: 0, cards: [] };
    for (let step = first; step.rest; step = step.rest) {
      const ids = step.taken.map((x) => (x ? pool[x] : jokers).shift());
      out.melds.push(step.kind === 'run' ? { kind: 'run', suit: SUITS[step.suit], from: step.from, cards: ids } : { kind: 'set', rank: step.from, cards: ids });
      out.points += step.pts; out.cards.push(...ids);
    }
    // Von zwei gleichen Zweien liegt vielleicht gerade die andere: tauschen, sie sehen ja gleich aus.
    if (goal.must && !out.cards.includes(goal.must)) {
      const twin = out.cards.find((c) => look(c) === look(goal.must)); const fix = (list) => list.map((c) => (c === twin ? goal.must : c));
      out.cards = fix(out.cards); for (const m of out.melds) m.cards = fix(m.cards);
    }
    return out;
  }

  // Ziele für solve()
  const EXACT = { name: 'exact', all: true, points: 2, wild: -40 };                  // alles muss aufgehen, Zweien liegen möglichst als echte Zweien
  const RICH = { name: 'rich', all: true, points: 200 };                             // alles muss aufgehen, möglichst viele Punkte
  const BEST = { name: 'best', natural: 200, points: 2, joker: -60 };                // möglichst wenig auf der Hand, Joker sparen
  const MOST = { name: 'most', points: 200, natural: 2 };                            // möglichst viele Punkte (Erstauslage)
  const FULL = { name: 'full', card: 200, points: 2 };                               // möglichst viele Karten (Schluss machen)

  // Dieselbe Hand wird in legal() und view() oft hintereinander gefragt: Ergebnisse kurz merken.
  const cache = new Map();
  function plan(cards, goal, must = null, how = {}) {
    const key = `${goal.name}${+!!how.twos}${+!!how.apart}${+!!how.corner}${+!!how.real}${+!!how.single}${+!!how.dupes}${how.ace || ''}${must || ''}|${cards.slice().sort().join()}`;
    let found = cache.get(key);
    if (found === undefined) {
      if (cache.size > 600) cache.clear();
      found = cards.length < 3 ? null : solve(cards, must ? { ...goal, must } : goal, how);
      if (found && !found.melds.length) found = null;
      cache.set(key, found);
    }
    return found;
  }

  /* ---------------------------------------------------------------- */
  /* Anlegen, Joker tauschen, umbauen                                   */
  /* ---------------------------------------------------------------- */
  /** Liegt die Karte auf Platz i als sie selbst? Eine Zwei kann mit der Hausregel auch als Joker daliegen. */
  function genuine(meld, i, card = meld.cards[i], how = null) {
    if (isJoker(card)) return false;
    if (meld.kind === 'run') return card[0] === meld.suit && pos(card) === at(meld.from + i);
    if (how?.dupes) return pos(card) === meld.rank;
    return pos(card) === meld.rank && !meld.cards.some((c, k) => (card === meld.cards[i] ? k < i : k !== i) && c[0] === card[0] && pos(c) === meld.rank);
  }
  const standsIn = (meld, i, how) => isWild(meld.cards[i], how) && !genuine(meld, i, undefined, how);

  /** Stimmt die Kombination? Mehr echte Karten als Joker, und mit der Hausregel nie zwei Joker nebeneinander. */
  function sound(meld, how) {
    const n = meld.cards.length; const odd = meld.cards.map((_, i) => standsIn(meld, i, how));
    const jokers = odd.filter(Boolean).length;
    if (n < 3 || n > (meld.kind === 'set' ? 4 : LONG) || jokers * 2 >= n || (how?.single && jokers > 1)) return false;
    return !(how?.apart && meld.kind === 'run' && odd.some((x, i) => x && odd[i + 1]));
  }

  /** Auslage mit den angelegten Karten oder null, wenn sie nicht passen. */
  function extend(meld, cards, how = {}) {
    if (!cards.length) return null;
    if (meld.kind === 'set') {
      const next = { ...meld, cards: [...meld.cards, ...cards] };
      return cards.every((c, i) => isWild(c, how) || genuine(next, meld.cards.length + i, undefined, how)) && sound(next, how) ? next : null;
    }
    const n = meld.cards.length + cards.length;
    if (n > LONG || cards.some((c) => !isWild(c, how) && c[0] !== meld.suit)) return null;
    // Wie viele Karten kommen davor, wie viele dahinter? Erst alles nach oben, dort zählt es mehr.
    for (let before = 0; before <= cards.length; before++) {
      let from = meld.from - before;
      if (!how.corner && (from < 1 || from + n - 1 > 14)) continue;
      if (from < 1) from += 13;
      const next = { ...meld, from, cards: [...new Array(before).fill(null), ...meld.cards, ...new Array(cards.length - before).fill(null)] };
      const rest = cards.slice(); const gaps = [];
      next.cards.forEach((c, i) => {
        if (c) return; const k = rest.findIndex((x) => genuine(next, i, x));
        if (k < 0) gaps.push(i); else [next.cards[i]] = rest.splice(k, 1);
      });
      if (rest.length !== gaps.length || !rest.every((c) => isWild(c, how))) continue;
      gaps.forEach((i, k) => { next.cards[i] = rest[k]; });
      if (sound(next, how)) return next;
    }
    return null;
  }

  /** Karte gegen einen Joker der Auslage: { meld, joker } oder null. */
  function swap(meld, card, how = {}) {
    const i = isJoker(card) ? -1 : meld.cards.findIndex((_, k) => standsIn(meld, k, how) && genuine(meld, k, card, how));
    if (i < 0) return null;
    const cards = meld.cards.slice(); const [joker] = cards.splice(i, 1, card);
    return { meld: { ...meld, cards }, joker };
  }

  /**
   * Räuber-Rommé: Was bleibt von den Auslagen, wenn diese Karten weggehen? Reihen dürfen sich dabei teilen.
   * null, wenn etwas Ungültiges liegen bliebe. Neue Teile haben noch keine id.
   */
  function lift(melds, cards, how) {
    const out = [];
    for (const m of melds) {
      const keep = m.cards.map((c) => !cards.includes(c));
      if (keep.every(Boolean)) { out.push(m); continue; }
      const parts = [];
      if (m.kind === 'set') { if (keep.some(Boolean)) parts.push({ ...m, cards: m.cards.filter((_, i) => keep[i]) }); } else {
        m.cards.forEach((c, i) => {
          if (!keep[i]) return;
          if (keep[i - 1]) parts.at(-1).cards.push(c); else { const from = m.from + i; parts.push({ ...m, from: from > 13 ? from - 13 : from, cards: [c] }); }
        });
      }
      if (!parts.every((x) => sound(x, how))) return null;
      parts.forEach((x, i) => { if (i) delete x.id; out.push(x); });
    }
    return out;
  }

  /* ---------------------------------------------------------------- */
  /* Regeln                                                             */
  /* ---------------------------------------------------------------- */
  const need = (state, seat) => (state.out[seat] ? 0 : state.rules.first);
  const top = (state) => state.pile.at(-1);
  const drop = (list, cards) => list.filter((c) => !cards.includes(c));
  /** Darf dieser Sitz in diesem Zug schon auslegen? */
  const may = (state, seat) => !state.rules.wait || state.out[seat] || state.turns >= state.hands.length;
  /** Darf dieser Sitz an diese Auslage anlegen? Je nach Hausregel erst im nächsten Zug, nur an eigene oder gar nicht. */
  function canAdd(state, seat, meld) {
    const { add } = state.rules;
    if (!state.out[seat] || add === 'nie') return false;
    if (add === 'naechste') return state.turns > (state.outAt?.[seat] ?? -1);
    return add !== 'eigene' || meld.by === seat;
  }
  /** Welche Handkarten dürfen auf die Ablage? Die eben genommene nur, wenn sonst nichts geht. Joker kann eine Hausregel verbieten. */
  function tossable(state, seat) {
    const hand = state.hands[seat]; const { toss } = state.rules;
    const free = toss === 'verboten' || (toss === 'schluss' && hand.length === 1) ? hand.filter((c) => !isJoker(c)) : hand;
    const rest = free.filter((c) => c !== state.taken);
    return rest.length ? rest : free;
  }
  /** Hausregel: Ein abgeworfener Joker bleibt liegen, und was darunter liegt, auch. */
  const locked = (state, haul) => state.rules.toss === 'sperrt' && haul.some(isJoker);
  /** Hausregeln für solve(): Vor der ersten Auslage können Joker verboten sein. */
  const how = (state, seat) => (state.rules.pure && !state.out[seat] ? { ...state.rules, real: true } : state.rules);
  /** Gewählte Karten, die von der Hand kommen. Der Rest liegt auf dem Tisch. */
  const own = (state, seat) => state.pick.filter((c) => state.hands[seat].includes(c));
  /** Getauschte Joker, die noch in diesem Zug auf den Tisch müssen. */
  const debts = (state) => (state.swaps || []).filter((x) => state.hands[state.turn].includes(x.joker));

  /** Beste Aufteilung nach den Hausregeln h. Muss zum Schluss eine Karte abgeworfen werden, bleibt immer eine übrig. */
  function lay(cards, goal, must, h) {
    const p = plan(cards, goal, must, h);
    if (!p || !h.last || p.cards.length < cards.length) return p;
    let best = null;
    for (const c of cards) {
      if (c === must) continue;
      const q = plan(cards.filter((x) => x !== c), goal, must, h);
      if (q && (!best || q.cards.length > best.cards.length || (q.cards.length === best.cards.length && q.points > best.points))) best = q;
    }
    return best;
  }

  /** Darf der Sitz die offene Karte nehmen? */
  function open(state, seat) {
    if (!state.pile.length || locked(state, [top(state)])) return false;
    if (state.out[seat] && state.rules.now) return lands(state, seat, [top(state)]);
    if (state.out[seat] || state.rules.free) return true;
    if (!may(state, seat)) return false;
    const p = lay([...state.hands[seat], top(state)], MOST, top(state), how(state, seat));
    return !!p && p.points >= state.rules.first;
  }

  /** Tief in die Ablage greifen: Kommt die Karte, über der noch k andere liegen, sofort auf den Tisch? */
  function reach(state, seat, k) {
    if (!state.rules.deep || k < 1 || k >= Math.min(DEEP, state.pile.length) || !may(state, seat)) return false;
    const haul = state.pile.slice(-(k + 1));
    return !locked(state, haul) && lands(state, seat, haul);
  }
  /** Käme die unterste Karte aus haul sofort auf den Tisch, wenn der Sitz alle nimmt? */
  function lands(state, seat, haul) {
    const h = how(state, seat); const [card] = haul; const all = [...state.hands[seat], ...haul];
    if (state.out[seat] && state.melds.some((m) => (canAdd(state, seat, m) && extend(m, [card], h)) || (state.rules.swap && !state.rules.back && swap(m, card, h)))) return true;
    // Erst nur die Nachbarn ansehen, das geht schnell und schließt fast alles aus.
    const far = (c) => { const d = Math.abs(pos(c) - pos(card)); return Math.min(d, 13 - d); };
    const near = isWild(card, h) ? all : all.filter((c) => isWild(c, h) || c[1] === card[1] || (c[0] === card[0] && far(c) < 3));
    if (!plan(near, MOST, card, h)) return false;
    if (state.out[seat] && !state.rules.last) return true;
    const p = lay(all, MOST, card, h);
    return !!p && p.points >= need(state, seat);
  }
  /** Alle tieferen Karten der Ablage, die der Sitz gerade nehmen darf. */
  const reachable = (state, seat) => (state.rules.deep ? state.pile.slice(-DEEP).filter((_, i, list) => reach(state, seat, list.length - 1 - i)) : []);

  /** Restlose Aufteilung der Auswahl. Eine Zwei liegt als echte Zwei, wo das geht, außer der ersten Auslage fehlen sonst Punkte. */
  function fit(state, seat) {
    const h = how(state, seat); const p = plan(state.pick, EXACT, null, h);
    return p && h.twos && p.points < need(state, seat) ? plan(state.pick, RICH, null, h) : p;
  }

  /** Die Auswahl als Auslage, wenn sie restlos aufgeht und reicht. */
  function chosen(state, seat) {
    const { pick, must, rules } = state; const mine = own(state, seat);
    if (!mine.length || !may(state, seat) || (must && !pick.includes(must)) || (rules.last && mine.length >= state.hands[seat].length)) return null;
    const p = fit(state, seat);
    return p && p.points >= need(state, seat) && (mine.length === pick.length || lift(state.melds, pick, rules)) ? p : null;
  }

  /** Fertige Kombinationen, die der Sitz jetzt auslegen darf. */
  function ready(state, seat) {
    if (!may(state, seat)) return null;
    const hand = state.hands[seat]; const min = need(state, seat); const h = how(state, seat);
    const find = (must) => {
      const full = lay(hand, FULL, must, h);
      if (full && full.cards.length >= hand.length - 1 && full.points >= min) return full;
      return [BEST, MOST].map((goal) => lay(hand, goal, must, h)).find((p) => p && p.points >= min) || null;
    };
    const debt = seat === state.turn ? debts(state)[0] : null;                         // der getauschte Joker soll möglichst mit
    return (debt && find(debt.joker)) || find(seat === state.turn ? state.must : null);
  }

  /** Auslagen, zu denen die Auswahl passt: anlegen oder einen Joker holen. */
  function targets(state, seat) {
    const { pick, must, rules } = state; const mine = own(state, seat); const fits = [];
    if (!state.out[seat] || !mine.length || (must && !pick.includes(must))) return fits;
    const table = mine.length < pick.length ? lift(state.melds, pick, rules) : state.melds;
    if (!table) return fits;
    const all = rules.last && mine.length >= state.hands[seat].length;                 // die letzte Karte wird abgeworfen
    for (const m of state.melds) {
      if (!table.includes(m)) continue;                                                // von hier wird gerade etwas weggenommen
      const trade = rules.swap && pick.length === 1 && !!swap(m, pick[0], rules); const add = !all && canAdd(state, seat, m) && !!extend(m, pick, rules);
      if (add && (!trade || rules.back)) fits.push({ m, trade: false });               // muss der Joker gleich wieder hin, ist Anlegen manchmal besser
      if (trade) fits.push({ m, trade: true, both: add && rules.back });
    }
    return fits;
  }

  /*
   * Karte antippen. Schon fertige Kombinationen bleiben gewählt. Gehört die neue Karte nicht zu
   * den übrigen gewählten, beginnt eine neue Auswahl: So wechselt man mit einem Tipp die Karte.
   * Beim Umbauen sammelt man Karten von überall her, da bleibt immer alles gewählt.
   */
  function tap(state, card, keep) {
    const { pick, rules } = state; const hand = state.hands[state.turn];
    if (pick.includes(card)) { state.pick = drop(pick, [card]); return; }
    if ([...pick, card].some((c) => !hand.includes(c))) { state.pick = [...pick, card]; return; }
    if (keep) { state.pick = [...pick, card]; return; }                               // Lernpartie: Die Auswahl gibt die Lektion vor
    let k = pick.length;
    while (k > 0 && !plan(pick.slice(0, k), EXACT, null, rules)) k -= 1;
    const loose = natural([...pick.slice(k), card], rules);
    const together = loose.every((c) => c[0] === loose[0][0]) || loose.every((c) => c[1] === loose[0][1]);
    const twins = new Set(loose.map(kit.face)).size < loose.length;
    state.pick = (together && (!twins || rules.dupes)) || plan([...pick, card], EXACT, null, rules) ? [...pick, card] : [...pick.slice(0, k), card];
  }

  function finish(state, seat, ctx) {
    state.phase = 'end'; state.winner = seat; state.pick = []; state.swaps = [];
    state.grand = state.fresher && seat !== null;                                     // alles auf einmal ausgelegt: Hand-Rommé
    if (seat === null) return;
    ctx.emit({ type: 'say', sound: 'done', seat, text: state.grand ? { de: 'Hand-Rommé!', en: 'Hand rummy!' } : { de: 'Rommé!', en: 'Rummy!' } });
  }

  /** Notbremse, auch für endloses An- und Abwählen. */
  function brake(state, ctx) { if (state.steps > BRAKE) finish(state, null, ctx); }

  /** Nächster Sitz. Ist der Stapel leer, wird die Ablage bis auf die oberste Karte gemischt. */
  function pass(state, ctx) {
    state.turn = (state.turn + 1) % state.hands.length;
    state.phase = 'draw'; state.turns += 1;
    state.pick = []; state.must = null; state.taken = null; state.fresh = null; state.haul = null; state.swaps = [];
    state.fresher = !state.out[state.turn];
    if (!state.stock.length) {
      if (state.mixes >= (state.rules.mixes ?? MIXES) || state.pile.length < 2) { state.dry = true; finish(state, null, ctx); return; }
      const card = state.pile.pop();
      state.stock = kit.shuffle(state.pile, ctx.rng);
      state.pile = [card]; state.mixes += 1;
      ctx.emit({ type: 'deal' });
    }
    brake(state, ctx);
  }

  /** Für wen macht die Karte einen Satz oder eine Reihe fertig? Sonst fragt das Spiel beim Klopfen nicht nach. */
  function useful(state, seat, card) {
    const h = how(state, seat);
    if (isWild(card, h)) return true;
    if (state.out[seat] && state.melds.some((m) => (canAdd(state, seat, m) && extend(m, [card], h)) || (state.rules.swap && swap(m, card, h)))) return true;
    return !!plan([...state.hands[seat], card], BEST, null, h)?.cards.includes(card);
  }
  const fine = (state) => state.rules.fine || 1;                                        // Strafkarten beim Klopfen
  /** Wie oft darf der Sitz in dieser Runde noch klopfen? */
  const chances = (state, seat) => (state.rules.limit ? state.rules.limit - (state.knocks?.[seat] || 0) : Infinity);
  /** Alle außer dem, der dran ist, und dem, der die Karte abgelegt hat, in Spielrichtung. */
  function knockers(state) {
    const card = state.pile.at(-1); const n = state.hands.length; const { rules } = state;
    if (!rules.knock || !card || locked(state, [card]) || state.stock.length < 1 + fine(state)) return [];
    return state.hands.map((_, i) => (state.turn + i) % n).slice(1).filter((i) => i !== state.from && chances(state, i) > 0 && (!rules.down || state.out[i]) && (rules.all || useful(state, i, card)));
  }
  function drawCard(state) { state.fresh = state.stock.pop(); state.hands[state.turn].push(state.fresh); state.phase = 'play'; }
  /** Alle haben geantwortet: Der Erste in Spielrichtung bekommt die Karte und die Strafe, dann zieht, wer dran ist. */
  function settleKnock(state, ctx) {
    const n = state.hands.length; const seat = state.heard.slice().sort((a, b) => ((a - state.turn + n) % n) - ((b - state.turn + n) % n))[0];
    if (seat !== undefined) {
      const card = state.pile.pop(); const extra = Array.from({ length: fine(state) }, () => state.stock.pop());
      state.hands[seat].push(card, ...extra); state.known[seat].push(card);
      if (state.knocks) state.knocks[seat] += 1;
      state.prize = { seat, card, fine: extra };
      ctx.emit({ type: 'say', sound: 'knock', seat, text: state.heard.length > 1 ? { de: 'Ich sitze näher dran, die Karte ist meine', en: 'I sit closer, so that card is mine' } : { de: 'Klopf, klopf! Die nehme ich', en: 'Knock, knock! That one is mine' } });
    }
    state.heard = []; drawCard(state);
  }

  /** Ein Joker geht auf den Tisch. Liegt statt des getauschten ein gleicher von der Hand, zählt der genauso. */
  function repay(state, cards) {
    for (const c of cards) {
      if (state.swaps.some((x) => x.joker === c)) continue;
      const debt = debts(state).find((x) => !cards.includes(x.joker) && look(x.joker) === look(c)); if (debt) debt.joker = c;
    }
  }

  const suitOrder = (c) => 'CHSD'.indexOf(c[0]);
  const bySuit = (a, b) => isJoker(a) - isJoker(b) || suitOrder(a) - suitOrder(b) || pos(a) - pos(b) || (a < b ? -1 : 1);
  const byRank = (a, b) => isJoker(a) - isJoker(b) || pos(a) - pos(b) || suitOrder(a) - suitOrder(b) || (a < b ? -1 : 1);
  /** Dieselbe Ordnung, aber Zweien, die auch Joker sind, stecken rechts bei den Jokern. */
  const wildLast = (order, rules) => (a, b) => isWild(a, rules) - isWild(b, rules) || order(a, b);
  /** Hand in der gewünschten Ordnung: Fertiges, Farbe oder Wert. Eine neue Karte, die noch nichts ergänzt, steckt ganz rechts. */
  function sorted(state, seat, mode, fresh) {
    const hand = state.hands[seat]; const suits = wildLast(bySuit, state.rules);
    if (mode === 1) return hand.slice().sort(suits);
    if (mode === 2) return hand.slice().sort(wildLast(byRank, state.rules));
    const done = (ready(state, seat) || plan(hand, BEST, null, how(state, seat)))?.cards || [];   // dieselben Karten wie „Fertige wählen“
    const rest = drop(hand, done).sort((a, b) => (a === fresh) - (b === fresh) || suits(a, b));
    return [...done, ...rest];
  }

  /** „Pik 5 bis 8“ oder „Satz Dame“ */
  function called(meld) {
    if (meld.kind === 'set') { const r = kit.RANK_NAMES[kit.RANKS[meld.rank - 2]]; return { de: `Satz ${r.de}`, en: `set of ${r.en.toLowerCase()}s` }; }
    const name = (q) => kit.RANK_NAMES[kit.RANKS[at(q) - 2]]; const a = name(meld.from); const b = name(meld.from + meld.cards.length - 1);
    return { de: `${kit.SUIT_NAMES[meld.suit].de} ${a.de} bis ${b.de}`, en: `${kit.SUIT_NAMES[meld.suit].en.toLowerCase()} ${a.en} to ${b.en}` };
  }

  return {
    setup(ctx) {
      const o = ctx.options; const { deck: def } = ctx.manifest;
      const decks = o.decks === 3 || (o.decks === 1 && ctx.players < 4) ? o.decks : def.copies;          // ein Kartenspiel reicht nur bis zu dritt
      const jokers = Array.from({ length: o.joker }, (_, i) => `X${(i % 3) + 1}.${Math.floor(i / 3)}`);
      const all = decks === def.copies ? kit.buildDeck({ ...def, jokers: o.joker / def.copies }) : kit.buildDeck({ ...def, copies: decks, jokers: 0 }).concat(jokers);
      const deck = kit.shuffle(all, ctx.rng); const size = [10, 11].includes(o.karten) ? o.karten : 13;
      const hands = Array.from({ length: ctx.players }, () => deck.splice(0, size)); const first = (ctx.dealer + 1) % ctx.players;
      if (o.vierzehn) hands[first].push(deck.pop());                                  // er zieht nicht und wirft gleich eine ab
      const sort = ctx.carry?.sort?.length === ctx.players ? ctx.carry.sort : hands.map(() => 0);
      ctx.emit({ type: 'deal' });
      return {
        phase: o.vierzehn ? 'play' : 'draw', turn: first, hands, stock: deck, pile: o.vierzehn ? [] : [deck.pop()], melds: [],
        rules: {
          first: o.erst,                          // Punkte der ersten Auslage
          pure: o.erstohne,                       // … und zwar ohne Joker
          wait: o.runde2,                         // im ersten Zug legt niemand aus
          corner: o.ecke,                         // König, Ass, Zwei ist eine Reihe
          last: o.schlussabwurf,                  // die letzte Karte wird abgeworfen
          rob: o.raeuber,                         // Auslagen umbauen
          jokers: o.joker,                        // so viele Joker sind im Spiel
          swap: o.tausch,                         // Joker vom Tisch holen
          back: o.tausch && o.jokersofort,        // … und sofort wieder auslegen
          apart: o.jokerpaar,                     // keine zwei Joker nebeneinander
          twos: o.zweien,                         // Zweien sind auch Joker
          price: o.jokerwert,                     // was ein Joker auf der Hand kostet
          free: o.ablage,                         // die offene Karte ist immer frei
          deep: o.tief,                           // tiefer in die Ablage greifen
          start: o.vierzehn,                      // der Erste beginnt mit 14 Karten
          knock: o.klopfen, all: o.klopfimmer, down: o.klopferst, limit: o.klopflimit, fine: o.klopfstrafe,
          grand: o.hand, minus: o.minus,
          // Was hier steht, fehlt in älteren Spielständen. Ohne Angabe gilt die übliche Regel.
          decks,                                  // Zahl der Kartenspiele
          single: !!o.jokereins,                  // höchstens ein Joker je Kombination
          dupes: !!o.gleichfarben,                // gleiche Farben im Satz
          ace: ['elf', 'eins'].includes(o.asswert) ? o.asswert : null,
          add: ['naechste', 'eigene', 'nie'].includes(o.anlegen) ? o.anlegen : 'sofort',
          now: !!o.ablagesofort && !o.ablage,     // die offene Karte muss immer gleich auf den Tisch
          toss: ['schluss', 'verboten', 'sperrt'].includes(o.jokerabwurf) ? o.jokerabwurf : 'frei',
          mixes: o.stapelleer === 'ende' ? 0 : MIXES, bare: !!o.nichtsliegt,
        },
        outAt: hands.map(() => null),             // in welchem Zug jeder ausgelegt hat
        from: null,                               // wer die offene Karte abgelegt hat
        ask: [], heard: [], prize: null,          // wer noch gefragt wird, ob er klopft, wer es getan hat und was der Schnellste bekam
        knocks: hands.map(() => 0),               // wie oft jeder in dieser Runde eine Karte erklopft hat
        out: hands.map(() => false),              // wer schon ausgelegt hat
        known: hands.map(() => []), sort: sort.slice(),
        pick: [],                                 // gewählte Handkarten des Sitzes am Zug, in Tippreihenfolge
        must: null,                               // aufgenommene Karte, die sofort auf den Tisch muss
        haul: null,                               // alle Karten, die bei einem tiefen Griff in die Ablage mitkamen
        swaps: [],                                // Jokertausche dieses Zugs, solange ein Joker noch zurück auf den Tisch muss
        taken: null,                              // aufgenommene Karte, die nicht gleich wieder abgeworfen wird
        fresh: null,                              // die Karte, die gerade dazukam
        fresher: true,                            // Hand-Rommé noch möglich: vorher nichts ausgelegt, nirgends angelegt
        count: 0, mixes: 0, turns: 0, steps: 0, winner: null, grand: false, dry: false,
      };
    },

    turn: (state) => (state.phase === 'end' ? null : state.phase === 'klopfen' ? state.ask : state.turn),

    legal(state, seat) {
      if (state.phase === 'end') return [];
      const sorting = { id: 'sortieren', label: { de: 'Sortieren', en: 'Sort' }, tone: 'muted', quiet: true };   // Kombis, Farbe, Wert
      if (state.phase === 'klopfen') {
        return state.ask.includes(seat) ? [
          { id: 'klopfen', card: state.pile.at(-1), label: { de: 'Klopfen', en: 'Knock' }, tone: 'gold', pace: 0.8 },
          { id: 'lassen', label: { de: 'Liegen lassen', en: 'Leave it' }, tone: 'muted', pace: 0.4 }, sorting,
        ] : [sorting];
      }
      if (seat !== state.turn) return [sorting];
      const hand = state.hands[seat]; const { pick } = state;
      const actions = hand.map((card) => ({ id: `wahl:${card}`, card, selected: pick.includes(card) }));
      if (state.phase === 'draw') {
        const both = open(state, seat); const deep = reachable(state, seat);
        for (const card of deep) actions.push({ id: `tief:${card}`, card, title: { de: 'Tief in die Ablage greifen', en: 'Dig into the discards' } });
        actions.push({ id: 'stapel', card: '?stock0', label: both ? { de: 'Vom Stapel', en: 'From stock' } : { de: 'Karte ziehen', en: 'Draw a card' }, tone: 'gold' });
        if (both) actions.push({ id: 'ablage', card: top(state), label: { de: 'Offene Karte', en: 'Open card' }, tone: 'blue' });
        actions.push(sorting);
        return actions;
      }
      const good = chosen(state, seat);
      if (good) actions.push({ id: 'auslegen', label: { de: 'Auslegen', en: 'Lay down' }, tone: 'gold' });
      else if (ready(state, seat)) actions.push({ id: 'fertige', label: { de: 'Fertige wählen', en: 'Pick melds' }, tone: 'green', quiet: true, assist: true });
      if (state.rules.rob && state.out[seat]) for (const m of state.melds) for (const card of m.cards) actions.push({ id: `wahl:${card}`, card, selected: pick.includes(card) });
      // Knöpfe kurz halten: bei einem Ziel ohne Namen, ab dem dritten gar nicht (ein Joker passt fast überall).
      const fits = targets(state, seat);
      fits.forEach(({ m, trade, both }, i) => {
        const a = { id: `${trade ? 'tausch' : 'an'}:${m.id}`, zone: m.id, tone: trade ? 'gold' : 'green' }; if (both) delete a.zone;
        const name = called(m);
        if (fits.length === 1) a.label = trade ? { de: 'Joker holen', en: 'Take joker' } : { de: 'Anlegen', en: 'Add here' };
        else if (i < 2 || both) a.label = trade ? { de: `Joker: ${name.de}`, en: `Joker: ${name.en}` } : { de: `An ${name.de}`, en: `Add to ${name.en}` };
        actions.push(a);
      });
      if (state.must) actions.push({ id: 'zurueck', label: { de: 'Zurücklegen', en: 'Put back' }, tone: 'muted' });
      else if (debts(state).length) actions.push({ id: 'ruecktausch', label: { de: 'Tausch zurück', en: 'Undo the swap' }, tone: 'muted', undo: true });
      else if (pick.length === 1 && tossable(state, seat).includes(pick[0])) actions.push({ id: 'abwerfen', label: { de: 'Abwerfen', en: 'Discard' }, tone: 'red', zone: 'pile' });
      if (!state.must && !debts(state).length && !tossable(state, seat).length) actions.push({ id: 'behalten', label: { de: 'Joker behalten', en: 'Keep the joker' }, tone: 'muted' });
      if (!good && pick.length > 1) actions.push({ id: 'leeren', label: { de: 'Auswahl weg', en: 'Clear' }, tone: 'muted', quiet: true });
      actions.push(sorting);
      return actions;
    },

    /** Ohne Spielhilfe steht „Auslegen“ immer da, sobald drei Karten gewählt sind. Ob es geht, muss man selbst wissen. */
    tempting(state, seat) {
      if (seat !== state.turn || state.phase !== 'play' || state.pick.length < 3) return [];
      return [{ id: 'auslegen', label: { de: 'Auslegen', en: 'Lay down' }, tone: 'gold', why: plan(state.pick, EXACT, null, state.rules) ? hurdle(state, seat) : { de: 'Das ist keine gültige Kombination', en: 'That is not a valid meld' } }];
    },

    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(':');
      if (verb === 'sortieren') { state.sort[seat] = (state.sort[seat] + 1) % 3; return; }
      state.steps += 1; if (state.prize?.seat === seat) state.prize = null;
      const hand = state.hands[seat]; state.swaps ||= [];
      if (verb === 'wahl') { tap(state, arg, ctx.guided); brake(state, ctx); return; }
      if (verb === 'leeren') { state.pick = []; return; }
      if (verb === 'fertige') { state.pick = ready(state, seat).cards.slice(); return; }
      if (verb === 'stapel') {
        state.ask = knockers(state); state.heard = [];
        if (state.ask.length) state.phase = 'klopfen'; else drawCard(state);
        return;
      }
      if (verb === 'klopfen' || verb === 'lassen') {
        const n = state.hands.length; const far = (s) => (s - state.turn + n) % n;
        state.ask = state.ask.filter((s) => s !== seat && (verb === 'lassen' || far(s) < far(seat))); if (verb === 'klopfen') state.heard.push(seat);   // wer weiter weg sitzt, geht ohnehin leer aus
        if (!state.ask.length) settleKnock(state, ctx);
        return;
      }
      if (verb === 'ablage') {
        const card = state.pile.pop();
        hand.push(card); state.known[seat].push(card);
        state.fresh = card; state.taken = card; state.phase = 'play';
        if ((!state.out[seat] || state.rules.now) && !state.rules.free) state.must = card;
        return;
      }
      if (verb === 'tief') {
        const haul = state.pile.splice(state.pile.indexOf(arg));
        hand.push(...haul); state.known[seat].push(...haul);
        state.haul = haul; state.fresh = arg; state.taken = arg; state.must = arg; state.phase = 'play';
        ctx.emit({ type: 'say', sound: 'take', seat, text: { de: 'Ich greife tiefer', en: 'I dig deeper' } });
        return;
      }
      if (verb === 'zurueck') {
        const back = state.haul || [state.must];
        state.hands[seat] = drop(hand, back); state.known[seat] = drop(state.known[seat], back);
        state.pick = drop(state.pick, back); state.pile.push(...back);
        state.must = null; state.taken = null; state.fresh = null; state.haul = null; state.phase = 'draw';
        return;
      }
      if (verb === 'ruecktausch') {
        const debt = debts(state).at(-1); const { joker, hand: cards, known, ...before } = debt;
        state.swaps = state.swaps.slice(0, state.swaps.indexOf(debt));
        Object.assign(state, before); state.hands[seat] = cards; state.known[seat] = known; state.pick = [];
        ctx.emit({ type: 'say', sound: 'undo', seat, text: { de: 'Doch nicht', en: 'Never mind' } });
        return;
      }

      if (verb === 'behalten') {                  // nur noch Joker, und die dürfen nicht auf die Ablage
        ctx.emit({ type: 'say', sound: 'pass', seat, text: { de: 'Den Joker behalte ich', en: 'I keep the joker' } });
        pass(state, ctx);
        return;
      }

      const gone = state.pick;                    // ab hier verlassen Karten die Hand
      const mine = own(state, seat); const rob = mine.length < gone.length;
      if (rob) {                                  // Räuber-Rommé: Karten vom Tisch gehören dazu, was übrig bleibt, kann sich teilen
        state.melds = lift(state.melds, gone, state.rules);
        for (const m of state.melds) if (!m.id) { state.count += 1; m.id = `m${state.count}`; }
        state.fresher = false;
        ctx.emit({ type: 'say', sound: 'meld', seat, text: { de: 'Ich baue um', en: 'I rearrange' } });
      }
      const meld = arg && state.melds.find((m) => m.id === arg);
      if (verb === 'auslegen') {
        const p = fit(state, seat);
        for (const m of p.melds) { state.count += 1; state.melds.push({ id: `m${state.count}`, ...m, cards: m.cards.slice(), ...(state.rules.add === 'eigene' ? { by: seat } : {}) }); }
        if (!state.out[seat]) ctx.emit({ type: 'say', sound: 'meld', seat, text: { de: `Ich lege aus: ${p.points} Punkte`, en: `Laying down ${p.points} points` } });
        ctx.emit({ type: 'flip' });
        if (!state.out[seat] && state.outAt) state.outAt[seat] = state.turns;
        state.out[seat] = true;
      } else if (verb === 'an') {
        Object.assign(meld, extend(meld, gone, state.rules));
        if (!rob) ctx.emit({ type: 'say', seat, text: { de: 'Ich lege an', en: 'Adding on' } });
      } else if (verb === 'tausch') {
        const trade = swap(meld, gone[0], state.rules);
        if (state.rules.back) {                    // der Stand vor dem Tausch, falls sich für den Joker kein Platz findet
          const { melds, fresher, count, must, taken, haul, fresh, geholt = 0 } = state;
          state.swaps.push({ joker: trade.joker, hand: hand.slice(), known: state.known[seat].slice(), melds: kit.clone(melds), fresher, count, must, taken, haul, fresh, geholt });
        }
        state.geholt = (state.geholt || 0) | 1 << seat;
        Object.assign(meld, trade.meld);
        hand.push(trade.joker); state.known[seat].push(trade.joker); state.fresh = trade.joker;
        ctx.emit({ type: 'say', sound: 'swap', seat, text: { de: 'Den Joker nehme ich!', en: 'I will take that joker!' } });
      } else if (verb === 'abwerfen') { state.pile.push(gone[0]); state.from = seat; }
      if (verb === 'an' || verb === 'tausch') state.fresher = false;
      state.must = null; if (state.rules.back && verb !== 'tausch') repay(state, mine);
      state.hands[seat] = drop(hand, gone);
      state.known[seat] = drop(state.known[seat], gone);
      state.pick = []; if (!debts(state).length) state.swaps = [];
      const left = state.hands[seat].length;
      if (!left) finish(state, seat, ctx);
      else if (verb === 'abwerfen') {
        if (left === 1) ctx.emit({ type: 'say', sound: 'last', seat, text: { de: 'Letzte Karte!', en: 'Last card!' } });
        pass(state, ctx);
      }
    },

    /** Wer Schluss macht, bekommt von jedem, was der noch auf der Hand hat. */
    result(state) {
      if (state.phase !== 'end') return null;
      const { winner, rules } = state; const { minus } = rules;
      const f = state.grand && rules.grand ? 2 : 1;
      const bare = (i) => !!rules.bare && f === 1 && winner !== null && i !== winner && !state.out[i];     // noch gar nichts ausgelegt: zahlt doppelt
      const owe = state.hands.map((h, i) => costs(h, rules) * (bare(i) ? 2 : 1));
      const line = (h, i) => ({ label: { de: `{s${i}}: ${h.length} ${h.length === 1 ? 'Karte' : 'Karten'}${bare(i) ? ', nichts ausgelegt × 2' : ''}`, en: `{s${i}}: ${h.length} ${h.length === 1 ? 'card' : 'cards'}${bare(i) ? ', nothing laid down × 2' : ''}` }, value: `${winner === null || minus ? '−' : ''}${owe[i]}` });
      const lines = state.hands.map((h, i) => (i === winner ? null : line(h, i))).filter(Boolean);
      const carry = { sort: state.sort };
      if (winner === null) {
        return {
          points: owe.map((n) => -n), winners: [], lines, carry,
          title: { de: 'Stapel leer, niemand macht Schluss', en: 'Stock used up, nobody went out' },
          notes: [{ de: 'Jeder bekommt seine Handkarten als Minuspunkte.', en: 'Everyone loses the points still in their hand.' }],
        };
      }
      const sum = kit.sum(owe) * f;
      const feats = [kit.sum(state.hands, (h) => costs(h, rules)) >= 100 && 'hundert', state.out.every((x, i) => i === winner || !x) && 'zuerst', state.grand && 'hand', state.hands.some((h) => h.length > 9) && 'kalt'].filter(Boolean); const list = owe.map((_, i) => [...(i === winner ? feats : []), ...(state.geholt >> i & 1 ? ['joker'] : [])]);   // besondere Erfolge (paket.json, feats)
      if (f > 1) lines.push({ label: { de: 'Hand-Rommé, alles in einem Zug', en: 'Hand rummy, all in one turn' }, value: '× 2' });
      return {
        points: owe.map((n, i) => (i !== winner ? -n * f : minus ? 0 : sum)), winners: [winner], lines, carry, ...(list.some((f) => f.length) ? { feats: list } : {}),
        title: state.grand ? { de: `Hand-Rommé: {s${winner}}`, en: `Hand rummy: {s${winner}}` } : { de: `Alle Karten los: {s${winner}}`, en: `All cards gone: {s${winner}}` },
        ...(minus ? {} : { total: String(sum), totalSeat: winner }),
        notes: [minus ? { de: 'Wer Schluss macht, verliert nichts. Alle anderen verlieren den Wert ihrer Handkarten.', en: 'Whoever goes out loses nothing. Everyone else loses the value of the cards they still hold.' } : { de: 'Wer Schluss macht, bekommt die Handkarten aller anderen als Punkte.', en: 'Whoever goes out scores what everyone else still holds.' }],
      };
    },

    view(state, seat) {
      const { phase } = state; const over = phase === 'end';
      const asked = phase === 'klopfen' && state.ask.includes(seat);
      const mine = !over && (phase === 'klopfen' ? asked : seat === state.turn);
      const me = seat >= 0 ? state.hands[seat] : null; const prize = state.prize?.seat === seat && state.prize;   // gerade erklopfte Karten
      const many = state.hands.length > 3;                                          // schmale Schilder: kurz fassen
      const facts = [];
      if (me && !over) {
        if (!state.out[seat] && state.rules.first) {
          const n = (ready(state, seat) || plan(me, MOST, null, how(state, seat)))?.points || 0; const { first } = state.rules;
          facts.push({ assist: true, label: { de: 'Zum Auslegen', en: 'To lay down' }, value: { de: `${n} von ${first}`, en: `${n} of ${first}` } });
        }
        facts.push({ label: { de: 'Handpunkte', en: 'Hand points' }, value: String(costs(me, state.rules)) });
      }

      const seats = state.hands.map((h, i) => {
        const badges = [];
        if (over) badges.push(i === state.winner ? { text: { de: 'Schluss', en: 'Out' }, tone: 'gold' } : { text: `−${costs(h, state.rules)}`, tone: 'red' });
        else if (i !== seat) {
          if (phase === 'klopfen' && state.heard.includes(i)) badges.push({ text: { de: 'klopft', en: 'knocks' }, tone: 'gold' });
          else if (h.length === 1) badges.push({ text: { de: 'letzte Karte', en: 'last card' }, tone: 'red' });
          else if (state.out[i]) badges.push({ text: many ? { de: 'liegt', en: 'down' } : { de: 'ausgelegt', en: 'on the table' }, tone: 'green' });
        }
        return { cards: h.length, badges };
      });

      // Auf einem Joker steht, wofür er liegt. In Sätzen ist das klar, nur eine Zwei könnte man dort übersehen.
      const inMeld = (m) => m.cards.map((c, i) => { const mark = standsIn(m, i, state.rules) && (m.kind === 'run' ? SHOWN[at(m.from + i)] : !isJoker(c) && SHOWN[m.rank]); return show(c, mark ? { mark } : undefined); });
      const haul = (mine && state.haul) || [];
      const fines = prize ? [].concat(prize.fine) : [];
      const note = (c) => { const mark = (prize && c === prize.card) || haul.includes(c) ? { de: 'neu', en: 'new' } : fines.includes(c) ? { de: 'Strafe', en: 'fine' } : null; return show(c, mark ? { mark } : undefined); };
      // Darf man tiefer greifen, liegen die letzten Karten der Ablage nebeneinander.
      const pile = state.rules.deep ? { kind: 'row', cards: state.pile.slice(-DEEP).map((c) => show(c)) } : { kind: 'stack', cards: state.pile.slice(-2).map((c) => show(c)) };
      return {
        phase, prompt: prompt(state, seat), ...(mine && phase === 'play' ? { plain: state.pick.length ? { de: `Du hast ${state.pick.length} ${state.pick.length === 1 ? 'Karte' : 'Karten'} gewählt`, en: `You have selected ${state.pick.length} ${state.pick.length === 1 ? 'card' : 'cards'}` } : { de: 'Leg aus oder wirf eine Karte ab', en: 'Lay cards down or discard one' } } : null), tip: mine ? tip(state, seat) : null, seats, facts,
        zones: [
          ...state.hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat || over ? sorted(state, i, i === seat ? state.sort[i] : 0, mine && !asked ? state.fresh : null).map(i === seat ? note : (c) => show(c)) : hide(h.length, `h${i}-`) })),
          { id: 'stock', kind: 'stack', label: { de: 'Stapel', en: 'Stock' }, cards: state.stock.length ? hide(1, 'stock') : [], count: state.stock.length },
          { id: 'pile', label: { de: 'Ablage', en: 'Discards' }, ...pile },
          ...state.melds.map((m) => ({ id: m.id, kind: 'row', cards: inMeld(m) })),
        ],
      };
    },

    /** Alles neu verteilen, was seat nicht wissen kann. Offen aufgenommene Karten kennt jeder, die bleiben. */
    determinize(state, seat, rng) {
      const s = kit.clone(state);
      if (s.phase === 'end') return s;
      if (s.prize?.seat !== seat) s.prize = null;
      if (seat !== s.turn) {
        s.pick = [];
        if (s.fresh && !s.known[s.turn].includes(s.fresh)) s.fresh = null;
      }
      s.sort = s.sort.map((m, i) => (i === seat ? m : 0));
      const secret = s.stock.concat(...s.hands.map((h, i) => (i === seat ? [] : drop(h, s.known[i]))));
      const cards = kit.shuffle(secret, rng);
      const other = new Map();                    // auch die gemerkten Hände vor einem Jokertausch bekommen die neuen Karten
      s.hands = s.hands.map((h, i) => {
        if (i === seat) return h;
        const fresh = drop(h, s.known[i]).map((c) => { const x = cards.shift(); if (i === s.turn) other.set(c, x); return x; });
        return [...s.known[i], ...fresh];
      });
      if (seat !== s.turn) for (const x of s.swaps || []) x.hand = x.hand.map((c) => other.get(c) ?? c);
      s.stock = cards;
      return s;
    },

    explain,

    /** Rechenhilfen für die KI, damit sie dieselben Regeln benutzt. */
    tools: {
      solve, extend, swap, lift, sound, costs, isWild, EXACT, RICH, BEST, MOST, FULL,
      /** Alles fest auf die Hausregeln einer Runde eingestellt. real: Joker sind gerade nicht erlaubt (erste Auslage). */
      by: (rules) => ({
        rules, EXACT, BEST, MOST, FULL, ready, may, debts, chances, isJoker, pos, canAdd, tossable,
        isWild: (card) => isWild(card, rules), cost: (card) => cost(card, rules),
        solve: (cards, goal, real) => solve(cards, goal, real ? { ...rules, real } : rules),
        lay: (cards, goal, must, real) => lay(cards, goal, must, real ? { ...rules, real } : rules),
        extend: (meld, cards) => extend(meld, cards, rules), swap: (meld, card) => (rules.swap ? swap(meld, card, rules) : null),
        lift: (melds, cards) => lift(melds, cards, rules),
      }),
    },
  };

  /* ---------------------------------------------------------------- */
  /* Texte                                                              */
  /* ---------------------------------------------------------------- */
  /** Warum die gewählten Karten noch nicht liegen dürfen, obwohl sie zusammenpassen. */
  function hurdle(state, seat) {
    const { pick, rules } = state; const mine = own(state, seat); const min = need(state, seat);
    if (!may(state, seat)) return { de: 'Auslegen geht erst in deinem zweiten Zug', en: 'You can lay down from your second turn on' };
    if (!mine.length) return { de: 'Nimm eine Karte aus deiner Hand dazu', en: 'Add a card from your hand' };
    const p = fit(state, seat);
    if (!p) return { de: 'Die erste Auslage geht nur ohne Joker', en: 'Your first melds may not use jokers' };
    if (p.points < min) return { de: `${p.points} von ${min} Punkten: noch zu wenig`, en: `${p.points} of ${min} points: not enough yet` };
    if (mine.length < pick.length && !lift(state.melds, pick, rules)) return { de: 'Was auf dem Tisch bliebe, passt so nicht', en: 'What stays on the table would not work' };
    if (rules.last && mine.length >= state.hands[seat].length) return { de: 'Behalte eine Karte zum Abwerfen', en: 'Keep one card to discard' };
    return { de: 'Da fehlt noch etwas dazu', en: 'Not a complete meld yet' };
  }

  function prompt(state, seat) {
    const { phase, turn, pick, must, rules } = state;
    if (phase === 'end') return { de: 'Runde beendet', en: 'Round over' };
    if (phase === 'klopfen') {
      const name = cardName(state.pile.at(-1)); const left = chances(state, seat);
      const often = left < Infinity ? { de: ` (noch ${left}-mal)`, en: ` (${left} left)` } : { de: '', en: '' };
      return state.ask.includes(seat) ? { de: `${name.de}: Willst du klopfen?${often.de}`, en: `${name.en}: do you want to knock?${often.en}` } : { de: 'Klopft noch jemand?', en: 'Will anyone knock?' };
    }
    if (seat !== turn) return { de: `{s${turn}} ist dran`, en: `{s${turn}} is up` };
    if (phase === 'draw') {
      if (reachable(state, seat).length) return { de: 'Zieh vom Stapel oder greif in die Ablage', en: 'Draw from the stock or dig into the discards' };
      return open(state, seat) ? { de: 'Zieh: Stapel oder offene Karte?', en: 'Draw: stock or open card?' } : { de: 'Du bist dran: Zieh eine Karte', en: 'Your turn: draw a card' };
    }
    const min = need(state, seat); const mine = own(state, seat); const name = must && cardName(must);
    if (must && !pick.includes(must)) return state.out[seat] ? { de: `Auslegen oder anlegen: ${name.de}`, en: `Lay down or add the ${name.en}` } : { de: `Leg jetzt aus, mit ${name.de}`, en: `Lay down with the ${name.en}` };
    const p = chosen(state, seat); const fits = targets(state, seat);
    if (p) return min ? { de: `${p.points} Punkte: Das reicht zum Auslegen`, en: `${p.points} points: enough to lay down` } : mine.length < pick.length ? { de: 'Der Umbau geht auf', en: 'That rearrangement works' } : { de: 'Passt! Du kannst auslegen', en: 'That works! You can lay down' };
    if (fits.length) return fits.some((x) => x.trade) ? { de: 'Damit holst du dir einen Joker', en: 'This wins you a joker' } : { de: 'Passt! Tipp auf die Auslage', en: 'It fits! Tap the meld' };
    if (plan(pick, EXACT, null, rules)) return hurdle(state, seat);
    if (pick.length && !mine.length) return { de: 'Nimm Karten aus deiner Hand dazu', en: 'Add cards from your hand' };
    if (pick.length === 1) {
      const card = cardName(pick[0]);
      if (debts(state).length) return { de: `${card.de}: auslegen oder anlegen`, en: `${card.en}: lay down or add` };
      if (!tossable(state, seat).includes(pick[0]) && isJoker(pick[0])) return { de: 'Joker darfst du hier nicht abwerfen', en: 'Jokers may not be discarded here' };
      if (pick[0] === state.taken && !tossable(state, seat).includes(pick[0])) return { de: 'Gerade genommen, darf nicht zurück', en: 'Just taken, cannot go back yet' };
      return { de: `${card.de}: abwerfen oder ergänzen`, en: `${card.en}: discard or add` };
    }
    if (pick.length) return { de: 'Da fehlt noch etwas dazu', en: 'Not a complete meld yet' };
    if (debts(state).length) return { de: 'Der Joker muss noch auf den Tisch', en: 'The joker still has to go down' };
    if (rules.start && !state.turns) return { de: `Du beginnst mit ${state.hands[seat].length} Karten: Wirf eine ab`, en: `You start with ${state.hands[seat].length} cards: discard one` };
    if (!tossable(state, seat).length) return { de: 'Nur noch Joker: Leg an oder behalte ihn', en: 'Only jokers left: add one or keep it' };
    return may(state, seat) ? { de: 'Tipp Karten an: auslegen oder abwerfen', en: 'Tap cards: lay down or discard' } : { de: 'Wirf eine Karte ab', en: 'Discard a card' };
  }

  /** Einsteigerhilfe: ein Satz zur Lage. Kurz genug für zwei Zeilen auf kleinen Handys. */
  function tip(state, seat) {
    const { pick, rules } = state; const out = state.out[seat]; const min = rules.first; const price = rules.price ?? JOKER;
    if (state.phase === 'klopfen') {
      const extra = fine(state) > 1 ? { de: 'zwei Strafkarten', en: 'two penalty cards' } : { de: 'eine Strafkarte', en: 'one penalty card' };
      if (!useful(state, seat, top(state))) return { de: `Die Karte ergibt bei dir noch nichts Fertiges. Klopfst du, bekommst du auch ${extra.de}.`, en: `This card does not complete anything of yours yet. If you knock, you also get ${extra.en}.` };
      return { de: `Die Karte passt zu deinen. Klopfst du, bekommst du sie und dazu ${extra.de} vom Stapel.`, en: `This card fits yours. Knock and you get it, plus ${extra.en} from the stock.` };
    }
    if (state.phase === 'draw') {
      if (reachable(state, seat).length) return { de: 'Eine tiefere Karte der Ablage muss sofort auf den Tisch. Was darüber liegt, nimmst du mit auf die Hand.', en: 'A deeper discard has to go on the table at once. Everything above it goes into your hand.' };
      if (!out && !rules.free && open(state, seat)) return { de: 'Die offene Karte darfst du jetzt nehmen, weil du damit gleich auslegen kannst.', en: 'You may take the open card now because it lets you lay down at once.' };
      if (out && rules.now) return { de: 'Die offene Karte darfst du nur nehmen, wenn sie sofort auf den Tisch kommt.', en: 'You may take the open card only if it goes on the table at once.' };
      if (out) return { de: 'Nimm die offene Karte, wenn sie gleich auf den Tisch kann oder eine Lücke schließt.', en: 'Take the open card if it can go down at once or closes a gap.' };
      return { de: 'Satz: gleicher Wert, verschiedene Farben. Reihe: mindestens drei in Folge, eine Farbe.', en: 'Set: same rank, different suits. Run: at least three in a row of one suit.' };
    }
    if (state.must) return { de: 'Die genommene Karte muss mit auf den Tisch. Sonst leg sie einfach zurück.', en: 'The card you took has to go down too. If not, just put it back.' };
    if (debts(state).length) return { de: 'Leg den Joker aus oder an. Findest du keinen Platz, gib ihn zurück und nimm deine Karte wieder.', en: 'Lay the joker down or add it somewhere. If there is no place for it, return it and take your card back.' };
    if (!tossable(state, seat).length) return { de: 'Joker dürfen hier nicht auf die Ablage. Passt er nirgends, bleibt er auf deiner Hand, und der Nächste ist dran.', en: 'Jokers may not be discarded here. If it fits nowhere, it stays in your hand and the next player goes on.' };
    if (!may(state, seat)) return { de: 'Im ersten Zug legt noch niemand aus. Wirf ab, was zu nichts passt.', en: 'Nobody lays down in the first turn. Discard what fits nothing.' };
    const table = own(state, seat).length < pick.length;
    const add = rules.add || 'sofort'; const ace = rules.ace === 'eins' ? 1 : 11;
    if (chosen(state, seat)) return table ? { de: 'Alle Kombinationen bleiben gültig, und du wirst Karten los. Reihen dürfen sich dabei teilen.', en: 'Every meld stays valid and you get rid of cards. Runs may split along the way.' } : { de: 'Was auf dem Tisch liegt, kostet dich nichts mehr.' + (add === 'nie' || add === 'eigene' ? '' : ' Andere dürfen aber daran anlegen.'), en: 'Cards on the table cost you nothing.' + (add === 'nie' || add === 'eigene' ? '' : ' But others may add to them.') };
    if (table) return { de: 'Wähl alle Karten der neuen Kombination. Was sonst auf dem Tisch bleibt, muss gültig sein.', en: 'Pick every card of the new meld. Whatever else stays on the table has to be valid.' };
    if (out && pick.length === 1 && targets(state, seat).some((x) => x.trade)) return rules.back ? { de: 'Den Joker musst du in diesem Zug gleich wieder auslegen oder anlegen.', en: 'You have to put the joker back on the table in this same turn.' } : { de: 'Die echte Karte geht auf den Tisch, der Joker kommt auf deine Hand.', en: 'The real card goes to the table and the joker into your hand.' };
    if (pick.length === 1 && isJoker(pick[0])) return { de: `Ein Joker ersetzt jede Karte. Am Ende auf der Hand kostet er ${price} Punkte.`, en: `A joker stands for any card. Left in your hand, it costs ${price} points.` };
    if (pick.length === 1 && isWild(pick[0], rules)) return { de: `Zweien ersetzen hier jede Karte. Am Ende auf der Hand kostet eine ${price} Punkte.`, en: `Twos stand for any card here. Left in your hand, one costs ${price} points.` };
    if (ready(state, seat)) return { de: '„Fertige wählen“ sucht deine Sätze und Reihen heraus. Dann „Auslegen“ antippen.', en: '“Pick melds” finds your sets and runs. Then tap “Lay down”.' };
    if (out && rules.rob && pick.length < 2) return { de: 'Karten auf dem Tisch darfst du mitbenutzen. Wähl sie zuerst, dann die passenden aus deiner Hand.', en: 'You may use cards on the table. Pick those first, then matching ones from your hand.' };
    if (out && pick.length < 2 && add === 'eigene') return { de: 'Einzelne Karten darfst du nur an deine eigenen Reihen und Sätze anlegen.', en: 'You may add single cards only to your own sets and runs.' };
    if (out && pick.length < 2 && add === 'naechste' && state.turns <= (state.outAt?.[seat] ?? -1)) return { de: 'Anlegen darfst du erst ab deinem nächsten Zug. Wirf jetzt eine Karte ab.', en: 'You may add to melds from your next turn on. Now discard a card.' };
    if (out && pick.length < 2 && add !== 'nie') return { de: 'Einzelne Karten darfst du auch an fremde Reihen und Sätze anlegen.', en: 'You may add single cards to anyone’s sets and runs.' };
    if (!out && rules.pure && pick.length !== 1) return { de: `Die erste Auslage geht nur ohne Joker${min ? ` und braucht ${min} Punkte: Bilder 10, Ass ${ace}` : ''}.`, en: `Your first melds may not use jokers${min ? ` and need ${min} points: court cards 10, aces ${ace}` : ''}.` };
    if (!out && min && pick.length !== 1) return { de: `Die erste Auslage braucht ${min} Punkte: Bilder 10, Ass ${ace}, Zahlen nach Wert.`, en: `Your first melds need ${min} points: court cards 10, aces ${ace}, numbers at face value.` };
    return { de: 'Wirf ab, was zu nichts passt. Hohe Karten zuerst, die kosten am meisten.', en: 'Discard what fits nothing. High cards first, they cost the most.' };
  }

  /** Begründet den Tipp-Knopf in einem halben Satz. */
  function explain(state, seat, actionId) {
    const [verb, card] = actionId.split(':'); const { rules } = state;
    const hand = state.hands[seat];
    if (verb === 'klopfen') return fine(state) > 1 ? { de: 'sie ist mehr wert, als die Strafkarten kosten', en: 'it is worth more than the penalty cards cost' } : { de: 'sie ist mehr wert, als die Strafkarte kostet', en: 'it is worth more than the penalty card costs' };
    if (verb === 'lassen') return fine(state) > 1 ? { de: 'die Strafkarten wiegen schwerer', en: 'the penalty cards weigh more' } : { de: 'die Strafkarte wiegt schwerer', en: 'the penalty card weighs more' };
    if (verb === 'stapel') return open(state, seat) ? { de: 'die offene Karte hilft dir gerade nicht', en: 'the open card does not help you now' } : state.out[seat] ? { de: 'die offene Karte darfst du nicht nehmen', en: 'you may not take the open card' } : { de: 'die offene Karte ist noch tabu', en: 'the open card is off limits for now' };
    if (verb === 'ablage') return state.out[seat] || rules.free ? { de: 'sie passt zu deinen Karten', en: 'it fits your cards' } : { de: 'damit kannst du sofort auslegen', en: 'it lets you lay down at once' };
    if (verb === 'tief') return { de: `${cardName(card).de} kann sofort auf den Tisch`, en: `the ${cardName(card).en} can go on the table at once` };
    if (verb === 'fertige') { const p = ready(state, seat); return p.cards.length >= hand.length - 1 ? { de: 'damit machst du Schluss', en: 'that lets you go out' } : { de: `damit gehen ${p.cards.length} Karten auf den Tisch`, en: `that puts ${p.cards.length} cards on the table` }; }
    if (verb === 'auslegen') {
      const n = own(state, seat).length; const { points } = chosen(state, seat);
      if (n < state.pick.length) return n === 1 ? { de: 'so wirst du eine Karte los', en: 'that gets rid of a card' } : { de: `so wirst du ${n} Karten los`, en: `that gets rid of ${n} cards` };
      return { de: `${points} Punkte kosten dich dann nichts mehr`, en: `those ${points} points cannot hurt you any more` };
    }
    if (verb === 'an') return { de: 'so wird deine Hand leerer', en: 'that empties your hand' };
    if (verb === 'tausch') return rules.back ? { de: 'für den Joker findest du gleich einen Platz', en: 'you have a place for the joker right away' } : { de: 'ein Joker hilft dir überall weiter', en: 'a joker helps you anywhere' };
    if (verb === 'ruecktausch') return { de: 'für den Joker ist gerade kein Platz', en: 'there is no place for the joker right now' };
    if (verb === 'abwerfen') return { de: 'diese Karte bringt dir am wenigsten', en: 'this card is worth the least to you' };
    if (verb === 'behalten') return { de: 'der Joker passt gerade nirgends', en: 'there is no place for the joker right now' };
    if (verb === 'leeren') return { de: 'mit anderen Karten geht mehr', en: 'other cards will do more' };
    if (verb === 'zurueck') return { de: 'ziehen lohnt sich mehr', en: 'drawing is better' };
    if (verb !== 'wahl') return null;
    if (state.pick.includes(card)) return { de: 'lieber wieder abwählen', en: 'better to deselect it' };
    if (!hand.includes(card)) return { de: 'passt in eine eigene Kombination', en: 'it fits a meld of your own' };
    if (state.out[seat] && rules.swap && state.melds.some((m) => swap(m, card, rules))) return { de: 'holt dir einen Joker', en: 'wins you a joker' };
    if (state.out[seat] && state.melds.some((m) => canAdd(state, seat, m) && extend(m, [card], rules))) return { de: 'passt an eine Auslage', en: 'fits onto the table' };
    return plan(hand, FULL, null, rules)?.cards.includes(card) ? { de: 'gehört in eine Kombination', en: 'belongs in a meld' } : { de: 'passt zu nichts', en: 'fits nothing' };
  }
};
