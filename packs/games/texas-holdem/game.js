/*
 * Texas Hold'em. Lizenz: AGPL-3.0-only. Gespielt wird nur mit Spielmünzen.
 *
 * Eine Runde der App ist eine ganze Sitzung aus vielen Blättern. Das Spiel gibt selbst
 * neu, bis die eingestellte Zahl Blätter gespielt ist oder nur noch einer Münzen hat.
 *
 * Ablauf eines Blatts (state.phase):
 *   setzen ⇄ karte → zeigen → zahlen → fertig → setzen … → ende
 *   setzen  reihum aussteigen, schieben, mitgehen oder erhöhen
 *   karte   Flop, Turn oder River wird aufgedeckt
 *   auf     Keiner kann mehr setzen: Alle Blätter werden offen hingelegt, der Rest läuft durch (karte)
 *   zeigen  einer nach dem anderen deckt auf, der letzte Angreifer zuerst
 *   zahlen  Topf für Topf geht an das beste Blatt
 *   ruhe    Alle anderen sind ausgestiegen, das Ergebnis steht da (danach still)
 *   still   Der Gewinner darf sein Blatt zeigen
 *   fertig  alle bestätigen, die bis zum Schluss dabei waren. Wer pleite ist, darf vielleicht nachkaufen
 *
 * Die wichtigsten Felder, alles je Sitz:
 *   coins   Münzen, die noch vor dem Sitz liegen      in      ist in diesem Blatt dabei
 *   bet     Einsatz in dieser Setzrunde               put     Einsatz im ganzen Blatt
 *   folded  ausgestiegen                              open    Karten liegen offen
 *   acted   Einsatzhöhe beim letzten eigenen Zug. Daran hängt, ob jemand noch einmal erhöhen darf:
 *           Nur wenn der Einsatz seitdem um eine volle Erhöhung gewachsen ist.
 * state.log ist das Protokoll der Setzrunden, state.book die Statistik der Sitzung. Beides hat
 * jeder am Tisch gesehen, und die KI liest daraus, wer was haben kann.
 */
