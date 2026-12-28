/*
 * Whist und seine Verwandten. Der Kern ist immer derselbe: bedienen, wer nicht kann, darf trumpfen, der Höchste gewinnt.
 *
 * state.art     klassisch   zu viert in Paaren, die letzte Karte des Gebers macht Trumpf, jeder Stich über sechs zählt
 *               bid         Bid Whist: Bieten, Blinde (sechs Karten) aufnehmen, Trumpf hoch oder tief oder ohne Trumpf
 *               minnesota   ohne Trumpf, alle wählen verdeckt hoch oder tief, bei tief will man wenige Stiche
 *               norwegisch  dasselbe, aber reihum angesagt
 *               knockout    jeder für sich, jede Runde eine Karte weniger, wer keinen Stich bekommt, scheidet aus
 *               deutsch     zu zweit, die erste Hälfte dient nur dazu, gute Karten vom Stapel zu holen
 * state.phase   bieten, trumpf, ablegen (Bid Whist), wahl und zeigen (Minnesota), ansage (Norwegen), trumpf (Knockout), dann spiel, stich, ende
 * state.mode    { trump: Farbe oder null, tief: Reihenfolge umgekehrt (nur Bid Whist), ass: gilt das Ass auch dann als höchste Karte? }
 * state.tief    es wird auf wenige Stiche gespielt (Minnesota, Norwegen)
 */
