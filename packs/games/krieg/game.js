/*
 * Krieg, auch „Leben und Tod“. Lizenz: AGPL-3.0-only.
 *
 * Ablauf (state.phase):
 *   bereit   → beide decken auf, jeder für sich mit einem Tipp (state.fertig). Mit der Hausregel „Karten auf der Hand“
 *              sucht sich jeder verdeckt eine aus (state.wahl).
 *   zeigen   → beide Karten liegen offen (von selbst weiter)
 *   krieg    → Gleichstand: Beide legen verdeckt nach
 *   umdrehen → die letzte Karte im Stechen umdrehen, nach Hausregel sucht man sie aus
 *   spannung → dasselbe von selbst, wenn die Karte schon ausgesucht ist
 *   beute    → nach einem Stechen zeigt sich, was verdeckt lag
 *   end
 *
 * state.hands[sitz] ist der ganze Stapel, die oberste Karte liegt vorn. Mit Karten auf der Hand sind das die ersten
 * zwei oder drei. Gewonnenes kommt gemischt darunter, sonst könnte sich eine Partie ewig im Kreis drehen.
 * state.neu[karte] heißt: Seit dem Geben hat sie noch niemand offen gesehen.
 */
export default (kit) => {
  const { rank, suit, show, clone } = kit;
  const T = (de, en) => ({ de, en });
  const s = (i) => `{s${i}}`;
  const ORDER = kit.RANKS.join('');
  const LONG = 300;                                           // Obergrenze, wenn gespielt wird, bis jemand alles hat
  const other = (i) => 1 - i;
  const joker = (c) => c[0] === 'X';
  const cardsText = (n) => T(n === 1 ? '1 Karte' : `${n} Karten`, n === 1 ? '1 card' : `${n} cards`);
  const lowest = (state) => (state.regeln.blatt === 32 ? '7' : '2');
  const saviour = (state) => (state.regeln.blatt === 32 ? '7' : '6');
  const has = (state, i) => state.hands[i].length + state.beute[i].length;
  const onTable = (state) => kit.sum(state.tisch, (t) => t.length);
  const small = (state) => T(...({ 2: ['Zwei', 'two'], 7: ['Sieben', 'seven'], 6: ['Sechs', 'six'] })[lowest(state)]);
  const rescue = (state) => T(...({ 7: ['Sieben', 'seven'], 6: ['Sechs', 'six'] })[saviour(state)]);

  /** Vergleicht zwei offene Karten: positiv, wenn a gewinnt, 0 bei Gleichstand. */
  function compare(state, a, b) {
    const { regeln, trumpf } = state; if (joker(a) || joker(b)) return (joker(a) ? 1 : 0) - (joker(b) ? 1 : 0);
    const low = lowest(state); if (regeln.kleinste === 'krieg' && (rank(a) === low || rank(b) === low)) return 0;
    if (trumpf && (suit(a) === trumpf) !== (suit(b) === trumpf)) return suit(a) === trumpf ? 1 : -1;
    const sign = regeln.frieden ? -1 : 1; if (regeln.kleinste === 'ass') { if (rank(a) === low && rank(b) === 'A') return sign; if (rank(a) === 'A' && rank(b) === low) return -sign; }
    const d = ORDER.indexOf(rank(a)) - ORDER.indexOf(rank(b)); if (d) return d * sign;
    return regeln.krieg === 'farbe' ? 'DHSC'.indexOf(suit(a)) - 'DHSC'.indexOf(suit(b)) : 0;
  }
  /** So viele Karten legt im Stechen jeder verdeckt, bevor die entscheidende kommt. */
  const covered = (state) => ({ farbe: 1, mehr: state.tiefe })[state.regeln.krieg] ?? state.regeln.krieg;
  /** Reicht der Stapel nicht, wird der gemischte Beutehaufen zum neuen Stapel. */
  function restock(state, i, need, ctx) {
    if (state.hands[i].length >= need || !state.beute[i].length) return; state.hands[i].push(...kit.shuffle(state.beute[i], ctx.rng)); state.beute[i] = []; ctx.emit({ type: 'sound', name: 'deal' });
  }
  const held = (state, i) => state.hands[i].slice(0, state.regeln.hand);

  /* ---------------------------------------------------------------- */
  /* Ablauf                                                            */
  /* ---------------------------------------------------------------- */
  function ready(state, ctx) {
    state.wahl = [null, null]; for (const i of [0, 1]) restock(state, i, state.regeln.hand, ctx);
    const empty = [0, 1].filter((i) => !state.hands[i].length); if (empty.length) { finish(state, empty.length > 1 ? null : other(empty[0]), 'leer'); return; }
    state.phase = 'bereit'; state.fertig = state.lauf.slice();
  }
  /** Schluss. Was noch auf dem Tisch liegt, bekommt der Sieger. */
  function finish(state, winner, why) {
    if (winner !== null) state.beute[winner].push(...state.tisch.flat().map((x) => x.card)); if (why === 'knapp') { state.beute[winner].push(...state.hands[other(winner)], ...state.beute[other(winner)]); state.hands[other(winner)] = []; state.beute[other(winner)] = []; } state.tisch = [[], []]; state.phase = 'end'; state.grund = why;
  }

  /** Beide sind so weit: Die Karten kommen offen auf den Tisch. */
  function turnUp(state, ctx) {
    state.zaehler++; for (const i of [0, 1]) { const card = state.wahl[i] || state.hands[i][0]; state.hands[i].splice(state.hands[i].indexOf(card), 1); state.tisch[i].push({ card, zu: false }); }
    reveal(state, ctx);
  }
  function reveal(state, ctx) {
    const [a, b] = state.tisch.map((t) => t.at(-1)); state.offen = [a.card, b.card]; for (const x of [a, b]) state.neu[x.card] = false;
    const d = compare(state, a.card, b.card); state.sieger = d > 0 ? 0 : d < 0 ? 1 : null; state.phase = 'zeigen'; ctx.emit({ type: 'flip' });
    if (d === 0) { state.lauf = [false, false]; ctx.emit({ type: 'bonus', seat: 0, sound: state.tiefe ? 'double' : 'fire', text: state.tiefe ? T('Noch einmal!', 'Again!') : T('Gleichstand!', 'A tie!') }); }
  }

  /** Nach dem Vergleich: einsammeln, die verdeckten Karten zeigen oder stechen. */
  function judge(state, ctx) {
    if (state.sieger !== null) { if (state.tisch.some((t) => t.some((x) => x.zu))) loot(state, ctx); else collect(state, ctx); return; }
    state.tiefe++; const n = covered(state); for (const i of [0, 1]) restock(state, i, n + 1, ctx);
    const have = state.hands.map((h) => h.length); const short = [0, 1].filter((i) => have[i] < n + 1); const none = [0, 1].filter((i) => !have[i]);
    if (none.length === 2) { finish(state, null, 'patt'); return; } if (none.length) { finish(state, other(none[0]), 'leer'); return; }
    if (short.length && state.regeln.rest === 'verliert' && have[0] !== have[1]) { finish(state, have[0] > have[1] ? 0 : 1, 'knapp'); return; }
    if (!n) { ready(state, ctx); return; }
    state.phase = 'krieg'; state.fertig = [false, false]; state.wahl = [null, null];
  }
  /** Beide legen nach: erst verdeckte Karten, zuletzt die, auf die es ankommt. Wer weniger hat, legt weniger. */
  function cover(state, ctx) {
    const n = covered(state);
    for (const i of [0, 1]) {
      const pick = state.wahl[i]; if (pick) state.hands[i].splice(state.hands[i].indexOf(pick), 1); const k = Math.min(n, state.hands[i].length - (pick ? 0 : 1));
      const from = pick ? Math.max(0, Math.min(state.regeln.hand - 1, state.hands[i].length - k)) : 0;     // mit Karten auf der Hand kommen die verdeckten vom Stapel
      const cards = [...state.hands[i].splice(from, k), pick || state.hands[i].shift()]; for (const card of cards) state.tisch[i].push({ card, zu: true, frisch: true });
    }
    ctx.emit({ type: 'sound', name: 'meld' }); state.wahl = [null, null]; state.fertig = [false, false]; state.phase = state.regeln.hand > 1 ? 'spannung' : 'umdrehen';
  }
  const fresh = (t) => t.map((x, k) => (x.frisch ? k : -1)).filter((k) => k >= 0);
  function uncover(state, ctx) {
    state.tisch.forEach((t, i) => { const list = fresh(t); const k = list[state.wahl[i] ?? list.length - 1]; t[k].zu = false; const [x] = t.splice(k, 1); t.push(x); for (const y of t) delete y.frisch; });
    state.wahl = [null, null]; reveal(state, ctx);
  }

  /** Nach dem Stechen dürfen alle sehen, was verdeckt lag. Vielleicht dreht das noch einmal alles um. */
  function loot(state, ctx) {
    const loser = other(state.sieger); const hidden = state.tisch.map((t) => t.filter((x) => x.zu)); state.phase = 'beute'; state.verdeckt = hidden.map((l) => l.map((x) => x.card)); for (const l of hidden) for (const x of l) { x.zu = false; state.neu[x.card] = false; }
    state.gerettet = !!state.regeln.retter && hidden[loser].some((x) => rank(x.card) === saviour(state) && !joker(x.card)); if (state.gerettet) { state.sieger = loser; ctx.emit({ type: 'say', seat: loser, sound: 'swap', text: T('Gerettet!', 'Saved!') }); }
    ctx.emit({ type: 'flip' });
  }
  function collect(state, ctx) {
    const w = state.sieger; const cards = state.tisch.flat().map((x) => x.card); const old = state.tiefe;
    state.zuletzt = { winner: w, cards: state.tisch.flatMap((t, i) => t.map((x) => ({ card: x.card, by: i }))) }; const mixed = kit.shuffle(cards, ctx.rng); if (state.regeln.beute === 'haufen') state.beute[w].push(...mixed); else state.hands[w].push(...mixed);
    ctx.emit({ type: 'trick', seat: w, value: cards.length });
    if (old) { state.stechen[w]++; if (old > 1) state.doppelt[w] = true; if (state.verdeckt?.flat().some((c) => rank(c) === 'A' && !joker(c)) || state.offen.some((c) => rank(c) === 'A')) state.ass[w] = true; ctx.emit({ type: 'bonus', seat: w, text: T('Stechen gewonnen!', 'War won!') }); }
    Object.assign(state, { tisch: [[], []], sieger: null, tiefe: 0, offen: null, verdeckt: null, gerettet: false });
    const l = other(w); const k = has(state, l); (state.tief ||= [state.zahl, state.zahl])[l] = Math.min(state.tief[l], k); if (!k) { finish(state, w, 'alle'); return; }
    if (state.zaehler >= state.regeln.schluss && has(state, 0) !== has(state, 1)) { finish(state, null, 'grenze'); return; }
    if (k <= 3 && !state.knapp[l]) { state.knapp[l] = true; ctx.emit({ type: 'say', seat: l, sound: 'last', text: T(`Nur noch ${k}!`, `Only ${k} left!`) }); } else if (k > 5) state.knapp[l] = false;
    ready(state, ctx);
  }

  /* ---------------------------------------------------------------- */
  /* Texte                                                             */
  /* ---------------------------------------------------------------- */
  const short = (c) => (joker(c) ? T('Joker', 'joker') : T(kit.RANK_NAMES[rank(c)].de, kit.RANK_NAMES[rank(c)].en.toLowerCase()));
  function prompt(state, seat) {
    const { phase, sieger, regeln, tiefe } = state; const waits = seat >= 0 && !state.fertig[seat]; const foe = seat < 0 ? 1 : other(seat);
    if (phase === 'end') return T('Runde beendet', 'Round over');
    if (phase === 'bereit') {
      if (!waits) return state.lauf[seat] ? T('Es geht von allein weiter bis zum Stechen', 'It runs by itself until the next war') : T(`Warte auf ${s(foe)}`, `Waiting for ${s(foe)}`);
      if (regeln.hand > 1) return tiefe ? T('Gleichstand! Welche Karte kommt als Nächste?', 'A tie! Which card comes next?') : T('Such dir eine Karte aus', 'Choose a card'); return tiefe ? T('Gleichstand! Die nächste Karte entscheidet', 'A tie! The next card decides') : T('Tipp auf deinen Stapel', 'Tap your pile');
    }
    if (phase === 'zeigen') {
      if (sieger === null) return T('Gleich hoch! Jetzt wird gestochen', 'The same! This means war'); const [w, l] = [state.offen[sieger], state.offen[other(sieger)]].map(short);
      return sieger === seat ? T(`${w.de} schlägt ${l.de}: für dich!`, `The ${w.en} beats the ${l.en}: yours!`) : T(`${w.de} schlägt ${l.de}: für ${s(sieger)}`, `The ${w.en} beats the ${l.en}: ${s(sieger)} wins`);
    }
    const n = covered(state);
    if (phase === 'krieg') return !waits ? T(`Warte auf ${s(foe)}`, `Waiting for ${s(foe)}`) : regeln.hand > 1 ? T('Stechen! Welche Karte soll entscheiden?', 'War! Which card shall decide?') : T(`Stechen! ${n === 1 ? 'Eine Karte' : `${n} Karten`} verdeckt, eine obendrauf`, `War! ${n === 1 ? 'One card' : `${n} cards`} face down, one on top`);
    if (phase === 'umdrehen') return !waits ? T(`Warte auf ${s(foe)}`, `Waiting for ${s(foe)}`) : regeln.aussuchen ? T('Welche deiner Karten soll zählen?', 'Which of your cards shall count?') : T('Dreh die letzte Karte um!', 'Turn over the last card!');
    if (phase === 'spannung') return T(`Es geht um ${onTable(state)} Karten!`, `${onTable(state)} cards are at stake!`);
    if (state.gerettet) { const r = rescue(state); return T(`Die ${r.de} rettet ${sieger === seat ? 'dich' : s(sieger)}!`, `The ${r.en} saves ${sieger === seat ? 'you' : s(sieger)}!`); }
    return sieger === seat ? T(`${onTable(state)} Karten für dich!`, `${onTable(state)} cards for you!`) : T(`${s(sieger)} bekommt ${onTable(state)} Karten`, `${s(sieger)} gets ${onTable(state)} cards`);
  }
  function tip(state, seat) {
    const { phase, regeln, tiefe } = state; if (seat < 0) return null;
    if (phase === 'bereit' && regeln.hand > 1) return state.zaehler < 6 ? T('Schlechte Karten sind auch zu etwas gut: Wirf sie weg, wenn du mit einer hohen Karte rechnest.', 'Bad cards are useful too: throw them away when you expect a high card.') : null;
    if (phase === 'bereit' && !tiefe && state.zaehler < 3) return regeln.frieden ? T('Heute gewinnt die niedrigere Karte beide.', 'Today the lower card wins both.') : T('Die höhere Karte gewinnt beide. Das Ass ist am höchsten.', 'The higher card wins both. Aces are highest.');
    if (phase === 'krieg') return regeln.hand > 1 ? T('Im Stechen geht es um viele Karten. Dafür lohnt sich eine hohe.', 'A war is about many cards. That is worth a high one.') : T('Wer das Stechen gewinnt, bekommt alles, was auf dem Tisch liegt.', 'Whoever wins the war gets everything on the table.');
    if (phase === 'zeigen' && state.sieger !== null && state.offen.some((c) => rank(c) === 'A') && regeln.kleinste === 'ass' && state.offen.some((c) => rank(c) === lowest(state))) return T(`Hausregel: Die ${small(state).de} schlägt das Ass.`, `House rule: the ${small(state).en} beats the ace.`);
    return null;
  }

  /* ---------------------------------------------------------------- */
  function view(state, seat) {
    const { phase, regeln, tisch, sieger, trumpf } = state; const zones = []; const total = state.zahl; const hands = regeln.hand > 1; const me = seat < 0 ? 0 : seat;
    for (const i of [0, 1]) {
      const h = state.hands[i]; const mine = i === seat;
      zones.push({ id: `hand${i}`, kind: 'hand', owner: i, cards: hands ? (mine ? held(state, i).map((c) => show(c, state.wahl[i] === c ? { up: true } : {})) : kit.hide(Math.min(regeln.hand, h.length), `h${i}-`)) : mine ? kit.hide(Math.min(1, h.length), 'mein') : kit.hide(Math.min(6, h.length), `h${i}-`), ...(mine && !hands ? { big: true } : {}) });
    }
    const open = ['zeigen', 'beute'].includes(phase);
    for (const i of [me, other(me)]) {
      const t = tisch[i]; if (!t.length) continue;
      zones.push({ id: `liegt${i}`, kind: 'row', label: s(i), cards: t.map((x, k) => (x.zu ? { id: `?zu${i}-${k}`, face: null, by: i } : show(x.card, { by: i, ...(open && sieger !== null && i !== sieger ? { dim: true } : {}) }))) });
    }
    if (hands) for (const i of [seat]) if (i >= 0 && state.hands[i].length > regeln.hand) zones.push({ id: 'stapel', kind: 'stack', owner: i, label: T('Dein Stapel', 'Your pile'), cards: kit.hide(1, 'stapel'), count: state.hands[i].length - regeln.hand });
    const seats = [0, 1].map((i) => {
      const badges = []; const n = has(state, i); if (i === seat) badges.push({ text: cardsText(n), tone: 'muted' }); if (state.beute[i].length && phase !== 'end') badges.push({ text: T(`davon ${state.beute[i].length} Beute`, `${state.beute[i].length} of them won`), tone: 'muted' });
      if (open && sieger === i) badges.push({ text: T('gewinnt', 'wins'), tone: 'gold' }); else if (open && sieger === null) badges.push({ text: T('gleich', 'tied'), tone: 'red' }); else if (i !== seat && state.fertig[i] && !state.fertig[other(i)] && ['bereit', 'krieg', 'umdrehen'].includes(phase) && hands) badges.push({ text: T('hat gewählt', 'has chosen'), tone: 'blue' });
      return { cards: n, badges };
    });
    const facts = [{ label: T('Aufgedeckt', 'Turned up'), value: T(`${Math.min(state.zaehler, regeln.schluss)} von ${regeln.schluss}`, `${Math.min(state.zaehler, regeln.schluss)} of ${regeln.schluss}`) }]; if (onTable(state) > 2) facts.push({ label: T('Auf dem Tisch', 'On the table'), value: cardsText(onTable(state)) }); if (trumpf) facts.push({ label: T('Trumpf', 'Trumps'), value: kit.SUIT_NAMES[trumpf], icon: trumpf });
    const meters = [me, other(me)].map((i) => ({ label: s(i), value: has(state, i), max: total, seat: i }));
    return { phase, prompt: prompt(state, seat), tip: tip(state, seat), dealer: null, seats, zones, facts, meters, counts: true, ...(state.zuletzt ? { lastTrick: { winner: state.zuletzt.winner, cards: state.zuletzt.cards.map((x) => show(x.card, { by: x.by })) } } : {}) };
  }

  return {
    compare, held, has,

    setup(ctx) {
      const o = ctx.options; const cards = kit.shuffle(kit.buildDeck({ suits: kit.SUITS, ranks: o.blatt === 32 ? ['7', '8', '9', 'T', 'J', 'Q', 'K', 'A'] : kit.RANKS, copies: 1, jokers: o.joker ? 2 : 0 }), ctx.rng); const hands = [[], []];
      cards.forEach((c, i) => hands[(ctx.dealer + 1 + i) % 2].push(c)); ctx.emit({ type: 'deal' });
      const state = {
        hands, beute: [[], []], tisch: [[], []], phase: 'bereit', fertig: [false, false], wahl: [null, null], lauf: [false, false], offen: null, verdeckt: null, sieger: null, gerettet: false, tiefe: 0, zaehler: 0, zuletzt: null, grund: null, zahl: cards.length, trumpf: o.trumpf ? ctx.rng.pick(kit.SUITS) : null,
        neu: Object.fromEntries(cards.map((c) => [c, true])), knapp: [false, false], stechen: [0, 0], doppelt: [false, false], ass: [false, false],
        regeln: { blatt: o.blatt, krieg: o.krieg, kleinste: o.kleinste, frieden: !!o.frieden, retter: !!o.retter && !['farbe', 0].includes(o.krieg), aussuchen: !!o.aussuchen && o.hand === 1 && !['farbe', 0].includes(o.krieg), hand: o.hand, beute: o.beute, rest: o.rest, schluss: o.schluss || LONG, wertung: o.wertung },
      };
      return state;
    },

    turn: (state) => (['bereit', 'krieg', 'umdrehen'].includes(state.phase) ? [0, 1].filter((i) => !state.fertig[i]) : null),

    auto(state) {
      const { phase, fertig, lauf, sieger, tiefe } = state; const quick = lauf[0] || lauf[1];
      if (['bereit', 'krieg', 'umdrehen'].includes(phase)) return fertig[0] && fertig[1] ? { id: { bereit: 'auf', krieg: 'decken', umdrehen: 'um' }[phase], delay: phase === 'bereit' ? 60 : 350 } : null;
      if (phase === 'zeigen') return { id: 'werten', delay: sieger === null ? 1300 : tiefe ? 1500 : quick ? 420 : 800 };
      if (phase === 'spannung') return { id: 'um', delay: 1300 }; if (phase === 'beute') return { id: 'einsammeln', delay: state.gerettet ? 2000 : 1300 }; return null;
    },

    legal(state, seat) {
      const { phase, regeln } = state; if (!['bereit', 'krieg', 'umdrehen'].includes(phase) || !(seat >= 0) || state.fertig[seat]) return [];
      if (phase === 'umdrehen') {
        const list = fresh(state.tisch[seat]); if (regeln.aussuchen) return list.map((k, j) => ({ id: `um:${j}`, card: `?zu${seat}-${k}`, tap: 'one', pace: 1.4 }));
        return [{ id: 'um', card: `?zu${seat}-${list.at(-1)}`, tap: 'one', label: T('Umdrehen', 'Turn over'), tone: 'gold', pace: 0.8 }];
      }
      if (regeln.hand > 1) return held(state, seat).map((c) => ({ id: `karte:${c}`, card: c, pace: phase === 'krieg' ? 1.8 : 1.1 }));
      if (phase === 'krieg') return [{ id: 'stechen', card: '?mein0', tap: 'one', label: T('Stechen!', 'War!'), tone: 'red', pace: 0.6 }];
      return [{ id: 'auf', card: '?mein0', tap: 'one', label: T('Aufdecken', 'Turn up'), tone: 'gold', pace: 0.3 }, { id: 'lauf', label: T('Bis zum Stechen', 'Until a war'), tone: 'muted', quiet: true }];
    },

    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(/:(.*)/s);
      if (seat === null) { if (verb === 'auf') turnUp(state, ctx); else if (verb === 'werten') judge(state, ctx); else if (verb === 'decken') cover(state, ctx); else if (verb === 'um') uncover(state, ctx); else if (verb === 'einsammeln') collect(state, ctx); return; }
      state.fertig[seat] = true; if (verb === 'lauf') state.lauf[seat] = true; else if (verb === 'karte') state.wahl[seat] = arg; else if (verb === 'um' && arg !== undefined) state.wahl[seat] = Number(arg);
    },

    result(state) {
      if (state.phase !== 'end') return null; const n = [0, 1].map((i) => has(state, i)); const { grund, zahl } = state; const w = n[0] === n[1] ? null : n[0] > n[1] ? 0 : 1;
      const title = w === null ? T('Unentschieden', 'A draw') : n[w] === zahl ? T(`${s(w)} hat alle Karten`, `${s(w)} has all the cards`) : T(`Die meisten Karten: ${s(w)}`, `Most cards: ${s(w)}`);
      const winners = w === null ? [0, 1] : [w]; const points = state.regeln.wertung === 'karten' ? n.map((x) => Math.max(0, x - zahl / 2)) : n.map((_, i) => (winners.includes(i) ? 1 : 0)); const order = w === 1 ? [1, 0] : [0, 1];
      const wars = (i) => state.stechen[i]; const notes = [];
      if (grund === 'knapp') notes.push(T(`${s(other(w))} hatte nicht genug Karten für das Stechen und verliert deshalb alles.`, `${s(other(w))} did not have enough cards for the war and therefore loses everything.`)); else if (grund === 'grenze') notes.push(T(`Nach ${state.zaehler} Mal Aufdecken ist Schluss.`, `The round ends after ${state.zaehler} turns.`)); else if (grund === 'patt') notes.push(T('Beide haben im Stechen die letzte Karte gelegt.', 'Both played their last card in the war.'));
      if (state.regeln.wertung === 'karten') notes.push(T('Ein Punkt für jede Karte mehr als am Anfang.', 'One point for every card more than you started with.'));
      const feats = [0, 1].map((i) => [state.ass[i] && 'ass', state.doppelt[i] && 'doppelt', n[i] === zahl && 'alles', state.stechen[i] > 3 && 'vier', w === i && state.tief?.[i] * 3 <= zahl && 'wende'].filter(Boolean));
      return { points, winners, title, lines: order.map((i) => ({ label: s(i), value: T(`${cardsText(n[i]).de}${wars(i) ? `, ${wars(i)} Stechen` : ''}`, `${cardsText(n[i]).en}${wars(i) ? `, ${wars(i)} ${wars(i) === 1 ? 'war' : 'wars'}` : ''}`) })), notes, ...(feats.some((f) => f.length) ? { feats } : {}) };
    },

    view,

    /* Offen gelegen hat eine Karte, wenn state.neu nicht mehr gilt. Dann wissen alle, in welchem Stapel sie steckt, nur nicht wo. */
    determinize(state, seat, rng) {
      const x = clone(state); const own = new Set(x.regeln.hand > 1 && seat >= 0 ? [...held(x, seat), x.wahl[seat]] : []); const spots = []; const known = [[], []]; const mix = (list) => kit.shuffle(list.map(({ l, k, f }) => (f ? l[k][f] : l[k])), rng).forEach((c, j) => { const { l, k, f } = list[j]; if (f) l[k][f] = c; else l[k] = c; });
      const picks = x.wahl.map((c, i) => (typeof c === 'string' && i !== seat ? x.hands[i].indexOf(c) : -1));
      for (const i of [0, 1]) { for (const l of [x.hands[i], x.beute[i]]) l.forEach((c, k) => { if (own.has(c)) return; if (x.neu[c]) spots.push({ l, k }); else if (l === x.hands[i]) known[i].push({ l, k }); }); x.tisch[i].forEach((t, k) => { if (t.zu && !own.has(t.card)) { if (x.neu[t.card]) spots.push({ l: x.tisch[i], k, f: 'card' }); else known[i].push({ l: x.tisch[i], k, f: 'card' }); } }); }
      mix(spots); known.forEach(mix); x.wahl = x.wahl.map((c, i) => (picks[i] >= 0 ? x.hands[i][picks[i]] : i === seat || typeof c !== 'number' ? c : 0));
      return x;
    },

    explain(state, seat, id) {
      if (id.startsWith('karte:')) { const c = id.slice(6); const all = held(state, seat); const best = all.every((d) => compare(state, c, d) >= 0); if (state.phase === 'krieg') return best ? T('im Stechen zählt jede Karte auf dem Tisch', 'a war is about every card on the table') : null; return best ? T('damit gewinnst du wahrscheinlich', 'that will probably win') : T('die brauchst du später am wenigsten', 'you need this one least later on'); }
      if (id.startsWith('um')) return T('jetzt wird es spannend', 'now it gets exciting'); if (id === 'stechen') return T('es geht um alles, was auf dem Tisch liegt', 'everything on the table is at stake'); return T('mehr gibt es nicht zu tun', 'there is nothing else to do');
    },
  };
};