export default (kit) => {
  const { rank, suit, show, hide, clone, sum } = kit;
  const ORDER = '23456789TJQKA';
  const SUITS = 'CSHD';
  const FLOP = 3;                                                 // so viele Karten kommen beim ersten Mal in die Mitte
  const CAP = 4;                                                  // festes Limit: ein Einsatz und drei Erhöhungen
  const BLINDS = [[1, 2], [2, 4], [3, 6], [5, 10], [10, 20], [15, 30], [25, 50], [50, 100], [100, 200], [200, 400], [400, 800], [800, 1600]];

  /* ---------------------------------------------------------------- */
  /* Handvergleich                                                      */
  /*                                                                    */
  /* Ein Blatt sind zwei Zahlen mit je 26 Bits: lo für Kreuz und Pik,   */
  /* hi für Herz und Karo, ein Bit je Rang. Das Ergebnis ist eine Zahl: */
  /* Art (0 bis 8), dann die Ränge der Kombination, dann die Beikarten. */
  /* Die größere Zahl gewinnt, gleiche Zahlen teilen.                   */
  /* ---------------------------------------------------------------- */
  const [HIGH, PAIR, TWO, TRIPS, STRAIGHT, FLUSH, FULL, QUADS, STEEL] = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  const BITS = new Uint8Array(8192); const RUN = new Uint16Array(8192);
  const TOP = [1, 2, 3, 4, 5].reduce((all, k) => { all[k] = new Uint16Array(8192); return all; }, []);
  for (let m = 1; m < 8192; m++) {
    BITS[m] = BITS[m >> 1] + (m & 1);
    if ((m & 0x100f) === 0x100f) RUN[m] = 1 << 3;                 // Ass bis Fünf: Das Ass zählt hier als Eins
    for (let h = 4; h < 13; h++) if (((m >> (h - 4)) & 31) === 31) RUN[m] = 1 << h;
    for (let k = 1; k <= 5; k++) TOP[k][m] = BITS[m] <= k ? m : TOP[k][m & (m - 1)];   // ohne die niedrigste Karte
  }
  const [, TOP1, TOP2, TOP3, , TOP5] = TOP;

  /** Wert der besten fünf Karten aus fünf bis sieben. */
  function rate(lo, hi) {
    const a = lo & 8191; const b = lo >>> 13; const c = hi & 8191; const d = hi >>> 13;
    const any = a | b | c | d; const n = BITS[any];
    if (n >= 5) {                                                 // fünf verschiedene Ränge: kein Vierling und kein Full House
      const f = BITS[a] >= 5 ? a : BITS[b] >= 5 ? b : BITS[c] >= 5 ? c : BITS[d] >= 5 ? d : 0;
      if (f) return RUN[f] ? (STEEL << 26) | RUN[f] : (FLUSH << 26) | TOP5[f];
      if (RUN[any]) return (STRAIGHT << 26) | RUN[any];
    }
    const two = (a & b) | (c & d) | ((a | b) & (c | d));           // Ränge, die mindestens zweimal da sind
    if (!two) return TOP5[any];
    const three = (a & b & (c | d)) | (c & d & (a | b));
    if (three) {
      const four = a & b & c & d;
      if (four) return (QUADS << 26) | (four << 13) | TOP1[any ^ four];
      const best = TOP1[three];
      if (two !== best) return (FULL << 26) | (best << 13) | TOP1[two ^ best];
      return (TRIPS << 26) | (best << 13) | TOP2[any ^ best];
    }
    if (BITS[two] === 1) return (PAIR << 26) | (two << 13) | TOP3[any ^ two];
    const pairs = TOP2[two];
    return (TWO << 26) | (pairs << 13) | TOP1[any ^ pairs];
  }
  /** Platz einer Karte in den zwei Zahlen: [lo, hi]. */
  const BIT = Object.fromEntries([...SUITS].flatMap((s, i) => [...ORDER].map((r, k) => [s + r, i < 2 ? [1 << (i * 13 + k), 0] : [0, 1 << ((i - 2) * 13 + k)]])));
  function value(cards) { let lo = 0; let hi = 0; for (const c of cards) { const b = BIT[c[0] + c[1]]; lo |= b[0]; hi |= b[1]; } return rate(lo, hi); }
  const kind = (v) => v >>> 26;
  const main = (v) => (v >>> 13) & 8191;
  const rest = (v) => v & 8191;

  /** Die fünf Karten, die zählen. Bei gleichem Wert lieber die eigenen als die vom Tisch. */
  function five(hand, board) {
    const all = [...hand, ...board]; if (all.length <= 5) return all;
    const goal = value(all); const n = all.length;
    for (let i = n - 1; i >= 0; i--) for (let j = n === 7 ? i - 1 : i; j >= (n === 7 ? 0 : i); j--) {
      const pick = all.filter((_, k) => k !== i && k !== j);
      if (value(pick) === goal) return pick;
    }
    return all.slice(0, 5);
  }

  /* ---------------------------------------------------------------- */
  /* Sprache                                                            */
  /* ---------------------------------------------------------------- */
  const ONE = { 2: ['Zwei', 'two'], 3: ['Drei', 'three'], 4: ['Vier', 'four'], 5: ['Fünf', 'five'], 6: ['Sechs', 'six'], 7: ['Sieben', 'seven'], 8: ['Acht', 'eight'], 9: ['Neun', 'nine'], T: ['Zehn', 'ten'], J: ['Bube', 'jack'], Q: ['Dame', 'queen'], K: ['König', 'king'], A: ['Ass', 'ace'] };
  const MANY = { 2: ['Zweien', 'twos'], 3: ['Dreien', 'threes'], 4: ['Vieren', 'fours'], 5: ['Fünfen', 'fives'], 6: ['Sechsen', 'sixes'], 7: ['Siebenen', 'sevens'], 8: ['Achten', 'eights'], 9: ['Neunen', 'nines'], T: ['Zehnen', 'tens'], J: ['Buben', 'jacks'], Q: ['Damen', 'queens'], K: ['Könige', 'kings'], A: ['Asse', 'aces'] };
  const TO = (r) => ('JK'.includes(r) ? `zum ${r === 'J' ? 'Buben' : 'König'}` : r === 'A' ? 'zum Ass' : `zur ${ONE[r][0]}`);
  /** Ränge einer Bitmaske, der höchste zuerst. */
  const ranks = (m) => [...ORDER].filter((_, i) => m & (1 << i)).reverse();
  /** Kurze Namen der Arten, für schmale Schilder. */
  const SHORT = [
    { de: 'Hohe Karte', en: 'High card' }, { de: 'Paar', en: 'Pair' }, { de: '2 Paare', en: '2 pair' }, { de: 'Drilling', en: 'Trips' }, { de: 'Straße', en: 'Straight' },
    { de: 'Flush', en: 'Flush' }, { de: 'Full House', en: 'Full house' }, { de: 'Vierling', en: 'Quads' }, { de: 'Straight Flush', en: 'Straight flush' },
  ];
  const A_KIND = [{ de: '', en: '' }, { de: 'ein Paar', en: 'a pair' }, { de: 'zwei Paare', en: 'two pair' }, { de: 'einen Drilling', en: 'three of a kind' }, { de: 'eine Straße', en: 'a straight' }, { de: 'einen Flush', en: 'a flush' }, { de: 'ein Full House', en: 'a full house' }, { de: 'einen Vierling', en: 'four of a kind' }, { de: 'einen Straight Flush', en: 'a straight flush' }];
  const TO_KIND = ['', 'zum Paar', 'zu zwei Paaren', 'zum Drilling', 'zur Straße', 'zum Flush', 'zum Full House', 'zum Vierling', 'zum Straight Flush'];

  /** „Zwei Paare: Damen und Achten“ */
  function nameOf(v) {
    const k = kind(v); const [a, b] = ranks(main(v)); const top = ranks(rest(v))[0];
    switch (k) {
      case HIGH: return { de: `Höchste Karte: ${ONE[top][0]}`, en: `High card: ${ONE[top][1]}` };
      case PAIR: return { de: `Ein Paar ${MANY[a][0]}`, en: `A pair of ${MANY[a][1]}` };
      case TWO: return { de: `Zwei Paare: ${MANY[a][0]} und ${MANY[b][0]}`, en: `Two pair: ${MANY[a][1]} and ${MANY[b][1]}` };
      case TRIPS: return { de: `Drilling: ${MANY[a][0]}`, en: `Three of a kind: ${MANY[a][1]}` };
      case STRAIGHT: return { de: `Straße bis ${TO(top)}`, en: `Straight up to the ${ONE[top][1]}` };
      case FLUSH: return { de: `Flush bis ${TO(top)}`, en: `Flush, ${ONE[top][1]} high` };
      case FULL: return { de: `Full House: ${MANY[a][0]} und ${MANY[top][0]}`, en: `Full house: ${MANY[a][1]} and ${MANY[top][1]}` };
      case QUADS: return { de: `Vierling: ${MANY[a][0]}`, en: `Four of a kind: ${MANY[a][1]}` };
      default: return top === 'A' ? { de: 'Royal Flush', en: 'Royal flush' } : { de: `Straight Flush bis ${TO(top)}`, en: `Straight flush up to the ${ONE[top][1]}` };
    }
  }
  /** Fürs Schild am Sitz. Ausführlich steht es beim Aufdecken im Satz darunter. */
  const shortOf = (v) => (kind(v) === STEEL && rest(v) & 4096 ? { de: 'Royal Flush', en: 'Royal flush' } : SHORT[kind(v)]);
  /** Dasselbe im Satz: „mit zwei Paaren“ */
  const withOf = (v) => ({ de: `mit ${['der höchsten Karte', 'einem Paar', 'zwei Paaren', 'einem Drilling', 'einer Straße', 'einem Flush', 'einem Full House', 'einem Vierling', rest(v) & 4096 ? 'einem Royal Flush' : 'einem Straight Flush'][kind(v)]}`, en: `with ${kind(v) ? kind(v) === STEEL && rest(v) & 4096 ? 'a royal flush' : A_KIND[kind(v)].en : 'the high card'}` });
  /** Was oben steht, solange gespielt wird. Ohne Kombination heißt es ehrlich „noch nichts“. */
  const haveOf = (v) => { if (kind(v) !== HIGH) return nameOf(v); const [top] = ranks(rest(v)); return { de: `noch nichts, ${ONE[top][0]} hoch`, en: `nothing yet, ${ONE[top][1]} high` }; };
  /** Zwei Karten vor dem Flop: „Ass und König in Herz“ */
  function startName(hand) {
    const [a, b] = hand.map(rank).sort((x, y) => ORDER.indexOf(y) - ORDER.indexOf(x));
    if (a === b) return { de: `Ein Paar ${MANY[a][0]}`, en: `A pair of ${MANY[a][1]}` };
    const same = suit(hand[0]) === suit(hand[1]);
    return { de: `${ONE[a][0]} und ${ONE[b][0]}${same ? ` in ${kit.SUIT_NAMES[suit(hand[0])].de}` : ''}`, en: `${ONE[a][1][0].toUpperCase()}${ONE[a][1].slice(1)} and ${ONE[b][1]}${same ? ` of ${kit.SUIT_NAMES[suit(hand[0])].en.toLowerCase()}` : ''}` };
  }
  const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');
  const names = (seats, seat, lang) => { const list = seats.map((s) => (s === seat ? (lang === 'de' ? 'du' : 'you') : `{s${s}}`)); return list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} ${lang === 'de' ? 'und' : 'and'} ${list.at(-1)}`; };

  /* ---------------------------------------------------------------- */
  /* Kleine Helfer                                                      */
  /* ---------------------------------------------------------------- */
  const seatsOf = (state) => state.coins.map((_, i) => i);
  const live = (state) => seatsOf(state).filter((s) => state.in[s] && !state.folded[s]);
  const pot = (state) => sum(state.put) + state.dead;
  /** Das Blatt ist entschieden. */
  const isDone = (phase) => ['ruhe', 'still', 'fertig', 'ende'].includes(phase);
  /** Alle Sitze im Uhrzeigersinn, angefangen links von from, from selbst zuletzt. */
  const around = (state, from) => seatsOf(state).map((k) => (from + 1 + k) % state.coins.length);
  const next = (state, from, ok) => around(state, from).find(ok);
  const others = (state, seat) => live(state).filter((s) => s !== seat);
  /** Kann außer seat noch jemand setzen? Sind alle anderen all-in, geht es nur noch um Mitgehen oder nicht. */
  const rivals = (state, seat) => others(state, seat).filter((s) => state.coins[s] > 0);
  /** Was kostet es seat, dabeizubleiben? */
  function owes(state, seat) {
    const level = rivals(state, seat).length ? state.level : Math.max(0, ...others(state, seat).map((s) => state.bet[s]));
    return Math.min(Math.max(0, level - state.bet[seat]), state.coins[seat]);
  }
  /** Muss seat in dieser Setzrunde noch etwas sagen? */
  function pending(state, seat) {
    if (!state.in[seat] || state.folded[seat] || !state.coins[seat]) return false;
    const owed = owes(state, seat);
    if (!owed && !rivals(state, seat).length) return false;
    return state.acted[seat] === null || (state.bet[seat] < state.level && owed > 0);
  }
  /** So viel kann seat gewinnen, wenn es jetzt mitgeht: von jedem höchstens so viel, wie es selbst drin hat. */
  function prize(state, seat) { const mine = state.put[seat] + owes(state, seat); return state.dead + sum(state.put, (n) => Math.min(n, mine)); }
  /** Setzt n Münzen von seat in die Mitte. */
  function pay(state, seat, n) { const k = Math.min(n, state.coins[seat]); state.coins[seat] -= k; state.bet[seat] += k; state.put[seat] += k; return k; }
  const blindsFor = (state, blatt) => {
    const steps = state.rise ? Math.floor((blatt - 1) / state.rise) : 0;
    const must = state.total ? 0 : Math.floor((blatt - 21) / 10);   // ohne feste Zahl Blätter steigen sie ab Blatt 31 auf jeden Fall, damit es ein Ende gibt
    return BLINDS[Math.min(BLINDS.length - 1, Math.max(steps, must))];
  };
  const anteFor = (big) => Math.max(1, Math.round(big / 5));

  /** Haupttopf und Nebentöpfe: Jede Schicht gehört denen, die sie ganz bezahlt haben. */
  function pots(state) {
    const seats = live(state); const out = []; let low = 0;
    for (const top of [...new Set(seats.map((s) => state.put[s]))].sort((a, b) => a - b)) {
      const n = sum(state.put, (p) => Math.max(0, Math.min(p, top) - low));
      if (n) out.push({ n, seats: seats.filter((s) => state.put[s] >= top) });
      low = top;
    }
    const over = sum(state.put, (p) => Math.max(0, p - low));      // kann nach dem Zurückgeben nicht vorkommen, aber verloren ginge es nie
    if (!out.length) out.push({ n: 0, seats });
    out[0].n += state.dead; out.at(-1).n += over;
    return out;
  }

  /* ---------------------------------------------------------------- */
  /* Setzen                                                             */
  /* ---------------------------------------------------------------- */
  /** Auf wie viel darf seat erhöhen? null heißt gar nicht. min kann kleiner als üblich sein, wenn es das letzte Geld ist. */
  function range(state, seat) {
    const against = rivals(state, seat); const all = state.bet[seat] + state.coins[seat];
    if (!against.length || all <= state.level) return null;
    if (state.acted[seat] !== null && state.level - state.acted[seat] < state.raise) return null;   // ein zu kleines All-in eröffnet das Setzen nicht neu
    const most = Math.min(all, Math.max(...against.map((s) => state.bet[s] + state.coins[s])));     // mehr könnte keiner mitgehen
    if (most <= state.level) return null;
    if (state.limit === 'fest') {
      if (state.raises >= CAP) return null;
      const to = Math.min(most, state.level + (state.street < 2 ? state.big : state.big * 2));
      return { min: to, max: to };
    }
    const cap = state.limit === 'topf' ? Math.min(most, state.level + pot(state) + owes(state, seat)) : most;   // erst mitgehen, dann höchstens so viel dazu, wie dann im Topf liegt
    return { min: Math.min(state.level + state.raise, cap), max: cap };
  }
  /** Schöne Beträge: Je höher, desto runder. */
  const tidy = (n) => { const q = n < 20 ? 1 : n < 50 ? 2 : n < 120 ? 5 : n < 300 ? 10 : n < 1000 ? 25 : n < 3000 ? 50 : 100; return Math.round(n / q) * q; };
  const ROUND = [20, 25, 50, 100, 150, 200, 250, 300, 400, 500, 1000, 2000];
  /** Die Stufen des Schiebers: unten eng, oben weit, dazu halber Topf, Topf und alles. */
  function ladder(state, seat) {
    const r = range(state, seat); if (!r) return [];
    const { min, max } = r; if (min >= max) return [{ to: max }];
    const whole = pot(state) + owes(state, seat); const clip = (n) => Math.max(min, Math.min(max, n));
    const half = clip(tidy(state.level + whole / 2)); const full = clip(state.limit === 'topf' ? state.level + whole : tidy(state.level + whole));
    const grow = Math.max(1.07, (max / min) ** (1 / 28)); const steps = new Set([min, half, full, max, ...ROUND.filter((n) => n > min && n < max)]);
    for (let n = min; n < max; n = Math.max(n + 1, n * grow)) { const k = clip(tidy(n)); if (!ROUND.some((x) => x !== k && Math.abs(x - k) <= Math.max(1, x * 0.05))) steps.add(k); }   // lieber 25 als 24 und 26
    const start = clip(state.street === 0 && state.raises < 2 ? state.level * 3 : tidy(state.level + whole / 2));
    const list = [...steps].sort((x, y) => x - y); let at = list.reduce((x, y) => (Math.abs(y - start) < Math.abs(x - start) ? y : x)); if (at > max * 0.6) at = min;   // mit wenigen Münzen fängt der Schieber unten an, nicht bei fast allem
    return list.map((to) => ({ to, start: to === at, mark: to === max && !(state.limit === 'topf' && to === full) ? 'max' : to === full ? 'topf' : to === half ? 'half' : null }));
  }

  function note(state, seat, act, n) { state.log.push({ s: seat, r: state.street, a: act, n, owed: owes(state, seat), pot: pot(state), level: state.level, live: live(state).length }); }

  /** Ein Zug in der Setzrunde. */
  function bid(state, seat, verb, to, ctx) {
    const owed = owes(state, seat); const book = state.book[seat]; const blind = state.street === 0;
    const crowd = state.coins.length > 4; const say = (sound, text) => ctx.emit({ type: 'say', sound, seat, text });
    note(state, seat, verb, verb === 'rauf' ? to - state.bet[seat] : verb === 'mit' ? owed : 0);
    if (owed && !blind) { book.faced += 1; if (verb === 'raus') book.gave += 1; }
    if (verb === 'raus') { state.folded[seat] = true; say('pass', { de: 'Ich bin raus', en: 'I fold' }); } else if (verb === 'schieben') { if (!blind) book.checks += 1; say('slide', { de: 'Ich schiebe', en: 'Check' }); }
    else {
      if (blind && !state.paid[seat]) { state.paid[seat] = true; book.joined += 1; }
      if (verb === 'mit') {
        pay(state, seat, owed);
        say(state.coins[seat] ? 'stake' : 'announce', state.coins[seat] ? { de: 'Ich gehe mit', en: 'I call' } : { de: 'Ich gehe all-in mit', en: 'I call all-in' });
      } else {
        const first = !state.level; const by = to - state.level;
        pay(state, seat, to - state.bet[seat]);
        if (blind) book.lifts += 1; else if (owed) book.raises += 1; else book.bets += 1;
        if (by >= state.raise) state.raise = by;
        state.level = to; state.raises += 1; state.last = seat;
        if (!state.coins[seat]) say('announce', { de: crowd ? 'All-in!' : `All-in mit ${to}!`, en: crowd ? 'All-in!' : `All-in for ${to}!` });
        else say('stake', first ? { de: `Ich setze ${to}`, en: `I bet ${to}` } : { de: `Ich erhöhe auf ${to}`, en: `Raise to ${to}` });
      }
    }
    state.acted[seat] = state.level;
    advance(state, ctx);
  }

  /** Wer ist als Nächstes dran? Oder ist die Setzrunde vorbei? */
  function advance(state, ctx) {
    const seats = live(state);
    if (seats.length > 1) {
      const seat = next(state, state.turn ?? state.dealer, (s) => pending(state, s));
      if (seat !== undefined) { state.turn = seat; state.phase = 'setzen'; return; }
    }
    refund(state, ctx);
    state.turn = null;
    if (seats.length === 1) { uncontested(state, seats[0], ctx); return; }
    const frozen = seats.filter((s) => state.coins[s] > 0).length < 2;   // keiner kann mehr setzen
    if (frozen && !seats.every((s) => state.open[s]) && state.board.length < 5) state.phase = 'auf';
    else if (state.board.length < 5) state.phase = 'karte';
    else showdown(state);
  }
  /** Was niemand mitgegangen ist, geht zurück. */
  function refund(state, ctx) {
    const [top, second] = seatsOf(state).sort((a, b) => state.bet[b] - state.bet[a]);
    const n = state.bet[top] - state.bet[second]; if (n <= 0) return;
    state.bet[top] -= n; state.put[top] -= n; state.coins[top] += n;
    if (live(state).length > 1) ctx.emit({ type: 'bonus', sound: 'take', seat: top, text: { de: `${n} zurück`, en: `${n} back` } }); else state.back = n;
  }

  /** Die nächsten offenen Karten. */
  function street(state, ctx) {
    state.street += 1;
    state.board.push(...state.stock.splice(0, state.street === 1 ? FLOP : 1));
    state.bet.fill(0); state.acted.fill(null); state.level = 0; state.raise = state.limit === 'fest' && state.street > 1 ? 2 * state.big : state.big; state.raises = 0; state.last = null; state.turn = null;
    ctx.emit({ type: 'flip' });
    const seats = live(state);
    if (seats.every((s) => state.open[s])) odds(state);
    if (seats.filter((s) => state.coins[s] > 0).length < 2) {
      if (state.board.length < 5) state.phase = 'karte'; else showdown(state);
      return;
    }
    state.turn = next(state, state.dealer, (s) => pending(state, s)); state.phase = 'setzen';
  }

  /** Alle Blätter liegen offen: Wie oft gewinnt wer? Alle Karten, die noch kommen können, oder eine große Stichprobe. */
  function odds(state) {
    const seats = live(state); const left = state.stock; const miss = 5 - state.board.length;
    const wins = seats.map(() => 0); let all = 0;
    const base = seats.map((s) => [...state.hands[s], ...state.board].map((c) => BIT[c[0] + c[1]]).reduce(([x, y], [a, b]) => [x | a, y | b], [0, 0]));
    const cards = left.map((c) => BIT[c[0] + c[1]]);
    const test = (lo, hi) => { let best = -1; let who = 0; const vs = base.map(([x, y]) => rate(x | lo, y | hi)); for (const v of vs) { if (v > best) { best = v; who = 1; } else if (v === best) who += 1; } vs.forEach((v, i) => { if (v === best) wins[i] += 1 / who; }); all += 1; };
    if (!miss) test(0, 0);
    else if (miss === 1) for (const [a, b] of cards) test(a, b);
    else if (miss === 2) for (let i = 0; i < cards.length; i++) for (let j = 0; j < i; j++) test(cards[i][0] | cards[j][0], cards[i][1] | cards[j][1]);
    else {
      const rng = kit.makeRng(state.blatt * 7919 + sum(state.put));
      for (let t = 0; t < 4000; t++) { let lo = 0; let hi = 0; for (let k = 0; k < miss;) { const [a, b] = cards[Math.floor(rng() * cards.length)]; if (lo & a || hi & b) continue; lo |= a; hi |= b; k++; } test(lo, hi); }
    }
    state.odds = state.coins.map(() => null); seats.forEach((s, i) => { state.odds[s] = Math.round(100 * wins[i] / all); });
  }

  /* ---------------------------------------------------------------- */
  /* Ende eines Blatts                                                  */
  /* ---------------------------------------------------------------- */
  /** In welcher Reihenfolge wird aufgedeckt? Der letzte Angreifer der letzten Setzrunde zuerst, sonst ab links vom Geber. */
  function showdown(state) {
    const first = state.last !== null && !state.folded[state.last] ? state.last : next(state, state.dealer, (s) => state.in[s] && !state.folded[s]);
    state.queue = [first, ...around(state, first)].filter((s, i, list) => list.indexOf(s) === i && state.in[s] && !state.folded[s] && !state.open[s]);
    state.pots = pots(state).map((p) => ({ ...p, winners: null }));
    state.phase = state.queue.length ? 'zeigen' : 'zahlen'; state.odds = null; state.at = 0;
    state.showdowns += 1;
  }
  const worth = (state, seat) => value([...state.hands[seat], ...state.board]);
  /** Der Nächste deckt auf. Wer in keinem Topf mehr vorn liegen kann, darf sein Blatt verdeckt weglegen (Hausregel). */
  function reveal(state, ctx) {
    const seat = state.queue.shift(); state.shown = seat; const mine = worth(state, seat);
    const beaten = state.pots.filter((p) => p.seats.includes(seat)).every((p) => p.seats.some((s) => state.open[s] && worth(state, s) > mine));
    if (state.hidden && beaten) { state.mucked[seat] = true; ctx.emit({ type: 'say', sound: 'pass', seat, text: { de: 'Das reicht nicht', en: 'Not good enough' } }); } else {
      state.open[seat] = true;
      ctx.emit({ type: 'flip' });
    }
    if (!state.queue.length) state.phase = 'zahlen';
  }

  /** Zahlt den nächsten Topf aus. Restmünzen gehen einzeln an die Ersten links vom Geber. */
  function payout(state, ctx) {
    if (state.at >= state.pots.length) { finish(state, ctx); return; }   // das letzte Ergebnis lag lange genug da
    const p = state.pots[state.at]; const seats = p.seats.filter((s) => state.open[s]);
    const best = Math.max(...seats.map((s) => worth(state, s)));
    p.winners = around(state, state.dealer).filter((s) => seats.includes(s) && worth(state, s) === best);
    const share = Math.floor(p.n / p.winners.length); let odd = p.n - share * p.winners.length;
    for (const s of p.winners) {
      const n = share + (odd > 0 ? 1 : 0); odd -= 1; state.coins[s] += n; state.won[s] += n;
      ctx.emit({ type: 'bonus', seat: s, sound: state.at ? 'bonus' : 'big', text: `+${n}` });
    }
    if (state.best === null || best > state.best.v) state.best = { v: best, seat: p.winners[0] };
    state.at += 1;
  }
  function uncontested(state, seat, ctx) {
    const n = pot(state); state.coins[seat] += n; state.won[seat] = n;
    state.pots = [{ n, seats: [seat], winners: [seat] }]; state.at = 1; state.quiet = true;
    ctx.emit({ type: 'bonus', seat, sound: 'bonus', text: state.back ? { de: `+${n}, ${state.back} zurück`, en: `+${n}, ${state.back} back` } : `+${n}` });
    if (state.peek && state.board.length < 5) state.rest = state.stock.splice(0, 5 - state.board.length);
    state.delta = state.coins.map((c, i) => c - state.before[i]);
    state.phase = 'ruhe';                                          // ein kurzer Schritt des Tisches: Wer vorgespult hat, sieht das Ergebnis danach wieder im normalen Tempo
  }

  const isPrize = (hand) => hand.length === 2 && hand.map(rank).sort().join('') === '27';
  /** Besondere Erfolge (paket.json, feats) aus einem gewonnenen Blatt. */
  function honour(state, s) {
    state.feats ||= state.coins.map(() => []);
    for (const [id, ok] of [['siebenzwei', isPrize(state.hands[s])], ['vierling', !state.quiet && kind(worth(state, s)) >= QUADS]]) if (ok && !state.feats[s].includes(id)) state.feats[s].push(id);
  }
  function finish(state, ctx) {
    const champs = [...new Set(state.pots.flatMap((p) => p.winners))]; const all = sum(state.pots, (p) => p.n);
    if (all > state.top.n) { const v = state.quiet ? null : worth(state, champs[0]); state.top = { n: all, seats: champs.slice(), v: !state.quiet && champs.every((s) => worth(state, s) === v) ? v : null, quiet: state.quiet }; }
    if (state.seventwo) for (const s of champs.filter((x) => isPrize(state.hands[x]))) {
      state.open[s] = true; let prize = 0;
      for (const o of seatsOf(state)) if (o !== s && state.in[o]) { const n = Math.min(state.big, Math.max(0, state.coins[o] - 1)); state.coins[o] -= n; prize += n; }
      state.coins[s] += prize; state.bounty = { seat: s, n: prize };
      ctx.emit({ type: 'say', sound: 'fire', seat: s, text: { de: `Sieben-Zwei! +${prize}`, en: `Seven-deuce! +${prize}` } });
    }
    state.delta = state.coins.map((c, i) => c - state.before[i]);
    for (const s of champs) if (state.delta[s] > 0) honour(state, s);
    const broke = seatsOf(state).filter((s) => state.in[s] && !state.coins[s]);
    const buy = broke.filter((s) => state.bought[s] < state.rebuys);
    for (const s of broke) if (!buy.includes(s)) { state.gone.push(s); ctx.emit({ type: 'say', sound: 'bust', seat: s, text: { de: 'Ich bin pleite', en: 'I am broke' } }); }
    state.turn = null;
    if (state.quiet) { state.phase = 'still'; state.wait = champs; } else { state.phase = 'fertig'; state.wait = seatsOf(state).filter((s) => state.in[s] && !state.folded[s]); }   // Wer ausgestiegen war, muss nichts bestätigen. Wer pleite ist, schon: Da soll nicht gleich das nächste Blatt losgehen
  }

  /** Nach dem Bestätigen: neues Blatt oder Schluss. */
  function onward(state, ctx) { if (over(state)) state.phase = 'ende'; else deal(state, ctx); }
  const over = (state) => seatsOf(state).filter((s) => state.coins[s]).length < 2 || (state.total > 0 && state.blatt >= state.total);

  /** Neues Blatt: Geber weiter, Blinds setzen, zwei Karten für jeden. */
  function deal(state, ctx) {
    const n = state.coins.length; const zero = () => new Array(n).fill(0); const no = () => new Array(n).fill(false);
    state.blatt += 1;
    const [small, big] = blindsFor(state, state.blatt); const up = state.blatt > 1 && big > state.big;
    state.small = small; state.big = big;
    state.in = state.coins.map((c) => c > 0); const seats = seatsOf(state).filter((s) => state.in[s]); const duel = seats.length === 2;
    if (state.blatt > 1) state.dealer = next(state, state.dealer, (s) => state.in[s]);
    if (duel && state.blatt > 1 && state.in[state.bb]) state.dealer = state.bb;   // zu zweit gibt, wer zuletzt den Big Blind hatte: Niemand zahlt ihn zweimal nacheinander
    Object.assign(state, {
      phase: 'setzen', street: 0, board: [], rest: [], bet: zero(), put: zero(), dead: 0, folded: no(), open: no(), mucked: no(), acted: new Array(n).fill(null), paid: no(),
      level: 0, raise: big, raises: 0, last: null, queue: [], shown: null, pots: [], at: 0, odds: null, quiet: false, bounty: null, back: 0, won: zero(), wait: [], log: [], before: state.coins.slice(), delta: zero(),
    });
    const deck = kit.shuffle(state.deck, ctx.rng);
    state.hands = state.coins.map((_, s) => (state.in[s] ? deck.splice(0, 2) : []));
    state.stock = deck;
    for (const s of seats) state.book[s].n += 1;
    ctx.emit({ type: 'deal' });
    if (up) ctx.emit({ type: 'bonus', sound: 'announce', seat: state.dealer, text: { de: `Blinds jetzt ${small}/${big}`, en: `Blinds now ${small}/${big}` } });

    state.sb = duel ? state.dealer : next(state, state.dealer, (s) => state.in[s]);
    state.bb = next(state, state.sb, (s) => state.in[s]);
    state.third = null;
    state.bomb = !!state.bombs && state.blatt % state.bombs === 0;
    if (state.bomb) {                                              // Bomb Pot: alle zahlen, die erste Setzrunde fällt aus
      for (const s of seats) pay(state, s, 2 * big);
      state.bet.fill(0); state.level = 0; state.turn = null; state.phase = 'karte';
      return;
    }
    if (state.ante === 'alle') { for (const s of seats) pay(state, s, anteFor(big)); state.bet.fill(0); }
    pay(state, state.sb, small); pay(state, state.bb, big); state.level = big; state.raises = 1; state.turn = state.bb;
    if (state.ante === 'bb') { const k = Math.min(big, state.coins[state.bb]); state.coins[state.bb] -= k; state.dead += k; }
    if (state.straddle && seats.length > 2) {                      // dritter Blind: Der Erste nach dem Big Blind setzt blind das Doppelte
      state.turn = next(state, state.bb, (s) => state.in[s]); state.third = state.turn;
      pay(state, state.turn, 2 * big); state.level = 2 * big; state.raise = 2 * big;
    }
    advance(state, ctx);
  }

  /* ---------------------------------------------------------------- */
  /* Einschätzen, für Tipps und Begründungen. Nur aus Sicht des Sitzes. */
  /* ---------------------------------------------------------------- */
  const unseen = (state, seat) => { const seen = new Set([...state.hands.flatMap((h, i) => (i === seat || state.open[i] ? h : [])), ...state.board]); return state.deck.filter((c) => !seen.has(c)); };
  /** Wie oft schlägt ein zufälliges anderes Blatt gerade das eigene? 0 bis 1, Gleichstand zählt halb. */
  function behind(state, seat) {
    const mine = worth(state, seat); const base = state.board.map((c) => BIT[c[0] + c[1]]).reduce(([x, y], [a, b]) => [x | a, y | b], [0, 0]);
    const cards = unseen(state, seat).map((c) => BIT[c[0] + c[1]]); let n = 0; let all = 0;
    for (let i = 1; i < cards.length; i++) for (let j = 0; j < i; j++) { const v = rate(base[0] | cards[i][0] | cards[j][0], base[1] | cards[i][1] | cards[j][1]); all += 2; if (v > mine) n += 2; else if (v === mine) n += 1; }
    return n / all;
  }
  /** Wie viele Karten machen das eigene Blatt mit dem nächsten Aufdecken deutlich besser? Was allen gleich hilft, zählt nicht. */
  function outs(state, seat) {
    const hand = state.hands[seat]; const { board } = state; const now = kind(value([...hand, ...board])); const cards = unseen(state, seat);
    const high = Math.max(...board.map((c) => ORDER.indexOf(rank(c)))); const on = new Set(board.map(rank)); const by = new Array(9).fill(0); let n = 0;
    for (const c of cards) {
      const k = kind(value([...hand, ...board, c])); if (k <= now) continue;
      if (k <= kind(value([...board, c]))) continue;
      if (k === TWO && on.has(rank(c))) continue;
      if (k === PAIR && ORDER.indexOf(rank(c)) < high) continue;   // ein kleines Paar hilft selten
      by[k] += 1; n += 1;
    }
    const best = by.reduce((x, m, k) => (m && m >= by[x] ? k : x), 0);   // wozu die meisten davon führen
    return { n, all: cards.length, best, only: by[best] === n };
  }
  /** Wie gut sind zwei Karten vor dem Flop? 0 schwach bis 4 sehr stark. */
  function startClass(hand) {
    const [a, b] = hand.map((c) => ORDER.indexOf(rank(c))).sort((x, y) => y - x); const same = suit(hand[0]) === suit(hand[1]);
    if (a === b) return a >= 8 ? 4 : a >= 5 ? 3 : 2;
    if (a === 12 && b >= 9) return b === 11 || same ? 4 : 3;
    if (a >= 10 && b >= 9) return same ? 3 : 2;
    if (same && (a === 12 || (a - b === 1 && a >= 5))) return 2;
    return (a === 12 && b >= 7) || (a >= 9 && b >= 8) || (same && a - b <= 2 && a >= 6) ? 1 : 0;
  }
  // Alle Paare von Karten mit ihrer Klasse, damit die Schätzung unten schnell geht
  const FACES = [...SUITS].flatMap((s) => [...ORDER].map((r) => s + r)); const CLASS = FACES.map((a) => Uint8Array.from(FACES, (b) => (a === b ? 0 : startClass([a, b]))));
  /**
   * Wie oft gewinnen die eigenen zwei Karten gegen alle, die noch dabei sind? Wer mitgeht oder erhöht hat, bekommt
   * in der Stichprobe nur Karten, mit denen man das üblicherweise tut. Gleiche Lage, gleiche Stichprobe.
   */
  function chance(state, seat) {
    const own = state.hands[seat].map((c) => FACES.indexOf(c.slice(0, 2))); const rng = kit.makeRng(own[0] * 53 + own[1] + state.log.length * 2809 + state.blatt * 7919);
    const foes = others(state, seat).map((s) => { const did = state.log.filter((e) => e.s === s && !e.r).map((e) => e.a); return did.includes('rauf') ? (state.raises > 2 || !state.coins[s] ? 3 : 2) : did.includes('mit') ? 1 : 0; });
    const total = 400; let won = 0; const used = new Uint8Array(52); const card = () => { let c = 0; do c = Math.floor(rng() * 52); while (used[c]); return c; }; const bit = (c) => BIT[FACES[c]];
    for (let t = 0; t < total; t++) {
      used.fill(0); used[own[0]] = 1; used[own[1]] = 1; const hands = foes.map((low) => { let a = 0; let b = 0; let n = 0; do { a = card(); used[a] = 1; b = card(); used[a] = 0; } while (CLASS[a][b] < low && ++n < 60); used[a] = 1; used[b] = 1; return [a, b]; });
      let lo = 0; let hi = 0; for (let k = 0; k < 5; k++) { const c = card(); used[c] = 1; const [x, y] = bit(c); lo |= x; hi |= y; }
      const points = ([a, b]) => { const [p, q] = bit(a); const [x, y] = bit(b); return rate(lo | p | x, hi | q | y); };
      const mine = points(own); let tie = 1; for (const h of hands) { const v = points(h); if (v > mine) { tie = 0; break; } if (v === mine) tie += 1; } if (tie) won += 1 / tie;
    }
    return won / total;
  }
  const hundred = (p) => Math.max(1, Math.min(99, Math.round(100 * p)));

  /* ---------------------------------------------------------------- */
  /* Texte der Ansicht                                                  */
  /* ---------------------------------------------------------------- */
  const STREET = [{ de: 'Flop', en: 'flop' }, { de: 'Turn', en: 'turn' }, { de: 'River', en: 'river' }];

  /** Wer hat diesen Topf gewonnen? */
  function wonText(state, seat, p) {
    const me = p.winners.includes(seat); const [w] = p.winners; const nr = state.pots.indexOf(p); const { back } = state;
    if (state.quiet) {
      const rest = back ? { de: `, ${back} ${back === 1 ? 'kommt' : 'kommen'} zurück`, en: `, ${back} ${back === 1 ? 'comes' : 'come'} back` } : { de: '', en: '' };
      return me ? { de: `Alle anderen sind raus. Du gewinnst ${p.n}${rest.de}.`, en: `Everyone else is out. You win ${p.n}${rest.en}.` } : { de: `Alle anderen sind raus. {s${w}} gewinnt ${p.n}${rest.de}.`, en: `Everyone else is out. {s${w}} wins ${p.n}${rest.en}.` };
    }
    const one = state.pots.length < 3; const label = state.pots.length < 2 ? { de: '', en: '' } : !nr ? { de: 'Haupttopf: ', en: 'Main pot: ' } : { de: one ? 'Nebentopf: ' : `${nr}. Nebentopf: `, en: one ? 'Side pot: ' : `Side pot ${nr}: ` };
    const how = withOf(worth(state, w));
    if (p.seats.length === 1) return me ? { de: `${label.de}${p.n} gehören dir allein.`, en: `${label.en}${p.n} are yours alone.` } : { de: `${label.de}${p.n} gehen allein an {s${w}}.`, en: `${label.en}${p.n} go to {s${w}} alone.` };
    if (p.winners.length > 1) return { de: `${label.de}${p.n} geteilt: ${names(p.winners, seat, 'de')}, ${how.de}`, en: `${label.en}${p.n} split: ${names(p.winners, seat, 'en')}, ${how.en}` };
    return me ? { de: `${label.de}Du gewinnst ${p.n} ${how.de}!`, en: `${label.en}You win ${p.n} ${how.en}!` } : { de: `${label.de}{s${w}} gewinnt ${p.n} ${how.de}`, en: `${label.en}{s${w}} wins ${p.n} ${how.en}` };
  }
  const WORD = { de: ['', '', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben'], en: ['', '', 'two', 'three', 'four', 'five', 'six', 'seven'] };
  /** Schlusssatz: bei mehreren Töpfen, was jeder zusammen bekommt. „Du bekommst 357 aus drei Töpfen, {s2} 40“ */
  function resultText(state, seat, brief) {
    if (state.pots.length < 2 && !brief) return wonText(state, seat, state.pots[0]);
    const champs = [...new Set(state.pots.flatMap((p) => p.winners))].sort((a, b) => (b === seat) - (a === seat) || state.won[b] - state.won[a]);
    const part = (lang) => champs.map((s, i) => { const k = state.pots.filter((p) => p.winners.includes(s)).length; const from = k > 1 ? (lang === 'de' ? ` aus ${WORD.de[k]} Töpfen` : ` from ${WORD.en[k]} pots`) : ''; const verb = lang === 'de' ? (s === seat ? 'Du bekommst' : i ? `{s${s}}` : `{s${s}} bekommt`) : s === seat ? 'You get' : i ? `{s${s}}` : `{s${s}} gets`; return `${verb} ${state.won[s]}${from}`; }).join(', ');
    return { de: part('de'), en: part('en') };
  }

  function promptFor(state, seat) {
    const { phase, turn } = state;
    if (phase === 'ende') return { de: 'Die Partie ist vorbei', en: 'The game is over' };
    if (phase === 'setzen') {
      if (seat !== turn) return state.folded[seat] ? { de: `Du bist ausgestiegen. {s${turn}} überlegt.`, en: `You have folded. {s${turn}} is thinking.` } : { de: `{s${turn}} ist dran`, en: `{s${turn}} is up` };
      const owed = owes(state, seat);
      if (!owed) return state.level ? { de: 'Keiner hat erhöht: schieben oder erhöhen?', en: 'Nobody raised: check or raise?' } : { de: 'Du bist dran: schieben oder setzen?', en: 'Your turn: check or bet?' };
      const who = state.last === null ? null : `{s${state.last}}`;
      if (owed === state.coins[seat]) return { de: `Mitgehen kostet alles, was du hast: ${owed}`, en: `Calling costs all you have: ${owed}` };
      return who ? { de: `${who} ${state.raises > 1 ? 'erhöht' : 'setzt'}. Mitgehen kostet ${owed}.`, en: `${who} ${state.raises > 1 ? 'raises' : 'bets'}. Calling costs ${owed}.` } : { de: `Du bist dran: Mitgehen kostet ${owed}`, en: `Your turn: calling costs ${owed}` };
    }
    if (phase === 'auf') return { de: 'Keiner kann mehr setzen. Karten auf den Tisch!', en: 'No more betting. Cards on the table!' };
    if (phase === 'karte') {
      const k = state.board.length ? state.board.length - 2 : 0; const s = STREET[k];
      if (state.bomb && !k) return { de: 'Bomb Pot: Alle haben gezahlt, jetzt kommt gleich der Flop', en: 'Bomb pot: everyone has paid, here comes the flop' };
      return [{ de: `Der ${s.de} kommt: drei offene Karten für alle`, en: `Here comes the ${s.en}: three open cards for all` }, { de: `Der ${s.de} kommt: die vierte offene Karte`, en: `Here comes the ${s.en}: the fourth open card` }, { de: `Der ${s.de} kommt: die letzte offene Karte`, en: `Here comes the ${s.en}: the last open card` }][k];
    }
    if ((phase === 'zeigen' || (phase === 'zahlen' && !state.at)) && state.shown !== null) {
      const s = state.shown; if (state.mucked[s]) return s === seat ? { de: 'Du bist geschlagen und legst verdeckt weg', en: 'You are beaten and keep your cards hidden' } : { de: `{s${s}} ist geschlagen und legt verdeckt weg`, en: `{s${s}} is beaten and keeps the cards hidden` };
      const n = nameOf(worth(state, s)); return s === seat ? { de: `Du deckst auf. ${n.de}`, en: `You show. ${n.en}` } : { de: `{s${s}} deckt auf. ${n.de}`, en: `{s${s}} shows. ${n.en}` };
    }
    if (phase === 'zeigen') { const s = state.queue[0]; return s === seat ? { de: 'Aufdecken! Du zeigst zuerst.', en: 'Showdown! You show first.' } : { de: `Aufdecken! {s${s}} zeigt zuerst.`, en: `Showdown! {s${s}} shows first.` }; }
    if (phase === 'zahlen') return state.at ? wonText(state, seat, state.pots[state.at - 1]) : { de: 'Wer hat das beste Blatt?', en: 'Who has the best hand?' };
    if (phase === 'fertig' && seat >= 0 && state.wait.includes(seat) && !state.coins[seat] && !state.gone.includes(seat)) return { de: 'Deine Münzen sind weg. Noch einmal nachkaufen?', en: 'Your coins are gone. Buy in again?' };
    const out = phase === 'fertig' && state.gone.includes(seat) && state.wait.includes(seat); const text = resultText(state, seat, out);
    return out ? { de: `Du bist pleite. ${text.de}`, en: `You are broke. ${text.en}` } : text;
  }

  /** Einsteigerhilfe: Was ist mein Blatt wert, was kann noch kommen, was kostet es? */
  function tipFor(state, seat) {
    const { phase } = state;
    if (phase === 'fertig' || phase === 'still') {
      if (state.bounty) return { de: `Gewonnen mit Sieben und Zwei: Dafür zahlen alle anderen, zusammen ${state.bounty.n}.`, en: `Won with seven-deuce: everyone else pays a prize, ${state.bounty.n} in all.` };
      if (state.total && state.blatt >= state.total) return { de: 'Das war das letzte Blatt.', en: 'That was the last hand.' };
      const up = blindsFor(state, state.blatt + 1); if (up[1] > state.big) return { de: `Ab dem nächsten Blatt sind die Blinds höher: ${up[0]} und ${up[1]}.`, en: `The blinds go up from the next hand: ${up[0]} and ${up[1]}.` };
      return phase === 'fertig' && state.showdowns < 4 && !state.gone.includes(seat) ? { de: 'Es zählen die besten fünf aus sieben Karten. Was nicht zählt, ist blass.', en: 'The best five of seven cards count. Those that do not are faded.' } : null;
    }
    if (phase === 'karte' && state.odds) return { de: 'Die Prozente zeigen, wie oft jeder von hier aus gewinnt.', en: 'The percentages show how often each player wins from here.' };
    if (phase !== 'setzen' || seat !== state.turn) return null;
    const owed = owes(state, seat); const inside = prize(state, seat);
    if (!state.street) return startTip(state, seat, owed, inside);
    const bad = behind(state, seat); const o = state.street < 3 ? outs(state, seat) : { n: 0 }; const mine = worth(state, seat);
    const shared = kind(mine) === kind(value(state.board)) && kind(mine) > HIGH && kind(mine) !== FLUSH;
    const now = shared ? { de: `${kind(mine) === PAIR ? 'Das Paar' : 'Diese Kombination'} liegt offen auf dem Tisch, das haben alle.`, en: `${kind(mine) === PAIR ? 'That pair' : 'That combination'} is on the table, so everyone has it.` }
      : bad < 0.005 ? { de: 'Kaum ein Blatt schlägt dich gerade.', en: 'Hardly any hand beats you right now.' } : { de: `Gerade schlagen dich ${hundred(bad)} von 100 möglichen Blättern.`, en: `Right now ${hundred(bad)} in 100 possible hands beat you.` };
    const share = hundred(o.n / o.all); const one = o.n === 1;
    const hope = !o.n ? null : o.only ? { de: `${o.n} von ${o.all} Karten (${share} %) ${one ? 'bringt' : 'bringen'} dir noch ${A_KIND[o.best].de}.`, en: `${o.n} of ${o.all} cards (${share}%) would give you ${A_KIND[o.best].en}.` }
      : { de: `${o.n} von ${o.all} Karten (${share} %) helfen dir noch, meist ${TO_KIND[o.best]}.`, en: `${o.n} of ${o.all} cards (${share}%) still help you, mostly to ${A_KIND[o.best].en}.` };
    const first = hope && !shared && (bad > 0.25 || o.n >= 12) ? hope : now;
    if (!owed) return bad < 0.15 && !shared ? { de: `${now.de} Setz etwas, damit der Topf wächst.`, en: `${now.en} Bet something to make the pot grow.` } : { de: `${first.de} Schieben kostet nichts.`, en: `${first.en} Checking is free.` };
    const need = hundred(owed / (inside + owed));
    return { de: `${first.de} ${owed} für einen Topf von ${inside}: Das lohnt sich ab ${need} % Gewinnchance.`, en: `${first.en} ${owed} for a pot of ${inside}: worth it with at least a ${need}% chance of winning.` };
  }

  // Ab welcher Stärke man eröffnet, je nachdem, wie viele noch dabei sind. Gemessen an dem, was Stufe 3 tut, damit Hilfe und Tipp-Knopf dasselbe sagen.
  const OPENING = [0, 0.75, 0.97, 1.2, 1.22];
  /** Einsteigerhilfe vor dem Flop: Wie gut ist der Anfang, und was macht man damit? */
  function startTip(state, seat, owed, inside) {
    const e = chance(state, seat); const m = others(state, seat).length; const can = range(state, seat) !== null; const fair = e * (m + 1); const cut = OPENING[Math.min(4, m)];   // fair: 1 heißt, so oft wie ein zufälliges Blatt
    if (!owed) return can && fair > cut + 0.3 ? { de: 'Ein guter Anfang. Damit darfst du auch erhöhen.', en: 'A good start. You may well raise with it.' } : { de: 'Schieben kostet nichts, und du siehst den Flop.', en: 'Checking is free, and you get to see the flop.' };
    const need = owed / (inside + owed); const [E, N] = [hundred(e), hundred(need)];
    if (owed * 3 >= state.coins[seat]) return e >= need ? { de: `Hier geht es um viel. Geh mit: Du gewinnst etwa ${E} % der Fälle, und ${N} % reichen.`, en: `This is for a lot. Call: you win about ${E}% of the time, and ${N}% is enough.` } : { de: `Hier geht es um viel. Steig lieber aus: Du gewinnst nur etwa ${E} % der Fälle, nötig sind ${N} %.`, en: `This is for a lot. Better fold: you only win about ${E}% of the time and need ${N}%.` };
    if (state.raises > 1 || !can) {
      if (e > need + 0.2 && can) return { de: 'Ein sehr starker Anfang, auch gegen eine Erhöhung. Du darfst noch einmal erhöhen.', en: 'A very strong start, even against a raise. You may raise again.' };
      if (e > need + 0.03) return { de: `Gut genug zum Mitgehen: Du gewinnst etwa ${E} % der Fälle, und ${N} % reichen.`, en: `Good enough to call: you win about ${E}% of the time, and ${N}% is enough.` };
      if (e > need - 0.03) return { de: `Knapp: Du gewinnst etwa ${E} % der Fälle, nötig sind ${N} %. Im Zweifel steig aus.`, en: `Close: you win about ${E}% of the time and need ${N}%. If in doubt, fold.` };
      return { de: `${state.raises > 1 ? 'Gegen eine Erhöhung zu' : 'Zu'} schwach: Du gewinnst etwa ${E} % der Fälle, nötig sind ${N} %.`, en: `Too weak${state.raises > 1 ? ' against a raise' : ''}: you win about ${E}% of the time and need ${N}%.` };
    }
    if (fair > cut + 0.5) return { de: 'Ein sehr starker Anfang. Erhöhe, damit die anderen für ihre Karten zahlen.', en: 'A very strong start. Raise, so the others pay for their cards.' };
    if (fair > cut + 0.1) return { de: `${m === 1 ? 'Zu zweit ist das ein guter Anfang' : 'Ein guter Anfang'}. Erhöhen ist hier besser als nur mitgehen.`, en: `${m === 1 ? 'With two players this is a good start' : 'A good start'}. Raising is better here than just calling.` };
    if (fair > cut - 0.1) return { de: 'Ein mittelmäßiger Anfang. Erhöhen geht noch, Aussteigen ist auch nicht falsch.', en: 'A middling start. You can still raise, but folding is not wrong either.' };
    return { de: 'Ein schwacher Anfang. Aussteigen kostet nichts mehr und ist hier meist das Beste.', en: 'A weak start. Folding costs nothing more and is usually best here.' };
  }

  /** Halber Satz zum Tipp-Knopf. */
  function explain(state, seat, actionId) {
    const [verb] = actionId.split(':');
    if (verb === 'kaufen') return { de: 'mit neuen Münzen kannst du es noch drehen', en: 'with fresh coins you can still turn it around' };
    if (verb === 'weiter' || verb === 'gehen') return { de: 'so verrätst du nichts über deine Spielweise', en: 'that way you give nothing away' };
    if (verb === 'zeigen') return { de: 'das bringt die anderen zum Grübeln', en: 'that gives the others something to think about' };
    if (state.phase !== 'setzen') return null;
    const owed = owes(state, seat); const inside = prize(state, seat); const hand = state.hands[seat];
    if (!state.street) {
      const k = startClass(hand); const later = around(state, seat).slice(0, -1).filter((s) => pending(state, s) && state.acted[s] === null).length;
      if (verb === 'raus') return state.raises > 1 && k > 1 ? { de: 'gegen eine Erhöhung ist dein Blatt nicht stark genug', en: 'your hand is not strong enough against a raise' } : { de: 'mit diesen zwei Karten verlierst du auf Dauer Münzen', en: 'these two cards lose coins in the long run' };
      if (verb === 'schieben') return { de: 'so siehst du den Flop umsonst', en: 'that way you see the flop for free' };
      if (verb === 'mit' && owed * 2 > state.coins[seat]) return { de: 'dein Anfang ist stark genug, um hier um fast alles zu spielen', en: 'your start is strong enough to play for almost everything here' };
      if (verb === 'mit') return { de: `für ${owed} Münzen kannst du dir den Flop ansehen`, en: `${owed} coins are a fair price to see the flop` };
      return k >= 3 ? { de: 'mit so einem Anfang soll der Topf wachsen', en: 'with a start like this the pot should grow' } : state.raises > 1 ? { de: 'damit setzt du den Angreifer unter Druck', en: 'that puts pressure on the raiser' } : { de: later <= 3 ? 'nach dir kommen nur noch wenige, vielleicht steigen alle aus' : 'so übernimmst du die Führung im Blatt', en: later <= 3 ? 'only a few players act after you, and they may all fold' : 'that way you take the lead' };
    }
    const good = 1 - behind(state, seat); const o = state.street < 3 ? outs(state, seat) : { n: 0 }; const beat = hundred(good);
    const need = hundred(owed / (inside + owed));
    if (verb === 'raus') return { de: `dein Blatt gewinnt hier seltener als die nötigen ${need} von 100 Malen`, en: `your hand wins less often here than the ${need} times in 100 you need` };
    if (verb === 'schieben') return good > 0.8 ? { de: 'dein Blatt ist gut, aber so bleibt der Topf klein und die anderen setzen vielleicht selbst', en: 'your hand is good, but this keeps the pot small and others may bet themselves' } : o.n >= 8 ? { de: `so siehst du die nächste Karte umsonst, ${o.n} davon helfen dir`, en: `you see the next card for free, and ${o.n} of them help you` } : { de: 'dein Blatt ist nicht stark genug für einen Einsatz', en: 'your hand is not strong enough to bet' };
    if (verb === 'mit') return good < 0.75 && o.n >= 4 ? { de: `${o.n} Karten helfen dir noch, und ${need} Siege in 100 Fällen reichen`, en: `${o.n} cards still help you, and ${need} wins in 100 are enough` } : { de: `${need} Siege in 100 Fällen reichen, und dein Blatt schlägt ${beat} von 100 anderen`, en: `${need} wins in 100 are enough, and your hand beats ${beat} of 100 others` };
    if (good > 0.72) return { de: `dein Blatt schlägt gerade ${beat} von 100 anderen, also soll der Topf wachsen`, en: `your hand beats ${beat} of 100 others right now, so let the pot grow` };
    if (o.n >= 6) return { de: `vielleicht steigen alle aus, und sonst helfen dir noch ${o.n} Karten`, en: `they may all fold, and otherwise ${o.n} cards still help you` };
    return { de: 'das ist ein Bluff: Steigen alle aus, gehört dir der Topf', en: 'this is a bluff: if everyone folds, the pot is yours' };
  }

  function badgesFor(state, i, seat) {
    const { phase } = state; const mine = i === seat; const slim = state.coins.length > 4 && !mine;   // schmale Schilder: höchstens ein Abzeichen neben den Münzen
    const after = isDone(phase); const paid = after || (phase === 'zahlen' && state.at > 0);
    if (!state.in[i]) return [{ text: { de: 'pleite', en: 'broke' }, tone: 'muted' }];
    const badges = []; const add = (text, tone = 'muted') => badges.push({ text, tone });
    if (state.folded[i]) { if (!mine) add({ de: 'raus', en: 'folded' }); } else if (state.odds && state.odds[i] !== null) { if (!mine) add(`${state.odds[i]} %`, state.odds[i] >= 50 ? 'gold' : 'blue'); } else if (state.open[i] && state.board.length === 5) { if (!mine) add(shortOf(worth(state, i)), paid && state.pots.some((p) => p.winners?.includes(i)) ? 'gold' : 'muted'); } else if (state.mucked[i]) add({ de: 'verdeckt', en: 'mucked' });
    else if (!state.coins[i] && !after) add('All-in', 'red');
    if (after && !mine && !slim && state.delta[i] && !state.folded[i]) add(signed(state.delta[i]), state.delta[i] > 0 ? 'green' : 'red');
    if (phase !== 'setzen' || badges.length) return badges;
    if (slim && i === state.dealer && (state.street || i !== state.third)) add('D', 'gold');   // der Dealer-Knopf
    else if (!state.street && i === state.sb) add(slim ? 'SB' : 'Small Blind');
    else if (!state.street && i === state.bb) add(slim ? 'BB' : 'Big Blind');
    else if (!state.street && i === state.third) add(slim ? 'STR' : 'Straddle');
    return badges;
  }

  const markText = { half: { de: '½ Topf', en: '½ pot' }, topf: { de: 'Topf', en: 'Pot' }, all: { de: 'Alles', en: 'All-in' }, max: 'Max' };

  return {
    /* Für die KI: derselbe Handvergleich, den auch der Tisch benutzt. */
    poker: Object.freeze({ rate, value, BIT, BITS }),
    nameOf, five, chance,

    /* 1. Sitzung beginnen. */
    setup(ctx) {
      const n = ctx.players; const o = ctx.options; const start = o.guthaben;
      const state = {
        phase: 'setzen', deck: kit.buildDeck(ctx.manifest.deck), start, blatt: 0, total: o.blaetter, rise: o.steigen, limit: o.limit, ante: o.ante, rebuys: o.nachkauf, hidden: o.zeigen === 'besser', bombs: o.bombe, straddle: !!o.straddle, guided: false, seventwo: !!o.siebenzwei, peek: !!o.rest,
        coins: new Array(n).fill(start), bought: new Array(n).fill(0), dealer: ctx.dealer, sb: null, bb: null, third: null, small: 1, big: 2,
        gone: [], top: { n: 0, seats: [], v: null, quiet: false }, best: null, showdowns: 0,
        book: Array.from({ length: n }, () => ({ n: 0, joined: 0, lifts: 0, bets: 0, checks: 0, raises: 0, faced: 0, gave: 0 })),   // Blätter, freiwillig dabei, erhöht vor dem Flop. Nach dem Flop: gesetzt, geschoben, vor einem Einsatz erhöht, vor einem Einsatz gestanden, davon ausgestiegen
      };
      deal(state, ctx);
      return state;
    },

    /* 2. Wer ist dran? */
    turn: (state) => (state.phase === 'setzen' ? state.turn : state.phase === 'fertig' || state.phase === 'still' ? state.wait : null),

    /* 3. Was der Tisch von selbst macht: aufdecken und auszahlen, mit Zeit zum Hinsehen. */
    auto(state) {
      switch (state.phase) {
        case 'karte': return { id: 'karte', delay: state.odds ? 1900 : state.bomb && !state.street ? 1800 : 950 };
        case 'auf': return { id: 'auf', delay: 1000 };
        case 'ruhe': return { id: 'ruhe', delay: 500 };
        case 'zeigen': return { id: 'zeigen', delay: state.queue.length > 3 ? 900 : 1300 };
        case 'zahlen': return { id: 'zahlen', delay: state.at >= state.pots.length ? 1300 : state.at ? 2200 : 1400 };
        default: return null;
      }
    },

    /* 4. Was darf dieser Sitz? Die Einsatzhöhen werden zu einem Schieber. */
    legal(state, seat) {
      const { phase } = state;
      if (phase === 'still') {
        if (!state.wait.includes(seat)) return [];
        const out = [{ id: 'weiter', label: { de: 'Weiter', en: 'Continue' }, tone: 'gold', pace: 2 }];
        if (!state.open[seat]) out.push({ id: 'zeigen', label: { de: 'Blatt zeigen', en: 'Show my cards' }, tone: 'muted', quiet: true, pace: 2 });
        return out;
      }
      if (phase === 'fertig') {
        if (!state.wait.includes(seat)) return [];
        if (state.gone.includes(seat)) return [{ id: 'weiter', label: over(state) ? { de: 'Weiter', en: 'Continue' } : { de: 'Zuschauen', en: 'Watch' }, tone: 'gold', pace: 0.3 }];
        if (!state.coins[seat]) return [{ id: 'kaufen', label: { de: `Nachkaufen (${state.start})`, en: `Buy in (${state.start})` }, tone: 'gold', pace: 0.6 }, { id: 'gehen', label: { de: 'Aufhören', en: 'Leave the table' }, tone: 'muted', confirm: { de: 'Du siehst dann nur noch zu.', en: 'You can only watch after that.' } }];
        return [{ id: 'weiter', label: { de: 'Weiter', en: 'Continue' }, tone: 'gold', pace: 1.5 }];
      }
      if (phase !== 'setzen' || seat !== state.turn) return [];
      const owed = owes(state, seat); const all = state.bet[seat] + state.coins[seat]; const out = [];
      if (owed) out.push({ id: 'raus', label: { de: 'Aussteigen', en: 'Fold' }, tone: 'red' }, { id: 'mit', label: owed === state.coins[seat] ? { de: `Mit allem mitgehen (${owed})`, en: `Call all-in (${owed})` } : { de: `Mitgehen (${owed})`, en: `Call ${owed}` }, tone: 'green' });
      else out.push({ id: 'schieben', label: { de: 'Schieben', en: 'Check' }, tone: 'green' });
      const steps = ladder(state, seat);
      for (const { to, start, mark } of steps) {
        const label = to === all ? { de: `All-in mit ${to}`, en: `All-in for ${to}` } : !state.level ? { de: `${to} setzen`, en: `Bet ${to}` } : state.guided ? { de: `Auf ${to}`, en: `To ${to}` } : { de: `Auf ${to} erhöhen`, en: `Raise to ${to}` };
        const key = state.guided ? null : mark && to === all ? 'all' : mark;   // Im Tutorial steht der Schieber schon richtig, und die Tafel braucht den Platz. Darum sind dort auch die Knöpfe kürzer
        out.push({ id: `rauf:${to}`, label, tone: 'gold', pace: 1.3, ...(steps.length > 1 ? { scale: 'rauf', value: to, ...(start ? { start: true } : {}), ...(key ? { mark: markText[key] } : {}) } : {}) });
      }
      return out;
    },

    /* 5. Eine Aktion ausführen. */
    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(':'); if (ctx.guided) state.guided = true;   // Lernpartie
      if (seat === null) {
        if (verb === 'karte') street(state, ctx);
        else if (verb === 'auf') { for (const s of live(state)) state.open[s] = true; ctx.emit({ type: 'flip' }); odds(state); state.phase = 'karte'; } else if (verb === 'zeigen') reveal(state, ctx); else if (verb === 'ruhe') finish(state, ctx);
        else payout(state, ctx);
        return;
      }
      if (['raus', 'schieben', 'mit', 'rauf'].includes(verb)) { bid(state, seat, verb, Number(arg), ctx); return; }
      if (verb === 'zeigen') { state.open[seat] = true; ctx.emit({ type: 'flip' }); return; }   // danach noch „Weiter“, damit es alle sehen
      if (verb === 'kaufen') { state.bought[seat] += 1; state.coins[seat] += state.start; ctx.emit({ type: 'bonus', sound: 'stake', seat, text: { de: 'Nachkauf', en: 'Buy-in' }, value: state.start }); }
      if (verb === 'gehen') state.gone.push(seat);
      state.wait = state.wait.filter((s) => s !== seat);
      if (!state.wait.length) onward(state, ctx);
    },

    /* 6. Ist die Sitzung vorbei? Punkte sind gewonnene und verlorene Münzen, zusammen immer null. */
    result(state) {
      if (state.phase !== 'ende') return null;
      const points = state.coins.map((c, i) => c - state.start * (1 + state.bought[i])); const top = Math.max(...points);
      const best = points.map((_, i) => i).filter((i) => points[i] === top && top > 0); const alone = state.coins.filter((c) => c > 0).length === 1;
      const lines = [{ label: { de: 'Gespielte Blätter', en: 'Hands played' }, value: String(state.blatt) }];
      if (state.top.n) lines.push({ label: { de: `Größter Topf: ${names(state.top.seats, -1, 'de')}${state.top.quiet ? ', ohne aufzudecken' : state.top.v === null ? '' : ` ${withOf(state.top.v).de}`}`, en: `Biggest pot: ${names(state.top.seats, -1, 'en')}${state.top.quiet ? ', without a showdown' : state.top.v === null ? '' : ` ${withOf(state.top.v).en}`}` }, value: String(state.top.n) });
      if (state.best) lines.push({ label: { de: `Bestes Blatt: {s${state.best.seat}}`, en: `Best hand: {s${state.best.seat}}` }, value: shortOf(state.best.v) });
      state.bought.forEach((k, i) => { if (k) lines.push({ label: { de: `{s${i}}: nachgekauft, zählt als Minus`, en: `{s${i}}: bought in again, counts as a loss` }, value: `−${k * state.start}` }); });
      const feats = points.map((_, i) => [...(state.feats?.[i] || []), ...(alone && best[0] === i && points.length > 2 ? ['alles'] : [])]);
      return {
        ...(feats.some((f) => f.length) ? { feats } : {}),
        points, pay: points.map((p) => Math.round(p / state.start * 20)), winners: points.map((_, i) => i).filter((i) => points[i] > 0), aside: points.map((_, i) => i).filter((i) => !points[i]),
        title: alone ? { de: `Alle Münzen: {s${best[0]}}`, en: `All the coins: {s${best[0]}}` } : best.length ? { de: `${names(best, -1, 'de')} vorn mit +${top}`, en: `${names(best, -1, 'en')} ahead with +${top}` } : { de: 'Alle gleichauf', en: 'All square' },
        lines, ...(best.length === 1 ? { total: `+${top}`, totalSeat: best[0] } : {}), matchOver: true,
      };
    },

    /* 7. Was sieht dieser Sitz? Fremde Karten nur, wenn sie offen liegen. */
    view(state, seat) {
      const { phase, board, hands } = state; const after = isDone(phase);
      const final = board.length === 5 && !state.quiet && (phase === 'zeigen' || phase === 'zahlen' || after);
      // Beim Abrechnen bleiben nur die Karten kräftig, die zählen: in jeder Hand die eigenen, in der Mitte die des Gewinners.
      const judged = final && state.at > 0 ? state.pots[state.at - 1] : null; const winners = judged ? (after ? [...new Set(state.pots.flatMap((p) => p.winners))] : judged.winners) : [];
      const counts = new Set(winners.flatMap((s) => five(hands[s], board)));
      const own = (i) => { const best = final ? new Set(five(hands[i], board)) : null; return hands[i].map((c) => show(c, state.folded[i] || (best && !best.has(c)) ? { dim: true } : {})); };
      const zones = hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: (i === seat || state.open[i]) ? own(i) : state.folded[i] || state.mucked[i] ? [] : hide(h.length, `h${i}-`) }));
      zones.push({ id: 'tisch', kind: 'row', cards: [...board.map((c) => show(c, counts.size && !counts.has(c) ? { dim: true } : {})), ...state.rest.map((c) => show(c, { dim: true }))] });

      // Am eigenen Platz steht nur, was gerade nötig ist: Auf kleinen Bildschirmen braucht die Mitte den Platz.
      const opening = phase === 'setzen' && !state.street; const betting = phase === 'setzen' || phase === 'karte' || phase === 'auf'; const crammed = (i) => i === seat && !opening && (seat === state.turn || phase !== 'setzen');
      // Oben ist auf dem Handy nur Platz für eine Zeile: Vor dem Flop sind die Blinds wichtig, danach reichen Blatt und Münzen.
      const facts = []; const here = seat >= 0 && state.in[seat]; const playing = here && !state.folded[seat];
      if (playing) facts.push({ label: { de: 'Du hast', en: 'You have' }, value: !board.length ? startName(hands[seat]) : board.length < 5 || phase === 'setzen' ? haveOf(worth(state, seat)) : nameOf(worth(state, seat)), ...(phase === 'setzen' || phase === 'karte' ? { assist: true } : {}) });
      if (here && !(state.guided && board.length && betting)) facts.push({ label: { de: 'Münzen', en: 'Coins' }, value: `${state.coins[seat]}${after && state.delta[seat] ? ` (${signed(state.delta[seat])})` : ''}` });
      if (playing && state.odds && phase === 'karte') facts.push({ label: { de: 'Chance', en: 'Chance' }, value: `${state.odds[seat]} %` });
      if (playing && phase === 'setzen' && prize(state, seat) < pot(state) && owes(state, seat) === state.coins[seat]) facts.push({ label: { de: 'Für dich drin', en: 'You can win' }, value: String(prize(state, seat)) });
      if (state.bomb && !after) facts.push({ label: 'Bomb Pot', value: { de: `je ${2 * state.big}`, en: `${2 * state.big} each` } });
      else if (!playing || !board.length) facts.push({ label: 'Blinds', value: `${state.small}/${state.big}` });
      if (!playing || (after && state.quiet)) facts.push({ label: { de: 'Blatt', en: 'Hand' }, value: state.total ? `${state.blatt}/${state.total}` : String(state.blatt) });

      const watching = betting && here && state.folded[seat];
      return {
        phase, dealer: seat === state.dealer ? (opening ? seat : null) : hands.length > 4 || !betting ? null : state.dealer, prompt: promptFor(state, seat), tip: tipFor(state, seat), zones, facts, pot: after || phase === 'zahlen' ? sum(state.pots, (p) => p.n) : pot(state),
        ...(phase === 'setzen' && seat === state.turn ? { plain: { de: 'Du bist dran', en: 'Your turn' } } : {}),
        idle: watching || (phase !== 'ende' && state.gone.includes(seat) && !state.wait.includes(seat) ? 'over' : false),   // 'over': für diese Partie fertig, sonst nur für dieses Blatt
        seats: hands.map((h, i) => ({ cards: state.folded[i] || state.mucked[i] ? 0 : h.length, ...(i === seat ? {} : { coins: state.coins[i] }), badges: badgesFor(state, i, seat), ...(state.bet[i] && betting && !crammed(i) ? { bet: state.bet[i] } : {}) })),
      };
    },

    /* 8. Für die KI: alles neu verteilen, was seat nicht gesehen hat. */
    determinize(state, seat, rng) {
      const s = clone(state); const hidden = seatsOf(s).filter((i) => i !== seat && !s.open[i] && s.hands[i].length);
      const cards = kit.shuffle([...s.stock, ...hidden.flatMap((i) => s.hands[i])], rng);
      for (const i of hidden) s.hands[i] = cards.splice(0, 2);
      s.stock = cards;
      return s;
    },

    explain,
  };
};