export default (kit) => {
  const { show, hide } = kit;
  const RANKS = '23456789TJQKA'; const RING = 'DCHS'; const X = 'X'; const BIG = 'X1.0';
  const SUIT = { C: { de: 'Kreuz', en: 'clubs' }, S: { de: 'Pik', en: 'spades' }, H: { de: 'Herz', en: 'hearts' }, D: { de: 'Karo', en: 'diamonds' }, X: { de: 'Joker', en: 'jokers' } };
  const both = (a, b) => ({ de: a, en: b }); const s = (i) => `{s${i}}`; const minus = (n) => String(n).replace('-', '−'); const plus = (n) => (n > 0 ? `+${n}` : minus(n));
  const stiche = (n) => both(`${n} ${n === 1 ? 'Stich' : 'Stiche'}`, `${n} ${n === 1 ? 'trick' : 'tricks'}`); const cards = (n) => both(`${n} ${n === 1 ? 'Karte' : 'Karten'}`, `${n} ${n === 1 ? 'card' : 'cards'}`);
  const PAIRS = ['klassisch', 'bid', 'minnesota', 'norwegisch']; const KIND = { h: both('hoch', 'high'), t: both('tief', 'low'), n: both('ohne Trumpf', 'no trumps') };

  /* ------------------------------------------------------------ Karten */
  const group = (mode, c) => (c[0] === X ? mode.trump || X : c[0]);
  function height(mode, c) { if (c[0] === X) return c === BIG ? 14 : 13; const r = RANKS.indexOf(c[1]); return !mode.tief ? r : r === 12 ? (mode.ass ? 12 : 0) : mode.ass ? 11 - r : 12 - r; }
  /** Joker ohne Trumpf sind wertlos: Jede andere Karte schlägt sie. */
  const beats = (mode, a, b) => { const g = group(mode, a); const q = group(mode, b); return g === q ? height(mode, a) > height(mode, b) : g === X ? false : q === X || (!!mode.trump && g === mode.trump); };
  const sorted = (mode, hand) => { const at = RING.indexOf(mode.trump || 'S'); const place = (c) => { const g = group(mode, c); return g === X ? -1 : (RING.indexOf(g) - at + 7) % 4; }; return hand.slice().sort((a, b) => place(a) - place(b) || height(mode, a) - height(mode, b)); };
  const PLAIN = { trump: null, tief: false, ass: true };
  /** Ausgespielte Farbe: die erste Karte, die kein wertloser Joker ist. */
  const ledOf = (state) => { const t = state.trick.find((x) => group(state.mode, x.card) !== X); return t ? group(state.mode, t.card) : null; };
  function winner(state) { const { trick, mode } = state; let b = trick[0]; for (const t of trick) if (beats(mode, t.card, b.card)) b = t; return b; }
  function playable(state, seat) { const hand = state.hands[seat]; const led = ledOf(state); const same = led ? hand.filter((c) => group(state.mode, c) === led) : []; return same.length ? same : hand; }

  /* ------------------------------------------------------------ Seiten */
  const size = (state) => state.hands.length; const paired = (state) => PAIRS.includes(state.art);
  const names = (state, side, and = ', ') => state.team.map((t, i) => (t === side ? s(i) : null)).filter(Boolean).join(and);
  const mate = (state, seat) => (paired(state) ? (seat + 2) % 4 : -1);
  const took = (state, side) => state.tricks.reduce((a, t, i) => a + (state.team[i] === side ? t : 0), 0) + (state.vor === side ? 1 : 0);
  const sumOf = (state, side) => state.sum[state.team.indexOf(side)];
  const next = (state, seat) => { let i = seat; do i = (i + 1) % size(state); while (state.aus.includes(i)); return i; };
  const order = (state) => state.hands.map((_, k) => (state.dealer + 1 + k) % size(state)).filter((i) => !state.aus.includes(i));
  /** Hundeleben beim Knockout: Eine einzige Karte, die man in einem beliebigen Stich spielen darf. */
  const isDog = (state, seat) => state.art === 'knockout' && state.hund[seat] && state.k > 1;
  const mayWait = (state, seat) => isDog(state, seat) && state.hands[seat].length === 1 && state.count < state.k - 1;

  /* ------------------------------------------------------------- Geben */
  function deal(state, ctx) {
    const n = size(state); const { rules } = state; const empty = () => state.hands.map(() => []); const deck = kit.shuffle(kit.buildDeck({ ...ctx.manifest.deck, jokers: state.art === 'bid' && rules.bidblatt === 'joker' ? 2 : 0 }), ctx.rng); const seats = order(state);
    Object.assign(state, { hands: empty(), trick: [], last: null, count: 0, tricks: state.hands.map(() => 0), played: empty(), lim: state.hands.map(() => ({})), known: state.hands.map(() => ({})), wahl: empty(), neu: empty(), mode: { ...PLAIN }, tief: false, rest: [], stock: [], up: null, offen: null, bids: state.hands.map(() => null), bid: null, vor: null, choice: state.hands.map(() => null), grand: null, shown: [], teil: 0 });
    if (state.art === 'knockout') {
      let at = 0; for (let r = 0; r < state.k; r++) for (const i of seats) if (!state.hund[i] || r === 0) state.hands[i].push(deck[at++]); state.rest = deck.slice(at);
      if (state.waehler === null || rules.knocktrumpf === 'aufdecken') { state.up = state.rest.shift(); [state.mode.trump] = state.up; }
    } else {
      const each = state.art === 'bid' ? 12 : 13; const m = each * n; deck.slice(0, m).forEach((c, i) => state.hands[(state.dealer + 1 + i) % n].push(c)); const over = deck.slice(m); if (state.art === 'bid') state.rest = over; else if (state.art === 'deutsch') { state.stock = over; state.teil = 1; [state.up] = over; [state.mode.trump] = state.up; }
      if (state.art === 'klassisch') { const r = state.nr - 1; const how = rules.trumpf; if (how === 'letzte') { const c = deck[m - 1]; state.offen = { seat: state.dealer, card: c }; [state.mode.trump] = c; } else state.mode.trump = how === 'reihum' ? 'HCDS'[r % 4] : how === 'reihumohne' ? ['H', 'C', 'D', 'S', null][r % 5] : how === 'ziehen' ? 'CSHD'[ctx.rng.int(4)] : null; }
    }
    state.hands = state.hands.map((h) => sorted(state.mode, h)); ctx.emit({ type: 'deal' }); if (state.up || state.offen) ctx.emit({ type: 'flip' }); const first = seats[0];
    state.queue = []; state.turn = null; if (state.art === 'bid') { state.phase = 'bieten'; state.queue = seats; state.turn = first; } else if (state.art === 'minnesota') state.phase = 'wahl'; else if (state.art === 'norwegisch') { state.phase = 'ansage'; state.queue = seats; state.turn = first; } else if (state.art === 'knockout' && !state.mode.trump) { state.phase = 'trumpf'; state.turn = state.waehler; } else begin(state, state.art === 'knockout' && state.waehler !== null && rules.knocktrumpf === 'sieger' ? state.waehler : first);
  }
  function begin(state, first) { state.phase = 'spiel'; state.turn = first; state.neu = state.neu.map(() => []); }

  /* ------------------------------------------------------------ Bieten */
  const parse = (x) => ({ level: Number(x[0]), kind: x[1] });
  const keyOf = (rules, b) => b.level * 3 + (b.kind === 'n' ? 2 : b.kind === 't' && rules.rang === 'tief' ? 1 : 0);
  const callName = (b) => both(`${b.level} ${KIND[b.kind].de}`, `${b.level} ${KIND[b.kind].en}`);
  function bidsFor(state) { const out = []; for (let level = state.rules.mindestgebot; level <= 7; level++) for (const kind of 'htn') if (!state.bid || keyOf(state.rules, { level, kind }) > keyOf(state.rules, state.bid)) out.push(`${level}${kind}`); return out; }
  const mustBid = (state) => state.rules.gebermuss && !state.bid && state.queue.length === 1;
  function afterBid(state, ctx) {
    state.queue.shift(); if (state.queue.length && !(state.bid?.level === 7 && state.bid.kind === 'n')) { [state.turn] = state.queue; return; }
    if (!state.bid) { state.dealer = (state.dealer + 1) % 4; ctx.emit({ type: 'bonus', seat: state.dealer, sound: 'swap', text: both('Alle passen, neu geben', 'Everyone passed, new deal') }); deal(state, ctx); return; }
    const i = state.bid.seat; state.phase = 'trumpf'; state.turn = i; state.queue = []; state.vor = state.team[i]; if (state.rules.kitzeigen) state.shown = state.rest.slice();
    state.neu[i] = state.rest.slice(); state.hands[i] = sorted({ ...PLAIN, tief: state.bid.kind === 't', ass: state.rules.ass }, [...state.hands[i], ...state.rest]); state.rest = []; ctx.emit({ type: 'sound', name: 'take' });
  }

  /* ------------------------------------------------------------- Spiel */
  function put(state, seat, card, ctx) {
    const { mode, trick } = state; const led = ledOf(state); const g = group(mode, card); if (led && g !== led) state.lim[seat][led] = true;
    state.hands[seat] = state.hands[seat].filter((c) => c !== card); delete state.known[seat][card]; state.neu[seat] = []; if (state.offen?.card === card) state.offen = null; trick.push({ seat, card }); state.played[seat].push(card); void ctx; step(state, seat);
  }
  /** Wie viele haben in diesem Stich schon etwas getan? Beim Hundeleben darf man auch warten. */
  function step(state, seat) {
    state.done = (state.done || 0) + 1; const seats = order(state).filter((i) => state.trick.some((t) => t.seat === i) || state.hands[i].length); if (state.done >= seats.length) { state.done = 0; if (state.trick.length) { state.phase = 'stich'; state.turn = null; return; } }
    let i = next(state, seat); for (let k = 0; k < size(state) && !state.hands[i].length; k++) i = next(state, i); state.turn = i;
  }
  function collect(state, ctx) {
    const w = winner(state).seat; state.tricks[w] += 1; state.count += 1; state.last = { winner: w, cards: state.trick }; state.trick = []; state.phase = 'spiel'; ctx.emit({ type: 'trick', seat: w });
    if (state.teil === 1) {
      const lose = 1 - w; const [open, hidden] = state.stock; state.stock = state.stock.slice(2); state.hands[w] = sorted(state.mode, [...state.hands[w], open]); state.known[w][open] = lose; state.lim[lose] = {}; delete state.lim[w][group(state.mode, open)];   // frisch gezogen: Die Farbe kann wieder da sein
      state.hands[lose] = sorted(state.mode, [...state.hands[lose], hidden]); state.neu = state.neu.map((_, i) => [i === w ? open : hidden]); state.up = state.stock[0] || null; ctx.emit({ type: 'sound', name: 'draw' });
      if (!state.stock.length) { state.teil = 2; if (state.rules.deutschzaehlt === 'zweite') state.tricks = [0, 0]; state.count = 0; ctx.emit({ type: 'bonus', seat: w, sound: 'announce', text: both('Jetzt zählt es!', 'Now it counts!') }); }
    } else if (paired(state) && !state.tief && took(state, state.team[w]) === 7 && state.art !== 'bid') ctx.emit({ type: 'bonus', seat: w, sound: 'done', text: both('Der siebte Stich', 'The odd trick') });
    let i = w; for (let k = 0; k < size(state) && !state.hands[i].length; k++) i = next(state, i); state.turn = i;
    if (state.hands.every((h) => !h.length)) { state.phase = 'ende'; state.turn = null; if (state.art === 'knockout') { const top = Math.max(...state.tricks); state.nextW = ctx.rng.pick(state.tricks.map((_, k) => k).filter((k) => state.tricks[k] === top)); } }
  }

  /* -------------------------------------------------------- Abrechnung */
  /** Honneurs: Ass, König, Dame und Bube der Trumpffarbe, gezählt je Seite aus den Anfangsblättern. */
  function honours(state) { const { trump } = state.mode; const out = [0, 0]; if (trump) state.hands.forEach((h, i) => { for (const c of [...h, ...state.played[i]]) if (c[0] === trump && 'AKQJ'.includes(c[1])) out[state.team[i]] += 1; }); return out; }
  function score(state) {
    const { art, rules, team, foul } = state; const n = Math.max(...team) + 1; const pts = Array(n).fill(0); const lines = []; const who = (t) => names(state, t); const f = foul != null ? team[foul] : -1; const add = (t, v, de, en, note) => { pts[t] += v; lines.push({ label: both(`${who(t)}: ${de}`, `${who(t)}: ${en}`), value: note ?? plus(v) }); }; let over = null; const extra = {};
    if (art === 'klassisch') {
      if (f >= 0) add(1 - f, 3, 'Foul der Gegner', 'foul by the opponents');
      else {
        const t = took(state, 0) > 6 ? 0 : 1; const k = took(state, t); add(t, k - 6, stiche(k).de, stiche(k).en); const now = rules.rubber ? state.spiel : [0, 1].map((x) => sumOf(state, x)); const full = state.ziel;
        if (rules.honneurs !== 'nein') { const h = honours(state); const side = h[0] > 2 ? 0 : h[1] > 2 ? 1 : -1; if (side >= 0) { const v = h[side] === 4 ? 4 : 2; const word = both(h[side] === 4 ? 'vier Honneurs' : 'drei Honneurs', h[side] === 4 ? 'four honours' : 'three honours'); if (side !== t && now[t] + pts[t] >= full) add(side, 0, `${word.de}, zu spät`, `${word.en}, too late`, '0'); else if (rules.honneurs === 'grenze' && now[side] === full - 1) add(side, 0, `${word.de}, zählen kurz vor dem Ziel nicht`, `${word.en}, do not count this close to the end`, '0'); else add(side, v, word.de, word.en); } }
      }
      if (rules.rubber) {
        const game = state.spiel.map((x, t) => x + pts[t]); const won = state.spiele.slice(); const w = game[0] >= state.ziel && game[0] > game[1] ? 0 : game[1] >= state.ziel && game[1] > game[0] ? 1 : -1; const kept = pts.slice(); pts.fill(0); kept.forEach((_, t) => { lines.push({ label: both(`${who(t)}: Stand im Spiel`, `${who(t)}: score in this game`), value: String(game[t]) }); });
        if (w >= 0) { won[w] += 1; const o = game[1 - w]; const v = o === 0 ? 3 : o * 2 < state.ziel ? 2 : 1; add(w, v, `Spiel gewonnen (${v === 3 ? 'dreifach' : v === 2 ? 'doppelt' : 'einfach'})`, `game won (${v === 3 ? 'treble' : v === 2 ? 'double' : 'single'})`); if (won[w] === 2) { add(w, 2, 'Rubber gewonnen', 'rubber won'); over = true; } }
        extra.spiel = w >= 0 ? [0, 0] : game; extra.spiele = won; over ??= false; extra.show = kept;
      }
    } else if (art === 'bid') {
      const b = state.bid; const m = team[b.seat]; const k = took(state, m); const two = b.kind === 'n' && rules.ohnewert === 'doppelt' ? 2 : 1; const call = callName(b); const made = f >= 0 ? f !== m : k >= 6 + b.level; const v = f >= 0 ? b.level : made ? k - 6 : b.level; const all = made && k === 13 && f < 0;
      add(m, (made ? v : -v) * two * (all && rules.alle === 'doppelt' ? 2 : 1), f >= 0 ? `${call.de}, Foul` : `${call.de}, ${stiche(k).de}`, f >= 0 ? `${call.en}, foul` : `${call.en}, ${stiche(k).en}`); extra.made = made; if (all && rules.alle === 'sieg') over = 'sieg';
    } else if (art === 'minnesota' || art === 'norwegisch') {
      const nor = art === 'norwegisch'; if (f >= 0) add(1 - f, nor ? 12 : 3, 'Foul der Gegner', 'foul by the opponents');
      else if (state.tief) { const t = took(state, 0) < 7 ? 0 : 1; const k = took(state, t); add(t, (7 - k) * (nor ? 2 : 1), `nur ${stiche(k).de}, tief`, `only ${stiche(k).en}, low`); }
      else { const t = took(state, 0) > 6 ? 0 : 1; const k = took(state, t); const own = team[state.grand] === t; const each = nor ? 4 : 1; add(t, (k - 6) * each * (own || rules.gegenwert === 'einfach' ? 1 : 2), own ? `${stiche(k).de}, selbst hoch angesagt` : `${stiche(k).de} gegen die Ansage`, own ? `${stiche(k).en}, called high` : `${stiche(k).en} against the call`); }
    } else if (art === 'deutsch') {
      if (f >= 0) add(1 - f, 3, 'Foul des Gegners', 'foul by the opponent'); else { const half = rules.deutschzaehlt === 'alle' ? 13 : 6; const t = state.tricks[0] > state.tricks[1] ? 0 : 1; const k = state.tricks[t]; add(t, k - half, stiche(k).de, stiche(k).en); add(1 - t, 0, stiche(state.tricks[1 - t]).de, stiche(state.tricks[1 - t]).en, '0'); } if (!state.ziel) over = true;
    } else {
      const lebt = state.lebt.slice(); const hund = lebt.map(() => false); const gnade = state.gnade.slice(); const inside = lebt.map((_, i) => i).filter((i) => lebt[i]); const zero = inside.filter((i) => (f >= 0 ? i === foul : state.tricks[i] === 0)); const last = state.k === 1 && f < 0; const free = rules.gnade === 'erster' ? !gnade.some((x) => x) : true; const saved = [];
      for (const i of zero) if (!last && i !== foul && rules.gnade !== 'nie' && free && !gnade[i] && !state.hund[i]) { hund[i] = true; saved.push(i); } else lebt[i] = false; for (const i of saved) gnade[i] = true;
      const left = lebt.map((_, i) => i).filter((i) => lebt[i]); if (left.length === 1) { [extra.champion] = left; over = true; }
      for (const i of inside) { const t = f >= 0 ? null : state.tricks[i]; const text = i === foul ? both('Foul, ausgeschieden', 'foul, knocked out') : hund[i] ? both('kein Stich, bekommt noch eine Karte', 'no trick, gets one more card') : !lebt[i] ? both(t ? `${stiche(t).de}, ausgeschieden` : 'kein Stich, ausgeschieden', 'no trick, knocked out') : t === null ? both('weiter dabei', 'still in') : stiche(t); add(i, i === extra.champion ? 10 : lebt[i] && !hund[i] ? 1 : 0, text.de, text.en, i === extra.champion ? undefined : lebt[i] && !hund[i] ? '+1' : '0'); }
      Object.assign(extra, { lebt, hund, gnade });
    }
    // Punktziel der Spielarten, die es selbst verwalten: Einer liegt allein vorn und hat genug
    if (over === null && art !== 'klassisch' && art !== 'knockout' && state.ziel) { const end = pts.map((v, t) => sumOf(state, t) + v); const top = Math.max(...end); over = (top >= state.ziel && end.filter((v) => v === top).length === 1) || (art === 'bid' && rules.minusende && Math.min(...end) <= -state.ziel); }
    if (over === 'sieg') { const m = team[state.bid.seat]; const v = Math.max(state.ziel, sumOf(state, 1 - m) + 1) - sumOf(state, m) - pts[m]; if (v > 0) add(m, v, 'alle Stiche, Partie gewonnen', 'every trick, game won'); over = true; }
    return { pts, lines, over, ...extra };
  }

  /* ------------------------------------------------------------- Texte */
  const modeText = (state) => { const { trump, tief } = state.mode; const way = state.art === 'bid' ? (tief ? both(', tief', ', low') : both(', hoch', ', high')) : both('', ''); return trump ? both(`${kit.SUIT_NAMES[trump].de}${way.de}`, `${kit.SUIT_NAMES[trump].en}${way.en}`) : both(`keiner${way.de}`, `none${way.en}`); };
  function prompt(state, seat) {
    const { phase, turn, trick, art } = state; const mine = turn === seat && seat >= 0;
    if (phase === 'ende') return both('Runde beendet', 'Round over'); if (phase === 'stich') { const w = winner(state).seat; return w === seat ? both('Der Stich geht an dich', 'You take the trick') : both(`Der Stich geht an ${s(w)}`, `${s(w)} takes the trick`); }
    if (phase === 'bieten') return mine ? (mustBid(state) ? both('Alle haben gepasst, du musst bieten', 'Everyone has passed, so you must bid') : both('Wie viele Stiche über sechs schafft ihr?', 'How many tricks above six can you two take?')) : both(`${s(turn)} bietet`, `${s(turn)} is bidding`);
    if (phase === 'trumpf') return !mine ? both(`${s(turn)} wählt den Trumpf`, `${s(turn)} is choosing trumps`) : art === 'bid' && state.bid.kind === 'n' ? both('Ohne Trumpf: hoch oder tief?', 'No trumps: high or low?') : art === 'bid' ? both(`Was ist Trumpf? Du hast ${callName(state.bid).de} geboten`, `What are trumps? You bid ${callName(state.bid).en}`) : both('Du darfst den Trumpf wählen', 'You get to choose trumps');
    if (phase === 'ablegen') { if (!mine) return both(`${s(turn)} legt Karten weg`, `${s(turn)} puts cards aside`); const k = state.weg - state.wahl[seat].length; return k ? both(`Leg noch ${cards(k).de} weg`, `Put ${k} more ${k === 1 ? 'card' : 'cards'} aside`) : both('Diese Karten legst du weg', 'You put these cards aside'); }
    if (phase === 'wahl') return seat >= 0 && state.choice[seat] === null ? both('Hoch oder tief?', 'High or low?') : both('Die anderen überlegen noch', 'The others are still thinking'); if (phase === 'zeigen') return both('Die Karten werden aufgedeckt', 'The cards are being turned over');
    if (phase === 'ansage') return mine ? both('Spielst du hoch, oder passt du?', 'Do you call high, or do you pass?') : both(`${s(turn)} überlegt`, `${s(turn)} is thinking`);
    if (seat >= 0 && state.aus.includes(seat)) return both('Du bist ausgeschieden', 'You have been knocked out'); if (!mine) return both(`${s(turn)} ist dran`, `${s(turn)} to play`); if (mayWait(state, seat)) return both('Spielst du deine Karte jetzt?', 'Do you play your card now?');
    const led = ledOf(state); if (!led) return trick.length ? both('Der Joker ist wertlos, leg eine beliebige Karte', 'The joker is worthless, play any card') : both('Du spielst aus', 'You lead'); if (state.hands[seat].some((c) => group(state.mode, c) === led)) return both(`Du bist dran: ${SUIT[led].de} bedienen`, `Your turn: follow ${SUIT[led].en}`);
    const { trump } = state.mode; return trump && led !== trump && state.hands[seat].some((c) => group(state.mode, c) === trump) ? both(`Kein ${SUIT[led].de}: Stich mit Trumpf oder wirf ab`, `No ${SUIT[led].en}: trump it or throw off`) : both(`Kein ${SUIT[led].de}: Wirf eine Karte ab`, `No ${SUIT[led].en}: throw off a card`);
  }
  function tip(state, seat) {
    const { phase, turn, trick, art, mode } = state; if (seat < 0) return null; const hand = state.hands[seat];
    if (phase === 'wahl') return state.choice[seat] === null ? both('Hoch heißt: Ihr wollt mindestens sieben Stiche. Tief wird nur gespielt, wenn alle tief wählen, dann wollt ihr möglichst wenige.', 'High means you want at least seven tricks. Low is only played if everyone chooses low, and then you want as few as possible.') : null;
    if (turn !== seat) return null;
    if (phase === 'bieten') return both('Die Zahl kommt auf sechs Stiche obendrauf: Drei heißt neun Stiche. Hoch gilt die übliche Reihenfolge, tief ist die Zwei stark und der König schwach.', 'The number comes on top of six: three means nine tricks. High uses the usual order, low makes the two strong and the king weak.');
    if (phase === 'trumpf') return art === 'bid' ? both('Die sechs verdeckten Karten sind jetzt auf deiner Hand. Nimm deine längste Farbe.', 'The six face-down cards are in your hand now. Take your longest suit.') : both('Nimm die Farbe, in der du die meisten und höchsten Karten hast.', 'Take the suit in which you have the most and highest cards.');
    if (phase === 'ablegen') return both('Behalte Trümpfe und starke Karten. Werde möglichst eine Farbe ganz los. Das Weggelegte zählt als euer erster Stich.', 'Keep trumps and strong cards. If you can, get rid of a whole suit. What you put aside counts as your first trick.');
    if (phase === 'ansage') return both('Sagst du hoch an, braucht ihr mindestens sieben Stiche. Passen alle, gewinnt, wer die wenigsten holt.', 'If you call high, you need at least seven tricks. If everyone passes, the side with the fewest wins.');
    if (phase !== 'spiel') return null; if (mayWait(state, seat)) return both('Du hast nur eine Karte und darfst dir den Stich dafür aussuchen. Ohne Stich bist du raus.', 'You have just one card and may pick your moment. Without a trick you are out.');
    const pal = mate(state, seat); const led = ledOf(state); const follow = led && hand.some((c) => group(mode, c) === led);
    if (state.tief) return !led ? both('Ihr wollt wenige Stiche. Spiel eine kleine Karte aus.', 'You want few tricks. Lead a low card.') : follow ? both('Leg die höchste Karte, die noch drunter bleibt. Geht das nicht und du bist der Letzte, nimm gleich deine größte.', 'Play the highest card that still stays below. If you cannot and you are last, use your biggest one.') : both('Wirf eine hohe Karte ab, die dir gefährlich wird.', 'Throw off a high card that could hurt you.');
    if (state.teil === 1) return state.up && group(mode, state.up) === mode.trump ? both('Der Stich zählt noch nicht, aber der Gewinner bekommt den offenen Trumpf. Das lohnt sich.', 'The trick does not count yet, but the winner gets the face-up trump. Worth having.') : both('Der Stich zählt noch nicht. Wer ihn holt, bekommt die offene Karte, der andere die nächste verdeckte.', 'The trick does not count yet. Its winner takes the face-up card, the other gets the next one unseen.');
    if (art === 'knockout') return state.tricks[seat] ? both('Du bist sicher in der nächsten Runde. Wer die meisten Stiche holt, wählt dann den Trumpf.', 'You are safely through. Whoever takes the most tricks chooses the next trumps.') : both('Du brauchst mindestens einen Stich, sonst bist du raus.', 'You need at least one trick or you are out.');
    if (!trick.length) { const back = lead(state, pal); return back && hand.some((c) => group(mode, c) === back) ? both(`Dein Partner hat zuerst ${SUIT[back].de} ausgespielt. Das ist wohl seine beste Farbe, spiel sie zurück.`, `Your partner led ${SUIT[back].en} first. It is probably their best suit, so play it back.`) : mode.tief ? both('Tief gewinnen die kleinen Karten. Fang mit deiner längsten Farbe an.', 'In a low game the small cards win. Start with your longest suit.') : pal < 0 ? both('Zieh erst Trümpfe, wenn du mehr davon hast. Danach gewinnen deine hohen Karten sicher.', 'Draw trumps first if you hold more of them. After that your high cards are safe.') : both('Fang mit deiner längsten Farbe an. Dein Partner weiß dann, wo du stark bist.', 'Start with your longest suit. Your partner then knows where you are strong.'); }
    const best = winner(state); if (best.seat === pal && (state.trick.length === 3 || !stronger(state, best.card, seat))) return both('Der Stich gehört deinem Partner. Spar deine guten Karten.', 'Your partner is winning this trick. Save your good cards.'); if (!follow) return pal < 0 ? both('Mit einem Trumpf kannst du stechen. Sonst wirf eine kleine Karte ab.', 'You can win with a trump. Otherwise throw off a small card.') : mode.trump ? both('Mit einem Trumpf gewinnst du. Hat dein Partner den Stich schon, wirf lieber ab.', 'A trump wins it. If your partner already has the trick, rather throw something off.') : both('Du kannst nicht gewinnen. Wirf ab, was du am wenigsten brauchst.', 'You cannot win. Throw off whatever you need least.');
    return trick.length === 1 && pal >= 0 ? both('Als Zweiter spielst du meistens klein. Dein Partner kommt noch.', 'In second seat you usually play low. Your partner is still to come.') : trick.length === 2 ? both('Als Dritter spielst du hoch, wenn der Partner nicht schon sicher gewinnt.', 'In third seat you play high, unless your partner is sure to win.') : both('Du legst zuletzt: Gewinn so knapp wie möglich oder leg klein.', 'You play last: win as cheaply as you can, or play low.');
  }
  /** Farbe, die der Partner in dieser Runde zuerst ausgespielt hat. */
  const lead = (state, pal) => (pal >= 0 ? state.anfang[pal] : null);
  const stronger = (state, card, seat) => [...state.hands.flatMap((h, i) => (i === seat ? [] : h)), ...state.rest].some((c) => beats(state.mode, c, card));
  function why(state, seat, ok) { const out = {}; const led = ledOf(state); for (const c of state.hands[seat]) if (!ok.includes(c)) out[c] = both(`Du musst ${SUIT[led].de} bedienen`, `You must follow ${SUIT[led].en}`); return out; }

  return {
    /* Für ai.js und Tests */
    group, height, beats, playable, sorted, score, honours, bidsFor, parse, keyOf, mayWait, isDog, order, ledOf, PLAIN,

    setup(ctx) {
      const n = ctx.players; const o = ctx.options; const art = PAIRS.includes(o.art) ? (n === 4 ? o.art : n === 2 ? 'deutsch' : 'knockout') : o.art === 'deutsch' && n !== 2 ? (n === 4 ? 'klassisch' : 'knockout') : o.art;   // passt die Spielart nicht zur Zahl der Leute, gilt die übliche für diese Zahl
      const team = PAIRS.includes(art) ? [0, 1, 0, 1] : Array.from({ length: n }, (_, i) => i); const rules = { trumpf: o.trumpf, honneurs: o.honneurs, rubber: o.rubber, bidblatt: o.bidblatt, mindestgebot: o.mindestgebot, kitzeigen: o.kitzeigen, ass: o.ass, gebermuss: o.gebermuss, rang: o.rang, ohnewert: o.ohnewert, alle: o.alle, minusende: o.minusende, gegenwert: o.gegenwert, gnade: o.gnade, knocktrumpf: o.knocktrumpf, deutschzaehlt: o.deutschzaehlt };
      const c = ctx.carry; const yes = team.map(() => true); const ko = c?.lebt?.length === n ? c : { lebt: yes, hund: yes.map(() => false), gnade: yes.map(() => false), waehler: null, k: o.knockkarten };
      const state = { art, nr: ctx.round, rules, team, dealer: ctx.dealer, sum: (ctx.totals || team.map(() => 0)).slice(), ziel: { klassisch: o.ziel, bid: o.zielbid, minnesota: o.zielminnesota, norwegisch: o.zielnorwegen, deutsch: o.zieldeutsch, knockout: 0 }[art], hands: team.map(() => []), aus: [], done: 0, anfang: team.map(() => null), spiel: c?.spiel ? c.spiel.slice() : [0, 0], spiele: c?.spiele ? c.spiele.slice() : [0, 0], lebt: ko.lebt.slice(), hund: ko.hund.slice(), gnade: ko.gnade.slice(), waehler: ko.waehler, k: art === 'knockout' ? ko.k : 13 };
      if (art === 'knockout') state.aus = team.map((_, i) => i).filter((i) => !state.lebt[i]); deal(state, ctx); return state;
    },

    turn(state) { if (state.phase === 'wahl') return state.choice.map((_, i) => i).filter((i) => state.choice[i] === null); return ['stich', 'zeigen', 'ende'].includes(state.phase) || this.auto(state) ? null : state.turn; },
    auto(state) {
      if (state.phase === 'stich') return { id: 'stich', delay: 1000 }; if (state.phase === 'zeigen') return { id: 'zeigen', delay: 900 };
      if (state.phase === 'spiel' && state.art === 'knockout' && state.k === 1) return { id: 'lege', delay: 800 };   // eine einzige Karte: da gibt es nichts zu entscheiden
      return null;
    },

    legal(state, seat) {
      const { phase, art } = state; if (phase === 'wahl') return state.choice[seat] !== null ? [] : [{ id: 'hoch', label: both('Hoch', 'High'), tone: 'gold' }, { id: 'tief', label: both('Tief', 'Low'), tone: 'blue' }];
      if (seat !== state.turn) return [];
      if (phase === 'spiel') { if (art === 'knockout' && state.k === 1) return []; const list = playable(state, seat).map((card) => ({ id: `play:${card}`, card })); if (mayWait(state, seat)) list.push({ id: 'warten', label: both('Noch warten', 'Wait'), tone: 'muted' }); return list; }
      if (phase === 'bieten') return [...(mustBid(state) ? [] : [{ id: 'passen', label: both('Passen', 'Pass'), tone: 'muted' }]), ...bidsFor(state).map((x) => { const b = parse(x); const name = callName(b); return { id: `bid:${x}`, label: name, cell: [b.level - state.rules.mindestgebot, 'htn'.indexOf(b.kind)], info: both(`${name.de}: ${6 + b.level} von 13 Stichen`, `${name.en}: ${6 + b.level} of 13 tricks`) }; })];
      if (phase === 'trumpf') return art === 'bid' && state.bid.kind === 'n' ? [{ id: 'richtung:hoch', label: both('Hoch, das Ass gewinnt', 'High, the ace wins'), tone: 'gold' }, { id: 'richtung:tief', label: both('Tief, die Kleinen gewinnen', 'Low, small cards win'), tone: 'blue' }] : [...'CSHD'].map((x) => ({ id: `trumpf:${x}`, label: kit.SUIT_NAMES[x], icon: x, group: both('Trumpf wählen', 'Choose trumps') }));
      if (phase === 'ablegen') { const wahl = state.wahl[seat]; const list = state.hands[seat].filter((c) => wahl.length < state.weg || wahl.includes(c)).map((card) => ({ id: `wahl:${card}`, card, selected: wahl.includes(card) })); if (wahl.length === state.weg) list.push({ id: 'weg', label: both('Weglegen', 'Put aside'), tone: 'gold' }); return list; }
      if (phase === 'ansage') return [{ id: 'passen', label: both('Passen', 'Pass'), tone: 'muted' }, { id: 'hoch', label: both('Hoch', 'High'), tone: 'gold' }]; return [];
    },

    /** Zu niedrige Gebote sind ohne Spielhilfe nicht als gesperrt zu erkennen. */
    tempting(state, seat) {
      if (state.phase !== 'bieten' || state.turn !== seat || !state.bid) return []; const ok = bidsFor(state); const out = [];
      for (let level = state.rules.mindestgebot; level <= 7; level++) for (const kind of 'htn') if (!ok.includes(`${level}${kind}`)) out.push({ id: `bid:${level}${kind}`, label: callName({ level, kind }), cell: [level - state.rules.mindestgebot, 'htn'.indexOf(kind)], why: both(`Du musst mehr bieten als ${callName(state.bid).de}`, `You must bid more than ${callName(state.bid).en}`) }); return out;
    },

    apply(state, seat, id, ctx) {
      const [verb, arg] = id.split(':'); const { rules } = state; const say = (i, text, sound = 'announce') => ctx.emit({ type: 'say', seat: i, sound, text }); const right = (i) => (i + 3) % 4;
      if (verb === 'play' || verb === 'lege') { const i = verb === 'lege' ? state.turn : seat; const card = arg || state.hands[i][0]; if (!state.trick.length && !state.anfang[i]) state.anfang[i] = group(state.mode, card); put(state, i, card, ctx); } else if (verb === 'stich') collect(state, ctx); else if (verb === 'warten') { say(seat, both('Ich warte', 'I wait'), 'pass'); step(state, seat); }
      else if (verb === 'bid') { state.bid = { ...parse(arg), seat }; state.bids[seat] = arg; say(seat, callName(state.bid), 'bid'); afterBid(state, ctx); }
      else if (verb === 'passen') { state.bids[seat] = 'p'; say(seat, both('Ich passe', 'Pass'), 'pass'); if (state.phase === 'bieten') afterBid(state, ctx); else { state.queue.shift(); if (state.queue.length) [state.turn] = state.queue; else { state.tief = true; begin(state, order(state)[0]); ctx.emit({ type: 'bonus', seat: state.turn, sound: 'close', text: both('Es wird tief gespielt', 'It is a low game') }); } } }
      else if (verb === 'trumpf' || verb === 'richtung') {
        const bid = state.art === 'bid'; state.mode = { trump: verb === 'trumpf' ? arg : null, tief: bid && (state.bid.kind === 't' || arg === 'tief'), ass: rules.ass }; state.hands = state.hands.map((h) => sorted(state.mode, h)); say(seat, verb === 'trumpf' ? both(`${SUIT[arg].de}!`, `${kit.SUIT_NAMES[arg].en}!`) : both(arg === 'tief' ? 'Tief!' : 'Hoch!', arg === 'tief' ? 'Low!' : 'High!'));
        if (bid) { state.phase = 'ablegen'; state.weg = state.hands[seat].length - 12; } else begin(state, seat);
      } else if (verb === 'wahl') state.wahl[seat] = state.wahl[seat].includes(arg) ? state.wahl[seat].filter((c) => c !== arg) : [...state.wahl[seat], arg];
      else if (verb === 'weg') { const give = state.wahl[seat]; state.wahl[seat] = []; state.hands[seat] = state.hands[seat].filter((c) => !give.includes(c)); state.rest = give; state.abgelegt = seat; begin(state, seat); }
      else if (verb === 'hoch' && state.phase === 'ansage') { state.grand = seat; state.bids[seat] = 'h'; say(seat, both('Hoch!', 'High!')); begin(state, right(seat)); }
      else if (verb === 'hoch' || verb === 'tief') { state.choice[seat] = verb; ctx.emit({ type: 'sound', name: 'knock' }); if (state.choice.every(Boolean)) { state.phase = 'zeigen'; state.queue = order(state); } }
      else if (verb === 'zeigen') { const i = state.queue.shift(); const high = state.choice[i] === 'hoch'; state.bids[i] = high ? 'h' : 't'; say(i, high ? both('Hoch!', 'High!') : both('Tief', 'Low'), high ? 'announce' : 'pass'); if (high) { state.grand = i; begin(state, right(i)); } else if (!state.queue.length) { state.tief = true; begin(state, order(state)[0]); } }
    },

    explain(state, seat, id) {
      const [verb, arg] = id.split(':'); const { mode, trick } = state; const hand = state.hands[seat]; const g = (c) => group(mode, c); const pal = mate(state, seat);
      if (verb === 'passen') return state.phase === 'ansage' ? both('für hoch reicht dein Blatt nicht', 'your hand is not strong enough for high') : both('dein Blatt gibt nicht mehr her', 'your hand is not worth more'); if (verb === 'bid') return both('so viel ist mit Partner und Blinder ungefähr drin', 'that is about what you two can make with the kitty'); if (verb === 'trumpf') return both('das ist deine stärkste Farbe', 'that is your strongest suit'); if (verb === 'richtung') return both('so gewinnen deine Karten', 'that way your cards win');
      if (verb === 'hoch') return both('du hast genug hohe Karten', 'you have enough high cards'); if (verb === 'tief') return both('mit kleinen Karten duckst du dich weg', 'with low cards you can duck'); if (verb === 'weg') return both('die nützen dir am wenigsten', 'they are the least use'); if (verb === 'wahl') return state.wahl[seat].includes(arg) ? both('die behältst du besser', 'you had better keep that one') : both('die nützt dir wenig', 'it is of little use'); if (verb === 'warten') return both('gegen diese Karten kommst du nicht an', 'you cannot beat these cards'); if (verb !== 'play') return null;
      const others = [...state.hands.flatMap((h, i) => (i === seat ? [] : h)), ...state.rest, ...state.stock]; const boss = !others.some((c) => g(c) === g(arg) && height(mode, c) > height(mode, arg)); const wins = trick.length && beats(mode, arg, winner(state).card);
      if (state.tief) return !trick.length ? both('klein, damit ihn ein anderer nimmt', 'low, so that somebody else takes it') : wins ? both('drunter kommst du hier nicht', 'you cannot get below it') : g(arg) !== ledOf(state) ? both('so wirst du eine gefährliche Karte los', 'this gets rid of a dangerous card') : both('damit bleibst du drunter', 'this stays below');
      if (!trick.length) return boss ? (g(arg) === mode.trump ? both('höher geht es nicht, und es zieht Trümpfe', 'nothing beats it, and it draws trumps') : both('niemand hat eine bessere Karte dieser Farbe', 'nobody has a better card in this suit')) : lead(state, pal) === g(arg) ? both('das ist die Farbe deines Partners', 'it is your partner’s suit') : hand.filter((c) => g(c) === g(arg)).length > 3 ? both('das ist deine längste Farbe', 'it is your longest suit') : both('damit verrätst und verlierst du am wenigsten', 'it gives away the least');
      const lastOne = trick.length === state.hands.filter((h, i) => h.length || trick.some((t) => t.seat === i)).length - 1; if (wins) return lastOne ? both('damit gewinnst du den Stich so knapp wie möglich', 'this wins the trick as cheaply as possible') : g(arg) === mode.trump && ledOf(state) !== mode.trump ? both('du stichst mit Trumpf', 'you trump it') : both('damit liegst du vorn', 'this puts you ahead');
      return winner(state).seat === pal ? both('der Stich gehört schon deinem Partner', 'your partner is already winning it') : g(arg) !== ledOf(state) ? both('die brauchst du am wenigsten', 'you need it the least') : both('hier gewinnst du nicht, also klein', 'you will not win this one, so play low');
    },

    view(state, seat) {
      const { phase, hands, trick, mode, art, team, rules } = state; const over = phase === 'ende'; const play = phase === 'spiel' || phase === 'stich'; const duo = paired(state); const n = hands.length; const mine = seat >= 0 ? team[seat] : 0; const ko = art === 'knockout'; const any = state.sum.some((x) => x);
      const face = (c) => show(c, (state.neu[seat] || []).includes(c) ? { mark: both('neu', 'new') } : c[0] === X ? { mark: c === BIG ? both('groß', 'big') : both('klein', 'small') } : {});
      const zones = hands.map((h, i) => ({ id: `hand${i}`, kind: 'hand', owner: i, cards: i === seat ? h.map(face) : over ? h.map((c) => show(c)) : hide(h.length, `h${i}-`), ...(i === seat && h.length <= 2 && ko && !over ? { big: true } : {}) })); zones.push({ id: 'trick', kind: 'trick', cards: trick.map((t) => show(t.card, { by: t.seat })) });
      if (ko && state.up) zones.push({ id: 'trumpf', kind: 'stack', count: state.rest.length + 1, cards: [show(state.up)], label: both('Trumpf', 'Trumps') });
      if (state.offen && state.count === 0) zones.push({ id: 'letzte', kind: 'stack', cards: [{ id: '?letzte', face: state.offen.card.slice(0, 2) }], label: both('Vom Geber', 'Dealer’s') });
      if (state.teil === 1) zones.push({ id: 'stapel', kind: 'stack', count: state.stock.length, cards: [show(state.up)], label: both('Zu holen', 'To win') });
      if (phase === 'bieten') zones.push({ id: 'blinde', kind: 'stack', count: state.rest.length, cards: hide(1, 'kitty'), label: both('Blinde', 'Kitty') }); if (state.shown.length && (phase === 'trumpf' || phase === 'ablegen')) zones.push({ id: 'blinde', kind: 'row', cards: state.shown.map((c, k) => ({ id: `?s${k}`, face: c.slice(0, 2) })), label: both('Blinde', 'Kitty') });
      const seats = hands.map((h, i) => {
        const badges = []; const b = state.bids[i]; const out = state.aus.includes(i);
        if (ko) { if (out) badges.push({ text: both('ausgeschieden', 'out'), tone: 'red' }); else { if (state.hund[i]) badges.push({ text: both('Gnadenkarte', 'last chance'), tone: 'red' }); if (phase === 'trumpf' && i === state.turn) badges.push({ text: both('wählt Trumpf', 'chooses trumps'), tone: 'gold' }); if (play || over) badges.push({ text: stiche(state.tricks[i]), tone: state.tricks[i] ? 'green' : 'muted' }); } }
        else {
          if (art === 'bid') { if (state.bid && i === state.bid.seat && phase !== 'bieten') badges.push({ text: callName(state.bid), tone: 'gold' }); else if (phase === 'bieten') badges.push({ text: b === 'p' ? both('passt', 'passed') : b ? callName(parse(b)) : i === state.turn ? both('bietet', 'bidding') : both('wartet', 'waiting'), tone: b && b !== 'p' ? 'blue' : 'muted' }); }
          else if (art === 'minnesota' && phase === 'wahl') badges.push({ text: state.choice[i] ? both('hat gewählt', 'has chosen') : both('überlegt', 'thinking'), tone: state.choice[i] ? 'green' : 'muted' });
          else if (b && !play && !over) badges.push({ text: b === 'h' ? KIND.h : b === 't' ? KIND.t : both('passt', 'passed'), tone: b === 'h' ? 'gold' : 'muted' }); if (state.grand === i && (play || over)) badges.push({ text: both('hoch angesagt', 'called high'), tone: 'gold' });
          if (play || over) badges.push({ text: stiche(state.tricks[i]), tone: 'muted' }); if (!duo && any && state.ziel) badges.push({ text: both(`ges. ${state.sum[i]}`, `total ${state.sum[i]}`), tone: 'muted' });
        }
        return { cards: h.length, ...(play || over ? { tricks: state.tricks[i] } : {}), badges };
      });
      const facts = []; const early = ['bieten', 'wahl', 'zeigen', 'ansage'].includes(phase) || (phase === 'trumpf'); if (!early) facts.push(art === 'minnesota' || art === 'norwegisch' ? { label: both('Gespielt wird', 'Playing'), value: state.tief ? both('tief, wenige Stiche', 'low, few tricks') : both('hoch, viele Stiche', 'high, many tricks') } : { label: both('Trumpf', 'Trumps'), value: modeText(state), ...(mode.trump ? { icon: mode.trump } : {}) });
      if (state.teil) facts.push({ label: both('Abschnitt', 'Stage'), value: state.teil === 1 ? both(`Karten holen, noch ${state.stock.length / 2}`, `drawing cards, ${state.stock.length / 2} left`) : both('jetzt zählt jeder Stich', 'every trick counts now') });
      if (rules.rubber && art === 'klassisch') facts.push({ label: both('Spiele', 'Games'), value: `${state.spiele[mine]} : ${state.spiele[1 - mine]}` });
      const need = art === 'bid' && state.bid ? 6 + state.bid.level : 7; const m = state.bid ? team[state.bid.seat] : -1; const meters = duo && play ? [mine, 1 - mine].map((t) => ({ label: t === mine && seat >= 0 ? both('Ihr', 'You two') : seat >= 0 ? both('Gegner', 'They') : both(names(state, t), names(state, t)), value: took(state, t), max: 13, goal: art === 'bid' ? (t === m ? need : 14 - need) : 7, mine: t === mine })) : art === 'deutsch' && play && (state.teil === 2 || rules.deutschzaehlt === 'alle') ? [0, 1].map((i) => ({ seat: seat >= 0 ? (i ? 1 - seat : seat) : i, value: state.tricks[seat >= 0 ? (i ? 1 - seat : seat) : i], max: rules.deutschzaehlt === 'alle' ? 26 : 13, goal: rules.deutschzaehlt === 'alle' ? 14 : 7 })) : [];
      const now = rules.rubber && art === 'klassisch' ? state.spiel : duo ? [0, 1].map((t) => sumOf(state, t)) : null; const ok = phase === 'spiel' && state.turn === seat ? playable(state, seat) : null; const r = state.nr; const z = state.ziel;
      return {
        phase: play ? 'play' : over ? 'ende' : 'bid', prompt: prompt(state, seat), tip: tip(state, seat), seats, zones, facts, meters, dealer: state.dealer, ...(ok && ledOf(state) ? { why: why(state, seat, ok) } : {}), ...(seat >= 0 && state.aus.includes(seat) ? { idle: 'over' } : {}),
        round: ko ? both(`Runde ${r}, ${cards(state.k).de}`, `Round ${r}, ${cards(state.k).en}`) : z ? rules.rubber && art === 'klassisch' ? both(`Runde ${r}, Rubber bis ${z}`, `Round ${r}, rubber to ${z}`) : both(`Runde ${r}, bis ${z} Punkte`, `Round ${r}, to ${z} points`) : both('ein einzelnes Spiel', 'a single game'),
        ...(now ? { score: { left: minus(now[mine]), right: minus(now[1 - mine]), op: ':', leftLabel: seat >= 0 ? both('Ihr', 'You') : both(names(state, 0), names(state, 0)), rightLabel: seat >= 0 ? both('Gegner', 'They') : both(names(state, 1), names(state, 1)) } } : {}),
        ...(phase === 'bieten' ? { box: { label: both('Gebote', 'Bids'), rows: Array.from({ length: 8 - rules.mindestgebot }, (_, k) => ({ label: String(k + rules.mindestgebot) })), cols: [{ label: KIND.h }, { label: KIND.t }, { label: KIND.n, short: both('ohne', 'no trump') }] } } : {}),
        ...(state.last ? { lastTrick: { winner: state.last.winner, cards: state.last.cards.map((t) => show(t.card, { by: t.seat })) } } : {}),
      };
    },

    result(state) {
      if (state.phase !== 'ende') return null; const x = score(state); const { art, team, foul } = state; const points = team.map((t) => x.pts[t]); const ko = art === 'knockout'; const duo = paired(state); const shown = x.show || x.pts; const top = Math.max(...shown);
      const winners = ko ? team.map((_, i) => i).filter((i) => (x.champion != null ? i === x.champion : state.lebt[i] && x.lebt[i] && !x.hund[i])) : art === 'bid' ? team.map((_, i) => i).filter((i) => (team[i] === team[state.bid.seat]) === x.made) : team.map((_, i) => i).filter((i) => shown[team[i]] === top && top > 0);
      const feats = team.map((t, i) => (foul != null ? [] : duo && !state.tief ? [took(state, t) >= 9 && 'neun', took(state, t) === 13 && 'schlem', took(state, t) >= 11 && 'elf', state.tricks[i] > 5 && 'selbst'].filter(Boolean) : ko && x.champion === i && state.hands.length > 2 ? ['ko'] : []));
      const best = team.map((_, i) => i).find((i) => winners.includes(i)); const names2 = (and) => (duo ? names(state, team[best], and) : winners.map(s).join(', '));
      const carry = ko ? { lebt: x.lebt, hund: x.hund, gnade: x.gnade, waehler: state.nextW != null && x.lebt[state.nextW] ? state.nextW : x.lebt.findIndex((v, i) => v && !x.hund[i]), k: state.k - 1 } : state.rules.rubber && art === 'klassisch' ? { spiel: x.spiel, spiele: x.spiele } : null; let d = (state.dealer + 1) % team.length; if (ko) for (let k = 0; k < team.length && !x.lebt[d]; k++) d = (d + 1) % team.length;
      return {
        points, winners, lines: x.lines, ...(feats.some((f) => f.length) ? { feats } : {}), ...(x.over !== null ? { matchOver: x.over } : {}), ...(carry ? { carry } : {}), nextDealer: d, ...(ko && state.aus.length ? { aside: state.aus.slice() } : {}),
        title: foul != null ? both(`Foul: ${s(foul)}`, `Foul: ${s(foul)}`) : ko ? (x.champion != null ? both(`${s(x.champion)} gewinnt`, `${s(x.champion)} wins`) : both(`Noch ${x.lebt.filter(Boolean).length} im Spiel`, `${x.lebt.filter(Boolean).length} players left`)) : best === undefined ? both('Gleichstand', 'A tie') : both(`Gewonnen: ${names2(' und ')}`, `Won: ${names2(' and ')}`),
        heads: team.map((t, i) => { if (ko) return state.aus.includes(i) ? both('Du schaust zu', 'You are watching') : x.champion === i ? both('Gewonnen!', 'You won!') : x.hund[i] ? both('Du bekommst eine Gnadenkarte', 'You get one last card') : x.lebt[i] ? both('Du bist weiter', 'You are through') : both('Ausgeschieden', 'Knocked out'); const v = shown[t]; return duo ? (v ? both(`${plus(v)} für euch`, `${plus(v)} for you two`) : winners.includes(i) ? both('Gut verteidigt!', 'Well defended!') : both('Keine Punkte für euch', 'No points for you two')) : v > 0 ? both('Gewonnen!', 'You won!') : both('Verloren', 'You lost'); }),
      };
    },

    /** Spielhilfe „Foul“: Falsch bedient beendet die Runde zugunsten der anderen. */
    foul(state, seat) { if (state.phase === 'spiel') { state.foul = seat; state.phase = 'ende'; state.turn = null; if (state.art === 'knockout') { const top = Math.max(...state.tricks.map((t, i) => (i === seat || state.aus.includes(i) ? -1 : t))); state.nextW = state.tricks.findIndex((t, i) => i !== seat && !state.aus.includes(i) && t === top); } } },

    /** Mischt neu, was seat nicht wissen kann: fremde Hände, Blinde, Stapel und geheime Entscheidungen. */
    determinize(state, seat, rng) {
      const x = kit.clone(state); const n = size(state); const { mode, offen, shown } = state; const by = state.abgelegt; const own = seat >= 0 && by === seat; const slots = [];
      for (let i = 0; i < n; i++) if (i !== seat) { const sure = state.hands[i].filter((c) => (seat >= 0 && state.known[i][c] === seat) || (offen?.seat === i && offen.card === c) || (state.phase !== 'spiel' && state.phase !== 'stich' && shown.includes(c) && state.bid?.seat === i)); slots.push({ i, sure, cards: state.hands[i].filter((c) => !sure.includes(c)) }); }
      const rows = [...slots.map((y) => y.cards), own ? [] : state.rest, state.up && state.teil === 1 ? state.stock.slice(1) : state.stock]; const boss = state.bid?.seat ?? -1; const m = slots.length;
      // Eine offen gezeigte Blinde steckt entweder beim Spieler oder in dem, was er weggelegt hat
      const may = (j, c) => (j < m ? !state.lim[slots[j].i][group(mode, c)] && (!shown.includes(c) || slots[j].i === boss) : true);
      let got = null; for (let k = 0; k < 4 && !got; k++) got = spread(rows.flat(), rows.map((r) => r.length), may, rng); if (!got) { got = rows.map((r) => r.slice()); const full = got.map((_, j) => j).filter((j) => got[j].length); for (let k = 0; k < 500; k++) { const a = rng.pick(full); const b = rng.pick(full); if (a === b) continue; const p = rng.int(got[a].length); const q = rng.int(got[b].length); if (may(b, got[a][p]) && may(a, got[b][q])) [got[a][p], got[b][q]] = [got[b][q], got[a][p]]; } }
      slots.forEach((y, k) => { const { i } = y; x.hands[i] = sorted(state.phase === 'trumpf' && state.art === 'bid' && i === boss ? { ...PLAIN, tief: state.bid.kind === 't', ass: state.rules.ass } : mode, [...y.sure, ...got[k]]); x.known[i] = Object.fromEntries(y.sure.filter((c) => state.known[i][c] === seat).map((c) => [c, seat])); x.neu[i] = []; x.wahl[i] = []; });
      if (!own) x.rest = kit.shuffle(got[m], rng); x.stock = state.up && state.teil === 1 ? [state.up, ...kit.shuffle(got[m + 1], rng)] : got[m + 1]; x.choice = state.choice.map((c, i) => (c === null || i === seat || state.bids[i] ? c : rng() < 0.5 ? 'hoch' : 'tief')); return x;
    },
  };

  /** Verteilt Karten zufällig auf Plätze, soweit may(platz, karte) es erlaubt. Geht es nicht auf, wird getauscht, sonst null. */
  function spread(list0, room, may, rng) {
    const n = room.length; const left = room.slice(); const out = room.map(() => []);
    const list = kit.shuffle(list0, rng).map((c) => { const who = []; for (let i = 0; i < n; i++) if (may(i, c)) who.push(i); return { c, who }; }).sort((a, b) => a.who.length - b.who.length);
    for (const { c, who } of list) {
      let all = 0; for (const i of who) all += left[i]; if (all > 0) { let r = rng() * all; let k = -1; for (const i of who) { if (!left[i]) continue; k = i; r -= left[i]; if (r < 0) break; } out[k].push(c); left[k] -= 1; continue; }
      let done = false; for (const i of who) for (let j = 0; j < n && !done; j++) if (left[j]) { const at = out[i].findIndex((y) => may(j, y)); if (at >= 0) { out[j].push(out[i][at]); out[i][at] = c; left[j] -= 1; done = true; } } if (!done) return null;
    }
    return out;
  }
};
