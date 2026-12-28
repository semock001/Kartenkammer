/*
 * Schwarzer Peter. Lizenz: AGPL-3.0-only.
 *
 * Ablauf (state.phase):
 *   start    → alle legen ab, was schon zusammenpasst (von selbst)
 *   wen      → nur mit der Hausregel „bei wem man will“: state.turn sucht sich jemanden aus
 *   halten   → state.opfer darf mischen oder eine Karte herausgucken lassen
 *   zieht    → state.turn zieht bei state.opfer eine verdeckte Karte
 *   spannung → nur noch wenige Karten: Die gezogene bleibt einen Moment verdeckt
 *   gezogen  → die beiden sehen, welche Karte es ist
 *   paar     → sie hat gepasst, das Paar liegt kurz offen in der Mitte
 *   end
 *
 * Die Reihenfolge der Handkarten zählt: Eine neue Karte steckt ganz rechts, das haben alle gesehen
 * (state.neu[sitz]). Wer mischt, verwischt die Spur.
 *
 * Was ein Sitz weiß:
 *   state.kennt[sitz][platz]  Bitmaske: Wer weiß genau, welche Karte an diesem Platz steckt?
 *   state.dabei[sitz][platz]  Bitmaske: Wer weiß, dass diese Karte irgendwo in diesem Blatt steckt?
 *   state.ahnung[zuschauer]   { hand: [[…]], stapel } Wahrscheinlichkeit je Platz, dass dort der Schwarze Peter ist,
 *                             aus allem, was dieser Sitz gesehen hat. Für die KI, den Tipp und den Merkzettel.
 */
export default (kit) => {
  const { rank, suit, show, clone } = kit;
  const RANKS = { 24: ['9', 'T', 'J', 'Q', 'K', 'A'], 32: ['7', '8', '9', 'T', 'J', 'Q', 'K', 'A'], 52: kit.RANKS };
  /** Welche Karte fehlt und wer deshalb allein bleibt. */
  const PETER = {
    pik: { weg: 'CJ.0', allein: ['SJ.0'], name: ['der Schwarze Peter', 'Black Peter'], den: ['den Schwarzen Peter', 'Black Peter'], kurz: ['Peter', 'Peter'] },
    dame: { weg: 'CQ.0', allein: ['SQ.0'], name: ['der Schwarze Peter', 'the Old Maid'], den: ['den Schwarzen Peter', 'the Old Maid'], kurz: ['Peter', 'Maid'] },
    hansl: { weg: 'DQ.0', allein: ['HQ.0'], name: ['der Schinderhansl', 'the Schinderhansl'], den: ['den Schinderhansl', 'the Schinderhansl'], kurz: ['Hansl', 'Hansl'] },
    joker: { joker: 1, allein: ['X1.0'], name: ['der Schwarze Peter', 'Black Peter'], den: ['den Schwarzen Peter', 'Black Peter'], kurz: ['Peter', 'Peter'] },
    zwei: { joker: 2, allein: ['X1.0', 'X2.0'], name: ['ein Schwarzer Peter', 'a Black Peter'], den: ['einen Schwarzen Peter', 'a Black Peter'], kurz: ['Peter', 'Peter'] },
    geheim: { allein: [], name: ['der Schwarze Peter', 'Black Peter'], den: ['den Schwarzen Peter', 'Black Peter'], kurz: ['Peter', 'Peter'] },
  };
  const LIMIT = 160;            // Notbremse: So oft wird in einer Runde höchstens gezogen
  const GENUG = 5;              // so oft darf man vor einem Zug mischen oder umstecken, dann wird hingehalten
  const FINALE = 5;             // ab so wenigen Karten wird es spannend
  const LOCK = [{ de: 'Nimm doch die!', en: 'Take this one!' }, { de: 'Die ist gut!', en: 'This one is good!' }, { de: 'Trau dich!', en: 'Go on, dare!' }, { de: 'Na, die hier?', en: 'How about this?' }];

  /* ---------------------------------------------------------------- */
  /* Kleine Helfer                                                     */
  /* ---------------------------------------------------------------- */
  const s = (i) => `{s${i}}`;
  const bit = (i) => 1 << i;
  const T = (de, en) => ({ de, en });
  const size = (state) => state.hands.length;
  const red = (c) => 'HD'.includes(suit(c));
  const alone = (state) => PETER[state.art].allein;
  const isPeter = (state, c) => alone(state).includes(c);
  const howMany = (state) => alone(state).length || 1;
  const nameOf = (state, form = 'name') => { const [de, en] = PETER[state.art][form]; return { de, en }; };
  const cap = (t) => t[0].toUpperCase() + t.slice(1);
  /** Passen zwei Karten zusammen? Der Schwarze Peter passt zu nichts. */
  const match = (state, a, b) => a !== b && !isPeter(state, a) && !isPeter(state, b) && a[0] !== 'X' && b[0] !== 'X' && rank(a) === rank(b) && (!state.regeln.farbe || red(a) === red(b));
  const partner = (state, hand, card) => hand.findIndex((c) => match(state, c, card));
  const active = (state) => state.hands.map((_, i) => i).filter((i) => state.hands[i].length);
  const step = (state, from, d) => { const n = size(state); for (let k = 1; k <= n; k++) { const i = (from + d * k + n * k) % n; if (state.hands[i].length) return i; } return from; };
  const left = (state) => kit.sum(state.hands, (h) => h.length) + state.stock.length + (state.karte ? 1 : 0);
  const finale = (state) => left(state) <= FINALE;
  const pairsText = (k) => T(k === 1 ? '1 Paar' : `${k} Paare`, k === 1 ? '1 pair' : `${k} pairs`);

  /* ---------------------------------------------------------------- */
  /* Ahnungen: Wo könnte der Schwarze Peter stecken?                   */
  /* ---------------------------------------------------------------- */
  const short = (x) => Math.round(x * 1e4) / 1e4;
  /** Alles zusammen ergibt die Zahl der Schwarzen Peter. Sicheres (0 und 1) bleibt, der Rest wird angepasst. */
  function balance(state, v) {
    const a = state.ahnung[v]; const rows = [...a.hand, [a.stapel]]; let sure = 0; let open = 0; const sicher = (x) => x > 1 - 1e-9;
    for (const row of rows) for (const x of row) if (row !== rows.at(-1) && sicher(x)) sure++; else open += x;
    const want = Math.max(0, howMany(state) - sure); const f = open > 1e-9 ? want / open : 0;
    a.hand = a.hand.map((row) => row.map((x) => (sicher(x) ? 1 : short(Math.min(1, x * f))))); a.stapel = short(a.stapel * f);
  }
  const secret = (state) => state.art === 'geheim';
  /** Zu Beginn weiß jeder nur, was er selbst auf der Hand hat. */
  function guessAll(state) {
    state.ahnung = state.hands.map((_, v) => ({ hand: state.hands.map((h, i) => h.map((c) => (i !== v || secret(state) ? 1 : isPeter(state, c) ? 1 : 0))), stapel: state.stock.length }));
    state.ahnung.forEach((a, v) => {
      const own = secret(state) ? 0 : kit.sum(a.hand[v]); const rest = kit.sum(a.hand, (h) => h.length) - (secret(state) ? 0 : a.hand[v].length) + state.stock.length; const each = rest ? (howMany(state) - own) / rest : 0;
      a.hand = a.hand.map((h, i) => (i === v && !secret(state) ? h : h.map(() => each))); a.stapel = each * state.stock.length;
    });
  }
  /** seat bekommt eine Karte vom Stapel an das Ende der Hand. */
  function takeStock(state, seat) {
    const card = state.stock.pop(); const n = state.stock.length + 1; state.hands[seat].push(card); state.kennt[seat].push(bit(seat)); state.dabei[seat].push(bit(seat));
    state.ahnung?.forEach((a, v) => { const share = a.stapel / n; a.stapel -= share; a.hand[seat].push(v === seat && !secret(state) ? (isPeter(state, card) ? 1 : 0) : share); balance(state, v); });
  }
  const dropAt = (state, seat, k) => { state.hands[seat].splice(k, 1); state.kennt[seat].splice(k, 1); state.dabei[seat].splice(k, 1); state.ahnung?.forEach((a) => a.hand[seat].splice(k, 1)); const x = state.neu[seat]; if (x !== null) state.neu[seat] = x === k ? null : x > k ? x - 1 : x; };

  /* ---------------------------------------------------------------- */
  /* Ablauf                                                            */
  /* ---------------------------------------------------------------- */
  /** Legt alle Paare aus der Hand ab. Liefert ihre Zahl. */
  function layAll(state, seat) {
    let n = 0; const hand = state.hands[seat];
    for (let i = 0; i < hand.length; i++) { const j = partner(state, hand, hand[i]); if (j < 0) continue; state.haufen.push(hand[i], hand[j]); dropAt(state, seat, Math.max(i, j)); dropAt(state, seat, Math.min(i, j)); n++; i = -1; }
    state.paare[seat] += n; return n;
  }
  /** Mit Nachziehstapel: auf vier Karten auffüllen, dabei fallen neue Paare gleich weg. */
  function refill(state, seat) {
    let n = 0; while (state.stock.length && state.hands[seat].length < 4) { takeStock(state, seat); n++; layAll(state, seat); }
    if (n) state.neu[seat] = null; return n;
  }
  /** Wer keine Karten mehr hat, ist in Sicherheit. */
  function checkSafe(state, seats, ctx) {
    for (const i of seats) if (!state.hands[i].length && !state.stock.length && !state.fertig.includes(i)) { state.fertig.push(i); ctx.emit({ type: 'say', seat: i, sound: 'done', text: T('Geschafft!', 'I am safe!') }); ctx.emit({ type: 'bonus', seat: i, text: T('In Sicherheit!', 'Safe!') }); }
  }
  const done = (state) => left(state) <= howMany(state) || active(state).length < 2 || (state.regeln.ende === 'erster' && state.fertig.length > 0) || state.zuege >= LIMIT;

  /** Als Nächstes zieht from, oder wer danach noch Karten hat. */
  function next(state, from, ctx) {
    state.karte = null; state.quelle = null; state.paar = null; state.hoch = null; state.gemischt = false; state.griff = 0;
    if (done(state)) { state.phase = 'end'; state.turn = null; state.opfer = null; return; }
    state.turn = state.hands[from].length ? from : step(state, from, 1); const { richtung } = state.regeln;
    if (finale(state) && !state.finale) { state.finale = true; ctx.emit({ type: 'bonus', seat: state.turn, sound: 'double', text: T('Jetzt wird es spannend!', 'This is getting tense!') }); }
    if (richtung === 'frei' && active(state).length > 2) { state.phase = 'wen'; state.opfer = null; return; }
    hold(state, step(state, state.turn, richtung === 'links' ? 1 : -1));
  }
  function hold(state, from) { state.opfer = from; state.phase = state.regeln.umstecken && state.hands[from].length > 1 ? 'halten' : 'zieht'; }

  /** seat mischt seine Hand: Wer wusste, wo eine Karte steckt, weiß jetzt nur noch, dass sie da ist. */
  function mix(state, seat, rng) {
    const n = state.hands[seat].length; const order = kit.shuffle(Array.from({ length: n }, (_, i) => i), rng); const pick = (list) => order.map((i) => list[i]);
    state.hands[seat] = pick(state.hands[seat]); state.dabei[seat] = pick(state.dabei[seat].map((m, i) => m | state.kennt[seat][i])); state.kennt[seat] = state.hands[seat].map(() => bit(seat)); state.neu[seat] = null; state.gemischt = true;
    state.ahnung.forEach((a, v) => { const mean = short(kit.sum(a.hand[seat]) / n); a.hand[seat] = v === seat ? pick(a.hand[seat]) : a.hand[seat].map(() => mean); });
  }

  function drawCard(state, k, ctx) {
    const from = state.opfer; const seat = state.turn; const n = state.hands[from].length; const card = state.hands[from][k]; const up = state.hoch === card;
    const habit = state.griffe[seat]; if (state.hoch) { habit.angebot++; if (up) habit.hoch++; } habit.orte = [...habit.orte, n > 1 ? +(k / (n - 1)).toFixed(2) : 0.5].slice(-8);
    if (isPeter(state, card)) { state.los[from]++; if (up) state.gelockt[from] = true; }
    state.quelle = { from, k, n, neu: state.neu[from], kennt: state.kennt[from][k], dabei: state.dabei[from][k], ahnung: state.ahnung.map((a) => a.hand[from][k]) };
    const rest = left(state); dropAt(state, from, k); state.karte = card; state.zuege++; state.phase = rest <= FINALE ? 'spannung' : 'gezogen';
    ctx.emit({ type: 'sound', name: 'take' });
  }

  /** Die gezogene Karte passt oder kommt ganz rechts in die Hand. */
  function settle(state, ctx) {
    const seat = state.turn; const { from, n, kennt, dabei, ahnung } = state.quelle; const card = state.karte; const hand = state.hands[seat]; const j = partner(state, hand, card); const sees = bit(seat) | bit(from);
    if (j >= 0) {
      state.paar = { seat, cards: [card, hand[j]] }; dropAt(state, seat, j); state.karte = null; state.phase = 'paar'; state.ahnung.forEach((_, v) => balance(state, v));
      ctx.emit({ type: 'say', seat, sound: 'pair', text: T('Ein Paar!', 'A pair!') }); return;
    }
    // Ohne Paar: Wer zugesehen hat, wird misstrauisch. Fast jede andere Karte hätte irgendwann gepasst.
    const others = Math.max(1, left(state) - 1 - (n - 1)); const chance = Math.max(0.02, 1 - hand.length / others);
    hand.push(card); state.kennt[seat].push(kennt | sees); state.dabei[seat].push(dabei | sees); state.neu[seat] = hand.length - 1; state.karte = null;
    state.dabei[from] = state.dabei[from].map((m, i) => (state.kennt[from][i] | (m & sees)));      // die Unbeteiligten wissen jetzt nicht mehr, ob ihre Karte noch da ist
    state.ahnung.forEach((a, v) => {
      if (!secret(state) && (v === seat || v === from)) a.hand[seat].push(isPeter(state, card) ? 1 : 0); else { const p = ahnung[v]; a.hand[seat].push(p > 1 - 1e-9 ? 1 : Math.min(0.999, p / chance)); }
      balance(state, v);
    });
    after(state, false, ctx);
  }
  function after(state, paired, ctx) {
    const seat = state.turn; const { from } = state.quelle; const got = refill(state, seat) + (state.hands[from].length ? 0 : refill(state, from)); if (got) ctx.emit({ type: 'sound', name: 'draw' });
    checkSafe(state, [from, seat], ctx); next(state, paired && state.regeln.nochmal && state.hands[seat].length ? seat : (seat + 1) % size(state), ctx);
  }

  /* ---------------------------------------------------------------- */
  /* Texte                                                             */
  /* ---------------------------------------------------------------- */
  const card = (c) => kit.cardName(c);
  /** Bei wem steckt der Schwarze Peter ganz sicher? Sitz oder null. */
  function whereSure(state, seat) {
    if (seat < 0 || secret(state) || howMany(state) > 1 || !state.ahnung?.[seat]) return null; const a = state.ahnung[seat]; if (a.stapel > 1e-9) return null;
    const has = a.hand.map((h, i) => (kit.sum(h) > 1e-9 ? i : -1)).filter((i) => i >= 0); return has.length === 1 ? has[0] : null;
  }

  function prompt(state, seat) {
    const { phase, turn, opfer, karte } = state; const me = turn === seat; const mine = opfer === seat;
    if (phase === 'end') return T('Runde beendet', 'Round over');
    if (phase === 'start') return T('Alle legen ihre Paare ab', 'Everyone lays down their pairs');
    if (phase === 'wen') return me ? T('Bei wem willst du ziehen?', 'Who do you want to draw from?') : T(`${s(turn)} überlegt, bei wem es sich lohnt`, `${s(turn)} is choosing whom to draw from`);
    if (phase === 'halten') return mine ? T(`${s(turn)} zieht gleich bei dir. Mischst du noch?`, `${s(turn)} is about to draw from you. Shuffle first?`) : T(`${s(opfer)} hält ${me ? 'dir' : s(turn)} die Karten hin`, `${s(opfer)} holds out the cards to ${me ? 'you' : s(turn)}`);
    if (phase === 'zieht') return me ? T(`Zieh eine Karte von ${s(opfer)}`, `Draw a card from ${s(opfer)}`) : mine ? T(`${s(turn)} zieht eine Karte von dir`, `${s(turn)} draws a card from you`) : T(`${s(turn)} zieht eine Karte von ${s(opfer)}`, `${s(turn)} draws a card from ${s(opfer)}`);
    if (phase === 'spannung') return me ? T('Welche Karte ist es?', 'Which card is it?') : T(`Welche Karte hat ${s(turn)} erwischt?`, `Which card did ${s(turn)} get?`);
    if (phase === 'paar') { const [a] = state.paar.cards; const r = kit.RANK_NAMES[rank(a)]; return me ? T(`Ein Paar! Weg damit (${r.de})`, `A pair! Off they go (${r.en})`) : T(`${s(turn)} legt ein Paar ab`, `${s(turn)} lays down a pair`); }
    const c = card(karte); const peter = isPeter(state, karte); const p = nameOf(state); const den = nameOf(state, 'den');
    if (me) return peter ? T(`Oje, ${p.de}!`, `Oh no, ${p.en}!`) : partner(state, state.hands[seat], karte) >= 0 ? T(`${c.de}: Die passt!`, `${c.en}: it fits!`) : T(`${c.de}: Die passt noch nicht`, `${c.en}: no match yet`);
    if (mine) return peter ? T(`Juhu, ${s(turn)} hat ${den.de}!`, `Hooray, ${s(turn)} got ${den.en}!`) : T(`${s(turn)} bekommt ${c.de}`, `${s(turn)} gets the ${c.en}`);
    return T(`${s(turn)} schaut sich die Karte an`, `${s(turn)} looks at the card`);
  }

  function tip(state, seat) {
    const { phase, turn, opfer, regeln } = state; const den = nameOf(state, 'den'); const own = seat >= 0 && state.hands[seat].some((c) => isPeter(state, c));
    if (phase === 'start') return regeln.farbe ? T('Ein Paar sind zwei gleiche Werte in Rot oder zwei in Schwarz.', 'A pair is two cards of the same rank, both red or both black.') : T('Ein Paar sind zwei Karten mit demselben Wert.', 'A pair is two cards of the same rank.');
    if (phase === 'wen' && turn === seat) return T('Wer eben gezogen und nichts abgelegt hat, hat vielleicht etwas Faules auf der Hand.', 'Someone who drew and laid nothing down may be holding something nasty.');
    if (phase === 'halten' && opfer === seat) {
      if (own && !regeln.umgekehrt) return T(`Du hast ${den.de}. Misch gut. Tipp eine Karte an, dann guckt sie heraus.`, `You hold ${den.en}. Shuffle well. Tap a card to make it stick out.`);
      return state.neu[seat] !== null ? T('Deine neue Karte steckt ganz rechts, das haben alle gesehen. Mischen hilft.', 'Your new card is on the far right and everyone saw that. Shuffling helps.') : T('Tipp eine Karte an, dann guckt sie heraus. Vielleicht fällt jemand darauf herein.', 'Tap a card to make it stick out. Maybe somebody falls for it.');
    }
    if (phase !== 'zieht' || turn !== seat) return null;
    if (state.neu[opfer] !== null && state.hands[opfer].length > 1) return T('„Neu“ heißt: Die Karte kam eben dazu und passte nicht. Vielleicht mit gutem Grund.', '“New” means: this card just arrived and did not fit. Maybe for a reason.');
    if (state.hoch) return T('Eine Karte guckt heraus. Ist das ein Trick?', 'One card is sticking out. Is it a trick?');
    return regeln.umgekehrt ? T(`Heute willst du ${den.de} haben.`, `Today you want ${den.en}.`) : T('Tipp eine der verdeckten Karten an. Passt sie zu deinen, verschwindet das Paar.', 'Tap one of the hidden cards. If it matches one of yours, the pair is gone.');
  }

  /* ---------------------------------------------------------------- */
  /* Ansicht                                                           */
  /* ---------------------------------------------------------------- */
  function view(state, seat) {
    const { phase, turn, opfer, karte, quelle, paar, regeln, fertig } = state; const n = size(state); const drawing = ['zieht', 'spannung', 'gezogen'].includes(phase) && turn === seat; const zones = [];
    const back = (i, k) => ({ id: `?h${i}-${k}`, face: null });
    const open = ['zieht', 'spannung', 'gezogen'].includes(phase);      // Hält das Opfer die Karten gerade hin?
    state.hands.forEach((h, i) => {
      if (i === seat) {
        const sets = new Map(); if (phase === 'start') for (const c of h) { if (sets.has(c)) continue; const j = h.find((x) => x !== c && !sets.has(x) && match(state, c, x)); if (j) { const id = sets.size / 2 % 4 + 1; sets.set(c, id); sets.set(j, id); } }
        zones.push({ id: `hand${i}`, kind: 'hand', owner: i, cards: h.map((c) => show(c, { ...(sets.has(c) ? { set: sets.get(c) } : {}), ...(isPeter(state, c) ? { mark: nameOf(state, 'kurz') } : {}), ...(open && opfer === i && state.hoch === c ? { up: true } : {}) })) });
      } else {
        // Wer selbst zieht, bekommt die Karten groß in die Mitte gehalten
        const held = drawing && i === opfer; zones.push({ id: `hand${i}`, kind: 'hand', owner: i, cards: held ? [] : h.map((c, k) => ({ ...back(i, k), ...(open && opfer === i && state.hoch === c ? { up: true } : {}) })) });
      }
    });
    if (drawing) {
      const cards = state.hands[opfer].map((c, k) => { const at = quelle && k >= quelle.k ? k + 1 : k; return { ...back(opfer, at), slot: at, ...(state.hoch === c ? { up: true } : {}), ...((quelle ? quelle.neu : state.neu[opfer]) === at ? { mark: T('neu', 'new') } : {}), ...(quelle ? { dim: true } : {}) }; });
      if (quelle) cards.push(phase === 'spannung' ? { ...back(opfer, quelle.k), slot: quelle.k, up: true } : show(karte, { slot: quelle.k, by: opfer, ...(isPeter(state, karte) ? { mark: nameOf(state, 'kurz') } : {}) }));
      zones.push({ id: 'karten', kind: 'grid', slots: quelle ? quelle.n : state.hands[opfer].length, lift: true, label: T(`Karten von ${s(opfer)}`, `Cards of ${s(opfer)}`), cards: cards.sort((a, b) => a.slot - b.slot) });
    } else {
      if (karte) { const sees = seat === opfer && phase === 'gezogen'; zones.push({ id: 'gezogen', kind: 'row', label: T(`Für ${s(turn)}`, `For ${s(turn)}`), cards: [sees ? show(karte, { by: opfer }) : { id: '?zug', face: null, by: opfer }] }); }
      if (paar) zones.push({ id: 'paar', kind: 'row', label: paar.seat === seat ? T('Dein Paar', 'Your pair') : T(`Paar von ${s(paar.seat)}`, `Pair of ${s(paar.seat)}`), cards: paar.cards.map((c) => show(c, { by: paar.seat })) });
      if (state.haufen.length) zones.push({ id: 'ablage', kind: 'stack', label: T('Abgelegt', 'Laid down'), cards: state.haufen.slice(-2).map((c) => show(c)), count: state.haufen.length });
      if (state.stock.length) zones.push({ id: 'stapel', kind: 'stack', label: T('Stapel', 'Stock'), cards: kit.hide(Math.min(3, state.stock.length), 'stapel'), count: state.stock.length });
    }
    const seats = state.hands.map((h, i) => {
      const badges = []; const place = fertig.indexOf(i); if (place >= 0) badges.push({ text: n > 2 ? T(`${place + 1}. sicher`, `safe (${place + 1})`) : T('in Sicherheit', 'safe'), tone: 'green' }); else if (phase === 'halten' && opfer === i && i !== seat) badges.push({ text: T('hält hin', 'holds out'), tone: 'blue' });
      if (state.paare[i] && (place < 0 || regeln.wertung === 'paare')) badges.push({ text: pairsText(state.paare[i]), tone: 'muted' }); return { cards: h.length, badges };
    });
    const facts = [{ label: T('Noch im Spiel', 'Still in play'), value: T(`${left(state)} Karten`, `${left(state)} cards`) }]; const at = phase === 'start' ? null : whereSure(state, seat);
    if (at !== null) facts.push({ label: T(cap(PETER[state.art].name[0]), cap(PETER[state.art].name[1])), seat: at, assist: true });
    const safe = seat >= 0 && !state.hands[seat].length && fertig.includes(seat) && phase !== 'end'; const wait = n > 3 && seat >= 0 && !['start', 'end'].includes(phase) && seat !== turn && seat !== opfer;
    return { phase, prompt: prompt(state, seat), tip: tip(state, seat), seats, zones, facts, counts: true, ...(safe ? { idle: true } : wait ? { idle: 'turn' } : {}) };
  }

  /* ---------------------------------------------------------------- */
  /* Ergebnis                                                          */
  /* ---------------------------------------------------------------- */
  /** Karten, die am Ende keinen Partner haben. Ist die fehlende Karte geheim, sieht man es erst jetzt. */
  function loners(state) {
    if (!secret(state)) return alone(state); const all = state.hands.flat(); const same = all.filter((c) => rank(c) === rank(state.weg)); return [same.find((c) => red(c) === red(state.weg)) || same[0]].filter(Boolean);
  }
  function result(state) {
    if (state.phase !== 'end') return null; const n = size(state); const { umgekehrt, wertung, ende } = state.regeln; const lone = loners(state); const seats = Array.from({ length: n }, (_, i) => i);
    const has = seats.map((i) => state.hands[i].filter((c) => lone.includes(c)).length); const holders = seats.filter((i) => has[i]); const early = ende === 'erster' && state.fertig.length > 0;
    // Je kleiner die Zahl, desto besser: erst wer fertig ist, dann wer wenige Karten hat, zuletzt der Schwarze Peter
    const worth = seats.map((i) => (has[i] ? (umgekehrt ? -1 : 1000) : state.fertig.includes(i) ? state.fertig.indexOf(i) : 100 + state.hands[i].length));
    const winners = umgekehrt ? holders : early ? state.fertig.slice(0, 1) : seats.filter((i) => !has[i]); const middle = early && !umgekehrt ? seats.filter((i) => !has[i] && !winners.includes(i)) : [];
    const points = wertung === 'platz' ? worth.map((x) => worth.filter((y) => y > x).length) : wertung === 'paare' ? seats.map((i) => state.paare[i] + (umgekehrt ? 5 : -5) * has[i]) : seats.map((i) => (umgekehrt ? (has[i] ? 1 : 0) : has[i] ? 0 : early && winners.includes(i) ? 2 : 1));
    const names = (list, word) => (list.length < 2 ? list.map(s).join('') : `${list.slice(0, -1).map(s).join(', ')} ${word} ${s(list.at(-1))}`); const den = nameOf(state, 'den'); const many = holders.length > 1;
    const title = holders.length ? T(`${names(holders, 'und')} ${many ? 'haben' : 'hat'} ${den.de}`, `${names(holders, 'and')} ${many ? 'have' : 'has'} ${den.en}`) : T('Die Runde ist vorbei', 'The round is over');
    const status = (i) => (has[i] ? (has[i] > 1 ? T('beide Schwarzen Peter', 'both Black Peters') : T(`${PETER[state.art].kurz[0]}!`, `${PETER[state.art].kurz[1]}!`)) : state.fertig.includes(i) ? (n > 2 ? T(`${state.fertig.indexOf(i) + 1}. in Sicherheit`, `safe, no. ${state.fertig.indexOf(i) + 1}`) : T('in Sicherheit', 'safe')) : T(`noch ${state.hands[i].length} Karten`, `${state.hands[i].length} cards left`));
    const order = seats.slice().sort((a, b) => worth[a] - worth[b]); const notes = [];
    if (secret(state) && lone[0]) notes.push(T(`Es fehlte ${card(state.weg).de}. Deshalb blieb ${card(lone[0]).de} allein.`, `The ${card(state.weg).en} was missing, so the ${card(lone[0]).en} was left alone.`));
    if (wertung === 'platz') notes.push(T('Du bekommst einen Punkt für jeden, der schlechter dran ist als du.', 'You score one point for everyone who did worse than you.')); else if (wertung === 'paare') notes.push(umgekehrt ? T('Jedes Paar bringt einen Punkt, der Schwarze Peter fünf dazu.', 'Every pair scores one point, Black Peter adds five.') : T('Jedes Paar bringt einen Punkt, der Schwarze Peter kostet fünf.', 'Every pair scores one point, Black Peter costs five.')); else notes.push(umgekehrt ? T('Heute bekommt den Punkt, wer übrig bleibt.', 'Today the one who is left over gets the point.') : early ? T('Zwei Punkte für den Ersten, einen für alle ohne den Schwarzen Peter.', 'Two points for the first, one for everyone without Black Peter.') : T('Wer in Sicherheit ist, bekommt einen Punkt.', 'Everyone who is safe gets one point.'));
    if (state.zuege >= LIMIT) notes.push(T(`Nach ${LIMIT} Zügen ist Schluss.`, `The round ends after ${LIMIT} draws.`));
    const feats = seats.map((i) => [state.fertig[0] === i && !umgekehrt && 'flink', state.gelockt[i] && 'lockvogel', state.los[i] >= 3 && 'heiss', state.los[i] > 1 && !has[i] && !umgekehrt && 'los', n > 2 && !umgekehrt && state.fertig.length === n - 1 && state.fertig.at(-1) === i && 'nerven'].filter(Boolean));
    return { points, winners, ...(middle.length ? { aside: middle } : {}), title, lines: order.map((i) => { const t = status(i); const k = wertung === 'paare' ? pairsText(state.paare[i]) : null; return { label: s(i), value: k ? T(`${k.de}, ${t.de}`, `${k.en}, ${t.en}`) : t }; }), notes, ...(feats.some((f) => f.length) ? { feats } : {}), carry: { griffe: state.griffe } };
  }

  /* ---------------------------------------------------------------- */
  return {
    PETER, isPeter, match, whereSure,

    /* 1. Eine Karte fehlt, der Rest wird verteilt. */
    setup(ctx) {
      const o = ctx.options; const n = ctx.players; const p = PETER[o.peter]; const all = kit.buildDeck({ suits: kit.SUITS, ranks: RANKS[o.blatt], copies: 1, jokers: p.joker || 0 });
      const weg = o.peter === 'geheim' ? ctx.rng.pick(all) : p.weg || null; const cards = kit.shuffle(all.filter((c) => c !== weg), ctx.rng); const each = o.stapel ? 4 * n : cards.length; const hands = Array.from({ length: n }, () => []);
      cards.slice(0, each).forEach((c, i) => hands[(ctx.dealer + 1 + i) % n].push(c)); ctx.emit({ type: 'deal' });
      return {
        art: o.peter, weg, hands, stock: cards.slice(each), haufen: [], phase: 'start', turn: null, opfer: null, karte: null, quelle: null, paar: null, hoch: null, gemischt: false, griff: 0, finale: false,
        regeln: { farbe: o.paare === 'farbe', richtung: o.richtung, anfang: o.anfang, nochmal: !!o.nochmal, umstecken: !!o.umstecken, ende: o.ende, umgekehrt: !!o.umgekehrt, wertung: o.wertung, stapel: !!o.stapel }, geber: ctx.dealer,
        paare: Array(n).fill(0), fertig: [], zuege: 0, neu: Array(n).fill(null), kennt: hands.map((h, i) => h.map(() => bit(i))), dabei: hands.map((h, i) => h.map(() => bit(i))), ahnung: null, los: Array(n).fill(0), gelockt: Array(n).fill(false),
        griffe: ctx.carry?.griffe?.length === n ? clone(ctx.carry.griffe) : Array.from({ length: n }, () => ({ angebot: 0, hoch: 0, orte: [] })),
      };
    },

    turn: (state) => (state.phase === 'halten' ? state.opfer : ['wen', 'zieht'].includes(state.phase) ? state.turn : null),

    /* 2. Was von selbst geht. */
    auto(state) {
      const wait = { start: ['ablegen', 2600], spannung: ['umdrehen', 1200], gezogen: ['einordnen', 1300], paar: ['weglegen', 1100] }[state.phase]; return wait ? { id: wait[0], delay: wait[1] } : null;
    },

    legal(state, seat) {
      const { phase, turn, opfer, hoch } = state;
      if (phase === 'wen' && seat === turn) return active(state).filter((i) => i !== seat).map((i) => ({ id: `wen:${i}`, label: s(i), tone: 'blue' }));
      if (phase === 'halten' && seat === opfer) return [...(state.griff < GENUG ? [...state.hands[seat].map((c) => ({ id: `hoch:${c}`, card: c, selected: hoch === c, pace: 0.4 })), { id: 'mischen', label: T('Mischen', 'Shuffle'), tone: 'blue', pace: 0.4 }] : []), { id: 'hinhalten', label: T('Hinhalten', 'Hold out'), tone: 'gold', pace: 0.6 }];
      if (phase === 'zieht' && seat === turn) return state.hands[opfer].map((_, k) => ({ id: `zieh:${k}`, card: `?h${opfer}-${k}`, title: T(`Karte ${k + 1} von links`, `Card ${k + 1} from the left`), tap: 'one', pace: finale(state) ? 1.9 : 1.2 }));
      return [];
    },

    apply(state, seat, actionId, ctx) {
      const [verb, arg] = actionId.split(/:(.*)/s);
      if (verb === 'ablegen') {
        state.hands.forEach((_, i) => { const k = layAll(state, i); if (k) ctx.emit({ type: 'bonus', seat: i, sound: 'meld', text: pairsText(k) }); }); if (state.stock.length) state.hands.forEach((_, i) => refill(state, i)); guessAll(state); checkSafe(state, state.hands.map((_, i) => i), ctx);
        const first = (state.geber + 1) % size(state); const sizes = state.hands.map((h) => h.length); next(state, state.regeln.anfang === 'meiste' ? sizes.map((_, k) => (first + k) % sizes.length).reduce((a, b) => (sizes[b] > sizes[a] ? b : a)) : first, ctx);
      } else if (verb === 'wen') hold(state, Number(arg));
      else if (verb === 'hoch') { state.hoch = state.hoch === arg ? null : arg; state.griff++; } else if (verb === 'mischen') { mix(state, seat, ctx.rng); state.griff++; }
      else if (verb === 'hinhalten') { state.phase = 'zieht'; if (state.hoch) ctx.emit({ type: 'say', seat, sound: 'announce', text: ctx.rng.pick(LOCK) }); else if (state.gemischt) ctx.emit({ type: 'say', seat, sound: 'swap', text: T('Frisch gemischt!', 'Well shuffled!') }); } else if (verb === 'zieh') drawCard(state, Number(arg), ctx);
      else if (verb === 'umdrehen') { state.phase = 'gezogen'; ctx.emit({ type: 'flip' }); } else if (verb === 'einordnen') settle(state, ctx);
      else if (verb === 'weglegen') { state.haufen.push(...state.paar.cards); state.paare[state.paar.seat]++; after(state, true, ctx); }
    },

    result,
    view,

    /* Unbekannt ist alles, was seat nicht gesehen hat. Getauscht wird nur so, dass niemand ein Paar auf der Hand behält. */
    determinize(state, seat, rng) {
      const x = clone(state); const me = bit(seat); const spots = []; const loose = x.phase === 'start';
      x.hands.forEach((h, i) => { if (i !== seat) h.forEach((c, k) => { if (!(x.kennt[i][k] & me)) spots.push({ list: h, k, i, fest: !!(x.dabei[i][k] & me) }); }); }); x.stock.forEach((c, k) => spots.push({ list: x.stock, k, i: -1 }));
      if (secret(x)) spots.push({ list: x, k: 'weg', i: -2 }); if (x.karte && seat !== x.turn && seat !== x.opfer && !(x.quelle.kennt & me)) spots.push({ list: x, k: 'karte', i: -3 }); if (x.phase === 'spannung' && seat === x.turn) spots.push({ list: x, k: 'karte', i: -3 });
      const fits = (sp, out, into) => sp.i < 0 || loose || !sp.list.some((c) => c !== out && match(x, c, into));
      const hoch = x.hoch && x.opfer !== seat ? x.hands[x.opfer]?.indexOf(x.hoch) : -1; const taken = x.hoch && x.karte === x.hoch && x.opfer !== seat;
      for (let t = spots.length > 1 ? spots.length * 9 : 0; t > 0; t--) {
        const a = spots[Math.floor(rng() * spots.length)]; const b = spots[Math.floor(rng() * spots.length)]; if (a === b || (a.i !== b.i && (a.fest || b.fest))) continue; const p = a.list[a.k]; const q = b.list[b.k];
        if (a.i !== b.i && (!fits(a, p, q) || !fits(b, q, p))) continue; a.list[a.k] = q; b.list[b.k] = p; if (a.fest !== b.fest) [a.fest, b.fest] = [b.fest, a.fest];
      }
      if (hoch >= 0) x.hoch = x.hands[x.opfer][hoch]; if (taken) x.hoch = x.karte; if (x.phase === 'halten' && x.opfer !== seat) x.hoch = null;
      if (x.ahnung) x.ahnung = x.ahnung.map((a, v) => (v === seat ? a : clone(x.ahnung[seat]))); if (x.quelle) x.quelle.ahnung = x.quelle.ahnung.map(() => x.quelle.ahnung[seat]); x.los = x.los.map(() => 0); x.gelockt = x.gelockt.map(() => false);
      return x;
    },

    explain(state, seat, id) {
      const [verb, arg] = id.split(/:(.*)/s);
      if (verb === 'mischen') return state.neu[seat] !== null ? T('dann weiß niemand mehr, welche Karte neu ist', 'then nobody knows which card is new') : T('sicher ist sicher', 'better safe than sorry');
      if (verb === 'hinhalten') return T('mehr kannst du gerade nicht tun', 'there is nothing more to do right now');
      if (verb === 'hoch') return state.hoch === arg ? T('das wäre zu auffällig', 'that would be too obvious') : T('vielleicht greift jemand danach', 'maybe somebody goes for it');
      if (verb === 'wen') return T('dort ist die Gefahr am kleinsten', 'the danger is smallest there');
      const k = Number(arg); const row = state.ahnung[seat].hand[state.opfer]; const p = row[k]; const most = Math.max(...row); if (state.neu[state.opfer] !== null && state.neu[state.opfer] !== k && row.length > 1) return T('die neue Karte lässt du lieber stecken', 'better leave the new card where it is');
      return p < 1e-9 ? T('das ist sicher nicht der Schwarze Peter', 'this is certainly not Black Peter') : p < most - 1e-9 ? T('hier ist die Gefahr kleiner', 'the danger is smaller here') : T('hier ist jede Karte gleich gut', 'any card is as good as another here');
    },
  };
};
